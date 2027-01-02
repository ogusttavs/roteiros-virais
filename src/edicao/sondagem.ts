/**
 * E47 PR 2: o que o `ffprobe` diz do vídeo bruto que a pessoa mandou, e se a edição o aceita. `interpretarSondagem` e `recusaDaSondagem` são puras (testadas sem processo); `sondarVideo`
 * chama o `ffprobe` com tempo limite. Nada daqui decodifica a imagem ou o som: só o cabeçalho (`OPCOES_SO_DO_CABECALHO`) e uma passada contando os
 * pacotes de cada faixa, que pega o arquivo cujas tabelas mentem. Onde a contagem de pacotes não alcança, vale a contagem declarada (`amostras-declaradas.ts`).
 *
 * O iPhone grava em pé como 1920x1080 com uma rotação de 90 graus gravada no arquivo (ou 1080x1920 sem rotação, conforme a versão). A imagem que a pessoa vê é a girada; é dela que sai o
 * "1080p" (lado menor) conferido aqui, e é ela que o render vai usar.
 */
import { LIMITES_DA_EDICAO } from "@/config/edicao";
import { executarComLimite, type ExecutorDeProcesso } from "@/jobs/processo";
import type { CodigoDaEdicao } from "@/textos/edicao";

import { lerDeclarado, type Declarado } from "./amostras-declaradas";
import { OPCOES_DE_ENTRADA_SEGURA, OPCOES_SO_DO_CABECALHO } from "./entrada-segura";

export class ErroDeSondagem extends Error {
  constructor(mensagem: string) {
    super(mensagem);
    this.name = "ErroDeSondagem";
  }
}

export type Sondagem = {
  duracaoS: number;
  /** Como a pessoa vê (depois de girar). */
  largura: number;
  altura: number;
  /** A rotação gravada no arquivo: 0, 90, 180 ou 270. */
  rotacao: number;
  temVideo: boolean;
  temAudio: boolean;
  /** Todas as faixas do arquivo (vídeo, som e dados) e quantas delas são de vídeo. */
  faixas?: number;
  faixasDeVideo?: number;
  /** As faixas de vídeo além da principal, sem as capas: a conferência de tamanho vale para todas, porque o ffmpeg abre todas. */
  outrosVideos?: { largura: number; altura: number }[];
  /** Quantas faixas de vídeo (sem as capas) e de som não têm nenhum pacote (o que acontece quando a tabela de amostras mente e é descartada) e o total de pacotes do arquivo. */
  faixasSemDados?: number;
  pacotes?: number;
  /** O tipo de cada faixa, na ordem do arquivo, sem as capas. */
  tipos?: string[];
  /** As amostras declaradas nas faixas que não são de vídeo nem de som e nos fragmentos. */
  amostrasSemConta?: number;
  /** O arquivo tem faixa ou tabela que não dá para conferir. */
  estruturaIlegivel?: boolean;
};

type Fluxo = { codec_type?: string; width?: number; height?: number; duration?: string; tags?: { rotate?: string }; side_data_list?: { rotation?: number }[]; disposition?: { attached_pic?: number }; nb_read_packets?: string };
type SaidaDoFfprobe = { streams?: Fluxo[]; format?: { duration?: string } };

function rotacaoDoFluxo(fluxo: Fluxo): number {
  const lado = fluxo.side_data_list?.find((d) => typeof d.rotation === "number")?.rotation;
  const bruto = lado ?? (fluxo.tags?.rotate !== undefined ? Number(fluxo.tags.rotate) : 0);
  if (!Number.isFinite(bruto)) return 0;
  // O ffprobe novo dá -90 para "gire 90 no sentido horário"; o antigo dava 90 em tags.rotate. Para o tamanho da imagem só importa se é de lado.
  return ((Math.round(bruto / 90) * 90) % 360 + 360) % 360;
}

/** Lê o JSON do `ffprobe -print_format json -show_format -show_streams`. Lança `ErroDeSondagem` se não é um JSON que o ffprobe devolveria. */
export function interpretarSondagem(saida: string): Sondagem {
  let dados: SaidaDoFfprobe;
  try {
    dados = JSON.parse(saida) as SaidaDoFfprobe;
  } catch {
    throw new ErroDeSondagem("o ffprobe nao devolveu um JSON");
  }
  const fluxos = Array.isArray(dados.streams) ? dados.streams : [];
  const deVideo = fluxos.filter((f) => f.codec_type === "video");
  const semCapas = fluxos.filter((f) => f.disposition?.attached_pic !== 1);
  // A capa (`attached_pic`) conta como faixa, mas não é o vídeo.
  const [video, ...outros] = deVideo.filter((f) => f.disposition?.attached_pic !== 1 && Number.isFinite(f.width) && Number.isFinite(f.height));
  const pacotesPorFaixa = fluxos.map((f) => Number(f.nb_read_packets) || 0);
  const contagem = {
    faixas: fluxos.length,
    faixasDeVideo: deVideo.length,
    outrosVideos: outros.map((f) => ({ largura: f.width as number, altura: f.height as number })),
    // Vazia só acusa em vídeo e som: num arquivo honesto a faixa de dados pode ser vazia.
    faixasSemDados: semCapas.filter((f) => (f.codec_type === "video" || f.codec_type === "audio") && !Number(f.nb_read_packets)).length,
    pacotes: pacotesPorFaixa.reduce((soma, n) => soma + n, 0),
    tipos: semCapas.map((f) => f.codec_type ?? ""),
  };
  const temAudio = fluxos.some((f) => f.codec_type === "audio");
  const duracao = Number(dados.format?.duration ?? video?.duration);
  if (!Number.isFinite(duracao) || duracao <= 0) {
    if (!video) return { duracaoS: 0, largura: 0, altura: 0, rotacao: 0, temVideo: false, temAudio, ...contagem };
    throw new ErroDeSondagem("o ffprobe nao devolveu uma duracao valida");
  }
  if (!video) return { duracaoS: duracao, largura: 0, altura: 0, rotacao: 0, temVideo: false, temAudio, ...contagem };
  const rotacao = rotacaoDoFluxo(video);
  const deLado = rotacao === 90 || rotacao === 270;
  const largura = deLado ? (video.height as number) : (video.width as number);
  const altura = deLado ? (video.width as number) : (video.height as number);
  return { duracaoS: duracao, largura, altura, rotacao, temVideo: true, temAudio, ...contagem };
}

/**
 * O que o arquivo declara onde a contagem de pacotes não alcança. Vídeo e som são conferidos por ela (tabela descartada aparece como faixa vazia); nas outras faixas e nos fragmentos só a
 * contagem declarada mostra a mentira. Faixa que o ffprobe vê e a leitura não (ou o contrário) deixa o arquivo sem conferência.
 */
export function conferirDeclarado(declarado: Declarado, tipos: readonly string[]): { amostrasSemConta: number; estruturaIlegivel: boolean } {
  const semConta = declarado.faixas.reduce((soma, amostras, i) => (tipos[i] === "video" || tipos[i] === "audio" ? soma : soma + amostras), declarado.soltas);
  return { amostrasSemConta: semConta, estruturaIlegivel: declarado.ilegivel || declarado.faixas.length !== tipos.length };
}

/** O motivo (a frase está em `textos/edicao.ts`) de a edição não aceitar este vídeo, ou `null` se ele serve. */
export function recusaDaSondagem(s: Sondagem): CodigoDaEdicao | null {
  if (!s.temVideo) return "sem-video";
  // Antes de o worker e o render abrirem: arquivo com faixas demais, vídeo ou som sem dado nenhum ou amostras demais não é de um celular.
  if ((s.faixas ?? 0) > LIMITES_DA_EDICAO.faixasMax || (s.faixasDeVideo ?? 0) > LIMITES_DA_EDICAO.faixasDeVideoMax) return "nao-abriu";
  if ((s.faixasSemDados ?? 0) > 0 || (s.pacotes ?? 0) > LIMITES_DA_EDICAO.pacotesMax) return "nao-abriu";
  if (s.estruturaIlegivel || (s.amostrasSemConta ?? 0) > LIMITES_DA_EDICAO.pacotesMax) return "nao-abriu";
  if (s.duracaoS > LIMITES_DA_EDICAO.duracaoMaxS + LIMITES_DA_EDICAO.duracaoToleranciaS) return "longo";
  if (s.duracaoS < LIMITES_DA_EDICAO.duracaoMinS) return "curto";
  const grande = (v: { largura: number; altura: number }) => Math.min(v.largura, v.altura) > LIMITES_DA_EDICAO.ladoMenorMax || Math.max(v.largura, v.altura) > LIMITES_DA_EDICAO.ladoMaiorMax;
  if ([s, ...(s.outrosVideos ?? [])].some(grande)) return "qualidade-alta";
  if (!s.temAudio) return "sem-som";
  return null;
}

export function argumentosDoFfprobe(caminho: string): string[] {
  return ["-v", "error", ...OPCOES_DE_ENTRADA_SEGURA, ...OPCOES_SO_DO_CABECALHO, "-count_packets", "-print_format", "json", "-show_format", "-show_streams", caminho];
}

const LIMITE_DO_FFPROBE_MS = 30_000;

/** Roda o `ffprobe` no arquivo e lê o que ele declara. `executar` e `ler` só existem para o teste trocar o processo e a leitura. Qualquer falha vira `ErroDeSondagem` (a mensagem nunca leva o caminho do arquivo). */
export async function sondarVideo(caminho: string, executar?: ExecutorDeProcesso, ler: typeof lerDeclarado = lerDeclarado): Promise<Sondagem> {
  let saida: string;
  try {
    ({ stdout: saida } = await executarComLimite("ffprobe", argumentosDoFfprobe(caminho), LIMITE_DO_FFPROBE_MS, executar));
  } catch (erro) {
    throw new ErroDeSondagem(erro instanceof Error && erro.name === "ErroTempoLimite" ? "o ffprobe demorou demais" : "o ffprobe nao conseguiu abrir o arquivo");
  }
  const sondagem = interpretarSondagem(saida);
  let declarado: Declarado;
  try {
    declarado = await ler(caminho);
  } catch {
    throw new ErroDeSondagem("nao foi possivel ler as caixas do arquivo");
  }
  return { ...sondagem, ...conferirDeclarado(declarado, sondagem.tipos ?? []) };
}
