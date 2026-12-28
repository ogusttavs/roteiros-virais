import Link from "next/link";
import type { MouseEvent } from "react";

import { textosRoteiro } from "@/textos/roteiro";

import styles from "./VersaoAnterior.module.css";

type Props = {
  id: number;
  /** O mesmo toque da lista de Versões (`irParaVersao`): não deixa uma edição não salva se perder. */
  aoTocar: (evento: MouseEvent<HTMLAnchorElement>, id: number) => void;
};

/** Retorno de 14/12, item 6: o caminho de volta, junto do "Refeito porque". */
export function VersaoAnterior({ id, aoTocar }: Props) {
  return (
    <Link href={`/roteiros/${id}`} onClick={(evento) => aoTocar(evento, id)} className={styles.link}>
      {textosRoteiro.reprovar.verVersaoAnterior}
    </Link>
  );
}
