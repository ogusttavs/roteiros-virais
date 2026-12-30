/**
 * Os recebimentos de vídeo para editar abertos NESTE processo do app. Duas coisas dependem deles (achado alto de 29/12/2026: cancelar devolvia a vaga com o envio ainda gravando):
 *  - o "cancelar" interrompe o que ainda está chegando. Só um sinal acorda a leitura de um cliente parado, que não manda mais nada;
 *  - o teto por marca: cada recebimento pode ocupar até 300 MB no disco, que é o mesmo do banco. A conta só baixa quando o arquivo já foi fechado, nunca no pedido de cancelar.
 *
 * Fica no `globalThis` porque a rota do envio e a ação do servidor são empacotadas separadas pelo Next e podem receber cópias diferentes deste módulo (o mesmo padrão do pool do banco em `src/db`).
 * Vale para um processo do app, que é o que a produção roda: com dois, cada um teria a sua conta e o "cancelar" só alcançaria os dele.
 */
import { RECEBIMENTOS_ABERTOS_POR_MARCA } from "@/config/edicao";

type Recebimento = { clienteId: number; edicaoId: number; aborto: AbortController };

const g = globalThis as unknown as { __rvRecebimentosDaEdicao?: Set<Recebimento> };

function abertos(): Set<Recebimento> {
  return (g.__rvRecebimentosDaEdicao ??= new Set());
}

export function recebimentosDaMarca(clienteId: number): number {
  let total = 0;
  for (const r of abertos()) if (r.clienteId === clienteId) total++;
  return total;
}

export type RecebimentoAberto = { sinal: AbortSignal; fechar: () => void };

/** Reserva um recebimento da marca, ou `null` quando ela já está no teto. Quem reserva chama `fechar` só depois de fechar o arquivo. */
export function abrirRecebimento(clienteId: number, edicaoId: number): RecebimentoAberto | null {
  if (recebimentosDaMarca(clienteId) >= RECEBIMENTOS_ABERTOS_POR_MARCA) return null;
  const este: Recebimento = { clienteId, edicaoId, aborto: new AbortController() };
  abertos().add(este);
  return { sinal: este.aborto.signal, fechar: () => void abertos().delete(este) };
}

/** Há um recebimento aberto desta edição (um envio dela já chegou até aqui, gravando ou prestes a gravar)? */
export function temRecebimentoDaEdicao(clienteId: number, edicaoId: number): boolean {
  for (const r of abertos()) if (r.clienteId === clienteId && r.edicaoId === edicaoId) return true;
  return false;
}

/** Manda parar o que estiver chegando para esta edição. Não fecha nada aqui: quem está recebendo fecha o arquivo e só então sai da conta. */
export function interromperRecebimentos(clienteId: number, edicaoId: number): void {
  for (const r of abertos()) if (r.clienteId === clienteId && r.edicaoId === edicaoId) r.aborto.abort();
}
