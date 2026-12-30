import { Check, CircleAlert, Eye, Send, Sparkles, Upload, VolumeX, type LucideIcon } from "lucide-react";
import Image from "next/image";
import type { ReactNode } from "react";

import type { EstadoDoVideo } from "@/servicos/edicao-aba/contrato";
import { enderecoDaPropriaOrigem } from "@/servicos/edicao-aba/endereco-proprio";
import { textosEdicaoAba } from "@/textos/edicao-aba";

import { Anel } from "./Anel";
import type { CorDaCapa } from "./capa-cor";
import styles from "./Capa.module.css";
import cores from "./cores.module.css";

/** O ícone de cada estado: sempre vai junto da palavra, a cor nunca diz nada sozinha. */
export const ICONE_DO_ESTADO: Record<EstadoDoVideo, LucideIcon> = {
  enviando: Upload,
  editando: Sparkles,
  para_ver: Eye,
  pronto: Check,
  postado: Send,
  falhou: CircleAlert,
};

type CapaProps = {
  /** O quadro do vídeo. Sem ele (o exemplo não tem vídeo de verdade), ou com um endereço que não é do próprio site (`enderecoDaPropriaOrigem`), a capa de cor. */
  capaUrl: string | null;
  cor: CorDaCapa;
  proporcao?: "3x4" | "9x16";
  /** Sem imagem, a capa de cor leva a silhueta de uma pessoa. A prévia da linha do tempo não quer: o texto da legenda é o que importa nela. */
  semFigura?: boolean;
  className?: string;
  children?: ReactNode;
};

/** A capa é enfeite: quem fala do vídeo é o texto ao lado, por isso a imagem leva `alt` vazio. */
export function Capa({ capaUrl, cor, proporcao = "3x4", semFigura = false, className, children }: CapaProps) {
  const endereco = enderecoDaPropriaOrigem(capaUrl);
  return (
    <div className={[styles.capa, cores[`cor${cor}`], proporcao === "9x16" ? styles.p9x16 : styles.p3x4, className].filter(Boolean).join(" ")} aria-hidden="true">
      {endereco ? (
        <Image src={endereco} alt="" fill sizes="(min-width: 600px) 25vw, 50vw" unoptimized />
      ) : semFigura ? null : (
        <svg className={styles.pessoa} viewBox="0 0 100 110" focusable="false">
          <circle cx="50" cy="34" r="20" />
          <path d="M8 110c2-28 20-42 42-42s40 14 42 42z" />
        </svg>
      )}
      {children}
    </div>
  );
}

/** O selo de estado em cima da capa: ícone e palavra. O vídeo que espera a pessoa (`para_ver`) é o único claro. */
export function Selo({ estado }: { estado: EstadoDoVideo }) {
  const Icone = ICONE_DO_ESTADO[estado];
  return (
    <span className={[styles.selo, estado === "para_ver" ? styles.chama : ""].filter(Boolean).join(" ")}>
      <Icone size={15} strokeWidth={2} aria-hidden="true" />
      {textosEdicaoAba.estados[estado]}
    </span>
  );
}

/** O selo pequeno "Sem som" em cima da prévia da linha do tempo: ícone e palavra. */
export function SeloSemSom({ texto }: { texto: string }) {
  return (
    <span className={[styles.selo, styles.seloPequeno].join(" ")}>
      <VolumeX size={14} strokeWidth={2} aria-hidden="true" />
      {texto}
    </span>
  );
}

export function DuracaoNaCapa({ texto }: { texto: string }) {
  return <span className={styles.duracao}>{texto}</span>;
}

/** O véu em cima da capa enquanto o vídeo anda: o anel e a frase. Sem número (`progresso` nulo), o anel só gira. */
export function AndamentoNaCapa({ progresso, texto }: { progresso: number | null; texto?: string }) {
  return (
    <div className={styles.andamento}>
      <span className={styles.anelCaixa}>
        <Anel valor={progresso} />
        {progresso === null ? null : <span className={styles.anelNumero}>{progresso}%</span>}
      </span>
      {texto ? <b>{texto}</b> : null}
    </div>
  );
}
