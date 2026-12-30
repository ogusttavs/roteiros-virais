import { notFound, redirect } from "next/navigation";

import { destinoSemMarca } from "@/lib/destino-sem-marca";
import { sessaoDoPainel } from "@/lib/ver-como";
import { clienteAtivoDoUsuario } from "@/servicos/clientes";
import { servicoDaAba } from "@/servicos/edicao-aba";
import { abaEdicaoAtiva } from "@/servicos/edicao-aba/chave";

import { BibliotecaTela } from "./BibliotecaTela";

/** A Biblioteca: os vídeos da marca da sessão, com o contexto do "Novo vídeo" (roteiros, referências do setor, edições do mês). A marca vem da sessão, nunca da URL. */
export default async function PaginaDaBiblioteca({ searchParams }: { searchParams: Promise<{ novo?: string | string[] }> }) {
  if (!abaEdicaoAtiva()) notFound();

  const sessao = await sessaoDoPainel();
  if (!sessao) redirect("/entrar");
  const cliente = await clienteAtivoDoUsuario(sessao.user.id);
  if (!cliente) redirect(destinoSemMarca(sessao.user.role));

  const servico = servicoDaAba();
  const [videos, contexto, parametros] = await Promise.all([servico.listar(cliente.id), servico.contexto(cliente.id), searchParams]);

  return <BibliotecaTela inicial={{ videos, agora: new Date().toISOString() }} contexto={contexto} abrirNovo={parametros.novo === "1"} deExemplo={servico.fonte === "exemplo"} />;
}
