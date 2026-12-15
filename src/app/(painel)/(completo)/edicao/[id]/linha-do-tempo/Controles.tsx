"use client";

import { Pause, Play, Redo2, Undo2 } from "lucide-react";

import { relogio } from "@/servicos/edicao-aba/operacoes-da-linha";
import { textosEdicaoAba } from "@/textos/edicao-aba";

import styles from "./LinhaDoTempoTela.module.css";

type Props = {
  tocando: boolean;
  agulha: number;
  total: number;
  podeDesfazer: boolean;
  podeRefazer: boolean;
  aoTocar: () => void;
  aoLevarAgulha: (segundos: number) => void;
  aoDesfazer: () => void;
  aoRefazer: () => void;
};

/** A faixa de comandos: tocar ou pausar, a hora, o controle que leva a linha vertical, o fim, desfazer e refazer. Todos com alvo de 44 px. */
export function Controles({ tocando, agulha, total, podeDesfazer, podeRefazer, aoTocar, aoLevarAgulha, aoDesfazer, aoRefazer }: Props) {
  const t = textosEdicaoAba.linha.reprodutor;
  const agora = relogio(agulha);
  const fim = relogio(total);
  return (
    <div className={styles.reprodutor}>
      <button type="button" className={styles.botaoIcone} aria-label={tocando ? t.pausar : t.tocar} onClick={aoTocar}>
        {tocando ? <Pause size={22} strokeWidth={1.5} aria-hidden="true" /> : <Play size={22} strokeWidth={1.5} aria-hidden="true" />}
      </button>
      <span className={styles.tempo}>{agora}</span>
      <input
        className={styles.scrub}
        type="range"
        min={0}
        max={total}
        step={0.5}
        value={agulha}
        aria-label={t.posicao}
        aria-valuetext={t.valor(agora, fim)}
        onChange={(e) => aoLevarAgulha(Number(e.target.value))}
      />
      <span className={[styles.tempo, styles.tempoFim].join(" ")}>{fim}</span>
      <button type="button" className={styles.botaoIcone} aria-label={t.desfazer} aria-disabled={!podeDesfazer} onClick={() => (podeDesfazer ? aoDesfazer() : undefined)}>
        <Undo2 size={22} strokeWidth={1.5} aria-hidden="true" />
      </button>
      <button type="button" className={styles.botaoIcone} aria-label={t.refazer} aria-disabled={!podeRefazer} onClick={() => (podeRefazer ? aoRefazer() : undefined)}>
        <Redo2 size={22} strokeWidth={1.5} aria-hidden="true" />
      </button>
    </div>
  );
}
