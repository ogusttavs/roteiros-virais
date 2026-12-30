/**
 * A tela de um vídeo (Espera, Entrega e "não deu"), com os dados de exemplo do serviço de mentira: o que cada estado mostra, o que cada botão chama e o que acontece quando o servidor muda o estado enquanto
 * a pessoa olha. As ações do servidor são trocadas por funções de teste; o que é provado aqui é a tela.
 */
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { Possibilidade, VideoCompleto } from "@/servicos/edicao-aba/contrato";
import { criarServicoDeExemplo } from "@/servicos/edicao-aba/exemplo";
import { textosComuns } from "@/textos/comuns";
import { fraseDaEdicao } from "@/textos/edicao";
import { frasesDeIndisponivel, textosEdicaoAba } from "@/textos/edicao-aba";

const mocks = vi.hoisted(() => ({
  replace: vi.fn(),
  refresh: vi.fn(),
  push: vi.fn(),
  lerVideoAction: vi.fn(),
  aprovarAction: vi.fn(),
  cancelarAction: vi.fn(),
  pedirMudancaAction: vi.fn(),
  postarAction: vi.fn(),
}));

vi.mock("next/navigation", async (original) => ({
  ...(await original<typeof import("next/navigation")>()),
  useRouter: () => ({ replace: mocks.replace, refresh: mocks.refresh, push: mocks.push }),
  usePathname: () => "/edicao/x",
  useSearchParams: () => new URLSearchParams(),
}));
vi.mock("../acoes", () => ({
  lerVideoAction: (...args: unknown[]) => mocks.lerVideoAction(...args),
  aprovarAction: (...args: unknown[]) => mocks.aprovarAction(...args),
  cancelarAction: (...args: unknown[]) => mocks.cancelarAction(...args),
  pedirMudancaAction: (...args: unknown[]) => mocks.pedirMudancaAction(...args),
  postarAction: (...args: unknown[]) => mocks.postarAction(...args),
}));

import { VideoTela } from "./VideoTela";

const MARCA = 1;
const AVISO_DISPONIVEL: Possibilidade = { disponivel: true };

/** Os oito vídeos de exemplo: 1 enviando, 2 escolhendo, 3 para ver, 4 não deu, 5 e 6 prontos, 7 e 8 postados. */
async function exemplo(n: number): Promise<VideoCompleto> {
  const servico = criarServicoDeExemplo({ agora: () => Date.parse("2026-12-14T15:00:00.000Z") });
  const video = await servico.obter(MARCA, `ex-${MARCA}-${n}`);
  if (!video) throw new Error(`o vídeo de exemplo ${n} não existe`);
  return video;
}

function abrir(video: VideoCompleto, avisoNoCelular: Possibilidade = { disponivel: false, motivo: "ainda-nao-ligado" }, deExemplo = true) {
  return render(<VideoTela inicial={{ video }} avisoNoCelular={avisoNoCelular} deExemplo={deExemplo} />);
}

beforeEach(() => {
  // A tela só pergunta de novo com a aba à vista; o jsdom pode dizer que ela está escondida.
  Object.defineProperty(document, "hidden", { configurable: true, get: () => false });
  mocks.lerVideoAction.mockReset();
  mocks.aprovarAction.mockReset();
  mocks.cancelarAction.mockReset();
  mocks.pedirMudancaAction.mockReset();
  mocks.postarAction.mockReset();
  mocks.replace.mockReset();
  mocks.refresh.mockReset();
  mocks.push.mockReset();
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe("a Espera", () => {
  it("enquanto envia, a primeira etapa é a de agora, com o andamento e o botão de cancelar o envio", async () => {
    abrir(await exemplo(1));
    const t = textosEdicaoAba.espera;
    expect(screen.getByRole("heading", { level: 1, name: "Bastidores do consultório" })).toBeTruthy();
    const etapas = screen.getByRole("list", { name: t.etapas });
    const itens = within(etapas).getAllByRole("listitem");
    expect(itens).toHaveLength(4);
    expect(itens[0].getAttribute("aria-current")).toBe("step");
    expect(itens[1].getAttribute("aria-current")).toBeNull();
    expect(screen.getByText(t.enviandoDetalhe(1, 1, 63))).toBeTruthy();
    expect(screen.getByRole("progressbar", { name: t.progressoDoEnvio(1) })).toBeTruthy();
    expect(screen.getByRole("button", { name: t.cancelarEnvio })).toBeTruthy();
  });

  // O servidor de verdade não conta o que chegou: um vídeo "enviando" vem sem andamento. E esta tela nunca envia (o envio é da folha "Novo vídeo", que aborta ao sair), então ela só pode dizer o que é certo.
  it("sem andamento do servidor, não finge uma barra, diz como saber se o envio parou e deixa cancelar", async () => {
    abrir({ ...(await exemplo(1)), progresso: null });
    expect(screen.queryByRole("progressbar")).toBeNull();
    expect(screen.queryByText(/1 de 1/)).toBeNull();
    expect(screen.queryByText("Deixe esta tela aberta até o envio terminar.")).toBeNull();
    expect(screen.getByText(/o envio parou: cancele e envie de novo/)).toBeTruthy();
    expect(screen.getByText(/deixe aquela tela aberta/)).toBeTruthy();
    expect(screen.getByRole("button", { name: textosEdicaoAba.espera.cancelarEnvio })).toBeTruthy();
  });

  it("com um vídeo só, fala no singular", async () => {
    abrir(await exemplo(1));
    expect(screen.getByText("Enviando seu vídeo")).toBeTruthy();
    expect(screen.queryByText("Enviando seus vídeos")).toBeNull();
    expect(screen.getByText("Enviando o vídeo, 63%")).toBeTruthy();
    expect(screen.getByRole("progressbar", { name: "Envio do vídeo" })).toBeTruthy();
  });

  it("depois de chegar, um vídeo só continua no singular", async () => {
    const tres = await exemplo(2);
    abrir({ ...tres, quantidadeDeVideos: 1 });
    expect(screen.getByText("Seu vídeo chegou")).toBeTruthy();
    expect(screen.queryByText("Seus vídeos chegaram")).toBeNull();
  });

  it("depois de pedir uma mudança, um vídeo só continua no singular", async () => {
    abrir({ ...(await exemplo(3)), quantidadeDeVideos: 1, estado: "editando", etapa: "refazendo", pedido: { texto: "Tirar o começo", feito: null, manual: false } });
    expect(screen.getByText("Seu vídeo já está aqui")).toBeTruthy();
    expect(screen.queryByText("Seus vídeos já estão aqui")).toBeNull();
  });

  it("com vários vídeos, fala no plural e diz em qual está", async () => {
    abrir({ ...(await exemplo(1)), quantidadeDeVideos: 3 });
    expect(screen.getByText("Enviando seus vídeos")).toBeTruthy();
    expect(screen.getByText("Enviando o vídeo 2 de 3, 63%")).toBeTruthy();
    expect(screen.getByRole("progressbar", { name: "Envio dos vídeos" })).toBeTruthy();
  });

  it("cancelar o envio chama o servidor e volta para a lista", async () => {
    mocks.cancelarAction.mockResolvedValue({ ok: true, dado: null });
    abrir(await exemplo(1));
    fireEvent.click(screen.getByRole("button", { name: textosEdicaoAba.espera.cancelarEnvio }));
    await waitFor(() => expect(mocks.replace).toHaveBeenCalledWith("/edicao"));
    expect(mocks.cancelarAction).toHaveBeenCalledWith("ex-1-1");
  });

  it("se o contrato diz que cancelar não dá (o vídeo já passou do envio), o botão de cancelar não aparece", async () => {
    const enviando = await exemplo(1);
    abrir({ ...enviando, acoes: { ...enviando.acoes, cancelar: { disponivel: false, motivo: "ainda-nao-ligado" } } });
    expect(screen.getByRole("progressbar", { name: textosEdicaoAba.espera.progressoDoEnvio(1) })).toBeTruthy();
    expect(screen.queryByRole("button", { name: textosEdicaoAba.espera.cancelarEnvio })).toBeNull();
  });

  it("se o servidor não deixa cancelar, diz o motivo e fica na tela", async () => {
    mocks.cancelarAction.mockResolvedValue({ ok: false, erro: "Este vídeo não está mais sendo enviado." });
    abrir(await exemplo(1));
    fireEvent.click(screen.getByRole("button", { name: textosEdicaoAba.espera.cancelarEnvio }));
    expect(await screen.findByText("Este vídeo não está mais sendo enviado.")).toBeTruthy();
    expect(mocks.replace).not.toHaveBeenCalled();
  });

  it("escolhendo os cortes: três etapas feitas ou de agora, a tira vazia e as saídas calmas enquanto espera", async () => {
    abrir(await exemplo(2));
    const t = textosEdicaoAba.espera;
    const itens = within(screen.getByRole("list", { name: t.etapas })).getAllByRole("listitem");
    expect(itens[2].getAttribute("aria-current")).toBe("step");
    expect(within(itens[0]).getByText(t.lista(3)[0].feito)).toBeTruthy();
    expect(screen.getByText(t.plano.vazio)).toBeTruthy();
    expect(screen.getByRole("link", { name: new RegExp(t.enquantoIsso.roteiro.nome) }).getAttribute("href")).toBe("/hoje");
    expect(screen.getByRole("link", { name: new RegExp(t.enquantoIsso.outro.nome) }).getAttribute("href")).toBe("/edicao?novo=1");
  });

  it("o aviso no celular fica apagado, com o motivo escrito, enquanto o serviço não liga", async () => {
    abrir(await exemplo(2));
    const chave = screen.getByRole("switch", { name: textosEdicaoAba.espera.enquantoIsso.avisar.nome });
    expect((chave as HTMLButtonElement).disabled).toBe(true);
    expect(screen.getByText(frasesDeIndisponivel["ainda-nao-ligado"])).toBeTruthy();
  });

  it("com o aviso no celular disponível, a chave liga e desliga", async () => {
    abrir(await exemplo(2), AVISO_DISPONIVEL);
    const chave = screen.getByRole("switch", { name: textosEdicaoAba.espera.enquantoIsso.avisar.nome });
    expect(chave.getAttribute("aria-checked")).toBe("false");
    fireEvent.click(chave);
    expect(chave.getAttribute("aria-checked")).toBe("true");
  });

  it("quando a prévia fica pronta com a pessoa olhando, a tela avisa e espera o toque em Ver a prévia, sem pular sozinha", async () => {
    vi.useFakeTimers();
    const espera = await exemplo(2);
    const previa = { ...(await exemplo(3)), id: espera.id, titulo: espera.titulo };
    mocks.lerVideoAction.mockResolvedValue({ ok: true, dado: { video: previa, agora: "2026-12-14T15:00:03.000Z" } });
    abrir(espera);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(3000);
    });
    expect(mocks.lerVideoAction).toHaveBeenCalledWith("ex-1-2");
    const t = textosEdicaoAba.espera.pronta;
    expect(screen.getAllByText(t.titulo).length).toBeGreaterThan(0);
    expect(screen.queryByRole("button", { name: textosEdicaoAba.entrega.aprovar })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: t.ver }));
    expect(screen.getByRole("button", { name: textosEdicaoAba.entrega.aprovar })).toBeTruthy();
  });

  it("depois de um pedido de mudança, a Espera volta com as três etapas curtas e mostra o pedido", async () => {
    const previa = await exemplo(3);
    abrir({ ...previa, estado: "editando", etapa: "refazendo", pedido: { texto: "Tirar o começo", feito: null, manual: false } });
    const t = textosEdicaoAba.espera;
    expect(within(screen.getByRole("list", { name: t.etapas })).getAllByRole("listitem")).toHaveLength(3);
    expect(screen.getByText(/Tirar o começo/)).toBeTruthy();
  });
});

describe("a Entrega", () => {
  it("a prévia: o plano de cortes, o que vale conferir e um só botão principal, Aprovar", async () => {
    abrir(await exemplo(3));
    const t = textosEdicaoAba.entrega;
    expect(screen.getByRole("heading", { level: 1, name: "Três erros ao escovar os dentes" })).toBeTruthy();
    expect(screen.getByText(t.cabeca.previa)).toBeTruthy();
    expect(screen.getByText(t.valeConferir)).toBeTruthy();
    expect(screen.getByRole("img", { name: /Plano de cortes/ })).toBeTruthy();
    expect((screen.getByRole("button", { name: t.aprovar }) as HTMLButtonElement).disabled).toBe(false);
    expect(screen.getByText(t.player.semArquivo)).toBeTruthy();
  });

  it("aprovar chama o servidor e mostra a montagem do vídeo final", async () => {
    const previa = await exemplo(3);
    mocks.aprovarAction.mockResolvedValue({ ok: true, dado: { ...previa, estado: "editando", etapa: "montando_final", progresso: 20 } });
    abrir(previa);
    fireEvent.click(screen.getByRole("button", { name: textosEdicaoAba.entrega.aprovar }));
    expect(await screen.findByText(textosEdicaoAba.entrega.montando.titulo(20))).toBeTruthy();
    expect(mocks.aprovarAction).toHaveBeenCalledWith("ex-1-3");
    expect(screen.getByRole("progressbar", { name: textosEdicaoAba.entrega.montando.progresso })).toBeTruthy();
  });

  it("se o servidor recusa aprovar, a frase aparece e a prévia continua", async () => {
    mocks.aprovarAction.mockResolvedValue({ ok: false, erro: "Este vídeo já foi aprovado." });
    abrir(await exemplo(3));
    fireEvent.click(screen.getByRole("button", { name: textosEdicaoAba.entrega.aprovar }));
    expect(await screen.findByText("Este vídeo já foi aprovado.")).toBeTruthy();
    expect(screen.getByRole("button", { name: textosEdicaoAba.entrega.aprovar })).toBeTruthy();
  });

  it("pedir uma mudança: o botão só acende com texto, e o pedido vai para o servidor com o texto limpo", async () => {
    const previa = await exemplo(3);
    mocks.pedirMudancaAction.mockResolvedValue({ ok: true, dado: { ...previa, estado: "editando", etapa: "refazendo", pedido: { texto: "Tirar o começo", feito: null, manual: false } } });
    abrir(previa);
    fireEvent.click(screen.getByRole("button", { name: new RegExp(textosEdicaoAba.entrega.caminhos.pedir.nome) }));
    const enviar = await screen.findByRole("button", { name: textosEdicaoAba.pedir.enviar });
    expect((enviar as HTMLButtonElement).disabled).toBe(true);
    expect(screen.getByText(textosEdicaoAba.pedir.semTexto)).toBeTruthy();
    fireEvent.change(screen.getByLabelText(textosEdicaoAba.pedir.rotulo), { target: { value: "  Tirar o começo  " } });
    expect((screen.getByRole("button", { name: textosEdicaoAba.pedir.enviar }) as HTMLButtonElement).disabled).toBe(false);
    fireEvent.click(screen.getByRole("button", { name: textosEdicaoAba.pedir.enviar }));
    await waitFor(() => expect(mocks.pedirMudancaAction).toHaveBeenCalledWith("ex-1-3", "Tirar o começo"));
    expect(await screen.findByText(textosEdicaoAba.espera.refazendo(3)[1].titulo)).toBeTruthy();
  });

  it("no modo exemplo, Pedir uma mudança é só escrito: sem o botão de falar e sem a ajuda mandar falar", async () => {
    abrir(await exemplo(3));
    const c = textosEdicaoAba.entrega.caminhos;
    expect(screen.getByText(c.pedir.ajudaSoEscrita)).toBeTruthy();
    expect(screen.queryByText(c.pedir.ajuda)).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: new RegExp(c.pedir.nome) }));
    expect(await screen.findByLabelText(textosEdicaoAba.pedir.rotulo)).toBeTruthy();
    expect(screen.queryByRole("button", { name: textosComuns.campoComFala.falar })).toBeNull();
  });

  it("fora do exemplo, Pedir uma mudança também pode ser falado, e a ajuda diz isso", async () => {
    abrir(await exemplo(3), undefined, false);
    const c = textosEdicaoAba.entrega.caminhos;
    expect(screen.getByText(c.pedir.ajuda)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: new RegExp(c.pedir.nome) }));
    expect(await screen.findByLabelText(textosEdicaoAba.pedir.rotulo)).toBeTruthy();
    expect(screen.getByRole("button", { name: textosComuns.campoComFala.falar })).toBeTruthy();
  });

  it("sem ajustes sobrando, o pedido fica apagado com o motivo escrito", async () => {
    const previa = await exemplo(3);
    abrir({ ...previa, ajustesRestantes: 0, acoes: { ...previa.acoes, pedirMudanca: { disponivel: false, motivo: "ajustes-esgotados" } } });
    const linha = screen.getByRole("button", { name: new RegExp(textosEdicaoAba.entrega.caminhos.pedir.nome) });
    expect(linha.getAttribute("aria-disabled")).toBe("true");
    expect(document.getElementById(linha.getAttribute("aria-describedby") ?? "")?.textContent).toBe(frasesDeIndisponivel["ajustes-esgotados"]);
    expect(screen.getByText(frasesDeIndisponivel["ajustes-esgotados"])).toBeTruthy();
    expect(screen.getByText(textosEdicaoAba.entrega.ajustes(0))).toBeTruthy();
  });

  it("se o contrato diz que aprovar não dá, o botão principal fica apagado com o motivo escrito e ligado a ele", async () => {
    const previa = await exemplo(3);
    abrir({ ...previa, acoes: { ...previa.acoes, aprovar: { disponivel: false, motivo: "limite-do-mes" } } });
    const aprovar = screen.getByRole("button", { name: textosEdicaoAba.entrega.aprovar }) as HTMLButtonElement;
    expect(aprovar.disabled).toBe(true);
    expect(document.getElementById(aprovar.getAttribute("aria-describedby") ?? "")?.textContent).toBe(frasesDeIndisponivel["limite-do-mes"]);
    fireEvent.click(aprovar);
    expect(mocks.aprovarAction).not.toHaveBeenCalled();
  });

  it("se o contrato diz que mexer na linha do tempo não dá, a linha deixa de ser um link, fica apagada e diz o motivo", async () => {
    const previa = await exemplo(3);
    abrir({ ...previa, acoes: { ...previa.acoes, mexerNaLinhaDoTempo: { disponivel: false, motivo: "ainda-nao-ligado" } } });
    expect(screen.queryByRole("link", { name: new RegExp(textosEdicaoAba.entrega.caminhos.linha.nome) })).toBeNull();
    const linha = screen.getByRole("button", { name: new RegExp(textosEdicaoAba.entrega.caminhos.linha.nome) });
    expect(linha.getAttribute("aria-disabled")).toBe("true");
    expect(document.getElementById(linha.getAttribute("aria-describedby") ?? "")?.textContent).toBe(frasesDeIndisponivel["ainda-nao-ligado"]);
  });

  it("a linha do tempo é um caminho de verdade, com o endereço do vídeo", async () => {
    abrir(await exemplo(3));
    const link = screen.getByRole("link", { name: new RegExp(textosEdicaoAba.entrega.caminhos.linha.nome) });
    expect(link.getAttribute("href")).toBe("/edicao/ex-1-3/linha-do-tempo");
  });

  it("pronto: publicar e baixar ficam apagados com o motivo enquanto o serviço do exemplo não liga", async () => {
    abrir(await exemplo(5));
    const t = textosEdicaoAba.entrega;
    expect(screen.getByText(t.cabeca.pronto)).toBeTruthy();
    expect((screen.getByRole("button", { name: t.pronto.publicar }) as HTMLButtonElement).disabled).toBe(true);
    expect((screen.getByRole("button", { name: t.pronto.baixar }) as HTMLButtonElement).disabled).toBe(true);
    expect(screen.getAllByText(frasesDeIndisponivel["ainda-nao-ligado"]).length).toBeGreaterThan(0);
    expect(screen.getByText(t.pronto.semMusica)).toBeTruthy();
  });

  it("pronto, com os arquivos: baixar o vídeo e a legenda são links de verdade, e tocar em baixar avisa", async () => {
    const pronto = await exemplo(5);
    abrir({
      ...pronto,
      finalUrl: "/arquivos/final.mp4",
      legendaUrl: "/arquivos/legenda.srt",
      acoes: { ...pronto.acoes, baixar: AVISO_DISPONIVEL, baixarLegenda: AVISO_DISPONIVEL },
    });
    const t = textosEdicaoAba.entrega;
    const video = screen.getByRole("link", { name: t.pronto.baixar });
    expect(video.getAttribute("href")).toBe("/arquivos/final.mp4");
    expect(screen.getByRole("link", { name: t.pronto.baixarLegenda }).getAttribute("href")).toBe("/arquivos/legenda.srt");
    // O jsdom tenta abrir o endereço de um link de verdade; aqui só interessa o aviso que a tela dá ao tocar.
    video.addEventListener("click", (evento) => evento.preventDefault());
    fireEvent.click(video);
    expect(screen.getByText(t.aviso.baixando)).toBeTruthy();
  });

  it("pronto, sem Instagram ligado e é isso que falta para publicar: baixar vira o botão principal e a tela manda ligar a conta", async () => {
    const pronto = await exemplo(5);
    abrir({ ...pronto, instagram: null, acoes: { ...pronto.acoes, postar: { disponivel: false, motivo: "instagram-nao-ligado" } } });
    const t = textosEdicaoAba.entrega;
    expect(screen.queryByRole("button", { name: t.pronto.publicar })).toBeNull();
    expect(screen.getByText(t.pronto.ligarInstagram)).toBeTruthy();
    expect(screen.getByRole("link", { name: t.pronto.irParaConta }).getAttribute("href")).toBe("/conta");
  });

  it("pronto, sem Instagram e com publicar pela aba indisponível: não manda ligar a conta, porque ligar não faria publicar", async () => {
    abrir({ ...(await exemplo(5)), instagram: null });
    const t = textosEdicaoAba.entrega;
    expect(screen.queryByText(t.pronto.ligarInstagram)).toBeNull();
    expect(screen.queryByRole("link", { name: t.pronto.irParaConta })).toBeNull();
    expect(screen.queryByRole("button", { name: t.pronto.publicar })).toBeNull();
    expect(screen.getByRole("button", { name: t.pronto.baixar })).toBeTruthy();
  });

  it("pronto, com publicar disponível: a folha de publicar abre na conta certa e manda o pedido", async () => {
    const pronto = await exemplo(5);
    mocks.postarAction.mockResolvedValue({ ok: true, dado: { ...pronto, estado: "postado", postadoEm: "2026-12-14T15:01:00.000Z" } });
    abrir({ ...pronto, acoes: { ...pronto.acoes, postar: AVISO_DISPONIVEL } });
    const t = textosEdicaoAba.publicar;
    fireEvent.click(screen.getByRole("button", { name: textosEdicaoAba.entrega.pronto.publicar }));
    expect(await screen.findByText(t.vaiSair("clinicamodelo"))).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: t.publicar }));
    await waitFor(() => expect(mocks.postarAction).toHaveBeenCalledWith("ex-1-5", { onde: "reels", legenda: pronto.legendaDoPost }));
    expect(await screen.findByText(textosEdicaoAba.entrega.cabeca.postado)).toBeTruthy();
  });

  it("o Story vai sem legenda", async () => {
    const pronto = await exemplo(5);
    mocks.postarAction.mockResolvedValue({ ok: false, erro: "O Instagram não aceitou agora." });
    abrir({ ...pronto, acoes: { ...pronto.acoes, postar: AVISO_DISPONIVEL } });
    const t = textosEdicaoAba.publicar;
    fireEvent.click(screen.getByRole("button", { name: textosEdicaoAba.entrega.pronto.publicar }));
    fireEvent.click(await screen.findByRole("button", { name: t.story }));
    expect(screen.queryByLabelText(t.legenda)).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: t.publicar }));
    await waitFor(() => expect(mocks.postarAction).toHaveBeenCalledWith("ex-1-5", { onde: "story", legenda: "" }));
    expect(await screen.findByText(t.naoSaiu)).toBeTruthy();
    expect(screen.getByText(/O Instagram não aceitou agora\./)).toBeTruthy();
  });

  it("postado no modo exemplo: não há link para o Instagram, porque a conta de mentira pode ser de outra pessoa", async () => {
    abrir(await exemplo(7));
    const t = textosEdicaoAba.entrega;
    expect(screen.getByText(t.cabeca.postado)).toBeTruthy();
    expect(screen.queryByRole("link", { name: new RegExp(t.postado.ver) })).toBeNull();
    expect(document.querySelector('a[href*="instagram.com"]')).toBeNull();
    expect(screen.getByRole("link", { name: t.novoVideo }).getAttribute("href")).toBe("/edicao?novo=1");
  });

  it("postado: abre o Instagram em outra aba com rel seguro, e oferece mandar outro vídeo", async () => {
    abrir(await exemplo(7), undefined, false);
    const t = textosEdicaoAba.entrega;
    expect(screen.getByText(t.cabeca.postado)).toBeTruthy();
    const ver = screen.getByRole("link", { name: new RegExp(t.postado.ver) });
    expect(ver.getAttribute("href")).toBe("https://www.instagram.com/clinicamodelo/");
    expect(ver.getAttribute("target")).toBe("_blank");
    expect(ver.getAttribute("rel")).toBe("noopener noreferrer");
    expect(screen.getByRole("link", { name: t.novoVideo }).getAttribute("href")).toBe("/edicao?novo=1");
  });

  it("montando o vídeo final: o andamento está escrito e a barra tem nome", async () => {
    const previa = await exemplo(3);
    abrir({ ...previa, estado: "editando", etapa: "montando_final", progresso: 40 });
    const t = textosEdicaoAba.entrega.montando;
    expect(screen.getByText(t.titulo(40))).toBeTruthy();
    expect(screen.getByRole("progressbar", { name: t.progresso })).toBeTruthy();
  });
});

describe("o vídeo que não deu", () => {
  it("diz o motivo com a frase da edição de hoje, até quando o vídeo fica guardado e o que fazer", async () => {
    abrir(await exemplo(4));
    const t = textosEdicaoAba.falha;
    expect(screen.getByRole("heading", { level: 1, name: "Antes e depois, sem exagero" })).toBeTruthy();
    expect(screen.getByText(t.titulo)).toBeTruthy();
    expect(screen.getByText(fraseDaEdicao("sem-som"))).toBeTruthy();
    expect(screen.getByRole("link", { name: t.enviarOutro }).getAttribute("href")).toBe("/edicao?novo=1");
    expect(screen.getByRole("link", { name: t.voltar }).getAttribute("href")).toBe("/edicao");
  });

  it("o vídeo que saiu do servidor diz isso e oferece enviar de novo", async () => {
    const falhou = await exemplo(4);
    abrir({ ...falhou, falha: "arquivo-saiu" });
    const t = textosEdicaoAba.falha.sairDoServidor;
    expect(screen.getByText(t.titulo)).toBeTruthy();
    expect(screen.getByRole("link", { name: t.enviarDeNovo }).getAttribute("href")).toBe("/edicao?novo=1");
  });
});

describe("sem internet, nada fica carregando", () => {
  const semRede = () => new TypeError("Failed to fetch");
  const botao = (nome: string | RegExp) => screen.getByRole("button", { name: nome }) as HTMLButtonElement;

  it("cancelar o envio: diz que não há conexão, o botão volta, e tentar de novo funciona", async () => {
    mocks.cancelarAction.mockRejectedValueOnce(semRede()).mockResolvedValue({ ok: true, dado: null });
    abrir(await exemplo(1));
    fireEvent.click(botao(textosEdicaoAba.espera.cancelarEnvio));

    expect(await screen.findByText(textosEdicaoAba.entrega.semConexao)).toBeTruthy();
    await waitFor(() => expect(botao(textosEdicaoAba.espera.cancelarEnvio).disabled).toBe(false));
    expect(mocks.replace).not.toHaveBeenCalled();

    fireEvent.click(botao(textosEdicaoAba.espera.cancelarEnvio));
    await waitFor(() => expect(mocks.replace).toHaveBeenCalledWith("/edicao"));
  });

  it("aprovar: a prévia continua e o botão volta", async () => {
    mocks.aprovarAction.mockRejectedValue(semRede());
    abrir(await exemplo(3));
    fireEvent.click(botao(textosEdicaoAba.entrega.aprovar));

    expect(await screen.findByText(textosEdicaoAba.entrega.semConexao)).toBeTruthy();
    await waitFor(() => expect(botao(textosEdicaoAba.entrega.aprovar).disabled).toBe(false));
  });

  it("um erro que não é de rede não vira \"sem conexão\"", async () => {
    mocks.aprovarAction.mockRejectedValue(new Error("quebrou no servidor"));
    abrir(await exemplo(3));
    fireEvent.click(botao(textosEdicaoAba.entrega.aprovar));

    expect(await screen.findByText(textosEdicaoAba.entrega.erroGenerico)).toBeTruthy();
    expect(screen.queryByText(textosEdicaoAba.entrega.semConexao)).toBeNull();
  });

  it("pedir uma mudança: o que foi escrito continua, e tentar de novo manda", async () => {
    const previa = await exemplo(3);
    mocks.pedirMudancaAction
      .mockRejectedValueOnce(semRede())
      .mockResolvedValue({ ok: true, dado: { ...previa, estado: "editando", etapa: "refazendo", pedido: { texto: "Tirar o começo", feito: null, manual: false } } });
    abrir(previa);
    fireEvent.click(botao(new RegExp(textosEdicaoAba.entrega.caminhos.pedir.nome)));
    fireEvent.change(await screen.findByLabelText(textosEdicaoAba.pedir.rotulo), { target: { value: "Tirar o começo" } });
    fireEvent.click(botao(textosEdicaoAba.pedir.enviar));

    expect(await screen.findByText(textosEdicaoAba.entrega.semConexao)).toBeTruthy();
    expect((screen.getByLabelText(textosEdicaoAba.pedir.rotulo) as HTMLTextAreaElement).value).toBe("Tirar o começo");
    await waitFor(() => expect(botao(textosEdicaoAba.pedir.enviar).disabled).toBe(false));

    fireEvent.click(botao(textosEdicaoAba.pedir.enviar));
    await waitFor(() => expect(mocks.pedirMudancaAction).toHaveBeenCalledTimes(2));
    expect(await screen.findByText(textosEdicaoAba.espera.refazendo(3)[1].titulo)).toBeTruthy();
  });
});
