import { describe, expect, it } from "vitest";

import { acharCitacaoDeComentarios, fraseContaComoAssinatura, frasesQueAparecem } from "./falas-da-marca";

describe("acharCitacaoDeComentarios", () => {
  it("pega a frase real do retorno de 14/12 e as variações dela", () => {
    for (const fala of [
      "21 comentários no YouTube falam disso.",
      "21 COMENTARIOS falam disso",
      "Foram vinte comentários sobre isso",
      "duas comentários",
      "Mais de 2 mil comentários perguntando",
      "Numa semana de outubro, nos comentários de vídeos do YouTube, uma pergunta apareceu muito",
      "nos comentarios dos videos sempre perguntam",
      "Apareceu nos comentários de vídeo de quem faz isso",
      "21 pessoas comentaram a mesma coisa",
      "Vinte pessoas comentaram isso",
      "Mais de 2 mil pessoas comentaram",
      "Três mil pessoas comentaram",
      "Mil pessoas comentaram a mesma dúvida",
      "Foram 3 comentários",
    ]) {
      expect(acharCitacaoDeComentarios(fala), fala).not.toBeNull();
    }
  });

  it("não pega a chamada final comum nem quem só fala em comentar", () => {
    for (const fala of [
      "Conta aqui nos comentários",
      "Me conta nos comentários",
      "Me conta nos comentários do vídeo",
      "Muitas pessoas comentaram comigo no balcão",
      "Duas pessoas me perguntaram isso",
      "Atendo 20 pessoas e elas comentaram depois",
      "Escreve nos comentários deste vídeo qual é a sua dúvida",
      "Deixe 1 comentário",
      "Comente 1 palavra",
      "Respondo os comentários de vocês",
      "São 21 dias de cuidado e um comentário que ouvi",
    ]) {
      expect(acharCitacaoDeComentarios(fala), fala).toBeNull();
    }
  });
});

describe("acharCitacaoDeComentarios, com o que a própria pessoa escreveu no pedido (achado 2 de 23/12)", () => {
  const PEDIDO = ["Recebi 10 comentários dos meus pacientes perguntando se dói", "duas pessoas comentaram no meu último post"];

  it("a citação que já está no pedido dela não é reprovada, com outra caixa e sem acento", () => {
    expect(acharCitacaoDeComentarios("Recebi 10 comentarios dos meus pacientes", PEDIDO)).toBeNull();
    expect(acharCitacaoDeComentarios("DUAS pessoas comentaram no último post", PEDIDO)).toBeNull();
  });

  it("sem o pedido, ou com o pedido vazio, a mesma fala continua reprovada", () => {
    expect(acharCitacaoDeComentarios("Recebi 10 comentários dos meus pacientes")).toBe("10 comentarios");
    expect(acharCitacaoDeComentarios("Recebi 10 comentários dos meus pacientes", [])).toBe("10 comentarios");
    expect(acharCitacaoDeComentarios("Recebi 10 comentários dos meus pacientes", ["", "sem número nenhum"])).toBe("10 comentarios");
  });

  it("número inventado continua reprovado: só vale o mesmo trecho que ela escreveu", () => {
    expect(acharCitacaoDeComentarios("Recebi 12 comentários dos meus pacientes", PEDIDO)).toBe("12 comentarios");
    expect(acharCitacaoDeComentarios("Recebi 100 comentários dos meus pacientes", PEDIDO)).toBe("100 comentarios");
    expect(acharCitacaoDeComentarios("Três pessoas comentaram no último post", PEDIDO)).toBe("tres pessoas comentaram");
  });

  it("uma citação nova ao lado da que ela escreveu é achada: a da pessoa é poupada, a outra não", () => {
    expect(acharCitacaoDeComentarios("Recebi 10 comentários e outros 21 comentários no YouTube", PEDIDO)).toBe("21 comentarios");
  });
});

describe("acharCitacaoDeComentarios, cada campo do pedido sozinho (achado 3 da segunda revisão de 23/12)", () => {
  it("dois campos que só juntos formariam a citação não a formam: \"10\" no fim de um e \"comentários\" no começo do outro continuam reprovados", () => {
    expect(acharCitacaoDeComentarios("Recebi 10 comentários", ["quero falar dos 10", "comentários que recebi"])).toBe("10 comentarios");
  });

  it("a citação inteira dentro de um só campo continua poupada, e o campo vazio ou nulo não atrapalha", () => {
    expect(acharCitacaoDeComentarios("Recebi 10 comentários", ["", null, undefined, "recebi 10 comentários dos pacientes"])).toBeNull();
  });
});

describe("frasesQueAparecem", () => {
  const FRASE = "o deserto não é lugar de morada";

  it("acha a frase com outra caixa, sem acento e com pontuação no meio", () => {
    expect(frasesQueAparecem("Lembra: O DESERTO, nao é lugar de morada!", [FRASE])).toEqual([FRASE]);
  });

  it("compara por palavras inteiras", () => {
    expect(frasesQueAparecem("o deserto não é lugar de moradas", [FRASE])).toEqual([]);
    expect(frasesQueAparecem("no deserto não é lugar de morada", [FRASE])).toEqual([]);
    expect(frasesQueAparecem("o deserto não é um lugar de morada", [FRASE])).toEqual([]);
  });

  it("com menos de cinco palavras é jeito de falar, não assinatura: não conta", () => {
    expect(frasesQueAparecem("olha só, bora lá, sem dó nenhum", ["olha só", "bora", "sem dó nenhum"])).toEqual([]);
    expect(fraseContaComoAssinatura("uma frase de quatro")).toBe(false);
    expect(fraseContaComoAssinatura("agora são cinco palavras aqui")).toBe(true);
  });

  it("chamada para agir não é assinatura, nem frase com o nome da marca", () => {
    for (const chamada of [
      "me chama no whatsapp agora mesmo",
      "o link está na minha bio",
      "comenta aqui embaixo o que você acha",
      "salva esse vídeo para ver depois",
      "segue a gente para ver mais",
      "compartilha com quem precisa ouvir isso",
      "manda uma mensagem para a gente",
    ]) {
      expect(fraseContaComoAssinatura(chamada), chamada).toBe(false);
    }
    expect(fraseContaComoAssinatura("Na Casa Limpa a mancha não volta", "Casa Limpa")).toBe(false);
    expect(fraseContaComoAssinatura("na casa limpinha a mancha não volta", "Casa Limpa")).toBe(true);
    // Palavras parecidas com chamada, numa assinatura de verdade, continuam contando.
    expect(fraseContaComoAssinatura("quem segue em frente não volta atrás")).toBe(true);
    expect(fraseContaComoAssinatura("quem salva uma vida salva o mundo")).toBe(true);
  });
});
