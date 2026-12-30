/**
 * A chave da aba Edição (PR 8 do plano do editor, `docs/plano-integracao-klaki.md` do editor de vídeo). Mora num arquivo só da aba, nunca em `lib/config.ts`, como a do carrossel (`config/carrossel.ts`).
 *
 * Desligada (o padrão), a aba não existe: a barra de baixo e a barra lateral ficam como sempre, as rotas `/edicao` respondem 404 e nenhuma ação do servidor da aba faz nada.
 */

/** Lida a cada chamada (não na carga do módulo), para valer sem reiniciar e para o teste ligar e desligar. Só o valor "1" liga. */
export function abaEdicaoAtiva(): boolean {
  return process.env.EDICAO_ABA_ATIVA === "1";
}
