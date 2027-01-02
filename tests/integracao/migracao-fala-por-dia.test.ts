/**
 * Migração da tabela `fala_por_dia` (teto diário de transcrição por marca), contra o Postgres de teste: só cria uma tabela (um comando, nada em
 * tabela que já existe), não mexe em dado que já estava lá, e a volta (apagar a tabela e o registro da migração) desfaz e deixa aplicar de novo.
 */
import { readFile, rm } from "node:fs/promises";
import { join } from "node:path";

import { sql, type SQL } from "drizzle-orm";
import { migrate } from "drizzle-orm/node-postgres/migrator";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/log", () => ({ logger: { info: () => undefined, warn: () => undefined, error: () => undefined, debug: () => undefined, trace: () => undefined, fatal: () => undefined } }));

import { db, getPool } from "@/db";

import { resetarSchema } from "../../scripts/resetar-schema";

import { copiarMigracoesAte, journalDasMigracoes } from "./pasta-de-migracoes";

const TAG = "0134_fala-por-dia";
const anterior = process.env.MIGRATIONS_DIR;
let sem: string;
let ate: string;
let quando: number;

async function consultar(texto: SQL): Promise<Record<string, unknown>[]> {
  return (await db().execute(texto)).rows as Record<string, unknown>[];
}
const colunas = async () =>
  (await consultar(sql`select column_name from information_schema.columns where table_schema = 'public' and table_name = 'fala_por_dia' order by ordinal_position`)).map((l) => l.column_name);
const marcas = async () => consultar(sql`select to_jsonb(c) as dados from clientes c order by id`);
const aplicar = () => migrate(db(), { migrationsFolder: ate });
/** O plano de volta: o mesmo que entra em `deploy/volta/` (o `deploy/` está em outro PR aberto). */
const voltar = async () => {
  await getPool().query(`
    BEGIN;
    DROP TABLE IF EXISTS "fala_por_dia";
    DELETE FROM "drizzle"."__drizzle_migrations" WHERE "created_at" = ${quando};
    COMMIT;
  `);
};

beforeAll(async () => {
  const journal = await journalDasMigracoes();
  const posicao = journal.entries.findIndex((e) => e.tag === TAG);
  expect(posicao, "a migracao tem de estar no journal").toBeGreaterThan(0);
  quando = journal.entries[posicao].when;
  expect(quando).toBeGreaterThan(journal.entries[posicao - 1].when);
  sem = await copiarMigracoesAte(TAG, { incluir: false });
  ate = await copiarMigracoesAte(TAG, { incluir: true });
  process.env.MIGRATIONS_DIR = sem;
  await resetarSchema(db());
  if (anterior === undefined) delete process.env.MIGRATIONS_DIR;
  else process.env.MIGRATIONS_DIR = anterior;
  await db().execute(sql`insert into "user" (id, name, email) values ('mig-fala', 'mig', 'mig-fala@exemplo.teste')`);
  await db().execute(sql`insert into clientes (usuario_id, nome) values ('mig-fala', '[teste] antes da migracao')`);
}, 60_000);

afterAll(async () => {
  await Promise.all([rm(sem, { recursive: true, force: true }), rm(ate, { recursive: true, force: true })]);
  await resetarSchema(db());
  await getPool().end();
});

describe("migração do teto de fala", () => {
  it("o SQL é um único CREATE TABLE", async () => {
    const texto = (await readFile(join("drizzle", `${TAG}.sql`), "utf8")).trim();
    expect(texto.startsWith('CREATE TABLE "fala_por_dia" (')).toBe(true);
    expect(texto.match(/;/g)).toHaveLength(1);
    expect(texto).not.toMatch(/\b(ALTER|DROP|UPDATE|INSERT)\s+(TABLE|INTO)\b/i);
  });

  it("aplica sem mexer nas marcas, volta e aplica de novo", async () => {
    const antes = await marcas();
    expect(await colunas()).toEqual([]);

    await aplicar();
    expect(await colunas()).toEqual(["cliente_id", "data", "segundos", "atualizado_em"]);
    expect(await marcas()).toEqual(antes);

    await voltar();
    expect(await colunas()).toEqual([]);
    expect(await marcas()).toEqual(antes);

    await aplicar();
    expect(await colunas()).toHaveLength(4);
  });
});
