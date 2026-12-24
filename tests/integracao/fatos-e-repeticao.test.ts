/**
 * R12 (retorno de 14/12/2026): a memória das frases dela entra no roteiro, no carrossel e nos ganchos, sempre da marca certa, e as três gerações ligam as reprovações novas. O roteiro longo tem
 * a mesma prova em `roteiro-longo.test.ts`.
 */
import { eq } from "drizzle-orm";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/ia/verificador", async (importOriginal) => {
  const original = await importOriginal<typeof import("@/ia/verificador")>();
  return { ...original, gerarComVerificacao: vi.fn(original.gerarComVerificacao) };
});

import { db, getPool } from "@/db";
import { briefings, carrosseis, clientes, nichos, roteiros, user, type ConteudoRoteiro, type PerfilCompilado } from "@/db/schema";
import { acharCitacaoDeComentarios } from "@/ia/falas-da-marca";
import * as verificador from "@/ia/verificador";
import { gerarCarrossel } from "@/servicos/carrossel";
import { frasesUsadasDaMarca } from "@/servicos/frases-usadas";
import { pedirGanchosAlternativos } from "@/servicos/ganchos-alternativos";
import { gerarRoteiro } from "@/servicos/roteiro";

import { resetarSchema } from "../../scripts/resetar-schema";

const FRASE_A = "o deserto não é lugar de morada";
const FRASE_B = "quem cuida de si cuida do outro";
const TEMA = "como atravessar uma fase difícil";
const DIA_MS = 24 * 60 * 60 * 1000;
let marcaA: number;
let marcaB: number;

const perfil = (frases: string[]): PerfilCompilado => ({
  fatos: { oQueVende: "terapia", preco: "", clienteIdeal: "adultos", medos: [], frasesDaFala: frases, proibicoes: [], cenasFilmaveis: [], concorrentes: [], perfisAdmirados: [] },
  resumo: "atendimento terapêutico",
  referencias: [],
});

const conteudo = (corpo: string, porQueAssim: ConteudoRoteiro["porQueAssim"] = []): ConteudoRoteiro => ({
  titulo: "t",
  duracaoS: 40,
  gancho: "g",
  corpo,
  fechamento: "f",
  chamadaFinal: "c",
  cartoes: null,
  porQueAssim,
  cenas: [],
  ondeGravar: "aqui",
  edicao: { textoNaTela: [], ritmoDeCorte: "moderado", recursos: [], audio: null, referencia: null },
  evidencias: [],
  semEvidencia: true,
  forcaEvidencia: null,
});

async function guardarRoteiro(clienteId: number, corpo: string, diasAtras = 1, extra: ConteudoRoteiro["porQueAssim"] = []) {
  const [r] = await db()
    .insert(roteiros)
    .values({ clienteId, data: "2026-12-14", tema: "tema", origem: "sugerido", objetivo: "alcance", conteudo: conteudo(corpo, extra), criadoEm: new Date(Date.now() - diasAtras * DIA_MS) })
    .returning({ id: roteiros.id });
  return r.id;
}

function ultima(tarefa: string) {
  const chamadas = vi.mocked(verificador.gerarComVerificacao).mock.calls.filter(([p]) => p.tarefa === tarefa);
  expect(chamadas.length, tarefa).toBeGreaterThan(0);
  const p = chamadas[chamadas.length - 1][0];
  return { entrada: String(p.entrada), semCitacao: p.semCitacaoDeComentarios, frases: p.frasesSemRepetir, pedido: p.pedidoDaPessoa };
}

beforeAll(async () => {
  await resetarSchema(db());
  const [nicho] = await db().insert(nichos).values({ slug: "frases-teste", nome: "Terapia de teste", termos: [] }).returning();
  for (const [id, frases] of [["a", [FRASE_A, FRASE_B, "olha só"]], ["b", [FRASE_A]]] as const) {
    await db().insert(user).values({ id: `frases-${id}`, name: id, email: `frases-${id}@exemplo.teste`, role: "cliente" });
    const [m] = await db().insert(clientes).values({ usuarioId: `frases-${id}`, nome: `[teste] Frases ${id}`, nichoId: nicho.id, tipo: "negocio" }).returning();
    await db().insert(briefings).values({ clienteId: m.id, completo: true, perfil: perfil([...frases]) });
    if (id === "a") marcaA = m.id;
    else marcaB = m.id;
  }
}, 60_000);

beforeEach(async () => {
  await db().delete(carrosseis);
  await db().delete(roteiros);
  vi.mocked(verificador.gerarComVerificacao).mockClear();
});

afterAll(async () => {
  await getPool().end();
});

describe("frasesUsadasDaMarca", () => {
  it("devolve só as frases que já saíram nos roteiros DESTA marca nos últimos 7 dias", async () => {
    await guardarRoteiro(marcaA, `Lembra: ${FRASE_A.toUpperCase()}.`);
    await guardarRoteiro(marcaB, FRASE_B);
    expect(await frasesUsadasDaMarca(marcaA, [FRASE_A, FRASE_B])).toEqual([FRASE_A]);
    // A frase que só a marca B usou não bloqueia a marca A, e vice-versa.
    expect(await frasesUsadasDaMarca(marcaB, [FRASE_A, FRASE_B])).toEqual([FRASE_B]);
  });

  it("roteiro de oito dias atrás já não conta, e o que só está no porQueAssim não foi falado", async () => {
    await guardarRoteiro(marcaA, FRASE_A, 8);
    await guardarRoteiro(marcaA, "outra coisa", 1, [{ regra: "R-1", motivo: FRASE_B }]);
    expect(await frasesUsadasDaMarca(marcaA, [FRASE_A, FRASE_B])).toEqual([]);
  });

  it("frase com o nome da marca e chamada não entram, mesmo já ditas", async () => {
    const comNome = "no [teste] Frases a a gente cuida de você";
    const chamada = "me chama no whatsapp agora mesmo";
    await guardarRoteiro(marcaA, `${comNome}. ${chamada}. ${FRASE_A}`);
    expect(await frasesUsadasDaMarca(marcaA, [comNome, chamada, FRASE_A])).toEqual([FRASE_A]);
  });

  it("T12: o fato do negócio (produto, preço) dito em outro roteiro não é \"frase dela\": só as frases do perfil entram na lista", async () => {
    await guardarRoteiro(marcaA, `Vende o kit multiuso por R$ 65. ${FRASE_A}`);
    expect(await frasesUsadasDaMarca(marcaA, [FRASE_A])).toEqual([FRASE_A]);
    expect(await frasesUsadasDaMarca(marcaA, [])).toEqual([]);
  });

  it("a frase que a própria pessoa escreveu no pedido não é repetição", async () => {
    await guardarRoteiro(marcaA, `${FRASE_A}. ${FRASE_B}`);
    expect(await frasesUsadasDaMarca(marcaA, [FRASE_A, FRASE_B], [`fale sobre: ${FRASE_A}`, null])).toEqual([FRASE_B]);
  });
});

describe("o roteiro, o carrossel e os ganchos recebem o que não repetir", () => {
  it("dois roteiros seguidos: o segundo leva a frase na entrada e na reprovação por código", async () => {
    await gerarRoteiro(marcaA, { origem: "livre", textoTema: TEMA, objetivo: "alcance" });
    expect(ultima("roteiro")).toMatchObject({ semCitacao: true, frases: [] });
    expect(ultima("roteiro").entrada).not.toContain("frases_ja_usadas");

    await db().update(roteiros).set({ conteudo: conteudo(`Porque ${FRASE_A}.`) }).where(eq(roteiros.clienteId, marcaA));
    await gerarRoteiro(marcaA, { origem: "livre", textoTema: "outro assunto", objetivo: "alcance" });
    const segunda = ultima("roteiro");
    expect(segunda.frases).toEqual([FRASE_A]);
    expect(segunda.entrada).toContain(`<frases_ja_usadas>\n- ${FRASE_A}\n</frases_ja_usadas>`);
  });

  it("a frase de outra marca não entra", async () => {
    await guardarRoteiro(marcaB, FRASE_A);
    await gerarRoteiro(marcaA, { origem: "livre", textoTema: TEMA, objetivo: "alcance" });
    expect(ultima("roteiro").frases).toEqual([]);
  });

  it("carrossel", async () => {
    await guardarRoteiro(marcaA, FRASE_A);
    await gerarCarrossel(marcaA, { quantidade: 5, de: { origem: "tema", texto: TEMA } });
    const c = ultima("carrossel");
    expect(c).toMatchObject({ semCitacao: true, frases: [FRASE_A] });
    expect(c.entrada).toContain(`- ${FRASE_A}`);
  });

  it("ganchos alternativos", async () => {
    const id = await guardarRoteiro(marcaA, FRASE_A);
    await pedirGanchosAlternativos(marcaA, id);
    const g = ultima("ganchosAlternativos");
    expect(g).toMatchObject({ semCitacao: true, frases: [FRASE_A] });
    expect(g.entrada).toContain(`- ${FRASE_A}`);
  });
});

/**
 * Achado 2 da revisão de 23/12/2026: a contagem de comentários que a PRÓPRIA pessoa escreveu no pedido não reprova (o número que ela não escreveu continua reprovando). O verificador só poupa o que
 * os quatro chamadores lhe passam em `pedidoDaPessoa`: se algum deixar de passar, a regra volta a reprovar o dado dela, e estes testes avisam.
 */
describe("o pedido da pessoa chega ao verificador, nos quatro chamadores", () => {
  const OBS = "recebi 10 comentários dos meus pacientes perguntando se dói";
  const poupaOdela = (pedido: unknown) => {
    expect(pedido).toBeDefined();
    expect(acharCitacaoDeComentarios("Recebi 10 comentários dos meus pacientes", pedido as string[])).toBeNull();
    expect(acharCitacaoDeComentarios("Recebi 12 comentários dos meus pacientes", pedido as string[])).toBe("12 comentarios");
  };

  it("roteiro: a observação dela, e o tema só quando foi ela quem o escreveu", async () => {
    await gerarRoteiro(marcaA, { origem: "livre", textoTema: TEMA, objetivo: "alcance", observacao: OBS });
    const r = ultima("roteiro");
    poupaOdela(r.pedido);
    expect(r.pedido).toContain(TEMA);
  });

  it("carrossel: a observação dela", async () => {
    await gerarCarrossel(marcaA, { quantidade: 5, de: { origem: "tema", texto: TEMA }, observacao: OBS });
    poupaOdela(ultima("carrossel").pedido);
  });

  it("ganchos alternativos: o tema do roteiro quando foi ela quem o escreveu (a observação do pedido original não fica guardada no roteiro)", async () => {
    const [r] = await db()
      .insert(roteiros)
      .values({ clienteId: marcaA, data: "2026-12-14", tema: OBS, origem: "livre", objetivo: "alcance", conteudo: conteudo("corpo") })
      .returning({ id: roteiros.id });
    await pedirGanchosAlternativos(marcaA, r.id);
    poupaOdela(ultima("ganchosAlternativos").pedido);
  });

  it("sem o que a pessoa escreveu (tema do dia, sugerido pelo sistema), o pedido não poupa nada", async () => {
    const id = await guardarRoteiro(marcaA, "corpo");
    await pedirGanchosAlternativos(marcaA, id);
    expect(acharCitacaoDeComentarios("Recebi 10 comentários dos meus pacientes", ultima("ganchosAlternativos").pedido)).toBe("10 comentarios");
  });
});
