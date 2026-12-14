/** As quatro cores da capa de um vídeo sem imagem. */
export type CorDaCapa = 1 | 2 | 3 | 4;

/**
 * Qual das quatro cores uma capa sem imagem usa: sempre a mesma para o mesmo vídeo (conta as letras do id), para a lista não mudar de cor a cada leitura.
 * Num vídeo de verdade a capa é o quadro do próprio vídeo e esta cor nem aparece.
 */
export function corDaCapa(id: string): CorDaCapa {
  let soma = 0;
  for (let i = 0; i < id.length; i += 1) soma += id.charCodeAt(i) * (i + 1);
  return ((soma % 4) + 1) as CorDaCapa;
}
