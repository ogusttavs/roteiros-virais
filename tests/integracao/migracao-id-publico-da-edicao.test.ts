/**
 * Migração 0132 (id público da edição): prova, contra o Postgres de teste e nunca contra produção, que ela
 *  1. só acrescenta a coluna `edicoes.id_publico`, os dois índices únicos e a chave estrangeira composta (arquivo e edição da mesma marca), com uma conferência que para com mensagem clara se houver dado torto;
 *  2. dá um UUID v4 próprio a cada edição que já existia, sem mudar mais nada na linha, e o código de antes continua gravando sem saber da coluna;
 *  3. volta atrás pelo plano escrito (`deploy/volta/0132_id-publico-da-edicao.sql`) e pode ser aplicada de novo;
 *  4. e que os planos de volta recusam rodar fora de ordem (a 0131 com a 0132 aplicada).
 */
import { readFile, rm } from "node:fs/promises";
import { join } from "node:path";

import { sql, type SQL } from "drizzle-orm";
import { migrate } from "drizzle-orm/node-postgres/migrator";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/log", () => ({ logger: { info: () => undefined, warn: () => undefined, error: () => undefined, debug: () => undefined, trace: () => undefined, fatal: () => undefined } }));

import { db, getPool } from "@/db";
import { clientes, nichos, roteiros, user } from "@/db/schema";

import { resetarSchema } from "../../scripts/resetar-schema";

import { copiarMigracoesAte, journalDasMigracoes } from "./pasta-de-migracoes";

const TAG = "0132_id-publico-da-edicao";
const TAG_ANTERIOR = "0131_arquivos-da-edicao";
const V4 = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
const anteriorMigracoes = process.env.MIGRATIONS_DIR;
let pastaSemA0132: string;
let pastaAteA0132: string;
let marca: number;
let roteiro: number;
let quandoDaMigracao: number;
let quandoDaAnterior: number;

type Linha = Record<string, unknown>;
async function consultar(texto: SQL): Promise<Linha[]> {
  const r = await db().execute(texto);
  return r.rows as Linha[];
}

async function migracoesAplicadas(): Promise<number> {
  const [r] = await consultar(sql`select count(*)::int as total from drizzle.__drizzle_migrations`);
  return Number(r.total);
}

async function temColuna(): Promise<boolean> {
  const linhas = await consultar(sql`select 1 from information_schema.columns where table_schema = 'public' and table_name = 'edicoes' and column_name = 'id_publico'`);
  return linhas.length === 1;
}

/** Todas as linhas como o banco as guarda, menos a coluna nova. */
async function linhasSemAColunaNova(): Promise<unknown[]> {
  return (await consultar(sql`select to_jsonb(e) - 'id_publico' as dados from edicoes e order by e.id`)).map((l) => l.dados);
}

async function idsPublicos(): Promise<string[]> {
  return (await consultar(sql`select id_publico::text as id_publico from edicoes order by id`)).map((l) => String(l.id_publico));
}

async function inserirComoOCodigoDeAntes(): Promise<number> {
  const [r] = await consultar(sql`insert into edicoes (cliente_id, roteiro_id, tamanho_bytes, tipo_do_arquivo) values (${marca}, ${roteiro}, 5, 'video/mp4') returning id`);
  return Number(r.id);
}

/** Roda um plano de volta como o `psql -v ON_ERROR_STOP=1` faria: numa conexão só, que é desfeita se der erro. */
async function rodarVolta(tag: string): Promise<void> {
  const texto = await readFile(join("deploy", "volta", `${tag}.sql`), "utf8");
  const conexao = await getPool().connect();
  try {
    await conexao.query(texto);
  } catch (erro) {
    await conexao.query("ROLLBACK");
    throw erro;
  } finally {
    conexao.release();
  }
}

beforeAll(async () => {
  const journal = await journalDasMigracoes();
  const posicao = journal.entries.findIndex((e) => e.tag === TAG);
  expect(posicao, "a 0132 tem de estar no journal").toBeGreaterThan(0);
  expect(journal.entries[posicao - 1].tag).toBe(TAG_ANTERIOR);
  quandoDaMigracao = journal.entries[posicao].when;
  quandoDaAnterior = journal.entries[posicao - 1].when;
  expect(quandoDaMigracao, "o `when` da 0132 tem de ser maior que o da 0131 (o migrador só aplica o que é mais novo)").toBeGreaterThan(quandoDaAnterior);
  pastaSemA0132 = await copiarMigracoesAte(TAG, { incluir: false });
  pastaAteA0132 = await copiarMigracoesAte(TAG, { incluir: true });

  process.env.MIGRATIONS_DIR = pastaSemA0132;
  await resetarSchema(db());
  if (anteriorMigracoes === undefined) delete process.env.MIGRATIONS_DIR;
  else process.env.MIGRATIONS_DIR = anteriorMigracoes;

  const [nicho] = await db().insert(nichos).values({ slug: "migracao-0132", nome: "Migracao 0132", termos: [] }).returning();
  await db().insert(user).values({ id: "mig2-dono", name: "Dono", email: "mig2-dono@exemplo.teste", role: "cliente" });
  const [m] = await db()
    .insert(clientes)
    .values({ usuarioId: "mig2-dono", nome: "[teste] Marca da migracao 0132", nichoId: nicho.id, perfis: { instagram: null, tiktok: null, youtube: null } })
    .returning();
  marca = m.id;
  const [r] = await db()
    .insert(roteiros)
    .values({
      clienteId: marca,
      data: "2026-12-14",
      tema: "tema",
      origem: "sugerido",
      objetivo: "alcance",
      conteudo: { titulo: "t", duracaoS: 40, gancho: "g", corpo: "c", fechamento: "f", chamadaFinal: "x", cartoes: null, porQueAssim: [], cenas: [], ondeGravar: "aqui", edicao: { textoNaTela: [], ritmoDeCorte: "moderado", recursos: [], audio: null, referencia: null }, evidencias: [], semEvidencia: false, forcaEvidencia: null },
    })
    .returning({ id: roteiros.id });
  roteiro = r.id;
}, 180_000);

afterAll(async () => {
  if (anteriorMigracoes === undefined) delete process.env.MIGRATIONS_DIR;
  else process.env.MIGRATIONS_DIR = anteriorMigracoes;
  await resetarSchema(db());
  await rm(pastaSemA0132, { recursive: true, force: true });
  await rm(pastaAteA0132, { recursive: true, force: true });
}, 180_000);

describe("o arquivo da migração 0132", () => {
  it("só acrescenta a coluna, os índices únicos, a conferência de dado torto e a chave estrangeira composta (nesta ordem)", async () => {
    const texto = await readFile(join("drizzle", `${TAG}.sql`), "utf8");
    const comandos = texto
      .split("--> statement-breakpoint")
      .map((c) => c.trim().replace(/;$/, ""))
      .filter((c) => c !== "");
    expect(comandos.map((c) => c.split(/\s+/).slice(0, 4).join(" "))).toEqual(["ALTER TABLE \"edicoes\" ADD", "CREATE UNIQUE INDEX \"edicoes_id_publico\"", "CREATE UNIQUE INDEX \"edicoes_id_cliente\"", "DO $$ DECLARE tortas", "ALTER TABLE \"edicao_arquivos\" ADD"]);
    expect(comandos[0]).toBe('ALTER TABLE "edicoes" ADD COLUMN "id_publico" uuid DEFAULT gen_random_uuid() NOT NULL');
    expect(comandos[1]).toBe('CREATE UNIQUE INDEX "edicoes_id_publico" ON "edicoes" USING btree ("id_publico")');
    expect(comandos[2]).toBe('CREATE UNIQUE INDEX "edicoes_id_cliente" ON "edicoes" USING btree ("id","cliente_id")');
    expect(comandos[4]).toMatch(/^ALTER TABLE "edicao_arquivos" ADD CONSTRAINT "edicao_arquivos_edicao_marca_fk" FOREIGN KEY \("edicao_id","cliente_id"\) REFERENCES "public"\."edicoes"\("id","cliente_id"\) ON DELETE cascade/);
  });

  it("o plano de volta escrito aponta para a mesma data do journal", async () => {
    const volta = await readFile(join("deploy", "volta", `${TAG}.sql`), "utf8");
    expect(volta).toContain(`"created_at" = ${quandoDaMigracao}`);
    expect(volta).toMatch(/PRIMEIRO suba a imagem anterior/);
  });
});

describe("a migração contra um banco que está no ponto da 0131", () => {
  let antesDaMigracao: number;
  let linhasAntigas: unknown[];

  it("antes: a coluna não existe e já há edições antigas", async () => {
    expect(await temColuna()).toBe(false);
    antesDaMigracao = await migracoesAplicadas();
    for (let i = 0; i < 3; i++) await inserirComoOCodigoDeAntes();
    linhasAntigas = await linhasSemAColunaNova();
    expect(linhasAntigas).toHaveLength(3);
  });

  it("com um arquivo de marca diferente da edição, a migração PARA com a mensagem e desfaz tudo (nada fica pela metade)", async () => {
    const [outra] = await consultar(sql`insert into clientes (usuario_id, nome, nicho_id, perfis) select 'mig2-dono', '[teste] Outra marca 0132', nicho_id, perfis from clientes where id = ${marca} returning id`);
    const [e] = await consultar(sql`select id from edicoes order by id limit 1`);
    const uuid = "00000000-0000-4000-8000-000000000001";
    await db().execute(sql`insert into edicao_arquivos (id, edicao_id, cliente_id, tipo, caminho, tamanho_bytes, estado, ordem, expira_em) values (${uuid}::uuid, ${e.id}, ${outra.id}, 'take', ${`take/m${outra.id}/${uuid}.video`}, 10, 'guardado', 1, now())`);
    await expect(migrate(db(), { migrationsFolder: pastaAteA0132 })).rejects.toMatchObject({ cause: { message: expect.stringMatching(/migracao 0132 parada: 1 arquivo/) } });
    expect(await temColuna()).toBe(false);
    expect(await migracoesAplicadas()).toBe(antesDaMigracao);
    expect(await consultar(sql`select 1 from pg_indexes where indexname = 'edicoes_id_cliente'`)).toEqual([]);
    const conferencia = await consultar(sql`select a.id from edicao_arquivos a left join edicoes e on e.id = a.edicao_id where e.id is null or e.cliente_id <> a.cliente_id`);
    expect(conferencia).toHaveLength(1);
    await db().execute(sql`delete from edicao_arquivos`);
    await db().execute(sql`delete from clientes where id = ${outra.id}`);
  });

  it("depois de migrar: cada edição antiga ganha o seu UUID v4, o resto da linha fica igual, e o índice é único", async () => {
    await migrate(db(), { migrationsFolder: pastaAteA0132 });
    expect(await migracoesAplicadas()).toBe(antesDaMigracao + 1);
    expect(await linhasSemAColunaNova()).toEqual(linhasAntigas);
    const ids = await idsPublicos();
    expect(ids).toHaveLength(3);
    for (const id of ids) expect(id).toMatch(V4);
    expect(new Set(ids).size).toBe(3);

    const [coluna] = await consultar(sql`select data_type, is_nullable, column_default from information_schema.columns where table_name = 'edicoes' and column_name = 'id_publico'`);
    expect(coluna).toEqual({ data_type: "uuid", is_nullable: "NO", column_default: "gen_random_uuid()" });
    const [indice] = await consultar(sql`select indexdef from pg_indexes where tablename = 'edicoes' and indexname = 'edicoes_id_publico'`);
    expect(String(indice.indexdef)).toMatch(/^CREATE UNIQUE INDEX .*\(id_publico\)$/);
    await expect(db().execute(sql`update edicoes set id_publico = ${ids[0]}::uuid where id_publico = ${ids[1]}::uuid`)).rejects.toMatchObject({ cause: { code: "23505" } });
    const [fk] = await consultar(sql`select pg_get_constraintdef(oid) as def from pg_constraint where conname = 'edicao_arquivos_edicao_marca_fk'`);
    expect(String(fk.def)).toBe("FOREIGN KEY (edicao_id, cliente_id) REFERENCES edicoes(id, cliente_id) ON DELETE CASCADE");
    const [ix] = await consultar(sql`select indexdef from pg_indexes where indexname = 'edicoes_id_cliente'`);
    expect(String(ix.indexdef)).toMatch(/^CREATE UNIQUE INDEX .*\(id, cliente_id\)$/);
  });

  it("o código de antes (SQL sem a coluna) continua gravando, e a edição nova nasce com o seu UUID", async () => {
    await inserirComoOCodigoDeAntes();
    const ids = await idsPublicos();
    expect(ids).toHaveLength(4);
    expect(ids[3]).toMatch(V4);
    expect(new Set(ids).size).toBe(4);
  });

  it("a volta da 0131 recusa rodar com a 0132 aplicada (o migrador não reaplicaria a 0131), e não apaga nada", async () => {
    await expect(rodarVolta(TAG_ANTERIOR)).rejects.toThrow(/migracao mais nova/);
    const [r] = await consultar(sql`select to_regclass('public.edicao_arquivos') is not null as existe`);
    expect(r.existe).toBe(true);
    expect(await temColuna()).toBe(true);
    expect(await migracoesAplicadas()).toBe(antesDaMigracao + 1);
  });

  it("a volta da 0132 recusa rodar com uma migração mais nova aplicada e não apaga nada", async () => {
    await db().execute(sql`insert into drizzle.__drizzle_migrations (hash, created_at) values ('mais-nova-de-teste', ${quandoDaMigracao + 1})`);
    await expect(rodarVolta(TAG)).rejects.toThrow(/migracao mais nova/);
    expect(await temColuna()).toBe(true);
    await db().execute(sql`delete from drizzle.__drizzle_migrations where hash = 'mais-nova-de-teste'`);
    expect(await migracoesAplicadas()).toBe(antesDaMigracao + 1);
  });

  it("voltar atrás: o plano escrito tira o índice, a coluna e a linha do controle, sem tocar no resto", async () => {
    const antes = await linhasSemAColunaNova();
    await rodarVolta(TAG);
    expect(await temColuna()).toBe(false);
    expect(await consultar(sql`select 1 from pg_indexes where indexname in ('edicoes_id_publico', 'edicoes_id_cliente')`)).toEqual([]);
    expect(await consultar(sql`select 1 from pg_constraint where conname = 'edicao_arquivos_edicao_marca_fk'`)).toEqual([]);
    expect(await migracoesAplicadas()).toBe(antesDaMigracao);
    expect(await linhasSemAColunaNova()).toEqual(antes);
    await inserirComoOCodigoDeAntes();
  });

  it("e a migração pode ser aplicada de novo depois de voltar; aplicar duas vezes não faz nada", async () => {
    await migrate(db(), { migrationsFolder: pastaAteA0132 });
    await migrate(db(), { migrationsFolder: pastaAteA0132 });
    expect(await temColuna()).toBe(true);
    expect(await migracoesAplicadas()).toBe(antesDaMigracao + 1);
    expect(new Set(await idsPublicos()).size).toBe(5);
  });

  it("na ordem certa (0132 e depois 0131) as duas voltas rodam e o banco fica no ponto da 0130", async () => {
    await rodarVolta(TAG);
    await rodarVolta(TAG_ANTERIOR);
    expect(await temColuna()).toBe(false);
    const [r] = await consultar(sql`select to_regclass('public.edicao_arquivos') is not null as existe`);
    expect(r.existe).toBe(false);
    expect(await migracoesAplicadas()).toBe(antesDaMigracao - 1);
  });
});
