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
