/**
 * O estado da tela da linha do tempo: qual trecho está escolhido, onde está a linha vertical, o painel aberto, o rascunho da legenda, o volume em arrasto e o histórico de desfazer. Tudo puro, sem React:
 * `reduzir(estado, ação)` devolve o estado novo, ou o MESMO objeto quando a ação não muda nada (a tela nem desenha de novo). As mudanças da linha em si vêm de `operacoes-da-linha.ts`.
 *
 * Duas regras de leitura:
 *  - o trecho ESCOLHIDO é o que as ferramentas mexem; o trecho SOB A LINHA VERTICAL é o que a prévia mostra. Escolher um trecho leva a linha vertical para dentro dele; levar a linha vertical não escolhe;
 *  - trocar de trecho e abrir um painel não são mudanças da linha: não entram no desfazer e não contam como "a pessoa mexeu".
 */
import type { LinhaDoTempo, PosicaoVertical } from "./contrato";
import { TOLERANCIA_DE_TEMPO_S, duracaoDaLinha, iniciosDosTrechos } from "./linha-do-tempo";
import {
  HISTORICO_VAZIO,
  apagar,
  aparar,
  cortar,
  desfazer,
  guardar,
  ligarSom,
  motivoDoCorte,
  mover,
  mudarCaixaAlta,
  mudarCor,
  mudarLegenda,
  mudarPosicao,
  mudarTamanho,
  mudarVolume,
  refazer,
  tirarLegenda,
  trechoNoTempo,
  type HistoricoDaLinha,
  type LadoDoTrecho,
} from "./operacoes-da-linha";

export type PainelDaLinha = "base" | "aparar" | "mover" | "legenda" | "som";
export type AvisoDaLinha = "cortado" | "apagado" | "legenda-tirada";

export type EstadoDaLinha = {
  linha: LinhaDoTempo;
  historico: HistoricoDaLinha;
  /** O trecho que as ferramentas mexem (posição na lista, a partir de 0). */
  escolhido: number;
  /** Onde está a linha vertical, em segundos da linha. */
  agulha: number;
  tocando: boolean;
  painel: PainelDaLinha;
  /** O que a pessoa digitou no campo da legenda e ainda não salvou. `null`: o campo mostra o texto do trecho. */
  textoDoTrecho: string | null;
  /** Enquanto o dedo está no controle do volume: a linha de ANTES do arrasto, que vira UM passo do desfazer quando ele solta. */
  antesDoVolume: LinhaDoTempo | null;
  /** O aviso curto da última mudança, e o número dele (sobe a cada aviso, para o mesmo aviso duas vezes aparecer duas vezes). */
  aviso: AvisoDaLinha | null;
  numeroDoAviso: number;
};

export type AcaoDaLinha =
  | { tipo: "escolher"; indice: number }
  | { tipo: "vizinho"; direcao: -1 | 1 }
  | { tipo: "agulha"; segundos: number }
  | { tipo: "tocar" }
  | { tipo: "pausar" }
  | { tipo: "tique"; passo: number }
  | { tipo: "painel"; painel: PainelDaLinha }
  | { tipo: "cortar" }
  | { tipo: "apagar" }
  | { tipo: "aparar"; lado: LadoDoTrecho; tirar: boolean }
  | { tipo: "mover"; direcao: -1 | 1 }
  | { tipo: "digitar"; texto: string }
  | { tipo: "salvar-texto" }
  | { tipo: "tirar-legenda" }
  | { tipo: "tamanho"; direcao: -1 | 1 }
  | { tipo: "cor"; hex: string }
  | { tipo: "posicao"; vertical: PosicaoVertical }
  | { tipo: "caixa-alta"; ligada: boolean }
  | { tipo: "som"; ligado: boolean }
  | { tipo: "volume"; valor: number }
  | { tipo: "soltar-volume" }
  | { tipo: "desfazer" }
  | { tipo: "refazer" };

export function estadoInicial(linha: LinhaDoTempo): EstadoDaLinha {
  return {
    linha,
    historico: HISTORICO_VAZIO,
    escolhido: 0,
    agulha: 0,
    tocando: false,
    painel: "base",
    textoDoTrecho: null,
    antesDoVolume: null,
    aviso: null,
    numeroDoAviso: 0,
  };
}

/** A pessoa mexeu na linha (e não desfez tudo)? É o que decide se "Voltar" pergunta antes de descartar e se "Concluir" grava. */
export function jaMexeu(estado: EstadoDaLinha): boolean {
  return estado.historico.passado.length > 0 || estado.antesDoVolume !== null;
}

/** O trecho que a prévia mostra: o que está sob a linha vertical. */
export function trechoDaAgulha(estado: EstadoDaLinha): number {
  return trechoNoTempo(estado.linha, estado.agulha);
}

/* ------------------------------------------------------------------------------------------------ contas de lugar */

function duracaoDoTrecho(linha: LinhaDoTempo, indice: number): number {
  const c = linha.clipes[indice];
  return c.saida - c.entrada;
}

function meioDoTrecho(linha: LinhaDoTempo, indice: number): number {
  return iniciosDosTrechos(linha.clipes)[indice] + duracaoDoTrecho(linha, indice) / 2;
}

function limitar(valor: number, minimo: number, maximo: number): number {
  return Math.min(maximo, Math.max(minimo, valor));
}

/** O trecho escolhido acabou de mudar de tamanho: a linha vertical fica na linha e dentro dele (se não está, vai para o meio dele), para a prévia mostrar o trecho que a pessoa está mexendo. */
function agulhaNoEscolhido(linha: LinhaDoTempo, escolhido: number, agulha: number): number {
  const ponto = limitar(agulha, 0, duracaoDaLinha(linha));
  const ini = iniciosDosTrechos(linha.clipes)[escolhido];
  const fim = ini + duracaoDoTrecho(linha, escolhido);
  return ponto >= ini - TOLERANCIA_DE_TEMPO_S && ponto <= fim + TOLERANCIA_DE_TEMPO_S ? ponto : meioDoTrecho(linha, escolhido);
}

/* ------------------------------------------------------------------------------------------------ o que cada ação faz */

/** Fecha o arrasto do volume (se há um): a linha de antes dele vira um passo do desfazer. */
function fecharOVolume(estado: EstadoDaLinha): EstadoDaLinha {
  if (!estado.antesDoVolume) return estado;
  return { ...estado, historico: guardar(estado.historico, estado.antesDoVolume), antesDoVolume: null };
}

/** Uma mudança da linha: o passo de antes vai para o desfazer. Quem chama já fechou o volume e diz, em `extra`, o que mais mudou (o trecho escolhido, a linha vertical, o rascunho). */
function mudou(estado: EstadoDaLinha, nova: LinhaDoTempo, extra: Partial<EstadoDaLinha> = {}): EstadoDaLinha {
  return { ...estado, ...extra, linha: nova, historico: guardar(estado.historico, estado.linha) };
}

function comAviso(estado: EstadoDaLinha, aviso: AvisoDaLinha): EstadoDaLinha {
  return { ...estado, aviso, numeroDoAviso: estado.numeroDoAviso + 1 };
}

function escolherTrecho(estado: EstadoDaLinha, indice: number): EstadoDaLinha {
  if (!Number.isInteger(indice) || indice < 0 || indice >= estado.linha.clipes.length) return estado;
  const ini = iniciosDosTrechos(estado.linha.clipes)[indice];
  const fora = estado.agulha < ini || estado.agulha >= ini + duracaoDoTrecho(estado.linha, indice);
  if (indice === estado.escolhido && !fora && estado.textoDoTrecho === null) return estado;
  return { ...estado, escolhido: indice, agulha: fora ? meioDoTrecho(estado.linha, indice) : estado.agulha, textoDoTrecho: null };
}

function refazerOuDesfazer(estado: EstadoDaLinha, qual: "desfazer" | "refazer"): EstadoDaLinha {
  const base = fecharOVolume(estado);
  const passo = (qual === "desfazer" ? desfazer : refazer)(base.historico, base.linha);
  if (!passo) return base;
  // O passo pode ter mudado o número de trechos: o trecho escolhido e a linha vertical só precisam continuar existindo.
  return {
    ...base,
    linha: passo.linha,
    historico: passo.historico,
    escolhido: limitar(base.escolhido, 0, passo.linha.clipes.length - 1),
    agulha: limitar(base.agulha, 0, duracaoDaLinha(passo.linha)),
    textoDoTrecho: null,
  };
}

export function reduzir(estado: EstadoDaLinha, acao: AcaoDaLinha): EstadoDaLinha {
  switch (acao.tipo) {
    case "escolher":
      return escolherTrecho(estado, acao.indice);

    case "vizinho":
      return escolherTrecho(estado, estado.escolhido + acao.direcao);

    case "agulha": {
      if (!Number.isFinite(acao.segundos)) return estado;
      const agulha = limitar(acao.segundos, 0, duracaoDaLinha(estado.linha));
      return agulha === estado.agulha ? estado : { ...estado, agulha };
    }

    case "tocar": {
      if (estado.tocando) return estado;
      const noFim = estado.agulha >= duracaoDaLinha(estado.linha) - 0.01;
      return { ...estado, tocando: true, agulha: noFim ? 0 : estado.agulha };
    }

    case "pausar":
      return estado.tocando ? { ...estado, tocando: false } : estado;

    case "tique": {
      if (!estado.tocando || !Number.isFinite(acao.passo)) return estado;
      const total = duracaoDaLinha(estado.linha);
      const agulha = Math.min(total, estado.agulha + acao.passo);
      return { ...estado, agulha, tocando: agulha < total };
    }

    case "painel":
      return acao.painel === estado.painel ? estado : { ...estado, painel: acao.painel, textoDoTrecho: null };

    case "cortar": {
      if (motivoDoCorte(estado.linha, estado.escolhido, estado.agulha) !== null) return estado;
      const nova = cortar(estado.linha, estado.escolhido, estado.agulha);
      if (!nova) return estado;
      const base = fecharOVolume(estado);
      return comAviso(mudou(base, nova, { textoDoTrecho: null }), "cortado");
    }

    case "apagar": {
      const nova = apagar(estado.linha, estado.escolhido);
      if (!nova) return estado;
      const base = fecharOVolume(estado);
      const escolhido = Math.min(base.escolhido, nova.clipes.length - 1);
      return comAviso(mudou(base, nova, { escolhido, agulha: meioDoTrecho(nova, escolhido), textoDoTrecho: null }), "apagado");
    }

    case "aparar": {
      const nova = aparar(estado.linha, estado.escolhido, acao.lado, acao.tirar);
      if (!nova) return estado;
      const base = fecharOVolume(estado);
      return mudou(base, nova, { agulha: agulhaNoEscolhido(nova, base.escolhido, base.agulha) });
    }

    case "mover": {
      const nova = mover(estado.linha, estado.escolhido, acao.direcao);
      if (!nova) return estado;
      const base = fecharOVolume(estado);
      const escolhido = base.escolhido + acao.direcao;
      return mudou(base, nova, { escolhido, agulha: meioDoTrecho(nova, escolhido) });
    }

    case "digitar":
      return acao.texto === estado.textoDoTrecho ? estado : { ...estado, textoDoTrecho: acao.texto };

    case "salvar-texto": {
      if (estado.textoDoTrecho === null) return estado;
      if (estado.textoDoTrecho.trim() === estado.linha.clipes[estado.escolhido].legenda) return { ...estado, textoDoTrecho: null };
      const nova = mudarLegenda(estado.linha, estado.escolhido, estado.textoDoTrecho);
      if (!nova) return estado; // passa do limite de letras: o rascunho fica, a tela mostra o contador
      return mudou(fecharOVolume(estado), nova, { textoDoTrecho: null });
    }

    case "tirar-legenda": {
      const nova = tirarLegenda(estado.linha, estado.escolhido);
      if (!nova) return estado;
      return comAviso(mudou(fecharOVolume(estado), nova, { textoDoTrecho: null }), "legenda-tirada");
    }

    case "tamanho": {
      const nova = mudarTamanho(estado.linha, acao.direcao);
      return nova ? mudou(fecharOVolume(estado), nova) : estado;
    }

    case "cor": {
      const nova = mudarCor(estado.linha, acao.hex);
      return nova ? mudou(fecharOVolume(estado), nova) : estado;
    }

    case "posicao": {
      const nova = mudarPosicao(estado.linha, acao.vertical);
      return nova ? mudou(fecharOVolume(estado), nova) : estado;
    }

    case "caixa-alta": {
      const nova = mudarCaixaAlta(estado.linha, acao.ligada);
      return nova ? mudou(fecharOVolume(estado), nova) : estado;
    }

    case "som": {
      const nova = ligarSom(estado.linha, estado.escolhido, acao.ligado);
      return nova ? mudou(fecharOVolume(estado), nova) : estado;
    }

    case "volume": {
      const nova = mudarVolume(estado.linha, estado.escolhido, acao.valor);
      if (!nova) return estado;
      // Durante o arrasto a linha muda na hora, mas o desfazer só ganha UM passo, quando o dedo solta.
      return { ...estado, linha: nova, antesDoVolume: estado.antesDoVolume ?? estado.linha };
    }

    case "soltar-volume":
      return fecharOVolume(estado);

    case "desfazer":
      return refazerOuDesfazer(estado, "desfazer");

    case "refazer":
      return refazerOuDesfazer(estado, "refazer");
  }
}
