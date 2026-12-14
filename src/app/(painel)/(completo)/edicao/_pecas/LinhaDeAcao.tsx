import { ChevronRight } from "lucide-react";
import Link from "next/link";
import type { ReactNode } from "react";

import styles from "./Pecas.module.css";

type Props = {
  icone: ReactNode;
  titulo: string;
  ajuda?: string;
  href?: string;
  onClick?: () => void;
  /** Preenchido, a linha fica apagada e o motivo aparece escrito embaixo. */
  motivo?: string | null;
};

/** Uma linha que leva a algum lugar: um link (`href`) ou um botão (`onClick`). Sem o que fazer ainda, fica apagada com o motivo. */
export function LinhaDeAcao({ icone, titulo, ajuda, href, onClick, motivo }: Props) {
  const miolo = (
    <>
      <span className={styles.linhaIcone} aria-hidden="true">
        {icone}
      </span>
      <span className={styles.linhaTexto}>
        <strong>{titulo}</strong>
        {ajuda ? <span>{ajuda}</span> : null}
      </span>
      <ChevronRight size={18} strokeWidth={1.5} className={styles.linhaSeta} aria-hidden="true" />
    </>
  );

  if (motivo) {
    return (
      <>
        <button type="button" className={styles.linha} aria-disabled="true">
          {miolo}
        </button>
        <p className={styles.linhaMotivo}>{motivo}</p>
      </>
    );
  }
  if (href) {
    return (
      <Link href={href} className={styles.linha}>
        {miolo}
      </Link>
    );
  }
  return (
    <button type="button" className={styles.linha} onClick={onClick}>
      {miolo}
    </button>
  );
}
