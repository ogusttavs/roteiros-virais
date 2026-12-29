/**
 * Texto de tela de /comecar e /briefing (brief-frontend.md, secoes 6.2, 6.8
 * e 8; design v2, `entrega/telas/Comecar.dc.html` e `Briefing.dc.html`).
 * Enunciado das perguntas e "o que a IA procura" ficam em
 * src/config/briefing.ts, nunca aqui; este arquivo e so o texto da interface
 * ao redor deles.
 *
 * Primeira letra maiuscula em toda frase (`BRIEF.md`, revisao do lote 6;
 * `PROXIMO.md`, D2 parte 2, item 4), com as palavras do design onde ele
 * escreveu diferente do painel atual.
 */
import type { PerguntaBriefing } from "@/config/briefing";
import type { TipoMarca } from "@/db/schema";
import type { MotivoLeituraSite } from "@/jobs/site-api";
import { duracaoDoBriefing } from "@/textos/duracao-do-briefing";

function formatarNota(valor: number): string {
  return valor.toLocaleString("pt-BR", { minimumFractionDigits: 1, maximumFractionDigits: 1 });
}

/** M4, item 0c: "0:42" (minutos:segundos, sem hora: o limite de gravação nunca passa de 2 minutos). */
function formatarMinutos(segundos: number): string {
  const min = Math.floor(segundos / 60);
  const seg = segundos % 60;
  return `${min}:${String(seg).padStart(2, "0")}`;
}

/** "6 de setembro" (E27 parte 2, item 4, Briefing.dc.html: dia mais mes por extenso, sem ano). */
function formatarDiaMesPorExtenso(data: Date): string {
  return new Intl.DateTimeFormat("pt-BR", { day: "numeric", month: "long", timeZone: "America/Sao_Paulo" }).format(
    data,
  );
}

export const textosBriefing = {
  /** E37a, item 3: no topo do briefing e do /comecar, acima das perguntas. */
  tresJeitos: "Três jeitos de responder: escrever, falar no microfone ou levar a pergunta para a IA que você já usa.",
  /** V12c, item 7, a E37b (design v2, `Briefing.dc.html`, `.perfis-citados`): as duas listas de @, os concorrentes na P12 e os admirados na P13 (E76 PR 2). */
  perfisCitados: {
    concorrentes: "Concorrentes",
    ajudaPerfil: "Só o nome do perfil. Se colar o link, a gente tira o nome dele.",
    admira: "Perfis que você admira",
    adicionarOutro: "Adicionar outro:",
    tirar: (endereco: string) => `Tirar ${endereco}`,
    perfilInvalido: "Confira o nome do perfil",
  },
  /** Fixo nos blocos do /comecar (retorno de 14/12, item 9). Vale só para as respostas: o passo dos dados do negócio salva no "Continuar". */
  salvaSozinho: "O que você escreve nas respostas é salvo sozinho. Quando aparecer “salvo” embaixo, pode fechar e continuar depois.",
  comecar: {
    passoUm: "Primeiro passo",
    titulo: "Antes de escrever, a gente precisa te conhecer",
    /**
     * P1, item 5: a marca do tipo pessoa nunca lê "negócio" no começo do
     * briefing (briefing-e-rubricas.md, secao 2b).
     */
    introducao: (tipo: TipoMarca) =>
      tipo === "pessoa"
        ? "São treze perguntas sobre você e sobre quem te acompanha. É com elas que a gente escreve roteiro do seu jeito, e não um texto que serviria para qualquer um."
        : "São treze perguntas sobre o seu negócio e sobre quem você atende. É com elas que a gente escreve roteiro do seu jeito, e não um texto que serviria para qualquer um.",
    promessas: [
      {
        titulo: duracaoDoBriefing.titulo,
        texto: "Dá para parar no meio. As respostas ficam salvas enquanto você escreve, e você volta de onde parou.",
      },
      {
        titulo: "Cada resposta recebe uma nota",
        texto: "E, junto, o que melhorar e como. A nota serve para ajudar, não para reprovar você.",
      },
      {
        titulo: "Você pode mudar quando quiser",
        texto: "As respostas ficam guardadas e continuam editáveis depois.",
      },
    ],
    botaoComecar: "Começar",
    /** V12b, item 0: no topo, só com mais de uma marca, para a pessoa saber de qual é este briefing. */
    deQualMarca: (nomeMarca: string) => `Briefing da ${nomeMarca}`,
  },
  dadosFixos: {
    passoUm: "Passo 1 de 6",
    /** P1, item 5: o passo 1 nunca lê "negócio" para a marca do tipo pessoa. */
    titulo: (tipo: TipoMarca) => (tipo === "pessoa" ? "Sobre você" : "Sobre o seu negócio"),
    introducao: "Isso a gente pergunta uma vez só.",
    campoRamoOutro: "Qual é o seu ramo",
    ajudaRamoOutro: "Escreva em poucas palavras.",
    tituloObjetivo: "O que você quer que aconteça",
    ajudaObjetivo: "Pode mudar isso a cada vídeo. Aqui é só o mais comum para você.",
    tituloRedes: "Perfis nas redes (opcional)",
    campoInstagram: "Instagram",
    campoTiktok: "TikTok",
    campoYoutube: "YouTube",
    regiaoObrigatoria: "Diga a cidade ou região",
    /** E42a, item 1: as duas opções novas de "onde está o seu público". */
    paisObrigatorio: "Diga o país",
    paisesObrigatorio: "Diga quais países",
    /** E76 PR 3: a estratégia de idioma, só com "Em mais de um país". */
    idiomaObrigatorio: "Escolha em que idioma saem os seus vídeos",
    idiomaPrincipalObrigatorio: "Escolha o idioma principal",
    idiomaSegundoObrigatorio: "Escolha o outro idioma, diferente do principal",
    idiomaComoObrigatorio: "Conte em poucas palavras como você mistura",
    siteInvalido: "Esse endereço não parece um site válido. Confira se está escrito certo.",
    /** V12c, item 3b, a E37b: sem travar o passo, o bloco de perfis é opcional. */
    perfilInvalido: "Confira o nome do perfil",
    ramoObrigatorio: "Escreva o seu ramo",
    /** E45, PR 1: tentou continuar sem escolher nenhum ramo na busca. */
    ramoNaoEscolhido: "Escolha o seu ramo na lista",
    /** E45 PR 2: o nome do "Não achei o meu" quando a Conta o mostra no campo do ramo (a mesma frase do Começar, em `config/briefing.ts`). */
    naoAchei: "Não achei o meu",
    botaoContinuar: "Continuar",
    salvando: "Salvando",
    erro: "Não conseguimos salvar agora; confira os campos e tente de novo",
  },
  progresso: {
    bloco: (atual: number, total: number) => `bloco ${atual} de ${total}`,
    /** Trilha continua do rodape do cabecalho (design v2, ".blocos-progresso"): total de respostas, nao de blocos. */
    respondidas: (atual: number, total: number) => `${atual} de ${total} respondidas`,
  },
  pergunta: {
    contador: (n: number) => `${n} caracteres`,
    botaoAvaliar: "Avaliar esta resposta",
    /** T13: a resposta passou do teto de caracteres (`MAXIMO_DE_CARACTERES_DA_RESPOSTA`); o servidor recusa e esta é a frase que a tela mostra. */
    /** T14: o aviso de tamanho, a partir de 18 mil caracteres. Texto fixo (sem o número que muda a cada letra), para a leitura de tela não repetir a cada tecla. */
    pertoDoTeto: (maximo: number): string => `Você está perto do limite de ${maximo.toLocaleString("pt-BR")} caracteres por resposta.`,
    passouDoTeto: (maximo: number): string => `Passou do limite de ${maximo.toLocaleString("pt-BR")} caracteres por resposta. Encurte um pouco para salvar e avaliar.`,
    respostaGrandeDemais: "Sua resposta passou do tamanho que dá para avaliar. Encurte um pouco e tente de novo.",
    avaliando: "Lendo a sua resposta. Costuma levar menos de 10 segundos.",
    botaoAjustarResposta: "ajustar resposta",
    fraseAjuste: "Você pode ajustar agora ou seguir assim.",
    /**
     * P1, item 8 (achado do Gustavo: o Bruno leu o exemplo de "como
     * melhorar" como se fosse a própria resposta dele, e nunca desceu para
     * editar o campo). O rótulo do exemplo, o botão que copia para o campo,
     * e o aviso com desfazer. E37a, item 2: o rótulo e o aviso fixo mudam
     * para a sugestão nunca ter cara de campo (`SugestaoResposta.tsx`).
     */
    rotuloSugestao: "Sugestão de resposta",
    rotuloSugestaoOpcional: "Se quiser, dá para responder assim",
    avisoSugestao: "É um exemplo escrito pela IA com o que você contou. Só vale se for verdade.",
    usarEstaSugestao: "Usar esta sugestão",
    sugestaoAplicada: "Resposta substituída pela sugestão",
    desfazerSugestao: "Desfazer",
    /**
     * E76 PR 1: a sugestão nunca afirma um dado que o app não tem da marca; o que falta vem entre colchetes, destacado, para a
     * pessoa completar. Com colchete, o botão diz que ainda falta completar, e a resposta só vai para avaliação depois.
     */
    avisoSugestaoComColchete: "O que está entre colchetes só você sabe. Complete com o dado verdadeiro, ou apague o trecho.",
    usarECompletar: "Usar e completar",
    completeOsColchetes: "Complete o que está entre colchetes, ou apague o trecho, antes de avaliar.",
    /**
     * P2, item 2: "Responder falando" ao lado do campo. O rótulo muda com a fase do gravador
     * (`useGravadorDeAudio`); o mesmo texto de `textosMomento` para o aparelho sem microfone,
     * para a pessoa reconhecer o aviso.
     */
    botaoResponderFalando: "Responder falando",
    botaoPararDeFalar: "Parar",
    organizandoFala: "Organizando o que você falou",
    semMicrofone: "Não conseguimos usar o microfone deste aparelho. Pode escrever direto.",
    audioVazioFala: "Não deu para entender o áudio. Tente de novo ou escreva direto.",
    erroTranscricaoFala: "Não conseguimos ouvir o áudio agora. Tente de novo ou escreva direto.",
    /** Item 5: a linha que avisa que dá para responder falando, perto do botão. */
    dicaResponderFalando: "Pode responder falando: toque no microfone e conte como se fosse para um amigo.",
    respostaFaladaAplicada: "Resposta substituída pelo que você falou",
    /** M4, item 0a: quando o campo já tem texto, a fala entra numa linha nova, não substitui. */
    respostaFaladaSomada: "Acrescentamos o que você falou",
    /** M4, item 0c: "0:42 de 2:00" ao lado do botão enquanto grava. */
    contagemGravando: (segundos: number, limiteSegundos: number) => `${formatarMinutos(segundos)} de ${formatarMinutos(limiteSegundos)}`,
    erroAviso: "Não deu para avaliar agora",
    erroExplicacao: "A sua resposta está salva. A falha foi nossa e você não precisa escrever de novo.",
    /**
     * Quando o rascunho NAO foi salvo (V7, item 3 do PROXIMO.md): o "está salva" acima seria falso, e
     * quem sai da tela perde o que escreveu. A falha de rede tem frase propria (`textosConexao`).
     */
    erroExplicacaoSemSalvar: "A sua resposta ainda não foi salva: o texto está só nesta tela. Tente de novo antes de sair.",
    botaoTentarDeNovo: "Tentar de novo",
    rascunhoSalvo: "salvo",
    rascunhoAindaNao: "ainda não salvo",
    rascunhoComErro: "não conseguimos salvar; o texto ainda está só nesta tela",
    botaoAvaliarDeNovo: "Avaliar de novo",
    botaoCancelar: "Cancelar",
    /**
     * E37a, item 1: o campo do briefing vivo é sempre editável; quando o texto muda, a nota
     * antiga fica marcada assim até a pessoa avaliar de novo.
     */
    notaAntigaAviso: "de antes da edição. A nota nova vem quando você avaliar.",
    /** E37a, item 3: "Copiar para a sua IA", ao lado do microfone. */
    botaoCopiarParaIA: "Copiar para a sua IA",
    copiadoParaIA: "Copiado. Cole na sua IA e traga a resposta para cá.",
    erroCopiarParaIA: "Não conseguimos copiar agora. Tente de novo.",
  },
  navegacaoBlocos: {
    botaoVoltar: "Voltar",
    botaoProximoBloco: "Próximo bloco",
    /**
     * Sair de um bloco com uma resposta ainda sendo lida, ou que não foi salva (V7, item 4 do
     * PROXIMO.md). Os campos continuam no bloco, então nada se perde; o aviso diz onde olhar.
     */
    avisoRespostaPendente:
      "Uma resposta deste bloco ainda está sendo lida ou não foi salva. Ela continua no bloco; volte a ela para conferir.",
  },
  analiseRotulos: {
    bom: "O que está bom",
    melhorar: "O que pode melhorar",
    como: "Como melhorar",
    impacto: "Impacto no seu resultado",
    melhorarOpcional: "Se quiser, dá para melhorar",
  },
  /**
   * Faixa da nota relativa a meta (design v2, `base.css`, ".analise",
   * ".nota-linha"): petróleo na meta, neutra abaixo, âmbar abaixo de 6,
   * nunca vermelha (`notaFaixaMeta.ts`). Substitui o antigo
   * "abaixo do esperado / no caminho / muito boa" só aqui, em Começar e
   * Briefing: os outros lugares que usam essa faixa (TemaLivreTela) ficam
   * fora do escopo desta parte.
   */
  faixaMeta: {
    naMeta: "Na meta",
    neutra: "Quase na meta",
    baixa: "Dá para melhorar",
  },
  barraNotaGeral: {
    rotuloNotaAtual: "nota atual",
    rotuloMeta: (meta: number) => `meta ${meta}`,
    dica: (perguntaId: string) => `a ${perguntaId.toUpperCase()} é a que mais ajuda agora`,
    semNota: "sem nota",
    tituloFolha: "as treze notas",
    rotuloPergunta: (perguntaId: string, rotuloCurto: string) => `${perguntaId.toUpperCase()} · ${rotuloCurto}`,
  },
  liberacao: {
    titulo: "Seu painel está aberto",
    introducao:
      "A partir de amanhã de manhã você recebe os temas do dia. As suas respostas continuam ali, e você pode mudar qualquer uma quando quiser.",
    botao: "ver o tema de hoje",
    botaoRevisar: "Revisar minhas respostas",
  },
  notaCaiu: (notaAtual: number, perguntaId: string) =>
    `A sua nota caiu para ${formatarNota(notaAtual)}; o roteiro fica melhor se você reforçar a ${perguntaId.toUpperCase()}`,
  briefing: {
    titulo: "O seu briefing",
    introducao: "As suas treze respostas, com a nota de cada uma. Você pode editar quando quiser.",
    perfilTitulo: "Como o sistema te entende",
    perfilRodape: "É isto que entra em todo roteiro. Se algo aqui estiver errado, edite a resposta correspondente.",
    perfilOQueVende: "O que você vende",
    perfilClienteIdeal: "Quem compra",
    perfilMedos: "O medo dela, nas palavras dela",
    perfilProibicoes: "O que nunca entra no seu vídeo",
    perfilCenas: "Cenas que dá para gravar",
    /** So marca do tipo pessoa (P1, item 4, briefing-e-rubricas.md, secao 2b). */
    perfilHistoria: "A virada",
    perfilPosicionamentos: "No que acredita",
    /** V12c, item 8, a E37b: os perfis citados nas listas de @ da P12 e da P13, só guardados e mostrados (a conferência é a E38). */
    perfilConcorrentes: "Concorrentes",
    perfilAdmira: "Perfis que você admira",
  },
  /** "O que a gente aprendeu com você" (E27 parte 2, item 4, Briefing.dc.html). */
  aprendizado: {
    titulo: "O que a gente aprendeu com você",
    subtitulo:
      "Cada vez que você reprova um roteiro dizendo por quê, isso vira uma regra sua. Se alguma estiver errada, é só desligar.",
    naoEBemAssim: "Não é bem assim",
    desfazer: "Desfazer",
    desativada: "desativada",
    naoEntraMaisNosSeusRoteiros: "Não entra mais nos seus roteiros.",
    deOnde: (contagem: number, ultimaEm: Date) =>
      contagem === 1
        ? `De 1 roteiro que você reprovou, em ${formatarDiaMesPorExtenso(ultimaEm)}.`
        : `De ${contagem} roteiros que você reprovou, o último em ${formatarDiaMesPorExtenso(ultimaEm)}.`,
    vazio:
      "Ainda nada. Quando você reprovar um roteiro dizendo por quê, o que a gente aprender aparece aqui, e você pode desligar o que não fizer sentido.",
    /**
     * Falha ao desligar ou desfazer (V7, item 4 do PROXIMO.md): a linha volta ao que era e o erro
     * aparece embaixo dela. A frase de rede não é a `falhaDeRede` geral, que fala do que a pessoa
     * "escreveu": aqui ninguém escreveu nada.
     */
    erroDesligar: "Não conseguimos desligar esta regra agora. Tente de novo em instantes.",
    erroDesfazer: "Não conseguimos desfazer agora. Tente de novo em instantes.",
    semConexaoDesligar: "Sem conexão. Não deu para desligar esta regra; tente de novo quando a rede voltar.",
    semConexaoDesfazer: "Sem conexão. Não deu para desfazer; tente de novo quando a rede voltar.",
  },
  /**
   * E38 PR 2, "o que entendemos da sua marca" (desenho aprovado do Opus, `Briefing.dc.html`, estado
   * `contextoDaMarca`): o que a IA leu do site e das redes da pessoa, separado do que ela respondeu,
   * para ela confirmar, corrigir ou tirar. Os textos do desenho (título, abertura, "novidade deste
   * mês", "Está certo", "Corrigir", "Confirmado", "Salvar", "Cancelar") são os dele; o resto (os
   * estados vazio, lendo e "não deu", "Tirar", os erros) é montado com o que existe e fica
   * registrado para o Opus desenhar depois (regra 11).
   */
  /**
   * E61 PR 1 (28/10/2026): "o foco da sua conta". A pesquisa é do setor; o foco é o que a conta fala dentro dele. A pergunta é do Gustavo, palavra por palavra. Só o foco confirmado chega aos roteiros.
   */
  focoDaConta: {
    titulo: "O foco da sua conta",
    pergunta: "Dentro do seu setor, sobre o que você fala e para quem?",
    ajuda: "Uma frase. Com o foco dito, os seus roteiros falam do seu assunto e com o seu público, e não do setor inteiro.",
    exemplo: "Por exemplo: marketing e automação com inteligência artificial, para donos de pequena empresa.",
    semFoco: "Você ainda não disse o foco. Os seus roteiros falam do setor em geral até você dizer.",
    campo: "O foco da sua conta",
    campoMarcador: "Sobre o que eu falo, e para quem",
    contador: (usados: number, maximo: number): string => `${usados} de ${maximo} caracteres`,
    sugerir: "Sugerir um foco para mim",
    sugerindo: "Lendo o seu briefing...",
    sugerirOutro: "Sugerir outro",
    escreverEu: "Escrever eu mesmo",
    salvar: "Salvar o foco",
    cancelar: "Cancelar",
    corrigir: "Corrigir",
    estaCerto: "Está certo",
    tirar: "Tirar o foco",
    sugestaoTitulo: "A gente sugere, a partir do seu briefing:",
    sugestaoAviso: "Enquanto você não confirma, a sugestão não entra nos seus roteiros.",
    confirmadoPorVoce: "Confirmado por você",
    escritoPorVoce: "Escrito por você",
    confirmadoAviso: "Os seus roteiros puxam para este assunto e falam com este público.",
    anuncioConfirmado: "Foco confirmado.",
    anuncioSalvo: "Foco guardado.",
    anuncioTirado: "Foco tirado.",
    anuncioSugerido: "Sugestão de foco pronta para você conferir.",
    textoCurto: (minimo: number): string => `Escreva um pouco mais: o foco precisa de pelo menos ${minimo} caracteres.`,
    textoLongo: (maximo: number): string => `Passou de ${maximo} caracteres. Encurte um pouco: o foco é uma frase.`,
    mudouEnquantoLia: "A sugestão mudou enquanto você olhava. Confira o texto novo e confirme de novo.",
    erroSugerir: "Não conseguimos sugerir agora. Tente de novo em instantes, ou escreva o foco você mesmo.",
    erroSugerirLimite: "Você já pediu muitas sugestões hoje. Escreva o foco você mesmo ou tente de novo amanhã.",
    erroSugerirSemBriefing: "Para a gente sugerir, termine antes o seu briefing. Ou escreva o foco você mesmo.",
    erroConfirmar: "Não conseguimos confirmar agora. Tente de novo em instantes.",
    erroSalvar: "Não conseguimos guardar agora. O que você escreveu continua aí; tente de novo em instantes.",
    erroTirar: "Não conseguimos tirar agora. Tente de novo em instantes.",
    semConexaoSugerir: "Sem conexão. Não deu para sugerir; tente de novo quando a rede voltar.",
    semConexaoConfirmar: "Sem conexão. Não deu para confirmar; tente de novo quando a rede voltar.",
    semConexaoSalvar: "Sem conexão. Não deu para guardar; o que você escreveu continua aí, tente de novo quando a rede voltar.",
    semConexaoTirar: "Sem conexão. Não deu para tirar; tente de novo quando a rede voltar.",
  },
  contextoDaMarca: {
    titulo: "O que a IA tirou das suas redes e do seu site",
    abertura:
      "Isto não é o que você respondeu: é o que a gente leu. Confirme o que está certo e corrija o que não está; o que você confirma entra em todo roteiro.",
    /** "Lido em 1 de setembro, no Instagram e no site. A próxima leitura é em 1 de outubro." Só as fontes lidas de verdade. */
    lidoEm: (lidoEm: Date, fontes: ("site" | "instagram" | "youtube")[], proximaEm: Date | null): string => {
      const nomes = fontes
        .slice()
        .sort((a, b) => (a === "site" ? 1 : 0) - (b === "site" ? 1 : 0))
        .map((fonte) => (fonte === "site" ? "no site" : fonte === "instagram" ? "no Instagram" : "no YouTube"));
      const lista = nomes.length <= 1 ? nomes.join("") : `${nomes.slice(0, -1).join(", ")} e ${nomes[nomes.length - 1]}`;
      const proxima = proximaEm ? ` A próxima leitura é em ${formatarDiaMesPorExtenso(proximaEm)}.` : "";
      return `Lido em ${formatarDiaMesPorExtenso(lidoEm)}, ${lista}.${proxima}`;
    },
    tiktokGuardado: "O TikTok ainda não é lido por aqui; o seu @ fica guardado.",
    semFonte:
      "Para a gente ler, guarde em Conta o site da sua marca ou o seu Instagram ou YouTube. Depois, o que a gente entendeu aparece aqui, para você confirmar.",
    irParaConta: "Ir para Conta",
    lendo: "Estamos lendo o que a sua marca mostra. Pode levar até um dia; quando terminar, o que a gente entendeu aparece aqui.",
    naoLeu: "Ainda não conseguimos ler. A gente tenta de novo sozinha.",
    nadaClaro:
      "A gente leu, mas não achou nada claro o bastante para dizer sobre a sua marca. No mês que vem a gente lê de novo.",
    /** A leitura achou itens e a pessoa tirou todos: nada de "não achou nada", que seria falso. */
    nadaSobrou: "Não sobrou nada para confirmar. O que você tirou fica na lista abaixo, e dá para desfazer.",
    origem: { site: "Do seu site", instagram: "Do seu Instagram", youtube: "Do seu YouTube" },
    novidade: "novidade deste mês",
    /** Uma proposta nova por cima de algo que a pessoa já tinha confirmado. */
    novidadeMudou: "mudou desde a última leitura",
    novidadeAlemDoBriefing: "algo que você não tinha contado",
    confirmado: "Confirmado",
    corrigido: "Corrigido por você",
    estaCerto: "Está certo",
    corrigir: "Corrigir",
    salvar: "Salvar",
    cancelar: "Cancelar",
    tirar: "Tirar",
    desfazer: "Desfazer",
    tirado: "Tirado. Não entra nos seus roteiros.",
    /** Uma proposta nova por cima de um texto que a pessoa já tinha confirmado: o que continua valendo até ela decidir. */
    valiaAntes: "Até você decidir, nos seus roteiros continua valendo o que você tinha confirmado:",
    /** A proposta trocou enquanto a página estava aberta: a confirmação não vale para um texto que a pessoa não leu. */
    mudouEnquantoLia: "Esta leitura mudou enquanto você olhava. Confira o texto novo e confirme de novo.",
    /** Os itens tirados, numa lista à parte, para dar para desfazer depois de recarregar a página. */
    tiradosTitulo: (quantos: number): string => (quantos === 1 ? "1 item que você tirou" : `${quantos} itens que você tirou`),
    tiradosAjuda: "O que você tira não volta sozinho. Se voltar com outras palavras, é só tirar de novo. Se tirou sem querer, toque em Desfazer.",
    /** O nome acessível de cada botão de ação leva o item (a tela tem vários "Está certo" e "Corrigir"). */
    rotuloDaAcao: (acao: string, texto: string): string => `${acao}: ${texto.length > 60 ? `${texto.slice(0, 57).trimEnd()}...` : texto}`,
    anuncioConfirmado: "Item confirmado.",
    anuncioCorrigido: "Correção guardada.",
    anuncioTirado: "Item tirado.",
    anuncioDesfeito: "Item de volta na lista.",
    campoCorrigir: "Corrigir o que a IA entendeu",
    campoCorrigirAjuda: "Escreva do seu jeito, em uma ou duas frases.",
    contadorCorrecao: (usados: number, maximo: number): string => `${usados} de ${maximo} caracteres`,
    textoObrigatorio: "Escreva o que está certo, ou toque em Cancelar.",
    textoLongo: (maximo: number): string => `Passou de ${maximo} caracteres. Encurte um pouco: o que você escreve aqui entra inteiro em todo roteiro.`,
    erroConfirmar: "Não conseguimos confirmar agora. Tente de novo em instantes.",
    erroCorrigir: "Não conseguimos guardar a correção agora. O que você escreveu continua aí; tente de novo em instantes.",
    /** O campo daquele item já foi trocado pelo de outro (a pessoa abriu outra correção enquanto este salvava): nada de prometer o texto. */
    erroCorrigirSemTexto: "Não conseguimos guardar a correção agora. Toque em Corrigir neste item e escreva de novo daqui a instantes.",
    erroTirar: "Não conseguimos tirar agora. Tente de novo em instantes.",
    erroDesfazer: "Não conseguimos desfazer agora. Tente de novo em instantes.",
    semConexaoConfirmar: "Sem conexão. Não deu para confirmar; tente de novo quando a rede voltar.",
    semConexaoCorrigir: "Sem conexão. Não deu para guardar; o que você escreveu continua aí, tente de novo quando a rede voltar.",
    semConexaoCorrigirSemTexto: "Sem conexão. Não deu para guardar a correção; toque em Corrigir neste item e escreva de novo quando a rede voltar.",
    semConexaoTirar: "Sem conexão. Não deu para tirar; tente de novo quando a rede voltar.",
    semConexaoDesfazer: "Sem conexão. Não deu para desfazer; tente de novo quando a rede voltar.",
    /** Por que uma fonte não foi lida, na voz de quem fala com a pessoa (a fonte vai no começo da frase). */
    naoLida: {
      site: {
        endereco_invalido: "Site: o endereço não parece certo. Confira em Conta.",
        endereco_privado: "Site: o endereço não parece certo. Confira em Conta.",
        redirecionamento_invalido: "Site: o endereço não parece certo. Confira em Conta.",
        rede_social: "Site: o endereço é de uma rede social. Aqui vale o site da marca; o perfil a gente lê pelo Instagram ou pelo YouTube.",
        robots_proibe: "Site: ele pede que robôs não leiam, e a gente respeita.",
        robots_indisponivel: "Site: não respondeu. A gente tenta de novo em alguns dias.",
        erro_do_site: "Site: não respondeu. A gente tenta de novo em alguns dias.",
        tempo_esgotado: "Site: demorou demais para responder. A gente tenta de novo em alguns dias.",
        sem_resposta: "Site: não respondeu. A gente tenta de novo em alguns dias.",
        bloqueado_pelo_site: "Site: não deixou a gente ler.",
        nao_encontrado: "Site: não achamos a página. Confira o endereço em Conta.",
        grande_demais: "Site: não conseguimos tirar o texto dele.",
        nao_e_html: "Site: não conseguimos tirar o texto dele.",
        sem_texto:
          "Site: não conseguimos pegar o texto dele (alguns sites carregam o texto de um jeito que a gente não alcança). O que você respondeu já ajuda.",
        limite_de_requisicoes:
          "Site: foram páginas demais até chegar ao texto. Confira em Conta se o endereço é o da página principal do site.",
        // Um motivo novo no leitor sem frase aqui deixa de compilar (o `satisfies`), em vez de cair em "não deu para ler" em silêncio.
      } satisfies Record<MotivoLeituraSite, string>,
      rede: {
        nao_encontrado: "{rede}: não achamos este perfil. Confira o @ em Conta.",
        sem_videos: "{rede}: ainda não tem vídeo publicado para a gente ler.",
        conta_restrita: "{rede}: não conseguimos ler este perfil. Confira o @; o Instagram também só deixa ler conta profissional e sem restrição de idade.",
        desligada: "{rede}: a leitura está desligada por aqui por enquanto.",
        indisponivel: "{rede}: não deu para ler agora. A gente tenta de novo em alguns dias.",
      } as Record<string, string>,
      padraoSite: "Site: não deu para ler.",
      padraoRede: "{rede}: não deu para ler.",
    },
  },
  /** E38, partes 2 e 3: a leitura de cada perfil citado ou da própria marca, conferido na API de verdade. */
  contextoMarca: {
    titulo: "O que a IA viu nos perfis",
    subtitulo: "Perfis que você citou e o seu próprio, lidos de verdade nas redes.",
    vazio: "Ainda nada. Cite um concorrente ou um perfil que você admira, ou guarde o seu @, e a leitura aparece aqui.",
    rotuloConcorrente: "concorrente citado",
    rotuloAdmira: "perfil que você admira",
    rotuloPropriaMarca: "o seu perfil",
    pendente: "Ainda lendo este perfil.",
    naoEncontrado: "Não achamos este perfil na rede. Confira se o @ está certo.",
    /** E38 PR 2, acabamento a: o TikTok está desligado por decisão, não é @ errado. Frase neutra: serve ao concorrente citado e ao seu. */
    tiktokDesligado: "O TikTok ainda não é lido por aqui; este @ fica guardado.",
    semVideos: "Este perfil ainda não tem vídeo publicado para a gente ler.",
    contaRestrita:
      "Não conseguimos ler este perfil. Confira o @; o Instagram também só deixa ler conta profissional e sem restrição de idade.",
  },
};

/**
 * E37a, item 3: "Copiar para a sua IA" monta este texto por código, sem chamar IA nenhuma, a
 * partir da pergunta (`enunciado`), do que uma boa resposta tem (`oQueUmaBoaRespostaTem`, um por
 * pergunta) e das instruções fixas abaixo. A pessoa cola na IA que já usa e traz a resposta dela
 * de volta para o campo.
 */
const INSTRUCOES_TEXTO_PARA_IA =
  "Responda como se fosse eu, em primeira pessoa, só com fatos reais que você já sabe sobre mim " +
  "e o meu negócio. Dê exemplos, números e nomes de lugares e produtos quando souber. Se não " +
  "souber alguma coisa, diga o que falta em vez de inventar. Sem lista de tópicos: um texto " +
  "corrido de 5 a 10 linhas.";

export function montarTextoParaIA(pergunta: PerguntaBriefing): string {
  return [pergunta.enunciado, `Uma boa resposta tem: ${pergunta.oQueUmaBoaRespostaTem}`, INSTRUCOES_TEXTO_PARA_IA].join(
    "\n\n",
  );
}
