/**
 * A leitura do vídeo que a pessoa manda, com o ffmpeg e o ffprobe de verdade (a CI instala): o que um celular grava continua sendo lido, e o arquivo montado para gastar a memória é recusado.
 * Os arquivos são gerados aqui, numa pasta temporária.
 */
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { prepararAudio } from "./audio";
import { OPCOES_DE_DECODIFICACAO_SEGURA, OPCOES_DE_ENTRADA_SEGURA } from "./entrada-segura";
import { lerHdrDoBruto } from "./render";
import { ErroDeSondagem, recusaDaSondagem, sondarVideo } from "./sondagem";

let pasta: string;
const arquivo = (nome: string) => join(pasta, nome);
const ffmpeg = (argumentos: string[]) => execFileSync("ffmpeg", ["-nostdin", "-v", "error", "-y", ...argumentos], { stdio: "pipe" });
function gerar(nome: string, argumentos: string[]): string {
  ffmpeg([...argumentos, arquivo(nome)]);
  return arquivo(nome);
}
const imagem = (tamanho: string, segundos = 4) => ["-f", "lavfi", "-i", `testsrc2=size=${tamanho}:rate=30:duration=${segundos}`];
const som = (frequencia = 300, segundos = 4) => ["-f", "lavfi", "-i", `sine=frequency=${frequencia}:sample_rate=48000:duration=${segundos}`];
const vezes = (n: number, mapa: string) => Array.from({ length: n }, () => ["-map", mapa]).flat();
const h264 = ["-c:v", "libx264", "-preset", "ultrafast", "-pix_fmt", "yuv420p"];

/** Uma faixa de vídeo pequena e uma de som, para repetir sem recodificar. */
let video: string;
let audio: string;

beforeAll(() => {
  pasta = mkdtempSync(join(tmpdir(), "sondagem-teste-"));
  video = gerar("v.mp4", [...imagem("64x64"), "-c:v", "mpeg4"]);
  audio = gerar("s.m4a", [...som(), "-c:a", "aac"]);
}, 60_000);
afterAll(() => {
  rmSync(pasta, { recursive: true, force: true });
});

const recusa = async (caminho: string) => recusaDaSondagem(await sondarVideo(caminho));

describe("o que um celular grava continua sendo lido", { timeout: 90_000 }, () => {
  it("iPhone em pe, HEVC HDR, com duas faixas de som e uma de dados: tamanho, giro, som, duracao e HDR", async () => {
    gerar("base.mov", [
      ...imagem("1920x1080"),
      ...som(),
      ...som(600),
      ...["-map", "0:v", "-map", "1:a", "-map", "2:a", "-c:v", "libx265", "-preset", "ultrafast", "-pix_fmt", "yuv420p10le", "-tag:v", "hvc1", "-c:a", "aac"],
      ...["-x265-params", "log-level=error:colorprim=bt2020:transfer=arib-std-b67:colormatrix=bt2020nc"],
    ]);
    const iphone = gerar("iphone.mov", ["-display_rotation", "90", "-i", arquivo("base.mov"), "-map", "0", "-c", "copy", "-timecode", "00:00:00:00"]);

    const s = await sondarVideo(iphone);

    expect(s).toMatchObject({ largura: 1080, altura: 1920, temVideo: true, temAudio: true, faixas: 4, faixasDeVideo: 1 });
    expect([90, 270]).toContain(s.rotacao);
    expect(s.duracaoS).toBeGreaterThan(3.9);
    expect(recusaDaSondagem(s)).toBeNull();
    await expect(lerHdrDoBruto(iphone)).resolves.toBe("hlg");
    await expect(prepararAudio(iphone, pasta)).resolves.toMatchObject({ wav: join(pasta, "audio.wav") });
  });

  it("MP4 em pedacos (a duracao nao vem no cabecalho) continua com a duracao certa", async () => {
    const caminho = gerar("pedacos.mp4", [...imagem("640x360", 8), ...som(300, 8), ...h264, "-c:a", "aac", "-movflags", "frag_keyframe+empty_moov+default_base_moof"]);

    const s = await sondarVideo(caminho);

    expect(s.duracaoS).toBeGreaterThan(7.9);
    expect(recusaDaSondagem(s)).toBeNull();
  });

  it("4K continua recusado como qualidade alta (nao como arquivo que nao abre)", async () => {
    const caminho = gerar("quatro-k.mp4", [...imagem("3840x2160"), ...som(), ...h264, "-c:a", "aac"]);

    await expect(recusa(caminho)).resolves.toBe("qualidade-alta");
  });

  it("o maior video aceito (1080x2560 e 2560x1080, comum e HDR) e decodificado com as opcoes do worker e do render", () => {
    const quadros = (tamanho: string) => ["-f", "lavfi", "-i", `color=c=gray:size=${tamanho}:rate=30:duration=0.1`];
    const emPe = gerar("maior-em-pe.mp4", [...quadros("1080x2560"), ...h264]);
    const deitado = gerar("maior-deitado.mp4", [...quadros("2560x1080"), "-c:v", "libx265", "-preset", "ultrafast", "-pix_fmt", "yuv420p10le", "-tag:v", "hvc1", "-x265-params", "log-level=error"]);

    for (const caminho of [emPe, deitado]) {
      expect(() => ffmpeg(["-xerror", ...OPCOES_DE_DECODIFICACAO_SEGURA, ...OPCOES_DE_ENTRADA_SEGURA, "-i", caminho, "-f", "null", "-"])).not.toThrow();
    }
  });

  it("video com uma capa grande embutida: a capa nao conta como o video, o som sai e a imagem principal e decodificada", async () => {
    const base = gerar("sem-capa.mp4", [...imagem("320x240"), ...som(), ...h264, "-c:a", "aac"]);
    const capa = gerar("capa.jpg", ["-f", "lavfi", "-i", "color=c=red:size=3000x3000", "-frames:v", "1"]);
    const caminho = gerar("com-capa.mp4", ["-i", base, "-i", capa, "-map", "0", "-map", "1", "-c", "copy", "-disposition:v:1", "attached_pic"]);

    const s = await sondarVideo(caminho);

    expect(s).toMatchObject({ largura: 320, altura: 240, faixasDeVideo: 2, outrosVideos: [] });
    expect(recusaDaSondagem(s)).toBeNull();
    await expect(prepararAudio(caminho, pasta)).resolves.toMatchObject({ wav: join(pasta, "audio.wav") });
    const quadro = ffmpeg([...OPCOES_DE_DECODIFICACAO_SEGURA, ...OPCOES_DE_ENTRADA_SEGURA, "-i", caminho, "-filter_complex", "[0:v]format=gray[v]", "-map", "[v]", "-frames:v", "1", "-f", "rawvideo", "-"]);
    expect(quadro.byteLength).toBe(320 * 240);
  });
});

describe("arquivo que nao e de celular", { timeout: 90_000 }, () => {
  it("segunda faixa de video grande, depois de uma pequena: a conferencia de tamanho vale para todas", async () => {
    const pequeno = gerar("p.mp4", [...imagem("1280x720"), ...h264]);
    const grande = gerar("g.mp4", [...imagem("3840x2160"), ...h264]);
    const caminho = gerar("duas.mp4", ["-i", pequeno, "-i", grande, "-i", audio, "-map", "0:v", "-map", "1:v", "-map", "2:a", "-c", "copy"]);

    await expect(recusa(caminho)).resolves.toBe("qualidade-alta");
  });

  it("faixas de video demais: nao abre", async () => {
    const caminho = gerar("cinco.mp4", ["-i", video, "-i", audio, ...vezes(5, "0:v"), "-map", "1:a", "-c", "copy"]);

    await expect(recusa(caminho)).resolves.toBe("nao-abriu");
  });

  it("faixas demais no total: nao abre; muito alem disso, o ffprobe nem termina de abrir", async () => {
    const vinteEUma = gerar("vinte.mp4", ["-i", video, "-i", audio, "-map", "0:v", ...vezes(20, "1:a"), "-c", "copy"]);
    const quarenta = gerar("quarenta.mp4", ["-i", video, "-i", audio, "-map", "0:v", ...vezes(39, "1:a"), "-c", "copy"]);

    await expect(recusa(vinteEUma)).resolves.toBe("nao-abriu");
    await expect(sondarVideo(quarenta)).rejects.toThrow(ErroDeSondagem);
  });

  it("arquivo que declara 1080p e traz quadros maiores dentro: passa no envio, mas o worker e o render nao decodificam os quadros", async () => {
    const quadros = (tamanho: string, quantos: number) => ["-f", "lavfi", "-i", `color=c=gray:size=${tamanho}:rate=30`, "-frames:v", String(quantos), ...h264, "-x264-params", "repeat-headers=1", "-f", "h264"];
    const primeiro = gerar("primeiro.h264", quadros("1920x1080", 1));
    const resto = gerar("resto.h264", quadros("2048x2048", 120));
    writeFileSync(arquivo("junto.h264"), Buffer.concat([readFileSync(primeiro), readFileSync(resto)]));
    // Com a leitura mínima, o cabeçalho do MP4 guarda só o tamanho do primeiro quadro.
    const caminho = gerar("mente.mp4", ["-probesize", "32", "-analyzeduration", "0", "-framerate", "30", "-i", arquivo("junto.h264"), "-i", audio, "-map", "0:v", "-map", "1:a", "-c", "copy"]);
    const ler = (extra: readonly string[]) => () => ffmpeg(["-xerror", ...extra, ...OPCOES_DE_ENTRADA_SEGURA, "-i", caminho, "-frames:v", "5", "-f", "null", "-"]);

    const s = await sondarVideo(caminho);

    expect(s).toMatchObject({ largura: 1920, altura: 1080 });
    expect(recusaDaSondagem(s)).toBeNull();
    expect(ler([])).not.toThrow();
    expect(ler(OPCOES_DE_DECODIFICACAO_SEGURA)).toThrow(/max pixel count/);
  });
});
