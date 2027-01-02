"use client";

import { ChevronRight, Eye, Film, Plus } from "lucide-react";
import Link from "next/link";
import { useCallback, useRef, useState } from "react";

import { algumAindaAnda, contarPorFiltro, filtrarVideos, FILTROS_DA_BIBLIOTECA, videosParaVer } from "@/servicos/edicao-aba/biblioteca";
import type { ContextoDoNovoVideo, FiltroDaBiblioteca, VideoNaLista } from "@/servicos/edicao-aba/contrato";
import { textosEdicaoAba } from "@/textos/edicao-aba";
import { Botao } from "@/ui/componentes/Botao";
import { Chips } from "@/ui/componentes/Chips";
import { useFolhaNoHistorico } from "@/ui/useFolhaNoHistorico";

import { Aviso } from "./_pecas/Aviso";
import { EstadoDeTela } from "./_pecas/EstadoDeTela";
import pecas from "./_pecas/Pecas.module.css";
import { TiraVazia } from "./_pecas/Tira";
import { useAtualizacaoPeriodica } from "./_pecas/useAtualizacaoPeriodica";
import { listarAction } from "./acoes";
import styles from "./BibliotecaTela.module.css";
import { CartaoDoVideo } from "./CartaoDoVideo";
import { NovoVideo } from "./NovoVideo";

type Props = {
  inicial: { videos: VideoNaLista[]; agora: string };
  contexto: ContextoDoNovoVideo;
  /** A tela abriu pelo endereço `?novo=1` (vindo da Espera ou da Entrega): a folha do Novo vídeo já começa aberta. */
  abrirNovo: boolean;
  /** O serviço é o de exemplo: a tela avisa que os vídeos são de mentira. */
  deExemplo: boolean;
};

/** Perguntamos de novo a cada 5 segundos enquanto algum vídeo anda sozinho (enviando ou editando). */
const INTERVALO_DA_LISTA_MS = 5000;

function tirarONovoDoEndereco() {
  if (typeof window === "undefined") return;
  if (new URL(window.location.href).searchParams.has("novo")) window.history.replaceState(window.history.state, "", "/edicao");
}

export function BibliotecaTela({ inicial, contexto, abrirNovo, deExemplo }: Props) {
  const t = textosEdicaoAba.biblioteca;
  const [videos, setVideos] = useState(inicial.videos);
  const [agora, setAgora] = useState(inicial.agora);
  const [filtro, setFiltro] = useState<FiltroDaBiblioteca>("todos");
  const [novoAberto, setNovoAberto] = useState(abrirNovo);

  /** Enquanto um vídeo novo está sendo criado ou enviado, a folha não fecha por engano (Esc, toque no véu, voltar). */
  const ocupado = useRef(false);
  const novo = useFolhaNoHistorico(novoAberto, () => {
    if (ocupado.current) return false;
    setNovoAberto(false);
    tirarONovoDoEndereco();
  });

  const atualizar = useCallback(async () => {
    const resposta = await listarAction();
    // Uma recusa (a chave desligou, o admin está só olhando a conta): insistir não muda nada.
    if (!resposta.ok) return false;
    setVideos(resposta.dado.videos);
    setAgora(resposta.dado.agora);
  }, []);
  useAtualizacaoPeriodica(algumAindaAnda(videos), atualizar, INTERVALO_DA_LISTA_MS);

  const contagem = contarPorFiltro(videos);
  const mostrados = filtrarVideos(videos, filtro);
  const paraVer = videosParaVer(videos);
  const nomesDosFiltros = FILTROS_DA_BIBLIOTECA.map((f) => `${textosEdicaoAba.filtros[f]} ${contagem[f]}`);

  return (
    <div className={styles.biblioteca}>
      <div className={styles.topo}>
        <h1 className={styles.titulo}>{t.titulo}</h1>
        <Botao variante="primario" onClick={() => setNovoAberto(true)}>
          <Plus size={18} strokeWidth={1.5} aria-hidden="true" />
          {t.novoVideo}
        </Botao>
      </div>

      {deExemplo ? <Aviso tom="atencao" titulo={textosEdicaoAba.avisoDeExemplo.titulo}>{textosEdicaoAba.avisoDeExemplo.texto}</Aviso> : null}

      {videos.length === 0 ? (
        <EstadoDeTela icone={<Film size={24} strokeWidth={1.5} />} titulo={t.vazia.titulo} texto={t.vazia.texto} figura={<TiraVazia />}>
          <Botao variante="primario" tamanho="lg" onClick={() => setNovoAberto(true)}>
            {t.vazia.primeiro}
          </Botao>
          <Link href="/hoje" className={pecas.botaoLink}>
            {t.vazia.roteiro}
          </Link>
        </EstadoDeTela>
      ) : (
        <>
          {paraVer.length > 0 && filtro !== "para_ver" ? (
            paraVer.length === 1 ? (
              <Link href={`/edicao/${encodeURIComponent(paraVer[0].id)}`} className={styles.avisoVer}>
                <Eye size={22} strokeWidth={1.5} aria-hidden="true" />
                <span>
                  <strong>{t.esperaVoce(1)}</strong>
                  <span>{t.esperaVoceAjuda(1, paraVer[0].titulo)}</span>
                </span>
                <ChevronRight size={18} strokeWidth={1.5} aria-hidden="true" />
              </Link>
            ) : (
              <button type="button" className={styles.avisoVer} onClick={() => setFiltro("para_ver")}>
                <Eye size={22} strokeWidth={1.5} aria-hidden="true" />
                <span>
                  <strong>{t.esperaVoce(paraVer.length)}</strong>
                  <span>{t.esperaVoceAjuda(paraVer.length, "")}</span>
                </span>
                <ChevronRight size={18} strokeWidth={1.5} aria-hidden="true" />
              </button>
            )
          ) : null}

          <Chips rotuloGrupo={t.grupoDosFiltros} opcoes={nomesDosFiltros} selecionado={FILTROS_DA_BIBLIOTECA.indexOf(filtro)} onChange={(i) => setFiltro(FILTROS_DA_BIBLIOTECA[i] ?? "todos")} />

          {mostrados.length === 0 ? (
            <EstadoDeTela icone={<Film size={24} strokeWidth={1.5} />} titulo={t.semNesteFiltro.titulo} texto={t.semNesteFiltro.texto}>
              <Botao variante="secundario" onClick={() => setFiltro("todos")}>
                {t.semNesteFiltro.verTodos}
              </Botao>
            </EstadoDeTela>
          ) : (
            <ul className={styles.grade} aria-label={t.titulo}>
              {mostrados.map((video) => (
                <li key={video.id}>
                  <CartaoDoVideo video={video} agora={agora} />
                </li>
              ))}
            </ul>
          )}
        </>
      )}

      <NovoVideo
        aberto={novoAberto}
        aoFechar={novo.fechar}
        fecharENavegar={novo.fecharENavegar}
        aoMudarOcupado={(estaOcupado) => {
          ocupado.current = estaOcupado;
        }}
        aoAnteriorChegar={() => void atualizar().catch(() => undefined)}
        contexto={contexto}
        agora={agora}
        deExemplo={deExemplo}
      />
    </div>
  );
}
