/**
 * Onde a aba Edição escolhe o serviço. HOJE devolve o exemplo (`exemplo.ts`): vídeos de mentira, na memória. Quem ligar o editor de verdade (os PRs 3 a 7 do plano) troca o que `servicoDaAba` devolve
 * por uma implementação de `ServicoDaAbaEdicao` (`contrato.ts`) e roda de novo `prova-de-isolamento.ts` contra ela. Nenhuma tela muda.
 *
 * Só código de servidor importa este arquivo (layout, páginas e ações). Componente de navegador importa só TIPOS de `contrato.ts` e as constantes de `limites.ts`: assim o exemplo, e depois o banco,
 * nunca vão para o navegador.
 */
import { logger } from "@/lib/log";

import { abaEdicaoAtiva } from "./chave";
import type { MarcaId, ServicoDaAbaEdicao } from "./contrato";
import { criarServicoDeExemplo } from "./exemplo";

const NO_GLOBAL = "__klakiAbaEdicaoServico";
type ComServico = typeof globalThis & { [NO_GLOBAL]?: ServicoDaAbaEdicao };

/**
 * O serviço da aba. Um só por processo, guardado em `globalThis`: o Next empacota cada rota à parte, e sem isto a lista e a ação de aprovar enxergariam, cada uma, o seu próprio exemplo.
 */
export function servicoDaAba(): ServicoDaAbaEdicao {
  const global = globalThis as ComServico;
  global[NO_GLOBAL] ??= criarServicoDeExemplo();
  return global[NO_GLOBAL];
}

/**
 * Quantos vídeos esperam a pessoa ver a prévia: o ponto da aba Edição, que o layout do painel pergunta em toda página. Com a chave desligada devolve zero SEM chamar o serviço. Com ela ligada, uma
 * falha do serviço não pode derrubar o painel inteiro por causa de um ponto: loga e devolve zero.
 */
export async function contarVideosParaVer(marcaId: MarcaId, servico?: ServicoDaAbaEdicao): Promise<number> {
  if (!abaEdicaoAtiva()) return 0;
  try {
    const quantos = await (servico ?? servicoDaAba()).contarParaVer(marcaId);
    return Number.isInteger(quantos) && quantos > 0 ? quantos : 0;
  } catch (err) {
    logger.warn({ err }, "aba edição: não deu para contar os vídeos para ver");
    return 0;
  }
}
