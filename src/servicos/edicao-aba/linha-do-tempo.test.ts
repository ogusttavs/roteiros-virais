/**
 * A parte pura da linha do tempo: a conta da duração, a conferência de uma linha que a pessoa mexeu e a tira de cortes que sai dela.
 * As operações de toque (cortar, aparar, mover) ficam em `operacoes-da-linha.ts`, com o teste delas.
 */
import { describe, expect, it } from "vitest";

import type { ClipeDaLinha, LinhaDoTempo } from "./contrato";
import { duracaoDaLinha, planoDaLinha, validarLinha } from "./linha-do-tempo";

function linha(): LinhaDoTempo {
  return {
    fontes: [
      { id: "v1", numero: 1, duracao: 48, temAudio: true, capaUrl: null },
      { id: "v2", numero: 2, duracao: 35, temAudio: true, capaUrl: null },
      { id: "v3", numero: 3, duracao: 51, temAudio: false, capaUrl: null },
    ],
    clipes: [
      { id: "c1", fonte: "v1", entrada: 2, saida: 8, inicio: 0, volume: 1, mudo: false, legenda: "Erro 1: escovar com força" },
      { id: "c2", fonte: "v2", entrada: 2, saida: 6, inicio: 6, volume: 1, mudo: false, legenda: "" },
      { id: "c3", fonte: "v3", entrada: 2, saida: 7, inicio: 10, volume: 1, mudo: false, legenda: "Troque a cada 3 meses" },
    ],
    estiloDaLegenda: { tamanho: 72, cor: "#FFFFFF", caixaAlta: false, posicao: { vertical: "base" } },
  };
}

function comClipes(clipes: ClipeDaLinha[]): LinhaDoTempo {
  return { ...linha(), clipes };
}

describe("duracaoDaLinha", () => {
  it("soma o que cada trecho dura (saída menos entrada)", () => {
    expect(duracaoDaLinha(linha())).toBe(15);
  });

  it("uma linha sem trechos dura zero", () => {
    expect(duracaoDaLinha(comClipes([]))).toBe(0);
  });
});

describe("validarLinha", () => {
  it("aceita uma linha que fecha", () => {
    expect(validarLinha(linha())).toBeNull();
  });

  it("recusa uma linha sem trechos", () => {
    expect(validarLinha(comClipes([]))).not.toBeNull();
  });

  it("recusa um trecho com menos de 1 segundo", () => {
    const l = linha();
    l.clipes[1] = { ...l.clipes[1]!, saida: 2.5 };
    l.clipes[2] = { ...l.clipes[2]!, inicio: 6.5 };
    expect(validarLinha(l)).toMatch(/1 segundo/);
  });

  it("aceita um trecho com exatamente 1 segundo", () => {
    const l = linha();
    l.clipes[1] = { ...l.clipes[1]!, saida: 3 };
    l.clipes[2] = { ...l.clipes[2]!, inicio: 7 };
    expect(validarLinha(l)).toBeNull();
  });

  it("recusa um trecho que passa do fim do vídeo de origem, ou que começa antes dele", () => {
    const passando = linha();
    passando.clipes[0] = { ...passando.clipes[0]!, saida: 49 };
    expect(validarLinha(passando)).not.toBeNull();

    const antes = linha();
    antes.clipes[0] = { ...antes.clipes[0]!, entrada: -1 };
    expect(validarLinha(antes)).not.toBeNull();
  });

  it("recusa um trecho que aponta para um vídeo que não existe", () => {
    const l = linha();
    l.clipes[1] = { ...l.clipes[1]!, fonte: "v9" };
    expect(validarLinha(l)).not.toBeNull();
  });

  it("recusa buraco ou sobreposição: cada trecho começa onde o anterior termina", () => {
    const buraco = linha();
    buraco.clipes[2] = { ...buraco.clipes[2]!, inicio: 11 };
    expect(validarLinha(buraco)).not.toBeNull();

    const sobrepondo = linha();
    sobrepondo.clipes[1] = { ...sobrepondo.clipes[1]!, inicio: 5 };
    expect(validarLinha(sobrepondo)).not.toBeNull();
  });

  it("tolera a diferença de 1 milésimo que vem de arredondar segundos", () => {
    const l = linha();
    l.clipes[1] = { ...l.clipes[1]!, inicio: 6.0004 };
    expect(validarLinha(l)).toBeNull();
  });

  it("recusa dois trechos com o mesmo id", () => {
    const l = linha();
    l.clipes[1] = { ...l.clipes[1]!, id: "c1" };
    expect(validarLinha(l)).not.toBeNull();
  });

  it("recusa volume fora de 0 a 4 e número que não é número", () => {
    const alto = linha();
    alto.clipes[0] = { ...alto.clipes[0]!, volume: 5 };
    expect(validarLinha(alto)).not.toBeNull();

    const negativo = linha();
    negativo.clipes[0] = { ...negativo.clipes[0]!, volume: -0.1 };
    expect(validarLinha(negativo)).not.toBeNull();

    const quebrado = linha();
    quebrado.clipes[0] = { ...quebrado.clipes[0]!, saida: Number.NaN };
    expect(validarLinha(quebrado)).not.toBeNull();
  });

  it("recusa legenda grande demais num trecho", () => {
    const l = linha();
    l.clipes[0] = { ...l.clipes[0]!, legenda: "a".repeat(500) };
    expect(validarLinha(l)).not.toBeNull();
  });

  it("recusa o estilo da legenda com cor que não é #RRGGBB, tamanho que não cabe ou posição que não existe", () => {
    const cor = linha();
    cor.estiloDaLegenda = { ...cor.estiloDaLegenda, cor: "branco" };
    expect(validarLinha(cor)).not.toBeNull();

    const tamanho = linha();
    tamanho.estiloDaLegenda = { ...tamanho.estiloDaLegenda, tamanho: 0 };
    expect(validarLinha(tamanho)).not.toBeNull();

    const posicao = linha();
    posicao.estiloDaLegenda = { ...posicao.estiloDaLegenda, posicao: { vertical: "canto" as never } };
    expect(validarLinha(posicao)).not.toBeNull();
  });

  it("recusa o que não é um objeto de linha (vem de fora, então a conferência não confia no formato)", () => {
    expect(validarLinha(null as never)).not.toBeNull();
    expect(validarLinha({} as never)).not.toBeNull();
    expect(validarLinha({ ...linha(), clipes: "x" } as never)).not.toBeNull();
  });
});

describe("planoDaLinha", () => {
  it("vira a tira de cortes: um trecho por clipe, com o número do vídeo de onde veio e quanto dura", () => {
    const plano = planoDaLinha(linha());

    expect(plano.trechos).toEqual([
      { video: 1, duracaoS: 6 },
      { video: 2, duracaoS: 4 },
      { video: 3, duracaoS: 5 },
    ]);
    expect(plano.videos).toEqual([
      { numero: 1, duracaoS: 48, capaUrl: null },
      { numero: 2, duracaoS: 35, capaUrl: null },
      { numero: 3, duracaoS: 51, capaUrl: null },
    ]);
  });
});
