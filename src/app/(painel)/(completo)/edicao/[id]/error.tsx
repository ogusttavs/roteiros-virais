"use client";

import { textosEdicaoAba } from "@/textos/edicao-aba";

import { ErroDeRota } from "../_pecas/ErroDeRota";

/** A tela do vídeo não carregou: o vídeo está guardado, só a tela falhou. */
export default function ErroDoVideo({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  const t = textosEdicaoAba.erroDoVideo;
  return <ErroDeRota erro={error} reset={reset} titulo={t.titulo} texto={t.texto} detalhe={t.detalhe} tentar={t.tentar} voltar={{ rotulo: t.voltar, href: "/edicao" }} />;
}
