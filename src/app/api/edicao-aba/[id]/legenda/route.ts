import { NextResponse } from "next/server";

import { naoAchou, quemPodeVerOArquivoDaAba } from "@/lib/arquivo-da-edicao";
import { recusaDaCobranca } from "@/lib/portao-cobranca";
import { legendaDaEdicao } from "@/servicos/edicao-tela";

export const dynamic = "force-dynamic";

/**
 * A legenda (`legenda.srt`) do vídeo pronto, pelo id público (`GET /api/edicao-aba/<id>/legenda`). A mesma porta, o mesmo portão e o mesmo texto de `/api/edicao/<id>/legenda`.
 */
export async function GET(_request: Request, contexto: { params: Promise<{ id: string }> }) {
  const dono = await quemPodeVerOArquivoDaAba(contexto);
  if (!("clienteId" in dono)) return dono;
  const recusaCobranca = await recusaDaCobranca();
  if (recusaCobranca) return recusaCobranca;
  const srt = await legendaDaEdicao(dono.clienteId, dono.edicaoId);
  if (srt === null) return naoAchou();
  return new NextResponse(srt, {
    headers: { "Content-Type": "application/x-subrip; charset=utf-8", "Content-Disposition": 'attachment; filename="legenda.srt"', "Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff" },
  });
}
