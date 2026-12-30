/**
 * Os endereços que o serviço devolve (prévia, vídeo final, legenda) entram na Entrega em quatro lugares: o `<video src>` da prévia e do vídeo pronto, o link de baixar do aviso "o aparelho não abre o vídeo",
 * e os links de baixar o vídeo e a legenda. Em cada um só passa caminho do próprio site: `javascript:`, endereço de outro site e `//outro.com` caem no estado "sem arquivo" (botão apagado, com o motivo escrito).
 * Cada caso tem o par com o endereço bom, para o teste não passar só porque a tela não desenhou nada.
 */
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import type { Possibilidade, VideoCompleto } from "@/servicos/edicao-aba/contrato";
import { criarServicoDeExemplo } from "@/servicos/edicao-aba/exemplo";
import { textosEdicaoAba } from "@/textos/edicao-aba";

import { Entrega, type MomentoDaEntrega } from "./Entrega";

vi.mock("next/navigation", () => ({
  useRouter: () => ({ replace: vi.fn(), refresh: vi.fn(), push: vi.fn() }),
  usePathname: () => "/edicao/x",
  useSearchParams: () => new URLSearchParams(),
}));

afterEach(() => {
  cleanup();
});

const MARCA = 1;
const DISPONIVEL: Possibilidade = { disponivel: true };
const BOM = "/api/edicao/ex-1-3/arquivo.mp4";
const OUTRO_BOM = "/api/edicao/ex-1-5/legenda.srt";
const DE_FORA = ["javascript:alert(1)", "https://outro.com/x.mp4", "//outro.com/x.mp4", "/\\outro.com/x.mp4"];

/** Os oito vídeos de exemplo: 3 está para ver (a prévia) e 5 está pronto. */
async function exemplo(n: number): Promise<VideoCompleto> {
  const servico = criarServicoDeExemplo({ agora: () => Date.parse("2026-12-14T15:00:00.000Z") });
  const video = await servico.obter(MARCA, `ex-${MARCA}-${n}`);
  if (!video) throw new Error(`o vídeo de exemplo ${n} não existe`);
  return video;
}

function desenhar(video: VideoCompleto, momento: MomentoDaEntrega) {
  return render(<Entrega video={video} momento={momento} aprovando={false} aoAprovar={vi.fn()} aoPedirMudanca={vi.fn()} aoPostar={vi.fn()} aoBaixar={vi.fn()} tituloRef={null} deExemplo />);
}

function nadaDeFora(html: string) {
  expect(html).not.toMatch(/javascript:|outro\.com/);
}

describe("a prévia", () => {
  it("toca o vídeo quando o endereço é do próprio site", async () => {
    const { container } = desenhar({ ...(await exemplo(3)), previaUrl: BOM }, "previa");

    expect(container.querySelector("video")?.getAttribute("src")).toBe(BOM);
  });

  it.each(DE_FORA)("não toca %s: cai no estado sem arquivo", async (ruim) => {
    const { container } = desenhar({ ...(await exemplo(3)), previaUrl: ruim }, "previa");

    expect(container.querySelector("video")).toBeNull();
    expect(screen.getByText(textosEdicaoAba.entrega.player.semArquivo)).toBeTruthy();
    nadaDeFora(container.innerHTML);
  });
});

describe("o vídeo pronto", () => {
  it("toca o vídeo final quando o endereço é do próprio site", async () => {
    const { container } = desenhar({ ...(await exemplo(5)), finalUrl: BOM }, "pronto");

    expect(container.querySelector("video")?.getAttribute("src")).toBe(BOM);
  });

  it.each(DE_FORA)("não toca %s como vídeo final", async (ruim) => {
    const { container } = desenhar({ ...(await exemplo(5)), finalUrl: ruim }, "pronto");

    expect(container.querySelector("video")).toBeNull();
    nadaDeFora(container.innerHTML);
  });

  it("baixar o vídeo e a legenda são links de verdade quando os endereços são do próprio site", async () => {
    const pronto = await exemplo(5);
    desenhar({ ...pronto, finalUrl: BOM, legendaUrl: OUTRO_BOM, acoes: { ...pronto.acoes, baixar: DISPONIVEL, baixarLegenda: DISPONIVEL } }, "pronto");
    const t = textosEdicaoAba.entrega.pronto;

    expect(screen.getByRole("link", { name: t.baixar }).getAttribute("href")).toBe(BOM);
    expect(screen.getByRole("link", { name: t.baixarLegenda }).getAttribute("href")).toBe(OUTRO_BOM);
  });

  it.each(DE_FORA)("não vira link de baixar o que é %s: o botão fica apagado, com o motivo", async (ruim) => {
    const pronto = await exemplo(5);
    const { container } = desenhar({ ...pronto, finalUrl: ruim, legendaUrl: ruim, acoes: { ...pronto.acoes, baixar: DISPONIVEL, baixarLegenda: DISPONIVEL } }, "pronto");
    const t = textosEdicaoAba.entrega.pronto;

    expect(container.querySelector("a[download]")).toBeNull();
    expect((screen.getByRole("button", { name: t.baixar }) as HTMLButtonElement).disabled).toBe(true);
    expect((screen.getByRole("button", { name: t.baixarLegenda }) as HTMLButtonElement).disabled).toBe(true);
    nadaDeFora(container.innerHTML);
  });
});

describe("quando o aparelho não abre o vídeo", () => {
  /** Uma prévia que toca (endereço bom), mas o aparelho não abre: o aviso oferece baixar o vídeo final. */
  async function previaQueQuebra(finalUrl: string | null) {
    const previa = await exemplo(3);
    const r = desenhar({ ...previa, previaUrl: BOM, finalUrl, acoes: { ...previa.acoes, baixar: DISPONIVEL } }, "previa");
    fireEvent.error(r.container.querySelector("video") as HTMLVideoElement);
    return r;
  }

  it("o aviso oferece baixar o vídeo final quando o endereço é do próprio site", async () => {
    await previaQueQuebra(OUTRO_BOM);
    const f = textosEdicaoAba.falha.naoAbre;

    expect(screen.getByText(f.titulo)).toBeTruthy();
    expect(screen.getByRole("link", { name: f.baixar }).getAttribute("href")).toBe(OUTRO_BOM);
  });

  it.each(DE_FORA)("o aviso não oferece baixar o que é %s", async (ruim) => {
    const { container } = await previaQueQuebra(ruim);

    expect(screen.getByText(textosEdicaoAba.falha.naoAbre.titulo)).toBeTruthy();
    expect(container.querySelector("a[download]")).toBeNull();
    nadaDeFora(container.innerHTML);
  });
});
