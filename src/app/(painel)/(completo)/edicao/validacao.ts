import { z } from "zod";

import { LIMITES_DA_ABA } from "@/servicos/edicao-aba/limites";

/**
 * O que chega do navegador numa ação da aba Edição nunca é confiado: cada entrada passa por aqui antes de chegar ao serviço. Aqui só se confere a FORMA (tipo, tamanho); os limites do produto (quantos
 * vídeos, quantos minutos, quantos ajustes) são do serviço, que devolve a recusa com a frase certa. Campo que não está no esquema é jogado fora.
 */

/** Um id de vídeo é texto curto. Qualquer outra coisa é tratada como vídeo que não existe. */
const ID_DO_VIDEO_MAX = 80;
/** Um texto que a pessoa escreveu ou falou, no máximo. O limite do produto é bem menor (300); isto só impede um corpo gigante de seguir adiante. */
export const TEXTO_MAX_ACEITO = 10_000;

const idDoVideo = z.string().trim().min(1).max(ID_DO_VIDEO_MAX);

export function lerIdDoVideo(valor: unknown): string | null {
  const lido = idDoVideo.safeParse(valor);
  return lido.success ? lido.data : null;
}

const arquivo = z.object({
  nome: z.string().max(300),
  duracaoS: z.number().nonnegative().nullable(),
  bytes: z.number().int().nonnegative(),
  // O que o navegador diz do arquivo (`File.type`). Quando vem, só MP4 ou MOV passam no pedido (vazio ou ausente, vale a extensão); o conteúdo de verdade são os bytes do envio que decidem.
  tipo: z.string().max(100).optional(),
});

const origemDaReferencia = z.discriminatedUnion("tipo", [
  z.object({ tipo: z.literal("link"), url: z.string().max(2000) }),
  z.object({ tipo: z.literal("arquivo"), arquivo }),
  z.object({ tipo: z.literal("setor"), referenciaId: z.string().max(ID_DO_VIDEO_MAX) }),
]);

const jeitoDePedir = z.discriminatedUnion("jeito", [
  z.object({ jeito: z.literal("nada") }),
  z.object({ jeito: z.literal("escrever"), texto: z.string().max(TEXTO_MAX_ACEITO) }),
  z.object({ jeito: z.literal("falar"), texto: z.string().max(TEXTO_MAX_ACEITO) }),
  z.object({ jeito: z.literal("referencia"), origem: origemDaReferencia }),
]);

export const pedidoDeNovoVideoSchema = z.object({
  videos: z.array(arquivo).max(50),
  roteiroId: z.number().int().positive().nullable(),
  pedido: jeitoDePedir,
});

export const pedidoDePostarSchema = z.object({
  onde: z.enum(["reels", "story"]),
  legenda: z.string().max(LIMITES_DA_ABA.legendaDoPostMaxCaracteres),
});

const fonteDaLinha = z.object({
  id: z.string().max(ID_DO_VIDEO_MAX),
  numero: z.number().int().positive(),
  duracao: z.number().positive(),
  temAudio: z.boolean(),
  capaUrl: z.string().max(2000).nullable(),
});

const clipeDaLinha = z.object({
  id: z.string().max(ID_DO_VIDEO_MAX),
  fonte: z.string().max(ID_DO_VIDEO_MAX),
  entrada: z.number(),
  saida: z.number(),
  inicio: z.number(),
  volume: z.number(),
  mudo: z.boolean(),
  legenda: z.string().max(LIMITES_DA_ABA.legendaDoTrechoMaxCaracteres),
});

/** A forma da linha do tempo. Se os números fazem sentido (trecho de pelo menos 1 segundo, dentro do vídeo de origem, um atrás do outro) quem confere é `validarLinha`, no serviço. */
export const linhaDoTempoSchema = z.object({
  fontes: z.array(fonteDaLinha).max(LIMITES_DA_ABA.videosPorEdicao + 5),
  clipes: z.array(clipeDaLinha).max(LIMITES_DA_ABA.trechosMax),
  estiloDaLegenda: z.object({
    tamanho: z.number(),
    cor: z.string().max(20),
    caixaAlta: z.boolean(),
    posicao: z.object({ vertical: z.enum(["topo", "meio", "base"]) }),
  }),
});

export const revisaoSchema = z.number().int().nonnegative();
