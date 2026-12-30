"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";

import { destinoDaBarreira } from "@/lib/portao-cadastro";
import { exigirAssinaturaValida } from "@/lib/portao-cobranca";
import { recusaDoVerComo, sessaoDoPainel } from "@/lib/ver-como";
import { clienteAtivoDoUsuario } from "@/servicos/clientes";
import { servicoDaAba } from "@/servicos/edicao-aba";
import { abaEdicaoAtiva } from "@/servicos/edicao-aba/chave";
import type { CodigoDeRecusa, Resultado, VideoCompleto, VideoNaLista } from "@/servicos/edicao-aba/contrato";
import { fraseDeRecusa } from "@/textos/edicao-aba";

import type { RespostaDaAcao } from "./resposta";
import { TEXTO_MAX_ACEITO, lerIdDoVideo, linhaDoTempoSchema, pedidoDeNovoVideoSchema, pedidoDePostarSchema, revisaoSchema } from "./validacao";

/**
 * As ações da aba Edição. Cada uma, nesta ordem:
 *  1. chave desligada: responde como se o vídeo não existisse e não toca em mais nada;
 *  2. "ver como": recusa (primeiro `await`, regra do `checar-ver-como`; vale até para ler, porque a leitura pelo navegador é a mesma porta);
 *  3. portão da cobrança (`checar-portao-cobranca`): quem não paga é mandado para assinar; mandar um vídeo novo gasta uma edição;
 *  4. a marca vem da sessão, NUNCA de um parâmetro: não existe argumento de marca nestas funções;
 *  5. o que veio do navegador passa por `validacao.ts` antes de chegar ao serviço.
 * Um vídeo de outra marca responde igual a um que não existe (regra do contrato).
 */

function recusar(codigo: CodigoDeRecusa): RespostaDaAcao<never> {
  return { ok: false, erro: fraseDeRecusa(codigo), codigo };
}

/** A resposta do serviço para uma ação que MUDA algo. Se deu certo, o painel se refaz (o ponto da aba Edição conta de novo os vídeos para ver). */
function mudou<T>(resultado: Resultado<T>): RespostaDaAcao<T> {
  if (!resultado.ok) return { ok: false, erro: resultado.frase, codigo: resultado.codigo };
  revalidatePath("/", "layout");
  return { ok: true, dado: resultado.dado };
}

/** A marca da sessão, ou `null` (sem sessão, ou sem marca ativa). */
async function marcaDaSessao(): Promise<number | null> {
  const sessao = await sessaoDoPainel();
  if (!sessao) return null;
  const cliente = await clienteAtivoDoUsuario(sessao.user.id);
  return cliente ? cliente.id : null;
}

/** Os vídeos da marca, com a hora do servidor (a tela escreve "há 5 minutos" com ela, para a conta não depender do relógio do aparelho). */
export async function listarAction(): Promise<RespostaDaAcao<{ videos: VideoNaLista[]; agora: string }>> {
  if (!abaEdicaoAtiva()) return recusar("video-nao-achado");
  const recusaVerComo = await recusaDoVerComo();
  if (recusaVerComo) return { ok: false, erro: recusaVerComo };
  await exigirAssinaturaValida();
  const marca = await marcaDaSessao();
  if (marca === null) return recusar("video-nao-achado");
  return { ok: true, dado: { videos: await servicoDaAba().listar(marca), agora: new Date().toISOString() } };
}

/** Um vídeo, para a tela que o acompanha perguntar de novo (a Espera e a Entrega). */
export async function lerVideoAction(videoId: unknown): Promise<RespostaDaAcao<{ video: VideoCompleto; agora: string }>> {
  if (!abaEdicaoAtiva()) return recusar("video-nao-achado");
  const recusaVerComo = await recusaDoVerComo();
  if (recusaVerComo) return { ok: false, erro: recusaVerComo };
  await exigirAssinaturaValida();
  const id = lerIdDoVideo(videoId);
  const marca = await marcaDaSessao();
  if (id === null || marca === null) return recusar("video-nao-achado");
  const video = await servicoDaAba().obter(marca, id);
  if (!video) return recusar("video-nao-achado");
  return { ok: true, dado: { video, agora: new Date().toISOString() } };
}

/** Manda um vídeo novo para editar. Gasta uma das edições do mês, então passa pelo portão com o gasto "edição". */
export async function criarAction(pedido: unknown): Promise<RespostaDaAcao<{ videoId: string }>> {
  if (!abaEdicaoAtiva()) return recusar("video-nao-achado");
  const recusaVerComo = await recusaDoVerComo();
  if (recusaVerComo) return { ok: false, erro: recusaVerComo };
  await exigirAssinaturaValida({
    gasto: "edicao",
    // Teto do teste: quem repete o pedido cuja resposta se perdeu recebe o mesmo vídeo, em vez de ouvir que os vídeos do teste acabaram.
    repetido: async () => {
      const repetido = pedidoDeNovoVideoSchema.safeParse(pedido);
      const daSessao = await marcaDaSessao();
      return repetido.success && daSessao !== null && servicoDaAba().repeteEnvioAberto(daSessao, repetido.data);
    },
  });
  const lido = pedidoDeNovoVideoSchema.safeParse(pedido);
  const marca = await marcaDaSessao();
  if (marca === null) return recusar("video-nao-achado");
  if (!lido.success) return recusar("dados-invalidos");
  const resultado = await servicoDaAba().criar(marca, lido.data);
  // Pedidos juntos passam pelo portão e o teto do teste só barra na hora de abrir: a pessoa vai para o mesmo lugar.
  if (!resultado.ok && resultado.codigo === "teto-do-teste") redirect(destinoDaBarreira({ tipo: "teto", qual: "edicoes" }));
  return mudou(resultado);
}

/** Cancela o envio. Só enquanto o vídeo está sendo enviado. */
export async function cancelarAction(videoId: unknown): Promise<RespostaDaAcao<null>> {
  if (!abaEdicaoAtiva()) return recusar("video-nao-achado");
  const recusaVerComo = await recusaDoVerComo();
  if (recusaVerComo) return { ok: false, erro: recusaVerComo };
  await exigirAssinaturaValida();
  const id = lerIdDoVideo(videoId);
  const marca = await marcaDaSessao();
  if (id === null || marca === null) return recusar("video-nao-achado");
  return mudou(await servicoDaAba().cancelar(marca, id));
}

/** Aprova a prévia: o vídeo final começa a ser montado. */
export async function aprovarAction(videoId: unknown): Promise<RespostaDaAcao<VideoCompleto>> {
  if (!abaEdicaoAtiva()) return recusar("video-nao-achado");
  const recusaVerComo = await recusaDoVerComo();
  if (recusaVerComo) return { ok: false, erro: recusaVerComo };
  await exigirAssinaturaValida();
  const id = lerIdDoVideo(videoId);
  const marca = await marcaDaSessao();
  if (id === null || marca === null) return recusar("video-nao-achado");
  return mudou(await servicoDaAba().aprovar(marca, id));
}

/** Pede uma mudança por texto. Gasta um dos ajustes do vídeo. */
export async function pedirMudancaAction(videoId: unknown, texto: unknown): Promise<RespostaDaAcao<VideoCompleto>> {
  if (!abaEdicaoAtiva()) return recusar("video-nao-achado");
  const recusaVerComo = await recusaDoVerComo();
  if (recusaVerComo) return { ok: false, erro: recusaVerComo };
  await exigirAssinaturaValida();
  const id = lerIdDoVideo(videoId);
  const marca = await marcaDaSessao();
  if (id === null || marca === null) return recusar("video-nao-achado");
  if (typeof texto !== "string") return recusar("motivo-vazio");
  if (texto.length > TEXTO_MAX_ACEITO) return recusar("pedido-grande");
  return mudou(await servicoDaAba().pedirMudanca(marca, id, texto));
}

/** Guarda o que a pessoa fez na linha do tempo. Mexer à mão não gasta ajuste. */
export async function salvarLinhaAction(videoId: unknown, linha: unknown, revisao: unknown): Promise<RespostaDaAcao<VideoCompleto>> {
  if (!abaEdicaoAtiva()) return recusar("video-nao-achado");
  const recusaVerComo = await recusaDoVerComo();
  if (recusaVerComo) return { ok: false, erro: recusaVerComo };
  await exigirAssinaturaValida();
  const id = lerIdDoVideo(videoId);
  const lida = linhaDoTempoSchema.safeParse(linha);
  const revisaoLida = revisaoSchema.safeParse(revisao);
  const marca = await marcaDaSessao();
  if (id === null || marca === null) return recusar("video-nao-achado");
  if (!lida.success || !revisaoLida.success) return recusar("linha-invalida");
  return mudou(await servicoDaAba().salvarLinhaDoTempo(marca, id, lida.data, revisaoLida.data));
}

/** Publica o vídeo pronto no Instagram. */
export async function postarAction(videoId: unknown, pedido: unknown): Promise<RespostaDaAcao<VideoCompleto>> {
  if (!abaEdicaoAtiva()) return recusar("video-nao-achado");
  const recusaVerComo = await recusaDoVerComo();
  if (recusaVerComo) return { ok: false, erro: recusaVerComo };
  await exigirAssinaturaValida();
  const id = lerIdDoVideo(videoId);
  const lido = pedidoDePostarSchema.safeParse(pedido);
  const marca = await marcaDaSessao();
  if (id === null || marca === null) return recusar("video-nao-achado");
  if (!lido.success) return recusar("dados-invalidos");
  return mudou(await servicoDaAba().postar(marca, id, lido.data));
}
