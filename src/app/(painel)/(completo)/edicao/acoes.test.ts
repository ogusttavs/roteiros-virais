/**
 * As Server Actions da aba Edição são o portão de verdade: a tela só mostra botão, quem manda é a ação. Estes testes guardam o que o painel inteiro promete:
 *  - chave desligada: toda ação responde como se nada existisse e não toca em sessão, portão nem serviço;
 *  - "ver como": nenhuma ação passa (nem a de ler), antes de qualquer outra coisa;
 *  - cobrança: o portão roda antes de ler a sessão ou o serviço, e criar um vídeo gasta uma "edição";
 *  - a marca vem só da sessão: um vídeo de outra marca responde igual a um que não existe;
 *  - o que chega do navegador nunca é confiado (id, texto, pedido e linha tortos não chegam ao serviço).
 */
import { beforeEach, describe, expect, it, vi } from "vitest";

import type { LinhaDoTempo, ServicoDaAbaEdicao } from "@/servicos/edicao-aba/contrato";
import { criarServicoDeExemplo } from "@/servicos/edicao-aba/exemplo";
import { fraseDeRecusa } from "@/textos/edicao-aba";

const mocks = vi.hoisted(() => ({
  ordem: [] as string[],
  sessaoDoPainel: vi.fn(),
  recusaDoVerComo: vi.fn(),
  exigirAssinaturaValida: vi.fn(),
  clienteAtivoDoUsuario: vi.fn(),
  servicoDaAba: vi.fn(),
  revalidatePath: vi.fn(),
}));

vi.mock("next/cache", () => ({ revalidatePath: (...args: unknown[]) => mocks.revalidatePath(...args) }));
vi.mock("@/lib/ver-como", () => ({
  sessaoDoPainel: (...args: unknown[]) => mocks.sessaoDoPainel(...args),
  recusaDoVerComo: (...args: unknown[]) => mocks.recusaDoVerComo(...args),
}));
vi.mock("@/lib/portao-cobranca", () => ({ exigirAssinaturaValida: (...args: unknown[]) => mocks.exigirAssinaturaValida(...args) }));
vi.mock("@/servicos/clientes", () => ({ clienteAtivoDoUsuario: (...args: unknown[]) => mocks.clienteAtivoDoUsuario(...args) }));
vi.mock("@/servicos/edicao-aba", () => ({ servicoDaAba: () => mocks.servicoDaAba() }));

import {
  aprovarAction,
  cancelarAction,
  criarAction,
  lerVideoAction,
  listarAction,
  pedirMudancaAction,
  postarAction,
  salvarLinhaAction,
} from "./acoes";
import * as acoesDoModulo from "./acoes";

const MARCA_A = 11;
const MARCA_B = 22;
const AGORA = Date.parse("2026-12-14T15:00:00.000Z");

const PEDIDO_VALIDO = { videos: [{ nome: "gravacao.mp4", duracaoS: 30, bytes: 40_000_000 }], roteiroId: null, pedido: { jeito: "nada" } };

/** Com que marca a sessão fala. Muda de marca entre uma chamada e outra para provar o isolamento. */
let marcaDaSessao: number | null = MARCA_A;
let servico: ServicoDaAbaEdicao;

/**
 * Os argumentos de cada ação, que valeriam se a chave estivesse ligada. A LISTA das ações vem das exportações de `acoes.ts`, não é escrita à mão: uma ação nova sem a entrada dela aqui
 * reprova no typecheck (o tipo abaixo exige uma entrada para cada exportação) e no teste "toda ação exportada tem os argumentos dela".
 */
const ARGUMENTOS: { [Nome in keyof typeof acoesDoModulo]: Parameters<(typeof acoesDoModulo)[Nome]> } = {
  listarAction: [],
  lerVideoAction: ["ex-11-3"],
  criarAction: [PEDIDO_VALIDO],
  cancelarAction: ["ex-11-1"],
  aprovarAction: ["ex-11-3"],
  pedirMudancaAction: ["ex-11-3", "tirar o começo"],
  salvarLinhaAction: ["ex-11-3", {}, 1],
  postarAction: ["ex-11-5", { onde: "reels", legenda: "oi" }],
};

/** Todas as ações exportadas, chamadas cada uma com os argumentos dela. */
const TODAS: [string, () => Promise<unknown>][] = Object.entries(acoesDoModulo).map(([nome, acao]) => [
  nome,
  () => (acao as (...argumentos: unknown[]) => Promise<unknown>)(...(ARGUMENTOS[nome as keyof typeof acoesDoModulo] ?? [])),
]);

function nadaFoiTocado() {
  expect(mocks.recusaDoVerComo).not.toHaveBeenCalled();
  expect(mocks.sessaoDoPainel).not.toHaveBeenCalled();
  expect(mocks.exigirAssinaturaValida).not.toHaveBeenCalled();
  expect(mocks.clienteAtivoDoUsuario).not.toHaveBeenCalled();
  expect(mocks.servicoDaAba).not.toHaveBeenCalled();
  expect(mocks.revalidatePath).not.toHaveBeenCalled();
}

beforeEach(() => {
  vi.unstubAllEnvs();
  vi.stubEnv("EDICAO_ABA_ATIVA", "1");
  marcaDaSessao = MARCA_A;
  mocks.ordem.length = 0;
  for (const m of [mocks.sessaoDoPainel, mocks.recusaDoVerComo, mocks.exigirAssinaturaValida, mocks.clienteAtivoDoUsuario, mocks.servicoDaAba, mocks.revalidatePath]) m.mockReset();
  mocks.sessaoDoPainel.mockImplementation(async () => {
    mocks.ordem.push("sessao");
    return { user: { id: "pessoa-1" }, verComo: null };
  });
  mocks.recusaDoVerComo.mockImplementation(async () => {
    mocks.ordem.push("ver-como");
    return null;
  });
  mocks.exigirAssinaturaValida.mockImplementation(async () => {
    mocks.ordem.push("portao");
  });
  mocks.clienteAtivoDoUsuario.mockImplementation(async () => (marcaDaSessao === null ? null : { id: marcaDaSessao }));
  servico = criarServicoDeExemplo({ agora: () => AGORA });
  mocks.servicoDaAba.mockImplementation(() => {
    mocks.ordem.push("servico");
    return servico;
  });
});

describe("a lista das ações", () => {
  it("toda ação exportada tem os argumentos dela, e entra em todos os testes de portão", () => {
    expect(Object.keys(ARGUMENTOS).sort()).toEqual(Object.keys(acoesDoModulo).sort());
    expect(TODAS.map(([nome]) => nome).sort()).toEqual(Object.keys(acoesDoModulo).sort());
    expect(TODAS.length).toBeGreaterThanOrEqual(8);
  });
});

describe("com a chave desligada", () => {
  it.each(TODAS)("%s responde como se nada existisse e não toca em nada", async (_nome, chamar) => {
    vi.stubEnv("EDICAO_ABA_ATIVA", "");

    const resposta = (await chamar()) as { ok: boolean; erro: string };

    expect(resposta.ok).toBe(false);
    expect(resposta.erro).toBe(fraseDeRecusa("video-nao-achado"));
    nadaFoiTocado();
  });

  it("qualquer valor que não seja o texto 1 conta como desligado", async () => {
    for (const valor of ["0", "true", "sim", " 1", "1 "]) {
      vi.stubEnv("EDICAO_ABA_ATIVA", valor);
      const resposta = (await listarAction()) as { ok: boolean };
      expect(resposta.ok, valor).toBe(false);
    }
    nadaFoiTocado();
  });
});

describe('no modo "ver como"', () => {
  it.each(TODAS)("%s é recusada com a frase do modo, antes da sessão, do portão e do serviço", async (_nome, chamar) => {
    mocks.recusaDoVerComo.mockImplementation(async () => {
      mocks.ordem.push("ver-como");
      return "No modo ver como não dá para mudar nada.";
    });

    const resposta = (await chamar()) as { ok: boolean; erro: string };

    expect(resposta).toEqual({ ok: false, erro: "No modo ver como não dá para mudar nada." });
    expect(mocks.ordem).toEqual(["ver-como"]);
    expect(mocks.revalidatePath).not.toHaveBeenCalled();
  });
});

describe("o portão da cobrança", () => {
  it.each(TODAS)("%s passa pelo portão antes de ler a sessão e o serviço", async (_nome, chamar) => {
    await chamar();

    const aoPortao = mocks.ordem.indexOf("portao");
    expect(mocks.ordem[0]).toBe("ver-como");
    expect(aoPortao).toBe(1);
    expect(mocks.ordem.indexOf("sessao")).toBeGreaterThan(aoPortao);
    const aoServico = mocks.ordem.indexOf("servico");
    if (aoServico !== -1) expect(aoServico).toBeGreaterThan(aoPortao);
  });

  it("quando o portão manda a pessoa para assinar (a ação lança), nada acontece depois", async () => {
    mocks.exigirAssinaturaValida.mockRejectedValue(new Error("NEXT_REDIRECT"));

    await expect(aprovarAction("ex-11-3")).rejects.toThrow("NEXT_REDIRECT");

    expect(mocks.sessaoDoPainel).not.toHaveBeenCalled();
    expect(mocks.servicoDaAba).not.toHaveBeenCalled();
    expect(mocks.revalidatePath).not.toHaveBeenCalled();
  });

  it("mandar um vídeo novo gasta uma edição; as outras ações usam o portão comum", async () => {
    await criarAction(PEDIDO_VALIDO);
    expect(mocks.exigirAssinaturaValida).toHaveBeenLastCalledWith({ gasto: "edicao", repetido: expect.any(Function) });

    await aprovarAction("ex-11-3");
    expect(mocks.exigirAssinaturaValida.mock.calls.at(-1)).toEqual([]);
    await listarAction();
    expect(mocks.exigirAssinaturaValida.mock.calls.at(-1)).toEqual([]);
  });
});

describe("o que a tela manda chega ao serviço", () => {
  it("o tipo que o navegador diz do arquivo chega junto", async () => {
    const criar = vi.fn(async () => ({ ok: true as const, dado: { videoId: "ex-11-9" } }));
    mocks.servicoDaAba.mockImplementation(() => ({ ...servico, criar }));

    await criarAction({ ...PEDIDO_VALIDO, videos: [{ ...PEDIDO_VALIDO.videos[0], tipo: "video/quicktime" }] });

    expect(criar).toHaveBeenCalledWith(MARCA_A, expect.objectContaining({ videos: [expect.objectContaining({ tipo: "video/quicktime" })] }));
  });
});

describe("a marca vem da sessão", () => {
  it("sem sessão ou sem marca ativa, responde como se o vídeo não existisse", async () => {
    mocks.sessaoDoPainel.mockResolvedValue(null);
    const semSessao = await aprovarAction("ex-11-3");
    expect(semSessao).toEqual({ ok: false, erro: fraseDeRecusa("video-nao-achado"), codigo: "video-nao-achado" });

    mocks.sessaoDoPainel.mockResolvedValue({ user: { id: "pessoa-1" }, verComo: null });
    marcaDaSessao = null;
    const semMarca = await listarAction();
    expect(semMarca).toEqual({ ok: false, erro: fraseDeRecusa("video-nao-achado"), codigo: "video-nao-achado" });
    expect(mocks.servicoDaAba).not.toHaveBeenCalled();
  });

  it("o serviço recebe a marca da sessão, nunca outra", async () => {
    const vistas: number[] = [];
    mocks.servicoDaAba.mockImplementation(() => ({
      ...servico,
      listar: async (marca: number) => (vistas.push(marca), []),
    }));

    await listarAction();
    marcaDaSessao = MARCA_B;
    await listarAction();

    expect(vistas).toEqual([MARCA_A, MARCA_B]);
  });

  it("a lista é da marca da sessão, e a outra marca tem a dela", async () => {
    const deA = await listarAction();
    marcaDaSessao = MARCA_B;
    const deB = await listarAction();

    expect(deA.ok && deB.ok).toBe(true);
    if (deA.ok && deB.ok) {
      expect(deA.dado.videos.every((v) => v.id.startsWith(`ex-${MARCA_A}-`))).toBe(true);
      expect(deB.dado.videos.every((v) => v.id.startsWith(`ex-${MARCA_B}-`))).toBe(true);
      expect(deA.dado.agora).toMatch(/^\d{4}-\d{2}-\d{2}T/);
    }
  });

  it("um vídeo de outra marca responde igual a um vídeo que não existe, em toda ação", async () => {
    // A marca da sessão é a B; os ids são os da A.
    marcaDaSessao = MARCA_B;
    const idDaOutra = "ex-11-3";
    const idQueNaoExiste = "ex-22-999";
    const linha = (await servico.obterLinhaDoTempo(MARCA_A, idDaOutra))!;

    const pares: [string, (id: string) => Promise<unknown>][] = [
      ["lerVideoAction", (id) => lerVideoAction(id)],
      ["cancelarAction", (id) => cancelarAction(id)],
      ["aprovarAction", (id) => aprovarAction(id)],
      ["pedirMudancaAction", (id) => pedirMudancaAction(id, "tirar o começo")],
      ["salvarLinhaAction", (id) => salvarLinhaAction(id, linha.linha, linha.revisao)],
      ["postarAction", (id) => postarAction(id, { onde: "reels", legenda: "oi" })],
    ];
    for (const [nome, chamar] of pares) {
      const daOutra = await chamar(idDaOutra);
      const queNaoExiste = await chamar(idQueNaoExiste);
      expect(daOutra, nome).toEqual(queNaoExiste);
      expect((daOutra as { ok: boolean }).ok, nome).toBe(false);
    }
    // E o vídeo da outra marca continua como estava.
    expect((await servico.obter(MARCA_A, idDaOutra))?.estado).toBe("para_ver");
  });
});

describe("o que chega do navegador nunca é confiado", () => {
  const NAO_EXISTE = { ok: false, erro: fraseDeRecusa("video-nao-achado"), codigo: "video-nao-achado" };

  it("um id que não é texto, é vazio ou é enorme responde como vídeo que não existe e nem chega ao serviço", async () => {
    const lixos: unknown[] = ["", "   ", 42, null, undefined, {}, ["ex-11-3"], "a".repeat(500)];
    const espiao = vi.fn();
    mocks.servicoDaAba.mockImplementation(() => ({ ...servico, obter: espiao, aprovar: espiao, cancelar: espiao, pedirMudanca: espiao, salvarLinhaDoTempo: espiao, postar: espiao }));

    for (const lixo of lixos) {
      expect(await lerVideoAction(lixo as string), String(lixo)).toEqual(NAO_EXISTE);
      expect(await aprovarAction(lixo as string), String(lixo)).toEqual(NAO_EXISTE);
      expect(await cancelarAction(lixo as string), String(lixo)).toEqual(NAO_EXISTE);
      expect(await pedirMudancaAction(lixo as string, "texto"), String(lixo)).toEqual(NAO_EXISTE);
      expect(await salvarLinhaAction(lixo as string, {}, 1), String(lixo)).toEqual(NAO_EXISTE);
      expect(await postarAction(lixo as string, { onde: "reels", legenda: "" }), String(lixo)).toEqual(NAO_EXISTE);
    }
    expect(espiao).not.toHaveBeenCalled();
  });

  it("o pedido de mudança precisa ser texto, e o enorme é recusado sem chegar ao serviço", async () => {
    const espiao = vi.fn();
    mocks.servicoDaAba.mockImplementation(() => ({ ...servico, pedirMudanca: espiao }));

    const naoTexto = await pedirMudancaAction("ex-11-3", 42 as unknown as string);
    const enorme = await pedirMudancaAction("ex-11-3", "a".repeat(20_000));

    expect(naoTexto).toMatchObject({ ok: false, codigo: "motivo-vazio" });
    expect(enorme).toMatchObject({ ok: false, codigo: "pedido-grande" });
    expect(espiao).not.toHaveBeenCalled();
  });

  it("um pedido de vídeo novo torto é recusado com uma frase, sem chegar ao serviço", async () => {
    const espiao = vi.fn();
    mocks.servicoDaAba.mockImplementation(() => ({ ...servico, criar: espiao }));
    const tortos: unknown[] = [
      null,
      "texto",
      {},
      { videos: "não é lista", roteiroId: null, pedido: { jeito: "nada" } },
      { videos: [{ nome: 1, duracaoS: 30, bytes: 1 }], roteiroId: null, pedido: { jeito: "nada" } },
      { videos: [{ nome: "a.mp4", duracaoS: "30", bytes: 1 }], roteiroId: null, pedido: { jeito: "nada" } },
      { videos: [{ nome: "a.mp4", duracaoS: 30, bytes: -5 }], roteiroId: null, pedido: { jeito: "nada" } },
      { videos: [{ nome: "a.mp4", duracaoS: 30, bytes: 1 }], roteiroId: "7", pedido: { jeito: "nada" } },
      { videos: [{ nome: "a.mp4", duracaoS: 30, bytes: 1 }], roteiroId: null, pedido: { jeito: "outro" } },
      { videos: [{ nome: "a.mp4", duracaoS: 30, bytes: 1 }], roteiroId: null, pedido: { jeito: "escrever" } },
      { videos: [{ nome: "a.mp4", duracaoS: 30, bytes: 1 }], roteiroId: null, pedido: { jeito: "referencia", origem: { tipo: "ftp", url: "x" } } },
    ];

    for (const torto of tortos) {
      expect(await criarAction(torto), JSON.stringify(torto)).toMatchObject({ ok: false, codigo: "dados-invalidos", erro: fraseDeRecusa("dados-invalidos") });
    }
    expect(espiao).not.toHaveBeenCalled();
  });

  it("uma linha do tempo torta é recusada como linha inválida, sem chegar ao serviço", async () => {
    const espiao = vi.fn();
    mocks.servicoDaAba.mockImplementation(() => ({ ...servico, salvarLinhaDoTempo: espiao }));
    const tortas: unknown[] = [null, "texto", {}, { fontes: [], clipes: "não" }, { fontes: [null], clipes: [], estiloDaLegenda: {} }, { fontes: [], clipes: [null], estiloDaLegenda: {} }];

    for (const torta of tortas) {
      expect(await salvarLinhaAction("ex-11-3", torta, 1), JSON.stringify(torta)).toMatchObject({ ok: false, codigo: "linha-invalida" });
    }
    expect(await salvarLinhaAction("ex-11-3", {}, "1" as unknown as number)).toMatchObject({ ok: false, codigo: "linha-invalida" });
    expect(espiao).not.toHaveBeenCalled();
  });

  it("o pedido de postar precisa de Reels ou Story e de uma legenda em texto", async () => {
    const espiao = vi.fn();
    mocks.servicoDaAba.mockImplementation(() => ({ ...servico, postar: espiao }));

    expect(await postarAction("ex-11-5", { onde: "feed", legenda: "oi" })).toMatchObject({ ok: false, codigo: "dados-invalidos" });
    expect(await postarAction("ex-11-5", { onde: "reels", legenda: 7 })).toMatchObject({ ok: false, codigo: "dados-invalidos" });
    expect(await postarAction("ex-11-5", null)).toMatchObject({ ok: false, codigo: "dados-invalidos" });
    expect(espiao).not.toHaveBeenCalled();
  });
});

describe("o que cada ação devolve", () => {
  it("ler um vídeo devolve o vídeo e a hora do servidor (a tela escreve 'há 5 minutos' com ela)", async () => {
    const resposta = await lerVideoAction("ex-11-3");

    expect(resposta.ok).toBe(true);
    if (resposta.ok) {
      expect(resposta.dado.video.id).toBe("ex-11-3");
      expect(resposta.dado.video.estado).toBe("para_ver");
      expect(Number.isNaN(Date.parse(resposta.dado.agora))).toBe(false);
    }
  });

  it("criar devolve o id do vídeo novo, que passa a aparecer na lista", async () => {
    const resposta = await criarAction(PEDIDO_VALIDO);

    expect(resposta.ok).toBe(true);
    if (resposta.ok) {
      const lista = await listarAction();
      expect(lista.ok && lista.dado.videos.some((v) => v.id === resposta.dado.videoId && v.estado === "enviando")).toBe(true);
    }
  });

  it("uma recusa do serviço volta com a frase para a pessoa e o código", async () => {
    // O vídeo 3 está para ver, então não dá para cancelar o envio.
    const cancelar = await cancelarAction("ex-11-3");
    expect(cancelar.ok).toBe(false);
    if (!cancelar.ok) {
      expect(cancelar.erro).toBe(fraseDeRecusa(cancelar.codigo!));
      expect(cancelar.erro.length).toBeGreaterThan(5);
    }

    const semVideos = await criarAction({ ...PEDIDO_VALIDO, videos: [] });
    expect(semVideos).toMatchObject({ ok: false, codigo: "sem-videos", erro: fraseDeRecusa("sem-videos") });
  });

  it("aprovar leva o vídeo à montagem do final e devolve o vídeo já no estado seguinte", async () => {
    const resposta = await aprovarAction("ex-11-3");

    expect(resposta.ok).toBe(true);
    if (resposta.ok) {
      expect(resposta.dado.id).toBe("ex-11-3");
      expect(resposta.dado.etapa).toBe("montando_final");
    }
  });

  it("salvar a linha do tempo grava e devolve o vídeo; uma revisão velha é recusada", async () => {
    const dele = (await servico.obterLinhaDoTempo(MARCA_A, "ex-11-3"))!;
    const linha: LinhaDoTempo = JSON.parse(JSON.stringify(dele.linha));

    const velha = await salvarLinhaAction("ex-11-3", linha, dele.revisao + 5);
    expect(velha).toMatchObject({ ok: false, codigo: "linha-mudou" });

    const ok = await salvarLinhaAction("ex-11-3", linha, dele.revisao);
    expect(ok.ok).toBe(true);
  });

  it("postar ainda não funciona no exemplo e diz isso com a frase certa", async () => {
    const resposta = await postarAction("ex-11-5", { onde: "reels", legenda: "oi" });

    expect(resposta).toMatchObject({ ok: false, codigo: "ainda-nao-ligado", erro: fraseDeRecusa("ainda-nao-ligado") });
  });
});

describe("atualizar o painel depois de mudar algo", () => {
  it("depois de uma mudança que deu certo, pede para o painel se refazer (o ponto da aba muda)", async () => {
    await aprovarAction("ex-11-3");

    expect(mocks.revalidatePath).toHaveBeenCalledWith("/", "layout");
  });

  it("depois de uma recusa, ou só de ler, não pede nada", async () => {
    await cancelarAction("ex-11-3");
    await listarAction();
    await lerVideoAction("ex-11-3");
    await postarAction("ex-11-5", { onde: "reels", legenda: "oi" });

    expect(mocks.revalidatePath).not.toHaveBeenCalled();
  });
});
