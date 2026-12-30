/**
 * A aba Edição na barra de baixo do celular (PR 8 do plano do editor, desenho aprovado: Hoje, Criar, Planejar, Edição e Mais, com um ponto neutro quando há vídeo para ver).
 * Com a chave desligada a barra tem que ser, byte por byte, a que sempre foi: este arquivo prova isso, e `CapsulaNav.test.tsx` segue passando sem mudar.
 */
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

let caminho = "/hoje";
vi.mock("next/navigation", () => ({ usePathname: () => caminho, useRouter: () => ({ push: vi.fn() }) }));

import { CapsulaNav } from "./CapsulaNav";

beforeEach(() => {
  caminho = "/hoje";
});

afterEach(cleanup);

function barra(container: HTMLElement): HTMLElement {
  const nav = container.querySelector("nav");
  if (!nav) throw new Error("a barra não renderizou");
  return nav;
}

describe("CapsulaNav com a chave da aba Edição desligada", () => {
  it("o HTML é o mesmo com ou sem as propriedades da aba: nada novo na barra", () => {
    const sem = render(<CapsulaNav />).container.innerHTML;
    cleanup();
    const com = render(<CapsulaNav abaEdicao={false} videosParaVer={3} />).container.innerHTML;

    expect(com).toBe(sem);
  });

  it("tem os três links de sempre e o Mais, e nenhum para a aba Edição", () => {
    render(<CapsulaNav abaEdicao={false} />);

    expect(screen.getAllByRole("link").map((l) => l.getAttribute("href"))).toEqual(["/hoje", "/criar", "/planejamento"]);
    expect(screen.queryByText("Edição")).toBeNull();
  });

  it("a barra não ganha a classe das cinco colunas", () => {
    const { container } = render(<CapsulaNav abaEdicao={false} />);

    expect(barra(container).className).not.toMatch(/navCinco/);
  });
});

describe("CapsulaNav com a chave ligada", () => {
  it("tem cinco lugares, nesta ordem: Hoje, Criar, Planejar, Edição e Mais", () => {
    const { container } = render(<CapsulaNav abaEdicao />);

    const lugares = [...barra(container).children].filter((el) => el.tagName === "A" || el.tagName === "BUTTON");
    expect(lugares.map((el) => el.textContent)).toEqual(["Hoje", "Criar", "Planejar", "Edição", "Mais"]);
    expect(screen.getAllByRole("link").map((l) => l.getAttribute("href"))).toEqual(["/hoje", "/criar", "/planejamento", "/edicao"]);
  });

  it("a barra ganha a classe das cinco colunas, e as quatro de antes continuam sendo a classe-base", () => {
    const { container } = render(<CapsulaNav abaEdicao />);

    expect(barra(container).className).toMatch(/navCinco/);
    expect(barra(container).className).toMatch(/\bnav\b|_nav_/);
  });

  it("Edição acende em /edicao e dentro dela, e nenhum outro lugar acende", () => {
    for (const rota of ["/edicao", "/edicao/ex-1-3", "/edicao/ex-1-3/linha-do-tempo"]) {
      caminho = rota;
      const { unmount } = render(<CapsulaNav abaEdicao />);

      expect(screen.getByRole("link", { name: "Edição" }).getAttribute("aria-current"), rota).toBe("page");
      for (const nome of ["Hoje", "Criar", "Planejar"]) expect(screen.getByRole("link", { name: nome }).getAttribute("aria-current"), `${rota} ${nome}`).toBeNull();
      expect(screen.getByRole("button", { name: /Mais:/ }).className, rota).not.toMatch(/ativo/);
      unmount();
    }
  });

  it("a seleção desliza para o quarto lugar em /edicao e para o quinto (o Mais) nas rotas dele", () => {
    caminho = "/edicao";
    const { container, unmount } = render(<CapsulaNav abaEdicao />);
    expect(container.querySelector<HTMLElement>("[data-selecao]")?.style.transform).toBe("translateX(300%)");
    unmount();

    caminho = "/referencias";
    const outra = render(<CapsulaNav abaEdicao />);
    expect(outra.container.querySelector<HTMLElement>("[data-selecao]")?.style.transform).toBe("translateX(400%)");
    expect(screen.getByRole("button", { name: /Mais:/ }).className).toMatch(/ativo/);
  });

  it("as posições dos três primeiros lugares não mudam com a aba nova", () => {
    caminho = "/planejamento";
    const { container } = render(<CapsulaNav abaEdicao />);

    expect(container.querySelector<HTMLElement>("[data-selecao]")?.style.transform).toBe("translateX(200%)");
  });
});

describe("o ponto de aviso da aba Edição", () => {
  it("sem vídeo para ver não há ponto, e o nome do link é só Edição", () => {
    const { container } = render(<CapsulaNav abaEdicao videosParaVer={0} />);

    expect(container.querySelector("[data-ponto-edicao]")).toBeNull();
    expect(screen.getByRole("link", { name: "Edição" })).toBeDefined();
  });

  it("com um vídeo para ver há um ponto, escondido do leitor de tela, e o nome do link diz quantos", () => {
    const { container } = render(<CapsulaNav abaEdicao videosParaVer={1} />);

    const ponto = container.querySelector("[data-ponto-edicao]");
    expect(ponto).not.toBeNull();
    expect(ponto?.getAttribute("aria-hidden")).toBe("true");
    expect(screen.getByRole("link", { name: "Edição, 1 vídeo para ver" }).getAttribute("href")).toBe("/edicao");
  });

  it("com vários, o nome vai para o plural", () => {
    render(<CapsulaNav abaEdicao videosParaVer={3} />);

    expect(screen.getByRole("link", { name: "Edição, 3 vídeos para ver" })).toBeDefined();
  });

  it("o nome acessível começa pelo rótulo que se vê, como pede a regra de rótulo no nome (WCAG 2.5.3)", () => {
    render(<CapsulaNav abaEdicao videosParaVer={2} />);

    const nome = screen.getByRole("link", { name: /Edição/ }).getAttribute("aria-label") ?? "";
    expect(nome.startsWith("Edição")).toBe(true);
  });

  it("só a aba Edição leva ponto: os outros lugares continuam sem aviso", () => {
    const { container } = render(<CapsulaNav abaEdicao videosParaVer={2} />);

    expect(container.querySelectorAll("[data-ponto-edicao]")).toHaveLength(1);
    expect(screen.getByRole("link", { name: "Hoje" }).querySelector("[data-ponto-edicao]")).toBeNull();
  });

  it("um número que não é um número de verdade (negativo, ou quebrado) não vira ponto", () => {
    for (const valor of [-1, Number.NaN]) {
      const { container, unmount } = render(<CapsulaNav abaEdicao videosParaVer={valor} />);
      expect(container.querySelector("[data-ponto-edicao]"), String(valor)).toBeNull();
      unmount();
    }
  });
});
