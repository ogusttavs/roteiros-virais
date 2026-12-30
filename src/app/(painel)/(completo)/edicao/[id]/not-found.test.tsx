/**
 * O endereço de um vídeo que não existe responde com a mesma tela que o de um vídeo de outra marca: a tela não diz qual dos dois é.
 */
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";

import { textosEdicaoAba } from "@/textos/edicao-aba";

import VideoNaoAchado from "./not-found";

afterEach(() => {
  cleanup();
});

describe("VideoNaoAchado", () => {
  it("diz que não achou o vídeo e leva de volta à lista, sem dizer de quem ele seria", () => {
    render(<VideoNaoAchado />);
    const t = textosEdicaoAba.naoAchado;
    expect(screen.getByRole("heading", { name: t.titulo })).toBeTruthy();
    expect(screen.getByText(t.texto)).toBeTruthy();
    expect(screen.getByRole("link", { name: t.voltar }).getAttribute("href")).toBe("/edicao");
    expect(document.body.textContent ?? "").not.toMatch(/outra marca|outro cliente|não é seu|sem permissão/i);
  });
});
