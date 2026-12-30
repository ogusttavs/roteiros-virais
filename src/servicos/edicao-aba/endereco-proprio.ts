/**
 * Os endereços que o serviço devolve (a prévia, o vídeo final, a legenda e a capa) entram no HTML da página, em `<video src>`, `<a href>` e `<img src>`. O exemplo não devolve nenhum (todos `null`), mas o
 * serviço de verdade vai devolver rotas do próprio painel, e esta é a segunda trava: só passa um CAMINHO DO PRÓPRIO SITE, nunca um endereço de fora e nunca um que o navegador entenda como código.
 *
 * O que fica de fora, e por quê:
 *  - `javascript:`, `data:`, `https://outro.com`: não começam por uma barra;
 *  - `//outro.com`: o navegador lê como outro site, com o protocolo da página;
 *  - `/\outro.com`: para o navegador a barra invertida é uma barra, então isto é `//outro.com`;
 *  - tabulação, quebra de linha e espaço: o navegador tira a tabulação e a quebra de linha do meio do endereço antes de lê-lo, então `/<tabulação>/outro.com` viraria `//outro.com`. Nenhum caractere de
 *    controle entra, nem o espaço.
 *
 * Um endereço que não passa vira `null`, e a tela cai no estado "sem arquivo": a falha é para o lado seguro.
 */
export function enderecoDaPropriaOrigem(valor: unknown): string | null {
  if (typeof valor !== "string" || valor === "") return null;
  for (const letra of valor) {
    const codigo = letra.codePointAt(0) ?? 0;
    if (codigo <= 0x20 || codigo === 0x7f) return null;
  }
  if (valor[0] !== "/" || valor[1] === "/" || valor[1] === "\\") return null;
  return valor;
}
