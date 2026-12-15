import { describe, expect, it } from "vitest";

import { contemOTextoAvaliado, registroDaAvaliacao } from "./briefing-acrescimo";

const ANTES = "Posto no Instagram, duas vezes por semana.";
const registro = registroDaAvaliacao(10, ANTES, new Date("2026-12-14T12:00:00Z"));

describe("o complemento contém o texto avaliado?", () => {
  it("acréscimo no fim ou no começo, mesmo mexendo na pontuação e no acento", () => {
    expect(contemOTextoAvaliado(`${ANTES} O vídeo do sofá deu certo.`, registro)).toBe(true);
    expect(contemOTextoAvaliado(`Hoje: ${ANTES}`, registro)).toBe(true);
    expect(contemOTextoAvaliado("posto no instagram duas vezes por semana; e respondo tudo", registro)).toBe(true);
  });

  it("reescrita, corte e mudança no meio não são acréscimo", () => {
    expect(contemOTextoAvaliado("Posto no TikTok duas vezes por semana e mais coisas", registro)).toBe(false);
    expect(contemOTextoAvaliado("Posto no Instagram", registro)).toBe(false);
    expect(contemOTextoAvaliado("Reposto no Instagram duas vezes por semana", registro)).toBe(false);
    expect(contemOTextoAvaliado("qualquer coisa", registroDaAvaliacao(10, ""))).toBe(false);
  });

  it("guarda só nota, data, tamanho e impressão, nunca o texto", () => {
    expect(Object.keys(registro).sort()).toEqual(["data", "impressao", "nota", "tamanho"]);
    expect(JSON.stringify(registro)).not.toContain("Instagram");
    expect(registro).toMatchObject({ nota: 10, data: "2026-12-14T12:00:00.000Z" });
  });
});
