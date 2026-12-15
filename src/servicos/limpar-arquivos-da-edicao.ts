/**
 * PR 3 do editor: a guarda dos arquivos de vários vídeos por edição (`edicao_arquivos`), chamada pela limpeza de hora em hora que já existe (`jobs/limpar-edicoes.ts`, etapas 3b e 5). A mesma guarda de
 * 48 horas do bruto da E47 (`expira_em` é gravado na reserva), com a mesma espera de até 6 horas para a edição que aguarda o render.
 *
 * Esta é a ÚNICA parte do código que olha `edicao_arquivos` sem filtrar por marca, de propósito: a limpeza é do sistema inteiro (apaga o que venceu, de qualquer marca) e nada do que ela devolve
 * sai para um navegador. Toda leitura e gravação que atende uma pessoa passa por `servicos/edicao-arquivos.ts`, que filtra pela marca da sessão (R1). `src/servicos/edicao-arquivos-cerca.test.ts`
 * trava a lista de arquivos que podem citar a tabela.
 *
 * Os arquivos saem do volume pelo nome que está na linha (`apagarArquivoDaEdicao` só aceita o nome que o servidor gera). Nada daqui vai para o log além de erros do banco, sem caminho nem id.
 */
import { and, eq, isNotNull, isNull, lte, notExists, notInArray, or, sql, type SQL } from "drizzle-orm";

import { ESPERA_MAXIMA_DO_RENDER_APOS_O_PRAZO_MS } from "@/config/edicao";
import { db } from "@/db";
import { edicaoArquivos, edicoes, type EstadoDaEdicao } from "@/db/schema";
import { apagarArquivoDaEdicao } from "@/edicao/arquivos";

/**
 * Apaga do volume e marca como `apagado` (sem caminho) todo arquivo cuja guarda venceu. Quem aguarda o render (`estadosQueEsperamORender`, a lista da E47) ganha até 6 horas depois do prazo,
 * para a fila andar; passado o limite, sai de qualquer jeito, então nunca fica para sempre. Idempotente: o que já foi apagado não volta a ser tocado. Devolve quantos arquivos saíram.
 */
export async function apagarArquivosVencidosDaEdicao(agora: Date, estadosQueEsperamORender: readonly EstadoDaEdicao[]): Promise<number> {
  const limiteDaEspera = new Date(agora.getTime() - ESPERA_MAXIMA_DO_RENDER_APOS_O_PRAZO_MS);
  const vencidos = await db()
    .select({ id: edicaoArquivos.id, caminho: edicaoArquivos.caminho })
    .from(edicaoArquivos)
    .innerJoin(edicoes, eq(edicoes.id, edicaoArquivos.edicaoId))
    .where(and(isNull(edicaoArquivos.apagadoEm), lte(edicaoArquivos.expiraEm, agora), or(notInArray(edicoes.estado, [...estadosQueEsperamORender]), lte(edicaoArquivos.expiraEm, limiteDaEspera))));
  for (const vencido of vencidos) {
    // Primeiro o arquivo, depois a linha: se o processo cair no meio, a linha ainda aponta para um nome que já não existe e a próxima rodada termina o serviço.
    await apagarArquivoDaEdicao(vencido.caminho);
    await db()
      .update(edicaoArquivos)
      .set({ caminho: null, estado: "apagado", apagadoEm: agora, atualizadoEm: agora })
      .where(and(eq(edicaoArquivos.id, vencido.id), isNull(edicaoArquivos.apagadoEm)));
  }
  return vencidos.length;
}

/**
 * Os nomes de TODAS as linhas que ainda têm caminho: a lista de donos que a varredura de órfãos precisa para não apagar um take vivo. Lança se o banco não responde, e quem chama NÃO varre as
 * pastas `take/` e `referencia/` nesse caso (`varrerSobrasDoVolume(..., comArquivosDaEdicao = false)`): sem a lista inteira, nada do que está lá pode ser dado como órfão.
 */
export async function nomesDosArquivosDaEdicaoComDono(): Promise<Set<string>> {
  const linhas = await db().select({ caminho: edicaoArquivos.caminho }).from(edicaoArquivos).where(isNotNull(edicaoArquivos.caminho));
  const nomes = new Set<string>();
  for (const linha of linhas) if (linha.caminho) nomes.add(linha.caminho);
  return nomes;
}

/**
 * Condição para um UPDATE ou SELECT em `edicoes`: a edição não tem nenhum arquivo vivo (ainda não apagado). Uma edição com arquivo vivo não pode ser dada como `expirada`: ainda há vídeo dela no
 * servidor. É um `NOT EXISTS` correlacionado, e não uma lista de números: a lista estouraria o limite de parâmetros do Postgres (65535) e derrubaria o resto da limpeza.
 */
export function semArquivoVivoDaEdicao(): SQL {
  return notExists(
    db()
      .select({ um: sql`1` })
      .from(edicaoArquivos)
      .where(and(eq(edicaoArquivos.edicaoId, edicoes.id), isNull(edicaoArquivos.apagadoEm))),
  );
}
