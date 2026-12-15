/**
 * A linha do tempo que ainda não existe (o vídeo está sendo editado) ou que não dá para mexer agora: diz por quê e leva de volta ao vídeo.
 */
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { textosEdicaoAba } from "@/textos/edicao-aba";

vi.mock("next/navigation", () => ({
  useRouter: () => ({ replace: vi.fn(), refresh: vi.fn(), push: vi.fn() }),
  usePathname: () => "/edicao/ex-1-2/linha-do-tempo",
  useSearchParams: () => new URLSearchParams(),
}));

import { SemLinha } from "./SemLinha";

const t = textosEdicaoAba.linha.semLinha;

afterEach(() => {
  cleanup();
});

describe("SemLinha", () => {
  it("sem motivo especial, diz que a linha do tempo ainda não está pronta e quando ela aparece", () => {
    render(<SemLinha voltarHref="/edicao/ex-1-2" motivo={null} />);
    expect(screen.getByRole("heading", { name: t.titulo })).toBeTruthy();
    expect(screen.getByText(t.texto)).toBeTruthy();
    expect(screen.getByRole("link", { name: t.voltar }).getAttribute("href")).toBe("/edicao/ex-1-2");
  });

  it("com um motivo, escreve o motivo no lugar da frase geral", () => {
    render(<SemLinha voltarHref="/edicao/ex-1-2" motivo="Este vídeo já foi aprovado." />);
    expect(screen.getByText("Este vídeo já foi aprovado.")).toBeTruthy();
    expect(screen.queryByText(t.texto)).toBeNull();
  });

  it("o Voltar do topo também leva ao vídeo, e a camada esconde a barra de abas", () => {
    render(<SemLinha voltarHref="/edicao/ex-1-2" motivo={null} />);
    const voltar = screen.getAllByRole("link").filter((l) => l.getAttribute("href") === "/edicao/ex-1-2");
    expect(voltar).toHaveLength(2);
    expect(document.querySelector("[data-barra-acoes-propria]")).toBeTruthy();
  });
});
