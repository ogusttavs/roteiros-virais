"use client";

import { useId } from "react";

import styles from "./Capa.module.css";

const VOLTA = 150.8; // o perímetro do círculo de raio 24

/**
 * O anel de andamento (0 a 100). Sem número (`valor` nulo) fica a um quarto e gira, para dizer "está andando" sem inventar uma porcentagem.
 * O degradê leva um id próprio (`useId`): uma tela com vários anéis não repete id.
 */
export function Anel({ valor, pequeno = false }: { valor: number | null; pequeno?: boolean }) {
  const id = useId().replace(/:/g, "");
  const falta = valor === null ? 75 : Math.max(0, Math.min(100, 100 - valor));
  return (
    <svg className={[styles.anel, valor === null ? styles.gira : "", pequeno ? styles.anelPequeno : ""].filter(Boolean).join(" ")} viewBox="0 0 56 56" aria-hidden="true" focusable="false">
      <defs>
        <linearGradient id={id} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" style={{ stopColor: "var(--luz-a)" }} />
          <stop offset="1" style={{ stopColor: "var(--luz-b)" }} />
        </linearGradient>
      </defs>
      <circle className={styles.trilho} cx="28" cy="28" r="24" />
      <circle className={styles.prog} cx="28" cy="28" r="24" stroke={`url(#${id})`} strokeDasharray={VOLTA} strokeDashoffset={(VOLTA * falta) / 100} />
    </svg>
  );
}
