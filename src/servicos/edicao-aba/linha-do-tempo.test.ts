/**
 * A parte pura da linha do tempo: a conta da duração, a conferência de uma linha que a pessoa mexeu e a tira de cortes que sai dela.
 * As operações de toque (cortar, aparar, mover) ficam em `operacoes-da-linha.ts`, com o teste delas.
 */
import { describe, expect, it } from "vitest";

import type { ClipeDaLinha, LinhaDoTempo } from "./contrato";
import { LIMITES_DA_ABA } from "./limites";
import { TOLERANCIA_DE_TEMPO_S, duracaoDaLinha, planoDaLinha, validarLinha } from "./linha-do-tempo";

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

/**
 * Toda recusa abaixo confere o MOTIVO que a conferência deu, não só que deu alguma: uma regra a menos seria coberta por outra, e o teste passaria do mesmo jeito (os defeitos plantados S28 e S32, em
 * 14/12/2026, tiravam a regra do fim e a da entrada negativa e nada ficava vermelho, porque mexer no primeiro trecho desencontra os seguintes e a recusa vinha por esse outro motivo). Por isso os casos
 * de "fim do vídeo" e "entrada negativa" mexem no ÚLTIMO trecho, o único que nada depois dele desencontra.
 */
describe("validarLinha", () => {
  it("aceita uma linha que fecha", () => {
    expect(validarLinha(linha())).toBeNull();
  });

  it("recusa uma linha sem trechos", () => {
    expect(validarLinha(comClipes([]))).toMatch(/nenhum trecho/);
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
    passando.clipes[2] = { ...passando.clipes[2]!, saida: 52 };
    expect(validarLinha(passando)).toMatch(/passa do fim do vídeo de origem/);

    const antes = linha();
    antes.clipes[2] = { ...antes.clipes[2]!, entrada: -1 };
    expect(validarLinha(antes)).toMatch(/começa antes do vídeo de origem/);
  });

  it("aceita um trecho que vai até o último segundo do vídeo de origem", () => {
    const l = linha();
    l.clipes[2] = { ...l.clipes[2]!, saida: 51 };
    expect(validarLinha(l)).toBeNull();
  });

  it("recusa um trecho que aponta para um vídeo que não existe", () => {
    const l = linha();
    l.clipes[1] = { ...l.clipes[1]!, fonte: "v9" };
    expect(validarLinha(l)).toMatch(/aponta para um vídeo que não existe/);
  });

  it("recusa buraco ou sobreposição: cada trecho começa onde o anterior termina", () => {
    const buraco = linha();
    buraco.clipes[2] = { ...buraco.clipes[2]!, inicio: 11 };
    expect(validarLinha(buraco)).toMatch(/não começa onde o anterior termina/);

    const sobrepondo = linha();
    sobrepondo.clipes[1] = { ...sobrepondo.clipes[1]!, inicio: 5 };
    expect(validarLinha(sobrepondo)).toMatch(/não começa onde o anterior termina/);
  });

  it("tolera a diferença de 1 milésimo que vem de arredondar segundos", () => {
    const l = linha();
    l.clipes[1] = { ...l.clipes[1]!, inicio: 6.0004 };
    expect(validarLinha(l)).toBeNull();
  });

  it("recusa dois trechos com o mesmo id", () => {
    const l = linha();
    l.clipes[1] = { ...l.clipes[1]!, id: "c1" };
    expect(validarLinha(l)).toMatch(/repete o id c1/);
  });

  it("recusa volume fora de 0 a 4 e número que não é número", () => {
    const alto = linha();
    alto.clipes[0] = { ...alto.clipes[0]!, volume: 5 };
    expect(validarLinha(alto)).toMatch(/volume fora de 0 a 4/);

    const negativo = linha();
    negativo.clipes[0] = { ...negativo.clipes[0]!, volume: -0.1 };
    expect(validarLinha(negativo)).toMatch(/volume fora de 0 a 4/);

    const quebrado = linha();
    quebrado.clipes[0] = { ...quebrado.clipes[0]!, saida: Number.NaN };
    expect(validarLinha(quebrado)).toMatch(/número que não é número/);
  });

  it("recusa legenda grande demais num trecho", () => {
    const l = linha();
    l.clipes[0] = { ...l.clipes[0]!, legenda: "a".repeat(500) };
    expect(validarLinha(l)).toMatch(/a legenda do trecho 1 passa de/);
  });

  it("recusa o estilo da legenda com cor que não é #RRGGBB, tamanho que não cabe ou posição que não existe", () => {
    const cor = linha();
    cor.estiloDaLegenda = { ...cor.estiloDaLegenda, cor: "branco" };
    expect(validarLinha(cor)).toMatch(/cor da legenda/);

    const tamanho = linha();
    tamanho.estiloDaLegenda = { ...tamanho.estiloDaLegenda, tamanho: 0 };
    expect(validarLinha(tamanho)).toMatch(/tamanho da legenda/);

    const posicao = linha();
    posicao.estiloDaLegenda = { ...posicao.estiloDaLegenda, posicao: { vertical: "canto" as never } };
    expect(validarLinha(posicao)).toMatch(/posição da legenda/);
  });

  it("recusa o que não é um objeto de linha (vem de fora, então a conferência não confia no formato)", () => {
    expect(validarLinha(null as never)).toMatch(/não é um objeto/);
    expect(validarLinha({} as never)).toMatch(/faltam os vídeos de origem ou os trechos/);
    expect(validarLinha({ ...linha(), clipes: "x" } as never)).toMatch(/faltam os vídeos de origem ou os trechos/);
  });
});

/**
 * O teto da duração do vídeo final. Nenhum trecho passa dos 180 segundos (o limite de entrada), mas 200 trechos iguais somariam horas, e o render é um só para todas as marcas (achado de segurança de
 * 14/12/2026). Cada caso monta a linha para que NENHUMA outra regra recuse antes: ids próprios, um trecho atrás do outro, tudo dentro do vídeo de origem e, no caso dos 200, o número de trechos no limite e não
 * acima dele (com 201, a regra do número de trechos recusaria primeiro e o teto ficaria sem teste, o mesmo buraco que os defeitos S28 e S32 mostraram).
 */
describe("validarLinha: o teto de duração do vídeo final", () => {
  const TETO = LIMITES_DA_ABA.duracaoTotalMaxS;
  const RAZAO = new RegExp(`dura mais de ${TETO} segundos`);

  /** Uma linha de trechos de um mesmo vídeo de origem, um atrás do outro, com as durações dadas. */
  function deDuracoes(duracoes: number[]): LinhaDoTempo {
    let inicio = 0;
    const clipes: ClipeDaLinha[] = duracoes.map((duracao, i) => {
      const clipe: ClipeDaLinha = { id: `c${i + 1}`, fonte: "v1", entrada: 0, saida: duracao, inicio, volume: 1, mudo: false, legenda: "" };
      inicio += duracao;
      return clipe;
    });
    return { ...linha(), fontes: [{ id: "v1", numero: 1, duracao: Math.max(...duracoes), temAudio: true, capaUrl: null }], clipes };
  }

  it("recusa 200 trechos iguais, cada um com o vídeo de origem inteiro (horas de vídeo final)", () => {
    const l = deDuracoes(Array.from({ length: LIMITES_DA_ABA.trechosMax }, () => 60));
    expect(l.clipes).toHaveLength(LIMITES_DA_ABA.trechosMax);
    // Cada trecho cabe sozinho, e três deles somam justo o teto: é a soma dos 200 que passa.
    expect(validarLinha({ ...l, clipes: l.clipes.slice(0, 1) })).toBeNull();
    expect(validarLinha({ ...l, clipes: l.clipes.slice(0, 3) })).toBeNull();
    expect(validarLinha(l)).toMatch(RAZAO);
  });

  it("recusa quando cada trecho cabe e o conjunto não (quatro trechos de 50 segundos)", () => {
    expect(validarLinha(deDuracoes([50, 50, 50, 50]))).toMatch(RAZAO);
  });

  it("aceita uma linha que dura exatamente o teto", () => {
    const l = deDuracoes([90, 90]);
    expect(duracaoDaLinha(l)).toBe(TETO);
    expect(validarLinha(l)).toBeNull();
  });

  it("tolera o milésimo que vem de arredondar segundos, mas recusa meio segundo a mais", () => {
    expect(validarLinha(deDuracoes([90, 90 + TOLERANCIA_DE_TEMPO_S / 2]))).toBeNull();
    expect(validarLinha(deDuracoes([90, 90.5]))).toMatch(RAZAO);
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
