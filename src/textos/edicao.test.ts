import { describe, expect, it } from "vitest";

import { textosCadastro } from "./cadastro";
import { fraseDaEdicao } from "./edicao";

describe("frases que o banco guarda", () => {
  // A frase do cancelado é também a MARCA de "cancelado pela pessoa" na coluna `edicoes.motivo`: a aba Edição esconde esses e o "cancelar" de novo não dá erro comparando o texto. Mudar a frase faz
  // os cancelados antigos reaparecerem como "Não deu". Antes de mudar, migrar as linhas (ou dar ao cancelado um lugar próprio no banco).
  it("a do envio cancelado não muda sem migração", () => {
    expect(fraseDaEdicao("envio-cancelado")).toBe("O envio foi cancelado.");
  });

  // `edicao.ts` vai para o navegador e não importa `cadastro.ts` (que lê a configuração do servidor): a frase é repetida lá.
  it("a recusa pelo teto do teste é a mesma frase do portão", () => {
    expect(fraseDaEdicao("teto-do-teste")).toBe(textosCadastro.limiteDoTesteCurto);
  });
});
