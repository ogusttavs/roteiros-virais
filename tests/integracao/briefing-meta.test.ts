/** R4 (retorno de 14/12/2026): resposta que já está na meta não pede complemento, na avaliação nova, na reaproveitada e na que a tela lê. */
import { eq } from "drizzle-orm";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/ia/cliente", async (importOriginal) => {
  const original = await importOriginal<typeof import("@/ia/cliente")>();
  return { ...original, gerarEstruturado: vi.fn(original.gerarEstruturado) };
});

import { db, getPool } from "@/db";
import { briefings, clientes, user } from "@/db/schema";
import * as cliente from "@/ia/cliente";
import { avaliacoesParaMostrar, avaliarResposta, garantirBriefing, salvarRascunho } from "@/servicos/briefing";

import { resetarSchema } from "../../scripts/resetar-schema";

const deVerdade = vi.mocked(cliente.gerarEstruturado).getMockImplementation()!;
let contador = 0;

/** Faz a avaliação sair com a nota que o caso pede (o simulador não passa de 9). */
function comNota(nota: number) {
  vi.mocked(cliente.gerarEstruturado).mockImplementation(async (params) => {
    const saida = await deVerdade(params);
    return params.tarefa === "avaliarResposta" ? ({ ...saida, dados: { ...(saida.dados as object), nota } } as typeof saida) : saida;
  });
}

async function novaMarca(): Promise<number> {
  contador += 1;
  const id = `meta-${contador}`;
  await db().insert(user).values({ id, name: id, email: `${id}@exemplo.teste` });
  const [c] = await db().insert(clientes).values({ usuarioId: id, nome: `[teste] ${id}` }).returning();
  return c.id;
}

const RESPOSTA = "Lavo sofá e colchão na casa da pessoa, em Pinheiros, e mostro a água que sai.";

beforeAll(async () => {
  await resetarSchema(db());
}, 60_000);

beforeEach(() => {
  vi.mocked(cliente.gerarEstruturado).mockReset().mockImplementation(deVerdade);
});

afterAll(async () => {
  await getPool().end();
});

describe("resposta na meta não pede complemento", () => {
  it("nota na meta: como e exemplo saem vazios, devolvidos e gravados; o que está bom e o que pode melhorar ficam", async () => {
    const clienteId = await novaMarca();
    comNota(8);
    const r = await avaliarResposta(clienteId, "p1", RESPOSTA, "negocio");
    expect(r.avaliacao).toMatchObject({ nota: 8, como: "", exemplo: "" });
    expect(r.avaliacao.bom).not.toBe("");
    expect(r.avaliacao.melhorar).not.toBe("");
    expect((await garantirBriefing(clienteId)).avaliacoes.p1).toMatchObject({ como: "", exemplo: "" });
  });

  it("abaixo da meta: como e exemplo continuam", async () => {
    const clienteId = await novaMarca();
    comNota(7.9);
    const r = await avaliarResposta(clienteId, "p1", RESPOSTA, "negocio");
    expect(r.avaliacao.como).not.toBe("");
    expect(r.avaliacao.exemplo).not.toBe("");
  });

  it("a avaliação gravada antes disto também para de pedir: ao ser lida pela tela e ao ser reaproveitada", async () => {
    const clienteId = await novaMarca();
    const antiga = { nota: 9.5, bom: "bom", melhorar: "melhorar", como: "conte mais um caso", impacto: "impacto", exemplo: "" };
    await garantirBriefing(clienteId);
    await db()
      .update(briefings)
      .set({ respostas: { p1: RESPOSTA }, avaliacoes: { p1: antiga } })
      .where(eq(briefings.clienteId, clienteId));

    const lidas = await avaliacoesParaMostrar(clienteId, await garantirBriefing(clienteId), "negocio");
    expect(lidas.p1).toMatchObject({ como: "", exemplo: "" });
    // Só leitura: nada foi gravado pela tela.
    expect((await garantirBriefing(clienteId)).avaliacoes.p1?.como).toBe("conte mais um caso");

    const r = await avaliarResposta(clienteId, "p1", RESPOSTA, "negocio");
    expect(r.reusada).toBe(true);
    expect(r.avaliacao.como).toBe("");
    expect(vi.mocked(cliente.gerarEstruturado)).not.toHaveBeenCalled();
  });
});

/** A sequência da tela: avalia, a pessoa escreve (o rascunho apaga a avaliação) e toca em avaliar de novo. */
describe("complemento que só acrescenta fica com a maior das duas notas", () => {
  const P8 = "Posto no Instagram duas vezes por semana, e o vídeo do sofá deu certo porque mostrou a água suja.";
  const MAIS = `${P8} Teve também um que ninguém viu.`;

  async function avaliadaCom(nota: number) {
    const clienteId = await novaMarca();
    comNota(nota);
    await avaliarResposta(clienteId, "p8", P8, "negocio");
    return clienteId;
  }

  async function complementar(clienteId: number, texto: string, notaNova: number) {
    await salvarRascunho(clienteId, "p8", texto, "negocio");
    comNota(notaNova);
    return avaliarResposta(clienteId, "p8", texto, "negocio");
  }

  it("o caso do retorno: 10, complemento que sairia 9,5, fica 10 e sem pedir complemento", async () => {
    const clienteId = await avaliadaCom(10);
    await salvarRascunho(clienteId, "p8", MAIS, "negocio");
    const meio = await garantirBriefing(clienteId);
    expect(meio.avaliacoes.p8).toBeUndefined();
    expect(meio.avaliacoesAnteriores.p8?.nota).toBe(10);

    comNota(9.5);
    const r = await avaliarResposta(clienteId, "p8", MAIS, "negocio");
    expect(r.avaliacao).toMatchObject({ nota: 10, como: "", exemplo: "" });
    const fim = await garantirBriefing(clienteId);
    expect(fim.avaliacoes.p8?.nota).toBe(10);
    expect(fim.avaliacoesAnteriores.p8).toBeUndefined();
  });

  it("vários rascunhos no meio do caminho não perdem a nota", async () => {
    const clienteId = await avaliadaCom(10);
    await salvarRascunho(clienteId, "p8", `${P8} Teve também um que ningueX`, "negocio");
    await salvarRascunho(clienteId, "p8", `${P8} Teve também um que ningué`, "negocio");
    expect((await complementar(clienteId, MAIS, 9.5)).avaliacao.nota).toBe(10);
  });

  it("abaixo da meta também vale o piso, e continua pedindo complemento", async () => {
    const clienteId = await avaliadaCom(6);
    const r = await complementar(clienteId, MAIS, 5);
    expect(r.avaliacao.nota).toBe(6);
    expect(r.avaliacao.como).not.toBe("");
  });

  it("nota nova maior vale a nova; e reescrita não herda a anterior", async () => {
    expect((await complementar(await avaliadaCom(6), MAIS, 9)).avaliacao.nota).toBe(9);
    expect((await complementar(await avaliadaCom(10), "Não posto em lugar nenhum.", 5)).avaliacao.nota).toBe(5);
  });

  it("se a pessoa apaga o texto avaliado depois de acrescentar, a nota antiga não vale", async () => {
    const clienteId = await avaliadaCom(10);
    await salvarRascunho(clienteId, "p8", MAIS, "negocio");
    expect((await complementar(clienteId, "Só o final: ninguém viu.", 5)).avaliacao.nota).toBe(5);
  });

  it("a nota guardada é da marca e da pergunta dela", async () => {
    const com10 = await avaliadaCom(10);
    await salvarRascunho(com10, "p8", MAIS, "negocio");
    const outra = await novaMarca();
    comNota(5);
    expect((await avaliarResposta(outra, "p8", MAIS, "negocio")).avaliacao.nota).toBe(5);
    expect((await avaliarResposta(com10, "p1", MAIS, "negocio")).avaliacao.nota).toBe(5);
    expect((await garantirBriefing(com10)).avaliacoesAnteriores.p8?.nota).toBe(10);
  });
});
