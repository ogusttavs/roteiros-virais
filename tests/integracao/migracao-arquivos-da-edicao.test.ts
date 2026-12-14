/**
 * PR 3 do editor, migração 0131 (vários arquivos por edição): prova, contra o Postgres de teste e nunca contra produção, que a migração
 *  1. só cria a tabela nova e acrescenta colunas (nada apaga, altera ou reindexa o que já existe: a regra do deploy sem pedir);
 *  2. deixa abrir a edição que já existia antes (a linha continua igual, com `timeline` vazio e `versao_resultado` 1) e deixa o código de antes gravar sem saber das colunas novas;
 *  3. tem o formato certo no banco (índices, as quatro regras CHECK, as duas chaves estrangeiras);
 *  4. volta atrás pelo plano escrito (`deploy/volta/0131_arquivos-da-edicao.sql`, o mesmo arquivo que um operador roda) e pode ser aplicada de novo.
 * O banco sai do ponto da 0130 por uma cópia de `drizzle/` sem a 0131 (`MIGRATIONS_DIR`, o mesmo gancho que o `resetarSchema` já tem).
 */
import { cp, mkdtemp, readFile, readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { sql, type SQL } from "drizzle-orm";
import { migrate } from "drizzle-orm/node-postgres/migrator";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/log", () => ({ logger: { info: () => undefined, warn: () => undefined, error: () => undefined, debug: () => undefined, trace: () => undefined, fatal: () => undefined } }));
vi.mock("@/jobs/fila", async (importOriginal) => {
  const original = await importOriginal<typeof import("@/jobs/fila")>();
  return { ...original, garantirBossPronto: async () => undefined, boss: () => ({ send: async () => undefined }) };
});

import { db, getPool } from "@/db";
import { clientes, nichos, roteiros, user } from "@/db/schema";
import { vistaDaEdicao } from "@/servicos/edicao";
import { vistaCompletaDaEdicao } from "@/servicos/edicao-tela";

import { resetarSchema } from "../../scripts/resetar-schema";

const TAG = "0131_arquivos-da-edicao";
const anteriorMigracoes = process.env.MIGRATIONS_DIR;
let pastaSemA0131: string;
let marca: number;
let roteiro: number;
let quandoDaMigracao: number;

type Linha = Record<string, unknown>;
async function consultar(texto: SQL): Promise<Linha[]> {
  const r = await db().execute(texto);
  return r.rows as Linha[];
}

async function tabelaExiste(): Promise<boolean> {
  const [r] = await consultar(sql`select to_regclass('public.edicao_arquivos') is not null as existe`);
  return r.existe === true;
}

async function colunasNovasDeEdicoes(): Promise<string[]> {
  const linhas = await consultar(sql`select column_name from information_schema.columns where table_schema = 'public' and table_name = 'edicoes' and column_name in ('timeline', 'versao_resultado') order by column_name`);
  return linhas.map((l) => String(l.column_name));
}

async function migracoesAplicadas(): Promise<number> {
  const [r] = await consultar(sql`select count(*)::int as total from drizzle.__drizzle_migrations`);
  return Number(r.total);
}

/** A linha inteira da edição como o banco a guarda, menos as duas colunas novas (para comparar antes e depois). */
async function linhaSemAsColunasNovas(id: number): Promise<unknown> {
  const [r] = await consultar(sql`select to_jsonb(e) - 'timeline' - 'versao_resultado' as dados from edicoes e where e.id = ${id}`);
  return r.dados;
}

const RESULTADO_ANTIGO = {
  edl: { duracao: 40, respiroFinal: 0.5 },
  legenda: { blocos: [], srt: "" },
  titulo: { texto: "Titulo antigo", subtitulo: null },
  avisos: ["um aviso antigo"],
  tentativas: 1,
  problemas: [],
  verificadaEm: null,
};

beforeAll(async () => {
  // A cópia de drizzle/ no ponto da 0130: sem o arquivo da 0131 e sem a entrada dela no journal.
  pastaSemA0131 = await mkdtemp(join(tmpdir(), "drizzle-sem-0131-"));
  await cp("drizzle", pastaSemA0131, { recursive: true });
  const caminhoDoJournal = join(pastaSemA0131, "meta", "_journal.json");
  const journal = JSON.parse(await readFile(caminhoDoJournal, "utf8")) as { entries: { idx: number; when: number; tag: string }[] };
  const entrada = journal.entries.find((e) => e.tag === TAG);
  expect(entrada, "a 0131 tem de estar no journal").toBeDefined();
  quandoDaMigracao = entrada!.when;
  const anterior = journal.entries[journal.entries.length - 2];
  expect(journal.entries[journal.entries.length - 1].tag).toBe(TAG);
  expect(quandoDaMigracao, "o `when` da 0131 tem de ser maior que o da anterior (o migrador só aplica o que é mais novo)").toBeGreaterThan(anterior.when);
  journal.entries = journal.entries.filter((e) => e.tag !== TAG);
  await writeFile(caminhoDoJournal, JSON.stringify(journal, null, 2));
  await rm(join(pastaSemA0131, `${TAG}.sql`));
  await rm(join(pastaSemA0131, "meta", "0131_snapshot.json"), { force: true });

  process.env.MIGRATIONS_DIR = pastaSemA0131;
  await resetarSchema(db());
  if (anteriorMigracoes === undefined) delete process.env.MIGRATIONS_DIR;
  else process.env.MIGRATIONS_DIR = anteriorMigracoes;

  const [nicho] = await db().insert(nichos).values({ slug: "migracao-0131", nome: "Migracao 0131", termos: [] }).returning();
  await db().insert(user).values({ id: "mig-dono", name: "Dono", email: "mig-dono@exemplo.teste", role: "cliente" });
  const [m] = await db()
    .insert(clientes)
    .values({ usuarioId: "mig-dono", nome: "[teste] Marca da migracao", nichoId: nicho.id, perfis: { instagram: null, tiktok: null, youtube: null } })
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
  // Deixa o banco de teste no esquema completo (os outros arquivos de teste também o recriam, mas quem vier a olhar o banco depois vê o estado certo).
  if (anteriorMigracoes === undefined) delete process.env.MIGRATIONS_DIR;
  else process.env.MIGRATIONS_DIR = anteriorMigracoes;
  await resetarSchema(db());
  await rm(pastaSemA0131, { recursive: true, force: true });
}, 180_000);

describe("o arquivo da migração 0131", () => {
  it("só cria a tabela nova e acrescenta colunas: nada apaga, altera nem reindexa o que já existia", async () => {
    const texto = await readFile(join("drizzle", `${TAG}.sql`), "utf8");
    const comandos = texto
      .split("--> statement-breakpoint")
      .map((c) => c.trim().replace(/;$/, ""))
      .filter((c) => c !== "");
    expect(comandos.length).toBeGreaterThan(5);
    for (const comando of comandos) {
      const ehTabelaNova = /^CREATE TABLE "edicao_arquivos" \(/.test(comando);
      const ehColunaNova = /^ALTER TABLE "edicoes" ADD COLUMN "(timeline|versao_resultado)" (jsonb|integer DEFAULT 1 NOT NULL)$/.test(comando);
      const ehRestricaoDaTabelaNova = /^ALTER TABLE "edicao_arquivos" ADD CONSTRAINT "edicao_arquivos_[a-z_]+_fk" FOREIGN KEY /.test(comando);
      const ehIndiceDaTabelaNova = /^CREATE (UNIQUE )?INDEX "edicao_arquivos_[a-z_]+" ON "edicao_arquivos" USING btree /.test(comando);
      expect(ehTabelaNova || ehColunaNova || ehRestricaoDaTabelaNova || ehIndiceDaTabelaNova, comando.slice(0, 120)).toBe(true);
    }
    // "ON DELETE cascade" e "ON UPDATE no action" são o comportamento das chaves da tabela NOVA, não um comando que apague ou altere linha.
    expect(texto.replace(/ON (DELETE|UPDATE) (cascade|no action)/g, "")).not.toMatch(/\b(DROP|TRUNCATE|DELETE|UPDATE|RENAME|ALTER COLUMN)\b/i);
    expect(comandos.filter((c) => c.startsWith('ALTER TABLE "edicoes"'))).toHaveLength(2);
  });

  it("o plano de volta escrito aponta para a mesma data do journal", async () => {
    const volta = await readFile(join("deploy", "volta", `${TAG}.sql`), "utf8");
    expect(volta).toContain(`"created_at" = ${quandoDaMigracao}`);
  });
});

describe("a migração contra um banco que está no ponto da 0130", () => {
  let antesDaMigracao: number;
  let idAntigo: number;
  let linhaAntiga: unknown;

  it("antes: a tabela e as colunas não existem, e já há uma edição antiga (gravada pelo SQL do código de antes)", async () => {
    expect(await tabelaExiste()).toBe(false);
    expect(await colunasNovasDeEdicoes()).toEqual([]);
    antesDaMigracao = await migracoesAplicadas();
    const [r] = await consultar(sql`
      insert into edicoes (cliente_id, roteiro_id, estado, tamanho_bytes, tipo_do_arquivo, caminho_editado, editado_expira_em, resultado, palavras, decisao)
      values (${marca}, ${roteiro}, 'pronta', 1000, 'video/mp4', 'editado/ed-1.mp4', now() + interval '7 days', ${JSON.stringify(RESULTADO_ANTIGO)}::jsonb, '[{"texto":"oi","inicio":0,"fim":1}]'::jsonb, '{"trechos":[]}'::jsonb)
      returning id`);
    idAntigo = Number(r.id);
    linhaAntiga = await linhaSemAsColunasNovas(idAntigo);
    expect(linhaAntiga).toMatchObject({ estado: "pronta", caminho_editado: "editado/ed-1.mp4" });
  });

  it("depois de migrar: a tabela, as colunas, os índices, as regras CHECK e as chaves estrangeiras estão lá", async () => {
    await migrate(db(), { migrationsFolder: "./drizzle" });
    expect(await migracoesAplicadas()).toBe(antesDaMigracao + 1);
    const [aplicada] = await consultar(sql`select created_at from drizzle.__drizzle_migrations order by created_at desc limit 1`);
    expect(Number(aplicada.created_at)).toBe(quandoDaMigracao);

    expect(await tabelaExiste()).toBe(true);
    expect(await colunasNovasDeEdicoes()).toEqual(["timeline", "versao_resultado"]);
    const colunasDaEdicao = await consultar(sql`select column_name, data_type, is_nullable, column_default from information_schema.columns where table_name = 'edicoes' and column_name in ('timeline', 'versao_resultado') order by column_name`);
    expect(colunasDaEdicao).toEqual([
      { column_name: "timeline", data_type: "jsonb", is_nullable: "YES", column_default: null },
      { column_name: "versao_resultado", data_type: "integer", is_nullable: "NO", column_default: "1" },
    ]);

    const colunasDaTabela = await consultar(sql`select column_name, data_type, is_nullable from information_schema.columns where table_name = 'edicao_arquivos' order by ordinal_position`);
    expect(colunasDaTabela.map((c) => `${c.column_name}:${c.data_type}:${c.is_nullable}`)).toEqual([
      "id:uuid:NO",
      "edicao_id:integer:NO",
      "cliente_id:integer:NO",
      "tipo:text:NO",
      "caminho:text:YES",
      "tamanho_bytes:integer:NO",
      "duracao_s:numeric:YES",
      "estado:text:NO",
      "ordem:integer:NO",
      "expira_em:timestamp with time zone:NO",
      "apagado_em:timestamp with time zone:YES",
      "criado_em:timestamp with time zone:NO",
      "atualizado_em:timestamp with time zone:NO",
    ]);

    const indices = await consultar(sql`select indexname from pg_indexes where tablename = 'edicao_arquivos'`);
    expect(indices.map((i) => String(i.indexname)).sort()).toEqual(["edicao_arquivos_edicao", "edicao_arquivos_marca", "edicao_arquivos_ordem", "edicao_arquivos_pkey", "edicao_arquivos_vencendo"]);
    const [unico] = await consultar(sql`select indexdef from pg_indexes where indexname = 'edicao_arquivos_ordem'`);
    expect(String(unico.indexdef)).toContain("UNIQUE");
    const [parcial] = await consultar(sql`select indexdef from pg_indexes where indexname = 'edicao_arquivos_vencendo'`);
    expect(String(parcial.indexdef)).toMatch(/WHERE.*apagado_em IS NULL/);

    const restricoes = await consultar(sql`select conname, contype, pg_get_constraintdef(oid) as definicao from pg_constraint where conrelid = 'public.edicao_arquivos'::regclass`);
    expect(restricoes.map((r) => `${r.contype}:${r.conname}`).sort()).toEqual([
      "c:edicao_arquivos_caminho_do_servidor",
      "c:edicao_arquivos_ordem_positiva",
      "c:edicao_arquivos_tamanho_positivo",
      "c:edicao_arquivos_tipo_valido",
      "f:edicao_arquivos_cliente_id_clientes_id_fk",
      "f:edicao_arquivos_edicao_id_edicoes_id_fk",
      "p:edicao_arquivos_pkey",
    ]);
    const porNome = Object.fromEntries(restricoes.map((r) => [String(r.conname), String(r.definicao)]));
    expect(porNome.edicao_arquivos_edicao_id_edicoes_id_fk).toContain("ON DELETE CASCADE");
    expect(porNome.edicao_arquivos_cliente_id_clientes_id_fk).not.toContain("ON DELETE");
  });

  it("a edição antiga continua igual e abre pelo código de hoje; as colunas novas nascem com os valores neutros", async () => {
    expect(await linhaSemAsColunasNovas(idAntigo)).toEqual(linhaAntiga);
    const [novas] = await consultar(sql`select timeline, versao_resultado from edicoes where id = ${idAntigo}`);
    expect(novas).toEqual({ timeline: null, versao_resultado: 1 });
    expect(await vistaDaEdicao(marca, idAntigo)).toMatchObject({ id: idAntigo, estado: "pronta", palavras: 1 });
    expect(await vistaCompletaDaEdicao(marca, idAntigo)).toMatchObject({ id: idAntigo, estado: "pronta", avisos: ["um aviso antigo"], duracaoDoVideoS: 40.5, temVideoPronto: true });
  });

  it("o código de antes (SQL sem as colunas novas) continua gravando uma edição, e as colunas novas ficam nos valores neutros", async () => {
    const [r] = await consultar(sql`insert into edicoes (cliente_id, roteiro_id, tamanho_bytes, tipo_do_arquivo) values (${marca}, ${roteiro}, 5, 'video/mp4') returning id, timeline, versao_resultado, estado`);
    expect(r).toMatchObject({ timeline: null, versao_resultado: 1, estado: "subindo" });
  });

  it("o plano de volta recusa rodar com uma migração mais nova aplicada (o migrador não traria a 0131 de volta) e não apaga nada", async () => {
    const volta = await readFile(join("deploy", "volta", `${TAG}.sql`), "utf8");
    await db().execute(sql`insert into drizzle.__drizzle_migrations (hash, created_at) values ('mais-nova-de-teste', ${quandoDaMigracao + 1})`);
    // Uma conexão só, desfeita depois do erro, como o `psql -v ON_ERROR_STOP=1`.
    const conexao = await getPool().connect();
    try {
      await expect(conexao.query(volta)).rejects.toThrow(/migracao mais nova/);
      await conexao.query("ROLLBACK");
    } finally {
      conexao.release();
    }
    expect(await tabelaExiste()).toBe(true);
    expect(await colunasNovasDeEdicoes()).toEqual(["timeline", "versao_resultado"]);
    await db().execute(sql`delete from drizzle.__drizzle_migrations where hash = 'mais-nova-de-teste'`);
    expect(await migracoesAplicadas()).toBe(antesDaMigracao + 1);
  });

  it("o plano de volta e o README mandam subir a imagem anterior antes de rodar", async () => {
    const volta = await readFile(join("deploy", "volta", `${TAG}.sql`), "utf8");
    expect(volta).toMatch(/PRIMEIRO suba a imagem anterior/);
    expect(await readFile(join("deploy", "README.md"), "utf8")).toMatch(/primeiro suba a imagem anterior/);
  });

  it("voltar atrás: o plano escrito apaga só o que a 0131 criou, devolve a contagem de migrações e não toca na edição antiga", async () => {
    const volta = await readFile(join("deploy", "volta", `${TAG}.sql`), "utf8");
    await db().execute(sql.raw(volta));
    expect(await tabelaExiste()).toBe(false);
    expect(await colunasNovasDeEdicoes()).toEqual([]);
    expect(await migracoesAplicadas()).toBe(antesDaMigracao);
    expect(await linhaSemAsColunasNovas(idAntigo)).toEqual(linhaAntiga);
    // O código de antes continua gravando e lendo, como antes da migração.
    const [r] = await consultar(sql`insert into edicoes (cliente_id, roteiro_id, tamanho_bytes, tipo_do_arquivo) values (${marca}, ${roteiro}, 5, 'video/mp4') returning id`);
    expect(Number(r.id)).toBeGreaterThan(idAntigo);
  });

  it("e a migração pode ser aplicada de novo depois de voltar", async () => {
    await migrate(db(), { migrationsFolder: "./drizzle" });
    expect(await tabelaExiste()).toBe(true);
    expect(await colunasNovasDeEdicoes()).toEqual(["timeline", "versao_resultado"]);
    expect(await migracoesAplicadas()).toBe(antesDaMigracao + 1);
    const [novas] = await consultar(sql`select timeline, versao_resultado from edicoes where id = ${idAntigo}`);
    expect(novas).toEqual({ timeline: null, versao_resultado: 1 });
    // Aplicar uma segunda vez não faz nada (o migrador vê que já está em dia).
    await migrate(db(), { migrationsFolder: "./drizzle" });
    expect(await migracoesAplicadas()).toBe(antesDaMigracao + 1);
  });

  it("a pasta de arquivos temporária só tinha a cópia sem a 0131", async () => {
    const arquivos = await readdir(pastaSemA0131);
    expect(arquivos).not.toContain(`${TAG}.sql`);
  });
});
