/**
 * R3 (retorno de 14/12/2026, "o roteiro levou 12 minutos"): as três versões são escritas ao mesmo tempo, com o tipo de abertura sorteado antes, a evidência é filtrada uma vez por grupo,
 * a falha de uma não derruba as outras e o mesmo pedido em dobro grava um grupo só.
 */
import { eq, sql } from "drizzle-orm";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/ia/cliente", async (importOriginal) => {
  const original = await importOriginal<typeof import("@/ia/cliente")>();
  return { ...original, gerarEstruturado: vi.fn(original.gerarEstruturado) };
});
vi.mock("@/ia/verificador", async (importOriginal) => {
  const original = await importOriginal<typeof import("@/ia/verificador")>();
  return { ...original, gerarComVerificacao: vi.fn(original.gerarComVerificacao) };
});

import { db, getPool } from "@/db";
import { briefings, clientes, geracoesIA, nichos, roteiros, user, versoesDoRoteiro, videos, type TipoAbertura } from "@/db/schema";
import * as cliente from "@/ia/cliente";
import { ErroFreioDeGasto } from "@/ia/freio";
import * as verificador from "@/ia/verificador";
import { ESPERA_PELA_PRIMEIRA_VERSAO, gerarOutraVersao, gerarVersoes } from "@/servicos/versoes";

import { resetarSchema } from "../../scripts/resetar-schema";

const TEMA = "mancha de vinho no sofá";
let nichoId: number;
let clienteId: number;

const escreverDeVerdade = vi.mocked(verificador.gerarComVerificacao).getMockImplementation()!;
let emVoo = 0;
let pico = 0;

/** Cada escrita de roteiro demora um pouco, para dar para ver quantas correm juntas; `falhar` diz quais (pela ordem de chegada) erram. */
function escritaComAtraso(atrasoMs: number, falhar: number[] = []) {
  let chegada = 0;
  vi.mocked(verificador.gerarComVerificacao).mockImplementation(async (params) => {
    if (params.tarefa !== "roteiro") return escreverDeVerdade(params);
    chegada += 1;
    const minha = chegada;
    emVoo += 1;
    pico = Math.max(pico, emVoo);
    try {
      await new Promise((r) => setTimeout(r, atrasoMs));
      if (falhar.includes(minha)) throw new Error(`a escrita ${minha} falhou`);
      return await escreverDeVerdade(params);
    } finally {
      emVoo -= 1;
    }
  });
}

const pedido = (textoTema = TEMA) => ({ origem: "livre" as const, textoTema, objetivo: "conversao" as const });

const chamadasDeRoteiro = () => vi.mocked(verificador.gerarComVerificacao).mock.calls.filter(([p]) => p.tarefa === "roteiro").map(([p]) => p);
const chamadasDoFiltro = () => vi.mocked(cliente.gerarEstruturado).mock.calls.filter(([p]) => p.tarefa === "filtrarEvidenciaPorMarca");

async function semearVideo(idExterno: string, tipoAbertura: TipoAbertura, foraDaCurva: number) {
  await db()
    .insert(videos)
    .values({
      plataforma: "youtube",
      idExterno,
      url: `https://exemplo.invalido/${idExterno}`,
      nichoId,
      titulo: TEMA,
      foraDaCurva: String(foraDaCurva),
      publicadoEm: new Date(),
      idioma: "pt",
      tipoAbertura,
      analise: { assunto: TEMA, gancho: `gancho ${idExterno}`, estrutura: "gancho, demonstracao, fechamento", fechamento: "mostra o resultado", chamadaFinal: "comenta", formato: "fala_para_camera", porQueFuncionou: "mostra o problema" } as never,
    });
}

beforeAll(async () => {
  await resetarSchema(db());
  const [nicho] = await db().insert(nichos).values({ slug: "paralelas", nome: "Produtos de limpeza", termos: ["limpeza"] }).returning();
  nichoId = nicho.id;
  await db().insert(user).values({ id: "par-usuario", name: "Marca", email: "par@exemplo.teste" });
  const [marca] = await db().insert(clientes).values({ usuarioId: "par-usuario", nome: "Marca", nichoId }).returning();
  clienteId = marca.id;
  await db().insert(briefings).values({
    clienteId,
    completo: true,
    perfil: {
      fatos: { oQueVende: "kit tira-mancha", preco: "kit a partir de 89 reais", clienteIdeal: "mora em apartamento", medos: [], frasesDaFala: [], proibicoes: [], cenasFilmaveis: [], concorrentes: [], perfisAdmirados: [] },
      resumo: "produtos de limpeza",
      referencias: [],
    },
  });
}, 60_000);

beforeEach(async () => {
  await db().delete(versoesDoRoteiro);
  await db().delete(roteiros);
  await db().delete(geracoesIA);
  await db().delete(videos);
  emVoo = 0;
  pico = 0;
  vi.mocked(verificador.gerarComVerificacao).mockReset().mockImplementation(escreverDeVerdade);
  vi.mocked(cliente.gerarEstruturado).mockClear();
  delete process.env.FREIO_IA_POR_HORA_USD;
});

afterAll(async () => {
  await getPool().end();
});

async function tresTipos() {
  await semearVideo("v-cena", "cena", 9);
  await semearVideo("v-pergunta", "pergunta", 8);
  await semearVideo("v-numero", "numero", 7);
}

describe("as três versões ao mesmo tempo", () => {
  it("a segunda e a terceira correm juntas, e o grupo sai com as ordens 1, 2 e 3", async () => {
    escritaComAtraso(300);
    const { versoes } = await gerarVersoes(clienteId, pedido());
    expect(pico).toBeGreaterThanOrEqual(2);
    expect(versoes.map((v) => v.ordem)).toEqual([1, 2, 3]);
  });

  it("o tipo de abertura é sorteado antes, um diferente para cada versão", async () => {
    await tresTipos();
    await gerarVersoes(clienteId, pedido());
    const tipos = chamadasDeRoteiro().map((p) => p.instrucaoAbertura?.tipo);
    expect([...tipos].sort()).toEqual(["cena", "numero", "pergunta"]);
  });

  it("com um tipo só na evidência, as três recebem o mesmo (o limite do que há para sortear)", async () => {
    await semearVideo("v-cena", "cena", 9);
    await gerarVersoes(clienteId, pedido());
    expect(chamadasDeRoteiro().map((p) => p.instrucaoAbertura?.tipo)).toEqual(["cena", "cena", "cena"]);
  });

  it("o filtro da evidência roda uma vez por grupo, e as três citam a mesma evidência", async () => {
    await tresTipos();
    await gerarVersoes(clienteId, pedido());
    expect(chamadasDoFiltro()).toHaveLength(1);
    const fornecidas = chamadasDeRoteiro().map((p) => [...(p.evidenciasFornecidas ?? [])].sort());
    expect(fornecidas[0]).toHaveLength(3);
    expect(fornecidas[1]).toEqual(fornecidas[0]);
    expect(fornecidas[2]).toEqual(fornecidas[0]);
  });

  it("sete versões ao mesmo tempo gravam as sete, sem bater no índice de ordem", async () => {
    const { versoes } = await gerarVersoes(clienteId, pedido(), 7);
    expect(versoes.map((v) => v.ordem)).toEqual([1, 2, 3, 4, 5, 6, 7]);
  });

  it("uma que falha não para as outras, e o grupo fica sem buraco na ordem", async () => {
    escritaComAtraso(50, [2]);
    const { grupo, versoes } = await gerarVersoes(clienteId, pedido());
    expect(versoes.map((v) => v.ordem)).toEqual([1, 2]);
    expect(versoes.every((v) => v.notas !== null)).toBe(true);
    await expect(gerarOutraVersao(clienteId, grupo)).resolves.toMatchObject({ ordem: 3 });
  });

  it("todas falham: o erro sobe e nada é gravado", async () => {
    escritaComAtraso(20, [1, 2, 3]);
    await expect(gerarVersoes(clienteId, pedido())).rejects.toThrow("a escrita");
    expect(await db().select().from(versoesDoRoteiro)).toHaveLength(0);
  });

  it("o freio de gasto por marca continua valendo: acima do limite, nada é escrito", async () => {
    await db().insert(geracoesIA).values({ tarefa: "roteiro", versaoPrompt: "x", modelo: "x", clienteId, entradas: {}, custoUsd: "1.000000" });
    process.env.FREIO_IA_POR_HORA_USD = "0.5";
    await expect(gerarVersoes(clienteId, pedido())).rejects.toBeInstanceOf(ErroFreioDeGasto);
    expect(await db().select().from(versoesDoRoteiro)).toHaveLength(0);
  });
});

describe("o mesmo pedido em dobro", () => {
  it("duas chamadas ao mesmo tempo, mesma marca e mesmo tema, gravam um grupo só e pagam uma vez", async () => {
    escritaComAtraso(200);
    const [a, b] = await Promise.all([gerarVersoes(clienteId, pedido()), gerarVersoes(clienteId, pedido())]);
    expect(b.grupo).toBe(a.grupo);
    expect(await db().select().from(versoesDoRoteiro)).toHaveLength(3);
    expect(chamadasDeRoteiro()).toHaveLength(3);
  });

  it("outro tema ao mesmo tempo é outro grupo, e depois que termina o mesmo pedido escreve de novo", async () => {
    escritaComAtraso(100);
    const [a, b] = await Promise.all([gerarVersoes(clienteId, pedido()), gerarVersoes(clienteId, pedido("outro tema"))]);
    expect(b.grupo).not.toBe(a.grupo);
    const c = await gerarVersoes(clienteId, pedido());
    expect(c.grupo).not.toBe(a.grupo);
  });

  it("se a primeira falha, o pedido seguinte não herda o erro", async () => {
    escritaComAtraso(20, [1, 2, 3]);
    await expect(gerarVersoes(clienteId, pedido())).rejects.toThrow();
    escritaComAtraso(20);
    await expect(gerarVersoes(clienteId, pedido())).resolves.toBeTruthy();
  });
});

describe("medir as etapas (a consulta que a central roda)", () => {
  it("cada escrita e o filtro guardam a duração, e a segunda tentativa se conta por consulta", async () => {
    await tresTipos();
    await gerarVersoes(clienteId, pedido());
    const linhas = await db().select().from(geracoesIA).where(eq(geracoesIA.clienteId, clienteId));
    for (const tarefa of ["filtrarEvidenciaPorMarca", "roteiro", "verificarTexto", "notaDaVersao"]) {
      const da = linhas.filter((l) => l.tarefa === tarefa);
      expect(da.length, tarefa).toBeGreaterThan(0);
      expect(da.every((l) => l.duracaoMs !== null), tarefa).toBe(true);
    }
    const { rows } = await db().execute(
      sql`select count(*) filter (where entradas->>'tentativa' = '1')::int as primeiras, count(*) filter (where entradas->>'tentativa' = '2')::int as segundas from geracoes_ia where tarefa = 'roteiro' and entradas ? 'tentativa'`,
    );
    expect(rows[0]).toEqual({ primeiras: 3, segundas: 0 });
  });
});

/** A escrita passo a passo: quando cada versão sai, quando "começa a responder" e quando termina. */
function cliente_de_roteiro(plano: (numero: number) => { comecaMs: number | null; terminaMs: number; falha?: boolean }) {
  const passos: string[] = [];
  const deVerdade = vi.mocked(cliente.gerarEstruturado).getMockImplementation()!;
  let numero = 0;
  const sistemas: string[] = [];
  const espiao = vi.mocked(cliente.gerarEstruturado);
  espiao.mockImplementation(async (params) => {
    if (params.tarefa !== "roteiro") return deVerdade(params);
    numero += 1;
    const eu = numero;
    const { comecaMs, terminaMs, falha } = plano(eu);
    sistemas.push(params.sistemaEstavel);
    passos.push(`sai ${eu}`);
    const { aoComecarAResponder, ...resto } = params;
    if (comecaMs !== null) {
      await new Promise((r) => setTimeout(r, comecaMs));
      passos.push(`comeca ${eu}`);
      aoComecarAResponder?.();
    }
    await new Promise((r) => setTimeout(r, terminaMs - (comecaMs ?? 0)));
    passos.push(`termina ${eu}`);
    if (falha) throw new Error(`a escrita ${eu} falhou`);
    return deVerdade(resto as typeof params);
  });
  return { passos, sistemas, desfazer: () => espiao.mockImplementation(deVerdade) };
}

describe("a segunda e a terceira esperam a primeira começar a responder (o cache do prompt)", () => {
  const TETO = ESPERA_PELA_PRIMEIRA_VERSAO.tetoMs;
  afterEach(() => {
    ESPERA_PELA_PRIMEIRA_VERSAO.tetoMs = TETO;
  });

  it("saem depois do começo da primeira e antes do fim dela, com o mesmo sistema (o que o cache reaproveita)", async () => {
    const { passos, sistemas, desfazer } = cliente_de_roteiro(() => ({ comecaMs: 100, terminaMs: 600 }));
    await gerarVersoes(clienteId, pedido());
    desfazer();
    expect(passos.slice(0, 2)).toEqual(["sai 1", "comeca 1"]);
    expect(passos.indexOf("sai 2")).toBeGreaterThan(passos.indexOf("comeca 1"));
    expect(passos.indexOf("sai 3")).toBeLessThan(passos.indexOf("termina 1"));
    expect(new Set(sistemas).size).toBe(1);
  });

  it("se a primeira demora a começar, as outras saem no teto", async () => {
    ESPERA_PELA_PRIMEIRA_VERSAO.tetoMs = 150;
    const { passos, desfazer } = cliente_de_roteiro((n) => (n === 1 ? { comecaMs: null, terminaMs: 1500 } : { comecaMs: 10, terminaMs: 50 }));
    const inicio = Date.now();
    await gerarVersoes(clienteId, pedido());
    desfazer();
    expect(passos.indexOf("sai 2")).toBeLessThan(passos.indexOf("termina 1"));
    expect(passos.indexOf("sai 3")).toBeLessThan(passos.indexOf("termina 1"));
    expect(Date.now() - inicio).toBeGreaterThanOrEqual(150);
  });

  it("se a primeira falha antes de começar, as outras saem na hora, sem esperar o teto", async () => {
    const { passos, desfazer } = cliente_de_roteiro((n) => (n === 1 ? { comecaMs: null, terminaMs: 30, falha: true } : { comecaMs: 10, terminaMs: 50 }));
    const inicio = Date.now();
    const { versoes } = await gerarVersoes(clienteId, pedido());
    desfazer();
    expect(passos.indexOf("sai 2")).toBeGreaterThan(passos.indexOf("termina 1"));
    expect(versoes.map((v) => v.ordem)).toEqual([1, 2]);
    expect(Date.now() - inicio).toBeLessThan(5_000);
  });
});
