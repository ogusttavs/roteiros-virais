/**
 * A página da linha do tempo de um vídeo. Como a do vídeo, ela confere a forma do id que vem do endereço (`lerIdDoVideo`) antes de chamar o serviço: id torto é 404 e o serviço não é chamado. Um vídeo
 * sem linha (ou que não deixa mexer nela) mostra o estado vazio, com o caminho de volta, em vez de uma tela quebrada.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  naoAchado: new Error("NEXT_NOT_FOUND"),
  abaAtiva: vi.fn(),
  sessaoDoPainel: vi.fn(),
  clienteAtivoDoUsuario: vi.fn(),
  obter: vi.fn(),
  obterLinhaDoTempo: vi.fn(),
  fonte: vi.fn(),
}));

vi.mock("next/navigation", () => ({
  notFound: () => {
    throw mocks.naoAchado;
  },
  redirect: (destino: string) => {
    throw new Error(`NEXT_REDIRECT ${destino}`);
  },
}));
vi.mock("@/lib/ver-como", () => ({ sessaoDoPainel: () => mocks.sessaoDoPainel() }));
vi.mock("@/servicos/clientes", () => ({ clienteAtivoDoUsuario: (...args: unknown[]) => mocks.clienteAtivoDoUsuario(...args) }));
vi.mock("@/servicos/edicao-aba", () => ({ servicoDaAba: () => ({ fonte: mocks.fonte(), obter: mocks.obter, obterLinhaDoTempo: mocks.obterLinhaDoTempo }) }));
vi.mock("@/servicos/edicao-aba/chave", () => ({ abaEdicaoAtiva: () => mocks.abaAtiva() }));
vi.mock("./LinhaDoTempoTela", () => ({ LinhaDoTempoTela: () => null }));
vi.mock("./SemLinha", () => ({ SemLinha: () => null }));

import PaginaDaLinhaDoTempo from "./page";

const MARCA = 11;
const abrir = (id: string) => PaginaDaLinhaDoTempo({ params: Promise.resolve({ id }) });

beforeEach(() => {
  mocks.abaAtiva.mockReset().mockReturnValue(true);
  mocks.fonte.mockReset().mockReturnValue("exemplo");
  mocks.sessaoDoPainel.mockReset().mockResolvedValue({ user: { id: "u1", role: "cliente" } });
  mocks.clienteAtivoDoUsuario.mockReset().mockResolvedValue({ id: MARCA });
  mocks.obter.mockReset().mockResolvedValue({ id: "ex-11-3", ajustesRestantes: 2, acoes: { mexerNaLinhaDoTempo: { disponivel: true }, pedirMudanca: { disponivel: true } } });
  mocks.obterLinhaDoTempo.mockReset().mockResolvedValue({ videoId: "ex-11-3", titulo: "Três erros ao escovar os dentes", revisao: 1, linha: {} });
});

describe("a página da linha do tempo", () => {
  it("com a chave desligada responde 404 sem tocar em sessão nem em serviço", async () => {
    mocks.abaAtiva.mockReturnValue(false);

    await expect(abrir("ex-11-3")).rejects.toBe(mocks.naoAchado);
    expect(mocks.sessaoDoPainel).not.toHaveBeenCalled();
    expect(mocks.obter).not.toHaveBeenCalled();
    expect(mocks.obterLinhaDoTempo).not.toHaveBeenCalled();
  });

  it.each([
    ["só espaços", "   "],
    ["vazio", ""],
    ["comprido demais", "a".repeat(81)],
  ])("um id torto (%s) responde 404 e o serviço nem é chamado", async (_nome, id) => {
    await expect(abrir(id)).rejects.toBe(mocks.naoAchado);
    expect(mocks.obter).not.toHaveBeenCalled();
    expect(mocks.obterLinhaDoTempo).not.toHaveBeenCalled();
  });

  it("um id bom chega ao serviço limpo (sem os espaços das pontas) e com a marca da sessão", async () => {
    await abrir("  ex-11-3  ");

    expect(mocks.obter).toHaveBeenCalledWith(MARCA, "ex-11-3");
    expect(mocks.obterLinhaDoTempo).toHaveBeenCalledWith(MARCA, "ex-11-3");
  });

  it.each([
    ["exemplo", true],
    ["servidor", false],
  ])("diz à tela se os vídeos são de exemplo (fonte %s)", async (fonte, esperado) => {
    mocks.fonte.mockReturnValue(fonte);

    expect((await abrir("ex-11-3")).props.deExemplo).toBe(esperado);
  });

  it("um vídeo que o serviço não acha responde 404", async () => {
    mocks.obter.mockResolvedValue(null);

    await expect(abrir("ex-11-9")).rejects.toBe(mocks.naoAchado);
  });
});
