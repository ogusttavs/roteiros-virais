/**
 * Migração 0132, a chave estrangeira composta: o BANCO recusa um arquivo cuja marca não é a da edição a que ele pertence, mesmo que o serviço erre. As duas chaves simples (a edição existe, a marca existe)
 * não bastam, porque cada uma, sozinha, aceita uma edição da marca A com um arquivo da marca B. Só a composta `(edicao_id, cliente_id)` contra `edicoes (id, cliente_id)` pega.
 */
import { randomUUID } from "node:crypto";

import { eq, sql } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/log", () => ({ logger: { info: () => undefined, warn: () => undefined, error: () => undefined, debug: () => undefined, trace: () => undefined, fatal: () => undefined } }));

import { db } from "@/db";
import { clientes, edicaoArquivos, edicoes, nichos, roteiros, user } from "@/db/schema";
import { nomeRelativoDoArquivoDaEdicao } from "@/edicao/arquivos";

import { resetarSchema } from "../../scripts/resetar-schema";

let marcaA: number;
let marcaB: number;
let edicaoA: number;

const CONTEUDO = { titulo: "t", duracaoS: 40, gancho: "g", corpo: "c", fechamento: "f", chamadaFinal: "x", cartoes: null, porQueAssim: [], cenas: [], ondeGravar: "aqui", edicao: { textoNaTela: [], ritmoDeCorte: "moderado", recursos: [], audio: null, referencia: null }, evidencias: [], semEvidencia: false, forcaEvidencia: null };

/** O código de erro do Postgres (o Drizzle embrulha o erro do `pg` em `cause`). */
const codigoDoErro = (erro: unknown): string | undefined => (erro as { code?: string; cause?: { code?: string } }).cause?.code ?? (erro as { code?: string }).code;

async function recusa(promessa: Promise<unknown>): Promise<string | undefined> {
  try {
    await promessa;
  } catch (erro) {
    return codigoDoErro(erro);
  }
  return undefined;
}

function arquivo(edicaoId: number, clienteId: number, ordem: number) {
  const id = randomUUID();
  return { id, edicaoId, clienteId, tipo: "take" as const, caminho: nomeRelativoDoArquivoDaEdicao("take", clienteId, id), tamanhoBytes: 10, estado: "guardado" as const, ordem, expiraEm: new Date("2026-12-16T00:00:00.000Z") };
}

beforeAll(async () => {
  await resetarSchema(db());
  const [nicho] = await db().insert(nichos).values({ slug: "marca-no-banco", nome: "Marca no banco", termos: [] }).returning();
  await db().insert(user).values([
    { id: "mnb-a", name: "A", email: "mnb-a@exemplo.teste", role: "cliente" },
    { id: "mnb-b", name: "B", email: "mnb-b@exemplo.teste", role: "cliente" },
  ]);
  const perfis = { instagram: null, tiktok: null, youtube: null };
  const marcas = await db()
    .insert(clientes)
    .values([
      { usuarioId: "mnb-a", nome: "[teste] Alfa", nichoId: nicho.id, perfis },
      { usuarioId: "mnb-b", nome: "[teste] Beta", nichoId: nicho.id, perfis },
    ])
    .returning();
  [marcaA, marcaB] = marcas.map((m) => m.id);
  const [r] = await db().insert(roteiros).values({ clienteId: marcaA, data: "2026-12-14", tema: "tema", origem: "sugerido", objetivo: "alcance", conteudo: CONTEUDO }).returning({ id: roteiros.id });
  [{ id: edicaoA }] = await db().insert(edicoes).values({ clienteId: marcaA, roteiroId: r.id, tamanhoBytes: 1000, tipoDoArquivo: "video/mp4" }).returning({ id: edicoes.id });
}, 180_000);

afterAll(async () => {
  await db().delete(edicaoArquivos);
});

describe("a marca do arquivo tem de ser a da edição, e quem garante é o banco", () => {
  it("o arquivo da mesma marca entra", async () => {
    await db().insert(edicaoArquivos).values(arquivo(edicaoA, marcaA, 1));
    expect(await db().select({ id: edicaoArquivos.id }).from(edicaoArquivos).where(eq(edicaoArquivos.edicaoId, edicaoA))).toHaveLength(1);
  });

  it("o arquivo da marca B ligado à edição da marca A é recusado (23503), com a edição e a marca existindo", async () => {
    expect(await recusa(db().insert(edicaoArquivos).values(arquivo(edicaoA, marcaB, 2)))).toBe("23503");
    expect(await db().select({ id: edicaoArquivos.id }).from(edicaoArquivos).where(eq(edicaoArquivos.clienteId, marcaB))).toEqual([]);
  });

  it("trocar a marca de um arquivo que já existe também é recusado, mesmo trocando o caminho junto", async () => {
    const [existente] = await db().select().from(edicaoArquivos).where(eq(edicaoArquivos.edicaoId, edicaoA));
    const caminho = nomeRelativoDoArquivoDaEdicao("take", marcaB, existente.id);
    expect(await recusa(db().update(edicaoArquivos).set({ clienteId: marcaB, caminho }).where(eq(edicaoArquivos.id, existente.id)))).toBe("23503");
  });

  it("mudar a marca de uma edição que tem arquivo é recusado", async () => {
    expect(await recusa(db().update(edicoes).set({ clienteId: marcaB }).where(eq(edicoes.id, edicaoA)))).toBe("23503");
  });

  it("a restrição existe com o nome e a regra combinados, e apagar a edição ainda leva os arquivos", async () => {
    const r = await db().execute(sql`select pg_get_constraintdef(oid) as def from pg_constraint where conname = 'edicao_arquivos_edicao_marca_fk'`);
    expect(String(r.rows[0]?.def)).toBe('FOREIGN KEY (edicao_id, cliente_id) REFERENCES edicoes(id, cliente_id) ON DELETE CASCADE');
    await db().delete(edicoes).where(eq(edicoes.id, edicaoA));
    expect(await db().select({ id: edicaoArquivos.id }).from(edicaoArquivos)).toEqual([]);
  });
});
