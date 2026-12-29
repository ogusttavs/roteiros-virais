/**
 * PR 3 do editor (vários arquivos por edição), a tabela `edicao_arquivos` e o serviço que a lê e grava, contra o Postgres local. Prova as exigências de segurança da aba de edição do editor
 * (`docs/seguranca-aba-edicao-exigencias.md`):
 *  - R1 (marca da sessão): uma marca nunca vê, lista nem registra arquivo de edição de outra, e a resposta é a mesma de "não existe"; o id mal formado nem chega ao banco;
 *  - R3 (nome do servidor): o nome do arquivo sai só do tipo, da marca e do id que o servidor gerou, e o banco recusa qualquer outro caminho (as regras CHECK);
 *  - R4 (contar e gravar juntos): vários pedidos ao mesmo tempo não passam do teto e a ordem não repete nem pula;
 *  - R7 (id opaco): o id é UUID v4, e o que o banco gera sozinho também.
 * Mais o que o PR 3 promete: só CREATE TABLE e ADD COLUMN (migração: `migracao-arquivos-da-edicao.test.ts`) e nada do app usando as colunas novas (cerca: `src/servicos/edicao-arquivos-cerca.test.ts`).
 */
import { and, eq, sql } from "drizzle-orm";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/log", () => ({ logger: { info: () => undefined, warn: () => undefined, error: () => undefined, debug: () => undefined, trace: () => undefined, fatal: () => undefined } }));

import { GUARDA_DO_BRUTO_MS } from "@/config/edicao";
import { db } from "@/db";
import { clientes, edicaoArquivos, edicoes, nichos, roteiros, user } from "@/db/schema";
import { idDeArquivoValido, nomeRelativoDoArquivoDaEdicao } from "@/edicao/arquivos";
import { listarArquivosDaEdicao, obterArquivoDaEdicao, registrarArquivoDaEdicao, vistaPublicaDoArquivo } from "@/servicos/edicao-arquivos";

import { resetarSchema } from "../../scripts/resetar-schema";

let marcaA: number;
let marcaB: number;
let edicaoA1: number;
let edicaoA2: number;
let edicaoB1: number;

const AGORA = new Date("2026-12-14T15:00:00.000Z");
const V4 = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

const CONTEUDO = {
  titulo: "t",
  duracaoS: 40,
  gancho: "g",
  corpo: "c",
  fechamento: "f",
  chamadaFinal: "x",
  cartoes: null,
  porQueAssim: [],
  cenas: [],
  ondeGravar: "aqui",
  edicao: { textoNaTela: [], ritmoDeCorte: "moderado", recursos: [], audio: null, referencia: null },
  evidencias: [],
  semEvidencia: false,
  forcaEvidencia: null,
};

async function criarEdicao(clienteId: number, roteiroId: number): Promise<number> {
  const [e] = await db().insert(edicoes).values({ clienteId, roteiroId, tamanhoBytes: 1000, tipoDoArquivo: "video/mp4" }).returning({ id: edicoes.id });
  return e.id;
}

/** O código de erro do Postgres (o Drizzle embrulha o erro do `pg` em `cause`). */
function codigoDoErro(erro: unknown): string | undefined {
  const e = erro as { code?: string; cause?: { code?: string } };
  return e.cause?.code ?? e.code;
}

async function registrar(clienteId: number, edicaoId: number, tipo: "take" | "referencia" = "take", teto = 20) {
  return registrarArquivoDaEdicao({ clienteId, edicaoId, tipo, tamanhoBytes: 1234, tetoDoTipo: teto }, { agora: () => AGORA });
}

beforeAll(async () => {
  await resetarSchema(db());
  const [nicho] = await db().insert(nichos).values({ slug: "arquivos-da-edicao", nome: "Arquivos da edicao", termos: [] }).returning();
  await db().insert(user).values([
    { id: "arq-dono-a", name: "Dono A", email: "arq-dono-a@exemplo.teste", role: "cliente" },
    { id: "arq-dono-b", name: "Dono B", email: "arq-dono-b@exemplo.teste", role: "cliente" },
  ]);
  const perfis = { instagram: null, tiktok: null, youtube: null };
  const marcas = await db()
    .insert(clientes)
    .values([
      { usuarioId: "arq-dono-a", nome: "[teste] Marca Alfa", nichoId: nicho.id, perfis },
      { usuarioId: "arq-dono-b", nome: "[teste] Marca Beta", nichoId: nicho.id, perfis },
    ])
    .returning();
  [marcaA, marcaB] = marcas.map((m) => m.id);
  const roteiro = async (clienteId: number) => (await db().insert(roteiros).values({ clienteId, data: "2026-12-14", tema: "tema", origem: "sugerido", objetivo: "alcance", conteudo: CONTEUDO }).returning({ id: roteiros.id }))[0].id;
  const roteiroA = await roteiro(marcaA);
  const roteiroB = await roteiro(marcaB);
  edicaoA1 = await criarEdicao(marcaA, roteiroA);
  edicaoA2 = await criarEdicao(marcaA, roteiroA);
  edicaoB1 = await criarEdicao(marcaB, roteiroB);
}, 180_000);

afterAll(async () => {
  await db().delete(edicaoArquivos);
});

beforeEach(async () => {
  await db().delete(edicaoArquivos);
});

describe("registrarArquivoDaEdicao", () => {
  it("grava o take da edição da marca: id UUID v4, caminho que o servidor gera, ordem 1, subindo, guarda de 48 horas", async () => {
    const r = await registrar(marcaA, edicaoA1);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    const a = r.arquivo;
    expect(a.id).toMatch(V4);
    expect(idDeArquivoValido(a.id)).toBe(true);
    expect(a).toMatchObject({ edicaoId: edicaoA1, clienteId: marcaA, tipo: "take", tamanhoBytes: 1234, duracaoS: null, estado: "subindo", ordem: 1, apagadoEm: null });
    expect(a.caminho).toBe(nomeRelativoDoArquivoDaEdicao("take", marcaA, a.id));
    expect(a.caminho).toBe(`take/m${marcaA}/${a.id}.video`);
    expect(a.expiraEm.getTime()).toBe(AGORA.getTime() + GUARDA_DO_BRUTO_MS);
    const [naTabela] = await db().select().from(edicaoArquivos).where(eq(edicaoArquivos.id, a.id));
    expect(naTabela).toEqual(a);
  });

  it("a ordem é por tipo e sobe de um em um; cada arquivo tem o seu id", async () => {
    const t1 = await registrar(marcaA, edicaoA1, "take");
    const t2 = await registrar(marcaA, edicaoA1, "take");
    const r1 = await registrar(marcaA, edicaoA1, "referencia");
    const outraEdicao = await registrar(marcaA, edicaoA2, "take");
    for (const r of [t1, t2, r1, outraEdicao]) expect(r.ok).toBe(true);
    const ordens = [t1, t2, r1, outraEdicao].map((r) => (r.ok ? `${r.arquivo.tipo}:${r.arquivo.ordem}` : "?"));
    expect(ordens).toEqual(["take:1", "take:2", "referencia:1", "take:1"]);
    const ids = new Set([t1, t2, r1, outraEdicao].map((r) => (r.ok ? r.arquivo.id : "")));
    expect(ids.size).toBe(4);
    if (r1.ok) expect(r1.arquivo.caminho).toBe(`referencia/m${marcaA}/${r1.arquivo.id}.video`);
  });

  it("R3: nome e caminho não são entrada; um objeto com campos a mais não muda o que o servidor gera", async () => {
    const r = await registrarArquivoDaEdicao(
      { clienteId: marcaA, edicaoId: edicaoA1, tipo: "take", tamanhoBytes: 10, tetoDoTipo: 5, caminho: "../../etc/passwd", nome: "meu-video.mp4", id: "00000000-0000-4000-8000-000000000000", ordem: 99, estado: "guardado" } as never,
      { agora: () => AGORA },
    );
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.arquivo.id).not.toBe("00000000-0000-4000-8000-000000000000");
    expect(r.arquivo.caminho).toBe(`take/m${marcaA}/${r.arquivo.id}.video`);
    expect(r.arquivo).toMatchObject({ ordem: 1, estado: "subindo" });
  });

  it("R1: edição de outra marca é recusada igual à que não existe, e nada é gravado", async () => {
    const deOutra = await registrar(marcaA, edicaoB1);
    const naoExiste = await registrar(marcaA, 987_654);
    expect(deOutra).toEqual({ ok: false, motivo: "sem-edicao" });
    expect(naoExiste).toEqual(deOutra);
    expect(await db().select().from(edicaoArquivos)).toHaveLength(0);
    // E o dono de verdade registra normalmente na sua.
    expect((await registrar(marcaB, edicaoB1)).ok).toBe(true);
  });

  it("o cliente_id da linha é o da edição (o do banco), nunca o de quem pede", async () => {
    const r = await registrar(marcaB, edicaoB1);
    expect(r.ok && r.arquivo.clienteId).toBe(marcaB);
    const [edicao] = await db().select({ clienteId: edicoes.clienteId }).from(edicoes).where(eq(edicoes.id, edicaoB1));
    expect(edicao.clienteId).toBe(marcaB);
    const desencontradas = await db().execute(sql`select count(*)::int as n from edicao_arquivos a join edicoes e on e.id = a.edicao_id where a.cliente_id <> e.cliente_id`);
    expect(desencontradas.rows[0]).toEqual({ n: 0 });
  });

  it("o teto é por tipo: o terceiro take é recusado com teto 2, e a referência segue livre", async () => {
    expect((await registrar(marcaA, edicaoA1, "take", 2)).ok).toBe(true);
    expect((await registrar(marcaA, edicaoA1, "take", 2)).ok).toBe(true);
    expect(await registrar(marcaA, edicaoA1, "take", 2)).toEqual({ ok: false, motivo: "teto" });
    expect((await registrar(marcaA, edicaoA1, "referencia", 2)).ok).toBe(true);
    // Outra edição da mesma marca tem o seu próprio teto.
    expect((await registrar(marcaA, edicaoA2, "take", 2)).ok).toBe(true);
  });

  it("arquivo que falhou ou foi apagado libera a vaga, mas a ordem nunca volta atrás", async () => {
    const a = await registrar(marcaA, edicaoA1, "take", 2);
    const b = await registrar(marcaA, edicaoA1, "take", 2);
    expect(await registrar(marcaA, edicaoA1, "take", 2)).toEqual({ ok: false, motivo: "teto" });
    if (!a.ok || !b.ok) throw new Error("os dois primeiros tinham de entrar");
    await db().update(edicaoArquivos).set({ estado: "falhou" }).where(eq(edicaoArquivos.id, a.arquivo.id));
    const c = await registrar(marcaA, edicaoA1, "take", 2);
    expect(c.ok && c.arquivo.ordem).toBe(3);
    await db().update(edicaoArquivos).set({ estado: "apagado", caminho: null, apagadoEm: AGORA }).where(eq(edicaoArquivos.id, b.arquivo.id));
    const d = await registrar(marcaA, edicaoA1, "take", 2);
    expect(d.ok && d.arquivo.ordem).toBe(4);
    expect(await registrar(marcaA, edicaoA1, "take", 2)).toEqual({ ok: false, motivo: "teto" });
  });

  it("R4: vários pedidos ao mesmo tempo não passam do teto, e a ordem não repete nem pula", async () => {
    const pedidos = await Promise.all(Array.from({ length: 6 }, () => registrar(marcaA, edicaoA1, "take", 3)));
    const aceitos = pedidos.filter((p) => p.ok);
    const recusados = pedidos.filter((p) => !p.ok);
    expect(aceitos).toHaveLength(3);
    expect(recusados).toHaveLength(3);
    for (const r of recusados) expect(r).toEqual({ ok: false, motivo: "teto" });
    const linhas = await db().select().from(edicaoArquivos).where(and(eq(edicaoArquivos.edicaoId, edicaoA1), eq(edicaoArquivos.tipo, "take")));
    expect(linhas.map((l) => l.ordem).sort()).toEqual([1, 2, 3]);
  });

  it("R4: pedidos ao mesmo tempo em tipos e edições diferentes não se atrapalham", async () => {
    const pedidos = await Promise.all([
      registrar(marcaA, edicaoA1, "take", 2),
      registrar(marcaA, edicaoA1, "take", 2),
      registrar(marcaA, edicaoA1, "referencia", 1),
      registrar(marcaA, edicaoA2, "take", 2),
      registrar(marcaB, edicaoB1, "take", 2),
      registrar(marcaB, edicaoB1, "take", 2),
    ]);
    expect(pedidos.every((p) => p.ok)).toBe(true);
    const ordens = await db().execute(sql`select edicao_id, tipo, array_agg(ordem order by ordem) as ordens from edicao_arquivos group by edicao_id, tipo order by edicao_id, tipo`);
    expect((ordens.rows as { edicao_id: number; tipo: string; ordens: number[] }[]).map((l) => `${l.edicao_id}:${l.tipo}:${l.ordens.join(",")}`)).toEqual([
      `${edicaoA1}:referencia:1`,
      `${edicaoA1}:take:1,2`,
      `${edicaoA2}:take:1`,
      `${edicaoB1}:take:1,2`,
    ]);
  });

  it("entrada ruim volta como recusa, sem erro do banco", async () => {
    const base = { clienteId: marcaA, edicaoId: edicaoA1, tipo: "take" as const, tamanhoBytes: 10, tetoDoTipo: 5 };
    const chamar = (mudanca: Record<string, unknown>) => registrarArquivoDaEdicao({ ...base, ...mudanca } as never, { agora: () => AGORA });
    expect(await chamar({ tipo: "bruto" })).toEqual({ ok: false, motivo: "tipo-invalido" });
    expect(await chamar({ tipo: "../take" })).toEqual({ ok: false, motivo: "tipo-invalido" });
    expect(await chamar({ tipo: undefined })).toEqual({ ok: false, motivo: "tipo-invalido" });
    for (const tamanho of [0, -5, 1.5, Number.NaN, Number.POSITIVE_INFINITY, 2 ** 31, "10", null]) {
      expect(await chamar({ tamanhoBytes: tamanho }), String(tamanho)).toEqual({ ok: false, motivo: "tamanho-invalido" });
    }
    for (const ruim of [0, -1, 1.5, Number.NaN, 2 ** 31, "7", null, undefined]) {
      expect(await chamar({ edicaoId: ruim }), `edicao ${String(ruim)}`).toEqual({ ok: false, motivo: "sem-edicao" });
      expect(await chamar({ clienteId: ruim }), `marca ${String(ruim)}`).toEqual({ ok: false, motivo: "sem-edicao" });
    }
    for (const teto of [0, -1, 1.5, Number.NaN, "3", null, undefined]) {
      expect(await chamar({ tetoDoTipo: teto }), `teto ${String(teto)}`).toEqual({ ok: false, motivo: "teto" });
    }
    expect(await db().select().from(edicaoArquivos)).toHaveLength(0);
  });
});

describe("listarArquivosDaEdicao e obterArquivoDaEdicao (R1)", () => {
  async function tres() {
    const a1 = await registrar(marcaA, edicaoA1, "take");
    const a2 = await registrar(marcaA, edicaoA1, "referencia");
    const a3 = await registrar(marcaA, edicaoA1, "take");
    const b1 = await registrar(marcaB, edicaoB1, "take");
    if (!a1.ok || !a2.ok || !a3.ok || !b1.ok) throw new Error("os registros tinham de entrar");
    return { a1: a1.arquivo, a2: a2.arquivo, a3: a3.arquivo, b1: b1.arquivo };
  }

  it("lista os arquivos da edição da marca por tipo e, dentro do tipo, na ordem; não lista os apagados", async () => {
    const { a1, a2, a3 } = await tres();
    expect((await listarArquivosDaEdicao(marcaA, edicaoA1)).map((a) => a.id)).toEqual([a2.id, a1.id, a3.id]);
    await db().update(edicaoArquivos).set({ estado: "apagado", caminho: null, apagadoEm: AGORA }).where(eq(edicaoArquivos.id, a3.id));
    expect((await listarArquivosDaEdicao(marcaA, edicaoA1)).map((a) => a.id)).toEqual([a2.id, a1.id]);
  });

  it("uma marca não lista arquivo de edição de outra, e a resposta é a mesma de uma edição que não existe", async () => {
    await tres();
    const deOutra = await listarArquivosDaEdicao(marcaB, edicaoA1);
    expect(deOutra).toEqual([]);
    expect(await listarArquivosDaEdicao(marcaA, 987_654)).toEqual(deOutra);
    expect(await listarArquivosDaEdicao(marcaA, edicaoB1)).toEqual([]);
    expect(await listarArquivosDaEdicao(marcaB, edicaoB1)).toHaveLength(1);
    for (const ruim of [0, -1, 1.5, Number.NaN, 2 ** 31, "1", null, undefined]) {
      expect(await listarArquivosDaEdicao(ruim as never, edicaoA1), String(ruim)).toEqual([]);
      expect(await listarArquivosDaEdicao(marcaA, ruim as never), String(ruim)).toEqual([]);
    }
  });

  it("obter: o dono recebe a linha; outra marca, id que não existe e id mal formado recebem a mesma coisa, null", async () => {
    const { a1, b1 } = await tres();
    expect(await obterArquivoDaEdicao(marcaA, a1.id)).toEqual(a1);
    expect(await obterArquivoDaEdicao(marcaB, b1.id)).toEqual(b1);
    const deOutra = await obterArquivoDaEdicao(marcaB, a1.id);
    expect(deOutra).toBeNull();
    expect(await obterArquivoDaEdicao(marcaA, b1.id)).toBeNull();
    expect(await obterArquivoDaEdicao(marcaA, "11111111-1111-4111-8111-111111111111")).toBeNull();
    for (const mal of [a1.id.toUpperCase(), `{${a1.id}}`, a1.id.replaceAll("-", ""), `${a1.id} `, `${a1.id}' or '1'='1`, "'; drop table edicao_arquivos; --", "../x", "", "7", `${a1.id}\n`]) {
      expect(await obterArquivoDaEdicao(marcaA, mal), mal).toBeNull();
    }
    for (const ruim of [0, -1, 1.5, Number.NaN, 2 ** 31, "1", null, undefined]) expect(await obterArquivoDaEdicao(ruim as never, a1.id), String(ruim)).toBeNull();
    expect(await obterArquivoDaEdicao(marcaA, 42 as never)).toBeNull();
    expect((await db().select().from(edicaoArquivos)).length).toBe(4); // a tabela segue inteira
  });

  it("obter devolve também a linha apagada (sem caminho), para quem precisa dizer que o arquivo já saiu", async () => {
    const { a1 } = await tres();
    await db().update(edicaoArquivos).set({ estado: "apagado", caminho: null, apagadoEm: AGORA }).where(eq(edicaoArquivos.id, a1.id));
    expect(await obterArquivoDaEdicao(marcaA, a1.id)).toMatchObject({ id: a1.id, estado: "apagado", caminho: null });
  });
});

describe("vistaPublicaDoArquivo", () => {
  it("o que pode sair do servidor: id, tipo, estado, ordem, tamanho, duração e a guarda; nunca o caminho, a marca nem a edição", async () => {
    const r = await registrar(marcaA, edicaoA1);
    if (!r.ok) throw new Error("tinha de entrar");
    await db().update(edicaoArquivos).set({ duracaoS: "12.340", estado: "guardado" }).where(eq(edicaoArquivos.id, r.arquivo.id));
    const linha = await obterArquivoDaEdicao(marcaA, r.arquivo.id);
    expect(linha).not.toBeNull();
    const vista = vistaPublicaDoArquivo(linha!);
    expect(Object.keys(vista).sort()).toEqual(["duracaoS", "estado", "expiraEm", "id", "ordem", "tamanhoBytes", "tipo"]);
    expect(vista).toEqual({ id: r.arquivo.id, tipo: "take", estado: "guardado", ordem: 1, tamanhoBytes: 1234, duracaoS: 12.34, expiraEm: new Date(AGORA.getTime() + GUARDA_DO_BRUTO_MS).toISOString() });
    const texto = JSON.stringify(vista);
    expect(texto).not.toContain("take/m");
    expect(texto).not.toContain(".video");
    expect(texto).not.toContain("caminho");
    expect(vistaPublicaDoArquivo({ ...linha!, duracaoS: null }).duracaoS).toBeNull();
  });
});

describe("as regras do banco (a rede de segurança por baixo do serviço)", () => {
  async function inserir(valores: { id?: string; edicaoId?: number; clienteId?: number; tipo?: string; caminho?: string | null; tamanho?: number; ordem?: number }) {
    const v = { edicaoId: edicaoA1, clienteId: marcaA, tipo: "take", caminho: null as string | null, tamanho: 10, ordem: 1, ...valores };
    return db().execute(sql`
      insert into edicao_arquivos (id, edicao_id, cliente_id, tipo, caminho, tamanho_bytes, ordem, expira_em)
      values (${v.id ?? "5d1f3a7e-2b4c-4d8e-9f01-a2b3c4d5e6f7"}::uuid, ${v.edicaoId}, ${v.clienteId}, ${v.tipo}, ${v.caminho}, ${v.tamanho}, ${v.ordem}, now())
      returning id`);
  }
  const ID = "5d1f3a7e-2b4c-4d8e-9f01-a2b3c4d5e6f7";

  it("aceita o caminho que o servidor gera (e caminho vazio)", async () => {
    await inserir({ caminho: `take/m${marcaA}/${ID}.video` });
    await db().delete(edicaoArquivos);
    await inserir({ caminho: null });
    await db().delete(edicaoArquivos);
    await inserir({ tipo: "referencia", caminho: `referencia/m${marcaA}/${ID}.video` });
  });

  it("recusa (CHECK, 23514) o caminho que não é o do servidor: subida de pasta, absoluto, outra marca, outro tipo, outro id, maiúscula, extensão", async () => {
    const ruins = [
      "../../etc/passwd",
      `/take/m${marcaA}/${ID}.video`,
      `take/m${marcaB}/${ID}.video`,
      `referencia/m${marcaA}/${ID}.video`,
      `take/m${marcaA}/11111111-1111-4111-8111-111111111111.video`,
      `take/m${marcaA}/${ID.toUpperCase()}.video`,
      `take/m${marcaA}/${ID}.mp4`,
      `take/m${marcaA}/${ID}.video/../x`,
      `take/m0${marcaA}/${ID}.video`,
      `bruto/ed-1.video`,
      "",
    ];
    for (const caminho of ruins) {
      await expect(inserir({ caminho }), caminho).rejects.toSatisfy((e) => codigoDoErro(e) === "23514");
    }
  });

  it("recusa (CHECK) tipo que não é take nem referencia, tamanho zero ou negativo e ordem zero ou negativa", async () => {
    for (const tipo of ["bruto", "Take", "", "take "]) await expect(inserir({ tipo }), tipo).rejects.toSatisfy((e) => codigoDoErro(e) === "23514");
    for (const tamanho of [0, -1]) await expect(inserir({ tamanho }), String(tamanho)).rejects.toSatisfy((e) => codigoDoErro(e) === "23514");
    for (const ordem of [0, -1]) await expect(inserir({ ordem }), String(ordem)).rejects.toSatisfy((e) => codigoDoErro(e) === "23514");
  });

  it("recusa (23505) a mesma ordem do mesmo tipo na mesma edição, mas aceita em outro tipo ou outra edição", async () => {
    await inserir({ id: ID, ordem: 1 });
    await expect(inserir({ id: "6e2a4b8f-3c5d-4e9f-8a12-b3c4d5e6f708", ordem: 1 })).rejects.toSatisfy((e) => codigoDoErro(e) === "23505");
    await inserir({ id: "6e2a4b8f-3c5d-4e9f-8a12-b3c4d5e6f708", ordem: 1, tipo: "referencia" });
    await inserir({ id: "7f3b5c90-4d6e-4fa0-9b23-c4d5e6f70819", ordem: 1, edicaoId: edicaoA2 });
  });

  it("recusa (23503) edição ou marca que não existem", async () => {
    await expect(inserir({ edicaoId: 987_654 })).rejects.toSatisfy((e) => codigoDoErro(e) === "23503");
    await expect(inserir({ clienteId: 987_654 })).rejects.toSatisfy((e) => codigoDoErro(e) === "23503");
  });

  it("R7: o id que o banco gera sozinho também é UUID v4", async () => {
    const r = await db().execute(sql`
      insert into edicao_arquivos (edicao_id, cliente_id, tipo, tamanho_bytes, ordem, expira_em) values (${edicaoA1}, ${marcaA}, 'take', 10, 1, now()) returning id`);
    const id = String((r.rows[0] as { id: string }).id);
    expect(id).toMatch(V4);
    expect(idDeArquivoValido(id)).toBe(true);
  });

  it("apagar a edição apaga as linhas dos arquivos (cascata)", async () => {
    const [temporaria] = await db().insert(edicoes).values({ clienteId: marcaA, roteiroId: (await db().select({ id: roteiros.id }).from(roteiros).limit(1))[0].id, tamanhoBytes: 1, tipoDoArquivo: "video/mp4" }).returning({ id: edicoes.id });
    const r = await registrar(marcaA, temporaria.id);
    expect(r.ok).toBe(true);
    await db().delete(edicoes).where(eq(edicoes.id, temporaria.id));
    expect(await db().select().from(edicaoArquivos).where(eq(edicaoArquivos.edicaoId, temporaria.id))).toHaveLength(0);
  });
});
