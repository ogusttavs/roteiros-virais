/**
 * A Biblioteca ("Seus vídeos"), com os oito vídeos do serviço de exemplo: o que ela mostra quando está cheia, vazia ou sem nada no filtro, o aviso de "espera você", os filtros com a conta de cada um
 * e a lista que se atualiza sozinha enquanto um vídeo anda. As ações do servidor são trocadas por funções de teste.
 */
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { ContextoDoNovoVideo, EstadoDoVideo, VideoNaLista } from "@/servicos/edicao-aba/contrato";
import { criarServicoDeExemplo } from "@/servicos/edicao-aba/exemplo";
import { textosEdicaoAba } from "@/textos/edicao-aba";

const mocks = vi.hoisted(() => ({
  replace: vi.fn(),
  refresh: vi.fn(),
  push: vi.fn(),
  listarAction: vi.fn(),
  criarAction: vi.fn(),
  cancelarAction: vi.fn(),
}));

vi.mock("next/navigation", () => ({
  useRouter: () => ({ replace: mocks.replace, refresh: mocks.refresh, push: mocks.push }),
  usePathname: () => "/edicao",
  useSearchParams: () => new URLSearchParams(),
}));
vi.mock("./acoes", () => ({
  listarAction: (...args: unknown[]) => mocks.listarAction(...args),
  criarAction: (...args: unknown[]) => mocks.criarAction(...args),
  cancelarAction: (...args: unknown[]) => mocks.cancelarAction(...args),
}));

import { BibliotecaTela } from "./BibliotecaTela";

const t = textosEdicaoAba.biblioteca;
const AGORA = Date.parse("2026-12-14T15:00:00.000Z");
const MARCA = 1;

async function dadosDeExemplo(): Promise<{ videos: VideoNaLista[]; contexto: ContextoDoNovoVideo }> {
  const servico = criarServicoDeExemplo({ agora: () => AGORA });
  const [videos, contexto] = await Promise.all([servico.listar(MARCA), servico.contexto(MARCA)]);
  return { videos, contexto };
}

function abrir(opcoes: { videos: VideoNaLista[]; contexto: ContextoDoNovoVideo; abrirNovo?: boolean; deExemplo?: boolean }) {
  return render(
    <BibliotecaTela inicial={{ videos: opcoes.videos, agora: new Date(AGORA).toISOString() }} contexto={opcoes.contexto} abrirNovo={opcoes.abrirNovo ?? false} deExemplo={opcoes.deExemplo ?? true} />,
  );
}

/** Quantos vídeos da lista estão em algum destes estados. Conta feita aqui, de propósito sem usar a conta da tela. */
function quantos(videos: VideoNaLista[], estados: EstadoDoVideo[]): number {
  return videos.filter((v) => estados.includes(v.estado)).length;
}

function cartoes() {
  return within(screen.getByRole("list", { name: t.titulo })).getAllByRole("link");
}

function filtro(nome: string) {
  return within(screen.getByRole("group", { name: t.grupoDosFiltros })).getByRole("button", { name: nome });
}

beforeEach(() => {
  Object.defineProperty(document, "hidden", { configurable: true, get: () => false });
  for (const m of Object.values(mocks)) m.mockReset();
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe("a Biblioteca cheia", () => {
  it("mostra o título, o botão Novo vídeo, o aviso de que os vídeos são de exemplo e um cartão por vídeo", async () => {
    const { videos, contexto } = await dadosDeExemplo();
    abrir({ videos, contexto });
    expect(screen.getByRole("heading", { level: 1, name: t.titulo })).toBeTruthy();
    expect(screen.getByRole("button", { name: t.novoVideo })).toBeTruthy();
    expect(screen.getByText(textosEdicaoAba.avisoDeExemplo.titulo)).toBeTruthy();
    expect(cartoes()).toHaveLength(videos.length);
    for (const video of videos) {
      const cartao = cartoes().find((c) => c.getAttribute("href") === `/edicao/${video.id}`);
      expect(cartao, `o cartão do vídeo ${video.id}`).toBeTruthy();
      expect(cartao!.getAttribute("aria-label")).toContain(video.titulo);
    }
  });

  it("o nome de cada cartão é uma frase só, com o título e a palavra do estado", async () => {
    const { videos, contexto } = await dadosDeExemplo();
    abrir({ videos, contexto });
    const pronto = videos.find((v) => v.estado === "pronto")!;
    const cartao = cartoes().find((c) => c.getAttribute("href") === `/edicao/${pronto.id}`)!;
    expect(cartao.getAttribute("aria-label")?.startsWith(`${pronto.titulo}. ${textosEdicaoAba.estados.pronto}.`)).toBe(true);
  });

  it("os filtros mostram a conta de cada um, e o aviso de exemplo some quando os vídeos são de verdade", async () => {
    const { videos, contexto } = await dadosDeExemplo();
    const { unmount } = abrir({ videos, contexto });
    expect(filtro(`${textosEdicaoAba.filtros.todos} ${videos.length}`).getAttribute("aria-pressed")).toBe("true");
    expect(filtro(`${textosEdicaoAba.filtros.editando} ${quantos(videos, ["enviando", "editando"])}`)).toBeTruthy();
    expect(filtro(`${textosEdicaoAba.filtros.para_ver} ${quantos(videos, ["para_ver"])}`)).toBeTruthy();
    expect(filtro(`${textosEdicaoAba.filtros.pronto} ${quantos(videos, ["pronto"])}`)).toBeTruthy();
    expect(filtro(`${textosEdicaoAba.filtros.postado} ${quantos(videos, ["postado"])}`)).toBeTruthy();
    expect(filtro(`${textosEdicaoAba.filtros.falhou} ${quantos(videos, ["falhou"])}`)).toBeTruthy();
    unmount();

    abrir({ videos, contexto, deExemplo: false });
    expect(screen.queryByText(textosEdicaoAba.avisoDeExemplo.titulo)).toBeNull();
  });

  it("tocar num filtro mostra só os vídeos dele, e o filtro marcado diz que está marcado", async () => {
    const { videos, contexto } = await dadosDeExemplo();
    abrir({ videos, contexto });
    const prontos = quantos(videos, ["pronto"]);
    fireEvent.click(filtro(`${textosEdicaoAba.filtros.pronto} ${prontos}`));
    expect(filtro(`${textosEdicaoAba.filtros.pronto} ${prontos}`).getAttribute("aria-pressed")).toBe("true");
    expect(filtro(`${textosEdicaoAba.filtros.todos} ${videos.length}`).getAttribute("aria-pressed")).toBe("false");
    expect(cartoes()).toHaveLength(prontos);
    for (const cartao of cartoes()) expect(cartao.getAttribute("aria-label")).toContain(`. ${textosEdicaoAba.estados.pronto}.`);
  });
});

describe("o aviso de que um vídeo espera você", () => {
  it("com um vídeo para ver, o aviso é um link direto para ele", async () => {
    const { videos, contexto } = await dadosDeExemplo();
    const paraVer = videos.filter((v) => v.estado === "para_ver");
    expect(paraVer).toHaveLength(1);
    abrir({ videos, contexto });
    const aviso = screen.getByRole("link", { name: new RegExp(t.esperaVoce(1)) });
    expect(aviso.getAttribute("href")).toBe(`/edicao/${paraVer[0].id}`);
    expect(aviso.textContent).toContain(paraVer[0].titulo);
  });

  it("com mais de um, o aviso vira um botão que mostra só os vídeos para ver, e some quando eles já estão na tela", async () => {
    const { videos, contexto } = await dadosDeExemplo();
    const pronto = videos.find((v) => v.estado === "pronto")!;
    const doisParaVer = videos.map((v) => (v.id === pronto.id ? { ...v, estado: "para_ver" as const } : v));
    abrir({ videos: doisParaVer, contexto });
    fireEvent.click(screen.getByRole("button", { name: new RegExp(t.esperaVoce(2)) }));
    expect(cartoes()).toHaveLength(2);
    expect(screen.queryByRole("button", { name: new RegExp(t.esperaVoce(2)) })).toBeNull();
    expect(filtro(`${textosEdicaoAba.filtros.para_ver} 2`).getAttribute("aria-pressed")).toBe("true");
  });

  it("sem nenhum vídeo para ver, o aviso não aparece", async () => {
    const { videos, contexto } = await dadosDeExemplo();
    abrir({ videos: videos.filter((v) => v.estado !== "para_ver"), contexto });
    expect(screen.queryByRole("link", { name: new RegExp(t.esperaVoce(1)) })).toBeNull();
  });
});

describe("a Biblioteca sem vídeo nenhum", () => {
  it("diz que ainda não há vídeo, convida a mandar o primeiro e oferece o roteiro de hoje; sem filtros", async () => {
    const { contexto } = await dadosDeExemplo();
    abrir({ videos: [], contexto });
    expect(screen.getByRole("heading", { name: t.vazia.titulo })).toBeTruthy();
    expect(screen.getByText(t.vazia.texto)).toBeTruthy();
    expect(screen.getByRole("link", { name: t.vazia.roteiro }).getAttribute("href")).toBe("/hoje");
    expect(screen.queryByRole("group", { name: t.grupoDosFiltros })).toBeNull();
  });

  it("Mandar o primeiro vídeo abre a folha do Novo vídeo", async () => {
    const { contexto } = await dadosDeExemplo();
    abrir({ videos: [], contexto });
    expect(screen.queryByRole("dialog", { name: textosEdicaoAba.novo.titulo })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: t.vazia.primeiro }));
    expect(await screen.findByRole("dialog", { name: textosEdicaoAba.novo.titulo })).toBeTruthy();
  });

  it("o botão Novo vídeo do topo abre a mesma folha", async () => {
    const { videos, contexto } = await dadosDeExemplo();
    abrir({ videos, contexto });
    fireEvent.click(screen.getByRole("button", { name: t.novoVideo }));
    expect(await screen.findByRole("dialog", { name: textosEdicaoAba.novo.titulo })).toBeTruthy();
  });

  it("aberta pelo endereço do Novo vídeo, a folha já começa aberta", async () => {
    const { videos, contexto } = await dadosDeExemplo();
    abrir({ videos, contexto, abrirNovo: true });
    expect(await screen.findByRole("dialog", { name: textosEdicaoAba.novo.titulo })).toBeTruthy();
  });
});

describe("um filtro sem nenhum vídeo", () => {
  it("diz que não há vídeo ali e oferece voltar para todos", async () => {
    const { videos, contexto } = await dadosDeExemplo();
    const soEnviando = videos.filter((v) => v.estado === "enviando");
    abrir({ videos: soEnviando, contexto });
    fireEvent.click(filtro(`${textosEdicaoAba.filtros.pronto} 0`));
    expect(screen.getByRole("heading", { name: t.semNesteFiltro.titulo })).toBeTruthy();
    expect(screen.queryByRole("list", { name: t.titulo })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: t.semNesteFiltro.verTodos }));
    expect(cartoes()).toHaveLength(soEnviando.length);
    expect(filtro(`${textosEdicaoAba.filtros.todos} ${soEnviando.length}`).getAttribute("aria-pressed")).toBe("true");
  });
});

describe("a lista que se atualiza sozinha", () => {
  it("enquanto um vídeo anda, pergunta ao servidor a cada 5 segundos e passa a mostrar o que ele respondeu", async () => {
    vi.useFakeTimers();
    const { videos, contexto } = await dadosDeExemplo();
    const enviando = videos.find((v) => v.estado === "enviando")!;
    const depois = videos.map((v) => (v.id === enviando.id ? { ...v, estado: "para_ver" as const, etapa: null, progresso: null } : v));
    mocks.listarAction.mockResolvedValue({ ok: true, dado: { videos: depois, agora: new Date(AGORA + 5000).toISOString() } });
    abrir({ videos, contexto });
    const antes = quantos(videos, ["para_ver"]);
    expect(filtro(`${textosEdicaoAba.filtros.para_ver} ${antes}`)).toBeTruthy();

    await act(async () => {
      await vi.advanceTimersByTimeAsync(5000);
    });
    expect(mocks.listarAction).toHaveBeenCalledTimes(1);
    expect(filtro(`${textosEdicaoAba.filtros.para_ver} ${antes + 1}`)).toBeTruthy();
  });

  it("se o servidor recusa, a lista fica como estava e a tela não insiste", async () => {
    vi.useFakeTimers();
    const { videos, contexto } = await dadosDeExemplo();
    mocks.listarAction.mockResolvedValue({ ok: false, erro: "Não deu para listar." });
    abrir({ videos, contexto });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(20000);
    });
    expect(mocks.listarAction).toHaveBeenCalledTimes(1);
    expect(cartoes()).toHaveLength(videos.length);
  });

  it("sem nenhum vídeo andando, não pergunta nada", async () => {
    vi.useFakeTimers();
    const { videos, contexto } = await dadosDeExemplo();
    abrir({ videos: videos.filter((v) => v.estado !== "enviando" && v.estado !== "editando"), contexto });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(20000);
    });
    expect(mocks.listarAction).not.toHaveBeenCalled();
  });
});
