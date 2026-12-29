import { caminhoNoVolume, tamanhoDoArquivoDaEdicao } from "@/edicao/arquivos";
import { naoAchou, quemPodeVerOArquivoDaAba } from "@/lib/arquivo-da-edicao";
import { responderArquivo } from "@/lib/intervalo-http";
import { recusaDaCobranca } from "@/lib/portao-cobranca";
import { arquivoDaEdicaoParaVer } from "@/servicos/edicao-tela";

export const dynamic = "force-dynamic";

/**
 * A prévia de um vídeo da aba Edição, pelo id público (`GET /api/edicao-aba/<id>/previa`, com `Range`). A mesma porta, o mesmo portão e o mesmo arquivo de `/api/edicao/<id>/previa`.
 */
export async function GET(request: Request, contexto: { params: Promise<{ id: string }> }) {
  const dono = await quemPodeVerOArquivoDaAba(contexto);
  if (!("clienteId" in dono)) return dono;
  const recusaCobranca = await recusaDaCobranca();
  if (recusaCobranca) return recusaCobranca;
  const arquivo = await arquivoDaEdicaoParaVer(dono.clienteId, dono.edicaoId, "previa");
  const tamanho = arquivo ? await tamanhoDoArquivoDaEdicao(arquivo.relativo) : null;
  if (!arquivo || tamanho === null) return naoAchou();
  return responderArquivo(request, { caminho: caminhoNoVolume(arquivo.relativo), tamanho, tipo: "video/mp4" });
}
