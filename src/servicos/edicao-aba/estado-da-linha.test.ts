/**
 * O estado da tela da linha do tempo: qual trecho está escolhido, onde está a linha vertical, o painel aberto, o rascunho da legenda e o histórico de desfazer. Tudo puro: `reduzir(estado, ação)` devolve o
 * estado novo, ou o MESMO objeto quando a ação não muda nada (assim a tela nem desenha de novo). As mudanças da linha em si vêm de `operacoes-da-linha.ts`, que tem os próprios testes; aqui se prova o que
 * a TELA faz em volta delas: a escolha do trecho, a linha vertical, o rascunho, o volume em um passo só e o desfazer.
 * Mesma linha de teste das operações: 24 s, quatro trechos, o quarto gravado sem som.
 */
import { describe, expect, it } from "vitest";

import type { ClipeDaLinha, FonteDaLinha, LinhaDoTempo } from "./contrato";
import { reduzir, estadoInicial, jaMexeu, trechoDaAgulha, type AcaoDaLinha, type EstadoDaLinha } from "./estado-da-linha";
import { duracaoDaLinha, iniciosDosTrechos, validarLinha } from "./linha-do-tempo";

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

function rodar(estado: EstadoDaLinha, ...acoes: AcaoDaLinha[]): EstadoDaLinha {
  return acoes.reduce(reduzir, estado);
}

function inicio(): EstadoDaLinha {
  return estadoInicial(linhaDeTeste());
}

/** Vai para o trecho `i`, com a linha vertical dentro dele. */
function noTrecho(i: number, estado: EstadoDaLinha = inicio()): EstadoDaLinha {
  return rodar(estado, { tipo: "escolher", indice: i });
}

describe("o estado de partida", () => {
  it("começa no primeiro trecho, com a linha vertical no zero, sem nada mexido", () => {
    const e = inicio();
    expect(e.escolhido).toBe(0);
    expect(e.agulha).toBe(0);
    expect(e.painel).toBe("base");
    expect(e.tocando).toBe(false);
    expect(e.textoDoTrecho).toBeNull();
    expect(e.aviso).toBeNull();
    expect(jaMexeu(e)).toBe(false);
  });
});

describe("escolher o trecho", () => {
  it("leva a linha vertical para o meio do trecho escolhido quando ela estava fora dele", () => {
    const e = noTrecho(2);
    expect(e.escolhido).toBe(2);
    expect(e.agulha).toBe(14.5); // c3 vai de 10 a 19
  });

  it("deixa a linha vertical onde está quando ela já está dentro do trecho", () => {
    const e = rodar(inicio(), { tipo: "agulha", segundos: 12 }, { tipo: "escolher", indice: 2 });
    expect(e.agulha).toBe(12);
  });

  it("o fim de um trecho é o começo do seguinte: a linha vertical que está no fim não conta como dentro", () => {
    const e = rodar(inicio(), { tipo: "agulha", segundos: 6 }, { tipo: "escolher", indice: 0 });
    expect(e.agulha).toBe(3);
  });

  it("uma escolha que não existe não muda nada", () => {
    const e = inicio();
    expect(reduzir(e, { tipo: "escolher", indice: 9 })).toBe(e);
    expect(reduzir(e, { tipo: "escolher", indice: -1 })).toBe(e);
    expect(reduzir(e, { tipo: "escolher", indice: 1.5 })).toBe(e);
  });

  it("trocar de trecho joga fora o texto da legenda que a pessoa começou a digitar", () => {
    const e = rodar(inicio(), { tipo: "painel", painel: "legenda" }, { tipo: "digitar", texto: "outro" }, { tipo: "escolher", indice: 1 });
    expect(e.textoDoTrecho).toBeNull();
    expect(e.painel).toBe("legenda");
  });

  it("trocar de trecho não é uma mudança: não entra no desfazer", () => {
    expect(jaMexeu(noTrecho(3))).toBe(false);
  });

  it("o botão trecho seguinte e o trecho anterior andam um a um e param nas pontas", () => {
    const e = inicio();
    expect(rodar(e, { tipo: "vizinho", direcao: -1 })).toBe(e);
    const dois = rodar(e, { tipo: "vizinho", direcao: 1 }, { tipo: "vizinho", direcao: 1 });
    expect(dois.escolhido).toBe(2);
    const fim = rodar(dois, { tipo: "vizinho", direcao: 1 }, { tipo: "vizinho", direcao: 1 });
    expect(fim.escolhido).toBe(3);
    expect(reduzir(fim, { tipo: "vizinho", direcao: 1 })).toBe(fim);
  });
});

describe("a linha vertical e a reprodução", () => {
  it("anda para onde a pessoa leva, sem passar das pontas, e não troca o trecho escolhido", () => {
    const e = inicio();
    expect(reduzir(e, { tipo: "agulha", segundos: 15 }).agulha).toBe(15);
    expect(reduzir(e, { tipo: "agulha", segundos: 15 }).escolhido).toBe(0);
    expect(reduzir(e, { tipo: "agulha", segundos: 99 }).agulha).toBe(24);
    expect(reduzir(noTrecho(2), { tipo: "agulha", segundos: -4 }).agulha).toBe(0);
    expect(reduzir(e, { tipo: "agulha", segundos: Number.NaN })).toBe(e);
  });

  it("tocar liga a reprodução, pausar desliga", () => {
    const tocando = rodar(inicio(), { tipo: "tocar" });
    expect(tocando.tocando).toBe(true);
    expect(rodar(tocando, { tipo: "pausar" }).tocando).toBe(false);
  });

  it("tocar quando a linha vertical já está no fim recomeça do zero", () => {
    const e = rodar(inicio(), { tipo: "agulha", segundos: 24 }, { tipo: "tocar" });
    expect(e.tocando).toBe(true);
    expect(e.agulha).toBe(0);
  });

  it("a cada tique a linha vertical avança, e ao chegar no fim a reprodução para sozinha", () => {
    const e = rodar(inicio(), { tipo: "tocar" }, { tipo: "tique", passo: 0.25 });
    expect(e.agulha).toBe(0.25);
    expect(e.tocando).toBe(true);
    const fim = rodar(e, { tipo: "agulha", segundos: 23.9 }, { tipo: "tique", passo: 0.25 });
    expect(fim.agulha).toBe(24);
    expect(fim.tocando).toBe(false);
  });

  it("um tique com a reprodução parada não faz nada", () => {
    const e = inicio();
    expect(reduzir(e, { tipo: "tique", passo: 0.25 })).toBe(e);
  });

  it("o trecho que a prévia mostra é o que está sob a linha vertical, não o escolhido", () => {
    const e = rodar(inicio(), { tipo: "agulha", segundos: 12 });
    expect(e.escolhido).toBe(0);
    expect(trechoDaAgulha(e)).toBe(2);
    expect(trechoDaAgulha(rodar(inicio(), { tipo: "agulha", segundos: 24 }))).toBe(3);
  });
});

describe("cortar", () => {
  it("divide o trecho onde está a linha vertical, na primeira metade fica a legenda, e vai para o desfazer", () => {
    const e = rodar(inicio(), { tipo: "agulha", segundos: 2.5 }, { tipo: "cortar" });
    expect(e.linha.clipes).toHaveLength(5);
    expect(e.linha.clipes[0].legenda).toBe("Primeiro");
    expect(e.linha.clipes[1].legenda).toBe("");
    expect(e.escolhido).toBe(0);
    expect(e.aviso).toBe("cortado");
    expect(jaMexeu(e)).toBe(true);
    expect(duracaoDaLinha(e.linha)).toBe(24);
    expect(validarLinha(e.linha)).toBeNull();
  });

  it("com a linha vertical perto da ponta do trecho não corta, não mexe no desfazer e não avisa", () => {
    const e = inicio(); // linha vertical no zero: colada no começo
    expect(reduzir(e, { tipo: "cortar" })).toBe(e);
    const perto = rodar(e, { tipo: "agulha", segundos: 5.5 });
    expect(reduzir(perto, { tipo: "cortar" })).toBe(perto);
  });

  it("com a linha vertical fora do trecho escolhido não corta", () => {
    const e = rodar(inicio(), { tipo: "agulha", segundos: 15 }); // escolhido continua o trecho 1
    expect(reduzir(e, { tipo: "cortar" })).toBe(e);
  });
});

describe("apagar", () => {
  it("tira o trecho escolhido, escolhe o que ficou no lugar dele e leva a linha vertical para o meio dele", () => {
    const e = rodar(noTrecho(1), { tipo: "apagar" });
    expect(e.linha.clipes.map((c) => c.id)).toEqual(["c1", "c3", "c4"]);
    expect(e.escolhido).toBe(1);
    expect(e.agulha).toBe(6 + 4.5); // c3 agora vai de 6 a 15
    expect(e.aviso).toBe("apagado");
    expect(jaMexeu(e)).toBe(true);
  });

  it("apagar o último escolhe o novo último", () => {
    const e = rodar(noTrecho(3), { tipo: "apagar" });
    expect(e.linha.clipes).toHaveLength(3);
    expect(e.escolhido).toBe(2);
  });

  it("o único trecho que sobra não se apaga", () => {
    let e = inicio();
    for (let i = 0; i < 3; i++) e = rodar(e, { tipo: "apagar" });
    expect(e.linha.clipes).toHaveLength(1);
    expect(reduzir(e, { tipo: "apagar" })).toBe(e);
  });
});

describe("aparar", () => {
  it("tirar meio segundo do fim encurta o trecho, mantém a linha vertical dentro dele e vai para o desfazer", () => {
    const e = rodar(inicio(), { tipo: "agulha", segundos: 5.9 }, { tipo: "aparar", lado: "fim", tirar: true });
    expect(e.linha.clipes[0].saida).toBe(7.5);
    expect(e.agulha).toBe(2.75); // 5,9 passou do novo fim (5,5): vai para o meio do trecho de 5,5 s
    expect(jaMexeu(e)).toBe(true);
  });

  it("pôr de volta devolve o meio segundo, e no começo mexe na entrada", () => {
    const menos = rodar(inicio(), { tipo: "aparar", lado: "comeco", tirar: true });
    expect(menos.linha.clipes[0].entrada).toBe(2.5);
    const volta = rodar(menos, { tipo: "aparar", lado: "comeco", tirar: false });
    expect(volta.linha.clipes[0].entrada).toBe(2);
  });

  it("um trecho que ficaria com menos de 1 segundo não se apara", () => {
    let e = noTrecho(1); // 4 s
    for (let i = 0; i < 6; i++) e = rodar(e, { tipo: "aparar", lado: "fim", tirar: true });
    expect(e.linha.clipes[1].saida - e.linha.clipes[1].entrada).toBe(1);
    expect(reduzir(e, { tipo: "aparar", lado: "fim", tirar: true })).toBe(e);
  });
});

describe("mover", () => {
  it("troca o trecho de lugar com o vizinho, o trecho escolhido vai junto e a linha vertical vai para o meio dele", () => {
    const e = rodar(noTrecho(1), { tipo: "mover", direcao: 1 });
    expect(e.linha.clipes.map((c) => c.id)).toEqual(["c1", "c3", "c2", "c4"]);
    expect(e.escolhido).toBe(2);
    expect(e.agulha).toBe(6 + 9 + 2); // c2 agora vai de 15 a 19
    expect(validarLinha(e.linha)).toBeNull();
  });

  it("o primeiro não vai mais para o começo e o último não vai mais para o fim", () => {
    const primeiro = inicio();
    expect(reduzir(primeiro, { tipo: "mover", direcao: -1 })).toBe(primeiro);
    const ultimo = noTrecho(3);
    expect(reduzir(ultimo, { tipo: "mover", direcao: 1 })).toBe(ultimo);
  });
});

describe("a legenda do trecho", () => {
  it("o que a pessoa digita é só um rascunho: a linha e o desfazer não mudam até ela salvar", () => {
    const e = rodar(inicio(), { tipo: "painel", painel: "legenda" }, { tipo: "digitar", texto: "Texto novo" });
    expect(e.textoDoTrecho).toBe("Texto novo");
    expect(e.linha.clipes[0].legenda).toBe("Primeiro");
    expect(jaMexeu(e)).toBe(false);
  });

  it("salvar grava o rascunho no trecho escolhido e limpa o rascunho", () => {
    const e = rodar(inicio(), { tipo: "digitar", texto: "  Texto novo  " }, { tipo: "salvar-texto" });
    expect(e.linha.clipes[0].legenda).toBe("Texto novo");
    expect(e.textoDoTrecho).toBeNull();
    expect(jaMexeu(e)).toBe(true);
  });

  it("salvar sem mudar o texto, ou sem rascunho, não faz nada", () => {
    const e = inicio();
    expect(reduzir(e, { tipo: "salvar-texto" })).toBe(e);
    const igual = rodar(e, { tipo: "digitar", texto: "Primeiro" });
    const salvo = reduzir(igual, { tipo: "salvar-texto" });
    expect(jaMexeu(salvo)).toBe(false);
  });

  it("um texto de mais de 90 letras não é salvo e o rascunho continua lá", () => {
    const longo = "a".repeat(91);
    const e = rodar(inicio(), { tipo: "digitar", texto: longo }, { tipo: "salvar-texto" });
    expect(e.linha.clipes[0].legenda).toBe("Primeiro");
    expect(e.textoDoTrecho).toBe(longo);
  });

  it("tirar a legenda esvazia o texto do trecho, avisa e vai para o desfazer; sem legenda não há o que tirar", () => {
    const e = rodar(inicio(), { tipo: "tirar-legenda" });
    expect(e.linha.clipes[0].legenda).toBe("");
    expect(e.aviso).toBe("legenda-tirada");
    expect(jaMexeu(e)).toBe(true);
    const semLegenda = noTrecho(3);
    expect(reduzir(semLegenda, { tipo: "tirar-legenda" })).toBe(semLegenda);
  });
});

describe("o estilo da legenda inteira", () => {
  it("tamanho, cor, posição e letras maiúsculas mudam a linha e cada uma vai para o desfazer", () => {
    const e = rodar(
      inicio(),
      { tipo: "tamanho", direcao: 1 },
      { tipo: "cor", hex: "#D4FF3A" },
      { tipo: "posicao", vertical: "topo" },
      { tipo: "caixa-alta", ligada: true },
    );
    expect(e.linha.estiloDaLegenda).toEqual({ tamanho: 96, cor: "#D4FF3A", caixaAlta: true, posicao: { vertical: "topo" } });
    expect(e.historico.passado).toHaveLength(4);
  });

  it("repetir o valor que já está não muda nada, e o tamanho para nas pontas", () => {
    const e = inicio();
    expect(reduzir(e, { tipo: "cor", hex: "#ffffff" })).toBe(e);
    expect(reduzir(e, { tipo: "posicao", vertical: "base" })).toBe(e);
    expect(reduzir(e, { tipo: "caixa-alta", ligada: false })).toBe(e);
    const grande = rodar(e, { tipo: "tamanho", direcao: 1 });
    expect(reduzir(grande, { tipo: "tamanho", direcao: 1 })).toBe(grande);
  });
});

describe("o som do trecho", () => {
  it("desligar e ligar o som do trecho escolhido", () => {
    const mudo = rodar(inicio(), { tipo: "som", ligado: false });
    expect(mudo.linha.clipes[0].mudo).toBe(true);
    expect(rodar(mudo, { tipo: "som", ligado: true }).linha.clipes[0].mudo).toBe(false);
  });

  it("o trecho de um vídeo gravado sem som não tem o que ligar ou desligar", () => {
    const e = noTrecho(3);
    expect(reduzir(e, { tipo: "som", ligado: false })).toBe(e);
    expect(reduzir(e, { tipo: "volume", valor: 0.5 })).toBe(e);
  });

  it("arrastar o volume muda o trecho na hora, mas só um passo vai para o desfazer, quando a pessoa solta", () => {
    const arrastando = rodar(inicio(), { tipo: "volume", valor: 0.9 }, { tipo: "volume", valor: 0.7 }, { tipo: "volume", valor: 0.5 });
    expect(arrastando.linha.clipes[0].volume).toBe(0.5);
    expect(arrastando.historico.passado).toHaveLength(0);
    expect(jaMexeu(arrastando)).toBe(true);

    const solto = reduzir(arrastando, { tipo: "soltar-volume" });
    expect(solto.historico.passado).toHaveLength(1);
    expect(solto.historico.passado[0].clipes[0].volume).toBe(1);

    const desfeito = reduzir(solto, { tipo: "desfazer" });
    expect(desfeito.linha.clipes[0].volume).toBe(1);
    expect(jaMexeu(desfeito)).toBe(false);
  });

  it("soltar sem ter arrastado não faz nada", () => {
    const e = inicio();
    expect(reduzir(e, { tipo: "soltar-volume" })).toBe(e);
  });

  it("desfazer no meio de um arrasto fecha o arrasto primeiro e volta ao volume de antes", () => {
    const e = rodar(inicio(), { tipo: "volume", valor: 0.4 }, { tipo: "desfazer" });
    expect(e.linha.clipes[0].volume).toBe(1);
    expect(e.antesDoVolume).toBeNull();
    expect(jaMexeu(e)).toBe(false);
  });
});

describe("desfazer e refazer", () => {
  it("desfazer volta a linha ao que era e refazer traz de novo", () => {
    const original = linhaDeTeste();
    const cortado = rodar(inicio(), { tipo: "agulha", segundos: 3 }, { tipo: "cortar" });
    const desfeito = reduzir(cortado, { tipo: "desfazer" });
    expect(desfeito.linha).toEqual(original);
    expect(jaMexeu(desfeito)).toBe(false);
    const refeito = reduzir(desfeito, { tipo: "refazer" });
    expect(refeito.linha).toEqual(cortado.linha);
    expect(jaMexeu(refeito)).toBe(true);
  });

  it("sem nada para desfazer ou refazer, nada muda", () => {
    const e = inicio();
    expect(reduzir(e, { tipo: "desfazer" })).toBe(e);
    expect(reduzir(e, { tipo: "refazer" })).toBe(e);
  });

  it("uma mudança nova depois de desfazer apaga o que dava para refazer", () => {
    const e = rodar(inicio(), { tipo: "cor", hex: "#FFD400" }, { tipo: "desfazer" }, { tipo: "caixa-alta", ligada: true });
    expect(e.historico.futuro).toHaveLength(0);
  });

  it("depois de desfazer um corte, o trecho escolhido e a linha vertical continuam dentro da linha", () => {
    let e = rodar(inicio(), { tipo: "agulha", segundos: 3 }, { tipo: "cortar" });
    e = noTrecho(4, e);
    expect(e.escolhido).toBe(4);
    e = reduzir(e, { tipo: "desfazer" });
    expect(e.linha.clipes).toHaveLength(4);
    expect(e.escolhido).toBe(3);
    const ini = iniciosDosTrechos(e.linha.clipes)[e.escolhido];
    expect(e.agulha).toBeGreaterThanOrEqual(ini);
    expect(e.agulha).toBeLessThanOrEqual(duracaoDaLinha(e.linha));
  });

  it("guarda no máximo cem passos", () => {
    let e = inicio();
    for (let i = 0; i < 120; i++) e = rodar(e, { tipo: "caixa-alta", ligada: i % 2 === 0 });
    expect(e.historico.passado.length).toBe(100);
  });
});

describe("o painel e o aviso", () => {
  it("abre cada painel e volta à grade; trocar de painel joga fora o rascunho", () => {
    const e = rodar(inicio(), { tipo: "painel", painel: "legenda" }, { tipo: "digitar", texto: "x" }, { tipo: "painel", painel: "som" });
    expect(e.painel).toBe("som");
    expect(e.textoDoTrecho).toBeNull();
    expect(rodar(e, { tipo: "painel", painel: "base" }).painel).toBe("base");
  });

  it("abrir o painel que já está aberto não faz nada", () => {
    const e = rodar(inicio(), { tipo: "painel", painel: "aparar" });
    expect(reduzir(e, { tipo: "painel", painel: "aparar" })).toBe(e);
  });

  it("dois cortes seguidos são dois avisos, para a tela mostrar os dois", () => {
    const um = rodar(inicio(), { tipo: "agulha", segundos: 2.5 }, { tipo: "cortar" });
    const dois = rodar(um, { tipo: "escolher", indice: 1 }, { tipo: "agulha", segundos: 4.5 }, { tipo: "cortar" });
    expect(dois.aviso).toBe("cortado");
    expect(dois.numeroDoAviso).toBeGreaterThan(um.numeroDoAviso);
  });

  it("a linha que sai de qualquer sequência de ações continua fechando na conferência do servidor", () => {
    const e = rodar(
      inicio(),
      { tipo: "agulha", segundos: 3 },
      { tipo: "cortar" },
      { tipo: "escolher", indice: 2 },
      { tipo: "aparar", lado: "comeco", tirar: true },
      { tipo: "mover", direcao: 1 },
      { tipo: "digitar", texto: "Meio" },
      { tipo: "salvar-texto" },
      { tipo: "apagar" },
      { tipo: "som", ligado: false },
      { tipo: "cor", hex: "#FFD400" },
    );
    expect(validarLinha(e.linha)).toBeNull();
  });
});
