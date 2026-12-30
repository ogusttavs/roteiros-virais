/**
 * O ELO DO ENVIO DOS ARQUIVOS: o navegador manda o vídeo da pessoa ao servidor. Fica isolado aqui para o back-infra (PRs 3 a 7 do plano do editor) trocar o corpo de `enviarVideos`
 * pelo envio de verdade (hoje o da edição de hoje é `PUT /api/edicao/<id>/video`, com `XMLHttpRequest` para ter o andamento) sem mexer em tela nenhuma.
 *
 * ENQUANTO ISSO, o envio é SIMULADO: anda de 0 a 100 por vídeo com a mesma forma do real (andamento por vídeo, cancelável) e não manda nada para lugar nenhum.
 * A tela só deixa chegar aqui quando o serviço diz que dá para enviar (`contexto.podeEnviar`), e o serviço de exemplo é o único que diz sim hoje.
 */

export type ArquivoParaEnviar = { chave: string; arquivo: File };

export type ResultadoDoEnvio = { ok: true } | { ok: false; motivo: "cancelado" | "rede" };

type Pedido = {
  videoId: string;
  arquivos: ArquivoParaEnviar[];
  /** Chamado a cada passo: o vídeo (pela ordem em `arquivos`) e quanto dele já foi, de 0 a 100. */
  aoProgredir: (indice: number, porcento: number) => void;
  sinal: AbortSignal;
};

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

/** O envio de mentira: um vídeo por vez, de 0 a 100, parando na hora se a pessoa cancelar. */
export async function enviarVideos({ arquivos, aoProgredir, sinal }: Pedido): Promise<ResultadoDoEnvio> {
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

/** Quanto dura o vídeo, lido pelo próprio navegador (só os metadados, sem carregar o arquivo inteiro). `null` se ele não conseguiu ler. */
export function lerDuracaoDoVideo(arquivo: File): Promise<number | null> {
  return new Promise((resolver) => {
    const endereco = URL.createObjectURL(arquivo);
    const video = document.createElement("video");
    let terminou = false;
    const limite = setTimeout(() => terminar(null), 15000);

    function terminar(duracao: number | null) {
      if (terminou) return;
      terminou = true;
      clearTimeout(limite);
      video.removeAttribute("src");
      video.load();
      URL.revokeObjectURL(endereco);
      resolver(duracao !== null && Number.isFinite(duracao) && duracao > 0 ? duracao : null);
    }

    video.preload = "metadata";
    video.muted = true;
    video.onloadedmetadata = () => terminar(video.duration);
    video.onerror = () => terminar(null);
    video.src = endereco;
  });
}
