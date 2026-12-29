/**
 * T13b (revisão de segurança da T13, baixa 1): o teto conferia `.length`, e um valor que não é texto (um objeto com `length`, por exemplo) passava e ia para o jsonb. Agora `salvarRascunho` e
 * `avaliarResposta` só aceitam texto, na resposta e na transcrição bruta, e recusam o resto com um erro nomeado e a frase genérica de sempre (não a do teto), antes do banco e da IA.
 */
import { eq } from "drizzle-orm";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/ia/cliente", async (importOriginal) => {
  const original = await importOriginal<typeof import("@/ia/cliente")>();
  return { ...original, gerarEstruturado: vi.fn(original.gerarEstruturado) };
});

import { db, getPool } from "@/db";
import { briefings, clientes, geracoesIA, user } from "@/db/schema";
import * as cliente from "@/ia/cliente";
import { FRASE_GENERICA_DO_CLIENTE } from "@/ia/erro";
import { avaliarResposta, ErroRespostaGrandeDemais, ErroRespostaInvalida, salvarRascunho } from "@/servicos/briefing";
import { textosBriefing } from "@/textos/briefing";

import { resetarSchema } from "../../scripts/resetar-schema";

let contador = 0;
const que_nao_sao_texto: [string, unknown][] = [
  ["objeto com length", { length: 5 }],
  ["objeto", { a: 1 }],
  ["número", 12345],
  ["array", ["a", "b"]],
  ["null", null],
  ["booleano", true],
];

async function novaMarca(): Promise<number> {
  contador += 1;
  const id = `invalida-${contador}`;
  await db().insert(user).values({ id, name: id, email: `${id}@exemplo.teste` });
  const [c] = await db().insert(clientes).values({ usuarioId: id, nome: `[teste] ${id}` }).returning();
  return c.id;
}

const linhas = async (clienteId: number) => db().select().from(briefings).where(eq(briefings.clienteId, clienteId));

beforeAll(async () => {
  await resetarSchema(db());
}, 60_000);
beforeEach(() => {
  vi.mocked(cliente.gerarEstruturado).mockClear();
});
afterAll(async () => {
  await getPool().end();
});

describe("só texto entra na resposta", () => {
  it.each(que_nao_sao_texto)("salvarRascunho recusa %s na resposta: erro nomeado, frase genérica, nada gravado", async (_nome, valor) => {
    const clienteId = await novaMarca();
    const erro = await salvarRascunho(clienteId, "p1", valor as string, "negocio").catch((e: unknown) => e);
    expect(erro).toBeInstanceOf(ErroRespostaInvalida);
    expect(erro).not.toBeInstanceOf(ErroRespostaGrandeDemais);
    expect((erro as Error).name).toBe("ErroRespostaInvalida");
    expect((erro as Error).message).toBe(FRASE_GENERICA_DO_CLIENTE);
    expect((erro as Error).message).not.toBe(textosBriefing.pergunta.respostaGrandeDemais);
    expect(await linhas(clienteId)).toEqual([]);
  });

  it.each(que_nao_sao_texto)("salvarRascunho recusa %s na transcrição bruta e não grava", async (_nome, valor) => {
    const clienteId = await novaMarca();
    await expect(salvarRascunho(clienteId, "p1", "texto normal", "negocio", valor as string)).rejects.toBeInstanceOf(ErroRespostaInvalida);
    expect(await linhas(clienteId)).toEqual([]);
  });

  it.each(que_nao_sao_texto)("avaliarResposta recusa %s antes da IA e do banco", async (_nome, valor) => {
    const clienteId = await novaMarca();
    const geracoes = (await db().select({ id: geracoesIA.id }).from(geracoesIA)).length;
    await expect(avaliarResposta(clienteId, "p1", valor as string, "negocio")).rejects.toBeInstanceOf(ErroRespostaInvalida);
    expect(vi.mocked(cliente.gerarEstruturado)).not.toHaveBeenCalled();
    expect(await linhas(clienteId)).toEqual([]);
    expect((await db().select({ id: geracoesIA.id }).from(geracoesIA)).length).toBe(geracoes);
  });

  it("o texto normal passa, com e sem transcrição bruta, e o texto vazio também", async () => {
    const clienteId = await novaMarca();
    await salvarRascunho(clienteId, "p1", "Lavo sofá na casa da pessoa.", "negocio", "lavo sofa na casa da pessoa");
    await salvarRascunho(clienteId, "p2", "", "negocio");
    const [linha] = await linhas(clienteId);
    expect(linha.respostas).toMatchObject({ p1: "Lavo sofá na casa da pessoa.", p2: "" });
    expect(linha.transcricoesBrutas.p1).toBe("lavo sofa na casa da pessoa");
  });

  it("a recusa por tamanho continua sendo a do teto, com a frase do teto", async () => {
    const clienteId = await novaMarca();
    await expect(salvarRascunho(clienteId, "p1", "a".repeat(20_001), "negocio")).rejects.toMatchObject({ name: "ErroRespostaGrandeDemais", message: textosBriefing.pergunta.respostaGrandeDemais });
  });
});
