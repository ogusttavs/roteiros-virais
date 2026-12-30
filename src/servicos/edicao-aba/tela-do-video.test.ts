import { describe, expect, it } from "vitest";

import type { EstadoDoVideo, EtapaDaEdicao } from "./contrato";
import { precisaAtualizar, telaDoVideo } from "./tela-do-video";

function tela(estado: EstadoDoVideo, etapa: EtapaDaEdicao | null = null) {
  return telaDoVideo({ estado, etapa });
}

describe("qual tela mostra o vídeo", () => {
  it("enquanto o vídeo é enviado, a Espera está na primeira etapa", () => {
    expect(tela("enviando", "enviando")).toEqual({ tela: "espera", refazendo: false, etapa: 0 });
  });

  it("ouvindo, escolhendo, esperando a vez e montando a prévia andam pelas etapas da Espera", () => {
    expect(tela("editando", "ouvindo")).toEqual({ tela: "espera", refazendo: false, etapa: 1 });
    expect(tela("editando", "escolhendo")).toEqual({ tela: "espera", refazendo: false, etapa: 2 });
    expect(tela("editando", "na_vez")).toEqual({ tela: "espera", refazendo: false, etapa: 3 });
    expect(tela("editando", "montando_previa")).toEqual({ tela: "espera", refazendo: false, etapa: 3 });
  });

  it("depois de um pedido de mudança, a Espera volta com as três etapas curtas", () => {
    expect(tela("editando", "refazendo")).toEqual({ tela: "espera", refazendo: true, etapa: 1 });
  });

  it("sem etapa conhecida, a Espera fica em 'ouvindo' em vez de quebrar", () => {
    expect(tela("editando")).toEqual({ tela: "espera", refazendo: false, etapa: 1 });
  });

  it("montando o vídeo final já é a Entrega", () => {
    expect(tela("editando", "montando_final")).toEqual({ tela: "entrega", momento: "montando" });
  });

  it("a prévia, o vídeo pronto e o postado são a Entrega", () => {
    expect(tela("para_ver")).toEqual({ tela: "entrega", momento: "previa" });
    expect(tela("pronto")).toEqual({ tela: "entrega", momento: "pronto" });
    expect(tela("postado")).toEqual({ tela: "entrega", momento: "postado" });
  });

  it("um vídeo que não deu mostra a tela do que fazer", () => {
    expect(tela("falhou")).toEqual({ tela: "falhou" });
  });

  it("só pergunta de novo enquanto o vídeo anda sozinho", () => {
    expect(precisaAtualizar({ estado: "enviando" })).toBe(true);
    expect(precisaAtualizar({ estado: "editando" })).toBe(true);
    for (const e of ["para_ver", "pronto", "postado", "falhou"] as const) expect(precisaAtualizar({ estado: e })).toBe(false);
  });
});
