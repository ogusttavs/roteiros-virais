import type { ReactNode } from "react";

import styles from "./Pecas.module.css";

type Props = {
  /** O ícone já pronto (`<CircleAlert size={24} />`): uma função de ícone não atravessa do servidor para o navegador. */
  icone: ReactNode;
  tom?: "neutro" | "erro" | "atencao";
  titulo: string;
  texto: string;
  /** O que fazer agora, em letra menor. */
  detalhe?: string;
  /** A tira vazia ou outra figura que fica acima do ícone. */
  figura?: ReactNode;
  /** `alert` quando é um erro que a pessoa precisa ouvir na hora. */
  papel?: "alert" | "status";
  children?: ReactNode;
};

/** O estado de tela inteira do desenho: vazia, com erro ou "não deu". Sempre diz o que houve e o que fazer; as ações vêm em `children`. */
export function EstadoDeTela({ icone, tom = "neutro", titulo, texto, detalhe, figura, papel, children }: Props) {
  return (
    <section className={styles.estado} role={papel}>
      {figura}
      <span className={[styles.estadoIcone, tom === "erro" ? styles.estadoErro : "", tom === "atencao" ? styles.estadoAtencao : ""].filter(Boolean).join(" ")} aria-hidden="true">
        {icone}
      </span>
      <h2>{titulo}</h2>
      <p>{texto}</p>
      {detalhe ? <p className={styles.detalhe}>{detalhe}</p> : null}
      {children ? <div className={styles.estadoAcoes}>{children}</div> : null}
    </section>
  );
}
