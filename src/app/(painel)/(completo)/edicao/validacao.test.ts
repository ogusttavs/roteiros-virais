/**
 * A primeira camada de cada ação da aba: a forma do que chega do navegador. Aqui se fixa uma recusa que o esquema já faz sozinho: número que não é número.
 *
 * O Zod 4 recusa `Infinity`, `-Infinity` e `NaN` em `z.number()` sem ajuda (o `.finite()` está obsoleto e não faz nada), e o Server Action do React aceita ENVIAR esses valores. O teste existe para que uma
 * troca do esquema por algo mais frouxo (`z.custom`, `z.any`, uma conversão) não deixe um número assim passar da porta sem ninguém ver. A segunda camada (`validarLinha`, no serviço) também os recusa.
 */
import { describe, expect, it } from "vitest";

import { linhaDoTempoSchema, pedidoDeNovoVideoSchema } from "./validacao";

const NAO_FINITOS = [Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY, Number.NaN];

function linhaBoa() {
  return {
    fontes: [{ id: "v1", numero: 1, duracao: 48, temAudio: true, capaUrl: null }],
    clipes: [{ id: "c1", fonte: "v1", entrada: 0, saida: 6, inicio: 0, volume: 1, mudo: false, legenda: "" }],
    estiloDaLegenda: { tamanho: 72, cor: "#FFFFFF", caixaAlta: false, posicao: { vertical: "base" } },
  };
}

const comFonte = (troca: object) => ({ ...linhaBoa(), fontes: [{ ...linhaBoa().fontes[0], ...troca }] });
const comClipe = (troca: object) => ({ ...linhaBoa(), clipes: [{ ...linhaBoa().clipes[0], ...troca }] });
const comEstilo = (troca: object) => ({ ...linhaBoa(), estiloDaLegenda: { ...linhaBoa().estiloDaLegenda, ...troca } });

/** Cada número da linha do tempo, com a linha montada com o valor dado nele. */
const NUMEROS_DA_LINHA: [string, (valor: number) => unknown][] = [
  ["a duração de um vídeo de origem", (valor) => comFonte({ duracao: valor })],
  ["a entrada de um trecho", (valor) => comClipe({ entrada: valor })],
  ["a saída de um trecho", (valor) => comClipe({ saida: valor })],
  ["o início de um trecho", (valor) => comClipe({ inicio: valor })],
  ["o volume de um trecho", (valor) => comClipe({ volume: valor })],
  ["o tamanho da legenda", (valor) => comEstilo({ tamanho: valor })],
];

describe("a linha do tempo que chega do navegador", () => {
  it("a linha de controle passa (senão os casos abaixo recusariam por outro motivo)", () => {
    expect(linhaDoTempoSchema.safeParse(linhaBoa()).success).toBe(true);
  });

  it.each(NUMEROS_DA_LINHA)("recusa Infinity, -Infinity e NaN em %s", (_nome, montar) => {
    for (const valor of NAO_FINITOS) {
      expect(linhaDoTempoSchema.safeParse(montar(valor)).success, `com ${valor}`).toBe(false);
    }
  });
});

describe("o pedido de vídeo novo que chega do navegador", () => {
  const pedido = (arquivo: object) => ({ videos: [{ nome: "take.mp4", duracaoS: 30, bytes: 1_000_000, ...arquivo }], roteiroId: null, pedido: { jeito: "nada" } });

  it("o pedido de controle passa, com a duração lida e com a duração que o aparelho não leu (null)", () => {
    expect(pedidoDeNovoVideoSchema.safeParse(pedido({})).success).toBe(true);
    expect(pedidoDeNovoVideoSchema.safeParse(pedido({ duracaoS: null })).success).toBe(true);
  });

  it("recusa Infinity, -Infinity e NaN na duração e no tamanho de um arquivo", () => {
    for (const valor of NAO_FINITOS) {
      expect(pedidoDeNovoVideoSchema.safeParse(pedido({ duracaoS: valor })).success, `duração com ${valor}`).toBe(false);
      expect(pedidoDeNovoVideoSchema.safeParse(pedido({ bytes: valor })).success, `tamanho com ${valor}`).toBe(false);
    }
  });
});

describe("o arquivo do pedido de vídeo novo", () => {
  const pedido = (extra: object) => ({ videos: [{ nome: "semextensao", duracaoS: 6, bytes: 10, ...extra }], roteiroId: 1, pedido: { jeito: "nada" } });

  it("guarda o tipo que o navegador diz (o servidor usa como dica)", () => {
    expect(pedidoDeNovoVideoSchema.parse(pedido({ tipo: "video/mp4" })).videos[0]).toEqual({ nome: "semextensao", duracaoS: 6, bytes: 10, tipo: "video/mp4" });
  });

  it("sem o tipo continua valendo, e um tipo sem fim é recusado", () => {
    expect(pedidoDeNovoVideoSchema.safeParse(pedido({})).success).toBe(true);
    expect(pedidoDeNovoVideoSchema.safeParse(pedido({ tipo: "x".repeat(101) })).success).toBe(false);
  });
});
