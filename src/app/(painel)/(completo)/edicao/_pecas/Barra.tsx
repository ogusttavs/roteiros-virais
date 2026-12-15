import styles from "./Pecas.module.css";

type Props = {
  /** De 0 a 100. */
  valor: number;
  /** O que a barra mede, para o leitor de tela ("Envio do Vídeo 1"). */
  rotulo: string;
};

/** A barra de andamento. Leitor de tela ouve o rótulo e o valor; a cor sozinha não diz nada. */
export function Barra({ valor, rotulo }: Props) {
  const v = Math.max(0, Math.min(100, Math.round(valor)));
  return (
    <span className={styles.barra} role="progressbar" aria-label={rotulo} aria-valuemin={0} aria-valuemax={100} aria-valuenow={v}>
      <i style={{ width: `${v}%` }} />
    </span>
  );
}
