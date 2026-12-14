import Link from "next/link";

import { estadoAindaAnda } from "@/servicos/edicao-aba/biblioteca";
import type { VideoNaLista } from "@/servicos/edicao-aba/contrato";
import { textosEdicaoAba } from "@/textos/edicao-aba";
import { linhaDoCartao } from "@/textos/edicao-aba-cartao";
import { duracaoCurta, duracaoFalada } from "@/textos/edicao-aba-tempo";

import { AndamentoNaCapa, Capa, DuracaoNaCapa, Selo } from "./_pecas/Capa";
import { corDaCapa } from "./_pecas/capa-cor";
import styles from "./BibliotecaTela.module.css";

/**
 * O cartão de um vídeo na Biblioteca: a capa com o selo de estado (ícone e palavra), o nome e uma linha do que está acontecendo.
 * O nome que o leitor de tela lê é uma frase só: "Título. Estado. Linha. Duração." (o desenho, "card a11y").
 */
export function CartaoDoVideo({ video, agora }: { video: VideoNaLista; agora: string }) {
  const linha = linhaDoCartao(video, agora);
  const anda = estadoAindaAnda(video.estado);
  const falada = video.duracaoS ? duracaoFalada(video.duracaoS) : "";
  return (
    <Link href={`/edicao/${encodeURIComponent(video.id)}`} className={styles.cartao} aria-label={textosEdicaoAba.biblioteca.cartao.nome(video.titulo, video.estado, linha, falada)}>
      <Capa capaUrl={video.capaUrl} cor={corDaCapa(video.id)}>
        {anda ? <AndamentoNaCapa progresso={video.estado === "enviando" ? video.progresso : null} texto={linha} /> : null}
        <Selo estado={video.estado} />
        {!anda && video.duracaoS ? <DuracaoNaCapa texto={duracaoCurta(video.duracaoS)} /> : null}
      </Capa>
      <span className={styles.nome} aria-hidden="true">
        {video.titulo}
      </span>
      <span className={styles.situacao} aria-hidden="true">
        {linha}
      </span>
    </Link>
  );
}
