"use client";

import { captureException } from "@sentry/nextjs";
import { CircleAlert } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useTransition } from "react";

import { reagirAErroDeTela } from "@/lib/versao";
import { Botao } from "@/ui/componentes/Botao";

import { EstadoDeTela } from "./EstadoDeTela";
import pecas from "./Pecas.module.css";

type Props = {
  erro: Error & { digest?: string };
  reset: () => void;
  titulo: string;
  texto: string;
  detalhe: string;
  tentar: string;
  /** Um caminho de volta (a Biblioteca, o vídeo), quando faz sentido. */
  voltar?: { rotulo: string; href: string };
};

/** O `error.tsx` das rotas da aba: diz o que houve, que o vídeo está guardado e o que fazer. `router.refresh()` é o que refaz o pedido ao servidor (`reset()` sozinho repete a mesma resposta). */
export function ErroDeRota({ erro, reset, titulo, texto, detalhe, tentar, voltar }: Props) {
  const router = useRouter();
  const [tentando, iniciarTentativa] = useTransition();

  useEffect(() => {
    captureException(erro);
    // Tela de uma versão anterior depois de uma subida: recarrega sozinha (src/lib/versao.ts).
    reagirAErroDeTela(erro);
  }, [erro]);

  return (
    <EstadoDeTela icone={<CircleAlert size={24} strokeWidth={1.5} />} tom="erro" titulo={titulo} texto={texto} detalhe={detalhe} papel="alert">
      <Botao
        variante="primario"
        tamanho="lg"
        carregando={tentando}
        onClick={() =>
          iniciarTentativa(() => {
            router.refresh();
            reset();
          })
        }
      >
        {tentar}
      </Botao>
      {voltar ? (
        <Link href={voltar.href} className={pecas.botaoLink}>
          {voltar.rotulo}
        </Link>
      ) : null}
    </EstadoDeTela>
  );
}
