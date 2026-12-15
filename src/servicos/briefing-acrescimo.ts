/**
 * R4 (retorno de 14/12/2026): complemento que só acrescenta texto não pode baixar a nota. O rascunho apaga a avaliação assim que o texto muda, então guardamos dela só a nota e a data, mais o
 * tamanho e a impressão (hash) do texto avaliado: é o que permite saber depois se o texto novo ainda contém o anterior, sem guardar a resposta duas vezes. Funções puras.
 */
import { createHash } from "node:crypto";

import { MAXIMO_DE_CARACTERES_DA_RESPOSTA } from "@/config/briefing";
import type { AvaliacaoAnterior } from "@/db/schema";
import { logger } from "@/lib/log";

/**
 * Acima disto a comparação não roda (achado da segurança no R4): ela calcula um hash por começo de palavra, no processo web, e um texto de 1 MB prenderia todas as marcas por dezenas de
 * segundos. Não limita o que a pessoa escreve: o texto grande só não herda a nota anterior.
 */
export const MAXIMO_DE_CARACTERES_COMPARADOS = MAXIMO_DE_CARACTERES_DA_RESPOSTA;

function grandeDemais(texto: string): boolean {
  if (texto.length <= MAXIMO_DE_CARACTERES_COMPARADOS) return false;
  logger.warn({ caracteres: texto.length }, "briefing: resposta grande demais para comparar com a avaliada; vale como texto novo");
  return true;
}

/** Sem acento, minúsculas e pontuação: corrigir um ponto ou um acento não deixa de ser acréscimo. */
function normalizar(texto: string): string {
  return texto
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

const impressao = (texto: string) => createHash("sha256").update(texto).digest("hex");

export function registroDaAvaliacao(nota: number, textoAvaliado: string, agora: Date = new Date()): AvaliacaoAnterior {
  // Texto avaliado grande demais: a reserva fica com tamanho zero, que nunca casa.
  const texto = grandeDemais(textoAvaliado) ? "" : normalizar(textoAvaliado);
  return { nota, data: agora.toISOString(), tamanho: texto.length, impressao: impressao(texto) };
}

/** O texto novo traz inteiro, em palavras inteiras, o texto que aquela nota avaliou? */
export function contemOTextoAvaliado(textoNovo: string, anterior: AvaliacaoAnterior): boolean {
  if (anterior.tamanho === 0 || grandeDemais(textoNovo)) return false;
  const texto = normalizar(textoNovo);
  for (let inicio = 0; inicio + anterior.tamanho <= texto.length; inicio += 1) {
    const fim = inicio + anterior.tamanho;
    const palavraInteira = (inicio === 0 || texto[inicio - 1] === " ") && (fim === texto.length || texto[fim] === " ");
    if (palavraInteira && impressao(texto.slice(inicio, fim)) === anterior.impressao) return true;
  }
  return false;
}
