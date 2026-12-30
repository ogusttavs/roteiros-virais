"use client";

import { useEffect, useRef } from "react";

/**
 * Pergunta de novo, de tempos em tempos, enquanto a tela precisa (um vídeo ainda está sendo enviado ou editado).
 *  - só roda com a aba do navegador à vista, e roda na hora em que ela volta a ser vista;
 *  - nunca duas ao mesmo tempo: se a anterior ainda não voltou, pula a vez;
 *  - `atualizar` devolve `false` para parar de vez (o servidor recusou: insistir não muda nada);
 *  - um erro lançado não derruba a tela: a volta seguinte tenta de novo.
 */
export function useAtualizacaoPeriodica(ativa: boolean, atualizar: () => Promise<boolean | void>, intervaloMs = 4000): void {
  const atualizarRef = useRef(atualizar);
  useEffect(() => {
    atualizarRef.current = atualizar;
  });

  useEffect(() => {
    if (!ativa) return;
    let parou = false;
    let emVoo = false;

    async function rodar() {
      if (parou || emVoo || document.hidden) return;
      emVoo = true;
      try {
        const seguir = await atualizarRef.current();
        if (seguir === false) parou = true;
      } catch {
        // a próxima volta tenta de novo
      } finally {
        emVoo = false;
      }
    }

    const id = setInterval(() => void rodar(), intervaloMs);
    function aoVoltarAVer() {
      if (!document.hidden) void rodar();
    }
    document.addEventListener("visibilitychange", aoVoltarAVer);
    return () => {
      parou = true;
      clearInterval(id);
      document.removeEventListener("visibilitychange", aoVoltarAVer);
    };
  }, [ativa, intervaloMs]);
}
