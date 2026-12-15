/**
 * R4, migração das avaliações anteriores: contra o Postgres de teste, prova que ela só acrescenta uma coluna com padrão, que o briefing de antes continua igual e que o plano de volta
 * (o mesmo arquivo que um operador roda) desfaz e deixa aplicar de novo.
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

const TAG = "0131_avaliacoes-anteriores";
const anterior = process.env.MIGRATIONS_DIR;
let sem: string;
let ate: string;
let quando: number;

async function consultar(texto: SQL): Promise<Record<string, unknown>[]> {
  return (await db().execute(texto)).rows as Record<string, unknown>[];
}
const coluna = async () =>
  consultar(sql`select data_type, is_nullable, column_default from information_schema.columns where table_schema = 'public' and table_name = 'briefings' and column_name = 'avaliacoes_anteriores'`);
const linhaSemANova = async () => (await consultar(sql`select to_jsonb(b) - 'avaliacoes_anteriores' as dados from briefings b order by id`)).map((l) => l.dados);
const aplicar = () => migrate(db(), { migrationsFolder: ate });
const voltar = async () => {
  const texto = await readFile(join("deploy", "volta", `${TAG}.sql`), "utf8");
  await getPool().query(texto);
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
  await db().execute(sql`insert into "user" (id, name, email) values ('mig-r4', 'mig', 'mig-r4@exemplo.teste')`);
  await db().execute(sql`insert into clientes (usuario_id, nome) values ('mig-r4', '[teste] antes da migracao')`);
  await db().execute(sql`insert into briefings (cliente_id, respostas) select id, '{"p1":"resposta antiga"}'::jsonb from clientes where usuario_id = 'mig-r4'`);
}, 60_000);

afterAll(async () => {
  await Promise.all([rm(sem, { recursive: true, force: true }), rm(ate, { recursive: true, force: true })]);
  await resetarSchema(db());
  await getPool().end();
});

describe("migração das avaliações anteriores", () => {
  it("o SQL só acrescenta uma coluna com valor padrão", async () => {
    const texto = (await readFile(join("drizzle", `${TAG}.sql`), "utf8")).trim();
    expect(texto).toBe(`ALTER TABLE "briefings" ADD COLUMN "avaliacoes_anteriores" jsonb DEFAULT '{}'::jsonb NOT NULL;`);
  });

  it("aplica sem mexer no briefing que já existia, volta pelo plano escrito e aplica de novo", async () => {
    const antes = await linhaSemANova();
    expect(await coluna()).toEqual([]);

    await aplicar();
    expect(await coluna()).toEqual([{ data_type: "jsonb", is_nullable: "NO", column_default: "'{}'::jsonb" }]);
    expect(await linhaSemANova()).toEqual(antes);
    expect(await consultar(sql`select avaliacoes_anteriores as v from briefings`)).toEqual([{ v: {} }]);

    await voltar();
    expect(await coluna()).toEqual([]);
    expect(await linhaSemANova()).toEqual(antes);
    expect(await consultar(sql`select 1 from drizzle.__drizzle_migrations where created_at = ${quando}`)).toEqual([]);

    await aplicar();
    expect(await coluna()).toHaveLength(1);
  });

  it("a volta recusa quando há migração mais nova aplicada", async () => {
    await db().execute(sql`insert into drizzle.__drizzle_migrations (hash, created_at) values ('mais-nova', ${quando + 1})`);
    await expect(voltar()).rejects.toThrow("mais nova");
    await db().execute(sql`rollback`);
    expect(await coluna()).toHaveLength(1);
  });
});
