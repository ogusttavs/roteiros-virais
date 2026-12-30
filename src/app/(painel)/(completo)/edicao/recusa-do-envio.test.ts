/**
 * O que a pessoa lê quando o servidor recusa: nunca o texto técnico da resposta ("nao autenticado", "origem nao permitida"), sempre uma frase dos textos, e o caminho para resolver quando há um.
 */
import { describe, expect, it } from "vitest";

import { textosCadastro } from "@/textos/cadastro";
import { fraseDaEdicao } from "@/textos/edicao";
import { fraseDeRecusa, fraseDeRoteiroQueNaoSeEdita, textosEdicaoAba } from "@/textos/edicao-aba";

import { avisoDaRecusaDoEnvio, avisoDaRecusaDoPedido } from "./recusa-do-envio";

const r = textosEdicaoAba.novo.recusa;
const resposta = (status: number, codigo: string | null = null, erro: string | null = null) => ({ status, codigo, erro });

describe("a recusa do envio do arquivo", () => {
  it("sem sessão leva para entrar, sem mostrar o texto técnico", () => {
    expect(avisoDaRecusaDoEnvio(resposta(401, null, "nao autenticado"))).toEqual({ frase: r.semSessao, link: { href: "/entrar", rotulo: r.entrar } });
  });

  it("cobrança leva para a assinatura; o teto do teste diz a frase dele", () => {
    expect(avisoDaRecusaDoEnvio(resposta(402, null, "Para continuar, a conta precisa de uma assinatura ativa."))).toEqual({ frase: r.semAssinatura, link: { href: "/assinar", rotulo: r.assinar } });
    expect(avisoDaRecusaDoEnvio(resposta(402, null, textosCadastro.limiteDoTesteCurto)).frase).toBe(textosCadastro.limiteDoTesteCurto);
  });

  it("o 403 nunca mostra o que o servidor escreveu para o programa", () => {
    expect(avisoDaRecusaDoEnvio(resposta(403, null, "origem nao permitida"))).toEqual({ frase: r.semPermissao });
    expect(avisoDaRecusaDoEnvio(resposta(403, null, textosCadastro.confirmeSeuEmailCurto)).frase).toBe(textosCadastro.confirmeSeuEmailCurto);
  });

  it.each([
    [400, "envio-interrompido"],
    [409, "envio-em-curso"],
    [409, "em-andamento"],
    [404, "nao-achou"],
    [422, "sem-som"],
    [422, "nao-abriu"],
    [422, "longo"],
    [503, "disco-cheio"],
    [422, "arquivo-tipo"],
  ] as const)("o código do servidor (%i, %s) vira a frase dos textos", (status, codigo) => {
    expect(avisoDaRecusaDoEnvio(resposta(status, codigo, "outra coisa"))).toEqual({ frase: fraseDaEdicao(codigo) });
  });

  it("mais de um vídeo, o tamanho que o proxy barrou e o que ninguém conhece", () => {
    expect(avisoDaRecusaDoEnvio(resposta(409, "videos-demais"))).toEqual({ frase: fraseDeRecusa("videos-demais") });
    expect(avisoDaRecusaDoEnvio(resposta(413))).toEqual({ frase: fraseDaEdicao("arquivo-grande") });
    expect(avisoDaRecusaDoEnvio(resposta(404))).toEqual({ frase: fraseDaEdicao("nao-achou") });
    expect(avisoDaRecusaDoEnvio(resposta(500, null, "<erro interno>"))).toEqual({ frase: textosEdicaoAba.novo.envio.falhou });
    expect(avisoDaRecusaDoEnvio(resposta(422, "codigo-que-nao-existe", "x"))).toEqual({ frase: textosEdicaoAba.novo.envio.falhou });
    // Um nome que existe em todo objeto do JavaScript não é código nosso.
    expect(avisoDaRecusaDoEnvio(resposta(422, "toString"))).toEqual({ frase: textosEdicaoAba.novo.envio.falhou });
  });
});

describe("a recusa do pedido (criar)", () => {
  it("a frase do servidor vale; quem ficou sem sessão ouve isso, com o caminho para entrar", () => {
    expect(avisoDaRecusaDoPedido({ erro: fraseDaEdicao("limite-do-mes"), codigo: "limite-do-mes" })).toEqual({ frase: fraseDaEdicao("limite-do-mes") });
    expect(avisoDaRecusaDoPedido({ erro: fraseDeRecusa("video-nao-achado"), codigo: "video-nao-achado" })).toEqual({ frase: r.semSessao, link: { href: "/entrar", rotulo: r.entrar } });
  });

  it("sem roteiro que sirva, mostra onde fazer um", () => {
    expect(avisoDaRecusaDoPedido({ erro: "Precisa do roteiro.", codigo: "sem-roteiro" })).toEqual({ frase: "Precisa do roteiro.", link: { href: "/criar", rotulo: textosEdicaoAba.novo.roteiro.fazer } });
  });

  it("roteiro longo ou sem fala: a frase que o servidor mandou, e onde fazer um", () => {
    expect(avisoDaRecusaDoPedido({ erro: fraseDeRoteiroQueNaoSeEdita, codigo: "sem-roteiro" })).toEqual({ frase: fraseDeRoteiroQueNaoSeEdita, link: { href: "/criar", rotulo: textosEdicaoAba.novo.roteiro.fazer } });
  });

  it("uma recusa sem código (o \"ver como\") mostra a frase que veio", () => {
    expect(avisoDaRecusaDoPedido({ erro: "Desligado no modo ver como." })).toEqual({ frase: "Desligado no modo ver como." });
  });
});
