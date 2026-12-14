/**
 * A implementação de exemplo da aba Edição: vídeos de mentira, na memória, com as etapas andando pelo relógio. É o que as telas leem enquanto os PRs 3 a 7 do editor não trocam `index.ts`.
 * Os testes valem para o exemplo e dizem o que o contrato espera de qualquer implementação (a prova de isolamento é a mesma função que o banco vai rodar).
 */
import { describe, expect, it } from "vitest";

import { LIMITES_DA_ABA, type IdDoVideo, type MarcaId, type PedidoDeNovoVideo, type ServicoDaAbaEdicao } from "./contrato";
import { TEMPOS_DO_EXEMPLO, criarServicoDeExemplo } from "./exemplo";
import { REFERENCIA_QUE_NAO_EXISTE, ROTEIRO_QUE_NAO_EXISTE, provarIsolamentoEntreMarcas } from "./prova-de-isolamento";

const MARCA_A: MarcaId = 11;
const MARCA_B: MarcaId = 22;
const INICIO = Date.UTC(2026, 11, 14, 15, 0, 0);

function comRelogio() {
  let t = INICIO;
  const servico = criarServicoDeExemplo({ agora: () => t });
  return { servico, avancar: (segundos: number) => (t += segundos * 1000) };
}

const UM_VIDEO: PedidoDeNovoVideo = { videos: [{ nome: "take-1.mp4", duracaoS: 40, bytes: 60_000_000 }], roteiroId: null, pedido: { jeito: "nada" } };

async function criarUm(servico: ServicoDaAbaEdicao, marca: MarcaId, pedido: PedidoDeNovoVideo = UM_VIDEO): Promise<IdDoVideo> {
  const r = await servico.criar(marca, pedido);
  if (!r.ok) throw new Error(`não criou: ${r.codigo}`);
  return r.dado.videoId;
}

/** O id do primeiro vídeo da lista que está no estado pedido. */
async function primeiroDo(servico: ServicoDaAbaEdicao, marca: MarcaId, estado: string): Promise<IdDoVideo> {
  const achado = (await servico.listar(marca)).find((v) => v.estado === estado);
  if (!achado) throw new Error(`a marca ${marca} não tem vídeo ${estado}`);
  return achado.id;
}

const ate = (...partes: number[]) => partes.reduce((a, b) => a + b, 0);

/** O cenário da prova de isolamento: os vídeos de A e o de B que o exemplo já traz, nos estados de que a prova precisa. */
async function cenarioDe(servico: ServicoDaAbaEdicao) {
  return {
    servico,
    marcaA: MARCA_A,
    marcaB: MARCA_B,
    deA: {
      enviando: await primeiroDo(servico, MARCA_A, "enviando"),
      paraVer: await primeiroDo(servico, MARCA_A, "para_ver"),
      pronto: await primeiroDo(servico, MARCA_A, "pronto"),
    },
    deB: await primeiroDo(servico, MARCA_B, "para_ver"),
  };
}

describe("exemplo: o que a marca vê quando abre a aba", () => {
  it("traz os vídeos de exemplo nos seis estados, o mais novo primeiro", async () => {
    const { servico } = comRelogio();
    const lista = await servico.listar(MARCA_A);

    expect(servico.fonte).toBe("exemplo");
    expect(new Set(lista.map((v) => v.estado))).toEqual(new Set(["enviando", "editando", "para_ver", "pronto", "postado", "falhou"]));
    const datas = lista.map((v) => v.atualizadoEm);
    expect([...datas].sort().reverse()).toEqual(datas);
  });

  it("cada marca tem os seus ids, e nenhum id se repete entre marcas", async () => {
    const { servico } = comRelogio();
    const a = (await servico.listar(MARCA_A)).map((v) => v.id);
    const b = (await servico.listar(MARCA_B)).map((v) => v.id);

    expect(new Set(a).size).toBe(a.length);
    expect(a.filter((id) => b.includes(id))).toEqual([]);
  });

  it("conta um vídeo para ver, o ponto da aba", async () => {
    const { servico } = comRelogio();
    expect(await servico.contarParaVer(MARCA_A)).toBe(1);
  });

  it("o que o exemplo devolve atravessa o servidor sem perder nada (só texto, número e lista)", async () => {
    const { servico } = comRelogio();
    const lista = await servico.listar(MARCA_A);
    const aberto = await servico.obter(MARCA_A, await primeiroDo(servico, MARCA_A, "para_ver"));
    const contexto = await servico.contexto(MARCA_A);

    expect(JSON.parse(JSON.stringify(lista))).toEqual(lista);
    expect(JSON.parse(JSON.stringify(aberto))).toEqual(aberto);
    expect(JSON.parse(JSON.stringify(contexto))).toEqual(contexto);
  });

  it("o vídeo que não deu traz o motivo, na lista da edição de hoje (sem som)", async () => {
    const { servico } = comRelogio();
    const lista = await servico.listar(MARCA_A);

    expect(lista.find((v) => v.estado === "falhou")?.falha).toBe("sem-som");
    expect(lista.filter((v) => v.estado !== "falhou").every((v) => v.falha === null)).toBe(true);
  });

  it("o exemplo não finge o que não tem: não toca, não baixa e não posta, e diz por quê", async () => {
    const { servico } = comRelogio();
    const pronto = await servico.obter(MARCA_A, await primeiroDo(servico, MARCA_A, "pronto"));

    expect(pronto?.previaUrl).toBeNull();
    expect(pronto?.finalUrl).toBeNull();
    expect(pronto?.acoes.assistir).toEqual({ disponivel: false, motivo: "ainda-nao-ligado" });
    expect(pronto?.acoes.baixar).toEqual({ disponivel: false, motivo: "ainda-nao-ligado" });
    expect(pronto?.acoes.baixarLegenda).toEqual({ disponivel: false, motivo: "ainda-nao-ligado" });
    expect(pronto?.acoes.postar).toEqual({ disponivel: false, motivo: "ainda-nao-ligado" });
    expect((await servico.contexto(MARCA_A)).avisoNoCelular).toEqual({ disponivel: false, motivo: "ainda-nao-ligado" });
  });

  it("postar recusa com a frase do exemplo, mesmo no vídeo que está pronto", async () => {
    const { servico } = comRelogio();
    const id = await primeiroDo(servico, MARCA_A, "pronto");
    const r = await servico.postar(MARCA_A, id, { onde: "reels", legenda: "texto" });

    expect(r).toMatchObject({ ok: false, codigo: "ainda-nao-ligado" });
    expect((await servico.obter(MARCA_A, id))?.estado).toBe("pronto");
  });
});

describe("exemplo: um vídeo novo anda pelas etapas, pelo relógio", () => {
  it("enviando, ouvindo, escolhendo, esperando a vez, montando e, por fim, para ver", async () => {
    const { servico, avancar } = comRelogio();
    const id = await criarUm(servico, MARCA_A);
    const T = TEMPOS_DO_EXEMPLO;

    let v = await servico.obter(MARCA_A, id);
    expect(v).toMatchObject({ estado: "enviando", etapa: "enviando", progresso: 0, plano: null, fila: null });

    avancar(T.enviando / 2);
    v = await servico.obter(MARCA_A, id);
    expect(v).toMatchObject({ estado: "enviando", etapa: "enviando", progresso: 50 });

    avancar(T.enviando / 2);
    v = await servico.obter(MARCA_A, id);
    expect(v).toMatchObject({ estado: "editando", etapa: "ouvindo", progresso: null, plano: null });

    avancar(T.ouvindo);
    expect(await servico.obter(MARCA_A, id)).toMatchObject({ estado: "editando", etapa: "escolhendo", progresso: null, plano: null });

    avancar(T.escolhendo);
    v = await servico.obter(MARCA_A, id);
    expect(v).toMatchObject({ estado: "editando", etapa: "na_vez", progresso: null, fila: { aFrente: 2, minutos: 3 } });
    expect(v?.plano?.trechos.length).toBeGreaterThan(0);

    avancar(T.naVez);
    expect(await servico.obter(MARCA_A, id)).toMatchObject({ estado: "editando", etapa: "montando_previa", progresso: 0, fila: null });

    avancar(T.montandoPrevia / 2);
    expect(await servico.obter(MARCA_A, id)).toMatchObject({ estado: "editando", etapa: "montando_previa", progresso: 50 });

    avancar(T.montandoPrevia / 2);
    v = await servico.obter(MARCA_A, id);
    expect(v).toMatchObject({ estado: "para_ver", etapa: null, progresso: null, ajustesRestantes: LIMITES_DA_ABA.ajustesPorVideo });
    expect(v?.avisos.length).toBeGreaterThan(0);
    expect(v?.acoes.aprovar).toEqual({ disponivel: true });
    expect(await servico.contarParaVer(MARCA_A)).toBe(2);
  });

  it("o vídeo novo é o primeiro da lista, e a tira de cortes tem os trechos dos vídeos enviados", async () => {
    const { servico, avancar } = comRelogio();
    avancar(60);
    const id = await criarUm(servico, MARCA_A, {
      videos: [
        { nome: "a.mp4", duracaoS: 30, bytes: 40_000_000 },
        { nome: "b.mp4", duracaoS: 25, bytes: 30_000_000 },
      ],
      roteiroId: null,
      pedido: { jeito: "nada" },
    });
    avancar(ate(...Object.values(TEMPOS_DO_EXEMPLO).slice(0, 4)));

    expect((await servico.listar(MARCA_A))[0]?.id).toBe(id);
    const v = await servico.obter(MARCA_A, id);
    expect(v?.quantidadeDeVideos).toBe(2);
    expect(v?.duracaoDosEnviadosS).toBe(55);
    expect(v?.plano?.videos.map((x) => x.numero)).toEqual([1, 2]);
    expect(new Set(v?.plano?.trechos.map((t) => t.video))).toEqual(new Set([1, 2]));
  });

  it("o título vem do roteiro quando a pessoa usou o de hoje, e do nome do arquivo quando não", async () => {
    const { servico } = comRelogio();
    const [roteiro] = (await servico.contexto(MARCA_A)).roteiros;
    const comRoteiro = await criarUm(servico, MARCA_A, { ...UM_VIDEO, roteiroId: roteiro?.id ?? null });
    const semRoteiro = await criarUm(servico, MARCA_A, { ...UM_VIDEO, videos: [{ nome: "bastidores-da-clinica.mov", duracaoS: 30, bytes: 1_000_000 }] });

    expect((await servico.obter(MARCA_A, comRoteiro))?.titulo).toBe(roteiro?.titulo);
    expect((await servico.obter(MARCA_A, semRoteiro))?.titulo).toBe("bastidores-da-clinica");
  });
});

describe("exemplo: criar um vídeo recusa o que passa dos limites", () => {
  it("sem vídeo nenhum", async () => {
    const { servico } = comRelogio();
    expect(await servico.criar(MARCA_A, { ...UM_VIDEO, videos: [] })).toMatchObject({ ok: false, codigo: "sem-videos" });
  });

  it("mais de cinco vídeos", async () => {
    const { servico } = comRelogio();
    const videos = Array.from({ length: LIMITES_DA_ABA.videosPorEdicao + 1 }, (_, i) => ({ nome: `v${i}.mp4`, duracaoS: 10, bytes: 1_000_000 }));
    expect(await servico.criar(MARCA_A, { ...UM_VIDEO, videos })).toMatchObject({ ok: false, codigo: "videos-demais" });
  });

  it("os cinco vídeos cabem, se a soma não passa de 3 minutos", async () => {
    const { servico } = comRelogio();
    const videos = Array.from({ length: LIMITES_DA_ABA.videosPorEdicao }, (_, i) => ({ nome: `v${i}.mp4`, duracaoS: 36, bytes: 1_000_000 }));
    expect((await servico.criar(MARCA_A, { ...UM_VIDEO, videos })).ok).toBe(true);
  });

  it("a soma passa de 3 minutos", async () => {
    const { servico } = comRelogio();
    const videos = [
      { nome: "a.mp4", duracaoS: 100, bytes: 1_000_000 },
      { nome: "b.mp4", duracaoS: 81, bytes: 1_000_000 },
    ];
    expect(await servico.criar(MARCA_A, { ...UM_VIDEO, videos })).toMatchObject({ ok: false, codigo: "minutos-demais" });
  });

  it("um vídeo grande demais ou curto demais, com as frases da edição de hoje", async () => {
    const { servico } = comRelogio();
    expect(await servico.criar(MARCA_A, { ...UM_VIDEO, videos: [{ nome: "a.mp4", duracaoS: 30, bytes: LIMITES_DA_ABA.bytesPorVideoMax + 1 }] })).toMatchObject({ ok: false, codigo: "arquivo-grande" });
    expect(await servico.criar(MARCA_A, { ...UM_VIDEO, videos: [{ nome: "a.mp4", duracaoS: 1, bytes: 1_000_000 }] })).toMatchObject({ ok: false, codigo: "curto" });
  });

  it("um vídeo cuja duração o aparelho não leu (null) passa; quem confere é o servidor de verdade", async () => {
    const { servico } = comRelogio();
    expect((await servico.criar(MARCA_A, { ...UM_VIDEO, videos: [{ nome: "a.mp4", duracaoS: null, bytes: 1_000_000 }] })).ok).toBe(true);
  });

  it("pedido escrito ou falado vazio, grande demais, e link que não é endereço", async () => {
    const { servico } = comRelogio();
    expect(await servico.criar(MARCA_A, { ...UM_VIDEO, pedido: { jeito: "escrever", texto: "   " } })).toMatchObject({ ok: false, codigo: "pedido-vazio" });
    expect(await servico.criar(MARCA_A, { ...UM_VIDEO, pedido: { jeito: "falar", texto: "" } })).toMatchObject({ ok: false, codigo: "pedido-vazio" });
    expect(await servico.criar(MARCA_A, { ...UM_VIDEO, pedido: { jeito: "escrever", texto: "a".repeat(LIMITES_DA_ABA.pedidoMaxCaracteres + 1) } })).toMatchObject({ ok: false, codigo: "pedido-grande" });
    expect(await servico.criar(MARCA_A, { ...UM_VIDEO, pedido: { jeito: "referencia", origem: { tipo: "link", url: "isto não é um endereço" } } })).toMatchObject({ ok: false, codigo: "link-invalido" });
    expect((await servico.criar(MARCA_A, { ...UM_VIDEO, pedido: { jeito: "referencia", origem: { tipo: "link", url: "https://www.instagram.com/reel/abc/" } } })).ok).toBe(true);
    expect((await servico.criar(MARCA_A, { ...UM_VIDEO, pedido: { jeito: "escrever", texto: "cortes rápidos e legenda grande" } })).ok).toBe(true);
  });

  it("a recusa traz a frase para a pessoa, sem jargão e sem a mensagem técnica", async () => {
    const { servico } = comRelogio();
    const r = await servico.criar(MARCA_A, { ...UM_VIDEO, videos: [] });
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.frase).toMatch(/vídeo/i);
  });

  it("o mês acaba: cada edição gasta uma, a última recusa e o contexto diz por quê", async () => {
    const { servico } = comRelogio();
    const antes = await servico.contexto(MARCA_A);
    const livres = antes.uso.limite - antes.uso.usadas;
    expect(antes.podeEnviar).toEqual({ disponivel: true });

    for (let i = 0; i < livres; i++) await criarUm(servico, MARCA_A);

    const depois = await servico.contexto(MARCA_A);
    expect(depois.uso.usadas).toBe(depois.uso.limite);
    expect(depois.podeEnviar).toEqual({ disponivel: false, motivo: "limite-do-mes" });
    expect(await servico.criar(MARCA_A, UM_VIDEO)).toMatchObject({ ok: false, codigo: "limite-do-mes" });
    expect((await servico.contexto(MARCA_B)).uso.usadas).toBe(antes.uso.usadas);
  });
});

describe("exemplo: cancelar, aprovar e pedir mudança", () => {
  it("cancelar tira o vídeo que ainda está enviando; depois disso não dá mais", async () => {
    const { servico, avancar } = comRelogio();
    const id = await criarUm(servico, MARCA_A);
    expect((await servico.obter(MARCA_A, id))?.acoes.cancelar).toEqual({ disponivel: true });

    expect(await servico.cancelar(MARCA_A, id)).toEqual({ ok: true, dado: null });
    expect(await servico.obter(MARCA_A, id)).toBeNull();
    expect((await servico.listar(MARCA_A)).some((v) => v.id === id)).toBe(false);

    const outro = await criarUm(servico, MARCA_A);
    avancar(TEMPOS_DO_EXEMPLO.enviando + 1);
    expect(await servico.cancelar(MARCA_A, outro)).toMatchObject({ ok: false, codigo: "nao-e-a-hora" });
    expect(await servico.obter(MARCA_A, outro)).not.toBeNull();
  });

  it("um vídeo cancelado devolve a edição ao mês", async () => {
    const { servico } = comRelogio();
    const antes = (await servico.contexto(MARCA_A)).uso.usadas;
    const id = await criarUm(servico, MARCA_A);
    expect((await servico.contexto(MARCA_A)).uso.usadas).toBe(antes + 1);
    await servico.cancelar(MARCA_A, id);
    expect((await servico.contexto(MARCA_A)).uso.usadas).toBe(antes);
  });

  it("aprovar só vale para o vídeo que está para ver, e leva à montagem do final, e depois a pronto", async () => {
    const { servico, avancar } = comRelogio();
    const emAndamento = await criarUm(servico, MARCA_A);
    expect(await servico.aprovar(MARCA_A, emAndamento)).toMatchObject({ ok: false, codigo: "nao-e-a-hora" });

    const id = await primeiroDo(servico, MARCA_A, "para_ver");
    const r = await servico.aprovar(MARCA_A, id);
    expect(r.ok && r.dado).toMatchObject({ estado: "editando", etapa: "montando_final", progresso: 0 });
    expect(await servico.contarParaVer(MARCA_A)).toBe(0);
    expect(await servico.aprovar(MARCA_A, id)).toMatchObject({ ok: false, codigo: "nao-e-a-hora" });

    avancar(TEMPOS_DO_EXEMPLO.montandoFinal / 2);
    expect(await servico.obter(MARCA_A, id)).toMatchObject({ estado: "editando", etapa: "montando_final", progresso: 50 });
    avancar(TEMPOS_DO_EXEMPLO.montandoFinal / 2);
    expect(await servico.obter(MARCA_A, id)).toMatchObject({ estado: "pronto", etapa: null, progresso: null });
  });

  it("pedir mudança: texto vazio recusa, e cada pedido gasta um ajuste até acabarem", async () => {
    const { servico, avancar } = comRelogio();
    const id = await primeiroDo(servico, MARCA_A, "para_ver");

    expect(await servico.pedirMudanca(MARCA_A, id, "   ")).toMatchObject({ ok: false, codigo: "motivo-vazio" });
    expect(await servico.pedirMudanca(MARCA_A, id, "a".repeat(LIMITES_DA_ABA.pedidoMaxCaracteres + 1))).toMatchObject({ ok: false, codigo: "pedido-grande" });
    expect((await servico.obter(MARCA_A, id))?.ajustesRestantes).toBe(LIMITES_DA_ABA.ajustesPorVideo);

    for (let i = 1; i <= LIMITES_DA_ABA.ajustesPorVideo; i++) {
      const r = await servico.pedirMudanca(MARCA_A, id, "tirar o começo e deixar a legenda maior");
      expect(r.ok && r.dado).toMatchObject({
        estado: "editando",
        etapa: "refazendo",
        ajustesRestantes: LIMITES_DA_ABA.ajustesPorVideo - i,
        pedido: { texto: "tirar o começo e deixar a legenda maior", feito: null, manual: false },
      });
      avancar(TEMPOS_DO_EXEMPLO.refazendo);
      const volta = await servico.obter(MARCA_A, id);
      expect(volta).toMatchObject({ estado: "para_ver", etapa: null, avisos: [] });
      expect(volta?.pedido?.feito).toEqual(expect.any(String));
    }

    expect((await servico.obter(MARCA_A, id))?.acoes.pedirMudanca).toEqual({ disponivel: false, motivo: "ajustes-esgotados" });
    expect(await servico.pedirMudanca(MARCA_A, id, "mais uma")).toMatchObject({ ok: false, codigo: "refazer-demais" });
  });

  it("pedir mudança no vídeo que já está pronto volta para a prévia, e o final precisa ser aprovado de novo", async () => {
    const { servico, avancar } = comRelogio();
    const id = await primeiroDo(servico, MARCA_A, "pronto");
    const r = await servico.pedirMudanca(MARCA_A, id, "deixar a legenda maior");
    expect(r.ok && r.dado).toMatchObject({ estado: "editando", etapa: "refazendo" });
    avancar(TEMPOS_DO_EXEMPLO.refazendo);
    expect((await servico.obter(MARCA_A, id))?.estado).toBe("para_ver");
  });

  it("não se pede mudança num vídeo postado nem num que não deu", async () => {
    const { servico } = comRelogio();
    expect(await servico.pedirMudanca(MARCA_A, await primeiroDo(servico, MARCA_A, "postado"), "mudar")).toMatchObject({ ok: false, codigo: "nao-e-a-hora" });
    expect(await servico.pedirMudanca(MARCA_A, await primeiroDo(servico, MARCA_A, "falhou"), "mudar")).toMatchObject({ ok: false, codigo: "nao-e-a-hora" });
  });
});

describe("exemplo: a linha do tempo", () => {
  it("o vídeo que está para ver tem linha do tempo, com trechos contínuos que cabem nos vídeos de origem", async () => {
    const { servico } = comRelogio();
    const id = await primeiroDo(servico, MARCA_A, "para_ver");
    const l = await servico.obterLinhaDoTempo(MARCA_A, id);

    expect(l?.videoId).toBe(id);
    expect(l?.revisao).toBe(1);
    const { fontes, clipes } = l!.linha;
    let cursor = 0;
    for (const c of clipes) {
      expect(c.inicio).toBeCloseTo(cursor, 6);
      expect(c.saida - c.entrada).toBeGreaterThanOrEqual(LIMITES_DA_ABA.trechoMinimoS);
      const fonte = fontes.find((f) => f.id === c.fonte);
      expect(fonte).toBeDefined();
      expect(c.saida).toBeLessThanOrEqual(fonte!.duracao);
      cursor += c.saida - c.entrada;
    }
    expect(fontes.some((f) => !f.temAudio)).toBe(true);
  });

  it("um vídeo que ainda está sendo escolhido não tem linha do tempo", async () => {
    const { servico } = comRelogio();
    expect(await servico.obterLinhaDoTempo(MARCA_A, await primeiroDo(servico, MARCA_A, "enviando"))).toBeNull();
    expect(await servico.obterLinhaDoTempo(MARCA_A, await primeiroDo(servico, MARCA_A, "falhou"))).toBeNull();
  });

  it("salvar leva de volta à prévia, sem gastar ajuste, e sobe a revisão", async () => {
    const { servico } = comRelogio();
    const id = await primeiroDo(servico, MARCA_A, "para_ver");
    const lida = (await servico.obterLinhaDoTempo(MARCA_A, id))!;
    const mexida = { ...lida.linha, clipes: lida.linha.clipes.map((c, i) => (i === 0 ? { ...c, legenda: "Outra frase" } : c)) };

    const r = await servico.salvarLinhaDoTempo(MARCA_A, id, mexida, lida.revisao);
    expect(r.ok && r.dado).toMatchObject({ estado: "para_ver", ajustesRestantes: LIMITES_DA_ABA.ajustesPorVideo, pedido: { manual: true, feito: null } });
    const depois = (await servico.obterLinhaDoTempo(MARCA_A, id))!;
    expect(depois.revisao).toBe(lida.revisao + 1);
    expect(depois.linha.clipes[0]?.legenda).toBe("Outra frase");
  });

  it("salvar com uma revisão velha recusa, porque a edição mudou no meio", async () => {
    const { servico } = comRelogio();
    const id = await primeiroDo(servico, MARCA_A, "para_ver");
    const lida = (await servico.obterLinhaDoTempo(MARCA_A, id))!;
    await servico.salvarLinhaDoTempo(MARCA_A, id, lida.linha, lida.revisao);

    expect(await servico.salvarLinhaDoTempo(MARCA_A, id, lida.linha, lida.revisao)).toMatchObject({ ok: false, codigo: "linha-mudou" });
  });

  it("salvar recusa uma linha que não fecha (trecho menor que 1 segundo, passando do vídeo, buraco, vazia)", async () => {
    const { servico } = comRelogio();
    const id = await primeiroDo(servico, MARCA_A, "para_ver");
    const lida = (await servico.obterLinhaDoTempo(MARCA_A, id))!;
    const [primeiro, ...resto] = lida.linha.clipes;

    const curto = { ...lida.linha, clipes: [{ ...primeiro!, saida: primeiro!.entrada + 0.5 }, ...resto] };
    const passando = { ...lida.linha, clipes: [{ ...primeiro!, saida: 9999 }, ...resto] };
    const comBuraco = { ...lida.linha, clipes: [primeiro!, ...resto.map((c) => ({ ...c, inicio: c.inicio + 3 }))] };
    const vazia = { ...lida.linha, clipes: [] };

    for (const ruim of [curto, passando, comBuraco, vazia]) {
      expect(await servico.salvarLinhaDoTempo(MARCA_A, id, ruim, lida.revisao)).toMatchObject({ ok: false, codigo: "linha-invalida" });
    }
    expect((await servico.obterLinhaDoTempo(MARCA_A, id))?.revisao).toBe(lida.revisao);
  });

  it("depois de salvar, a tira de cortes mostra os trechos novos", async () => {
    const { servico } = comRelogio();
    const id = await primeiroDo(servico, MARCA_A, "para_ver");
    const lida = (await servico.obterLinhaDoTempo(MARCA_A, id))!;
    const semOUltimo = { ...lida.linha, clipes: lida.linha.clipes.slice(0, -1) };

    const r = await servico.salvarLinhaDoTempo(MARCA_A, id, semOUltimo, lida.revisao);
    expect(r.ok && r.dado.plano?.trechos.length).toBe(lida.linha.clipes.length - 1);
  });
});

describe("exemplo: o dado de uma marca nunca aparece para outra", () => {
  it("passa na prova de isolamento, a mesma que a implementação de verdade vai rodar", async () => {
    const { servico } = comRelogio();
    await provarIsolamentoEntreMarcas({
      servico,
      marcaA: MARCA_A,
      marcaB: MARCA_B,
      deA: {
        enviando: await primeiroDo(servico, MARCA_A, "enviando"),
        paraVer: await primeiroDo(servico, MARCA_A, "para_ver"),
        pronto: await primeiroDo(servico, MARCA_A, "pronto"),
      },
      deB: await primeiroDo(servico, MARCA_B, "para_ver"),
    });
  });

  it("a prova pega um vazamento: um serviço que deixa B aprovar o vídeo de A reprova", async () => {
    const { servico } = comRelogio();
    // Um serviço igual ao exemplo, menos num ponto: quem aprova o vídeo de A, com o id de A, passa por A, não importa a marca que pediu.
    const vazando: ServicoDaAbaEdicao = { ...servico, aprovar: (_marca, id) => servico.aprovar(MARCA_A, id) };

    await expect(
      provarIsolamentoEntreMarcas({
        servico: vazando,
        marcaA: MARCA_A,
        marcaB: MARCA_B,
        deA: {
          enviando: await primeiroDo(servico, MARCA_A, "enviando"),
          paraVer: await primeiroDo(servico, MARCA_A, "para_ver"),
          pronto: await primeiroDo(servico, MARCA_A, "pronto"),
        },
        deB: await primeiroDo(servico, MARCA_B, "para_ver"),
      }),
    ).rejects.toThrow();
  });

  it("criar com o roteiro de outra marca é recusado igual a um roteiro que não existe, e não cria nem gasta nada", async () => {
    const { servico } = comRelogio();
    const [roteiroDeA] = (await servico.contexto(MARCA_A)).roteiros;
    const [roteiroDeB] = (await servico.contexto(MARCA_B)).roteiros;
    expect(roteiroDeB).toBeDefined();
    expect(roteiroDeB?.id).not.toBe(roteiroDeA?.id);
    const antes = await servico.listar(MARCA_A);
    const usadasAntes = (await servico.contexto(MARCA_A)).uso.usadas;

    const alheio = await servico.criar(MARCA_A, { ...UM_VIDEO, roteiroId: roteiroDeB?.id ?? null });
    const inexistente = await servico.criar(MARCA_A, { ...UM_VIDEO, roteiroId: ROTEIRO_QUE_NAO_EXISTE });

    expect(alheio).toMatchObject({ ok: false, codigo: "sem-roteiro" });
    expect(alheio).toEqual(inexistente);
    expect(await servico.listar(MARCA_A)).toEqual(antes);
    expect((await servico.contexto(MARCA_A)).uso.usadas).toBe(usadasAntes);
  });

  it("o vídeo de referência do setor: um da lista da marca passa; um que não está nela é recusado e não cria nada", async () => {
    const { servico } = comRelogio();
    const [daLista] = (await servico.contexto(MARCA_A)).referenciasDoSetor;
    expect(daLista).toBeDefined();
    const com = (referenciaId: string): PedidoDeNovoVideo => ({ ...UM_VIDEO, pedido: { jeito: "referencia", origem: { tipo: "setor", referenciaId } } });

    expect((await servico.criar(MARCA_A, com(daLista?.id ?? ""))).ok).toBe(true);
    const antes = await servico.listar(MARCA_A);
    const recusado = await servico.criar(MARCA_A, com(REFERENCIA_QUE_NAO_EXISTE));

    expect(recusado).toMatchObject({ ok: false, codigo: "sem-referencia" });
    expect(await servico.listar(MARCA_A)).toEqual(antes);
  });

  it("a prova pega um vazamento: um serviço que deixa B criar com o roteiro de A reprova", async () => {
    const { servico } = comRelogio();
    const roteiroDeA = (await servico.contexto(MARCA_A)).roteiros[0]?.id;
    // O exemplo, menos a conferência do roteiro quando o número é o de A: o pedido de B passa, só que sem o roteiro.
    const vazando: ServicoDaAbaEdicao = { ...servico, criar: (marca, pedido) => servico.criar(marca, pedido.roteiroId === roteiroDeA ? { ...pedido, roteiroId: null } : pedido) };

    await expect(provarIsolamentoEntreMarcas({ ...(await cenarioDe(servico)), servico: vazando })).rejects.toThrow(/roteiro de A/);
  });

  it("a prova pega um vazamento: um serviço que aceita um vídeo de referência fora do setor da marca reprova", async () => {
    const { servico } = comRelogio();
    // O exemplo, menos a conferência da referência: qualquer id de referência do setor passa, e o pedido segue como um pedido comum.
    const vazando: ServicoDaAbaEdicao = {
      ...servico,
      criar: (marca, pedido) => servico.criar(marca, pedido.pedido.jeito === "referencia" && pedido.pedido.origem.tipo === "setor" ? { ...pedido, pedido: { jeito: "nada" } } : pedido),
    };

    await expect(provarIsolamentoEntreMarcas({ ...(await cenarioDe(servico)), servico: vazando })).rejects.toThrow(/referência que não existe/);
  });

  it("a prova pega um serviço que recusa até o roteiro e a referência da própria marca (ele passaria em todo caso de recusa)", async () => {
    const { servico } = comRelogio();
    const recusando: ServicoDaAbaEdicao = {
      ...servico,
      criar: async (marca, pedido) => (pedido.roteiroId !== null || pedido.pedido.jeito === "referencia" ? { ok: false, codigo: "sem-roteiro", frase: "recusado" } : servico.criar(marca, pedido)),
    };

    await expect(provarIsolamentoEntreMarcas({ ...(await cenarioDe(servico)), servico: recusando })).rejects.toThrow(/B não conseguiu criar/);
  });

  it("o que B cria não aparece para A, nem a edição que B gasta do mês dela", async () => {
    const { servico } = comRelogio();
    const antesA = (await servico.contexto(MARCA_A)).uso.usadas;
    const id = await criarUm(servico, MARCA_B);

    expect((await servico.listar(MARCA_A)).some((v) => v.id === id)).toBe(false);
    expect(await servico.obter(MARCA_A, id)).toBeNull();
    expect((await servico.contexto(MARCA_A)).uso.usadas).toBe(antesA);
  });
});
