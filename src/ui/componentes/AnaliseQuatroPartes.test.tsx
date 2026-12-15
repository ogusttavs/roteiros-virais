/**
 * R4 (retorno de 14/12/2026): na meta a avaliação vem sem "como melhorar". A tela não desenha
 * título sem texto, e o que sobra para melhorar aparece como opcional, nunca como pendência.
 */
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";

import { textosBriefing } from "@/textos/briefing";

import { AnaliseQuatroPartes } from "./AnaliseQuatroPartes";

const NA_META = { nota: 8.5, bom: "Conta o que o negócio faz.", melhorar: "Um caso real deixaria mais vivo.", como: "", impacto: "Ajuda o roteiro a soar real." };

function renderizar(avaliacao: typeof NA_META) {
  render(<AnaliseQuatroPartes avaliacao={avaliacao} rotulos={textosBriefing.analiseRotulos} meta={8} rotulosFaixa={textosBriefing.faixaMeta} />);
}

afterEach(cleanup);

describe("AnaliseQuatroPartes", () => {
  it("na meta e sem 'como': nem título nem bloco vazio, e o resto vira opcional", () => {
    renderizar(NA_META);
    expect(screen.queryByText("Como melhorar")).toBeNull();
    expect(screen.queryByText("O que pode melhorar")).toBeNull();
    expect(screen.getByText("Se quiser, dá para melhorar")).toBeTruthy();
    expect(document.querySelectorAll("dt")).toHaveLength(3);
    expect([...document.querySelectorAll("dd")].every((dd) => dd.textContent)).toBe(true);
  });

  it("na meta, sem 'como' e sem nada a melhorar: só o que está bom e o impacto", () => {
    renderizar({ ...NA_META, melhorar: "  " });
    expect([...document.querySelectorAll("dt")].map((dt) => dt.textContent)).toEqual(["O que está bom", "Impacto no seu resultado"]);
  });

  it("abaixo da meta continua com as quatro partes, como antes", () => {
    renderizar({ ...NA_META, nota: 6, como: "Dê um caso concreto." });
    expect([...document.querySelectorAll("dt")].map((dt) => dt.textContent)).toEqual([
      "O que está bom",
      "O que pode melhorar",
      "Como melhorar",
      "Impacto no seu resultado",
    ]);
  });
});
