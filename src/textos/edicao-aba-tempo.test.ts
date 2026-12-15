import { describe, expect, it } from "vitest";

import { dataCurta, duracaoCurta, duracaoFalada, horaCurta, quandoFoi, relogio } from "./edicao-aba-tempo";

describe("duração", () => {
  it("escreve segundos, minutos e os dois", () => {
    expect(duracaoCurta(45)).toBe("45 s");
    expect(duracaoCurta(80)).toBe("1 min 20 s");
    expect(duracaoCurta(120)).toBe("2 min");
    expect(duracaoCurta(0)).toBe("0 s");
  });

  it("não escreve número negativo, quebrado ou que não é número", () => {
    expect(duracaoCurta(-5)).toBe("0 s");
    expect(duracaoCurta(Number.NaN)).toBe("0 s");
    expect(duracaoCurta(59.6)).toBe("1 min");
  });

  it("fala no singular e no plural para o leitor de tela", () => {
    expect(duracaoFalada(1)).toBe("1 segundo");
    expect(duracaoFalada(45)).toBe("45 segundos");
    expect(duracaoFalada(60)).toBe("1 minuto");
    expect(duracaoFalada(80)).toBe("1 minuto e 20 segundos");
    expect(duracaoFalada(121)).toBe("2 minutos e 1 segundo");
  });

  it("escreve o relógio do reprodutor", () => {
    expect(relogio(0)).toBe("0:00");
    expect(relogio(5)).toBe("0:05");
    expect(relogio(80)).toBe("1:20");
    expect(relogio(600)).toBe("10:00");
  });
});

describe("datas, no fuso de São Paulo", () => {
  it("escreve o dia e o mês curtos", () => {
    expect(dataCurta("2026-12-16T15:00:00.000Z")).toBe("16 de dez");
    expect(dataCurta("2026-01-03T12:00:00.000Z")).toBe("3 de jan");
  });

  it("vira o dia pelo relógio de São Paulo, não pelo de Londres", () => {
    // 01:30 UTC de 17/12 ainda é 22:30 de 16/12 em São Paulo
    expect(dataCurta("2026-12-17T01:30:00.000Z")).toBe("16 de dez");
    expect(horaCurta("2026-12-17T01:30:00.000Z")).toBe("22:30");
  });

  it("devolve vazio para uma data que não existe", () => {
    expect(dataCurta("ontem")).toBe("");
    expect(horaCurta("")).toBe("");
  });
});

describe("há quanto tempo", () => {
  const agora = "2026-12-14T15:00:00.000Z"; // 12:00 em São Paulo

  it("escreve minutos, horas, ontem e dias", () => {
    expect(quandoFoi("2026-12-14T14:59:40.000Z", agora)).toBe("agora há pouco");
    expect(quandoFoi("2026-12-14T14:55:00.000Z", agora)).toBe("há 5 minutos");
    expect(quandoFoi("2026-12-14T14:59:00.000Z", agora)).toBe("há 1 minuto");
    expect(quandoFoi("2026-12-14T13:00:00.000Z", agora)).toBe("há 2 horas");
    expect(quandoFoi("2026-12-13T20:00:00.000Z", agora)).toBe("ontem");
    expect(quandoFoi("2026-12-11T15:00:00.000Z", agora)).toBe("há 3 dias");
  });

  it("de uma semana em diante escreve a data", () => {
    expect(quandoFoi("2026-12-03T15:00:00.000Z", agora)).toBe("em 3 de dez");
  });

  it("uma data no futuro não vira 'daqui a': vira 'agora há pouco'", () => {
    expect(quandoFoi("2026-12-14T16:00:00.000Z", agora)).toBe("agora há pouco");
  });

  it("devolve vazio quando uma das datas não existe", () => {
    expect(quandoFoi("lixo", agora)).toBe("");
    expect(quandoFoi("2026-12-14T14:55:00.000Z", "lixo")).toBe("");
  });
});
