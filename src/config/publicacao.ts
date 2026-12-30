import type { TipoDePublicacao } from "@/db/schema";

/**
 * E56 PR 1: o que a Meta aceita de um vídeo publicado pela API, copiado da documentação oficial baixada em `pesquisa/plataformas/docs/meta/publicacao-ig-user-media.md` (baixada em
 * 23/10/2026: "Especificações de reel" e "Especificações de vídeos para story") e de `publicacao-de-conteudo.md` (a legenda). Trocar um número aqui sem a fonte quebra a fonte da verdade.
 * Tamanhos em milhões de bytes (a conta que os aparelhos mostram), o que deixa a conferência do nosso lado um pouco mais apertada que a da Meta, nunca mais frouxa.
 */
export const LIMITES_DA_PUBLICACAO: Record<TipoDePublicacao, { bytesMax: number; megasMax: number; segundosMin: number; segundosMax: number }> = {
  reels: { bytesMax: 300 * 1_000_000, megasMax: 300, segundosMin: 3, segundosMax: 15 * 60 },
  story: { bytesMax: 100 * 1_000_000, megasMax: 100, segundosMin: 3, segundosMax: 60 },
};

/** Contêiner aceito: MOV ou MP4 (os dois tipos que a Meta lista). A extensão vale quando o aparelho não diz o tipo. */
export const TIPOS_DE_VIDEO_ACEITOS = ["video/mp4", "video/quicktime"] as const;
export const EXTENSOES_DE_VIDEO_ACEITAS = [".mp4", ".mov"] as const;

/** A legenda: no máximo 2.200 caracteres, 30 hashtags e 20 marcações de @ (`publicacao-ig-user-media.md`, parâmetro `caption`). */
export const LIMITES_DA_LEGENDA = { caracteres: 2200, hashtags: 30, marcacoes: 20 } as const;

/** Quanto tempo um envio sem fim fica reservando o roteiro antes de a próxima tentativa poder passar por cima dele (um vídeo de 300 MB num celular lento leva muito). */
export const ENVIO_PARADO_APOS_MS = 45 * 60 * 1000;
/**
 * Quanto um envio de vídeo (para editar ou publicar) pode ficar sem chegar NENHUM byte antes de ser encerrado como interrompido (`lib/vigia-do-envio.ts`): o arquivo fecha e a vaga volta. Conta só a espera
 * pelo navegador, nunca a do disco nem a da Meta.
 */
export const PRAZO_SEM_BYTES_DO_ENVIO_MS = 2 * 60 * 1000;
/**
 * Quem manda um byte de vez em quando passa pelo prazo acima: o envio também precisa de um ritmo médio mínimo; depois da primeira janela de espera, duas seguidas abaixo dele encerram o envio
 * (`lib/vigia-do-envio.ts`). 30 kB/s são
 * 240 kbit/s, abaixo do que uma rede móvel fraca, mas em uso, entrega: a intenção é nunca cortar gente de verdade. A esse ritmo passam 54 MB em 30 minutos.
 */
export const RITMO_MINIMO_DO_ENVIO_BYTES_POR_S = 30_000;
export const JANELA_DO_RITMO_DO_ENVIO_MS = 60 * 1000;
/** Depois de mandar publicar, a resposta da Meta não pode demorar mais que isto; passou, o resultado é tratado como "não confirmado" (nunca se tenta publicar de novo sozinho). */
export const PUBLICANDO_PARADO_APOS_MS = 3 * 60 * 1000;
/**
 * Quanto tempo a Meta tem para preparar o vídeo, contado desde que a publicação entrou em `processando` (o vídeo terminou de subir). A documentação oficial baixada
 * (`pesquisa/plataformas/docs/meta/publicacao-de-conteudo.md`, "Status de publicação do contêiner", e `publicacao-ig-container.md`, `status_code`) recomenda consultar o estado do contêiner
 * uma vez por minuto, por no máximo 5 minutos. O prazo é de 6: os 5 da Meta mais uma folga para a última resposta chegar. Passou disso, a publicação falha com "demorou". É um prazo
 * de relógio, nunca uma contagem de perguntas: a tela e a fila podem perguntar em ritmos diferentes e nenhum deles pode gastar o prazo dos outros.
 */
export const PREPARO_DA_META_PRAZO_MS = 6 * 60 * 1000;
/**
 * A espera, em segundos, entre as conferências de "o vídeo já está pronto?". A Meta recomenda uma por minuto (`publicacao-de-conteudo.md`); o ritmo é 60 s, com as quatro primeiras mais
 * curtas (10, 20, 30 e 45 s) porque a maioria dos vídeos fica pronta logo e a pessoa espera olhando a tela. Quem confere (a tela e o worker) obedece a este número, que o servidor devolve
 * em `reconferirEmSeg`; ninguém pergunta por conta própria.
 */
export const ESPERAS_INICIAIS_DA_CONFERENCIA_S = [10, 20, 30, 45] as const;
export const ESPERA_PADRAO_DA_CONFERENCIA_S = 60;
/** A espera antes da conferência de número `feitas + 1`: `feitas` é quantas vezes a Meta já foi perguntada. */
export function esperaDaConferencia(feitas: number): number {
  return ESPERAS_INICIAIS_DA_CONFERENCIA_S[Math.max(0, feitas - 1)] ?? ESPERA_PADRAO_DA_CONFERENCIA_S;
}

/** Quando o limite de publicações por dia não puder ser lido na Meta: a documentação do ponto `content_publishing_limit` diz 50 por 24 horas (o guia diz 100; vale o menor). */
export const LIMITE_DE_PUBLICACOES_PADRAO = 50;

export function tipoDeVideoAceito(tipo: string, nomeDoArquivo?: string): boolean {
  const t = tipo.trim().toLowerCase();
  if (t) return (TIPOS_DE_VIDEO_ACEITOS as readonly string[]).includes(t);
  const nome = (nomeDoArquivo ?? "").toLowerCase();
  return EXTENSOES_DE_VIDEO_ACEITAS.some((e) => nome.endsWith(e));
}
