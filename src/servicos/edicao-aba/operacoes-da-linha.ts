/**
 * As operações da linha do tempo da aba Edição: cortar, apagar, aparar, mover, legenda, estilo da legenda, som, desfazer e refazer. Todas puras: recebem uma linha e devolvem uma linha NOVA (a de entrada
 * nunca muda) ou `null` quando a operação não cabe. Para cada uma que pode recusar há uma função `motivoDe...` que diz por quê, para a tela escrever a razão embaixo do botão apagado.
 *
 * Toda linha que sai daqui fecha na conferência do servidor (`validarLinha`): o trecho nunca fica com menos de 1 segundo, nunca passa do vídeo de origem, os trechos são sempre um atrás do outro e a
 * legenda cabe em 90 letras. O servidor confere de novo ao gravar, porque a linha chega do navegador.
 *
 * Os textos de cada recusa e os nomes de cada nível (Pequena, Branco, Em cima) ficam em `textos/edicao-aba.ts`; aqui só moram os valores.
 */
import type { ClipeDaLinha, LinhaDoTempo, PosicaoVertical } from "./contrato";
import { LIMITES_DA_ABA } from "./limites";
import { TOLERANCIA_DE_TEMPO_S, iniciosDosTrechos } from "./linha-do-tempo";

const MEIO_SEGUNDO = LIMITES_DA_ABA.passoDeApararS;
const MINIMO_S = LIMITES_DA_ABA.trechoMinimoS;
const TOLERANCIA = TOLERANCIA_DE_TEMPO_S;
const COR_HEX = /^#[0-9a-fA-F]{6}$/;

export type LadoDoTrecho = "comeco" | "fim";
export type MotivoDoCorte = "sem-trecho" | "perto-do-comeco" | "perto-do-fim";
export type MotivoDeApagar = "sem-trecho" | "unico";
export type MotivoDeAparar = "sem-trecho" | "curto" | "sem-mais-video";
export type MotivoDeMover = "sem-trecho" | "primeiro" | "ultimo";

/* ------------------------------------------------------------------------------------------------ peças comuns */

function existe(linha: LinhaDoTempo, indice: number): boolean {
  return Number.isInteger(indice) && indice >= 0 && indice < linha.clipes.length;
}

/** Os trechos são sempre um atrás do outro: depois de qualquer mudança, o começo de cada um é o fim do anterior. */
function comClipes(linha: LinhaDoTempo, clipes: ClipeDaLinha[]): LinhaDoTempo {
  const inicios = iniciosDosTrechos(clipes);
  return { ...linha, clipes: clipes.map((c, i) => (c.inicio === inicios[i] ? c : { ...c, inicio: inicios[i] })) };
}

function trocarClipe(linha: LinhaDoTempo, indice: number, mudanca: Partial<ClipeDaLinha>): LinhaDoTempo {
  return comClipes(linha, linha.clipes.map((c, i) => (i === indice ? { ...c, ...mudanca } : c)));
}

function arredondarAoMeio(segundos: number): number {
  return Math.round(segundos / MEIO_SEGUNDO) * MEIO_SEGUNDO;
}

/** Um id que nenhum trecho usa: o do trecho de origem com um número, sem empilhar números (c3-2 vira c3-3, não c3-2-2). */
function novoIdDeTrecho(clipes: ClipeDaLinha[], origem: string): string {
  const base = origem.replace(/-\d+$/, "");
  const usados = new Set(clipes.map((c) => c.id));
  for (let n = 2; ; n++) {
    const id = `${base}-${n}`;
    if (!usados.has(id)) return id;
  }
}

/** Em que trecho está o tempo (em segundos da linha). Fora da linha, o primeiro ou o último. */
export function trechoNoTempo(linha: LinhaDoTempo, tempo: number): number {
  for (let i = linha.clipes.length - 1; i >= 0; i--) {
    if (tempo >= linha.clipes[i].inicio - TOLERANCIA) return i;
  }
  return 0;
}

/* ------------------------------------------------------------------------------------------------ cortar, apagar, aparar, mover */

/** Por que não dá para cortar o trecho no tempo dado, ou `null` quando dá. O corte anda de meio em meio segundo, contado do começo do trecho, e cada metade fica com pelo menos 1 segundo. */
export function motivoDoCorte(linha: LinhaDoTempo, indice: number, tempo: number): MotivoDoCorte | null {
  if (!existe(linha, indice)) return "sem-trecho";
  const c = linha.clipes[indice];
  const dentro = arredondarAoMeio(tempo - c.inicio);
  if (!Number.isFinite(dentro) || dentro < MINIMO_S - TOLERANCIA) return "perto-do-comeco";
  if (c.saida - c.entrada - dentro < MINIMO_S - TOLERANCIA) return "perto-do-fim";
  return null;
}

/** Divide o trecho onde está a linha vertical. A primeira metade fica com a legenda; a segunda nasce sem legenda e com o mesmo som. */
export function cortar(linha: LinhaDoTempo, indice: number, tempo: number): LinhaDoTempo | null {
  if (motivoDoCorte(linha, indice, tempo) !== null) return null;
  const c = linha.clipes[indice];
  const ponto = c.entrada + arredondarAoMeio(tempo - c.inicio);
  const primeira: ClipeDaLinha = { ...c, saida: ponto };
  const segunda: ClipeDaLinha = { ...c, id: novoIdDeTrecho(linha.clipes, c.id), entrada: ponto, legenda: "" };
  return comClipes(linha, [...linha.clipes.slice(0, indice), primeira, segunda, ...linha.clipes.slice(indice + 1)]);
}

export function motivoDeApagar(linha: LinhaDoTempo, indice: number): MotivoDeApagar | null {
  if (!existe(linha, indice)) return "sem-trecho";
  return linha.clipes.length < 2 ? "unico" : null;
}

/** Tira o trecho e fecha o buraco. O vídeo precisa de pelo menos um trecho. */
export function apagar(linha: LinhaDoTempo, indice: number): LinhaDoTempo | null {
  if (motivoDeApagar(linha, indice) !== null) return null;
  return comClipes(linha, linha.clipes.filter((_, i) => i !== indice));
}

/** `tirar`: meio segundo a menos naquela ponta. Não `tirar` (pôr de volta): meio segundo a mais, enquanto o vídeo de origem tiver. */
export function motivoDeAparar(linha: LinhaDoTempo, indice: number, lado: LadoDoTrecho, tirar: boolean): MotivoDeAparar | null {
  if (!existe(linha, indice)) return "sem-trecho";
  const c = linha.clipes[indice];
  if (tirar) return c.saida - c.entrada - MEIO_SEGUNDO < MINIMO_S - TOLERANCIA ? "curto" : null;
  if (lado === "comeco") return c.entrada < MEIO_SEGUNDO - TOLERANCIA ? "sem-mais-video" : null;
  const origem = linha.fontes.find((f) => f.id === c.fonte);
  return !origem || origem.duracao - c.saida < MEIO_SEGUNDO - TOLERANCIA ? "sem-mais-video" : null;
}

export function aparar(linha: LinhaDoTempo, indice: number, lado: LadoDoTrecho, tirar: boolean): LinhaDoTempo | null {
  if (motivoDeAparar(linha, indice, lado, tirar) !== null) return null;
  const c = linha.clipes[indice];
  if (lado === "comeco") {
    return trocarClipe(linha, indice, { entrada: tirar ? c.entrada + MEIO_SEGUNDO : Math.max(0, c.entrada - MEIO_SEGUNDO) });
  }
  const origem = linha.fontes.find((f) => f.id === c.fonte);
  return trocarClipe(linha, indice, { saida: tirar ? c.saida - MEIO_SEGUNDO : Math.min(origem?.duracao ?? c.saida, c.saida + MEIO_SEGUNDO) });
}

export function motivoDeMover(linha: LinhaDoTempo, indice: number, direcao: -1 | 1): MotivoDeMover | null {
  if (!existe(linha, indice)) return "sem-trecho";
  if (direcao < 0 && indice === 0) return "primeiro";
  if (direcao > 0 && indice === linha.clipes.length - 1) return "ultimo";
  return null;
}

/** Troca o trecho de lugar com o vizinho. A legenda e o som vão junto com ele. */
export function mover(linha: LinhaDoTempo, indice: number, direcao: -1 | 1): LinhaDoTempo | null {
  if (motivoDeMover(linha, indice, direcao) !== null) return null;
  const clipes = [...linha.clipes];
  const vizinho = indice + direcao;
  [clipes[indice], clipes[vizinho]] = [clipes[vizinho], clipes[indice]];
  return comClipes(linha, clipes);
}

/* ------------------------------------------------------------------------------------------------ legenda */

/** O texto da legenda deste trecho. `null` quando o texto é o mesmo, passa de 90 letras ou o trecho não existe. */
export function mudarLegenda(linha: LinhaDoTempo, indice: number, texto: string): LinhaDoTempo | null {
  if (!existe(linha, indice) || typeof texto !== "string") return null;
  const limpo = texto.trim();
  if (limpo.length > LIMITES_DA_ABA.legendaDoTrechoMaxCaracteres) return null;
  if (limpo === linha.clipes[indice].legenda) return null;
  return trocarClipe(linha, indice, { legenda: limpo });
}

export function tirarLegenda(linha: LinhaDoTempo, indice: number): LinhaDoTempo | null {
  return mudarLegenda(linha, indice, "");
}

/** Os três tamanhos do desenho, em pixels do quadro (o editor guarda o número, a tela mostra o nome). Um tamanho que veio de fora cai no mais perto. */
export const NIVEIS_DO_TAMANHO = [
  { id: "p", tamanho: 56 },
  { id: "m", tamanho: 72 },
  { id: "g", tamanho: 96 },
] as const;
export type NivelDoTamanho = (typeof NIVEIS_DO_TAMANHO)[number]["id"];

/** As três cores do desenho. */
export const CORES_DA_LEGENDA = [
  { id: "branco", hex: "#FFFFFF" },
  { id: "lima", hex: "#D4FF3A" },
  { id: "amarelo", hex: "#FFD400" },
] as const;
export type CorDaLegenda = (typeof CORES_DA_LEGENDA)[number]["id"];

export const POSICOES_DA_LEGENDA: readonly PosicaoVertical[] = ["topo", "meio", "base"];

export function nivelDoTamanho(tamanho: number): NivelDoTamanho {
  let melhor: NivelDoTamanho = NIVEIS_DO_TAMANHO[0].id;
  let menor = Number.POSITIVE_INFINITY;
  for (const nivel of NIVEIS_DO_TAMANHO) {
    const distancia = Math.abs(nivel.tamanho - tamanho);
    if (distancia < menor) {
      menor = distancia;
      melhor = nivel.id;
    }
  }
  return melhor;
}

/** Um nível para cima (`1`) ou para baixo (`-1`). `null` na ponta. */
export function mudarTamanho(linha: LinhaDoTempo, direcao: -1 | 1): LinhaDoTempo | null {
  const atual = NIVEIS_DO_TAMANHO.findIndex((n) => n.id === nivelDoTamanho(linha.estiloDaLegenda.tamanho));
  const novo = atual + direcao;
  if (novo < 0 || novo >= NIVEIS_DO_TAMANHO.length) return null;
  return { ...linha, estiloDaLegenda: { ...linha.estiloDaLegenda, tamanho: NIVEIS_DO_TAMANHO[novo].tamanho } };
}

export function mudarCor(linha: LinhaDoTempo, hex: string): LinhaDoTempo | null {
  if (typeof hex !== "string" || !COR_HEX.test(hex)) return null;
  if (hex.toLowerCase() === linha.estiloDaLegenda.cor.toLowerCase()) return null;
  return { ...linha, estiloDaLegenda: { ...linha.estiloDaLegenda, cor: hex } };
}

export function mudarPosicao(linha: LinhaDoTempo, vertical: PosicaoVertical): LinhaDoTempo | null {
  if (!POSICOES_DA_LEGENDA.includes(vertical) || vertical === linha.estiloDaLegenda.posicao.vertical) return null;
  return { ...linha, estiloDaLegenda: { ...linha.estiloDaLegenda, posicao: { ...linha.estiloDaLegenda.posicao, vertical } } };
}

export function mudarCaixaAlta(linha: LinhaDoTempo, ligada: boolean): LinhaDoTempo | null {
  if (ligada === linha.estiloDaLegenda.caixaAlta) return null;
  return { ...linha, estiloDaLegenda: { ...linha.estiloDaLegenda, caixaAlta: ligada } };
}

/* ------------------------------------------------------------------------------------------------ som */

/** O trecho tem som para mexer? Não tem quando o vídeo de origem foi gravado sem som. */
export function somDisponivel(linha: LinhaDoTempo, indice: number): boolean {
  if (!existe(linha, indice)) return false;
  return linha.fontes.find((f) => f.id === linha.clipes[indice].fonte)?.temAudio === true;
}

export function ligarSom(linha: LinhaDoTempo, indice: number, ligado: boolean): LinhaDoTempo | null {
  if (!somDisponivel(linha, indice)) return null;
  const mudo = !ligado;
  return linha.clipes[indice].mudo === mudo ? null : trocarClipe(linha, indice, { mudo });
}

/** O volume do trecho, de 0 a 1 (o desenho vai de 0 a 100 por cento). Fora disso volta para a ponta mais perto. */
export function mudarVolume(linha: LinhaDoTempo, indice: number, volume: number): LinhaDoTempo | null {
  if (!somDisponivel(linha, indice) || !Number.isFinite(volume)) return null;
  const novo = Math.min(1, Math.max(0, volume));
  return novo === linha.clipes[indice].volume ? null : trocarClipe(linha, indice, { volume: novo });
}

/* ------------------------------------------------------------------------------------------------ desfazer e refazer */

export const PASSOS_DO_HISTORICO = 100;

/** O que dá para desfazer (`passado`, o último é o mais novo) e o que dá para refazer (`futuro`). Guarda a linha inteira de cada passo: são poucos números. */
export type HistoricoDaLinha = { passado: LinhaDoTempo[]; futuro: LinhaDoTempo[] };

export const HISTORICO_VAZIO: HistoricoDaLinha = { passado: [], futuro: [] };

/** Chame com a linha de ANTES da mudança. Uma mudança nova apaga o que dava para refazer; passa de 100 passos, o mais velho sai. */
export function guardar(historico: HistoricoDaLinha, antes: LinhaDoTempo): HistoricoDaLinha {
  const passado = [...historico.passado, antes];
  if (passado.length > PASSOS_DO_HISTORICO) passado.splice(0, passado.length - PASSOS_DO_HISTORICO);
  return { passado, futuro: [] };
}

export function desfazer(historico: HistoricoDaLinha, atual: LinhaDoTempo): { historico: HistoricoDaLinha; linha: LinhaDoTempo } | null {
  const linha = historico.passado[historico.passado.length - 1];
  if (!linha) return null;
  return { linha, historico: { passado: historico.passado.slice(0, -1), futuro: [...historico.futuro, atual] } };
}

export function refazer(historico: HistoricoDaLinha, atual: LinhaDoTempo): { historico: HistoricoDaLinha; linha: LinhaDoTempo } | null {
  const linha = historico.futuro[historico.futuro.length - 1];
  if (!linha) return null;
  return { linha, historico: { passado: [...historico.passado, atual], futuro: historico.futuro.slice(0, -1) } };
}

/* ------------------------------------------------------------------------------------------------ o relógio */

/** `m:ss`, como a linha do tempo mostra. Negativo ou que não é número vira 0:00. */
export function relogio(segundos: number): string {
  const total = Number.isFinite(segundos) ? Math.max(0, Math.floor(segundos + 0.0001)) : 0;
  return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, "0")}`;
}

/** O mesmo relógio, mas com `,5` quando o tempo cai no meio segundo (o aparar anda de meio em meio segundo). */
export function relogioFino(segundos: number): string {
  const base = relogio(segundos);
  return Math.abs((segundos % 1) - 0.5) < 0.01 ? `${base},5` : base;
}
