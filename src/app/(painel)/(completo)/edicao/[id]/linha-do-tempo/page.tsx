import { notFound, redirect } from "next/navigation";

import { destinoSemMarca } from "@/lib/destino-sem-marca";
import { sessaoDoPainel } from "@/lib/ver-como";
import { clienteAtivoDoUsuario } from "@/servicos/clientes";
import { servicoDaAba } from "@/servicos/edicao-aba";
import { abaEdicaoAtiva } from "@/servicos/edicao-aba/chave";
import { frasesDeIndisponivel } from "@/textos/edicao-aba";

import { lerIdDoVideo } from "../../validacao";

import { LinhaDoTempoTela } from "./LinhaDoTempoTela";
import { SemLinha } from "./SemLinha";

/**
 * A linha do tempo de um vídeo da marca da sessão. Um vídeo de outra marca responde igual a um que não existe ("não achamos esse vídeo"). Um vídeo que ainda não tem linha (a prévia não ficou pronta)
 * mostra o estado vazio, com o caminho de volta. O id que vem do endereço é conferido na forma antes de chegar ao serviço, como nas ações: um id torto responde 404.
 */
export default async function PaginaDaLinhaDoTempo({ params }: { params: Promise<{ id: string }> }) {
  if (!abaEdicaoAtiva()) notFound();

  const sessao = await sessaoDoPainel();
  if (!sessao) redirect("/entrar");
  const cliente = await clienteAtivoDoUsuario(sessao.user.id);
  if (!cliente) redirect(destinoSemMarca(sessao.user.role));

  const id = lerIdDoVideo((await params).id);
  if (id === null) notFound();

  const servico = servicoDaAba();
  const [video, dados] = await Promise.all([servico.obter(cliente.id, id), servico.obterLinhaDoTempo(cliente.id, id)]);
  if (!video) notFound();

  const mexer = video.acoes.mexerNaLinhaDoTempo;
  if (!dados || !mexer.disponivel) {
    return <SemLinha voltarHref={`/edicao/${encodeURIComponent(video.id)}`} motivo={mexer.disponivel ? null : frasesDeIndisponivel[mexer.motivo]} />;
  }

  // `key` pela revisão: se a edição mudou (um pedido por texto refez o vídeo) e a pessoa abre de novo, a tela nasce do zero com a linha nova.
  return <LinhaDoTempoTela key={dados.revisao} dados={dados} ajustesRestantes={video.ajustesRestantes} pedirMudanca={video.acoes.pedirMudanca} deExemplo={servico.fonte === "exemplo"} />;
}
