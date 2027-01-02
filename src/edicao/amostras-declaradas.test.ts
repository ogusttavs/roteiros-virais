/**
 * A leitura das contagens declaradas, com caixas montadas à mão: o que ela soma e o que ela faz diante de tamanho estranho, que o ffmpeg tolera.
 */
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { lerDeclarado } from "./amostras-declaradas";

let pasta: string;
let quantos = 0;
beforeAll(() => {
  pasta = mkdtempSync(join(tmpdir(), "caixas-teste-"));
});
afterAll(() => {
  rmSync(pasta, { recursive: true, force: true });
});

const u32 = (n: number) => {
  const b = Buffer.alloc(4);
  b.writeUInt32BE(n);
  return b;
};
const caixa = (nome: string, ...dentro: Buffer[]) => {
  const corpo = Buffer.concat(dentro);
  return Buffer.concat([u32(8 + corpo.length), Buffer.from(nome, "latin1"), corpo]);
};
/** Versão e marcas, tamanho fixo e a contagem declarada (sem tabela, como as que mentem). */
const stsz = (n: number) => caixa("stsz", u32(0), u32(1), u32(n));
const trun = (n: number) => caixa("trun", u32(0), u32(n));
const trak = (n: number) => caixa("trak", caixa("mdia", caixa("minf", caixa("stbl", stsz(n)))));

async function ler(...partes: Buffer[]) {
  const caminho = join(pasta, `${++quantos}.mp4`);
  writeFileSync(caminho, Buffer.concat(partes));
  return lerDeclarado(caminho);
}

describe("lerDeclarado", () => {
  it("as faixas saem na ordem do arquivo, e o stsz repetido soma", async () => {
    const duas = caixa("trak", caixa("mdia", caixa("minf", caixa("stbl", stsz(3), stsz(4)))));
    await expect(ler(caixa("ftyp", u32(0)), caixa("moov", trak(10), duas, trak(0)))).resolves.toEqual({ faixas: [10, 7, 0], soltas: 0, ilegivel: false });
  });

  it("soma os fragmentos de todos os moof, a tabela fora de trak e todos os moov", async () => {
    const pedaco = caixa("moof", caixa("traf", trun(100), trun(50)), caixa("traf", trun(5)));
    await expect(ler(caixa("moov", trak(1), stsz(7)), pedaco, pedaco, caixa("moov", trak(2)))).resolves.toEqual({ faixas: [1, 2], soltas: 317, ilegivel: false });
  });

  it("tamanho de 64 bits, tamanho zero (até o fim) e caixa maior que a de fora são lidos como o ffmpeg lê", async () => {
    const dentro = trak(9);
    const longa = Buffer.concat([u32(1), Buffer.from("moov"), u32(0), u32(16 + dentro.length), dentro]);
    await expect(ler(longa)).resolves.toMatchObject({ faixas: [9] });
    await expect(ler(Buffer.concat([u32(0), Buffer.from("moov"), trak(8)]))).resolves.toMatchObject({ faixas: [8] });
    const exagerada = trak(6);
    exagerada.writeUInt32BE(0x7fffffff, 0);
    await expect(ler(caixa("moov", exagerada), caixa("moof", trun(3)))).resolves.toEqual({ faixas: [6], soltas: 3, ilegivel: false });
  });

  it("caixa menor que o próprio cabeçalho encerra o nível, sem repetir para sempre", async () => {
    await expect(ler(caixa("moov", trak(1), u32(3), Buffer.from("trak"), trak(2)))).resolves.toEqual({ faixas: [1], soltas: 0, ilegivel: false });
  });

  it("acha as faixas com o cabeçalho na fronteira da janela de leitura", async () => {
    const enchimento = caixa("free", Buffer.alloc(4096 - 8 - 5));
    await expect(ler(enchimento, caixa("moov", trak(11), trak(12)))).resolves.toMatchObject({ faixas: [11, 12] });
  });

  it("o meta do MP4 (com versão) e o do QuickTime (sem) são percorridos", async () => {
    const hdlr = caixa("hdlr", u32(0), u32(0), Buffer.from("mdir"));
    for (const meta of [caixa("meta", u32(0), hdlr, stsz(4)), caixa("meta", hdlr, stsz(4))]) {
      await expect(ler(caixa("moov", caixa("udta", meta)))).resolves.toMatchObject({ soltas: 4 });
    }
  });

  it("moov comprimido, caixas fundas demais ou demais: ilegível", async () => {
    await expect(ler(caixa("moov", caixa("cmov", Buffer.alloc(12))))).resolves.toMatchObject({ ilegivel: true });
    let funda = stsz(1);
    for (let i = 0; i < 20; i++) funda = caixa("udta", funda);
    await expect(ler(funda)).resolves.toMatchObject({ ilegivel: true });
    await expect(ler(caixa("moov", Buffer.concat(Array.from({ length: 500_001 }, () => caixa("free")))))).resolves.toMatchObject({ ilegivel: true });
  });

  it("arquivo vazio ou cortado no meio de um cabeçalho não trava nem lança", async () => {
    await expect(ler(Buffer.alloc(0))).resolves.toEqual({ faixas: [], soltas: 0, ilegivel: false });
    await expect(ler(u32(1), Buffer.from("mdat"))).resolves.toMatchObject({ faixas: [] });
    await expect(ler(caixa("moov", trak(5)).subarray(0, 40))).resolves.toMatchObject({ ilegivel: false });
  });
});
