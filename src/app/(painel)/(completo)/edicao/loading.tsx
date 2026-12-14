import { textosEdicaoAba } from "@/textos/edicao-aba";
import { Skeleton } from "@/ui/componentes/Skeleton";

import styles from "./BibliotecaTela.module.css";

/** O esqueleto da Biblioteca: o título, a fileira de filtros e quatro cartões de vídeo. */
export default function CarregandoABiblioteca() {
  return (
    <div className={styles.biblioteca} role="status" aria-busy="true" aria-label={textosEdicaoAba.biblioteca.carregando}>
      <div className={styles.topo}>
        <Skeleton variante="titulo" largura="40%" />
      </div>
      <Skeleton variante="corpo" largura="80%" />
      <div className={styles.grade}>
        {[0, 1, 2, 3].map((i) => (
          <div key={i} className={styles.cartaoCarregando}>
            <Skeleton variante="video" />
            <Skeleton variante="corpo" largura="80%" />
          </div>
        ))}
      </div>
    </div>
  );
}
