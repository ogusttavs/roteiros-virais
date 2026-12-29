/**
 * Os 16 estados de uma edição (`edicoes.estado`) traduzidos para os 6 estados e a etapa que a aba Edição mostra. Função pura, sem banco: quem lê a linha junta os dois fatos que o estado sozinho
 * não diz (se a pessoa pediu um ajuste e se o vídeo já foi publicado).
 *
 * `null` quer dizer que a edição não aparece na aba. Hoje só a `expirada` (os arquivos já saíram do servidor), que a tela de hoje também trata como nenhuma (`edicaoDoRoteiro`); para mostrá-la
 * em outro estado, basta trocar a linha dela na tabela.
 */
import type { EstadoDaEdicao } from "@/db/schema";

import { DISPONIVEL, indisponivel, type AcoesDoVideo, type EstadoDoVideo, type EtapaDaEdicao } from "./contrato";

export type TraducaoDoEstado = { estado: EstadoDoVideo; etapa: EtapaDaEdicao | null };

export type FatosDaEdicao = {
  /** A pessoa pediu um ajuste (`refeitas > 0`): enquanto a nova prévia não fica pronta, os passos do meio viram "refazendo". */
  refeita: boolean;
  /** Há publicação deste vídeo no Instagram. */
  postado: boolean;
};

const TABELA = {
  subindo: { estado: "enviando", etapa: "enviando" },
  enviando: { estado: "enviando", etapa: "enviando" },
  guardado: { estado: "editando", etapa: "ouvindo" },
  transcrevendo: { estado: "editando", etapa: "ouvindo" },
  transcrito: { estado: "editando", etapa: "escolhendo" },
  decidindo: { estado: "editando", etapa: "escolhendo" },
  decidido: { estado: "editando", etapa: "escolhendo" },
  verificado: { estado: "editando", etapa: "na_vez" },
  montando_previa: { estado: "editando", etapa: "montando_previa" },
  previa_pronta: { estado: "para_ver", etapa: null },
  // Aprovado e esperando a vez do final já é "montando o vídeo final": é o que a tela da entrega mostra, e a fila diz quanto falta.
  aprovada: { estado: "editando", etapa: "montando_final" },
  montando_final: { estado: "editando", etapa: "montando_final" },
  pronta: { estado: "pronto", etapa: null },
  para_revisao: { estado: "falhou", etapa: null },
  falhou: { estado: "falhou", etapa: null },
  expirada: null,
} as const satisfies Record<EstadoDaEdicao, TraducaoDoEstado | null>;

/** Os estados em que um ajuste pedido ainda está sendo feito: `refazerEdicao` devolve a edição a `transcrito`, e ela anda até a nova prévia. */
const ONDE_SE_REFAZ: ReadonlySet<EstadoDaEdicao> = new Set(["transcrito", "decidindo", "decidido", "verificado", "montando_previa"]);

export function traduzirEstado(estado: EstadoDaEdicao, fatos: FatosDaEdicao): TraducaoDoEstado | null {
  const base = TABELA[estado];
  if (base === null) return null;
  if (fatos.refeita && ONDE_SE_REFAZ.has(estado)) return { estado: "editando", etapa: "refazendo" };
  if (estado === "pronta" && fatos.postado) return { estado: "postado", etapa: null };
  return { ...base };
}

const ESTADOS = Object.keys(TABELA) as EstadoDaEdicao[];

/** Os estados do banco que não aparecem na aba (a consulta já os deixa de fora). */
export const ESTADOS_FORA_DA_ABA: EstadoDaEdicao[] = ESTADOS.filter((e) => TABELA[e] === null);

/** Os estados do banco que aparecem como `para_ver`: a contagem do ponto da aba é um `count(*)` por eles. */
export const ESTADOS_PARA_VER: EstadoDaEdicao[] = ESTADOS.filter((e) => TABELA[e]?.estado === "para_ver");

/** O que ainda está no servidor. `fala`: as palavras e a curva de energia, sem as quais o motor não refaz. */
export type OQueOServidorTem = { bruto: boolean; previa: boolean; final: boolean; legenda: boolean; fala: boolean };

/** Os botões de cada estado. O que não se aplica ao estado é `nesta-etapa`; o que se aplica e não está ligado é `ainda-nao-ligado`; o arquivo que já saiu é `arquivo-saiu`. */
export function acoesDoVideo(estado: EstadoDoVideo, tem: OQueOServidorTem, ajustesRestantes: number): AcoesDoVideo {
  const ainda = indisponivel("ainda-nao-ligado");
  const nesta = indisponivel("nesta-etapa");
  const seTem = (existe: boolean) => (existe ? DISPONIVEL : indisponivel("arquivo-saiu"));
  const entregue = estado === "pronto" || estado === "postado";
  const podeMexer = estado === "para_ver" || estado === "pronto";
  // O motor só refaz a partir da prévia: depois do vídeo pronto, pedir mudança ainda não está ligado.
  const pedirNaPrevia = ajustesRestantes <= 0 ? indisponivel("ajustes-esgotados") : seTem(tem.bruto && tem.fala);
  return {
    assistir: estado === "para_ver" ? seTem(tem.previa) : entregue ? seTem(tem.final) : nesta,
    aprovar: estado === "para_ver" ? seTem(tem.bruto) : nesta,
    pedirMudanca: estado === "para_ver" ? pedirNaPrevia : estado === "pronto" ? ainda : nesta,
    mexerNaLinhaDoTempo: podeMexer ? ainda : nesta,
    postar: estado === "pronto" ? ainda : nesta,
    baixar: entregue ? seTem(tem.final) : nesta,
    baixarLegenda: entregue ? seTem(tem.legenda) : nesta,
    cancelar: estado === "enviando" ? DISPONIVEL : nesta,
  };
}
