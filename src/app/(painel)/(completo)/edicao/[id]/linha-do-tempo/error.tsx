"use client";

import { useParams } from "next/navigation";

import { textosEdicaoAba } from "@/textos/edicao-aba";

import { ErroDeRota } from "../../_pecas/ErroDeRota";

import { Camada } from "./Camada";
import styles from "./LinhaDoTempoTela.module.css";

/** A linha do tempo não abriu: o vídeo está guardado, só a linha não carregou, e o pedido por texto continua valendo. */
export default function ErroDaLinhaDoTempo({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  const { id } = useParams<{ id: string }>();
  const t = textosEdicaoAba.linha.erro;
  const voltarHref = `/edicao/${encodeURIComponent(id)}`;
  return (
    <Camada voltar={{ href: voltarHref }}>
      <div className={styles.estadoCentro}>
        <ErroDeRota erro={error} reset={reset} titulo={t.titulo} texto={t.texto} detalhe={t.detalhe} tentar={t.tentar} voltar={{ rotulo: t.voltar, href: voltarHref }} />
      </div>
    </Camada>
  );
}
