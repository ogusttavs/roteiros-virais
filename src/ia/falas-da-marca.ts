/**
 * R12 (retorno de uso real de 14/12/2026), duas coisas que o roteiro fazia e que o código agora reprova sem IA:
 *  1. dizer como se fosse dado da pessoa um número de comentários que é de vídeos de outras ("21 comentários no YouTube falam disso");
 *  2. repetir, de um roteiro para o outro, a mesma frase marcante dela.
 * Funções puras; quem decide onde valem é o verificador (`ia/verificador.ts`).
 */

/** Sem acento, minúsculas, só letras e números separados por um espaço: caixa e pontuação não fazem diferença. */
export function normalizarFala(texto: string): string {
  return texto
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

const POR_EXTENSO = "dois|duas|tres|quatro|cinco|seis|sete|oito|nove|dez|onze|doze|treze|quatorze|catorze|quinze|dezesseis|dezessete|dezoito|dezenove|vinte";

/**
 * O que é dado de vídeos de outras pessoas dito como se fosse dela: "N comentários" e "N pessoas comentaram" (algarismo, ou por extenso de dois a vinte, com "mil") e "nos comentários de
 * vídeo(s)" ou "dos vídeos". "Nos comentários do vídeo", no singular, fica de fora de propósito (decisão do Arquiteto, 15/12/2026): é chamada final comum.
 */
const QUANTOS = String.raw`(?:(?:\d+|${POR_EXTENSO})(?: mil)?)`;
const CITACAO_DE_COMENTARIOS = new RegExp(String.raw`\b${QUANTOS} comentarios\b|\b(?:${QUANTOS}|mil) pessoas comentaram\b|\bnos comentarios (?:de videos?|dos videos)\b`);

/** O trecho achado (já normalizado), ou nulo. */
export function acharCitacaoDeComentarios(texto: string): string | null {
  return CITACAO_DE_COMENTARIOS.exec(normalizarFala(texto))?.[0] ?? null;
}

/** Uma frase dela com menos palavras que isto é jeito de falar ("olha só"), não assinatura: não entra na memória nem reprova. */
export const MINIMO_DE_PALAVRAS_DA_FRASE = 3;

export function fraseContaComoAssinatura(frase: string): boolean {
  return normalizarFala(frase).split(" ").filter(Boolean).length >= MINIMO_DE_PALAVRAS_DA_FRASE;
}

/** As frases (como foram escritas) que aparecem no texto, comparadas por palavras inteiras. */
export function frasesQueAparecem(texto: string, frases: readonly string[]): string[] {
  const alvo = ` ${normalizarFala(texto)} `;
  return frases.filter((frase) => fraseContaComoAssinatura(frase) && alvo.includes(` ${normalizarFala(frase)} `));
}
