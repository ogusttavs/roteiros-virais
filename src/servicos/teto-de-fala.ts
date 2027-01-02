/**
 * Teto diário de segundos de fala transcrita por marca. A Groq cobra por segundo de áudio e o navegador declara a duração que quiser, então a
 * conta não usa o declarado: o servidor mede o áudio antes (`jobs/decodificar-fala.ts`), reserva essa duração, acerta pelo que a Groq ouviu e
 * devolve se a chamada falhar. Fica no banco, para um reinício não zerar, e a reserva é uma só escrita com a condição junto, para pedidos ao mesmo
 * tempo não passarem do teto.
 *
 * Há também um máximo de pedidos ao mesmo tempo por marca (em memória, o aplicativo é um processo só), que vale desde antes de decodificar:
 * uma marca não põe mais que esse tanto de ffmpeg para rodar junto.
 */
import { and, eq, sql } from "drizzle-orm";

import { db } from "@/db";
import { falaPorDia } from "@/db/schema";
import { config, hojeISO } from "@/lib/config";

/** O teto do dia foi atingido (ou a reserva não cabe no que sobra). */
export class ErroTetoDeFala extends Error {}
/** A marca já tem o máximo de falas sendo ouvidas agora. */
export class ErroFalasDemaisJuntas extends Error {}

/** A tela manda a prévia em pedaços de 5 s e a fala inteira no fim; duas pessoas gravando ao mesmo tempo ficam bem abaixo disto. */
export const FALAS_JUNTAS_MAXIMAS = 6;
/** A prévia não ocupa as duas últimas vagas: com a Groq lenta os pedaços se acumulam, e a fala definitiva não pode perder o lugar para um deles (M4, item 0b). */
export const PREVIAS_JUNTAS_MAXIMAS = FALAS_JUNTAS_MAXIMAS - 2;

export type ReservaDeFala = { clienteId: number; data: string; segundos: number };

const emAndamento = new Map<number, number>();

function ocuparVaga(clienteId: number, previa: boolean): void {
  const agora = emAndamento.get(clienteId) ?? 0;
  if (agora >= (previa ? PREVIAS_JUNTAS_MAXIMAS : FALAS_JUNTAS_MAXIMAS)) throw new ErroFalasDemaisJuntas("muitas falas ao mesmo tempo nesta marca.");
  emAndamento.set(clienteId, agora + 1);
}

function liberarVaga(clienteId: number): void {
  const resta = (emAndamento.get(clienteId) ?? 1) - 1;
  if (resta > 0) emAndamento.set(clienteId, resta);
  else emAndamento.delete(clienteId);
}

async function gastoDeHoje(clienteId: number): Promise<number> {
  const [linha] = await db()
    .select({ segundos: falaPorDia.segundos })
    .from(falaPorDia)
    .where(and(eq(falaPorDia.clienteId, clienteId), eq(falaPorDia.data, hojeISO())));
  return linha?.segundos ?? 0;
}

/**
 * Separa `segundos` do teto de hoje antes de gastar. Quem chama encerra a reserva sempre (`encerrarFala`), dando certo ou não. `segundos` pode vir
 * como função: ela roda com a vaga já ocupada (é onde a fala é decodificada e medida), e a vaga volta se ela falhar. Marca sem sobra nem para o
 * `minimo` que se cobra é recusada antes de a função rodar, para não gastar processador com quem não pode transcrever.
 */
export async function reservarFala(
  clienteId: number,
  segundosOuMedir: number | (() => Promise<number>),
  { teto = config.transcricao.falaSegundosPorDia, previa = false, minimo = 1 }: { teto?: number; previa?: boolean; minimo?: number } = {},
): Promise<ReservaDeFala> {
  ocuparVaga(clienteId, previa);
  try {
    let segundos: number;
    if (typeof segundosOuMedir === "function") {
      if ((await gastoDeHoje(clienteId)) + minimo > teto) throw new ErroTetoDeFala("teto de fala do dia atingido.");
      segundos = await segundosOuMedir();
    } else {
      segundos = segundosOuMedir;
    }
    // A primeira linha do dia entra sem a condição do `setWhere`: a conta contra o teto vem antes.
    if (segundos > teto) throw new ErroTetoDeFala("teto de fala do dia atingido.");
    const data = hojeISO();
    const linhas = await db()
      .insert(falaPorDia)
      .values({ clienteId, data, segundos })
      .onConflictDoUpdate({
        target: [falaPorDia.clienteId, falaPorDia.data],
        set: { segundos: sql`${falaPorDia.segundos} + ${segundos}`, atualizadoEm: new Date() },
        setWhere: sql`${falaPorDia.segundos} + ${segundos} <= ${teto}`,
      })
      .returning({ segundos: falaPorDia.segundos });
    if (linhas.length === 0) throw new ErroTetoDeFala("teto de fala do dia atingido.");
    return { clienteId, data, segundos };
  } catch (erro) {
    liberarVaga(clienteId);
    throw erro;
  }
}

/** Troca o reservado pelo que foi usado de verdade (0 devolve tudo), no dia da reserva. */
export async function encerrarFala(reserva: ReservaDeFala, segundosUsados: number): Promise<void> {
  try {
    const diferenca = segundosUsados - reserva.segundos;
    if (diferenca === 0) return;
    await db()
      .update(falaPorDia)
      .set({ segundos: sql`greatest(0, ${falaPorDia.segundos} + ${diferenca})`, atualizadoEm: new Date() })
      .where(and(eq(falaPorDia.clienteId, reserva.clienteId), eq(falaPorDia.data, reserva.data)));
  } finally {
    liberarVaga(reserva.clienteId);
  }
}
