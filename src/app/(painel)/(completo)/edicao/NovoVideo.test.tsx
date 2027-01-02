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
import { ConexaoContext } from "@/ui/ConexaoContext";

const mocks = vi.hoisted(() => ({
  replace: vi.fn(),
  refresh: vi.fn(),
  push: vi.fn(),
  criarAction: vi.fn(),
  cancelarAction: vi.fn(),
  lerVideoAction: vi.fn(),
  enviarVideos: vi.fn(),
  enviarDeExemplo: vi.fn(),
  lerDuracaoDoVideo: vi.fn(),
  getSession: vi.fn(),
  avisarFalhaDeRede: vi.fn(),
}));

vi.mock("next/navigation", async (original) => ({
  ...(await original<typeof import("next/navigation")>()),
  useRouter: () => ({ replace: mocks.replace, refresh: mocks.refresh, push: mocks.push }),
  usePathname: () => "/edicao",
  useSearchParams: () => new URLSearchParams(),
}));
vi.mock("./acoes", () => ({
  criarAction: (...args: unknown[]) => mocks.criarAction(...args),
  cancelarAction: (...args: unknown[]) => mocks.cancelarAction(...args),
  lerVideoAction: (...args: unknown[]) => mocks.lerVideoAction(...args),
}));
vi.mock("./enviar-videos", () => ({
  enviarVideos: (...args: unknown[]) => mocks.enviarVideos(...args),
  lerDuracaoDoVideo: (...args: unknown[]) => mocks.lerDuracaoDoVideo(...args),
}));
vi.mock("@/lib/auth-client", () => ({
  authClient: { getSession: (...args: unknown[]) => mocks.getSession(...args) },
}));
vi.mock("./enviar-videos-de-exemplo", () => ({
  enviarVideosDeExemplo: (...args: unknown[]) => mocks.enviarDeExemplo(...args),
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
    aoAnteriorChegar: vi.fn(),
  };
  const dados = contexto ?? (await contextoDeExemplo());
  // O aviso de "sem conexão" do app é observado: a tela só o dá quando o servidor não respondeu.
  const rede = { semConexao: false, avisarFalhaDeRede: mocks.avisarFalhaDeRede, avisarRedeOk: () => undefined };
  render(
    <ConexaoContext.Provider value={rede}>
      <NovoVideo
        aberto
        aoFechar={props.aoFechar}
        fecharENavegar={props.fecharENavegar}
        aoMudarOcupado={props.aoMudarOcupado}
        aoAnteriorChegar={props.aoAnteriorChegar}
        contexto={dados}
        agora={new Date(AGORA).toISOString()}
        deExemplo={deExemplo}
      />
    </ConexaoContext.Provider>,
  );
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

/** Passa o tempo do relógio do teste. */
async function passar(ms: number) {
  await act(async () => {
    await vi.advanceTimersByTimeAsync(ms);
  });
}

const alerta = () => screen.queryByRole("alert")?.textContent ?? null;

/** Passa do prazo de toda a conferência depois da queda. */
const PRAZO_PASSADO = 31_000;

beforeEach(() => {
  for (const m of Object.values(mocks)) m.mockReset();
  mocks.lerDuracaoDoVideo.mockResolvedValue(40);
  mocks.getSession.mockResolvedValue({ data: { user: { id: "u" } }, error: null });
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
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
      videos: [{ nome: "consultorio.mp4", duracaoS: 40, bytes: 12 * MEGA, tipo: "video/mp4" }],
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

/** Um envio que só termina quando o teste mandar (ou quando a pessoa cancelar). */
function envioPendurado(enviar = mocks.enviarDeExemplo) {
  const controle: { terminar: (resultado: ResultadoDoEnvio) => void; sinal?: AbortSignal } = { terminar: () => {} };
  enviar.mockImplementation(({ aoProgredir, sinal }: { aoProgredir: (indice: number, porcento: number) => void; sinal: AbortSignal }) => {
    controle.sinal = sinal;
    aoProgredir(0, 50);
    return new Promise<ResultadoDoEnvio>((resolver) => {
      controle.terminar = resolver;
      sinal.addEventListener("abort", () => resolver({ ok: false, motivo: "cancelado" }));
    });
  });
  return controle;
}

const semRede = () => new TypeError("Failed to fetch");
const criado = (videoId = "ex-1-9") => ({ ok: true as const, dado: { videoId } });
const videoNo = (estado: string, falha: string | null = null) => ({ ok: true as const, dado: { video: { estado, falha }, agora: new Date(AGORA).toISOString() } });

async function prontoParaEnviar(contexto?: ContextoDoNovoVideo, deExemplo = true, nome = "consultorio.mp4") {
  const aberta = await abrir(contexto, deExemplo);
  await escolherVideos(arquivo(nome));
  await screen.findByText(t.videos.detalhe(duracaoCurta(40), "12"));
  return aberta;
}

describe("enviar", () => {
  it("cria o pedido, mostra o envio e, quando termina, fecha a folha e vai para a tela do vídeo", async () => {
    mocks.criarAction.mockResolvedValue(criado());
    const envio = envioPendurado();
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
      envio.terminar({ ok: true });
    });
    expect(props.fecharENavegar).toHaveBeenCalledTimes(1);
    props.fecharENavegar.mock.calls[0][0]();
    expect(mocks.replace).toHaveBeenCalledWith("/edicao/ex-1-9");
    expect(props.aoMudarOcupado).toHaveBeenLastCalledWith(false);
    expect(mocks.cancelarAction).not.toHaveBeenCalled();
  });

  it("dois toques no mesmo instante criam um vídeo só", async () => {
    mocks.criarAction.mockResolvedValue(criado());
    envioPendurado();
    await prontoParaEnviar();

    await act(async () => {
      const botao = botaoEnviar();
      botao.click();
      botao.click();
    });

    expect(mocks.criarAction).toHaveBeenCalledTimes(1);
    expect(mocks.enviarDeExemplo).toHaveBeenCalledTimes(1);
  });

  it("se o servidor recusa o pedido, a frase aparece, o que a pessoa escolheu continua e nada é enviado", async () => {
    mocks.criarAction.mockResolvedValue({ ok: false, erro: fraseDaEdicao("limite-do-mes"), codigo: "limite-do-mes" });
    const { props } = await prontoParaEnviar();
    await tocar(botaoEnviar());
    expect(screen.getByRole("alert").textContent).toBe(fraseDaEdicao("limite-do-mes"));
    expect(mocks.enviarDeExemplo).not.toHaveBeenCalled();
    expect(screen.getByText(t.videos.nomeDoVideo(1))).toBeTruthy();
    expect(botaoEnviar().disabled).toBe(false);
    expect(props.aoMudarOcupado).toHaveBeenLastCalledWith(false);
    expect(props.fecharENavegar).not.toHaveBeenCalled();
  });

  it("sem sessão no pedido, diz para entrar de novo e mostra o caminho", async () => {
    mocks.criarAction.mockResolvedValue({ ok: false, erro: fraseDeRecusa("video-nao-achado"), codigo: "video-nao-achado" });
    await prontoParaEnviar();
    await tocar(botaoEnviar());
    expect(screen.getByRole("alert").textContent).toContain(t.recusa.semSessao);
    expect(screen.getByRole("link", { name: t.recusa.entrar }).getAttribute("href")).toBe("/entrar");
  });

  it("sem o cookie, o middleware manda a ação para /entrar e só chega um erro: a tela confere o login e manda entrar de novo", async () => {
    mocks.criarAction.mockRejectedValue(new Error("An unexpected response was received from the server."));
    mocks.getSession.mockResolvedValue({ data: null, error: null });
    await prontoParaEnviar();
    await tocar(botaoEnviar());
    expect(screen.getByRole("alert").textContent).toContain(t.recusa.semSessao);
    expect(screen.getByRole("link", { name: t.recusa.entrar }).getAttribute("href")).toBe("/entrar");
    expect(botaoEnviar().disabled).toBe(false);
    expect(mocks.enviarDeExemplo).not.toHaveBeenCalled();
  });

  it.each([
    ["com a sessão de pé", () => mocks.getSession.mockResolvedValue({ data: { user: { id: "u" } }, error: null })],
    ["sem conseguir conferir", () => mocks.getSession.mockRejectedValue(new Error("AbortError"))],
    ["com o login respondendo erro", () => mocks.getSession.mockResolvedValue({ data: null, error: { status: 500 } })],
  ])("um erro do servidor %s continua com a frase de sempre", async (_caso, preparar) => {
    mocks.criarAction.mockRejectedValue(new Error("An unexpected response was received from the server."));
    preparar();
    await prontoParaEnviar();
    await tocar(botaoEnviar());
    expect(screen.getByRole("alert").textContent).toBe(t.envio.falhou);
  });

  it("quando a ação redireciona (cobrança), nada é mostrado nem enviado", async () => {
    mocks.criarAction.mockResolvedValue(undefined);
    await prontoParaEnviar();
    await tocar(botaoEnviar());
    expect(screen.queryByRole("alert")).toBeNull();
    expect(mocks.enviarDeExemplo).not.toHaveBeenCalled();
    expect(botaoEnviar().disabled).toBe(false);
  });
});

describe("a rede que cai", () => {
  it("no pedido: diz o que fazer, guarda o vídeo escolhido, e tentar de novo pede e envia", async () => {
    mocks.criarAction.mockRejectedValueOnce(semRede()).mockResolvedValueOnce(criado());
    envioPendurado();
    const { props } = await prontoParaEnviar();
    await tocar(botaoEnviar());

    expect(screen.getByRole("alert").textContent).toBe(t.envio.caiu);
    expect(screen.getByText(t.videos.nomeDoVideo(1))).toBeTruthy();
    expect(botaoEnviar().disabled).toBe(false);
    expect(props.aoMudarOcupado).toHaveBeenLastCalledWith(false);

    await tocar(botaoEnviar());
    expect(mocks.criarAction).toHaveBeenCalledTimes(2);
    expect(mocks.enviarDeExemplo).toHaveBeenCalledTimes(1);
  });

  it("no envio: volta ao que estava preenchido sem esperar o desfazer (que sem internet fica pendurado)", async () => {
    mocks.criarAction.mockResolvedValue(criado());
    mocks.cancelarAction.mockReturnValue(new Promise(() => {}));
    mocks.enviarDeExemplo.mockResolvedValue({ ok: false, motivo: "rede" });
    const { props } = await prontoParaEnviar();
    await tocar(botaoEnviar());

    expect(screen.getByRole("alert").textContent).toBe(t.envio.caiu);
    expect(screen.queryByRole("button", { name: t.envio.cancelar })).toBeNull();
    expect(screen.getByText(t.videos.nomeDoVideo(1))).toBeTruthy();
    expect(botaoEnviar().disabled).toBe(false);
    expect(props.aoMudarOcupado).toHaveBeenLastCalledWith(false);
    expect(mocks.cancelarAction).toHaveBeenCalledWith("ex-1-9");
  });

  it("no envio, sem internet o desfazer estoura, e nada trava", async () => {
    mocks.criarAction.mockResolvedValue(criado());
    mocks.cancelarAction.mockRejectedValue(semRede());
    mocks.enviarDeExemplo.mockResolvedValue({ ok: false, motivo: "rede" });
    await prontoParaEnviar();
    await tocar(botaoEnviar());

    expect(screen.getByRole("alert").textContent).toBe(t.envio.caiu);
    expect(botaoEnviar().disabled).toBe(false);
  });

  it("tentar de novo pede outra vez o mesmo pedido e usa o id que voltar, sem desfazer antes (o servidor não gasta outra edição)", async () => {
    const ordem: string[] = [];
    mocks.criarAction.mockImplementation(async () => (ordem.push("criar"), criado("ex-1-9")));
    mocks.cancelarAction.mockImplementation(async (id: string) => {
      ordem.push(`cancelar ${id}`);
      throw semRede();
    });
    mocks.lerVideoAction.mockResolvedValue(videoNo("enviando"));
    mocks.enviarDeExemplo.mockResolvedValueOnce({ ok: false, motivo: "rede" }).mockResolvedValue({ ok: true });
    const { props } = await prontoParaEnviar();

    await tocar(botaoEnviar());
    await tocar(botaoEnviar());

    // Só o desfazer de segundo plano da primeira tentativa; a segunda pede de novo e manda para o mesmo vídeo.
    expect(ordem).toEqual(["criar", "cancelar ex-1-9", "criar"]);
    expect(mocks.enviarDeExemplo.mock.calls.map((c) => (c[0] as { videoId: string }).videoId)).toEqual(["ex-1-9", "ex-1-9"]);
    expect(props.fecharENavegar).toHaveBeenCalledTimes(1);
  });

  it("se o anterior ainda está de pé e o servidor não aceita outro, desfaz o anterior e pede de novo", async () => {
    mocks.criarAction
      .mockResolvedValueOnce(criado("ex-1-1"))
      .mockResolvedValueOnce({ ok: false, erro: fraseDaEdicao("em-andamento"), codigo: "em-andamento" })
      .mockResolvedValueOnce(criado("ex-1-2"));
    mocks.cancelarAction.mockRejectedValueOnce(semRede()).mockResolvedValue({ ok: true, dado: null });
    mocks.lerVideoAction.mockResolvedValue(videoNo("enviando"));
    mocks.enviarDeExemplo.mockResolvedValueOnce({ ok: false, motivo: "rede" }).mockResolvedValue({ ok: true });
    const { props } = await prontoParaEnviar();

    await tocar(botaoEnviar());
    await tocar(botaoEnviar());

    expect(mocks.cancelarAction).toHaveBeenCalledTimes(2);
    expect(mocks.criarAction).toHaveBeenCalledTimes(3);
    expect(mocks.enviarDeExemplo).toHaveBeenLastCalledWith(expect.objectContaining({ videoId: "ex-1-2" }));
    expect(props.fecharENavegar).toHaveBeenCalledTimes(1);
  });

  it("com o disco cheio nada é desfeito, e tentar de novo manda para o mesmo vídeo", async () => {
    mocks.criarAction.mockResolvedValue(criado("ex-1-9"));
    mocks.lerVideoAction.mockResolvedValue(videoNo("enviando"));
    mocks.enviarDeExemplo.mockResolvedValueOnce({ ok: false, motivo: "recusado", status: 503, codigo: "disco-cheio", erro: null }).mockResolvedValue({ ok: true });
    const { props } = await prontoParaEnviar();

    await tocar(botaoEnviar());
    expect(screen.getByRole("alert").textContent).toBe(fraseDaEdicao("disco-cheio"));
    await tocar(botaoEnviar());

    expect(mocks.cancelarAction).not.toHaveBeenCalled();
    expect(mocks.enviarDeExemplo.mock.calls.map((c) => (c[0] as { videoId: string }).videoId)).toEqual(["ex-1-9", "ex-1-9"]);
    expect(props.fecharENavegar).toHaveBeenCalledTimes(1);
  });

  it("se a resposta se perdeu mas o vídeo chegou, tentar de novo abre o vídeo, sem pedir outro", async () => {
    mocks.criarAction.mockResolvedValue(criado());
    mocks.cancelarAction.mockResolvedValue({ ok: false, erro: fraseDeRecusa("nao-e-a-hora"), codigo: "nao-e-a-hora" });
    // Logo depois da queda a pergunta também não passa; no segundo toque a internet voltou.
    mocks.lerVideoAction.mockRejectedValueOnce(semRede()).mockResolvedValue(videoNo("editando"));
    mocks.enviarDeExemplo.mockResolvedValue({ ok: false, motivo: "rede" });
    const { props } = await prontoParaEnviar();

    await tocar(botaoEnviar());
    await tocar(botaoEnviar());

    expect(mocks.criarAction).toHaveBeenCalledTimes(1);
    expect(mocks.enviarDeExemplo).toHaveBeenCalledTimes(1);
    expect(props.fecharENavegar).toHaveBeenCalledTimes(1);
    props.fecharENavegar.mock.calls[0][0]();
    expect(mocks.replace).toHaveBeenCalledWith("/edicao/ex-1-9");
  });

  it("se o pedido anterior falhou no servidor, tentar de novo pede outro", async () => {
    mocks.criarAction.mockResolvedValue(criado());
    mocks.cancelarAction.mockResolvedValue({ ok: false, erro: fraseDeRecusa("nao-e-a-hora"), codigo: "nao-e-a-hora" });
    mocks.lerVideoAction.mockResolvedValue(videoNo("falhou"));
    mocks.enviarDeExemplo.mockResolvedValueOnce({ ok: false, motivo: "rede" }).mockReturnValue(new Promise(() => {}));
    await prontoParaEnviar();

    await tocar(botaoEnviar());
    await tocar(botaoEnviar());

    expect(mocks.criarAction).toHaveBeenCalledTimes(2);
    expect(mocks.enviarDeExemplo).toHaveBeenCalledTimes(2);
  });

  it("se a pessoa trocou o vídeo, o anterior que chegou não é aberto no lugar", async () => {
    mocks.criarAction.mockResolvedValue(criado());
    mocks.cancelarAction.mockResolvedValue({ ok: false, erro: fraseDeRecusa("nao-e-a-hora"), codigo: "nao-e-a-hora" });
    mocks.lerVideoAction.mockRejectedValueOnce(semRede()).mockResolvedValue(videoNo("editando"));
    mocks.enviarDeExemplo.mockResolvedValueOnce({ ok: false, motivo: "rede" }).mockReturnValue(new Promise(() => {}));
    const { props } = await prontoParaEnviar();
    await tocar(botaoEnviar());

    await tocar(screen.getByRole("button", { name: t.videos.tirar(1) }));
    await escolherVideos(arquivo("outro.mp4"));
    await screen.findByText(t.videos.detalhe(duracaoCurta(40), "12"));
    await tocar(botaoEnviar());

    // Primeiro a tela avisa que o anterior chegou; só o segundo toque manda o novo.
    expect(screen.getByRole("alert").textContent).toContain(t.envio.anteriorChegou);
    expect(mocks.criarAction).toHaveBeenCalledTimes(1);
    expect(props.fecharENavegar).not.toHaveBeenCalled();

    await tocar(botaoEnviar());

    expect(mocks.criarAction).toHaveBeenCalledTimes(2);
    expect(props.fecharENavegar).not.toHaveBeenCalled();
  });
});

describe("a conexão cai no fim do envio: antes de culpar a internet, a tela pergunta o que houve", () => {
  /** O envio cai depois que o arquivo foi todo (`enviouTudo`) ou no meio. */
  function quedaNoEnvio(enviouTudo = true) {
    mocks.criarAction.mockResolvedValue(criado());
    mocks.cancelarAction.mockResolvedValue({ ok: true, dado: null });
    mocks.enviarDeExemplo.mockResolvedValueOnce({ ok: false, motivo: "rede", enviouTudo });
  }

  /** O vídeo é escolhido com o relógio de verdade (a leitura da duração espera); o envio corre no relógio do teste. */
  async function enviarComRelogio() {
    const aberta = await prontoParaEnviar();
    vi.useFakeTimers();
    await tocar(botaoEnviar());
    await passar(0);
    return aberta;
  }

  it("o vídeo chegou: abre a tela dele, sem erro nenhum e sem desfazer", async () => {
    quedaNoEnvio();
    mocks.lerVideoAction.mockResolvedValue(videoNo("editando"));
    const { props } = await enviarComRelogio();

    expect(props.fecharENavegar).toHaveBeenCalledTimes(1);
    expect(alerta()).toBeNull();
    expect(mocks.cancelarAction).not.toHaveBeenCalled();
    props.fecharENavegar.mock.calls[0][0]();
    expect(mocks.replace).toHaveBeenCalledWith("/edicao/ex-1-9");
  });

  it("caiu antes de ir tudo, mas o servidor diz que o vídeo está lá: abre também", async () => {
    quedaNoEnvio(false);
    mocks.lerVideoAction.mockResolvedValue(videoNo("editando"));
    const { props } = await enviarComRelogio();

    expect(props.fecharENavegar).toHaveBeenCalledTimes(1);
    expect(mocks.cancelarAction).not.toHaveBeenCalled();
  });

  it("cancelado em outra tela: diz que o envio foi cancelado, e não desfaz nada", async () => {
    quedaNoEnvio();
    mocks.lerVideoAction.mockResolvedValue({ ok: false, erro: fraseDeRecusa("video-nao-achado"), codigo: "video-nao-achado" });
    await enviarComRelogio();

    expect(alerta()).toBe(fraseDaEdicao("envio-cancelado"));
    expect(botaoEnviar().disabled).toBe(false);
    expect(mocks.cancelarAction).not.toHaveBeenCalled();
  });

  it("o vídeo não deu: diz o motivo dele", async () => {
    quedaNoEnvio();
    mocks.lerVideoAction.mockResolvedValue(videoNo("falhou", "nao-abriu"));
    await enviarComRelogio();

    expect(alerta()).toBe(fraseDaEdicao("nao-abriu"));
    expect(mocks.cancelarAction).not.toHaveBeenCalled();
  });

  it("o envio parou no servidor: a frase da conexão, e o pedido é desfeito", async () => {
    quedaNoEnvio();
    mocks.lerVideoAction.mockResolvedValue(videoNo("falhou", "envio-interrompido"));
    await enviarComRelogio();

    expect(alerta()).toBe(t.envio.caiu);
    expect(mocks.cancelarAction).toHaveBeenCalledWith("ex-1-9");
  });

  it("caiu antes de ir tudo e o vídeo não está lá: uma pergunta só, a frase da conexão e desfaz", async () => {
    quedaNoEnvio(false);
    mocks.lerVideoAction.mockResolvedValue(videoNo("enviando"));
    await enviarComRelogio();

    expect(alerta()).toBe(t.envio.caiu);
    expect(mocks.lerVideoAction).toHaveBeenCalledTimes(1);
    expect(mocks.cancelarAction).toHaveBeenCalledWith("ex-1-9");
    // O servidor respondeu: o app não diz que está sem conexão.
    expect(mocks.avisarFalhaDeRede).not.toHaveBeenCalled();
  });

  it("ainda recebendo: mostra que está conferindo, pergunta de tempos em tempos até o prazo e não desfaz", async () => {
    quedaNoEnvio();
    mocks.lerVideoAction.mockResolvedValue(videoNo("enviando"));
    await enviarComRelogio();

    expect(screen.getByRole("status").textContent).toContain(t.envio.conferindoAviso);
    expect(screen.getByText(t.envio.conferindo)).toBeTruthy();
    expect(screen.getByRole("button", { name: t.envio.cancelar })).toBeTruthy();
    expect(alerta()).toBeNull();
    const saindo = new Event("beforeunload", { cancelable: true });
    window.dispatchEvent(saindo);
    expect(saindo.defaultPrevented).toBe(true);

    await passar(PRAZO_PASSADO);
    expect(alerta()).toBe(t.envio.aindaRecebendo);
    expect(botaoEnviar().disabled).toBe(false);
    expect(mocks.cancelarAction).not.toHaveBeenCalled();
    const perguntas = mocks.lerVideoAction.mock.calls.length;
    expect(perguntas).toBeGreaterThan(1);
    expect(perguntas).toBeLessThanOrEqual(11);
    await passar(10 * 60_000);
    expect(mocks.lerVideoAction).toHaveBeenCalledTimes(perguntas);
  });

  it("o vídeo termina de chegar enquanto a tela pergunta: abre", async () => {
    quedaNoEnvio();
    mocks.lerVideoAction.mockResolvedValueOnce(videoNo("enviando")).mockResolvedValue(videoNo("editando"));
    const { props } = await enviarComRelogio();
    expect(props.fecharENavegar).not.toHaveBeenCalled();

    await passar(3_500);
    expect(props.fecharENavegar).toHaveBeenCalledTimes(1);
    expect(mocks.cancelarAction).not.toHaveBeenCalled();
  });

  it("a pergunta que não volta: uma só, com prazo, e o botão nunca fica preso", async () => {
    quedaNoEnvio();
    mocks.lerVideoAction.mockReturnValue(new Promise(() => {}));
    const { props } = await enviarComRelogio();

    await passar(PRAZO_PASSADO);
    expect(alerta()).toBe(t.envio.semConferir);
    expect(botaoEnviar().disabled).toBe(false);
    expect(props.aoMudarOcupado).toHaveBeenLastCalledWith(false);
    expect(mocks.lerVideoAction).toHaveBeenCalledTimes(1);
    expect(mocks.cancelarAction).not.toHaveBeenCalled();

    // Tentar de novo espera a mesma pergunta, sem empilhar outra por cima, e o botão volta.
    await tocar(botaoEnviar());
    await passar(PRAZO_PASSADO);
    expect(alerta()).toBe(t.envio.semConferir);
    expect(botaoEnviar().disabled).toBe(false);
    expect(mocks.lerVideoAction).toHaveBeenCalledTimes(1);
    expect(mocks.criarAction).toHaveBeenCalledTimes(1);
    await passar(10 * 60_000);
    expect(mocks.lerVideoAction).toHaveBeenCalledTimes(1);
  });

  it("queda no meio com a pergunta presa: diz que a conexão caiu, e tentar de novo não fica preso atrás dela", async () => {
    quedaNoEnvio(false);
    mocks.lerVideoAction.mockReturnValue(new Promise(() => {}));
    // Na vida real o desfazer entra na fila atrás da pergunta presa e também não volta.
    mocks.cancelarAction.mockReturnValue(new Promise(() => {}));
    await enviarComRelogio();
    await passar(PRAZO_PASSADO);
    expect(alerta()).toBe(t.envio.caiu);

    await tocar(botaoEnviar());
    await passar(PRAZO_PASSADO);
    expect(alerta()).toBe(t.envio.caiu);
    expect(botaoEnviar().disabled).toBe(false);
    expect(mocks.lerVideoAction).toHaveBeenCalledTimes(1);
    expect(mocks.criarAction).toHaveBeenCalledTimes(1);
  });

  it.each([
    ["estoura", () => mocks.lerVideoAction.mockRejectedValue(semRede())],
    ["volta sem resposta", () => mocks.lerVideoAction.mockResolvedValue(undefined)],
  ])("a pergunta que %s: desiste no prazo, sem desfazer, e o botão volta", async (_, simular) => {
    quedaNoEnvio();
    simular();
    await enviarComRelogio();

    await passar(PRAZO_PASSADO);
    expect(alerta()).toBe(t.envio.semConferir);
    expect(mocks.avisarFalhaDeRede).toHaveBeenCalled();
    expect(botaoEnviar().disabled).toBe(false);
    expect(mocks.cancelarAction).not.toHaveBeenCalled();
    const perguntas = mocks.lerVideoAction.mock.calls.length;
    expect(perguntas).toBeLessThanOrEqual(11);
    await passar(10 * 60_000);
    expect(mocks.lerVideoAction).toHaveBeenCalledTimes(perguntas);
  });

  it("tentar de novo com o anterior ainda chegando não desfaz nem pede outro; passado o prazo do servidor, volta ao caminho de sempre", async () => {
    quedaNoEnvio();
    mocks.lerVideoAction.mockResolvedValue(videoNo("enviando"));
    await enviarComRelogio();
    await passar(PRAZO_PASSADO);

    await tocar(botaoEnviar());
    await passar(0);
    expect(alerta()).toBe(t.envio.aindaRecebendo);
    expect(mocks.criarAction).toHaveBeenCalledTimes(1);
    expect(mocks.cancelarAction).not.toHaveBeenCalled();

    mocks.criarAction.mockResolvedValueOnce({ ok: false, erro: fraseDaEdicao("em-andamento"), codigo: "em-andamento" }).mockResolvedValueOnce(criado("ex-1-10"));
    mocks.enviarDeExemplo.mockResolvedValue({ ok: true });
    await passar(3 * 60_000);
    await tocar(botaoEnviar());
    await passar(0);
    expect(mocks.cancelarAction).toHaveBeenCalledWith("ex-1-9");
    expect(mocks.enviarDeExemplo).toHaveBeenLastCalledWith(expect.objectContaining({ videoId: "ex-1-10" }));
  });

  it("tentar de novo com a internet de volta e o vídeo já lá: abre, sem pedir outro", async () => {
    quedaNoEnvio();
    mocks.lerVideoAction.mockRejectedValue(semRede());
    const { props } = await enviarComRelogio();
    await passar(PRAZO_PASSADO);

    mocks.lerVideoAction.mockResolvedValue(videoNo("editando"));
    await tocar(botaoEnviar());
    await passar(0);
    expect(props.fecharENavegar).toHaveBeenCalledTimes(1);
    expect(mocks.criarAction).toHaveBeenCalledTimes(1);
  });

  it("tentar de novo com a sessão vencida: manda entrar de novo, em vez de repetir que não deu para conferir", async () => {
    quedaNoEnvio();
    mocks.lerVideoAction.mockRejectedValue(new Error("An unexpected response was received from the server."));
    await enviarComRelogio();
    await passar(PRAZO_PASSADO);

    mocks.getSession.mockResolvedValue({ data: null, error: null });
    await tocar(botaoEnviar());
    await passar(0);

    expect(alerta()).toContain(t.recusa.semSessao);
    expect(screen.getByRole("link", { name: t.recusa.entrar }).getAttribute("href")).toBe("/entrar");
    expect(mocks.criarAction).toHaveBeenCalledTimes(1);
    expect(mocks.cancelarAction).not.toHaveBeenCalled();
  });

  it("cancelar durante a conferência: diz que foi cancelado e desfaz", async () => {
    quedaNoEnvio();
    mocks.lerVideoAction.mockReturnValue(new Promise(() => {}));
    await enviarComRelogio();

    await tocar(screen.getByRole("button", { name: t.envio.cancelar }));
    await passar(0);
    expect(alerta()).toBe(t.envio.cancelado);
    expect(mocks.cancelarAction).toHaveBeenCalledWith("ex-1-9");
    expect(botaoEnviar().disabled).toBe(false);
  });

  it("sair da tela durante a conferência não cancela o que pode ter chegado", async () => {
    quedaNoEnvio();
    mocks.lerVideoAction.mockReturnValue(new Promise(() => {}));
    await enviarComRelogio();

    cleanup();
    await passar(PRAZO_PASSADO);
    expect(mocks.cancelarAction).not.toHaveBeenCalled();
  });
});

describe("depois da queda a pessoa muda o pedido: o vídeo anterior não passa pelo novo", () => {
  const ROTEIROS = [
    { id: 7, titulo: "Primeiro roteiro" },
    { id: 8, titulo: "Segundo roteiro" },
  ];
  /** A primeira tentativa: o envio cai e a conferência não consegue perguntar nada (a internet foi embora). */
  async function caiuSemConferir(enviouTudo = true) {
    mocks.criarAction.mockResolvedValue(criado("uuid-1"));
    mocks.cancelarAction.mockResolvedValue({ ok: true, dado: null });
    mocks.enviarVideos.mockResolvedValueOnce({ ok: false, motivo: "rede", enviouTudo }).mockReturnValue(new Promise(() => {}));
    mocks.lerVideoAction.mockRejectedValue(semRede());
    const contexto = await contextoDoServidor({ roteiros: ROTEIROS });
    const aberta = await prontoParaEnviar(contexto, false);
    vi.useFakeTimers();
    await tocar(botaoEnviar());
    await passar(PRAZO_PASSADO);
    mocks.criarAction.mockResolvedValue(criado("uuid-2"));
    return aberta;
  }

  /** Com a internet de volta, a pessoa troca o roteiro (o arquivo fica) e toca de novo. */
  async function outroRoteiro() {
    await tocar(screen.getByRole("radio", { name: /Segundo roteiro/ }));
    await tocar(botaoEnviar());
    await passar(0);
  }

  it("o anterior chegou: não abre no lugar do novo, avisa com o caminho até ele e atualiza a lista", async () => {
    const { props } = await caiuSemConferir();
    mocks.lerVideoAction.mockResolvedValue(videoNo("editando"));
    await outroRoteiro();

    expect(alerta()).toContain(t.envio.anteriorChegou);
    expect(props.fecharENavegar).not.toHaveBeenCalled();
    expect(mocks.criarAction).toHaveBeenCalledTimes(1);
    expect(mocks.cancelarAction).not.toHaveBeenCalled();
    expect(props.aoAnteriorChegar).toHaveBeenCalledTimes(1);
    expect(mocks.refresh).toHaveBeenCalledTimes(1);

    await tocar(screen.getByRole("link", { name: t.envio.verAnterior }));
    expect(props.fecharENavegar).toHaveBeenCalledTimes(1);
    props.fecharENavegar.mock.calls[0][0]();
    expect(mocks.replace).toHaveBeenCalledWith("/edicao/uuid-1");
  });

  it("depois do aviso, o segundo toque manda o novo, sem desfazer o que chegou", async () => {
    const { props } = await caiuSemConferir();
    mocks.lerVideoAction.mockResolvedValue(videoNo("editando"));
    await outroRoteiro();
    expect(mocks.criarAction).toHaveBeenCalledTimes(1);
    await tocar(botaoEnviar());
    await passar(0);
    expect(props.fecharENavegar).not.toHaveBeenCalled();

    expect(mocks.criarAction).toHaveBeenCalledTimes(2);
    expect(mocks.criarAction).toHaveBeenLastCalledWith(expect.objectContaining({ roteiroId: 8 }));
    expect(mocks.enviarVideos).toHaveBeenLastCalledWith(expect.objectContaining({ videoId: "uuid-2" }));
    expect(mocks.cancelarAction).not.toHaveBeenCalled();
  });

  it("sem resposta sobre um anterior que foi inteiro, não pede outro, mesmo depois do prazo do servidor", async () => {
    await caiuSemConferir();
    await passar(10 * 60_000);
    await outroRoteiro();
    await passar(PRAZO_PASSADO);

    expect(mocks.criarAction).toHaveBeenCalledTimes(1);
    expect(mocks.cancelarAction).not.toHaveBeenCalled();
    expect(alerta()).toBe(t.envio.anteriorSemConferir);
    expect(botaoEnviar().disabled).toBe(false);
  });

  it("com a sessão vencida, manda entrar de novo também quando o pedido mudou", async () => {
    await caiuSemConferir();
    mocks.getSession.mockResolvedValue({ data: null, error: null });
    await outroRoteiro();

    expect(alerta()).toContain(t.recusa.semSessao);
    expect(mocks.criarAction).toHaveBeenCalledTimes(1);
    expect(mocks.cancelarAction).not.toHaveBeenCalled();
  });

  it("o anterior ainda pode estar chegando: manda esperar, sem desfazer e sem pedir outro", async () => {
    await caiuSemConferir();
    mocks.lerVideoAction.mockResolvedValue(videoNo("enviando"));
    await outroRoteiro();

    expect(alerta()).toBe(t.envio.anteriorAindaChegando);
    expect(mocks.criarAction).toHaveBeenCalledTimes(1);
    expect(mocks.cancelarAction).not.toHaveBeenCalled();
  });

  it("o anterior que nunca foi inteiro é desfeito antes de pedir o outro", async () => {
    mocks.cancelarAction.mockRejectedValueOnce(semRede());
    await caiuSemConferir(false);
    mocks.lerVideoAction.mockResolvedValue(videoNo("enviando"));
    const ordem: string[] = [];
    mocks.criarAction.mockImplementation(async () => (ordem.push("criar"), criado("uuid-2")));
    mocks.cancelarAction.mockImplementation(async (id: string) => (ordem.push(`cancelar ${id}`), { ok: true, dado: null }));
    await outroRoteiro();

    expect(ordem).toEqual(["cancelar uuid-1", "criar"]);
  });

  it("se o desfazer não passa, o novo não é pedido", async () => {
    mocks.cancelarAction.mockRejectedValueOnce(semRede());
    await caiuSemConferir(false);
    mocks.lerVideoAction.mockResolvedValue(videoNo("enviando"));
    mocks.cancelarAction.mockRejectedValue(semRede());
    await outroRoteiro();

    expect(mocks.criarAction).toHaveBeenCalledTimes(1);
    expect(alerta()).toBe(t.envio.caiu);
  });

  it("o servidor não deixa desfazer porque o vídeo chegou nesse meio tempo: avisa em vez de pedir outro", async () => {
    mocks.cancelarAction.mockRejectedValueOnce(semRede());
    await caiuSemConferir(false);
    mocks.lerVideoAction.mockResolvedValueOnce(videoNo("enviando")).mockResolvedValue(videoNo("editando"));
    mocks.cancelarAction.mockResolvedValue({ ok: false, erro: fraseDeRecusa("nao-e-a-hora"), codigo: "nao-e-a-hora" });
    await outroRoteiro();

    expect(alerta()).toContain(t.envio.anteriorChegou);
    expect(mocks.criarAction).toHaveBeenCalledTimes(1);
  });

  it("mudar só o que se pede (o texto) também é outro pedido", async () => {
    mocks.criarAction.mockResolvedValue(criado());
    mocks.cancelarAction.mockResolvedValue({ ok: false, erro: fraseDeRecusa("nao-e-a-hora"), codigo: "nao-e-a-hora" });
    mocks.enviarDeExemplo.mockResolvedValueOnce({ ok: false, motivo: "rede", enviouTudo: false }).mockReturnValue(new Promise(() => {}));
    mocks.lerVideoAction.mockRejectedValueOnce(semRede()).mockResolvedValue(videoNo("editando"));
    const { props } = await prontoParaEnviar();
    await tocar(botaoEnviar());

    await tocar(jeito(t.jeitos.escrever.nome));
    fireEvent.change(screen.getByLabelText(t.escrever.rotulo), { target: { value: "Cortar o começo" } });
    await tocar(botaoEnviar());

    expect(alerta()).toContain(t.envio.anteriorChegou);
    expect(mocks.criarAction).toHaveBeenCalledTimes(1);
    expect(props.fecharENavegar).not.toHaveBeenCalled();
  });
});

describe("o servidor responde erro no envio: antes de desfazer, a tela pergunta o que houve", () => {
  type Recusa = Extract<ResultadoDoEnvio, { motivo: "recusado" }>;

  /** Por padrão, um 502 do proxy (sem o corpo do aplicativo) depois de o arquivo ir inteiro. */
  async function comErro(resultado: Partial<Recusa> = {}) {
    mocks.criarAction.mockResolvedValue(criado());
    mocks.cancelarAction.mockResolvedValue({ ok: true, dado: null });
    mocks.enviarDeExemplo.mockResolvedValueOnce({ ok: false, motivo: "recusado", status: 502, codigo: null, erro: null, enviouTudo: true, ...resultado });
    const aberta = await prontoParaEnviar();
    vi.useFakeTimers();
    await tocar(botaoEnviar());
    await passar(0);
    return aberta;
  }

  it.each([502, 504])("um %i do proxy com o vídeo inteiro no servidor: abre o vídeo, sem desfazer nem dizer erro", async (status) => {
    mocks.lerVideoAction.mockResolvedValue(videoNo("editando"));
    const { props } = await comErro({ status });

    expect(props.fecharENavegar).toHaveBeenCalledTimes(1);
    expect(alerta()).toBeNull();
    expect(mocks.cancelarAction).not.toHaveBeenCalled();
    props.fecharENavegar.mock.calls[0][0]();
    expect(mocks.replace).toHaveBeenCalledWith("/edicao/ex-1-9");
  });

  it("enquanto pergunta, a tela continua no envio e diz que está conferindo", async () => {
    mocks.lerVideoAction.mockReturnValue(new Promise(() => {}));
    await comErro();

    expect(screen.getByRole("status").textContent).toContain(t.envio.conferindoAviso);
    expect(screen.queryByRole("button", { name: t.enviar })).toBeNull();
  });

  it("o vídeo ainda está chegando: pergunta até o prazo, não desfaz, e o próximo toque espera", async () => {
    mocks.lerVideoAction.mockResolvedValue(videoNo("enviando"));
    await comErro();
    await passar(PRAZO_PASSADO);

    expect(alerta()).toBe(t.envio.aindaRecebendo);
    expect(mocks.cancelarAction).not.toHaveBeenCalled();

    await tocar(botaoEnviar());
    await passar(0);
    expect(alerta()).toBe(t.envio.aindaRecebendo);
    expect(mocks.criarAction).toHaveBeenCalledTimes(1);
    expect(mocks.cancelarAction).not.toHaveBeenCalled();
  });

  it("sem resposta sobre o vídeo: não desfaz, e o app não é dado como sem conexão", async () => {
    mocks.lerVideoAction.mockRejectedValue(new Error("An unexpected response was received from the server."));
    await comErro();
    await passar(PRAZO_PASSADO);

    expect(alerta()).toBe(t.envio.semConferir);
    expect(mocks.cancelarAction).not.toHaveBeenCalled();
    expect(mocks.avisarFalhaDeRede).not.toHaveBeenCalled();
  });

  it("o erro do próprio aplicativo é a resposta final: uma pergunta só, a frase de sempre e o pedido desfeito", async () => {
    mocks.lerVideoAction.mockResolvedValue(videoNo("enviando"));
    await comErro({ status: 500, erro: fraseDaEdicao("nao-comecou") });

    expect(mocks.lerVideoAction).toHaveBeenCalledTimes(1);
    expect(alerta()).toBe(t.envio.falhou);
    expect(mocks.cancelarAction).toHaveBeenCalledWith("ex-1-9");
    expect(botaoEnviar().disabled).toBe(false);
    expect(mocks.avisarFalhaDeRede).not.toHaveBeenCalled();
  });

  it("o erro antes de o arquivo ir inteiro: uma pergunta só, a frase de sempre e o pedido desfeito", async () => {
    mocks.lerVideoAction.mockResolvedValue(videoNo("enviando"));
    await comErro({ enviouTudo: false });

    expect(mocks.lerVideoAction).toHaveBeenCalledTimes(1);
    expect(alerta()).toBe(t.envio.falhou);
    expect(mocks.cancelarAction).toHaveBeenCalledWith("ex-1-9");
  });

  it("o vídeo não deu: diz o motivo dele, e não há o que desfazer", async () => {
    mocks.lerVideoAction.mockResolvedValue(videoNo("falhou", "nao-abriu"));
    await comErro();

    expect(alerta()).toBe(fraseDaEdicao("nao-abriu"));
    expect(mocks.cancelarAction).not.toHaveBeenCalled();
  });

  it("o 503 do disco cheio continua como antes: não pergunta nem desfaz", async () => {
    await comErro({ status: 503, codigo: "disco-cheio" });

    expect(alerta()).toBe(fraseDaEdicao("disco-cheio"));
    expect(mocks.lerVideoAction).not.toHaveBeenCalled();
    expect(mocks.cancelarAction).not.toHaveBeenCalled();
  });
});

describe("as recusas do envio do arquivo", () => {
  async function recusado(resultado: Partial<Extract<ResultadoDoEnvio, { motivo: "recusado" }>>) {
    mocks.criarAction.mockResolvedValue(criado());
    mocks.cancelarAction.mockResolvedValue({ ok: true, dado: null });
    mocks.enviarDeExemplo.mockResolvedValue({ ok: false, motivo: "recusado", status: 422, codigo: null, erro: null, ...resultado });
    const aberta = await prontoParaEnviar();
    await tocar(botaoEnviar());
    return aberta;
  }

  it("um vídeo que o servidor não aceita: a frase dele, o vídeo continua escolhido e nada é desfeito", async () => {
    await recusado({ status: 422, codigo: "sem-som", erro: fraseDaEdicao("sem-som") });
    expect(screen.getByRole("alert").textContent).toBe(fraseDaEdicao("sem-som"));
    expect(screen.getByText(t.videos.nomeDoVideo(1))).toBeTruthy();
    expect(botaoEnviar().disabled).toBe(false);
    expect(mocks.cancelarAction).not.toHaveBeenCalled();
  });

  it("sem sessão no envio: entrar de novo, sem o texto técnico", async () => {
    await recusado({ status: 401, erro: "nao autenticado" });
    expect(screen.getByRole("alert").textContent).toContain(t.recusa.semSessao);
    expect(screen.queryByText(/nao autenticado/)).toBeNull();
    expect(screen.getByRole("link", { name: t.recusa.entrar }).getAttribute("href")).toBe("/entrar");
    expect(mocks.cancelarAction).not.toHaveBeenCalled();
  });

  it("o proxy que barra o tamanho: frase do tamanho e o pedido é desfeito", async () => {
    await recusado({ status: 413 });
    expect(screen.getByRole("alert").textContent).toBe(fraseDaEdicao("arquivo-grande"));
    await waitFor(() => expect(mocks.cancelarAction).toHaveBeenCalledWith("ex-1-9"));
  });

  it("o vídeo que já tinha chegado abre a tela dele", async () => {
    mocks.lerVideoAction.mockResolvedValue(videoNo("editando"));
    const { props } = await recusado({ status: 409, codigo: "em-andamento", erro: fraseDaEdicao("em-andamento") });
    expect(props.fecharENavegar).toHaveBeenCalledTimes(1);
  });

  it("com outro envio do mesmo vídeo andando, nunca desfaz (mataria o envio que anda)", async () => {
    await recusado({ status: 409, codigo: "envio-em-curso", erro: fraseDaEdicao("envio-em-curso") });
    expect(screen.getByRole("alert").textContent).toBe(fraseDaEdicao("envio-em-curso"));
    expect(mocks.cancelarAction).not.toHaveBeenCalled();
  });

  it("cancelado em outra tela durante o envio: diz que foi cancelado, e o vídeo continua escolhido", async () => {
    await recusado({ status: 409, codigo: "envio-cancelado", erro: fraseDaEdicao("envio-cancelado") });
    expect(screen.getByRole("alert").textContent).toBe(fraseDaEdicao("envio-cancelado"));
    expect(screen.getByText(t.videos.nomeDoVideo(1))).toBeTruthy();
    expect(botaoEnviar().disabled).toBe(false);
    expect(mocks.cancelarAction).not.toHaveBeenCalled();
  });

  // O servidor fecha a conexão do envio cancelado, o navegador manda de novo, e o segundo pedido ouve que este vídeo já não espera arquivo.
  it("o envio repetido de um vídeo que saiu da aba diz que foi cancelado, nunca para esperar ele ficar pronto", async () => {
    mocks.lerVideoAction.mockResolvedValue({ ok: false, erro: fraseDeRecusa("video-nao-achado"), codigo: "video-nao-achado" });
    await recusado({ status: 409, codigo: "em-andamento", erro: fraseDaEdicao("em-andamento") });
    expect(screen.getByRole("alert").textContent).toBe(fraseDaEdicao("envio-cancelado"));
    expect(mocks.cancelarAction).not.toHaveBeenCalled();
  });

  it("o envio repetido de um vídeo que já não deu diz a razão dele", async () => {
    mocks.lerVideoAction.mockResolvedValue(videoNo("falhou", "nao-abriu"));
    await recusado({ status: 409, codigo: "em-andamento", erro: fraseDaEdicao("em-andamento") });
    expect(screen.getByRole("alert").textContent).toBe(fraseDaEdicao("nao-abriu"));
  });

  it("com dois envios da conta abertos (429): a frase dele, nada é desfeito e tentar de novo manda para o mesmo vídeo", async () => {
    mocks.lerVideoAction.mockResolvedValue(videoNo("enviando"));
    await recusado({ status: 429, codigo: "envios-demais", erro: fraseDaEdicao("envios-demais") });
    expect(screen.getByRole("alert").textContent).toBe(fraseDaEdicao("envios-demais"));
    expect(mocks.cancelarAction).not.toHaveBeenCalled();

    mocks.enviarDeExemplo.mockResolvedValue({ ok: true });
    await tocar(botaoEnviar());

    expect(mocks.enviarDeExemplo).toHaveBeenCalledTimes(2);
    expect(mocks.enviarDeExemplo.mock.calls[1]?.[0]).toMatchObject({ videoId: "ex-1-9" });
    expect(mocks.cancelarAction).not.toHaveBeenCalled();
  });
});

describe("cancelar o envio", () => {
  it("para na hora, desfaz o pedido e diz que foi cancelado", async () => {
    mocks.criarAction.mockResolvedValue(criado());
    mocks.cancelarAction.mockResolvedValue({ ok: true, dado: null });
    const envio = envioPendurado();
    await prontoParaEnviar();
    await tocar(botaoEnviar());

    await tocar(await screen.findByRole("button", { name: t.envio.cancelar }));

    expect(envio.sinal?.aborted).toBe(true);
    expect(screen.getByRole("alert").textContent).toBe(t.envio.cancelado);
    expect(mocks.cancelarAction).toHaveBeenCalledWith("ex-1-9");
    expect(botaoEnviar().disabled).toBe(false);
  });

  it("o foco do teclado não se perde: vai para Cancelar o envio enquanto envia e volta para Enviar para editar", async () => {
    mocks.criarAction.mockResolvedValue(criado());
    mocks.cancelarAction.mockResolvedValue({ ok: true, dado: null });
    envioPendurado();
    await prontoParaEnviar();
    botaoEnviar().focus();
    await tocar(botaoEnviar());

    const cancelar = await screen.findByRole("button", { name: t.envio.cancelar });
    expect(document.activeElement).toBe(cancelar);
    await tocar(cancelar);
    expect(document.activeElement).toBe(botaoEnviar());
  });

  it("quando o servidor não desfaz, não diz só que foi cancelado", async () => {
    mocks.criarAction.mockResolvedValue(criado());
    mocks.cancelarAction.mockResolvedValue({ ok: false, erro: frasesDeIndisponivel["nesta-etapa"] });
    envioPendurado();
    await prontoParaEnviar();
    await tocar(botaoEnviar());
    await tocar(await screen.findByRole("button", { name: t.envio.cancelar }));

    expect(await screen.findByText(t.envio.canceladoSemDesfazer)).toBeTruthy();
    expect(screen.queryByText(t.envio.cancelado)).toBeNull();
  });
});

describe("sair no meio", () => {
  /** O navegador pergunta antes de fechar ou recarregar quando o aviso é cancelado. */
  function sairPergunta(): boolean {
    const evento = new Event("beforeunload", { cancelable: true });
    window.dispatchEvent(evento);
    return evento.defaultPrevented;
  }

  it("com o envio andando o navegador avisa; antes e depois, não", async () => {
    mocks.criarAction.mockResolvedValue(criado());
    const envio = envioPendurado();
    await prontoParaEnviar();
    expect(sairPergunta()).toBe(false);

    await tocar(botaoEnviar());
    expect(sairPergunta()).toBe(true);

    await act(async () => envio.terminar({ ok: true }));
    expect(sairPergunta()).toBe(false);
  });

  it("enquanto o pedido está indo também avisa, e se a tela sai o envio para", async () => {
    let responder: (r: unknown) => void = () => {};
    mocks.criarAction.mockReturnValue(new Promise((resolver) => (responder = resolver)));
    mocks.cancelarAction.mockResolvedValue({ ok: true, dado: null });
    const envio = envioPendurado();
    await prontoParaEnviar();
    await tocar(botaoEnviar());
    expect(sairPergunta()).toBe(true);

    await act(async () => responder(criado()));
    cleanup();

    expect(envio.sinal?.aborted).toBe(true);
    expect(sairPergunta()).toBe(false);
  });
});

/** O que o servidor de verdade liga hoje: um vídeo por vez, o roteiro de hoje obrigatório e só "Deixar com a gente". */
async function contextoDoServidor(extra: Partial<ContextoDoNovoVideo> = {}): Promise<ContextoDoNovoVideo> {
  return { ...(await contextoDeExemplo()), ligado: { videosPorEdicao: 1, roteiroObrigatorio: true, jeitos: ["nada"] }, ...extra };
}

describe("com o servidor de verdade ligado", () => {
  it("oferece um vídeo só: sem escolher vários, textos no singular, e escolher de novo troca", async () => {
    const contexto = await contextoDoServidor();
    await abrir(contexto, false);
    expect(document.querySelector<HTMLInputElement>("[data-entrada-de-videos]")?.multiple).toBe(false);
    expect(screen.getByRole("button", { name: new RegExp(t.um.escolher) })).toBeTruthy();
    expect(screen.getByText(t.um.regras)).toBeTruthy();

    await escolherVideos(arquivo("um.mp4"));
    await screen.findByText(t.videos.detalhe(duracaoCurta(40), "12"));
    expect(screen.getByRole("button", { name: t.um.adicionar })).toBeTruthy();
    await escolherVideos(arquivo("dois.mp4", 20));

    expect(await screen.findByText(t.videos.detalhe(duracaoCurta(40), "20"))).toBeTruthy();
    expect(screen.queryByText(t.videos.detalhe(duracaoCurta(40), "12"))).toBeNull();
    expect(screen.getAllByRole("button", { name: t.um.tirar() })).toHaveLength(1);
  });

  it("não oferece o que o servidor recusa: nem outro jeito de pedir, nem tirar o roteiro, nem o texto de exemplo", async () => {
    await abrir(await contextoDoServidor(), false);

    expect(screen.queryByRole("radio")).toBeNull();
    expect(screen.queryByRole("switch")).toBeNull();
    expect(screen.queryByText(t.avisoDoExemplo)).toBeNull();
    expect(screen.getByRole("heading", { name: t.jeitos.tituloSemEscolha })).toBeTruthy();
    expect(screen.getByText(t.roteiro.deHoje)).toBeTruthy();
    expect(screen.getByText(t.nada.texto(true))).toBeTruthy();
  });

  it("manda pelo envio de verdade, nunca pelo de exemplo, com o roteiro e o tipo do arquivo", async () => {
    const contexto = await contextoDoServidor();
    mocks.criarAction.mockResolvedValue(criado("uuid-1"));
    mocks.enviarVideos.mockResolvedValue({ ok: true });
    await prontoParaEnviar(contexto, false, "meu.mp4");
    await tocar(botaoEnviar());

    expect(mocks.criarAction).toHaveBeenCalledWith(
      expect.objectContaining({ roteiroId: contexto.roteiros[0]!.id, videos: [expect.objectContaining({ tipo: "video/mp4" })], pedido: { jeito: "nada" } }),
    );
    expect(mocks.enviarVideos).toHaveBeenCalledWith(expect.objectContaining({ videoId: "uuid-1" }));
    expect(mocks.enviarDeExemplo).not.toHaveBeenCalled();
  });

  it("com dois roteiros no dia, a pessoa escolhe qual", async () => {
    const contexto = await contextoDoServidor({ roteiros: [{ id: 7, titulo: "Primeiro roteiro" }, { id: 8, titulo: "Segundo roteiro" }] });
    mocks.criarAction.mockResolvedValue(criado("uuid-1"));
    mocks.enviarVideos.mockReturnValue(new Promise(() => {}));
    await prontoParaEnviar(contexto, false);
    expect(screen.getByRole("group", { name: t.roteiro.qual })).toBeTruthy();
    await tocar(screen.getByRole("radio", { name: /Segundo roteiro/ }));
    await tocar(botaoEnviar());

    expect(mocks.criarAction).toHaveBeenCalledWith(expect.objectContaining({ roteiroId: 8 }));
  });

  it("sem nenhum roteiro de hoje que sirva, avisa antes, mostra onde fazer um e não deixa escolher vídeo", async () => {
    await abrir(await contextoDoServidor({ roteiros: [] }), false);

    expect(screen.getByText(t.roteiro.nenhumServe, { exact: false })).toBeTruthy();
    expect(screen.getByRole("link", { name: t.roteiro.fazer }).getAttribute("href")).toBe("/criar");
    expect((screen.getByRole("button", { name: new RegExp(t.um.escolher) }) as HTMLButtonElement).disabled).toBe(true);
    expect(botaoEnviar().disabled).toBe(true);
    expect(screen.getByText(t.motivo.semRoteiro)).toBeTruthy();
  });

  it("com o mês cheio, o motivo vem escrito e não deixa escolher vídeo", async () => {
    await abrir(await contextoDoServidor({ podeEnviar: indisponivel("limite-do-mes") }), false);

    expect(screen.getByText(frasesDeIndisponivel["limite-do-mes"])).toBeTruthy();
    expect((screen.getByRole("button", { name: new RegExp(t.um.escolher) }) as HTMLButtonElement).disabled).toBe(true);
    expect(botaoEnviar().disabled).toBe(true);
  });

  it("um vídeo curto demais é recusado antes de subir", async () => {
    mocks.lerDuracaoDoVideo.mockResolvedValue(2);
    await abrir(await contextoDoServidor(), false);
    await escolherVideos(arquivo("curto.mp4"));

    expect(await screen.findByRole("alert")).toBeTruthy();
    expect(screen.getByRole("alert").textContent).toBe(fraseDaEdicao("curto"));
    expect(botaoEnviar().disabled).toBe(true);
  });
});
