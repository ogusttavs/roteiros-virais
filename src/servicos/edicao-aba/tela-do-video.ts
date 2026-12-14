import type { EstadoDoVideo, EtapaDaEdicao } from "./contrato";

/**
 * Qual tela do desenho mostra um vídeo, a partir do estado e da etapa dele. Uma rota só (`/edicao/<id>`) mostra as duas telas e a tela muda sozinha quando o servidor muda o estado:
 *  - "Espera": o vídeo ainda está sendo enviado ou editado até a prévia (e também quando a pessoa pediu uma mudança e a prévia está sendo refeita);
 *  - "Entrega": a prévia para aprovar, o vídeo final sendo montado, o vídeo pronto e o vídeo postado;
 *  - "Não deu": a edição parou e a tela diz o que fazer.
 */
export type TelaDoVideo =
  | { tela: "espera"; refazendo: false; etapa: 0 | 1 | 2 | 3 }
  | { tela: "espera"; refazendo: true; etapa: 1 }
  | { tela: "entrega"; momento: "previa" | "montando" | "pronto" | "postado" }
  | { tela: "falhou" };

type Entrada = { estado: EstadoDoVideo; etapa: EtapaDaEdicao | null };

/** A etapa de agora na lista da Espera: 0 enviando, 1 ouvindo, 2 escolhendo, 3 esperando a vez e montando a prévia (são o mesmo passo para quem espera). */
function etapaDaEspera(etapa: EtapaDaEdicao | null): 0 | 1 | 2 | 3 {
  switch (etapa) {
    case "enviando":
      return 0;
    case "ouvindo":
      return 1;
    case "escolhendo":
      return 2;
    case "na_vez":
    case "montando_previa":
      return 3;
    default:
      return 1;
  }
}

export function telaDoVideo({ estado, etapa }: Entrada): TelaDoVideo {
  switch (estado) {
    case "enviando":
      return { tela: "espera", refazendo: false, etapa: 0 };
    case "editando":
      if (etapa === "montando_final") return { tela: "entrega", momento: "montando" };
      if (etapa === "refazendo") return { tela: "espera", refazendo: true, etapa: 1 };
      return { tela: "espera", refazendo: false, etapa: etapaDaEspera(etapa) };
    case "para_ver":
      return { tela: "entrega", momento: "previa" };
    case "pronto":
      return { tela: "entrega", momento: "pronto" };
    case "postado":
      return { tela: "entrega", momento: "postado" };
    case "falhou":
      return { tela: "falhou" };
  }
}

/** Esta tela precisa perguntar de novo ao servidor? Sim enquanto o vídeo anda sozinho (enviando, editando, montando o final). */
export function precisaAtualizar({ estado }: Pick<Entrada, "estado">): boolean {
  return estado === "enviando" || estado === "editando";
}
