// @vitest-environment jsdom
/**
 * Retorno de 14/12, item 6: depois de reescrever, o caminho de volta para a versão de antes fica junto do "Refeito porque".
 */
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { textosRoteiro } from "@/textos/roteiro";

import { VersaoAnterior } from "./VersaoAnterior";

afterEach(cleanup);

describe("VersaoAnterior", () => {
  it("leva à versão de antes e passa o toque para quem protege a edição não salva", () => {
    const aoTocar = vi.fn((evento: { preventDefault: () => void }) => evento.preventDefault());
    render(<VersaoAnterior id={41} aoTocar={aoTocar} />);
    const link = screen.getByRole("link", { name: textosRoteiro.reprovar.verVersaoAnterior });
    expect(link.getAttribute("href")).toBe("/roteiros/41");
    fireEvent.click(link);
    expect(aoTocar).toHaveBeenCalledWith(expect.anything(), 41);
  });
});
