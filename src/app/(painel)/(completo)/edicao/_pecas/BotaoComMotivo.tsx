"use client";

import { useId, type ComponentProps } from "react";

import { Botao } from "@/ui/componentes/Botao";

import styles from "./Pecas.module.css";

type Props = Omit<ComponentProps<typeof Botao>, "disabled"> & {
  /** Preenchido, o botão fica apagado e o motivo aparece escrito embaixo dele. Nunca um botão apagado sem dizer por quê. */
  motivo?: string | null;
};

export function BotaoComMotivo({ motivo, carregando, ...resto }: Props) {
  const id = useId();
  const apagado = Boolean(motivo);
  return (
    <>
      <Botao {...resto} carregando={carregando} disabled={apagado ? true : undefined} aria-describedby={apagado ? id : undefined} />
      {apagado ? (
        <p className={styles.motivo} id={id}>
          {motivo}
        </p>
      ) : null}
    </>
  );
}
