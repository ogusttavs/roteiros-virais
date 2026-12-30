"use client";

import { Check, Link2, Mic, Plus, Sparkles, Type, Upload, X } from "lucide-react";
import { useRouter } from "next/navigation";
import { useRef, useState, type ChangeEvent, type ReactNode } from "react";

import type { ContextoDoNovoVideo } from "@/servicos/edicao-aba/contrato";
import { LIMITES_DA_ABA } from "@/servicos/edicao-aba/limites";
import {
  adicionarVideos,
  avaliarArquivo,
  montarPedido,
  motivoDoBotao,
  passouDosMinutos,
  rascunhoInicial,
  registrarDuracao,
  somaDasDuracoes,
  tirarVideo,
  type ArquivoEscolhido,
  type JeitoNaTela,
  type MotivoDoBotao,
  type Rascunho,
  type TipoDeReferencia,
} from "@/servicos/edicao-aba/novo-pedido";
import { fraseDaEdicao } from "@/textos/edicao";
import { fraseDeRecusa, frasesDeIndisponivel, textosEdicaoAba } from "@/textos/edicao-aba";
import { duracaoCurta, quandoFoi } from "@/textos/edicao-aba-tempo";
import { Campo } from "@/ui/componentes/Campo";
import { CampoComFala } from "@/ui/componentes/CampoComFala";
import { ChaveLiga } from "@/ui/componentes/ChaveLiga";
import { Chips } from "@/ui/componentes/Chips";
import { Folha } from "@/ui/componentes/Folha";

import { Aviso } from "./_pecas/Aviso";
import { Barra } from "./_pecas/Barra";
import { BotaoComMotivo } from "./_pecas/BotaoComMotivo";
import { CampoDoPedido } from "./_pecas/CampoDoPedido";
import { Capa } from "./_pecas/Capa";
import { corDaCapa } from "./_pecas/capa-cor";
import { cancelarAction, criarAction } from "./acoes";
import { enviarVideos, lerDuracaoDoVideo } from "./enviar-videos";
import styles from "./NovoVideo.module.css";

type Props = {
  aberto: boolean;
  aoFechar: () => void;
  /** Fecha a folha e vai para outra tela trocando a entrada do histórico (`useFolhaNoHistorico.fecharENavegar`). */
  fecharENavegar: (navegar: () => void) => void;
  /** Avisa a tela de fora se há um envio em andamento: enquanto há, a folha não fecha por engano. */
  aoMudarOcupado: (ocupado: boolean) => void;
  contexto: ContextoDoNovoVideo;
  /** A hora do servidor, para escrever "No ar há 3 dias" sem confiar no relógio do aparelho. */
  agora: string;
  deExemplo: boolean;
};

const JEITOS: { id: JeitoNaTela; icone: ReactNode }[] = [
  { id: "referencia", icone: <Link2 size={22} strokeWidth={1.5} aria-hidden="true" /> },
  { id: "falar", icone: <Mic size={22} strokeWidth={1.5} aria-hidden="true" /> },
  { id: "escrever", icone: <Type size={22} strokeWidth={1.5} aria-hidden="true" /> },
  { id: "nada", icone: <Sparkles size={22} strokeWidth={1.5} aria-hidden="true" /> },
];

const TIPOS_DE_REFERENCIA: TipoDeReferencia[] = ["link", "arquivo", "setor"];

function frasePorQueApagado(motivo: MotivoDoBotao): string {
  const m = textosEdicaoAba.novo.motivo;
  if (motivo.tipo === "servidor") return frasesDeIndisponivel[motivo.motivo];
  switch (motivo.falta) {
    case "videos":
      return m.semVideos;
    case "lendo":
      return m.aindaLendo;
    case "minutos":
      return fraseDeRecusa("minutos-demais");
    case "texto":
      return m.semTexto;
    case "fala":
      return m.semAudio;
    case "link":
      return m.semLink;
    case "arquivo-de-referencia":
      return m.semArquivoDeReferencia;
    case "referencia-do-setor":
      return m.semReferenciaDoSetor;
  }
}

export function NovoVideo({ aberto, aoFechar, fecharENavegar, aoMudarOcupado, contexto, agora, deExemplo }: Props) {
  const t = textosEdicaoAba.novo;
  const router = useRouter();
  const [rascunho, setRascunho] = useState<Rascunho>(() => rascunhoInicial(contexto));
  const [fase, setFase] = useState<"preencher" | "enviando">("preencher");
  const [criando, setCriando] = useState(false);
  const [erro, setErro] = useState<string | null>(null);
  const [progresso, setProgresso] = useState<number[]>([]);
  const arquivos = useRef(new Map<string, File>());
  const contador = useRef(0);
  const aborto = useRef<AbortController | null>(null);
  const entradaDosVideos = useRef<HTMLInputElement>(null);
  const entradaDaReferencia = useRef<HTMLInputElement>(null);

  function ocupar(ocupado: boolean) {
    aoMudarOcupado(ocupado);
  }

  /** Lê os arquivos que a pessoa escolheu: recusa o que não serve, guarda o que serve e pergunta ao navegador quanto cada um dura. */
  function escolheuVideos(evento: ChangeEvent<HTMLInputElement>) {
    const escolhidos = Array.from(evento.currentTarget.files ?? []);
    evento.currentTarget.value = "";
    if (escolhidos.length === 0) return;

    let recusa: string | null = null;
    const novos: ArquivoEscolhido[] = [];
    for (const arquivo of escolhidos) {
      const codigo = avaliarArquivo(arquivo);
      if (codigo) {
        recusa = fraseDaEdicao(codigo);
        continue;
      }
      contador.current += 1;
      const chave = `v${contador.current}`;
      arquivos.current.set(chave, arquivo);
      novos.push({ chave, nome: arquivo.name, bytes: arquivo.size, duracaoS: null, lendo: true });
    }

    const { rascunho: seguinte, recusa: recusaDoLimite } = adicionarVideos(rascunho, novos);
    for (const v of novos) {
      if (!seguinte.videos.some((x) => x.chave === v.chave)) arquivos.current.delete(v.chave);
    }
    setRascunho(seguinte);
    setErro(recusaDoLimite ? fraseDeRecusa(recusaDoLimite) : recusa);

    for (const v of novos) {
      const arquivo = arquivos.current.get(v.chave);
      if (!arquivo) continue;
      void lerDuracaoDoVideo(arquivo).then((duracao) => setRascunho((atual) => registrarDuracao(atual, v.chave, duracao)));
    }
  }

  function escolheuReferencia(evento: ChangeEvent<HTMLInputElement>) {
    const arquivo = evento.currentTarget.files?.[0];
    evento.currentTarget.value = "";
    if (!arquivo) return;
    const codigo = avaliarArquivo(arquivo);
    if (codigo) {
      setErro(fraseDaEdicao(codigo));
      return;
    }
    contador.current += 1;
    const chave = `r${contador.current}`;
    arquivos.current.set(chave, arquivo);
    setErro(null);
    setRascunho((atual) => ({ ...atual, arquivoDeReferencia: { chave, nome: arquivo.name, bytes: arquivo.size, duracaoS: null, lendo: false } }));
  }

  function tirar(chave: string) {
    arquivos.current.delete(chave);
    setErro(null);
    setRascunho((atual) => tirarVideo(atual, chave));
  }

  async function enviar() {
    const pedido = montarPedido(rascunho, contexto);
    if (!pedido || criando || fase !== "preencher") return;
    setErro(null);
    setCriando(true);
    ocupar(true);
    const resposta = await criarAction(pedido);
    setCriando(false);
    if (!resposta.ok) {
      ocupar(false);
      setErro(resposta.erro);
      return;
    }

    const videoId = resposta.dado.videoId;
    const controle = new AbortController();
    aborto.current = controle;
    setProgresso(rascunho.videos.map(() => 0));
    setFase("enviando");

    const lista = rascunho.videos.flatMap((v) => {
      const arquivo = arquivos.current.get(v.chave);
      return arquivo ? [{ chave: v.chave, arquivo }] : [];
    });
    const resultado = await enviarVideos({
      videoId,
      arquivos: lista,
      aoProgredir: (indice, porcento) => setProgresso((atual) => atual.map((p, i) => (i < indice ? 100 : i === indice ? porcento : p))),
      sinal: controle.signal,
    });
    aborto.current = null;

    if (!resultado.ok) {
      // O pedido já existe no servidor: sem o envio ele não anda, então é desfeito e a pessoa volta ao que tinha preenchido.
      // Sem internet a chamada estoura em vez de responder, e a folha não pode ficar presa no envio por isso.
      let desfeito = false;
      try {
        desfeito = (await cancelarAction(videoId)).ok;
      } catch {
        // Fica como não desfeito: a frase avisa que o pedido pode ter ficado.
      }
      setFase("preencher");
      ocupar(false);
      if (resultado.motivo === "cancelado") setErro(desfeito ? t.envio.cancelado : t.envio.canceladoSemDesfazer);
      else setErro(desfeito ? t.envio.falhou : t.envio.falhouSemDesfazer);
      return;
    }
    ocupar(false);
    fecharENavegar(() => router.replace(`/edicao/${encodeURIComponent(videoId)}`));
  }

  const apagado = motivoDoBotao(rascunho, contexto);
  const motivo = apagado ? frasePorQueApagado(apagado) : null;
  const passou = passouDosMinutos(rascunho.videos);
  const cheio = rascunho.videos.length >= LIMITES_DA_ABA.videosPorEdicao;
  const roteiro = contexto.roteiros.find((r) => r.id === rascunho.roteiroId) ?? contexto.roteiros[0] ?? null;
  const atualizar = (parte: Partial<Rascunho>) => setRascunho((atual) => ({ ...atual, ...parte }));
  // No exemplo não há como falar: o áudio iria para a transcrição de verdade, e o exemplo não envia nada.
  const jeitos = deExemplo ? JEITOS.filter((j) => j.id !== "falar") : JEITOS;

  const entradaDeVideos = (
    <input ref={entradaDosVideos} type="file" accept="video/*" multiple className={styles.arquivoOculto} tabIndex={-1} aria-hidden="true" onChange={escolheuVideos} data-entrada-de-videos />
  );

  const rodape =
    fase === "enviando" ? (
      <div className={styles.pe}>
        <BotaoComMotivo variante="secundario" tamanho="lg" onClick={() => aborto.current?.abort()}>
          {t.envio.cancelar}
        </BotaoComMotivo>
      </div>
    ) : (
      <div className={styles.pe}>
        <BotaoComMotivo variante="primario" tamanho="lg" motivo={motivo} carregando={criando} onClick={() => void enviar()}>
          {t.enviar}
        </BotaoComMotivo>
        <p className={styles.conta}>{t.conta(contexto.uso.usadas, contexto.uso.limite)}</p>
      </div>
    );

  return (
    <Folha titulo={fase === "enviando" ? t.envio.titulo : t.titulo} aberto={aberto} aoFechar={aoFechar} rodape={rodape}>
      <div className={styles.corpoDaFolha}>
        {deExemplo ? <Aviso>{t.avisoDoExemplo}</Aviso> : null}

        {fase === "enviando" ? (
          <section className={styles.secao} aria-labelledby="novo-envio">
            <h3 id="novo-envio" className={styles.soLeitor}>
              {t.envio.titulo}
            </h3>
            <ul className={styles.envioLista}>
              {rascunho.videos.map((v, i) => {
                const p = progresso[i] ?? 0;
                const aVez = progresso.findIndex((x) => x < 100);
                const estado = p >= 100 ? t.envio.enviado : i > aVez && p === 0 ? t.envio.esperando : t.envio.enviando(p);
                return (
                  <li key={v.chave} className={styles.envioItem}>
                    <Capa capaUrl={null} cor={corDaCapa(v.chave)} className={styles.miniCapa} />
                    <span>
                      <strong>{t.videos.nomeDoVideo(i + 1)}</strong>
                      <span className={styles.estadoDoEnvio}>
                        {p >= 100 ? <Check size={16} strokeWidth={2.5} aria-hidden="true" /> : null}
                        {estado}
                      </span>
                      {p < 100 ? <Barra valor={p} rotulo={t.envio.progresso(i + 1)} /> : null}
                    </span>
                  </li>
                );
              })}
            </ul>
            <Aviso>{t.envio.naoFechar}</Aviso>
          </section>
        ) : (
          <>
            <section className={styles.secao} aria-labelledby="novo-videos">
              <h3 id="novo-videos">{t.videos.titulo}</h3>
              {entradaDeVideos}
              {rascunho.videos.length === 0 ? (
                <>
                  <button type="button" className={styles.escolher} onClick={() => entradaDosVideos.current?.click()}>
                    <span className={styles.escolherIcone} aria-hidden="true">
                      <Upload size={22} strokeWidth={1.5} />
                    </span>
                    <strong>{t.videos.escolher}</strong>
                    <span className={styles.ajuda}>{t.videos.escolherAjuda}</span>
                  </button>
                  <p className={styles.ajuda}>{t.videos.regras}</p>
                </>
              ) : (
                <>
                  <ul className={styles.videoLista}>
                    {rascunho.videos.map((v, i) => (
                      <li key={v.chave} className={styles.videoItem}>
                        <Capa capaUrl={null} cor={corDaCapa(v.chave)} className={styles.miniCapa} />
                        <span>
                          <strong>{t.videos.nomeDoVideo(i + 1)}</strong>
                          <span>{v.lendo ? t.videos.lendo : t.videos.detalhe(v.duracaoS ? duracaoCurta(v.duracaoS) : "", (v.bytes / 1_000_000).toFixed(0))}</span>
                        </span>
                        <button type="button" className={styles.remover} aria-label={t.videos.tirar(i + 1)} onClick={() => tirar(v.chave)}>
                          <X size={20} strokeWidth={1.5} aria-hidden="true" />
                        </button>
                      </li>
                    ))}
                  </ul>
                  {cheio ? null : (
                    <button type="button" className={[styles.escolher, styles.escolherPequeno].join(" ")} onClick={() => entradaDosVideos.current?.click()}>
                      <span className={styles.escolherIcone} aria-hidden="true">
                        <Plus size={20} strokeWidth={1.5} />
                      </span>
                      <strong>{t.videos.adicionar}</strong>
                    </button>
                  )}
                  {rascunho.videos.length > 1 && !passou ? <p className={styles.ajuda}>{t.videos.juntos(duracaoCurta(somaDasDuracoes(rascunho.videos)))}</p> : null}
                </>
              )}
              {passou ? (
                <p className={styles.erro} role="alert">
                  {fraseDeRecusa("minutos-demais")}
                </p>
              ) : null}
              {erro ? (
                <p className={styles.erro} role="alert">
                  {erro}
                </p>
              ) : null}
            </section>

            <section className={styles.secao} aria-labelledby="novo-quer">
              <h3 id="novo-quer">{t.jeitos.titulo}</h3>

              {roteiro ? (
                <div className={styles.chaveLinha}>
                  <span>
                    <strong id="novo-roteiro">{t.roteiro.titulo}</strong>
                    <span>{t.roteiro.ajuda(roteiro.titulo)}</span>
                  </span>
                  <ChaveLiga ligada={rascunho.usarRoteiro} rotuladaPor="novo-roteiro" aoTrocar={(ligada) => atualizar({ usarRoteiro: ligada, roteiroId: roteiro.id })} />
                </div>
              ) : null}

              <fieldset className={styles.jeitos}>
                <legend className={styles.soLeitor}>{t.jeitos.grupo}</legend>
                {jeitos.map(({ id, icone }) => (
                  <label key={id} className={styles.jeito}>
                    <input type="radio" name="novo-jeito" value={id} checked={rascunho.jeito === id} onChange={() => atualizar({ jeito: id })} />
                    <span className={styles.jeitoCorpo}>
                      <span className={styles.jeitoIcone} aria-hidden="true">
                        {icone}
                      </span>
                      <span>
                        <strong>{t.jeitos[id].nome}</strong>
                        <span>{t.jeitos[id].ajuda}</span>
                      </span>
                      <span className={styles.jeitoMarca} aria-hidden="true">
                        <Check size={14} strokeWidth={3} />
                      </span>
                    </span>
                  </label>
                ))}
              </fieldset>

              <div className={styles.painelJeito}>
                {rascunho.jeito === "nada" ? <Aviso>{t.nada.texto(rascunho.usarRoteiro && roteiro !== null)}</Aviso> : null}

                {rascunho.jeito === "escrever" ? (
                  <CampoDoPedido
                    comFala={!deExemplo}
                    rotulo={t.escrever.rotulo}
                    placeholder={t.escrever.exemplo}
                    value={rascunho.texto}
                    onChange={(texto) => atualizar({ texto })}
                    maxLength={LIMITES_DA_ABA.pedidoMaxCaracteres}
                    contador={t.contador(rascunho.texto.length, LIMITES_DA_ABA.pedidoMaxCaracteres)}
                    nomeArquivo="pedido-de-edicao.webm"
                  />
                ) : null}

                {rascunho.jeito === "falar" ? (
                  <CampoComFala
                    rotulo={t.falar.rotulo}
                    ajuda={t.falar.ajuda}
                    value={rascunho.fala}
                    onChange={(fala) => atualizar({ fala })}
                    maxLength={LIMITES_DA_ABA.pedidoMaxCaracteres}
                    contador={t.contador(rascunho.fala.length, LIMITES_DA_ABA.pedidoMaxCaracteres)}
                    nomeArquivo="pedido-de-edicao.webm"
                  />
                ) : null}

                {rascunho.jeito === "referencia" ? (
                  <>
                    <Chips
                      rotuloGrupo={t.referencia.grupo}
                      opcoes={[t.referencia.link, t.referencia.arquivo, t.referencia.setor]}
                      selecionado={TIPOS_DE_REFERENCIA.indexOf(rascunho.referencia)}
                      onChange={(i) => atualizar({ referencia: TIPOS_DE_REFERENCIA[i] ?? "link" })}
                    />

                    {rascunho.referencia === "link" ? (
                      <Campo
                        rotulo={t.referencia.campoDoLink}
                        ajuda={t.referencia.ajudaDoLink}
                        type="url"
                        inputMode="url"
                        autoComplete="off"
                        placeholder={t.referencia.exemploDoLink}
                        value={rascunho.link}
                        onChange={(e) => atualizar({ link: e.target.value })}
                      />
                    ) : null}

                    {rascunho.referencia === "arquivo" ? (
                      <>
                        <input ref={entradaDaReferencia} type="file" accept="video/*" className={styles.arquivoOculto} tabIndex={-1} aria-hidden="true" onChange={escolheuReferencia} data-entrada-de-referencia />
                        {rascunho.arquivoDeReferencia ? (
                          <div className={styles.arquivoEscolhido}>
                            <span>
                              <strong>{rascunho.arquivoDeReferencia.nome}</strong>
                              <span>{t.videos.detalhe("", (rascunho.arquivoDeReferencia.bytes / 1_000_000).toFixed(0))}</span>
                            </span>
                            <button type="button" className={styles.remover} aria-label={t.referencia.trocarArquivo} onClick={() => entradaDaReferencia.current?.click()}>
                              <Upload size={20} strokeWidth={1.5} aria-hidden="true" />
                            </button>
                          </div>
                        ) : (
                          <button type="button" className={[styles.escolher, styles.escolherPequeno].join(" ")} onClick={() => entradaDaReferencia.current?.click()}>
                            <span className={styles.escolherIcone} aria-hidden="true">
                              <Upload size={20} strokeWidth={1.5} />
                            </span>
                            <span>
                              <strong>{t.referencia.escolherArquivo}</strong>
                              <span className={styles.ajuda}>{t.referencia.escolherArquivoAjuda}</span>
                            </span>
                          </button>
                        )}
                      </>
                    ) : null}

                    {rascunho.referencia === "setor" ? (
                      contexto.referenciasDoSetor.length === 0 ? (
                        <p className={styles.ajuda}>{t.referencia.semNoSetor}</p>
                      ) : (
                        <fieldset className={styles.jeitos}>
                          <legend className={styles.soLeitor}>{t.referencia.grupoDoSetor}</legend>
                          {contexto.referenciasDoSetor.map((r) => (
                            <label key={r.id} className={styles.jeito}>
                              <input type="radio" name="novo-referencia-do-setor" value={r.id} checked={rascunho.referenciaDoSetor === r.id} onChange={() => atualizar({ referenciaDoSetor: r.id })} />
                              <span className={[styles.jeitoCorpo, styles.referenciaDoSetor].join(" ")}>
                                <Capa capaUrl={null} cor={corDaCapa(r.id)} className={styles.miniCapa} />
                                <span>
                                  <strong>{r.titulo}</strong>
                                  <span>{`${duracaoCurta(r.duracaoS)}. ${t.referencia.noAr(quandoFoi(r.noArDesde, agora))}`}</span>
                                </span>
                                <span className={styles.jeitoMarca} aria-hidden="true">
                                  <Check size={14} strokeWidth={3} />
                                </span>
                              </span>
                            </label>
                          ))}
                        </fieldset>
                      )
                    ) : null}

                    <Aviso>{t.referencia.aviso}</Aviso>
                  </>
                ) : null}
              </div>
            </section>
          </>
        )}
      </div>
    </Folha>
  );
}
