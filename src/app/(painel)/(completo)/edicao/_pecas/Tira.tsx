import type { CSSProperties } from "react";

import { textosEdicaoAba } from "@/textos/edicao-aba";

import type { CorDaCapa } from "./capa-cor";
import cores from "./cores.module.css";
import styles from "./Tira.module.css";

export type TrechoDaTira = { video: number; duracao: number };

/** O vídeo 1 é a cor 1, o 2 a cor 2, e do 5 em diante as cores voltam. O número escrito no trecho é o que vale. */
export function corDoVideo(numero: number): CorDaCapa {
  return ((((Math.max(1, Math.floor(numero)) - 1) % 4) + 1) as CorDaCapa);
}

function larguraDe(duracao: number): CSSProperties {
  return { "--d": Math.max(0.5, duracao) } as CSSProperties;
}

type Props = {
  trechos: TrechoDaTira[];
  alta?: boolean;
};

/** A tira de cortes. É uma imagem para o leitor de tela: ele ouve o resumo ("3 trechos, 45 segundos"), não cada pedaço. */
export function Tira({ trechos, alta = false }: Props) {
  const total = Math.round(trechos.reduce((soma, t) => soma + t.duracao, 0));
  return (
    <div className={[styles.tira, alta ? styles.alta : ""].filter(Boolean).join(" ")} role="img" aria-label={textosEdicaoAba.entrega.tira.resumo(trechos.length, total)}>
      {trechos.map((t, i) => (
        <i key={i} className={[styles.trecho, cores[`cor${corDoVideo(t.video)}`]].join(" ")} style={larguraDe(t.duracao)}>
          <b>{t.video}</b>
        </i>
      ))}
    </div>
  );
}

/** A tira antes de haver cortes: só o contorno. */
export function TiraVazia() {
  return (
    <div className={[styles.tira, styles.vazia].join(" ")} aria-hidden="true">
      <i style={{ "--d": 2 } as CSSProperties} />
      <i style={{ "--d": 1 } as CSSProperties} />
      <i style={{ "--d": 3 } as CSSProperties} />
      <i style={{ "--d": 1.5 } as CSSProperties} />
    </div>
  );
}

/** "Vídeo 1, Vídeo 2": de qual vídeo é cada cor. Fica ao lado da tira, como texto. */
export function LegendaDaTira({ videos }: { videos: number[] }) {
  const unicos = [...new Set(videos)].sort((a, b) => a - b);
  return (
    <div className={styles.legenda}>
      {unicos.map((n) => (
        <span key={n}>
          <i className={cores[`cor${corDoVideo(n)}`]} aria-hidden="true" />
          {textosEdicaoAba.entrega.tira.video(n)}
        </span>
      ))}
    </div>
  );
}
