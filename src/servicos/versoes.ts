/**
 * As versões do roteiro (E26, o 4b do corte; passo 23 do Opus): a pessoa escolhe o tema e o objetivo e recebe três jeitos de gravar o mesmo tema, cada um com três notas de um juiz separado, lê
 * cada um inteiro e fica com um. "Gerar outra" escreve mais uma, uma por vez, até o teto de segurança do dia. Só "Ficar com esta" cria o roteiro de verdade.
 *
 * As versões moram em `versoes_do_roteiro`, não em `roteiros` (ver o comentário da tabela): enquanto ninguém escolheu, elas não existem para a agenda, o Histórico, o lembrete nem a curva. A
 * linha guardada é a MESMA que `gerarRoteiro` gravaria (`montarRoteiro`), então escolher é copiar, sem gerar nada de novo.
 *
 * As versões são escritas uma depois da outra, cada uma recebendo o gancho e a abertura das anteriores como "roteiros recentes" (o mecanismo que o roteiro já usa para não repetir vício), e
 * cada nota sai de uma chamada própria no modelo barato, com a mesma rubrica para todas (`ia/prompts/notaDaVersao.ts`, decisão do Fable em 10/10/2026).
 */
import { randomUUID } from "node:crypto";

import { and, asc, eq, gte, isNull, sql } from "drizzle-orm";

import { db } from "@/db";
import { roteiros, versoesDoRoteiro, type ConteudoRoteiro, type NotasDaVersao, type Objetivo, type VersaoDoRoteiro } from "@/db/schema";
import { gerarEstruturado } from "@/ia/cliente";
import * as notaIA from "@/ia/prompts/notaDaVersao";
import { registrarGeracao } from "@/ia/registro";
import { config, hojeISO } from "@/lib/config";
import { logger } from "@/lib/log";
import { textosRoteiro } from "@/textos/roteiro";

import { formatarPerfilCompilado, perfilDoCliente } from "./briefing";
import { clientePorId } from "./clientes";
import { inicioDoDiaEmSaoPaulo } from "./noticias-do-dia";
import { ErroRoteiro, montarRoteiro, type ParametrosGerarRoteiro, type RoteiroLinha, type ValoresDoRoteiro, type VersaoJaEscrita } from "./roteiro";

/** Quantas versões a primeira geração escreve. */
export const VERSOES_POR_GERACAO = 3;

/** Uma versão como a tela a lê: o roteiro inteiro (`conteudo`), as notas e se já virou roteiro. */
export type VersaoDoGrupo = {
  id: number;
  grupo: string;
  ordem: number;
  tema: string;
  objetivo: Objetivo;
  formato: string;
  estilo: string;
  conteudo: ConteudoRoteiro;
  notas: NotasDaVersao | null;
  escolhida: boolean;
  roteiroId: number | null;
  criadoEm: Date;
};

function paraVersaoDoGrupo(linha: VersaoDoRoteiro): VersaoDoGrupo {
  const valores = linha.valores as unknown as ValoresDoRoteiro;
  return {
    id: linha.id,
    grupo: linha.grupo,
    ordem: linha.ordem,
    tema: valores.tema,
    objetivo: valores.objetivo,
    formato: valores.formato ?? "reels",
    estilo: valores.estilo ?? "falado",
    conteudo: valores.conteudo,
    notas: linha.notas,
    escolhida: linha.escolhidaEm !== null,
    roteiroId: linha.roteiroId,
    criadoEm: linha.criadoEm,
  };
}

/** Qual das três notas ordena a lista, pelo objetivo que a pessoa escolheu (o "te chamem" é a de te chamarem, "lembrem de você" a de lembrarem, "mais gente te conheça" a de viralizar). */
export function notaDoObjetivo(notas: NotasDaVersao, objetivo: Objetivo): number {
  if (objetivo === "conversao") return notas.chamarem;
  if (objetivo === "engajamento") return notas.lembrarem;
  return notas.viralizar;
}

/**
 * A ordem da comparação (decisão da revisão do desenho, E26): pela nota do objetivo escolhido, do maior para o menor; empate pela média das três; empate de novo pela ordem em que foram
 * escritas. Versão sem nota (o juiz falhou) vai depois das que têm, pela ordem de escrita. Devolve uma cópia.
 */
export function ordenarVersoes(versoes: VersaoDoGrupo[], objetivo: Objetivo): VersaoDoGrupo[] {
  const media = (n: NotasDaVersao) => (n.viralizar + n.chamarem + n.lembrarem) / 3;
  return [...versoes].sort((a, b) => {
    if (a.notas && !b.notas) return -1;
    if (!a.notas && b.notas) return 1;
    if (a.notas && b.notas) {
      const porObjetivo = notaDoObjetivo(b.notas, objetivo) - notaDoObjetivo(a.notas, objetivo);
      if (porObjetivo !== 0) return porObjetivo;
      const porMedia = media(b.notas) - media(a.notas);
      if (porMedia !== 0) return porMedia;
    }
    return a.ordem - b.ordem;
  });
}

/**
 * O teto de segurança do dia (`ROTEIROS_POR_DIA_MAX`, 20 por padrão): só contra laço ou abuso. A pessoa não vê contador nenhum; quem chega nele lê uma frase própria. Conta as versões escritas
 * hoje (no fuso de São Paulo) por esta marca, e recusa antes de gastar qualquer chamada.
 */
async function exigirFolgaDoDia(clienteId: number, quantidade: number): Promise<void> {
  const [{ total }] = await db()
    .select({ total: sql<number>`count(*)::int` })
    .from(versoesDoRoteiro)
    .where(and(eq(versoesDoRoteiro.clienteId, clienteId), gte(versoesDoRoteiro.criadoEm, inicioDoDiaEmSaoPaulo(new Date()))));
  if (total + quantidade > config.regras.roteirosPorDiaMax) throw new ErroRoteiro(textosRoteiro.versoes.tetoDoDia);
}

/** O gancho que a próxima versão não deve repetir: o falado em Reels; em Story e vídeo sem fala, o que o primeiro cartão diz (ou, sem fala nenhuma, o título). */
function ganchoDaVersao(conteudo: ConteudoRoteiro): string {
  if (conteudo.gancho.trim()) return conteudo.gancho;
  return conteudo.cartoes?.find((c) => c.oQueFalar.trim())?.oQueFalar ?? conteudo.titulo;
}

function jaEscrita(valores: ValoresDoRoteiro): VersaoJaEscrita {
  return { tema: valores.tema, objetivo: valores.objetivo, gancho: ganchoDaVersao(valores.conteudo), tipoAbertura: valores.tipoAbertura ?? null };
}

/**
 * As três notas de uma versão, pelo juiz separado (modelo barato, a mesma rubrica para todas). Nunca derruba a geração: sem perfil compilado ou com erro da IA devolve `null`, e a versão
 * fica sem nota (a tela a mostra assim e a ordena pela ordem em que foi escrita).
 */
async function julgarVersao(clienteId: number, valores: ValoresDoRoteiro): Promise<NotasDaVersao | null> {
  try {
    const cliente = await clientePorId(clienteId);
    const perfil = await perfilDoCliente(clienteId);
    if (!cliente || !perfil) return null;
    const conteudo = valores.conteudo;
    const inicio = Date.now();
    const saida = await gerarEstruturado({
      tarefa: "notaDaVersao",
      nivel: notaIA.nivel,
      effort: notaIA.esforco,
      schema: notaIA.schema,
      sistemaEstavel: notaIA.montarSistemaEstavel({ perfilCompilado: formatarPerfilCompilado(perfil) }),
      entrada:
        notaIA.montarEntrada({
          tema: valores.tema,
          objetivo: valores.objetivo,
          persona: cliente.persona,
          formato: valores.formato === "story" ? "story" : "reels",
          estilo: valores.estilo === "sem_fala" ? "sem_fala" : "falado",
          duracaoS: conteudo.duracaoS,
          titulo: conteudo.titulo,
          gancho: conteudo.gancho,
          corpo: conteudo.corpo,
          fechamento: conteudo.fechamento,
          chamadaFinal: conteudo.chamadaFinal,
          cartoes: conteudo.cartoes,
          legenda: conteudo.legenda ?? null,
        }) + `\n\n${notaIA.LEMBRETE_ACENTUACAO}`,
    });
    await registrarGeracao({
      tarefa: "notaDaVersao",
      versaoPrompt: notaIA.versao,
      modelo: saida.modelo,
      nivel: notaIA.nivel,
      clienteId,
      entradas: { tema: valores.tema, objetivo: valores.objetivo },
      saida: saida.dados,
      uso: {
        tokensEntrada: saida.tokensEntrada,
        tokensSaida: saida.tokensSaida,
        tokensCacheLeitura: saida.tokensCacheLeitura,
        tokensCacheEscrita: saida.tokensCacheEscrita,
      },
      duracaoMs: Date.now() - inicio,
    });
    return saida.dados;
  } catch (erro) {
    logger.warn({ err: erro, clienteId }, "nao foi possivel julgar a versao do roteiro");
    return null;
  }
}

async function escreverUmaVersao(clienteId: number, grupo: string, ordem: number, params: ParametrosGerarRoteiro, jaEscritas: VersaoJaEscrita[]): Promise<VersaoDoRoteiro> {
  const valores = await montarRoteiro(clienteId, params, jaEscritas);
  const [linha] = await db()
    .insert(versoesDoRoteiro)
    .values({ clienteId, grupo, ordem, parametros: params as unknown as Record<string, unknown>, valores: valores as unknown as Record<string, unknown> })
    .returning();
  return linha;
}

async function gravarNotas(versaoId: number, notas: NotasDaVersao | null): Promise<void> {
  if (!notas) return;
  await db().update(versoesDoRoteiro).set({ notas }).where(eq(versoesDoRoteiro.id, versaoId));
}

/**
 * Escreve as versões de um tema (três, a primeira vez). Uma depois da outra, cada uma sabendo o gancho e a abertura das anteriores; cada versão é gravada assim que fica pronta (quem sai
 * da tela na espera as encontra depois) e as notas correm em paralelo com a escrita da seguinte. Se a primeira falha, o erro sobe (nada foi gravado); se uma das seguintes falha, o grupo
 * fica com as que deram certo.
 */
export async function gerarVersoes(clienteId: number, params: ParametrosGerarRoteiro, quantidade = VERSOES_POR_GERACAO): Promise<{ grupo: string; versoes: VersaoDoGrupo[] }> {
  await exigirFolgaDoDia(clienteId, quantidade);

  const grupo = randomUUID();
  const jaEscritas: VersaoJaEscrita[] = [];
  const notasEmAndamento: Promise<void>[] = [];

  for (let ordem = 1; ordem <= quantidade; ordem += 1) {
    try {
      const linha = await escreverUmaVersao(clienteId, grupo, ordem, params, jaEscritas);
      const valores = linha.valores as unknown as ValoresDoRoteiro;
      jaEscritas.push(jaEscrita(valores));
      notasEmAndamento.push(julgarVersao(clienteId, valores).then((notas) => gravarNotas(linha.id, notas)));
    } catch (erro) {
      if (ordem === 1) throw erro;
      logger.warn({ err: erro, clienteId, grupo, ordem }, "uma das versoes do roteiro nao ficou pronta; o grupo segue com as outras");
      break;
    }
  }
  await Promise.all(notasEmAndamento);
  return { grupo, versoes: await versoesDoGrupo(clienteId, grupo) };
}

/**
 * "Gerar outra" (sem limite na tela; o teto de segurança do dia só aparece para quem chega nele): mais uma versão do mesmo grupo, com o mesmo pedido da primeira, sabendo o gancho e a
 * abertura de todas as que já existem. Devolve só a nova; a tela a põe no fim, marcada "Nova".
 */
export async function gerarOutraVersao(clienteId: number, grupo: string): Promise<VersaoDoGrupo> {
  const existentes = await db()
    .select()
    .from(versoesDoRoteiro)
    .where(and(eq(versoesDoRoteiro.clienteId, clienteId), eq(versoesDoRoteiro.grupo, grupo)))
    .orderBy(asc(versoesDoRoteiro.ordem));
  if (existentes.length === 0) throw new ErroRoteiro("versoes nao encontradas.");
  await exigirFolgaDoDia(clienteId, 1);

  const params = existentes[0].parametros as unknown as ParametrosGerarRoteiro;
  const jaEscritas = existentes.map((e) => jaEscrita(e.valores as unknown as ValoresDoRoteiro));
  const ordem = Math.max(...existentes.map((e) => e.ordem)) + 1;
  const linha = await escreverUmaVersao(clienteId, grupo, ordem, params, jaEscritas);
  const notas = await julgarVersao(clienteId, linha.valores as unknown as ValoresDoRoteiro);
  await gravarNotas(linha.id, notas);
  return paraVersaoDoGrupo({ ...linha, notas });
}

/** As versões de um grupo, na ordem em que foram escritas; escopadas pela marca (o grupo de outra marca nunca vem). */
export async function versoesDoGrupo(clienteId: number, grupo: string): Promise<VersaoDoGrupo[]> {
  const linhas = await db()
    .select()
    .from(versoesDoRoteiro)
    .where(and(eq(versoesDoRoteiro.clienteId, clienteId), eq(versoesDoRoteiro.grupo, grupo)))
    .orderBy(asc(versoesDoRoteiro.ordem));
  return linhas.map(paraVersaoDoGrupo);
}

/**
 * "Ficar com esta": a versão vira o roteiro (a linha de `roteiros` é a que já estava pronta, copiada). Vale uma vez só por versão: escolher de novo devolve o mesmo roteiro, e dois pedidos
 * ao mesmo tempo criam um roteiro só (o primeiro reivindica a versão, o outro lê o resultado). As outras versões do grupo continuam guardadas, para "ver as outras versões".
 */
export async function ficarComVersao(clienteId: number, versaoId: number): Promise<RoteiroLinha> {
  const [versao] = await db()
    .select()
    .from(versoesDoRoteiro)
    .where(and(eq(versoesDoRoteiro.id, versaoId), eq(versoesDoRoteiro.clienteId, clienteId)));
  if (!versao) throw new ErroRoteiro("versao nao encontrada.");

  const jaVirou = async (roteiroId: number | null): Promise<RoteiroLinha | null> => {
    if (roteiroId === null) return null;
    const [roteiro] = await db().select().from(roteiros).where(and(eq(roteiros.id, roteiroId), eq(roteiros.clienteId, clienteId)));
    return roteiro ?? null;
  };
  const existente = await jaVirou(versao.roteiroId);
  if (existente) return existente;

  return db().transaction(async (tx) => {
    // Reivindica a versão: só um dos pedidos simultâneos passa daqui.
    const [reivindicada] = await tx
      .update(versoesDoRoteiro)
      .set({ escolhidaEm: new Date() })
      .where(and(eq(versoesDoRoteiro.id, versaoId), eq(versoesDoRoteiro.clienteId, clienteId), isNull(versoesDoRoteiro.escolhidaEm)))
      .returning();
    if (!reivindicada) {
      const [atual] = await tx.select().from(versoesDoRoteiro).where(eq(versoesDoRoteiro.id, versaoId));
      const feito = atual?.roteiroId ? await jaVirou(atual.roteiroId) : null;
      if (feito) return feito;
      throw new ErroRoteiro("esta versao ja esta sendo escolhida, tente de novo em instantes.");
    }
    // O dia do roteiro é o do pedido (um dia planejado) ou o de hoje, na hora de escolher: quem gerou à noite e escolheu de manhã grava o roteiro de hoje.
    const dia = (versao.parametros as unknown as ParametrosGerarRoteiro).data ?? hojeISO();
    const [roteiro] = await tx
      .insert(roteiros)
      .values({ clienteId, ...(versao.valores as unknown as ValoresDoRoteiro), data: dia })
      .returning();
    await tx.update(versoesDoRoteiro).set({ roteiroId: roteiro.id }).where(eq(versoesDoRoteiro.id, versaoId));
    return roteiro;
  });
}
