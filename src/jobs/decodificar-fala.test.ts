/**
 * `decodificarFala` com o ffmpeg de verdade (a CI instala): os áudios são gerados aqui, numa pasta temporária.
 */
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { inflarContagemDeAmostras, mentirTabelas } from "../../tests/fixtures/mentir-tabelas";

import { decodificarFala, ErroAudioIlegivel, ErroAudioLongo, ErroDecodificacao, formatoDaFala } from "./decodificar-fala";

let pasta: string;
beforeAll(() => {
  pasta = mkdtempSync(join(tmpdir(), "fala-teste-"));
});
afterAll(() => {
  rmSync(pasta, { recursive: true, force: true });
});

function gerar(nome: string, argumentos: string[]): string {
  const caminho = join(pasta, nome);
  execFileSync("ffmpeg", ["-nostdin", "-v", "error", "-y", ...argumentos, caminho]);
  return caminho;
}
const tom = (segundos: number) => ["-f", "lavfi", "-i", `sine=frequency=300:sample_rate=48000:duration=${segundos}`];
const ler = (caminho: string, prazoMs?: number) => decodificarFala(caminho, readFileSync(caminho), 180, { marca: 1, prazoMs });

// Prazo folgado: o ffmpeg roda de verdade (um dos casos codifica 400 s) e o CI divide o processador com o resto da suite.
describe("decodificarFala", { timeout: 30_000 }, () => {
  it.each([
    ["fala.webm", ["-c:a", "libopus"]],
    ["fala.m4a", ["-c:a", "aac"]],
    ["fala.ogg", ["-c:a", "libopus"]],
    ["fala.mp3", ["-c:a", "libmp3lame"]],
    ["fala.aac", ["-c:a", "aac", "-f", "adts"]],
    ["safari.mp4", ["-c:a", "aac", "-movflags", "frag_keyframe+empty_moov+default_base_moof"]],
    ["vorbis.ogg", ["-c:a", "libvorbis"]],
  ])("le %s e devolve um WAV de 16 kHz com a duracao contada em amostras", async (nome, codec) => {
    const { wav, segundos } = await ler(gerar(nome, [...tom(3), ...codec]));

    expect(segundos).toBeGreaterThan(2.9);
    expect(segundos).toBeLessThan(3.2);
    expect(wav.toString("latin1", 0, 4) + wav.toString("latin1", 8, 12)).toBe("RIFFWAVE");
    expect(wav.readUInt32LE(24)).toBe(16_000);
    expect(wav.readUInt32LE(40)).toBe(wav.byteLength - 44);
    expect((wav.byteLength - 44) / 32_000).toBe(segundos);
  });

  // A fala honesta mais pesada que a rota aceita (180 s medidos, 8 MB) continua sendo lida com o teto de memória.
  it.each([
    ["longa.webm", ["-c:a", "libopus", "-b:a", "64k"]],
    ["longa.ogg", ["-c:a", "libopus", "-b:a", "64k"]],
    ["longa.m4a", ["-c:a", "aac", "-b:a", "128k"]],
    ["longa-safari.mp4", ["-c:a", "aac", "-b:a", "128k", "-movflags", "frag_keyframe+empty_moov+default_base_moof"]],
  ])("le %s de 3 minutos inteira", async (nome, codec) => {
    const { segundos } = await ler(gerar(nome, [...tom(179.9), ...codec]));

    expect(segundos).toBeGreaterThan(179.8);
  });

  it("le um m4a com capitulos", async () => {
    const base = gerar("sem-capitulos.m4a", [...tom(3), "-c:a", "aac"]);
    writeFileSync(join(pasta, "capitulos.txt"), ";FFMETADATA1\n[CHAPTER]\nTIMEBASE=1/1000\nSTART=0\nEND=1500\ntitle=um\n");
    const { segundos } = await ler(gerar("com-capitulos.m4a", ["-i", base, "-i", join(pasta, "capitulos.txt"), "-map", "0", "-map_metadata", "1", "-map_chapters", "1", "-c", "copy"]));

    expect(segundos).toBeGreaterThan(2.9);
  });

  it("le um mp3 de 3 minutos com uma capa grande embutida", async () => {
    const capa = gerar("capa.png", ["-f", "lavfi", "-i", "nullsrc=s=1400x1400,geq=random(1)*255:128:128", "-frames:v", "1"]);
    const som = gerar("sem-capa.mp3", [...tom(179.9), "-c:a", "libmp3lame", "-b:a", "128k"]);
    const caminho = gerar("com-capa.mp3", ["-i", som, "-i", capa, "-map", "0:a", "-map", "1:v", "-c", "copy", "-id3v2_version", "3", "-disposition:v", "attached_pic"]);

    const { segundos } = await ler(caminho);

    expect(segundos).toBeGreaterThan(179.8);
    expect(statSync(caminho).size).toBeGreaterThan(4_000_000);
    expect(statSync(caminho).size).toBeLessThan(8 * 1024 * 1024);
  });

  it("tabela de amostras que mente: o indice e negado e o arquivo e recusado, em vez de gastar a memoria", async () => {
    const base = gerar("base.m4a", [...tom(179.9), "-c:a", "aac", "-b:a", "128k", "-movflags", "+faststart"]);
    await expect(ler(inflarContagemDeAmostras(base, join(pasta, "inflado.m4a"), 500_000))).rejects.toThrow(ErroAudioIlegivel);

    const curta = gerar("curta.m4a", [...tom(0.1), "-c:a", "aac"]);
    const quatro = gerar("quatro.mp4", ["-i", curta, "-map", "0:a", "-map", "0:a", "-map", "0:a", "-map", "0:a", "-c", "copy", "-movflags", "+faststart"]);
    await expect(ler(mentirTabelas(quatro, join(pasta, "quatro-mentira.mp4"), 2_700_000))).rejects.toThrow(ErroAudioIlegivel);
  });

  it("audio longo bem comprimido (cabe com folga em 8 MB): recusa como longo", async () => {
    const caminho = gerar("longo.webm", [...tom(400), "-c:a", "libopus", "-b:a", "6k"]);
    expect(readFileSync(caminho).byteLength).toBeLessThan(1024 * 1024);

    await expect(ler(caminho)).rejects.toThrow(ErroAudioLongo);
  });

  it("duas faixas de audio: vale so a primeira, e so ela vai adiante", async () => {
    const caminho = gerar("duas.webm", [...tom(1), ...tom(5), "-map", "0:a", "-map", "1:a", "-c:a", "libopus"]);

    const { segundos } = await ler(caminho);

    expect(segundos).toBeLessThan(1.2);
  });

  it("salto no relogio do arquivo: conta as amostras, sem cortar nem inventar som", async () => {
    const salto = "asetpts=if(gte(N\\,96000)\\,PTS+3600/TB\\,PTS)";
    const caminho = gerar("salto.webm", [...tom(4), "-af", salto, "-c:a", "libopus"]);

    const { segundos } = await ler(caminho);

    expect(segundos).toBeGreaterThan(3.9);
    expect(segundos).toBeLessThan(4.2);
  });

  it("lista de arquivos no lugar do audio (ffconcat, m3u8): o ffmpeg nem e chamado", async () => {
    gerar("de-outra-marca.webm", [...tom(2), "-c:a", "libopus"]);
    for (const [nome, conteudo] of [
      ["lista.webm", "ffconcat version 1.0\nfile de-outra-marca.webm\n"],
      ["lista.m4a", "#EXTM3U\n#EXTINF:2,\nde-outra-marca.webm\n"],
    ]) {
      const caminho = join(pasta, nome);
      writeFileSync(caminho, conteudo);
      expect(formatoDaFala(readFileSync(caminho))).toBeNull();
      await expect(ler(caminho)).rejects.toThrow(ErroAudioIlegivel);
    }
  });

  it("o que nao e audio (lixo com cara de webm, video sem som, arquivo minusculo) e ilegivel", async () => {
    const lixo = join(pasta, "lixo.webm");
    writeFileSync(lixo, Buffer.concat([Buffer.from([0x1a, 0x45, 0xdf, 0xa3]), Buffer.alloc(500, 7)]));
    const mudo = gerar("mudo.mp4", ["-f", "lavfi", "-i", "testsrc=duration=1:size=64x64", "-c:v", "mpeg4"]);
    const curto = join(pasta, "curto.webm");
    writeFileSync(curto, Buffer.from("abc"));

    for (const caminho of [lixo, mudo, curto]) await expect(ler(caminho)).rejects.toThrow(ErroAudioIlegivel);
  });

  /** Várias faixas iguais num arquivo só, sem recodificar. */
  const repetir = (nome: string, origem: string, vezes: number, extras: string[] = []) =>
    gerar(nome, ["-i", origem, ...extras, ...Array.from({ length: vezes }, () => ["-map", "0:0"]).flat(), "-c", "copy"]);

  it("muitas faixas de audio: o arquivo e recusado sem decodificar (um so de 137 kB com 500 faixas levava 2 GB)", async () => {
    const uma = gerar("uma.m4a", [...tom(1), "-c:a", "aac"]);

    await expect(ler(repetir("seis.m4a", uma, 6))).rejects.toThrow(ErroAudioIlegivel);
  });

  it("muitas faixas de video ao lado do audio: recusado sem decodificar (16 videos 8K levavam 1,2 GB)", async () => {
    const video = gerar("v.mp4", ["-f", "lavfi", "-i", "testsrc=duration=1:size=64x64", "-c:v", "mpeg4"]);
    const som = gerar("s.m4a", [...tom(1), "-c:a", "aac"]);
    const muitos = gerar("muitos.mp4", ["-i", video, "-i", som, ...Array.from({ length: 8 }, () => ["-map", "0:v"]).flat(), "-map", "1:a", "-c", "copy"]);

    await expect(ler(muitos)).rejects.toThrow(ErroAudioIlegivel);
  });

  it("formato que a tela nao grava (FLAC, que custa muita memoria) nao e decodificado", async () => {
    await expect(ler(gerar("flac.webm", [...tom(1), "-c:a", "flac", "-f", "matroska"]))).rejects.toThrow(ErroAudioIlegivel);
  });

  it("video ao lado do audio nao e decodificado e o audio e lido", async () => {
    const junto = gerar("junto.mp4", ["-f", "lavfi", "-i", "testsrc=duration=2:size=64x64", ...tom(2), "-c:v", "libx264", "-c:a", "aac"]);

    const { segundos } = await ler(junto);

    expect(segundos).toBeGreaterThan(1.9);
    expect(segundos).toBeLessThan(2.2);
  });

  it("passou do prazo: o ffmpeg e morto e o erro e do servidor, nao do audio", async () => {
    const caminho = gerar("prazo.webm", [...tom(60), "-c:a", "libopus"]);

    await expect(ler(caminho, 1)).rejects.toThrow(ErroDecodificacao);
  });
});
