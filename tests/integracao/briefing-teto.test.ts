/**
 * T13: a resposta do briefing tem um teto de caracteres (`MAXIMO_DE_CARACTERES_DA_RESPOSTA`, o mesmo número da comparação do R4). O servidor recusa acima dele em todo caminho que grava ou avalia resposta:
 * o rascunho (e a transcrição bruta que vem junto), a avaliação, e as duas ações que a tela chama (o /comecar e o /briefing). A recusa vem antes de qualquer IA e não grava nada.
 * O áudio entra pelo mesmo `salvarRascunho` depois de `organizarFalaBriefing` (que já recusa a fala acima de 4 mil caracteres).
 */
import { eq } from "drizzle-orm";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/sessao", () => ({ sessaoAtual: vi.fn() }));
vi.mock("@/ia/cliente", async (importOriginal) => {
  const original = await importOriginal<typeof import("@/ia/cliente")>();
  return { ...original, gerarEstruturado: vi.fn(original.gerarEstruturado) };
});

import { MAXIMO_DE_CARACTERES_DA_RESPOSTA } from "@/config/briefing";
import { db, getPool } from "@/db";
import { briefings, clientes, geracoesIA, membrosMarca, nichos, user } from "@/db/schema";
import * as cliente from "@/ia/cliente";
import { sessaoAtual } from "@/lib/sessao";
import { avaliarResposta, ErroRespostaGrandeDemais, organizarFalaBriefing, salvarRascunho } from "@/servicos/briefing";
import { MAXIMO_DE_CARACTERES_COMPARADOS } from "@/servicos/briefing-acrescimo";
import { textosBriefing } from "@/textos/briefing";

import { resetarSchema } from "../../scripts/resetar-schema";
import { avaliarRespostaAction as avaliarBriefingAction, salvarRascunhoAction as salvarBriefingAction } from "../../src/app/(painel)/(completo)/briefing/acoes";
import { avaliarRespostaAction as avaliarComecarAction, salvarRascunhoAction as salvarComecarAction } from "../../src/app/comecar/acoes";

const TETO = 20_000;
const dentro = "a".repeat(TETO);
const fora = "a".repeat(TETO + 1);
let contador = 0;

async function novaMarca(): Promise<{ clienteId: number; usuarioId: string }> {
  contador += 1;
  const usuarioId = `teto-${contador}`;
  const [nicho] = await db().insert(nichos).values({ slug: `teto-${contador}`, nome: `Teto ${contador}` }).returning();
  await db().insert(user).values({ id: usuarioId, name: usuarioId, email: `${usuarioId}@exemplo.teste` });
  const [c] = await db().insert(clientes).values({ usuarioId, nome: `[teste] ${usuarioId}`, nichoId: nicho.id }).returning();
  await db().insert(membrosMarca).values({ usuarioId, clienteId: c.id, papel: "dono" });
  return { clienteId: c.id, usuarioId };
}

const linhasDoBriefing = async (clienteId: number) => db().select().from(briefings).where(eq(briefings.clienteId, clienteId));
const iaDeAvaliar = () => vi.mocked(cliente.gerarEstruturado).mock.calls.filter(([p]) => p.tarefa === "avaliarResposta").length;

beforeAll(async () => {
  await resetarSchema(db());
}, 60_000);

beforeEach(() => {
  vi.mocked(cliente.gerarEstruturado).mockClear();
});

afterAll(async () => {
  await getPool().end();
});

describe("o teto é um número só", () => {
  it("é 20 mil e é o mesmo da comparação do R4", () => {
    expect(MAXIMO_DE_CARACTERES_DA_RESPOSTA).toBe(TETO);
    expect(MAXIMO_DE_CARACTERES_COMPARADOS).toBe(MAXIMO_DE_CARACTERES_DA_RESPOSTA);
  });
});

describe("salvarRascunho (formulário, edição depois do onboarding e o texto que veio do áudio)", () => {
  it("20.000 passa e grava", async () => {
    const { clienteId } = await novaMarca();
    await salvarRascunho(clienteId, "p1", dentro, "negocio");
    expect((await linhasDoBriefing(clienteId))[0].respostas.p1).toHaveLength(TETO);
  });

  it("20.001 recusa com o erro nomeado e a frase de tela, antes de criar ou mexer em qualquer linha", async () => {
    const { clienteId } = await novaMarca();
    const erro = await salvarRascunho(clienteId, "p1", fora, "negocio").catch((e: unknown) => e);
    expect(erro).toBeInstanceOf(ErroRespostaGrandeDemais);
    expect((erro as Error).name).toBe("ErroRespostaGrandeDemais");
    expect((erro as Error).message).toBe(textosBriefing.pergunta.respostaGrandeDemais);
    expect(await linhasDoBriefing(clienteId)).toEqual([]);
  });

  it("20.001 em um briefing que já tem a resposta: nada muda, nem a avaliação", async () => {
    const { clienteId } = await novaMarca();
    await salvarRascunho(clienteId, "p1", "resposta de antes", "negocio");
    const antes = await linhasDoBriefing(clienteId);
    await expect(salvarRascunho(clienteId, "p1", fora, "negocio")).rejects.toBeInstanceOf(ErroRespostaGrandeDemais);
    expect(await linhasDoBriefing(clienteId)).toEqual(antes);
  });

  it("a transcrição bruta do áudio tem o mesmo teto: 20.000 passa, 20.001 recusa e nada é gravado", async () => {
    const { clienteId } = await novaMarca();
    await expect(salvarRascunho(clienteId, "p1", "texto curto", "negocio", fora)).rejects.toBeInstanceOf(ErroRespostaGrandeDemais);
    expect(await linhasDoBriefing(clienteId)).toEqual([]);
    await salvarRascunho(clienteId, "p1", "texto curto", "negocio", dentro);
    expect((await linhasDoBriefing(clienteId))[0].transcricoesBrutas.p1).toHaveLength(TETO);
  });
});

describe("avaliarResposta", () => {
  it("20.000 passa e chama a IA uma vez", async () => {
    const { clienteId } = await novaMarca();
    await avaliarResposta(clienteId, "p1", dentro, "negocio");
    expect(iaDeAvaliar()).toBe(1);
  });

  it("20.001 recusa, não chama a IA, não grava a resposta nem a avaliação nem o custo", async () => {
    const { clienteId } = await novaMarca();
    const geracoesAntes = (await db().select({ id: geracoesIA.id }).from(geracoesIA)).length;
    await expect(avaliarResposta(clienteId, "p1", fora, "negocio")).rejects.toBeInstanceOf(ErroRespostaGrandeDemais);
    expect(iaDeAvaliar()).toBe(0);
    expect(vi.mocked(cliente.gerarEstruturado)).not.toHaveBeenCalled();
    expect(await linhasDoBriefing(clienteId)).toEqual([]);
    expect((await db().select({ id: geracoesIA.id }).from(geracoesIA)).length).toBe(geracoesAntes);
  });
});

describe("as ações que a tela chama (/briefing e /comecar)", () => {
  async function comSessao(): Promise<number> {
    const { clienteId, usuarioId } = await novaMarca();
    vi.mocked(sessaoAtual).mockResolvedValue({ user: { id: usuarioId, role: "cliente" } } as never);
    return clienteId;
  }

  it.each([
    ["/briefing", avaliarBriefingAction],
    ["/comecar", avaliarComecarAction],
  ])("%s: avaliar com 20.001 devolve a frase de tela (sem erro técnico), sem IA e sem gravar; com 20.000 avalia", async (_nome, avaliar) => {
    const clienteId = await comSessao();
    const recusada = await avaliar("p1", fora);
    expect(recusada).toEqual({ ok: false, erro: textosBriefing.pergunta.respostaGrandeDemais });
    expect(iaDeAvaliar()).toBe(0);
    expect(await linhasDoBriefing(clienteId)).toEqual([]);
    const aceita = await avaliar("p1", dentro);
    expect(aceita.ok).toBe(true);
    expect(iaDeAvaliar()).toBe(1);
  });

  it.each([
    ["/briefing", salvarBriefingAction],
    ["/comecar", salvarComecarAction],
  ])("%s: salvar o rascunho com 20.001 é recusado e não grava; com 20.000 grava", async (_nome, salvar) => {
    const clienteId = await comSessao();
    // T14: volta como frase de tela (`ResultadoAcao`), não como exceção: em produção o Next troca a mensagem de uma exceção.
    expect(await salvar("p1", fora)).toEqual({ ok: false, erro: textosBriefing.pergunta.respostaGrandeDemais });
    expect(await linhasDoBriefing(clienteId)).toEqual([]);
    expect(await salvar("p1", dentro)).toEqual({ ok: true, dado: undefined });
    expect((await linhasDoBriefing(clienteId))[0].respostas.p1).toHaveLength(TETO);
  });
});

describe("o áudio", () => {
  it("a fala acima de 4 mil caracteres continua recusada antes da IA (o texto organizado entra pelo salvarRascunho, que tem o teto)", async () => {
    const { clienteId } = await novaMarca();
    await expect(organizarFalaBriefing("pergunta", "a".repeat(4_001), clienteId)).rejects.toThrow(/longa demais/);
    expect(vi.mocked(cliente.gerarEstruturado)).not.toHaveBeenCalled();
  });
});
