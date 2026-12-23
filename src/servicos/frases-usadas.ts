/**
 * R12: a memória das frases dela. Lê os roteiros da marca dos últimos 7 dias (`roteiros`; as versões não escolhidas ficam em `versoes_do_roteiro` e não contam) e devolve quais das frases do
 * perfil (`frasesDaFala`) já saíram neles. Sem tabela nova: o que foi dito está nos próprios roteiros. Toda leitura é da marca passada, que é a da sessão.
 */
import { and, eq, gte } from "drizzle-orm";

import { db } from "@/db";
import { clientes, roteiros } from "@/db/schema";
import { fraseContaComoAssinatura, frasesQueAparecem } from "@/ia/falas-da-marca";

export const DIAS_DA_MEMORIA_DE_FRASES = 7;

/** Todos os textos de um conteúdo guardado, menos `porQueAssim` (é explicação para a pessoa, não fala). */
function textosDoConteudo(valor: unknown): string[] {
  if (typeof valor === "string") return [valor];
  if (Array.isArray(valor)) return valor.flatMap(textosDoConteudo);
  if (valor && typeof valor === "object") return Object.entries(valor).flatMap(([chave, v]) => (chave === "porQueAssim" ? [] : textosDoConteudo(v)));
  return [];
}

/**
 * `pedido` é o que a PESSOA escreveu neste pedido (tema, observação, momento, objetivo): a frase que ela mesma pediu para falar não entra na lista, senão o roteiro seria reprovado por fazer o
 * que ela mandou.
 */
export async function frasesUsadasDaMarca(clienteId: number, frasesDaFala: readonly string[], pedido: readonly (string | null | undefined)[] = [], agora: Date = new Date()): Promise<string[]> {
  const pedidas = new Set(frasesQueAparecem(pedido.filter(Boolean).join(" . "), frasesDaFala));
  const ouvidas = [...new Set(frasesDaFala)].filter((frase) => !pedidas.has(frase));
  if (ouvidas.length === 0) return [];
  // O nome da marca e as chamadas para agir se repetem de propósito: frase assim não entra na lista.
  const [marca] = await db().select({ nome: clientes.nome }).from(clientes).where(eq(clientes.id, clienteId));
  const candidatas = ouvidas.filter((frase) => fraseContaComoAssinatura(frase, marca?.nome));
  if (candidatas.length === 0) return [];
  const desde = new Date(agora.getTime() - DIAS_DA_MEMORIA_DE_FRASES * 24 * 60 * 60 * 1000);
  const linhas = await db()
    .select({ conteudo: roteiros.conteudo })
    .from(roteiros)
    .where(and(eq(roteiros.clienteId, clienteId), gte(roteiros.criadoEm, desde)));
  // Um texto por vez: a frase não pode ser montada com o fim de um campo e o começo do outro.
  const textos = linhas.flatMap((l) => textosDoConteudo(l.conteudo));
  return candidatas.filter((frase) => textos.some((texto) => frasesQueAparecem(texto, [frase]).length > 0));
}
