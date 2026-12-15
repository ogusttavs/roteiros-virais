import type { CodigoDaEdicao } from "@/textos/edicao";

import type { ContextoDoNovoVideo, MotivoDeIndisponivel, PedidoDeNovoVideo } from "./contrato";
import { LIMITES_DA_ABA } from "./limites";

/**
 * A lógica do "Novo vídeo", sem tela: o que a pessoa já escolheu (o rascunho), por que o botão "Enviar para editar" ainda está apagado e como o rascunho vira o pedido ao servidor.
 * Fica fora do componente para ter teste direto; a tela só desenha e chama estas funções. Nada aqui escreve frase: devolve códigos e a tela (e `textos/edicao-aba.ts`) escolhe as palavras.
 */

/** Um vídeo que a pessoa escolheu no aparelho. `lendo` enquanto o navegador ainda não disse quanto ele dura. */
export type ArquivoEscolhido = { chave: string; nome: string; bytes: number; duracaoS: number | null; lendo: boolean };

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

/** Começa com "Deixar com a gente" marcado (o caminho mais curto, decisão D6 do desenho) e o roteiro de hoje ligado, se houver. */
export function rascunhoInicial(contexto: ContextoDoNovoVideo): Rascunho {
  const primeiro = contexto.roteiros[0] ?? null;
  return {
    videos: [],
    usarRoteiro: primeiro !== null,
    roteiroId: primeiro?.id ?? null,
    jeito: "nada",
    texto: "",
    fala: "",
    referencia: "link",
    link: "",
    arquivoDeReferencia: null,
    referenciaDoSetor: null,
  };
}

/** O que a escolha de um arquivo recusa antes mesmo de ler: não é vídeo, está vazio ou passa do tamanho. As frases são as da edição de hoje. */
export function avaliarArquivo(arquivo: { type: string; size: number }): CodigoDaEdicao | null {
  if (!arquivo.type.startsWith("video/")) return "arquivo-tipo";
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

/** Põe os vídeos novos no fim da lista, até o limite de vídeos por edição. O que passar do limite fica de fora e a recusa avisa. */
export function adicionarVideos(rascunho: Rascunho, novos: ArquivoEscolhido[]): ResultadoDeAdicionar {
  const vaga = Math.max(0, LIMITES_DA_ABA.videosPorEdicao - rascunho.videos.length);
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

/** Os vídeos juntos passam do limite de minutos? Só conta os que já foram lidos. */
export function passouDosMinutos(videos: ArquivoEscolhido[]): boolean {
  return somaDasDuracoes(videos) > LIMITES_DA_ABA.duracaoTotalMaxS;
}

/** O que falta para o botão acender. A tela mostra a frase de cada um embaixo do botão apagado. */
export type MotivoDoBotao =
  | { tipo: "servidor"; motivo: MotivoDeIndisponivel }
  | { tipo: "falta"; falta: "videos" | "lendo" | "minutos" | "texto" | "fala" | "link" | "arquivo-de-referencia" | "referencia-do-setor" };

export function motivoDoBotao(rascunho: Rascunho, contexto: ContextoDoNovoVideo): MotivoDoBotao | null {
  if (!contexto.podeEnviar.disponivel) return { tipo: "servidor", motivo: contexto.podeEnviar.motivo };
  if (rascunho.videos.length === 0) return { tipo: "falta", falta: "videos" };
  if (algumLendo(rascunho.videos)) return { tipo: "falta", falta: "lendo" };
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
  const roteiroId = rascunho.usarRoteiro && contexto.roteiros.some((r) => r.id === rascunho.roteiroId) ? rascunho.roteiroId : null;
  const videos = rascunho.videos.map((v) => ({ nome: v.nome, duracaoS: v.duracaoS, bytes: v.bytes }));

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
