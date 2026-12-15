// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from "vitest";

import { textosObjetivo } from "@/textos/objetivo";

import { ESPERA_MAXIMA_MIN, ESPERA_MAXIMA_MS, guardarDesfecho, guardarEspera, haEsperaGuardada, lerEspera, limparEsperasGuardadas, tomarDesfecho } from "./espera-guardada";

const dono = { pessoaId: "u1", marcaId: 1 };

describe("espera guardada (E74 PR 1)", () => {
  beforeEach(() => window.sessionStorage.clear());

  it("a tela da espera não promete prazo (retorno de 14/12, item 3): nem número nem 'até', e não diz 'mais que o normal'", () => {
    expect(textosObjetivo.esperaVersoesDuracao).not.toMatch(/\d|até/i);
    expect(textosObjetivo.demorando).not.toMatch(/mais que o normal/i);
    expect(ESPERA_MAXIMA_MS).toBe(ESPERA_MAXIMA_MIN * 60_000);
  });

  it("uma escrita de 12 minutos (retorno de 14/12) ainda está guardada: quem volta não vê o formulário e não pede de novo", () => {
    guardarEspera(dono, "a", 1000);
    expect(lerEspera(dono, "a", 1000 + 12 * 60_000)).toBe(1000);
  });

  it("a espera vale até o prazo e é por tema", () => {
    guardarEspera(dono, "a", 1000);
    expect(lerEspera(dono, "a", 1000 + ESPERA_MAXIMA_MS)).toBe(1000);
    expect(lerEspera(dono, "a", 1001 + ESPERA_MAXIMA_MS)).toBeNull();
    expect(lerEspera(dono, "b", 1000)).toBeNull();
  });

  it("o desfecho (grupo ou erro) vale uma vez, só para o tema dele, e encerra a espera", () => {
    guardarEspera(dono, "a", Date.now());
    guardarDesfecho(dono, "a", { erro: "falhou" });
    expect(lerEspera(dono, "a")).toBeNull();
    expect(tomarDesfecho(dono, "b")).toBeNull();
    expect(tomarDesfecho(dono, "a")).toEqual({ erro: "falhou" });
    expect(tomarDesfecho(dono, "a")).toBeNull();
    guardarDesfecho(dono, "a", { grupo: "g1" });
    expect(tomarDesfecho(dono, "a")).toEqual({ grupo: "g1" });
  });

  it("desfecho velho ou ilegível não vale", () => {
    guardarDesfecho(dono, "a", { grupo: "g1" });
    expect(tomarDesfecho(dono, "a", Date.now() + ESPERA_MAXIMA_MS + 1000)).toBeNull();
    window.sessionStorage.setItem("objetivo-desfecho:u1:1:a", "{nao json");
    expect(tomarDesfecho(dono, "a")).toBeNull();
  });

  it("a espera e o desfecho de uma marca (ou de uma pessoa) não valem para outra, no mesmo navegador", () => {
    const outraMarca = { pessoaId: "u1", marcaId: 2 };
    const outraPessoa = { pessoaId: "u2", marcaId: 1 };
    guardarEspera(dono, "a", Date.now());
    for (const outro of [outraMarca, outraPessoa]) {
      expect(lerEspera(outro, "a")).toBeNull();
      expect(haEsperaGuardada(outro)).toBe(false);
      limparEsperasGuardadas(outro);
    }
    expect(haEsperaGuardada(dono)).toBe(true);

    guardarDesfecho(dono, "a", { grupo: "g1" });
    expect(tomarDesfecho(outraMarca, "a")).toBeNull();
    expect(tomarDesfecho(outraPessoa, "a")).toBeNull();
    expect(tomarDesfecho(dono, "a")).toEqual({ grupo: "g1" });
  });

  it("a marca 1 não limpa nem enxerga a marca 11 (o começo da chave não se confunde)", () => {
    const onze = { pessoaId: "u1", marcaId: 11 };
    guardarEspera(onze, "a", Date.now());
    expect(haEsperaGuardada(dono)).toBe(false);
    limparEsperasGuardadas(dono);
    expect(haEsperaGuardada(onze)).toBe(true);
  });
});
