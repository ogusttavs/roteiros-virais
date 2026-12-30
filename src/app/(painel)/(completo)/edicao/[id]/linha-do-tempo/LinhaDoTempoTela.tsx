"use client";

import { Mic, Type, ZoomIn, ZoomOut } from "lucide-react";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useReducer, useState } from "react";

import type { CodigoDeRecusa, LinhaDoTempoDoVideo, Possibilidade } from "@/servicos/edicao-aba/contrato";
import { estadoInicial, jaMexeu, reduzir } from "@/servicos/edicao-aba/estado-da-linha";
import { duracaoDaLinha } from "@/servicos/edicao-aba/linha-do-tempo";
import { frasesDeIndisponivel, textosEdicaoAba } from "@/textos/edicao-aba";
import { Botao } from "@/ui/componentes/Botao";
import { Folha } from "@/ui/componentes/Folha";
import { Toast } from "@/ui/componentes/Toast";
import { useFolhaNoHistorico } from "@/ui/useFolhaNoHistorico";

import { Aviso } from "../../_pecas/Aviso";
import { pedirMudancaAction, salvarLinhaAction } from "../../acoes";
import { PedirMudanca } from "../PedirMudanca";

import { Camada } from "./Camada";
import { Controles } from "./Controles";
import { Ferramentas } from "./Ferramentas";
import styles from "./LinhaDoTempoTela.module.css";
import { PreviaDaLinha } from "./PreviaDaLinha";
import { NIVEIS_DO_ZOOM, Trilhas, ZOOM_PADRAO } from "./Trilhas";

type Props = {
  dados: LinhaDoTempoDoVideo;
  /** Quantos pedidos de mudança por texto ainda cabem neste vídeo. */
  ajustesRestantes: number;
  /** Se dá para pedir uma mudança por texto agora, ou por quê não. */
  pedirMudanca: Possibilidade;
  /** Na versão de exemplo o pedido é só escrito. */
  deExemplo: boolean;
};

type ErroAoConcluir = { frase: string; codigo?: CodigoDeRecusa };

/** O tique da reprodução: a linha vertical anda um quarto de segundo a cada um quarto de segundo. */
const PASSO_DA_REPRODUCAO_S = 0.25;

/**
 * A tela da linha do tempo. Quem manda no que acontece é `estado-da-linha.ts` (puro e testado); aqui moram só o desenho, o relógio da reprodução e a conversa com o servidor.
 *  - Concluir grava a linha (uma ação do servidor, que confere tudo de novo) e volta para o vídeo; sem ter mexido em nada, só volta;
 *  - Voltar, depois de mexer, pergunta antes de descartar;
 *  - o servidor pode recusar com "a edição mudou" (um pedido por texto refez o vídeo no meio): a tela diz e oferece abrir de novo, em vez de gravar por cima.
 */
export function LinhaDoTempoTela({ dados, ajustesRestantes, pedirMudanca, deExemplo }: Props) {
  const router = useRouter();
  const t = textosEdicaoAba.linha;
  const [estado, despachar] = useReducer(reduzir, dados.linha, estadoInicial);
  const [zoom, setZoom] = useState<number>(ZOOM_PADRAO);
  const [concluindo, setConcluindo] = useState(false);
  const [erro, setErro] = useState<ErroAoConcluir | null>(null);
  const [descartarAberto, setDescartarAberto] = useState(false);
  const [pedirAberto, setPedirAberto] = useState(false);
  const [avisoFechado, setAvisoFechado] = useState(0);

  const voltarHref = `/edicao/${encodeURIComponent(dados.videoId)}`;
  const mexeu = jaMexeu(estado);
  const total = duracaoDaLinha(estado.linha);
  const px = NIVEIS_DO_ZOOM[zoom];

  const descartar = useFolhaNoHistorico(descartarAberto, () => setDescartarAberto(false));
  const pedir = useFolhaNoHistorico(pedirAberto, () => setPedirAberto(false));

  // A reprodução: um tique a cada quarto de segundo, só enquanto está tocando. O fim da linha para a reprodução (o estado cuida disso).
  useEffect(() => {
    if (!estado.tocando) return;
    const id = setInterval(() => despachar({ tipo: "tique", passo: PASSO_DA_REPRODUCAO_S }), PASSO_DA_REPRODUCAO_S * 1000);
    return () => clearInterval(id);
  }, [estado.tocando]);

  // O aviso curto da última mudança ("Trecho cortado em dois."). A função de fechar muda só quando chega um aviso novo.
  const fecharAviso = useCallback(() => setAvisoFechado(estado.numeroDoAviso), [estado.numeroDoAviso]);
  const textoDoAviso =
    estado.aviso === "cortado" ? t.avisos.cortado : estado.aviso === "apagado" ? t.avisos.apagado : estado.aviso === "legenda-tirada" ? t.avisos.legendaTirada : "";

  async function concluir() {
    if (concluindo) return;
    if (!mexeu) {
      router.replace(voltarHref);
      return;
    }
    setConcluindo(true);
    setErro(null);
    try {
      const resposta = await salvarLinhaAction(dados.videoId, estado.linha, dados.revisao);
      if (!resposta.ok) {
        setErro({ frase: resposta.erro, codigo: resposta.codigo });
        setConcluindo(false);
        return;
      }
      router.replace(voltarHref);
    } catch {
      // A rede caiu no meio: o que a pessoa fez continua na tela, e ela pode tentar de novo.
      setErro({ frase: textosEdicaoAba.entrega.semConexao });
      setConcluindo(false);
    }
  }

  async function enviarPedido(texto: string): Promise<string | null> {
    try {
      const resposta = await pedirMudancaAction(dados.videoId, texto);
      if (!resposta.ok) return resposta.erro;
    } catch {
      return textosEdicaoAba.entrega.semConexao;
    }
    pedir.fecharENavegar(() => router.replace(voltarHref));
    return null;
  }

  const semAjuste = !pedirMudanca.disponivel;

  const acaoPrincipal = (
    <Botao variante="primario" onClick={() => void concluir()} carregando={concluindo}>
      {t.concluir}
    </Botao>
  );

  const fixo = (
    <div className={styles.fixo}>
      <PreviaDaLinha linha={estado.linha} agulha={estado.agulha} />
      <Controles
        tocando={estado.tocando}
        agulha={estado.agulha}
        total={total}
        podeDesfazer={estado.historico.passado.length > 0 || estado.antesDoVolume !== null}
        podeRefazer={estado.historico.futuro.length > 0}
        aoTocar={() => despachar({ tipo: estado.tocando ? "pausar" : "tocar" })}
        aoLevarAgulha={(segundos) => despachar({ tipo: "agulha", segundos })}
        aoDesfazer={() => despachar({ tipo: "desfazer" })}
        aoRefazer={() => despachar({ tipo: "refazer" })}
      />
    </div>
  );

  const pe = (
    <div className={styles.pe}>
      <div className={styles.peMiolo}>
        <button type="button" className={styles.pede} aria-haspopup="dialog" aria-disabled={semAjuste} aria-describedby={semAjuste ? "linha-sem-ajuste" : undefined} onClick={() => (semAjuste ? undefined : setPedirAberto(true))}>
          <span>{t.pedirMudanca}</span>
          {deExemplo ? <Type size={22} strokeWidth={1.5} aria-hidden="true" /> : <Mic size={22} strokeWidth={1.5} aria-hidden="true" />}
        </button>
        {pedirMudanca.disponivel ? null : (
          <p className={styles.motivo} id="linha-sem-ajuste">
            {frasesDeIndisponivel[pedirMudanca.motivo]}
          </p>
        )}
      </div>
    </div>
  );

  return (
    <>
      <Camada voltar={mexeu ? { aoClicar: () => setDescartarAberto(true) } : { href: voltarHref }} acaoPrincipal={acaoPrincipal} fixo={fixo} pe={pe}>
        <div className={styles.corpo}>
          {erro ? (
            <div className={styles.aviso}>
              <Aviso tom="erro" papel="alert">
                {erro.frase}
              </Aviso>
              {erro.codigo === "linha-mudou" ? (
                <Botao variante="secundario" onClick={() => router.refresh()}>
                  {t.abrirDeNovo}
                </Botao>
              ) : null}
            </div>
          ) : null}

          <Trilhas
            linha={estado.linha}
            escolhido={estado.escolhido}
            agulha={estado.agulha}
            px={px}
            aoEscolher={(indice) => despachar({ tipo: "escolher", indice })}
            aoAbrirAparar={() => despachar({ tipo: "painel", painel: "aparar" })}
            aoAbrirLegenda={(indice) => {
              despachar({ tipo: "escolher", indice });
              despachar({ tipo: "painel", painel: "legenda" });
            }}
          />

          <div className={styles.zoom}>
            <button type="button" className={styles.botaoIcone} aria-label={t.trilhas.afastar} aria-disabled={zoom === 0} onClick={() => setZoom((z) => Math.max(0, z - 1))}>
              <ZoomOut size={22} strokeWidth={1.5} aria-hidden="true" />
            </button>
            <button type="button" className={styles.botaoIcone} aria-label={t.trilhas.aproximar} aria-disabled={zoom === NIVEIS_DO_ZOOM.length - 1} onClick={() => setZoom((z) => Math.min(NIVEIS_DO_ZOOM.length - 1, z + 1))}>
              <ZoomIn size={22} strokeWidth={1.5} aria-hidden="true" />
            </button>
          </div>

          <Ferramentas estado={estado} despachar={despachar} />
        </div>
      </Camada>

      <PedirMudanca aberto={pedirAberto} aoFechar={pedir.fechar} ajustesRestantes={ajustesRestantes} deExemplo={deExemplo} aviso={mexeu ? t.pedirComMudancas : undefined} aoEnviar={enviarPedido} />

      <Folha
        titulo={t.descartar.titulo}
        aberto={descartarAberto}
        aoFechar={descartar.fechar}
        rodape={
          <div className={styles.peDaFolha}>
            <Botao variante="primario" tamanho="lg" onClick={descartar.fechar}>
              {t.descartar.continuar}
            </Botao>
            <Botao variante="perigo" tamanho="lg" onClick={() => descartar.fecharENavegar(() => router.replace(voltarHref))}>
              {t.descartar.descartar}
            </Botao>
          </div>
        }
      >
        <p>{t.descartar.texto}</p>
      </Folha>

      <Toast texto={textoDoAviso} aberto={estado.aviso !== null && estado.numeroDoAviso > avisoFechado} onFechar={fecharAviso} />
    </>
  );
}
