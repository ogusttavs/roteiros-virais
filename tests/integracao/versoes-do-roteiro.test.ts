/**
 * As versões do roteiro (E26, o 4b), contra o Postgres real e com o simulador de IA: três versões do mesmo tema com as três notas de um juiz separado, nenhuma delas é "roteiro" até a pessoa
 * escolher ("Ficar com esta" copia a linha pronta), "Gerar outra" escreve mais uma sabendo as anteriores, o teto de segurança do dia, o isolamento por marca e a nota que falha sem derrubar.
 */
import { eq } from "drizzle-orm";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

import { db, getPool } from "@/db";
import { briefings, clientes, nichos, roteiros, user, versoesDoRoteiro } from "@/db/schema";
import * as cliente from "@/ia/cliente";
import * as verificador from "@/ia/verificador";
import { config, hojeISO } from "@/lib/config";
import { ErroRoteiro, roteirosDoCliente } from "@/servicos/roteiro";
import { ficarComVersao, gerarOutraVersao, gerarVersoes, notaDoObjetivo, ordenarVersoes, versoesDoGrupo, type VersaoDoGrupo } from "@/servicos/versoes";
import { textosRoteiro } from "@/textos/roteiro";

import { resetarSchema } from "../../scripts/resetar-schema";

/** Passa para a IA de verdade (o simulador), mas deixa ver e, quando o teste pede, derrubar o juiz. */
vi.mock("@/ia/cliente", async (importOriginal) => {
  const original = await importOriginal<typeof import("@/ia/cliente")>();
  return { ...original, gerarEstruturado: vi.fn(original.gerarEstruturado) };
});
vi.mock("@/ia/verificador", async (importOriginal) => {
  const original = await importOriginal<typeof import("@/ia/verificador")>();
  return { ...original, gerarComVerificacao: vi.fn(original.gerarComVerificacao) };
});

let nichoId: number;
let clienteId: number;
let outraMarcaId: number;

const TEMA = "o que fazer quando a mancha volta depois da limpeza";

function briefingCompleto(id: number) {
  return {
    clienteId: id,
    completo: true,
    perfil: {
      fatos: { oQueVende: "kit tira-mancha", preco: "kit a partir de 89 reais", clienteIdeal: "mora em apartamento", medos: [], frasesDaFala: [], proibicoes: [], cenasFilmaveis: [], concorrentes: [], perfisAdmirados: [] },
      resumo: "produtos de limpeza",
      referencias: [],
    },
  };
}

function pedido(textoTema = TEMA, extra: Record<string, unknown> = {}) {
  return { origem: "livre" as const, textoTema, objetivo: "conversao" as const, ...extra };
}

beforeAll(async () => {
  await resetarSchema(db());
  const [nicho] = await db().insert(nichos).values({ slug: "versoes-do-roteiro", nome: "Produtos de limpeza", termos: ["limpeza"] }).returning();
  nichoId = nicho.id;
  await db().insert(user).values([
    { id: "vr-usuario", name: "Marca", email: "vr@exemplo.teste" },
    { id: "vr-outro", name: "Outra", email: "vr-outro@exemplo.teste" },
  ]);
  const [marca] = await db().insert(clientes).values({ usuarioId: "vr-usuario", nome: "Marca", nichoId }).returning();
  const [outra] = await db().insert(clientes).values({ usuarioId: "vr-outro", nome: "Outra", nichoId }).returning();
  clienteId = marca.id;
  outraMarcaId = outra.id;
  await db().insert(briefings).values([briefingCompleto(clienteId), briefingCompleto(outraMarcaId)]);
}, 60_000);

beforeEach(async () => {
  await db().delete(versoesDoRoteiro);
  await db().delete(roteiros);
  vi.mocked(verificador.gerarComVerificacao).mockClear();
  vi.mocked(cliente.gerarEstruturado).mockClear();
});

afterAll(async () => {
  await getPool().end();
});

function notas(viralizar: number, chamarem: number, lembrarem: number) {
  return { viralizar, chamarem, lembrarem, fraseDoObjetivo: "f", jeitoDiferente: "j" };
}

function versaoFalsa(ordem: number, n: ReturnType<typeof notas> | null): VersaoDoGrupo {
  return {
    id: ordem,
    grupo: "g",
    ordem,
    tema: "t",
    objetivo: "conversao",
    formato: "reels",
    estilo: "falado",
    conteudo: {} as VersaoDoGrupo["conteudo"],
    notas: n,
    escolhida: false,
    roteiroId: null,
    criadoEm: new Date(),
  };
}

describe("a ordem da comparação", () => {
  it("pela nota do objetivo escolhido; empate pela média das três; empate de novo pela ordem de escrita", () => {
    const lista = [versaoFalsa(1, notas(8, 7, 7)), versaoFalsa(2, notas(5, 9, 8)), versaoFalsa(3, notas(9, 9, 5)), versaoFalsa(4, notas(5, 9, 8))];
    // Objetivo "te chamem": 9 (2), 9 (3), 9 (4), 7 (1). Entre os 9, a média: v3 (7,67), v2 e v4 (7,33). Empate entre v2 e v4: a ordem de escrita.
    expect(ordenarVersoes(lista, "conversao").map((v) => v.ordem)).toEqual([3, 2, 4, 1]);
    // Objetivo "mais gente te conheça" (viralizar): 9 (3), 8 (1), 5 (2) e 5 (4).
    expect(ordenarVersoes(lista, "alcance").map((v) => v.ordem)).toEqual([3, 1, 2, 4]);
    // "lembrem de você": 8 (2), 8 (4), 7 (1), 5 (3).
    expect(ordenarVersoes(lista, "engajamento").map((v) => v.ordem)).toEqual([2, 4, 1, 3]);
  });

  it("a versão sem nota (o juiz falhou) vai depois das que têm, pela ordem de escrita, e a lista original não muda", () => {
    const lista = [versaoFalsa(1, null), versaoFalsa(2, notas(5, 5, 5)), versaoFalsa(3, null)];
    expect(ordenarVersoes(lista, "conversao").map((v) => v.ordem)).toEqual([2, 1, 3]);
    expect(lista.map((v) => v.ordem)).toEqual([1, 2, 3]);
    expect(notaDoObjetivo(notas(1, 2, 3), "alcance")).toBe(1);
    expect(notaDoObjetivo(notas(1, 2, 3), "conversao")).toBe(2);
    expect(notaDoObjetivo(notas(1, 2, 3), "engajamento")).toBe(3);
  });
});

describe("gerarVersoes", () => {
  it("escreve três versões do mesmo tema e do mesmo objetivo, com as três notas, e nenhuma vira roteiro", async () => {
    const { grupo, versoes } = await gerarVersoes(clienteId, pedido(`${TEMA} [notas 9.1 8.2 7.6]`));
    expect(versoes.map((v) => v.ordem)).toEqual([1, 2, 3]);
    expect(new Set(versoes.map((v) => v.grupo))).toEqual(new Set([grupo]));
    for (const v of versoes) {
      expect(v.objetivo).toBe("conversao");
      expect(v.escolhida).toBe(false);
      expect(v.roteiroId).toBeNull();
      expect(v.notas).toMatchObject({ viralizar: 9.1, chamarem: 8.2, lembrarem: 7.6 });
      expect(v.notas?.fraseDoObjetivo).toBeTruthy();
      expect(v.notas?.jeitoDiferente).toBeTruthy();
    }
    // Enquanto ninguém escolhe, não há roteiro nenhum: nem na agenda nem no histórico.
    expect(await db().select().from(roteiros)).toHaveLength(0);
    expect(await roteirosDoCliente(clienteId, 50)).toHaveLength(0);
  });

  it("a segunda versão recebe o gancho da primeira, e a terceira os das duas, como roteiros recentes", async () => {
    await gerarVersoes(clienteId, pedido());
    const entradas = vi
      .mocked(verificador.gerarComVerificacao)
      .mock.calls.filter(([params]) => params.tarefa === "roteiro")
      .map(([params]) => String(params.entrada));
    expect(entradas.length).toBeGreaterThanOrEqual(3);
    const linhas = await db().select().from(versoesDoRoteiro).orderBy(versoesDoRoteiro.ordem);
    const ganchos = linhas.map((l) => (l.valores as { conteudo: { gancho: string } }).conteudo.gancho);
    // A primeira geração não tinha nada para evitar; a seguinte lista a primeira como "outra versão deste mesmo tema, escrita agora".
    expect(entradas[0]).not.toContain("outra versão deste mesmo tema");
    const comVersoes = entradas.filter((e) => e.includes("outra versão deste mesmo tema, escrita agora"));
    expect(comVersoes.length).toBeGreaterThanOrEqual(2);
    expect(comVersoes.some((e) => e.includes(ganchos[0]))).toBe(true);
    expect(comVersoes.some((e) => e.includes(ganchos[0]) && e.includes(ganchos[1]))).toBe(true);
  });

  it("o verificador da versão seguinte confere o gancho e o tipo de abertura da anterior, como se ela já fosse um roteiro recente", async () => {
    await gerarVersoes(clienteId, pedido(), 3);
    const chamadas = vi
      .mocked(verificador.gerarComVerificacao)
      .mock.calls.filter(([params]) => params.tarefa === "roteiro")
      .map(([params]) => params);
    const linhas = await db().select().from(versoesDoRoteiro).orderBy(versoesDoRoteiro.ordem);
    const valores = linhas.map((l) => l.valores as { conteudo: { gancho: string }; tipoAbertura: string | null });
    expect(valores[0].tipoAbertura).not.toBeNull();
    // A segunda confere com o gancho da primeira; a terceira com os dois, o mais recente primeiro.
    expect(chamadas[1].ganchosUltimos5).toEqual([valores[0].conteudo.gancho]);
    expect(chamadas[2].ganchosUltimos5).toEqual([valores[1].conteudo.gancho, valores[0].conteudo.gancho]);
    expect(chamadas[1].ganchosRecentes).toContain(valores[0].conteudo.gancho);
    // O tipo de abertura anterior para o verificador é o da versão que acabou de ser escrita (ou nenhum, quando o serviço mandou repetir de propósito).
    expect([null, valores[0].tipoAbertura]).toContain(chamadas[1].tipoAberturaAnterior);
    expect([null, valores[1].tipoAbertura]).toContain(chamadas[2].tipoAberturaAnterior);
    expect(chamadas[0].ganchosUltimos5).toEqual([]);
  });

  it("em Story e em vídeo sem fala, a próxima versão também recebe o que a anterior abriu dizendo (nunca um gancho vazio)", async () => {
    for (const extra of [{ formato: "story" as const }, { estilo: "sem_fala" as const }]) {
      vi.mocked(verificador.gerarComVerificacao).mockClear();
      await gerarVersoes(clienteId, pedido(`${TEMA} ${Object.keys(extra)[0]}`, extra), 2);
      const entradas = vi
        .mocked(verificador.gerarComVerificacao)
        .mock.calls.filter(([params]) => params.tarefa === "roteiro")
        .map(([params]) => String(params.entrada));
      const segunda = entradas[1];
      expect(segunda).toContain("outra versão deste mesmo tema, escrita agora");
      expect(segunda).not.toContain('gancho: ""');
    }
  });

  it("o juiz recebe a mesma rubrica nas três versões e o roteiro de uma só por vez", async () => {
    await gerarVersoes(clienteId, pedido());
    const chamadas = vi.mocked(cliente.gerarEstruturado).mock.calls.filter(([params]) => params.tarefa === "notaDaVersao");
    expect(chamadas).toHaveLength(3);
    const sistemas = new Set(chamadas.map(([params]) => params.sistemaEstavel));
    expect(sistemas.size).toBe(1);
    for (const [params] of chamadas) {
      expect(String(params.entrada)).toContain("Título do roteiro:");
      expect(String(params.entrada)).not.toContain("outra versão");
    }
  });

  it("o juiz que falha não derruba a geração: a versão fica sem nota", async () => {
    const original = vi.mocked(cliente.gerarEstruturado).getMockImplementation()!;
    vi.mocked(cliente.gerarEstruturado).mockImplementation(async (params) => {
      if (params.tarefa === "notaDaVersao") throw new Error("juiz fora do ar");
      return original(params);
    });
    try {
      const { versoes } = await gerarVersoes(clienteId, pedido());
      expect(versoes).toHaveLength(3);
      expect(versoes.every((v) => v.notas === null)).toBe(true);
      // Sem nota, a ordem é a de escrita.
      expect(ordenarVersoes(versoes, "conversao").map((v) => v.ordem)).toEqual([1, 2, 3]);
    } finally {
      vi.mocked(cliente.gerarEstruturado).mockImplementation(original);
    }
  });

  it("se a primeira versão falha, nada fica gravado e o erro sobe", async () => {
    const original = vi.mocked(verificador.gerarComVerificacao).getMockImplementation()!;
    vi.mocked(verificador.gerarComVerificacao).mockImplementation(async () => {
      throw new ErroRoteiro("a IA nao respondeu");
    });
    try {
      await expect(gerarVersoes(clienteId, pedido())).rejects.toThrow("a IA nao respondeu");
      expect(await db().select().from(versoesDoRoteiro)).toHaveLength(0);
    } finally {
      vi.mocked(verificador.gerarComVerificacao).mockImplementation(original);
    }
  });

  it("se a segunda falha, o grupo fica com a primeira", async () => {
    const original = vi.mocked(verificador.gerarComVerificacao).getMockImplementation()!;
    let chamadas = 0;
    vi.mocked(verificador.gerarComVerificacao).mockImplementation(async (params) => {
      if (params.tarefa === "roteiro") {
        chamadas += 1;
        if (chamadas === 2) throw new ErroRoteiro("a IA nao respondeu a segunda");
      }
      return original(params);
    });
    try {
      const { versoes } = await gerarVersoes(clienteId, pedido());
      expect(versoes.map((v) => v.ordem)).toEqual([1]);
    } finally {
      vi.mocked(verificador.gerarComVerificacao).mockImplementation(original);
    }
  });
});

describe("o teto de segurança do dia", () => {
  it("recusa antes de gastar qualquer chamada, com a frase própria, e a partir do que já foi escrito hoje", async () => {
    const teto = config.regras.roteirosPorDiaMax;
    try {
      config.regras.roteirosPorDiaMax = 4;
      const { versoes } = await gerarVersoes(clienteId, pedido());
      expect(versoes).toHaveLength(3);
      vi.mocked(cliente.gerarEstruturado).mockClear();
      vi.mocked(verificador.gerarComVerificacao).mockClear();
      // Mais três passariam de quatro.
      await expect(gerarVersoes(clienteId, pedido())).rejects.toThrow(textosRoteiro.versoes.tetoDoDia);
      // Mais uma cabe (4 de 4); a seguinte não.
      const outra = await gerarOutraVersao(clienteId, versoes[0].grupo);
      expect(outra.ordem).toBe(4);
      await expect(gerarOutraVersao(clienteId, versoes[0].grupo)).rejects.toBeInstanceOf(ErroRoteiro);
      // O teto é de cada marca: a outra continua livre.
      const daOutra = await gerarVersoes(outraMarcaId, pedido(), 1);
      expect(daOutra.versoes).toHaveLength(1);
      // E é do dia: o que foi escrito antes de hoje não conta.
      await db().update(versoesDoRoteiro).set({ criadoEm: new Date(Date.now() - 3 * 86_400_000) }).where(eq(versoesDoRoteiro.clienteId, clienteId));
      const deNovo = await gerarVersoes(clienteId, pedido(), 3);
      expect(deNovo.versoes).toHaveLength(3);
    } finally {
      config.regras.roteirosPorDiaMax = teto;
    }
  });
});

describe("gerarOutraVersao", () => {
  it("escreve mais uma do mesmo grupo e do mesmo pedido, sabendo o gancho das que já existem, com as notas", async () => {
    const { grupo, versoes } = await gerarVersoes(clienteId, pedido(`${TEMA} [notas 6.0 6.5 7.0]`), 2);
    vi.mocked(verificador.gerarComVerificacao).mockClear();
    const nova = await gerarOutraVersao(clienteId, grupo);
    expect(nova.ordem).toBe(3);
    expect(nova.grupo).toBe(grupo);
    expect(nova.notas).toMatchObject({ viralizar: 6.0, chamarem: 6.5, lembrarem: 7.0 });
    const entrada = String(vi.mocked(verificador.gerarComVerificacao).mock.calls.find(([p]) => p.tarefa === "roteiro")![0].entrada);
    expect(entrada).toContain("outra versão deste mesmo tema, escrita agora");
    expect(entrada).toContain(versoes[0].conteudo.gancho);
    expect(await versoesDoGrupo(clienteId, grupo)).toHaveLength(3);
  });

  it("o grupo de outra marca não existe para quem pede", async () => {
    const { grupo } = await gerarVersoes(clienteId, pedido(), 1);
    await expect(gerarOutraVersao(outraMarcaId, grupo)).rejects.toBeInstanceOf(ErroRoteiro);
    expect(await versoesDoGrupo(outraMarcaId, grupo)).toEqual([]);
  });
});

describe("ficarComVersao", () => {
  it("cria o roteiro do dia com o que já estava pronto, uma vez só, e as outras versões continuam guardadas", async () => {
    const { grupo, versoes } = await gerarVersoes(clienteId, pedido());
    const escolhida = versoes[1];
    const roteiro = await ficarComVersao(clienteId, escolhida.id);

    expect(roteiro.clienteId).toBe(clienteId);
    expect(roteiro.status).toBe("gerado");
    expect(roteiro.conteudo).toEqual(escolhida.conteudo);
    expect(roteiro.tema).toBe(escolhida.tema);
    expect(roteiro.objetivo).toBe("conversao");
    expect(await roteirosDoCliente(clienteId, 50)).toHaveLength(1);

    const depois = await versoesDoGrupo(clienteId, grupo);
    expect(depois.find((v) => v.id === escolhida.id)).toMatchObject({ escolhida: true, roteiroId: roteiro.id });
    expect(depois.filter((v) => !v.escolhida)).toHaveLength(2);

    // Escolher de novo devolve o mesmo roteiro.
    const denovo = await ficarComVersao(clienteId, escolhida.id);
    expect(denovo.id).toBe(roteiro.id);
    expect(await db().select().from(roteiros)).toHaveLength(1);
  });

  it("o dia do roteiro é o de hoje, na hora de escolher, e o do pedido quando a pessoa planejou um dia", async () => {
    const { versoes } = await gerarVersoes(clienteId, pedido(), 1);
    // A versão foi escrita "ontem" (o dia guardado na linha pronta), e a pessoa escolhe hoje.
    const [linha] = await db().select().from(versoesDoRoteiro).where(eq(versoesDoRoteiro.id, versoes[0].id));
    await db()
      .update(versoesDoRoteiro)
      .set({ valores: { ...(linha.valores as Record<string, unknown>), data: "2020-01-01" } })
      .where(eq(versoesDoRoteiro.id, linha.id));
    const hoje = await ficarComVersao(clienteId, versoes[0].id);
    expect(hoje.data).toBe(hojeISO());

    const amanha = new Date(Date.now() + 36 * 3_600_000);
    const planejado = hojeISO(amanha);
    const { versoes: planejadas } = await gerarVersoes(clienteId, pedido(`${TEMA} planejado`, { data: planejado }), 1);
    const roteiro = await ficarComVersao(clienteId, planejadas[0].id);
    expect(roteiro.data).toBe(planejado);
  });

  it("dois pedidos ao mesmo tempo criam um roteiro só", async () => {
    const { versoes } = await gerarVersoes(clienteId, pedido(), 1);
    const resultados = await Promise.allSettled([ficarComVersao(clienteId, versoes[0].id), ficarComVersao(clienteId, versoes[0].id)]);
    const feitos = resultados.filter((r): r is PromiseFulfilledResult<Awaited<ReturnType<typeof ficarComVersao>>> => r.status === "fulfilled");
    expect(feitos.length).toBeGreaterThanOrEqual(1);
    expect(new Set(feitos.map((r) => r.value.id)).size).toBe(1);
    expect(await db().select().from(roteiros)).toHaveLength(1);
  });

  it("a versão de outra marca não vira roteiro de quem pede", async () => {
    const { versoes } = await gerarVersoes(clienteId, pedido(), 1);
    // Para a outra marca a versão simplesmente não existe (nunca "já está sendo escolhida").
    await expect(ficarComVersao(outraMarcaId, versoes[0].id)).rejects.toThrow("versao nao encontrada");
    expect(await db().select().from(roteiros)).toHaveLength(0);
    expect((await db().select().from(versoesDoRoteiro).where(eq(versoesDoRoteiro.id, versoes[0].id)))[0].escolhidaEm).toBeNull();
  });
});
