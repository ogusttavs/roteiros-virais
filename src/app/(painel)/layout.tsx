import { redirect } from "next/navigation";
import type { ReactNode } from "react";

import { config } from "@/lib/config";
import { destinoSemMarca } from "@/lib/destino-sem-marca";
import { lerEstadoVerComo, sessaoDoPainel } from "@/lib/ver-como";
import { clienteAtivoDoUsuario, marcasDoUsuario } from "@/servicos/clientes";
import { contarVideosParaVer } from "@/servicos/edicao-aba";
import { abaEdicaoAtiva } from "@/servicos/edicao-aba/chave";
import { senhaEhProvisoria } from "@/servicos/senha";
import { textosNav } from "@/textos/nav";
import { Nav } from "@/ui/componentes/Nav";
import { Simbolo } from "@/ui/Logo";

import { BarraLateralToggle } from "./_casca/BarraLateralToggle";
import { CapsulaAbas } from "./_casca/CapsulaAbas";
import { CascaCabecalhoCelular } from "./_casca/CascaCabecalhoCelular";
import { Conexao } from "./_casca/Conexao";
import { FaixaDoModo } from "./_casca/FaixaVerComo";
import { SeletorMarcaDesktop } from "./_casca/SeletorMarcaDesktop";
import { TrocaMarcaProvider } from "./_casca/TrocaMarcaContext";
import styles from "./layout.module.css";

/**
 * Casca do cliente (CascaCelular.dc.html, CascaDesktop.dc.html): cabecalho
 * que some ao rolar mais barra inferior no celular; coluna de 220 px com a
 * conta na base no desktop, fixa ao rolar e recolhivel a partir do achado
 * do Gustavo usando o painel no iPad (etapa "acabamento visual 2"). A conta
 * saiu da Nav e foi para o avatar (decisao do Fable, PROXIMO.md, etapa D
 * parte 1); com varias marcas por usuario (V3, item 3), o avatar passa a
 * ser da marca ativa, nao da pessoa, e abre a troca de marca em vez de ir
 * direto para Conta.
 */
export default async function LayoutPainel({ children }: { children: ReactNode }) {
  const sessao = await sessaoDoPainel();
  if (!sessao) {
    redirect("/entrar");
  }

  // E46 PR 2, regra 2: um cookie do "ver como" que sobrou (expirou, ficou sem a sessão do admin, é de outro admin, está estragado, a entrada já fechou) é ignorado e apagado.
  if ((await lerEstadoVerComo()).estado === "limpar") {
    redirect("/api/ver-como/limpar");
  }

  // E58: quem entrou com a senha provisoria do convite escolhe a dela antes do resto (no "ver como" o admin so olha, e a senha e da pessoa).
  if (!sessao.verComo && (await senhaEhProvisoria(sessao.user.id))) {
    redirect("/trocar-senha");
  }

  // clienteAtivoDoUsuario resolve pelo cookie marca_ativa (V3, item 2), nao pela
  // primeira da lista (que marcasDoUsuario devolve em ordem alfabetica): sem isto,
  // o rodape da barra lateral e o cabecalho generico mostrariam uma marca diferente
  // da que as telas com BarraTopo propria (Hoje, Roteiro) resolvem para o mesmo usuario.
  const [marcaAtivaResolvida, marcas] = await Promise.all([
    clienteAtivoDoUsuario(sessao.user.id),
    marcasDoUsuario(sessao.user.id),
  ]);
  // Sem marca nenhuma nao ha casca para montar (nem marca para mostrar no avatar): a tela propria da conta sem marca (ou o /admin) toma o lugar, em vez do laco
  // /hoje > /comecar > /entrar > /hoje que existia aqui.
  const marcaAtiva = marcaAtivaResolvida ?? marcas[0];
  if (!marcaAtiva) {
    redirect(destinoSemMarca(sessao.user.role));
  }

  // PR 8 do plano do editor: a aba Edição só existe com a chave EDICAO_ABA_ATIVA ligada. Desligada, o painel não chama nada da aba e as duas barras são as de sempre. Ligada, uma falha ao contar os
  // vídeos para ver nunca derruba o painel (`contarVideosParaVer` devolve zero e loga).
  const abaEdicao = abaEdicaoAtiva();
  const videosParaVer = abaEdicao ? await contarVideosParaVer(marcaAtiva.id) : 0;

  return (
    <Conexao usuarioId={sessao.user.id} marcaId={marcaAtiva.id} verComo={sessao.verComo !== null}>
      <FaixaDoModo verComo={sessao.verComo} pessoa={sessao.user.name} conta={marcaAtiva.nome} />
      <TrocaMarcaProvider>
        <div className={styles.pagina}>
          <CascaCabecalhoCelular
            nomeProduto={config.appName}
            marcaAtiva={marcaAtiva}
            marcas={marcas}
            nomePessoa={sessao.user.name}
          />

          <aside className={styles.colunaDesktop}>
            <BarraLateralToggle rotuloRecolher={textosNav.recolherMenu} rotuloAbrir={textosNav.abrirMenu} />
            <div className={styles.identidadeDesktop}>
              <Simbolo altura={24} />
              <span className={styles.nomeDesktop} data-app-name="">
                {config.appName}
              </span>
            </div>
            <Nav compactavel abaEdicao={abaEdicao} videosParaVer={videosParaVer} />
            <SeletorMarcaDesktop marcaAtiva={marcaAtiva} marcas={marcas} nomePessoa={sessao.user.name} />
          </aside>

          {/*
            key pela marca (V7, item 1 do PROXIMO.md, achado de estado antigo): a troca de marca so revalida o
            layout, e o React preserva o estado dos componentes de cliente entre uma marca e outra. Sem a key,
            quem trocava em Briefing, Conta, Referencias ou Tema livre continuava vendo (e gravando na marca nova)
            o que era da marca anterior. Conexao e TrocaMarcaProvider ficam acima e nao remontam.
          */}
          <main key={marcaAtiva.id} className={styles.corpo}>
            {children}
          </main>

          <CapsulaAbas abaEdicao={abaEdicao} videosParaVer={videosParaVer} />
        </div>
      </TrocaMarcaProvider>
    </Conexao>
  );
}
