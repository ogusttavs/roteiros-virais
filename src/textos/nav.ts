export const textosNav = {
  hoje: "Hoje",
  /** E39a: a nova aba, a oficina onde todo roteiro nasce (antes morava dentro de Hoje). */
  criar: "Criar",
  /** E39c, parte 2a: a aba do planejador (passo 12 do Opus), decisão do Gustavo de 01/10, 22:15. */
  planejar: "Planejar",
  /** PR 8 do plano do editor: a aba Edição (os vídeos que a pessoa manda e recebe editados). Só existe com a chave EDICAO_ABA_ATIVA ligada. */
  edicao: "Edição",
  /** O nome da aba Edição para o leitor de tela quando há vídeo esperando a pessoa ver a prévia. Começa pelo rótulo que se vê. */
  edicaoParaVer: (quantos: number) => `Edição, ${quantos} ${quantos === 1 ? "vídeo" : "vídeos"} para ver`,
  referencias: "Referências",
  /** E43: aba própria, entre Referências e Histórico (decisão do Gustavo de 01/10, 22:20). */
  noticias: "Notícias",
  historico: "Histórico",
  /**
   * Passo 13 do Opus (01/10, 23:50): no celular só Hoje, Criar e Planejar cabem na cápsula (o que
   * se faz todo dia); "Mais" abre uma folha com o que é para consultar (Referências, Notícias,
   * Histórico).
   */
  mais: "Mais",
  maisAriaLabel: "Mais: Referências, Notícias, Histórico e Conta",
  maisAriaLabelLista: "Para consultar",
  ajudaReferencias: "Os vídeos que estão funcionando no seu setor",
  ajudaNoticias: "O que saiu sobre o seu setor, e como virar vídeo",
  ajudaHistorico: "Os seus roteiros e como foram os vídeos",
  /** A2, item 8: a entrada "Conta e ajustes" da folha Mais (a letra do avatar no cabeçalho não é intuitiva para quem procura as configurações). */
  contaEAjustes: "Conta e ajustes",
  ajudaConta: "Ramo, perfis, lembrete, aviso de manhã, instalar",
  /** E39a: Briefing sai da navegação e vira uma linha dentro de Conta (desenho do Opus, dúvida 2). */
  briefing: "Briefing",
  conta: "Conta",
  navegacaoPrincipal: "Navegação principal",
  recolherMenu: "recolher o menu",
  abrirMenu: "abrir o menu",
  /** V3, item 3: o seletor de marca na casca (Casca.dc.html). */
  atualizar: "Atualizar",
  /** Passo 16, capítulo 5: se a atualização não trouxe nada novo, o botão diz isto por 2 segundos e volta a "Atualizar". */
  jaEstavaEmDia: "Já estava em dia",
  suasMarcas: "Suas marcas",
  trocarPara: "Trocar para",
  estaMarcaAgora: "É desta marca o que aparece no painel agora.",
  trocarDeMarcaRotulo: (nomeMarca: string) => `Trocar de marca. Agora em ${nomeMarca}`,
  trocarDeMarca: "Trocar de marca",
  abrindoMarca: (nomeMarca: string) => `Abrindo ${nomeMarca}`,
  erroTrocarMarca: "não conseguimos trocar de marca; tente de novo",
};
