/** R12, achados da segurança: a frase dela repetida não deixa a pessoa sem roteiro e não sai na mensagem do erro (que vai para o log e o Sentry). */
import { afterEach, describe, expect, it, vi } from "vitest";
import { z } from "zod";

const gerarEstruturadoMock = vi.fn();
const registrarGeracaoMock = vi.fn();
vi.mock("./cliente", () => ({ gerarEstruturado: (...args: unknown[]) => gerarEstruturadoMock(...args) }));
vi.mock("./registro", () => ({ registrarGeracao: (...args: unknown[]) => registrarGeracaoMock(...args) }));

import { ErroReprovadoDuasVezes } from "./erro";
import { gerarComVerificacao, type ParametrosGeracaoVerificada } from "./verificador";

const FRASE = "o deserto não é lugar de morada";

const params = {
  tarefa: "roteiro",
  versaoPrompt: "1",
  nivel: "forte",
  schema: z.object({ corpo: z.string() }),
  sistemaEstavel: "s",
  entrada: "e",
  generoTexto: "roteiro",
  frasesSemRepetir: ["outra frase que ela costuma falar sempre", FRASE],
  extrairCampos: (d: { corpo: string }) => ({ corpo: d.corpo }),
} as unknown as ParametrosGeracaoVerificada<{ corpo: string }>;

const uso = { modelo: "m", tokensEntrada: 0, tokensSaida: 0, tokensCacheLeitura: 0, tokensCacheEscrita: 0 };

function escrever(...corpos: string[]) {
  let i = 0;
  gerarEstruturadoMock.mockImplementation(async (p: { tarefa: string }) =>
    p.tarefa === "verificarTexto" ? { ...uso, dados: { aprovado: true, motivo: null } } : { ...uso, dados: { corpo: corpos[i++] } },
  );
  registrarGeracaoMock.mockResolvedValue(1);
}

afterEach(() => vi.resetAllMocks());

describe("frase dela repetida", () => {
  it("na primeira tentativa reprova, e a segunda recebe qual é a frase", async () => {
    escrever(`Lembra: ${FRASE}.`, "texto limpo");
    const r = await gerarComVerificacao(params);
    expect(r.dados).toEqual({ corpo: "texto limpo" });
    expect((gerarEstruturadoMock.mock.calls[1][0] as { entrada: string }).entrada).toContain(FRASE);
  });

  it("se é o único motivo na segunda tentativa, aprova, registra o aviso sem a frase e ainda confere o texto", async () => {
    escrever(FRASE, FRASE);
    const r = await gerarComVerificacao(params);
    expect(r.dados).toEqual({ corpo: FRASE });
    expect(r.avisos).toEqual(["corpo: repete a frase 2 da lista das já usadas; aceito na segunda tentativa"]);
    expect(gerarEstruturadoMock.mock.calls.filter((c) => (c[0] as { tarefa: string }).tarefa === "verificarTexto")).toHaveLength(1);
  });

  it("com travessão junto, o travessão é corrigido por código e a frase vira aviso", async () => {
    escrever(FRASE, `${FRASE} — sempre`);
    const r = await gerarComVerificacao(params);
    expect(r.dados.corpo).not.toContain("—");
    expect(r.avisos).toHaveLength(1);
  });

  it("com outro motivo de verdade, continua reprovando, e a mensagem do erro não traz a frase", async () => {
    escrever(`${FRASE} e engajamento`, `${FRASE} e engajamento`);
    const erro = await gerarComVerificacao(params).catch((e: unknown) => e);
    expect(erro).toBeInstanceOf(ErroReprovadoDuasVezes);
    const mensagem = (erro as Error).message;
    expect(mensagem).toContain("engajamento");
    expect(mensagem).toContain("repete a frase 2 da lista");
    expect(mensagem).not.toContain("deserto");
  });

  it("quando é o verificador de texto que cita a frase no motivo, ela sai da mensagem", async () => {
    escrever("texto limpo", "texto limpo");
    gerarEstruturadoMock.mockImplementation(async (p: { tarefa: string }) =>
      p.tarefa === "verificarTexto" ? { ...uso, dados: { aprovado: false, motivo: "o texto diz O Deserto nao é lugar de morada como fato" } } : { ...uso, dados: { corpo: "texto limpo" } },
    );
    const erro = await gerarComVerificacao(params).catch((e: unknown) => e);
    expect(erro).toBeInstanceOf(ErroReprovadoDuasVezes);
    expect((erro as Error).message.toLowerCase()).not.toContain("deserto");
    expect((erro as Error).message).toContain("frase 2");
  });
});
