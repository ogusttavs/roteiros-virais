/**
 * O ELO DO ENVIO DOS ARQUIVOS: o navegador manda o vídeo da pessoa ao servidor (`PUT /api/edicao-aba/<id>/video`, o arquivo como corpo do pedido) com `XMLHttpRequest`, que é o único jeito de ter o
 * andamento de verdade. O id é o público que o `criar` devolveu. O envio de mentira do exemplo fica em `enviar-videos-de-exemplo.ts`, com a mesma forma.
 *
 * O servidor aceita UM arquivo por vídeo (`contexto.ligado.videosPorEdicao`); a lista fica na forma do pedido para os dois envios serem trocáveis.
 */

export type ArquivoParaEnviar = { chave: string; arquivo: File };

export type ResultadoDoEnvio =
  | { ok: true }
  | { ok: false; motivo: "cancelado" }
  /** A conexão caiu. `enviouTudo`: o navegador já tinha mandado o arquivo inteiro, e o servidor pode tê-lo recebido; antes disso ele não tem como ter. */
  | { ok: false; motivo: "rede"; enviouTudo: boolean }
  /**
   * O servidor, ou quem está no meio do caminho, respondeu e recusou. `codigo` e `erro` vêm do corpo da resposta, quando ele é o do aplicativo (401, 402 e 403 não têm código). `enviouTudo` como na
   * rede que cai: um erro do proxy pode chegar com o vídeo inteiro no servidor.
   */
  | { ok: false; motivo: "recusado"; status: number; codigo: string | null; erro: string | null; enviouTudo: boolean };

export type PedidoDeEnvio = {
  videoId: string;
  arquivos: ArquivoParaEnviar[];
  /** Chamado a cada passo: o vídeo (pela ordem em `arquivos`) e quanto dele já foi, de 0 a 100. */
  aoProgredir: (indice: number, porcento: number) => void;
  sinal: AbortSignal;
};

function lerCorpo(texto: string): { codigo: string | null; erro: string | null } {
  try {
    const corpo = JSON.parse(texto) as { codigo?: unknown; erro?: unknown } | null;
    return { codigo: typeof corpo?.codigo === "string" ? corpo.codigo : null, erro: typeof corpo?.erro === "string" ? corpo.erro : null };
  } catch {
    // Uma resposta que não é a do aplicativo (o proxy recusando o tamanho devolve uma página).
    return { codigo: null, erro: null };
  }
}

export function enviarVideos({ videoId, arquivos, aoProgredir, sinal }: PedidoDeEnvio): Promise<ResultadoDoEnvio> {
  const [primeiro, ...outros] = arquivos;
  if (!primeiro || outros.length > 0) return Promise.resolve({ ok: false, motivo: "recusado", status: 409, codigo: "videos-demais", erro: null, enviouTudo: false });
  if (sinal.aborted) return Promise.resolve({ ok: false, motivo: "cancelado" });

  return new Promise((resolver) => {
    const xhr = new XMLHttpRequest();
    const parar = () => xhr.abort();
    const terminar = (resultado: ResultadoDoEnvio) => {
      sinal.removeEventListener("abort", parar);
      resolver(resultado);
    };

    xhr.open("PUT", `/api/edicao-aba/${encodeURIComponent(videoId)}/video`);
    xhr.setRequestHeader("Content-Type", primeiro.arquivo.type || "video/mp4");
    let enviouTudo = false;
    xhr.upload.onprogress = (evento) => {
      if (!evento.lengthComputable || evento.total <= 0) return;
      if (evento.loaded >= evento.total) enviouTudo = true;
      // Só vai a 100 quando o servidor confirma: até lá ele ainda confere o arquivo.
      aoProgredir(0, Math.min(99, Math.floor((evento.loaded / evento.total) * 100)));
    };
    xhr.upload.onload = () => {
      enviouTudo = true;
    };
    xhr.onload = () => {
      if (xhr.status >= 200 && xhr.status < 300) {
        aoProgredir(0, 100);
        return terminar({ ok: true });
      }
      terminar({ ok: false, motivo: "recusado", status: xhr.status, enviouTudo, ...lerCorpo(xhr.responseText) });
    };
    xhr.onerror = () => terminar({ ok: false, motivo: "rede", enviouTudo });
    xhr.ontimeout = () => terminar({ ok: false, motivo: "rede", enviouTudo });
    xhr.onabort = () => terminar({ ok: false, motivo: "cancelado" });

    sinal.addEventListener("abort", parar, { once: true });
    aoProgredir(0, 0);
    xhr.send(primeiro.arquivo);
  });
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
