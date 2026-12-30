/**
 * PR 3 do editor, a cerca do que o código do app pode citar. Duas promessas:
 *  - "Nenhum código do app usa as colunas novas ainda": a tabela `edicao_arquivos` e as colunas `timeline` e `versao_resultado` só aparecem no schema, no serviço que filtra por marca, na limpeza
 *    e nas quatro zeragens da limpeza da E47 (a timeline tem a fala da pessoa e sai junto com o plano e a decisão). Quando a PR 4 passar a usar, este teste falha de propósito: quem usa atualiza a
 *    lista abaixo e o revisor vê qual arquivo passou a tocar na tabela.
 *  - R1 (marca da sessão): todo acesso a `edicao_arquivos` que atende uma pessoa passa por `servicos/edicao-arquivos.ts`, que filtra por marca; só a limpeza do sistema olha a tabela inteira, e
 *    nenhum outro arquivo importa o serviço sem o revisor ver.
 *  - O id público (`edicoes.id_publico`, migração 0132): quem usa é a aba Edição ligada ao banco (`servicos/edicao-aba/servidor.ts`) e a porta dos arquivos dela (`lib/arquivo-da-edicao.ts`),
 *    sempre pela busca que filtra por marca.
 * Lê o código (sem os comentários), não o banco.
 */
import { readdirSync, readFileSync } from "node:fs";
import { join, relative } from "node:path";

import { describe, expect, it } from "vitest";

const RAIZ = process.cwd();

/** Tira os comentários de bloco e de linha (o `//` de um endereço fica) antes de procurar. */
export function semComentarios(texto: string): string {
  return texto.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:])\/\/.*$/gm, "$1");
}

function arquivosDeCodigo(pasta: string): string[] {
  const achados: string[] = [];
  for (const entrada of readdirSync(pasta, { withFileTypes: true })) {
    if (entrada.name === "node_modules" || entrada.name === ".next" || entrada.name.startsWith(".")) continue;
    const caminho = join(pasta, entrada.name);
    if (entrada.isDirectory()) achados.push(...arquivosDeCodigo(caminho));
    else if (/\.(ts|tsx|mts)$/.test(entrada.name) && !/\.test\.tsx?$/.test(entrada.name) && !/\.d\.ts$/.test(entrada.name)) achados.push(caminho);
  }
  return achados;
}

const codigo = [...arquivosDeCodigo(join(RAIZ, "src")), ...arquivosDeCodigo(join(RAIZ, "scripts"))].map((caminho) => ({
  caminho: relative(RAIZ, caminho).replaceAll("\\", "/"),
  texto: semComentarios(readFileSync(caminho, "utf8")),
}));

function quemCita(padrao: RegExp): string[] {
  return codigo.filter((c) => padrao.test(c.texto)).map((c) => c.caminho).sort();
}

describe("a cerca do que pode citar a tabela edicao_arquivos e as colunas novas de edicoes", () => {
  it("o teste está de fato lendo o código do projeto", () => {
    expect(codigo.length).toBeGreaterThan(300);
    expect(codigo.some((c) => c.caminho === "src/db/schema.ts")).toBe(true);
    expect(codigo.some((c) => c.caminho === "src/jobs/limpar-edicoes.ts")).toBe(true);
  });

  it("o detector acha o uso no código e não o confunde com um comentário que o explica", () => {
    const procurado = /\bedicaoArquivos\b/;
    expect(procurado.test(semComentarios("const x = db().select().from(edicaoArquivos);"))).toBe(true);
    expect(procurado.test(semComentarios("/** a tabela edicaoArquivos */\n// edicaoArquivos de novo\nconst y = 1;"))).toBe(false);
    expect(semComentarios('const url = "https://exemplo.teste/timeline";')).toContain("https://exemplo.teste/timeline");
  });

  it("a tabela `edicaoArquivos` só aparece no schema, no serviço com filtro de marca e na limpeza do sistema", () => {
    expect(quemCita(/\bedicaoArquivos\b/)).toEqual(["src/db/schema.ts", "src/servicos/edicao-arquivos.ts", "src/servicos/limpar-arquivos-da-edicao.ts"]);
  });

  it("o nome da tabela no SQL (`edicao_arquivos`) só aparece no schema (as consultas passam pelo Drizzle)", () => {
    expect(quemCita(/edicao_arquivos/)).toEqual(["src/db/schema.ts"]);
  });

  it("a coluna `versao_resultado` só aparece no schema", () => {
    expect(quemCita(/\bversaoResultado\b|versao_resultado/)).toEqual(["src/db/schema.ts"]);
  });

  it("a coluna `timeline` só aparece no schema e nas zeragens da limpeza da E47 (quatro, ao lado de `resultado: null`)", () => {
    expect(quemCita(/\btimeline\b/)).toEqual(["src/db/schema.ts", "src/jobs/limpar-edicoes.ts"]);
    const limpeza = codigo.find((c) => c.caminho === "src/jobs/limpar-edicoes.ts")!.texto;
    const usos = limpeza.match(/\btimeline\b/g) ?? [];
    expect(usos).toHaveLength(4);
    // Cada uso é "timeline: null", e nunca uma leitura nem outro valor: o app não lê nem grava a coluna.
    expect(limpeza.match(/timeline: null/g) ?? []).toHaveLength(4);
  });

  it("o id público da edição só aparece no schema, na busca que filtra por marca e na aba Edição ligada ao banco, e só a aba e a porta dos arquivos dela importam a busca", () => {
    expect(quemCita(/\bidPublico\b|\bid_publico\b/)).toEqual(["src/db/schema.ts", "src/servicos/edicao-aba/servidor.ts", "src/servicos/edicao-id-publico.ts"]);
    // A aba só LÊ o id das linhas que já filtrou pela marca; quem PROCURA por ele é só a busca, que leva a marca na mesma consulta (R1, R7).
    expect(quemCita(/\b(eq|ne|inArray|like)\(\s*edicoes\.idPublico\b/)).toEqual(["src/servicos/edicao-id-publico.ts"]);
    expect(quemCita(/\/edicao-id-publico["']/)).toEqual(["src/lib/arquivo-da-edicao.ts", "src/servicos/edicao-aba/servidor.ts"]);
  });

  it("nenhum arquivo do app importa o serviço de arquivos da edição, nem por caminho relativo (a PR 4 em diante é quem passa a importar)", () => {
    expect(quemCita(/\/edicao-arquivos["']/)).toEqual([]);
  });

  it("só a rotina de limpeza da E47 importa a limpeza dos arquivos de vários vídeos, nem por caminho relativo", () => {
    expect(quemCita(/\/limpar-arquivos-da-edicao["']/)).toEqual(["src/jobs/limpar-edicoes.ts"]);
  });

  it("o detector de importação pega o caminho com alias, o relativo e as aspas simples", () => {
    const procurado = /\/edicao-arquivos["']/;
    for (const linha of ['import { a } from "@/servicos/edicao-arquivos";', 'import { a } from "./edicao-arquivos";', 'import { a } from "../servicos/edicao-arquivos";', "import { a } from '@/servicos/edicao-arquivos';", 'const m = await import("./edicao-arquivos");']) {
      expect(procurado.test(semComentarios(linha)), linha).toBe(true);
    }
    expect(procurado.test(semComentarios('import { a } from "./edicao-arquivos-cerca";'))).toBe(false);
  });
});
