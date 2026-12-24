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

/** Os trechos achados (já normalizados), na ordem em que aparecem. */
function citacoesDeComentarios(texto: string): string[] {
  return [...normalizarFala(texto).matchAll(new RegExp(CITACAO_DE_COMENTARIOS, "g"))].map((m) => m[0]);
}

/**
 * O primeiro trecho achado (já normalizado), ou nulo. `pedidoDaPessoa` é o que ELA escreveu neste pedido (tema, observação, momento, objetivo): o trecho que já está lá é dado dela ("recebi 10 comentários
 * dos meus pacientes"), então não reprova, como a frase repetida que ela mesma pediu (`servicos/frases-usadas.ts`). Só vale o mesmo trecho, com o mesmo número: um número que ela não escreveu continua reprovando.
 */
export function acharCitacaoDeComentarios(texto: string, pedidoDaPessoa: readonly (string | null | undefined)[] = []): string | null {
  // Campo por campo: juntar os campos criaria um trecho ("10" no fim de um, "comentários" no começo de outro) que ela não escreveu junto, porque a normalização apaga o ponto entre eles.
  const dela = new Set(pedidoDaPessoa.flatMap((campo) => (campo ? citacoesDeComentarios(campo) : [])));
  return citacoesDeComentarios(texto).find((c) => !dela.has(c)) ?? null;
}

/** Uma frase dela com menos palavras que isto é jeito de falar ("olha só"), não assinatura: não entra na memória nem reprova. */
export const MINIMO_DE_PALAVRAS_DA_FRASE = 5;

/** Chamada para agir (já normalizada): é para repetir de um vídeo para o outro, então nunca conta como frase marcante. */
const CHAMADA = new RegExp(
  String.raw`\b(?:${[
    "me chama",
    "me manda",
    "(?:chama|chame) (?:no|na|a gente)",
    "(?:manda|mande) (?:uma )?mensagem",
    "(?:na|da) (?:minha |nossa )?bio",
    "whatsapp|whats|zap|direct|inbox",
    "(?:comenta|comente) (?:aqui|abaixo|embaixo|nos comentarios)",
    "(?:compartilha|compartilhe) (?:com quem|esse|este|o video)",
    "(?:segue|siga) (?:a gente|o perfil|a pagina|para mais|pra mais)",
    "(?:salva|salve|curte|curta) (?:esse|este|o) (?:video|post)",
    "(?:marca|marque) (?:um amigo|alguem)",
    "clica|clique|agende",
    "se inscreve|inscreva se",
  ].join("|")})\b`,
);

/** Cinco palavras ou mais, sem ser chamada para agir e sem o nome da marca (os dois se repetem de propósito). */
export function fraseContaComoAssinatura(frase: string, nomeDaMarca?: string | null): boolean {
  const normal = normalizarFala(frase);
  if (normal.split(" ").filter(Boolean).length < MINIMO_DE_PALAVRAS_DA_FRASE || CHAMADA.test(normal)) return false;
  const marca = normalizarFala(nomeDaMarca ?? "");
  return marca === "" || !` ${normal} `.includes(` ${marca} `);
}

/** As frases (como foram escritas) que aparecem no texto, comparadas por palavras inteiras. */
export function frasesQueAparecem(texto: string, frases: readonly string[]): string[] {
  const alvo = ` ${normalizarFala(texto)} `;
  return frases.filter((frase) => fraseContaComoAssinatura(frase) && alvo.includes(` ${normalizarFala(frase)} `));
}
