/**
 * A tela da linha do tempo, com a linha de exemplo do vídeo "Três erros ao escovar os dentes": o que a pessoa vê, cada ferramenta pelo botão (cortar, aparar, apagar, mover, legenda, som, desfazer, refazer,
 * zoom e reprodução), e a saída da tela (Concluir, Voltar, o pedido por texto e o servidor que recusa). A conta de cada ferramenta está em `operacoes-da-linha.test.ts` e `estado-da-linha.test.ts`;
 * aqui se prova que a tela liga cada botão à conta certa e diz a verdade escrita.
 */
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { LinhaDoTempoDoVideo, Possibilidade } from "@/servicos/edicao-aba/contrato";
import { criarServicoDeExemplo } from "@/servicos/edicao-aba/exemplo";
import { relogioFino } from "@/servicos/edicao-aba/operacoes-da-linha";
import { textosComuns } from "@/textos/comuns";
import { frasesDeIndisponivel, textosEdicaoAba } from "@/textos/edicao-aba";

const mocks = vi.hoisted(() => ({
  replace: vi.fn(),
  refresh: vi.fn(),
  push: vi.fn(),
  salvarLinhaAction: vi.fn(),
  pedirMudancaAction: vi.fn(),
}));

vi.mock("next/navigation", () => ({
  useRouter: () => ({ replace: mocks.replace, refresh: mocks.refresh, push: mocks.push }),
  usePathname: () => "/edicao/ex-1-3/linha-do-tempo",
  useSearchParams: () => new URLSearchParams(),
}));
vi.mock("../../acoes", () => ({
  salvarLinhaAction: (...args: unknown[]) => mocks.salvarLinhaAction(...args),
  pedirMudancaAction: (...args: unknown[]) => mocks.pedirMudancaAction(...args),
}));

import { LinhaDoTempoTela } from "./LinhaDoTempoTela";

const t = textosEdicaoAba.linha;
const DISPONIVEL: Possibilidade = { disponivel: true };

async function dadosDeExemplo(): Promise<LinhaDoTempoDoVideo> {
  const servico = criarServicoDeExemplo({ agora: () => Date.parse("2026-12-14T15:00:00.000Z") });
  const dados = await servico.obterLinhaDoTempo(1, "ex-1-3");
  if (!dados) throw new Error("o vídeo de exemplo 3 não tem linha do tempo");
  return dados;
}

async function abrir(opcoes: { pedirMudanca?: Possibilidade; ajustesRestantes?: number; deExemplo?: boolean } = {}) {
  const dados = await dadosDeExemplo();
  const vista = render(<LinhaDoTempoTela dados={dados} ajustesRestantes={opcoes.ajustesRestantes ?? 3} pedirMudanca={opcoes.pedirMudanca ?? DISPONIVEL} deExemplo={opcoes.deExemplo ?? true} />);
  return { dados, ...vista };
}

/** Os botões dos trechos na faixa de cortes, na ordem. */
function trechos() {
  return screen.getAllByRole("button", { name: /^Trecho \d+: Vídeo \d+, de / });
}

/** Leva a linha vertical para o segundo dado, pelo controle ao lado do play. */
function levarAgulha(segundos: number) {
  fireEvent.change(screen.getByRole("slider", { name: t.reprodutor.posicao }), { target: { value: String(segundos) } });
}

function ferramenta(nome: string) {
  return screen.getByRole("button", { name: nome });
}

/** O botão apagado por `aria-disabled` (continua no teclado e no leitor de tela). */
function apagado(botao: HTMLElement): boolean {
  return botao.getAttribute("aria-disabled") === "true";
}

beforeEach(() => {
  for (const m of Object.values(mocks)) m.mockReset();
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe("a tela cheia", () => {
  it("mostra a prévia, as três faixas, o controle da linha vertical e as seis ferramentas, com o primeiro trecho escolhido", async () => {
    const { dados } = await abrir();
    expect(screen.getByRole("heading", { level: 1, name: t.titulo })).toBeTruthy();
    expect(screen.getByRole("img", { name: /^Prévia no segundo 0: Vídeo 1/ })).toBeTruthy();
    expect(screen.getByRole("group", { name: t.trilhas.grupo })).toBeTruthy();
    const botoes = trechos();
    expect(botoes).toHaveLength(dados.linha.clipes.length);
    expect(botoes[0].getAttribute("aria-pressed")).toBe("true");
    expect(botoes[1].getAttribute("aria-pressed")).toBe("false");
    const grade = screen.getByRole("group", { name: t.ferramentas.grupo });
    for (const nome of [t.ferramentas.cortar, t.ferramentas.aparar, t.ferramentas.apagar, t.ferramentas.mover, t.ferramentas.legenda, t.ferramentas.som]) {
      expect(within(grade).getByRole("button", { name: nome })).toBeTruthy();
    }
    expect(screen.getByRole("slider", { name: t.reprodutor.posicao }).getAttribute("aria-valuetext")).toMatch(/^0:00 de /);
  });

  it("cobre a barra de abas: a camada leva o gancho que esconde a barra", async () => {
    await abrir();
    expect(document.querySelector("[data-barra-acoes-propria]")).toBeTruthy();
  });

  it("desfazer e refazer começam apagados, e Concluir é o único botão principal do topo", async () => {
    await abrir();
    expect(apagado(screen.getByRole("button", { name: t.reprodutor.desfazer }))).toBe(true);
    expect(apagado(screen.getByRole("button", { name: t.reprodutor.refazer }))).toBe(true);
    expect(screen.getAllByRole("button", { name: t.concluir })).toHaveLength(1);
  });
});

describe("escolher o trecho", () => {
  it("tocar num trecho o escolhe, mostra o nome dele e leva a linha vertical para dentro dele", async () => {
    const { dados } = await abrir();
    fireEvent.click(trechos()[1]);
    expect(trechos()[1].getAttribute("aria-pressed")).toBe("true");
    expect(trechos()[0].getAttribute("aria-pressed")).toBe("false");
    const numero = dados.linha.fontes.find((f) => f.id === dados.linha.clipes[1].fonte)!.numero;
    expect(screen.getByRole("heading", { name: t.ferramentas.nome(2, numero) })).toBeTruthy();
  });

  it("os botões Trecho anterior e Trecho seguinte andam um a um, e o primeiro não tem anterior", async () => {
    await abrir();
    expect(apagado(screen.getByRole("button", { name: t.ferramentas.anterior }))).toBe(true);
    fireEvent.click(screen.getByRole("button", { name: t.ferramentas.seguinte }));
    expect(trechos()[1].getAttribute("aria-pressed")).toBe("true");
    fireEvent.click(screen.getByRole("button", { name: t.ferramentas.anterior }));
    expect(trechos()[0].getAttribute("aria-pressed")).toBe("true");
  });
});

describe("cortar, apagar e desfazer", () => {
  it("cortar começa apagado, com o motivo escrito, e só acende com a linha vertical a pelo menos 1 segundo de cada ponta", async () => {
    const { dados } = await abrir();
    expect(apagado(ferramenta(t.ferramentas.cortar))).toBe(true);
    expect(screen.getByText(new RegExp(t.ferramentas.semCorte.slice(0, 30)))).toBeTruthy();
    const primeiro = dados.linha.clipes[0];
    const duracao = primeiro.saida - primeiro.entrada;
    expect(duracao).toBeGreaterThanOrEqual(3);
    levarAgulha(Math.floor(duracao / 2));
    expect(apagado(ferramenta(t.ferramentas.cortar))).toBe(false);
    expect(screen.getByText(t.ferramentas.notaDoCorte, { exact: false })).toBeTruthy();
  });

  it("cortar divide o trecho em dois, avisa, e desfazer e refazer andam para os dois lados", async () => {
    const { dados } = await abrir();
    const antes = dados.linha.clipes.length;
    const primeiro = dados.linha.clipes[0];
    levarAgulha(Math.floor((primeiro.saida - primeiro.entrada) / 2));
    fireEvent.click(ferramenta(t.ferramentas.cortar));
    expect(trechos()).toHaveLength(antes + 1);
    expect(screen.getByText(t.avisos.cortado)).toBeTruthy();
    expect(apagado(screen.getByRole("button", { name: t.reprodutor.desfazer }))).toBe(false);

    fireEvent.click(screen.getByRole("button", { name: t.reprodutor.desfazer }));
    expect(trechos()).toHaveLength(antes);
    expect(apagado(screen.getByRole("button", { name: t.reprodutor.refazer }))).toBe(false);

    fireEvent.click(screen.getByRole("button", { name: t.reprodutor.refazer }));
    expect(trechos()).toHaveLength(antes + 1);
  });

  it("apagar tira o trecho escolhido, avisa que dá para desfazer, e a linha fica com um trecho a menos", async () => {
    const { dados } = await abrir();
    fireEvent.click(trechos()[1]);
    fireEvent.click(ferramenta(t.ferramentas.apagar));
    expect(trechos()).toHaveLength(dados.linha.clipes.length - 1);
    expect(screen.getByText(t.avisos.apagado)).toBeTruthy();
  });
});

describe("aparar", () => {
  it("abre o painel, tira meio segundo do fim e mostra o fim novo no relógio fino, e Pronto volta para as ferramentas", async () => {
    const { dados } = await abrir();
    fireEvent.click(ferramenta(t.ferramentas.aparar));
    expect(screen.getByRole("heading", { name: t.aparar.titulo(1) })).toBeTruthy();
    const primeiro = dados.linha.clipes[0];
    const duracao = primeiro.saida - primeiro.entrada;
    // O primeiro trecho começa na linha em 0: o fim dele, na linha, é a duração.
    expect(screen.getByText(relogioFino(duracao))).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: t.aparar.tirarNoFim }));
    expect(screen.getByText(relogioFino(duracao - 0.5))).toBeTruthy();
    expect(screen.getByText(t.aparar.ajuda(String(duracao - 0.5).replace(".", ",")))).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: t.ferramentas.pronto }));
    expect(screen.getByRole("group", { name: t.ferramentas.grupo })).toBeTruthy();
  });

  it("pôr de volta no começo anda de meio em meio segundo até acabar o vídeo de antes, e então fica apagado e diz por quê", async () => {
    const { dados } = await abrir();
    fireEvent.click(ferramenta(t.ferramentas.aparar));
    const cliques = Math.round(dados.linha.clipes[0].entrada / 0.5);
    expect(cliques).toBeGreaterThan(0);
    for (let i = 0; i < cliques; i++) {
      expect(apagado(screen.getByRole("button", { name: t.aparar.voltarNoComeco }))).toBe(false);
      fireEvent.click(screen.getByRole("button", { name: t.aparar.voltarNoComeco }));
    }
    expect(apagado(screen.getByRole("button", { name: t.aparar.voltarNoComeco }))).toBe(true);
    expect(screen.getByText(t.aparar.semMaisAntes)).toBeTruthy();
  });

  it("a alça do trecho escolhido abre o Aparar", async () => {
    await abrir();
    fireEvent.click(screen.getByRole("button", { name: t.trilhas.aparaOComeco }));
    expect(screen.getByRole("heading", { name: t.aparar.titulo(1) })).toBeTruthy();
  });
});

describe("mover", () => {
  it("o primeiro trecho não vai mais para o começo; o segundo troca de lugar com o primeiro", async () => {
    const { dados } = await abrir();
    fireEvent.click(ferramenta(t.ferramentas.mover));
    expect(apagado(screen.getByRole("button", { name: t.mover.paraOComeco }))).toBe(true);
    expect(screen.getByText(t.ferramentas.primeiro)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: t.ferramentas.pronto }));

    fireEvent.click(trechos()[1]);
    fireEvent.click(ferramenta(t.ferramentas.mover));
    fireEvent.click(screen.getByRole("button", { name: t.mover.paraOComeco }));
    const fonteDoSegundo = dados.linha.fontes.find((f) => f.id === dados.linha.clipes[1].fonte)!.numero;
    expect(trechos()[0].getAttribute("aria-label")).toContain(`Vídeo ${fonteDoSegundo},`);
    expect(trechos()[0].getAttribute("aria-pressed")).toBe("true");
  });
});

describe("a legenda", () => {
  it("o botão Salvar só acende quando o texto muda, e o texto novo vai para o bloco da faixa de legenda", async () => {
    await abrir();
    fireEvent.click(ferramenta(t.ferramentas.legenda));
    const salvar = screen.getByRole("button", { name: t.legendaDoTrecho.salvar });
    expect(apagado(salvar)).toBe(true);
    expect(screen.getByText(t.legendaDoTrecho.motivoDeSalvar)).toBeTruthy();
    fireEvent.change(screen.getByLabelText(t.legendaDoTrecho.rotulo), { target: { value: "Texto novo" } });
    expect(apagado(screen.getByRole("button", { name: t.legendaDoTrecho.salvar }))).toBe(false);
    fireEvent.click(screen.getByRole("button", { name: t.legendaDoTrecho.salvar }));
    expect(screen.getByRole("button", { name: t.trilhas.blocoDaLegenda(1, "Texto novo") })).toBeTruthy();
  });

  it("tirar a legenda esvazia o trecho e avisa", async () => {
    await abrir();
    fireEvent.click(ferramenta(t.ferramentas.legenda));
    fireEvent.click(screen.getByRole("button", { name: t.legendaDoTrecho.tirar }));
    expect(screen.getByText(t.avisos.legendaTirada)).toBeTruthy();
    expect(apagado(screen.getByRole("button", { name: t.legendaDoTrecho.tirar }))).toBe(true);
  });

  it("o texto passa da prévia: cor, tamanho e posição vão para a legenda que se vê na prévia", async () => {
    const { dados } = await abrir();
    fireEvent.click(ferramenta(t.ferramentas.legenda));
    fireEvent.click(screen.getByRole("button", { name: t.legendaDoTrecho.cores.lima }));
    const fala = within(screen.getByRole("img", { name: /^Prévia no segundo/ })).getByText(dados.linha.clipes[0].legenda);
    expect(fala.style.color).toBe("rgb(212, 255, 58)");
    expect(screen.getByRole("button", { name: t.legendaDoTrecho.cores.lima }).getAttribute("aria-pressed")).toBe("true");
    expect(screen.getByRole("button", { name: t.legendaDoTrecho.cores.branco }).getAttribute("aria-pressed")).toBe("false");
    fireEvent.click(screen.getByRole("button", { name: t.legendaDoTrecho.maior }));
    expect(screen.getByText(t.legendaDoTrecho.niveis.g)).toBeTruthy();
    expect(apagado(screen.getByRole("button", { name: t.legendaDoTrecho.maior }))).toBe(true);
    fireEvent.click(screen.getByRole("switch", { name: t.legendaDoTrecho.maiusculas }));
    expect(screen.getByRole("switch", { name: t.legendaDoTrecho.maiusculas }).getAttribute("aria-checked")).toBe("true");
  });
});

describe("o som", () => {
  it("desligar o som do trecho apaga o volume; o trecho de um vídeo sem som só diz que não tem som", async () => {
    const { dados } = await abrir();
    fireEvent.click(ferramenta(t.ferramentas.som));
    const chave = screen.getByRole("switch", { name: t.som.chave });
    expect(chave.getAttribute("aria-checked")).toBe("true");
    const volume = screen.getByRole("slider", { name: t.som.volume }) as HTMLInputElement;
    expect(volume.disabled).toBe(false);
    fireEvent.click(chave);
    expect(screen.getByRole("switch", { name: t.som.chave }).getAttribute("aria-checked")).toBe("false");
    expect((screen.getByRole("slider", { name: t.som.volume }) as HTMLInputElement).disabled).toBe(true);
    fireEvent.click(screen.getByRole("button", { name: t.ferramentas.pronto }));

    const semAudio = dados.linha.clipes.findIndex((c) => dados.linha.fontes.find((f) => f.id === c.fonte)?.temAudio === false);
    expect(semAudio).toBeGreaterThanOrEqual(0);
    fireEvent.click(trechos()[semAudio]);
    fireEvent.click(ferramenta(t.ferramentas.som));
    expect(screen.getByText(t.som.semSom)).toBeTruthy();
    expect(screen.queryByRole("switch", { name: t.som.chave })).toBeNull();
  });

  it("arrastar o volume é UM passo só para o desfazer", async () => {
    await abrir();
    fireEvent.click(ferramenta(t.ferramentas.som));
    const volume = screen.getByRole("slider", { name: t.som.volume });
    fireEvent.change(volume, { target: { value: "80" } });
    fireEvent.change(screen.getByRole("slider", { name: t.som.volume }), { target: { value: "60" } });
    fireEvent.keyUp(screen.getByRole("slider", { name: t.som.volume }));
    fireEvent.click(screen.getByRole("button", { name: t.reprodutor.desfazer }));
    expect((screen.getByRole("slider", { name: t.som.volume }) as HTMLInputElement).value).toBe("100");
    expect(apagado(screen.getByRole("button", { name: t.reprodutor.desfazer }))).toBe(true);
  });
});

describe("o zoom e a reprodução", () => {
  it("aproximar alarga os trechos e o botão apaga no último nível; afastar volta", async () => {
    await abrir();
    const largura = () => Number.parseFloat(trechos()[0].parentElement!.style.width);
    const antes = largura();
    fireEvent.click(screen.getByRole("button", { name: t.trilhas.aproximar }));
    expect(largura()).toBeGreaterThan(antes);
    fireEvent.click(screen.getByRole("button", { name: t.trilhas.aproximar }));
    fireEvent.click(screen.getByRole("button", { name: t.trilhas.aproximar }));
    expect(apagado(screen.getByRole("button", { name: t.trilhas.aproximar }))).toBe(true);
    fireEvent.click(screen.getByRole("button", { name: t.trilhas.afastar }));
    expect(apagado(screen.getByRole("button", { name: t.trilhas.aproximar }))).toBe(false);
  });

  it("tocar anda a linha vertical, o botão vira Pausar, e pausar para", async () => {
    vi.useFakeTimers();
    await abrir();
    fireEvent.click(screen.getByRole("button", { name: t.reprodutor.tocar }));
    await act(async () => {
      await vi.advanceTimersByTimeAsync(2000);
    });
    expect(screen.getByRole("slider", { name: t.reprodutor.posicao }).getAttribute("aria-valuetext")).toMatch(/^0:02 de /);
    fireEvent.click(screen.getByRole("button", { name: t.reprodutor.pausar }));
    await act(async () => {
      await vi.advanceTimersByTimeAsync(2000);
    });
    expect(screen.getByRole("slider", { name: t.reprodutor.posicao }).getAttribute("aria-valuetext")).toMatch(/^0:02 de /);
    expect(screen.getByRole("button", { name: t.reprodutor.tocar })).toBeTruthy();
  });
});

describe("sair da tela", () => {
  it("sem ter mexido em nada, Voltar é um link para o vídeo e Concluir só volta, sem gravar", async () => {
    await abrir();
    expect(screen.getByRole("link", { name: t.voltar }).getAttribute("href")).toBe("/edicao/ex-1-3");
    fireEvent.click(screen.getByRole("button", { name: t.concluir }));
    await waitFor(() => expect(mocks.replace).toHaveBeenCalledWith("/edicao/ex-1-3"));
    expect(mocks.salvarLinhaAction).not.toHaveBeenCalled();
  });

  it("depois de mexer, Voltar pergunta antes, e descartar volta para o vídeo sem gravar nada", async () => {
    await abrir();
    fireEvent.click(screen.getByRole("button", { name: t.ferramentas.legenda }));
    fireEvent.click(screen.getByRole("switch", { name: t.legendaDoTrecho.maiusculas }));
    fireEvent.click(screen.getByRole("button", { name: t.voltar }));
    expect(await screen.findByText(t.descartar.texto)).toBeTruthy();
    expect(mocks.replace).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: t.descartar.descartar }));
    await waitFor(() => expect(mocks.replace).toHaveBeenCalledWith("/edicao/ex-1-3"), { timeout: 5000 });
    expect(mocks.salvarLinhaAction).not.toHaveBeenCalled();
  });

  it("Concluir depois de mexer grava a linha com a revisão que leu e volta para o vídeo", async () => {
    mocks.salvarLinhaAction.mockResolvedValue({ ok: true, dado: {} });
    const { dados } = await abrir();
    fireEvent.click(ferramenta(t.ferramentas.legenda));
    fireEvent.click(screen.getByRole("switch", { name: t.legendaDoTrecho.maiusculas }));
    fireEvent.click(screen.getByRole("button", { name: t.concluir }));
    await waitFor(() => expect(mocks.salvarLinhaAction).toHaveBeenCalledTimes(1));
    const [id, linha, revisao] = mocks.salvarLinhaAction.mock.calls[0];
    expect(id).toBe("ex-1-3");
    expect(revisao).toBe(dados.revisao);
    expect(linha.estiloDaLegenda.caixaAlta).toBe(true);
    expect(linha.clipes).toHaveLength(dados.linha.clipes.length);
    await waitFor(() => expect(mocks.replace).toHaveBeenCalledWith("/edicao/ex-1-3"));
  });

  it("se o servidor diz que a edição mudou, a tela explica, mantém o que a pessoa fez e oferece abrir de novo", async () => {
    mocks.salvarLinhaAction.mockResolvedValue({ ok: false, erro: "A edição deste vídeo mudou enquanto você mexia. Abra a linha do tempo de novo para ver a versão nova.", codigo: "linha-mudou" });
    await abrir();
    fireEvent.click(ferramenta(t.ferramentas.legenda));
    fireEvent.click(screen.getByRole("switch", { name: t.legendaDoTrecho.maiusculas }));
    fireEvent.click(screen.getByRole("button", { name: t.concluir }));
    expect(await screen.findByRole("alert")).toBeTruthy();
    expect(screen.getByText(/A edição deste vídeo mudou/)).toBeTruthy();
    expect(mocks.replace).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: t.abrirDeNovo }));
    expect(mocks.refresh).toHaveBeenCalledTimes(1);
  });

  it("se a rede cai ao concluir, a tela diz e o botão volta a funcionar", async () => {
    mocks.salvarLinhaAction.mockRejectedValue(new Error("rede"));
    await abrir();
    fireEvent.click(ferramenta(t.ferramentas.legenda));
    fireEvent.click(screen.getByRole("switch", { name: t.legendaDoTrecho.maiusculas }));
    fireEvent.click(screen.getByRole("button", { name: t.concluir }));
    expect(await screen.findByText(textosEdicaoAba.entrega.semConexao)).toBeTruthy();
    expect((screen.getByRole("button", { name: t.concluir }) as HTMLButtonElement).disabled).toBe(false);
  });
});

describe("o pedido por texto", () => {
  it("abre a folha, avisa que o que foi mexido e não concluído não vale, e manda o pedido para o servidor", async () => {
    mocks.pedirMudancaAction.mockResolvedValue({ ok: true, dado: {} });
    await abrir();
    fireEvent.click(ferramenta(t.ferramentas.legenda));
    fireEvent.click(screen.getByRole("switch", { name: t.legendaDoTrecho.maiusculas }));
    fireEvent.click(screen.getByRole("button", { name: t.pedirMudanca }));
    expect(await screen.findByText(t.pedirComMudancas)).toBeTruthy();
    fireEvent.change(screen.getByLabelText(textosEdicaoAba.pedir.rotulo), { target: { value: "Tirar o começo" } });
    fireEvent.click(screen.getByRole("button", { name: textosEdicaoAba.pedir.enviar }));
    await waitFor(() => expect(mocks.pedirMudancaAction).toHaveBeenCalledWith("ex-1-3", "Tirar o começo"));
    await waitFor(() => expect(mocks.replace).toHaveBeenCalledWith("/edicao/ex-1-3"), { timeout: 5000 });
  });

  it.each([
    ["no modo exemplo, o pedido é só escrito: sem o botão de falar", true, 0],
    ["fora do exemplo, o pedido também pode ser falado", false, 1],
  ])("%s", async (_nome, deExemplo, botoesDeFalar) => {
    await abrir({ deExemplo });
    fireEvent.click(screen.getByRole("button", { name: t.pedirMudanca }));
    expect(await screen.findByLabelText(textosEdicaoAba.pedir.rotulo)).toBeTruthy();
    expect(screen.queryAllByRole("button", { name: textosComuns.campoComFala.falar })).toHaveLength(botoesDeFalar);
  });

  it("sem ter mexido, a folha não leva o aviso", async () => {
    await abrir();
    fireEvent.click(screen.getByRole("button", { name: t.pedirMudanca }));
    await screen.findByRole("button", { name: textosEdicaoAba.pedir.enviar });
    expect(screen.queryByText(t.pedirComMudancas)).toBeNull();
  });

  it("sem ajustes sobrando, o botão fica apagado com o motivo escrito", async () => {
    await abrir({ pedirMudanca: { disponivel: false, motivo: "ajustes-esgotados" }, ajustesRestantes: 0 });
    expect(apagado(screen.getByRole("button", { name: t.pedirMudanca }))).toBe(true);
    expect(screen.getByText(frasesDeIndisponivel["ajustes-esgotados"])).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: t.pedirMudanca }));
    expect(screen.queryByRole("button", { name: textosEdicaoAba.pedir.enviar })).toBeNull();
  });
});
