"use client";

import { VolumeX } from "lucide-react";
import { useEffect, useRef, type CSSProperties } from "react";

import type { ClipeDaLinha, FonteDaLinha, LinhaDoTempo } from "@/servicos/edicao-aba/contrato";
import { duracaoDaLinha, iniciosDosTrechos } from "@/servicos/edicao-aba/linha-do-tempo";
import { relogio } from "@/servicos/edicao-aba/operacoes-da-linha";
import { textosEdicaoAba } from "@/textos/edicao-aba";

import cores from "../../_pecas/cores.module.css";
import { corDoVideo } from "../../_pecas/Tira";

import styles from "./LinhaDoTempoTela.module.css";

/** Espaço antes do primeiro trecho e depois do último, em pixels, para as alças de aparar caberem. */
const FOLGA = 24;

/** Quantos pixels vale um segundo, nos níveis do zoom (Afastar e Aproximar). O menor trecho (1 s) só passa de 44 px de largura no último nível. */
export const NIVEIS_DO_ZOOM = [13, 26, 52, 104] as const;
export const ZOOM_PADRAO = 1;

type Props = {
  linha: LinhaDoTempo;
  escolhido: number;
  agulha: number;
  /** Quantos pixels vale um segundo agora. */
  px: number;
  aoEscolher: (indice: number) => void;
  aoAbrirAparar: () => void;
  aoAbrirLegenda: (indice: number) => void;
};

function fonteDe(linha: LinhaDoTempo, clipe: ClipeDaLinha): FonteDaLinha | undefined {
  return linha.fontes.find((f) => f.id === clipe.fonte);
}

function semSomNo(linha: LinhaDoTempo, clipe: ClipeDaLinha): boolean {
  return clipe.mudo || fonteDe(linha, clipe)?.temAudio === false;
}

/** As barrinhas do som de um trecho: um desenho para dar a ideia de onde há som, sempre o mesmo para o mesmo trecho. Trecho sem som: uma linha tracejada. */
function Onda({ largura, esquerda, indice, semSom }: { largura: number; esquerda: number; indice: number; semSom: boolean }) {
  if (semSom) return <span className={styles.ondaVazia} style={{ left: esquerda, width: largura }} />;
  const quantas = Math.max(2, Math.floor(largura / 5));
  return (
    <svg className={styles.onda} style={{ left: esquerda, width: largura }} viewBox={`0 0 ${largura} 36`} preserveAspectRatio="none" aria-hidden="true" focusable="false">
      {Array.from({ length: quantas }, (_, k) => {
        const altura = 5 + ((k * 37 + indice * 11) % 19);
        return <rect key={k} x={k * 5} y={18 - altura / 2} width={3} height={altura} rx={1.5} />;
      })}
    </svg>
  );
}

/**
 * As três faixas (cortes, legenda e som), com a régua em cima e a linha vertical por cima de tudo. Rola de lado, e a faixa anda atrás da linha vertical quando ela sai da área à vista.
 * Cada trecho é um botão (escolhe); o escolhido ganha as alças, que abrem o Aparar. Cada gesto de arrastar do editor tem um botão no painel de ferramentas.
 */
export function Trilhas({ linha, escolhido, agulha, px, aoEscolher, aoAbrirAparar, aoAbrirLegenda }: Props) {
  const t = textosEdicaoAba.linha.trilhas;
  const fiosRef = useRef<HTMLDivElement>(null);
  const inicios = iniciosDosTrechos(linha.clipes);
  const total = duracaoDaLinha(linha);
  const larguraTotal = Math.round(FOLGA + total * px + FOLGA);
  const passoDaRegua = px >= 52 ? 1 : 5;
  const marcas: number[] = [];
  for (let s = 0; s <= total; s += passoDaRegua) marcas.push(s);

  const inicioEscolhido = inicios[escolhido] ?? 0;
  const duracaoEscolhido = linha.clipes[escolhido] ? linha.clipes[escolhido].saida - linha.clipes[escolhido].entrada : 0;

  // A linha vertical saiu da área à vista (tocando, levada pelo controle ou depois de um zoom): a faixa anda até ela.
  useEffect(() => {
    const fios = fiosRef.current;
    if (!fios || fios.clientWidth === 0) return;
    const x = FOLGA + agulha * px;
    if (x < fios.scrollLeft + 16 || x > fios.scrollLeft + fios.clientWidth - 16) fios.scrollLeft = Math.max(0, x - fios.clientWidth / 2);
  }, [agulha, px]);

  // O trecho escolhido (pelos botões Trecho anterior e Trecho seguinte, ou depois de aparar) saiu da área à vista: a faixa anda até ele.
  useEffect(() => {
    const fios = fiosRef.current;
    if (!fios || fios.clientWidth === 0) return;
    const x0 = FOLGA + inicioEscolhido * px;
    const x1 = x0 + duracaoEscolhido * px;
    if (x0 < fios.scrollLeft + 8 || x1 > fios.scrollLeft + fios.clientWidth - 8) fios.scrollLeft = Math.max(0, x0 - FOLGA);
  }, [escolhido, inicioEscolhido, duracaoEscolhido, px]);

  return (
    <div className={styles.fiosCaixa}>
      <div className={styles.fiosNomes} aria-hidden="true">
        <span className={styles.nRegua} />
        <span className={styles.nVideo}>{t.cortes}</span>
        <span className={styles.nLegenda}>{t.legenda}</span>
        <span className={styles.nSom}>{t.som}</span>
      </div>
      <div className={styles.fios} ref={fiosRef} tabIndex={0} role="group" aria-label={t.grupo}>
        <div className={styles.trilha} style={{ width: larguraTotal }}>
          <div className={styles.regua} aria-hidden="true">
            {marcas.map((s) => (
              <span key={s} className={styles.marcaTempo} style={{ left: FOLGA + s * px }}>
                {relogio(s)}
              </span>
            ))}
          </div>

          <div className={[styles.fio, styles.fioVideo].join(" ")}>
            {linha.clipes.map((clipe, i) => {
              const fonte = fonteDe(linha, clipe);
              const numero = fonte?.numero ?? 0;
              const sel = i === escolhido;
              const semSom = semSomNo(linha, clipe);
              const duracao = clipe.saida - clipe.entrada;
              const rotulo = t.trecho(i + 1, numero, relogio(inicios[i]), relogio(inicios[i] + duracao), semSom, sel);
              const estilo: CSSProperties = { left: FOLGA + inicios[i] * px, width: Math.max(8, duracao * px - 2) };
              return (
                <div key={clipe.id} className={[styles.clipe, cores[`cor${corDoVideo(numero)}`], sel ? styles.clipeSel : ""].filter(Boolean).join(" ")} style={estilo}>
                  <button type="button" className={styles.clipeToque} aria-pressed={sel} aria-label={rotulo} onClick={() => aoEscolher(i)} />
                  <b className={styles.clipeNome} aria-hidden="true">
                    {t.video(numero)}
                  </b>
                  {semSom ? (
                    <span className={styles.clipeMudo} aria-hidden="true">
                      <VolumeX size={14} strokeWidth={2} />
                    </span>
                  ) : null}
                  {sel ? (
                    <>
                      <button type="button" className={[styles.alca, styles.alcaIni].join(" ")} aria-label={t.aparaOComeco} onClick={aoAbrirAparar}>
                        <span />
                      </button>
                      <button type="button" className={[styles.alca, styles.alcaFim].join(" ")} aria-label={t.aparaOFim} onClick={aoAbrirAparar}>
                        <span />
                      </button>
                    </>
                  ) : null}
                </div>
              );
            })}
          </div>

          <div className={[styles.fio, styles.fioLegenda].join(" ")}>
            {linha.clipes.map((clipe, i) => {
              if (!clipe.legenda) return null;
              const sel = i === escolhido;
              const duracao = clipe.saida - clipe.entrada;
              return (
                <button
                  key={clipe.id}
                  type="button"
                  className={[styles.blocoLegenda, sel ? styles.blocoLegendaSel : ""].filter(Boolean).join(" ")}
                  style={{ left: FOLGA + inicios[i] * px, width: Math.max(8, duracao * px - 2) }}
                  aria-pressed={sel}
                  aria-label={t.blocoDaLegenda(i + 1, clipe.legenda)}
                  onClick={() => aoAbrirLegenda(i)}
                >
                  <span>{clipe.legenda}</span>
                </button>
              );
            })}
          </div>

          <div className={[styles.fio, styles.fioSom].join(" ")} aria-hidden="true">
            {linha.clipes.map((clipe, i) => (
              <Onda key={clipe.id} largura={Math.max(8, (clipe.saida - clipe.entrada) * px - 2)} esquerda={FOLGA + inicios[i] * px} indice={i} semSom={semSomNo(linha, clipe)} />
            ))}
          </div>

          <div className={styles.agulha} aria-hidden="true" style={{ left: FOLGA + agulha * px }} />
        </div>
      </div>
    </div>
  );
}
