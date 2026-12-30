import { ChevronLeft } from "lucide-react";
import Link from "next/link";
import type { ReactNode } from "react";

import { textosEdicaoAba } from "@/textos/edicao-aba";

import styles from "./LinhaDoTempoTela.module.css";

type Props = {
  /** Um endereço (quando não há nada a perder) ou um clique (quando a tela pergunta antes de sair). */
  voltar: { href: string } | { aoClicar: () => void };
  /** O botão principal do topo ("Concluir"). Os estados de erro e vazio não têm. */
  acaoPrincipal?: ReactNode;
  /** A prévia e o controle da linha vertical, que não rolam. */
  fixo?: ReactNode;
  /** A barra de baixo ("Peça uma mudança"). */
  pe?: ReactNode;
  carregando?: boolean;
  children: ReactNode;
};

/**
 * A camada da linha do tempo, do desenho aprovado: no celular cobre a barra de abas (a linha precisa de altura), no computador é um painel ao lado do menu. `data-barra-acoes-propria` esconde a barra
 * de abas (`layout.module.css`), para o teclado não chegar nela por baixo da camada. Usada pela tela e também pelo carregando, o vazio e o erro, para o topo e o "Voltar" serem sempre os mesmos.
 */
export function Camada({ voltar, acaoPrincipal, fixo, pe, carregando = false, children }: Props) {
  const t = textosEdicaoAba.linha;
  return (
    <section className={styles.camada} aria-label={t.titulo} aria-busy={carregando || undefined} data-barra-acoes-propria="">
      <header className={styles.topo}>
        {"href" in voltar ? (
          <Link href={voltar.href} replace className={styles.voltar}>
            <ChevronLeft size={18} strokeWidth={1.5} aria-hidden="true" />
            {t.voltar}
          </Link>
        ) : (
          <button type="button" className={styles.voltar} onClick={voltar.aoClicar}>
            <ChevronLeft size={18} strokeWidth={1.5} aria-hidden="true" />
            {t.voltar}
          </button>
        )}
        <h1>{t.titulo}</h1>
        {acaoPrincipal}
      </header>
      {fixo}
      {children}
      {pe}
    </section>
  );
}
