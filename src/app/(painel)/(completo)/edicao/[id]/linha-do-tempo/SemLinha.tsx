import { Scissors } from "lucide-react";
import Link from "next/link";

import { textosEdicaoAba } from "@/textos/edicao-aba";

import { EstadoDeTela } from "../../_pecas/EstadoDeTela";
import pecas from "../../_pecas/Pecas.module.css";

import { Camada } from "./Camada";
import styles from "./LinhaDoTempoTela.module.css";

/** O vídeo existe, mas a linha do tempo dele ainda não (ou ainda não dá para mexer): diz por quê e leva de volta ao vídeo. */
export function SemLinha({ voltarHref, motivo }: { voltarHref: string; motivo: string | null }) {
  const t = textosEdicaoAba.linha.semLinha;
  return (
    <Camada voltar={{ href: voltarHref }}>
      <div className={styles.estadoCentro}>
        <EstadoDeTela icone={<Scissors size={24} strokeWidth={1.5} />} titulo={t.titulo} texto={motivo ?? t.texto} papel="status">
          <Link href={voltarHref} replace className={pecas.botaoLink}>
            {t.voltar}
          </Link>
        </EstadoDeTela>
      </div>
    </Camada>
  );
}
