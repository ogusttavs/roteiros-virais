/**
 * Onde a aba Edição escolhe o serviço: o de VERDADE (`servidor.ts`, a edição de vídeo da marca) e, só para desenvolvimento e testes, o exemplo (`exemplo.ts`: vídeos de mentira, na memória), que
 * a variável `EDICAO_ABA_EXEMPLO=1` liga. Em produção o exemplo nunca responde, mesmo com a variável dele ligada.
 *
 * Só código de servidor importa este arquivo (layout, páginas e ações). Componente de navegador importa só TIPOS de `contrato.ts` e as constantes de `limites.ts`: assim o exemplo e o banco
 * nunca vão para o navegador.
 */
import { logger } from "@/lib/log";

import { abaEdicaoAtiva } from "./chave";
import type { MarcaId, ServicoDaAbaEdicao } from "./contrato";
import { criarServicoDeExemplo } from "./exemplo";
import { criarServicoDoServidor } from "./servidor";

const NO_GLOBAL = "__klakiAbaEdicaoExemplo";
type ComExemplo = typeof globalThis & { [NO_GLOBAL]?: ServicoDaAbaEdicao };

/**
 * O exemplo só entra com a variável dele, e nunca em produção. A única exceção é a suíte e2e, que roda o build de produção com `MODO_E2E=1` (a config recusa essa flag fora de localhost,
 * então em produção de verdade ela não vale). Lida a cada chamada, como a chave da aba.
 */
export function exemploLigado(): boolean {
  if (process.env.EDICAO_ABA_EXEMPLO !== "1") return false;
  return process.env.NODE_ENV !== "production" || process.env.MODO_E2E === "1";
}

let servidor: ServicoDaAbaEdicao | undefined;

/**
 * O serviço da aba. O exemplo é um só por processo, guardado em `globalThis`: o Next empacota cada rota à parte, e sem isto a lista e a ação de aprovar enxergariam, cada uma, o seu próprio
 * exemplo. O de verdade não guarda nada (o estado está no banco).
 */
export function servicoDaAba(): ServicoDaAbaEdicao {
  if (exemploLigado()) {
    const global = globalThis as ComExemplo;
    global[NO_GLOBAL] ??= criarServicoDeExemplo();
    return global[NO_GLOBAL];
  }
  servidor ??= criarServicoDoServidor();
  return servidor;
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
