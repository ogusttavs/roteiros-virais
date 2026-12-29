/** R12: o verificador reprova, sem IA, a contagem de comentários dita como dado dela e a frase dela repetida. */
import { describe, expect, it } from "vitest";

import { conferirSaida, verificarLocalmente, type ParametrosGeracaoVerificada } from "./verificador";

const REAL = "21 comentários no YouTube falam disso.";
const FRASE = "o deserto não é lugar de morada";

describe("contagem de comentários na fala", () => {
  it("reprova a frase real do retorno, dizendo o campo", () => {
    const r = verificarLocalmente({ corpo: REAL }, { semCitacaoDeComentarios: true });
    expect(r.aprovado).toBe(false);
    expect(r.motivos.join(" ")).toContain("corpo: diz \"21 comentarios\"");
  });

  it("só vale onde a tarefa liga (o tema do dia diz de onde a dúvida veio), e nunca no porQueAssim", () => {
    expect(verificarLocalmente({ corpo: REAL }).aprovado).toBe(true);
    expect(verificarLocalmente({ porQueAssim0: REAL }, { semCitacaoDeComentarios: true }).aprovado).toBe(true);
  });
});

describe("contagem de comentários que já está no pedido da pessoa (achado 2 de 23/12)", () => {
  const PEDIDO = ["Recebi 10 comentários dos meus pacientes perguntando se dói"];
  const comPedido = { semCitacaoDeComentarios: true, pedidoDaPessoa: PEDIDO };

  it("o número que ela mesma escreveu no pedido passa em qualquer campo", () => {
    expect(verificarLocalmente({ corpo: "Recebi 10 comentários dos meus pacientes sobre isso" }, comPedido).aprovado).toBe(true);
    expect(verificarLocalmente({ gancho: "10 comentarios de paciente", corpo: "texto sem número" }, comPedido).aprovado).toBe(true);
  });

  it("o número inventado, mesmo com pedido, reprova dizendo o campo", () => {
    const r = verificarLocalmente({ corpo: "Recebi 12 comentários dos meus pacientes" }, comPedido);
    expect(r.aprovado).toBe(false);
    expect(r.motivos.join(" ")).toContain('corpo: diz "12 comentarios"');
  });

  it("sem o pedido a mesma fala reprova, e o pedido não liga a regra onde a tarefa não a ligou", () => {
    expect(verificarLocalmente({ corpo: "Recebi 10 comentários dos meus pacientes" }, { semCitacaoDeComentarios: true }).aprovado).toBe(false);
    expect(verificarLocalmente({ corpo: "Recebi 12 comentários dos meus pacientes" }, { pedidoDaPessoa: PEDIDO }).aprovado).toBe(true);
  });

  it("o pedido chega do parâmetro da tarefa até a conferência: só o número que ela não escreveu é apontado, e na segunda tentativa continua reprovando", async () => {
    const p = (extra: Partial<ParametrosGeracaoVerificada<{ corpo: string }>>) =>
      ({ tarefa: "roteiro", extrairCampos: (d: { corpo: string }) => ({ corpo: d.corpo }), ...extra }) as ParametrosGeracaoVerificada<{ corpo: string }>;
    // Reprova antes de qualquer chamada de IA (o banco desta suíte não tem a tabela de gerações), então só os caminhos reprovados cabem aqui.
    const corpo = { corpo: "Recebi 10 comentários dos meus pacientes e mais 12 comentários no YouTube" };
    for (const tentativa of [1, 2] as const) {
      const r = await conferirSaida(p({ ...comPedido }), corpo, tentativa);
      expect(r.aprovado).toBe(false);
      expect(r.motivos.join(" ")).toContain('diz "12 comentarios"');
      expect(r.motivos.join(" ")).not.toContain("10 comentarios");
    }
    const semPedido = await conferirSaida(p({ semCitacaoDeComentarios: true }), corpo, 1);
    expect(semPedido.motivos.join(" ")).toContain('diz "10 comentarios"');
  });
});

describe("a frase dela já usada", () => {
  it("reprova quando volta, mesmo com outra caixa e sem acento", () => {
    const r = verificarLocalmente({ fechamento: "Porque O DESERTO nao é lugar de morada." }, { frasesSemRepetir: [FRASE] });
    expect(r.aprovado).toBe(false);
    expect(r.motivos.join(" ")).toContain(`fechamento: repete a frase "${FRASE}"`);
  });

  it("sem a lista, ou no porQueAssim, passa", () => {
    expect(verificarLocalmente({ fechamento: FRASE }, { frasesSemRepetir: [] }).aprovado).toBe(true);
    expect(verificarLocalmente({ porQueAssim0: FRASE }, { frasesSemRepetir: [FRASE] }).aprovado).toBe(true);
  });
});

describe("as duas opções chegam do parâmetro da tarefa até a conferência da saída", () => {
  const parametros = (extra: Partial<ParametrosGeracaoVerificada<{ corpo: string }>>) =>
    ({ tarefa: "roteiro", extrairCampos: (d: { corpo: string }) => ({ corpo: d.corpo }), ...extra }) as ParametrosGeracaoVerificada<{ corpo: string }>;

  it("semCitacaoDeComentarios e frasesSemRepetir reprovam antes de qualquer chamada de IA", async () => {
    const a = await conferirSaida(parametros({ semCitacaoDeComentarios: true }), { corpo: REAL }, 1);
    expect(a.aprovado).toBe(false);
    const b = await conferirSaida(parametros({ frasesSemRepetir: [FRASE] }), { corpo: FRASE }, 1);
    expect(b.aprovado).toBe(false);
  });
});
