"use client";

import { useState } from "react";

import { LIMITES_DA_ABA } from "@/servicos/edicao-aba/limites";
import { textosEdicaoAba } from "@/textos/edicao-aba";
import { Botao } from "@/ui/componentes/Botao";
import { Folha } from "@/ui/componentes/Folha";

import { Aviso } from "../_pecas/Aviso";
import { BotaoComMotivo } from "../_pecas/BotaoComMotivo";
import { CampoDoPedido } from "../_pecas/CampoDoPedido";

import styles from "./VideoTela.module.css";

type Props = {
  aberto: boolean;
  aoFechar: () => void;
  ajustesRestantes: number;
  /** Na versão de exemplo o pedido é só escrito. */
  deExemplo: boolean;
  /** Um aviso em cima do campo (a linha do tempo avisa que o que a pessoa mexeu e não concluiu não vale se ela pedir por texto). */
  aviso?: string;
  /** Devolve a frase do erro, ou `null` se deu certo. A folha fecha por fora, quem chama decide. */
  aoEnviar: (texto: string) => Promise<string | null>;
};

/** "Pedir uma mudança": escrever (ou, fora do exemplo, falar) o que quer mudar. O botão só acende com o texto, e diz por quê enquanto está apagado. */
export function PedirMudanca({ aberto, aoFechar, ajustesRestantes, deExemplo, aviso, aoEnviar }: Props) {
  const t = textosEdicaoAba.pedir;
  const [texto, setTexto] = useState("");
  const [enviando, setEnviando] = useState(false);
  const [erro, setErro] = useState<string | null>(null);
  const vazio = texto.trim() === "";

  async function enviar() {
    if (vazio || enviando) return;
    setEnviando(true);
    setErro(null);
    const falha = await aoEnviar(texto.trim());
    setEnviando(false);
    if (falha) setErro(falha);
    else setTexto("");
  }

  const rodape = (
    <div className={styles.peDaFolha}>
      <BotaoComMotivo variante="primario" tamanho="lg" motivo={vazio ? t.semTexto : null} carregando={enviando} onClick={() => void enviar()}>
        {t.enviar}
      </BotaoComMotivo>
      <Botao variante="ghost" tamanho="lg" onClick={aoFechar}>
        {t.voltar}
      </Botao>
    </div>
  );

  return (
    <Folha titulo={t.titulo} aberto={aberto} aoFechar={aoFechar} rodape={rodape}>
      <div className={styles.conteudoDaFolha}>
        {aviso ? <Aviso tom="atencao">{aviso}</Aviso> : null}
        <CampoDoPedido
          comFala={!deExemplo}
          rotulo={t.rotulo}
          placeholder={t.exemplo}
          value={texto}
          onChange={setTexto}
          maxLength={LIMITES_DA_ABA.pedidoMaxCaracteres}
          contador={textosEdicaoAba.novo.contador(texto.length, LIMITES_DA_ABA.pedidoMaxCaracteres)}
          nomeArquivo="pedido-de-mudanca.webm"
        />
        <div className={styles.secao}>
          <h3 className={styles.secaoTitulo}>{t.ideias}</h3>
          <div className={styles.ideias} role="group" aria-label={t.grupoDasIdeias}>
            {t.sugestoes.map((ideia) => (
              <button key={ideia} type="button" className={styles.ideia} onClick={() => setTexto(ideia)}>
                {ideia}
              </button>
            ))}
          </div>
        </div>
        <p className={styles.ajuda}>{t.ajustes(ajustesRestantes)}</p>
        {erro ? (
          <Aviso tom="erro" papel="alert">
            {erro}
          </Aviso>
        ) : null}
      </div>
    </Folha>
  );
}
