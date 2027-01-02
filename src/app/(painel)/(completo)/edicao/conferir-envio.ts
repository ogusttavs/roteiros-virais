/**
 * O envio parou sem dizer se o vídeo chegou (a conexão caiu, ou veio um erro do caminho): antes de dizer qualquer coisa, a tela pergunta ao servidor o que houve com ele (`lerVideoAction`).
 *
 * Uma pergunta por vez e com prazo: o Next enfileira as ações do servidor, então uma pergunta presa não pode ganhar outra por cima (quem chega depois espera a mesma). Só há o que esperar quando o
 * navegador mandou o arquivo inteiro: antes disso o servidor não tem como terminar.
 */
import { unstable_rethrow } from "next/navigation";

import { PRAZO_SEM_BYTES_DO_ENVIO_MS } from "@/config/publicacao";
import type { VideoCompleto } from "@/servicos/edicao-aba/contrato";
import type { CodigoDaEdicao } from "@/textos/edicao";

import type { RespostaDaAcao } from "./resposta";

export const ESPERA_POR_RESPOSTA_MS = 8_000;
const INTERVALO_ENTRE_PERGUNTAS_MS = 3_000;
const PRAZO_DA_CONFERENCIA_MS = 30_000;
/** Depois disto o servidor já desistiu de um envio parado. Até lá, mandar de novo não desfaz o vídeo anterior, que pode estar inteiro. */
export const ENVIO_EM_ABERTO_ATE_MS = PRAZO_SEM_BYTES_DO_ENVIO_MS + 60_000;

export type SituacaoDoEnvio =
  /** `sumiu`: o vídeo não está mais na lista (cancelado em outra tela). `parada`: quem perguntava desistiu (cancelou ou saiu da tela). */
  | { tipo: "chegou" | "recebendo" | "sumiu" | "sem-resposta" | "parada" }
  | { tipo: "falhou"; falha: CodigoDaEdicao | null };

type Leitura = RespostaDaAcao<{ video: VideoCompleto; agora: string }> | undefined;
/** A pergunta que ainda não voltou. */
export type PerguntaEmVoo = { current: { videoId: string; resposta: Promise<Leitura> } | null };

function classificar(lido: Leitura): SituacaoDoEnvio {
  // Sem resposta: o Next está redirecionando.
  if (!lido) return { tipo: "sem-resposta" };
  if (!lido.ok) return { tipo: lido.codigo === "video-nao-achado" ? "sumiu" : "sem-resposta" };
  const { estado, falha } = lido.dado.video;
  if (estado === "enviando") return { tipo: "recebendo" };
  if (estado === "falhou") return { tipo: "falhou", falha };
  return { tipo: "chegou" };
}

/** A resposta, ou `null` se ela não veio no prazo (ou quem perguntava desistiu). */
function comPrazo(resposta: Promise<Leitura>, ms: number, sinal?: AbortSignal): Promise<{ lido: Leitura } | null> {
  return new Promise((resolver, rejeitar) => {
    const desistir = () => acabar(() => resolver(null));
    const relogio = setTimeout(desistir, ms);
    function acabar(entregar: () => void) {
      clearTimeout(relogio);
      sinal?.removeEventListener("abort", desistir);
      entregar();
    }
    resposta.then(
      (lido) => acabar(() => resolver({ lido })),
      (falha: unknown) => acabar(() => rejeitar(falha)),
    );
    if (sinal?.aborted) desistir();
    else sinal?.addEventListener("abort", desistir, { once: true });
  });
}

/** Pergunta uma vez, esperando no máximo `limiteMs`. */
export async function perguntarPeloVideo(emVoo: PerguntaEmVoo, videoId: string, ler: (videoId: string) => Promise<Leitura>, limiteMs: number, sinal?: AbortSignal): Promise<SituacaoDoEnvio> {
  let resposta = emVoo.current?.videoId === videoId ? emVoo.current.resposta : null;
  if (!resposta) {
    const nova = new Promise<Leitura>((resolver) => resolver(ler(videoId)));
    const liberar = () => {
      if (emVoo.current?.resposta === nova) emVoo.current = null;
    };
    emVoo.current = { videoId, resposta: nova };
    nova.then(liberar, liberar);
    resposta = nova;
  }
  try {
    const veio = await comPrazo(resposta, limiteMs, sinal);
    if (sinal?.aborted) return { tipo: "parada" };
    return veio ? classificar(veio.lido) : { tipo: "sem-resposta" };
  } catch (falha) {
    unstable_rethrow(falha);
    return { tipo: sinal?.aborted ? "parada" : "sem-resposta" };
  }
}

/** Falso quando quem esperava desistiu. */
function esperar(ms: number, sinal: AbortSignal): Promise<boolean> {
  return new Promise((resolver) => {
    const desistir = () => {
      clearTimeout(relogio);
      resolver(false);
    };
    const relogio = setTimeout(() => {
      sinal.removeEventListener("abort", desistir);
      resolver(true);
    }, ms);
    if (sinal.aborted) desistir();
    else sinal.addEventListener("abort", desistir, { once: true });
  });
}

/** Pergunta até o servidor dizer o que houve, ou até o prazo. Com o arquivo incompleto, uma resposta basta. */
export async function conferirEnvio({ perguntar, enviouTudo, sinal }: { perguntar: (limiteMs: number) => Promise<SituacaoDoEnvio>; enviouTudo: boolean; sinal: AbortSignal }): Promise<SituacaoDoEnvio> {
  const fim = Date.now() + PRAZO_DA_CONFERENCIA_MS;
  for (;;) {
    const situacao = await perguntar(Math.min(ESPERA_POR_RESPOSTA_MS, fim - Date.now()));
    if (situacao.tipo !== "recebendo" && situacao.tipo !== "sem-resposta") return situacao;
    if (!enviouTudo || Date.now() + INTERVALO_ENTRE_PERGUNTAS_MS >= fim) return situacao;
    if (!(await esperar(INTERVALO_ENTRE_PERGUNTAS_MS, sinal))) return { tipo: "parada" };
  }
}
