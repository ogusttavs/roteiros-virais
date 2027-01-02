/**
 * O envio de verdade: `PUT /api/edicao-aba/<id>/video` com `XMLHttpRequest` (andamento, cancelar, recusa do servidor, queda de rede). O `XMLHttpRequest` é de teste; o envio contra o servidor de
 * verdade, com o arquivo grande, está no e2e.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { enviarVideos } from "./enviar-videos";

class XhrDeTeste {
  static abertos: XhrDeTeste[] = [];
  metodo = "";
  url = "";
  cabecalhos: Record<string, string> = {};
  corpo: unknown = undefined;
  status = 0;
  responseText = "";
  abortado = false;
  upload: { onprogress: ((evento: { lengthComputable: boolean; loaded: number; total: number }) => void) | null; onload: (() => void) | null } = { onprogress: null, onload: null };
  onload: (() => void) | null = null;
  onerror: (() => void) | null = null;
  onabort: (() => void) | null = null;
  ontimeout: (() => void) | null = null;

  constructor() {
    XhrDeTeste.abertos.push(this);
  }
  open(metodo: string, url: string) {
    this.metodo = metodo;
    this.url = url;
  }
  setRequestHeader(nome: string, valor: string) {
    this.cabecalhos[nome] = valor;
  }
  send(corpo: unknown) {
    this.corpo = corpo;
  }
  abort() {
    this.abortado = true;
    this.onabort?.();
  }
  responder(status: number, corpo: unknown) {
    this.status = status;
    this.responseText = typeof corpo === "string" ? corpo : JSON.stringify(corpo);
    this.onload?.();
  }
}

const arquivo = (tipo = "video/mp4") => new File([new Uint8Array([1, 2, 3, 4])], "video.mp4", { type: tipo });
const ultimo = () => XhrDeTeste.abertos.at(-1)!;

beforeEach(() => {
  XhrDeTeste.abertos = [];
  vi.stubGlobal("XMLHttpRequest", XhrDeTeste);
});
afterEach(() => vi.unstubAllGlobals());

function pedido(extra: Partial<Parameters<typeof enviarVideos>[0]> = {}) {
  const andamento: [number, number][] = [];
  const controle = new AbortController();
  const resultado = enviarVideos({ videoId: "3f2a id", arquivos: [{ chave: "v1", arquivo: arquivo() }], aoProgredir: (i, p) => andamento.push([i, p]), sinal: controle.signal, ...extra });
  return { andamento, controle, resultado };
}

describe("enviarVideos (o envio de verdade)", () => {
  it("manda o arquivo, e não um formulário, por PUT para o caminho do vídeo, com o tipo do arquivo", async () => {
    const um = arquivo("video/quicktime");
    const { resultado } = pedido({ arquivos: [{ chave: "v1", arquivo: um }] });

    expect(ultimo().metodo).toBe("PUT");
    expect(ultimo().url).toBe("/api/edicao-aba/3f2a%20id/video");
    expect(ultimo().cabecalhos["Content-Type"]).toBe("video/quicktime");
    expect(ultimo().corpo).toBe(um);

    ultimo().responder(200, { ok: true });
    await expect(resultado).resolves.toEqual({ ok: true });
  });

  it("um arquivo que o navegador não sabe o tipo vai como MP4", async () => {
    const { resultado } = pedido({ arquivos: [{ chave: "v1", arquivo: arquivo("") }] });
    expect(ultimo().cabecalhos["Content-Type"]).toBe("video/mp4");
    ultimo().responder(200, { ok: true });
    await resultado;
  });

  it("o andamento é o do envio de verdade, e só chega a 100 quando o servidor confirma", async () => {
    const { andamento, resultado } = pedido();

    ultimo().upload.onprogress?.({ lengthComputable: true, loaded: 250, total: 1000 });
    ultimo().upload.onprogress?.({ lengthComputable: true, loaded: 1000, total: 1000 });
    // Sem tamanho conhecido não há porcentagem a inventar.
    ultimo().upload.onprogress?.({ lengthComputable: false, loaded: 10, total: 0 });

    expect(andamento).toEqual([[0, 0], [0, 25], [0, 99]]);

    ultimo().responder(200, { ok: true });
    await resultado;
    expect(andamento.at(-1)).toEqual([0, 100]);
  });

  it("cancelar interrompe o envio na hora", async () => {
    const { controle, resultado } = pedido();
    controle.abort();

    expect(ultimo().abortado).toBe(true);
    await expect(resultado).resolves.toEqual({ ok: false, motivo: "cancelado" });
  });

  it("quem já cancelou antes não manda nada", async () => {
    const controle = new AbortController();
    controle.abort();
    const resultado = enviarVideos({ videoId: "x", arquivos: [{ chave: "v1", arquivo: arquivo() }], aoProgredir: () => undefined, sinal: controle.signal });

    await expect(resultado).resolves.toEqual({ ok: false, motivo: "cancelado" });
    expect(XhrDeTeste.abertos).toHaveLength(0);
  });

  it("a rede que cai é dita como rede, e o resultado diz se o arquivo já tinha ido inteiro", async () => {
    const noMeio = pedido();
    ultimo().upload.onprogress?.({ lengthComputable: true, loaded: 500, total: 1000 });
    ultimo().onerror?.();
    await expect(noMeio.resultado).resolves.toEqual({ ok: false, motivo: "rede", enviouTudo: false });

    const noFim = pedido();
    ultimo().upload.onload?.();
    ultimo().onerror?.();
    await expect(noFim.resultado).resolves.toEqual({ ok: false, motivo: "rede", enviouTudo: true });

    // O navegador pode só dizer pelo andamento que tudo foi.
    const peloAndamento = pedido();
    ultimo().upload.onprogress?.({ lengthComputable: true, loaded: 1000, total: 1000 });
    ultimo().ontimeout?.();
    await expect(peloAndamento.resultado).resolves.toEqual({ ok: false, motivo: "rede", enviouTudo: true });
  });

  it("a recusa do servidor volta com o número, o código e a frase dele", async () => {
    const { resultado, andamento } = pedido();
    ultimo().responder(422, { erro: "O vídeo não tem som.", codigo: "sem-som" });

    await expect(resultado).resolves.toEqual({ ok: false, motivo: "recusado", status: 422, codigo: "sem-som", erro: "O vídeo não tem som.", enviouTudo: false });
    expect(andamento.map(([, p]) => p)).not.toContain(100);
  });

  it("uma resposta que não é a do aplicativo (o proxy recusando o tamanho) não quebra a tela", async () => {
    const { resultado } = pedido();
    ultimo().responder(413, "<html><body>413 Request Entity Too Large</body></html>");

    await expect(resultado).resolves.toEqual({ ok: false, motivo: "recusado", status: 413, codigo: null, erro: null, enviouTudo: false });
  });

  it("a recusa que chega depois de o arquivo ir inteiro diz isso (o 502 do proxy pode vir com o vídeo já no servidor)", async () => {
    const { resultado } = pedido();
    ultimo().upload.onload?.();
    ultimo().responder(502, "<html><body>502 Bad Gateway</body></html>");

    await expect(resultado).resolves.toEqual({ ok: false, motivo: "recusado", status: 502, codigo: null, erro: null, enviouTudo: true });
  });

  it("o servidor aceita um arquivo por vídeo: com mais de um, nada é mandado", async () => {
    const { resultado } = pedido({ arquivos: [{ chave: "v1", arquivo: arquivo() }, { chave: "v2", arquivo: arquivo() }] });

    await expect(resultado).resolves.toMatchObject({ ok: false, motivo: "recusado", codigo: "videos-demais" });
    expect(XhrDeTeste.abertos).toHaveLength(0);
  });
});
