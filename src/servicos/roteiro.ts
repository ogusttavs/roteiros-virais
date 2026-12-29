/**
 * O roteiro (etapa 11, decisões do `PROXIMO.md`, "é o produto"): a partir
 * do tema e do objetivo, monta a entrada com o perfil compilado, o modelo
 * do nicho, a camada exclusiva do cliente e a evidência do banco, chama a
 * tarefa `roteiro` com o verificador, escolhe o vídeo de referência e
 * grava. `reprovarERescrever` (E27, parte 1; antes `outroAngulo`) gera a
 * versão seguinte com a instrução de resolver o motivo da reprovação sem
 * mudar o objetivo; `marcarGravado` e `marcarPostado` avançam o status.
 */
import { and, desc, eq, gte, inArray, isNull, lt, lte, or, sql } from "drizzle-orm";

import { objetivoDaFicha } from "@/config/fichas";
import { forcaDaEvidencia } from "@/config/forca-evidencia";
import { formatoPorChave } from "@/config/formatos";
import { rotuloDoMotivo, type IdMotivoReprovacao } from "@/config/motivos-reprovacao";
import { ramoPorSlug } from "@/config/ramos";
import { db } from "@/db";
import {
  clientes,
  DURACOES_DO_VIDEO,
  ESTILOS_ROTEIRO,
  FORMATOS_ROTEIRO,
  geracoesIA,
  membrosMarca,
  MOMENTOS_DO_DIA,
  planoGravacoes,
  roteiros,
  VALORES_QUEM_GRAVA,
  videosCliente,
  type AindaValeResultado,
  type CapituloDoRoteiro,
  type Cliente,
  type ConteudoRoteiro,
  type DuracaoDoVideo,
  type EstiloRoteiro,
  type PerfilCompilado,
  type FormatoRoteiro,
  type Momento,
  type MomentoDoDia,
  type Ficha,
  type Objetivo,
  type PerguntaDeOrigemGuardada,
  type PesquisaDeOrigemGuardada,
  type Plataforma,
  type QuemGrava,
  type TemaDoDia,
  type TemaDoMomentoGuardado,
  type TipoAbertura,
} from "@/db/schema";
import { gerarEstruturado } from "@/ia/cliente";
import { ROTULO_FIGURINHA } from "@/ia/enums";
import { montarFontesDaMarca, nomesDaMarca } from "@/ia/fontes-da-marca";
import * as aindaValeIA from "@/ia/prompts/aindaValeRoteiro";
import * as filtrarEvidenciaPorMarca from "@/ia/prompts/filtrarEvidenciaPorMarca";
import { lembreteDoIdioma } from "@/ia/prompts/idioma";
import { NUMEROS_REGRAS_STORY, regrasDoReels } from "@/ia/prompts/regras-formato";
import * as roteiroIA from "@/ia/prompts/roteiro";
import type { InstrucaoAbertura } from "@/ia/prompts/roteiro";
import { registrarGeracao } from "@/ia/registro";
import { gerarComVerificacao, palavrasDeConteudo } from "@/ia/verificador";
import { montarEntradaCopyRoteiro, type SaidaParaCopyRoteiro, verificarRegrasCopyRoteiro } from "@/ia/verificar-copy-roteiro";
import { boss, FILAS, garantirBossPronto } from "@/jobs/fila";
import { camposCorridosDosCapitulos } from "@/lib/capitulos-do-roteiro";
import { hojeISO } from "@/lib/config";
import { estrategiaDaMarca, estrategiaTemOutroIdioma, falaPodeSairForaDoPortugues } from "@/lib/estrategia-de-idioma";
import { logger } from "@/lib/log";
import { BLOCOS_FALADOS, blocosFaladosDoConteudo, temCapitulos } from "@/lib/marcas-de-fala";
import { comArroba } from "@/lib/perfil-redes";
import { lerPorQueEmLinhas, limparPorQueDosBlocos } from "@/lib/por-que-do-bloco";
import { motivosDaProvaVisualDeOutro } from "@/lib/prova-visual-de-outro";
import { textosHoje } from "@/textos/hoje";
import { textosRoteiro } from "@/textos/roteiro";

import { regrasAtivasDoCliente } from "./aprendizado";
import { comANoticiaPresa, noticiaDeOrigemGuardada, noticiaDoAssuntoComoPontoDePartida, noticiaDoAssuntoDaMarca, noticiaDoSetorComoPontoDePartida, noticiasDeHojeDosAssuntos } from "./assuntos";
import { formatarPerfilCompilado, perfilDaMarca, perfilDoCliente } from "./briefing";
import { clientePorId } from "./clientes";
import { desempenhoDaConta } from "./desempenho-da-conta";
import { montarEntregaDaPesquisa, paraEntradaDaPesquisa } from "./entrega-da-pesquisa";
import { focoConfirmado, focoParaOPrompt } from "./foco-da-conta";
import { filtroDeFormatosDaMarca } from "./formatos";
import { frasesUsadasDaMarca } from "./frases-usadas";
import { noticiaPorId } from "./noticias";
import { diaPorExtenso } from "./noticias-assuntos";
import { leiturasDoCliente } from "./perfis-analisados";
import {
  evidenciaParaRoteiro,
  evidenciaPorIds,
  formatarModeloNicho,
  modeloNichoAtual,
  reguaDoSetor,
  subindoHojeComAnalise,
  type VideoEvidenciaRoteiro,
} from "./pesquisa";
import { ErroPesquisa, pesquisaParaORoteiro } from "./pesquisa-na-hora";
import {
  aplicarProporcaoBrasil,
  classificarBrasil,
  preferirRedePrincipal,
} from "./proporcao-brasil";
import { ramoAtualDoCliente } from "./ramos";
import { ramosAlternativosDaMarca } from "./ramos-da-conta";
import { conferirQueOLongoSai, ErroDoRoteiroLongo, gerarConteudoLongo } from "./roteiro-longo";
import { temasParaCliente } from "./temas";
import { assuntoEmAltaDaLista, type AssuntoEmAlta } from "./tendencias";
import { perguntaDoPublicoPelaChave, vozesDoSetor, vozesParaOPrompt } from "./vozes-do-publico";

export class ErroRoteiro extends Error {}

/**
 * V9d, item 2: `formato` chega à Server Action como texto livre do navegador, não como o tipo
 * `FormatoRoteiro` (isso é só compilação, o valor de verdade na rede pode ser qualquer coisa).
 * Confere contra `FORMATOS_ROTEIRO` antes de chegar ao banco; `undefined` continua `undefined` (a
 * ausência de formato cai no padrão "reels" mais adiante, em `gerarRoteiro`/`aceitar`).
 */
export function validarFormato(valor: string | undefined): FormatoRoteiro | undefined {
  if (valor === undefined) return undefined;
  if (!(FORMATOS_ROTEIRO as readonly string[]).includes(valor)) {
    throw new ErroRoteiro("formato de roteiro invalido.");
  }
  return valor as FormatoRoteiro;
}

/** As duas origens que a tela do objetivo (`/criar/objetivo`) manda: um tema do dia (pelo índice, ou pela chave do assunto em alta) ou um tema livre. */
export type OrigemDaTelaDoObjetivo = Extract<OrigemRoteiro, { origem: "sugerido" | "livre" }>;

/**
 * O objeto de origem que chega do navegador numa Server Action é texto livre, não um tipo: espalhá-lo (`...origem`) deixava um POST forjado mandar `origem: "momento"` com a `marcaId` de OUTRA
 * marca, e `marcaCitadaPorId` põe o perfil compilado dessa marca no prompt de quem chamou (achado da revisão do PR #154, 10/10/2026). Aqui só as duas origens da tela do objetivo valem,
 * reconstruídas campo a campo; "momento" é da folha "Gravar agora", que confere a posse da marca citada (`garantirMembroDaMarca`) antes de gerar.
 */
export function validarOrigemDaTelaDoObjetivo(valor: unknown): OrigemDaTelaDoObjetivo {
  const v = (valor ?? {}) as Record<string, unknown>;
  if (v.origem === "sugerido" && typeof v.temaIndice === "number" && Number.isInteger(v.temaIndice) && v.temaIndice >= 0) {
    return {
      origem: "sugerido",
      temaIndice: v.temaIndice,
      temaChave: typeof v.temaChave === "string" && v.temaChave.length > 0 ? v.temaChave : undefined,
      temaTitulo: typeof v.temaTitulo === "string" && v.temaTitulo.length > 0 && v.temaTitulo.length <= 500 ? v.temaTitulo : undefined,
    };
  }
  if (v.origem === "livre" && typeof v.textoTema === "string") {
    return { origem: "livre", textoTema: v.textoTema };
  }
  throw new ErroRoteiro("origem de roteiro invalida.");
}

/** O objetivo também chega como texto livre: um de três, ou recusa antes de gastar uma geração. */
export function validarObjetivo(valor: unknown): Objetivo {
  if (valor === "alcance" || valor === "engajamento" || valor === "conversao") return valor;
  throw new ErroRoteiro("objetivo de roteiro invalido.");
}

/** E52 (PR 3): "curto" ou "longo"; qualquer outra coisa (inclusive nada) é indefinida, e `montarRoteiro` trata como "curto". */
export function validarDuracao(valor: string | undefined): DuracaoDoVideo | undefined {
  return DURACOES_DO_VIDEO.find((d) => d === valor);
}

/**
 * E52 (PR 3): o que o vídeo longo não aceita, dito antes de qualquer gasto. É um vídeo falado do YouTube: Story, sem fala e a pesquisa na hora têm o seu próprio caminho e não se misturam
 * com ele (a recusa é do servidor, não só da tela).
 */
function recusarSeNaoCabeNoLongo(formato: FormatoRoteiro, estilo: EstiloRoteiro, temPesquisa: boolean): void {
  if (formato !== "reels" || estilo !== "falado") throw new ErroRoteiro(textosRoteiro.longo.soVideoFalado);
  if (temPesquisa) throw new ErroRoteiro(textosRoteiro.longo.comPesquisa);
}

/** M4, item 2: mesmo cuidado de `validarFormato`, para o estilo que chega como texto livre do navegador. */
export function validarEstilo(valor: string | undefined): EstiloRoteiro | undefined {
  if (valor === undefined) return undefined;
  if (!(ESTILOS_ROTEIRO as readonly string[]).includes(valor)) {
    throw new ErroRoteiro("estilo de roteiro invalido.");
  }
  return valor as EstiloRoteiro;
}

/** V12c, item 3: mesmo cuidado de `validarFormato`, para quem aparece que chega como texto livre do navegador. */
export function validarQuemAparece(valor: string | undefined): QuemGrava | undefined {
  if (valor === undefined || valor === "") return undefined;
  if (!(VALORES_QUEM_GRAVA as readonly string[]).includes(valor)) {
    throw new ErroRoteiro("quem aparece invalido.");
  }
  return valor as QuemGrava;
}

/** E39a: mesmo cuidado de `validarFormato`, para o momento do dia (só Story) que chega como texto livre do navegador. */
export function validarMomentoDoDia(valor: string | undefined): MomentoDoDia | undefined {
  if (valor === undefined || valor === "") return undefined;
  if (!(MOMENTOS_DO_DIA as readonly string[]).includes(valor)) {
    throw new ErroRoteiro("momento do dia invalido.");
  }
  return valor as MomentoDoDia;
}

/**
 * E39a: "para quando é?" chega como ISO (`YYYY-MM-DD`) da tela de Criar. Nunca no passado, para
 * não marcar um roteiro num dia que já passou; sem teto, "planeje com a antecedência que quiser".
 */
export function validarData(valor: string | undefined): string | undefined {
  if (valor === undefined || valor === "") return undefined;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(valor)) {
    throw new ErroRoteiro("data invalida.");
  }
  if (valor < hojeISO()) {
    throw new ErroRoteiro("a data nao pode ser no passado.");
  }
  return valor;
}

export const LIMITE_EVIDENCIA = 8;
const DIAS_HISTORICO = 10;
/** V4, item 3 e item 5: quantos roteiros recentes contam para nao repetir tipo de abertura nem primeira palavra do gancho. */
const ULTIMOS_ROTEIROS_PARA_ABERTURA = 5;

const DIA_MS = 24 * 60 * 60 * 1000;
function diasAtras(dias: number): Date {
  return new Date(Date.now() - dias * DIA_MS);
}

export type RoteiroLinha = typeof roteiros.$inferSelect;

/**
 * O texto e a edição do roteiro (a coluna "conteudo" do banco). O nome do
 * helper evita o literal aparecer em `.tsx` (`checar-texto` trata "conteúdo"
 * como jargão de marketing, brief-frontend.md seção 8; o nome da coluna é
 * o termo de domínio certo em `roteiro.ts`, só não pode ecoar em tela).
 */
export function corpoDoRoteiro(roteiro: Pick<RoteiroLinha, "conteudo">): ConteudoRoteiro {
  return roteiro.conteudo;
}

function splitParagrafos(texto: string): string[] {
  return texto
    .split("\n")
    .map((linha) => linha.trim())
    .filter(Boolean);
}

type BlocoReels = "abertura" | "meio" | "fechamento" | "chamada";

/** Até quantos segundos do início um `quando` ainda conta como abertura (revisão do PR #62, item 1). */
const LIMIAR_ABERTURA_S = 3;
/** A partir de que fração da duração um `quando` já conta como chamada final. */
const FRACAO_CHAMADA = 0.85;
/** A partir de que fração da duração um `quando` já conta como fechamento. */
const FRACAO_FECHAMENTO = 0.65;

/**
 * O primeiro número do `quando` livre (revisão do PR #62, item 1: conferido
 * no banco de produção, os 30 itens de `edicao.textoNaTela` dos cinco
 * roteiros de Reels vieram sempre em segundos, "0 a 5 segundos", "8s a 12s",
 * "26 segundos", nunca com as palavras que a primeira versão desta rodada
 * tentava casar). `null` sem nenhum número ("Do começo ao fim", "legenda o
 * tempo todo").
 */
function primeiroSegundo(quando: string): number | null {
  const numero = /\d+/.exec(quando);
  return numero ? Number(numero[0]) : null;
}

/** Em qual dos quatro blocos um segundo cai, pela posição dentro da duração do roteiro (revisão do PR #62, item 1). */
function blocoDoSegundo(segundo: number, duracaoS: number): BlocoReels {
  if (segundo <= LIMIAR_ABERTURA_S) return "abertura";
  if (segundo >= duracaoS * FRACAO_CHAMADA) return "chamada";
  if (segundo >= duracaoS * FRACAO_FECHAMENTO) return "fechamento";
  return "meio";
}

/**
 * O que mostrar num bloco de Reels (V11, item 6b; casamento por posição
 * desde a revisão do PR #62, item 1, não mais por palavra-chave): um item
 * sem número no `quando` sempre cai na abertura, com o `quando` na frente da
 * linha (`textosRoteiro.mostrar.textoNaTela`).
 */
function mostrarNoBlocoReels(
  edicao: ConteudoRoteiro["edicao"],
  duracaoS: number,
  bloco: BlocoReels,
): string[] {
  return edicao.textoNaTela
    .filter((item) => {
      const segundo = primeiroSegundo(item.quando);
      return segundo === null ? bloco === "abertura" : blocoDoSegundo(segundo, duracaoS) === bloco;
    })
    .map((item) => textosRoteiro.mostrar.textoNaTelaComQuando(item.quando, item.oQue));
}

/**
 * As cenas de um Reels falado que caem em um bloco (a fala e a cena juntas na leitura, achado do Gustavo em 05/10/2026): cada cena entra no bloco do segundo em que começa
 * (`momento`, o mesmo casamento por posição do texto na tela); uma cena sem número no `momento` entra pela posição dela na lista. Nenhuma cena se perde: todas caem em algum bloco.
 */
export function cenasDoBloco(
  cenas: ConteudoRoteiro["cenas"],
  duracaoS: number,
  bloco: BlocoReels,
): { momento: string; oQueFazer: string }[] {
  const ordem: BlocoReels[] = ["abertura", "meio", "fechamento", "chamada"];
  return cenas.filter((cena, indice) => {
    const segundo = primeiroSegundo(cena.momento);
    const dela = segundo === null ? ordem[Math.min(ordem.length - 1, Math.floor((indice * ordem.length) / cenas.length))] : blocoDoSegundo(segundo, duracaoS);
    return dela === bloco;
  });
}

/** O que mostrar num cartão de Story (V11, item 6a): sempre as três linhas, a figurinha só quando pedida. */
function mostrarNoCartao(cartao: NonNullable<ConteudoRoteiro["cartoes"]>[number]): string[] {
  const linhas = [
    textosRoteiro.mostrar.oQueMostrar(cartao.oQueMostrar),
    textosRoteiro.mostrar.textoNaTela(cartao.textoNaTela),
  ];
  if (cartao.figurinha !== "nenhuma") {
    linhas.push(textosRoteiro.mostrar.figurinha(ROTULO_FIGURINHA[cartao.figurinha]));
  }
  return linhas;
}

/**
 * O roteiro em blocos de leitura, um por vez (V9c, item 4): em Reels, os
 * quatro de sempre (gancho, corpo, fechamento, chamada); em Story, um bloco
 * por cartão, com o que falar. `mostrar` (V11, item 6) é o que mostrar
 * enquanto grava aquele bloco, menor que a fala e nunca competindo com ela
 * (modo gravação, `GravacaoTela.tsx`); o PDF e `RoteiroTela.tsx` continuam
 * como estão, ignoram o campo. Usada por `RoteiroTela.tsx`,
 * `/roteiros/[id]/gravar` e `/roteiros/[id]/imprimir`.
 */
export function blocosParaLeitura(
  roteiro: Pick<RoteiroLinha, "conteudo" | "estilo" | "formato">,
): { rotulo: string; paragrafos: string[]; mostrar?: string[]; cenas?: { momento: string; oQueFazer: string }[] }[] {
  const corpo = corpoDoRoteiro(roteiro);
  /**
   * M4, item 5: sem fala sempre usa `cartoes` (a mesma estrutura de Story), nos dois formatos, por
   * isso o estilo decide antes do formato. Sem fala não tem campo de fala: `paragrafos` fica vazio
   * (o modo de leitura mostra só o que tem; `mostrarNoCartao` já junta o que mostrar e o texto na
   * tela, as duas coisas que existem aqui).
   */
  if (roteiro.estilo === "sem_fala" && corpo.cartoes) {
    return corpo.cartoes.map((cartao, indice) => ({
      rotulo: textosRoteiro.blocos.cena(indice + 1, corpo.cartoes!.length),
      paragrafos: [],
      mostrar: mostrarNoCartao(cartao),
    }));
  }
  if (roteiro.formato === "story" && corpo.cartoes) {
    return corpo.cartoes.map((cartao, indice) => ({
      rotulo: textosRoteiro.blocos.story(indice + 1, corpo.cartoes!.length),
      paragrafos: [cartao.oQueFalar],
      mostrar: mostrarNoCartao(cartao),
    }));
  }
  return [
    {
      rotulo: textosRoteiro.blocos.abertura,
      paragrafos: [corpo.gancho],
      mostrar: mostrarNoBlocoReels(corpo.edicao, corpo.duracaoS, "abertura"),
      cenas: cenasDoBloco(corpo.cenas, corpo.duracaoS, "abertura"),
    },
    {
      rotulo: textosRoteiro.blocos.meio,
      paragrafos: splitParagrafos(corpo.corpo),
      mostrar: mostrarNoBlocoReels(corpo.edicao, corpo.duracaoS, "meio"),
      cenas: cenasDoBloco(corpo.cenas, corpo.duracaoS, "meio"),
    },
    {
      rotulo: textosRoteiro.blocos.fechamento,
      paragrafos: splitParagrafos(corpo.fechamento),
      mostrar: mostrarNoBlocoReels(corpo.edicao, corpo.duracaoS, "fechamento"),
      cenas: cenasDoBloco(corpo.cenas, corpo.duracaoS, "fechamento"),
    },
    {
      rotulo: textosRoteiro.blocos.chamada,
      paragrafos: [corpo.chamadaFinal],
      mostrar: mostrarNoBlocoReels(corpo.edicao, corpo.duracaoS, "chamada"),
      cenas: cenasDoBloco(corpo.cenas, corpo.duracaoS, "chamada"),
    },
  ];
}

/**
 * E40, item 1: o texto narrativo de um `ConteudoRoteiro`, achatado numa string só, para comparar
 * a versão original com a editada (`aprender-cliente`, o sinal de edição). Mesma ordem de
 * `blocosParaLeitura`, sem o `mostrar` do modo gravação, que não é texto que a pessoa edita.
 */
export function textoNarrativo(
  conteudo: ConteudoRoteiro,
  formato: FormatoRoteiro,
  estilo: EstiloRoteiro,
): string {
  if (estilo === "sem_fala" && conteudo.cartoes) {
    const cenas = conteudo.cartoes.map((c) => `${c.oQueMostrar}\n${c.textoNaTela}`).join("\n\n");
    return conteudo.legenda ? `${cenas}\n\n${conteudo.legenda}` : cenas;
  }
  if (formato === "story" && conteudo.cartoes) {
    return conteudo.cartoes.map((c) => c.oQueFalar).join("\n\n");
  }
  return [conteudo.gancho, conteudo.corpo, conteudo.fechamento, conteudo.chamadaFinal].join("\n\n");
}

export type OrigemRoteiro =
  /**
   * `temaChave` (E55 PR 2b): a chave do assunto do momento, quando o tema veio de um cartão "Em alta hoje". O índice é a posição na lista de hoje e muda se o assunto sai ou outro entra na vaga;
   * com a chave, o tema é o do assunto que a pessoa viu, ou nenhum (`textosHoje.emAlta.saiuNaHora`), nunca outro.
   */
  /**
   * `temaTitulo` (E16 PR 4): o título exato do tema do dia que a pessoa tocou. A ordem dos temas é da marca e muda quando uma medição nova cruza o limiar, então o índice não é identificação:
   * com o título, o tema é o que a pessoa viu, ou nenhum (`textosHoje.temaMudou`), nunca outro. O índice fica só para o pedido antigo, sem título.
   */
  | { origem: "sugerido"; temaIndice: number; temaChave?: string; temaTitulo?: string }
  | { origem: "livre"; textoTema: string }
  /**
   * V9a, item 1: a pessoa contou o momento (por áudio ou por texto) em vez
   * de escolher ou escrever um tema; `momento` é a mesma forma gravada em
   * `roteiros.momento`. Quem confere que a pessoa é membro da marca citada
   * (`momento.marcaId`, item 4) é a Server Action, via
   * `garantirMembroDaMarca`, antes de chamar `gerarRoteiro`; este serviço
   * só resolve o nome e o perfil dela (`marcaCitadaPorId`, abaixo), sem
   * saber de sessão.
   */
  | { origem: "momento"; momento: Momento };

/** V9c, item 1: "reels" (padrão) se ausente, para quem chama de antes da etapa continuar valendo. */
export type ParametrosGerarRoteiro = OrigemRoteiro & {
  objetivo: Objetivo;
  /**
   * E49 PR 1: a ficha do "O que você quer que esse vídeo faça?", só Reels. Quando vem, ela decide o `objetivo` que se grava (`objetivoDaFicha`) e a estrutura do roteiro; no
   * Story é ignorada (o Story não pergunta). Ausente: o objetivo de sempre, sem ficha.
   */
  ficha?: Ficha | null;
  observacao?: string;
  formato?: FormatoRoteiro;
  /** M4, item 2: "falado" (padrão) se ausente. */
  estilo?: EstiloRoteiro;
  /** E52 (PR 3): "curto" (padrão) se ausente; "longo" é um vídeo do YouTube de mais de 3 minutos, por capítulos (só Reels, só falado). */
  duracao?: DuracaoDoVideo;
  /** E39a: para quando é, ISO (hoje, padrão, se ausente). */
  data?: string;
  /** E39a: em que momento do dia, só para Story. */
  momentoDoDia?: MomentoDoDia;
  /**
   * E40, item 2: "o que este vídeo precisa comunicar?", opcional. Com `origem: "momento"`, o
   * campo vem de `momento.objetivoDoVideo` em vez deste (a folha do momento já guarda os dois
   * juntos); este só serve a origem `sugerido` e `livre`.
   */
  objetivoDoVideo?: string;
  /**
   * V12c, item 3, a E37b: quem aparece NESTE vídeo, só quando a pessoa trocou na folha
   * "Gravar agora" ou no passo do objetivo. Ausente usa o `quemGrava` do briefing
   * (`resolverQuemAparece`, abaixo); a troca vale só para este roteiro, o briefing não muda.
   */
  quemAparece?: QuemGrava;
  /**
   * E43: presente quando o tema nasceu de "Criar vídeo com esta notícia" (Tema livre, estado
   * `comNoticia`). Resolvida aqui, escopada pelo nicho do cliente, nunca confiando num id de outro
   * setor vindo do client; `origem` continua `"livre"` (é o mesmo fluxo de tema livre, só com um
   * ponto de partida), a notícia vira um campo próprio em vez de uma quarta origem.
   */
  noticiaId?: number;
  /**
   * E53 (parte 3): o id da notícia de um assunto que a marca acompanha ("Criar roteiro com esta notícia" na capa, Tema livre, estado `comNoticia`). Resolvida aqui, só se for de um assunto DESTA
   * marca (nunca a de outra); o roteiro guarda a cópia (`roteiros.noticia_do_assunto`) e o prompt vê o título e o resumo nosso, como na notícia do setor. Vale com `origem: "livre"`.
   */
  noticiaAssuntoId?: number;
  /**
   * E55 PR 2b: a chave do assunto em alta que a pessoa trouxe para o ramo dela (Tema livre, `?alta=`). Só vale com `origem: "livre"`. O assunto é conferido contra a lista de agora (`resolverTema`):
   * ainda em alta, o roteiro nasce do momento (guarda o assunto, não muda de dia); já fora da lista, é um tema livre comum.
   */
  assuntoEmAlta?: string;
  /**
   * E28 (parte 3): a chave da pergunta do público que a pessoa quer responder em vídeo (Tema livre, `?pergunta=`). Só vale com `origem: "livre"`. A voz é achada de novo nas vozes DO SETOR da
   * marca (nunca confiando no texto que veio do navegador) e só enquanto passa do piso; chave que não acha nada é um tema livre comum. O roteiro guarda a cópia (`roteiros.pergunta_do_publico`).
   */
  perguntaChave?: string;
  /**
   * E54 (parte 2): a pesquisa na hora que a pessoa pediu e marcou para este vídeo (`pesquisas_na_hora.id`, da marca). Resolvida UMA vez, junto do tema (a cópia do que ela aprovou
   * vai com o tema resolvido: as versões e o "Gerar outra" escrevem com os mesmos dados). Pesquisa que não está pronta ou sem dado marcado é erro, nunca um roteiro sem os dados.
   */
  pesquisaId?: number;
};

/**
 * V12c, item 3: o valor efetivo para ESTE roteiro, nunca escrito no cliente. `undefined` quando
 * nem o roteiro nem o briefing têm um valor (cliente nunca passou pela tela de dados fixos).
 */
function resolverQuemAparece(override: QuemGrava | undefined, cliente: Cliente): QuemGrava | undefined {
  return override ?? cliente.quemGrava ?? undefined;
}

/**
 * A camada exclusiva do cliente (alcance, região, concorrentes, perfis
 * admirados) para o bloco estável do prompt (etapa 11, decisão 1): decisão
 * adiada na etapa 10 porque, ali, só o tema e a nota importam; aqui, região
 * e concorrente mudam de verdade a cena e o gancho.
 *
 * V12c, item 1, a E37b: cidade e bairro saíram da tela; `alcance` e `regiao`
 * mandam agora. Cliente sem `alcance` (nunca passou pela tela nova, ou
 * migrado sem cidade) não entra na camada, como antes.
 */
/**
 * E38, partes 2 e 3: a leitura curta de um perfil citado ou da própria marca, conferido de
 * verdade na API (`perfisAnalisados`); `undefined`/erro nunca entra aqui, só o que a API confirmou.
 */
export type LeituraPerfilExclusiva = { handle: string; leitura: string };

export function formatarCamadaExclusiva(
  cliente: Pick<Cliente, "alcance" | "regiao" | "pais" | "paises" | "camadaExclusiva"> & Partial<Pick<Cliente, "foco" | "focoOrigem" | "focoConfirmadoEm">>,
  leiturasPerfis: LeituraPerfilExclusiva[] = [],
): string {
  const linhas: string[] = [];
  // E61 PR 1: o foco da conta (o assunto e o público que a PESSOA confirmou dentro do setor) vem primeiro e manda no assunto; uma sugestão sem resposta nunca entra (`focoConfirmado`).
  const foco = focoConfirmado(cliente);
  if (foco) {
    linhas.push(`Foco desta conta, escolhido pela própria pessoa (o assunto e o público dela dentro do ramo): ${focoParaOPrompt(foco)}. O roteiro puxa para este assunto e fala com este público, sem inventar fato que não esteja na entrada.`);
  }
  if (cliente.alcance === "local" && cliente.regiao) {
    linhas.push(`Região: ${cliente.regiao}.`);
  } else if (cliente.alcance === "brasil") {
    linhas.push("Vende para o Brasil inteiro: não cite cidade nem bairro, nem fale como negócio de bairro.");
  } else if (cliente.alcance === "outro_pais" && cliente.pais) {
    // E42a, item 1: o motor nao muda nesta etapa (a pesquisa de video continua so no Brasil), so o
    // roteiro sabe para quem a pessoa esta falando.
    linhas.push(`Público no exterior, em ${cliente.pais}: não cite cidade nem bairro do Brasil.`);
  } else if (cliente.alcance === "mais_de_um_pais" && cliente.paises) {
    linhas.push(`Público no exterior, em mais de um país (${cliente.paises}): não cite cidade nem bairro do Brasil.`);
  }
  if (cliente.camadaExclusiva.concorrentes.length > 0) {
    linhas.push(
      `Concorrente citado pelo cliente: ${cliente.camadaExclusiva.concorrentes.join(", ")}.`,
    );
  }
  if (cliente.camadaExclusiva.perfisAdmirados.length > 0) {
    linhas.push(
      `Perfil que o cliente admira: ${cliente.camadaExclusiva.perfisAdmirados.join(", ")}.`,
    );
  }
  for (const leitura of leiturasPerfis) {
    linhas.push(`Sobre ${comArroba(leitura.handle)}: ${leitura.leitura}`);
  }
  return linhas.length > 0
    ? linhas.join(" ")
    : "nenhum dado exclusivo deste cliente registrado ainda.";
}

/** As pessoas de uma marca: a dona do cadastro e as que entraram como membro (`membros_marca`). */
async function pessoasDaMarca(clienteId: number): Promise<Set<string>> {
  const [dona] = await db().select({ usuarioId: clientes.usuarioId }).from(clientes).where(eq(clientes.id, clienteId));
  const membros = await db().select({ usuarioId: membrosMarca.usuarioId }).from(membrosMarca).where(eq(membrosMarca.clienteId, clienteId));
  return new Set([dona?.usuarioId, ...membros.map((m) => m.usuarioId)].filter((u): u is string => typeof u === "string" && u.length > 0));
}

/** Duas marcas são "da mesma pessoa" quando alguém é dona ou membro das duas (é o que `garantirMembroDaMarca` confere na Server Action de quem cita a marca). */
async function marcasDaMesmaPessoa(a: number, b: number): Promise<boolean> {
  const [pessoasA, pessoasB] = await Promise.all([pessoasDaMarca(a), pessoasDaMarca(b)]);
  return [...pessoasA].some((u) => pessoasB.has(u));
}

/**
 * Nome e perfil compilado da marca que a pessoa citou durante o momento
 * (V9a, item 4, `momento.marcaId`). `undefined` sem `marcaId`, ou se a marca
 * ou o perfil dela sumiram entretanto (nunca derruba a geração por isso, o
 * roteiro sai sem a camada secundária). Quem confere que a pessoa é membro
 * dela é a Server Action, antes de chegar aqui (ver `OrigemRoteiro`).
 */
async function marcaCitadaPorId(
  marcaId: number | undefined,
  clienteId: number,
): Promise<{ nome: string; perfilCompilado: string } | undefined> {
  if (!marcaId) return undefined;
  // A posse também é conferida AQUI, não só na Server Action: o `marcaId` fica gravado em `roteiros.momento` e é repassado a cada "Reprovar e reescrever" (e a uma versão nova), e uma marca
  // citada que a pessoa deixou de ter (ou que um POST forjado trouxe) não pode pôr o perfil de outra marca no prompt de quem gera. Sem posse, o roteiro sai sem a camada secundária.
  if (marcaId !== clienteId && !(await marcasDaMesmaPessoa(clienteId, marcaId))) {
    logger.warn({ clienteId, marcaId }, "marca citada que nao e da mesma pessoa: ignorada");
    return undefined;
  }
  const marca = await clientePorId(marcaId);
  if (!marca) return undefined;
  const perfil = await perfilDoCliente(marcaId);
  if (!perfil) return undefined;
  return { nome: marca.nome, perfilCompilado: formatarPerfilCompilado(perfil) };
}

/**
 * H4, item 1 (achado do Gustavo em produção em 01/10, o caso do roteiro 12: a referência
 * escolhida por código, pelo maior múltiplo, saiu um meme sem nada a ver com o roteiro, "a
 * referência é um meme e o Bruno nunca faria um vídeo desse"). Antes disto, `escolherReferencia`
 * decidia em código, pelo maior fora da curva; agora o modelo devolve qual vídeo de fato usou
 * como modelo de estrutura (`edicao.referencia.videoId`), ou nulo quando nenhum serve, e o
 * código só confere que o id pertence à evidência fornecida, nunca escolhe por conta própria.
 * Referência errada é pior que referência nenhuma: um id fora da lista (alucinado) ou nenhuma
 * referência devolvida vira "sem referência" (a tela já tem esse estado), nunca um id trocado
 * por outro.
 */
function validarReferenciaDoModelo(
  referencia: roteiroIA.SaidaRoteiro["edicao"]["referencia"],
  evidencias: VideoEvidenciaRoteiro[],
): { videoId: number; segundo: number; oQueOlhar: string } | null {
  if (!referencia || referencia.videoId === null) return null;
  const video = evidencias.find((e) => e.id === referencia.videoId);
  if (!video) return null;
  /**
   * Revisão do Fable no PR #88: o modelo escolhe QUAL vídeo, nunca o segundo. O segundo só existe
   * quando a análise visual do vídeo tem um momento chave (medido no vídeo de verdade); sem isso é
   * 0, e a tela não mostra "o trecho começa em". Um segundo inventado mandaria a pessoa para um
   * ponto do vídeo que não tem nada.
   */
  const momento = video.analiseVisual?.momentoChave;
  if (momento) return { videoId: video.id, segundo: momento.segundo, oQueOlhar: momento.oQue };
  return { videoId: video.id, segundo: 0, oQueOlhar: referencia.oQueOlhar || video.gancho };
}

/**
 * H4, item 3 (achado do Gustavo em produção em 01/10, o mesmo caso do roteiro 12): depois que a
 * evidência do roteiro já está pronta (`combinarEvidencias`), um filtro barato tira o que fere
 * uma proibição do briefing ou destoa do tom da pessoa, antes da geração forte usar essa lista
 * (tema do dia, roteiro e referência, item 1). Falha no filtro nunca derruba a geração: sem o
 * filtro, o roteiro sai como antes desta etapa (evidência sem o encaixe de marca conferido),
 * nunca sem roteiro nenhum, mesmo raciocínio de `marcaCitadaPorId`.
 */
export async function filtrarEvidenciaPelaMarca(
  evidencias: VideoEvidenciaRoteiro[],
  perfilCompilado: string,
  clienteId: number,
): Promise<VideoEvidenciaRoteiro[]> {
  if (evidencias.length === 0) return evidencias;
  try {
    const inicio = Date.now();
    const resultado = await gerarEstruturado({
      clienteId: clienteId,
      tarefa: "filtrarEvidenciaPorMarca",
      nivel: filtrarEvidenciaPorMarca.nivel,
      effort: filtrarEvidenciaPorMarca.esforco,
      schema: filtrarEvidenciaPorMarca.schema,
      sistemaEstavel: filtrarEvidenciaPorMarca.montarSistemaEstavel(),
      entrada: filtrarEvidenciaPorMarca.montarEntrada({
        perfilCompilado,
        evidencias: evidencias.map((v) => ({ id: v.id, assunto: v.assunto, gancho: v.gancho })),
      }),
    });

    await registrarGeracao({
      tarefa: "filtrarEvidenciaPorMarca",
      versaoPrompt: filtrarEvidenciaPorMarca.versao,
      modelo: resultado.modelo,
      nivel: filtrarEvidenciaPorMarca.nivel,
      clienteId,
      entradas: { evidenciasIds: evidencias.map((v) => v.id) },
      duracaoMs: Date.now() - inicio,
      saida: resultado.dados,
      uso: {
        tokensEntrada: resultado.tokensEntrada,
        tokensSaida: resultado.tokensSaida,
        tokensCacheLeitura: resultado.tokensCacheLeitura,
        tokensCacheEscrita: resultado.tokensCacheEscrita,
      },
    });

    const aprovados = new Set(resultado.dados.aprovados);
    return evidencias.filter((v) => aprovados.has(v.id));
  } catch (falha) {
    logger.error({ err: falha, clienteId }, "nao foi possivel filtrar a evidencia pela marca");
    return evidencias;
  }
}

type EvidenciaParaAbertura = {
  tipoAbertura: TipoAbertura | null;
  foraDaCurva: number;
  contaBrasileira: boolean;
  gancho: string;
};

/** Maior múltiplo primeiro, brasileiro antes em caso de empate (V4, item 3c: "a evidência mais forte"). */
function compararForcaDeAbertura(a: EvidenciaParaAbertura, b: EvidenciaParaAbertura): number {
  if (b.foraDaCurva !== a.foraDaCurva) return b.foraDaCurva - a.foraDaCurva;
  return Number(b.contaBrasileira) - Number(a.contaBrasileira);
}

function melhorEvidenciaDoTipo(
  evidencias: readonly EvidenciaParaAbertura[],
  tipo: TipoAbertura,
): EvidenciaParaAbertura | undefined {
  return evidencias.filter((e) => e.tipoAbertura === tipo).sort(compararForcaDeAbertura)[0];
}

/** (c): dos tipos disponíveis, o que tem a evidência mais forte. */
function melhorTipo(
  candidatos: readonly TipoAbertura[],
  evidencias: readonly EvidenciaParaAbertura[],
): TipoAbertura {
  const comEvidencia = candidatos
    .map((tipo) => ({ tipo, evidencia: melhorEvidenciaDoTipo(evidencias, tipo)! }))
    .sort((a, b) => compararForcaDeAbertura(a.evidencia, b.evidencia));
  return comEvidencia[0].tipo;
}

/**
 * (d): nenhum tipo da evidência sobrou fora dos últimos usados, libera o
 * usado há mais tempo, ou seja, o candidato cuja ocorrência mais recente em
 * `ultimosTipos` (mais recente primeiro) está mais para trás.
 */
function tipoUsadoHaMaisTempo(
  ultimosTipos: readonly (TipoAbertura | null)[],
  candidatos: readonly TipoAbertura[],
): TipoAbertura {
  let melhor = candidatos[0];
  let melhorIndice = -1;
  for (const tipo of candidatos) {
    const indice = ultimosTipos.findIndex((t) => t === tipo);
    if (indice > melhorIndice) {
      melhorIndice = indice;
      melhor = tipo;
    }
  }
  return melhor;
}

/**
 * A abertura do próximo roteiro, escopo 5.12 item 7 e `PROXIMO.md`, item 3:
 * (a) os tipos presentes na evidência de hoje, (b) tira os já usados nos
 * últimos roteiros do cliente, (c) dos que sobram, o de evidência mais
 * forte, (d) sem nenhum sobrando, libera o usado há mais tempo, (e) sem
 * nenhuma evidência tipada (nicho novo), só a lista do que evitar. Pura,
 * testada com tabela de casos.
 */
export function escolherTipoAbertura(
  evidencias: readonly EvidenciaParaAbertura[],
  ultimosTipos: readonly (TipoAbertura | null)[],
): InstrucaoAbertura {
  const tiposNaEvidencia = [
    ...new Set(evidencias.map((e) => e.tipoAbertura).filter((t): t is TipoAbertura => t !== null)),
  ];
  const usadosRecentes = new Set(ultimosTipos.filter((t): t is TipoAbertura => t !== null));

  if (tiposNaEvidencia.length === 0) {
    return { tipo: null, tiposProibidos: [...usadosRecentes] };
  }

  const disponiveis = tiposNaEvidencia.filter((t) => !usadosRecentes.has(t));
  const tipoEscolhido =
    disponiveis.length > 0
      ? melhorTipo(disponiveis, evidencias)
      : tipoUsadoHaMaisTempo(ultimosTipos, tiposNaEvidencia);

  const exemplo = melhorEvidenciaDoTipo(evidencias, tipoEscolhido);
  return { tipo: tipoEscolhido, ganchoExemplo: exemplo?.gancho ?? null };
}

/**
 * Os ids já vetados pelo tema do dia entram primeiro; junta com a busca sem
 * duplicar, prefere a rede principal da marca sem excluir as outras (V12,
 * item 3a), e a proporção 70/30 (V2b, item 6) faz o corte final para o
 * `limite` de verdade, no lugar do corte simples por tamanho que havia
 * antes. O loop não para mais em `limite` (achado ao implementar a
 * proporção): parar cedo tiraria candidato brasileiro da busca que a
 * proporção poderia ter preferido no lugar de um internacional que "chegou
 * primeiro" na lista prevista.
 */
/** M4, item 3: "preferência por referência sem fala", mesmo espírito de `preferirRedePrincipal`. */
function preferirSemFala(itens: VideoEvidenciaRoteiro[]): VideoEvidenciaRoteiro[] {
  const preferidos = itens.filter((v) => v.semFala === true);
  const outros = itens.filter((v) => v.semFala !== true);
  return [...preferidos, ...outros];
}

export function combinarEvidencias(
  prevista: VideoEvidenciaRoteiro[],
  daBusca: VideoEvidenciaRoteiro[],
  limite: number,
  proporcaoBrasil: number,
  redePrincipal: Plataforma | null,
  /** M4, item 3: evidência obrigatória igual ao falado, com preferência por referência sem fala. */
  estilo: EstiloRoteiro,
): VideoEvidenciaRoteiro[] {
  const combinado = [...prevista];
  const idsJaIncluidos = new Set(prevista.map((v) => v.id));
  for (const video of daBusca) {
    if (idsJaIncluidos.has(video.id)) continue;
    combinado.push(video);
    idsJaIncluidos.add(video.id);
  }
  const preferido = preferirRedePrincipal(
    estilo === "sem_fala" ? preferirSemFala(combinado) : combinado,
    redePrincipal,
    (v) => v.plataforma,
  );
  return aplicarProporcaoBrasil(
    preferido,
    limite,
    (v) => classificarBrasil(v.idioma, v.contaBrasileira),
    proporcaoBrasil,
  );
}

/**
 * O tema (texto) e, para um tema sugerido, os ids de evidência que
 * `temasDoDia` já validou. "sugerido" usa o índice do tema do dia do
 * cliente (hipótese mais simples: não existe uma tabela por tema, só o
 * array de três do dia; registrado como decisão em `TODO.md`, etapa 11).
 */
async function resolverTema(
  cliente: Cliente,
  params: ParametrosGerarRoteiro,
): Promise<{
  tema: string;
  evidenciasPrevistas: number[];
  doMomento: TemaDoMomentoGuardado | null;
  pergunta: PerguntaDeOrigemGuardada | null;
  pesquisa: PesquisaDeOrigemGuardada | null;
  /** Hotfix de 23/10/2026: a notícia de onde o tema do dia nasceu (quando nenhum vídeo o sustenta); vira o ponto de partida do roteiro, como o "Criar vídeo com esta notícia" (E43). Ausente nos pedidos de antes. */
  noticiaDoTemaId?: number | null;
}> {
  // E54 (parte 2): a pesquisa que a pessoa aprovou, para qualquer origem (o tema livre, o do dia e o momento), resolvida uma vez.
  let pesquisa: PesquisaDeOrigemGuardada | null = null;
  if (params.pesquisaId !== undefined) {
    try {
      pesquisa = await pesquisaParaORoteiro(cliente.id, params.pesquisaId);
    } catch (erro) {
      if (erro instanceof ErroPesquisa) throw new ErroRoteiro(erro.message);
      throw erro;
    }
  }
  if (params.origem === "livre") {
    // E55 PR 2b: o assunto em alta que a pessoa trouxe para o ramo dela: o roteiro nasce do momento só se o assunto ainda está na lista de agora.
    const assunto = params.assuntoEmAlta ? await assuntoEmAltaDaLista(params.assuntoEmAlta) : null;
    // E28 (parte 3): a pergunta do público que a pessoa prendeu, achada de novo nas vozes do setor da marca (a chave do navegador sozinha não vale) UMA vez, junto do tema: as versões de um
    // grupo e as de "Gerar outra" depois são da mesma pergunta, mesmo que a leitura da semana mude no meio (o tema resolvido é o que as versões guardam).
    const pergunta = await perguntaDoPublicoPelaChave(cliente.nichoId, params.perguntaChave);
    return { tema: params.textoTema, evidenciasPrevistas: [], doMomento: assunto ? guardarAssuntoDaLista(assunto) : null, pergunta, pesquisa, noticiaDoTemaId: null };
  }

  /**
   * V9a, item 1: o tema de verdade só existe depois de gerar (o `temaCurto`
   * que o modelo devolve, `gerarConteudo` usa para regravar `tema` em
   * `gerarRoteiro`). Este aqui é só um valor provisório, para o caso raro
   * do modelo devolver `temaCurto` nulo; nunca entra na entrada da IA
   * (`montarEntrada` pula a linha "Tema escolhido" com `momento`).
   */
  if (params.origem === "momento") {
    const resumo = params.momento.oQueEstaAcontecendo.trim().slice(0, 80);
    return { tema: resumo || "o momento que você descreveu", evidenciasPrevistas: [], doMomento: null, pergunta: null, pesquisa, noticiaDoTemaId: null };
  }

  const resultado = await temasParaCliente(cliente);
  if (resultado.status !== "ok") {
    throw new ErroRoteiro("nao ha tema do dia disponivel para este cliente.");
  }
  // A identificação do tema, da mais firme para a mais fraca: a chave do assunto em alta, o título exato do tema do dia, e só por último o índice (pedido antigo, sem título).
  const tema = params.temaChave
    ? resultado.temas.find((t) => t.doMomento?.chave === params.temaChave)
    : params.temaTitulo
      ? resultado.temas.find((t) => !t.doMomento && t.titulo === params.temaTitulo)
      : resultado.temas[params.temaIndice];
  if (!tema) {
    throw new ErroRoteiro(params.temaChave ? textosHoje.emAlta.saiuNaHora : params.temaTitulo ? textosHoje.temaMudou : "tema nao encontrado para o indice pedido.");
  }
  return {
    tema: tema.titulo,
    evidenciasPrevistas: tema.evidencias,
    doMomento: tema.doMomento ? guardarTemaDoMomento(tema.doMomento, tema.porQue) : null,
    pergunta: null,
    pesquisa,
    // Tema que nasceu de uma notícia (nenhum vídeo o sustenta): o roteiro parte dela, em vez de só do título.
    noticiaDoTemaId: tema.evidencias.length === 0 && !tema.doMomento ? ((tema.evidenciasNoticias ?? [])[0] ?? null) : null,
  };
}

/** O tema de um pedido, já resolvido: o título, as evidências que o tema do dia validou e, quando nasceu de um assunto em alta, o assunto. */
export type TemaResolvido = Awaited<ReturnType<typeof resolverTema>>;

/** Resolve o tema do pedido uma vez (E26, 4b: as versões de um grupo repartem o mesmo resultado, a de agora e as de "Gerar outra" depois). */
export async function resolverTemaDoPedido(clienteId: number, params: ParametrosGerarRoteiro): Promise<TemaResolvido> {
  const cliente = await clientePorId(clienteId);
  if (!cliente) throw new ErroRoteiro("cliente nao encontrado.");
  return resolverTema(cliente, params);
}

/** O que o roteiro guarda do assunto em alta (o `doMomento` do tema sem o encaixe, que só serve para escolher), mais a ligação com o ramo que o modelo escreveu. */
function guardarTemaDoMomento(doMomento: NonNullable<TemaDoDia["doMomento"]>, ligacao: string | null): TemaDoMomentoGuardado {
  const { chave, assunto, termos, fonte, url, coletadaEm } = doMomento;
  return { chave, assunto, termos: [...termos], fonte, url, coletadaEm, ligacao };
}

/** O assunto da lista de agora que a pessoa trouxe para o ramo dela (o tema livre não tem tema do dia por trás): a mesma forma do snapshot, sem ligação (ela escreveu a dela). */
function guardarAssuntoDaLista(assunto: AssuntoEmAlta): TemaDoMomentoGuardado {
  return { chave: assunto.chave, assunto: assunto.assunto, termos: [...assunto.termos], fonte: assunto.fonte, url: assunto.url, coletadaEm: assunto.coletadaEm, ligacao: null };
}

/**
 * Dos últimos `dias` dias, com o gancho de cada um (achado do primeiro uso no
 * iPad, item 3: o roteiro do dia 2 começou igual ao do dia 1 porque esta
 * consulta nunca levava o gancho, só título, objetivo e status, e o modelo
 * não tinha como saber qual frase de abertura já foi usada). Por dias corridos
 * em vez de contagem fixa, para o histórico crescer com o cliente sem um
 * número escolhido a dedo.
 */
type RoteiroRecente = {
  tema: string;
  objetivo: Objetivo;
  status: string;
  gancho: string;
  origem: OrigemRoteiro["origem"];
};

async function historicoDeRoteiros(clienteId: number, dias: number): Promise<RoteiroRecente[]> {
  const linhas = await db()
    .select({
      tema: roteiros.tema,
      objetivo: roteiros.objetivo,
      status: roteiros.status,
      conteudo: roteiros.conteudo,
      origem: roteiros.origem,
    })
    .from(roteiros)
    .where(and(eq(roteiros.clienteId, clienteId), gte(roteiros.criadoEm, diasAtras(dias))))
    .orderBy(desc(roteiros.criadoEm));

  return linhas.map((r) => ({
    tema: r.tema,
    objetivo: r.objetivo,
    status: r.status,
    gancho: r.conteudo.gancho,
    origem: r.origem,
  }));
}

/**
 * Os últimos `ULTIMOS_ROTEIROS_PARA_ABERTURA` roteiros do cliente, por
 * contagem (não por dia, ao contrário de `historicoDeRoteiros`), mais
 * recente primeiro (V4, itens 3 e 5): de onde `escolherTipoAbertura` lê o
 * que não repetir, e de onde sai o gancho para a checagem da primeira
 * palavra no verificador. Escopado por `clienteId`, que já é a marca ativa
 * (item 7c: nunca mistura com outra marca do mesmo login).
 */
async function ultimosRoteirosParaAbertura(
  clienteId: number,
): Promise<{ tipoAbertura: TipoAbertura | null; gancho: string }[]> {
  const linhas = await db()
    .select({ tipoAbertura: roteiros.tipoAbertura, conteudo: roteiros.conteudo })
    .from(roteiros)
    .where(eq(roteiros.clienteId, clienteId))
    .orderBy(desc(roteiros.criadoEm))
    .limit(ULTIMOS_ROTEIROS_PARA_ABERTURA);

  return linhas.map((r) => ({ tipoAbertura: r.tipoAbertura, gancho: r.conteudo.gancho }));
}

/**
 * M3 da auditoria de 26/11/2026: o roteiro pelo id SÓ da marca, dentro do próprio SQL. Toda função deste arquivo que recebe um `roteiroId` vindo de fora recebe também o `clienteId` da
 * sessão e filtra por ele aqui, em vez de confiar que quem chama já conferiu a posse: um roteiro de outra marca é "não achei" (ou nada acontece), nunca lido nem gravado.
 */
function doRoteiroDaMarca(roteiroId: number, clienteId: number) {
  return and(eq(roteiros.id, roteiroId), eq(roteiros.clienteId, clienteId));
}

/** Todas as versões da mesma série (etapa 11, decisão 4): a raiz e quem aponta para ela, só da marca (M3). */
async function buscarSerie(raizId: number, clienteId: number): Promise<RoteiroLinha[]> {
  return db()
    .select()
    .from(roteiros)
    .where(and(eq(roteiros.clienteId, clienteId), or(eq(roteiros.id, raizId), eq(roteiros.versaoDe, raizId))))
    .orderBy(desc(roteiros.versao));
}

/**
 * Campos de texto do roteiro que passam pelo verificador (regra dura 4: sem
 * jargão, emoji, travessão). Exportada para `scripts/avaliar-roteiros.ts`
 * rodar a mesma checagem que a produção usa (dia 1 da etapa 14, item 5).
 */
export function extrairCamposRoteiro(dados: roteiroIA.SaidaRoteiro): Record<string, string> {
  const campos: Record<string, string> = {
    titulo: dados.titulo,
    ondeGravar: dados.ondeGravar,
    ritmoDeCorte: dados.edicao.ritmoDeCorte,
  };
  // V9c, item 2: nulos em Story (o texto de verdade está em cartoes, abaixo).
  if (dados.gancho) campos.gancho = dados.gancho;
  if (dados.corpo) campos.corpo = dados.corpo;
  if (dados.fechamento) campos.fechamento = dados.fechamento;
  if (dados.chamadaFinal) campos.chamadaFinal = dados.chamadaFinal;
  dados.cartoes?.forEach((cartao, i) => {
    campos[`cartao${i}Falar`] = cartao.oQueFalar;
    campos[`cartao${i}Mostrar`] = cartao.oQueMostrar;
    campos[`cartao${i}TextoNaTela`] = cartao.textoNaTela;
  });
  dados.porQueAssim.forEach((item, i) => {
    campos[`porQueAssim${i}`] = item.motivo;
  });
  dados.cenas.forEach((cena, i) => {
    campos[`cena${i}`] = cena.oQueFazer;
  });
  dados.edicao.textoNaTela.forEach((item, i) => {
    campos[`textoNaTela${i}`] = item.oQue;
  });
  dados.edicao.recursos.forEach((recurso, i) => {
    campos[`recurso${i}`] = recurso;
  });
  if (dados.edicao.audio) campos.audio = dados.edicao.audio;
  if (dados.edicao.referencia) campos.referenciaOQueOlhar = dados.edicao.referencia.oQueOlhar;
  if (dados.temaCurto) campos.temaCurto = dados.temaCurto;
  // M4: só no estilo sem fala (o verificador de texto confere jargão, emoji e travessão aqui também).
  if (dados.legenda) campos.legenda = dados.legenda;
  return campos;
}

type MontarERoteiroDados = {
  clienteId: number;
  cliente: Cliente;
  tema: string;
  /** 22/10/2026 (decisão do Gustavo): o tema é da PRÓPRIA pessoa (Tema livre); as proibições do briefing viram aviso, nunca bloqueio. Os temas que o sistema sugere seguem filtrando. */
  temaDaPessoa?: boolean;
  objetivo: Objetivo;
  /** E49 PR 1: a ficha, só no Reels; dirige a estrutura do pedido e o verificador. */
  ficha?: Ficha | null;
  /** V9c, item 1: "reels" ou "story"; troca o bloco de estrutura do prompt e o verificador por regra. */
  formato: FormatoRoteiro;
  /** M4, item 2: "falado" ou "sem_fala", ortogonal ao formato; troca o bloco de estrutura e o verificador. */
  estilo: EstiloRoteiro;
  /** E52 (PR 3): "curto" (o de sempre) ou "longo" (YouTube, por capítulos: `servicos/roteiro-longo.ts`). */
  duracao: DuracaoDoVideo;
  /** E40, item 2: "o que este vídeo precisa comunicar?", opcional; entra no prompt acima do tema. */
  objetivoDoVideo?: string;
  /** V12c, item 3, a E37b: override deste roteiro; `undefined` usa o `quemGrava` do cliente. */
  quemAparece?: QuemGrava;
  observacao?: string;
  evidenciasPrevistas: number[];
  /**
   * A versão reprovada (E27, parte 1): `motivosIds` são os ids de
   * `MOTIVOS_REPROVACAO` (fonte da verdade para a lógica de código, como o
   * verificador de duração); `montarEntrada` recebe os rótulos deles, nunca
   * os ids. `duracaoAnteriorS` só importa com o motivo "muito_longo".
   */
  anguloParaEvitar?: {
    gancho: string;
    corpo: string;
    motivosIds: IdMotivoReprovacao[];
    motivoTexto?: string;
    duracaoAnteriorS: number;
  };
  /**
   * V9a, item 1: presente só quando `origem = "momento"`. Faz `gerarConteudo`
   * pular a busca de evidência inteira (nunca chama `evidenciaParaRoteiro`
   * nem `evidenciaPorIds`), forçar `semEvidencia` e `forcaEvidencia: "media"`
   * (a cena descrita é a própria evidência, não um vídeo do banco), e passar
   * o bloco do momento e o contexto de série para o prompt.
   */
  momento?: Momento;
  /**
   * E43: presente quando o tema nasceu de "Criar vídeo com esta notícia". Ao contrário do
   * momento, não muda a busca de evidência (continua normal, pelo tema); só acrescenta o bloco da
   * notícia na entrada do prompt. Com o veículo e o dia (E53, 3b: as duas origens, setor e assunto, chegam assim), ela também entra na lista das notícias, na frente, com o aviso de texto de terceiros.
   */
  noticia?: { titulo: string; resumo: string | null; angulo: string | null; veiculo?: string; dia?: string };
  /** E28 (parte 3): a pergunta do público que o roteiro responde, como a vimos (a do Tema livre, ou a cópia guardada na reescrita); entra na entrada e nas fontes dos fatos. */
  perguntaPresa?: PerguntaDeOrigemGuardada;
  /** E54 (parte 2): a pesquisa na hora que a pessoa aprovou (a cópia dos dados marcados); entra na entrada, nas fontes dos fatos e na conferência dos números. */
  pesquisa?: PesquisaDeOrigemGuardada;
  /** E55: o tema é do momento (um assunto em alta no Brasil); o roteiro pede o formato mais fácil de gravar hoje. */
  temaDoMomento?: boolean;
  /**
   * E26 (4b): as versões do MESMO tema que já foram escritas agora e ainda não são roteiro (moram em `versoes_do_roteiro`), para esta não repetir o gancho nem o tipo de abertura delas. Entram
   * no que o prompt já recebe como "roteiros recentes" e nas listas que o verificador já confere (ganchos e tipo de abertura), sem mudar o prompt do roteiro.
   */
  versoesDoMesmoTema?: VersaoJaEscrita[];
  /** R3: a evidência e o tipo de abertura já resolvidos para as versões escritas ao mesmo tempo (`prepararGrupoDeVersoes`). */
  contextoDoGrupo?: ContextoDaVersao;
  /** R3: avisa quando a escrita do roteiro começa a responder, para as outras versões do grupo saírem. */
  aoComecarAResponder?: () => void;
};

/** R3: o que cada versão de um grupo recebe pronto, para as três serem escritas ao mesmo tempo sem filtrar a evidência três vezes nem repetir a abertura. */
export type ContextoDaVersao = { evidencias: VideoEvidenciaRoteiro[]; instrucaoAbertura: InstrucaoAbertura };

/** O que uma versão já escrita conta para a próxima do mesmo tema: o título, o objetivo, o gancho e o tipo de abertura. */
export type VersaoJaEscrita = { tema: string; objetivo: Objetivo; gancho: string; tipoAbertura: TipoAbertura | null };

/**
 * A evidência que o roteiro curto pode citar: a prevista pelo tema do dia e a da busca, combinadas e passadas pelo filtro da marca (uma chamada de IA). Momento e vídeo longo não têm
 * (`semEvidencia`): a cena é a prova do momento, e o longo tem as referências dele em `roteiro-longo.ts`.
 */
async function evidenciasDoRoteiro(dados: {
  clienteId: number;
  nichoId: number;
  cliente: Cliente;
  perfil: PerfilCompilado;
  tema: string;
  estilo: EstiloRoteiro;
  evidenciasPrevistas: number[];
  semEvidencia: boolean;
  formatosDaMarca: Awaited<ReturnType<typeof filtroDeFormatosDaMarca>> | undefined;
}): Promise<VideoEvidenciaRoteiro[]> {
  if (dados.semEvidencia) return [];
  // E45 PR 3: a evidência olha o ramo principal e os alternativos da marca (o modelo do nicho continua sendo o do principal).
  const alternativos = (await ramosAlternativosDaMarca(dados.clienteId)).map((a) => a.nichoId);
  const [daBusca, prevista, { proporcaoBrasil }] = await Promise.all([
    evidenciaParaRoteiro(dados.nichoId, dados.tema, LIMITE_EVIDENCIA, alternativos, dados.formatosDaMarca),
    // A evidência prevista (a que sustentou o tema do dia) não é cortada pelas chaves da marca: o tema já nasceu dela, e cortá-la na hora do roteiro o deixaria sem a prova que o motivou.
    // Só o corte duro `serve_de_modelo` vale (decisão 106, E44 PR 2).
    evidenciaPorIds(dados.evidenciasPrevistas),
    reguaDoSetor(dados.nichoId),
  ]);
  const combinadas = combinarEvidencias(prevista, daBusca, LIMITE_EVIDENCIA, proporcaoBrasil, dados.cliente.redePrincipal, dados.estilo);
  // E38 PR 2: o filtro julga pelo perfil de sempre, sem o bloco do que a pessoa confirmou sobre o site e as redes (mais texto no "na dúvida, reprove" mudaria o que ele reprova, e não há
  // conjunto de referência dele para medir).
  return filtrarEvidenciaPelaMarca(combinadas, formatarPerfilCompilado(dados.perfil, { semContextoConfirmado: true }), dados.clienteId);
}

/** O miolo comum a `gerarRoteiro` e `outroAngulo`: busca contexto, chama a IA, monta o conteúdo. */
async function gerarConteudo(dados: MontarERoteiroDados): Promise<{
  conteudo: ConteudoRoteiro;
  geracaoId: number;
  referenciaVideoId: number | null;
  /** Nulo em Story (V9c, item 2): `escolherTipoAbertura` (V4) não se aplica a este formato. */
  tipoAbertura: TipoAbertura | null;
  /** V9a, item 1: o `temaCurto` que o modelo devolveu, só com `momento`; `gerarRoteiro` usa para regravar `tema`. */
  temaCurto: string | null;
  /** V12c, item 3: o valor efetivo (override deste roteiro, ou o `quemGrava` do cliente), para `gerarRoteiro` gravar. */
  quemAparece: QuemGrava | undefined;
}> {
  if (!dados.cliente.nichoId) {
    throw new ErroRoteiro("este cliente ainda nao tem um nicho definido.");
  }
  const nichoId = dados.cliente.nichoId;

  const perfil = await perfilDoCliente(dados.clienteId);
  if (!perfil) {
    throw new ErroRoteiro("o briefing deste cliente ainda nao foi compilado.");
  }

  // E52 (PR 3): as recusas do longo já foram ditas em `montarRoteiro`, antes de gastar; a reescrita e as versões chegam aqui direto, então a conferência fica também na porta do miolo.
  const ehLongo = dados.duracao === "longo";
  if (ehLongo) recusarSeNaoCabeNoLongo(dados.formato, dados.estilo, Boolean(dados.pesquisa));

  const ehMomento = dados.momento !== undefined;
  // E44 PR 1: só vídeo de formato ligado para a marca serve de referência.
  const formatosDaMarca = ehMomento ? undefined : await filtroDeFormatosDaMarca(dados.clienteId);

  const [
    evidencias,
    modeloNichoLinha,
    roteirosRecentesDoBanco,
    regrasCliente,
    desempenhoMedido,
    ultimosRoteirosDoBanco,
    marcaCitada,
    vozesDoSetorAtual,
  ] = await Promise.all([
    dados.contextoDoGrupo
      ? Promise.resolve(dados.contextoDoGrupo.evidencias)
      : evidenciasDoRoteiro({
          clienteId: dados.clienteId,
          nichoId,
          cliente: dados.cliente,
          perfil,
          tema: dados.tema,
          estilo: dados.estilo,
          evidenciasPrevistas: dados.evidenciasPrevistas,
          semEvidencia: ehMomento || ehLongo,
          formatosDaMarca,
        }),
    modeloNichoAtual(nichoId),
    historicoDeRoteiros(dados.clienteId, DIAS_HISTORICO),
    regrasAtivasDoCliente(dados.clienteId),
    // E16, nível conta: o que rendeu nos vídeos já postados DESTA marca (vazio sem dado suficiente). O longo recebe o mesmo bloco sem a linha de duração (a dele vem da medida dos longos do ramo).
    desempenhoDaConta(dados.clienteId, new Date(), ehLongo ? { semDimensoes: ["duracao"] } : {}),
    ultimosRoteirosParaAbertura(dados.clienteId),
    marcaCitadaPorId(dados.momento?.marcaId, dados.clienteId),
    // E28: o que o público do setor perguntou nos comentários de vídeos do YouTube (sem leitura, com a leitura velha e no roteiro do momento: nada; a cena é a única fonte).
    ehMomento ? Promise.resolve(null) : vozesDoSetor(nichoId),
  ]);

  // E26 (4b): as versões deste mesmo tema já escritas agora entram na frente do que o banco lembra (elas ainda não são roteiro), a mais recente primeiro, como as listas do banco: o
  // `[0]` é o "roteiro anterior" que o verificador confere. Só as últimas 5, como o banco: o verificador reprova gancho que abre com a mesma palavra de qualquer item da lista, e um grupo de
  // vinte versões não pode fechar todas as portas para a vigésima primeira.
  const versoesJaEscritas = (dados.versoesDoMesmoTema ?? []).slice(-ULTIMOS_ROTEIROS_PARA_ABERTURA).reverse();
  const roteirosRecentes: RoteiroRecente[] = [
    ...versoesJaEscritas.map((v) => ({ tema: v.tema, objetivo: v.objetivo, status: "outra versão deste mesmo tema, escrita agora", gancho: v.gancho, origem: "livre" as const })),
    ...roteirosRecentesDoBanco,
  ];
  const ultimosRoteiros = [...versoesJaEscritas.map((v) => ({ tipoAbertura: v.tipoAbertura, gancho: v.gancho })), ...ultimosRoteirosDoBanco];

  const { proporcaoBrasil } = await reguaDoSetor(nichoId);
  const perfilCompilado = formatarPerfilCompilado(perfil);
  const semEvidencia = ehMomento ? true : evidencias.length === 0;
  const evidenciasFornecidas = evidencias.map((v) => v.id);

  /**
   * V9a, item 2: os últimos momentos gravados por este cliente, "o que já
   * foi gravado nesta sequência" (reaproveita `historicoDeRoteiros`, já
   * limitado aos últimos `DIAS_HISTORICO` dias, em vez de uma consulta
   * nova); só os 3 mais recentes, e só com `momento`.
   */
  const contextoDeSerie = ehMomento
    ? roteirosRecentes
        .filter((r) => r.origem === "momento")
        .slice(0, 3)
        .map((r) => ({ tema: r.tema, gancho: r.gancho }))
    : undefined;

  // E50 parte 2 (PR 2): o ramo de saúde liga as conferências do R-CONF-07; ramo fora do catálogo não é saúde (só o ramo principal da marca conta).
  const ramoDaMarca = await ramoAtualDoCliente(nichoId);
  const ramoSaude = ramoPorSlug(ramoDaMarca?.ramoSlug)?.grupo === "saude";
  // E76 PR 3: a estratégia de idioma só vale para a marca de mais de um país que escolheu uma; nas outras é nula e nada muda no prompt.
  const estrategiaIdioma = estrategiaDaMarca(dados.cliente);
  const variosIdiomas = estrategiaTemOutroIdioma(estrategiaIdioma);
  // Com a fala fora do português, as conferências que procuram palavras do português na fala (o momento no gancho, o passo a passo da ficha
  // "guardem", o verbo de ação da R-ROTEIRO-14) não rodam.
  const falaForaDoPortugues = falaPodeSairForaDoPortugues(estrategiaIdioma);
  const entradaCopy = (d: SaidaParaCopyRoteiro, tentativa: 1 | 2) =>
    montarEntradaCopyRoteiro(d, {
      fontes: fontesDosFatos,
      ramoSaude,
      nomeDaMarca: dados.cliente.nome,
      palavrasDoTema: palavrasDeConteudo(dados.tema),
      falaForaDoPortugues,
      tentativa,
    });

  const palavrasDoMomento = dados.momento
    ? palavrasDeConteudo(`${dados.momento.onde} ${dados.momento.oQueEstaAcontecendo}`)
    : undefined;

  const ultimosTiposAbertura = ultimosRoteiros.map((r) => r.tipoAbertura);
  const instrucaoAbertura = dados.contextoDoGrupo?.instrucaoAbertura ?? escolherTipoAbertura(evidencias, ultimosTiposAbertura);
  /**
   * V4, item 5: o verificador só reprova repetir o tipo do roteiro anterior
   * quando essa repetição não foi o próprio serviço quem decidiu. Sem isto,
   * um cliente cuja evidência só tem um tipo (ou nenhum novo sobrando fora
   * dos últimos 5, o caso (d) de `escolherTipoAbertura`) nunca conseguiria
   * gerar de novo: o serviço instruiria repetir de propósito, e o
   * verificador reprovaria a instrução que ele mesmo deu, sempre, sem saída.
   */
  const tipoAberturaAnterior = ultimosTiposAbertura[0] ?? null;
  const tipoAberturaAnteriorParaVerificar =
    instrucaoAbertura.tipo !== null && instrucaoAbertura.tipo === tipoAberturaAnterior
      ? null
      : tipoAberturaAnterior;

  const quemApareceResolvido = resolverQuemAparece(dados.quemAparece, dados.cliente);

  /**
   * Hotfix de 01/10/2026 (achado do Gustavo em produção): `porQueAssim` só existia em Story
   * falado, o único formato com regras numeradas de plataforma no prompt. R1, item 2: o Reels
   * falado passa a ter regras de plataforma também (a rede principal da marca), então `usaPorQueAssim`
   * passa a valer para os dois; sem fala continua de fora (nenhuma regra numerada ainda).
   */
  const usaPorQueAssim = dados.estilo !== "sem_fala";
  /** R1, item 2: a rede principal da marca escolhe o conjunto de regras que o Reels falado segue. */
  const redeReels = regrasDoReels(dados.cliente.redePrincipal, modeloNichoLinha?.modelo.duracaoTipicaS?.max);
  const numerosRegrasValidas =
    dados.formato === "story" ? NUMEROS_REGRAS_STORY : new Set(redeReels.regras.map((r) => r.numero));

  /**
   * Revisão do Fable no PR #89: `porQueAssim` explica o roteiro, não é o roteiro. Uma citação de
   * regra que não está na lista válida deste formato e desta rede é descartada aqui, antes do
   * verificador e do que se grava, em vez de reprovar a geração inteira: foi esse campo, citando
   * regra em texto livre, que deixou o Gustavo sem Reels em produção em 01/10 (quatro gerações
   * reprovadas seguidas). O que sobra é só citação de regra que existe.
   */
  const porQueAssimValido = (itens: { regra: string; motivo: string }[]) =>
    usaPorQueAssim ? itens.filter((item) => numerosRegrasValidas.has(item.regra)) : [];

  /** E38, partes 2 e 3: a leitura de cada perfil citado ou da própria marca, conferido na API de
   * verdade, como evidência exclusiva a mais no prompt. Só o que a API confirmou (nunca erro nem pendente). */
  const leiturasPerfis = (await leiturasDoCliente(dados.clienteId))
    .filter((l) => l.existeNaRede && l.leitura)
    .map((l) => ({ handle: l.handle, leitura: l.leitura as string }));

  // E53: as notícias de hoje dos assuntos que a marca acompanha, quando o tema, o momento ou o pedido da pessoa tocam em algum; marca sem assunto não recebe nada. A notícia de assunto que a
  // pessoa prendeu ("Criar roteiro com esta notícia") entra sempre, na frente, com o veículo e o dia (E53, parte 3): sem isso ela chegaria só como o título solto.
  const casadasDoAssunto = (
    await noticiasDeHojeDosAssuntos(
      dados.clienteId,
      [dados.tema, dados.momento?.onde, dados.momento?.oQueEstaAcontecendo, dados.momento?.oQueDaParaMostrar, dados.objetivoDoVideo ?? dados.momento?.objetivoDoVideo, dados.observacao]
        .filter(Boolean)
        .join(" "),
    )
  ).map((n) => ({ titulo: n.titulo, veiculo: n.veiculo, dia: n.dia, resumo: n.resumo }));
  const noticiasDoAssunto = comANoticiaPresa(
    dados.noticia?.veiculo ? { titulo: dados.noticia.titulo, veiculo: dados.noticia.veiculo, dia: dados.noticia.dia ?? "", resumo: dados.noticia.resumo } : null,
    casadasDoAssunto,
  );

  // E28: até 3 dúvidas, 2 reclamações e 2 pedidos, só os que passaram do piso de comentários iguais.
  // Com a pergunta presa (a pessoa quer responder UMA), o bloco geral das vozes não entra: o roteiro é sobre aquela.
  const vozesDoPublico = dados.perguntaPresa ? [] : vozesParaOPrompt(vozesDoSetorAtual?.vozes ?? null);
  // R12: as frases dela que já saíram nos roteiros desta semana. O que a própria pessoa escreveu neste pedido não conta como repetição.
  // Achado 2 de 23/12/2026: o mesmo pedido vale para a contagem de comentários (o número que ela mesma escreveu é dado dela).
  const pedidoDaPessoa = [
    dados.temaDaPessoa ? dados.tema : undefined,
    dados.observacao,
    dados.objetivoDoVideo ?? dados.momento?.objetivoDoVideo,
    dados.momento?.onde,
    dados.momento?.oQueEstaAcontecendo,
    dados.momento?.oQueDaParaMostrar,
  ];
  const frasesJaUsadas = await frasesUsadasDaMarca(dados.clienteId, perfil.fatos.frasesDaFala, pedidoDaPessoa);
  // E54 (parte 2): os dados da pesquisa que a pessoa marcou, na forma da entrada (a data por extenso).
  const pesquisaNaEntrada = dados.pesquisa ? paraEntradaDaPesquisa(dados.pesquisa) : undefined;

  // O roteiro não inventa fato: o que vale como fato, para o verificador reprovar o que o roteiro afirmar fora disto. É também o texto contra o qual a entrega da pesquisa é conferida.
  const fontesDosFatos = roteiroIA.montarFontesDosFatos({
    perfilCompilado,
    camadaExclusiva: formatarCamadaExclusiva(dados.cliente, leiturasPerfis),
    tema: dados.momento ? undefined : dados.tema,
    momento: dados.momento
      ? { onde: dados.momento.onde, oQueEstaAcontecendo: dados.momento.oQueEstaAcontecendo, oQueDaParaMostrar: dados.momento.oQueDaParaMostrar }
      : undefined,
    objetivoDoVideo: dados.objetivoDoVideo ?? dados.momento?.objetivoDoVideo,
    observacao: dados.observacao,
    noticia: dados.noticia,
    marcaCitada,
    noticiasDoAssunto,
    evidencias: evidencias.map((v) => ({ assunto: v.assunto, gancho: v.gancho, estrutura: v.estrutura, fechamento: v.fechamento, chamadaFinal: v.chamadaFinal })),
    vozesDoPublico,
    perguntaPresa: dados.perguntaPresa
      ? { texto: dados.perguntaPresa.texto, tipo: dados.perguntaPresa.tipo, vezes: dados.perguntaPresa.vezes, plataformas: dados.perguntaPresa.plataformas, lidaEm: diaPorExtenso(new Date(dados.perguntaPresa.lidaEm)) }
      : undefined,
    pesquisa: pesquisaNaEntrada,
  });
  // 1.12.0: só o que a pessoa escreveu ou confirmou; é o único texto que pode desfazer a reprovação por paráfrase (sem a evidência, as notícias, a pesquisa e os comentários).
  const fontesDaMarca = montarFontesDaMarca({
    perfilCompilado: perfilDaMarca(perfil),
    camadaExclusiva: formatarCamadaExclusiva(dados.cliente, []),
    // O título do tema do dia (origem sugerida) é escrito pela IA a partir de vídeos de outras contas e de notícias: só o tema que a pessoa escreveu é fonte da marca.
    tema: dados.momento || !dados.temaDaPessoa ? undefined : dados.tema,
    momento: dados.momento
      ? { onde: dados.momento.onde, oQueEstaAcontecendo: dados.momento.oQueEstaAcontecendo, oQueDaParaMostrar: dados.momento.oQueDaParaMostrar }
      : undefined,
    objetivoDoVideo: dados.objetivoDoVideo ?? dados.momento?.objetivoDoVideo,
    observacao: dados.observacao,
  });

  if (ehLongo) {
    try {
      const longo = await gerarConteudoLongo({
        clienteId: dados.clienteId,
        aoComecarAResponder: dados.aoComecarAResponder,
        nichoId,
        tipo: dados.cliente.tipo,
        persona: dados.cliente.persona,
        quemAparece: quemApareceResolvido,
        estrategiaIdioma,
        perfilCompilado,
        camadaExclusiva: formatarCamadaExclusiva(dados.cliente, leiturasPerfis),
        // O modelo do nicho é dos vídeos CURTOS: a duração típica e as estruturas dele contradiriam a duração e a estrutura do longo, que vêm da medida dos longos (na entrada).
        modeloNicho: formatarModeloNicho(modeloNichoLinha ? { ...modeloNichoLinha.modelo, duracaoTipicaS: null, estruturas: [] } : null),
        regrasCliente,
        desempenhoDaConta: desempenhoMedido,
        proibicoes: perfil.fatos.proibicoes,
        temaDaPessoa: dados.temaDaPessoa,
        tema: dados.tema,
        objetivo: dados.objetivo,
        objetivoDoVideo: dados.objetivoDoVideo ?? dados.momento?.objetivoDoVideo,
        observacao: dados.observacao,
        fontesDosFatos,
        fontesDaMarca,
        nomesDaMarca: nomesDaMarca(dados.cliente.nome, perfil.fatos.oQueVende),
        roteirosRecentes,
        ganchosUltimos5: ultimosRoteiros.map((r) => r.gancho),
        anguloParaEvitar: dados.anguloParaEvitar
          ? { gancho: dados.anguloParaEvitar.gancho, motivos: dados.anguloParaEvitar.motivosIds.map(rotuloDoMotivo), motivoTexto: dados.anguloParaEvitar.motivoTexto }
          : undefined,
        momento: dados.momento
          ? { onde: dados.momento.onde, oQueEstaAcontecendo: dados.momento.oQueEstaAcontecendo, oQueDaParaMostrar: dados.momento.oQueDaParaMostrar }
          : undefined,
        marcaCitada,
        noticia: dados.noticia,
        noticiasDoAssunto,
        temaDoMomento: dados.temaDoMomento,
        vozesDoPublico,
        frasesJaUsadas,
        pedidoDaPessoa,
        perguntaPresa: dados.perguntaPresa
          ? { texto: dados.perguntaPresa.texto, tipo: dados.perguntaPresa.tipo, vezes: dados.perguntaPresa.vezes, plataformas: dados.perguntaPresa.plataformas, lidaEm: diaPorExtenso(new Date(dados.perguntaPresa.lidaEm)) }
          : undefined,
      });
      return { ...longo, quemAparece: quemApareceResolvido };
    } catch (erro) {
      // O erro do longo traz a frase pronta para a pessoa (por exemplo, o ramo sem vídeos longos medidos); o resto segue como era.
      if (erro instanceof ErroDoRoteiroLongo) throw new ErroRoteiro(erro.message);
      throw erro;
    }
  }

  // E59: a prova visual com imagem de outro (R-ROTEIRO-20) só entra na entrada quando o critério em código liga; o limite do que sai (R-CONF-10) vale sempre, em `verificarExtra`.
  const provaVisualDeOutro = motivosDaProvaVisualDeOutro({
    formato: dados.formato,
    estilo: dados.estilo,
    ehMomento,
    tema: dados.tema,
    objetivoDoVideo: dados.objetivoDoVideo ?? dados.momento?.objetivoDoVideo,
    temNoticia: Boolean(dados.noticia),
    temNoticiasDoAssunto: (noticiasDoAssunto?.length ?? 0) > 0,
    analisesVisuais: evidencias.map((v) => v.analiseVisual),
  });

  const { dados: saida, geracaoId, avisos } = await gerarComVerificacao({
    tarefa: "roteiro",
    aoComecarAResponder: dados.aoComecarAResponder,
    nivel: roteiroIA.nivel,
    effort: roteiroIA.esforco,
    versaoPrompt: roteiroIA.versao,
    clienteId: dados.clienteId,
    schema: roteiroIA.schema,
    numerosRegrasPlataforma: numerosRegrasValidas,
    sistemaEstavel: roteiroIA.montarSistemaEstavel({
      perfilCompilado,
      modeloNicho: formatarModeloNicho(modeloNichoLinha?.modelo ?? null),
      camadaExclusiva: formatarCamadaExclusiva(dados.cliente, leiturasPerfis),
      redePrincipal: dados.cliente.redePrincipal,
      duracaoTipicaMaxS: modeloNichoLinha?.modelo.duracaoTipicaS?.max,
      regrasCliente,
      desempenhoDaConta: desempenhoMedido,
      tipo: dados.cliente.tipo,
      persona: dados.cliente.persona,
      quemAparece: quemApareceResolvido,
      formato: dados.formato,
      estilo: dados.estilo,
      estrategiaIdioma,
    }),
    entrada: roteiroIA.montarEntrada({
      tema: dados.tema,
      objetivo: dados.objetivo,
      ficha: dados.ficha ?? undefined,
      objetivoDoVideo: dados.objetivoDoVideo ?? dados.momento?.objetivoDoVideo,
      formato: dados.formato,
      estilo: dados.estilo,
      observacao: dados.observacao,
      evidencias: evidencias.map((v) => ({
        id: v.id,
        assunto: v.assunto,
        gancho: v.gancho,
        estrutura: v.estrutura,
        fechamento: v.fechamento,
        chamadaFinal: v.chamadaFinal,
        foraDaCurva: v.foraDaCurva,
        momentoChave: v.analiseVisual?.momentoChave
          ? `aos ${v.analiseVisual.momentoChave.segundo}s, ${v.analiseVisual.momentoChave.oQue}`
          : undefined,
        semFala: v.semFala ?? undefined,
        formato: formatoPorChave(v.formatoCatalogo)?.nome,
      })),
      roteirosRecentes,
      instrucaoAbertura,
      anguloParaEvitar: dados.anguloParaEvitar
        ? {
            gancho: dados.anguloParaEvitar.gancho,
            corpo: dados.anguloParaEvitar.corpo,
            motivos: dados.anguloParaEvitar.motivosIds.map(rotuloDoMotivo),
            motivoTexto: dados.anguloParaEvitar.motivoTexto,
          }
        : undefined,
      momento: dados.momento
        ? {
            onde: dados.momento.onde,
            oQueEstaAcontecendo: dados.momento.oQueEstaAcontecendo,
            oQueDaParaMostrar: dados.momento.oQueDaParaMostrar,
          }
        : undefined,
      contextoDeSerie,
      marcaCitada,
      noticia: dados.noticia,
      noticiasDoAssunto,
      temaDoMomento: dados.temaDoMomento,
      vozesDoPublico,
      frasesJaUsadas,
      perguntaPresa: dados.perguntaPresa
        ? { texto: dados.perguntaPresa.texto, tipo: dados.perguntaPresa.tipo, vezes: dados.perguntaPresa.vezes, plataformas: dados.perguntaPresa.plataformas, lidaEm: diaPorExtenso(new Date(dados.perguntaPresa.lidaEm)) }
        : undefined,
      pesquisa: pesquisaNaEntrada,
      proibicoesComoAviso: dados.temaDaPessoa ? perfil.fatos.proibicoes : undefined,
      provaVisualDeOutro,
    }),
    fontesDosFatos,
    fontesDaMarca,
    nomesDaMarca: nomesDaMarca(dados.cliente.nome, perfil.fatos.oQueVende),
    // R12: nada de contagem de comentários na fala, nem a frase dela que já saiu nesta semana.
    semCitacaoDeComentarios: true,
    pedidoDaPessoa,
    frasesSemRepetir: frasesJaUsadas,
    // E54 (parte 2): com pesquisa, todo número com cara de dado do roteiro (porcentagem, valor, ano) tem de estar nas fontes acima, com a mesma unidade e escala.
    conferirNumerosNasFontes: Boolean(pesquisaNaEntrada),
    // Achado 11 da revisão do motor (01/10/2026): o lembrete de acentuação vem por aqui, não mais
    // embutido em `montarEntrada`, para continuar sendo a última linha também na segunda tentativa.
    // E76 PR 3: com outro idioma, o lembrete diz a mistura e a acentuação vale só para o que ficar em português.
    lembreteFinal: lembreteDoIdioma(estrategiaIdioma, roteiroIA.LEMBRETE_ACENTUACAO),
    variosIdiomas,
    proibicoes: perfil.fatos.proibicoes,
    // 22/10/2026: tema da própria pessoa: a proibição é aviso (a entrada o diz e o verificador não reprova por ela); as R-CONF seguem em `verificarExtra`.
    citarProibicaoVale: dados.temaDaPessoa,
    exigeEvidencia: !semEvidencia,
    evidenciasFornecidas,
    palavrasDoMomento: falaForaDoPortugues ? undefined : palavrasDoMomento,
    /**
     * O gancho da versão reprovada entra aqui também (E27, parte 1, item 4:
     * "com gancho_fraco, o gancho novo tem de ser diferente do reprovado, a
     * regra dos ganchos recentes já existe"), não só quando o motivo é
     * "gancho fraco": nunca repetir o gancho que acabou de ser reprovado é
     * uma defesa boa para qualquer motivo, e `historicoDeRoteiros` já traria
     * essa versão de qualquer jeito enquanto ela estiver nos últimos
     * `DIAS_HISTORICO` dias; aqui fica garantido mesmo fora dessa janela.
     */
    ganchosRecentes: dados.anguloParaEvitar
      ? [...roteirosRecentes.map((r) => r.gancho), dados.anguloParaEvitar.gancho]
      : roteirosRecentes.map((r) => r.gancho),
    ganchosUltimos5: ultimosRoteiros.map((r) => r.gancho),
    tipoAberturaAnterior: tipoAberturaAnteriorParaVerificar,
    instrucaoAbertura,
    extrairTipoAbertura: (d) => d.tipoAbertura,
    duracaoReprovadaS: dados.anguloParaEvitar?.motivosIds.includes("muito_longo")
      ? dados.anguloParaEvitar.duracaoAnteriorS
      : undefined,
    extrairDuracaoS: (d) => d.duracaoS,
    // M5b, achado 4: duração fora da faixa real do nicho reprova a primeira tentativa no
    // verificador, em vez de ser encaixada depois (`respeitarDuracaoDoNicho`, removida junto desta
    // etapa). Revisão do Fable no PR #102: só o Reels falado; a faixa é medida em vídeo com fala
    // do feed, e um Story (soma de cartões) ou um vídeo sem fala (8 a 15 s é normal) fora dela é
    // legítimo.
    faixaDuracaoNicho:
      dados.formato === "story" || dados.estilo === "sem_fala"
        ? undefined
        : (modeloNichoLinha?.modelo.duracaoTipicaS ?? undefined),
    generoTexto: "roteiro",
    formato: dados.formato,
    estilo: dados.estilo,
    ficha: falaForaDoPortugues ? undefined : (dados.ficha ?? undefined),
    extrairCartoes: (d) => d.cartoes,
    extrairLegenda: (d) => d.legenda,
    extrairPorQueAssim: (d) => porQueAssimValido(d.porQueAssim),
    extrairNarrativa: (d) => ({ gancho: d.gancho, corpo: d.corpo, chamadaFinal: d.chamadaFinal }),
    // E50 parte 2 (PR 2): as regras "sim" da seção 11 reprovam, as de indício e as "só avisa" viram aviso (R-CONF antes de todas; ver `verificar-copy-roteiro.ts`).
    verificarExtra: (d, tentativa) => verificarRegrasCopyRoteiro(entradaCopy(d, tentativa)).reprovam,
    avisarExtra: (d, tentativa) => verificarRegrasCopyRoteiro(entradaCopy(d, tentativa)).avisos,
    extrairCampos: (d) => extrairCamposRoteiro({ ...d, porQueAssim: porQueAssimValido(d.porQueAssim) }),
    extrairEvidencias: (d) => d.evidencias,
  });

  // E50 parte 2 (PR 2): o que a seção 11 só avisa (regra de indício, ou de calibração na segunda tentativa) fica no log; a tela entra no PR 4.
  if (avisos.length > 0) logger.info({ clienteId: dados.clienteId, geracaoId, avisos }, "roteiro: avisos das regras de copy e de roteiro");

  const referenciaEscolhida = validarReferenciaDoModelo(saida.edicao.referencia, evidencias);
  const duracaoS = saida.duracaoS;
  /**
   * M5b, achado 6 da revisão do motor (01/10/2026): a força da evidência precisa refletir o que
   * o roteiro de fato cita, não o conjunto inteiro oferecido ao modelo (`evidencias`, até
   * `LIMITE_EVIDENCIA`). Antes, um roteiro que citasse 1 vídeo fraco podia sair com "forte" só
   * porque o pool oferecido tinha vídeos fortes que ele nem usou.
   */
  const idsEvidenciaCitados = new Set(saida.evidencias);
  const evidenciasCitadas = evidencias.filter((v) => idsEvidenciaCitados.has(v.id));

  const conteudo: ConteudoRoteiro = {
    titulo: saida.titulo,
    duracaoS,
    // V9c, item 2: nulos em Story (o schema aceita nulo); "" para ConteudoRoteiro continuar `string` em todo o resto do código.
    gancho: saida.gancho ?? "",
    corpo: saida.corpo ?? "",
    fechamento: saida.fechamento ?? "",
    chamadaFinal: saida.chamadaFinal ?? "",
    cartoes: saida.cartoes,
    porQueAssim: porQueAssimValido(saida.porQueAssim),
    // E50 parte 2, PR 3: o "por quê" de cada bloco, só o que existe (bloco, regra que o prompt mostrou e vale para o bloco, vídeo da evidência); o texto sai da tabela por código.
    porQueDosBlocos: limparPorQueDosBlocos(lerPorQueEmLinhas(saida.porQueDosBlocos), {
      forma: saida.cartoes ? { tipo: "cartoes", cartoes: saida.cartoes.length } : { tipo: "reels", telas: saida.edicao.textoNaTela.length },
      escopo: "curto",
      segundoDosVideos: new Map(evidencias.map((v) => [v.id, v.analiseVisual?.momentoChave?.segundo ?? 0])),
    }),
    cenas: saida.cenas,
    ondeGravar: saida.ondeGravar,
    edicao: {
      textoNaTela: saida.edicao.textoNaTela,
      ritmoDeCorte: saida.edicao.ritmoDeCorte,
      recursos: saida.edicao.recursos,
      audio: saida.edicao.audio,
      referencia: referenciaEscolhida,
    },
    /**
     * Forcado a [] quando semEvidencia, em vez de confiar em saida.evidencias
     * (revisao do PR #17): o verificador ja reprova qualquer id fora de
     * evidenciasFornecidas, mas a tese do produto (sem evidencia, nao
     * inventa) merece a segunda camada de defesa que o projeto sempre usa
     * para saida de IA.
     */
    evidencias: semEvidencia ? [] : saida.evidencias,
    semEvidencia,
    /**
     * V9a, item 1: com momento a força é sempre "media", fixada por código
     * (não por `forcaDaEvidencia`, que não sabe avaliar uma cena descrita
     * pela própria pessoa, só vídeo do banco); a cena real não é "fraca"
     * (tema novo, pouca prova), mas também não é "forte" (vários vídeos
     * confirmando), então fica no meio.
     */
    // E42a, item 4: a força lê a régua do setor (já resolvida acima, para `combinarEvidencias`),
    // nunca mais fixa em 0,7.
    forcaEvidencia: ehMomento ? "media" : semEvidencia ? null : forcaDaEvidencia(evidenciasCitadas, undefined, proporcaoBrasil),
    legenda: saida.legenda,
    // E54 (parte 2): os três ganchos, o que pode aparecer, as fontes e o "Atenção", depois do código; ausente em todo roteiro sem pesquisa.
    entregaDaPesquisa: montarEntregaDaPesquisa(saida.entregaDaPesquisa, dados.pesquisa, {
      fontes: fontesDosFatos,
      textoDoRoteiro: Object.values(extrairCamposRoteiro(saida)).join(" "),
      gancho: saida.gancho ?? "",
    }),
  };

  return {
    conteudo,
    geracaoId,
    referenciaVideoId: referenciaEscolhida?.videoId ?? null,
    tipoAbertura: saida.tipoAbertura,
    temaCurto: saida.temaCurto,
    quemAparece: quemApareceResolvido,
  };
}

/** A linha de `roteiros` pronta para gravar, sem a marca (a marca vem de quem grava): é o que `gerarRoteiro` insere e o que `versoes_do_roteiro` guarda até a pessoa escolher a versão. */
export type ValoresDoRoteiro = Omit<typeof roteiros.$inferInsert, "clienteId">;

/**
 * Gera o roteiro do dia (etapa 11, decisão 1 do `PROXIMO.md`): resolve o
 * tema (sugerido ou livre), monta o contexto, chama a IA com o verificador,
 * e grava a versão 1.
 */
export async function gerarRoteiro(clienteId: number, params: ParametrosGerarRoteiro): Promise<RoteiroLinha> {
  const valores = await montarRoteiro(clienteId, params);
  const [roteiro] = await db()
    .insert(roteiros)
    .values({ clienteId, ...valores })
    .returning();
  return roteiro;
}

/** E55: tendência é para o mesmo dia ("não adianta pegar uma tendência e fazer daqui a uma semana"): o tema do momento não vai para outro dia, e a recusa é do servidor. */
function recusarTemaDoMomentoEmOutroDia(doMomento: TemaResolvido["doMomento"], data: string | undefined): void {
  if (doMomento && data && data !== hojeISO()) throw new ErroRoteiro(textosHoje.emAlta.naoMudaDeDia);
}

/**
 * R3 (retorno de 14/12/2026): o que as versões de um grupo têm em comum, resolvido uma vez antes de escrevê-las ao mesmo tempo. A evidência é a mesma (um filtro só), e o tipo de abertura
 * de cada uma é sorteado aqui, em código, como se as anteriores já estivessem escritas: com menos tipos na evidência do que versões, eles se repetem em rodízio.
 */
export async function prepararGrupoDeVersoes(clienteId: number, params: ParametrosGerarRoteiro, temaResolvido: TemaResolvido, quantidade: number): Promise<ContextoDaVersao[]> {
  const cliente = await clientePorId(clienteId);
  if (!cliente) throw new ErroRoteiro("cliente nao encontrado.");
  if (!cliente.nichoId) throw new ErroRoteiro("este cliente ainda nao tem um nicho definido.");
  const perfil = await perfilDoCliente(clienteId);
  if (!perfil) throw new ErroRoteiro("o briefing deste cliente ainda nao foi compilado.");
  recusarTemaDoMomentoEmOutroDia(temaResolvido.doMomento, params.data);

  const ehMomento = params.origem === "momento";
  const evidencias = await evidenciasDoRoteiro({
    clienteId,
    nichoId: cliente.nichoId,
    cliente,
    perfil,
    tema: temaResolvido.tema,
    estilo: params.estilo ?? "falado",
    evidenciasPrevistas: temaResolvido.evidenciasPrevistas,
    semEvidencia: ehMomento || params.duracao === "longo",
    formatosDaMarca: ehMomento ? undefined : await filtroDeFormatosDaMarca(clienteId),
  });

  let usados = (await ultimosRoteirosParaAbertura(clienteId)).map((r) => r.tipoAbertura);
  return Array.from({ length: quantidade }, () => {
    const instrucaoAbertura = escolherTipoAbertura(evidencias, usados);
    if (instrucaoAbertura.tipo) usados = [instrucaoAbertura.tipo, ...usados];
    return { evidencias, instrucaoAbertura };
  });
}

/**
 * Tudo o que `gerarRoteiro` faz antes de gravar (E26, 4b): resolve o tema, monta o contexto e chama a IA com o verificador, e devolve a linha pronta. Quem grava decide onde: `gerarRoteiro` em
 * `roteiros`, as versões em `versoes_do_roteiro`. `versoesDoMesmoTema` faz a versão nova não repetir o gancho nem a abertura das que já foram escritas.
 */
export async function montarRoteiro(
  clienteId: number,
  params: ParametrosGerarRoteiro,
  opcoes: { versoesDoMesmoTema?: VersaoJaEscrita[]; temaResolvido?: TemaResolvido; contextoDoGrupo?: ContextoDaVersao; aoComecarAResponder?: () => void } = {},
): Promise<ValoresDoRoteiro> {
  const { versoesDoMesmoTema } = opcoes;
  const cliente = await clientePorId(clienteId);
  if (!cliente) throw new ErroRoteiro("cliente nao encontrado.");

  // E52 (PR 3): o vídeo longo se recusa ANTES de resolver o tema do dia (e antes de qualquer chamada de IA): o que ele não aceita, e o ramo sem a medida dos longos; a pessoa lê o motivo
  // do longo, não o de um tema que talvez nem exista.
  if (params.duracao === "longo") {
    recusarSeNaoCabeNoLongo(params.formato ?? "reels", params.estilo ?? "falado", params.pesquisaId !== undefined);
    if (cliente.nichoId) {
      try {
        await conferirQueOLongoSai(cliente.nichoId);
      } catch (erro) {
        if (erro instanceof ErroDoRoteiroLongo) throw new ErroRoteiro(erro.message);
        throw erro;
      }
    }
  }

  // As versões de um mesmo grupo recebem o tema já resolvido uma vez (E26, 4b): "sugerido" é um índice na lista do dia, que muda de um instante para o outro, e "outra versão" tem de ser do mesmo tema.
  const { tema, evidenciasPrevistas, doMomento, pergunta, pesquisa, noticiaDoTemaId } = opcoes.temaResolvido ?? (await resolverTema(cliente, params));
  recusarTemaDoMomentoEmOutroDia(doMomento, params.data);
  const momento = params.origem === "momento" ? params.momento : undefined;
  const formato = params.formato ?? "reels";
  const estilo = params.estilo ?? "falado";
  const duracao = params.duracao ?? "curto";
  // E49 PR 1: só o Reels tem ficha; ela decide o objetivo que se grava.
  const fichaDoPedido = formato === "reels" && estilo === "falado" && params.ficha ? params.ficha : null;
  // E52 (PR 3): no vídeo longo a ficha só escolhe o objetivo; a estrutura dele é a dos capítulos, então ela não é guardada (a linha não pode dizer que o roteiro a segue).
  const ficha = duracao === "longo" ? null : fichaDoPedido;
  const objetivo = fichaDoPedido ? objetivoDaFicha(fichaDoPedido) : params.objetivo;
  // E43: escopada pelo nicho do cliente, nunca confiando num id de outro setor vindo do client.
  const idDaNoticia = params.noticiaId ?? noticiaDoTemaId ?? undefined;
  const noticiaLinha = idDaNoticia && cliente.nichoId ? await noticiaPorId(idDaNoticia, cliente.nichoId) : null;
  // E53 (parte 3): a notícia de um assunto da marca, no lugar da do setor (uma só ponto de partida por roteiro).
  const noticiaDoAssuntoLinha = !noticiaLinha && params.origem === "livre" && params.noticiaAssuntoId ? await noticiaDoAssuntoDaMarca(clienteId, params.noticiaAssuntoId) : null;
  const noticia = noticiaLinha ? noticiaDoSetorComoPontoDePartida(noticiaLinha) : noticiaDoAssuntoLinha ? noticiaDoAssuntoComoPontoDePartida(noticiaDoAssuntoLinha) : undefined;
  // E28 (parte 3): a pergunta do público que a pessoa prendeu, já resolvida com o tema (nunca achada de novo aqui): só em tema livre e uma origem só por roteiro (a notícia e o assunto em alta
  // têm a vez antes). Um grupo antigo, sem o campo, vale como sem pergunta.
  const perguntaPresa = params.origem === "livre" && !noticia && !doMomento ? (pergunta ?? null) : null;

  const { conteudo, geracaoId, referenciaVideoId, tipoAbertura, temaCurto } = await gerarConteudo({
    clienteId,
    cliente,
    tema,
    objetivo,
    ficha,
    formato,
    estilo,
    duracao,
    objetivoDoVideo: params.objetivoDoVideo,
    quemAparece: params.quemAparece,
    observacao: params.observacao,
    evidenciasPrevistas,
    momento,
    noticia,
    perguntaPresa: perguntaPresa ?? undefined,
    pesquisa: pesquisa ?? undefined,
    temaDoMomento: doMomento !== null,
    versoesDoMesmoTema,
    contextoDoGrupo: opcoes.contextoDoGrupo,
    aoComecarAResponder: opcoes.aoComecarAResponder,
    temaDaPessoa: params.origem === "livre",
  });

  return {
      data: params.data ?? hojeISO(),
      momentoDoDia: params.momentoDoDia ?? null,
      // V9a, item 1: com momento, o tema de verdade é o que o modelo devolveu (temaCurto), não o provisório.
      tema: momento ? (temaCurto ?? tema) : tema,
      origem: params.origem,
      momento: momento ?? null,
      objetivo,
      ficha,
      formato,
      estilo,
      duracaoDoVideo: duracao,
      // E40, item 2: da origem momento, o mesmo campo que já está dentro de `momento`.
      objetivoDoVideo: params.objetivoDoVideo ?? momento?.objetivoDoVideo,
      // V12c, item 3: só grava quando é diferente do padrão do cliente, para a troca por vídeo nunca sobrescrever o briefing.
      quemAparece: params.quemAparece ?? null,
      // E43: só quando a notícia foi de fato encontrada no setor do cliente (nunca um id solto).
      noticiaId: noticiaLinha?.id ?? null,
      // E53 (parte 3): a notícia do assunto de onde o roteiro nasceu, copiada (o "De onde veio" não some quando o assunto sai).
      noticiaDoAssunto: noticiaDoAssuntoLinha ? noticiaDeOrigemGuardada(noticiaDoAssuntoLinha) : null,
      // E28 (parte 3): a pergunta do público de onde o roteiro nasceu, copiada (a leitura de amanhã pode não ter mais a mesma).
      perguntaDoPublico: perguntaPresa,
      pesquisaNaHora: pesquisa,
      // E55 PR 2: o assunto em alta de onde o tema nasceu, para o resto do produto saber (selo, "já passou", Histórico, recusa de mudar de dia, reescrita).
      temaDoMomento: doMomento,
      conteudo,
      referenciaVideoId,
      geracaoId,
      status: "gerado",
      tipoAbertura,
  };
}

/**
 * Reprovar e reescrever (E27, parte 1; antes "outro ângulo", etapa 11,
 * decisão 4): gera primeiro a versão seguinte da mesma série, com o mesmo
 * objetivo, com a instrução explícita de resolver o motivo sem repetir o
 * gancho nem a estrutura da versão reprovada; só depois que ela existe,
 * marca a versão atual como reprovada, com o motivo estruturado (um ou
 * mais, obrigatório) e o texto livre opcional.
 *
 * Item 1 do acabamento da E27 (revisão do PR #41): antes a marcação vinha
 * primeiro. Se `gerarConteudo` falhasse (erro de IA ou de rede), a v1
 * ficava marcada como reprovada, sem nenhuma v2 no lugar, e o cliente
 * perdia o próprio roteiro. Gerando primeiro, um erro não escreve nada: a
 * v1 continua exatamente como estava.
 */
export async function reprovarERescrever(
  roteiroId: number,
  clienteId: number,
  motivosIds: IdMotivoReprovacao[],
  motivoTexto?: string,
): Promise<RoteiroLinha> {
  if (motivosIds.length === 0) {
    throw new ErroRoteiro("selecione pelo menos um motivo para reprovar o roteiro.");
  }

  const [atual] = await db().select().from(roteiros).where(doRoteiroDaMarca(roteiroId, clienteId));
  if (!atual) throw new ErroRoteiro("roteiro nao encontrado.");

  const cliente = await clientePorId(atual.clienteId);
  if (!cliente) throw new ErroRoteiro("cliente nao encontrado.");

  const raizId = atual.versaoDe ?? atual.id;
  const serie = await buscarSerie(raizId, clienteId);
  const proximaVersao = Math.max(...serie.map((r) => r.versao)) + 1;

  // V9a, item 1: um roteiro de momento reescrito continua sem busca de evidência, com o mesmo bloco na entrada.
  const momento = atual.momento ?? undefined;
  // E43: idem, a reescrita mantém a notícia de origem da versão anterior.
  const noticiaLinha =
    atual.noticiaId && cliente.nichoId ? await noticiaPorId(atual.noticiaId, cliente.nichoId) : null;
  // E53 (parte 3): idem para a notícia de um assunto; o resumo nosso vem da linha se ela ainda existe (a cópia só guarda o título).
  const resumoDaNoticiaDoAssunto = atual.noticiaDoAssunto ? ((await noticiaDoAssuntoDaMarca(atual.clienteId, atual.noticiaDoAssunto.id))?.resumoNosso ?? null) : null;
  const noticia = noticiaLinha
    ? noticiaDoSetorComoPontoDePartida(noticiaLinha)
    : atual.noticiaDoAssunto
      ? noticiaDoAssuntoComoPontoDePartida({
          titulo: atual.noticiaDoAssunto.titulo,
          resumoNosso: resumoDaNoticiaDoAssunto,
          veiculo: atual.noticiaDoAssunto.veiculo,
          publicadoEm: atual.noticiaDoAssunto.publicadoEm ? new Date(atual.noticiaDoAssunto.publicadoEm) : null,
        })
      : undefined;

  const { conteudo, geracaoId, referenciaVideoId, tipoAbertura, temaCurto } = await gerarConteudo({
    clienteId: atual.clienteId,
    cliente,
    tema: atual.tema,
    // O tema é da pessoa só quando o roteiro nasceu do Tema livre (decide as fontes da marca e o aviso das proibições, como na primeira geração).
    temaDaPessoa: atual.origem === "livre",
    objetivo: atual.objetivo,
    // E49 PR 1: a reescrita mantém a ficha da versão anterior.
    ficha: atual.ficha,
    // V9c, item 1: a reescrita mantem o formato da versao anterior, nunca troca sozinha.
    formato: atual.formato,
    // M4, item 2: idem para o estilo ("mantém o estilo do roteiro de origem").
    estilo: atual.estilo,
    // E52 (PR 3): idem, a reescrita de um vídeo longo continua longa, com a duração medida de novo.
    duracao: atual.duracaoDoVideo,
    // E40, item 2: idem, a reescrita mantém o recado do vídeo da versão anterior.
    objetivoDoVideo: atual.objetivoDoVideo ?? undefined,
    // V12c, item 3: idem, a reescrita mantém quem aparece da versão anterior.
    quemAparece: atual.quemAparece ?? undefined,
    evidenciasPrevistas: atual.conteudo.evidencias,
    anguloParaEvitar: {
      gancho: atual.conteudo.gancho,
      corpo: atual.conteudo.corpo,
      motivosIds,
      motivoTexto,
      duracaoAnteriorS: atual.conteudo.duracaoS,
    },
    momento,
    noticia,
    // E28 (parte 3): a reescrita mantém a pergunta do público de origem, a cópia guardada (as vozes de hoje podem não ter mais a mesma).
    perguntaPresa: atual.perguntaDoPublico ?? undefined,
    // E54 (parte 2): a reescrita usa a cópia dos dados que a pessoa aprovou, não relê a pesquisa.
    pesquisa: atual.pesquisaNaHora ?? undefined,
    // E55 PR 2 (a decisão 272 do PR 1): a reescrita de um roteiro do momento continua sendo do momento, com o mesmo pedido de ser curto e fácil de gravar hoje.
    temaDoMomento: atual.temaDoMomento !== null,
  });

  const [novaVersao] = await db()
    .insert(roteiros)
    .values({
      clienteId: atual.clienteId,
      // E39a: a reescrita é uma nova versão do MESMO item marcado, continua no dia e no momento de origem.
      data: atual.data,
      momentoDoDia: atual.momentoDoDia,
      tema: momento ? (temaCurto ?? atual.tema) : atual.tema,
      origem: atual.origem,
      momento: momento ?? null,
      objetivo: atual.objetivo,
      ficha: atual.ficha,
      formato: atual.formato,
      estilo: atual.estilo,
      duracaoDoVideo: atual.duracaoDoVideo,
      objetivoDoVideo: atual.objetivoDoVideo,
      quemAparece: atual.quemAparece,
      // E43: idem, a reescrita mantém a notícia de origem.
      noticiaId: atual.noticiaId,
      noticiaDoAssunto: atual.noticiaDoAssunto,
      // E28 (parte 3): idem, a reescrita mantém a pergunta do público de origem.
      perguntaDoPublico: atual.perguntaDoPublico,
      pesquisaNaHora: atual.pesquisaNaHora,
      // E55 PR 2: idem, a reescrita mantém o assunto em alta de origem.
      temaDoMomento: atual.temaDoMomento,
      conteudo,
      referenciaVideoId,
      versao: proximaVersao,
      versaoDe: raizId,
      geracaoId,
      status: "gerado",
      tipoAbertura,
    })
    .returning();

  if (atual.geracaoId) {
    await db()
      .update(geracoesIA)
      .set({ avaliacao: "reprovado", motivosAvaliacao: motivosIds, motivoAvaliacao: motivoTexto })
      .where(eq(geracoesIA.id, atual.geracaoId));
  }
  await db().update(roteiros).set({ reprovadoEm: new Date() }).where(doRoteiroDaMarca(roteiroId, clienteId));

  /**
   * A memória do cliente (E27, parte 2, item 2): por evento, não bloqueia a
   * tela (`boss().send`, não `await` da execução do job). O cliente vê a
   * nova versão do roteiro na hora; a regra aprendida aparece no Briefing
   * pouco depois, quando o worker processar a fila.
   *
   * A fila nunca derruba a reescrita (segunda rodada do PR #42, item 6): a
   * memória é o bônus, a reescrita é o que o cliente está esperando na
   * tela. Se o pg-boss estiver fora do ar, o erro fica só no log; o cliente
   * simplesmente não ganha uma regra aprendida nesta rodada.
   *
   * `singletonKey` por cliente com janela de 60s (item 5 do acabamento da
   * E27, observação do PR #42, "duas reprovações seguidas, uma rodada só"):
   * a segunda reprovação do mesmo cliente a poucos segundos da primeira nao
   * enfileira um segundo job, o pg-boss descarta o envio duplicado (send
   * resolve para null, sem lançar).
   */
  try {
    await garantirBossPronto();
    await boss().send(
      FILAS.aprenderCliente,
      { clienteId: atual.clienteId },
      { singletonKey: String(atual.clienteId), singletonSeconds: 60 },
    );
  } catch (erro) {
    logger.error(
      { err: erro, clienteId: atual.clienteId, roteiroId },
      "nao foi possivel enfileirar aprender-cliente",
    );
  }

  return novaVersao;
}

/**
 * E40, item 1: os campos de texto que a pessoa pode editar na tela, sem chamar IA. `cartoes`
 * chega como a lista inteira, na mesma ordem de `corpo.cartoes` (Story ou sem fala); um cartão
 * que a pessoa não tocou chega igual ao que já estava, a tela sempre manda a lista inteira.
 */
export type CamposEditaveisRoteiro = {
  gancho?: string;
  corpo?: string;
  fechamento?: string;
  chamadaFinal?: string;
  cartoes?: { oQueFalar: string; oQueMostrar: string; textoNaTela: string }[];
  legenda?: string;
  /**
   * E52 (PR 4b): no roteiro longo, a edição de UM capítulo por vez: o que segura até o próximo e os pontos do que falar. O texto corrido (`corpo`, `fechamento`, `cenas`) é refeito aqui, a partir
   * dos capítulos; a tela nunca o monta. Em roteiro que não é longo, ou com índice fora da lista, é erro (nada é gravado calado).
   */
  capitulo?: { indice: number; ganchoParaOProximo?: string; pontos?: string[] };
};

/** E37a, item 0 (resto da revisão do PR #82): teto por campo da edição manual, sem exceção. */
const LIMITE_CARACTERES_EDICAO = 2000;

function campoEditadoOuAtual(novo: string | undefined, atual: string): string {
  if (novo === undefined) return atual;
  const aparado = novo.trim();
  if (aparado.length > LIMITE_CARACTERES_EDICAO) {
    throw new ErroRoteiro(textosRoteiro.editando.textoMuitoLongo(LIMITE_CARACTERES_EDICAO));
  }
  return aparado;
}

/** O teto de pontos que a pessoa pode deixar num capítulo: o do produto (o modelo escreve 2 a 4), com folga para quem acrescenta um. */
const PONTOS_MAXIMOS_NA_EDICAO = 8;

/**
 * E52 (PR 4b): aplica a edição de um capítulo e refaz o texto corrido. Só muda o que a pessoa mandou (o gancho e os pontos) do capítulo pedido; os outros ficam como estão. O último capítulo não
 * tem gancho (é a chamada), então o que chegar para ele nesse campo é ignorado.
 */
function editarUmCapitulo(
  conteudo: ConteudoRoteiro,
  edicao: NonNullable<CamposEditaveisRoteiro["capitulo"]>,
): { capitulos: CapituloDoRoteiro[]; corpo: string; fechamento: string; cenas: { momento: string; oQueFazer: string }[] } {
  // Uma Server Action não confere tipo em tempo de execução: o que chega forjado (pontos que não é lista de texto, gancho nulo ou número) é recusado com a frase, nunca vira um erro 500.
  const tiposOk = (edicao.pontos === undefined || (Array.isArray(edicao.pontos) && edicao.pontos.every((p) => typeof p === "string"))) && (edicao.ganchoParaOProximo === undefined || typeof edicao.ganchoParaOProximo === "string");
  if (!tiposOk) throw new ErroRoteiro(textosRoteiro.editando.capituloInexistente);
  const atuais = conteudo.capitulos;
  if (!atuais || atuais.length === 0) throw new ErroRoteiro(textosRoteiro.editando.capituloInexistente);
  if (!Number.isInteger(edicao.indice) || edicao.indice < 0 || edicao.indice >= atuais.length) throw new ErroRoteiro(textosRoteiro.editando.capituloInexistente);
  if (edicao.pontos && (edicao.pontos.length > PONTOS_MAXIMOS_NA_EDICAO || edicao.pontos.length === 0)) throw new ErroRoteiro(textosRoteiro.editando.pontosDoCapitulo(PONTOS_MAXIMOS_NA_EDICAO));
  const ehOUltimo = edicao.indice === atuais.length - 1;
  const capitulos = atuais.map((c, i) => {
    if (i !== edicao.indice) return c;
    const pontos = edicao.pontos ? edicao.pontos.map((p) => campoEditadoOuAtual(p, "")).filter((p) => p !== "") : c.pontos;
    if (pontos.length === 0) throw new ErroRoteiro(textosRoteiro.editando.pontosDoCapitulo(PONTOS_MAXIMOS_NA_EDICAO));
    const gancho = ehOUltimo ? null : edicao.ganchoParaOProximo === undefined ? c.ganchoParaOProximo : campoEditadoOuAtual(edicao.ganchoParaOProximo, c.ganchoParaOProximo ?? "") || null;
    return { ...c, pontos, ganchoParaOProximo: gancho };
  });
  return { capitulos, ...camposCorridosDosCapitulos(capitulos) };
}

/**
 * E40, item 1: salva a edição manual da pessoa, sem chamar IA. Na primeira edição deste
 * roteiro, `conteudoOriginal` guarda a versão que a IA escreveu (edições seguintes não
 * sobrescrevem: o original é sempre o que a IA de fato gerou). Enfileira `aprender-cliente`
 * (E27, parte 2) com o mesmo padrão de `reprovarERescrever`, para a diferença entre o texto
 * original e o editado virar mais um sinal de aprendizado.
 *
 * E37a, item 0 (resto da revisão do PR #82): sem teto, um texto enorme ia para o banco e depois
 * para o prompt do `aprender-cliente` (custo de IA). Cada campo de texto (`gancho`, `corpo`,
 * `fechamento`, `chamadaFinal`, `legenda`, e os três campos de cada cartão) passa por
 * `campoEditadoOuAtual`: `trim`, teto de 2.000 caracteres, erro nomeado acima do teto. A lista
 * de cartões editada nunca fica maior que a original: índice além do que já existia é um erro,
 * não uma inserção silenciosa (o `.map` abaixo já não cresceria o array sozinho, mas uma lista
 * maior enviada pela tela precisa avisar, não ser ignorada calada).
 */
export async function editarRoteiro(
  roteiroId: number,
  clienteId: number,
  campos: CamposEditaveisRoteiro,
): Promise<RoteiroLinha> {
  const [atual] = await db().select().from(roteiros).where(doRoteiroDaMarca(roteiroId, clienteId));
  if (!atual) throw new ErroRoteiro("roteiro nao encontrado.");

  const conteudoAtual = atual.conteudo;

  if (campos.cartoes && campos.cartoes.length > (conteudoAtual.cartoes?.length ?? 0)) {
    throw new ErroRoteiro(textosRoteiro.editando.listaMaiorQueOriginal);
  }

  const capitulosEditados = campos.capitulo ? editarUmCapitulo(conteudoAtual, campos.capitulo) : null;

  const novoConteudo: ConteudoRoteiro = {
    ...conteudoAtual,
    ...(capitulosEditados ?? {}),
    gancho: campoEditadoOuAtual(campos.gancho, conteudoAtual.gancho),
    // No roteiro longo o texto corrido é sempre o dos capítulos (refeito acima); o `corpo` e o `fechamento` que chegam de fora não valem.
    corpo: conteudoAtual.capitulos ? (capitulosEditados?.corpo ?? conteudoAtual.corpo) : campoEditadoOuAtual(campos.corpo, conteudoAtual.corpo),
    fechamento: conteudoAtual.capitulos ? (capitulosEditados?.fechamento ?? conteudoAtual.fechamento) : campoEditadoOuAtual(campos.fechamento, conteudoAtual.fechamento),
    chamadaFinal: campoEditadoOuAtual(campos.chamadaFinal, conteudoAtual.chamadaFinal),
    // A figurinha nao se edita (e escolha da IA, nao um campo de texto); so os tres campos de
    // texto do cartao trocam, por indice, a mesma ordem que a tela recebeu.
    cartoes:
      campos.cartoes && conteudoAtual.cartoes
        ? conteudoAtual.cartoes.map((cartao, indice) => ({
            ...cartao,
            oQueFalar: campoEditadoOuAtual(campos.cartoes![indice]?.oQueFalar, cartao.oQueFalar),
            oQueMostrar: campoEditadoOuAtual(campos.cartoes![indice]?.oQueMostrar, cartao.oQueMostrar),
            textoNaTela: campoEditadoOuAtual(campos.cartoes![indice]?.textoNaTela, cartao.textoNaTela),
          }))
        : conteudoAtual.cartoes,
    legenda: campos.legenda !== undefined ? campoEditadoOuAtual(campos.legenda, conteudoAtual.legenda ?? "") : conteudoAtual.legenda,
  };

  // E54 (parte 2): o primeiro gancho da entrega da pesquisa é o do próprio roteiro (o recomendado, com o qual o vídeo abre). Se a pessoa reescreveu o gancho, a lista não pode seguir
  // mostrando o antigo como "o recomendado": o primeiro passa a ser o dela e os outros ficam, sem repetir.
  const entregaDaPesquisa = conteudoAtual.entregaDaPesquisa;
  const ganchoNovo = novoConteudo.gancho.trim();
  if (entregaDaPesquisa && entregaDaPesquisa.ganchos.length > 0 && conteudoAtual.gancho.trim() !== "" && ganchoNovo !== "" && ganchoNovo !== conteudoAtual.gancho.trim()) {
    novoConteudo.entregaDaPesquisa = {
      ...entregaDaPesquisa,
      ganchos: [
        { texto: ganchoNovo.slice(0, 300), recomendado: true },
        ...entregaDaPesquisa.ganchos.slice(1).filter((g) => g.texto.trim() !== ganchoNovo).map((g) => ({ ...g, recomendado: false })),
      ],
    };
  }

  // E41 (2a): as marcas de fala valem para o texto de que saíram. Mudou algum dos quatro blocos falados, elas se apagam (refeitas na próxima vez que a pessoa ligar "Marcas de fala").
  // No longo o texto falado é o gancho do vídeo, a frase de cada capítulo e a chamada final (`blocosFaladosDoConteudo`); editar os pontos de um capítulo não mexe em fala.
  const falaMudou = temCapitulos(conteudoAtual) || temCapitulos(novoConteudo)
    ? JSON.stringify(blocosFaladosDoConteudo(novoConteudo)) !== JSON.stringify(blocosFaladosDoConteudo(conteudoAtual))
    : BLOCOS_FALADOS.some((bloco) => (novoConteudo[bloco] ?? "").trim() !== (conteudoAtual[bloco] ?? "").trim());

  const [roteiro] = await db()
    .update(roteiros)
    .set({
      conteudo: novoConteudo,
      conteudoOriginal: atual.conteudoOriginal ?? conteudoAtual,
      editadoPelaPessoa: true,
      editadoEm: new Date(),
      ...(falaMudou ? { marcasDeFala: null } : {}),
    })
    .where(doRoteiroDaMarca(roteiroId, clienteId))
    .returning();
  if (!roteiro) throw new ErroRoteiro("roteiro nao encontrado.");

  try {
    await garantirBossPronto();
    await boss().send(
      FILAS.aprenderCliente,
      { clienteId: atual.clienteId },
      { singletonKey: String(atual.clienteId), singletonSeconds: 60 },
    );
  } catch (erro) {
    logger.error(
      { err: erro, clienteId: atual.clienteId, roteiroId },
      "nao foi possivel enfileirar aprender-cliente",
    );
  }

  return roteiro;
}

export async function marcarGravado(roteiroId: number, clienteId: number): Promise<RoteiroLinha> {
  const [roteiro] = await db()
    .update(roteiros)
    .set({ status: "gravado", gravadoEm: new Date() })
    .where(doRoteiroDaMarca(roteiroId, clienteId))
    .returning();
  if (!roteiro) throw new ErroRoteiro("roteiro nao encontrado.");
  return roteiro;
}

/**
 * "Ainda não gravei": desfaz um "Já gravei" tocado sem querer (achado do uso real, 22/10/2026). Só volta
 * quem está `gravado`; um roteiro `postado` (ou ainda `gerado`) nunca é tocado, e a posse entra na própria
 * condição do UPDATE (marca da sessão), para o dado de outra marca nem existir para esta chamada.
 */
export async function desmarcarGravado(roteiroId: number, clienteId: number): Promise<RoteiroLinha> {
  const [roteiro] = await db()
    .update(roteiros)
    .set({ status: "gerado", gravadoEm: null })
    .where(and(eq(roteiros.id, roteiroId), eq(roteiros.clienteId, clienteId), eq(roteiros.status, "gravado")))
    .returning();
  if (!roteiro) throw new ErroRoteiro("roteiro nao esta gravado.");
  return roteiro;
}

/**
 * O domínio da URL diz a plataforma; o formato do caminho diz o id externo
 * (etapa 11, decisão 5). Sem reconhecer nenhum dos dois, grava só a URL e
 * deixa o resto nulo: a medição da curva por API oficial é da fase 3.
 */
function inferirPlataforma(url: string): {
  plataforma: Plataforma | null;
  idExterno: string | null;
} {
  let analisada: URL;
  try {
    analisada = new URL(url);
  } catch {
    return { plataforma: null, idExterno: null };
  }

  const host = analisada.hostname.replace(/^www\./, "");

  if (host === "youtu.be") {
    return { plataforma: "youtube", idExterno: analisada.pathname.slice(1) || null };
  }
  if (host.endsWith("youtube.com")) {
    return { plataforma: "youtube", idExterno: analisada.searchParams.get("v") };
  }
  if (host.endsWith("tiktok.com")) {
    const match = /\/video\/(\d+)/.exec(analisada.pathname);
    return { plataforma: "tiktok", idExterno: match?.[1] ?? null };
  }
  if (host.endsWith("instagram.com")) {
    const match = /\/(?:reel|p)\/([^/]+)/.exec(analisada.pathname);
    return { plataforma: "instagram", idExterno: match?.[1] ?? null };
  }
  return { plataforma: null, idExterno: null };
}

/**
 * Marca postado (etapa 11, decisão 5 do `PROXIMO.md`): cria a linha em
 * `videos_cliente` (a base do acompanhamento da curva, fase 3), com a
 * plataforma e o id externo inferidos da URL quando dá.
 */
export async function marcarPostado(roteiroId: number, clienteId: number, url: string): Promise<RoteiroLinha> {
  const [atual] = await db().select().from(roteiros).where(doRoteiroDaMarca(roteiroId, clienteId));
  if (!atual) throw new ErroRoteiro("roteiro nao encontrado.");

  const { plataforma, idExterno } = inferirPlataforma(url);

  await db().insert(videosCliente).values({
    clienteId: atual.clienteId,
    roteiroId: atual.id,
    plataforma,
    url,
    idExterno,
  });

  const [roteiro] = await db()
    .update(roteiros)
    .set({
      status: "postado",
      urlPostado: url,
      postadoEm: new Date(),
      gravadoEm: atual.gravadoEm ?? new Date(),
    })
    .where(doRoteiroDaMarca(roteiroId, clienteId))
    .returning();
  if (!roteiro) throw new ErroRoteiro("roteiro nao encontrado.");
  return roteiro;
}

/** "gostei" ou "não gostei" (etapa 11, decisão 4): gravado na geração deste roteiro. */
export async function avaliarRoteiro(
  roteiroId: number,
  clienteId: number,
  avaliacao: "gostei" | "nao_gostei",
): Promise<void> {
  const [atual] = await db()
    .select({ geracaoId: roteiros.geracaoId })
    .from(roteiros)
    .where(doRoteiroDaMarca(roteiroId, clienteId));
  if (!atual) throw new ErroRoteiro("roteiro nao encontrado.");
  if (!atual.geracaoId) return;

  await db().update(geracoesIA).set({ avaliacao }).where(eq(geracoesIA.id, atual.geracaoId));
}

export type VersaoRoteiro = {
  id: number;
  versao: number;
  criadoEm: Date;
  atual: boolean;
  /** Nula na versão em uso; marcada na versão que o cliente reprovou (E27, parte 1). */
  reprovadoEm: Date | null;
  /** Rótulos de tela, já traduzidos de `MOTIVOS_REPROVACAO`; nulo sem reprovação. */
  motivos: string[] | null;
  motivoTexto: string | null;
};

/**
 * As versões da mesma série, mais recente primeiro (etapa 11, tela
 * "Versões"). A versão reprovada (E27, parte 1) traz os motivos, buscados
 * na geração dela (`geracoesIA`), para o bloco de versões mostrar "você
 * reprovou por: X e Y".
 */
export async function versoesDoRoteiro(roteiroId: number, clienteId: number): Promise<VersaoRoteiro[]> {
  const [atual] = await db()
    .select({ id: roteiros.id, versaoDe: roteiros.versaoDe })
    .from(roteiros)
    .where(doRoteiroDaMarca(roteiroId, clienteId));
  if (!atual) throw new ErroRoteiro("roteiro nao encontrado.");

  const raizId = atual.versaoDe ?? atual.id;
  const serie = await buscarSerie(raizId, clienteId);
  const maisRecente = serie[0]?.id;

  const idsGeracaoReprovada = serie
    .filter((r) => r.reprovadoEm !== null && r.geracaoId !== null)
    .map((r) => r.geracaoId as number);
  const geracoes =
    idsGeracaoReprovada.length > 0
      ? await db()
          .select({
            id: geracoesIA.id,
            motivosAvaliacao: geracoesIA.motivosAvaliacao,
            motivoAvaliacao: geracoesIA.motivoAvaliacao,
          })
          .from(geracoesIA)
          .where(inArray(geracoesIA.id, idsGeracaoReprovada))
      : [];
  const geracaoPorId = new Map(geracoes.map((g) => [g.id, g]));

  return serie.map((r) => {
    const geracao = r.geracaoId !== null ? geracaoPorId.get(r.geracaoId) : undefined;
    return {
      id: r.id,
      versao: r.versao,
      criadoEm: r.criadoEm,
      atual: r.id === maisRecente,
      reprovadoEm: r.reprovadoEm,
      motivos: geracao?.motivosAvaliacao?.map(rotuloDoMotivo) ?? null,
      motivoTexto: geracao?.motivoAvaliacao ?? null,
    };
  });
}

/**
 * Só a ponta de cada série: nenhuma versão da mesma série (todas apontam `versaoDe` para a raiz, a v1) com número maior, e no empate de número (linha inserida sem `versao`) a de id maior.
 * Com três versões ou mais, "ninguém aponta para este id"
 * deixava a v2 na lista ao lado da v3 (achado da revisão do PR 2a da E55).
 */
const SEM_VERSAO_MAIS_NOVA = sql`not exists (
  select 1 from roteiros mais_novo
  where mais_novo.versao_de = coalesce(roteiros.versao_de, roteiros.id)
    and (mais_novo.versao > roteiros.versao or (mais_novo.versao = roteiros.versao and mais_novo.id > roteiros.id))
)`;

/**
 * O roteiro mais recente gerado hoje para o cliente (etapa 11, decisão 6:
 * o cartão de roteiro em `/hoje`, quando já existe). `null` sem nenhum
 * roteiro de hoje ainda.
 */
export async function roteiroDeHoje(clienteId: number): Promise<RoteiroLinha | null> {
  const linhas = await db()
    .select()
    .from(roteiros)
    .where(eq(roteiros.clienteId, clienteId))
    .orderBy(desc(roteiros.criadoEm))
    .limit(1);

  const [roteiro] = linhas;
  return roteiro && roteiro.data === hojeISO() ? roteiro : null;
}

/**
 * Todos os roteiros de hoje do cliente, mais recente primeiro, só a ponta de
 * cada série (V9b-0, plano `sem_limite`: o Hoje mostra um cartão por
 * roteiro do dia, não só o mais recente). Mesmo filtro de "ponta de série"
 * de `roteirosDoCliente`.
 */
export async function roteirosDeHoje(clienteId: number): Promise<RoteiroLinha[]> {
  return db()
    .select()
    .from(roteiros)
    .where(
      and(eq(roteiros.clienteId, clienteId), eq(roteiros.data, hojeISO()), SEM_VERSAO_MAIS_NOVA),
    )
    .orderBy(desc(roteiros.criadoEm));
}

/** A data no formato "YYYY-MM-DD" somada de `dias` (positivo ou negativo), sem depender do fuso do servidor. */
export function somarDiasISO(dataISO: string, dias: number): string {
  const [ano, mes, dia] = dataISO.split("-").map(Number);
  return new Date(Date.UTC(ano, mes - 1, dia + dias, 12)).toISOString().slice(0, 10);
}

/** E39a, dúvida 4 do desenho: a semana do calendário, segunda a domingo (hoje só a grade do mês; a faixa e a visão Semana são a janela a partir de hoje, `inicioDaJanelaISO`). */
function segundaDaSemanaISO(dataISO: string): string {
  const [ano, mes, dia] = dataISO.split("-").map(Number);
  const diaDaSemana = new Date(Date.UTC(ano, mes - 1, dia, 12)).getUTCDay(); // 0 domingo .. 6 sabado
  const voltarAteSegunda = diaDaSemana === 0 ? 6 : diaDaSemana - 1;
  return somarDiasISO(dataISO, -voltarAteSegunda);
}

/**
 * A3, item 1 (pedido do Gustavo no iPhone, 03/10/2026): a janela de sete dias começa HOJE, nunca na segunda. As janelas são blocos de sete dias contados a
 * partir de hoje (hoje a hoje+6, a anterior é hoje-7 a hoje-1, a seguinte hoje+7 a hoje+13), então tocar num dia da faixa não desloca a janela e as setas
 * (sete dias) caem sempre no bloco vizinho. Devolve o primeiro dia do bloco que contém `dia`.
 */
export function inicioDaJanelaISO(dia: string, hoje: string): string {
  const [a1, m1, d1] = dia.split("-").map(Number);
  const [a2, m2, d2] = hoje.split("-").map(Number);
  const diferenca = Math.round((Date.UTC(a1, m1 - 1, d1, 12) - Date.UTC(a2, m2 - 1, d2, 12)) / 86_400_000);
  return somarDiasISO(hoje, Math.floor(diferenca / 7) * 7);
}

const DIAS_DA_SEMANA_CURTO = ["seg", "ter", "qua", "qui", "sex", "sáb", "dom"];

/** O nome curto do dia da semana de uma data ("sex"), para a janela que não começa na segunda. */
function diaCurtoDe(dataISO: string): string {
  const [ano, mes, dia] = dataISO.split("-").map(Number);
  const indiceDomingoZero = new Date(Date.UTC(ano, mes - 1, dia, 12)).getUTCDay();
  return DIAS_DA_SEMANA_CURTO[(indiceDomingoZero + 6) % 7];
}

export type MarcaDiaAgenda = { qtdReels: number; qtdStories: number };
export type DiaDaSemanaAgenda = {
  data: string;
  diaDoMes: number;
  diaDaSemanaCurto: string;
  hoje: boolean;
  /** A3: o dia já passou (a janela anterior, que a seta para trás mostra). */
  passado: boolean;
  marca: MarcaDiaAgenda;
};

/**
 * E39a, item 3 (A3, item 1: agora a janela de sete dias a partir de hoje, a que contém `dataReferencia`), com uma marca por dia
 * (um ponto por Reels, um anel por Story, com a contagem de cada um quando há mais de um; revisão
 * do Fable no PR #90: o plano é "quantos roteiros quiser por dia" para toda marca, então o Reels
 * também pode ter mais de um, como o Story já tinha). Só conta a ponta de cada série (reescrever
 * um roteiro não soma uma marca a mais no mesmo dia). E39b, item (b): um atrasado arquivado sai
 * da marca do dia dele, "sai da agenda" vale aqui também, não só na lista de atrasados.
 */
export async function semanaDaAgenda(clienteId: number, dataReferencia: string): Promise<DiaDaSemanaAgenda[]> {
  const hoje = hojeISO();
  const inicio = inicioDaJanelaISO(dataReferencia, hoje);
  const fim = somarDiasISO(inicio, 6);

  const linhas = await db()
    .select({ data: roteiros.data, formato: roteiros.formato })
    .from(roteiros)
    .where(
      and(
        eq(roteiros.clienteId, clienteId),
        gte(roteiros.data, inicio),
        lte(roteiros.data, fim),
        isNull(roteiros.arquivadoEm),
        SEM_VERSAO_MAIS_NOVA,
      ),
    );

  const porDia = new Map<string, MarcaDiaAgenda>();
  for (const linha of linhas) {
    const atual = porDia.get(linha.data) ?? { qtdReels: 0, qtdStories: 0 };
    if (linha.formato === "reels") atual.qtdReels += 1;
    else atual.qtdStories += 1;
    porDia.set(linha.data, atual);
  }

  return Array.from({ length: 7 }, (_, indice) => {
    const data = somarDiasISO(inicio, indice);
    return {
      data,
      diaDoMes: Number(data.split("-")[2]),
      diaDaSemanaCurto: diaCurtoDe(data),
      hoje: data === hoje,
      passado: data < hoje,
      marca: porDia.get(data) ?? { qtdReels: 0, qtdStories: 0 },
    };
  });
}

/**
 * E39a: o próximo dia com algo marcado, depois de hoje (para o aviso "nada para hoje, o próximo
 * marcado é X" no dia vazio da Agenda). `null` sem nada planejado à frente.
 */
export async function proximoDiaMarcado(clienteId: number, apartirDe: string): Promise<{ data: string; formato: FormatoRoteiro } | null> {
  const [linha] = await db()
    .select({ data: roteiros.data, formato: roteiros.formato })
    .from(roteiros)
    .where(and(eq(roteiros.clienteId, clienteId), gte(roteiros.data, apartirDe), SEM_VERSAO_MAIS_NOVA))
    .orderBy(roteiros.data)
    .limit(1);
  return linha ?? null;
}

/**
 * E55 PR 2: o roteiro que a marca já criou hoje a partir de um assunto em alta (a ponta da série, a versão mais nova), ou nulo. Inclui o arquivado, para o cartão "Em alta hoje" saber que a pessoa
 * já decidiu ("Arquivar" é a saída do assunto do momento: o cartão não volta a oferecer o mesmo assunto no mesmo dia).
 */
export async function roteiroDoMomentoDeHoje(
  clienteId: number,
  hoje: string,
  chave: string,
): Promise<{ id: number; status: "gerado" | "gravado" | "postado"; arquivado: boolean } | null> {
  const [linha] = await db()
    .select({ id: roteiros.id, status: roteiros.status, arquivadoEm: roteiros.arquivadoEm })
    .from(roteiros)
    .where(and(eq(roteiros.clienteId, clienteId), eq(roteiros.data, hoje), sql`${roteiros.temaDoMomento}->>'chave' = ${chave}`, SEM_VERSAO_MAIS_NOVA))
    .orderBy(desc(roteiros.criadoEm))
    .limit(1);
  return linha ? { id: linha.id, status: linha.status, arquivado: linha.arquivadoEm !== null } : null;
}

export type ItemAgendaDoDia = {
  id: number;
  tema: string;
  titulo: string;
  status: "gerado" | "gravado" | "postado";
  momentoDoDia: MomentoDoDia | null;
  objetivo: Objetivo;
  /** E49 PR 1: a ficha do roteiro (nula no Story e nos de antes das fichas). */
  ficha: Ficha | null;
  /** E49 PR 1: o formato, para o rótulo dizer "Com quem já segue" no Story (que grava o objetivo mas não tem ficha). */
  formato: FormatoRoteiro;
  duracaoS: number;
  /** E52 (PR 4b): "longo" é o vídeo do YouTube por capítulos; o cartão do Hoje diz o selo no lugar dos segundos. */
  duracaoDoVideo: DuracaoDoVideo;
  criadoEm: Date;
  /** E39b, item (a): nulo até a pessoa tocar em "Conferir" (só preenchido no destaque do Reels). */
  aindaValeResultado: AindaValeResultado | null;
  /** E55 PR 2: nasceu do tema do momento (um assunto em alta hoje). Esse item não muda de dia: o menu não oferece "Não vou gravar hoje" e o arrasto não começa. */
  doMomento: boolean;
};
export type AgendaDoDia = { reels: ItemAgendaDoDia[]; stories: ItemAgendaDoDia[] };

const ORDEM_MOMENTO_DO_DIA: Record<MomentoDoDia, number> = { manha: 0, meio_dia: 1, fim_tarde: 2, noite: 3 };
const ORDEM_STATUS_AGENDA: Record<ItemAgendaDoDia["status"], number> = { gerado: 0, gravado: 1, postado: 2 };

function linhaParaItemAgenda(linha: RoteiroLinha): ItemAgendaDoDia {
  return {
    id: linha.id,
    tema: linha.tema,
    titulo: corpoDoRoteiro(linha).titulo,
    status: linha.status,
    momentoDoDia: linha.momentoDoDia,
    objetivo: linha.objetivo,
    ficha: linha.ficha,
    formato: linha.formato,
    duracaoS: corpoDoRoteiro(linha).duracaoS,
    duracaoDoVideo: linha.duracaoDoVideo,
    criadoEm: linha.criadoEm,
    aindaValeResultado: aindaValeDeHoje(linha),
    doMomento: linha.temaDoMomento !== null,
  };
}

/**
 * E39a, item 3: o que está marcado para um dia (o Reels e os Stories, na ordem da parte do dia).
 * Revisão do Fable no PR #90: o plano é "quantos roteiros quiser por dia" para toda marca, então
 * `reels` é uma lista, como `stories` já era; o primeiro (a gravar antes de gravado antes de
 * postado, e dentro do mesmo estado o mais antigo primeiro) é o destaque da tela, os demais
 * entram embaixo dele, nas mesmas linhas que os Stories usam. E39b, item (b): um atrasado
 * arquivado não aparece mais aqui, nem no dia que era dele (só continua no Histórico).
 */
export async function agendaDoDia(clienteId: number, data: string): Promise<AgendaDoDia> {
  const linhas = await db()
    .select()
    .from(roteiros)
    .where(
      and(eq(roteiros.clienteId, clienteId), eq(roteiros.data, data), isNull(roteiros.arquivadoEm), SEM_VERSAO_MAIS_NOVA),
    )
    .orderBy(desc(roteiros.criadoEm));

  const reelsOrdenados = linhas
    .filter((linha) => linha.formato === "reels")
    .sort((a, b) => ORDEM_STATUS_AGENDA[a.status] - ORDEM_STATUS_AGENDA[b.status] || a.criadoEm.getTime() - b.criadoEm.getTime());
  const storiesOrdenados = linhas
    .filter((linha) => linha.formato === "story")
    .sort((a, b) => {
      const ordemA = a.momentoDoDia ? ORDEM_MOMENTO_DO_DIA[a.momentoDoDia] : 99;
      const ordemB = b.momentoDoDia ? ORDEM_MOMENTO_DO_DIA[b.momentoDoDia] : 99;
      return ordemA - ordemB;
    });

  return {
    reels: reelsOrdenados.map(linhaParaItemAgenda),
    stories: storiesOrdenados.map(linhaParaItemAgenda),
  };
}

export type ItemAtrasado = ItemAgendaDoDia & { data: string };

/**
 * E39b, item (b): o que estava marcado para um dia que já passou e continua "a gravar" (nunca
 * gravado nem arquivado). Mais antigo primeiro, para o cartão mostrar o mais urgente no alto.
 */
export async function atrasados(clienteId: number, hoje: string): Promise<ItemAtrasado[]> {
  const linhas = await db()
    .select()
    .from(roteiros)
    .where(
      and(
        eq(roteiros.clienteId, clienteId),
        eq(roteiros.status, "gerado"),
        lt(roteiros.data, hoje),
        isNull(roteiros.arquivadoEm),
        SEM_VERSAO_MAIS_NOVA,
      ),
    )
    .orderBy(roteiros.data);
  return linhas.map((linha) => ({ ...linhaParaItemAgenda(linha), data: linha.data }));
}

/**
 * E39b, item (b): "Arquivar" num atrasado. O roteiro continua existindo (aparece no Histórico),
 * só sai da lista de atrasados e da agenda do dia que ele tinha.
 */
export async function arquivarRoteiro(roteiroId: number, clienteId: number): Promise<void> {
  const alterados = await db().update(roteiros).set({ arquivadoEm: new Date() }).where(doRoteiroDaMarca(roteiroId, clienteId)).returning({ id: roteiros.id });
  // Nada alterado: o roteiro não existe ou é de outra marca. Quem chama vê o mesmo "não achei" das demais funções.
  if (alterados.length === 0) throw new ErroRoteiro("roteiro nao encontrado.");
}

/**
 * E39c, parte 2a: o "desfazer" do toast de "Arquivar" no menu de três ações. Alguns segundos para
 * voltar atrás sem precisar procurar o roteiro no Histórico.
 */
export async function desarquivarRoteiro(roteiroId: number, clienteId: number): Promise<void> {
  const alterados = await db().update(roteiros).set({ arquivadoEm: null }).where(doRoteiroDaMarca(roteiroId, clienteId)).returning({ id: roteiros.id });
  if (alterados.length === 0) throw new ErroRoteiro("roteiro nao encontrado.");
}

/**
 * E39b, item (b): "Mudar o dia" e "Gravar hoje" num atrasado usam a mesma troca, só muda qual
 * data chega (a de hoje, no segundo caso). `validarData` já garante que não é no passado.
 */
export async function mudarDataRoteiro(roteiroId: number, clienteId: number, novaData: string): Promise<void> {
  const validada = validarData(novaData);
  if (!validada) throw new ErroRoteiro("data invalida.");
  // E55 PR 2: o roteiro do tema do momento é para hoje (o assunto está em alta hoje): a tela nem oferece trocar o dia, e o servidor recusa mesmo assim. Trazer para hoje continua valendo.
  const [linha] = await db().select({ temaDoMomento: roteiros.temaDoMomento }).from(roteiros).where(doRoteiroDaMarca(roteiroId, clienteId));
  if (!linha) throw new ErroRoteiro("roteiro nao encontrado.");
  if (linha.temaDoMomento && validada !== hojeISO()) throw new ErroRoteiro(textosHoje.emAlta.naoMudaDeDia);
  const alterados = await db().update(roteiros).set({ data: validada }).where(doRoteiroDaMarca(roteiroId, clienteId)).returning({ id: roteiros.id });
  if (alterados.length === 0) throw new ErroRoteiro("roteiro nao encontrado.");
}

/**
 * Revisão do Fable no PR #91: a resposta de "ainda vale?" só vale no dia em que foi conferida. O
 * que está subindo muda todo dia, e um roteiro remarcado para outro dia (ou conferido ontem e
 * ainda não gravado) tem de poder ser conferido de novo; sem isto a primeira resposta ficava
 * guardada para sempre.
 */
function aindaValeDeHoje(linha: {
  aindaValeChecadoEm: Date | null;
  aindaValeResultado: AindaValeResultado | null;
}): AindaValeResultado | null {
  if (!linha.aindaValeChecadoEm || !linha.aindaValeResultado) return null;
  return hojeISO(linha.aindaValeChecadoEm) === hojeISO() ? linha.aindaValeResultado : null;
}

/** Quantos candidatos de "o que está subindo hoje" entram na checagem de "ainda vale?" (E39b, item a). */
const LIMITE_CANDIDATOS_AINDA_VALE = 15;

/**
 * E39b, item (a): "ainda vale?", só para o Reels em destaque da Agenda, quando ele foi escrito
 * antes de hoje e continua "a gravar". Um toque, nunca automático; o resultado fica guardado em
 * `roteiros.aindaValeChecadoEm`/`aindaValeResultado`, então abrir a tela de novo no mesmo dia não
 * repete a chamada de IA, só mostra o que já foi respondido.
 */
export async function conferirAindaVale(roteiroId: number, clienteId: number): Promise<AindaValeResultado> {
  const [atual] = await db().select().from(roteiros).where(doRoteiroDaMarca(roteiroId, clienteId));
  if (!atual) throw new ErroRoteiro("roteiro nao encontrado.");
  const jaConferidoHoje = aindaValeDeHoje(atual);
  if (jaConferidoHoje) return jaConferidoHoje;

  const cliente = await clientePorId(atual.clienteId);
  const candidatos = cliente?.nichoId
    ? await subindoHojeComAnalise(cliente.nichoId, LIMITE_CANDIDATOS_AINDA_VALE)
    : [];
  const diasAtras = Math.max(1, Math.round((Date.now() - atual.criadoEm.getTime()) / DIA_MS));

  let resultado: AindaValeResultado = { vale: true };
  if (candidatos.length > 0) {
    const geracaoInicio = Date.now();
    const saida = await gerarEstruturado({
      clienteId: atual.clienteId,
      tarefa: "aindaValeRoteiro",
      nivel: aindaValeIA.nivel,
      effort: aindaValeIA.esforco,
      schema: aindaValeIA.schema,
      sistemaEstavel: aindaValeIA.montarSistemaEstavel(),
      entrada: aindaValeIA.montarEntrada({
        tema: atual.tema,
        diasAtras,
        candidatos: candidatos.map((c) => ({ id: c.id, assunto: c.assunto, velocidadeRelativa: c.velocidadeRelativa })),
      }),
    });

    await registrarGeracao({
      tarefa: "aindaValeRoteiro",
      versaoPrompt: aindaValeIA.versao,
      modelo: saida.modelo,
      nivel: aindaValeIA.nivel,
      clienteId: atual.clienteId,
      entradas: { roteiroId, candidatosIds: candidatos.map((c) => c.id), diasAtras },
      saida: saida.dados,
      uso: {
        tokensEntrada: saida.tokensEntrada,
        tokensSaida: saida.tokensSaida,
        tokensCacheLeitura: saida.tokensCacheLeitura,
        tokensCacheEscrita: saida.tokensCacheEscrita,
      },
      duracaoMs: Date.now() - geracaoInicio,
    });

    // Nunca confia num id fora da lista oferecida (mesma defesa de `validarReferenciaDoModelo`).
    const candidatoEscolhido =
      !saida.dados.valeAinda && saida.dados.videoId !== null
        ? candidatos.find((c) => c.id === saida.dados.videoId)
        : undefined;
    resultado = candidatoEscolhido
      ? { vale: false, videoId: candidatoEscolhido.id, assunto: candidatoEscolhido.assunto }
      : { vale: true };
  }

  await db()
    .update(roteiros)
    .set({ aindaValeChecadoEm: new Date(), aindaValeResultado: resultado })
    .where(doRoteiroDaMarca(roteiroId, clienteId));

  return resultado;
}

export type DiaDoMes = {
  data: string;
  diaDoMes: number;
  foraDoMes: boolean;
  passado: boolean;
  hoje: boolean;
  atrasado: boolean;
  marca: MarcaDiaAgenda;
};

function ultimoDiaDoMesISO(anoMes: string): string {
  const [ano, mes] = anoMes.split("-").map(Number);
  return new Date(Date.UTC(ano, mes, 0, 12)).toISOString().slice(0, 10);
}

/**
 * E39b, item (e), o calendário: o mês inteiro de `anoMes` ("AAAA-MM"), em semanas completas (os
 * dias do mês vizinho que completam a primeira e a última semana entram marcados como
 * `foraDoMes`, para a grade de 7 colunas nunca ficar com buraco). `atrasado` é por dia, não por
 * item: um dia com qualquer roteiro "a gravar" de data passada (sem arquivar) entra marcado.
 *
 * E39c, parte 1: "Contar a minha agenda" pode marcar um dia só com um item do plano ainda
 * "sugerido", sem roteiro nenhum; a marca do dia conta os dois juntos (sem inventar um terceiro
 * símbolo na grade, que é desenho, não código), por isso o dia pode mostrar uma marca mesmo sem
 * nenhum roteiro na lista de baixo.
 */
export async function mesDaAgenda(clienteId: number, anoMes: string): Promise<DiaDoMes[]> {
  const hoje = hojeISO();
  const primeiroDiaDoMes = `${anoMes}-01`;
  const ultimoDiaDoMes = ultimoDiaDoMesISO(anoMes);
  const inicioGrade = segundaDaSemanaISO(primeiroDiaDoMes);
  const fimGrade = somarDiasISO(segundaDaSemanaISO(ultimoDiaDoMes), 6);

  const [linhas, linhasPlano] = await Promise.all([
    db()
      .select({
        data: roteiros.data,
        formato: roteiros.formato,
        status: roteiros.status,
      })
      .from(roteiros)
      .where(
        and(
          eq(roteiros.clienteId, clienteId),
          gte(roteiros.data, inicioGrade),
          lte(roteiros.data, fimGrade),
          isNull(roteiros.arquivadoEm),
          SEM_VERSAO_MAIS_NOVA,
        ),
      ),
    /**
     * E39c, parte 1: um item do plano ainda "sugerido" (sem roteiro próprio) também marca o dia na
     * grade, do mesmo jeito que um roteiro já escrito; "aceito" e "gravado" já têm `roteiroId` e já
     * contam pela consulta de cima, então contar os dois juntos duplicaria a marca.
     */
    db()
      .select({ dia: planoGravacoes.dia, formato: planoGravacoes.formato })
      .from(planoGravacoes)
      .where(
        and(
          eq(planoGravacoes.clienteId, clienteId),
          eq(planoGravacoes.estado, "sugerido"),
          gte(planoGravacoes.dia, inicioGrade),
          lte(planoGravacoes.dia, fimGrade),
        ),
      ),
  ]);

  const porDia = new Map<string, { marca: MarcaDiaAgenda; atrasado: boolean }>();
  for (const linha of linhas) {
    const atual = porDia.get(linha.data) ?? { marca: { qtdReels: 0, qtdStories: 0 }, atrasado: false };
    if (linha.formato === "reels") atual.marca.qtdReels += 1;
    else atual.marca.qtdStories += 1;
    if (linha.status === "gerado" && linha.data < hoje) atual.atrasado = true;
    porDia.set(linha.data, atual);
  }
  for (const linha of linhasPlano) {
    const atual = porDia.get(linha.dia) ?? { marca: { qtdReels: 0, qtdStories: 0 }, atrasado: false };
    if (linha.formato === "reels") atual.marca.qtdReels += 1;
    else atual.marca.qtdStories += 1;
    porDia.set(linha.dia, atual);
  }

  const dias: DiaDoMes[] = [];
  for (let data = inicioGrade; data <= fimGrade; data = somarDiasISO(data, 1)) {
    const info = porDia.get(data);
    dias.push({
      data,
      diaDoMes: Number(data.split("-")[2]),
      foraDoMes: data < primeiroDiaDoMes || data > ultimoDiaDoMes,
      passado: data < hoje,
      hoje: data === hoje,
      atrasado: info?.atrasado ?? false,
      marca: info?.marca ?? { qtdReels: 0, qtdStories: 0 },
    });
  }
  return dias;
}

export type ItemSemanaPlano = {
  id: number;
  /** Sem roteiro próprio ainda, só o que "Contar a minha agenda" gerou (`planoGravacoes`, estado "sugerido"). */
  sugerido: boolean;
  tipo: FormatoRoteiro;
  momentoDoDia: MomentoDoDia | null;
  /** Só um sugerido tem lugar (de onde veio na agenda); um roteiro já escrito é `null`. */
  lugar: string | null;
  titulo: string;
  status: "gerado" | "gravado" | "postado";
  objetivo: Objetivo;
  /** E49 PR 1: a ficha do roteiro já escrito; o item sugerido do plano só guarda o objetivo (`null`). */
  ficha: Ficha | null;
  /** E55 PR 2: o roteiro do tema do momento não arrasta para outro dia nem tem "Não vou gravar hoje". */
  doMomento: boolean;
};
export type DiaSemanaPlano = {
  data: string;
  diaDoMes: number;
  diaDaSemanaCurto: string;
  hoje: boolean;
  passado: boolean;
  itens: ItemSemanaPlano[];
};

/**
 * Passo 12 do Opus, a visão Semana do planejador (`/planejamento`, aba própria desde a decisão do
 * Gustavo de 01/10, 22:15; A3, item 1: a janela de sete dias a partir de hoje que contém `dataReferencia`), cada um com os
 * roteiros já escritos e os itens do plano ainda "sugerido" juntos, mesmo espírito de
 * `mesDaAgenda` (um sugerido também aparece, sem roteiro próprio ainda; virar roteiro continua
 * pelas portas de sempre). `titulo` de um sugerido vem de `situacao` (o compromisso da agenda que
 * gerou aquele item), o único texto que a pessoa já escreveu sobre ele.
 */
export async function semanaPlanoDaAgenda(clienteId: number, dataReferencia: string): Promise<DiaSemanaPlano[]> {
  const hoje = hojeISO();
  const segunda = inicioDaJanelaISO(dataReferencia, hoje);
  const domingo = somarDiasISO(segunda, 6);

  const [linhasRoteiro, linhasPlano] = await Promise.all([
    db()
      .select()
      .from(roteiros)
      .where(
        and(
          eq(roteiros.clienteId, clienteId),
          gte(roteiros.data, segunda),
          lte(roteiros.data, domingo),
          isNull(roteiros.arquivadoEm),
          SEM_VERSAO_MAIS_NOVA,
        ),
      ),
    db()
      .select()
      .from(planoGravacoes)
      .where(
        and(
          eq(planoGravacoes.clienteId, clienteId),
          eq(planoGravacoes.estado, "sugerido"),
          gte(planoGravacoes.dia, segunda),
          lte(planoGravacoes.dia, domingo),
        ),
      ),
  ]);

  const porDia = new Map<string, ItemSemanaPlano[]>();
  for (const linha of linhasRoteiro) {
    const atual = porDia.get(linha.data) ?? [];
    atual.push({
      id: linha.id,
      sugerido: false,
      tipo: linha.formato,
      momentoDoDia: linha.momentoDoDia,
      lugar: null,
      titulo: corpoDoRoteiro(linha).titulo,
      status: linha.status,
      objetivo: linha.objetivo,
      ficha: linha.formato === "story" ? null : linha.ficha,
      doMomento: linha.temaDoMomento !== null,
    });
    porDia.set(linha.data, atual);
  }
  for (const linha of linhasPlano) {
    const atual = porDia.get(linha.dia) ?? [];
    atual.push({
      id: linha.id,
      sugerido: true,
      tipo: linha.formato,
      momentoDoDia: null,
      lugar: linha.lugar,
      titulo: linha.situacao,
      status: "gerado",
      objetivo: linha.objetivo,
      ficha: null,
      doMomento: false,
    });
    porDia.set(linha.dia, atual);
  }

  return Array.from({ length: 7 }, (_, indice) => {
    const data = somarDiasISO(segunda, indice);
    return {
      data,
      diaDoMes: Number(data.split("-")[2]),
      diaDaSemanaCurto: diaCurtoDe(data),
      hoje: data === hoje,
      passado: data < hoje,
      itens: porDia.get(data) ?? [],
    };
  });
}

/**
 * R1, item 0c: a base da recuperação quando a tela de espera acha que a conexão caiu, mas o
 * servidor pode ter terminado de gerar mesmo assim (geração não depende da aba continuar
 * aberta, `momento-continua-sem-espera.test.ts`). Em vez de mostrar erro na hora, a tela confere
 * se já existe um roteiro desta marca criado depois do início da espera; se existe, é o que
 * acabou de ser gerado, e a tela abre ele em vez do erro.
 */
export async function roteiroMaisRecenteDesde(clienteId: number, desde: Date): Promise<{ id: number } | null> {
  const [roteiro] = await db()
    .select({ id: roteiros.id })
    .from(roteiros)
    .where(and(eq(roteiros.clienteId, clienteId), gte(roteiros.criadoEm, desde)))
    .orderBy(desc(roteiros.criadoEm))
    .limit(1);
  return roteiro ?? null;
}

/**
 * Um roteiro pelo id, só se pertencer ao cliente pedido (isolamento no
 * nível de rota, mesmo padrão do briefing): dado de um cliente nunca
 * aparece para outro.
 */
export async function roteiroPorId(
  roteiroId: number,
  clienteId: number,
): Promise<RoteiroLinha | null> {
  const [roteiro] = await db()
    .select()
    .from(roteiros)
    .where(and(eq(roteiros.id, roteiroId), eq(roteiros.clienteId, clienteId)));
  return roteiro ?? null;
}

export type RoteiroHistoricoLinha = {
  id: number;
  data: string;
  tema: string;
  status: "gerado" | "gravado" | "postado";
  gravadoEm: Date | null;
  postadoEm: Date | null;
  /** V9a, item 5: `HistoricoTela` mostra o rótulo "momento" só para esta origem. */
  origem: OrigemRoteiro["origem"];
  /** V9c, item 4: `HistoricoTela` mostra "· story" ao lado da data, como "· momento". */
  formato: FormatoRoteiro;
  /** E52 (PR 4b): "longo" mostra o selo "Vídeo longo, uns N min" ao lado da data. */
  duracaoDoVideo: DuracaoDoVideo;
  /** Os minutos do vídeo, para o selo (só do longo). */
  duracaoS: number | null;
  /** E55 PR 2b: o nome do assunto em alta de onde o roteiro nasceu (o selo "do momento: ..."); nulo nos outros. */
  assuntoDoMomento: string | null;
};

/**
 * A lista de `/historico` (etapa 12, decisão 3 do `PROXIMO.md`): mais
 * recente primeiro, só a versão atual de cada série ("outro ângulo" nunca
 * duplica linha no histórico).
 */
export async function roteirosDoCliente(
  clienteId: number,
  limite = 200,
): Promise<RoteiroHistoricoLinha[]> {
  return db()
    .select({
      id: roteiros.id,
      data: roteiros.data,
      tema: roteiros.tema,
      status: roteiros.status,
      gravadoEm: roteiros.gravadoEm,
      postadoEm: roteiros.postadoEm,
      origem: roteiros.origem,
      formato: roteiros.formato,
      duracaoDoVideo: roteiros.duracaoDoVideo,
      duracaoS: sql<number | null>`${roteiros.conteudo}->>'duracaoS'`.mapWith((v) => (v === null || v === undefined ? null : Number(v))),
      // E55 PR 2b: o selo "do momento: <assunto>" do Histórico (o nome do assunto fica gravado no roteiro mesmo depois que ele sai da lista).
      assuntoDoMomento: sql<string | null>`${roteiros.temaDoMomento}->>'assunto'`,
    })
    .from(roteiros)
    .where(and(eq(roteiros.clienteId, clienteId), SEM_VERSAO_MAIS_NOVA))
    .orderBy(desc(roteiros.data), desc(roteiros.criadoEm))
    .limit(limite);
}
