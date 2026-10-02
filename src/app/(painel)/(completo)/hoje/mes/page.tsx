import { redirect } from "next/navigation";

type Props = { searchParams: Promise<{ mes?: string; dia?: string }> };

/**
 * `/hoje/mes` (a rota da E39b) virou a visão Mês do planejador (passo 12 do Opus): redireciona
 * para `/hoje?visao=mes`, preservando `mes` e `dia` quando vêm na URL. `/hoje/page.tsx` é quem
 * valida esses dois parâmetros; aqui só repassa.
 */
export default async function MesRedireciona({ searchParams }: Props) {
  const { mes, dia } = await searchParams;
  const params = new URLSearchParams({ visao: "mes" });
  if (mes) params.set("mes", mes);
  if (dia) params.set("dia", dia);
  redirect(`/hoje?${params.toString()}`);
}
