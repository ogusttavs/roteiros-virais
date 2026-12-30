/**
 * A ação "mandar um vídeo novo" da aba Edição com tudo de verdade atrás dela (o portão da cobrança e do teste, o serviço do servidor e o banco): a vaga do mês é gasta uma vez, repetir o pedido
 * devolve o mesmo vídeo, o roteiro de outra marca é negado, e o teto do teste não barra quem só repete o envio que já está aberto. A sessão e o Next são de mentira.
 */
import { and, eq, ne } from "drizzle-orm";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

const estado = vi.hoisted(() => ({
  sessao: null as null | { user: { id: string; email: string; role: string; name: string }; session: { userId: string }; verComo: null | object },
  refeitas: 0,
}));

vi.mock("next/headers", () => ({ cookies: async () => ({ set: () => undefined, get: () => undefined, delete: () => undefined }), headers: async () => new Headers() }));
vi.mock("next/cache", () => ({ revalidatePath: () => void estado.refeitas++ }));
vi.mock("@/lib/ver-como", async (importOriginal) => {
  const original = await importOriginal<typeof import("@/lib/ver-como")>();
  return { ...original, sessaoDoPainel: async () => estado.sessao, recusaDoVerComo: async () => null };
});
vi.mock("@/lib/log", () => ({ logger: { info: () => undefined, warn: () => undefined, error: () => undefined, debug: () => undefined, trace: () => undefined, fatal: () => undefined } }));

import { TETO_DO_TESTE } from "@/config/cadastro";
import { ENVIO_DA_EDICAO_PARADO_APOS_MS } from "@/config/edicao";
import { db, getPool } from "@/db";
import { cadastrosProprios, clientes, edicoes, membrosMarca, nichos, preferenciasUsuario, roteiros, user } from "@/db/schema";
import { hojeISO } from "@/lib/config";
import { usoDoMes } from "@/servicos/edicao";

import { resetarSchema } from "../../scripts/resetar-schema";

const { criarAction } = await import("@/app/(painel)/(completo)/edicao/acoes");

let marcaA: number;
let marcaB: number;
/** A marca que nasceu do cadastro sozinho: nela valem os tetos do teste. */
let marcaDoTeste: number;

async function criarPessoa(id: string, clienteId: number, papel: "dono" | "membro" = "dono"): Promise<void> {
  await db().insert(user).values({ id, name: id, email: `${id}@exemplo.teste`, role: "cliente", emailVerified: true });
  await db().insert(membrosMarca).values({ usuarioId: id, clienteId, papel });
  await db().insert(preferenciasUsuario).values({ usuarioId: id, aceitouTermosEm: new Date() });
}

function entrar(id: string): void {
  estado.sessao = { user: { id, email: `${id}@exemplo.teste`, role: "cliente", name: id }, session: { userId: id }, verComo: null };
}

async function criarRoteiro(clienteId: number): Promise<number> {
  const [r] = await db()
    .insert(roteiros)
    .values({
      clienteId,
      data: hojeISO(),
      tema: "tema",
      origem: "sugerido",
      objetivo: "alcance",
      conteudo: { titulo: "Roteiro", duracaoS: 40, gancho: "g", corpo: "c", fechamento: "f", chamadaFinal: "salve", cartoes: null, porQueAssim: [], cenas: [], ondeGravar: "aqui", edicao: { textoNaTela: [], ritmoDeCorte: "moderado", recursos: [], audio: null, referencia: null }, evidencias: [], semEvidencia: false, forcaEvidencia: null },
    })
    .returning({ id: roteiros.id });
  return r.id;
}

const pedido = (roteiroId: number, bytes = 1_000_000) => ({ videos: [{ nome: "take.mp4", duracaoS: 30, bytes }], roteiroId, pedido: { jeito: "nada" } });
const barradaPeloTeto = { digest: expect.stringContaining("/limite-do-teste?o=edicoes") };

async function contadas(clienteId: number): Promise<number> {
  return (await db().select({ id: edicoes.id }).from(edicoes).where(and(eq(edicoes.clienteId, clienteId), ne(edicoes.estado, "falhou")))).length;
}

beforeAll(async () => {
  await resetarSchema(db());
  const [nicho] = await db().insert(nichos).values({ slug: "aba-acoes", nome: "Aba ações", termos: [] }).returning();
  const perfis = { instagram: null, tiktok: null, youtube: null };
  const marcas = await db()
    .insert(clientes)
    .values(["A", "B", "do teste"].map((n) => ({ nome: `[teste] Marca ${n}`, nichoId: nicho.id, perfis })))
    .returning({ id: clientes.id });
  [marcaA, marcaB, marcaDoTeste] = marcas.map((m) => m.id);
  await criarPessoa("acao-a", marcaA);
  await criarPessoa("acao-b", marcaB);
  await criarPessoa("acao-teste", marcaDoTeste);
  await criarPessoa("acao-teste-2", marcaDoTeste, "membro");
  await db().insert(cadastrosProprios).values({ usuarioId: "acao-teste", clienteId: marcaDoTeste, termosVersao: "x" });
}, 180_000);

afterAll(async () => {
  vi.unstubAllEnvs();
  await getPool().end();
});

beforeEach(async () => {
  await db().delete(edicoes);
  await db().delete(roteiros);
  vi.stubEnv("EDICAO_ABA_ATIVA", "1");
  vi.stubEnv("EDICAO_ABA_EXEMPLO", "");
  estado.refeitas = 0;
});

describe("criarAction com o serviço de verdade", () => {
  it("gasta uma edição só: o mesmo pedido de novo devolve o mesmo vídeo", async () => {
    entrar("acao-a");
    const roteiro = await criarRoteiro(marcaA);

    const primeira = await criarAction(pedido(roteiro));
    const repetida = await criarAction(pedido(roteiro));

    expect(primeira).toMatchObject({ ok: true, dado: { videoId: expect.any(String) } });
    expect(repetida).toEqual(primeira);
    expect((await usoDoMes(marcaA)).usadas).toBe(1);
    expect(await db().select().from(edicoes)).toMatchObject([{ clienteId: marcaA, roteiroId: roteiro, criadaPor: "acao-a", estado: "subindo" }]);
    expect(estado.refeitas).toBe(2);
  });

  it("o roteiro de outra marca é negado como um que não existe, sem gastar", async () => {
    const daOutra = await criarRoteiro(marcaB);
    entrar("acao-a");

    const resposta = await criarAction(pedido(daOutra));

    expect(resposta).toMatchObject({ ok: false, codigo: "sem-roteiro" });
    expect(resposta).toEqual(await criarAction(pedido(2_000_000_000)));
    expect(await db().select().from(edicoes)).toEqual([]);
    expect(estado.refeitas).toBe(0);
  });
});

describe("o teto de vídeos do teste e o pedido repetido", () => {
  /** Deixa a marca do teste com todas as vagas menos uma usadas e abre a última pela ação. */
  async function abrirAUltima() {
    const usado = await criarRoteiro(marcaDoTeste);
    for (let i = 1; i < TETO_DO_TESTE.edicoes; i++) await db().insert(edicoes).values({ clienteId: marcaDoTeste, roteiroId: usado, estado: "pronta", tamanhoBytes: 10, tipoDoArquivo: "video/mp4" });
    entrar("acao-teste");
    const roteiro = await criarRoteiro(marcaDoTeste);
    const resposta = await criarAction(pedido(roteiro));
    expect(resposta).toMatchObject({ ok: true });
    return { roteiro, resposta };
  }

  it("a resposta se perdeu na última vaga: repetir devolve o mesmo vídeo, sem passar do teto", async () => {
    const { roteiro, resposta } = await abrirAUltima();

    expect(await criarAction(pedido(roteiro))).toEqual(resposta);

    expect(await contadas(marcaDoTeste)).toBe(TETO_DO_TESTE.edicoes);
  });

  it("só o envio repetido passa: outro roteiro, outro arquivo ou outra pessoa continuam barrados", async () => {
    const { roteiro } = await abrirAUltima();
    const outro = await criarRoteiro(marcaDoTeste);

    await expect(criarAction(pedido(outro))).rejects.toMatchObject(barradaPeloTeto);
    await expect(criarAction(pedido(roteiro, 1_000_001))).rejects.toMatchObject(barradaPeloTeto);
    entrar("acao-teste-2");
    await expect(criarAction(pedido(roteiro))).rejects.toMatchObject(barradaPeloTeto);

    expect(await contadas(marcaDoTeste)).toBe(TETO_DO_TESTE.edicoes);
  });

  it("depois que o arquivo começou a subir, ou quando o envio ficou parado, não é mais repetição", async () => {
    const { roteiro } = await abrirAUltima();
    const daUltima = and(eq(edicoes.clienteId, marcaDoTeste), eq(edicoes.roteiroId, roteiro));

    await db().update(edicoes).set({ estado: "enviando" }).where(daUltima);
    await expect(criarAction(pedido(roteiro))).rejects.toMatchObject(barradaPeloTeto);
    await db().update(edicoes).set({ estado: "subindo", atualizadaEm: new Date(Date.now() - ENVIO_DA_EDICAO_PARADO_APOS_MS - 60_000) }).where(daUltima);
    await expect(criarAction(pedido(roteiro))).rejects.toMatchObject(barradaPeloTeto);

    expect(await contadas(marcaDoTeste)).toBe(TETO_DO_TESTE.edicoes);
  });

  it("um pedido torto no teto é barrado, sem quebrar", async () => {
    await abrirAUltima();

    for (const torto of [null, { videos: [] }, pedido(99_999_999_999), pedido(1, 99_999_999_999)]) {
      await expect(criarAction(torto)).rejects.toMatchObject(barradaPeloTeto);
    }
  });
});
