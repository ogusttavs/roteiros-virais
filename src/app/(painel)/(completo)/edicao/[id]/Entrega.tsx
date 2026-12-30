"use client";

import { Check, ChevronLeft, CircleAlert, Download, ExternalLink, Eye, Scissors, Send, Sparkles, Type } from "lucide-react";
import Link from "next/link";
import { useState, type Ref } from "react";

import type { Possibilidade, VideoCompleto } from "@/servicos/edicao-aba/contrato";
import { enderecoDaPropriaOrigem } from "@/servicos/edicao-aba/endereco-proprio";
import { frasesDeIndisponivel, textosEdicaoAba } from "@/textos/edicao-aba";
import { dataCurta, horaCurta } from "@/textos/edicao-aba-tempo";
import { Botao } from "@/ui/componentes/Botao";

import { Aviso } from "../_pecas/Aviso";
import { Barra } from "../_pecas/Barra";
import { BotaoComMotivo } from "../_pecas/BotaoComMotivo";
import { AndamentoNaCapa, Capa } from "../_pecas/Capa";
import { corDaCapa } from "../_pecas/capa-cor";
import { EstadoDeTela } from "../_pecas/EstadoDeTela";
import { LinhaDeAcao } from "../_pecas/LinhaDeAcao";
import pecas from "../_pecas/Pecas.module.css";

import { PainelDoPlano } from "./PainelDoPlano";
import styles from "./VideoTela.module.css";

export type MomentoDaEntrega = "previa" | "montando" | "pronto" | "postado";

type Props = {
  video: VideoCompleto;
  momento: MomentoDaEntrega;
  /** Os vídeos são os de mentira: o pedido é só escrito, e a conta do Instagram do exemplo não vira link (pode ser de outra pessoa). */
  deExemplo: boolean;
  aprovando: boolean;
  aoAprovar: () => void;
  aoPedirMudanca: () => void;
  aoPostar: () => void;
  /** Avisa que a pessoa tocou em baixar (o vídeo ou a legenda): a tela mostra "O vídeo começou a baixar.". */
  aoBaixar: (qual: "video" | "legenda") => void;
  tituloRef: Ref<HTMLHeadingElement>;
};

/** O motivo escrito de uma ação que ainda não dá, ou `null` se dá. */
function motivoDe(p: Possibilidade): string | null {
  return p.disponivel ? null : frasesDeIndisponivel[p.motivo];
}

const ETIQUETA = {
  previa: { Icone: Eye, destaque: false },
  montando: { Icone: Sparkles, destaque: false },
  pronto: { Icone: Check, destaque: true },
  postado: { Icone: Send, destaque: true },
} as const;

/** O vídeo para assistir. Com o arquivo, o reprodutor do aparelho; sem ele (a versão de exemplo), a capa e a frase que diz por quê. Se o aparelho não abre o vídeo, a tela diz o que fazer. */
function Reprodutor({ video, momento }: { video: VideoCompleto; momento: MomentoDaEntrega }) {
  const t = textosEdicaoAba.entrega.player;
  const [quebrou, setQuebrou] = useState(false);
  const [tentativa, setTentativa] = useState(0);
  // Os endereços que o serviço devolve só entram na página se são caminhos do próprio site; sem isso, o estado "sem arquivo".
  const url = enderecoDaPropriaOrigem(momento === "previa" ? video.previaUrl : momento === "montando" ? null : video.finalUrl);

  if (quebrou) {
    const f = textosEdicaoAba.falha.naoAbre;
    const final = enderecoDaPropriaOrigem(video.finalUrl);
    return (
      <EstadoDeTela icone={<CircleAlert size={24} strokeWidth={1.5} />} tom="atencao" titulo={f.titulo} texto={f.texto} papel="alert">
        {final && video.acoes.baixar.disponivel ? (
          <a href={final} download className={pecas.botaoLink}>
            <Download size={18} strokeWidth={1.5} aria-hidden="true" />
            {f.baixar}
          </a>
        ) : null}
        <Botao
          variante="secundario"
          onClick={() => {
            setQuebrou(false);
            setTentativa((n) => n + 1);
          }}
        >
          {f.tentar}
        </Botao>
      </EstadoDeTela>
    );
  }

  return (
    <div className={styles.player}>
      {url ? (
        <video key={tentativa} className={styles.playerVideo} src={url} controls playsInline preload="metadata" aria-label={video.titulo} onError={() => setQuebrou(true)} />
      ) : (
        <>
          <Capa capaUrl={video.capaUrl} cor={corDaCapa(video.id)} proporcao="9x16" className={styles.playerCapa}>
            {momento === "montando" ? <AndamentoNaCapa progresso={video.progresso} /> : null}
          </Capa>
          {momento === "montando" ? null : <p className={styles.playerSemArquivo}>{t.semArquivo}</p>}
        </>
      )}
    </div>
  );
}

/** Baixar o vídeo ou a legenda: um link de verdade quando o arquivo existe; sem ele, o botão apagado com o motivo escrito. */
function Baixar({ url, possibilidade, rotulo, principal = false, aoBaixar }: { url: string | null; possibilidade: Possibilidade; rotulo: string; principal?: boolean; aoBaixar: () => void }) {
  const endereco = enderecoDaPropriaOrigem(url);
  const motivo = motivoDe(possibilidade) ?? (endereco ? null : frasesDeIndisponivel["ainda-nao-ligado"]);
  if (!motivo && endereco) {
    return (
      <a href={endereco} download className={principal ? styles.botaoLinkPrimario : pecas.botaoLink} onClick={aoBaixar}>
        <Download size={18} strokeWidth={1.5} aria-hidden="true" />
        {rotulo}
      </a>
    );
  }
  return (
    <BotaoComMotivo variante={principal ? "primario" : "secundario"} tamanho={principal ? "lg" : "md"} motivo={motivo}>
      {rotulo}
    </BotaoComMotivo>
  );
}

function CaminhosDeMudar({ video, deExemplo, aoPedirMudanca }: { video: VideoCompleto; deExemplo: boolean; aoPedirMudanca: () => void }) {
  const c = textosEdicaoAba.entrega.caminhos;
  return (
    <div className={styles.listaDeLinhas}>
      <LinhaDeAcao icone={<Type size={22} strokeWidth={1.5} />} titulo={c.pedir.nome} ajuda={deExemplo ? c.pedir.ajudaSoEscrita : c.pedir.ajuda} onClick={aoPedirMudanca} motivo={motivoDe(video.acoes.pedirMudanca)} />
      <LinhaDeAcao icone={<Scissors size={22} strokeWidth={1.5} />} titulo={c.linha.nome} ajuda={c.linha.ajuda} href={`/edicao/${encodeURIComponent(video.id)}/linha-do-tempo`} motivo={motivoDe(video.acoes.mexerNaLinhaDoTempo)} />
    </div>
  );
}

/** O que a pessoa pediu e o que foi feito, para ela ver que foi entendida. */
function PedidoFeito({ video }: { video: VideoCompleto }) {
  const p = textosEdicaoAba.entrega.pedido;
  const pedido = video.pedido;
  if (!pedido) return null;
  if (pedido.manual) {
    return (
      <div className={styles.pedidoFeito}>
        <span>
          <b>{p.manual}</b>
        </span>
        <span className={styles.ajuda}>{p.manualAjuda}</span>
      </div>
    );
  }
  return (
    <div className={styles.pedidoFeito}>
      <span>
        <b>{p.voce}</b> {pedido.texto}
      </span>
      {pedido.feito ? (
        <span>
          <b>{p.feito}</b> {pedido.feito}
        </span>
      ) : (
        <span className={styles.ajuda}>{p.enviado}</span>
      )}
    </div>
  );
}

/** A Entrega: o vídeo na mão da pessoa. Prévia (para aprovar), montando o final, pronto (para postar ou baixar) e postado. */
export function Entrega({ video, momento, deExemplo, aprovando, aoAprovar, aoPedirMudanca, aoPostar, aoBaixar, tituloRef }: Props) {
  const t = textosEdicaoAba.entrega;
  const { Icone, destaque } = ETIQUETA[momento];
  const comInstagram = video.instagram !== null;
  // Só se convida a ligar o Instagram quando é isso que falta: se publicar pela aba está indisponível por outro motivo, ligar a conta não faria publicar.
  const postar = video.acoes.postar;
  const convidaALigar = postar.disponivel || postar.motivo === "instagram-nao-ligado";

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
        <div className={styles.estadoCabeca}>
          <span className={[styles.etiqueta, destaque ? styles.etiquetaDestaque : ""].filter(Boolean).join(" ")}>
            <Icone size={14} strokeWidth={2} aria-hidden="true" />
            {t.etiqueta[momento]}
          </span>
          <h2>{t.cabeca[momento]}</h2>
        </div>
      </div>

      <Reprodutor video={video} momento={momento} />

      {momento === "previa" ? (
        <>
          <PedidoFeito video={video} />
          <p className={styles.ajuda}>{t.previaAjuda}</p>
          {video.avisos.length > 0 ? (
            <div className={styles.valeConferir}>
              <Aviso tom="atencao" titulo={t.valeConferir}>
                <ul>
                  {video.avisos.map((a) => (
                    <li key={`${a.segundo}-${a.texto}`}>{a.texto}</li>
                  ))}
                </ul>
              </Aviso>
            </div>
          ) : null}
          <div className={styles.caminhos}>
            <BotaoComMotivo variante="primario" tamanho="lg" motivo={motivoDe(video.acoes.aprovar)} carregando={aprovando} onClick={aoAprovar}>
              {t.aprovar}
            </BotaoComMotivo>
            <CaminhosDeMudar video={video} deExemplo={deExemplo} aoPedirMudanca={aoPedirMudanca} />
            <p className={[styles.ajuda, styles.centro].join(" ")}>{t.ajustes(video.ajustesRestantes)}</p>
          </div>
          <PainelDoPlano plano={video.plano} momento="entrega" />
        </>
      ) : null}

      {momento === "montando" ? (
        <>
          <Aviso papel="status" titulo={t.montando.titulo(video.progresso)}>
            {t.montando.texto}
          </Aviso>
          {video.progresso === null ? null : <Barra valor={video.progresso} rotulo={t.montando.progresso} />}
          <PainelDoPlano plano={video.plano} momento="entrega" />
        </>
      ) : null}

      {momento === "pronto" ? (
        <>
          {video.guardadoAte ? <p className={styles.ajuda}>{t.pronto.guardado(dataCurta(video.guardadoAte))}</p> : null}
          <div className={styles.acoesPar}>
            {comInstagram ? (
              <>
                <BotaoComMotivo variante="primario" tamanho="lg" motivo={motivoDe(video.acoes.postar)} onClick={aoPostar}>
                  {t.pronto.publicar}
                </BotaoComMotivo>
                <Baixar url={video.finalUrl} possibilidade={video.acoes.baixar} rotulo={t.pronto.baixar} aoBaixar={() => aoBaixar("video")} />
              </>
            ) : (
              <>
                <Baixar url={video.finalUrl} possibilidade={video.acoes.baixar} rotulo={t.pronto.baixar} principal aoBaixar={() => aoBaixar("video")} />
                {convidaALigar ? (
                  <>
                    <Aviso tom="atencao" titulo={t.pronto.ligarInstagram} />
                    <Link href="/conta" className={[styles.linkBotao, styles.linkBotaoSolto].join(" ")}>
                      {t.pronto.irParaConta}
                    </Link>
                  </>
                ) : null}
              </>
            )}
          </div>
          <div className={styles.secao}>
            <Baixar url={video.legendaUrl} possibilidade={video.acoes.baixarLegenda} rotulo={t.pronto.baixarLegenda} aoBaixar={() => aoBaixar("legenda")} />
            <p className={styles.ajuda}>{t.pronto.legendaAjuda}</p>
          </div>
          <Aviso>{t.pronto.semMusica}</Aviso>
          <section className={styles.secao} aria-labelledby="entrega-mudar">
            <h2 id="entrega-mudar">{t.caminhos.titulo}</h2>
            <CaminhosDeMudar video={video} deExemplo={deExemplo} aoPedirMudanca={aoPedirMudanca} />
          </section>
          <PainelDoPlano plano={video.plano} momento="entrega" />
        </>
      ) : null}

      {momento === "postado" ? (
        <>
          <Aviso tom="positivo" papel="status" titulo={t.postado.titulo}>
            {video.postadoEm ? t.postado.quando(dataCurta(video.postadoEm), horaCurta(video.postadoEm)) : null}
          </Aviso>
          <div className={styles.acoesPar}>
            <Link href="/edicao?novo=1" className={styles.botaoLinkPrimario}>
              {t.novoVideo}
            </Link>
            {video.instagram && !deExemplo ? (
              <a href={`https://www.instagram.com/${encodeURIComponent(video.instagram)}/`} target="_blank" rel="noopener noreferrer" className={pecas.botaoLink}>
                <ExternalLink size={18} strokeWidth={1.5} aria-hidden="true" />
                {t.postado.ver}
                <span className={styles.soLeitor}>{t.postado.abreEmOutraAba}</span>
              </a>
            ) : null}
            <Baixar url={video.finalUrl} possibilidade={video.acoes.baixar} rotulo={t.pronto.baixar} aoBaixar={() => aoBaixar("video")} />
          </div>
          {video.guardadoAte ? <p className={styles.ajuda}>{t.pronto.guardado(dataCurta(video.guardadoAte))}</p> : null}
          <PainelDoPlano plano={video.plano} momento="entrega" />
        </>
      ) : null}
    </div>
  );
}
