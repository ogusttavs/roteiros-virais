/**
 * A memória presa enquanto um vídeo ainda está chegando, nos dois envios que gravam em disco (para editar e para publicar). Achado alto da revisão de 30/12/2026: cada volta do laço disputava a
 * leitura contra uma promessa que vivia o envio inteiro, e essa promessa guardava o resultado de cada disputa, ou seja, cada bloco: 100 MB enviados eram 100 MB presos na memória.
 *
 * O teste manda 64 MB, PARA sem fechar (é só com o envio em curso que o bloco fica preso), limpa o lixo da memória e conta o que sobrou.
 */
import { mkdir, mkdtemp, readdir, rm, stat } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setFlagsFromString } from "node:v8";
import { runInNewContext } from "node:vm";

import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

import { guardarBruto } from "@/edicao/arquivos";

import { gravarFluxoNoDisco } from "./gravar-fluxo";
import { guardarVideo } from "./video-temporario";

setFlagsFromString("--expose-gc");
const limparOLixo = runInNewContext("gc") as () => void;

const PEDACO = 1024 * 1024;
const PEDACOS = 64;
const TOTAL = PEDACOS * PEDACO;

let pasta: string;
const anteriores = { edicao: process.env.EDICAO_PASTA, publicar: process.env.PUBLICAR_PASTA_TEMP };

beforeAll(async () => {
  pasta = await mkdtemp(join(tmpdir(), "teste-memoria-do-envio-"));
  process.env.EDICAO_PASTA = join(pasta, "edicao");
  process.env.PUBLICAR_PASTA_TEMP = join(pasta, "publicar");
});

afterAll(async () => {
  for (const [nome, valor] of [["EDICAO_PASTA", anteriores.edicao], ["PUBLICAR_PASTA_TEMP", anteriores.publicar]] as const) {
    if (valor === undefined) delete process.env[nome];
    else process.env[nome] = valor;
  }
  await rm(pasta, { recursive: true, force: true });
});

/** Manda os 64 MB em blocos novos (nada aqui os guarda) e fica parado até `terminar`. */
function envioQueParaNoFim() {
  let mandados = 0;
  let terminar!: () => void;
  const liberado = new Promise<void>((resolver) => (terminar = resolver));
  const corpo = new ReadableStream<Uint8Array>({
    pull(controle) {
      if (mandados < PEDACOS) {
        mandados++;
        controle.enqueue(new Uint8Array(PEDACO));
        return;
      }
      return liberado.then(() => controle.close());
    },
  });
  return { corpo, terminar };
}

async function memoriaDosBlocos(): Promise<number> {
  for (let i = 0; i < 4; i++) {
    limparOLixo();
    await new Promise((resolver) => setImmediate(resolver));
  }
  return process.memoryUsage().arrayBuffers;
}

/** Espera o que já chegou estar no disco: daí em diante nenhum bloco precisa mais existir na memória. */
async function esperarNoDisco(subpasta: string): Promise<void> {
  await vi.waitFor(
    async () => {
      const nomes = await readdir(subpasta);
      const parcial = nomes.find((n) => n.endsWith(".parte"));
      expect(parcial).toBeDefined();
      expect((await stat(join(subpasta, parcial!))).size).toBe(TOTAL);
    },
    { timeout: 20_000, interval: 50 },
  );
}

describe("o envio do vídeo não segura na memória o que já foi para o disco", () => {
  it.each([
    ["para editar", (corpo: ReadableStream<Uint8Array>) => guardarBruto(1, corpo, TOTAL), () => join(pasta, "edicao", "bruto")],
    ["para publicar", (corpo: ReadableStream<Uint8Array>) => guardarVideo(1, corpo, TOTAL), () => join(pasta, "publicar")],
  ])("%s: com 64 MB recebidos e o envio ainda em curso, sobra bem menos que um quarto disso", async (_nome, guardar, onde) => {
    const avisos: string[] = [];
    const anotar = (aviso: Error) => void avisos.push(aviso.name);
    process.on("warning", anotar);
    const antes = await memoriaDosBlocos();
    const { corpo, terminar } = envioQueParaNoFim();

    const gravando = guardar(corpo);
    await esperarNoDisco(onde());
    const presa = (await memoriaDosBlocos()) - antes;
    terminar();
    await gravando;
    process.off("warning", anotar);

    expect(presa).toBeLessThan(TOTAL / 4);
    // Um ouvinte a mais por bloco (o do `drain`, o do cancelar) apareceria aqui.
    expect(avisos).not.toContain("MaxListenersExceededWarning");
  }, 30_000);
});

describe("a escrita que falha", () => {
  /** Um corpo que não manda nada e não fecha: só o aviso do erro de escrita tira o laço da espera. */
  const parado = () => new ReadableStream<Uint8Array>({ pull: () => new Promise<void>(() => undefined) });

  it("o arquivo que não abre derruba o envio na hora, mesmo com o navegador parado", async () => {
    const parcial = join(pasta, "nao-existe", "x.parte");

    await expect(gravarFluxoNoDisco({ corpo: parado(), parcial, destino: join(pasta, "x.video"), tamanho: 10 })).rejects.toThrow("nao foi possivel guardar o video");
  });

  it("o nome final que não dá para usar não deixa o parcial para trás", async () => {
    const sub = join(pasta, "rename");
    await mkdir(join(sub, "ocupado", "dentro"), { recursive: true });
    const corpo = new ReadableStream<Uint8Array>({
      start(c) {
        c.enqueue(new Uint8Array(10));
        c.close();
      },
    });

    await expect(gravarFluxoNoDisco({ corpo, parcial: join(sub, "x.parte"), destino: join(sub, "ocupado"), tamanho: 10 })).rejects.toThrow("nao foi possivel guardar o video");

    expect(await readdir(sub)).toEqual(["ocupado"]);
  });
});
