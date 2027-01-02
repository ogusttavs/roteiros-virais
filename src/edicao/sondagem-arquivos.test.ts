/**
 * A leitura do vídeo que a pessoa manda, com o ffmpeg e o ffprobe de verdade (a CI instala): o que um celular grava continua sendo lido, e o arquivo montado para gastar a memória é recusado.
 * Os arquivos são gerados aqui, numa pasta temporária.
 */
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { comprimirMoov, esvaziarFaixa, mentirNaFaixa, mentirPedacos, mentirTabelas } from "../../tests/fixtures/mentir-tabelas";

import { prepararAudio } from "./audio";
import { OPCOES_DE_DECODIFICACAO_SEGURA, OPCOES_DE_ENTRADA_SEGURA } from "./entrada-segura";
import { lerHdrDoBruto, renderizar } from "./render";
import { montarCasoSintetico } from "./sintetica-video";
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

/** Vídeo e som do tamanho do caso de render, e dois capítulos para embutir. */
function baseComSom(nome: string, extras: string[] = []): string {
  const segundos = Math.ceil(montarCasoSintetico(12).duracaoDoBrutoS);
  return gerar(nome, [...imagem("320x240", segundos), ...som(300, segundos), ...h264, "-c:a", "aac", ...extras]);
}
function comCapitulos(nome: string, base: string): string {
  const capitulo = (inicio: number, titulo: string) => ["[CHAPTER]", "TIMEBASE=1/1000", `START=${inicio}`, `END=${inicio + 2000}`, `title=${titulo}`];
  writeFileSync(arquivo("capitulos.txt"), [";FFMETADATA1", ...capitulo(0, "abertura"), ...capitulo(2000, "fim"), ""].join("\n"));
  return gerar(nome, ["-i", base, "-i", arquivo("capitulos.txt"), "-map", "0", "-map_metadata", "1", "-map_chapters", "1", "-c", "copy"]);
}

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

  it("3 minutos a 240 quadros por segundo em HDR, com 12 faixas: a sondagem e a leitura do HDR aceitam", async () => {
    const pedaco = gerar("um-segundo.mp4", [
      ...["-f", "lavfi", "-i", "testsrc2=size=320x240:rate=240:duration=1", "-c:v", "libx265", "-preset", "ultrafast", "-pix_fmt", "yuv420p10le", "-tag:v", "hvc1"],
      ...["-x265-params", "log-level=error:colorprim=bt2020:transfer=arib-std-b67:colormatrix=bt2020nc"],
    ]);
    const longo = gerar("longo.m4a", ["-f", "lavfi", "-i", "sine=sample_rate=48000:duration=181", "-c:a", "aac", "-b:a", "32k"]);
    const caminho = gerar("camera-lenta.mov", ["-stream_loop", "181", "-i", pedaco, "-i", longo, "-map", "0:v", ...vezes(10, "1:a"), "-c", "copy", "-timecode", "00:00:00:00", "-t", "180.9"]);

    const s = await sondarVideo(caminho);

    expect(s).toMatchObject({ faixas: 12, faixasDeVideo: 1, faixasSemDados: 0 });
    expect(s.pacotes).toBeGreaterThan(120_000);
    expect(recusaDaSondagem(s)).toBeNull();
    await expect(lerHdrDoBruto(caminho)).resolves.toBe("hlg");
  });

  it("exatamente 20 faixas (o que o envio aceita): passa na sondagem, no worker e no render", async () => {
    const caso = montarCasoSintetico(12);
    const base = gerar("base20.mp4", [...imagem("320x240", Math.ceil(caso.duracaoDoBrutoS)), ...som(300, Math.ceil(caso.duracaoDoBrutoS)), ...h264, "-c:a", "aac"]);
    const caminho = gerar("vinte-faixas.mp4", ["-i", base, "-map", "0:v", ...vezes(19, "0:a"), "-c", "copy"]);

    const s = await sondarVideo(caminho);

    expect(s.faixas).toBe(20);
    expect(recusaDaSondagem(s)).toBeNull();
    await expect(lerHdrDoBruto(caminho)).resolves.toBeNull();
    await expect(prepararAudio(caminho, pasta)).resolves.toMatchObject({ wav: join(pasta, "audio.wav") });
    await renderizar({ perfil: "previa", bruto: caminho, saida: arquivo("previa.mp4"), edl: caso.edl, blocos: caso.legenda.blocos, titulo: caso.titulo, hdr: null });
    expect(statSync(arquivo("previa.mp4")).size).toBeGreaterThan(10_000);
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

  it.each([
    ["MP4 com capítulos", () => comCapitulos("capitulos.mp4", baseComSom("antes-dos-capitulos.mp4"))],
    ["MOV com faixa de timecode", () => baseComSom("timecode.mov", ["-timecode", "00:00:00:00"])],
    ["MOV com faixa de dados criada e vazia", () => esvaziarFaixa(baseComSom("antes-de-esvaziar.mov", ["-timecode", "00:00:00:00"]), arquivo("dados-vazios.mov"), "tmcd")],
    [
      "vídeo com capa",
      () => {
        const capa = gerar("capa-pequena.jpg", ["-f", "lavfi", "-i", "color=c=red:size=600x600", "-frames:v", "1"]);
        return gerar("com-capa-pequena.mp4", ["-i", baseComSom("antes-da-capa.mp4"), "-i", capa, "-map", "0", "-map", "1", "-c", "copy", "-disposition:v:1", "attached_pic"]);
      },
    ],
  ])("%s: passa na sondagem, no worker e no render", async (_nome, gerarCaso) => {
    const caso = montarCasoSintetico(12);
    const caminho = gerarCaso();

    const s = await sondarVideo(caminho);

    expect(s).toMatchObject({ faixasSemDados: 0, estruturaIlegivel: false });
    expect(recusaDaSondagem(s)).toBeNull();
    await expect(prepararAudio(caminho, pasta)).resolves.toMatchObject({ wav: join(pasta, "audio.wav") });
    const saida = arquivo(`previa-${caminho.split(/[\\/]/).pop()}.mp4`);
    await renderizar({ perfil: "previa", bruto: caminho, saida, edl: caso.edl, blocos: caso.legenda.blocos, titulo: caso.titulo, hdr: null });
    expect(statSync(saida).size).toBeGreaterThan(10_000);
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

  it("21 faixas: o ffprobe nem termina de abrir (o servico responde que o video nao abriu)", async () => {
    const vinteEUma = gerar("vinte-e-uma.mp4", ["-i", video, "-i", audio, "-map", "0:v", ...vezes(20, "1:a"), "-c", "copy"]);

    await expect(sondarVideo(vinteEUma)).rejects.toThrow(ErroDeSondagem);
  });

  it("tabelas de amostras que mentem: o indice e negado, nenhuma faixa entrega pacote e o arquivo e recusado", async () => {
    const base = gerar("base-mentira.mp4", ["-i", video, "-i", audio, "-map", "0:v", ...vezes(19, "1:a"), "-c", "copy", "-movflags", "+faststart"]);
    const mentiroso = mentirTabelas(base, arquivo("mentiroso.mp4"), 1_390_000);

    const s = await sondarVideo(mentiroso);

    expect(s.faixasSemDados).toBe(20);
    expect(recusaDaSondagem(s)).toBe("nao-abriu");
  });

  it("indice que cabe no teto mas declara amostras demais: recusado pela soma", async () => {
    const base = gerar("base-soma.mp4", ["-i", video, "-i", audio, "-map", "0:v", ...vezes(3, "1:a"), "-c", "copy", "-movflags", "+faststart"]);
    const mentiroso = mentirTabelas(base, arquivo("soma.mp4"), 150_000);

    const s = await sondarVideo(mentiroso);

    expect(s.pacotes).toBeGreaterThan(500_000);
    expect(recusaDaSondagem(s)).toBe("nao-abriu");
  });

  it("MP4 em pedacos que declara amostras demais: nao abre", async () => {
    const base = gerar("pedacos-base.mp4", [...imagem("320x240"), ...som(), ...h264, "-c:a", "aac", "-movflags", "frag_keyframe+empty_moov+default_base_moof", "-frag_duration", "500000"]);
    // Por faixa, o indice pedido passa de 4 MB e fica abaixo dos 16 MB de antes; a soma fica abaixo do limite de pacotes.
    const mentiroso = mentirPedacos(base, arquivo("pedacos-mentira.mp4"), 30_000);

    await expect(recusa(mentiroso).catch(() => "nao-abriu")).resolves.toBe("nao-abriu");
  });

  it.each([
    ["só na faixa de timecode", "tmcd", () => baseComSom("mentira-dados.mov", ["-timecode", "00:00:00:00"])],
    ["só na faixa de capítulos", "text", () => comCapitulos("mentira-capitulos.mp4", baseComSom("antes-da-mentira.mp4"))],
  ])("tabela que mente %s: os pacotes não denunciam, a contagem declarada sim", async (_onde, faixa, gerarBase) => {
    const base = gerarBase();
    const mentiroso = mentirNaFaixa(base, `${base}.mentira.mp4`, faixa, 600_000);

    const s = await sondarVideo(mentiroso);

    expect(s.faixasSemDados).toBe(0);
    expect(s.pacotes).toBeLessThan(500_000);
    expect(s.amostrasSemConta).toBeGreaterThan(500_000);
    expect(recusaDaSondagem(s)).toBe("nao-abriu");
  });

  it("moov comprimido (cmov): o ffmpeg abre, a leitura das caixas não, e o arquivo é recusado", async () => {
    const mentiroso = comprimirMoov(baseComSom("sem-comprimir.mp4"), arquivo("comprimido.mp4"));

    const s = await sondarVideo(mentiroso);

    expect(s).toMatchObject({ temVideo: true, temAudio: true, estruturaIlegivel: true });
    expect(recusaDaSondagem(s)).toBe("nao-abriu");
  });

  it("MP4 em pedaços com índice (sidx): o ffprobe não lê os pedaços que mentem, a contagem declarada sim", async () => {
    const base = gerar("indice.mp4", [...imagem("320x240", 8), ...som(300, 8), ...h264, "-g", "30", "-c:a", "aac", "-movflags", "frag_keyframe+empty_moov+default_base_moof+global_sidx"]);
    await expect(recusa(base)).resolves.toBeNull();
    const mentiroso = mentirPedacos(base, arquivo("indice-mentira.mp4"), 200_000);

    const s = await sondarVideo(mentiroso);

    expect(s.faixasSemDados).toBe(0);
    expect(s.amostrasSemConta).toBeGreaterThan(500_000);
    expect(recusaDaSondagem(s)).toBe("nao-abriu");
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
