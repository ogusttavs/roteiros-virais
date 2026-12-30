/**
 * O teto de 3 vídeos do teste grátis com pedidos ao mesmo tempo, pelas duas portas (a aba Edição e `POST /api/edicao`). O portão conta antes e fora da trava da marca; quem segura o teto quando
 * chegam vários pedidos juntos é a conferência dentro de `iniciarEdicao`. Achado 1 da revisão adversária de 30/12/2026. A sessão e o Next são de mentira.
 */
import { and, eq, ne } from "drizzle-orm";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

const estado = vi.hoisted(() => ({
  sessao: null as null | { user: { id: string; email: string; role: string; name: string }; session: { userId: string }; verComo: null | object },
}));

vi.mock("next/headers", () => ({ cookies: async () => ({ set: () => undefined, get: () => undefined, delete: () => undefined }), headers: async () => new Headers() }));
vi.mock("next/cache", () => ({ revalidatePath: () => undefined }));
vi.mock("@/lib/ver-como", async (importOriginal) => {
  const original = await importOriginal<typeof import("@/lib/ver-como")>();
  return { ...original, sessaoDoPainel: async () => estado.sessao, recusaDoVerComo: async () => null, modoVerComoLigado: async () => false };
});
vi.mock("@/lib/sessao", () => ({ sessaoAtual: async () => estado.sessao }));
vi.mock("@/lib/log", () => ({ logger: { info: () => undefined, warn: () => undefined, error: () => undefined, debug: () => undefined, trace: () => undefined, fatal: () => undefined } }));

import { TETO_DO_TESTE } from "@/config/cadastro";
import { db, getPool } from "@/db";
import { cadastrosProprios, clientes, edicoes, membrosMarca, nichos, preferenciasUsuario, roteiros, user } from "@/db/schema";
import { hojeISO } from "@/lib/config";
import { textosCadastro } from "@/textos/cadastro";

import { resetarSchema } from "../../scripts/resetar-schema";

const { POST: abrirPelaTelaDeHoje } = await import("@/app/api/edicao/route");
const { criarAction } = await import("@/app/(painel)/(completo)/edicao/acoes");

/** A marca que nasceu do cadastro sozinho: nela valem os tetos do teste. */
let marcaDoTeste: number;
/** Cadastro próprio, mas com cortesia: fora dos tetos. */
let marcaComCortesia: number;

async function criarPessoa(id: string, clienteId: number): Promise<void> {
  await db().insert(user).values({ id, name: id, email: `${id}@exemplo.teste`, role: "cliente", emailVerified: true });
  await db().insert(membrosMarca).values({ usuarioId: id, clienteId, papel: "dono" });
  await db().insert(preferenciasUsuario).values({ usuarioId: id, aceitouTermosEm: new Date() });
  await db().insert(cadastrosProprios).values({ usuarioId: id, clienteId, termosVersao: "x" });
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

/** Duas das três vagas já gastas, e `quantos` roteiros de hoje ainda sem vídeo. */
async function naUltimaVaga(clienteId: number, quantos: number): Promise<number[]> {
  const usado = await criarRoteiro(clienteId);
  for (let i = 0; i < TETO_DO_TESTE.edicoes - 1; i++) await db().insert(edicoes).values({ clienteId, roteiroId: usado, estado: "pronta", tamanhoBytes: 10, tipoDoArquivo: "video/mp4" });
  const novos: number[] = [];
  for (let i = 0; i < quantos; i++) novos.push(await criarRoteiro(clienteId));
  return novos;
}

/** Aquece 8 conexões do pool: sem isso só o primeiro pedido tem conexão pronta, os outros esperam a deles e a corrida não aparece. */
async function aquecerOPool(): Promise<void> {
  await Promise.all(Array.from({ length: 8 }, () => getPool().query("select pg_sleep(0.05)")));
}

const pedido = (roteiroId: number) => ({ videos: [{ nome: "take.mp4", duracaoS: 30, bytes: 1_000_000 }], roteiroId, pedido: { jeito: "nada" } });
const paraOLimiteDoTeste = { digest: expect.stringContaining("/limite-do-teste?o=edicoes") };

function pedirPelaTelaDeHoje(roteiroId: number) {
  return abrirPelaTelaDeHoje(
    new Request("http://localhost/api/edicao", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ roteiroId, tamanhoBytes: 1_000_000, tipoDoArquivo: "video/mp4", nomeDoArquivo: "take.mp4" }),
    }),
  );
}

async function contadas(clienteId: number): Promise<number> {
  return (await db().select({ id: edicoes.id }).from(edicoes).where(and(eq(edicoes.clienteId, clienteId), ne(edicoes.estado, "falhou")))).length;
}

beforeAll(async () => {
  await resetarSchema(db());
  const [nicho] = await db().insert(nichos).values({ slug: "teto-do-teste", nome: "Teto do teste", termos: [] }).returning();
  const perfis = { instagram: null, tiktok: null, youtube: null };
  const marcas = await db()
    .insert(clientes)
    .values([
      { nome: "[teste] Marca do teste", nichoId: nicho.id, perfis },
      { nome: "[teste] Marca com cortesia", nichoId: nicho.id, perfis, cortesia: true },
    ])
    .returning({ id: clientes.id });
  [marcaDoTeste, marcaComCortesia] = marcas.map((m) => m.id);
  await criarPessoa("teto-teste", marcaDoTeste);
  await criarPessoa("teto-cortesia", marcaComCortesia);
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
});

describe("o teto de vídeos do teste grátis com pedidos ao mesmo tempo", () => {
  it("pela aba, cinco pedidos juntos na última vaga: um entra e os outros vão para o limite do teste", async () => {
    entrar("teto-teste");
    const novos = await naUltimaVaga(marcaDoTeste, 5);
    await aquecerOPool();

    const respostas = await Promise.allSettled(novos.map((r) => criarAction(pedido(r))));

    expect(respostas.filter((r) => r.status === "fulfilled" && (r.value as { ok: boolean }).ok)).toHaveLength(1);
    const barrados = respostas.flatMap((r) => (r.status === "rejected" ? [r.reason as object] : []));
    expect(barrados).toHaveLength(4);
    for (const motivo of barrados) expect(motivo).toMatchObject(paraOLimiteDoTeste);
    expect(await contadas(marcaDoTeste)).toBe(TETO_DO_TESTE.edicoes);
  });

  it("pela tela de hoje (POST /api/edicao): um entra e os outros recebem 402 com a frase de sempre", async () => {
    entrar("teto-teste");
    const novos = await naUltimaVaga(marcaDoTeste, 5);
    await aquecerOPool();

    const respostas = await Promise.all(novos.map((r) => pedirPelaTelaDeHoje(r)));

    expect(respostas.map((r) => r.status).sort()).toEqual([200, 402, 402, 402, 402]);
    for (const recusada of respostas.filter((r) => r.status === 402)) expect(await recusada.json()).toMatchObject({ erro: textosCadastro.limiteDoTesteCurto });
    expect(await contadas(marcaDoTeste)).toBe(TETO_DO_TESTE.edicoes);
  });

  it("o mesmo pedido cinco vezes juntas na última vaga: as cinco recebem o mesmo vídeo", async () => {
    entrar("teto-teste");
    const [roteiro] = await naUltimaVaga(marcaDoTeste, 1);
    await aquecerOPool();

    const respostas = await Promise.all(Array.from({ length: 5 }, () => criarAction(pedido(roteiro))));

    const ids = respostas.map((r) => (r as { ok: true; dado: { videoId: string } }).dado.videoId);
    expect(new Set(ids).size).toBe(1);
    expect(await contadas(marcaDoTeste)).toBe(TETO_DO_TESTE.edicoes);
  });

  it("marca com cortesia não tem teto: os cinco entram", async () => {
    entrar("teto-cortesia");
    const novos = await naUltimaVaga(marcaComCortesia, 5);
    await aquecerOPool();

    const respostas = await Promise.all(novos.map((r) => pedirPelaTelaDeHoje(r)));

    expect(respostas.map((r) => r.status)).toEqual([200, 200, 200, 200, 200]);
  });
});
