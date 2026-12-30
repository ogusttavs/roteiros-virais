import type { EstadoDoVideo, FiltroDaBiblioteca, VideoNaLista } from "./contrato";

/** A ordem dos chips da Biblioteca. */
export const FILTROS_DA_BIBLIOTECA: readonly FiltroDaBiblioteca[] = ["todos", "editando", "para_ver", "pronto", "postado", "falhou"];

/** "Enviando" é o começo de "Editando": quem está mandando o vídeo vê o dele no mesmo chip de quem já está sendo editado. */
function filtroDoEstado(estado: EstadoDoVideo): Exclude<FiltroDaBiblioteca, "todos"> {
  return estado === "enviando" ? "editando" : estado;
}

export function filtrarVideos(videos: VideoNaLista[], filtro: FiltroDaBiblioteca): VideoNaLista[] {
  if (filtro === "todos") return videos;
  return videos.filter((v) => filtroDoEstado(v.estado) === filtro);
}

export function contarPorFiltro(videos: VideoNaLista[]): Record<FiltroDaBiblioteca, number> {
  const contagem: Record<FiltroDaBiblioteca, number> = { todos: videos.length, editando: 0, para_ver: 0, pronto: 0, postado: 0, falhou: 0 };
  for (const v of videos) contagem[filtroDoEstado(v.estado)] += 1;
  return contagem;
}

/** Os vídeos que esperam a pessoa (a prévia pronta, para aprovar). */
export function videosParaVer(videos: VideoNaLista[]): VideoNaLista[] {
  return videos.filter((v) => v.estado === "para_ver");
}

/** Algum vídeo ainda anda sozinho (está sendo enviado ou editado)? Então a lista vale ser perguntada de novo daqui a pouco. */
export function algumAindaAnda(videos: VideoNaLista[]): boolean {
  return videos.some((v) => v.estado === "enviando" || v.estado === "editando");
}

/** Um vídeo anda sozinho enquanto está sendo enviado, editado ou tendo o final montado. Pronto, postado e "não deu" são paradas. */
export function estadoAindaAnda(estado: EstadoDoVideo): boolean {
  return estado === "enviando" || estado === "editando";
}
