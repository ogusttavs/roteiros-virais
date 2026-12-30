/**
 * O contrato da aba Edição (PR 8 do plano do editor): tudo o que as telas pedem ao servidor, com os tipos. As telas só conhecem ESTE arquivo; quem fala com o banco e com a fila (os PRs 3 a 7)
 * implementa `ServicoDaAbaEdicao` e troca a linha de `index.ts` que hoje devolve o exemplo (`exemplo.ts`). Depois da troca, roda-se de novo `prova-de-isolamento.ts` contra a implementação nova.
 *
 * Regras do contrato, valem para quem implementa:
 *  1. A marca vem sempre da sessão, é o PRIMEIRO parâmetro de todo método e nunca vem do navegador. Um vídeo de outra marca responde igual a um vídeo que não existe (`video-nao-achado`), nos
 *     métodos que leem e nos que mudam. A resposta nunca diz "existe, mas não é seu".
 *  2. Tudo que a tela mostra vem pronto daqui: o servidor diz o estado, a etapa, o número (ou `null` quando não sabe: a tela nunca inventa porcentagem) e o que se pode fazer (`acoes`).
 *  3. O que ainda não funciona vem como `{ disponivel: false, motivo }`: a tela mostra o botão apagado e a razão, nunca quebra.
 *  4. Cada ação que muda algo devolve o vídeo já no estado seguinte. Assim a tela mostra o que vem depois sem perguntar de novo, e vale tanto para a prévia que espera o servidor (o estado volta
 *     como "editando") quanto para a que roda no aparelho (o estado continua "para ver").
 *  5. Tempo em segundos, datas em texto ISO 8601 (o que vai e volta pelo servidor sem perder nada), ids em texto.
 *  6. As frases de recusa (`Recusa.frase`) já são para a pessoa ler: o texto de `textos/edicao-aba.ts` e `textos/edicao.ts`, nunca a mensagem técnica.
 */
import type { CodigoDaEdicao } from "@/textos/edicao";

import { LIMITES_DA_ABA } from "./limites";

export { LIMITES_DA_ABA };

/** A marca (a conta do cliente) de que a tela é. Sempre a da sessão. */
export type MarcaId = number;
/** O id de um vídeo da biblioteca, em texto. Não é o id de uma linha de `edicoes`: quem implementa decide o que há por trás. */
export type IdDoVideo = string;

/* ------------------------------------------------------------------------------------------------ o que se pode fazer */

/** Por que algo está apagado. A frase de cada um está em `textos/edicao-aba.ts` (`indisponivel`). */
export type MotivoDeIndisponivel =
  /** Esta parte depende de uma etapa que ainda não foi ligada (hoje, o exemplo). */
  | "ainda-nao-ligado"
  | "instagram-nao-ligado"
  | "limite-do-mes"
  | "ajustes-esgotados"
  | "arquivo-saiu"
  /** A ação não é desta etapa do vídeo. A tela não mostra o botão nesse caso; o valor existe só para o tipo ficar completo. */
  | "nesta-etapa";

export type Possibilidade = { disponivel: true } | { disponivel: false; motivo: MotivoDeIndisponivel };

export const DISPONIVEL: Possibilidade = { disponivel: true };
export function indisponivel(motivo: MotivoDeIndisponivel): Possibilidade {
  return { disponivel: false, motivo };
}

/** O que a pessoa pode fazer com este vídeo agora. Cada tela lê daqui para ligar ou apagar o botão. */
export type AcoesDoVideo = {
  assistir: Possibilidade;
  aprovar: Possibilidade;
  pedirMudanca: Possibilidade;
  mexerNaLinhaDoTempo: Possibilidade;
  postar: Possibilidade;
  baixar: Possibilidade;
  baixarLegenda: Possibilidade;
  cancelar: Possibilidade;
};

/** Uma recusa: o que a pessoa lê (`frase`) e o código para o teste e o registro. Nunca a mensagem técnica. */
export type CodigoDeRecusa =
  | CodigoDaEdicao
  | "video-nao-achado"
  | "sem-videos"
  | "videos-demais"
  | "minutos-demais"
  | "pedido-vazio"
  | "pedido-grande"
  | "link-invalido"
  | "sem-referencia"
  | "linha-invalida"
  | "linha-mudou"
  | "ainda-nao-ligado"
  /** A pessoa ainda não aceitou os termos de uso em vigor. */
  | "termos-pendentes"
  /** O pedido que chegou do navegador não tem a forma certa. Só acontece com uma chamada adulterada, nunca pela tela. A ação do servidor devolve este código; o serviço nunca. */
  | "dados-invalidos";

export type Recusa = { ok: false; codigo: CodigoDeRecusa; frase: string };
export type Resultado<T> = { ok: true; dado: T } | Recusa;

/* ------------------------------------------------------------------------------------------------ a lista */

/** Os seis estados que a pessoa vê, sempre com ícone e palavra. */
export type EstadoDoVideo = "enviando" | "editando" | "para_ver" | "pronto" | "postado" | "falhou";

/**
 * Em que ponto da edição o vídeo está. Vale `null` quando o vídeo não está andando (para ver, pronto, postado, não deu).
 * `enviando` é o estado "enviando"; as outras só existem em "editando". `montando_final` é depois de aprovar (a tela é a Entrega, não a Espera).
 */
export type EtapaDaEdicao = "enviando" | "ouvindo" | "escolhendo" | "na_vez" | "montando_previa" | "refazendo" | "montando_final";

export type VideoNaLista = {
  id: IdDoVideo;
  titulo: string;
  estado: EstadoDoVideo;
  etapa: EtapaDaEdicao | null;
  /** De 0 a 100 quando o servidor sabe; `null` quando não sabe (o anel só gira). */
  progresso: number | null;
  /** Duração do vídeo pronto (ou a soma dos enviados, enquanto ele não existe). `null` quando ainda não se sabe. */
  duracaoS: number | null;
  /** Um quadro do próprio vídeo. `null`: a tela mostra a capa neutra. */
  capaUrl: string | null;
  /** Quando o estado mudou por último. A lista mostra o mais novo primeiro. */
  atualizadoEm: string;
  /** Até quando o arquivo fica guardado no servidor (o bruto 48 horas, o editado 7 dias). */
  guardadoAte: string | null;
  postadoEm: string | null;
  /** Só em "não deu": o motivo, com a mesma lista de frases da edição de hoje (`fraseDaEdicao`). */
  falha: CodigoDaEdicao | null;
};

/** Os filtros da Biblioteca. "Editando" junta "enviando" e "editando". */
export type FiltroDaBiblioteca = "todos" | "editando" | "para_ver" | "pronto" | "postado" | "falhou";

/* ------------------------------------------------------------------------------------------------ um vídeo, por inteiro */

/** Um trecho do vídeo pronto e de qual vídeo enviado ele veio (1, 2, 3...). Alimenta a tira de cortes. */
export type TrechoDoPlano = { video: number; duracaoS: number };
export type PlanoDeCortes = {
  /** Os vídeos que a pessoa mandou, na ordem em que mandou. */
  videos: { numero: number; duracaoS: number; capaUrl: string | null }[];
  trechos: TrechoDoPlano[];
};

/** Um aviso do "Vale conferir". `texto` já vem escrito, com o segundo dentro dele quando há um. `segundo` é `null` quando o aviso não aponta um momento do vídeo (os da edição de hoje não apontam). */
export type AvisoDeConferencia = { segundo: number | null; texto: string };

/** O que a pessoa pediu e o que foi feito, para ela ver que foi entendida. */
export type PedidoFeito = {
  texto: string;
  /** O que foi feito, em uma frase. `null` enquanto a edição refaz. */
  feito: string | null;
  /** `true` quando a pessoa mexeu na linha do tempo em vez de pedir por texto. */
  manual: boolean;
};

export type VideoCompleto = VideoNaLista & {
  quantidadeDeVideos: number;
  /** A soma dos vídeos que a pessoa enviou, para "3 vídeos, 2 min 14 s". */
  duracaoDosEnviadosS: number | null;
  /** `null` até o plano existir (a Espera mostra a tira vazia). */
  plano: PlanoDeCortes | null;
  avisos: AvisoDeConferencia[];
  /** Quantos pedidos de mudança por texto ainda cabem neste vídeo. */
  ajustesRestantes: number;
  pedido: PedidoFeito | null;
  /** A prévia e o vídeo final, para tocar. `null`: ainda não existe, ou esta implementação não tem o arquivo. */
  previaUrl: string | null;
  finalUrl: string | null;
  /** O arquivo da legenda, para baixar. `null`: não existe ainda, ou esta implementação não tem o arquivo. */
  legendaUrl: string | null;
  /** Em "na vez": quantos vídeos estão na frente e quantos minutos a espera deve levar. */
  fila: { aFrente: number; minutos: number } | null;
  /** O Instagram em que o vídeo sairia, sem o arroba. `null` quando a marca não ligou o Instagram. */
  instagram: string | null;
  /** A legenda do post, já preenchida com a do roteiro. */
  legendaDoPost: string;
  acoes: AcoesDoVideo;
};

/* ------------------------------------------------------------------------------------------------ o que a pessoa pede */

export type ArquivoDoPedido = {
  nome: string;
  duracaoS: number | null;
  bytes: number;
  /**
   * O tipo que o navegador diz (`File.type`). Opcional. Quando vem, é ELE que decide na abertura: só `video/mp4` ou `video/quicktime`, e a extensão não é olhada (a mesma regra da tela de hoje). Sem
   * ele (ou vazio), vale a extensão do nome (`.mp4` ou `.mov`). Os bytes são conferidos no envio do arquivo.
   */
  tipo?: string;
};

export type OrigemDaReferencia =
  | { tipo: "link"; url: string }
  | { tipo: "arquivo"; arquivo: ArquivoDoPedido }
  | { tipo: "setor"; referenciaId: string };

/** Os quatro jeitos de dizer o que se quer. "Falar" chega aqui já escrito: o que a pessoa disse, que ela pode corrigir antes de enviar. */
export type JeitoDePedir =
  | { jeito: "nada" }
  | { jeito: "escrever"; texto: string }
  | { jeito: "falar"; texto: string }
  | { jeito: "referencia"; origem: OrigemDaReferencia };

export type PedidoDeNovoVideo = {
  /** Metadados dos vídeos escolhidos. O arquivo vai depois, por `PUT /api/edicao-aba/<id>/video`. */
  videos: ArquivoDoPedido[];
  /** O roteiro de hoje usado como pedido, ou `null`. */
  roteiroId: number | null;
  pedido: JeitoDePedir;
};

export type PedidoDePostar = { onde: "reels" | "story"; legenda: string };

/* ------------------------------------------------------------------------------------------------ o contexto da marca */

/** Só entram os de hoje que dão para editar: vídeo curto e com fala. */
export type RoteiroDoDia = { id: number; titulo: string };
export type ReferenciaDoSetor = { id: string; titulo: string; duracaoS: number; noArDesde: string };

/** O que o "Novo vídeo" precisa saber da marca. */
export type ContextoDoNovoVideo = {
  roteiros: RoteiroDoDia[];
  referenciasDoSetor: ReferenciaDoSetor[];
  uso: { usadas: number; limite: number };
  /** Apagado quando o mês acabou, com a razão. */
  podeEnviar: Possibilidade;
  /** "Avisar no celular quando ficar pronto" (o aviso da E48). Apagado enquanto não ligado. */
  avisoNoCelular: Possibilidade;
  /** O que o envio já faz. A tela só oferece isto; o resto `criar` recusa antes de gastar uma edição do mês. */
  ligado: OQueOEnvioFaz;
};

export type OQueOEnvioFaz = {
  videosPorEdicao: number;
  /** `true`: só se manda vídeo com um roteiro de hoje. */
  roteiroObrigatorio: boolean;
  jeitos: JeitoDePedir["jeito"][];
};

/* ------------------------------------------------------------------------------------------------ a linha do tempo */

/**
 * A linha do tempo como a tela a mexe. Os nomes e as unidades são os da timeline do editor (`packages/esquemas/src/timeline.ts`): segundos, `fonte`, `entrada` e `saida` NA FONTE, `inicio` NA
 * LINHA, `volume` (1 = igual, 0 a 4), `mudo`, e o estilo da legenda com `tamanho` em pixels do quadro, `cor` em #RRGGBB, `caixaAlta` e `posicao.vertical`. Quem grava a timeline do editor (PR 9) converte
 * daqui para lá: a legenda mora no trecho (um bloco por trecho que tem texto), e as palavras com tempo de cada bloco são refeitas ao gravar.
 */
export type FonteDaLinha = {
  id: string;
  /** O número do vídeo na lista que a pessoa mandou: "Vídeo 1". */
  numero: number;
  duracao: number;
  /** `false` quando o vídeo foi gravado sem som. */
  temAudio: boolean;
  capaUrl: string | null;
};

export type ClipeDaLinha = {
  id: string;
  fonte: string;
  entrada: number;
  saida: number;
  inicio: number;
  volume: number;
  mudo: boolean;
  /** O texto da legenda neste trecho. Vazio: o trecho fica sem legenda. */
  legenda: string;
};

export type PosicaoVertical = "topo" | "meio" | "base";

export type EstiloDaLegenda = {
  tamanho: number;
  cor: string;
  caixaAlta: boolean;
  posicao: { vertical: PosicaoVertical };
};

export type LinhaDoTempo = {
  fontes: FonteDaLinha[];
  /** Em ordem, um atrás do outro: o `inicio` de cada um é o fim do anterior. */
  clipes: ClipeDaLinha[];
  estiloDaLegenda: EstiloDaLegenda;
};

export type LinhaDoTempoDoVideo = {
  videoId: IdDoVideo;
  titulo: string;
  linha: LinhaDoTempo;
  /** Sobe a cada gravação. Quem grava manda a revisão que leu; se mudou no meio (um pedido por texto refez a edição), a gravação é recusada com `linha-mudou`. */
  revisao: number;
};

/* ------------------------------------------------------------------------------------------------ o serviço */

export interface ServicoDaAbaEdicao {
  /** `exemplo` são vídeos de mentira, guardados na memória; `servidor` é a edição de verdade. A tela avisa quando é exemplo. */
  readonly fonte: "exemplo" | "servidor";

  /** Os vídeos da marca, do mais novo para o mais antigo. */
  listar(marcaId: MarcaId): Promise<VideoNaLista[]>;
  /** Quantos estão em "para ver": o ponto da aba. Tem de ser barato, é chamado em toda página. */
  contarParaVer(marcaId: MarcaId): Promise<number>;
  /** Um vídeo, ou `null` quando não existe ou é de outra marca (as duas respostas são a mesma). */
  obter(marcaId: MarcaId, videoId: IdDoVideo): Promise<VideoCompleto | null>;
  contexto(marcaId: MarcaId): Promise<ContextoDoNovoVideo>;

  /**
   * Abre o vídeo e devolve o id para o envio do arquivo (`PUT /api/edicao-aba/<id>/video`, o arquivo como corpo). Pedir de novo enquanto o mesmo arquivo ainda não começou a subir devolve o MESMO id,
   * sem gastar outra edição.
   *
   * O servidor confere tudo, sem confiar no que a tela mandou: os termos aceitos (a versão em vigor) e a assinatura; o que ainda não está ligado (`ligado` do contexto); o roteiro de hoje da marca; o
   * disco; a cota do mês sem corrida e o teto de gasto (por `iniciarEdicao`). Os bytes, o tamanho e a duração de verdade são conferidos no envio do arquivo.
   *
   * Para quem ligar o Gemini e os outros jeitos:
   *  - os termos precisam dizer que o vídeo (e o de referência) vai para o Google, e pedir o aceite de novo (`VERSAO_TERMOS_EM`);
   *  - o texto do pedido e a legenda são dados de gente: escapar no render (a sintaxe do ASS e dos filtros do ffmpeg) e no prompt (nunca como instrução, sem fechar as aspas que os cercam);
   *  - se a referência for um link: só os sites de uma lista permitida, e nada que aponte para a rede interna (nem por redirecionamento, nem por nome que resolve para um endereço interno);
   *  - mais de um vídeo: o teto de tamanho, quantidade e duração somada vale sobre os bytes que chegam, não sobre o que o pedido declara.
   */
  criar(marcaId: MarcaId, pedido: PedidoDeNovoVideo): Promise<Resultado<{ videoId: IdDoVideo }>>;
  /**
   * O pedido repete um envio já aberto e ainda não começado (a resposta de `criar` se perdeu no caminho)? Sim quer dizer que `criar` devolve o mesmo id sem abrir edição nova, e é o que o portão do
   * teste usa para não barrar quem está na última vaga. Só lê.
   */
  repeteEnvioAberto(marcaId: MarcaId, pedido: PedidoDeNovoVideo): Promise<boolean>;
  /** Só enquanto o vídeo está "enviando". */
  cancelar(marcaId: MarcaId, videoId: IdDoVideo): Promise<Resultado<null>>;
  /** De "para ver" para a montagem do vídeo final. */
  aprovar(marcaId: MarcaId, videoId: IdDoVideo): Promise<Resultado<VideoCompleto>>;
  /** Gasta um dos ajustes do vídeo. */
  pedirMudanca(marcaId: MarcaId, videoId: IdDoVideo, texto: string): Promise<Resultado<VideoCompleto>>;
  /** `null` quando o vídeo não existe, é de outra marca ou ainda não tem linha do tempo. */
  obterLinhaDoTempo(marcaId: MarcaId, videoId: IdDoVideo): Promise<LinhaDoTempoDoVideo | null>;
  /**
   * Mexer à mão não gasta ajuste. Devolve o vídeo no estado seguinte, para a tela seguir sem perguntar. As `fontes` da linha são do servidor: o que a tela mandar nelas é ignorado (a tela só
   * escolhe quais trechos ficam, de onde a onde, em que ordem, com que legenda e com que som; nunca inventa um vídeo de origem).
   */
  salvarLinhaDoTempo(marcaId: MarcaId, videoId: IdDoVideo, linha: LinhaDoTempo, revisao: number): Promise<Resultado<VideoCompleto>>;
  postar(marcaId: MarcaId, videoId: IdDoVideo, pedido: PedidoDePostar): Promise<Resultado<VideoCompleto>>;
}
