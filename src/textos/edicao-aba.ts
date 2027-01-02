import type { CodigoDeRecusa, EstadoDoVideo, EtapaDaEdicao, FiltroDaBiblioteca, MotivoDeIndisponivel } from "@/servicos/edicao-aba/contrato";
import { LIMITES_DA_ABA } from "@/servicos/edicao-aba/limites";

import { fraseDaEdicao, textosEdicao, type CodigoDaEdicao } from "./edicao";

/**
 * Os textos da aba Edição (PR 8 do plano do editor, desenho aprovado em `design/klaki-aba-edicao/` do editor de vídeo). Linguagem de quem dirige um negócio pequeno, a mesma da edição de hoje (`edicao.ts`):
 * as frases que já existiam (limite do mês, motivos de um vídeo que não deu, prazos, as etapas) são lidas de lá, nunca copiadas. Os números saem de `servicos/edicao-aba/limites.ts`.
 */
const minutosNoTotal = LIMITES_DA_ABA.duracaoTotalMaxS / 60;
const megasPorVideo = LIMITES_DA_ABA.megasPorVideoMax;
const tela = textosEdicao.tela;

/** O que o envio de hoje ainda não faz, dito na hora da recusa (nenhuma gasta uma edição do mês). */
export const frasesDoEnvioAindaNaoLigado = {
  umVideoPorVez: "Por enquanto é um vídeo por vez. Deixe só um e envie.",
  semRoteiro: "Por enquanto a edição precisa do roteiro de hoje.",
  pedidoPorTexto: "Pedir por texto ou voz no envio ainda não funciona. Escolha Deixar com a gente e peça a mudança depois de ver a prévia.",
  referencia: "Copiar o jeito de outro vídeo ainda não funciona. Escolha Deixar com a gente.",
};

/** Os códigos de recusa que são só da aba; os outros são os da edição de hoje (`CodigoDaEdicao`). */
const frasesDaAba = {
  "termos-pendentes": "Aceite os termos de uso para mandar vídeos. Abra o aplicativo de novo e toque em aceitar.",
  "video-nao-achado": "Não achamos esse vídeo. Volte para Seus vídeos e abra de novo.",
  "sem-videos": "Escolha pelo menos um vídeo para continuar.",
  "videos-demais": `Cada edição aceita até ${LIMITES_DA_ABA.videosPorEdicao} vídeos. Tire um para continuar.`,
  "minutos-demais": `Os vídeos juntos passam de ${minutosNoTotal} minutos. Tire um ou escolha vídeos mais curtos.`,
  "pedido-vazio": "Conte o que você quer, ou escolha Deixar com a gente.",
  "pedido-grande": `O pedido passou de ${LIMITES_DA_ABA.pedidoMaxCaracteres} letras. Encurte e tente de novo.`,
  "link-invalido": "Esse endereço não parece o link de um vídeo. Cole o endereço inteiro.",
  "sem-referencia": "Não achamos esse vídeo de referência. Escolha outro da lista.",
  "linha-invalida": "Não deu para guardar essa linha do tempo. Confira os trechos e tente de novo.",
  "linha-mudou": "A edição deste vídeo mudou enquanto você mexia. Abra a linha do tempo de novo para ver a versão nova.",
  "ainda-nao-ligado": "Esta parte ainda não funciona.",
  "dados-invalidos": "Não deu para entender o pedido. Confira os dados e tente de novo.",
} as const satisfies Record<Exclude<CodigoDeRecusa, CodigoDaEdicao>, string>;

/** A frase para a pessoa ler quando o servidor recusa. Nunca a mensagem técnica. */
export function fraseDeRecusa(codigo: CodigoDeRecusa): string {
  return codigo in frasesDaAba ? frasesDaAba[codigo as keyof typeof frasesDaAba] : fraseDaEdicao(codigo as CodigoDaEdicao);
}

/** Por que um botão está apagado. Aparece escrito embaixo dele, sempre. */
export const frasesDeIndisponivel: Record<MotivoDeIndisponivel, string> = {
  "ainda-nao-ligado": "Esta parte ainda não funciona.",
  "instagram-nao-ligado": "Ligue o seu Instagram na tela de Conta para publicar por aqui.",
  "limite-do-mes": fraseDaEdicao("limite-do-mes"),
  "ajustes-esgotados": fraseDaEdicao("refazer-demais"),
  "arquivo-saiu": fraseDaEdicao("arquivo-saiu"),
  "nesta-etapa": "Isto não é desta etapa do vídeo.",
};

/** A palavra de cada estado, que vai sempre ao lado do ícone: a cor nunca diz nada sozinha. */
const palavraDoEstado: Record<EstadoDoVideo, string> = {
  enviando: "Enviando",
  editando: "Editando",
  para_ver: "Para ver",
  pronto: "Pronto",
  postado: "Postado",
  falhou: "Não deu",
};

const nomeDoFiltro: Record<FiltroDaBiblioteca, string> = {
  todos: "Todos",
  editando: "Editando",
  para_ver: "Para ver",
  pronto: "Prontos",
  postado: "Postados",
  falhou: "Não deu",
};

/** A linha de baixo do cartão enquanto o vídeo anda: onde ele está. */
const linhaDaEtapa: Record<EtapaDaEdicao, string> = {
  enviando: "Enviando",
  ouvindo: "Ouvindo o que você falou",
  escolhendo: "Escolhendo o que fica",
  na_vez: "Esperando a vez",
  montando_previa: "Montando a prévia",
  refazendo: "Refazendo com o seu pedido",
  montando_final: "Montando o vídeo final",
};

/** O motivo curto de um vídeo que não deu, para a linha do cartão. A frase inteira (com o que fazer) fica na tela do vídeo. */
const motivoCurtoDaFalha: Partial<Record<CodigoDaEdicao, string>> = {
  "sem-som": "O vídeo está sem som",
  "sem-fala": "Ninguém falando no vídeo",
  "sem-video": "O arquivo não tem imagem",
  "qualidade-alta": "Gravado em qualidade maior que HD",
  "arquivo-saiu": "O vídeo saiu do servidor",
  "em-revisao": "A edição não fechou",
  curto: "O vídeo é curto demais",
  longo: "O vídeo é longo demais",
  "nao-abriu": "Não deu para abrir o vídeo",
  demorou: "A edição demorou demais",
  "envio-interrompido": "O envio foi interrompido",
  "envio-parado": "O envio ficou parado",
};

export function motivoCurtoDaFalhaDe(codigo: CodigoDaEdicao | null): string {
  return (codigo && motivoCurtoDaFalha[codigo]) || "Não deu para editar este vídeo";
}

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

  /** Quando a aba roda com o serviço de exemplo (vídeos de mentira), ela diz isso na cara. */
  avisoDeExemplo: {
    titulo: "Vídeos de exemplo",
    texto: "Esta versão da aba mostra vídeos de mentira, só para você ver como ela funciona. Nada do que você fizer aqui muda um vídeo de verdade.",
  },

  estados: palavraDoEstado,
  filtros: nomeDoFiltro,

  biblioteca: {
    titulo: "Seus vídeos",
    novoVideo: "Novo vídeo",
    carregando: "Carregando seus vídeos",
    grupoDosFiltros: "Mostrar",
    esperaVoce: (quantos: number) => (quantos === 1 ? "1 vídeo espera você" : `${quantos} vídeos esperam você`),
    esperaVoceAjuda: (quantos: number, titulo: string) => (quantos === 1 ? `${titulo}: veja a prévia e aprove.` : "Veja as prévias e aprove as que estiverem boas."),
    vazia: {
      titulo: "Você ainda não mandou nenhum vídeo",
      texto: "Mande os vídeos que você gravou. A gente corta as pausas e os erros, põe a legenda e deixa o vídeo pronto para postar.",
      primeiro: "Mandar o primeiro vídeo",
      roteiro: "Ver o roteiro de hoje",
    },
    erro: {
      titulo: "Não deu para abrir seus vídeos",
      texto: "Seus vídeos estão guardados. Só a lista não carregou.",
      detalhe: "Veja se a internet está funcionando e tente de novo.",
      tentar: "Tentar de novo",
    },
    semNesteFiltro: {
      titulo: "Nenhum vídeo aqui",
      texto: "Quando houver um vídeo nesta lista, ele aparece aqui.",
      verTodos: "Ver todos os vídeos",
    },
    cartao: {
      /** O nome que o leitor de tela lê no cartão inteiro. */
      nome: (titulo: string, estado: EstadoDoVideo, linha: string, duracaoFalada: string) => `${titulo}. ${palavraDoEstado[estado]}. ${linha}.${duracaoFalada ? ` ${duracaoFalada}.` : ""}`,
      linhaDaEtapa,
      enviando: (progresso: number | null) => (progresso === null ? "Enviando" : `Enviando, ${progresso}%`),
      previaPronta: (quando: string) => `A prévia ficou pronta ${quando}`,
      guardadoAte: (data: string) => `Fica guardado até ${data}`,
      prontoSemPrazo: "Pronto para postar",
      postadoEm: (data: string) => `Postado no Instagram em ${data}`,
      postadoSemData: "Postado no Instagram",
    },
  },

  novo: {
    titulo: "Novo vídeo",
    videos: {
      titulo: "Vídeos para editar",
      escolher: "Escolher os vídeos",
      escolherAjuda: "Mande um ou mais vídeos gravados no celular. A gente junta e corta.",
      regras: `Grave em pé, em HD (1080p). Até ${LIMITES_DA_ABA.videosPorEdicao} vídeos, ${minutosNoTotal} minutos no total e ${megasPorVideo} MB cada um. Fale perto do microfone.`,
      nomeDoVideo: (n: number) => `Vídeo ${n}`,
      tirar: (n: number) => `Tirar o Vídeo ${n}`,
      detalhe: (duracao: string, megas: string) => (duracao ? `${duracao}, ${megas} MB` : `${megas} MB`),
      juntos: (tempo: string) => `Juntos, ${tempo}. A gente escolhe a melhor ordem, e você pode mudar depois na linha do tempo.`,
      adicionar: "Adicionar mais um vídeo",
      lendo: "Lendo o vídeo",
    },
    /** Quando o servidor aceita um vídeo por vez: os mesmos textos, no singular. */
    um: {
      titulo: "Seu vídeo",
      escolher: "Escolher o vídeo",
      escolherAjuda: "Mande um vídeo gravado no celular. A gente corta e monta.",
      regras: `Grave em pé, em HD (1080p). Um vídeo de até ${minutosNoTotal} minutos e ${megasPorVideo} MB. Fale perto do microfone.`,
      nomeDoVideo: () => "Seu vídeo",
      tirar: () => "Tirar o vídeo",
      adicionar: "Trocar o vídeo",
      envioTitulo: "Enviando seu vídeo",
      progresso: "Envio do vídeo",
    },
    roteiro: {
      titulo: "Usar o roteiro de hoje",
      ajuda: (titulo: string) => `${titulo}. A gente edita seguindo o que você escreveu: a fala, o que entra na tela e o ritmo.`,
      qual: "Qual roteiro",
      deHoje: "O roteiro de hoje",
      nenhumServe: "Nenhum roteiro de hoje serve para editar. A edição precisa de um roteiro de vídeo curto, com fala.",
      fazer: "Fazer um roteiro",
    },
    jeitos: {
      grupo: "Como você quer pedir",
      titulo: "O que você quer do vídeo?",
      /** Quando o servidor só aceita um jeito, não há o que escolher. */
      tituloSemEscolha: "Como vamos editar",
      referencia: { nome: "Um vídeo como referência", ajuda: "Mostre um vídeo de que você gostou e a gente copia o jeito de editar." },
      falar: { nome: "Falar o que você quer", ajuda: "Grave um áudio curto contando o que quer." },
      escrever: { nome: "Escrever o que você quer", ajuda: "Conte em poucas linhas." },
      nada: { nome: "Deixar com a gente", ajuda: "A gente usa o que está funcionando no seu ramo." },
    },
    referencia: {
      grupo: "De onde vem a referência",
      link: "Colar um link",
      arquivo: "Enviar um vídeo",
      setor: "Referências do setor",
      campoDoLink: "Link do vídeo",
      exemploDoLink: "Cole aqui o endereço do vídeo",
      ajudaDoLink: "Pode ser do Instagram, do TikTok ou do YouTube.",
      escolherArquivo: "Escolher o vídeo de referência",
      escolherArquivoAjuda: "Um vídeo que você gostou, do jeito que você quer o seu.",
      nomeDoArquivo: "Vídeo de referência",
      trocarArquivo: "Trocar o vídeo de referência",
      grupoDoSetor: "Os vídeos que estão funcionando no seu setor",
      semNoSetor: "Ainda não há vídeos do seu setor para mostrar aqui. Escolha outro jeito de pedir.",
      noAr: (quando: string) => `No ar ${quando}`,
      aviso: "A gente usa só o jeito do vídeo: ritmo, cortes e legenda. O vídeo de referência não vira o seu, e o arquivo que você mandar é apagado depois.",
    },
    falar: {
      ajuda: "Toque e fale. Por exemplo: quero cortes rápidos, legenda grande e o preço no final.",
      rotulo: "O que você disse",
    },
    escrever: {
      rotulo: "O que você quer?",
      exemplo: "Por exemplo: deixar a abertura mais curta, manter a parte do preço, tirar a frase do meio.",
    },
    nada: {
      texto: (comRoteiro: boolean) =>
        `Tudo bem. A gente escolhe o ritmo, os cortes e a legenda que estão funcionando no seu ramo.${comRoteiro ? " E segue o roteiro de hoje." : ""} Você vê a prévia antes de aprovar.`,
    },
    contador: (n: number, max: number) => `${n} de ${max}`,
    enviar: "Enviar para editar",
    conta: (usadas: number, limite: number) => `Este vídeo conta como uma edição. Você usou ${usadas} de ${limite} edições neste mês.`,
    /** Por que "Enviar para editar" está apagado. Sempre escrito embaixo do botão. */
    motivo: {
      semVideos: "Escolha pelo menos um vídeo para continuar.",
      semTexto: "Escreva o que você quer, ou escolha Deixar com a gente.",
      semAudio: "Grave o que você quer, ou escolha Deixar com a gente.",
      semLink: "Cole o link do vídeo, ou escolha Deixar com a gente.",
      semArquivoDeReferencia: "Escolha o vídeo de referência, ou escolha Deixar com a gente.",
      semReferenciaDoSetor: "Escolha uma referência da lista, ou escolha Deixar com a gente.",
      aindaLendo: "Espere a gente ler os vídeos que você escolheu.",
      semRoteiro: "Faça um roteiro de hoje para continuar.",
    },
    envio: {
      titulo: "Enviando seus vídeos",
      enviado: "Enviado",
      esperando: "Esperando a vez",
      enviando: (porcento: number) => `Enviando, ${porcento}%`,
      progresso: (n: number) => `Envio do Vídeo ${n}`,
      naoFechar: tela.naoFechar,
      cancelar: tela.cancelarEnvio,
      falhou: "Não deu para enviar agora. Veja se a internet está funcionando e tente de novo.",
      /** A rede caiu: o vídeo continua escolhido e tentar de novo não gasta outra edição (o servidor aceita o pedido repetido). */
      caiu: "A conexão caiu antes de terminar. Seu vídeo continua escolhido: quando a internet voltar, toque em Enviar para editar de novo. Isso não gasta outra edição.",
      cancelado: "O envio foi cancelado.",
      // O envio parou sem dizer se o vídeo chegou (a conexão caiu, ou veio um erro do caminho): a tela pergunta ao servidor. As três frases abaixo valem para os dois casos.
      conferindo: "Conferindo",
      conferindoAviso: "O envio parou. Estamos conferindo se o vídeo chegou. Não feche esta tela.",
      aindaRecebendo:
        "Ainda não terminamos de receber seu vídeo. Espere um minuto e toque em Enviar para editar: se ele já tiver chegado, a gente abre, sem gastar outra edição.",
      semConferir:
        "O envio parou no fim e não deu para conferir se o vídeo chegou. Espere um pouco e toque em Enviar para editar: se ele já tiver chegado, a gente abre, sem gastar outra edição.",
      // Quando desfazer o pedido também não dá (ou a resposta se perde), ele pode ter ficado no servidor: a frase não pode dizer que foi desfeito.
      canceladoSemDesfazer: "O envio parou, mas o pedido pode ter ficado em Seus vídeos. Abra lá para ver.",
      // Depois da queda a pessoa mudou o vídeo, o roteiro ou o pedido: o anterior não passa pelo novo, e o novo não é mandado sem ela saber que o anterior conta.
      anteriorChegou: "O envio anterior chegou e já está em Seus vídeos, contando como uma edição. Se enviar o que está escolhido agora, conta como outra.",
      verAnterior: "Ver o vídeo anterior",
      anteriorAindaChegando: "O envio anterior ainda pode estar chegando. Espere um minuto e toque em Enviar para editar de novo: se ele tiver chegado, a gente avisa antes de mandar o novo.",
      anteriorSemConferir: "Ainda não deu para conferir se o envio anterior chegou. Espere um pouco e toque em Enviar para editar de novo: antes de mandar o novo, a gente confere.",
    },
    /** As recusas do servidor que chegam sem frase própria para a pessoa. */
    recusa: {
      semSessao: "Sua sessão acabou. Entre de novo para enviar o vídeo.",
      entrar: "Entrar de novo",
      semAssinatura: "Para continuar, a conta precisa de uma assinatura ativa.",
      assinar: "Ver a assinatura",
      semPermissao: "Não deu para enviar com esta conta agora. Atualize a página e tente de novo.",
    },
    avisoDoExemplo: "Nada é enviado de verdade nesta versão de exemplo.",
  },

  espera: {
    voltar: "Seus vídeos",
    resumo: (quantos: number, tempo: string) => `${quantos} ${quantos === 1 ? "vídeo" : "vídeos"}, ${tempo}`,
    etapas: "Etapas da edição",
    feito: "Feito. ",
    agora: "Agora. ",
    depois: "Depois. ",
    lista: (quantos: number) => [
      {
        titulo: quantos === 1 ? "Enviando seu vídeo" : "Enviando seus vídeos",
        feito: quantos === 1 ? "Seu vídeo chegou" : "Seus vídeos chegaram",
        // Esta tela nunca envia (o envio é da folha "Novo vídeo") e o servidor não conta o que já chegou: ela não sabe se o envio parou ou segue em outro lugar, e diz as duas coisas.
        ajuda: "Se a internet caiu ou a tela de envio fechou, o envio parou: cancele e envie de novo. Se ele ainda está indo em outro aparelho ou em outra janela, deixe aquela tela aberta.",
      },
      { titulo: "Ouvindo o que você falou", feito: "O que você falou foi escrito", ajuda: "A gente escreve a fala para fazer a legenda e achar os melhores trechos." },
      { titulo: "Escolhendo o que fica", feito: "Os cortes foram escolhidos", ajuda: "A gente tira os erros e as pausas e escolhe a ordem." },
      { titulo: "Montando a prévia", feito: "A prévia ficou pronta", ajuda: "Cortes, legenda e título, em qualidade menor para ser rápido." },
    ],
    refazendo: (quantos: number) => [
      { titulo: quantos === 1 ? "Vídeo enviado" : "Vídeos enviados", feito: quantos === 1 ? "Seu vídeo já está aqui" : "Seus vídeos já estão aqui", ajuda: "" },
      { titulo: "Entendendo o seu pedido", feito: "O pedido foi entendido", ajuda: "A gente muda só o que você pediu e deixa o resto como está." },
      { titulo: "Montando a prévia de novo", feito: "A prévia ficou pronta", ajuda: "Cortes, legenda e título, em qualidade menor para ser rápido." },
    ],
    enviandoDetalhe: (atual: number, total: number, porcento: number) => (total === 1 ? `Enviando o vídeo, ${porcento}%` : `Enviando o vídeo ${atual} de ${total}, ${porcento}%`),
    naVez: tela.esperandoAVez,
    montandoPrevia: (porcento: number | null) => (porcento === null ? "Montando a prévia" : tela.montandoPrevia(porcento)),
    progressoDaPrevia: "Montagem da prévia",
    progressoDoEnvio: (quantos: number) => (quantos === 1 ? "Envio do vídeo" : "Envio dos vídeos"),
    cancelarEnvio: tela.cancelarEnvio,
    preparando: "Leva alguns minutos e você pode sair desta tela: a gente avisa aqui quando a prévia estiver pronta.",
    plano: {
      titulo: "O plano de cortes",
      vazio: "Os cortes aparecem aqui quando a gente terminar de escolher.",
      cheio: (trechos: number, segundos: number) => `${trechos} ${trechos === 1 ? "trecho" : "trechos"}, ${segundos} s de vídeo. Você pode mexer nos cortes quando a prévia ficar pronta.`,
    },
    pronta: { titulo: "A prévia ficou pronta", texto: "Assista antes de aprovar.", ver: "Ver a prévia" },
    enquantoIsso: {
      titulo: "Enquanto isso",
      roteiro: { nome: "Ver o roteiro de hoje", ajuda: "Para o próximo vídeo." },
      setor: { nome: "Ver o que está funcionando no seu setor", ajuda: "Os vídeos que mais estão sendo vistos." },
      outro: { nome: "Mandar outro vídeo", ajuda: "Ele entra na fila e a gente edita depois." },
      avisar: { nome: "Avisar no celular quando ficar pronto", ajuda: "A gente manda um aviso, mesmo com o aplicativo fechado." },
    },
  },

  entrega: {
    voltar: "Seus vídeos",
    cabeca: {
      previa: tela.previaTitulo,
      montando: "Montando o vídeo final",
      pronto: tela.prontoTitulo,
      postado: "Seu vídeo foi postado",
    },
    etiqueta: { previa: "Prévia", montando: "Montando", pronto: "Pronto", postado: "Postado" },
    previaAjuda: tela.previaAjuda,
    valeConferir: tela.avisosTitulo,
    aprovar: tela.aprovar,
    aprovando: "Aprovando",
    ajustes: (restantes: number) => (restantes <= 0 ? "Você não tem mais ajustes neste vídeo." : tela.refazerRestantes(restantes)),
    caminhos: {
      // `ajudaSoEscrita`: no exemplo não há botão de falar, então a ajuda não pode mandar falar.
      pedir: { nome: "Pedir uma mudança", ajuda: "Escreva ou fale o que quer mudar.", ajudaSoEscrita: "Escreva o que quer mudar." },
      linha: { nome: "Mexer na linha do tempo", ajuda: "Aparar, trocar a ordem, mudar a legenda." },
      titulo: "Mudar alguma coisa",
    },
    pedido: {
      voce: "Você pediu:",
      feito: "Feito:",
      enviado: tela.refazeu,
      manual: "Você mexeu na linha do tempo.",
      manualAjuda: "A prévia já mostra as suas mudanças. Confira antes de aprovar.",
    },
    montando: {
      titulo: (porcento: number | null) => (porcento === null ? tela.montandoSemNumero : tela.montandoFinal(porcento)),
      texto: "Isso leva alguns minutos. Você pode sair desta tela: o vídeo aparece em Seus vídeos quando ficar pronto.",
      progresso: "Montagem do vídeo final",
    },
    postado: {
      titulo: "Publicado no Instagram.",
      quando: (data: string, hora: string) => `Em ${data}, às ${hora}.`,
      ver: "Ver no Instagram",
      abreEmOutraAba: " (abre em outra aba)",
    },
    pronto: {
      guardado: tela.prontoAjuda,
      publicar: tela.publicar,
      baixar: tela.baixarVideo,
      baixarLegenda: tela.baixarLegenda,
      legendaAjuda: tela.legendaAjuda,
      semMusica: tela.semMusica,
      ligarInstagram: "Ligue o seu Instagram na tela de Conta para publicar por aqui.",
      irParaConta: "Ir para a Conta",
    },
    novoVideo: tela.novoVideo,
    tira: {
      titulo: "De onde veio cada trecho",
      video: (n: number) => `Vídeo ${n}`,
      resumo: (trechos: number, total: number) => `Plano de cortes: ${trechos} ${trechos === 1 ? "trecho" : "trechos"}, ${total} segundos.`,
      trecho: (n: number, s: number) => `Vídeo ${n}, ${s} segundos`,
    },
    player: {
      tocar: "Assistir ao vídeo",
      pausar: "Pausar o vídeo",
      semArquivo: "Não há vídeo para tocar agora.",
    },
    aviso: { baixando: "O vídeo começou a baixar.", baixandoLegenda: "A legenda começou a baixar." },
    semConexao: tela.semConexao,
    erroGenerico: tela.erroGenerico,
  },

  pedir: {
    titulo: "Pedir uma mudança",
    rotulo: tela.refazerRotulo,
    exemplo: tela.refazerAjuda,
    falar: "Falar o pedido",
    ideias: "Ideias",
    grupoDasIdeias: "Ideias de pedido",
    sugestoes: ["Tirar o começo", "Deixar a legenda maior", "Cortar mais rápido", "Tirar as pausas"],
    enviar: tela.refazerEnviar,
    voltar: tela.refazerVoltar,
    semTexto: "Conte o que você quer mudar, em poucas palavras.",
    ajustes: tela.refazerRestantes,
    enviando: "Enviando o pedido",
  },

  publicar: {
    titulo: "Publicar no Instagram",
    vaiSair: (conta: string) => `Vai sair no Instagram @${conta}.`,
    onde: "Onde publicar",
    reels: "Reels",
    story: "Story",
    ajudaDoReels: "Reels: vídeo na vertical, como o celular gravou.",
    ajudaDoStory: "Story: vídeo como o celular gravou, até 60 segundos. O Story não leva legenda.",
    legenda: "Legenda",
    legendaAjuda: "Já vem preenchida com o texto do seu roteiro. Mude o que quiser.",
    contador: (n: number, max: string) => `${n} de ${max} letras`,
    aviso: "Vai sair o seu vídeo editado, o que você acabou de aprovar. Ele não leva música: depois de publicar, você pode trocar o áudio no próprio Instagram.",
    publicar: "Publicar agora",
    publicando: "Publicando",
    semRevisao: "Ao tocar em Publicar, o vídeo vai direto para o seu Instagram, sem passar por revisão nossa.",
    naoSaiu: "Não deu para publicar",
    naoSaiuAjuda: "Seu vídeo continua guardado. Se preferir, baixe e poste você mesmo.",
  },

  /** O vídeo que não deu certo, e o que fazer. A frase de cada motivo é a da edição de hoje (`fraseDaEdicao`). */
  falha: {
    titulo: tela.revisaoTitulo,
    guardado: tela.revisaoGuarda,
    sairDoServidor: { titulo: "Este vídeo já saiu do servidor", detalhe: "O vídeo editado e a legenda ficam guardados por 7 dias.", enviarDeNovo: "Enviar de novo" },
    enviarOutro: tela.novoVideo,
    voltar: "Voltar para Seus vídeos",
    naoAbre: { titulo: "O vídeo não abriu aqui", texto: tela.videoNaoAbriu, baixar: tela.baixarVideo, tentar: "Tentar de novo" },
  },

  /** A página do vídeo quando a leitura falha (o `error.tsx` da rota). */
  erroDoVideo: {
    titulo: "Não deu para abrir este vídeo",
    texto: "Seu vídeo está guardado. Só a tela não carregou.",
    detalhe: "Veja se a internet está funcionando e tente de novo.",
    tentar: "Tentar de novo",
    voltar: "Voltar para Seus vídeos",
  },
  carregandoVideo: "Abrindo o vídeo",

  /** O endereço de um vídeo que não existe, ou que é de outra marca (a resposta é a mesma para os dois). */
  naoAchado: {
    titulo: "Não achamos esse vídeo",
    texto: "Ele pode ter saído do servidor, ou o endereço está errado. Volte para Seus vídeos e abra de novo.",
    voltar: "Voltar para Seus vídeos",
  },

  linha: {
    titulo: "Linha do tempo",
    voltar: "Voltar",
    concluir: "Concluir",
    carregando: "Abrindo a linha do tempo",
    semLinha: {
      titulo: "A linha do tempo ainda não está pronta",
      texto: "Ela aparece quando a prévia ficar pronta. Assim você mexe nos cortes de verdade.",
      voltar: "Voltar para o vídeo",
    },
    erro: {
      titulo: "A linha do tempo não abriu",
      texto: "Seu vídeo está guardado. Só a linha do tempo não carregou.",
      detalhe: "Você ainda pode pedir a mudança por texto, na tela da prévia.",
      tentar: "Tentar de novo",
      voltar: "Voltar para a prévia",
    },
    reprodutor: {
      tocar: "Tocar",
      pausar: "Pausar",
      posicao: "Posição no vídeo",
      valor: (atual: string, total: string) => `${atual} de ${total}`,
      desfazer: "Desfazer",
      refazer: "Refazer",
    },
    trilhas: {
      grupo: "Linha do tempo, com os cortes, a legenda e o som. Role para os lados para andar no tempo.",
      cortes: "Cortes",
      legenda: "Legenda",
      som: "Som",
      video: (n: number) => `Vídeo ${n}`,
      trecho: (n: number, video: number, de: string, ate: string, semSom: boolean, escolhido: boolean) =>
        `Trecho ${n}: Vídeo ${video}, de ${de} a ${ate}${semSom ? ", sem som" : ""}${escolhido ? ", escolhido" : ""}`,
      aparaOComeco: "Aparar o começo do trecho",
      aparaOFim: "Aparar o fim do trecho",
      blocoDaLegenda: (n: number, texto: string) => `Legenda do trecho ${n}: ${texto}`,
      aproximar: "Aproximar a linha do tempo",
      afastar: "Afastar a linha do tempo",
    },
    previa: {
      rotulo: (segundo: number, video: number, legenda: string, semSom: boolean) =>
        `Prévia no segundo ${segundo}: Vídeo ${video}${legenda ? `, legenda: ${legenda}` : ", sem legenda"}${semSom ? ", sem som" : ""}`,
      semSom: "Sem som",
    },
    ferramentas: {
      grupo: "Ferramentas",
      anterior: "Trecho anterior",
      seguinte: "Trecho seguinte",
      nome: (n: number, video: number) => `Trecho ${n}: Vídeo ${video}`,
      cortar: "Cortar",
      aparar: "Aparar",
      apagar: "Apagar",
      mover: "Mover",
      legenda: "Legenda",
      som: "Som",
      pronto: "Pronto",
      notaDoCorte: "Cortar divide o trecho onde está a linha vertical.",
      semCorte: "Para cortar, leve a linha vertical para dentro do trecho, a pelo menos 1 segundo de cada ponta.",
      umSoTrecho: "Há um só trecho.",
      apagarNaoCabe: "Apagar fica de fora: o vídeo precisa de pelo menos um trecho.",
      primeiro: "Este já é o primeiro trecho.",
      ultimo: "Este já é o último trecho.",
    },
    aparar: {
      titulo: (n: number) => `Aparar o trecho ${n}`,
      ajuda: (segundos: string) => `Tire ou ponha de volta meio segundo do começo e do fim. Este trecho tem ${segundos} s.`,
      comeco: "Começo",
      fim: "Fim",
      tirar: "Tirar meio segundo",
      voltar: "Pôr de volta",
      tirarNoComeco: "Tirar meio segundo no começo do trecho",
      tirarNoFim: "Tirar meio segundo no fim do trecho",
      voltarNoComeco: "Pôr de volta meio segundo no começo do trecho",
      voltarNoFim: "Pôr de volta meio segundo no fim do trecho",
      curto: "O trecho precisa ficar com pelo menos 1 segundo.",
      semMaisAntes: "Não há mais vídeo antes deste ponto.",
      semMaisDepois: "Não há mais vídeo depois deste ponto.",
    },
    mover: {
      titulo: (n: number) => `Mover o trecho ${n}`,
      ajuda: (n: number, total: number) => `Este é o trecho ${n} de ${total}. Mova para mudar a ordem dos cortes.`,
      paraOComeco: "Para o começo",
      paraOFim: "Para o fim",
    },
    legendaDoTrecho: {
      titulo: "Legenda",
      rotulo: "Texto deste trecho",
      exemplo: "Sem legenda neste trecho. Escreva para pôr uma.",
      salvar: "Salvar o texto",
      motivoDeSalvar: "Mude o texto para poder salvar.",
      tirar: "Tirar a legenda deste trecho",
      estilo: "Estilo da legenda inteira",
      tamanho: "Tamanho",
      menor: "Menor",
      maior: "Maior",
      niveis: { p: "Pequena", m: "Média", g: "Grande" },
      cor: "Cor",
      cores: { branco: "Branco", lima: "Lima", amarelo: "Amarelo" },
      posicao: "Posição",
      posicoes: { topo: "Em cima", meio: "No meio", base: "Embaixo" },
      maiusculas: "Letras maiúsculas",
    },
    som: {
      titulo: "Som",
      trecho: (video: number, faixa: string) => `Trecho escolhido: Vídeo ${video}, de ${faixa}.`,
      semSom: "Este vídeo não tem som.",
      chave: "Som deste trecho",
      ligado: "Ligado",
      desligado: "Desligado",
      volume: "Volume deste trecho",
      volumeEm: (porcento: number) => `${porcento} por cento`,
      semMusica: "O vídeo sai sem música. Você escolhe a música na hora de postar.",
    },
    pedirMudanca: "Peça uma mudança",
    pedirComMudancas: "Você mexeu na linha do tempo e ainda não concluiu. Se pedir a mudança por texto, o que você mexeu aqui não vale.",
    abrirDeNovo: "Abrir de novo",
    descartar: {
      titulo: "Descartar as mudanças?",
      texto: "Você mexeu na linha do tempo e ainda não concluiu. Se voltar agora, a prévia continua como estava.",
      continuar: "Continuar editando",
      descartar: "Descartar e voltar",
    },
    avisos: {
      cortado: "Trecho cortado em dois.",
      apagado: "Trecho apagado. Dá para desfazer.",
      legendaTirada: "Legenda tirada deste trecho.",
    },
    faixa: (de: string, ate: string) => `${de} a ${ate}`,
  },
} as const;

/** O roteiro de hoje que a aba não oferece (vídeo longo ou sem fala) e que chegou mesmo assim no envio. */
export const fraseDeRoteiroQueNaoSeEdita = "Esse roteiro não dá para editar: a edição precisa de um roteiro de vídeo curto, com fala. Escolha outro.";
