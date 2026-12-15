import { describe, expect, it } from "vitest";

import { textosAuth } from "./auth";
import { textosBriefing } from "./briefing";
import { textosCadastro } from "./cadastro";
import { duracaoDoBriefing } from "./duracao-do-briefing";

/** Retorno de 14/12, item 9: a tela prometia uns 20 minutos e o briefing levou 2h25. Nenhum lugar promete número. */
describe("quanto o briefing demora", () => {
  const promessas = () => [
    textosBriefing.comecar.promessas[0]!.titulo,
    textosBriefing.comecar.promessas[0]!.texto,
    textosCadastro.emailConfirmado.itens[1]!,
    textosCadastro.caminho.passos[2]!.texto,
    textosAuth.corpoConvite({ url: "https://exemplo.invalid/a", nome: null, entrarUrl: "https://exemplo.invalid/b" }),
  ];

  it("a frase única não tem número", () => {
    expect(duracaoDoBriefing.frase).not.toMatch(/\d/);
    expect(duracaoDoBriefing.titulo).not.toMatch(/\d/);
  });

  it("nenhum lugar fala em minutos, e a introdução e o cadastro usam a frase única", () => {
    for (const texto of promessas()) expect(texto).not.toMatch(/20 minutos|cerca de \d+/i);
    expect(textosBriefing.comecar.promessas[0]!.titulo).toBe(duracaoDoBriefing.titulo);
    expect(textosCadastro.emailConfirmado.itens[1]).toContain(duracaoDoBriefing.frase);
    expect(textosCadastro.caminho.passos[2]!.texto).toContain(duracaoDoBriefing.frase);
    expect(textosAuth.corpoConvite({ url: "u", nome: null, entrarUrl: "e" })).toContain(duracaoDoBriefing.frase);
  });
});
