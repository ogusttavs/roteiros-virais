import { LIMITES_DA_EDICAO } from "@/config/edicao";

/**
 * Achado A2 da auditoria de 26/11/2026: o ffmpeg e o ffprobe adivinham o formato do arquivo, e um texto no formato de lista (`ffconcat`) fazia o ffmpeg abrir o vídeo de outra marca. Toda
 * entrada que veio da pessoa leva estas opções antes do `-i`: o formato é o do MP4 e do MOV (os únicos que o aplicativo aceita), e só o protocolo `file` pode ser aberto (nada de `concat`, `http`,
 * `subfile` nem lista vinda do arquivo). `-max_streams`: o mesmo número de faixas que o envio aceita; um arquivo com centenas gasta memória só para ser aberto (500 faixas: 380 MB).
 * `-ignore_chapters`: a edição não usa capítulos, e ao abrir o ffmpeg cria um registro para cada um (uma faixa de capítulos mentirosa custava 642 MB por abertura). Sem isto ele também
 * esconde os pacotes da faixa de capítulos honesta, que chegava à sondagem como vazia.
 */
export const OPCOES_DE_ENTRADA_SEGURA: readonly string[] = ["-protocol_whitelist", "file", "-f", "mov", "-max_streams", String(LIMITES_DA_EDICAO.faixasMax), "-ignore_chapters", "1"];

/**
 * Para o `ffprobe` de um arquivo da pessoa: lê o cabeçalho e não decodifica. Sem isto ele decodifica um quadro de cada faixa para conhecê-la: 16 faixas de vídeo 8K num arquivo de 1,5 MB usavam
 * 1,2 GB, e o contêiner tem 1,5 GB. `-probesize` no mínimo para a leitura depois do primeiro pacote e vale para todo codec (o VP9 ignora `-skip_frame`); `-max_alloc` segura a tabela de amostras
 * que mente (um arquivo de 14 kB pedia 796 MB). Quando a tabela passa disto o ffmpeg a descarta em silêncio: em vídeo e som a sondagem vê a faixa vazia; nas outras faixas, a contagem declarada no arquivo (`amostras-declaradas.ts`).
 */
export const OPCOES_SO_DO_CABECALHO: readonly string[] = ["-max_alloc", "4194304", "-threads", "1", "-probesize", "32", "-skip_frame", "all"];

/** O maior quadro que o envio aceita, com a folga do arredondamento do codec (na decodificação 1080 pode virar 1088, e o ffmpeg confere o limite com a largura alinhada a 64). */
const PIXELS_MAXIMOS_DO_QUADRO = (LIMITES_DA_EDICAO.ladoMenorMax + 64) * LIMITES_DA_EDICAO.ladoMaiorMax;

/**
 * Para o `ffmpeg` que decodifica o arquivo da pessoa (worker e render): quadro maior que o maior vídeo aceito no envio não é decodificado, e nenhum bloco de memória passa de 16 MB (o maior que um render
 * honesto pede é de uns 9 MB, o do volume). O tamanho precisa ser conferido aqui também porque o envio lê só o cabeçalho: um arquivo pode declarar 1080p e trazer quadros de 4096x4096 dentro (o render de um assim usava 2,7 GB).
 */
export const OPCOES_DE_DECODIFICACAO_SEGURA: readonly string[] = ["-max_alloc", "16777216", "-max_pixels", String(PIXELS_MAXIMOS_DO_QUADRO)];

/** Os quatro primeiros e os quatro seguintes bytes de um MP4 ou MOV: o tamanho da primeira caixa e o nome dela. */
const CAIXAS_DE_ABERTURA = new Set(["ftyp", "moov", "mdat", "wide", "free", "skip"]);

/** Confere pelos primeiros bytes (no mínimo 8) que o arquivo começa como MP4 ou MOV. O que o navegador declarou não vale. */
export function comecaComoMp4OuMov(inicio: Uint8Array): boolean {
  if (inicio.byteLength < 8) return false;
  const nome = String.fromCharCode(inicio[4], inicio[5], inicio[6], inicio[7]);
  return CAIXAS_DE_ABERTURA.has(nome);
}
