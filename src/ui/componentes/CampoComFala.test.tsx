/**
 * O campo com o botão de falar, no teto do dia de gravação de voz: a frase que o servidor mandou aparece como aviso (lido pelo leitor de tela), o que a pessoa já escreveu fica e o campo segue
 * utilizável. O gancho sai trocado (ele tem o próprio teste); aqui o que se prova é o que o campo mostra.
 */
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { textosComuns } from "@/textos/comuns";

const estado = vi.hoisted(() => ({ fase: "inicial" as "inicial" | "gravando", avisoDoTeto: null as string | null }));

vi.mock("./useGravadorDeAudio", () => ({
  LIMITE_SEGUNDOS_PADRAO: 120,
  useGravadorDeAudio: () => ({
    fase: estado.fase,
    segundos: 3,
    semMicrofone: false,
    erro: null,
    previa: "",
    previaPorReconhecimentoDoAparelho: false,
    avisoPreviaComoReserva: false,
    avisoDoTeto: estado.avisoDoTeto,
    iniciarGravacao: vi.fn(),
    pararGravacao: vi.fn(),
  }),
}));

import { CampoComFala } from "./CampoComFala";

const FRASE = "Você chegou ao limite de gravação de voz por hoje. Amanhã ele volta; por enquanto, é só escrever.";

const abrir = (value = "o que eu já tinha escrito") => render(<CampoComFala rotulo="Assunto" nomeArquivo="teste" value={value} onChange={vi.fn()} />);

afterEach(() => {
  cleanup();
  estado.fase = "inicial";
  estado.avisoDoTeto = null;
});

describe("CampoComFala no teto do dia de voz", () => {
  it("mostra a frase como aviso, troca a dica de falar por ela e deixa o texto e o campo como estavam", () => {
    estado.avisoDoTeto = FRASE;
    abrir();

    expect(screen.getByRole("alert").textContent).toBe(FRASE);
    expect(screen.queryByText(textosComuns.campoComFala.dica)).toBeNull();
    const campo = screen.getByRole("textbox", { name: "Assunto" }) as HTMLTextAreaElement;
    expect(campo.value).toBe("o que eu já tinha escrito");
    expect(campo.disabled).toBe(false);
    fireEvent.change(campo, { target: { value: "continuo escrevendo" } });
  });

  it("durante a gravação o aviso aparece junto da contagem", () => {
    estado.avisoDoTeto = FRASE;
    estado.fase = "gravando";
    abrir();

    expect(screen.getByRole("alert").textContent).toBe(FRASE);
    expect(screen.getByText(textosComuns.campoComFala.contagemGravando(3, 120))).toBeTruthy();
  });

  it("sem teto, nada de aviso e a dica de sempre", () => {
    abrir();

    expect(screen.queryByRole("alert")).toBeNull();
    expect(screen.getByText(textosComuns.campoComFala.dica)).toBeTruthy();
  });
});
