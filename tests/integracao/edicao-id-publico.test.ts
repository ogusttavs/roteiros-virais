/**
 * O id público da edição (R7: o que o navegador verá no lugar do número sequencial) e a busca por ele, que só acha a edição da marca da sessão (R1).
 */
import { eq } from "drizzle-orm";
import { beforeAll, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/log", () => ({ logger: { info: () => undefined, warn: () => undefined, error: () => undefined, debug: () => undefined, trace: () => undefined, fatal: () => undefined } }));

import { db, getPool } from "@/db";
import { clientes, edicoes, nichos, roteiros, user } from "@/db/schema";
import { idDaEdicaoPeloIdPublico } from "@/servicos/edicao-id-publico";

import { resetarSchema } from "../../scripts/resetar-schema";

const V4 = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
let marcaA: number;
let marcaB: number;
let a: { id: number; idPublico: string };
let b: { id: number; idPublico: string };

async function criarMarcaComEdicao(sufixo: string, nichoId: number): Promise<{ marca: number; edicao: { id: number; idPublico: string } }> {
  await db().insert(user).values({ id: `idp-${sufixo}`, name: sufixo, email: `idp-${sufixo}@exemplo.teste`, role: "cliente" });
  const [m] = await db()
    .insert(clientes)
    .values({ usuarioId: `idp-${sufixo}`, nome: `[teste] Marca ${sufixo}`, nichoId, perfis: { instagram: null, tiktok: null, youtube: null } })
    .returning();
  const [r] = await db()
    .insert(roteiros)
    .values({
      clienteId: m.id,
      data: "2026-12-14",
      tema: "tema",
      origem: "sugerido",
      objetivo: "alcance",
      conteudo: { titulo: "t", duracaoS: 40, gancho: "g", corpo: "c", fechamento: "f", chamadaFinal: "x", cartoes: null, porQueAssim: [], cenas: [], ondeGravar: "aqui", edicao: { textoNaTela: [], ritmoDeCorte: "moderado", recursos: [], audio: null, referencia: null }, evidencias: [], semEvidencia: false, forcaEvidencia: null },
    })
    .returning({ id: roteiros.id });
  const [e] = await db().insert(edicoes).values({ clienteId: m.id, roteiroId: r.id, tamanhoBytes: 1000, tipoDoArquivo: "video/mp4" }).returning({ id: edicoes.id, idPublico: edicoes.idPublico });
  return { marca: m.id, edicao: e };
}

beforeAll(async () => {
  await resetarSchema(db());
  const [nicho] = await db().insert(nichos).values({ slug: "id-publico", nome: "Id publico", termos: [] }).returning();
  const da = await criarMarcaComEdicao("a", nicho.id);
  const db_ = await criarMarcaComEdicao("b", nicho.id);
  [marcaA, a, marcaB, b] = [da.marca, da.edicao, db_.marca, db_.edicao];
}, 180_000);

describe("idDaEdicaoPeloIdPublico", () => {
  it("cada edição nasce com um UUID v4 próprio", () => {
    expect(a.idPublico).toMatch(V4);
    expect(b.idPublico).toMatch(V4);
    expect(a.idPublico).not.toBe(b.idPublico);
  });

  it("o dono acha o número da própria edição", async () => {
    expect(await idDaEdicaoPeloIdPublico(marcaA, a.idPublico)).toBe(a.id);
    expect(await idDaEdicaoPeloIdPublico(marcaB, b.idPublico)).toBe(b.id);
  });

  it("outra marca e um id que não existe recebem a mesma resposta: null", async () => {
    expect(await idDaEdicaoPeloIdPublico(marcaB, a.idPublico)).toBeNull();
    expect(await idDaEdicaoPeloIdPublico(marcaA, b.idPublico)).toBeNull();
    expect(await idDaEdicaoPeloIdPublico(marcaA, "11111111-1111-4111-8111-111111111111")).toBeNull();
  });

  it("id mal formado e marca mal formada dão null sem tocar no banco", async () => {
    const consulta = vi.spyOn(getPool(), "query");
    try {
      const idsRuins = [a.idPublico.toUpperCase(), `{${a.idPublico}}`, a.idPublico.replaceAll("-", ""), `${a.idPublico} `, `${a.idPublico}\n`, `${a.idPublico}' or '1'='1`, "'; drop table edicoes; --", "../x", "", String(a.id), a.id, null, undefined, [a.idPublico]];
      for (const ruim of idsRuins) expect(await idDaEdicaoPeloIdPublico(marcaA, ruim as never), String(ruim)).toBeNull();
      for (const ruim of [0, -1, 1.5, Number.NaN, 2 ** 31, String(marcaA), null, undefined]) expect(await idDaEdicaoPeloIdPublico(ruim as never, a.idPublico), String(ruim)).toBeNull();
      expect(consulta).not.toHaveBeenCalled();
      // O controle do próprio teste: um pedido bem formado passa por este espião.
      expect(await idDaEdicaoPeloIdPublico(marcaA, a.idPublico)).toBe(a.id);
      expect(consulta).toHaveBeenCalledTimes(1);
    } finally {
      consulta.mockRestore();
    }
    expect((await db().select({ id: edicoes.id }).from(edicoes).where(eq(edicoes.clienteId, marcaA))).length).toBe(1);
  });
});
