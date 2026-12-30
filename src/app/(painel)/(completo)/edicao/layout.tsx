import { notFound } from "next/navigation";
import type { ReactNode } from "react";

import { abaEdicaoAtiva } from "@/servicos/edicao-aba/chave";

/**
 * A aba Edição só existe com a chave `EDICAO_ABA_ATIVA` ligada (lida a cada pedido). Desligada, toda rota daqui responde "não existe", como se a aba nunca tivesse sido feita.
 * Cada página repete a conferência antes de buscar qualquer dado: a camada de fora e a de dentro são montadas ao mesmo tempo.
 */
export default function LayoutDaAbaEdicao({ children }: { children: ReactNode }) {
  if (!abaEdicaoAtiva()) notFound();
  return children;
}
