import { describe, expect, it } from "vitest";

import { algumAindaAnda, contarPorFiltro, estadoAindaAnda, filtrarVideos, videosParaVer } from "./biblioteca";
import type { EstadoDoVideo, VideoNaLista } from "./contrato";

function video(id: string, estado: EstadoDoVideo): VideoNaLista {
  return { id, titulo: `Vídeo ${id}`, estado, etapa: null, progresso: null, duracaoS: 30, capaUrl: null, atualizadoEm: "2026-12-14T12:00:00.000Z", guardadoAte: null, postadoEm: null, falha: null };
}

const lista = [video("a", "enviando"), video("b", "editando"), video("c", "para_ver"), video("d", "pronto"), video("e", "pronto"), video("f", "postado"), video("g", "falhou")];

describe("a Biblioteca", () => {
  it("'Editando' junta quem está enviando com quem está sendo editado", () => {
    expect(filtrarVideos(lista, "editando").map((v) => v.id)).toEqual(["a", "b"]);
  });

  it("cada filtro mostra só os vídeos do seu estado, e 'todos' mostra a lista inteira na mesma ordem", () => {
    expect(filtrarVideos(lista, "todos")).toBe(lista);
    expect(filtrarVideos(lista, "pronto").map((v) => v.id)).toEqual(["d", "e"]);
    expect(filtrarVideos(lista, "para_ver").map((v) => v.id)).toEqual(["c"]);
    expect(filtrarVideos(lista, "postado").map((v) => v.id)).toEqual(["f"]);
    expect(filtrarVideos(lista, "falhou").map((v) => v.id)).toEqual(["g"]);
  });

  it("a contagem de cada chip bate com o que o filtro mostra", () => {
    const contagem = contarPorFiltro(lista);
    expect(contagem).toEqual({ todos: 7, editando: 2, para_ver: 1, pronto: 2, postado: 1, falhou: 1 });
    for (const filtro of ["todos", "editando", "para_ver", "pronto", "postado", "falhou"] as const) {
      expect(filtrarVideos(lista, filtro)).toHaveLength(contagem[filtro]);
    }
  });

  it("uma lista vazia conta zero em tudo", () => {
    expect(contarPorFiltro([])).toEqual({ todos: 0, editando: 0, para_ver: 0, pronto: 0, postado: 0, falhou: 0 });
  });

  it("acha os vídeos que esperam a pessoa", () => {
    expect(videosParaVer(lista).map((v) => v.id)).toEqual(["c"]);
    expect(videosParaVer([video("x", "pronto")])).toEqual([]);
  });

  it("só pergunta de novo enquanto algum vídeo anda sozinho", () => {
    expect(algumAindaAnda(lista)).toBe(true);
    // A `lista` acima tem os dois estados que andam; tirar um deles da regra passava despercebido (defeito plantado S26, 14/12/2026). Por isso, cada um sozinho, no meio de vídeos parados:
    expect(algumAindaAnda([video("d", "pronto"), video("a", "enviando"), video("f", "postado")])).toBe(true);
    expect(algumAindaAnda([video("d", "pronto"), video("b", "editando"), video("f", "postado")])).toBe(true);
    expect(algumAindaAnda([video("d", "pronto"), video("f", "postado"), video("g", "falhou"), video("c", "para_ver")])).toBe(false);
    expect(algumAindaAnda([])).toBe(false);
    expect(estadoAindaAnda("enviando")).toBe(true);
    expect(estadoAindaAnda("editando")).toBe(true);
    expect(estadoAindaAnda("para_ver")).toBe(false);
  });
});
