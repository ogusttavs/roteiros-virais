/** R3: quem pede o aviso de início é chamado no `message_start` da resposta; quem não pede segue igual. SDK trocado, sem rede. */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { z } from "zod";

const passos: string[] = [];
const on = vi.fn();
const stream = vi.fn();

vi.mock("@anthropic-ai/sdk", () => ({
  default: class {
    messages = { stream };
  },
  APIError: class extends Error {},
  APIConnectionError: class extends Error {},
  RateLimitError: class extends Error {},
}));
vi.mock("@/lib/config", async (importOriginal) => {
  const original = await importOriginal<typeof import("@/lib/config")>();
  return { ...original, config: { ...original.config, ia: { ...original.config.ia, provedor: "anthropic" } } };
});

import { gerarEstruturado, type ParametrosGeracao } from "./cliente";

const params = (extra: Partial<ParametrosGeracao<{ ok: boolean }>> = {}) =>
  ({ tarefa: "roteiro", nivel: "forte", schema: z.object({ ok: z.boolean() }), sistemaEstavel: "s", entrada: "e", ...extra }) as ParametrosGeracao<{ ok: boolean }>;

beforeEach(() => {
  passos.length = 0;
  on.mockReset();
  stream.mockReset().mockImplementation(() => {
    let ouvinte: ((evento: { type: string }) => void) | undefined;
    return {
      on: (nome: string, f: (evento: { type: string }) => void) => {
        on(nome);
        ouvinte = f;
      },
      finalMessage: async () => {
        ouvinte?.({ type: "message_start" });
        ouvinte?.({ type: "content_block_delta" });
        passos.push("fim");
        return { stop_reason: "end_turn", parsed_output: { ok: true }, usage: { input_tokens: 1, output_tokens: 1 } };
      },
    };
  });
});

describe("o aviso de que a resposta começou", () => {
  it("chega uma vez, no message_start, antes de a resposta terminar", async () => {
    await gerarEstruturado(params({ aoComecarAResponder: () => passos.push("comecou") }));
    expect(passos).toEqual(["comecou", "fim"]);
  });

  it("sem o pedido, o cliente não escuta os eventos", async () => {
    await gerarEstruturado(params());
    expect(on).not.toHaveBeenCalled();
  });

  it("um aviso que estoura não derruba a chamada", async () => {
    const r = await gerarEstruturado(
      params({
        aoComecarAResponder: () => {
          throw new Error("x");
        },
      }),
    );
    expect(r.dados).toEqual({ ok: true });
  });
});
