/**
 * A capa de um vídeo. A imagem só entra na página se o endereço é um caminho do próprio site (`enderecoDaPropriaOrigem`): `javascript:`, endereço de outro site e `//outro.com` caem na capa de cor, sem imagem.
 * A capa leva `aria-hidden`, então a imagem se acha pelo elemento, não pelo papel.
 */
import { cleanup, render } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";

import { Capa } from "./Capa";
import { corDaCapa } from "./capa-cor";

afterEach(() => {
  cleanup();
});

const BOM = "/api/edicao/ex-1-3/capa.jpg";
const DE_FORA = ["javascript:alert(1)", "https://outro.com/capa.jpg", "//outro.com/capa.jpg", "/\\outro.com/capa.jpg"];

describe("Capa", () => {
  it("desenha a imagem quando o endereço é do próprio site", () => {
    const { container } = render(<Capa capaUrl={BOM} cor={corDaCapa("ex-1-3")} />);

    expect(container.querySelector("img")?.getAttribute("src")).toContain(BOM);
  });

  it.each(DE_FORA)("não desenha %s: cai na capa de cor, com a figura da pessoa", (ruim) => {
    const { container } = render(<Capa capaUrl={ruim} cor={corDaCapa("ex-1-3")} />);

    expect(container.querySelector("img")).toBeNull();
    expect(container.querySelector("svg")).not.toBeNull();
    expect(container.innerHTML).not.toMatch(/javascript:|outro\.com/);
  });

  it("sem endereço, a capa de cor com a figura da pessoa", () => {
    const { container } = render(<Capa capaUrl={null} cor={corDaCapa("ex-1-3")} />);

    expect(container.querySelector("img")).toBeNull();
    expect(container.querySelector("svg")).not.toBeNull();
  });
});
