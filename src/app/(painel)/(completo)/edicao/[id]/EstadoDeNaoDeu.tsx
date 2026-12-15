import { CircleAlert, ChevronLeft } from "lucide-react";
import Link from "next/link";

import type { VideoCompleto } from "@/servicos/edicao-aba/contrato";
import { fraseDaEdicao, type CodigoDaEdicao } from "@/textos/edicao";
import { textosEdicaoAba } from "@/textos/edicao-aba";

import { EstadoDeTela } from "../_pecas/EstadoDeTela";
import pecas from "../_pecas/Pecas.module.css";

import styles from "./VideoTela.module.css";

type Props = {
  video: VideoCompleto;
  /** Por que a edição parou. A frase é a da edição de hoje: diz o que houve e o que fazer. */
  codigo: CodigoDaEdicao;
  /** Até quando o vídeo que a pessoa enviou continua guardado ("12 de dez"), se ainda está. */
  guardadoAte: string | null;
};

/** O vídeo que não deu para editar: diz o motivo, o que fazer e até quando o vídeo enviado continua guardado. Nunca "erro" sem saída. */
export function EstadoDeNaoDeu({ video, codigo, guardadoAte }: Props) {
  const f = textosEdicaoAba.falha;
  const saiu = codigo === "arquivo-saiu";
  return (
    <div className={styles.leitura}>
      <div>
        <Link href="/edicao" className={styles.voltar}>
          <ChevronLeft size={18} strokeWidth={1.5} aria-hidden="true" />
          {textosEdicaoAba.entrega.voltar}
        </Link>
      </div>
      <h1 className={styles.tituloDoVideo}>{video.titulo}</h1>
      <EstadoDeTela
        icone={<CircleAlert size={24} strokeWidth={1.5} />}
        tom="atencao"
        titulo={saiu ? f.sairDoServidor.titulo : f.titulo}
        texto={fraseDaEdicao(codigo)}
        detalhe={saiu ? f.sairDoServidor.detalhe : guardadoAte ? f.guardado(guardadoAte) : undefined}
        papel="status"
      >
        <Link href="/edicao?novo=1" className={styles.botaoLinkPrimario}>
          {saiu ? f.sairDoServidor.enviarDeNovo : f.enviarOutro}
        </Link>
        <Link href="/edicao" className={pecas.botaoLink}>
          {f.voltar}
        </Link>
      </EstadoDeTela>
    </div>
  );
}
