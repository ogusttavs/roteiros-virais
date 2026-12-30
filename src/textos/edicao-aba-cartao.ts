import type { VideoNaLista } from "@/servicos/edicao-aba/contrato";

import { motivoCurtoDaFalhaDe, textosEdicaoAba } from "./edicao-aba";
import { dataCurta, quandoFoi } from "./edicao-aba-tempo";

/**
 * A linha de baixo do cartão de um vídeo na Biblioteca: o que está acontecendo com ele, em uma frase.
 * `agora` é a hora do servidor (a tela não confia no relógio do aparelho para escrever "há 5 minutos").
 */
export function linhaDoCartao(video: VideoNaLista, agora: string): string {
  const c = textosEdicaoAba.biblioteca.cartao;
  switch (video.estado) {
    case "enviando":
      return c.enviando(video.progresso);
    case "editando":
      return c.linhaDaEtapa[video.etapa ?? "ouvindo"];
    case "para_ver": {
      const quando = quandoFoi(video.atualizadoEm, agora);
      return quando ? c.previaPronta(quando) : textosEdicaoAba.espera.pronta.titulo;
    }
    case "pronto": {
      const data = video.guardadoAte ? dataCurta(video.guardadoAte) : "";
      return data ? c.guardadoAte(data) : c.prontoSemPrazo;
    }
    case "postado": {
      const data = video.postadoEm ? dataCurta(video.postadoEm) : "";
      return data ? c.postadoEm(data) : c.postadoSemData;
    }
    case "falhou":
      return motivoCurtoDaFalhaDe(video.falha);
  }
}
