import { caminhoNoVolume, tamanhoDoArquivoDaEdicao } from "@/edicao/arquivos";
import { naoAchou, quemPodeVerOArquivoDaAba } from "@/lib/arquivo-da-edicao";
import { responderArquivo } from "@/lib/intervalo-http";
import { recusaDaCobranca } from "@/lib/portao-cobranca";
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
