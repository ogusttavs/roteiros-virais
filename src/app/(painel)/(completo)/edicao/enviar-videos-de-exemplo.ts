/**
 * O ENVIO DE MENTIRA, só do serviço de exemplo (`EDICAO_ABA_EXEMPLO`, fora de produção): anda de 0 a 100 por vídeo com a mesma forma do envio de verdade (andamento por vídeo, cancelável) e não
 * manda nada para lugar nenhum. O envio de verdade é `enviar-videos.ts`; quem escolhe é o "Novo vídeo", pelo `deExemplo`.
 */
import type { PedidoDeEnvio, ResultadoDoEnvio } from "./enviar-videos";

const PASSO_MS = 140;
const SALTO_DO_PASSO = 14;

function esperar(ms: number, sinal: AbortSignal): Promise<void> {
  return new Promise((resolver) => {
    if (sinal.aborted) return resolver();
    const id = setTimeout(done, ms);
    function done() {
      sinal.removeEventListener("abort", done);
      clearTimeout(id);
      resolver();
    }
    sinal.addEventListener("abort", done, { once: true });
  });
}

/** Um vídeo por vez, de 0 a 100, parando na hora se a pessoa cancelar. */
export async function enviarVideosDeExemplo({ arquivos, aoProgredir, sinal }: PedidoDeEnvio): Promise<ResultadoDoEnvio> {
  for (let indice = 0; indice < arquivos.length; indice += 1) {
    let porcento = 0;
    aoProgredir(indice, 0);
    while (porcento < 100) {
      await esperar(PASSO_MS, sinal);
      if (sinal.aborted) return { ok: false, motivo: "cancelado" };
      porcento = Math.min(100, porcento + SALTO_DO_PASSO);
      aoProgredir(indice, porcento);
    }
  }
  return { ok: true };
}
