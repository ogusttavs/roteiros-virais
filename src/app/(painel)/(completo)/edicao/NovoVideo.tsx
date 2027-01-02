"use client";

import { Check, Link2, Mic, Plus, Sparkles, Type, Upload, X } from "lucide-react";
import Link from "next/link";
import { unstable_rethrow, useRouter } from "next/navigation";
import { useEffect, useRef, useState, type ChangeEvent, type MouseEvent, type ReactNode } from "react";

import type { ContextoDoNovoVideo, PedidoDeNovoVideo } from "@/servicos/edicao-aba/contrato";
import { LIMITES_DA_ABA } from "@/servicos/edicao-aba/limites";
import {
  adicionarVideos,
  avaliarArquivo,
  montarPedido,
  motivoDoBotao,
  rascunhoInicial,
  registrarDuracao,
  roteiroDoPedido,
  somaDasDuracoes,
  tirarVideo,
  type ArquivoEscolhido,
  type JeitoNaTela,
  type MotivoDoBotao,
  type Rascunho,
  type TipoDeReferencia,
} from "@/servicos/edicao-aba/novo-pedido";
import { fraseDaEdicao } from "@/textos/edicao";
import { fraseDeRecusa, frasesDeIndisponivel, textosEdicaoAba } from "@/textos/edicao-aba";
import { duracaoCurta, quandoFoi } from "@/textos/edicao-aba-tempo";
import { Campo } from "@/ui/componentes/Campo";
import { CampoComFala } from "@/ui/componentes/CampoComFala";
import { ChaveLiga } from "@/ui/componentes/ChaveLiga";
import { Chips } from "@/ui/componentes/Chips";
import { Folha } from "@/ui/componentes/Folha";
import { useTratarFalha } from "@/ui/ConexaoContext";

import { Aviso } from "./_pecas/Aviso";
import { Barra } from "./_pecas/Barra";
import { BotaoComMotivo } from "./_pecas/BotaoComMotivo";
import { CampoDoPedido } from "./_pecas/CampoDoPedido";
import { Capa } from "./_pecas/Capa";
import { corDaCapa } from "./_pecas/capa-cor";
import { cancelarAction, criarAction, lerVideoAction } from "./acoes";
import { conferirEnvio, ENVIO_EM_ABERTO_ATE_MS, ESPERA_POR_RESPOSTA_MS, perguntarPeloVideo, type PerguntaEmVoo, type SituacaoDoEnvio } from "./conferir-envio";
import { enviarVideos, lerDuracaoDoVideo, type ArquivoParaEnviar, type ResultadoDoEnvio } from "./enviar-videos";
import { enviarVideosDeExemplo } from "./enviar-videos-de-exemplo";
import styles from "./NovoVideo.module.css";
import { avisoDaRecusaDoEnvio, avisoDaRecusaDoPedido, avisoSemSessao, type AvisoDeErro } from "./recusa-do-envio";
import { sessaoAcabou } from "./sessao-acabou";

type Props = {
  aberto: boolean;
  aoFechar: () => void;
  /** Fecha a folha e vai para outra tela trocando a entrada do histórico (`useFolhaNoHistorico.fecharENavegar`). */
  fecharENavegar: (navegar: () => void) => void;
  /** Avisa a tela de fora se há um envio em andamento: enquanto há, a folha não fecha por engano. */
  aoMudarOcupado: (ocupado: boolean) => void;
  /** O vídeo de uma tentativa anterior chegou e não é o que a pessoa está mandando agora: a lista de fora precisa mostrá-lo. */
  aoAnteriorChegar: () => void;
  contexto: ContextoDoNovoVideo;
  /** A hora do servidor, para escrever "No ar há 3 dias" sem confiar no relógio do aparelho. */
  agora: string;
  deExemplo: boolean;
};

const JEITOS: { id: JeitoNaTela; icone: ReactNode }[] = [
  { id: "referencia", icone: <Link2 size={22} strokeWidth={1.5} aria-hidden="true" /> },
  { id: "falar", icone: <Mic size={22} strokeWidth={1.5} aria-hidden="true" /> },
  { id: "escrever", icone: <Type size={22} strokeWidth={1.5} aria-hidden="true" /> },
  { id: "nada", icone: <Sparkles size={22} strokeWidth={1.5} aria-hidden="true" /> },
];

const TIPOS_DE_REFERENCIA: TipoDeReferencia[] = ["link", "arquivo", "setor"];

/** Uma tentativa de envio: o vídeo pedido, o arquivo e o que foi pedido junto (roteiro e jeito de pedir), para uma tentativa nunca passar por outra. */
type Envio = { videoId: string; arquivo: File | undefined; pedido: string };
/** A tentativa que ninguém confirmou desfeita (a rede caiu, a pessoa cancelou). `caiuEm`: o envio parou depois que o arquivo foi inteiro, e o servidor ainda podia estar recebendo. */
type Pendente = Envio & { caiuEm?: number };
type Recusado = Extract<ResultadoDoEnvio, { motivo: "recusado" }>;

/** O pedido sem o arquivo: o arquivo é comparado por ele mesmo. */
const assinaturaDoPedido = (pedido: PedidoDeNovoVideo) => JSON.stringify([pedido.roteiroId, pedido.pedido]);

const aindaEmAberto = ({ caiuEm }: Pendente) => caiuEm !== undefined && Date.now() - caiuEm < ENVIO_EM_ABERTO_ATE_MS;

function frasePorQueApagado(motivo: MotivoDoBotao): string {
  const m = textosEdicaoAba.novo.motivo;
  if (motivo.tipo === "servidor") return frasesDeIndisponivel[motivo.motivo];
  switch (motivo.falta) {
    case "roteiro":
      return m.semRoteiro;
    case "videos":
      return m.semVideos;
    case "lendo":
      return m.aindaLendo;
    case "curto":
      return fraseDaEdicao("curto");
    case "longo":
      return fraseDaEdicao("longo");
    case "minutos":
      return fraseDeRecusa("minutos-demais");
    case "texto":
      return m.semTexto;
    case "fala":
      return m.semAudio;
    case "link":
      return m.semLink;
    case "arquivo-de-referencia":
      return m.semArquivoDeReferencia;
    case "referencia-do-setor":
      return m.semReferenciaDoSetor;
  }
}

export function NovoVideo({ aberto, aoFechar, fecharENavegar, aoMudarOcupado, aoAnteriorChegar, contexto, agora, deExemplo }: Props) {
  const t = textosEdicaoAba.novo;
  const router = useRouter();
  const tratarFalha = useTratarFalha();
  const [rascunho, setRascunho] = useState<Rascunho>(() => rascunhoInicial(contexto));
  const [fase, setFase] = useState<"preencher" | "enviando">("preencher");
  const [criando, setCriando] = useState(false);
  const [subindo, setSubindo] = useState(false);
  /** O envio parou sem dizer se o vídeo chegou, e a tela está perguntando ao servidor o que houve. */
  const [conferindo, setConferindo] = useState(false);
  const [erro, setErro] = useState<AvisoDeErro | null>(null);
  const [progresso, setProgresso] = useState<number[]>([]);
  const arquivos = useRef(new Map<string, File>());
  const contador = useRef(0);
  const aborto = useRef<AbortController | null>(null);
  const entradaDosVideos = useRef<HTMLInputElement>(null);
  const entradaDaReferencia = useRef<HTMLInputElement>(null);
  const rodapeDaFolha = useRef<HTMLDivElement>(null);
  /** Trava o clique duplo: o estado só muda na próxima pintura, e o segundo toque pode chegar antes. */
  const emCurso = useRef(false);
  const tentativa = useRef(0);
  /** A tentativa anterior que ficou pendente: é resolvida antes de pedir outra. */
  const pendente = useRef<Pendente | null>(null);
  const perguntaEmVoo: PerguntaEmVoo = useRef(null);
  const desmontado = useRef(false);

  // O que o servidor de verdade aceita hoje vem no contexto, e a tela só oferece isso.
  const { videosPorEdicao, roteiroObrigatorio, jeitos: jeitosLigados } = contexto.ligado;
  const um = videosPorEdicao === 1;
  const dosVideos = um ? { ...t.videos, ...t.um } : t.videos;
  const tituloDoEnvio = um ? t.um.envioTitulo : t.envio.titulo;

  // Fechar ou recarregar a página com o pedido indo ou o arquivo subindo pergunta antes.
  const ocupadoNoServidor = criando || subindo || conferindo;
  useEffect(() => {
    if (!ocupadoNoServidor) return;
    function avisar(evento: BeforeUnloadEvent) {
      evento.preventDefault();
      evento.returnValue = "";
    }
    window.addEventListener("beforeunload", avisar);
    return () => window.removeEventListener("beforeunload", avisar);
  }, [ocupadoNoServidor]);
  // Saiu da tela com o envio andando: ele para.
  useEffect(() => {
    desmontado.current = false;
    return () => {
      desmontado.current = true;
      aborto.current?.abort();
    };
  }, []);

  // O botão com o foco sai da tela quando o envio começa ou volta: o foco vai para o botão do rodapé de agora, para o teclado e o leitor de tela não se perderem.
  useEffect(() => {
    if (!criando && document.activeElement === document.body) rodapeDaFolha.current?.querySelector("button")?.focus({ preventScroll: true });
  }, [fase, criando, erro]);

  /** Lê os arquivos que a pessoa escolheu: recusa o que não serve, guarda o que serve e pergunta ao navegador quanto cada um dura. */
  function escolheuVideos(evento: ChangeEvent<HTMLInputElement>) {
    const escolhidos = Array.from(evento.currentTarget.files ?? []);
    evento.currentTarget.value = "";
    if (escolhidos.length === 0) return;

    let recusa: string | null = null;
    const novos: ArquivoEscolhido[] = [];
    for (const arquivo of escolhidos) {
      const codigo = avaliarArquivo(arquivo);
      if (codigo) {
        recusa = fraseDaEdicao(codigo);
        continue;
      }
      contador.current += 1;
      const chave = `v${contador.current}`;
      arquivos.current.set(chave, arquivo);
      novos.push({ chave, nome: arquivo.name, bytes: arquivo.size, duracaoS: null, lendo: true, tipo: arquivo.type });
    }

    const { rascunho: seguinte, recusa: recusaDoLimite } = adicionarVideos(rascunho, novos, videosPorEdicao);
    // O que ficou de fora (além do limite, ou trocado por outro) não precisa mais do arquivo.
    const ficam = new Set(seguinte.videos.map((v) => v.chave));
    for (const v of [...rascunho.videos, ...novos]) {
      if (!ficam.has(v.chave)) arquivos.current.delete(v.chave);
    }
    setRascunho(seguinte);
    const frase = recusaDoLimite ? fraseDeRecusa(recusaDoLimite) : recusa;
    setErro(frase ? { frase } : null);

    for (const v of novos) {
      const arquivo = arquivos.current.get(v.chave);
      if (!arquivo) continue;
      void lerDuracaoDoVideo(arquivo).then((duracao) => setRascunho((atual) => registrarDuracao(atual, v.chave, duracao)));
    }
  }

  function escolheuReferencia(evento: ChangeEvent<HTMLInputElement>) {
    const arquivo = evento.currentTarget.files?.[0];
    evento.currentTarget.value = "";
    if (!arquivo) return;
    const codigo = avaliarArquivo(arquivo);
    if (codigo) {
      setErro({ frase: fraseDaEdicao(codigo) });
      return;
    }
    contador.current += 1;
    const chave = `r${contador.current}`;
    arquivos.current.set(chave, arquivo);
    setErro(null);
    setRascunho((atual) => ({ ...atual, arquivoDeReferencia: { chave, nome: arquivo.name, bytes: arquivo.size, duracaoS: null, lendo: false } }));
  }

  function tirar(chave: string) {
    arquivos.current.delete(chave);
    setErro(null);
    setRascunho((atual) => tirarVideo(atual, chave));
  }

  function abrirVideo(videoId: string) {
    pendente.current = null;
    aoMudarOcupado(false);
    fecharENavegar(() => router.replace(`/edicao/${encodeURIComponent(videoId)}`));
  }

  /** Desfaz o pedido sem a tela esperar (sem internet ele só falha): o que não confirmar fica para a próxima tentativa. */
  function desfazerDepois(envio: Envio, aoNaoConfirmar?: () => void) {
    pendente.current = envio;
    void cancelarAction(envio.videoId)
      .then((resposta) => {
        if (!resposta?.ok) return aoNaoConfirmar?.();
        if (pendente.current?.videoId === envio.videoId) pendente.current = null;
      })
      .catch(() => aoNaoConfirmar?.());
  }

  const perguntar = (videoId: string, limiteMs: number, sinal?: AbortSignal) => perguntarPeloVideo(perguntaEmVoo, videoId, lerVideoAction, limiteMs, sinal);

  /** O vídeo de uma tentativa anterior já chegou ao servidor (a resposta é que se perdeu)? Sem resposta, o pedido que vem a seguir decide. */
  async function chegouAoServidor(videoId: string): Promise<boolean> {
    return (await perguntar(videoId, ESPERA_POR_RESPOSTA_MS)).tipo === "chegou";
  }

  /** A pessoa cancelou o envio (antes de terminar, ou enquanto a tela conferia). */
  function avisarCancelado(envio: Envio, desta: number) {
    setFase("preencher");
    setErro({ frase: t.envio.cancelado });
    desfazerDepois(envio, () => {
      if (tentativa.current === desta) setErro({ frase: t.envio.canceladoSemDesfazer });
    });
  }

  /**
   * A conexão caiu no envio, ou veio um erro que não diz se o vídeo chegou (o proxy pode responder 502 com ele inteiro no servidor): pergunta o que houve antes de dizer qualquer coisa. Só desfaz
   * o que com certeza não chegou inteiro. `recusa`: a resposta de erro, quando houve uma.
   */
  async function conferirOQueHouve(envio: Envio, enviouTudo: boolean, recusa?: Recusado) {
    const { videoId } = envio;
    const desta = tentativa.current;
    const controle = new AbortController();
    aborto.current = controle;
    // Com a frase do aplicativo, o erro é a resposta final dele: não há o que esperar. Sem ela (o proxy), o servidor pode seguir recebendo.
    const podeEstarChegando = enviouTudo && !recusa?.erro;
    // Guardado antes de perguntar: se algo interromper aqui, o próximo toque resolve.
    pendente.current = { ...envio, caiuEm: podeEstarChegando ? Date.now() : undefined };
    setConferindo(true);
    let situacao: SituacaoDoEnvio;
    try {
      situacao = await conferirEnvio({ perguntar: (limiteMs) => perguntar(videoId, limiteMs, controle.signal), enviouTudo: podeEstarChegando, sinal: controle.signal });
    } finally {
      aborto.current = null;
      setConferindo(false);
    }
    if (situacao.tipo === "chegou") return abrirVideo(videoId);
    // Quem saiu da tela não cancelou nada: o vídeo pode ter chegado.
    if (situacao.tipo === "parada") return desmontado.current ? undefined : avisarCancelado(envio, desta);
    setFase("preencher");
    if (situacao.tipo === "sumiu") {
      pendente.current = null;
      return setErro({ frase: fraseDaEdicao("envio-cancelado") });
    }
    // O servidor recusou o vídeo por outro motivo: vale o dele, e não há o que desfazer.
    if (situacao.tipo === "falhou" && situacao.falha && situacao.falha !== "envio-interrompido") {
      pendente.current = null;
      return setErro({ frase: fraseDaEdicao(situacao.falha) });
    }
    // O app só diz que está sem conexão quando a conexão caiu e o servidor continua sem responder.
    const avisarDaQueda = (frase: string) => setErro({ frase: !recusa && situacao.tipo === "sem-resposta" ? tratarFalha(new TypeError("Failed to fetch"), t.envio.falhou, frase) : frase });
    // Pode estar inteiro no servidor: nada é desfeito, e o próximo toque confere de novo.
    if (podeEstarChegando && situacao.tipo === "recebendo") return setErro({ frase: t.envio.aindaRecebendo });
    if (podeEstarChegando && situacao.tipo === "sem-resposta") return avisarDaQueda(t.envio.semConferir);
    if (recusa) setErro(avisoDaRecusaDoEnvio(recusa));
    else avisarDaQueda(t.envio.caiu);
    desfazerDepois(envio);
  }

  /**
   * O pedido da tentativa anterior ainda está de pé e o servidor não aceita outro: desfaz. Devolve o id quando não dá mais para desfazer porque o vídeo já chegou e é o mesmo arquivo e o mesmo
   * pedido de agora: aí é só abrir, sem mandar de novo.
   */
  async function desfazerAnterior(arquivoAtual: File | undefined, pedidoAtual: string): Promise<string | null> {
    const anterior = pendente.current;
    if (!anterior) return null;
    const desfeito = await cancelarAction(anterior.videoId);
    if (!desfeito) return null;
    if (desfeito.ok || desfeito.codigo === "video-nao-achado") {
      pendente.current = null;
      return null;
    }
    if (desfeito.codigo !== "nao-e-a-hora") return null;
    pendente.current = null;
    return anterior.arquivo === arquivoAtual && anterior.pedido === pedidoAtual && (await chegouAoServidor(anterior.videoId)) ? anterior.videoId : null;
  }

  /** O anterior chegou e o que está escolhido agora é outra coisa: avisa e mostra onde ele está. Nada é mandado neste toque. */
  function avisarQueChegou(videoId: string): false {
    pendente.current = null;
    // A conta do mês e a lista de Seus vídeos passam a contar o anterior.
    router.refresh();
    aoAnteriorChegar();
    setErro({ frase: t.envio.anteriorChegou, link: { href: `/edicao/${encodeURIComponent(videoId)}`, rotulo: t.envio.verAnterior, aoTocar: () => abrirVideo(videoId) } });
    return false;
  }

  function parar(frase: string): false {
    setErro({ frase });
    return false;
  }

  /** Não deu para saber do anterior, e ele pode ter chegado. Sem a sessão a pergunta falha sempre: aí o que a pessoa precisa ouvir é que tem de entrar de novo. */
  async function pararSemSaber(frase: string): Promise<false> {
    if (!perguntaEmVoo.current && (await sessaoAcabou())) {
      setErro(avisoSemSessao());
      return false;
    }
    return parar(frase);
  }

  function esquecerOAnterior(): true {
    pendente.current = null;
    return true;
  }

  /**
   * O que a pessoa pede agora é diferente do que ficou pendente (outro vídeo, outro roteiro ou outro jeito de pedir): o anterior é resolvido antes. Com outro roteiro o servidor aceita o novo na
   * hora, e o anterior, que pode ter chegado, viraria outra edição sem ninguém saber. Falso quando não dá para seguir: a tela já disse o motivo.
   */
  async function resolverOAnterior(anterior: Pendente): Promise<boolean> {
    let situacao = await perguntar(anterior.videoId, ESPERA_POR_RESPOSTA_MS);
    if (situacao.tipo === "recebendo" && aindaEmAberto(anterior)) return parar(t.envio.anteriorAindaChegando);
    // Um arquivo que foi inteiro pode ter chegado: sem saber, não se pede outro. E com a pergunta ainda no ar, qualquer outra ação entraria na fila atrás dela.
    if (situacao.tipo === "sem-resposta" && (anterior.caiuEm !== undefined || perguntaEmVoo.current)) return pararSemSaber(t.envio.anteriorSemConferir);
    if (situacao.tipo === "recebendo" || situacao.tipo === "sem-resposta") {
      // Nunca foi inteiro, ou o servidor já devia ter desistido dele: desfaz, e só segue se o servidor confirmar.
      const desfeito = await cancelarAction(anterior.videoId);
      if (!desfeito) return false;
      if (desfeito.ok || desfeito.codigo === "video-nao-achado") return esquecerOAnterior();
      if (desfeito.codigo !== "nao-e-a-hora") return parar(desfeito.erro);
      // O servidor não deixou: o vídeo chegou ou falhou nesse meio tempo.
      situacao = await perguntar(anterior.videoId, ESPERA_POR_RESPOSTA_MS);
    }
    if (situacao.tipo === "chegou") return avisarQueChegou(anterior.videoId);
    if (situacao.tipo === "sumiu" || situacao.tipo === "falhou") return esquecerOAnterior();
    return parar(t.envio.anteriorSemConferir);
  }

  async function tratarRecusa(envio: Envio, recusa: Recusado) {
    const { videoId } = envio;
    // Este vídeo já não espera arquivo (o servidor também responde assim quando o navegador repete um envio que ele fechou por ter sido cancelado): quem diz o que houve é o próprio vídeo.
    if (recusa.codigo === "em-andamento") {
      const lido = await lerVideoAction(videoId);
      // Um envio anterior já chegou: é só abrir.
      if (lido?.ok && lido.dado.video.estado !== "falhou") return abrirVideo(videoId);
      // Não deu, ou foi cancelado (some da aba): a razão dele, nunca "espere ele ficar pronto".
      if (lido?.ok) return setErro({ frase: fraseDaEdicao(lido.dado.video.falha ?? "envio-interrompido") });
      if (lido?.codigo === "video-nao-achado") return setErro({ frase: fraseDaEdicao("envio-cancelado") });
    }
    // O que o servidor não encerrou fica para resolver na próxima tentativa (400 e 422 ele já encerrou; um 409 é outro envio do mesmo vídeo, que não se desfaz).
    if (![400, 409, 422].includes(recusa.status)) pendente.current = envio;
    // O proxy barrou o tamanho: desfaz já, sem esperar. Com o disco cheio o pedido continua de pé, para mandar para o mesmo vídeo.
    if (recusa.status === 413) desfazerDepois(envio);
    setErro(avisoDaRecusaDoEnvio(recusa));
  }

  async function subir(envio: Envio, lista: ArquivoParaEnviar[]) {
    const { videoId } = envio;
    const controle = new AbortController();
    aborto.current = controle;
    setProgresso(lista.map(() => 0));
    setCriando(false);
    setSubindo(true);
    setFase("enviando");

    const mandar = deExemplo ? enviarVideosDeExemplo : enviarVideos;
    const resultado = await mandar({
      videoId,
      arquivos: lista,
      aoProgredir: (indice, porcento) => setProgresso((atual) => atual.map((p, i) => (i < indice ? 100 : i === indice ? porcento : p))),
      sinal: controle.signal,
    });
    aborto.current = null;
    setSubindo(false);

    if (resultado.ok) return abrirVideo(videoId);
    // A tela segue no envio enquanto confere o que houve.
    if (resultado.motivo === "rede") return conferirOQueHouve(envio, resultado.enviouTudo);
    // Um erro 5xx não diz se o vídeo chegou: confere antes de desfazer. O 503 é o disco cheio, em que nada é desfeito.
    if (resultado.motivo === "recusado" && resultado.status >= 500 && resultado.status !== 503) return conferirOQueHouve(envio, resultado.enviouTudo, resultado);
    setFase("preencher");
    if (resultado.motivo === "recusado") return tratarRecusa(envio, resultado);
    avisarCancelado(envio, tentativa.current);
  }

  async function enviar() {
    if (emCurso.current || fase !== "preencher") return;
    const pedido = montarPedido(rascunho, contexto);
    if (!pedido) return;
    emCurso.current = true;
    tentativa.current += 1;
    // O que sobe é o que está escolhido agora, mesmo que algo mude enquanto o pedido é aberto.
    const lista = rascunho.videos.flatMap((v) => {
      const arquivo = arquivos.current.get(v.chave);
      return arquivo ? [{ chave: v.chave, arquivo }] : [];
    });
    setErro(null);
    setCriando(true);
    aoMudarOcupado(true);
    try {
      const arquivoAtual = lista[0]?.arquivo;
      const pedidoAtual = assinaturaDoPedido(pedido);
      const anterior = pendente.current;
      if (anterior && (anterior.arquivo !== arquivoAtual || anterior.pedido !== pedidoAtual)) {
        if (!(await resolverOAnterior(anterior))) return;
      } else if (anterior) {
        const situacao = await perguntar(anterior.videoId, ESPERA_POR_RESPOSTA_MS);
        // A resposta do envio anterior pode ter se perdido com o vídeo já no servidor: abre em vez de mandar (e gastar) de novo.
        if (situacao.tipo === "chegou") return abrirVideo(anterior.videoId);
        // O arquivo foi inteiro e o servidor ainda não acabou: pedir outro agora desfaria um vídeo que pode estar inteiro.
        if (situacao.tipo === "recebendo" && aindaEmAberto(anterior)) return setErro({ frase: t.envio.aindaRecebendo });
        // Um arquivo que foi inteiro pode ter chegado: sem saber, não se pede outro. E com a pergunta ainda no ar, qualquer outra ação entraria na fila atrás dela e prenderia o botão.
        if (situacao.tipo === "sem-resposta" && (anterior.caiuEm !== undefined || perguntaEmVoo.current)) {
          await pararSemSaber(anterior.caiuEm === undefined ? t.envio.caiu : t.envio.semConferir);
          return;
        }
      }
      // Pedir de novo o mesmo pedido devolve o mesmo vídeo enquanto o arquivo não começou a subir, sem gastar outra edição.
      let resposta = await criarAction(pedido);
      if (resposta && !resposta.ok && resposta.codigo === "em-andamento" && pendente.current) {
        const jaChegou = await desfazerAnterior(arquivoAtual, pedidoAtual);
        if (jaChegou) return abrirVideo(jaChegou);
        resposta = await criarAction(pedido);
      }
      // Quando a ação redireciona (cobrança), não vem resposta: o Next já está levando a pessoa.
      if (!resposta) return;
      if (!resposta.ok) return setErro(avisoDaRecusaDoPedido(resposta));
      // O id mudou (o anterior falhou ou saiu da aba): o que sobrou dele é desfeito, sem esperar.
      const velho = pendente.current;
      if (velho && velho.videoId !== resposta.dado.videoId) {
        pendente.current = null;
        void cancelarAction(velho.videoId).catch(() => undefined);
      }
      await subir({ videoId: resposta.dado.videoId, arquivo: arquivoAtual, pedido: pedidoAtual }, lista);
    } catch (falha) {
      unstable_rethrow(falha);
      setFase("preencher");
      const frase = tratarFalha(falha, t.envio.falhou, t.envio.caiu);
      // Um erro que não é de rede pode ser a sessão que acabou: o middleware barra a ação antes de ela responder.
      setErro(frase === t.envio.falhou && (await sessaoAcabou()) ? avisoSemSessao() : { frase });
    } finally {
      emCurso.current = false;
      setCriando(false);
      setSubindo(false);
      aoMudarOcupado(false);
    }
  }

  /** O link que leva a um vídeo sai pela folha, como abrir o que acabou de ser enviado: sem empilhar por cima da entrada dela no histórico. */
  function tocarNoLink(evento: MouseEvent<HTMLAnchorElement>) {
    const aoTocar = erro?.link?.aoTocar;
    // Abrir em outra aba continua sendo o link de sempre.
    if (!aoTocar || evento.metaKey || evento.ctrlKey || evento.shiftKey || evento.button !== 0) return;
    evento.preventDefault();
    aoTocar();
  }

  const apagado = motivoDoBotao(rascunho, contexto);
  const motivo = apagado ? frasePorQueApagado(apagado) : null;
  // Vídeo curto, longo ou juntos demais aparece também junto do vídeo, não só embaixo do botão.
  const problemaDaDuracao = apagado?.tipo === "falta" && (apagado.falta === "curto" || apagado.falta === "longo" || apagado.falta === "minutos") ? motivo : null;
  const cheio = rascunho.videos.length >= videosPorEdicao;
  const semRoteiroDeHoje = roteiroObrigatorio && contexto.roteiros.length === 0;
  // Sem vaga no mês ou sem o roteiro que é obrigatório, escolher vídeo não adianta.
  const bloqueado = !contexto.podeEnviar.disponivel || semRoteiroDeHoje;
  const roteiro = contexto.roteiros.find((r) => r.id === rascunho.roteiroId) ?? contexto.roteiros[0] ?? null;
  const escolheRoteiro = contexto.roteiros.length > 1 && (roteiroObrigatorio || rascunho.usarRoteiro);
  const atualizar = (parte: Partial<Rascunho>) => setRascunho((atual) => ({ ...atual, ...parte }));
  // No exemplo não há como falar: o áudio iria para a transcrição de verdade, e o exemplo não envia nada.
  const jeitos = JEITOS.filter((j) => jeitosLigados.includes(j.id) && !(deExemplo && j.id === "falar"));

  const entradaDeVideos = (
    <input ref={entradaDosVideos} type="file" accept="video/*" multiple={!um} className={styles.arquivoOculto} tabIndex={-1} aria-hidden="true" onChange={escolheuVideos} data-entrada-de-videos />
  );

  const rodape =
    fase === "enviando" ? (
      <div className={styles.pe} ref={rodapeDaFolha}>
        <BotaoComMotivo variante="secundario" tamanho="lg" onClick={() => aborto.current?.abort()}>
          {t.envio.cancelar}
        </BotaoComMotivo>
      </div>
    ) : (
      <div className={styles.pe} ref={rodapeDaFolha}>
        {erro ? (
          <p className={styles.erro} role="alert">
            {erro.frase}
            {erro.link ? (
              <>
                {" "}
                <Link href={erro.link.href} className={styles.linkDoAviso} onClick={tocarNoLink}>
                  {erro.link.rotulo}
                </Link>
              </>
            ) : null}
          </p>
        ) : null}
        <BotaoComMotivo variante="primario" tamanho="lg" motivo={motivo} carregando={criando} onClick={() => void enviar()}>
          {t.enviar}
        </BotaoComMotivo>
        <p className={styles.conta}>{t.conta(contexto.uso.usadas, contexto.uso.limite)}</p>
      </div>
    );

  return (
    <Folha titulo={fase === "enviando" ? tituloDoEnvio : t.titulo} aberto={aberto} aoFechar={aoFechar} rodape={rodape}>
      <div className={styles.corpoDaFolha}>
        {deExemplo ? <Aviso>{t.avisoDoExemplo}</Aviso> : null}

        {fase === "enviando" ? (
          <section className={styles.secao} aria-labelledby="novo-envio">
            <h3 id="novo-envio" className={styles.soLeitor}>
              {tituloDoEnvio}
            </h3>
            <ul className={styles.envioLista}>
              {rascunho.videos.map((v, i) => {
                const p = progresso[i] ?? 0;
                const aVez = progresso.findIndex((x) => x < 100);
                const estado = conferindo ? t.envio.conferindo : p >= 100 ? t.envio.enviado : i > aVez && p === 0 ? t.envio.esperando : t.envio.enviando(p);
                return (
                  <li key={v.chave} className={styles.envioItem}>
                    <Capa capaUrl={null} cor={corDaCapa(v.chave)} className={styles.miniCapa} />
                    <span>
                      <strong>{dosVideos.nomeDoVideo(i + 1)}</strong>
                      <span className={styles.estadoDoEnvio}>
                        {p >= 100 && !conferindo ? <Check size={16} strokeWidth={2.5} aria-hidden="true" /> : null}
                        {estado}
                      </span>
                      {p < 100 && !conferindo ? <Barra valor={p} rotulo={um ? t.um.progresso : t.envio.progresso(i + 1)} /> : null}
                    </span>
                  </li>
                );
              })}
            </ul>
            {/* A região fica na tela durante todo o envio, para o leitor de tela anunciar quando o texto muda. */}
            <div role="status">
              <Aviso>{conferindo ? t.envio.conferindoAviso : t.envio.naoFechar}</Aviso>
            </div>
          </section>
        ) : (
          <>
            {semRoteiroDeHoje ? (
              <Aviso tom="atencao">
                {t.roteiro.nenhumServe}{" "}
                <Link href="/criar" className={styles.linkDoAviso}>
                  {t.roteiro.fazer}
                </Link>
              </Aviso>
            ) : null}

            <section className={styles.secao} aria-labelledby="novo-videos">
              <h3 id="novo-videos">{dosVideos.titulo}</h3>
              {entradaDeVideos}
              {rascunho.videos.length === 0 ? (
                <>
                  <button type="button" className={styles.escolher} disabled={bloqueado} onClick={() => entradaDosVideos.current?.click()}>
                    <span className={styles.escolherIcone} aria-hidden="true">
                      <Upload size={22} strokeWidth={1.5} />
                    </span>
                    <strong>{dosVideos.escolher}</strong>
                    <span className={styles.ajuda}>{dosVideos.escolherAjuda}</span>
                  </button>
                  <p className={styles.ajuda}>{dosVideos.regras}</p>
                </>
              ) : (
                <>
                  <ul className={styles.videoLista}>
                    {rascunho.videos.map((v, i) => (
                      <li key={v.chave} className={styles.videoItem}>
                        <Capa capaUrl={null} cor={corDaCapa(v.chave)} className={styles.miniCapa} />
                        <span>
                          <strong>{dosVideos.nomeDoVideo(i + 1)}</strong>
                          <span>{v.lendo ? t.videos.lendo : t.videos.detalhe(v.duracaoS ? duracaoCurta(v.duracaoS) : "", (v.bytes / 1_000_000).toFixed(0))}</span>
                        </span>
                        <button type="button" className={styles.remover} aria-label={dosVideos.tirar(i + 1)} disabled={criando} onClick={() => tirar(v.chave)}>
                          <X size={20} strokeWidth={1.5} aria-hidden="true" />
                        </button>
                      </li>
                    ))}
                  </ul>
                  {um || !cheio ? (
                    <button type="button" className={[styles.escolher, styles.escolherPequeno].join(" ")} disabled={criando || bloqueado} onClick={() => entradaDosVideos.current?.click()}>
                      <span className={styles.escolherIcone} aria-hidden="true">
                        {um ? <Upload size={20} strokeWidth={1.5} /> : <Plus size={20} strokeWidth={1.5} />}
                      </span>
                      <strong>{dosVideos.adicionar}</strong>
                    </button>
                  ) : null}
                  {rascunho.videos.length > 1 && !problemaDaDuracao ? <p className={styles.ajuda}>{t.videos.juntos(duracaoCurta(somaDasDuracoes(rascunho.videos)))}</p> : null}
                </>
              )}
              {problemaDaDuracao ? (
                <p className={styles.erro} role="alert">
                  {problemaDaDuracao}
                </p>
              ) : null}
            </section>

            <section className={styles.secao} aria-labelledby="novo-quer">
              <h3 id="novo-quer">{jeitos.length > 1 ? t.jeitos.titulo : t.jeitos.tituloSemEscolha}</h3>

              {roteiro && roteiroObrigatorio ? (
                <div className={styles.roteiroDeHoje}>
                  <strong>{t.roteiro.deHoje}</strong>
                  <span>{t.roteiro.ajuda(roteiro.titulo)}</span>
                </div>
              ) : null}
              {roteiro && !roteiroObrigatorio ? (
                <div className={styles.chaveLinha}>
                  <span>
                    <strong id="novo-roteiro">{t.roteiro.titulo}</strong>
                    <span>{t.roteiro.ajuda(roteiro.titulo)}</span>
                  </span>
                  <ChaveLiga ligada={rascunho.usarRoteiro} rotuladaPor="novo-roteiro" aoTrocar={(ligada) => atualizar({ usarRoteiro: ligada, roteiroId: roteiro.id })} />
                </div>
              ) : null}
              {roteiro && escolheRoteiro ? (
                <fieldset className={styles.jeitos}>
                  <legend className={styles.legenda}>{t.roteiro.qual}</legend>
                  {contexto.roteiros.map((r) => (
                    <label key={r.id} className={styles.jeito}>
                      <input type="radio" name="novo-qual-roteiro" value={r.id} checked={r.id === roteiro.id} onChange={() => atualizar({ roteiroId: r.id })} />
                      <span className={[styles.jeitoCorpo, styles.qualRoteiro].join(" ")}>
                        <strong>{r.titulo}</strong>
                        <span className={styles.jeitoMarca} aria-hidden="true">
                          <Check size={14} strokeWidth={3} />
                        </span>
                      </span>
                    </label>
                  ))}
                </fieldset>
              ) : null}

              {jeitos.length > 1 ? (
                <fieldset className={styles.jeitos}>
                  <legend className={styles.soLeitor}>{t.jeitos.grupo}</legend>
                  {jeitos.map(({ id, icone }) => (
                    <label key={id} className={styles.jeito}>
                      <input type="radio" name="novo-jeito" value={id} checked={rascunho.jeito === id} onChange={() => atualizar({ jeito: id })} />
                      <span className={styles.jeitoCorpo}>
                        <span className={styles.jeitoIcone} aria-hidden="true">
                          {icone}
                        </span>
                        <span>
                          <strong>{t.jeitos[id].nome}</strong>
                          <span>{t.jeitos[id].ajuda}</span>
                        </span>
                        <span className={styles.jeitoMarca} aria-hidden="true">
                          <Check size={14} strokeWidth={3} />
                        </span>
                      </span>
                    </label>
                  ))}
                </fieldset>
              ) : null}

              <div className={styles.painelJeito}>
                {rascunho.jeito === "nada" ? <Aviso>{t.nada.texto(roteiroDoPedido(rascunho, contexto) !== null)}</Aviso> : null}

                {rascunho.jeito === "escrever" ? (
                  <CampoDoPedido
                    comFala={!deExemplo}
                    rotulo={t.escrever.rotulo}
                    placeholder={t.escrever.exemplo}
                    value={rascunho.texto}
                    onChange={(texto) => atualizar({ texto })}
                    maxLength={LIMITES_DA_ABA.pedidoMaxCaracteres}
                    contador={t.contador(rascunho.texto.length, LIMITES_DA_ABA.pedidoMaxCaracteres)}
                    nomeArquivo="pedido-de-edicao.webm"
                  />
                ) : null}

                {rascunho.jeito === "falar" ? (
                  <CampoComFala
                    rotulo={t.falar.rotulo}
                    ajuda={t.falar.ajuda}
                    value={rascunho.fala}
                    onChange={(fala) => atualizar({ fala })}
                    maxLength={LIMITES_DA_ABA.pedidoMaxCaracteres}
                    contador={t.contador(rascunho.fala.length, LIMITES_DA_ABA.pedidoMaxCaracteres)}
                    nomeArquivo="pedido-de-edicao.webm"
                  />
                ) : null}

                {rascunho.jeito === "referencia" ? (
                  <>
                    <Chips
                      rotuloGrupo={t.referencia.grupo}
                      opcoes={[t.referencia.link, t.referencia.arquivo, t.referencia.setor]}
                      selecionado={TIPOS_DE_REFERENCIA.indexOf(rascunho.referencia)}
                      onChange={(i) => atualizar({ referencia: TIPOS_DE_REFERENCIA[i] ?? "link" })}
                    />

                    {rascunho.referencia === "link" ? (
                      <Campo
                        rotulo={t.referencia.campoDoLink}
                        ajuda={t.referencia.ajudaDoLink}
                        type="url"
                        inputMode="url"
                        autoComplete="off"
                        placeholder={t.referencia.exemploDoLink}
                        value={rascunho.link}
                        onChange={(e) => atualizar({ link: e.target.value })}
                      />
                    ) : null}

                    {rascunho.referencia === "arquivo" ? (
                      <>
                        <input ref={entradaDaReferencia} type="file" accept="video/*" className={styles.arquivoOculto} tabIndex={-1} aria-hidden="true" onChange={escolheuReferencia} data-entrada-de-referencia />
                        {rascunho.arquivoDeReferencia ? (
                          <div className={styles.arquivoEscolhido}>
                            <span>
                              <strong>{rascunho.arquivoDeReferencia.nome}</strong>
                              <span>{t.videos.detalhe("", (rascunho.arquivoDeReferencia.bytes / 1_000_000).toFixed(0))}</span>
                            </span>
                            <button type="button" className={styles.remover} aria-label={t.referencia.trocarArquivo} onClick={() => entradaDaReferencia.current?.click()}>
                              <Upload size={20} strokeWidth={1.5} aria-hidden="true" />
                            </button>
                          </div>
                        ) : (
                          <button type="button" className={[styles.escolher, styles.escolherPequeno].join(" ")} onClick={() => entradaDaReferencia.current?.click()}>
                            <span className={styles.escolherIcone} aria-hidden="true">
                              <Upload size={20} strokeWidth={1.5} />
                            </span>
                            <span>
                              <strong>{t.referencia.escolherArquivo}</strong>
                              <span className={styles.ajuda}>{t.referencia.escolherArquivoAjuda}</span>
                            </span>
                          </button>
                        )}
                      </>
                    ) : null}

                    {rascunho.referencia === "setor" ? (
                      contexto.referenciasDoSetor.length === 0 ? (
                        <p className={styles.ajuda}>{t.referencia.semNoSetor}</p>
                      ) : (
                        <fieldset className={styles.jeitos}>
                          <legend className={styles.soLeitor}>{t.referencia.grupoDoSetor}</legend>
                          {contexto.referenciasDoSetor.map((r) => (
                            <label key={r.id} className={styles.jeito}>
                              <input type="radio" name="novo-referencia-do-setor" value={r.id} checked={rascunho.referenciaDoSetor === r.id} onChange={() => atualizar({ referenciaDoSetor: r.id })} />
                              <span className={[styles.jeitoCorpo, styles.referenciaDoSetor].join(" ")}>
                                <Capa capaUrl={null} cor={corDaCapa(r.id)} className={styles.miniCapa} />
                                <span>
                                  <strong>{r.titulo}</strong>
                                  <span>{`${duracaoCurta(r.duracaoS)}. ${t.referencia.noAr(quandoFoi(r.noArDesde, agora))}`}</span>
                                </span>
                                <span className={styles.jeitoMarca} aria-hidden="true">
                                  <Check size={14} strokeWidth={3} />
                                </span>
                              </span>
                            </label>
                          ))}
                        </fieldset>
                      )
                    ) : null}

                    <Aviso>{t.referencia.aviso}</Aviso>
                  </>
                ) : null}
              </div>
            </section>
          </>
        )}
      </div>
    </Folha>
  );
}
