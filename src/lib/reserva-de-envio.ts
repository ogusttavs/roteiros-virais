/**
 * A reserva de um envio de vídeo: uma trava de aviso do Postgres (`pg_try_advisory_lock`) por item, segurada por uma conexão só dela até o envio acabar. Sem migração e sem estado novo na
 * tabela; se o processo cair, a conexão cai e a trava se solta sozinha (um estado `reservado` na tabela ficaria preso para sempre). Custa uma conexão do pool por envio em andamento, e há
 * poucos ao mesmo tempo. Nasceu em `servicos/publicar-instagram.ts` (E56).
 *
 * Achado 3 da revisão de 03/11/2026: segurar uma conexão do pool (`max: 8`) durante o envio inteiro deixava o painel de todas as marcas sem banco se oito envios lentos chegassem juntos. A edição de
 * vídeo (E47) saiu daqui, passou a reservar com um estado `enviando` gravado por UPDATE condicional (`servicos/edicao.ts`), sem conexão presa. A publicação do Instagram ainda usa esta trava (não
 * tem um estado novo para isso), então o número de reservas simultâneas neste processo tem um teto por fila (receber vídeo e gerar são separados, para um vídeo lento não parar o carrossel nem os
 * ganchos): passado dele, quem chega é recusado (503, "tente de novo") e o pool sempre sobra conexões para o resto do painel.
 *
 * Quem chega com outro envio do mesmo item já em curso recebe `"ocupada"` SEM tocar em nada. `"indisponivel"` é quando não há conexão ou o banco não respondeu.
 */
import { getPool } from "@/db";
import { logger } from "@/lib/log";

/**
 * Quantas conexões do pool cada fila pode segurar ao mesmo tempo neste processo: receber vídeo (publicar) e gerar (carrossel, capa e ganchos). O pool tem 8; com as duas filas cheias sobram 3 para o
 * painel.
 */
export const MAXIMO_DE_RESERVAS_DE_VIDEO = 2;
export const MAXIMO_DE_RESERVAS_DE_GERACAO = 3;
type Fila = "video" | "geracao";
const TETOS: Record<Fila, number> = { video: MAXIMO_DE_RESERVAS_DE_VIDEO, geracao: MAXIMO_DE_RESERVAS_DE_GERACAO };

/**
 * Um contador só por processo, guardado no `globalThis`: o build do Next embute este arquivo em mais de um pacote do servidor (publicar num, carrossel noutro), e uma variável de módulo daria um
 * teto para cada cópia.
 */
const emCurso = ((globalThis as { __rvReservas?: Record<Fila, number> }).__rvReservas ??= { video: 0, geracao: 0 });
/**
 * As marcas com um vídeo chegando neste processo, e qual item. Conferida ANTES de tomar vaga e sem banco: a mesma conta pedindo de novo nunca ocupa, nem por um instante, a vaga de outra marca. A trava
 * da marca no Postgres continua valendo entre processos.
 */
const marcasEmCurso = ((globalThis as { __rvMarcasEnviando?: Map<string, number> }).__rvMarcasEnviando ??= new Map());

export type ReservaDeEnvio = "ocupada" | "indisponivel" | { soltar: () => Promise<void> };

/** A segunda trava, por marca: com ela ocupada, o item não é enviado, e a vaga não fica presa enquanto quem chamou registra a recusa. */
export type TravaDaMarca = { trava: number; id: number };

/** A reserva de uma geração. `trava` é a primeira parte do par (separa uma família de itens de outra); `itemId` é a segunda; `rotulo` só aparece no log. */
export async function reservarEnvioPorTrava(trava: number, itemId: number, rotulo: string): Promise<ReservaDeEnvio> {
  const reserva = await reservar("geracao", trava, itemId, rotulo);
  return reserva === "sem-vaga" || reserva === "marca-ocupada" ? "indisponivel" : reserva;
}

/** A reserva do recebimento de um vídeo: a mesma coisa, na fila de vídeo, mais a trava da marca. `"sem-vaga"` é a fila cheia (nada foi tocado no banco). */
export async function reservarEnvioDeVideo(trava: number, itemId: number, rotulo: string, marca: TravaDaMarca): Promise<ReservaDeEnvio | "marca-ocupada" | "sem-vaga"> {
  const chave = `${marca.trava}:${marca.id}`;
  const itemEmCurso = marcasEmCurso.get(chave);
  if (itemEmCurso !== undefined) return itemEmCurso === itemId ? "ocupada" : "marca-ocupada";
  marcasEmCurso.set(chave, itemId);
  let reserva: Awaited<ReturnType<typeof reservar>> | undefined;
  try {
    reserva = await reservar("video", trava, itemId, rotulo, marca);
  } finally {
    if (typeof reserva !== "object") marcasEmCurso.delete(chave);
  }
  if (typeof reserva !== "object") return reserva;
  const { soltar } = reserva;
  let solta = false;
  return {
    soltar: async () => {
      if (solta) return;
      solta = true;
      try {
        await soltar();
      } finally {
        marcasEmCurso.delete(chave);
      }
    },
  };
}

async function reservar(fila: Fila, trava: number, itemId: number, rotulo: string, marca?: TravaDaMarca): Promise<ReservaDeEnvio | "marca-ocupada" | "sem-vaga"> {
  if (emCurso[fila] >= TETOS[fila]) {
    logger.warn({ itemId, emCurso: emCurso[fila] }, `${rotulo}: envios demais ao mesmo tempo, o painel precisa das conexoes`);
    return "sem-vaga";
  }
  emCurso[fila] += 1;
  let conexao;
  try {
    conexao = await getPool().connect();
  } catch (erro) {
    emCurso[fila] -= 1;
    logger.warn({ err: erro, itemId }, `${rotulo}: sem conexao para reservar o envio`);
    return "indisponivel";
  }
  // Um erro numa conexão emprestada sem ouvinte derrubaria o processo. O ouvinte sai na devolução, para não se acumular na conexão que volta ao pool.
  const ignorar = () => undefined;
  conexao.on("error", ignorar);
  let devolvida = false;
  const devolver = (destruir?: boolean) => {
    if (devolvida) return;
    devolvida = true;
    emCurso[fila] -= 1;
    conexao.off("error", ignorar);
    conexao.release(destruir);
  };
  try {
    const { rows } = await conexao.query<{ ok: boolean }>("select pg_try_advisory_lock($1, $2) as ok", [trava, itemId]);
    if (!rows[0]?.ok) {
      devolver();
      return "ocupada";
    }
    if (marca) {
      const daMarca = await conexao.query<{ ok: boolean }>("select pg_try_advisory_lock($1, $2) as ok", [marca.trava, marca.id]);
      if (!daMarca.rows[0]?.ok) {
        await conexao.query("select pg_advisory_unlock($1, $2)", [trava, itemId]);
        devolver();
        return "marca-ocupada";
      }
    }
  } catch (erro) {
    logger.warn({ err: erro, itemId }, `${rotulo}: nao foi possivel reservar o envio`);
    devolver(true);
    return "indisponivel";
  }
  return {
    soltar: async () => {
      try {
        await conexao.query("select pg_advisory_unlock($1, $2)", [trava, itemId]);
        if (marca) await conexao.query("select pg_advisory_unlock($1, $2)", [marca.trava, marca.id]);
        devolver();
      } catch {
        // Destruir a conexão solta a trava do mesmo jeito.
        devolver(true);
      }
    },
  };
}
