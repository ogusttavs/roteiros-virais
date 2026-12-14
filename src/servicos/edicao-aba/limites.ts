/**
 * Os limites da aba Edição, só constantes: o navegador também importa este arquivo (nunca importe aqui nada que fale com o banco, a rede ou o `process.env`).
 *
 * Os de cada vídeo são os da edição de hoje (`config/edicao.ts`, E47), lidos de lá para existir um número só. Os de "vários vídeos por edição" são decisão do Gustavo
 * em 14/12/2026 (pergunta 2 do desenho, opção A): até 5 vídeos e 3 minutos no total.
 */
import { LIMITES_DA_EDICAO, MOTIVO_DO_REFAZER_MAX, REFAZERES_POR_EDICAO } from "@/config/edicao";

export const LIMITES_DA_ABA = {
  /** Quantos vídeos entram numa edição. */
  videosPorEdicao: 5,
  /** A soma das durações dos vídeos de uma edição, em segundos (3 minutos). */
  duracaoTotalMaxS: 180,
  /** Cada vídeo, os mesmos limites da edição de hoje: tamanho, e duração de no mínimo e no máximo. */
  bytesPorVideoMax: LIMITES_DA_EDICAO.bytesMax,
  megasPorVideoMax: LIMITES_DA_EDICAO.megasMax,
  duracaoPorVideoMinS: LIMITES_DA_EDICAO.duracaoMinS,
  duracaoPorVideoMaxS: LIMITES_DA_EDICAO.duracaoMaxS,
  /** Edições novas por marca em cada mês de Brasília. */
  edicoesPorMes: LIMITES_DA_EDICAO.edicoesPorMes,
  /** Quantos pedidos de mudança por texto cada vídeo aceita. Mexer à mão na linha do tempo não conta (pergunta 5 do desenho). */
  ajustesPorVideo: REFAZERES_POR_EDICAO,
  /** O pedido (escrito ou falado) cabe em tantas letras. */
  pedidoMaxCaracteres: MOTIVO_DO_REFAZER_MAX,
  /** A legenda do post, a mesma folha de publicar do roteiro (`LIMITES_DA_LEGENDA`, `config/publicacao.ts`). */
  legendaDoPostMaxCaracteres: 2200,
  /** Na linha do tempo: o trecho nunca fica com menos que isto, e aparar anda neste passo. */
  trechoMinimoS: 1,
  passoDeApararS: 0.5,
  /** A legenda de um trecho cabe em tantas letras (a do desenho). */
  legendaDoTrechoMaxCaracteres: 90,
  /** Quantos trechos a linha do tempo aceita, só para um pedido torto não gerar uma linha sem fim. */
  trechosMax: 200,
} as const;
