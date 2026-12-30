import { describe, expect, it } from "vitest";

import { DISPONIVEL, indisponivel, type ContextoDoNovoVideo } from "./contrato";
import { LIMITES_DA_ABA } from "./limites";
import {
  adicionarVideos,
  avaliarArquivo,
  montarPedido,
  motivoDoBotao,
  passouDosMinutos,
  rascunhoInicial,
  registrarDuracao,
  somaDasDuracoes,
  tirarVideo,
  type ArquivoEscolhido,
  type Rascunho,
} from "./novo-pedido";

function contexto(extra: Partial<ContextoDoNovoVideo> = {}): ContextoDoNovoVideo {
  return {
    roteiros: [{ id: 7, titulo: "Três erros ao escovar" }],
    referenciasDoSetor: [{ id: "r1", titulo: "Antes e depois", duracaoS: 15, noArDesde: "2026-12-10T12:00:00.000Z" }],
    uso: { usadas: 3, limite: 30 },
    podeEnviar: DISPONIVEL,
    avisoNoCelular: DISPONIVEL,
    ligado: { videosPorEdicao: 5, roteiroObrigatorio: false, jeitos: ["nada", "escrever", "falar", "referencia"] },
    ...extra,
  };
}

function arquivo(chave: string, duracaoS: number | null = 30, extra: Partial<ArquivoEscolhido> = {}): ArquivoEscolhido {
  return { chave, nome: `${chave}.mp4`, bytes: 10_000_000, duracaoS, lendo: false, ...extra };
}

function comVideo(base: Rascunho = rascunhoInicial(contexto())): Rascunho {
  return { ...base, videos: [arquivo("a")] };
}

describe("o começo do Novo vídeo", () => {
  it("começa com 'Deixar com a gente' marcado e o roteiro de hoje ligado", () => {
    const r = rascunhoInicial(contexto());
    expect(r.jeito).toBe("nada");
    expect(r.usarRoteiro).toBe(true);
    expect(r.roteiroId).toBe(7);
    expect(r.videos).toEqual([]);
  });

  it("sem roteiro do dia, o roteiro começa desligado", () => {
    const r = rascunhoInicial(contexto({ roteiros: [] }));
    expect(r.usarRoteiro).toBe(false);
    expect(r.roteiroId).toBeNull();
  });
});

describe("escolher os arquivos", () => {
  it("recusa o que não é vídeo, o vazio e o que passa do tamanho", () => {
    expect(avaliarArquivo({ type: "image/png", size: 100 })).toBe("arquivo-tipo");
    expect(avaliarArquivo({ type: "", size: 100 })).toBe("arquivo-tipo");
    expect(avaliarArquivo({ type: "video/mp4", size: 0 })).toBe("arquivo-vazio");
    expect(avaliarArquivo({ type: "video/mp4", size: LIMITES_DA_ABA.bytesPorVideoMax + 1 })).toBe("arquivo-grande");
    expect(avaliarArquivo({ type: "video/quicktime", size: LIMITES_DA_ABA.bytesPorVideoMax })).toBeNull();
  });

  it("aceita até o limite de vídeos e avisa quando sobra", () => {
    const cinco = ["a", "b", "c", "d", "e"].map((c) => arquivo(c));
    const cheio = adicionarVideos(rascunhoInicial(contexto()), cinco);
    expect(cheio.recusa).toBeNull();
    expect(cheio.rascunho.videos).toHaveLength(LIMITES_DA_ABA.videosPorEdicao);

    const passou = adicionarVideos(cheio.rascunho, [arquivo("f")]);
    expect(passou.recusa).toBe("videos-demais");
    expect(passou.rascunho.videos).toHaveLength(LIMITES_DA_ABA.videosPorEdicao);
  });

  it("de uma leva grande, entram os primeiros que cabem", () => {
    const seis = ["a", "b", "c", "d", "e", "f"].map((c) => arquivo(c));
    const r = adicionarVideos(rascunhoInicial(contexto()), seis);
    expect(r.recusa).toBe("videos-demais");
    expect(r.rascunho.videos.map((v) => v.chave)).toEqual(["a", "b", "c", "d", "e"]);
  });

  it("tira um vídeo pela chave e deixa os outros na mesma ordem", () => {
    const r = adicionarVideos(rascunhoInicial(contexto()), [arquivo("a"), arquivo("b"), arquivo("c")]).rascunho;
    expect(tirarVideo(r, "b").videos.map((v) => v.chave)).toEqual(["a", "c"]);
    expect(tirarVideo(r, "nao-existe").videos).toHaveLength(3);
  });

  it("soma as durações e diz quando passa dos três minutos", () => {
    const r = adicionarVideos(rascunhoInicial(contexto()), [arquivo("a", 100), arquivo("b", 80), arquivo("c", null, { lendo: true })]).rascunho;
    expect(somaDasDuracoes(r.videos)).toBe(180);
    expect(passouDosMinutos(r.videos)).toBe(false);
    const passou = registrarDuracao(r, "c", 1);
    expect(passouDosMinutos(passou.videos)).toBe(true);
    expect(passou.videos.every((v) => !v.lendo)).toBe(true);
  });

  it("um vídeo que o navegador não conseguiu ler guarda duração nula e deixa de estar lendo", () => {
    const r = adicionarVideos(rascunhoInicial(contexto()), [arquivo("a", null, { lendo: true })]).rascunho;
    const lido = registrarDuracao(r, "a", null);
    expect(lido.videos[0]).toMatchObject({ duracaoS: null, lendo: false });
  });
});

describe("por que o botão está apagado", () => {
  it("sem vídeo, pede para escolher pelo menos um", () => {
    expect(motivoDoBotao(rascunhoInicial(contexto()), contexto())).toEqual({ tipo: "falta", falta: "videos" });
  });

  it("com o vídeo e 'Deixar com a gente', o botão acende", () => {
    expect(motivoDoBotao(comVideo(), contexto())).toBeNull();
  });

  it("enquanto o navegador lê um vídeo, pede para esperar", () => {
    const r = { ...comVideo(), videos: [arquivo("a", null, { lendo: true })] };
    expect(motivoDoBotao(r, contexto())).toEqual({ tipo: "falta", falta: "lendo" });
  });

  it("vídeos que passam dos três minutos apagam o botão", () => {
    const r = { ...comVideo(), videos: [arquivo("a", 100), arquivo("b", 100)] };
    expect(motivoDoBotao(r, contexto())).toEqual({ tipo: "falta", falta: "minutos" });
  });

  it("escrever sem texto, ou só com espaços, apaga o botão; com texto acende", () => {
    const base = { ...comVideo(), jeito: "escrever" as const };
    expect(motivoDoBotao(base, contexto())).toEqual({ tipo: "falta", falta: "texto" });
    expect(motivoDoBotao({ ...base, texto: "   " }, contexto())).toEqual({ tipo: "falta", falta: "texto" });
    expect(motivoDoBotao({ ...base, texto: "legenda maior" }, contexto())).toBeNull();
  });

  it("falar sem nada falado apaga o botão; o texto escrito não vale como fala", () => {
    const base = { ...comVideo(), jeito: "falar" as const, texto: "escrevi isto" };
    expect(motivoDoBotao(base, contexto())).toEqual({ tipo: "falta", falta: "fala" });
    expect(motivoDoBotao({ ...base, fala: "quero cortes rápidos" }, contexto())).toBeNull();
  });

  it("referência pede o link, o arquivo ou a escolha da lista, conforme o tipo", () => {
    const base = { ...comVideo(), jeito: "referencia" as const };
    expect(motivoDoBotao({ ...base, referencia: "link" }, contexto())).toEqual({ tipo: "falta", falta: "link" });
    expect(motivoDoBotao({ ...base, referencia: "link", link: "https://exemplo.com/v" }, contexto())).toBeNull();
    expect(motivoDoBotao({ ...base, referencia: "arquivo" }, contexto())).toEqual({ tipo: "falta", falta: "arquivo-de-referencia" });
    expect(motivoDoBotao({ ...base, referencia: "arquivo", arquivoDeReferencia: arquivo("ref") }, contexto())).toBeNull();
    expect(motivoDoBotao({ ...base, referencia: "setor" }, contexto())).toEqual({ tipo: "falta", falta: "referencia-do-setor" });
    expect(motivoDoBotao({ ...base, referencia: "setor", referenciaDoSetor: "r1" }, contexto())).toBeNull();
  });

  it("quando o servidor não deixa enviar (o mês acabou), o motivo dele vem primeiro, mesmo com tudo preenchido", () => {
    const ctx = contexto({ podeEnviar: indisponivel("limite-do-mes") });
    expect(motivoDoBotao(comVideo(), ctx)).toEqual({ tipo: "servidor", motivo: "limite-do-mes" });
  });
});

describe("o pedido que vai ao servidor", () => {
  it("'Deixar com a gente' manda os vídeos e o roteiro de hoje, sem o arquivo", () => {
    const pedido = montarPedido(comVideo(), contexto());
    expect(pedido).toEqual({ videos: [{ nome: "a.mp4", duracaoS: 30, bytes: 10_000_000 }], roteiroId: 7, pedido: { jeito: "nada" } });
  });

  it("com o roteiro desligado, não manda o roteiro", () => {
    expect(montarPedido({ ...comVideo(), usarRoteiro: false }, contexto())?.roteiroId).toBeNull();
  });

  it("um roteiro que já não está na lista de hoje não vai (nunca um id que o servidor não ofereceu)", () => {
    expect(montarPedido({ ...comVideo(), roteiroId: 999 }, contexto())?.roteiroId).toBeNull();
  });

  it("escrever e falar mandam o texto sem espaços nas pontas e cortado no limite", () => {
    const longo = "x".repeat(LIMITES_DA_ABA.pedidoMaxCaracteres + 50);
    const escrito = montarPedido({ ...comVideo(), jeito: "escrever", texto: `  ${longo}  ` }, contexto());
    expect(escrito?.pedido).toEqual({ jeito: "escrever", texto: "x".repeat(LIMITES_DA_ABA.pedidoMaxCaracteres) });
    const falado = montarPedido({ ...comVideo(), jeito: "falar", fala: "  quero legenda grande " }, contexto());
    expect(falado?.pedido).toEqual({ jeito: "falar", texto: "quero legenda grande" });
  });

  it("cada tipo de referência manda a sua origem", () => {
    const base = { ...comVideo(), jeito: "referencia" as const };
    expect(montarPedido({ ...base, referencia: "link", link: " https://exemplo.com/v " }, contexto())?.pedido).toEqual({ jeito: "referencia", origem: { tipo: "link", url: "https://exemplo.com/v" } });
    expect(montarPedido({ ...base, referencia: "setor", referenciaDoSetor: "r1" }, contexto())?.pedido).toEqual({ jeito: "referencia", origem: { tipo: "setor", referenciaId: "r1" } });
    expect(montarPedido({ ...base, referencia: "arquivo", arquivoDeReferencia: arquivo("ref", 20) }, contexto())?.pedido).toEqual({
      jeito: "referencia",
      origem: { tipo: "arquivo", arquivo: { nome: "ref.mp4", duracaoS: 20, bytes: 10_000_000 } },
    });
  });

  it("enquanto falta algo, não monta pedido nenhum", () => {
    expect(montarPedido(rascunhoInicial(contexto()), contexto())).toBeNull();
    expect(montarPedido({ ...comVideo(), jeito: "escrever" }, contexto())).toBeNull();
    expect(montarPedido(comVideo(), contexto({ podeEnviar: indisponivel("limite-do-mes") }))).toBeNull();
  });
});

/** O que o servidor de verdade liga hoje: um vídeo por vez, sempre com um roteiro de hoje, só "Deixar com a gente". */
const DO_SERVIDOR: ContextoDoNovoVideo["ligado"] = { videosPorEdicao: 1, roteiroObrigatorio: true, jeitos: ["nada"] };
const servidor = (extra: Partial<ContextoDoNovoVideo> = {}) => contexto({ ligado: DO_SERVIDOR, ...extra });

describe("quando o servidor aceita um vídeo por vez e o roteiro é obrigatório", () => {
  it("escolher de novo troca o arquivo, e dois de uma vez ficam no primeiro, com o aviso", () => {
    const um = comVideo();
    const trocado = adicionarVideos(um, [arquivo("b")], 1);
    expect(trocado.rascunho.videos.map((v) => v.chave)).toEqual(["b"]);
    expect(trocado.recusa).toBeNull();

    const dois = adicionarVideos(um, [arquivo("c"), arquivo("d")], 1);
    expect(dois.rascunho.videos.map((v) => v.chave)).toEqual(["c"]);
    expect(dois.recusa).toBe("videos-demais");
  });

  it("sem roteiro de hoje o que falta é o roteiro, mesmo antes de escolher o vídeo", () => {
    const sem = servidor({ roteiros: [] });
    expect(motivoDoBotao(rascunhoInicial(sem), sem)).toEqual({ tipo: "falta", falta: "roteiro" });
    expect(motivoDoBotao({ ...rascunhoInicial(sem), videos: [arquivo("a")] }, sem)).toEqual({ tipo: "falta", falta: "roteiro" });
  });

  it("o roteiro vai sempre, mesmo com o rascunho dizendo que não", () => {
    expect(montarPedido({ ...comVideo(), usarRoteiro: false, roteiroId: null }, servidor())?.roteiroId).toBe(7);
  });

  it("com dois roteiros no dia vai o que a pessoa escolheu", () => {
    const dois = servidor({ roteiros: [{ id: 7, titulo: "Primeiro" }, { id: 8, titulo: "Segundo" }] });
    expect(montarPedido({ ...comVideo(), roteiroId: 8 }, dois)?.roteiroId).toBe(8);
  });

  it("o jeito que começa marcado é um dos que o servidor aceita", () => {
    expect(rascunhoInicial(servidor()).jeito).toBe("nada");
    expect(rascunhoInicial(contexto({ ligado: { videosPorEdicao: 1, roteiroObrigatorio: true, jeitos: ["escrever"] } })).jeito).toBe("escrever");
  });
});

describe("o que o servidor recusaria depois de subir o arquivo já é recusado antes", () => {
  const motivoCom = (duracaoS: number) => motivoDoBotao({ ...rascunhoInicial(servidor()), videos: [arquivo("a", duracaoS)] }, servidor());

  it("o vídeo curto demais e o longo demais", () => {
    expect(motivoCom(2)).toEqual({ tipo: "falta", falta: "curto" });
    expect(motivoCom(182)).toEqual({ tipo: "falta", falta: "longo" });
  });

  it("os 180,03 s que o iPhone grava como 3 minutos passam, como no servidor", () => {
    expect(motivoCom(180.03)).toBeNull();
    expect(passouDosMinutos([arquivo("a", 180.03)])).toBe(false);
  });

  it("o tipo que o navegador diz vai no pedido, só como dica", () => {
    const comTipo = { ...rascunhoInicial(servidor()), videos: [arquivo("a", 30, { tipo: "video/mp4" })] };
    expect(montarPedido(comTipo, servidor())?.videos).toEqual([{ nome: "a.mp4", duracaoS: 30, bytes: 10_000_000, tipo: "video/mp4" }]);
  });

  it("o arquivo que o servidor não aceita é recusado na escolha; sem tipo, decide o fim do nome", () => {
    expect(avaliarArquivo({ type: "video/webm", name: "a.webm", size: 1 })).toBe("arquivo-tipo");
    expect(avaliarArquivo({ type: "video/mp4", name: "semextensao", size: 1 })).toBeNull();
    expect(avaliarArquivo({ type: "", name: "gravado.MOV", size: 1 })).toBeNull();
    expect(avaliarArquivo({ type: "", name: "semextensao", size: 1 })).toBe("arquivo-tipo");
  });
});
