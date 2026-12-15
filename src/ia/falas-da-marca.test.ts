import { describe, expect, it } from "vitest";

import { acharCitacaoDeComentarios, frasesQueAparecem } from "./falas-da-marca";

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

  it("frase de uma ou duas palavras é jeito de falar, não assinatura: não conta", () => {
    expect(frasesQueAparecem("olha só, bora lá", ["olha só", "bora"])).toEqual([]);
  });
});
