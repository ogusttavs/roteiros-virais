"use client";

import { textosEdicaoAba } from "@/textos/edicao-aba";

import { ErroDeRota } from "./_pecas/ErroDeRota";

/** A Biblioteca não carregou: diz que os vídeos estão guardados e oferece tentar de novo. */
export default function ErroDaBiblioteca({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  const t = textosEdicaoAba.biblioteca.erro;
  return <ErroDeRota erro={error} reset={reset} titulo={t.titulo} texto={t.texto} detalhe={t.detalhe} tentar={t.tentar} />;
}
