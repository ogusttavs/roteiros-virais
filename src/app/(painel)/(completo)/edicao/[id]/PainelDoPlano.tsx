"use client";

import { useId } from "react";

import type { PlanoDeCortes } from "@/servicos/edicao-aba/contrato";
import { textosEdicaoAba } from "@/textos/edicao-aba";

import { LegendaDaTira, Tira, TiraVazia } from "../_pecas/Tira";

import styles from "./VideoTela.module.css";

type Props = {
  plano: PlanoDeCortes | null;
  /** A Espera diz "O plano de cortes" e mostra a tira vazia antes de existir; a Entrega diz "De onde veio cada trecho" e só aparece com o plano. */
  momento: "espera" | "entrega";
};

/** O painel da tira de cortes: de onde veio cada trecho, com o número do vídeo escrito em cada um. */
export function PainelDoPlano({ plano, momento }: Props) {
  const id = useId();
  const t = textosEdicaoAba.espera.plano;
  if (!plano && momento === "entrega") return null;
  const trechos = plano?.trechos.map((x) => ({ video: x.video, duracao: x.duracaoS })) ?? [];
  const total = Math.round(trechos.reduce((soma, x) => soma + x.duracao, 0));
  return (
    <section className={styles.painelTira} aria-labelledby={id}>
      <h2 className={styles.secaoTitulo} id={id}>
        {momento === "entrega" ? textosEdicaoAba.entrega.tira.titulo : t.titulo}
      </h2>
      {plano ? (
        <>
          <Tira trechos={trechos} alta={momento === "entrega"} />
          <LegendaDaTira videos={trechos.map((x) => x.video)} />
          {momento === "espera" ? <p className={styles.ajuda}>{t.cheio(trechos.length, total)}</p> : null}
        </>
      ) : (
        <>
          <TiraVazia />
          <p className={styles.ajuda}>{t.vazio}</p>
        </>
      )}
    </section>
  );
}
