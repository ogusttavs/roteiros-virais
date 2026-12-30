import { afterEach, describe, expect, it, vi } from "vitest";

import { criarVigiaDoEnvio, MOTIVO_CAIU, MOTIVO_LENTO, MOTIVO_PARADO, vigiarCorpo } from "./vigia-do-envio";

const dormir = (ms: number) => new Promise((resolver) => setTimeout(resolver, ms));

/** Um bloco a cada `cada` ms; depois do último, termina ou fica parado. */
function navegador(blocos: number[][], { cada = 0, fim = "termina" as "termina" | "para" | "erra" } = {}) {
  const estado = { cancelado: false, entregues: 0 };
  const corpo = new ReadableStream<Uint8Array>(
    {
      async pull(c) {
        if (cada) await dormir(cada);
        const bloco = blocos[estado.entregues];
        if (bloco) {
          estado.entregues += 1;
          c.enqueue(new Uint8Array(bloco));
          return;
        }
        if (fim === "termina") c.close();
        else if (fim === "erra") c.error(new Error("a conexao caiu"));
        else await new Promise<void>(() => undefined);
      },
      cancel() {
        estado.cancelado = true;
      },
    },
    { highWaterMark: 0 },
  );
  return { corpo, estado };
}

const tudo = async (corpo: ReadableStream<Uint8Array>) => [...new Uint8Array(await new Response(corpo).arrayBuffer())];

describe("o corpo vigiado", () => {
  it("passa os blocos inteiros e na ordem", async () => {
    const vigiado = vigiarCorpo(navegador([[1, 2], [], [3]]).corpo, 3, { prazoSemBytesMs: 500 });
    expect(await tudo(vigiado.corpo)).toEqual([1, 2, 3]);
    expect(vigiado.motivo()).toBeUndefined();
  });

  it("navegador parado: quem lê recebe o erro, o motivo fica anotado e o corpo não é cancelado", async () => {
    const origem = navegador([[1]], { fim: "para" });
    const vigiado = vigiarCorpo(origem.corpo, 9, { prazoSemBytesMs: 100 });
    await expect(tudo(vigiado.corpo)).rejects.toThrow(MOTIVO_PARADO);
    expect(vigiado.motivo()).toBe(MOTIVO_PARADO);
    expect(origem.estado.cancelado).toBe(false);
  });

  it("a demora de quem consome não conta: o relógio só corre enquanto se espera o navegador", async () => {
    const vigiado = vigiarCorpo(navegador([[1], [2], [3]]).corpo, 3, { prazoSemBytesMs: 100 });
    const leitor = vigiado.corpo.getReader();
    const lidos = [];
    for (;;) {
      await dormir(250);
      const { done, value } = await leitor.read();
      if (done) break;
      lidos.push(...value);
    }
    expect(lidos).toEqual([1, 2, 3]);
    expect(vigiado.motivo()).toBeUndefined();
  });

  it("quem consome desiste: o resto é lido até o fim e jogado fora, sem cancelar", async () => {
    const origem = navegador([[1], [2], [3], [4]], { cada: 10 });
    const vigiado = vigiarCorpo(origem.corpo, 9, { prazoSemBytesMs: 500 });
    const leitor = vigiado.corpo.getReader();
    await leitor.read();
    await leitor.cancel();
    await dormir(200);
    expect(origem.estado.entregues).toBe(4);
    expect(origem.estado.cancelado).toBe(false);
    expect(vigiado.motivo()).toBeUndefined();
  });

  it("a conexão que cai chega como erro, anotada como falha do navegador", async () => {
    const vigiado = vigiarCorpo(navegador([[1]], { fim: "erra" }).corpo, 9, { prazoSemBytesMs: 500 });
    await expect(tudo(vigiado.corpo)).rejects.toThrow("a conexao caiu");
    expect(vigiado.motivo()).toBe(MOTIVO_CAIU);
  });
});

describe("o ritmo mínimo, com os números de verdade (relógio de mentira)", () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  /** O navegador manda `bytes` a cada `cadaS` segundos (ou segue `pausas`: aos tantos segundos, fica tantos calado); devolve aos quantos segundos o relógio desistiu (ou `null`) e por quê. */
  function simular(bytes: number, cadaS: number, { minutos = 30, tamanho = 300 * 1024 * 1024, pausas = [] as { aosS: number; duraS: number }[] } = {}) {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "performance"] });
    let desistiu: { aosS: number; motivo: string } | null = null;
    let passados = 0;
    const vigia = criarVigiaDoEnvio(tamanho, (motivo) => (desistiu ??= { aosS: Math.round(passados), motivo }));
    let chegaram = 0;
    const porVir = [...pausas];
    while (passados < minutos * 60 && !desistiu && chegaram < tamanho) {
      vigia.esperar();
      const demora = porVir[0] && passados >= porVir[0].aosS ? porVir.shift()!.duraS : cadaS;
      passados += demora;
      vi.advanceTimersByTime(demora * 1000);
      if (desistiu) break;
      chegaram += bytes;
      vigia.chegou(bytes);
    }
    vigia.encerrar();
    return desistiu as { aosS: number; motivo: string } | null;
  }

  it("um byte a cada segundo cai ao fim da segunda janela ruim (3 minutos)", () => {
    expect(simular(1, 1)).toEqual({ aosS: 180, motivo: MOTIVO_LENTO });
  });

  it("um byte a cada 100 segundos (escapa do prazo sem bytes) também cai", () => {
    expect(simular(1, 100)).toEqual({ aosS: 300, motivo: MOTIVO_LENTO });
  });

  it.each([40_000, 200_000])("a rede que cai por 90 s e volta (%i B/s) não derruba, esteja a queda onde estiver", (ritmo) => {
    for (let aosS = 0; aosS <= 300; aosS += 7) expect(simular(ritmo, 1, { minutos: 12, pausas: [{ aosS, duraS: 90 }] }), `queda aos ${aosS} s`).toBeNull();
  });

  it("duas quedas de 90 s separadas por um tempo bom também passam", () => {
    expect(simular(40_000, 1, { pausas: [{ aosS: 100, duraS: 90 }, { aosS: 400, duraS: 90 }] })).toBeNull();
  });

  it("sem byte nenhum cai pelo prazo de 2 minutos", () => {
    expect(simular(1, 121)).toEqual({ aosS: 121, motivo: MOTIVO_PARADO });
  });

  it("40 kB/s, rede fraca de verdade, segue os 30 minutos; 20 kB/s cai", () => {
    expect(simular(40_000, 1)).toBeNull();
    expect(simular(20_000, 1)).toEqual({ aosS: 180, motivo: MOTIVO_LENTO });
  });

  it("o arquivo que acaba de chegar inteiro não é derrubado, por mais lento que tenha sido o fim", () => {
    expect(simular(1, 1, { tamanho: 120 })).toBeNull();
  });
});

describe("o ritmo mínimo no corpo vigiado", () => {
  const limites = { janelaDoRitmoMs: 200, ritmoMinimoBytesPorS: 1000, prazoSemBytesMs: 5000 };

  it("a conta-gotas cai como lento, sem cancelar o corpo", async () => {
    const origem = navegador(Array.from({ length: 100 }, () => [1]), { cada: 40 });
    const vigiado = vigiarCorpo(origem.corpo, 1_000_000, limites);
    await expect(tudo(vigiado.corpo)).rejects.toThrow(MOTIVO_LENTO);
    expect(vigiado.motivo()).toBe(MOTIVO_LENTO);
    expect(origem.estado.cancelado).toBe(false);
  });

  it("a demora de quem consome não entra na conta do ritmo", async () => {
    const vigiado = vigiarCorpo(navegador(Array.from({ length: 4 }, () => Array<number>(500).fill(7))).corpo, 2000, limites);
    const leitor = vigiado.corpo.getReader();
    let total = 0;
    for (;;) {
      await dormir(250);
      const { done, value } = await leitor.read();
      if (done) break;
      total += value.byteLength;
    }
    expect(total).toBe(2000);
    expect(vigiado.motivo()).toBeUndefined();
  });
});
