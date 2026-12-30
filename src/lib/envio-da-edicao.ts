/**
 * O recebimento do vídeo da edição, o mesmo pelas duas portas (`PUT /api/edicao/<id>/video` e `PUT /api/edicao-aba/<id>/video`): o alarme do disco, o tamanho declarado no `Content-Length` e
 * `receberVideoDaEdicao` (os bytes de verdade, o tamanho e a duração), com as mesmas respostas. Quem chama JÁ conferiu a sessão, o "ver como", a cobrança e que a edição é da marca.
 */
import { NextResponse } from "next/server";

import { logger } from "@/lib/log";
import { recusaPorDiscoCritico } from "@/servicos/disco";
import { receberVideoDaEdicao } from "@/servicos/edicao";
import { fraseDaEdicao, type CodigoDaEdicao } from "@/textos/edicao";

const SEM_CACHE = { "Cache-Control": "private, no-store" };

function cabecalhosDaRecusa(codigo: CodigoDaEdicao): Record<string, string> {
  // Cancelado com o arquivo ainda chegando: fecha a conexão, senão o resto do vídeo continua vindo para ninguém.
  if (codigo === "envio-cancelado") return { Connection: "close" };
  if (codigo === "envios-demais") return { "Retry-After": "60" };
  return {};
}

export async function receberEnvioDaEdicao(request: Request, clienteId: number, edicaoId: number): Promise<NextResponse> {
  // Alarme do disco (29/10/2026): com o disco crítico o envio para editar fica pausado e a limpeza roda na hora. Só a edição; publicar no Instagram não passa por aqui.
  const discoCheio = await recusaPorDiscoCritico();
  if (discoCheio) return NextResponse.json({ erro: discoCheio.frase, codigo: discoCheio.codigo }, { status: discoCheio.status, headers: { ...SEM_CACHE, "Retry-After": "300" } });

  const bruto = request.headers.get("content-length");
  const tamanhoDoPedido = bruto !== null && /^\d+$/.test(bruto) ? Number(bruto) : null;

  try {
    const resultado = await receberVideoDaEdicao({ clienteId, edicaoId, corpo: request.body, tamanhoDoPedido });
    if (!resultado.ok) return NextResponse.json({ erro: resultado.frase, codigo: resultado.codigo }, { status: resultado.status, headers: { ...SEM_CACHE, ...cabecalhosDaRecusa(resultado.codigo) } });
    return NextResponse.json({ ok: true }, { headers: SEM_CACHE });
  } catch (erro) {
    logger.error({ err: erro, clienteId, edicaoId }, "edicao: o envio do video quebrou");
    return NextResponse.json({ erro: fraseDaEdicao("nao-comecou") }, { status: 500 });
  }
}
