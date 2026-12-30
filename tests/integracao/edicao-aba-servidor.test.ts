/**
 * A aba Edição ligada ao banco (`servicos/edicao-aba/servidor.ts`), contra o Postgres local: a prova de isolamento entre marcas com a implementação de verdade (marcas em SETORES diferentes), a
 * lista e o vídeo, o "Aprovar", o contexto do "Novo vídeo" e as três rotas de arquivo pelo id público. O criar, o envio, o cancelar e o pedir mudança estão em `edicao-aba-envio.test.ts`. As filas do
 * render e da decisão são trocadas por espiões: nada é montado nem decidido.
 */
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";

import { eq } from "drizzle-orm";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

const estado = vi.hoisted(() => ({
  sessao: null as null | { user: { id: string; email: string; role: string; name: string }; session: { userId: string }; verComo: null },
  verComo: false,
}));

vi.mock("next/headers", () => ({ cookies: async () => ({ set: () => undefined, get: () => undefined, delete: () => undefined }), headers: async () => new Headers() }));
vi.mock("@/lib/sessao", () => ({ sessaoAtual: async () => estado.sessao }));
vi.mock("@/lib/ver-como", async (importOriginal) => {
  const original = await importOriginal<typeof import("@/lib/ver-como")>();
  return { ...original, sessaoDoPainel: async () => estado.sessao, modoVerComoLigado: async () => estado.verComo };
});
vi.mock("@/lib/portao-cobranca", () => ({ recusaDaCobranca: async () => null }));
vi.mock("@/lib/log", () => ({ logger: { info: () => undefined, warn: () => undefined, error: () => undefined, debug: () => undefined, trace: () => undefined, fatal: () => undefined } }));

import { GUARDA_DO_EDITADO_MS, REFAZERES_POR_EDICAO } from "@/config/edicao";
import { db, getPool } from "@/db";
import { clientes, contas, contasConectadas, edicoes, membrosMarca, nichos, preferenciasUsuario, publicacoes, roteiros, user, videos, type EstadoDaEdicao, type ResultadoDaEdicao } from "@/db/schema";
import { nomeRelativoDaPrevia, nomeRelativoDoBruto, nomeRelativoDoEditado } from "@/edicao/arquivos";
import { hojeISO } from "@/lib/config";
import { provarIsolamentoEntreMarcas, type ParteSemLigar } from "@/servicos/edicao-aba/prova-de-isolamento";
import { criarServicoDoServidor } from "@/servicos/edicao-aba/servidor";
import { fraseDaEdicao } from "@/textos/edicao";

import { resetarSchema } from "../../scripts/resetar-schema";

const { GET: rotaPrevia } = await import("@/app/api/edicao-aba/[id]/previa/route");
const { GET: rotaVideo } = await import("@/app/api/edicao-aba/[id]/video/route");
const { GET: rotaLegenda } = await import("@/app/api/edicao-aba/[id]/legenda/route");

const SEM_LIGAR: ParteSemLigar[] = ["linhaDoTempo", "postar"];
const DIA = 24 * 60 * 60 * 1000;
const HORA = 60 * 60 * 1000;

let volume: string;
const anteriorEdicaoPasta = process.env.EDICAO_PASTA;
let nichoA: number;
let nichoB: number;
let marcaA: number;
let marcaB: number;
const enfileirarRender = vi.fn(async () => undefined);
const enfileirarDecisao = vi.fn(async () => undefined);
/** Quem está usando a aba (quem cria o vídeo). */
let quem = "aba-a";
const servico = () => criarServicoDoServidor({ enfileirarRender, enfileirarDecisao, usuarioDaSessao: async () => quem });

// ---------------------------------------------------------------------------
// Fixtures
// ---------------------------------------------------------------------------

async function criarMarca(sufixo: string, nichoId: number): Promise<number> {
  await db().insert(user).values({ id: `aba-${sufixo}`, name: sufixo, email: `aba-${sufixo}@exemplo.teste`, role: "cliente" });
  const [m] = await db()
    .insert(clientes)
    .values({ usuarioId: `aba-${sufixo}`, nome: `[teste] Marca ${sufixo}`, nichoId, perfis: { instagram: null, tiktok: null, youtube: null } })
    .returning();
  await db().insert(membrosMarca).values({ usuarioId: `aba-${sufixo}`, clienteId: m.id, papel: "dono" });
  await db().insert(preferenciasUsuario).values({ usuarioId: `aba-${sufixo}`, aceitouTermosEm: new Date() });
  return m.id;
}

async function criarRoteiro(clienteId: number, titulo: string, data = hojeISO()): Promise<number> {
  const [r] = await db()
    .insert(roteiros)
    .values({
      clienteId,
      data,
      tema: `tema de ${titulo}`,
      origem: "sugerido",
      objetivo: "alcance",
      conteudo: { titulo, duracaoS: 40, gancho: "g", corpo: "c", fechamento: "f", chamadaFinal: "salve este video", cartoes: null, porQueAssim: [], cenas: [], ondeGravar: "aqui", edicao: { textoNaTela: [], ritmoDeCorte: "moderado", recursos: [], audio: null, referencia: null }, evidencias: [], semEvidencia: false, forcaEvidencia: null },
    })
    .returning({ id: roteiros.id });
  return r.id;
}

function resultado(avisos: string[] = []): ResultadoDaEdicao {
  return {
    edl: { limiarSilencioDb: -30, duracao: 12.5, respiroFinal: 0.5, duracaoOrigem: 20, trechos: [{ origem: [0, 4.25], corteDepois: "pausa", destino: [0, 4.25], escala: 1 }, { origem: [6, 14.25], corteDepois: null, destino: [4.25, 12.5], escala: 1 }], alertas: [], palavrasMantidas: [0] },
    legenda: { blocos: [], srt: "1\n00:00:00,000 --> 00:00:01,000\nOI\n", palavrasChave: [] },
    titulo: { texto: "titulo", subtitulo: null },
    avisos,
    tentativas: 1,
    problemas: [],
    verificadaEm: null,
  };
}

async function arquivo(relativo: string, conteudo = "0123456789"): Promise<void> {
  const caminho = join(volume, ...relativo.split("/"));
  await mkdir(dirname(caminho), { recursive: true });
  await writeFile(caminho, conteudo);
}

type Edicao = { id: number; idPublico: string };

/** Uma edição no estado pedido, com os arquivos que aquele estado tem no servidor (no disco e nos campos). */
async function criarEdicao(clienteId: number, roteiroId: number, estadoDaEdicao: EstadoDaEdicao, extra: Partial<typeof edicoes.$inferInsert> = {}): Promise<Edicao> {
  const [e] = await db().insert(edicoes).values({ clienteId, roteiroId, estado: estadoDaEdicao, tamanhoBytes: 1000, tipoDoArquivo: "video/mp4" }).returning({ id: edicoes.id, idPublico: edicoes.idPublico });
  const temBruto = !["subindo", "enviando", "pronta", "falhou", "expirada"].includes(estadoDaEdicao);
  const temPrevia = ["previa_pronta", "aprovada", "montando_final"].includes(estadoDaEdicao);
  const pronta = estadoDaEdicao === "pronta";
  const valores: Partial<typeof edicoes.$inferInsert> = {
    duracaoS: "20.000",
    ...(temBruto ? { caminhoBruto: nomeRelativoDoBruto(e.id), brutoExpiraEm: new Date(Date.now() + 40 * HORA) } : {}),
    ...(temPrevia ? { caminhoPrevia: nomeRelativoDaPrevia(e.id), palavras: [{ texto: "oi", inicio: 0, fim: 1 }], energia: { db: [-20], duracao: 20 } } : {}),
    ...(temPrevia || pronta ? { resultado: resultado() } : {}),
    ...(pronta ? { caminhoEditado: nomeRelativoDoEditado(e.id), editadoExpiraEm: new Date(Date.now() + GUARDA_DO_EDITADO_MS), brutoApagadoEm: new Date() } : {}),
    ...extra,
  };
  if (temBruto) await arquivo(nomeRelativoDoBruto(e.id));
  if (temPrevia) await arquivo(nomeRelativoDaPrevia(e.id));
  if (pronta) await arquivo(nomeRelativoDoEditado(e.id));
  await db().update(edicoes).set(valores).where(eq(edicoes.id, e.id));
  return e;
}

/** Vídeos fora da curva de um setor, o bastante para a régua de "referência". */
async function criarReferencias(nichoId: number, prefixo: string): Promise<void> {
  const [conta] = await db().insert(contas).values({ plataforma: "instagram", handle: `conta_${prefixo}`, nichoId, origem: "coleta", taxaForaDaCurva: "0.5" }).returning({ id: contas.id });
  for (const n of [1, 2]) {
    await db()
      .insert(videos)
      .values({
        nichoId,
        contaId: conta.id,
        plataforma: "instagram",
        idExterno: `${prefixo}-${n}`,
        url: `https://exemplo.invalido/${prefixo}-${n}`,
        titulo: `Referencia ${prefixo} ${n}`,
        duracaoS: 30,
        publicadoEm: new Date(Date.now() - n * DIA),
        views: 200_000,
        foraDaCurva: "8",
        velocidadeRelativa: "5",
        serveDeModelo: true,
        origem: "coleta",
        idioma: "pt",
        analise: { assunto: `assunto ${prefixo}`, gancho: "g", estrutura: "e", fechamento: "f", chamadaFinal: "c", porQueFuncionou: "p", formato: "fala_para_camera" } as never,
      });
  }
}

function entrar(sufixo: string | null): void {
  estado.sessao = sufixo ? { user: { id: `aba-${sufixo}`, email: `aba-${sufixo}@exemplo.teste`, role: "cliente", name: sufixo }, session: { userId: `aba-${sufixo}` }, verComo: null } : null;
}

beforeAll(async () => {
  volume = await mkdtemp(join(tmpdir(), "aba-servidor-"));
  process.env.EDICAO_PASTA = volume;
  await resetarSchema(db());
  const setores = await db()
    .insert(nichos)
    .values([
      { slug: "aba-setor-a", nome: "Setor A", termos: [] },
      { slug: "aba-setor-b", nome: "Setor B", termos: [] },
    ])
    .returning();
  [nichoA, nichoB] = setores.map((n) => n.id);
  marcaA = await criarMarca("a", nichoA);
  marcaB = await criarMarca("b", nichoB);
  await criarReferencias(nichoA, "setorA");
  await criarReferencias(nichoB, "setorB");
}, 180_000);

afterAll(async () => {
  if (anteriorEdicaoPasta === undefined) delete process.env.EDICAO_PASTA;
  else process.env.EDICAO_PASTA = anteriorEdicaoPasta;
  await rm(volume, { recursive: true, force: true });
  await getPool().end();
});

beforeEach(async () => {
  await db().delete(publicacoes);
  await db().delete(edicoes);
  await db().delete(roteiros);
  await db().delete(contasConectadas);
  estado.sessao = null;
  estado.verComo = false;
  quem = "aba-a";
  enfileirarRender.mockClear();
  enfileirarDecisao.mockClear();
});

/** O cenário da prova: os três vídeos de A e um de B, com um roteiro de hoje cada. */
async function cenario() {
  const roteiroA = await criarRoteiro(marcaA, "Roteiro de A");
  const roteiroB = await criarRoteiro(marcaB, "Roteiro de B");
  const enviando = await criarEdicao(marcaA, roteiroA, "enviando");
  const paraVer = await criarEdicao(marcaA, roteiroA, "previa_pronta");
  const pronto = await criarEdicao(marcaA, roteiroA, "pronta");
  const deB = await criarEdicao(marcaB, roteiroB, "previa_pronta");
  return { roteiroA, roteiroB, enviando, paraVer, pronto, deB };
}

// ---------------------------------------------------------------------------

describe("isolamento: o dado de uma marca nunca aparece para outra, contra o banco", () => {
  it("o contexto das duas marcas tem o que a prova precisa provar", async () => {
    await cenario();

    const [a, b] = await Promise.all([servico().contexto(marcaA), servico().contexto(marcaB)]);

    // Sem referências nas duas, ou com as mesmas, o laço das referências da prova ficaria vazio e não provaria nada.
    expect(a.referenciasDoSetor.length).toBeGreaterThan(0);
    expect(b.referenciasDoSetor.length).toBeGreaterThan(0);
    expect(a.referenciasDoSetor.filter((r) => b.referenciasDoSetor.some((o) => o.id === r.id))).toEqual([]);
    expect(a.roteiros).toHaveLength(1);
    expect(b.roteiros).toHaveLength(1);
  });

  it("passa na prova de isolamento, a mesma do exemplo, com criar, cancelar e pedir mudança ligados", async () => {
    const { enviando, paraVer, pronto, deB } = await cenario();
    // Na parte 4c quem cria é a marca B, com um roteiro de hoje que ainda não tem vídeo em andamento (o mais novo vem primeiro no contexto).
    await criarRoteiro(marcaB, "Roteiro novo de B");
    quem = "aba-b";

    await provarIsolamentoEntreMarcas({
      servico: servico(),
      marcaA,
      marcaB,
      deA: { enviando: enviando.idPublico, paraVer: paraVer.idPublico, pronto: pronto.idPublico },
      deB: deB.idPublico,
      semLigar: SEM_LIGAR,
    });

    // A prova tenta o "aprovar" como B nos vídeos de A: nada entrou na fila do render. Na da decisão, só o pedido do DONO (a parte 6 da prova).
    expect(enfileirarRender).not.toHaveBeenCalled();
    expect(enfileirarDecisao).toHaveBeenCalledExactlyOnceWith(paraVer.id, 1);
  });
});

describe("a lista e a contagem", () => {
  it("do mais novo para o mais antigo, sem a que expirou, com o título do roteiro e o estado traduzido", async () => {
    const { roteiroA, enviando, paraVer, pronto } = await cenario();
    const falhou = await criarEdicao(marcaA, roteiroA, "falhou", { motivo: fraseDaEdicao("sem-fala") });
    const revisao = await criarEdicao(marcaA, roteiroA, "para_revisao", { motivo: fraseDaEdicao("em-revisao") });
    const expirada = await criarEdicao(marcaA, roteiroA, "expirada");
    const ordem = [revisao, falhou, pronto, paraVer, enviando];
    for (const [i, e] of ordem.entries()) await db().update(edicoes).set({ atualizadaEm: new Date(Date.now() - i * HORA) }).where(eq(edicoes.id, e.id));

    const lista = await servico().listar(marcaA);

    expect(lista.map((v) => v.id)).toEqual(ordem.map((e) => e.idPublico));
    expect(lista.map((v) => v.id)).not.toContain(expirada.idPublico);
    expect(lista.map((v) => [v.estado, v.etapa])).toEqual([["falhou", null], ["falhou", null], ["pronto", null], ["para_ver", null], ["enviando", "enviando"]]);
    expect(lista.map((v) => v.falha)).toEqual(["em-revisao", "sem-fala", null, null, null]);
    expect(lista.every((v) => v.titulo === "Roteiro de A" && v.capaUrl === null && v.postadoEm === null)).toBe(true);
    expect(await servico().contarParaVer(marcaA)).toBe(1);
  });

  it("a duração é a do vídeo planejado quando há plano, senão a do enviado, e o prazo é o do arquivo que existe", async () => {
    const { enviando, paraVer, pronto } = await cenario();

    const lista = await servico().listar(marcaA);
    const de = (e: Edicao) => lista.find((v) => v.id === e.idPublico)!;

    expect(de(paraVer).duracaoS).toBe(13);
    expect(de(enviando).duracaoS).toBe(20);
    expect(de(enviando).guardadoAte).toBeNull();
    expect(Date.parse(de(paraVer).guardadoAte!)).toBeGreaterThan(Date.now() + 39 * HORA);
    expect(Date.parse(de(pronto).guardadoAte!)).toBeGreaterThan(Date.now() + 6 * DIA);
  });

  it("postado: só com publicação feita depois que o vídeo ficou pronto, do mesmo roteiro; antiga ou falha não vale", async () => {
    const { roteiroA, pronto } = await cenario();
    const publicar = (estadoDaPublicacao: "publicada" | "falhou", criadaEm: Date) =>
      db().insert(publicacoes).values({ clienteId: marcaA, roteiroId: roteiroA, tipo: "reels", estado: estadoDaPublicacao, tamanhoBytes: 1, tipoDoArquivo: "video/mp4", criadaEm, terminadaEm: criadaEm });
    const situacao = async () => (await servico().listar(marcaA)).find((v) => v.id === pronto.idPublico)!;

    await publicar("publicada", new Date(Date.now() - 3 * DIA));
    expect((await situacao()).estado).toBe("pronto");
    await db().delete(publicacoes);
    await publicar("falhou", new Date());
    expect((await situacao()).estado).toBe("pronto");
    await db().delete(publicacoes);
    const feita = new Date();
    await publicar("publicada", feita);

    expect(await situacao()).toMatchObject({ estado: "postado", postadoEm: feita.toISOString() });
    expect((await servico().obter(marcaA, pronto.idPublico))?.acoes.postar).toEqual({ disponivel: false, motivo: "nesta-etapa" });
  });
});

describe("um vídeo por inteiro", () => {
  it("para ver: prévia por id público, plano, avisos sem segundo, ajustes e botões", async () => {
    const { paraVer } = await cenario();
    await db().update(edicoes).set({ resultado: resultado(["Você disse 3 e o roteiro diz 4."]), refeitas: 1 }).where(eq(edicoes.id, paraVer.id));

    const v = (await servico().obter(marcaA, paraVer.idPublico))!;

    expect(v).toMatchObject({ estado: "para_ver", quantidadeDeVideos: 1, duracaoDosEnviadosS: 20, ajustesRestantes: REFAZERES_POR_EDICAO - 1, pedido: null, fila: null, instagram: null });
    expect(v.previaUrl).toBe(`/api/edicao-aba/${paraVer.idPublico}/previa`);
    expect(v.finalUrl).toBeNull();
    expect(v.legendaUrl).toBeNull();
    expect(v.avisos).toEqual([{ segundo: null, texto: "Você disse 3 e o roteiro diz 4." }]);
    expect(v.plano).toEqual({ videos: [{ numero: 1, duracaoS: 20, capaUrl: null }], trechos: [{ video: 1, duracaoS: 4.3 }, { video: 1, duracaoS: 8.3 }] });
    expect(v.legendaDoPost).toBe("Roteiro de A\n\nsalve este video");
    expect(v.acoes).toMatchObject({ assistir: { disponivel: true }, aprovar: { disponivel: true }, pedirMudanca: { disponivel: true }, baixar: { disponivel: false, motivo: "nesta-etapa" } });
  });

  it("pronto: vídeo e legenda por id público, e o Instagram ligado aparece sem o arroba", async () => {
    const { pronto } = await cenario();
    await db().insert(contasConectadas).values({ clienteId: marcaA, contaId: "17840000000000001", nome: "clinica.sorriso", metaUsuarioId: "1", tokenCifrado: "so-um-teste" });

    const v = (await servico().obter(marcaA, pronto.idPublico))!;

    expect(v.finalUrl).toBe(`/api/edicao-aba/${pronto.idPublico}/video`);
    expect(v.legendaUrl).toBe(`/api/edicao-aba/${pronto.idPublico}/legenda`);
    expect(v.previaUrl).toBeNull();
    expect(v.instagram).toBe("clinica.sorriso");
    expect(v.acoes).toMatchObject({ baixar: { disponivel: true }, baixarLegenda: { disponivel: true }, postar: { disponivel: false, motivo: "ainda-nao-ligado" } });
  });

  it("esperando o render: quantos estão na frente e quantos minutos", async () => {
    const { roteiroA } = await cenario();
    const naFila = await criarEdicao(marcaA, roteiroA, "verificado", { atualizadaEm: new Date() });

    const v = (await servico().obter(marcaA, naFila.idPublico))!;

    expect(v).toMatchObject({ estado: "editando", etapa: "na_vez" });
    expect(v.fila).toEqual({ aFrente: 0, minutos: 1 });
  });

  it("a que expirou, a de outra marca e um id torto não existem", async () => {
    const { roteiroA, deB } = await cenario();
    const expirada = await criarEdicao(marcaA, roteiroA, "expirada");

    for (const id of [expirada.idPublico, deB.idPublico, "nao-e-uuid", "11111111-1111-4111-8111-111111111111"]) expect(await servico().obter(marcaA, id), id).toBeNull();
    expect(await servico().cancelar(marcaA, expirada.idPublico)).toMatchObject({ codigo: "video-nao-achado" });
  });
});

describe("aprovar", () => {
  it("da prévia para a fila do vídeo final, uma vez só", async () => {
    const { paraVer } = await cenario();

    const r = await servico().aprovar(marcaA, paraVer.idPublico);

    expect(r).toMatchObject({ ok: true, dado: { id: paraVer.idPublico, estado: "editando", etapa: "montando_final" } });
    expect(enfileirarRender).toHaveBeenCalledExactlyOnceWith(paraVer.id, "final", 0);
    expect((await db().select({ estado: edicoes.estado }).from(edicoes).where(eq(edicoes.id, paraVer.id)))[0].estado).toBe("aprovada");
    expect(await servico().aprovar(marcaA, paraVer.idPublico)).toMatchObject({ ok: false, codigo: "nao-e-a-hora" });
    expect(enfileirarRender).toHaveBeenCalledTimes(1);
  });

  it("fora da hora e sem o bruto no servidor, recusa com a frase e não enfileira", async () => {
    const { enviando, paraVer } = await cenario();
    await rm(join(volume, ...nomeRelativoDoBruto(paraVer.id).split("/")));

    expect(await servico().aprovar(marcaA, enviando.idPublico)).toMatchObject({ ok: false, codigo: "nao-e-a-hora" });
    expect(await servico().aprovar(marcaA, paraVer.idPublico)).toMatchObject({ ok: false, codigo: "arquivo-saiu", frase: fraseDaEdicao("arquivo-saiu") });
    expect(enfileirarRender).not.toHaveBeenCalled();
  });

  it("o que ainda não se faz pela aba responde ao dono que não está ligado, e nada muda", async () => {
    const { paraVer } = await cenario();
    const antes = await db().select().from(edicoes).orderBy(edicoes.id);
    const s = servico();

    const linha = { fontes: [], clipes: [], estiloDaLegenda: { tamanho: 1, cor: "#ffffff", caixaAlta: false, posicao: { vertical: "base" as const } } };
    for (const r of [await s.salvarLinhaDoTempo(marcaA, paraVer.idPublico, linha, 1), await s.postar(marcaA, paraVer.idPublico, { onde: "reels", legenda: "x" })]) {
      expect(r).toMatchObject({ ok: false, codigo: "ainda-nao-ligado" });
    }
    expect(await s.obterLinhaDoTempo(marcaA, paraVer.idPublico)).toBeNull();
    expect(await db().select().from(edicoes).orderBy(edicoes.id)).toEqual(antes);
  });
});

describe("o contexto do novo vídeo", () => {
  it("só os roteiros de hoje, as referências do setor com duração e data, o uso do mês e o que o envio já faz", async () => {
    await cenario();
    await criarRoteiro(marcaA, "Roteiro de ontem", "2020-01-01");

    const c = await servico().contexto(marcaA);

    expect(c.roteiros.map((r) => r.titulo)).toEqual(["Roteiro de A"]);
    expect(c.referenciasDoSetor.map((r) => r.titulo).sort()).toEqual(["Referencia setorA 1", "Referencia setorA 2"]);
    expect(c.referenciasDoSetor.every((r) => r.duracaoS === 30 && !Number.isNaN(Date.parse(r.noArDesde)))).toBe(true);
    expect(c.uso.usadas).toBeGreaterThan(0);
    expect(c.podeEnviar).toEqual({ disponivel: true });
    expect(c.avisoNoCelular).toEqual({ disponivel: false, motivo: "ainda-nao-ligado" });
    expect(c.ligado).toEqual({ videosPorEdicao: 1, roteiroObrigatorio: true, jeitos: ["nada"] });
  });

  it("com o mês cheio, o envio vem apagado com esse motivo", async () => {
    const { roteiroA } = await cenario();
    for (let i = 0; i < 30; i++) await criarEdicao(marcaA, roteiroA, "pronta");

    expect((await servico().contexto(marcaA)).podeEnviar).toEqual({ disponivel: false, motivo: "limite-do-mes" });
  });
});

describe("rotas de arquivo pelo id público, com o banco", () => {
  const pedir = (rota: typeof rotaPrevia, id: string) => rota(new Request(`http://localhost/api/edicao-aba/${id}/x`), { params: Promise.resolve({ id }) });

  beforeEach(() => vi.stubEnv("EDICAO_ABA_ATIVA", "1"));

  it("o dono assiste à prévia, baixa o vídeo e a legenda; outra marca e um id inventado são iguais a não existir", async () => {
    const { paraVer, pronto, deB } = await cenario();
    entrar("a");

    const previa = await pedir(rotaPrevia, paraVer.idPublico);
    expect([previa.status, await previa.text()]).toEqual([200, "0123456789"]);
    expect((await pedir(rotaVideo, pronto.idPublico)).status).toBe(200);
    const srt = await pedir(rotaLegenda, pronto.idPublico);
    expect(await srt.text()).toContain("OI");

    const inexistente = await pedir(rotaPrevia, "11111111-1111-4111-8111-111111111111");
    expect(inexistente.status).toBe(404);
    const corpo = await inexistente.text();
    for (const resposta of [await pedir(rotaPrevia, deB.idPublico), await pedir(rotaPrevia, pronto.idPublico), await pedir(rotaPrevia, "abc")]) {
      expect(resposta.status).toBe(404);
      expect(await resposta.text()).toBe(corpo);
    }
    entrar("b");
    for (const [rota, id] of [[rotaPrevia, paraVer.idPublico], [rotaVideo, pronto.idPublico], [rotaLegenda, pronto.idPublico]] as const) expect((await pedir(rota, id)).status).toBe(404);
  });

  it("com a chave desligada nada responde, nem para o dono", async () => {
    const { paraVer } = await cenario();
    entrar("a");
    vi.stubEnv("EDICAO_ABA_ATIVA", "");

    expect((await pedir(rotaPrevia, paraVer.idPublico)).status).toBe(404);
  });

  it("no \"ver como\" nada baixa (403), e sem sessão é 401", async () => {
    const { paraVer } = await cenario();
    entrar("a");
    estado.verComo = true;
    expect((await pedir(rotaPrevia, paraVer.idPublico)).status).toBe(403);
    estado.verComo = false;
    entrar(null);
    expect((await pedir(rotaPrevia, paraVer.idPublico)).status).toBe(401);
  });
});
