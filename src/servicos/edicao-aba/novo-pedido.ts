import { LIMITES_DA_EDICAO } from "@/config/edicao";
import { tipoDeVideoAceito } from "@/config/publicacao";
import type { CodigoDaEdicao } from "@/textos/edicao";

import type { ContextoDoNovoVideo, MotivoDeIndisponivel, PedidoDeNovoVideo } from "./contrato";
import { LIMITES_DA_ABA } from "./limites";

/**
 * A lógica do "Novo vídeo", sem tela: o que a pessoa já escolheu (o rascunho), por que o botão "Enviar para editar" ainda está apagado e como o rascunho vira o pedido ao servidor.
 * Fica fora do componente para ter teste direto; a tela só desenha e chama estas funções. Nada aqui escreve frase: devolve códigos e a tela (e `textos/edicao-aba.ts`) escolhe as palavras.
 */

/** Um vídeo que a pessoa escolheu no aparelho. `lendo` enquanto o navegador ainda não disse quanto ele dura; `tipo` é o `File.type` como o navegador dá (vai no pedido; quem decide é o servidor). */
export type ArquivoEscolhido = { chave: string; nome: string; bytes: number; duracaoS: number | null; lendo: boolean; tipo?: string };

export type JeitoNaTela = "referencia" | "falar" | "escrever" | "nada";
export type TipoDeReferencia = "link" | "arquivo" | "setor";

export type Rascunho = {
  videos: ArquivoEscolhido[];
  usarRoteiro: boolean;
  roteiroId: number | null;
  jeito: JeitoNaTela;
  /** O que a pessoa escreveu e o que ela falou ficam em campos separados: trocar de jeito não apaga o outro. */
  texto: string;
  fala: string;
  referencia: TipoDeReferencia;
  link: string;
  arquivoDeReferencia: ArquivoEscolhido | null;
  referenciaDoSetor: string | null;
};

/** Começa com "Deixar com a gente" marcado (o caminho mais curto, decisão D6 do desenho) e o roteiro de hoje ligado, se houver. Só um jeito que o servidor aceita. */
export function rascunhoInicial(contexto: ContextoDoNovoVideo): Rascunho {
  const primeiro = contexto.roteiros[0] ?? null;
  const { jeitos } = contexto.ligado;
  return {
    videos: [],
    usarRoteiro: primeiro !== null,
    roteiroId: primeiro?.id ?? null,
    jeito: jeitos.includes("nada") ? "nada" : (jeitos[0] ?? "nada"),
    texto: "",
    fala: "",
    referencia: "link",
    link: "",
    arquivoDeReferencia: null,
    referenciaDoSetor: null,
  };
}

/** O que a escolha de um arquivo recusa antes mesmo de ler: o tipo que o servidor não aceita, o vazio e o que passa do tamanho. As frases são as da edição de hoje. */
export function avaliarArquivo(arquivo: { type: string; size: number; name?: string }): CodigoDaEdicao | null {
  if (!tipoDeVideoAceito(arquivo.type, arquivo.name)) return "arquivo-tipo";
  if (arquivo.size <= 0) return "arquivo-vazio";
  if (arquivo.size > LIMITES_DA_ABA.bytesPorVideoMax) return "arquivo-grande";
  return null;
}

export function somaDasDuracoes(videos: ArquivoEscolhido[]): number {
  return videos.reduce((soma, v) => soma + (v.duracaoS ?? 0), 0);
}

export function algumLendo(videos: ArquivoEscolhido[]): boolean {
  return videos.some((v) => v.lendo);
}

export type ResultadoDeAdicionar = { rascunho: Rascunho; recusa: "videos-demais" | null };

/**
 * Põe os vídeos novos no fim da lista, até o limite de vídeos por edição (o que o servidor aceita). O que passar do limite fica de fora e a recusa avisa.
 * Com um vídeo por vez, escolher de novo troca o arquivo.
 */
export function adicionarVideos(rascunho: Rascunho, novos: ArquivoEscolhido[], maximo: number = LIMITES_DA_ABA.videosPorEdicao): ResultadoDeAdicionar {
  if (maximo === 1 && novos.length > 0) return { rascunho: { ...rascunho, videos: [novos[0]!] }, recusa: novos.length > 1 ? "videos-demais" : null };
  const vaga = Math.max(0, maximo - rascunho.videos.length);
  const cabem = novos.slice(0, vaga);
  return { rascunho: { ...rascunho, videos: [...rascunho.videos, ...cabem] }, recusa: cabem.length < novos.length ? "videos-demais" : null };
}

export function tirarVideo(rascunho: Rascunho, chave: string): Rascunho {
  return { ...rascunho, videos: rascunho.videos.filter((v) => v.chave !== chave) };
}

/** Guarda a duração que o navegador leu (ou `null`, se não conseguiu): o vídeo deixa de estar "lendo". */
export function registrarDuracao(rascunho: Rascunho, chave: string, duracaoS: number | null): Rascunho {
  return { ...rascunho, videos: rascunho.videos.map((v) => (v.chave === chave ? { ...v, duracaoS, lendo: false } : v)) };
}

/** A folga do servidor para o tamanho do vídeo: o iPhone grava "3 minutos" como 180,03 s. */
const TOLERANCIA_S = LIMITES_DA_EDICAO.duracaoToleranciaS;

/** Os vídeos juntos passam do limite de minutos? Só conta os que já foram lidos. Um vídeo só tem a mesma folga do servidor. */
export function passouDosMinutos(videos: ArquivoEscolhido[]): boolean {
  const folga = videos.length === 1 ? TOLERANCIA_S : 0;
  return somaDasDuracoes(videos) > LIMITES_DA_ABA.duracaoTotalMaxS + folga;
}

/** O que falta para o botão acender. A tela mostra a frase de cada um embaixo do botão apagado. */
export type MotivoDoBotao =
  | { tipo: "servidor"; motivo: MotivoDeIndisponivel }
  | { tipo: "falta"; falta: "roteiro" | "videos" | "lendo" | "curto" | "longo" | "minutos" | "texto" | "fala" | "link" | "arquivo-de-referencia" | "referencia-do-setor" };

/**
 * O roteiro que vai no pedido. Quando o servidor exige um, é sempre um dos de hoje (o escolhido, ou o primeiro); quando não exige, só o que a pessoa deixou ligado. Nunca um id que o
 * servidor não ofereceu.
 */
export function roteiroDoPedido(rascunho: Rascunho, contexto: ContextoDoNovoVideo): number | null {
  const escolhido = contexto.roteiros.find((r) => r.id === rascunho.roteiroId);
  if (contexto.ligado.roteiroObrigatorio) return (escolhido ?? contexto.roteiros[0])?.id ?? null;
  return rascunho.usarRoteiro && escolhido ? escolhido.id : null;
}

export function motivoDoBotao(rascunho: Rascunho, contexto: ContextoDoNovoVideo): MotivoDoBotao | null {
  if (!contexto.podeEnviar.disponivel) return { tipo: "servidor", motivo: contexto.podeEnviar.motivo };
  // Sem roteiro de hoje e com o roteiro obrigatório, escolher o vídeo não adianta: a frase diz isso antes.
  if (contexto.ligado.roteiroObrigatorio && contexto.roteiros.length === 0) return { tipo: "falta", falta: "roteiro" };
  if (rascunho.videos.length === 0) return { tipo: "falta", falta: "videos" };
  if (algumLendo(rascunho.videos)) return { tipo: "falta", falta: "lendo" };
  if (rascunho.videos.some((v) => v.duracaoS !== null && v.duracaoS < LIMITES_DA_ABA.duracaoPorVideoMinS)) return { tipo: "falta", falta: "curto" };
  if (rascunho.videos.some((v) => v.duracaoS !== null && v.duracaoS > LIMITES_DA_ABA.duracaoPorVideoMaxS + TOLERANCIA_S)) return { tipo: "falta", falta: "longo" };
  if (passouDosMinutos(rascunho.videos)) return { tipo: "falta", falta: "minutos" };
  switch (rascunho.jeito) {
    case "escrever":
      return rascunho.texto.trim() ? null : { tipo: "falta", falta: "texto" };
    case "falar":
      return rascunho.fala.trim() ? null : { tipo: "falta", falta: "fala" };
    case "referencia":
      if (rascunho.referencia === "link") return rascunho.link.trim() ? null : { tipo: "falta", falta: "link" };
      if (rascunho.referencia === "arquivo") return rascunho.arquivoDeReferencia ? null : { tipo: "falta", falta: "arquivo-de-referencia" };
      return rascunho.referenciaDoSetor ? null : { tipo: "falta", falta: "referencia-do-setor" };
    case "nada":
      return null;
  }
}

/** O rascunho pronto vira o pedido. Devolve `null` se ainda falta alguma coisa (o botão está apagado). Só vão os dados dos vídeos, nunca o arquivo: o envio é outro passo. */
export function montarPedido(rascunho: Rascunho, contexto: ContextoDoNovoVideo): PedidoDeNovoVideo | null {
  if (motivoDoBotao(rascunho, contexto) !== null) return null;
  const maximo = LIMITES_DA_ABA.pedidoMaxCaracteres;
  const roteiroId = roteiroDoPedido(rascunho, contexto);
  const videos = rascunho.videos.map((v) => ({ nome: v.nome, duracaoS: v.duracaoS, bytes: v.bytes, ...(v.tipo ? { tipo: v.tipo } : {}) }));

  switch (rascunho.jeito) {
    case "nada":
      return { videos, roteiroId, pedido: { jeito: "nada" } };
    case "escrever":
      return { videos, roteiroId, pedido: { jeito: "escrever", texto: rascunho.texto.trim().slice(0, maximo) } };
    case "falar":
      return { videos, roteiroId, pedido: { jeito: "falar", texto: rascunho.fala.trim().slice(0, maximo) } };
    case "referencia": {
      if (rascunho.referencia === "link") return { videos, roteiroId, pedido: { jeito: "referencia", origem: { tipo: "link", url: rascunho.link.trim() } } };
      if (rascunho.referencia === "arquivo" && rascunho.arquivoDeReferencia) {
        const a = rascunho.arquivoDeReferencia;
        return { videos, roteiroId, pedido: { jeito: "referencia", origem: { tipo: "arquivo", arquivo: { nome: a.nome, duracaoS: a.duracaoS, bytes: a.bytes } } } };
      }
      if (rascunho.referenciaDoSetor) return { videos, roteiroId, pedido: { jeito: "referencia", origem: { tipo: "setor", referenciaId: rascunho.referenciaDoSetor } } };
      return null;
    }
  }
}
