import { describe, expect, it } from "vitest";

import { contemOTextoAvaliado, MAXIMO_DE_CARACTERES_COMPARADOS, registroDaAvaliacao } from "./briefing-acrescimo";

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

describe("texto gigante não trava o servidor (achado da segurança)", () => {
  const GIGANTE = "a ".repeat(512 * 1024);
  const rapido = (fazer: () => unknown) => {
    const inicio = performance.now();
    const saida = fazer();
    expect(performance.now() - inicio).toBeLessThan(50);
    return saida;
  };

  it("um rascunho de 1 MB não é comparado e responde na hora", () => {
    const longo = registroDaAvaliacao(10, "b ".repeat(5_000));
    expect(rapido(() => contemOTextoAvaliado(GIGANTE, longo))).toBe(false);
  });

  it("um texto avaliado de 1 MB não é processado: a reserva nunca casa", () => {
    const registroGigante = rapido(() => registroDaAvaliacao(10, GIGANTE)) as ReturnType<typeof registroDaAvaliacao>;
    expect(registroGigante.tamanho).toBe(0);
    expect(contemOTextoAvaliado("a a a", registroGigante)).toBe(false);
  });

  it("até 20 mil caracteres a comparação continua valendo", () => {
    const antes = registroDaAvaliacao(10, "palavra ".repeat(1_000));
    const novo = `${"palavra ".repeat(1_000)}e mais um pouco`;
    expect(novo.length).toBeLessThan(MAXIMO_DE_CARACTERES_COMPARADOS);
    expect(contemOTextoAvaliado(novo, antes)).toBe(true);
    expect(contemOTextoAvaliado(novo.padEnd(MAXIMO_DE_CARACTERES_COMPARADOS + 1, " x"), antes)).toBe(false);
  });
});
