import { describe, expect, it } from "vitest";

import type { EstadoDoVideo, VideoNaLista } from "@/servicos/edicao-aba/contrato";

import { linhaDoCartao } from "./edicao-aba-cartao";

const agora = "2026-12-14T15:00:00.000Z";

function video(estado: EstadoDoVideo, extra: Partial<VideoNaLista> = {}): VideoNaLista {
  return { id: "v", titulo: "Três erros ao escovar", estado, etapa: null, progresso: null, duracaoS: 40, capaUrl: null, atualizadoEm: "2026-12-14T14:55:00.000Z", guardadoAte: null, postadoEm: null, falha: null, ...extra };
}

describe("a linha de baixo do cartão", () => {
  it("diz o andamento de quem está sendo enviado, com e sem número", () => {
    expect(linhaDoCartao(video("enviando", { progresso: 63 }), agora)).toBe("Enviando, 63%");
    expect(linhaDoCartao(video("enviando"), agora)).toBe("Enviando");
  });

  it("diz a etapa de quem está sendo editado", () => {
    expect(linhaDoCartao(video("editando", { etapa: "montando_previa" }), agora)).toBe("Montando a prévia");
    expect(linhaDoCartao(video("editando", { etapa: "na_vez" }), agora)).toBe("Esperando a vez");
    expect(linhaDoCartao(video("editando"), agora)).toBe("Ouvindo o que você falou");
  });

  it("diz há quanto tempo a prévia ficou pronta", () => {
    expect(linhaDoCartao(video("para_ver"), agora)).toBe("A prévia ficou pronta há 5 minutos");
  });

  it("diz até quando o vídeo pronto fica guardado, ou só que está pronto", () => {
    expect(linhaDoCartao(video("pronto", { guardadoAte: "2026-12-16T15:00:00.000Z" }), agora)).toBe("Fica guardado até 16 de dez");
    expect(linhaDoCartao(video("pronto"), agora)).toBe("Pronto para postar");
    expect(linhaDoCartao(video("pronto", { guardadoAte: "lixo" }), agora)).toBe("Pronto para postar");
  });

  it("diz quando foi postado, ou só que foi", () => {
    expect(linhaDoCartao(video("postado", { postadoEm: "2026-12-07T15:00:00.000Z" }), agora)).toBe("Postado no Instagram em 7 de dez");
    expect(linhaDoCartao(video("postado"), agora)).toBe("Postado no Instagram");
  });

  it("diz o motivo de um vídeo que não deu, e sem motivo conhecido diz uma frase geral", () => {
    expect(linhaDoCartao(video("falhou", { falha: "sem-som" }), agora)).toBe("O vídeo está sem som");
    expect(linhaDoCartao(video("falhou"), agora)).toBe("Não deu para editar este vídeo");
    expect(linhaDoCartao(video("falhou", { falha: "disco-cheio" }), agora)).toBe("Não deu para editar este vídeo");
  });

  it("nenhuma frase tem travessão", () => {
    for (const e of ["enviando", "editando", "para_ver", "pronto", "postado", "falhou"] as const) {
      expect(linhaDoCartao(video(e), agora)).not.toContain("\u2014");
    }
  });
});
