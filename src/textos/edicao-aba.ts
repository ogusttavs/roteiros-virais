import type { CodigoDeRecusa, MotivoDeIndisponivel } from "@/servicos/edicao-aba/contrato";
import { LIMITES_DA_ABA } from "@/servicos/edicao-aba/limites";

import { fraseDaEdicao, type CodigoDaEdicao } from "./edicao";

/**
 * Os textos da aba Edição (PR 8 do plano do editor, desenho aprovado em `design/klaki-aba-edicao/` do editor de vídeo). Linguagem de quem dirige um negócio pequeno, a mesma da edição de hoje (`edicao.ts`):
 * as frases que já existiam (limite do mês, motivos de um vídeo que não deu, prazos) são lidas de lá, nunca copiadas. Os números saem de `servicos/edicao-aba/limites.ts`.
 */
const minutosNoTotal = LIMITES_DA_ABA.duracaoTotalMaxS / 60;

/** Os códigos de recusa que são só da aba; os outros são os da edição de hoje (`CodigoDaEdicao`). */
const frasesDaAba = {
  "video-nao-achado": "Não achamos esse vídeo. Volte para Seus vídeos e abra de novo.",
  "sem-videos": "Escolha pelo menos um vídeo para continuar.",
  "videos-demais": `Cada edição aceita até ${LIMITES_DA_ABA.videosPorEdicao} vídeos. Tire um para continuar.`,
  "minutos-demais": `Os vídeos juntos passam de ${minutosNoTotal} minutos. Tire um ou escolha vídeos mais curtos.`,
  "pedido-vazio": "Conte o que você quer, ou escolha Deixar com a gente.",
  "pedido-grande": `O pedido passou de ${LIMITES_DA_ABA.pedidoMaxCaracteres} letras. Encurte e tente de novo.`,
  "link-invalido": "Esse endereço não parece o link de um vídeo. Cole o endereço inteiro.",
  "linha-invalida": "Não deu para guardar essa linha do tempo. Confira os trechos e tente de novo.",
  "linha-mudou": "A edição deste vídeo mudou enquanto você mexia. Abra a linha do tempo de novo para ver a versão nova.",
  "ainda-nao-ligado": "Esta parte ainda não funciona nesta versão de exemplo.",
} as const satisfies Record<Exclude<CodigoDeRecusa, CodigoDaEdicao>, string>;

/** A frase para a pessoa ler quando o servidor recusa. Nunca a mensagem técnica. */
export function fraseDeRecusa(codigo: CodigoDeRecusa): string {
  return codigo in frasesDaAba ? frasesDaAba[codigo as keyof typeof frasesDaAba] : fraseDaEdicao(codigo as CodigoDaEdicao);
}

/** Por que um botão está apagado. Aparece escrito embaixo dele, sempre. */
export const frasesDeIndisponivel: Record<MotivoDeIndisponivel, string> = {
  "ainda-nao-ligado": "Esta parte ainda não funciona nesta versão de exemplo.",
  "instagram-nao-ligado": "Ligue o seu Instagram na tela de Conta para publicar por aqui.",
  "limite-do-mes": fraseDaEdicao("limite-do-mes"),
  "ajustes-esgotados": fraseDaEdicao("refazer-demais"),
  "arquivo-saiu": fraseDaEdicao("arquivo-saiu"),
  "nesta-etapa": "Isto não é desta etapa do vídeo.",
};

export const textosEdicaoAba = {
  /** As frases que o exemplo escreve nos vídeos de mentira. Sem elas, a tela de exemplo não teria o que mostrar. */
  exemplo: {
    pedidoRecebido: "Pedido recebido. Nesta versão de exemplo o vídeo não muda de verdade.",
    avisoDoCorte: (segundo: string) => `No segundo ${segundo} o corte pode ter pegado o começo de uma palavra.`,
    avisoDaLegenda: (segundo: string) => `No segundo ${segundo} a legenda escreveu o nome da marca sem acento.`,
    legendaDoPost: (titulo: string) => `${titulo}. Salve este vídeo para lembrar. #saudebucal #dentista #sorriso`,
    legendasDosTrechos: ["Erro 1: escovar com força", "A gengiva sangra", "Erro 2: escova dura demais", "Troque a cada 3 meses", "Erro 3: pasta demais", "Uma ervilha basta", "Salve este vídeo"],
    titulosDasReferencias: ["Três erros que todo mundo comete", "Antes e depois em 15 segundos", "Resposta rápida a uma dúvida"],
    tituloDoRoteiro: "Três erros ao escovar os dentes",
  },
} as const;
