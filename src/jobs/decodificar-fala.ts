/**
 * Antes de a Groq ouvir, o servidor decodifica a fala com o ffmpeg. O navegador declara a duração que quiser, e um arquivo bem comprimido de
 * 8 MB comporta horas: sem medir aqui, só a Groq saberia, depois de ouvir (e cobrar) tudo.
 *
 * Para a Groq vai o SOM decodificado (WAV de 16 kHz, um canal, o que o Whisper usa por dentro), nunca o arquivo enviado: o que se mede é o que
 * ela ouve, e faixa extra, relógio adulterado ou corte escondido no arquivo não mudam a conta.
 *
 * A entrada é de quem está do outro lado: o formato sai dos primeiros bytes (nunca do nome nem do que o navegador diz), só os desta lista, e o
 * ffmpeg só abre o protocolo `file`, com um formato só (uma lista de arquivos no lugar do áudio não é seguida).
 */
import { execFile } from "node:child_process";
import { promisify } from "node:util";

import { comecaComoMp4OuMov } from "@/edicao/entrada-segura";
import { comVezDeDecodificar, ErroServidorOcupado } from "@/lib/vagas-de-decodificacao";

const execFileAsync = promisify(execFile);

/** Não é um áudio que se consiga ler. */
export class ErroAudioIlegivel extends Error {}
/** O áudio passa do que se aceita ouvir. */
export class ErroAudioLongo extends Error {}
/** O ffmpeg não rodou ou passou do prazo: defeito do servidor, não do áudio. */
export class ErroDecodificacao extends Error {}

const AMOSTRAS_POR_SEGUNDO = 16_000;
const BYTES_POR_SEGUNDO = AMOSTRAS_POR_SEGUNDO * 2;
export const LIMITE_DA_DECODIFICACAO_MS = 10_000;
/** Nenhum áudio pede um bloco de memória deste tamanho; um arquivo feito para estourar a memória para aqui (uma tabela de amostras que mente fazia um arquivo de 6 kB usar 400 MB). */
const MAIOR_BLOCO_DE_MEMORIA = 8 * 1024 * 1024;
/**
 * O ffmpeg, ao ABRIR o arquivo, decodifica todas as faixas para conhecê-las, mesmo as que o `-map` descarta: 500 faixas de áudio num arquivo de
 * 137 kB usavam 2 GB, e 16 faixas de vídeo 8K, 1,2 GB (o contêiner tem 1,5 GB). Uma gravação tem uma faixa só, e só destes formatos: com os dois
 * limites juntos os mesmos arquivos ficam em 20 MB.
 */
const FAIXAS_MAXIMAS = "4";
const DECODIFICADORES_DA_FALA = "opus,vorbis,aac,mp3,mp3float";

/** O que as telas gravam (webm no Chrome e no Android, mp4 no Safari, ogg no Firefox), mais mp3 e aac. */
export function formatoDaFala(bytes: Uint8Array): "matroska" | "mov" | "ogg" | "mp3" | "aac" | null {
  if (bytes.byteLength < 12) return null;
  const [a, b, c, d] = bytes;
  if (a === 0x1a && b === 0x45 && c === 0xdf && d === 0xa3) return "matroska";
  if (comecaComoMp4OuMov(bytes)) return "mov";
  const abertura = String.fromCharCode(a, b, c, d);
  if (abertura === "OggS") return "ogg";
  if (abertura.startsWith("ID3")) return "mp3";
  // Os dois começam com os bits de sincronismo; o AAC (ADTS) tem a "camada" zerada, o MP3 não.
  if (a === 0xff && (b & 0xf6) === 0xf0) return "aac";
  if (a === 0xff && (b & 0xe0) === 0xe0 && (b & 0x06) !== 0) return "mp3";
  return null;
}

function cabecalhoWav(bytesDeSom: number): Buffer {
  const cabecalho = Buffer.alloc(44);
  cabecalho.write("RIFF", 0);
  cabecalho.writeUInt32LE(36 + bytesDeSom, 4);
  cabecalho.write("WAVEfmt ", 8);
  cabecalho.writeUInt32LE(16, 16);
  cabecalho.writeUInt16LE(1, 20); // PCM
  cabecalho.writeUInt16LE(1, 22); // um canal
  cabecalho.writeUInt32LE(AMOSTRAS_POR_SEGUNDO, 24);
  cabecalho.writeUInt32LE(BYTES_POR_SEGUNDO, 28);
  cabecalho.writeUInt16LE(2, 32);
  cabecalho.writeUInt16LE(16, 34);
  cabecalho.write("data", 36);
  cabecalho.writeUInt32LE(bytesDeSom, 40);
  return cabecalho;
}

/** O ffmpeg lê um arquivo de quem está do outro lado: recebe só o que precisa para rodar, nunca as chaves que o aplicativo tem no ambiente. */
function ambienteDoFfmpeg(): NodeJS.ProcessEnv {
  const { PATH, SystemRoot } = process.env;
  // O tipo do Next exige `NODE_ENV`, que o ffmpeg não usa.
  return { PATH, ...(SystemRoot ? { SystemRoot } : {}) } as unknown as NodeJS.ProcessEnv;
}

/**
 * Decodifica o primeiro áudio do arquivo até um segundo além do limite (o bastante para saber que passou, sem decodificar horas) e devolve o
 * WAV com a duração contada em amostras. `asetpts` refaz o relógio pelas amostras: um salto no relógio do arquivo não esconde nem inventa som.
 */
export async function decodificarFala(
  caminho: string,
  bytes: Uint8Array,
  limiteSegundos: number,
  /** `marca` é de quem é o áudio: o processo decodifica poucos de cada vez, um por marca (`lib/vagas-de-decodificacao.ts`). */
  { marca, prazoMs = LIMITE_DA_DECODIFICACAO_MS, esperaMs }: { marca: number; prazoMs?: number; esperaMs?: number },
): Promise<{ wav: Buffer; segundos: number }> {
  const formato = formatoDaFala(bytes);
  if (!formato) throw new ErroAudioIlegivel("formato de audio desconhecido");

  const argumentos = [
    ...["-nostdin", "-v", "fatal", "-max_alloc", String(MAIOR_BLOCO_DE_MEMORIA), "-threads", "1"],
    ...["-protocol_whitelist", "file", "-max_streams", FAIXAS_MAXIMAS, "-codec_whitelist", DECODIFICADORES_DA_FALA, "-f", formato, "-i", caminho],
    ...["-map", "0:a:0", "-af", "asetpts=N/SR/TB", "-ac", "1", "-ar", String(AMOSTRAS_POR_SEGUNDO), "-t", String(limiteSegundos + 1)],
    ...["-f", "s16le", "pipe:1"],
  ];

  let som: Buffer;
  try {
    ({ stdout: som } = await comVezDeDecodificar(
      marca,
      () => execFileAsync("ffmpeg", argumentos, { encoding: "buffer", env: ambienteDoFfmpeg(), maxBuffer: (limiteSegundos + 2) * BYTES_POR_SEGUNDO, timeout: prazoMs, killSignal: "SIGKILL" }),
      esperaMs,
    ));
  } catch (erro) {
    if (erro instanceof ErroServidorOcupado) throw erro;
    const falha = erro as { code?: unknown; killed?: boolean; stdout?: Buffer };
    if (falha.killed) throw new ErroDecodificacao("o ffmpeg passou do prazo ao decodificar a fala");
    // Código numérico: o ffmpeg rodou e reclamou do arquivo, e vale o que ele conseguiu ler. Outra coisa (sem ffmpeg, sem memória) é do servidor.
    if (typeof falha.code !== "number") throw new ErroDecodificacao("o ffmpeg nao rodou");
    som = falha.stdout ?? Buffer.alloc(0);
  }

  const segundos = som.byteLength / BYTES_POR_SEGUNDO;
  if (segundos === 0) throw new ErroAudioIlegivel("o arquivo nao tem som que se leia");
  if (segundos > limiteSegundos) throw new ErroAudioLongo(`audio maior que ${limiteSegundos} s`);
  return { wav: Buffer.concat([cabecalhoWav(som.byteLength), som]), segundos };
}
