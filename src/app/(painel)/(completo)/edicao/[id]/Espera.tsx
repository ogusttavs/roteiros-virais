"use client";

import { Bookmark, Check, ChevronLeft, House, Plus } from "lucide-react";
import Link from "next/link";
import type { Ref } from "react";

import type { Possibilidade, VideoCompleto } from "@/servicos/edicao-aba/contrato";
import { textosEdicaoAba, frasesDeIndisponivel } from "@/textos/edicao-aba";
import { duracaoCurta } from "@/textos/edicao-aba-tempo";
import { Botao } from "@/ui/componentes/Botao";
import { ChaveLiga } from "@/ui/componentes/ChaveLiga";

import { Anel } from "../_pecas/Anel";
import { Aviso } from "../_pecas/Aviso";
import { Barra } from "../_pecas/Barra";
import { LinhaDeAcao } from "../_pecas/LinhaDeAcao";

import { PainelDoPlano } from "./PainelDoPlano";
import styles from "./VideoTela.module.css";

type Props = {
  video: VideoCompleto;
  /** A etapa de agora na lista (0 enviando, 1 ouvindo, 2 escolhendo, 3 esperando a vez e montando a prévia). */
  etapa: number;
  refazendo: boolean;
  /** A prévia ficou pronta enquanto a pessoa estava aqui: todas as etapas viram "feito" e aparece "Ver a prévia". */
  pronta: boolean;
  avisoNoCelular: Possibilidade;
  avisarNoCelular: boolean;
  aoTrocarAviso: (ligado: boolean) => void;
  aoVerPrevia: () => void;
  aoCancelarEnvio: () => void;
  cancelando: boolean;
  tituloRef: Ref<HTMLHeadingElement>;
};

/** Em que vídeo o envio está, a partir do andamento do conjunto (o servidor diz só o total). */
function videoDoEnvio(progresso: number, total: number): number {
  return Math.min(total, Math.floor((progresso * total) / 100) + 1);
}

/** A Espera: a edição andando, em etapas, com o que a pessoa pode fazer enquanto isso. */
export function Espera({ video, etapa, refazendo, pronta, avisoNoCelular, avisarNoCelular, aoTrocarAviso, aoVerPrevia, aoCancelarEnvio, cancelando, tituloRef }: Props) {
  const t = textosEdicaoAba.espera;
  const total = Math.max(1, video.quantidadeDeVideos);
  const etapas = refazendo ? t.refazendo(total) : t.lista(total);
  const indiceAgora = pronta ? etapas.length : refazendo ? 1 : etapa;
  const progresso = video.progresso;

  function detalheDaEtapa() {
    if (video.estado === "enviando") {
      return (
        <>
          {progresso === null ? null : (
            <>
              <span className={styles.dado}>{t.enviandoDetalhe(videoDoEnvio(progresso, total), total, progresso)}</span>
              <Barra valor={progresso} rotulo={t.progressoDoEnvio(total)} />
            </>
          )}
          {video.acoes.cancelar.disponivel ? (
            <Botao variante="secundario" onClick={aoCancelarEnvio} carregando={cancelando}>
              {t.cancelarEnvio}
            </Botao>
          ) : null}
        </>
      );
    }
    if (video.etapa === "na_vez" && video.fila) return <span className={styles.dado}>{t.naVez(video.fila.aFrente, video.fila.minutos)}</span>;
    if (video.etapa === "montando_previa") {
      return (
        <>
          <span className={styles.dado}>{t.montandoPrevia(progresso)}</span>
          {progresso === null ? null : <Barra valor={progresso} rotulo={t.progressoDaPrevia} />}
        </>
      );
    }
    return null;
  }

  return (
    <div className={styles.leitura}>
      <div>
        <Link href="/edicao" className={styles.voltar}>
          <ChevronLeft size={18} strokeWidth={1.5} aria-hidden="true" />
          {t.voltar}
        </Link>
      </div>

      <div className={styles.secao}>
        <h1 className={styles.tituloDoVideo} ref={tituloRef} tabIndex={-1}>
          {video.titulo}
        </h1>
        {video.quantidadeDeVideos > 0 && video.duracaoDosEnviadosS ? <p className={styles.ajuda}>{t.resumo(video.quantidadeDeVideos, duracaoCurta(video.duracaoDosEnviadosS))}</p> : null}
      </div>

      {pronta ? (
        <>
          <Aviso tom="positivo" papel="status" titulo={t.pronta.titulo}>
            {t.pronta.texto}
          </Aviso>
          <Botao variante="primario" tamanho="lg" onClick={aoVerPrevia}>
            {t.pronta.ver}
          </Botao>
        </>
      ) : null}

      {refazendo && video.pedido ? (
        <div className={styles.pedidoFeito}>
          <span>
            <b>{textosEdicaoAba.entrega.pedido.voce}</b> {video.pedido.texto}
          </span>
          <span className={styles.ajuda}>{textosEdicaoAba.entrega.pedido.enviado}</span>
        </div>
      ) : null}

      <ol className={styles.etapas} aria-label={t.etapas}>
        {etapas.map((e, i) => {
          const estado = i < indiceAgora ? "feito" : i === indiceAgora ? "agora" : "depois";
          const prefixo = estado === "feito" ? t.feito : estado === "agora" ? t.agora : t.depois;
          const classe = estado === "feito" ? styles.etapaFeita : estado === "agora" ? styles.etapaAgora : styles.etapaDepois;
          return (
            <li key={e.titulo} className={[styles.etapa, classe].join(" ")} aria-current={estado === "agora" ? "step" : undefined}>
              <span className={styles.etapaMarca} aria-hidden="true">
                {estado === "feito" ? <Check size={14} strokeWidth={3} /> : estado === "agora" ? <Anel valor={null} pequeno /> : null}
              </span>
              <span>
                <span className={styles.soLeitor}>{prefixo}</span>
                <strong>{estado === "feito" ? e.feito : e.titulo}</strong>
                {estado === "agora" && e.ajuda ? <span className={styles.etapaAjuda}>{e.ajuda}</span> : null}
                {estado === "agora" ? <span className={styles.etapaDetalhe}>{detalheDaEtapa()}</span> : null}
              </span>
            </li>
          );
        })}
      </ol>

      {!pronta && video.estado !== "enviando" ? <p className={styles.ajuda}>{t.preparando}</p> : null}

      <PainelDoPlano plano={video.plano} momento="espera" />

      {pronta ? null : (
        <section className={styles.secao} aria-labelledby="espera-enquanto-isso">
          <h2 id="espera-enquanto-isso">{t.enquantoIsso.titulo}</h2>
          <div className={styles.listaDeLinhas}>
            <LinhaDeAcao icone={<House size={22} strokeWidth={1.5} />} titulo={t.enquantoIsso.roteiro.nome} ajuda={t.enquantoIsso.roteiro.ajuda} href="/hoje" />
            <LinhaDeAcao icone={<Bookmark size={22} strokeWidth={1.5} />} titulo={t.enquantoIsso.setor.nome} ajuda={t.enquantoIsso.setor.ajuda} href="/referencias" />
            <LinhaDeAcao icone={<Plus size={22} strokeWidth={1.5} />} titulo={t.enquantoIsso.outro.nome} ajuda={t.enquantoIsso.outro.ajuda} href="/edicao?novo=1" />
            <div className={styles.chaveLinha}>
              <span>
                <strong id="espera-avisar">{t.enquantoIsso.avisar.nome}</strong>
                <span>{t.enquantoIsso.avisar.ajuda}</span>
              </span>
              <ChaveLiga ligada={avisarNoCelular} rotuladaPor="espera-avisar" aoTrocar={aoTrocarAviso} desabilitada={!avisoNoCelular.disponivel} />
            </div>
            {avisoNoCelular.disponivel ? null : <p className={styles.ajuda}>{frasesDeIndisponivel[avisoNoCelular.motivo]}</p>}
          </div>
        </section>
      )}
    </div>
  );
}
