/**
 * A barra lateral do tablet e do computador. Com a chave da aba Edição desligada ela é a de sempre; ligada, a Edição entra depois de Planejar e ANTES do traço, junto do que se usa todo dia
 * (desenho aprovado, 14/12/2026), com o mesmo ponto neutro quando há vídeo para ver.
 */
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

let caminho = "/hoje";
vi.mock("next/navigation", () => ({ usePathname: () => caminho }));

import { Nav } from "./Nav";

beforeEach(() => {
  caminho = "/hoje";
});

afterEach(cleanup);

/** A ordem do que há na barra: o nome de cada link e, onde há traço, "traço". */
function ordem(container: HTMLElement): string[] {
  const nav = container.querySelector("nav");
  if (!nav) throw new Error("a barra não renderizou");
  return [...nav.children].map((el) => (el.tagName === "A" ? (el.textContent ?? "") : "traço"));
}

describe("Nav com a chave da aba Edição desligada", () => {
  it("é a de sempre: seis lugares, com o traço depois de Planejar", () => {
    const { container } = render(<Nav compactavel />);

    expect(ordem(container)).toEqual(["Hoje", "Criar", "Planejar", "traço", "Referências", "Notícias", "Histórico"]);
  });

  it("o HTML é o mesmo com ou sem as propriedades da aba", () => {
    const sem = render(<Nav compactavel />).container.innerHTML;
    cleanup();
    const com = render(<Nav compactavel abaEdicao={false} videosParaVer={4} />).container.innerHTML;

    expect(com).toBe(sem);
  });
});

describe("Nav com a chave ligada", () => {
  it("a Edição entra depois de Planejar, e o traço passa a ficar depois dela", () => {
    const { container } = render(<Nav compactavel abaEdicao />);

    expect(ordem(container)).toEqual(["Hoje", "Criar", "Planejar", "Edição", "traço", "Referências", "Notícias", "Histórico"]);
    expect(screen.getByRole("link", { name: "Edição" }).getAttribute("href")).toBe("/edicao");
  });

  it("só existe um traço", () => {
    const { container } = render(<Nav compactavel abaEdicao />);

    expect(ordem(container).filter((x) => x === "traço")).toHaveLength(1);
  });

  it("a Edição acende em /edicao e dentro dela", () => {
    for (const rota of ["/edicao", "/edicao/ex-1-3"]) {
      caminho = rota;
      const { unmount } = render(<Nav compactavel abaEdicao />);
      expect(screen.getByRole("link", { name: "Edição" }).getAttribute("aria-current"), rota).toBe("page");
      expect(screen.getByRole("link", { name: "Planejar" }).getAttribute("aria-current"), rota).toBeNull();
      unmount();
    }
  });

  it("recolhida, a dica ao pairar o mouse é o nome da aba", () => {
    render(<Nav compactavel abaEdicao />);

    expect(screen.getByRole("link", { name: "Edição" }).getAttribute("title")).toBe("Edição");
  });

  it("com vídeo para ver, o ponto aparece e o nome diz quantos; sem vídeo, não há ponto", () => {
    const comVideo = render(<Nav compactavel abaEdicao videosParaVer={1} />);
    expect(comVideo.container.querySelector("[data-ponto-edicao]")).not.toBeNull();
    expect(screen.getByRole("link", { name: "Edição, 1 vídeo para ver" })).toBeDefined();
    comVideo.unmount();

    const semVideo = render(<Nav compactavel abaEdicao videosParaVer={0} />);
    expect(semVideo.container.querySelector("[data-ponto-edicao]")).toBeNull();
  });

  it("a dica ao pairar continua sendo só o nome da aba, mesmo com o ponto", () => {
    render(<Nav compactavel abaEdicao videosParaVer={2} />);

    expect(screen.getByRole("link", { name: "Edição, 2 vídeos para ver" }).getAttribute("title")).toBe("Edição");
  });
});
