/**
 * O navegador que para de mandar: passado o prazo sem chegar nenhum byte, o envio termina como interrompido e o arquivo fecha. O relógio conta só a espera pelo navegador: envio lento que não para e disco
 * lento passam. O disco lento aqui é de mentira (cada escrita espera antes de acontecer).
 */
import { mkdtemp, readdir, rm, stat } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

const disco = vi.hoisted(() => ({ atrasoDaEscritaMs: 0, abertos: [] as import("node:fs").WriteStream[] }));

vi.mock("node:fs", async (importOriginal) => {
  const original = await importOriginal<typeof import("node:fs")>();
  const createWriteStream = (...args: Parameters<typeof original.createWriteStream>) => {
    const saida = original.createWriteStream(...args);
    disco.abertos.push(saida);
    if (disco.atrasoDaEscritaMs > 0) {
      const escrever = saida._write.bind(saida);
      saida._write = (bloco, codificacao, feito) => void setTimeout(() => escrever(bloco, codificacao, feito), disco.atrasoDaEscritaMs);
    }
    return saida;
  };
  return { ...original, createWriteStream, default: { ...original, createWriteStream } };
});

import { PRAZO_SEM_BYTES_DO_ENVIO_MS } from "@/config/publicacao";

import { gravarFluxoNoDisco } from "./gravar-fluxo";

let pasta: string;

beforeAll(async () => {
  pasta = await mkdtemp(join(tmpdir(), "teste-envio-parado-"));
});
afterAll(async () => {
  await rm(pasta, { recursive: true, force: true });
});
beforeEach(() => {
  disco.atrasoDaEscritaMs = 0;
  disco.abertos.length = 0;
});
afterEach(() => {
  vi.useRealTimers();
});

const espera = (ms: number) => new Promise<void>((resolver) => setTimeout(resolver, ms));
const caminhos = (nome: string) => ({ parcial: join(pasta, `${nome}.parte`), destino: join(pasta, `${nome}.video`) });

/** Manda `pedacos` blocos de `tamanho` bytes, um a cada `intervaloMs`, e depois fecha (ou para para sempre). */
function corpoAosPoucos(pedacos: number, tamanho: number, intervaloMs: number, depois: "fecha" | "para") {
  let mandados = 0;
  return new ReadableStream<Uint8Array>({
    async pull(controle) {
      if (mandados === pedacos) {
        if (depois === "fecha") return void controle.close();
        return new Promise<void>(() => undefined);
      }
      mandados++;
      if (intervaloMs > 0) await espera(intervaloMs);
      controle.enqueue(new Uint8Array(tamanho));
    },
  });
}

describe("o envio que parou de mandar", () => {
  it("o prazo de verdade é de 2 minutos", () => {
    expect(PRAZO_SEM_BYTES_DO_ENVIO_MS).toBe(2 * 60 * 1000);
  });

  it("termina como interrompido, com o arquivo fechado e nada no disco", async () => {
    const onde = caminhos("parado");

    await expect(gravarFluxoNoDisco({ corpo: corpoAosPoucos(1, 10, 0, "para"), ...onde, tamanho: 100, prazoSemBytesMs: 200 })).rejects.toThrow("o envio ficou parado sem mandar nada");

    expect(disco.abertos).toHaveLength(1);
    expect(disco.abertos[0].closed).toBe(true);
    expect((await readdir(pasta)).filter((n) => n.startsWith("parado."))).toEqual([]);
  });

  it("lento mas sem parar passa, mesmo levando bem mais que o prazo ao todo", async () => {
    const onde = caminhos("lento");

    await gravarFluxoNoDisco({ corpo: corpoAosPoucos(8, 10, 100, "fecha"), ...onde, tamanho: 80, prazoSemBytesMs: 500 });

    expect((await stat(onde.destino)).size).toBe(80);
  });

  it("a espera do disco não conta: com cada escrita mais demorada que o prazo, o envio passa", async () => {
    disco.atrasoDaEscritaMs = 500;
    const onde = caminhos("disco-lento");

    await gravarFluxoNoDisco({ corpo: corpoAosPoucos(2, 1024 * 1024, 0, "fecha"), ...onde, tamanho: 2 * 1024 * 1024, prazoSemBytesMs: 200 });

    expect((await stat(onde.destino)).size).toBe(2 * 1024 * 1024);
  });

  it("a conta-gotas (um byte de vez em quando) termina como lento, sem deixar nada no disco", async () => {
    const onde = caminhos("gotas");

    await expect(
      gravarFluxoNoDisco({ corpo: corpoAosPoucos(100, 1, 40, "fecha"), ...onde, tamanho: 100, janelaDoRitmoMs: 200, ritmoMinimoBytesPorS: 1000 }),
    ).rejects.toThrow("o envio ficou lento demais");

    expect(disco.abertos[0].closed).toBe(true);
    expect((await readdir(pasta)).filter((n) => n.startsWith("gotas."))).toEqual([]);
  });

  it("o disco lento não derruba pelo ritmo: só a espera pelo navegador entra na conta", async () => {
    disco.atrasoDaEscritaMs = 300;
    const onde = caminhos("disco-e-ritmo");

    await gravarFluxoNoDisco({ corpo: corpoAosPoucos(6, 1024 * 1024, 20, "fecha"), ...onde, tamanho: 6 * 1024 * 1024, janelaDoRitmoMs: 30, ritmoMinimoBytesPorS: 5_000_000 });

    expect((await stat(onde.destino)).size).toBe(6 * 1024 * 1024);
  });

  it("não sobra relógio ligado depois de um envio que deu certo nem de um cancelado", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });

    await gravarFluxoNoDisco({ corpo: corpoAosPoucos(3, 10, 0, "fecha"), ...caminhos("certo"), tamanho: 30 });
    expect(vi.getTimerCount()).toBe(0);

    const aborto = new AbortController();
    const cancelado = gravarFluxoNoDisco({ corpo: corpoAosPoucos(1, 10, 0, "para"), ...caminhos("cancelado"), tamanho: 100, sinal: aborto.signal });
    const recusa = expect(cancelado).rejects.toThrow("o envio foi interrompido");
    aborto.abort();
    await recusa;
    expect(vi.getTimerCount()).toBe(0);
  });
});
