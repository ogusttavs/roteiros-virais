/**
 * A folha "Novo vídeo": a escolha dos vídeos (limite de cinco, de minutos e de tipo), os quatro jeitos de dizer o que se quer, o botão que só acende quando nada falta (e diz o que falta), e o caminho do
 * envio (criar o pedido, mandar os arquivos, cancelar, falhar). O envio dos arquivos e a leitura da duração do vídeo são trocados por funções de teste: aqui se prova a tela, não o navegador nem a rede.
 */
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { ContextoDoNovoVideo } from "@/servicos/edicao-aba/contrato";
import { indisponivel } from "@/servicos/edicao-aba/contrato";
import { criarServicoDeExemplo } from "@/servicos/edicao-aba/exemplo";
import { textosComuns } from "@/textos/comuns";
import { fraseDaEdicao } from "@/textos/edicao";
import { fraseDeRecusa, frasesDeIndisponivel, textosEdicaoAba } from "@/textos/edicao-aba";
import { duracaoCurta } from "@/textos/edicao-aba-tempo";

const mocks = vi.hoisted(() => ({
  replace: vi.fn(),
  refresh: vi.fn(),
  push: vi.fn(),
  criarAction: vi.fn(),
  cancelarAction: vi.fn(),
  enviarVideos: vi.fn(),
  lerDuracaoDoVideo: vi.fn(),
}));

vi.mock("next/navigation", () => ({
  useRouter: () => ({ replace: mocks.replace, refresh: mocks.refresh, push: mocks.push }),
  usePathname: () => "/edicao",
  useSearchParams: () => new URLSearchParams(),
}));
vi.mock("./acoes", () => ({
  criarAction: (...args: unknown[]) => mocks.criarAction(...args),
  cancelarAction: (...args: unknown[]) => mocks.cancelarAction(...args),
}));
vi.mock("./enviar-videos", () => ({
  enviarVideos: (...args: unknown[]) => mocks.enviarVideos(...args),
  lerDuracaoDoVideo: (...args: unknown[]) => mocks.lerDuracaoDoVideo(...args),
}));

import type { ResultadoDoEnvio } from "./enviar-videos";
import { NovoVideo } from "./NovoVideo";

const t = textosEdicaoAba.novo;
const AGORA = Date.parse("2026-12-14T15:00:00.000Z");
const MEGA = 1_000_000;

async function contextoDeExemplo(): Promise<ContextoDoNovoVideo> {
  return criarServicoDeExemplo({ agora: () => AGORA }).contexto(1);
}

async function abrir(contexto?: ContextoDoNovoVideo, deExemplo = true) {
  const props = {
    aoFechar: vi.fn(),
    fecharENavegar: vi.fn(),
    aoMudarOcupado: vi.fn(),
  };
  const dados = contexto ?? (await contextoDeExemplo());
  render(<NovoVideo aberto aoFechar={props.aoFechar} fecharENavegar={props.fecharENavegar} aoMudarOcupado={props.aoMudarOcupado} contexto={dados} agora={new Date(AGORA).toISOString()} deExemplo={deExemplo} />);
  return { props, contexto: dados };
}

/** Um arquivo de vídeo de mentira com o tamanho dito (em megabytes). */
function arquivo(nome: string, megas = 12, tipo = "video/mp4"): File {
  const f = new File([new Uint8Array(1)], nome, { type: tipo });
  Object.defineProperty(f, "size", { value: megas * MEGA });
  return f;
}

/** A pessoa escolhe os arquivos na janela do aparelho. */
async function escolherVideos(...arquivos: File[]) {
  const entrada = document.querySelector<HTMLInputElement>("[data-entrada-de-videos]");
  if (!entrada) throw new Error("a entrada de vídeos não está na tela");
  await act(async () => {
    fireEvent.change(entrada, { target: { files: arquivos } });
  });
}

async function tocar(elemento: HTMLElement) {
  await act(async () => {
    fireEvent.click(elemento);
  });
}

function botaoEnviar(): HTMLButtonElement {
  return screen.getByRole("button", { name: t.enviar }) as HTMLButtonElement;
}

function jeito(nome: string) {
  return screen.getByRole("radio", { name: new RegExp(nome) }) as HTMLInputElement;
}

beforeEach(() => {
  for (const m of Object.values(mocks)) m.mockReset();
  mocks.lerDuracaoDoVideo.mockResolvedValue(40);
});

afterEach(() => {
  cleanup();
});

describe("o começo", () => {
  it("começa com Deixar com a gente marcado, o roteiro de hoje ligado e o botão apagado dizendo o que falta", async () => {
    const { contexto } = await abrir();
    expect(screen.getByRole("dialog", { name: t.titulo })).toBeTruthy();
    expect(screen.getByText(t.avisoDoExemplo)).toBeTruthy();
    expect(jeito(t.jeitos.nada.nome).checked).toBe(true);
    expect(jeito(t.jeitos.escrever.nome).checked).toBe(false);
    expect(screen.getByRole("switch", { name: t.roteiro.titulo }).getAttribute("aria-checked")).toBe("true");
    expect(botaoEnviar().disabled).toBe(true);
    expect(screen.getByText(t.motivo.semVideos)).toBeTruthy();
    expect(screen.getByText(t.conta(contexto.uso.usadas, contexto.uso.limite))).toBeTruthy();
    expect(screen.getByText(t.videos.regras)).toBeTruthy();
  });

  it("sem roteiro de hoje, a chave do roteiro não aparece", async () => {
    const contexto = { ...(await contextoDeExemplo()), roteiros: [] };
    await abrir(contexto);
    expect(screen.queryByRole("switch", { name: t.roteiro.titulo })).toBeNull();
  });

  it("quando o mês acabou, o botão fica apagado e o motivo vem escrito, mesmo com o vídeo escolhido", async () => {
    const contexto = { ...(await contextoDeExemplo()), podeEnviar: indisponivel("limite-do-mes") };
    await abrir(contexto);
    await escolherVideos(arquivo("consultorio.mp4"));
    await screen.findByText(t.videos.detalhe(duracaoCurta(40), "12"));
    expect(botaoEnviar().disabled).toBe(true);
    expect(screen.getByText(frasesDeIndisponivel["limite-do-mes"])).toBeTruthy();
  });
});

describe("escolher os vídeos", () => {
  it("enquanto o aparelho lê o vídeo, o botão espera; depois mostra a duração e o tamanho e acende", async () => {
    let lida: (duracao: number | null) => void = () => {};
    mocks.lerDuracaoDoVideo.mockReturnValue(new Promise<number | null>((resolver) => (lida = resolver)));
    await abrir();
    await escolherVideos(arquivo("consultorio.mp4"));
    expect(screen.getByText(t.videos.nomeDoVideo(1))).toBeTruthy();
    expect(screen.getByText(t.videos.lendo)).toBeTruthy();
    expect(botaoEnviar().disabled).toBe(true);
    expect(screen.getByText(t.motivo.aindaLendo)).toBeTruthy();

    await act(async () => {
      lida(40);
    });
    expect(screen.getByText(t.videos.detalhe(duracaoCurta(40), "12"))).toBeTruthy();
    expect(botaoEnviar().disabled).toBe(false);
  });

  it("o que não é vídeo é recusado com a frase da edição de hoje, e nada entra na lista", async () => {
    await abrir();
    await escolherVideos(arquivo("foto.png", 1, "image/png"));
    expect(screen.getByRole("alert").textContent).toBe(fraseDaEdicao("arquivo-tipo"));
    expect(screen.queryByText(t.videos.nomeDoVideo(1))).toBeNull();
    expect(mocks.lerDuracaoDoVideo).not.toHaveBeenCalled();
  });

  it("o sexto vídeo não entra, a tela diz o limite e o botão de adicionar mais some", async () => {
    // Cinco vídeos de 20 segundos cabem nos minutos; assim a única recusa da tela é a do número de vídeos.
    mocks.lerDuracaoDoVideo.mockResolvedValue(20);
    await abrir();
    await escolherVideos(...["a", "b", "c", "d", "e", "f"].map((n) => arquivo(`${n}.mp4`)));
    expect(screen.getByText(t.videos.nomeDoVideo(5))).toBeTruthy();
    expect(screen.queryByText(t.videos.nomeDoVideo(6))).toBeNull();
    expect(screen.getByRole("alert").textContent).toBe(fraseDeRecusa("videos-demais"));
    expect(screen.queryByRole("button", { name: t.videos.adicionar })).toBeNull();
  });

  it("vídeos que juntos passam do limite de minutos: a frase aparece, e o botão não acende", async () => {
    mocks.lerDuracaoDoVideo.mockResolvedValueOnce(100).mockResolvedValueOnce(100);
    await abrir();
    await escolherVideos(arquivo("a.mp4"), arquivo("b.mp4"));
    expect(screen.getAllByText(fraseDeRecusa("minutos-demais"))).toHaveLength(2);
    expect(botaoEnviar().disabled).toBe(true);
  });

  it("tirar um vídeo da lista o tira da conta e a escolha volta ao começo", async () => {
    await abrir();
    await escolherVideos(arquivo("a.mp4"));
    await screen.findByText(t.videos.detalhe(duracaoCurta(40), "12"));
    await tocar(screen.getByRole("button", { name: t.videos.tirar(1) }));
    expect(screen.queryByText(t.videos.nomeDoVideo(1))).toBeNull();
    expect(screen.getByRole("button", { name: new RegExp(t.videos.escolher) })).toBeTruthy();
    expect(botaoEnviar().disabled).toBe(true);
  });
});

describe("os jeitos de pedir", () => {
  async function comUmVideo(deExemplo = true) {
    const aberta = await abrir(undefined, deExemplo);
    await escolherVideos(arquivo("consultorio.mp4"));
    await screen.findByText(t.videos.detalhe(duracaoCurta(40), "12"));
    return aberta;
  }

  it("Deixar com a gente: com o vídeo escolhido, o botão acende na hora", async () => {
    await comUmVideo();
    expect(botaoEnviar().disabled).toBe(false);
  });

  it("Escrever: o botão só acende com o texto, e o contador anda", async () => {
    await comUmVideo();
    await tocar(jeito(t.jeitos.escrever.nome));
    expect(botaoEnviar().disabled).toBe(true);
    expect(screen.getByText(t.motivo.semTexto)).toBeTruthy();
    fireEvent.change(screen.getByLabelText(t.escrever.rotulo), { target: { value: "Deixar a abertura mais curta" } });
    expect(botaoEnviar().disabled).toBe(false);
    expect(screen.getByText(/^28 de /)).toBeTruthy();
  });

  it("Falar: o botão pede o que a pessoa disse, e trocar de jeito não apaga o que ela escreveu", async () => {
    await comUmVideo(false);
    await tocar(jeito(t.jeitos.escrever.nome));
    fireEvent.change(screen.getByLabelText(t.escrever.rotulo), { target: { value: "Cortar mais rápido" } });
    await tocar(jeito(t.jeitos.falar.nome));
    expect(botaoEnviar().disabled).toBe(true);
    expect(screen.getByText(t.motivo.semAudio)).toBeTruthy();
    await tocar(jeito(t.jeitos.escrever.nome));
    expect((screen.getByLabelText(t.escrever.rotulo) as HTMLTextAreaElement).value).toBe("Cortar mais rápido");
    expect(botaoEnviar().disabled).toBe(false);
  });

  it("no modo exemplo não há como falar: nem o jeito Falar, nem o botão de falar no Escrever (o áudio iria para a transcrição de verdade)", async () => {
    await comUmVideo();
    expect(screen.queryByRole("radio", { name: new RegExp(t.jeitos.falar.nome) })).toBeNull();
    await tocar(jeito(t.jeitos.escrever.nome));
    expect(screen.queryByRole("button", { name: textosComuns.campoComFala.falar })).toBeNull();
    fireEvent.change(screen.getByLabelText(t.escrever.rotulo), { target: { value: "Deixar a abertura mais curta" } });
    expect(botaoEnviar().disabled).toBe(false);
    expect(screen.getByText(/^28 de /)).toBeTruthy();
  });

  it("fora do exemplo, o Escrever também pode ser falado", async () => {
    await comUmVideo(false);
    await tocar(jeito(t.jeitos.escrever.nome));
    expect(screen.getByRole("button", { name: textosComuns.campoComFala.falar })).toBeTruthy();
  });

  it("Referência por link: o botão pede o link, e com ele o pedido leva o endereço", async () => {
    mocks.criarAction.mockResolvedValue({ ok: false, erro: "parou aqui" });
    const { contexto } = await comUmVideo();
    await tocar(jeito(t.jeitos.referencia.nome));
    expect(botaoEnviar().disabled).toBe(true);
    expect(screen.getByText(t.motivo.semLink)).toBeTruthy();
    fireEvent.change(screen.getByLabelText(t.referencia.campoDoLink), { target: { value: "  https://www.instagram.com/reel/abc123/  " } });
    expect(botaoEnviar().disabled).toBe(false);
    await tocar(botaoEnviar());
    expect(mocks.criarAction).toHaveBeenCalledWith({
      videos: [{ nome: "consultorio.mp4", duracaoS: 40, bytes: 12 * MEGA }],
      roteiroId: contexto.roteiros[0].id,
      pedido: { jeito: "referencia", origem: { tipo: "link", url: "https://www.instagram.com/reel/abc123/" } },
    });
  });

  it("Referência do setor: a lista mostra os vídeos do setor e o botão pede que se escolha um", async () => {
    mocks.criarAction.mockResolvedValue({ ok: false, erro: "parou aqui" });
    const { contexto } = await comUmVideo();
    await tocar(jeito(t.jeitos.referencia.nome));
    await tocar(screen.getByRole("button", { name: t.referencia.setor }));
    expect(botaoEnviar().disabled).toBe(true);
    expect(screen.getByText(t.motivo.semReferenciaDoSetor)).toBeTruthy();
    const segunda = contexto.referenciasDoSetor[1];
    await tocar(screen.getByRole("radio", { name: new RegExp(segunda.titulo) }));
    expect(botaoEnviar().disabled).toBe(false);
    await tocar(botaoEnviar());
    expect(mocks.criarAction).toHaveBeenCalledWith(expect.objectContaining({ pedido: { jeito: "referencia", origem: { tipo: "setor", referenciaId: segunda.id } } }));
  });

  it("desligar o roteiro de hoje tira o roteiro do pedido", async () => {
    mocks.criarAction.mockResolvedValue({ ok: false, erro: "parou aqui" });
    await comUmVideo();
    await tocar(screen.getByRole("switch", { name: t.roteiro.titulo }));
    expect(screen.getByRole("switch", { name: t.roteiro.titulo }).getAttribute("aria-checked")).toBe("false");
    await tocar(botaoEnviar());
    expect(mocks.criarAction).toHaveBeenCalledWith(expect.objectContaining({ roteiroId: null, pedido: { jeito: "nada" } }));
  });
});

describe("enviar", () => {
  async function prontoParaEnviar() {
    const aberta = await abrir();
    await escolherVideos(arquivo("consultorio.mp4"));
    await screen.findByText(t.videos.detalhe(duracaoCurta(40), "12"));
    return aberta;
  }

  it("cria o pedido, mostra o envio de cada vídeo e, quando termina, fecha a folha e vai para a tela do vídeo", async () => {
    mocks.criarAction.mockResolvedValue({ ok: true, dado: { videoId: "ex-1-9" } });
    let terminar: (resultado: ResultadoDoEnvio) => void = () => {};
    mocks.enviarVideos.mockImplementation(({ aoProgredir }: { aoProgredir: (indice: number, porcento: number) => void }) => {
      aoProgredir(0, 50);
      return new Promise<ResultadoDoEnvio>((resolver) => (terminar = resolver));
    });
    const { props } = await prontoParaEnviar();
    await tocar(botaoEnviar());

    expect(mocks.criarAction).toHaveBeenCalledTimes(1);
    expect(props.aoMudarOcupado).toHaveBeenCalledWith(true);
    expect(await screen.findByRole("dialog", { name: t.envio.titulo })).toBeTruthy();
    expect(screen.getByRole("progressbar", { name: t.envio.progresso(1) }).getAttribute("aria-valuenow")).toBe("50");
    expect(screen.getByText(t.envio.enviando(50))).toBeTruthy();
    expect(screen.getByText(t.envio.naoFechar)).toBeTruthy();
    expect(screen.getByRole("button", { name: t.envio.cancelar })).toBeTruthy();
    expect(screen.queryByRole("button", { name: t.enviar })).toBeNull();
    expect(props.fecharENavegar).not.toHaveBeenCalled();

    await act(async () => {
      terminar({ ok: true });
    });
    expect(props.fecharENavegar).toHaveBeenCalledTimes(1);
    props.fecharENavegar.mock.calls[0][0]();
    expect(mocks.replace).toHaveBeenCalledWith("/edicao/ex-1-9");
    expect(props.aoMudarOcupado).toHaveBeenLastCalledWith(false);
  });

  it("se o servidor recusa o pedido, a frase aparece no lugar, o que a pessoa escolheu continua e nada é enviado", async () => {
    mocks.criarAction.mockResolvedValue({ ok: false, erro: fraseDaEdicao("limite-do-mes") });
    const { props } = await prontoParaEnviar();
    await tocar(botaoEnviar());
    expect(screen.getByRole("alert").textContent).toBe(fraseDaEdicao("limite-do-mes"));
    expect(mocks.enviarVideos).not.toHaveBeenCalled();
    expect(screen.getByText(t.videos.nomeDoVideo(1))).toBeTruthy();
    expect(botaoEnviar().disabled).toBe(false);
    expect(props.aoMudarOcupado).toHaveBeenLastCalledWith(false);
    expect(props.fecharENavegar).not.toHaveBeenCalled();
  });

  it("se o envio dos arquivos falha, o pedido criado é desfeito e a pessoa volta ao que tinha preenchido", async () => {
    mocks.criarAction.mockResolvedValue({ ok: true, dado: { videoId: "ex-1-9" } });
    mocks.cancelarAction.mockResolvedValue({ ok: true, dado: null });
    mocks.enviarVideos.mockResolvedValue({ ok: false, motivo: "rede" });
    const { props } = await prontoParaEnviar();
    await tocar(botaoEnviar());
    await waitFor(() => expect(mocks.cancelarAction).toHaveBeenCalledWith("ex-1-9"));
    expect(await screen.findByText(t.envio.falhou)).toBeTruthy();
    expect(screen.getByText(t.videos.nomeDoVideo(1))).toBeTruthy();
    expect(botaoEnviar().disabled).toBe(false);
    expect(props.aoMudarOcupado).toHaveBeenLastCalledWith(false);
    expect(props.fecharENavegar).not.toHaveBeenCalled();
  });

  it("se o envio falha e o servidor não deixa desfazer o pedido, a tela diz que ele continua em Seus vídeos, e não que o envio só falhou", async () => {
    mocks.criarAction.mockResolvedValue({ ok: true, dado: { videoId: "ex-1-9" } });
    mocks.cancelarAction.mockResolvedValue({ ok: false, erro: frasesDeIndisponivel["nesta-etapa"] });
    mocks.enviarVideos.mockResolvedValue({ ok: false, motivo: "rede" });
    const { props } = await prontoParaEnviar();
    await tocar(botaoEnviar());
    expect(await screen.findByText(t.envio.falhouSemDesfazer)).toBeTruthy();
    expect(screen.queryByText(t.envio.falhou)).toBeNull();
    expect(screen.getByText(t.videos.nomeDoVideo(1))).toBeTruthy();
    expect(props.aoMudarOcupado).toHaveBeenLastCalledWith(false);
    expect(props.fecharENavegar).not.toHaveBeenCalled();
  });

  it("sem internet, desfazer o pedido estoura, e a folha não fica presa no envio", async () => {
    mocks.criarAction.mockResolvedValue({ ok: true, dado: { videoId: "ex-1-9" } });
    mocks.cancelarAction.mockRejectedValue(new TypeError("Failed to fetch"));
    mocks.enviarVideos.mockResolvedValue({ ok: false, motivo: "rede" });
    const { props } = await prontoParaEnviar();
    await tocar(botaoEnviar());
    expect(await screen.findByText(t.envio.falhouSemDesfazer)).toBeTruthy();
    expect(screen.queryByRole("button", { name: t.envio.cancelar })).toBeNull();
    expect(botaoEnviar()).toBeTruthy();
    expect(props.aoMudarOcupado).toHaveBeenLastCalledWith(false);
  });

  it("Cancelar o envio quando o servidor não deixa: não diz que foi cancelado", async () => {
    mocks.criarAction.mockResolvedValue({ ok: true, dado: { videoId: "ex-1-9" } });
    mocks.cancelarAction.mockResolvedValue({ ok: false, erro: frasesDeIndisponivel["nesta-etapa"] });
    mocks.enviarVideos.mockImplementation(
      ({ sinal }: { sinal: AbortSignal }) =>
        new Promise<ResultadoDoEnvio>((resolver) => {
          sinal.addEventListener("abort", () => resolver({ ok: false, motivo: "cancelado" }));
        }),
    );
    await prontoParaEnviar();
    await tocar(botaoEnviar());
    await tocar(await screen.findByRole("button", { name: t.envio.cancelar }));
    expect(await screen.findByText(t.envio.canceladoSemDesfazer)).toBeTruthy();
    expect(screen.queryByText(t.envio.cancelado)).toBeNull();
  });

  it("Cancelar o envio para na hora, desfaz o pedido e diz que o envio foi cancelado", async () => {
    mocks.criarAction.mockResolvedValue({ ok: true, dado: { videoId: "ex-1-9" } });
    mocks.cancelarAction.mockResolvedValue({ ok: true, dado: null });
    mocks.enviarVideos.mockImplementation(
      ({ sinal }: { sinal: AbortSignal }) =>
        new Promise<ResultadoDoEnvio>((resolver) => {
          sinal.addEventListener("abort", () => resolver({ ok: false, motivo: "cancelado" }));
        }),
    );
    await prontoParaEnviar();
    await tocar(botaoEnviar());
    await tocar(await screen.findByRole("button", { name: t.envio.cancelar }));
    await waitFor(() => expect(mocks.cancelarAction).toHaveBeenCalledWith("ex-1-9"));
    expect(await screen.findByText(t.envio.cancelado)).toBeTruthy();
    expect(botaoEnviar().disabled).toBe(false);
  });
});
