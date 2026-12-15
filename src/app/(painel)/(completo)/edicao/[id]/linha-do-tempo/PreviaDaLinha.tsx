import type { LinhaDoTempo } from "@/servicos/edicao-aba/contrato";
import { nivelDoTamanho, trechoNoTempo } from "@/servicos/edicao-aba/operacoes-da-linha";
import { textosEdicaoAba } from "@/textos/edicao-aba";

import { Capa, SeloSemSom } from "../../_pecas/Capa";
import { corDoVideo } from "../../_pecas/Tira";

import styles from "./LinhaDoTempoTela.module.css";

const CLASSE_DO_TAMANHO = { p: styles.tamP, m: styles.tamM, g: styles.tamG } as const;
const CLASSE_DA_POSICAO = { topo: styles.posTopo, meio: styles.posMeio, base: styles.posBase } as const;

type Props = {
  linha: LinhaDoTempo;
  /** Onde está a linha vertical, em segundos. */
  agulha: number;
};

/**
 * A prévia: o quadro do trecho que está sob a linha vertical, com a legenda no estilo escolhido e o selo "Sem som" quando o trecho não tem som. Sem o arquivo do vídeo (o exemplo), a capa de cor.
 * É uma imagem para o leitor de tela, com a descrição do que se vê no segundo em que a linha vertical está.
 */
export function PreviaDaLinha({ linha, agulha }: Props) {
  const t = textosEdicaoAba.linha.previa;
  const i = trechoNoTempo(linha, agulha);
  const clipe = linha.clipes[i];
  const fonte = linha.fontes.find((f) => f.id === clipe.fonte);
  const numero = fonte?.numero ?? 0;
  const semSom = clipe.mudo || fonte?.temAudio === false;
  const estilo = linha.estiloDaLegenda;

  return (
    <div className={styles.previa} role="img" aria-label={t.rotulo(Math.floor(agulha), numero, clipe.legenda, semSom)}>
      <Capa capaUrl={fonte?.capaUrl ?? null} cor={corDoVideo(numero)} proporcao="9x16" semFigura className={styles.previaCapa}>
        {semSom ? <SeloSemSom texto={t.semSom} /> : null}
        {clipe.legenda ? (
          <span
            className={[styles.fala, CLASSE_DO_TAMANHO[nivelDoTamanho(estilo.tamanho)], CLASSE_DA_POSICAO[estilo.posicao.vertical], estilo.caixaAlta ? styles.maiusculas : ""].filter(Boolean).join(" ")}
            style={{ color: estilo.cor }}
          >
            {clipe.legenda}
          </span>
        ) : null}
      </Capa>
    </div>
  );
}
