import { SearchX } from "lucide-react";
import Link from "next/link";

import { textosEdicaoAba } from "@/textos/edicao-aba";

import { EstadoDeTela } from "../_pecas/EstadoDeTela";
import pecas from "../_pecas/Pecas.module.css";

/** O vídeo não existe (ou é de outra marca, que a tela não distingue): diz isso e leva de volta à lista. */
export default function VideoNaoAchado() {
  const t = textosEdicaoAba.naoAchado;
  return (
    <EstadoDeTela icone={<SearchX size={24} strokeWidth={1.5} />} titulo={t.titulo} texto={t.texto} papel="status">
      <Link href="/edicao" className={pecas.botaoLink}>
        {t.voltar}
      </Link>
    </EstadoDeTela>
  );
}
