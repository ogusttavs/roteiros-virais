/**
 * O erro das rotas da aba: diz o que houve, que o vídeo está guardado e o que fazer; o botão pede tudo de novo ao servidor (`router.refresh()`) e libera a tela (`reset()`); o erro vai para o Sentry.
 */
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  refresh: vi.fn(),
  captureException: vi.fn(),
  reagirAErroDeTela: vi.fn(),
}));

vi.mock("next/navigation", () => ({
  useRouter: () => ({ refresh: mocks.refresh, replace: vi.fn(), push: vi.fn() }),
  usePathname: () => "/edicao",
  useSearchParams: () => new URLSearchParams(),
}));
vi.mock("@sentry/nextjs", () => ({ captureException: (...args: unknown[]) => mocks.captureException(...args) }));
vi.mock("@/lib/versao", () => ({ reagirAErroDeTela: (...args: unknown[]) => mocks.reagirAErroDeTela(...args) }));

import { ErroDeRota } from "./ErroDeRota";

const erro = new Error("falhou de verdade");

function abrir(voltar?: { rotulo: string; href: string }) {
  const reset = vi.fn();
  render(<ErroDeRota erro={erro} reset={reset} titulo="Não deu para abrir" texto="Seu vídeo está guardado." detalhe="Veja se a internet está funcionando." tentar="Tentar de novo" voltar={voltar} />);
  return { reset };
}

beforeEach(() => {
  for (const m of Object.values(mocks)) m.mockReset();
});

afterEach(() => {
  cleanup();
});

describe("ErroDeRota", () => {
  it("diz o que houve, o que fazer e anuncia o erro para quem usa leitor de tela", () => {
    abrir();
    expect(screen.getByRole("alert")).toBeTruthy();
    expect(screen.getByRole("heading", { name: "Não deu para abrir" })).toBeTruthy();
    expect(screen.getByText("Seu vídeo está guardado.")).toBeTruthy();
    expect(screen.getByText("Veja se a internet está funcionando.")).toBeTruthy();
  });

  it("manda o erro para o Sentry e deixa a versão antiga se recarregar", () => {
    abrir();
    expect(mocks.captureException).toHaveBeenCalledWith(erro);
    expect(mocks.reagirAErroDeTela).toHaveBeenCalledWith(erro);
  });

  it("Tentar de novo pede a tela outra vez ao servidor e libera a tela do erro", () => {
    const { reset } = abrir();
    fireEvent.click(screen.getByRole("button", { name: "Tentar de novo" }));
    expect(mocks.refresh).toHaveBeenCalledTimes(1);
    expect(reset).toHaveBeenCalledTimes(1);
  });

  it("com um caminho de volta, mostra o link; sem ele, não mostra nenhum", () => {
    abrir({ rotulo: "Voltar para Seus vídeos", href: "/edicao" });
    expect(screen.getByRole("link", { name: "Voltar para Seus vídeos" }).getAttribute("href")).toBe("/edicao");
    cleanup();
    abrir();
    expect(screen.queryByRole("link")).toBeNull();
  });
});
