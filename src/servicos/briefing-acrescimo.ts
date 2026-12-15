/**
 * R4 (retorno de 14/12/2026): complemento que só acrescenta texto não pode baixar a nota. O rascunho apaga a avaliação assim que o texto muda, então guardamos dela só a nota e a data, mais o
 * tamanho e a impressão (hash) do texto avaliado: é o que permite saber depois se o texto novo ainda contém o anterior, sem guardar a resposta duas vezes. Funções puras.
 */
import { createHash } from "node:crypto";

import type { AvaliacaoAnterior } from "@/db/schema";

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
  const texto = normalizar(textoAvaliado);
  return { nota, data: agora.toISOString(), tamanho: texto.length, impressao: impressao(texto) };
}

/** O texto novo traz inteiro, em palavras inteiras, o texto que aquela nota avaliou? */
export function contemOTextoAvaliado(textoNovo: string, anterior: AvaliacaoAnterior): boolean {
  const texto = normalizar(textoNovo);
  if (anterior.tamanho === 0) return false;
  for (let inicio = 0; inicio + anterior.tamanho <= texto.length; inicio += 1) {
    const fim = inicio + anterior.tamanho;
    const palavraInteira = (inicio === 0 || texto[inicio - 1] === " ") && (fim === texto.length || texto[fim] === " ");
    if (palavraInteira && impressao(texto.slice(inicio, fim)) === anterior.impressao) return true;
  }
  return false;
}
