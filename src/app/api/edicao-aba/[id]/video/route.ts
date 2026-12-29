import { NextResponse } from "next/server";

import { caminhoNoVolume, tamanhoDoArquivoDaEdicao } from "@/edicao/arquivos";
import { naoAchou, quemPodeVerOArquivoDaAba } from "@/lib/arquivo-da-edicao";
import { receberEnvioDaEdicao } from "@/lib/envio-da-edicao";
import { responderArquivo } from "@/lib/intervalo-http";
import { pedidoDaPropriaPagina } from "@/lib/origem-do-pedido";
import { recusaDaCobranca } from "@/lib/portao-cobranca";
import { MENSAGEM_VER_COMO_DESLIGADO, modoVerComoLigado } from "@/lib/ver-como";
import { abaEdicaoAtiva } from "@/servicos/edicao-aba/chave";
import { arquivoDaEdicaoParaVer } from "@/servicos/edicao-tela";

export const dynamic = "force-dynamic";

/**
 * O vídeo final de um vídeo da aba Edição, pelo id público (`GET /api/edicao-aba/<id>/video`): toca com `Range`; com `?baixar=1` o navegador baixa. A mesma porta, o mesmo portão e o mesmo
 * arquivo de `/api/edicao/<id>/pronto`. Sem `?baixar`, o nome vai em `inline`: o botão "Baixar" da aba usa o atributo `download` sobre este mesmo endereço, e o arquivo sai com nome de vídeo.
 */
export async function GET(request: Request, contexto: { params: Promise<{ id: string }> }) {
  const dono = await quemPodeVerOArquivoDaAba(contexto);
  if (!("clienteId" in dono)) return dono;
  const recusaCobranca = await recusaDaCobranca();
  if (recusaCobranca) return recusaCobranca;
  const arquivo = await arquivoDaEdicaoParaVer(dono.clienteId, dono.edicaoId, "editado");
  const tamanho = arquivo ? await tamanhoDoArquivoDaEdicao(arquivo.relativo) : null;
  if (!arquivo || tamanho === null) return naoAchou();
  const baixar = new URL(request.url).searchParams.get("baixar") === "1";
  const resposta = responderArquivo(request, { caminho: caminhoNoVolume(arquivo.relativo), tamanho, tipo: "video/mp4", baixarComo: baixar ? "video-editado.mp4" : undefined });
  if (!baixar) resposta.headers.set("Content-Disposition", 'inline; filename="video-editado.mp4"');
  return resposta;
}

/**
 * O envio do vídeo pela aba (`PUT /api/edicao-aba/<id>/video`, o ARQUIVO como corpo do pedido, com o `Content-Length`): o id é o público que o `criar` da aba devolveu. A mesma porta dos arquivos da
 * aba (chave, "ver como", sessão, marca), mais a conferência de origem e o portão da cobrança; daí em diante é o mesmo recebimento de `/api/edicao/<id>/video`. O caminho fica fora do middleware,
 * que cortaria o corpo em 10 MB (`src/middleware.ts`): sem sessão, quem responde 401 é esta rota.
 */
export async function PUT(request: Request, contexto: { params: Promise<{ id: string }> }) {
  if (!abaEdicaoAtiva()) return naoAchou();
  if (await modoVerComoLigado()) return NextResponse.json({ erro: MENSAGEM_VER_COMO_DESLIGADO }, { status: 403, headers: { "Cache-Control": "private, no-store" } });
  const dono = await quemPodeVerOArquivoDaAba(contexto);
  if (!("clienteId" in dono)) return dono;
  if (!pedidoDaPropriaPagina(request)) return NextResponse.json({ erro: "origem nao permitida" }, { status: 403, headers: { "Cache-Control": "private, no-store" } });
  const recusaCobranca = await recusaDaCobranca();
  if (recusaCobranca) return recusaCobranca;
  return receberEnvioDaEdicao(request, dono.clienteId, dono.edicaoId);
}
