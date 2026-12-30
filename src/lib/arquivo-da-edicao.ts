/**
 * E47 PR 4: a porta comum das rotas que entregam um arquivo da edição (a prévia, o vídeo pronto, a legenda). A marca vem da sessão, nunca do pedido (o portão da cobrança, 402, é chamado por cada rota); o "ver como" do admin nunca baixa (o vídeo
 * tem o rosto e a voz da pessoa); edição de outra marca responde como se não existisse (404).
 */
import { NextResponse } from "next/server";

import { idDoBancoOuNulo } from "@/lib/id-rota";
import { MENSAGEM_VER_COMO_DESLIGADO, modoVerComoLigado, sessaoDoPainel } from "@/lib/ver-como";
import { clienteAtivoDoUsuario } from "@/servicos/clientes";
import { abaEdicaoAtiva } from "@/servicos/edicao-aba/chave";
import { idDaEdicaoPeloIdPublico } from "@/servicos/edicao-id-publico";
import { fraseDaEdicao } from "@/textos/edicao";

export type DonoDaEdicao = { clienteId: number; edicaoId: number };

const SEM_CACHE = { "Cache-Control": "private, no-store" };

/** Do texto que veio no endereço até o número da edição (ou `null`, que responde 404). Sem isto, é o número direto, como nas rotas de hoje. */
type AcharEdicao = (clienteId: number, id: string) => number | null | Promise<number | null>;

export async function quemPodeVerOArquivo(contexto: { params: Promise<{ id: string }> }, achar: AcharEdicao = (_clienteId, id) => idDoBancoOuNulo(id)): Promise<DonoDaEdicao | NextResponse> {
  if (await modoVerComoLigado()) return NextResponse.json({ erro: MENSAGEM_VER_COMO_DESLIGADO }, { status: 403, headers: SEM_CACHE });
  const sessao = await sessaoDoPainel();
  if (!sessao) return NextResponse.json({ erro: "nao autenticado" }, { status: 401 });
  const cliente = await clienteAtivoDoUsuario(sessao.user.id);
  if (!cliente) return NextResponse.json({ erro: "nao autenticado" }, { status: 401 });
  const { id } = await contexto.params;
  const edicaoId = await achar(cliente.id, id);
  if (edicaoId === null) return naoAchou();
  return { clienteId: cliente.id, edicaoId };
}

/** A mesma porta para os arquivos da aba Edição, cujo id é o público (`edicoes.id_publico`). Com a chave da aba desligada a aba não existe: 404, sem nem olhar a sessão. */
export async function quemPodeVerOArquivoDaAba(contexto: { params: Promise<{ id: string }> }): Promise<DonoDaEdicao | NextResponse> {
  if (!abaEdicaoAtiva()) return naoAchou();
  return quemPodeVerOArquivo(contexto, idDaEdicaoPeloIdPublico);
}

export function naoAchou(): NextResponse {
  return NextResponse.json({ erro: fraseDaEdicao("nao-achou"), codigo: "nao-achou" }, { status: 404, headers: SEM_CACHE });
}
