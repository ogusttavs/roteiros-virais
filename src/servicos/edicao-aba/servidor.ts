/**
 * A implementação de VERDADE da aba Edição: lê a tabela `edicoes` da marca e chama os serviços da edição de hoje (E47), sem copiar regra nenhuma deles. Funciona o que já existe: a lista, cada
 * vídeo, os arquivos pelo id público e o "Aprovar". Criar, cancelar, pedir mudança, mexer na linha do tempo e postar pela aba ainda respondem `ainda-nao-ligado`, e as `acoes` vêm apagadas com
 * esse motivo.
 *
 * Isolamento: toda consulta filtra pela marca recebida (R1); o id que o navegador vê é o público, `edicoes.id_publico` (R7). O id de outra marca, um id torto e um que não existe recebem a mesma
 * resposta (`video-nao-achado`, ou `null`), decidida ANTES de dizer se a ação está ligada: senão a resposta contaria se o vídeo existe.
 *
 * Quem chama já conferiu a chave da aba, o "ver como" e a assinatura (as ações em `edicao/acoes.ts`); aqui não se repete.
 */
import { and, desc, eq, inArray, notInArray, sql } from "drizzle-orm";

import { GUARDA_DO_EDITADO_MS } from "@/config/edicao";
import { db } from "@/db";
import { clientes, edicoes, publicacoes, roteiros, videos, type Edicao } from "@/db/schema";
import type { Edl } from "@/edicao/tipos";
import { contaLigadaDaMarca } from "@/servicos/conta-conectada";
import { usoDoMes } from "@/servicos/edicao";
import { idDaEdicaoPeloIdPublico } from "@/servicos/edicao-id-publico";
import { aprovarEdicao, arquivoDaEdicaoParaVer, duracaoDoPlanoS, legendaDaEdicao, progressoDaMontagem, vistaCompletaDaEdicao, type DepsDaTelaDeEdicao } from "@/servicos/edicao-tela";
import { filtroDeFormatosDaMarca } from "@/servicos/formatos";
import { referenciasDoNicho } from "@/servicos/pesquisa";
import { legendaDoRoteiro } from "@/servicos/publicar-instagram";
import { corpoDoRoteiro, roteirosDeHoje, type RoteiroLinha } from "@/servicos/roteiro";
import { textosEdicao, type CodigoDaEdicao } from "@/textos/edicao";
import { fraseDeRecusa } from "@/textos/edicao-aba";

import {
  indisponivel,
  type CodigoDeRecusa,
  type IdDoVideo,
  type MarcaId,
  type PlanoDeCortes,
  type Recusa,
  type ReferenciaDoSetor,
  type ServicoDaAbaEdicao,
  type VideoCompleto,
  type VideoNaLista,
} from "./contrato";
import { acoesDoVideo, ESTADOS_FORA_DA_ABA, ESTADOS_PARA_VER, traduzirEstado } from "./estado-da-edicao";

/** A lista mostra no máximo isto (o teto do mês é 30): o histórico que cresce não vira uma consulta sem fim. */
const LIMITE_DA_LISTA = 100;
/** Quantos vídeos do setor aparecem como referência no "Novo vídeo". */
const REFERENCIAS_DO_SETOR = 6;

const CAMPOS_DA_LINHA = {
  id: edicoes.id,
  idPublico: edicoes.idPublico,
  roteiroId: edicoes.roteiroId,
  estado: edicoes.estado,
  motivo: edicoes.motivo,
  refeitas: edicoes.refeitas,
  progressoDoRender: edicoes.progressoDoRender,
  duracaoS: edicoes.duracaoS,
  resultado: edicoes.resultado,
  atualizadaEm: edicoes.atualizadaEm,
  caminhoBruto: edicoes.caminhoBruto,
  brutoExpiraEm: edicoes.brutoExpiraEm,
  brutoApagadoEm: edicoes.brutoApagadoEm,
  editadoExpiraEm: edicoes.editadoExpiraEm,
  editadoApagadoEm: edicoes.editadoApagadoEm,
  tema: roteiros.tema,
  conteudo: roteiros.conteudo,
};

/**
 * As edições da marca que aparecem na aba, a mais nova primeiro. A junção com o roteiro também exige a marca: o título e a legenda nunca podem vir de um roteiro de outra, nem com dado
 * inconsistente no banco.
 */
function lerLinhas(marcaId: MarcaId, soEsta?: number) {
  return db()
    .select(CAMPOS_DA_LINHA)
    .from(edicoes)
    .innerJoin(roteiros, and(eq(roteiros.id, edicoes.roteiroId), eq(roteiros.clienteId, edicoes.clienteId)))
    .where(and(eq(edicoes.clienteId, marcaId), notInArray(edicoes.estado, ESTADOS_FORA_DA_ABA), soEsta === undefined ? undefined : eq(edicoes.id, soEsta)))
    .orderBy(desc(edicoes.atualizadaEm), desc(edicoes.id))
    .limit(LIMITE_DA_LISTA);
}

type LinhaDaAba = Awaited<ReturnType<typeof lerLinhas>>[number];

/** A edição do id que veio do navegador, se é desta marca e aparece na aba. Nada do que não passa aqui é lido ou mudado. */
async function achar(marcaId: MarcaId, videoId: IdDoVideo): Promise<LinhaDaAba | null> {
  const numero = await idDaEdicaoPeloIdPublico(marcaId, videoId);
  if (numero === null) return null;
  const [linha] = await lerLinhas(marcaId, numero);
  return linha ?? null;
}

type Publicada = { roteiroId: number; criadaEm: Date; terminadaEm: Date | null };

async function publicadas(marcaId: MarcaId, roteiroIds: number[]): Promise<Publicada[]> {
  if (roteiroIds.length === 0) return [];
  return db()
    .select({ roteiroId: publicacoes.roteiroId, criadaEm: publicacoes.criadaEm, terminadaEm: publicacoes.terminadaEm })
    .from(publicacoes)
    .where(and(eq(publicacoes.clienteId, marcaId), eq(publicacoes.estado, "publicada"), inArray(publicacoes.roteiroId, roteiroIds)))
    .orderBy(publicacoes.criadaEm);
}

/**
 * Nada liga uma publicação a uma edição (a publicação guarda só o roteiro). Vale a primeira publicação deste roteiro começada depois que o vídeo ficou pronto: uma anterior, de um envio antigo,
 * não faz o vídeo novo parecer postado.
 */
function publicacaoDoVideo(linha: LinhaDaAba, lista: Publicada[]): Publicada | null {
  if (linha.estado !== "pronta") return null;
  const desde = linha.editadoExpiraEm ? linha.editadoExpiraEm.getTime() - GUARDA_DO_EDITADO_MS : linha.atualizadaEm.getTime();
  return lista.find((p) => p.roteiroId === linha.roteiroId && p.criadaEm.getTime() >= desde) ?? null;
}

function tituloDoRoteiro(roteiro: Pick<RoteiroLinha, "conteudo" | "tema">): string {
  return corpoDoRoteiro(roteiro).titulo?.trim() || roteiro.tema;
}

/** O banco guarda a FRASE do motivo, não o código: a volta é pela lista de frases (uma frase que mudou de texto vira "sem motivo"). */
const CODIGO_DA_FRASE = new Map<string, CodigoDaEdicao>(Object.entries(textosEdicao.frases).map(([codigo, frase]) => [frase, codigo as CodigoDaEdicao]));

function codigoDaFalha(linha: Pick<Edicao, "estado" | "motivo">): CodigoDaEdicao | null {
  if (linha.estado === "para_revisao") return "em-revisao";
  return linha.motivo ? (CODIGO_DA_FRASE.get(linha.motivo) ?? null) : null;
}

/** Até quando o arquivo fica: o editado (7 dias) quando há, senão o bruto (48 horas), e nada quando o que havia já saiu. */
function guardadoAte(linha: LinhaDaAba): string | null {
  const editado = linha.editadoApagadoEm === null ? linha.editadoExpiraEm : null;
  const bruto = linha.brutoApagadoEm === null ? linha.brutoExpiraEm : null;
  return (editado ?? bruto)?.toISOString() ?? null;
}

function naLista(linha: LinhaDaAba, lista: Publicada[]): VideoNaLista | null {
  const publicacao = publicacaoDoVideo(linha, lista);
  const traduzido = traduzirEstado(linha.estado, { refeita: linha.refeitas > 0, postado: publicacao !== null });
  if (!traduzido) return null;
  return {
    id: linha.idPublico,
    titulo: tituloDoRoteiro(linha),
    estado: traduzido.estado,
    etapa: traduzido.etapa,
    progresso: progressoDaMontagem(linha),
    duracaoS: duracaoDoPlanoS(linha.resultado) ?? (linha.duracaoS === null ? null : Number(linha.duracaoS)),
    capaUrl: null,
    atualizadoEm: linha.atualizadaEm.toISOString(),
    guardadoAte: guardadoAte(linha),
    postadoEm: publicacao ? (publicacao.terminadaEm ?? publicacao.criadaEm).toISOString() : null,
    falha: traduzido.estado === "falhou" ? codigoDaFalha(linha) : null,
  };
}

const umaCasa = (valor: number) => Math.round(valor * 10) / 10;

/** Hoje é um vídeo por edição: a tira de cortes sai dos trechos mantidos do plano. */
function planoDaEdl(edl: Edl, enviadosS: number | null): PlanoDeCortes {
  return {
    videos: [{ numero: 1, duracaoS: enviadosS ?? umaCasa(edl.duracaoOrigem), capaUrl: null }],
    trechos: edl.trechos.map((t) => ({ video: 1, duracaoS: umaCasa(t.origem[1] - t.origem[0]) })),
  };
}

async function completo(marcaId: MarcaId, linha: LinhaDaAba, base: VideoNaLista): Promise<VideoCompleto | null> {
  const [vista, previa, editado, srt, conta] = await Promise.all([
    vistaCompletaDaEdicao(marcaId, linha.id),
    arquivoDaEdicaoParaVer(marcaId, linha.id, "previa"),
    arquivoDaEdicaoParaVer(marcaId, linha.id, "editado"),
    legendaDaEdicao(marcaId, linha.id),
    contaLigadaDaMarca(marcaId),
  ]);
  if (!vista) return null;
  const rota = (qual: "previa" | "video" | "legenda") => `/api/edicao-aba/${linha.idPublico}/${qual}`;
  const previaUrl = previa ? rota("previa") : null;
  const finalUrl = editado ? rota("video") : null;
  const legendaUrl = srt ? rota("legenda") : null;
  const falhou = base.estado === "falhou";
  const enviadosS = linha.duracaoS === null ? null : Number(linha.duracaoS);
  const edl = falhou ? null : (linha.resultado?.edl ?? null);
  return {
    ...base,
    quantidadeDeVideos: 1,
    duracaoDosEnviadosS: enviadosS,
    plano: edl ? planoDaEdl(edl, enviadosS) : null,
    avisos: falhou ? [] : vista.avisos.map((texto) => ({ segundo: null, texto })),
    ajustesRestantes: vista.refazeresRestantes,
    // O texto dos pedidos de ajuste não sai do servidor (a mesma regra da tela de hoje).
    pedido: null,
    previaUrl,
    finalUrl,
    legendaUrl,
    fila: vista.aFrente === null ? null : { aFrente: vista.aFrente, minutos: vista.esperaMin ?? 1 },
    // Sem o `@` de usuário, o nome guardado é o número da conta, que não se mostra.
    instagram: conta?.nome && conta.nome !== conta.contaId ? conta.nome : null,
    legendaDoPost: legendaDoRoteiro(linha),
    acoes: acoesDoVideo(base.estado, { bruto: linha.caminhoBruto !== null, previa: previaUrl !== null, final: finalUrl !== null, legenda: legendaUrl !== null }),
  };
}

/** Os vídeos fora da curva do setor principal da marca (o mesmo serviço e o mesmo filtro de formatos da tela de Referências), com o que a lista de "Novo vídeo" precisa. */
async function referenciasDoSetorDa(marcaId: MarcaId): Promise<ReferenciaDoSetor[]> {
  const [marca] = await db().select({ nichoId: clientes.nichoId }).from(clientes).where(eq(clientes.id, marcaId));
  if (!marca?.nichoId) return [];
  const { videos: achados } = await referenciasDoNicho(marca.nichoId, { limite: REFERENCIAS_DO_SETOR, formatosDaMarca: await filtroDeFormatosDaMarca(marcaId) });
  if (achados.length === 0) return [];
  const duracoes = new Map((await db().select({ id: videos.id, duracaoS: videos.duracaoS }).from(videos).where(inArray(videos.id, achados.map((v) => v.id)))).map((v) => [v.id, v.duracaoS]));
  return achados.flatMap((v) => {
    const duracaoS = duracoes.get(v.id);
    if (!duracaoS || !v.publicadoEm) return [];
    return [{ id: String(v.id), titulo: v.titulo?.trim() || v.assunto, duracaoS, noArDesde: v.publicadoEm.toISOString() }];
  });
}

function recusar(codigo: CodigoDeRecusa): Recusa {
  return { ok: false, codigo, frase: fraseDeRecusa(codigo) };
}

export function criarServicoDoServidor(deps: DepsDaTelaDeEdicao = {}): ServicoDaAbaEdicao {
  const agora = () => (deps.agora ? deps.agora() : new Date());

  async function obter(marcaId: MarcaId, videoId: IdDoVideo): Promise<VideoCompleto | null> {
    const linha = await achar(marcaId, videoId);
    if (!linha) return null;
    const base = naLista(linha, await publicadas(marcaId, [linha.roteiroId]));
    return base ? completo(marcaId, linha, base) : null;
  }

  /** O que ainda não se faz pela aba: o dono ouve "ainda não ligado"; quem não é o dono (ou pede um id que não existe) ouve a resposta de sempre. */
  async function aindaNaoLigado(marcaId: MarcaId, videoId: IdDoVideo): Promise<Recusa> {
    return recusar((await achar(marcaId, videoId)) ? "ainda-nao-ligado" : "video-nao-achado");
  }

  return {
    fonte: "servidor",

    async listar(marcaId) {
      const linhas = await lerLinhas(marcaId);
      const lista = await publicadas(marcaId, [...new Set(linhas.map((l) => l.roteiroId))]);
      return linhas.map((l) => naLista(l, lista)).filter((v): v is VideoNaLista => v !== null);
    },

    // O ponto da aba, chamado em toda página do painel: só a contagem, pelos estados que viram "para ver".
    async contarParaVer(marcaId) {
      const [r] = await db()
        .select({ total: sql<number>`count(*)::int` })
        .from(edicoes)
        .where(and(eq(edicoes.clienteId, marcaId), inArray(edicoes.estado, ESTADOS_PARA_VER)));
      return r?.total ?? 0;
    },

    obter,

    async contexto(marcaId) {
      const [deHoje, uso, referenciasDoSetor] = await Promise.all([roteirosDeHoje(marcaId), usoDoMes(marcaId, agora()), referenciasDoSetorDa(marcaId)]);
      return {
        roteiros: deHoje.map((r) => ({ id: r.id, titulo: tituloDoRoteiro(r) })),
        referenciasDoSetor,
        uso,
        podeEnviar: indisponivel("ainda-nao-ligado"),
        avisoNoCelular: indisponivel("ainda-nao-ligado"),
      };
    },

    async criar() {
      return recusar("ainda-nao-ligado");
    },

    async aprovar(marcaId, videoId) {
      const linha = await achar(marcaId, videoId);
      if (!linha) return recusar("video-nao-achado");
      // As regras são as da tela de hoje: só com a prévia pronta e o bruto no servidor, disco livre, e o duplo toque não enfileira duas vezes.
      const feito = await aprovarEdicao(marcaId, linha.id, deps);
      if (!feito.ok) return recusar(feito.codigo === "nao-achou" ? "video-nao-achado" : feito.codigo);
      const video = await obter(marcaId, videoId);
      return video ? { ok: true, dado: video } : recusar("video-nao-achado");
    },

    cancelar: aindaNaoLigado,
    pedirMudanca: aindaNaoLigado,
    async obterLinhaDoTempo() {
      return null;
    },
    salvarLinhaDoTempo: aindaNaoLigado,
    postar: aindaNaoLigado,
  };
}
