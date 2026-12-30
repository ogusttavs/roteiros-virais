/**
 * A implementação de EXEMPLO da aba Edição: vídeos de mentira, guardados na memória, para as telas rodarem inteiras antes de os PRs 3 a 7 do editor existirem. Quem ligar o editor de verdade troca a linha
 * de `index.ts` e roda de novo `prova-de-isolamento.ts` contra a implementação nova.
 *
 * O que ela faz de verdade: cada marca tem os seus vídeos (ninguém vê os de outra); um vídeo novo anda sozinho pelas etapas, pelo relógio (`TEMPOS_DO_EXEMPLO`), até ficar para ver; aprovar, pedir mudança,
 * cancelar e gravar a linha do tempo seguem as regras do contrato (estado certo, ajustes que acabam, revisão da linha, mês que acaba).
 * O que ela NÃO finge: não tem arquivo de vídeo, então não toca, não baixa e não publica no Instagram. Esses botões vêm apagados, com o motivo, e as recusas dizem que a parte ainda não foi ligada.
 */
import type { CodigoDaEdicao } from "@/textos/edicao";
import { fraseDeRecusa, textosEdicaoAba } from "@/textos/edicao-aba";

import {
  DISPONIVEL,
  LIMITES_DA_ABA,
  indisponivel,
  type AcoesDoVideo,
  type CodigoDeRecusa,
  type ContextoDoNovoVideo,
  type EstadoDoVideo,
  type EtapaDaEdicao,
  type IdDoVideo,
  type LinhaDoTempo,
  type LinhaDoTempoDoVideo,
  type MarcaId,
  type PedidoDeNovoVideo,
  type PedidoFeito,
  type Possibilidade,
  type Recusa,
  type Resultado,
  type ServicoDaAbaEdicao,
  type VideoCompleto,
  type VideoNaLista,
} from "./contrato";
import { duracaoDaLinha, planoDaLinha, validarLinha } from "./linha-do-tempo";

/** Quanto dura cada etapa, em segundos. Curto de propósito: quem olha o exemplo vê o vídeo chegar ao fim em meio minuto. */
export const TEMPOS_DO_EXEMPLO = {
  enviando: 3,
  ouvindo: 3,
  escolhendo: 3,
  naVez: 3,
  montandoPrevia: 8,
  refazendo: 8,
  montandoFinal: 12,
} as const;

const MS = 1000;
const MINUTO = 60 * MS;
const DIA = 24 * 60 * MINUTO;
const GUARDA_DO_BRUTO_MS = 48 * 60 * MINUTO;
const GUARDA_DO_EDITADO_MS = 7 * DIA;
/** Os números fixos do exemplo: o Instagram, a fila, o tamanho do vídeo pronto e a duração de um vídeo que o aparelho não conseguiu ler. */
const PADROES = { instagram: "clinicamodelo", fila: { aFrente: 2, minutos: 3 }, alvoDoVideoS: 38, duracaoSemLeituraS: 30 } as const;
/** O desenho do vídeo de exemplo: de qual vídeo vem cada trecho e quanto dura (soma 38 segundos). */
const TRECHOS_DO_DESENHO: { video: number; duracaoS: number }[] = [
  { video: 1, duracaoS: 6 },
  { video: 2, duracaoS: 4 },
  { video: 1, duracaoS: 9 },
  { video: 3, duracaoS: 5 },
  { video: 2, duracaoS: 7 },
  { video: 3, duracaoS: 3 },
  { video: 1, duracaoS: 4 },
];

/* ------------------------------------------------------------------------------------------------ o modelo guardado */

type Parado = { estado: EstadoDoVideo; etapa: EtapaDaEdicao | null; progresso: number | null };
type Movimento =
  | { tipo: "parado"; desde: number; parado: Parado }
  | { tipo: "preparando"; desde: number }
  | { tipo: "refazendo"; desde: number }
  | { tipo: "montando_final"; desde: number };

type Registro = {
  id: IdDoVideo;
  titulo: string;
  criadoEm: number;
  movimento: Movimento;
  /** Duração de cada vídeo que a pessoa mandou, em segundos. */
  enviados: number[];
  /** A duração que o vídeo pronto deve ter, para gerar a linha do tempo. */
  alvoS: number;
  ajustesUsados: number;
  pedido: { texto: string; manual: boolean } | null;
  linha: { linha: LinhaDoTempo; revisao: number } | null;
  falha: CodigoDaEdicao | null;
  postadoEm: number | null;
  guardadoAte: number | null;
  contaNoMes: boolean;
};

type Loja = { registros: Registro[]; proximo: number };

type Situacao = { estado: EstadoDoVideo; etapa: EtapaDaEdicao | null; progresso: number | null; fila: { aFrente: number; minutos: number } | null; desde: number };

/* ------------------------------------------------------------------------------------------------ as contas */

function porcento(decorridoS: number, totalS: number): number {
  return Math.max(0, Math.min(99, Math.floor((decorridoS / totalS) * 100)));
}

/** Em que ponto o vídeo está, só pela hora. Nada é guardado a cada passo: o relógio decide. */
function situacaoEm(m: Movimento, agora: number): Situacao {
  const T = TEMPOS_DO_EXEMPLO;
  if (m.tipo === "parado") return { ...m.parado, fila: null, desde: m.desde };
  const decorrido = Math.max(0, (agora - m.desde) / MS);

  if (m.tipo === "refazendo") {
    if (decorrido < T.refazendo) return { estado: "editando", etapa: "refazendo", progresso: null, fila: null, desde: m.desde };
    return { estado: "para_ver", etapa: null, progresso: null, fila: null, desde: m.desde + T.refazendo * MS };
  }
  if (m.tipo === "montando_final") {
    if (decorrido < T.montandoFinal) return { estado: "editando", etapa: "montando_final", progresso: porcento(decorrido, T.montandoFinal), fila: null, desde: m.desde };
    return { estado: "pronto", etapa: null, progresso: null, fila: null, desde: m.desde + T.montandoFinal * MS };
  }

  // preparando: enviando, ouvindo, escolhendo, esperando a vez, montando a prévia, e para ver.
  const fimDoEnvio = T.enviando;
  const fimDeOuvir = fimDoEnvio + T.ouvindo;
  const fimDeEscolher = fimDeOuvir + T.escolhendo;
  const fimDaVez = fimDeEscolher + T.naVez;
  const fimDaPrevia = fimDaVez + T.montandoPrevia;
  const desde = (segundos: number) => m.desde + segundos * MS;
  if (decorrido < fimDoEnvio) return { estado: "enviando", etapa: "enviando", progresso: porcento(decorrido, T.enviando), fila: null, desde: desde(0) };
  if (decorrido < fimDeOuvir) return { estado: "editando", etapa: "ouvindo", progresso: null, fila: null, desde: desde(fimDoEnvio) };
  if (decorrido < fimDeEscolher) return { estado: "editando", etapa: "escolhendo", progresso: null, fila: null, desde: desde(fimDeOuvir) };
  if (decorrido < fimDaVez) return { estado: "editando", etapa: "na_vez", progresso: null, fila: { ...PADROES.fila }, desde: desde(fimDeEscolher) };
  if (decorrido < fimDaPrevia) return { estado: "editando", etapa: "montando_previa", progresso: porcento(decorrido - fimDaVez, T.montandoPrevia), fila: null, desde: desde(fimDaVez) };
  return { estado: "para_ver", etapa: null, progresso: null, fila: null, desde: desde(fimDaPrevia) };
}

const arredondarMeio = (n: number) => Math.round(n * 2) / 2;

/**
 * Uma linha do tempo de exemplo para os vídeos enviados: os trechos do desenho (soma 38 s), reduzidos ou esticados para a duração pedida e para caberem em cada vídeo de origem, com folga antes e depois de cada
 * um (para dar para aparar e pôr de volta). O terceiro vídeo, quando existe, foi gravado sem som.
 */
function montarLinhaDeExemplo(enviados: number[], alvoS: number): LinhaDoTempo {
  const n = Math.max(1, enviados.length);
  const duracoes = enviados.length > 0 ? enviados : [PADROES.duracaoSemLeituraS];
  const fator = alvoS / PADROES.alvoDoVideoS;
  const usado = duracoes.map(() => 1);
  const trechos: { fonteIndice: number; entrada: number; saida: number }[] = [];
  for (const t of TRECHOS_DO_DESENHO) {
    const i = (t.video - 1) % n;
    const folga = duracoes[i]! - usado[i]! - 1;
    const querido = Math.max(LIMITES_DA_ABA.trechoMinimoS, arredondarMeio(t.duracaoS * fator));
    const dur = Math.min(querido, Math.floor(folga * 2) / 2);
    if (dur < LIMITES_DA_ABA.trechoMinimoS) continue;
    trechos.push({ fonteIndice: i, entrada: usado[i]!, saida: usado[i]! + dur });
    usado[i] = usado[i]! + dur + 1;
  }
  if (trechos.length === 0) trechos.push({ fonteIndice: 0, entrada: 0, saida: Math.max(LIMITES_DA_ABA.trechoMinimoS, Math.min(duracoes[0]!, alvoS)) });

  const fontes = duracoes.map((duracao, i) => ({ id: `v${i + 1}`, numero: i + 1, duracao, temAudio: !(i === 2 && duracoes.length >= 3), capaUrl: null }));
  let cursor = 0;
  const clipes = trechos.map((t, k) => {
    const inicio = cursor;
    cursor += t.saida - t.entrada;
    return { id: `c${k + 1}`, fonte: `v${t.fonteIndice + 1}`, entrada: t.entrada, saida: t.saida, inicio, volume: 1, mudo: false, legenda: textosEdicaoAba.exemplo.legendasDosTrechos[k] ?? "" };
  });
  return { fontes, clipes, estiloDaLegenda: { tamanho: 72, cor: "#FFFFFF", caixaAlta: false, posicao: { vertical: "base" } } };
}

/* ------------------------------------------------------------------------------------------------ as marcas de mentira */

type Semente = {
  titulo: string;
  parado: Parado;
  enviados: number[];
  alvoS: number;
  /** Há quanto tempo o estado mudou. */
  atrasMs: number;
  falha?: CodigoDaEdicao;
  postadoHaMs?: number;
  guardadoPorMs?: number;
  contaNoMes: boolean;
};

const TRES_VIDEOS = [48, 35, 51];
const SEMENTES: Semente[] = [
  { titulo: "Bastidores do consultório", parado: { estado: "enviando", etapa: "enviando", progresso: 63 }, enviados: [84], alvoS: 84, atrasMs: MINUTO, contaNoMes: true },
  { titulo: "Clareamento: o que ninguém conta", parado: { estado: "editando", etapa: "escolhendo", progresso: null }, enviados: TRES_VIDEOS, alvoS: 52, atrasMs: 3 * MINUTO, contaNoMes: true },
  { titulo: "Três erros ao escovar os dentes", parado: { estado: "para_ver", etapa: null, progresso: null }, enviados: TRES_VIDEOS, alvoS: 38, atrasMs: 5 * MINUTO, contaNoMes: true },
  { titulo: "Antes e depois, sem exagero", parado: { estado: "falhou", etapa: null, progresso: null }, enviados: [47], alvoS: 47, atrasMs: 60 * MINUTO, falha: "sem-som", guardadoPorMs: 2 * DIA, contaNoMes: false },
  { titulo: "Quanto custa um aparelho?", parado: { estado: "pronto", etapa: null, progresso: null }, enviados: TRES_VIDEOS, alvoS: 44, atrasMs: DIA, guardadoPorMs: 3 * DIA, contaNoMes: false },
  { titulo: "Hábito que estraga o esmalte", parado: { estado: "pronto", etapa: null, progresso: null }, enviados: TRES_VIDEOS, alvoS: 36, atrasMs: 2 * DIA, guardadoPorMs: DIA, contaNoMes: false },
  { titulo: "Dói tirar o siso?", parado: { estado: "postado", etapa: null, progresso: null }, enviados: TRES_VIDEOS, alvoS: 31, atrasMs: 2 * DIA, postadoHaMs: 2 * DIA, guardadoPorMs: 5 * DIA, contaNoMes: false },
  { titulo: "Um dia de atendimento", parado: { estado: "postado", etapa: null, progresso: null }, enviados: TRES_VIDEOS, alvoS: 29, atrasMs: 5 * DIA, postadoHaMs: 5 * DIA, guardadoPorMs: 2 * DIA, contaNoMes: false },
];

function semear(marca: MarcaId, agora: number): Loja {
  const registros = SEMENTES.map((s, i): Registro => ({
    id: `ex-${marca}-${i + 1}`,
    titulo: s.titulo,
    criadoEm: agora - s.atrasMs - 10 * MINUTO,
    movimento: { tipo: "parado", desde: agora - s.atrasMs, parado: s.parado },
    enviados: s.enviados,
    alvoS: s.alvoS,
    ajustesUsados: 0,
    pedido: null,
    linha: null,
    falha: s.falha ?? null,
    postadoEm: s.postadoHaMs === undefined ? null : agora - s.postadoHaMs,
    guardadoAte: s.guardadoPorMs === undefined ? null : agora + s.guardadoPorMs,
    contaNoMes: s.contaNoMes,
  }));
  return { registros, proximo: SEMENTES.length + 1 };
}

/* ------------------------------------------------------------------------------------------------ o serviço */

function recusar(codigo: CodigoDeRecusa): Recusa {
  return { ok: false, codigo, frase: fraseDeRecusa(codigo) };
}

const iso = (ms: number) => new Date(ms).toISOString();
const soma = (numeros: number[]) => numeros.reduce((a, b) => a + b, 0);
const ENDERECO = /^https?:\/\/[^\s]+\.[^\s]+$/i;

function tituloDoNovo(pedido: PedidoDeNovoVideo, tituloDoRoteiro: string | null): string {
  if (tituloDoRoteiro) return tituloDoRoteiro;
  const nome = pedido.videos[0]?.nome ?? "";
  const semExtensao = nome.replace(/\.[A-Za-z0-9]{2,5}$/, "").trim();
  return (semExtensao || "Vídeo sem título").slice(0, 80);
}

export function criarServicoDeExemplo(opcoes: { agora?: () => number } = {}): ServicoDaAbaEdicao {
  const agora = opcoes.agora ?? (() => Date.now());
  const lojas = new Map<MarcaId, Loja>();

  const lojaDa = (marca: MarcaId): Loja => {
    let loja = lojas.get(marca);
    if (!loja) {
      loja = semear(marca, agora());
      lojas.set(marca, loja);
    }
    return loja;
  };
  /** O vídeo da marca, ou nada. Um id de outra marca nunca é achado aqui: cada marca só tem a própria lista. */
  const achar = (marca: MarcaId, id: IdDoVideo): Registro | null => lojaDa(marca).registros.find((r) => r.id === id) ?? null;

  const linhaDe = (r: Registro): { linha: LinhaDoTempo; revisao: number } => {
    if (!r.linha) r.linha = { linha: montarLinhaDeExemplo(r.enviados, r.alvoS), revisao: 1 };
    return r.linha;
  };

  const temPlano = (s: Situacao) => s.estado === "para_ver" || s.estado === "pronto" || s.estado === "postado" || s.etapa === "na_vez" || s.etapa === "montando_previa" || s.etapa === "refazendo" || s.etapa === "montando_final";

  const naLista = (r: Registro, agoraMs: number): VideoNaLista => {
    const s = situacaoEm(r.movimento, agoraMs);
    const comPlano = temPlano(s) && r.falha === null;
    const guardadoAte =
      r.guardadoAte !== null
        ? r.guardadoAte
        : s.estado === "pronto" || s.estado === "postado"
          ? s.desde + GUARDA_DO_EDITADO_MS
          : s.estado === "falhou" || s.estado === "para_ver" || s.estado === "editando" || s.estado === "enviando"
            ? r.criadoEm + GUARDA_DO_BRUTO_MS
            : null;
    return {
      id: r.id,
      titulo: r.titulo,
      estado: s.estado,
      etapa: s.etapa,
      progresso: s.progresso,
      duracaoS: comPlano ? duracaoDaLinha(linhaDe(r).linha) : soma(r.enviados) || null,
      capaUrl: null,
      atualizadoEm: iso(s.desde),
      guardadoAte: guardadoAte === null ? null : iso(guardadoAte),
      postadoEm: r.postadoEm === null ? null : iso(r.postadoEm),
      falha: s.estado === "falhou" ? r.falha : null,
    };
  };

  const acoesDe = (r: Registro, s: Situacao): AcoesDoVideo => {
    const ainda = indisponivel("ainda-nao-ligado");
    const nesta = indisponivel("nesta-etapa");
    const restantes = LIMITES_DA_ABA.ajustesPorVideo - r.ajustesUsados;
    const podeMexer = s.estado === "para_ver" || s.estado === "pronto";
    const comArquivo = s.estado === "pronto" || s.estado === "postado";
    const pedir: Possibilidade = !podeMexer ? nesta : restantes > 0 ? DISPONIVEL : indisponivel("ajustes-esgotados");
    return {
      assistir: comArquivo || s.estado === "para_ver" ? ainda : nesta,
      aprovar: s.estado === "para_ver" ? DISPONIVEL : nesta,
      pedirMudanca: pedir,
      mexerNaLinhaDoTempo: podeMexer ? DISPONIVEL : nesta,
      postar: s.estado === "pronto" ? ainda : nesta,
      baixar: comArquivo ? ainda : nesta,
      baixarLegenda: comArquivo ? ainda : nesta,
      cancelar: s.estado === "enviando" ? DISPONIVEL : nesta,
    };
  };

  const completo = (r: Registro, agoraMs: number): VideoCompleto => {
    const s = situacaoEm(r.movimento, agoraMs);
    const base = naLista(r, agoraMs);
    const comPlano = temPlano(s) && r.falha === null;
    const linha = comPlano ? linhaDe(r).linha : null;
    let pedido: PedidoFeito | null = null;
    if (r.pedido) {
      pedido = r.pedido.manual
        ? { texto: "", feito: null, manual: true }
        : { texto: r.pedido.texto, feito: s.etapa === "refazendo" ? null : textosEdicaoAba.exemplo.pedidoRecebido, manual: false };
    }
    const duracao = base.duracaoS ?? 0;
    const avisos =
      s.estado === "para_ver" && r.pedido === null
        ? [
            { segundo: 12, texto: textosEdicaoAba.exemplo.avisoDoCorte("0:12") },
            { segundo: 21, texto: textosEdicaoAba.exemplo.avisoDaLegenda("0:21") },
          ].filter((a) => a.segundo < duracao)
        : [];
    return {
      ...base,
      quantidadeDeVideos: r.enviados.length,
      duracaoDosEnviadosS: soma(r.enviados) || null,
      plano: linha ? planoDaLinha(linha) : null,
      avisos,
      ajustesRestantes: LIMITES_DA_ABA.ajustesPorVideo - r.ajustesUsados,
      pedido,
      previaUrl: null,
      finalUrl: null,
      legendaUrl: null,
      fila: s.fila,
      instagram: PADROES.instagram,
      legendaDoPost: textosEdicaoAba.exemplo.legendaDoPost(r.titulo),
      acoes: acoesDe(r, s),
    };
  };

  const servico: ServicoDaAbaEdicao = {
    fonte: "exemplo",

    async listar(marca) {
      const agoraMs = agora();
      return lojaDa(marca)
        .registros.map((r) => naLista(r, agoraMs))
        .sort((a, b) => (a.atualizadoEm < b.atualizadoEm ? 1 : a.atualizadoEm > b.atualizadoEm ? -1 : 0));
    },

    async contarParaVer(marca) {
      const agoraMs = agora();
      return lojaDa(marca).registros.filter((r) => situacaoEm(r.movimento, agoraMs).estado === "para_ver").length;
    },

    async obter(marca, id) {
      const r = achar(marca, id);
      return r ? completo(r, agora()) : null;
    },

    async contexto(marca): Promise<ContextoDoNovoVideo> {
      const agoraMs = agora();
      const usadas = lojaDa(marca).registros.filter((r) => r.contaNoMes).length;
      const limite = LIMITES_DA_ABA.edicoesPorMes;
      return {
        roteiros: [{ id: marca * 100 + 1, titulo: textosEdicaoAba.exemplo.tituloDoRoteiro }],
        referenciasDoSetor: textosEdicaoAba.exemplo.titulosDasReferencias.map((titulo, i) => ({
          id: `ref-${i + 1}`,
          titulo,
          duracaoS: [41, 15, 28][i] ?? 30,
          noArDesde: iso(agoraMs - [3, 5, 7][i]! * DIA),
        })),
        uso: { usadas, limite },
        podeEnviar: usadas >= limite ? indisponivel("limite-do-mes") : DISPONIVEL,
        avisoNoCelular: indisponivel("ainda-nao-ligado"),
        ligado: { videosPorEdicao: LIMITES_DA_ABA.videosPorEdicao, roteiroObrigatorio: false, jeitos: ["nada", "escrever", "falar", "referencia"] },
      };
    },

    // No exemplo nada é gravado, então nada conta no teto do teste.
    async repeteEnvioAberto() {
      return false;
    },

    async criar(marca, pedido): Promise<Resultado<{ videoId: IdDoVideo }>> {
      const loja = lojaDa(marca);
      if (pedido.videos.length === 0) return recusar("sem-videos");
      if (pedido.videos.length > LIMITES_DA_ABA.videosPorEdicao) return recusar("videos-demais");
      for (const v of pedido.videos) {
        if (v.bytes > LIMITES_DA_ABA.bytesPorVideoMax) return recusar("arquivo-grande");
        if (v.bytes <= 0) return recusar("arquivo-vazio");
        if (v.duracaoS !== null && v.duracaoS < LIMITES_DA_ABA.duracaoPorVideoMinS) return recusar("curto");
        if (v.duracaoS !== null && v.duracaoS > LIMITES_DA_ABA.duracaoPorVideoMaxS) return recusar("longo");
      }
      const lidas = pedido.videos.map((v) => v.duracaoS).filter((d): d is number => d !== null);
      if (soma(lidas) > LIMITES_DA_ABA.duracaoTotalMaxS) return recusar("minutos-demais");

      const p = pedido.pedido;
      if (p.jeito === "escrever" || p.jeito === "falar") {
        if (p.texto.trim() === "") return recusar("pedido-vazio");
        if (p.texto.length > LIMITES_DA_ABA.pedidoMaxCaracteres) return recusar("pedido-grande");
      } else if (p.jeito === "referencia") {
        if (p.origem.tipo === "link") {
          if (p.origem.url.trim() === "") return recusar("pedido-vazio");
          if (!ENDERECO.test(p.origem.url.trim())) return recusar("link-invalido");
        }
      }

      const contexto = await servico.contexto(marca);
      if (!contexto.podeEnviar.disponivel) return recusar("limite-do-mes");
      const roteiro = pedido.roteiroId === null ? null : contexto.roteiros.find((r) => r.id === pedido.roteiroId) ?? null;
      if (pedido.roteiroId !== null && !roteiro) return recusar("sem-roteiro");
      // O vídeo de referência do setor também vem do navegador: só vale um que está na lista desta marca, e a recusa é a mesma para um que é de outro setor e para um que não existe.
      const origem = p.jeito === "referencia" ? p.origem : null;
      if (origem && origem.tipo === "setor") {
        const referenciaId = origem.referenciaId;
        if (!contexto.referenciasDoSetor.some((r) => r.id === referenciaId)) return recusar("sem-referencia");
      }

      const agoraMs = agora();
      const id = `ex-${marca}-${loja.proximo}`;
      loja.proximo += 1;
      const enviados = pedido.videos.map((v) => v.duracaoS ?? PADROES.duracaoSemLeituraS);
      loja.registros.push({
        id,
        titulo: tituloDoNovo(pedido, roteiro?.titulo ?? null),
        criadoEm: agoraMs,
        movimento: { tipo: "preparando", desde: agoraMs },
        enviados,
        alvoS: Math.min(PADROES.alvoDoVideoS, Math.max(LIMITES_DA_ABA.trechoMinimoS, Math.floor(soma(enviados) * 0.6))),
        ajustesUsados: 0,
        pedido: null,
        linha: null,
        falha: null,
        postadoEm: null,
        guardadoAte: null,
        contaNoMes: true,
      });
      return { ok: true, dado: { videoId: id } };
    },

    async cancelar(marca, id) {
      const r = achar(marca, id);
      if (!r) return recusar("video-nao-achado");
      if (situacaoEm(r.movimento, agora()).estado !== "enviando") return recusar("nao-e-a-hora");
      const loja = lojaDa(marca);
      loja.registros.splice(loja.registros.indexOf(r), 1);
      return { ok: true, dado: null };
    },

    async aprovar(marca, id) {
      const r = achar(marca, id);
      if (!r) return recusar("video-nao-achado");
      const agoraMs = agora();
      if (situacaoEm(r.movimento, agoraMs).estado !== "para_ver") return recusar("nao-e-a-hora");
      r.movimento = { tipo: "montando_final", desde: agoraMs };
      return { ok: true, dado: completo(r, agoraMs) };
    },

    async pedirMudanca(marca, id, texto) {
      const r = achar(marca, id);
      if (!r) return recusar("video-nao-achado");
      const agoraMs = agora();
      const estado = situacaoEm(r.movimento, agoraMs).estado;
      if (estado !== "para_ver" && estado !== "pronto") return recusar("nao-e-a-hora");
      if (texto.trim() === "") return recusar("motivo-vazio");
      if (texto.length > LIMITES_DA_ABA.pedidoMaxCaracteres) return recusar("pedido-grande");
      if (r.ajustesUsados >= LIMITES_DA_ABA.ajustesPorVideo) return recusar("refazer-demais");
      r.ajustesUsados += 1;
      r.pedido = { texto: texto.trim(), manual: false };
      r.movimento = { tipo: "refazendo", desde: agoraMs };
      return { ok: true, dado: completo(r, agoraMs) };
    },

    async obterLinhaDoTempo(marca, id): Promise<LinhaDoTempoDoVideo | null> {
      const r = achar(marca, id);
      if (!r) return null;
      const s = situacaoEm(r.movimento, agora());
      if (!temPlano(s) || r.falha !== null) return null;
      const { linha, revisao } = linhaDe(r);
      return { videoId: r.id, titulo: r.titulo, linha: structuredClone(linha), revisao };
    },

    async salvarLinhaDoTempo(marca, id, linha, revisao) {
      const r = achar(marca, id);
      if (!r) return recusar("video-nao-achado");
      const agoraMs = agora();
      const estado = situacaoEm(r.movimento, agoraMs).estado;
      if (estado !== "para_ver" && estado !== "pronto") return recusar("nao-e-a-hora");
      const atual = linhaDe(r);
      if (revisao !== atual.revisao) return recusar("linha-mudou");
      // Os vídeos de origem são do servidor: o que a tela mandou no campo `fontes` é ignorado.
      const candidata: LinhaDoTempo = { fontes: atual.linha.fontes, clipes: linha?.clipes, estiloDaLegenda: linha?.estiloDaLegenda } as LinhaDoTempo;
      if (validarLinha(candidata) !== null) return recusar("linha-invalida");
      r.linha = { linha: structuredClone(candidata), revisao: atual.revisao + 1 };
      r.pedido = { texto: "", manual: true };
      r.movimento = { tipo: "parado", desde: agoraMs, parado: { estado: "para_ver", etapa: null, progresso: null } };
      return { ok: true, dado: completo(r, agoraMs) };
    },

    async postar(marca, id) {
      const r = achar(marca, id);
      if (!r) return recusar("video-nao-achado");
      return recusar("ainda-nao-ligado");
    },
  };
  return servico;
}
