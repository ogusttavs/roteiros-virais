/**
 * A parte pura da linha do tempo da aba Edição: a duração, a conferência de uma linha que a pessoa mexeu e a tira de cortes que sai dela. Sem rede, sem banco, sem DOM: o navegador e o servidor usam
 * as mesmas contas. O formato é o de `contrato.ts` (nomes e unidades da timeline do editor, tudo em segundos).
 *
 * `validarLinha` é a ÚNICA conferência: o exemplo a usa ao gravar e a implementação de verdade deve usá-la antes de gravar, porque a linha chega do navegador e o servidor não confia no que a tela fez.
 */
import type { ClipeDaLinha, LinhaDoTempo, PlanoDeCortes } from "./contrato";
import { LIMITES_DA_ABA } from "./limites";

/** A diferença de tempo que as contas toleram (1 milésimo): vem de arredondar segundos em texto, não de erro de edição. É a do esquema do editor. */
export const TOLERANCIA_DE_TEMPO_S = 1e-3;
const COR_HEX = /^#[0-9a-fA-F]{6}$/;
const POSICOES = ["topo", "meio", "base"] as const;

function ehNumero(valor: unknown): valor is number {
  return typeof valor === "number" && Number.isFinite(valor);
}

/** Quanto dura o vídeo da linha: a soma de (saída menos entrada) de cada trecho. */
export function duracaoDaLinha(linha: LinhaDoTempo): number {
  return linha.clipes.reduce((total, c) => total + (c.saida - c.entrada), 0);
}

/** O começo de cada trecho na linha: o fim do anterior. */
export function iniciosDosTrechos(clipes: ClipeDaLinha[]): number[] {
  let cursor = 0;
  return clipes.map((c) => {
    const inicio = cursor;
    cursor += c.saida - c.entrada;
    return inicio;
  });
}

/**
 * Confere uma linha. Devolve a razão em uma frase curta (para o registro, nunca para a pessoa) ou `null` quando ela fecha. Não confia em nada: a linha pode vir de qualquer lugar.
 * Cada trecho cabe no vídeo de origem e a soma dos trechos cabe no teto de duração do vídeo final (`LIMITES_DA_ABA.duracaoTotalMaxS`).
 */
export function validarLinha(linha: LinhaDoTempo): string | null {
  if (!linha || typeof linha !== "object") return "a linha não é um objeto";
  if (!Array.isArray(linha.fontes) || !Array.isArray(linha.clipes)) return "faltam os vídeos de origem ou os trechos";
  if (linha.clipes.length === 0) return "a linha não tem nenhum trecho";
  if (linha.clipes.length > LIMITES_DA_ABA.trechosMax) return `a linha tem trechos demais (mais de ${LIMITES_DA_ABA.trechosMax})`;

  const fontes = new Map(linha.fontes.map((f) => [f.id, f]));
  const vistos = new Set<string>();
  let cursor = 0;
  for (const [i, c] of linha.clipes.entries()) {
    const nome = `o trecho ${i + 1}`;
    if (!c || typeof c !== "object") return `${nome} não é um objeto`;
    if (typeof c.id !== "string" || c.id === "") return `${nome} não tem id`;
    if (vistos.has(c.id)) return `${nome} repete o id ${c.id}`;
    vistos.add(c.id);
    const fonte = fontes.get(c.fonte);
    if (!fonte) return `${nome} aponta para um vídeo que não existe`;
    if (![c.entrada, c.saida, c.inicio, c.volume].every(ehNumero)) return `${nome} tem um número que não é número`;
    if (c.entrada < 0) return `${nome} começa antes do vídeo de origem`;
    if (c.saida > fonte.duracao + TOLERANCIA_DE_TEMPO_S) return `${nome} passa do fim do vídeo de origem`;
    if (c.saida - c.entrada < LIMITES_DA_ABA.trechoMinimoS - TOLERANCIA_DE_TEMPO_S) return `${nome} tem menos de ${LIMITES_DA_ABA.trechoMinimoS} segundo`;
    if (Math.abs(c.inicio - cursor) > TOLERANCIA_DE_TEMPO_S) return `${nome} não começa onde o anterior termina`;
    if (c.volume < 0 || c.volume > 4) return `${nome} tem volume fora de 0 a 4`;
    if (typeof c.mudo !== "boolean") return `${nome} não diz se está mudo`;
    if (typeof c.legenda !== "string" || c.legenda.length > LIMITES_DA_ABA.legendaDoTrechoMaxCaracteres) return `a legenda do trecho ${i + 1} passa de ${LIMITES_DA_ABA.legendaDoTrechoMaxCaracteres} letras`;
    cursor += c.saida - c.entrada;
  }
  // A soma dos trechos é a duração do vídeo final. Nenhum trecho passa dos 180 segundos de um vídeo de origem, mas 200 trechos iguais somariam horas, e o render é um só para todas as marcas.
  if (cursor > LIMITES_DA_ABA.duracaoTotalMaxS + TOLERANCIA_DE_TEMPO_S) return `a linha dura mais de ${LIMITES_DA_ABA.duracaoTotalMaxS} segundos`;

  const e = linha.estiloDaLegenda;
  if (!e || typeof e !== "object") return "falta o estilo da legenda";
  if (!ehNumero(e.tamanho) || e.tamanho <= 0 || e.tamanho > 1000) return "o tamanho da legenda não cabe";
  if (typeof e.cor !== "string" || !COR_HEX.test(e.cor)) return "a cor da legenda não é #RRGGBB";
  if (typeof e.caixaAlta !== "boolean") return "falta dizer se a legenda é em letras grandes";
  if (!e.posicao || !POSICOES.includes(e.posicao.vertical)) return "a posição da legenda não existe";
  return null;
}

/** A tira de cortes de uma linha: um trecho por clipe, com o número do vídeo de onde veio. Os vídeos de origem seguem a ordem em que a pessoa mandou. */
export function planoDaLinha(linha: LinhaDoTempo): PlanoDeCortes {
  const numeroDe = new Map(linha.fontes.map((f) => [f.id, f.numero]));
  return {
    videos: linha.fontes.map((f) => ({ numero: f.numero, duracaoS: f.duracao, capaUrl: f.capaUrl })),
    trechos: linha.clipes.map((c) => ({ video: numeroDe.get(c.fonte) ?? 0, duracaoS: c.saida - c.entrada })),
  };
}
