// @vitest-environment jsdom
/**
 * Retorno de 14/12, item 6: antes de pedir outro, a pessoa lê que a versão de agora não se perde.
 */
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { textosRoteiro } from "@/textos/roteiro";

import { FolhaReprovarAgenda } from "./FolhaReprovarAgenda";

vi.mock("@/ui/componentes/CampoComFala", () => ({ CampoComFala: () => null }));

afterEach(cleanup);

describe("FolhaReprovarAgenda", () => {
  it("diz, junto do botão de reescrever, que a versão de agora fica guardada", () => {
    render(<FolhaReprovarAgenda aberto aoFechar={vi.fn()} aoReprovar={vi.fn()} />);
    expect(screen.getByText(textosRoteiro.reprovar.versaoFicaGuardada)).toBeTruthy();
    expect(screen.getByRole("button", { name: textosRoteiro.reprovar.reescrever })).toBeTruthy();
  });
});
