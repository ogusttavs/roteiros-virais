import { CircleAlert, CircleCheck, Info, TriangleAlert } from "lucide-react";
import type { ReactNode } from "react";

import styles from "./Pecas.module.css";

const ICONE = { info: Info, erro: CircleAlert, atencao: TriangleAlert, positivo: CircleCheck } as const;
const ESTILO = { info: "", erro: styles.avisoErro, atencao: styles.avisoAtencao, positivo: styles.avisoPositivo } as const;

type Props = {
  tom?: keyof typeof ICONE;
  titulo?: string;
  /** `alert` para o que a pessoa precisa ouvir na hora (um erro); `status` para o que só informa. */
  papel?: "alert" | "status";
  children?: ReactNode;
};

/** A caixa de aviso: ícone, título curto e o texto. O ícone e o texto dizem o tom, a cor só reforça. */
export function Aviso({ tom = "info", titulo, papel, children }: Props) {
  const Icone = ICONE[tom];
  return (
    <div className={[styles.aviso, ESTILO[tom]].filter(Boolean).join(" ")} role={papel}>
      <Icone size={20} strokeWidth={1.5} aria-hidden="true" />
      <div className={styles.avisoTexto}>
        {titulo ? <strong>{titulo}</strong> : null}
        {children ? typeof children === "string" ? <p>{children}</p> : children : null}
      </div>
    </div>
  );
}
