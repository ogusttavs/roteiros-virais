"use client";

import { useState } from "react";

import type { PedidoDePostar } from "@/servicos/edicao-aba/contrato";
import { LIMITES_DA_ABA } from "@/servicos/edicao-aba/limites";
import { textosEdicaoAba } from "@/textos/edicao-aba";
import { AreaTexto } from "@/ui/componentes/AreaTexto";
import { Chips } from "@/ui/componentes/Chips";
import { Folha } from "@/ui/componentes/Folha";

import { Aviso } from "../_pecas/Aviso";
import { BotaoComMotivo } from "../_pecas/BotaoComMotivo";

import styles from "./VideoTela.module.css";

type Props = {
  aberto: boolean;
  aoFechar: () => void;
  /** A conta do Instagram onde vai sair (sem o @). */
  conta: string;
  legendaInicial: string;
  /** Devolve a frase do erro, ou `null` se deu certo. */
  aoPublicar: (pedido: PedidoDePostar) => Promise<string | null>;
};

const ONDE = ["reels", "story"] as const;

/** A folha de publicar no Instagram: onde (Reels ou Story), a legenda (o Story não leva) e o aviso de que vai direto. Mesmas palavras da folha de publicar do roteiro. */
export function FolhaDePostar({ aberto, aoFechar, conta, legendaInicial, aoPublicar }: Props) {
  const t = textosEdicaoAba.publicar;
  const [onde, setOnde] = useState<(typeof ONDE)[number]>("reels");
  const [legenda, setLegenda] = useState(legendaInicial);
  const [publicando, setPublicando] = useState(false);
  const [erro, setErro] = useState<string | null>(null);
  const max = LIMITES_DA_ABA.legendaDoPostMaxCaracteres;

  async function publicar() {
    if (publicando) return;
    setPublicando(true);
    setErro(null);
    const falha = await aoPublicar({ onde, legenda: onde === "story" ? "" : legenda.slice(0, max) });
    setPublicando(false);
    if (falha) setErro(falha);
  }

  const rodape = (
    <div className={styles.peDaFolha}>
      <BotaoComMotivo variante="primario" tamanho="lg" carregando={publicando} onClick={() => void publicar()}>
        {t.publicar}
      </BotaoComMotivo>
      <p className={[styles.ajuda, styles.centro].join(" ")}>{t.semRevisao}</p>
    </div>
  );

  return (
    <Folha titulo={t.titulo} aberto={aberto} aoFechar={aoFechar} rodape={rodape}>
      <div className={styles.conteudoDaFolha}>
        <div className={styles.cabecaPostar}>
          <span className={styles.avatar} aria-hidden="true">
            {conta.charAt(0)}
          </span>
          <span>
            <strong>{t.vaiSair(conta)}</strong>
          </span>
        </div>

        <div className={styles.secao}>
          <Chips
            rotuloGrupo={t.onde}
            rotuloVisivel={t.onde}
            opcoes={[t.reels, t.story]}
            selecionado={ONDE.indexOf(onde)}
            onChange={(i) => setOnde(ONDE[i] ?? "reels")}
          />
          <p className={styles.ajuda}>{onde === "reels" ? t.ajudaDoReels : t.ajudaDoStory}</p>
        </div>

        {onde === "story" ? null : (
          <AreaTexto
            rotulo={t.legenda}
            ajuda={t.legendaAjuda}
            value={legenda}
            onChange={(e) => setLegenda(e.target.value)}
            maxLength={max}
            contador={t.contador(legenda.length, max.toLocaleString("pt-BR"))}
          />
        )}

        <Aviso>{t.aviso}</Aviso>

        {erro ? (
          <Aviso tom="erro" papel="alert" titulo={t.naoSaiu}>
            {`${erro} ${t.naoSaiuAjuda}`}
          </Aviso>
        ) : null}
      </div>
    </Folha>
  );
}
