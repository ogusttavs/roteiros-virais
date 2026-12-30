/**
 * A busca da edição pelo id público (R7: o navegador nunca precisa do número sequencial). Quem usa: a aba Edição ligada ao banco e as rotas dos arquivos dela (`/api/edicao-aba/[id]/...`).
 *
 * R1: a marca vem da sessão e entra NA MESMA consulta que acha a edição. Id de outra marca, id que não existe e id mal formado dão a mesma resposta (`null`), e o mal formado nem vai ao banco.
 */
import { and, eq } from "drizzle-orm";

import { db } from "@/db";
import { edicoes } from "@/db/schema";
// O mesmo formato do id de arquivo (UUID v4 em minúsculas, canônico): é o que o `gen_random_uuid()` do banco gera.
import { idDeArquivoValido as uuidDoServidor } from "@/edicao/arquivos";

/** O maior valor de uma coluna `integer` do Postgres: um número maior vira erro do banco, e a resposta tem de ser a mesma de "não existe". */
const MAIOR_INTEIRO_DO_BANCO = 2_147_483_647;

/** O número interno da edição desta marca com este id público, ou `null`. */
export async function idDaEdicaoPeloIdPublico(clienteId: number, idPublico: string): Promise<number | null> {
  if (typeof clienteId !== "number" || !Number.isInteger(clienteId) || clienteId < 1 || clienteId > MAIOR_INTEIRO_DO_BANCO) return null;
  if (!uuidDoServidor(idPublico)) return null;
  const [edicao] = await db()
    .select({ id: edicoes.id })
    .from(edicoes)
    .where(and(eq(edicoes.idPublico, idPublico), eq(edicoes.clienteId, clienteId)));
  return edicao?.id ?? null;
}
