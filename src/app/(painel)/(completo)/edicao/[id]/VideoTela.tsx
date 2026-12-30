"use client";

import { unstable_rethrow, useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";

import type { PedidoDePostar, Possibilidade, VideoCompleto } from "@/servicos/edicao-aba/contrato";
import { precisaAtualizar, telaDoVideo } from "@/servicos/edicao-aba/tela-do-video";
import { textosEdicaoAba } from "@/textos/edicao-aba";
import { dataCurta } from "@/textos/edicao-aba-tempo";
import { Toast } from "@/ui/componentes/Toast";
import { useTratarFalha } from "@/ui/ConexaoContext";
import { useFolhaNoHistorico } from "@/ui/useFolhaNoHistorico";

import { useAtualizacaoPeriodica } from "../_pecas/useAtualizacaoPeriodica";
import { aprovarAction, cancelarAction, lerVideoAction, pedirMudancaAction, postarAction } from "../acoes";

import { Entrega } from "./Entrega";
import { Espera } from "./Espera";
import { EstadoDeNaoDeu } from "./EstadoDeNaoDeu";
import { FolhaDePostar } from "./FolhaDePostar";
import { PedirMudanca } from "./PedirMudanca";

type Props = {
  inicial: { video: VideoCompleto };
  avisoNoCelular: Possibilidade;
  /** Os vídeos são os de mentira: sem fala no pedido e sem link para o Instagram. */
  deExemplo: boolean;
};

type Aviso = { texto: string; variante: "sucesso" | "erro" };

/** Perguntamos de novo a cada 3 segundos enquanto o vídeo anda sozinho. */
const INTERVALO_DO_VIDEO_MS = 3000;

/**
 * A tela de um vídeo: mostra a Espera ou a Entrega conforme o estado que o servidor diz, e pergunta de novo enquanto o vídeo anda.
 * Se a prévia ficar pronta enquanto a pessoa estava na Espera, a Espera diz "A prévia ficou pronta" e espera o toque em "Ver a prévia" (a tela não pula sozinha de debaixo dela).
 */
export function VideoTela({ inicial, avisoNoCelular, deExemplo }: Props) {
  const router = useRouter();
  const [video, setVideo] = useState(inicial.video);
  const comecouNaEspera = useRef(telaDoVideo(inicial.video).tela === "espera");
  const [viuAPrevia, setViuAPrevia] = useState(false);
  const [avisar, setAvisar] = useState(false);
  const [aprovando, setAprovando] = useState(false);
  const [cancelando, setCancelando] = useState(false);
  const [pedirAberto, setPedirAberto] = useState(false);
  const [postarAberto, setPostarAberto] = useState(false);
  const [aviso, setAviso] = useState<Aviso | null>(null);
  const tituloRef = useRef<HTMLHeadingElement>(null);

  const pedir = useFolhaNoHistorico(pedirAberto, () => setPedirAberto(false));
  const postar = useFolhaNoHistorico(postarAberto, () => setPostarAberto(false));

  const atualizar = useCallback(async () => {
    const resposta = await lerVideoAction(video.id);
    // O vídeo sumiu, a chave desligou ou o admin está só olhando: insistir não muda nada.
    if (!resposta.ok) return false;
    setVideo(resposta.dado.video);
  }, [video.id]);
  useAtualizacaoPeriodica(precisaAtualizar(video), atualizar, INTERVALO_DO_VIDEO_MS);

  const tela = telaDoVideo(video);
  // A prévia ficou pronta com a pessoa na Espera: ela só passa para a Entrega quando tocar em "Ver a prévia".
  const prontaNaEspera = tela.tela === "entrega" && tela.momento === "previa" && comecouNaEspera.current && !viuAPrevia;
  const nome = prontaNaEspera ? "espera-pronta" : tela.tela === "entrega" ? `entrega-${tela.momento}` : tela.tela === "espera" ? "espera" : "falhou";

  // Ao trocar de tela, o foco vai para o título: o leitor de tela anuncia onde a pessoa está, e o teclado não fica no que sumiu.
  const primeiraVez = useRef(true);
  useEffect(() => {
    if (primeiraVez.current) {
      primeiraVez.current = false;
      return;
    }
    tituloRef.current?.focus();
  }, [nome]);

  function avisarPessoa(texto: string, variante: Aviso["variante"] = "sucesso") {
    setAviso({ texto, variante });
  }
  // O aviso fecha sozinho depois de uns segundos. A função tem de ser a mesma a cada desenho da tela: a tela se refaz a cada resposta do servidor e uma função nova reiniciaria a contagem do aviso.
  const fecharAviso = useCallback(() => setAviso(null), []);

  const tratarFalha = useTratarFalha();
  // Sem internet a ação estoura em vez de responder: a tela diz o que houve e solta o botão. O redirecionamento da cobrança segue adiante.
  function fraseDaFalha(falha: unknown): string {
    unstable_rethrow(falha);
    return tratarFalha(falha, textosEdicaoAba.entrega.erroGenerico, textosEdicaoAba.entrega.semConexao);
  }

  // Cada ação que redireciona não devolve resposta: a tela já está indo embora.
  async function aprovar() {
    if (aprovando) return;
    setAprovando(true);
    try {
      const resposta = await aprovarAction(video.id);
      if (!resposta) return;
      if (!resposta.ok) return avisarPessoa(resposta.erro, "erro");
      setVideo(resposta.dado);
    } catch (falha) {
      avisarPessoa(fraseDaFalha(falha), "erro");
    } finally {
      setAprovando(false);
    }
  }

  async function cancelarEnvio() {
    if (cancelando) return;
    setCancelando(true);
    try {
      const resposta = await cancelarAction(video.id);
      if (!resposta) return;
      if (!resposta.ok) {
        setCancelando(false);
        return avisarPessoa(resposta.erro, "erro");
      }
      router.replace("/edicao");
    } catch (falha) {
      setCancelando(false);
      avisarPessoa(fraseDaFalha(falha), "erro");
    }
  }

  async function enviarPedido(texto: string): Promise<string | null> {
    try {
      const resposta = await pedirMudancaAction(video.id, texto);
      if (!resposta) return null;
      if (!resposta.ok) return resposta.erro;
      setVideo(resposta.dado);
      setViuAPrevia(false);
      comecouNaEspera.current = true;
      pedir.fechar();
      return null;
    } catch (falha) {
      return fraseDaFalha(falha);
    }
  }

  async function publicar(pedido: PedidoDePostar): Promise<string | null> {
    try {
      const resposta = await postarAction(video.id, pedido);
      if (!resposta) return null;
      if (!resposta.ok) return resposta.erro;
      setVideo(resposta.dado);
      postar.fechar();
      avisarPessoa(textosEdicaoAba.entrega.postado.titulo);
      return null;
    } catch (falha) {
      return fraseDaFalha(falha);
    }
  }

  const e = textosEdicaoAba.entrega;
  const corpo =
    tela.tela === "falhou" ? (
      <EstadoDeNaoDeu video={video} codigo={video.falha ?? "nao-montou"} guardadoAte={video.guardadoAte ? dataCurta(video.guardadoAte) : null} />
    ) : tela.tela === "espera" || prontaNaEspera ? (
      <Espera
        video={video}
        etapa={tela.tela === "espera" ? tela.etapa : 3}
        refazendo={tela.tela === "espera" && tela.refazendo}
        pronta={prontaNaEspera}
        avisoNoCelular={avisoNoCelular}
        avisarNoCelular={avisar}
        aoTrocarAviso={setAvisar}
        aoVerPrevia={() => setViuAPrevia(true)}
        aoCancelarEnvio={() => void cancelarEnvio()}
        cancelando={cancelando}
        tituloRef={tituloRef}
      />
    ) : (
      <Entrega
        video={video}
        momento={tela.momento}
        deExemplo={deExemplo}
        aprovando={aprovando}
        aoAprovar={() => void aprovar()}
        aoPedirMudanca={() => setPedirAberto(true)}
        aoPostar={() => setPostarAberto(true)}
        aoBaixar={(qual) => avisarPessoa(qual === "video" ? e.aviso.baixando : e.aviso.baixandoLegenda)}
        tituloRef={tituloRef}
      />
    );

  return (
    <>
      {corpo}
      <PedirMudanca aberto={pedirAberto} aoFechar={pedir.fechar} ajustesRestantes={video.ajustesRestantes} deExemplo={deExemplo} aoEnviar={enviarPedido} />
      {video.instagram ? <FolhaDePostar aberto={postarAberto} aoFechar={postar.fechar} conta={video.instagram} legendaInicial={video.legendaDoPost} aoPublicar={publicar} /> : null}
      <Toast texto={aviso?.texto ?? ""} aberto={aviso !== null} variante={aviso?.variante ?? "sucesso"} onFechar={fecharAviso} />
    </>
  );
}
