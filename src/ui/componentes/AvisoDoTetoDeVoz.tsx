import { Info } from "lucide-react";

import styles from "./AvisoDoTetoDeVoz.module.css";

/**
 * O teto do dia de gravação de voz dito pela rota de transcrição (429 `teto_diario`): a frase é a do servidor. Aviso calmo, nunca erro do campo, ao lado de onde se grava; `alert` para o leitor
 * de tela anunciar na hora em que aparece.
 */
export function AvisoDoTetoDeVoz({ frase }: { frase: string | null | undefined }) {
  if (!frase) return null;
  return (
    <p className={styles.aviso} role="alert">
      <Info size={16} strokeWidth={1.75} aria-hidden="true" />
      <span>{frase}</span>
    </p>
  );
}
