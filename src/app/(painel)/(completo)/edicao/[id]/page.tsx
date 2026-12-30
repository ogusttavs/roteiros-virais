import { notFound, redirect } from "next/navigation";

import { destinoSemMarca } from "@/lib/destino-sem-marca";
import { sessaoDoPainel } from "@/lib/ver-como";
import { clienteAtivoDoUsuario } from "@/servicos/clientes";
import { servicoDaAba } from "@/servicos/edicao-aba";
import { abaEdicaoAtiva } from "@/servicos/edicao-aba/chave";

import { lerIdDoVideo } from "../validacao";

import { VideoTela } from "./VideoTela";

/**
 * Um vídeo da marca da sessão: a Espera (a edição andando) ou a Entrega (a prévia, o pronto, o postado), conforme o estado.
 * Um vídeo de outra marca responde igual a um que não existe: "não achamos esse vídeo", nunca "este é de outra marca".
 * O id que vem do endereço é conferido na forma antes de chegar ao serviço, como nas ações: um id torto responde 404, igual a um vídeo que não existe.
 */
export default async function PaginaDoVideo({ params }: { params: Promise<{ id: string }> }) {
  if (!abaEdicaoAtiva()) notFound();

  const sessao = await sessaoDoPainel();
  if (!sessao) redirect("/entrar");
  const cliente = await clienteAtivoDoUsuario(sessao.user.id);
  if (!cliente) redirect(destinoSemMarca(sessao.user.role));

  const id = lerIdDoVideo((await params).id);
  if (id === null) notFound();

  const servico = servicoDaAba();
  const [video, contexto] = await Promise.all([servico.obter(cliente.id, id), servico.contexto(cliente.id)]);
  if (!video) notFound();

  return <VideoTela inicial={{ video }} avisoNoCelular={contexto.avisoNoCelular} deExemplo={servico.fonte === "exemplo"} />;
}
