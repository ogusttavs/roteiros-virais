import type { CodigoDeRecusa } from "@/servicos/edicao-aba/contrato";

/**
 * O que toda ação da aba Edição devolve: o dado, ou a frase para a pessoa ler (e o código, para a tela decidir o que fazer: `video-nao-achado` leva de volta à lista, `linha-mudou` pede para abrir a
 * linha do tempo de novo). É um `ResultadoAcao` (`lib/resultado-acao.ts`) com o código a mais; sem código, a recusa não veio do serviço (o modo "ver como", por exemplo).
 */
export type RespostaDaAcao<T> = { ok: true; dado: T } | { ok: false; erro: string; codigo?: CodigoDeRecusa };
