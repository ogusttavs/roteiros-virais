/**
 * Uma cópia de `drizzle/` que para numa migração (pela tag), para os testes de migração montarem o banco "como ele estava antes" e aplicarem só a que interessa, mesmo depois que vierem outras.
 */
import { cp, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

export type EntradaDoJournal = { idx: number; when: number; tag: string };

export async function journalDasMigracoes(pasta = "drizzle"): Promise<{ entries: EntradaDoJournal[] }> {
  return JSON.parse(await readFile(join(pasta, "meta", "_journal.json"), "utf8")) as { entries: EntradaDoJournal[] };
}

/** `incluir: true` leva a própria migração da tag; `false` para logo antes dela. Quem chama apaga a pasta. */
export async function copiarMigracoesAte(tag: string, { incluir }: { incluir: boolean }): Promise<string> {
  const pasta = await mkdtemp(join(tmpdir(), "drizzle-ate-"));
  await cp("drizzle", pasta, { recursive: true });
  const journal = await journalDasMigracoes(pasta);
  const posicao = journal.entries.findIndex((e) => e.tag === tag);
  if (posicao < 0) throw new Error(`a migracao ${tag} nao esta no journal`);
  const corte = incluir ? posicao + 1 : posicao;
  for (const fora of journal.entries.slice(corte)) {
    await rm(join(pasta, `${fora.tag}.sql`));
    await rm(join(pasta, "meta", `${fora.tag.slice(0, 4)}_snapshot.json`), { force: true });
  }
  await writeFile(join(pasta, "meta", "_journal.json"), JSON.stringify({ ...journal, entries: journal.entries.slice(0, corte) }, null, 2));
  return pasta;
}
