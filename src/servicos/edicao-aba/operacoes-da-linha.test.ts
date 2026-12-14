/**
 * As operações da linha do tempo (cortar, apagar, aparar, mover, legenda, estilo, som, desfazer e refazer): cada uma devolve uma linha NOVA (a de entrada nunca muda) ou `null` quando não pode, e
 * toda linha que sai delas fecha na conferência do servidor (`validarLinha`). Os testes usam a mesma linha de quatro trechos, de três vídeos, o terceiro gravado sem som.
 */
import { describe, expect, it } from "vitest";

import type { ClipeDaLinha, FonteDaLinha, LinhaDoTempo } from "./contrato";
import { duracaoDaLinha, iniciosDosTrechos, validarLinha } from "./linha-do-tempo";
import {
  HISTORICO_VAZIO,
  PASSOS_DO_HISTORICO,
  aparar,
  apagar,
  cortar,
  desfazer,
  guardar,
  ligarSom,
  motivoDeAparar,
  motivoDeApagar,
  motivoDeMover,
  motivoDoCorte,
  mover,
  mudarCaixaAlta,
  mudarCor,
  mudarLegenda,
  mudarPosicao,
  mudarTamanho,
  mudarVolume,
  nivelDoTamanho,
  refazer,
  relogio,
  relogioFino,
  somDisponivel,
  tirarLegenda,
  trechoNoTempo,
} from "./operacoes-da-linha";

function fonte(id: string, numero: number, duracao: number, temAudio = true): FonteDaLinha {
  return { id, numero, duracao, temAudio, capaUrl: null };
}

function clipe(id: string, fonteId: string, entrada: number, saida: number, inicio: number, legenda = ""): ClipeDaLinha {
  return { id, fonte: fonteId, entrada, saida, inicio, volume: 1, mudo: false, legenda };
}

/** 24 s: c1 (6 s, vídeo 1), c2 (4 s, vídeo 2), c3 (9 s, vídeo 1), c4 (5 s, vídeo 3, sem som). */
function linhaDeTeste(): LinhaDoTempo {
  return {
    fontes: [fonte("f1", 1, 48), fonte("f2", 2, 35), fonte("f3", 3, 51, false)],
    clipes: [clipe("c1", "f1", 2, 8, 0, "Primeiro"), clipe("c2", "f2", 10, 14, 6, "Segundo"), clipe("c3", "f1", 20, 29, 10, "Terceiro"), clipe("c4", "f3", 0, 5, 19)],
    estiloDaLegenda: { tamanho: 72, cor: "#FFFFFF", caixaAlta: false, posicao: { vertical: "base" } },
  };
}

function congelar<T>(valor: T): T {
  if (valor && typeof valor === "object") {
    Object.freeze(valor);
    for (const v of Object.values(valor)) congelar(v);
  }
  return valor;
}

function comoNumero<T>(valor: T | null): T {
  if (valor === null) throw new Error("a operação devolveu null, mas devia funcionar");
  return valor;
}

describe("a linha de teste", () => {
  it("fecha na conferência e dura 24 segundos", () => {
    expect(validarLinha(linhaDeTeste())).toBeNull();
    expect(duracaoDaLinha(linhaDeTeste())).toBe(24);
  });
});

describe("cortar", () => {
  it("divide o trecho onde está a linha vertical: o primeiro fica com a legenda, o segundo nasce sem legenda e com o mesmo som", () => {
    const linha = congelar(linhaDeTeste());
    const nova = comoNumero(cortar(linha, 2, 14));

    expect(nova.clipes.map((c) => [c.entrada, c.saida])).toEqual([[2, 8], [10, 14], [20, 24], [24, 29], [0, 5]]);
    expect(nova.clipes.map((c) => c.inicio)).toEqual([0, 6, 10, 14, 19]);
    expect(nova.clipes[2].legenda).toBe("Terceiro");
    expect(nova.clipes[3].legenda).toBe("");
    expect(nova.clipes[3].fonte).toBe("f1");
    expect(nova.clipes[3].volume).toBe(1);
    expect(duracaoDaLinha(nova)).toBe(24);
    expect(validarLinha(nova)).toBeNull();
  });

  it("o trecho novo ganha um id que ninguém usa", () => {
    const nova = comoNumero(cortar(linhaDeTeste(), 2, 14));
    const ids = nova.clipes.map((c) => c.id);

    expect(new Set(ids).size).toBe(ids.length);
  });

  it("o ponto do corte anda de meio em meio segundo, contado do começo do trecho", () => {
    const nova = comoNumero(cortar(linhaDeTeste(), 2, 14.3));

    // 14,3 menos 10 é 4,3, e o mais perto é 4,5.
    expect(nova.clipes[2].saida).toBe(24.5);
    expect(nova.clipes[3].entrada).toBe(24.5);
  });

  it("recusa cortar a menos de 1 segundo de cada ponta, e diz de que ponta", () => {
    const linha = linhaDeTeste();

    expect(motivoDoCorte(linha, 2, 10.5)).toBe("perto-do-comeco");
    expect(motivoDoCorte(linha, 2, 18.5)).toBe("perto-do-fim");
    expect(cortar(linha, 2, 10.5)).toBeNull();
    expect(cortar(linha, 2, 18.5)).toBeNull();
  });

  it("a 1 segundo exato da ponta ainda corta", () => {
    const linha = linhaDeTeste();

    expect(motivoDoCorte(linha, 2, 11)).toBeNull();
    expect(motivoDoCorte(linha, 2, 18)).toBeNull();
    expect(comoNumero(cortar(linha, 2, 11)).clipes[2].saida).toBe(21);
  });

  it("um trecho de 2 segundos só corta no meio", () => {
    const linha: LinhaDoTempo = { ...linhaDeTeste(), clipes: [clipe("c1", "f1", 0, 2, 0)] };

    expect(motivoDoCorte(linha, 0, 0.5)).toBe("perto-do-comeco");
    expect(motivoDoCorte(linha, 0, 1.5)).toBe("perto-do-fim");
    expect(comoNumero(cortar(linha, 0, 1)).clipes.map((c) => c.saida - c.entrada)).toEqual([1, 1]);
  });

  it("recusa um trecho que não existe", () => {
    expect(motivoDoCorte(linhaDeTeste(), 9, 5)).toBe("sem-trecho");
    expect(motivoDoCorte(linhaDeTeste(), -1, 5)).toBe("sem-trecho");
    expect(cortar(linhaDeTeste(), 9, 5)).toBeNull();
  });
});

describe("apagar", () => {
  it("tira o trecho e fecha o buraco: os de depois sobem", () => {
    const linha = congelar(linhaDeTeste());
    const nova = comoNumero(apagar(linha, 1));

    expect(nova.clipes.map((c) => c.id)).toEqual(["c1", "c3", "c4"]);
    expect(nova.clipes.map((c) => c.inicio)).toEqual([0, 6, 15]);
    expect(duracaoDaLinha(nova)).toBe(20);
    expect(validarLinha(nova)).toBeNull();
  });

  it("o vídeo precisa de pelo menos um trecho", () => {
    const um: LinhaDoTempo = { ...linhaDeTeste(), clipes: [clipe("c1", "f1", 0, 5, 0)] };

    expect(motivoDeApagar(um, 0)).toBe("unico");
    expect(apagar(um, 0)).toBeNull();
    expect(motivoDeApagar(linhaDeTeste(), 7)).toBe("sem-trecho");
    expect(motivoDeApagar(linhaDeTeste(), 0)).toBeNull();
  });
});

describe("aparar", () => {
  it("tirar meio segundo do começo anda a entrada, e do fim anda a saída", () => {
    const linha = congelar(linhaDeTeste());
    const semComeco = comoNumero(aparar(linha, 0, "comeco", true));
    const semFim = comoNumero(aparar(linha, 0, "fim", true));

    expect([semComeco.clipes[0].entrada, semComeco.clipes[0].saida]).toEqual([2.5, 8]);
    expect([semFim.clipes[0].entrada, semFim.clipes[0].saida]).toEqual([2, 7.5]);
    expect(semComeco.clipes.map((c) => c.inicio)).toEqual([0, 5.5, 9.5, 18.5]);
    expect(validarLinha(semComeco)).toBeNull();
    expect(validarLinha(semFim)).toBeNull();
  });

  it("pôr de volta anda para o outro lado, enquanto houver vídeo ali", () => {
    const linha = linhaDeTeste();
    const comMais = comoNumero(aparar(linha, 0, "comeco", false));
    const comMaisNoFim = comoNumero(aparar(linha, 0, "fim", false));

    expect(comMais.clipes[0].entrada).toBe(1.5);
    expect(comMaisNoFim.clipes[0].saida).toBe(8.5);
  });

  it("não deixa o trecho com menos de 1 segundo", () => {
    const linha: LinhaDoTempo = { ...linhaDeTeste(), clipes: [clipe("c1", "f1", 2, 3, 0), clipe("c2", "f1", 10, 11.5, 1)] };

    expect(motivoDeAparar(linha, 0, "comeco", true)).toBe("curto");
    expect(aparar(linha, 0, "fim", true)).toBeNull();
    // 1,5 s perde meio segundo e fica com 1 s: pode.
    expect(comoNumero(aparar(linha, 1, "fim", true)).clipes[1].saida).toBe(11);
  });

  it("não põe de volta o que o vídeo de origem não tem", () => {
    const linha = linhaDeTeste();

    // c4 começa no segundo 0 do vídeo 3: não há nada antes.
    expect(motivoDeAparar(linha, 3, "comeco", false)).toBe("sem-mais-video");
    expect(aparar(linha, 3, "comeco", false)).toBeNull();

    const noFimDaFonte: LinhaDoTempo = { ...linhaDeTeste(), clipes: [clipe("c1", "f2", 30, 35, 0)] };
    expect(motivoDeAparar(noFimDaFonte, 0, "fim", false)).toBe("sem-mais-video");
  });

  it("um trecho que não existe recusa", () => {
    expect(motivoDeAparar(linhaDeTeste(), 8, "fim", true)).toBe("sem-trecho");
    expect(aparar(linhaDeTeste(), 8, "fim", true)).toBeNull();
  });
});

describe("mover", () => {
  it("troca o trecho de lugar com o vizinho e a legenda vai junto", () => {
    const linha = congelar(linhaDeTeste());
    const nova = comoNumero(mover(linha, 1, 1));

    expect(nova.clipes.map((c) => c.id)).toEqual(["c1", "c3", "c2", "c4"]);
    expect(nova.clipes.map((c) => c.inicio)).toEqual([0, 6, 15, 19]);
    expect(nova.clipes[1].legenda).toBe("Terceiro");
    expect(validarLinha(nova)).toBeNull();
  });

  it("o primeiro não vai mais para o começo e o último não vai mais para o fim", () => {
    const linha = linhaDeTeste();

    expect(motivoDeMover(linha, 0, -1)).toBe("primeiro");
    expect(motivoDeMover(linha, 3, 1)).toBe("ultimo");
    expect(mover(linha, 0, -1)).toBeNull();
    expect(mover(linha, 3, 1)).toBeNull();
    expect(motivoDeMover(linha, 5, 1)).toBe("sem-trecho");
    expect(motivoDeMover(linha, 1, -1)).toBeNull();
  });
});

describe("a legenda de um trecho", () => {
  it("muda o texto, sem espaço sobrando, só no trecho escolhido", () => {
    const linha = congelar(linhaDeTeste());
    const nova = comoNumero(mudarLegenda(linha, 1, "  Um texto novo  "));

    expect(nova.clipes.map((c) => c.legenda)).toEqual(["Primeiro", "Um texto novo", "Terceiro", ""]);
  });

  it("não faz nada quando o texto é o mesmo, e recusa o que passa de 90 letras", () => {
    const linha = linhaDeTeste();

    expect(mudarLegenda(linha, 1, "Segundo")).toBeNull();
    expect(mudarLegenda(linha, 1, " Segundo ")).toBeNull();
    expect(mudarLegenda(linha, 1, "a".repeat(91))).toBeNull();
    expect(mudarLegenda(linha, 1, "a".repeat(90))).not.toBeNull();
    expect(mudarLegenda(linha, 9, "texto")).toBeNull();
  });

  it("tirar a legenda esvazia o trecho, e não há o que tirar de um trecho sem legenda", () => {
    const linha = linhaDeTeste();

    expect(comoNumero(tirarLegenda(linha, 0)).clipes[0].legenda).toBe("");
    expect(tirarLegenda(linha, 3)).toBeNull();
  });
});

describe("o estilo da legenda inteira", () => {
  it("o tamanho anda pelos três níveis e não passa das pontas", () => {
    const media = linhaDeTeste();
    const grande = comoNumero(mudarTamanho(media, 1));
    const pequena = comoNumero(mudarTamanho(media, -1));

    expect(nivelDoTamanho(media.estiloDaLegenda.tamanho)).toBe("m");
    expect(nivelDoTamanho(grande.estiloDaLegenda.tamanho)).toBe("g");
    expect(nivelDoTamanho(pequena.estiloDaLegenda.tamanho)).toBe("p");
    expect(mudarTamanho(grande, 1)).toBeNull();
    expect(mudarTamanho(pequena, -1)).toBeNull();
    expect(validarLinha(grande)).toBeNull();
  });

  it("um tamanho que veio de fora cai no nível mais perto", () => {
    expect(nivelDoTamanho(40)).toBe("p");
    expect(nivelDoTamanho(60)).toBe("p");
    expect(nivelDoTamanho(70)).toBe("m");
    expect(nivelDoTamanho(90)).toBe("g");
    expect(nivelDoTamanho(300)).toBe("g");
  });

  it("cor, posição e letras maiúsculas mudam, e devolvem null quando já são aquilo", () => {
    const linha = congelar(linhaDeTeste());

    expect(comoNumero(mudarCor(linha, "#D4FF3A")).estiloDaLegenda.cor).toBe("#D4FF3A");
    expect(mudarCor(linha, "#ffffff")).toBeNull();
    expect(comoNumero(mudarPosicao(linha, "topo")).estiloDaLegenda.posicao.vertical).toBe("topo");
    expect(mudarPosicao(linha, "base")).toBeNull();
    expect(comoNumero(mudarCaixaAlta(linha, true)).estiloDaLegenda.caixaAlta).toBe(true);
    expect(mudarCaixaAlta(linha, false)).toBeNull();
  });
});

describe("o som de um trecho", () => {
  it("um trecho de um vídeo gravado sem som não tem som para mexer", () => {
    const linha = linhaDeTeste();

    expect(somDisponivel(linha, 0)).toBe(true);
    expect(somDisponivel(linha, 3)).toBe(false);
    expect(ligarSom(linha, 3, false)).toBeNull();
    expect(mudarVolume(linha, 3, 0.5)).toBeNull();
  });

  it("desligar põe o trecho no mudo, e ligar tira", () => {
    const linha = congelar(linhaDeTeste());
    const mudo = comoNumero(ligarSom(linha, 0, false));

    expect(mudo.clipes[0].mudo).toBe(true);
    expect(ligarSom(mudo, 0, false)).toBeNull();
    expect(comoNumero(ligarSom(mudo, 0, true)).clipes[0].mudo).toBe(false);
  });

  it("o volume vai de 0 a 1 neste desenho e não muda se já for aquele", () => {
    const linha = congelar(linhaDeTeste());

    const metade = comoNumero(mudarVolume(linha, 0, 0.5));

    expect(metade.clipes[0].volume).toBe(0.5);
    expect(mudarVolume(linha, 0, 1)).toBeNull();
    // Acima de 1 volta para 1 (o desenho vai de 0 a 100 por cento), abaixo de 0 volta para 0.
    expect(comoNumero(mudarVolume(metade, 0, 5)).clipes[0].volume).toBe(1);
    expect(mudarVolume(linha, 0, 5)).toBeNull();
    expect(comoNumero(mudarVolume(linha, 0, -2)).clipes[0].volume).toBe(0);
    expect(mudarVolume(linha, 0, Number.NaN)).toBeNull();
  });
});

describe("desfazer e refazer", () => {
  it("desfazer volta a linha de antes, e refazer anda para frente de novo", () => {
    const a = linhaDeTeste();
    const b = comoNumero(apagar(a, 0));
    const historico = guardar(HISTORICO_VAZIO, a);

    const volta = comoNumero(desfazer(historico, b));
    expect(volta.linha).toEqual(a);

    const adiante = comoNumero(refazer(volta.historico, volta.linha));
    expect(adiante.linha).toEqual(b);
    expect(refazer(adiante.historico, adiante.linha)).toBeNull();
  });

  it("sem nada para desfazer ou refazer, devolve null", () => {
    expect(desfazer(HISTORICO_VAZIO, linhaDeTeste())).toBeNull();
    expect(refazer(HISTORICO_VAZIO, linhaDeTeste())).toBeNull();
  });

  it("uma mudança nova depois de desfazer apaga o que dava para refazer", () => {
    const a = linhaDeTeste();
    const b = comoNumero(apagar(a, 0));
    const voltou = comoNumero(desfazer(guardar(HISTORICO_VAZIO, a), b));
    const novo = guardar(voltou.historico, voltou.linha);

    expect(novo.futuro).toEqual([]);
    expect(novo.passado).toHaveLength(1);
  });

  it("guarda no máximo 100 passos: o mais velho sai", () => {
    let historico = HISTORICO_VAZIO;
    for (let i = 0; i < PASSOS_DO_HISTORICO + 25; i++) {
      historico = guardar(historico, { ...linhaDeTeste(), estiloDaLegenda: { ...linhaDeTeste().estiloDaLegenda, tamanho: 10 + i } });
    }

    expect(historico.passado).toHaveLength(PASSOS_DO_HISTORICO);
    expect(historico.passado[0].estiloDaLegenda.tamanho).toBe(10 + 25);
  });

  it("o histórico de entrada nunca muda", () => {
    const historico = congelar(guardar(HISTORICO_VAZIO, linhaDeTeste()));

    expect(() => desfazer(historico, linhaDeTeste())).not.toThrow();
    expect(() => guardar(historico, linhaDeTeste())).not.toThrow();
  });
});

describe("em que trecho está o tempo", () => {
  it("devolve o trecho que cobre o tempo; no fim exato do vídeo, o último", () => {
    const linha = linhaDeTeste();

    expect(trechoNoTempo(linha, 0)).toBe(0);
    expect(trechoNoTempo(linha, 5.9)).toBe(0);
    expect(trechoNoTempo(linha, 6)).toBe(1);
    expect(trechoNoTempo(linha, 23.9)).toBe(3);
    expect(trechoNoTempo(linha, 24)).toBe(3);
    expect(trechoNoTempo(linha, 999)).toBe(3);
    expect(trechoNoTempo(linha, -4)).toBe(0);
  });
});

describe("o relógio", () => {
  it("escreve minutos e segundos como a tela mostra", () => {
    expect(relogio(0)).toBe("0:00");
    expect(relogio(5)).toBe("0:05");
    expect(relogio(65)).toBe("1:05");
    expect(relogio(59.9)).toBe("0:59");
    expect(relogio(-3)).toBe("0:00");
    expect(relogio(Number.NaN)).toBe("0:00");
  });

  it("o relógio fino mostra o meio segundo com vírgula", () => {
    expect(relogioFino(14)).toBe("0:14");
    expect(relogioFino(14.5)).toBe("0:14,5");
    expect(relogioFino(14.7)).toBe("0:14");
  });
});

describe("a linha nunca sai torta, qualquer que seja a ordem das operações", () => {
  it("300 operações sorteadas, todas fechando na conferência do servidor", () => {
    // Um sorteio que se repete: o mesmo semente dá a mesma sequência, então uma falha se reproduz.
    let semente = 20261214;
    const sorteio = () => {
      semente = (semente * 1664525 + 1013904223) % 4294967296;
      return semente / 4294967296;
    };
    let linha = linhaDeTeste();
    let aceitas = 0;

    for (let i = 0; i < 300; i++) {
      const n = linha.clipes.length;
      const indice = Math.floor(sorteio() * n);
      const tempo = sorteio() * (duracaoDaLinha(linha) + 2);
      const escolha = Math.floor(sorteio() * 12);
      const candidata = [
        () => cortar(linha, indice, tempo),
        () => apagar(linha, indice),
        () => aparar(linha, indice, "comeco", sorteio() < 0.5),
        () => aparar(linha, indice, "fim", sorteio() < 0.5),
        () => mover(linha, indice, sorteio() < 0.5 ? -1 : 1),
        () => mudarLegenda(linha, indice, sorteio() < 0.3 ? "" : `texto ${i}`),
        () => tirarLegenda(linha, indice),
        () => mudarTamanho(linha, sorteio() < 0.5 ? -1 : 1),
        () => mudarPosicao(linha, (["topo", "meio", "base"] as const)[Math.floor(sorteio() * 3)]),
        () => ligarSom(linha, indice, sorteio() < 0.5),
        () => mudarVolume(linha, indice, sorteio()),
        () => mudarCaixaAlta(linha, sorteio() < 0.5),
      ][escolha]();
      if (candidata === null) continue;
      aceitas++;
      expect(validarLinha(candidata), `operação ${i} (tipo ${escolha})`).toBeNull();
      expect(iniciosDosTrechos(candidata.clipes).every((inicio, k) => Math.abs(inicio - candidata.clipes[k].inicio) < 1e-9), `contiguidade na operação ${i}`).toBe(true);
      linha = candidata;
    }

    expect(aceitas).toBeGreaterThan(100);
  });
});
