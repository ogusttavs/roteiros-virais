"use client";

import { RefreshCw } from "lucide-react";
import { useRouter } from "next/navigation";
import { createContext, useContext, useState, useTransition, type ReactNode } from "react";

import { textosHoje } from "@/textos/hoje";
import { textosNav } from "@/textos/nav";
import { BarraTopo } from "@/ui/componentes/BarraTopo";
import { useConexao } from "@/ui/ConexaoContext";
import { useFolhaNoHistorico } from "@/ui/useFolhaNoHistorico";

import { SeletorMarcaCelular, type MarcaResumo } from "../../_casca/SeletorMarcaCelular";
import { useTrocaMarca } from "../../_casca/TrocaMarcaContext";

import { CabecaPlano, type Visao } from "./CabecaPlano";
import { FolhaPlanejarDias } from "./FolhaPlanejarDias";
import { HojeCabecalho } from "./HojeCabecalho";
import styles from "./HojeTela.module.css";

export type PropsCabecaPlano = {
  rotuloPeriodo: string;
  tituloPeriodo: string;
  mostrarHoje: boolean;
  hrefAnterior: string;
  hrefSeguinte: string;
  hrefHoje: string;
  hrefPorVisao: Record<Visao, string>;
};

type Props = {
  visao: Visao;
  cabeca: PropsCabecaPlano;
  marcaAtiva: MarcaResumo;
  marcas: MarcaResumo[];
  nomePessoa: string;
  children: ReactNode;
};

/**
 * `page.tsx` é Server Component; uma função não atravessa para um Client Component como prop
 * (não serializa na carga do RSC). O abridor de "Contar a minha agenda" vem por Contexto, não por
 * `children` de função: `useAbrirContarAgenda()` para quem precisar do botão no próprio pé.
 */
const ContextoContarAgenda = createContext<() => void>(() => {});
export function useAbrirContarAgenda(): () => void {
  return useContext(ContextoContarAgenda);
}

/**
 * O planejador (passo 12 do Opus): a casca compartilhada pelas três visões (Dia, Semana, Mês) de
 * `/hoje`. `BarraTopo` (o título genérico da tela, o seletor de marca, atualizar) e `CabecaPlano`
 * (o cabeçalho do período) moram aqui, uma vez só; cada visão entra só com o próprio miolo, sem
 * repetir nenhum dos dois. "Contar a minha agenda" é uma folha só, aberta tanto pelo botão do
 * cabeçalho (tablet para cima) quanto pelo do pé de cada visão (celular, via `useAbrirContarAgenda`).
 */
export function PlanejadorTela({ visao, cabeca, marcaAtiva, marcas, nomePessoa, children }: Props) {
  const router = useRouter();
  const { trocando, marcaAlvo } = useTrocaMarca();
  const { avisarFalhaDeRede } = useConexao();
  const [ocupado, iniciarTransicao] = useTransition();
  const [acao, setAcao] = useState<string | null>(null);
  const atualizando = ocupado && acao === "atualizar";

  function atualizar() {
    if (ocupado) return;
    if (!navigator.onLine) {
      avisarFalhaDeRede();
      return;
    }
    setAcao("atualizar");
    iniciarTransicao(() => router.refresh());
  }

  const [folhaPlanejarAberta, setFolhaPlanejarAberta] = useState(false);
  const { fechar: fecharFolhaPlanejar } = useFolhaNoHistorico(folhaPlanejarAberta, () => setFolhaPlanejarAberta(false));
  function abrirContarAgenda() {
    setFolhaPlanejarAberta(true);
  }

  return (
    <div className={styles.pagina}>
      <BarraTopo
        titulo={textosHoje.titulo}
        direita={
          <>
            <SeletorMarcaCelular marcaAtiva={marcaAtiva} marcas={marcas} nomePessoa={nomePessoa} />
            <button
              type="button"
              className={styles.botaoBarra}
              aria-label={textosHoje.atualizar}
              aria-busy={atualizando || undefined}
              disabled={ocupado}
              onClick={atualizar}
            >
              <RefreshCw size={18} strokeWidth={1.75} aria-hidden="true" className={atualizando ? styles.girando : undefined} />
              {marcas.length <= 1 ? <span>{textosHoje.atualizar}</span> : null}
            </button>
          </>
        }
      />

      {trocando ? (
        <div className={styles.miolo}>
          <HojeCabecalho estado="trocando" mensagemTrocando={textosNav.abrindoMarca(marcaAlvo ?? "")} />
        </div>
      ) : (
        <div className={styles.miolo}>
          <CabecaPlano visao={visao} {...cabeca} aoAbrirContarAgenda={abrirContarAgenda} />
          <ContextoContarAgenda.Provider value={abrirContarAgenda}>{children}</ContextoContarAgenda.Provider>
        </div>
      )}

      {folhaPlanejarAberta ? <FolhaPlanejarDias aoFechar={fecharFolhaPlanejar} /> : null}
    </div>
  );
}
