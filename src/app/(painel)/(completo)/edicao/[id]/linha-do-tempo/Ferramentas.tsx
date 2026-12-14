"use client";

import { ArrowLeft, ArrowLeftRight, ArrowRight, Captions, ChevronLeft, ChevronRight, ChevronsRightLeft, Scissors, Trash2, Volume2 } from "lucide-react";
import { useEffect, useId, useRef, type ReactNode, type Ref } from "react";

import type { ClipeDaLinha, LinhaDoTempo } from "@/servicos/edicao-aba/contrato";
import type { AcaoDaLinha, EstadoDaLinha, PainelDaLinha } from "@/servicos/edicao-aba/estado-da-linha";
import { LIMITES_DA_ABA } from "@/servicos/edicao-aba/limites";
import { iniciosDosTrechos } from "@/servicos/edicao-aba/linha-do-tempo";
import {
  CORES_DA_LEGENDA,
  NIVEIS_DO_TAMANHO,
  POSICOES_DA_LEGENDA,
  motivoDeAparar,
  motivoDeApagar,
  motivoDeMover,
  motivoDoCorte,
  nivelDoTamanho,
  relogio,
  relogioFino,
  somDisponivel,
  type LadoDoTrecho,
} from "@/servicos/edicao-aba/operacoes-da-linha";
import { textosEdicaoAba } from "@/textos/edicao-aba";
import { AreaTexto } from "@/ui/componentes/AreaTexto";
import { ChaveLiga } from "@/ui/componentes/ChaveLiga";

import { Aviso } from "../../_pecas/Aviso";

import styles from "./LinhaDoTempoTela.module.css";

type Props = {
  estado: EstadoDaLinha;
  despachar: (acao: AcaoDaLinha) => void;
};

function duracaoDe(clipe: ClipeDaLinha): number {
  return clipe.saida - clipe.entrada;
}

function numeroDoVideo(linha: LinhaDoTempo, clipe: ClipeDaLinha): number {
  return linha.fontes.find((f) => f.id === clipe.fonte)?.numero ?? 0;
}

/** O título do painel recebe o foco quando o painel abre: o leitor de tela diz onde a pessoa chegou e o teclado não fica no botão que sumiu. */
function useFocoNoTitulo(painel: PainelDaLinha) {
  const ref = useRef<HTMLHeadingElement>(null);
  const primeira = useRef(true);
  useEffect(() => {
    if (primeira.current) {
      primeira.current = false;
      return;
    }
    ref.current?.focus();
  }, [painel]);
  return ref;
}

function Cabeca({ titulo, aoPronto, tituloRef }: { titulo: string; aoPronto: () => void; tituloRef: Ref<HTMLHeadingElement> }) {
  return (
    <div className={styles.painelTitulo}>
      <h2 id="linha-ferramenta" ref={tituloRef} tabIndex={-1}>
        {titulo}
      </h2>
      <button type="button" className={styles.linkBotao} onClick={aoPronto}>
        {textosEdicaoAba.linha.ferramentas.pronto}
      </button>
    </div>
  );
}

/** Um botão que não dá agora: continua no teclado e no leitor de tela (`aria-disabled`), e o motivo escrito fica ligado a ele. */
function BotaoDoPainel({ children, apagado, motivoId, rotulo, aoClicar }: { children: ReactNode; apagado: boolean; motivoId?: string; rotulo?: string; aoClicar: () => void }) {
  return (
    <button type="button" className={styles.botaoSecundario} aria-disabled={apagado} aria-describedby={apagado ? motivoId : undefined} aria-label={rotulo} onClick={() => (apagado ? undefined : aoClicar())}>
      {children}
    </button>
  );
}

/* ------------------------------------------------------------------------------------------------ a grade */

function Grade({ estado, despachar }: Props) {
  const t = textosEdicaoAba.linha.ferramentas;
  const { linha, escolhido: i, agulha } = estado;
  const clipe = linha.clipes[i];
  const inicios = iniciosDosTrechos(linha.clipes);
  const faixa = textosEdicaoAba.linha.faixa(relogio(inicios[i]), relogio(inicios[i] + duracaoDe(clipe)));
  const motivoCorte = motivoDoCorte(linha, i, agulha);
  const unico = linha.clipes.length < 2;
  const primeiro = i === 0;
  const ultimo = i === linha.clipes.length - 1;
  const idNota = useId();
  const notas = [unico ? t.umSoTrecho : primeiro ? t.primeiro : ultimo ? t.ultimo : "", motivoCorte ? t.semCorte : t.notaDoCorte, unico ? t.apagarNaoCabe : ""].filter(Boolean);

  function ferramenta(rotulo: string, Icone: typeof Scissors, bloqueado: boolean, aoClicar: () => void) {
    return (
      <button type="button" className={styles.ferr} aria-disabled={bloqueado} aria-describedby={bloqueado ? idNota : undefined} onClick={() => (bloqueado ? undefined : aoClicar())}>
        <Icone size={22} strokeWidth={1.5} aria-hidden="true" />
        {rotulo}
      </button>
    );
  }

  return (
    <section className={styles.painel} aria-labelledby="linha-ferramenta">
      <div className={styles.passos}>
        <button type="button" className={styles.botaoIcone} aria-label={t.anterior} aria-disabled={primeiro} aria-describedby={primeiro ? idNota : undefined} onClick={() => despachar({ tipo: "vizinho", direcao: -1 })}>
          <ChevronLeft size={22} strokeWidth={1.5} aria-hidden="true" />
        </button>
        <div className={styles.nomeDoTrecho}>
          <h2 id="linha-ferramenta" className={styles.secaoTitulo}>
            {t.nome(i + 1, numeroDoVideo(linha, clipe))}
          </h2>
          <span className={[styles.ajuda, styles.mono].join(" ")}>{faixa}</span>
        </div>
        <button type="button" className={styles.botaoIcone} aria-label={t.seguinte} aria-disabled={ultimo} aria-describedby={ultimo ? idNota : undefined} onClick={() => despachar({ tipo: "vizinho", direcao: 1 })}>
          <ChevronRight size={22} strokeWidth={1.5} aria-hidden="true" />
        </button>
      </div>
      <div className={styles.grade} role="group" aria-label={t.grupo}>
        {ferramenta(t.cortar, Scissors, motivoCorte !== null, () => despachar({ tipo: "cortar" }))}
        {ferramenta(t.aparar, ChevronsRightLeft, false, () => despachar({ tipo: "painel", painel: "aparar" }))}
        {ferramenta(t.apagar, Trash2, motivoDeApagar(linha, i) !== null, () => despachar({ tipo: "apagar" }))}
        {ferramenta(t.mover, ArrowLeftRight, false, () => despachar({ tipo: "painel", painel: "mover" }))}
        {ferramenta(t.legenda, Captions, false, () => despachar({ tipo: "painel", painel: "legenda" }))}
        {ferramenta(t.som, Volume2, false, () => despachar({ tipo: "painel", painel: "som" }))}
      </div>
      <p className={styles.ajuda} id={idNota}>
        {notas.join(" ")}
      </p>
    </section>
  );
}

/* ------------------------------------------------------------------------------------------------ aparar */

function PassoDeAparar({ estado, lado, despachar }: Props & { lado: LadoDoTrecho }) {
  const t = textosEdicaoAba.linha.aparar;
  const { linha, escolhido: i } = estado;
  const clipe = linha.clipes[i];
  const inicio = iniciosDosTrechos(linha.clipes)[i];
  const valor = lado === "comeco" ? inicio : inicio + duracaoDe(clipe);
  const semTirar = motivoDeAparar(linha, i, lado, true) !== null;
  const semVoltar = motivoDeAparar(linha, i, lado, false) !== null;
  const idMotivo = useId();
  const motivo = [semTirar ? t.curto : "", semVoltar ? (lado === "comeco" ? t.semMaisAntes : t.semMaisDepois) : ""].filter(Boolean).join(" ");
  const descreve = motivo ? idMotivo : undefined;
  return (
    <div className={styles.passo}>
      <div className={styles.passoTopo}>
        <strong>{lado === "comeco" ? t.comeco : t.fim}</strong>
        <span className={styles.mono}>{relogioFino(valor)}</span>
      </div>
      <div className={styles.passoBotoes}>
        <BotaoDoPainel apagado={semTirar} motivoId={descreve} rotulo={lado === "comeco" ? t.tirarNoComeco : t.tirarNoFim} aoClicar={() => despachar({ tipo: "aparar", lado, tirar: true })}>
          {t.tirar}
        </BotaoDoPainel>
        <BotaoDoPainel apagado={semVoltar} motivoId={descreve} rotulo={lado === "comeco" ? t.voltarNoComeco : t.voltarNoFim} aoClicar={() => despachar({ tipo: "aparar", lado, tirar: false })}>
          {t.voltar}
        </BotaoDoPainel>
      </div>
      {motivo ? (
        <span className={styles.motivo} id={idMotivo}>
          {motivo}
        </span>
      ) : null}
    </div>
  );
}

function PainelAparar({ estado, despachar }: Props) {
  const t = textosEdicaoAba.linha.aparar;
  const ref = useFocoNoTitulo(estado.painel);
  const clipe = estado.linha.clipes[estado.escolhido];
  const segundos = String(Math.round(duracaoDe(clipe) * 10) / 10).replace(".", ",");
  return (
    <section className={styles.painel} aria-labelledby="linha-ferramenta">
      <Cabeca titulo={t.titulo(estado.escolhido + 1)} tituloRef={ref} aoPronto={() => despachar({ tipo: "painel", painel: "base" })} />
      <p className={styles.ajuda}>{t.ajuda(segundos)}</p>
      <PassoDeAparar estado={estado} despachar={despachar} lado="comeco" />
      <PassoDeAparar estado={estado} despachar={despachar} lado="fim" />
    </section>
  );
}

/* ------------------------------------------------------------------------------------------------ mover */

function PainelMover({ estado, despachar }: Props) {
  const t = textosEdicaoAba.linha.mover;
  const ref = useFocoNoTitulo(estado.painel);
  const { linha, escolhido: i } = estado;
  const idMotivo = useId();
  const semComeco = motivoDeMover(linha, i, -1) !== null;
  const semFim = motivoDeMover(linha, i, 1) !== null;
  const motivo = semComeco ? textosEdicaoAba.linha.ferramentas.primeiro : semFim ? textosEdicaoAba.linha.ferramentas.ultimo : "";
  return (
    <section className={styles.painel} aria-labelledby="linha-ferramenta">
      <Cabeca titulo={t.titulo(i + 1)} tituloRef={ref} aoPronto={() => despachar({ tipo: "painel", painel: "base" })} />
      <p className={styles.ajuda}>{t.ajuda(i + 1, linha.clipes.length)}</p>
      <div className={styles.passoBotoes}>
        <BotaoDoPainel apagado={semComeco} motivoId={semComeco ? idMotivo : undefined} aoClicar={() => despachar({ tipo: "mover", direcao: -1 })}>
          <ArrowLeft size={18} strokeWidth={1.5} aria-hidden="true" />
          {t.paraOComeco}
        </BotaoDoPainel>
        <BotaoDoPainel apagado={semFim} motivoId={semFim ? idMotivo : undefined} aoClicar={() => despachar({ tipo: "mover", direcao: 1 })}>
          {t.paraOFim}
          <ArrowRight size={18} strokeWidth={1.5} aria-hidden="true" />
        </BotaoDoPainel>
      </div>
      {motivo ? (
        <span className={styles.motivo} id={idMotivo}>
          {motivo}
        </span>
      ) : null}
    </section>
  );
}

/* ------------------------------------------------------------------------------------------------ legenda */

function PainelLegenda({ estado, despachar }: Props) {
  const t = textosEdicaoAba.linha.legendaDoTrecho;
  const ref = useFocoNoTitulo(estado.painel);
  const { linha, escolhido: i } = estado;
  const clipe = linha.clipes[i];
  const texto = estado.textoDoTrecho ?? clipe.legenda;
  const igual = texto.trim() === clipe.legenda;
  const max = LIMITES_DA_ABA.legendaDoTrechoMaxCaracteres;
  const nivel = nivelDoTamanho(linha.estiloDaLegenda.tamanho);
  const indiceDoNivel = NIVEIS_DO_TAMANHO.findIndex((n) => n.id === nivel);
  const idMotivoDoTexto = useId();
  const idRotuloDoTamanho = useId();
  const idChaveMaiuscula = useId();
  const estilo = linha.estiloDaLegenda;

  return (
    <section className={styles.painel} aria-labelledby="linha-ferramenta">
      <Cabeca titulo={t.titulo} tituloRef={ref} aoPronto={() => despachar({ tipo: "painel", painel: "base" })} />
      <AreaTexto
        rotulo={t.rotulo}
        placeholder={t.exemplo}
        value={texto}
        maxLength={max}
        linhasMin={2}
        contador={textosEdicaoAba.novo.contador(texto.length, max)}
        onChange={(e) => despachar({ tipo: "digitar", texto: e.target.value })}
      />
      <div className={styles.acoesPar}>
        <BotaoDoPainel apagado={igual} motivoId={igual ? idMotivoDoTexto : undefined} aoClicar={() => despachar({ tipo: "salvar-texto" })}>
          {t.salvar}
        </BotaoDoPainel>
        {igual ? (
          <span className={styles.motivo} id={idMotivoDoTexto}>
            {t.motivoDeSalvar}
          </span>
        ) : null}
        <BotaoDoPainel apagado={!clipe.legenda} aoClicar={() => despachar({ tipo: "tirar-legenda" })}>
          {t.tirar}
        </BotaoDoPainel>
      </div>

      <h3 className={styles.secaoTitulo}>{t.estilo}</h3>
      <div className={styles.campo}>
        <span className={styles.rotuloCampo} id={idRotuloDoTamanho}>
          {t.tamanho}
        </span>
        <div className={styles.tamanhoPasso} role="group" aria-labelledby={idRotuloDoTamanho}>
          <BotaoDoPainel apagado={indiceDoNivel === 0} aoClicar={() => despachar({ tipo: "tamanho", direcao: -1 })}>
            {t.menor}
          </BotaoDoPainel>
          <output>{t.niveis[nivel]}</output>
          <BotaoDoPainel apagado={indiceDoNivel === NIVEIS_DO_TAMANHO.length - 1} aoClicar={() => despachar({ tipo: "tamanho", direcao: 1 })}>
            {t.maior}
          </BotaoDoPainel>
        </div>
      </div>

      <fieldset className={styles.grupo}>
        <legend>{t.cor}</legend>
        <div className={styles.chips}>
          {CORES_DA_LEGENDA.map((c) => (
            <button key={c.id} type="button" className={styles.chip} aria-pressed={estilo.cor.toLowerCase() === c.hex.toLowerCase()} onClick={() => despachar({ tipo: "cor", hex: c.hex })}>
              <span className={styles.amostra} style={{ background: c.hex }} aria-hidden="true" />
              {t.cores[c.id]}
            </button>
          ))}
        </div>
      </fieldset>

      <fieldset className={styles.grupo}>
        <legend>{t.posicao}</legend>
        <div className={styles.chips}>
          {POSICOES_DA_LEGENDA.map((p) => (
            <button key={p} type="button" className={styles.chip} aria-pressed={estilo.posicao.vertical === p} onClick={() => despachar({ tipo: "posicao", vertical: p })}>
              {t.posicoes[p]}
            </button>
          ))}
        </div>
      </fieldset>

      <div className={styles.chaveLinha}>
        <span>
          <strong id={idChaveMaiuscula}>{t.maiusculas}</strong>
        </span>
        <ChaveLiga ligada={estilo.caixaAlta} rotuladaPor={idChaveMaiuscula} aoTrocar={(ligada) => despachar({ tipo: "caixa-alta", ligada })} />
      </div>
    </section>
  );
}

/* ------------------------------------------------------------------------------------------------ som */

function PainelSom({ estado, despachar }: Props) {
  const t = textosEdicaoAba.linha.som;
  const ref = useFocoNoTitulo(estado.painel);
  const { linha, escolhido: i } = estado;
  const clipe = linha.clipes[i];
  const inicio = iniciosDosTrechos(linha.clipes)[i];
  const faixa = textosEdicaoAba.linha.faixa(relogio(inicio), relogio(inicio + duracaoDe(clipe)));
  const comSom = somDisponivel(linha, i);
  const idChave = useId();
  const porCento = Math.round(clipe.volume * 100);
  return (
    <section className={styles.painel} aria-labelledby="linha-ferramenta">
      <Cabeca titulo={t.titulo} tituloRef={ref} aoPronto={() => despachar({ tipo: "painel", painel: "base" })} />
      <p className={styles.ajuda}>{t.trecho(numeroDoVideo(linha, clipe), faixa)}</p>
      {comSom ? (
        <>
          <div className={styles.chaveLinha}>
            <span>
              <strong id={idChave}>{t.chave}</strong>
              <span className={styles.ajuda}>{clipe.mudo ? t.desligado : t.ligado}</span>
            </span>
            <ChaveLiga ligada={!clipe.mudo} rotuladaPor={idChave} aoTrocar={(ligado) => despachar({ tipo: "som", ligado })} />
          </div>
          <div className={[styles.volumeLinha, clipe.mudo ? styles.apagado : ""].filter(Boolean).join(" ")}>
            <input
              type="range"
              min={0}
              max={100}
              step={5}
              value={porCento}
              disabled={clipe.mudo}
              aria-label={t.volume}
              aria-valuetext={t.volumeEm(porCento)}
              onChange={(e) => despachar({ tipo: "volume", valor: Number(e.target.value) / 100 })}
              onPointerUp={() => despachar({ tipo: "soltar-volume" })}
              onKeyUp={() => despachar({ tipo: "soltar-volume" })}
              onBlur={() => despachar({ tipo: "soltar-volume" })}
            />
            <output>{porCento}%</output>
          </div>
        </>
      ) : (
        <Aviso>{t.semSom}</Aviso>
      )}
      <p className={styles.ajuda}>{t.semMusica}</p>
    </section>
  );
}

/* ------------------------------------------------------------------------------------------------ o painel de agora */

export function Ferramentas({ estado, despachar }: Props) {
  switch (estado.painel) {
    case "aparar":
      return <PainelAparar estado={estado} despachar={despachar} />;
    case "mover":
      return <PainelMover estado={estado} despachar={despachar} />;
    case "legenda":
      return <PainelLegenda estado={estado} despachar={despachar} />;
    case "som":
      return <PainelSom estado={estado} despachar={despachar} />;
    case "base":
      return <Grade estado={estado} despachar={despachar} />;
  }
}
