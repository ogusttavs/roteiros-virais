/**
 * PR 3 do editor (vários arquivos por edição): registrar, listar e achar os vídeos de uma edição (`edicao_arquivos`). Nada do app chama isto ainda (a PR 4 em diante: a rota que recebe o upload e a
 * tela); está aqui, com os testes, para que a tabela já nasça com o único jeito certo de ser lida e gravada. As exigências de segurança da aba de edição (`docs/seguranca-aba-edicao-exigencias.md`
 * do editor) que ela cumpre:
 *
 *  - R1, marca da sessão: toda função recebe o `clienteId` da sessão (nunca de um parâmetro do navegador) e toda consulta filtra por ele NA MESMA consulta que acha o arquivo (`where id = $1 and
 *    cliente_id = $2`). Edição de outra marca, arquivo de outra marca, id que não existe e id mal formado dão a mesma resposta (`sem-edicao`, lista vazia, `null`), então ninguém descobre por
 *    resposta diferente que um id existe. O id mal formado nem vai ao banco.
 *  - R3, nome do servidor: quem pede não passa nome nem caminho. O caminho sai de `nomeRelativoDoArquivoDaEdicao` (tipo, marca da edição e o UUID que o servidor gerou), e o banco recusa qualquer outro.
 *    `vistaPublicaDoArquivo` é o que pode sair para o navegador: sem o caminho, sem a marca, sem o número da edição.
 *  - R4, contar e gravar juntos: o teto de arquivos de cada tipo é conferido e a linha é gravada na MESMA transação, com a linha da edição travada (`for no key update`): dois pedidos ao mesmo tempo
 *    esperam um pelo outro, então o teto não é furado e a ordem não repete nem pula.
 *  - R7, id opaco: o id é UUID v4 (o banco ainda recusa outro caminho que não seja o dele). Número de edição e de marca continuam inteiros do banco e nunca bastam sozinhos.
 *
 * Quem apaga os arquivos que passaram da guarda é `servicos/limpar-arquivos-da-edicao.ts` (a única parte que olha a tabela inteira, sem filtro de marca, de propósito: é a limpeza do sistema).
 */
import { randomUUID } from "node:crypto";

import { and, asc, eq, ne, sql } from "drizzle-orm";

import { GUARDA_DO_BRUTO_MS } from "@/config/edicao";
import { db } from "@/db";
import { edicaoArquivos, edicoes, type ArquivoDaEdicao, type EstadoDoArquivoDaEdicao } from "@/db/schema";
import { idDeArquivoValido, nomeRelativoDoArquivoDaEdicao, TIPOS_DE_ARQUIVO_DA_EDICAO, type TipoDeArquivoDaEdicao } from "@/edicao/arquivos";

/** O maior valor de uma coluna `integer` do Postgres: um número maior vira erro do banco, e a resposta tem de ser a mesma de "não existe". */
const MAIOR_INTEIRO_DO_BANCO = 2_147_483_647;

function inteiroDoBanco(valor: unknown): valor is number {
  return typeof valor === "number" && Number.isInteger(valor) && valor >= 1 && valor <= MAIOR_INTEIRO_DO_BANCO;
}

function tipoValido(valor: unknown): valor is TipoDeArquivoDaEdicao {
  return typeof valor === "string" && (TIPOS_DE_ARQUIVO_DA_EDICAO as readonly string[]).includes(valor);
}

export type EntradaDoRegistroDeArquivo = {
  /** A marca da sessão. */
  clienteId: number;
  edicaoId: number;
  tipo: TipoDeArquivoDaEdicao;
  /** O tamanho declarado, em bytes. Vale só até o arquivo chegar: o servidor mede de novo e grava o que mediu (R3). */
  tamanhoBytes: number;
  /** Quantos arquivos vivos (não falhados, não apagados) deste tipo a edição aceita. O número é da regra de produto de quem chama. */
  tetoDoTipo: number;
};

export type RecusaDoRegistroDeArquivo = "sem-edicao" | "teto" | "tipo-invalido" | "tamanho-invalido";
export type ResultadoDoRegistroDeArquivo = { ok: true; arquivo: ArquivoDaEdicao } | { ok: false; motivo: RecusaDoRegistroDeArquivo };

export type DepsDoRegistroDeArquivo = {
  agora?: () => Date;
  /** Só para teste: o id que o servidor geraria. */
  novoId?: () => string;
};

/**
 * Reserva um arquivo para a edição: uma linha `subindo` com o id e o caminho que o servidor gera, a próxima ordem do tipo e a guarda de 48 horas (a do bruto da E47). Devolve a recusa em vez de
 * lançar, e a mesma recusa (`sem-edicao`) para a edição que não existe e a que é de outra marca.
 */
export async function registrarArquivoDaEdicao(entrada: EntradaDoRegistroDeArquivo, deps: DepsDoRegistroDeArquivo = {}): Promise<ResultadoDoRegistroDeArquivo> {
  const { clienteId, edicaoId, tipo, tamanhoBytes, tetoDoTipo } = entrada;
  if (!tipoValido(tipo)) return { ok: false, motivo: "tipo-invalido" };
  if (!inteiroDoBanco(tamanhoBytes)) return { ok: false, motivo: "tamanho-invalido" };
  if (!inteiroDoBanco(clienteId) || !inteiroDoBanco(edicaoId)) return { ok: false, motivo: "sem-edicao" };
  // Teto que não é um inteiro de zero para cima recusa tudo (o lado seguro).
  if (typeof tetoDoTipo !== "number" || !Number.isInteger(tetoDoTipo) || tetoDoTipo < 0) return { ok: false, motivo: "teto" };
  const agora = (deps.agora ?? (() => new Date()))();

  return db().transaction(async (tx) => {
    // R1 e R4: a edição é da marca da sessão (a mesma consulta), e a linha dela fica travada até o fim da transação. `no key update` basta para pôr os pedidos em fila e não segura quem só
    // confere a chave da edição.
    const [edicao] = await tx
      .select({ id: edicoes.id, clienteId: edicoes.clienteId })
      .from(edicoes)
      .where(and(eq(edicoes.id, edicaoId), eq(edicoes.clienteId, clienteId)))
      .for("no key update");
    if (!edicao) return { ok: false, motivo: "sem-edicao" } as const;

    const [conta] = await tx
      .select({
        vivos: sql<number>`count(*) filter (where ${edicaoArquivos.estado} not in ('falhou', 'apagado'))::int`,
        maiorOrdem: sql<number>`coalesce(max(${edicaoArquivos.ordem}), 0)::int`,
      })
      .from(edicaoArquivos)
      .where(and(eq(edicaoArquivos.edicaoId, edicao.id), eq(edicaoArquivos.tipo, tipo)));
    if (conta.vivos >= tetoDoTipo) return { ok: false, motivo: "teto" } as const;

    // R3 e R7: o id e o caminho são nossos. A marca do caminho e da linha é a da edição que o banco devolveu, não a que veio na entrada.
    const id = (deps.novoId ?? randomUUID)();
    const [arquivo] = await tx
      .insert(edicaoArquivos)
      .values({
        id,
        edicaoId: edicao.id,
        clienteId: edicao.clienteId,
        tipo,
        caminho: nomeRelativoDoArquivoDaEdicao(tipo, edicao.clienteId, id),
        tamanhoBytes,
        // A ordem de cada tipo nunca volta atrás nem se repete, nem depois de apagar um arquivo (o índice único é a rede de segurança).
        ordem: conta.maiorOrdem + 1,
        expiraEm: new Date(agora.getTime() + GUARDA_DO_BRUTO_MS),
      })
      .returning();
    return { ok: true, arquivo } as const;
  });
}

/**
 * Os arquivos da edição da marca, por tipo e, dentro de cada tipo, na ordem em que foram reservados. Não traz o que já foi apagado (não há mais arquivo). Edição de outra marca ou que não existe: lista vazia.
 */
export async function listarArquivosDaEdicao(clienteId: number, edicaoId: number): Promise<ArquivoDaEdicao[]> {
  if (!inteiroDoBanco(clienteId) || !inteiroDoBanco(edicaoId)) return [];
  return db()
    .select()
    .from(edicaoArquivos)
    .where(and(eq(edicaoArquivos.edicaoId, edicaoId), eq(edicaoArquivos.clienteId, clienteId), ne(edicaoArquivos.estado, "apagado")))
    .orderBy(asc(edicaoArquivos.tipo), asc(edicaoArquivos.ordem));
}

/**
 * Um arquivo pelo id opaco, só se for da marca da sessão. Id mal formado, que não existe ou de outra marca: `null`, todos iguais. A linha apagada volta (sem caminho), para quem precisa dizer
 * à pessoa que o arquivo já saiu do servidor.
 */
export async function obterArquivoDaEdicao(clienteId: number, arquivoId: string): Promise<ArquivoDaEdicao | null> {
  if (!inteiroDoBanco(clienteId) || !idDeArquivoValido(arquivoId)) return null;
  const [arquivo] = await db()
    .select()
    .from(edicaoArquivos)
    .where(and(eq(edicaoArquivos.id, arquivoId), eq(edicaoArquivos.clienteId, clienteId)));
  return arquivo ?? null;
}

export type VistaPublicaDoArquivo = {
  id: string;
  tipo: TipoDeArquivoDaEdicao;
  estado: EstadoDoArquivoDaEdicao;
  ordem: number;
  tamanhoBytes: number;
  duracaoS: number | null;
  /** Quando o arquivo sai do servidor (ISO). */
  expiraEm: string;
};

/** O que pode sair do servidor para o navegador: nada de caminho de disco, de número de marca nem de edição (R3). A rota nova deve devolver isto, nunca a linha do banco. */
export function vistaPublicaDoArquivo(arquivo: ArquivoDaEdicao): VistaPublicaDoArquivo {
  return {
    id: arquivo.id,
    tipo: arquivo.tipo,
    estado: arquivo.estado,
    ordem: arquivo.ordem,
    tamanhoBytes: arquivo.tamanhoBytes,
    duracaoS: arquivo.duracaoS === null ? null : Number(arquivo.duracaoS),
    expiraEm: arquivo.expiraEm.toISOString(),
  };
}
