// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from "vitest";

import { textosObjetivo } from "@/textos/objetivo";

import { ESPERA_MAXIMA_MIN, ESPERA_MAXIMA_MS, guardarDesfecho, guardarEspera, lerEspera, tomarDesfecho } from "./espera-guardada";

describe("espera guardada (E74 PR 1)", () => {
  beforeEach(() => window.sessionStorage.clear());

  it("a tela da espera não promete prazo (retorno de 14/12, item 3): nem número nem 'até', e não diz 'mais que o normal'", () => {
    expect(textosObjetivo.esperaVersoesDuracao).not.toMatch(/\d|até/i);
    expect(textosObjetivo.demorando).not.toMatch(/mais que o normal/i);
    expect(ESPERA_MAXIMA_MS).toBe(ESPERA_MAXIMA_MIN * 60_000);
  });

  it("uma escrita de 12 minutos (retorno de 14/12) ainda está guardada: quem volta não vê o formulário e não pede de novo", () => {
    guardarEspera("a", 1000);
    expect(lerEspera("a", 1000 + 12 * 60_000)).toBe(1000);
  });

  it("a espera vale até o prazo e é por tema", () => {
    guardarEspera("a", 1000);
    expect(lerEspera("a", 1000 + ESPERA_MAXIMA_MS)).toBe(1000);
    expect(lerEspera("a", 1001 + ESPERA_MAXIMA_MS)).toBeNull();
    expect(lerEspera("b", 1000)).toBeNull();
  });

  it("o desfecho (grupo ou erro) vale uma vez, só para o tema dele, e encerra a espera", () => {
    guardarEspera("a", Date.now());
    guardarDesfecho("a", { erro: "falhou" });
    expect(lerEspera("a")).toBeNull();
    expect(tomarDesfecho("b")).toBeNull();
    expect(tomarDesfecho("a")).toEqual({ erro: "falhou" });
    expect(tomarDesfecho("a")).toBeNull();
    guardarDesfecho("a", { grupo: "g1" });
    expect(tomarDesfecho("a")).toEqual({ grupo: "g1" });
  });

  it("desfecho velho ou ilegível não vale", () => {
    guardarDesfecho("a", { grupo: "g1" });
    expect(tomarDesfecho("a", Date.now() + ESPERA_MAXIMA_MS + 1000)).toBeNull();
    window.sessionStorage.setItem("objetivo-desfecho:a", "{nao json");
    expect(tomarDesfecho("a")).toBeNull();
  });
});
