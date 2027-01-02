/**
 * `src/servicos/teto-de-fala.ts` contra o Postgres: o teto diário de segundos de fala transcrita por marca, que fica no banco (reiniciar não
 * zera) e segura pedidos juntos.
 */
import { and, eq } from "drizzle-orm";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";

import { db, getPool } from "@/db";
import { clientes, nichos, falaPorDia, user } from "@/db/schema";
import { encerrarFala, ErroFalasDemaisJuntas, ErroTetoDeFala, FALAS_JUNTAS_MAXIMAS, reservarFala } from "@/servicos/teto-de-fala";

import { resetarSchema } from "../../scripts/resetar-schema";

let proximo = 0;
async function criarMarca(): Promise<number> {
  proximo += 1;
  const id = `teto-de-fala-${proximo}`;
  await db().insert(user).values({ id, name: `[teste] ${id}`, email: `${id}@teste.invalido` });
  const [cliente] = await db().insert(clientes).values({ usuarioId: id, nome: "[teste] marca" }).returning();
  return cliente.id;
}

async function gasto(clienteId: number, data?: string): Promise<number[]> {
  const filtro = data ? and(eq(falaPorDia.clienteId, clienteId), eq(falaPorDia.data, data)) : eq(falaPorDia.clienteId, clienteId);
  return (await db().select().from(falaPorDia).where(filtro).orderBy(falaPorDia.data)).map((l) => l.segundos);
}

beforeAll(async () => {
  await resetarSchema(db());
  await db().insert(nichos).values({ slug: "teto-de-fala", nome: "[teste] Teto de fala" });
}, 30_000);

afterAll(async () => {
  await getPool().end();
});

afterEach(() => {
  vi.useRealTimers();
});

describe("reservarFala e encerrarFala", () => {
  it("reserva antes, acerta depois pelo que foi usado, e fica no banco", async () => {
    const marca = await criarMarca();

    const reserva = await reservarFala(marca, 120, { teto: 1_000 });
    expect(await gasto(marca)).toEqual([120]);

    await encerrarFala(reserva, 7);
    expect(await gasto(marca)).toEqual([7]);
  });

  it("devolve tudo quando nada foi usado", async () => {
    const marca = await criarMarca();
    const reserva = await reservarFala(marca, 120, { teto: 1_000 });

    await encerrarFala(reserva, 0);

    expect(await gasto(marca)).toEqual([0]);
  });

  it("o que passou do reservado entra inteiro na conta, mesmo acima do teto", async () => {
    const marca = await criarMarca();
    const reserva = await reservarFala(marca, 120, { teto: 300 });

    await encerrarFala(reserva, 3_600);

    expect(await gasto(marca)).toEqual([3_600]);
    await expect(reservarFala(marca, 1, { teto: 300 })).rejects.toThrow(ErroTetoDeFala);
  });

  it("pedidos juntos nunca reservam acima do teto", async () => {
    const marca = await criarMarca();

    const pedidos = await Promise.allSettled(Array.from({ length: FALAS_JUNTAS_MAXIMAS }, () => reservarFala(marca, 120, { teto: 360 })));

    const aceitos = pedidos.filter((p) => p.status === "fulfilled");
    const recusados = pedidos.filter((p) => p.status === "rejected");
    expect(aceitos).toHaveLength(3);
    expect(recusados.every((p) => (p as PromiseRejectedResult).reason instanceof ErroTetoDeFala)).toBe(true);
    expect(await gasto(marca)).toEqual([360]);
    for (const pedido of aceitos) await encerrarFala((pedido as PromiseFulfilledResult<Awaited<ReturnType<typeof reservarFala>>>).value, 0);
  });

  it("uma reserva maior que o teto nao entra nem no primeiro pedido do dia", async () => {
    const marca = await criarMarca();

    await expect(reservarFala(marca, 120, { teto: 100 })).rejects.toThrow(ErroTetoDeFala);

    expect(await gasto(marca)).toEqual([]);
  });

  it("no maximo tantos pedidos ao mesmo tempo por marca; encerrar libera a vaga", async () => {
    const marca = await criarMarca();
    const outra = await criarMarca();
    const reservas = [];
    for (let i = 0; i < FALAS_JUNTAS_MAXIMAS; i += 1) reservas.push(await reservarFala(marca, 1, { teto: 10_000 }));

    await expect(reservarFala(marca, 1, { teto: 10_000 })).rejects.toThrow(ErroFalasDemaisJuntas);
    await encerrarFala(await reservarFala(outra, 1, { teto: 10_000 }), 0);

    await encerrarFala(reservas.pop()!, 1);
    reservas.push(await reservarFala(marca, 1, { teto: 10_000 }));
    for (const reserva of reservas) await encerrarFala(reserva, 1);
  });

  it("uma recusa pelo teto nao ocupa vaga", async () => {
    const marca = await criarMarca();
    for (let i = 0; i < FALAS_JUNTAS_MAXIMAS + 2; i += 1) await expect(reservarFala(marca, 120, { teto: 100 })).rejects.toThrow(ErroTetoDeFala);

    const reserva = await reservarFala(marca, 50, { teto: 100 });

    await encerrarFala(reserva, 0);
  });

  it("a vaga vem antes de medir: com as vagas cheias, a medida nem roda", async () => {
    const marca = await criarMarca();
    const soltar: ((segundos: number) => void)[] = [];
    const medir = () => new Promise<number>((resolver) => soltar.push(resolver));
    const pedidos = Array.from({ length: FALAS_JUNTAS_MAXIMAS }, () => reservarFala(marca, medir, { teto: 10_000 }));
    const outra = vi.fn(async () => 1);

    await expect(reservarFala(marca, outra, { teto: 10_000 })).rejects.toThrow(ErroFalasDemaisJuntas);
    expect(outra).not.toHaveBeenCalled();

    await vi.waitFor(() => expect(soltar).toHaveLength(FALAS_JUNTAS_MAXIMAS));
    soltar.forEach((resolver) => resolver(1));
    for (const pedido of pedidos) await encerrarFala(await pedido, 0);
  });

  it("a medida falha: nada e reservado e a vaga volta", async () => {
    const marca = await criarMarca();
    for (let i = 0; i < FALAS_JUNTAS_MAXIMAS + 2; i += 1) {
      await expect(reservarFala(marca, () => Promise.reject(new Error("nao e audio")), { teto: 100 })).rejects.toThrow("nao e audio");
    }

    expect(await gasto(marca)).toEqual([]);
    await encerrarFala(await reservarFala(marca, async () => 7, { teto: 100 }), 7);
    expect(await gasto(marca)).toEqual([7]);
  });

  it("marca sem sobra no teto e recusada antes de medir o audio", async () => {
    const marca = await criarMarca();
    await encerrarFala(await reservarFala(marca, 95, { teto: 100 }), 95);
    const medir = vi.fn(async () => 1);

    // Sobram 5 s e o minimo cobrado e 10: nem chega a medir.
    await expect(reservarFala(marca, medir, { teto: 100, minimo: 10 })).rejects.toThrow(ErroTetoDeFala);
    // No teto exato, sem falar em minimo, tambem nao.
    await encerrarFala(await reservarFala(marca, 5, { teto: 100 }), 5);
    await expect(reservarFala(marca, medir, { teto: 100 })).rejects.toThrow(ErroTetoDeFala);
    expect(medir).not.toHaveBeenCalled();

    // Com folga, mede como sempre; as recusas nao prenderam vaga.
    for (let i = 0; i < FALAS_JUNTAS_MAXIMAS + 1; i += 1) await encerrarFala(await reservarFala(marca, medir, { teto: 200, minimo: 10 }), 0);
    expect(medir).toHaveBeenCalledTimes(FALAS_JUNTAS_MAXIMAS + 1);
    expect(await gasto(marca)).toEqual([100]);
  });

  it("o teto e por dia do Brasil, e o acerto volta para o dia da reserva", async () => {
    const marca = await criarMarca();
    vi.useFakeTimers({ toFake: ["Date"], now: new Date("2026-03-10T23:59:00-03:00") });
    const reserva = await reservarFala(marca, 120, { teto: 200 });
    vi.setSystemTime(new Date("2026-03-11T00:01:00-03:00"));

    const noDiaSeguinte = await reservarFala(marca, 120, { teto: 200 });
    await encerrarFala(reserva, 30);
    await encerrarFala(noDiaSeguinte, 40);

    expect(await gasto(marca, "2026-03-10")).toEqual([30]);
    expect(await gasto(marca, "2026-03-11")).toEqual([40]);
  });

  it("apagar a marca apaga o gasto dela", async () => {
    const marca = await criarMarca();
    await encerrarFala(await reservarFala(marca, 10, { teto: 100 }), 5);

    await db().delete(clientes).where(eq(clientes.id, marca));

    expect(await gasto(marca)).toEqual([]);
  });
});
