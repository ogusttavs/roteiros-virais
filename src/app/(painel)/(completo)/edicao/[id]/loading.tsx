import { textosEdicaoAba } from "@/textos/edicao-aba";
import { Skeleton } from "@/ui/componentes/Skeleton";

import styles from "./VideoTela.module.css";

/** O esqueleto da tela de um vídeo: o título, o reprodutor e algumas linhas. */
export default function CarregandoOVideo() {
  return (
    <div className={styles.leitura} role="status" aria-busy="true" aria-label={textosEdicaoAba.carregandoVideo}>
      <Skeleton variante="titulo" largura="50%" />
      <Skeleton variante="video" />
      <Skeleton variante="corpo" largura="90%" />
      <Skeleton variante="corpo" largura="70%" />
    </div>
  );
}
