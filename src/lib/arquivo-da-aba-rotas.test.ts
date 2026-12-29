/**
 * As três rotas de arquivo da aba Edição (prévia, vídeo final, legenda), pelo id público, com os serviços simulados: a porta (chave, "ver como", sessão, marca), o portão da cobrança e o que sai
 * em cada caso. A busca de verdade do id público (e o que é de outra marca) está em `tests/integracao/edicao-aba-servidor.test.ts`.
 */
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";

import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  verComo: vi.fn(),
  sessao: vi.fn(),
  cliente: vi.fn(),
  idPublico: vi.fn(),
  cobranca: vi.fn(),
  arquivo: vi.fn(),
  legenda: vi.fn(),
  tamanho: vi.fn(),
  pasta: "",
}));

vi.mock("@/lib/ver-como", () => ({ MENSAGEM_VER_COMO_DESLIGADO: "no ver como não", modoVerComoLigado: mocks.verComo, sessaoDoPainel: mocks.sessao }));
vi.mock("@/servicos/clientes", () => ({ clienteAtivoDoUsuario: mocks.cliente }));
vi.mock("@/servicos/edicao-id-publico", () => ({ idDaEdicaoPeloIdPublico: mocks.idPublico }));
vi.mock("@/lib/portao-cobranca", () => ({ recusaDaCobranca: mocks.cobranca }));
vi.mock("@/servicos/edicao-tela", () => ({ arquivoDaEdicaoParaVer: mocks.arquivo, legendaDaEdicao: mocks.legenda }));
vi.mock("@/edicao/arquivos", () => ({ caminhoNoVolume: (relativo: string) => path.join(mocks.pasta, relativo), tamanhoDoArquivoDaEdicao: mocks.tamanho }));

const { GET: previa } = await import("@/app/api/edicao-aba/[id]/previa/route");
const { GET: video } = await import("@/app/api/edicao-aba/[id]/video/route");
const { GET: legenda } = await import("@/app/api/edicao-aba/[id]/legenda/route");

const ID = "11111111-1111-4111-8111-111111111111";
const ROTAS = { previa, video, legenda };
const CONTEUDO = "0123456789";

const pedir = (rota: (typeof ROTAS)[keyof typeof ROTAS], extra = "", cabecalhos: Record<string, string> = {}) =>
  rota(new Request(`http://localhost/api/edicao-aba/${ID}/x${extra}`, { headers: cabecalhos }), { params: Promise.resolve({ id: ID }) });

beforeAll(async () => {
  mocks.pasta = await mkdtemp(path.join(tmpdir(), "aba-rotas-"));
  await writeFile(path.join(mocks.pasta, "v.mp4"), CONTEUDO);
});

afterAll(async () => {
  await rm(mocks.pasta, { recursive: true, force: true });
});

beforeEach(() => {
  vi.stubEnv("EDICAO_ABA_ATIVA", "1");
  mocks.verComo.mockReset().mockResolvedValue(false);
  mocks.sessao.mockReset().mockResolvedValue({ user: { id: "u1" } });
  mocks.cliente.mockReset().mockResolvedValue({ id: 7 });
  mocks.idPublico.mockReset().mockResolvedValue(42);
  mocks.cobranca.mockReset().mockResolvedValue(null);
  mocks.arquivo.mockReset().mockResolvedValue({ relativo: "v.mp4" });
  mocks.legenda.mockReset().mockResolvedValue("1\n00:00:00,000 --> 00:00:01,000\nOI\n");
  mocks.tamanho.mockReset().mockResolvedValue(CONTEUDO.length);
});

afterEach(() => {
  vi.unstubAllEnvs();
});

describe("rotas de arquivo da aba Edição", () => {
  it.each(Object.entries(ROTAS))("%s: com a chave desligada responde que não existe, sem olhar sessão nem banco", async (_nome, rota) => {
    vi.stubEnv("EDICAO_ABA_ATIVA", "");

    const resposta = await pedir(rota);

    expect(resposta.status).toBe(404);
    expect(await resposta.json()).toMatchObject({ codigo: "nao-achou" });
    for (const m of [mocks.verComo, mocks.sessao, mocks.cliente, mocks.idPublico, mocks.arquivo, mocks.legenda]) expect(m).not.toHaveBeenCalled();
  });

  it.each(Object.entries(ROTAS))("%s: no \"ver como\" recusa com 403, antes da sessão", async (_nome, rota) => {
    mocks.verComo.mockResolvedValue(true);

    expect((await pedir(rota)).status).toBe(403);
    expect(mocks.sessao).not.toHaveBeenCalled();
    expect(mocks.idPublico).not.toHaveBeenCalled();
  });

  it.each(Object.entries(ROTAS))("%s: sem sessão, ou sem marca, é 401 e nada é procurado", async (_nome, rota) => {
    mocks.sessao.mockResolvedValue(null);
    expect((await pedir(rota)).status).toBe(401);
    mocks.sessao.mockResolvedValue({ user: { id: "u1" } });
    mocks.cliente.mockResolvedValue(null);
    expect((await pedir(rota)).status).toBe(401);

    expect(mocks.idPublico).not.toHaveBeenCalled();
  });

  it.each(Object.entries(ROTAS))("%s: o id que não é da marca (ou não existe) é 404, com o mesmo corpo da chave desligada, e a busca usa a marca da sessão", async (_nome, rota) => {
    vi.stubEnv("EDICAO_ABA_ATIVA", "");
    const desligada = await (await pedir(rota)).text();
    vi.stubEnv("EDICAO_ABA_ATIVA", "1");
    mocks.idPublico.mockResolvedValue(null);

    const resposta = await pedir(rota);

    expect(resposta.status).toBe(404);
    expect(await resposta.text()).toBe(desligada);
    expect(mocks.idPublico).toHaveBeenCalledWith(7, ID);
    expect(mocks.arquivo).not.toHaveBeenCalled();
    expect(mocks.legenda).not.toHaveBeenCalled();
  });

  it.each(Object.entries(ROTAS))("%s: o portão da cobrança vale", async (_nome, rota) => {
    mocks.cobranca.mockResolvedValue(new Response("pague", { status: 402 }));

    expect((await pedir(rota)).status).toBe(402);
    expect(mocks.arquivo).not.toHaveBeenCalled();
    expect(mocks.legenda).not.toHaveBeenCalled();
  });

  it("prévia: entrega o arquivo da prévia, com Range, sem cache", async () => {
    const inteiro = await pedir(previa);
    const pedaco = await pedir(previa, "", { range: "bytes=2-5" });

    expect(inteiro.status).toBe(200);
    expect(inteiro.headers.get("cache-control")).toBe("private, no-store");
    expect(await inteiro.text()).toBe(CONTEUDO);
    expect(pedaco.status).toBe(206);
    expect(await pedaco.text()).toBe("2345");
    expect(mocks.arquivo).toHaveBeenCalledWith(7, 42, "previa");
  });

  it("vídeo final: toca em linha com nome de vídeo, e com ?baixar=1 baixa", async () => {
    const tocar = await pedir(video);
    const baixar = await pedir(video, "?baixar=1");

    expect(tocar.headers.get("content-disposition")).toBe('inline; filename="video-editado.mp4"');
    expect(baixar.headers.get("content-disposition")).toBe('attachment; filename="video-editado.mp4"');
    expect(mocks.arquivo).toHaveBeenCalledWith(7, 42, "editado");
  });

  it.each([["previa", previa], ["video", video]] as const)("%s: sem arquivo guardado, ou com o arquivo fora do disco, é 404", async (_nome, rota) => {
    mocks.arquivo.mockResolvedValue(null);
    expect((await pedir(rota)).status).toBe(404);
    mocks.arquivo.mockResolvedValue({ relativo: "v.mp4" });
    mocks.tamanho.mockResolvedValue(null);
    expect((await pedir(rota)).status).toBe(404);
  });

  it("legenda: baixa o SubRip do vídeo pronto; sem legenda é 404", async () => {
    const resposta = await pedir(legenda);

    expect(resposta.headers.get("content-disposition")).toBe('attachment; filename="legenda.srt"');
    expect(await resposta.text()).toContain("OI");
    mocks.legenda.mockResolvedValue(null);
    expect((await pedir(legenda)).status).toBe(404);
  });
});
