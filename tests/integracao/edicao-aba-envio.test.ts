/**
 * O envio pela aba Edição, contra o Postgres local, o ffmpeg e o ffprobe de verdade (vídeos sintéticos gerados aqui): criar (o que se aceita, o que se recusa antes de gastar e a cota sem corrida),
 * mandar o arquivo pela rota do id público, cancelar (antes, no meio e depois de o navegador abortar) e pedir mudança na prévia. A fila do pg-boss é um espião e a porta da cobrança, uma chave do
 * teste. O isolamento entre marcas com a prova do contrato está em `edicao-aba-servidor.test.ts`.
 */
import { execFileSync } from "node:child_process";
import { existsSync } from "node:fs";
import { mkdir, mkdtemp, readdir, readFile, rm, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { and, eq, ne } from "drizzle-orm";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

const estado = vi.hoisted(() => ({
  sessao: null as null | { user: { id: string; email: string; role: string; name: string }; session: { userId: string }; verComo: null | object },
  verComo: false,
  barrada: false,
  discoCheio: false,
  enfileirados: [] as { fila: string; dados: unknown }[],
}));

/** Os arquivos que o servidor abriu para escrever, para o teste conferir que fecharam. */
const escritas = vi.hoisted(() => [] as import("node:fs").WriteStream[]);

vi.mock("node:fs", async (importOriginal) => {
  const original = await importOriginal<typeof import("node:fs")>();
  const createWriteStream = (...args: Parameters<typeof original.createWriteStream>) => {
    const escrita = original.createWriteStream(...args);
    escritas.push(escrita);
    return escrita;
  };
  return { ...original, createWriteStream, default: { ...original, createWriteStream } };
});
vi.mock("next/headers", () => ({ cookies: async () => ({ set: () => undefined, get: () => undefined, delete: () => undefined }), headers: async () => new Headers() }));
vi.mock("@/lib/sessao", () => ({ sessaoAtual: async () => estado.sessao }));
vi.mock("@/servicos/disco", async (importOriginal) => {
  const original = await importOriginal<typeof import("@/servicos/disco")>();
  const { fraseDaEdicao } = await import("@/textos/edicao");
  return {
    ...original,
    // O disco de verdade, a não ser que o teste diga que está cheio.
    recusaPorDiscoCritico: async (...args: Parameters<typeof original.recusaPorDiscoCritico>) =>
      estado.discoCheio ? { status: 503 as const, codigo: "disco-cheio" as const, frase: fraseDaEdicao("disco-cheio") } : original.recusaPorDiscoCritico(...args),
  };
});
vi.mock("@/lib/ver-como", async (importOriginal) => {
  const original = await importOriginal<typeof import("@/lib/ver-como")>();
  return { ...original, sessaoDoPainel: async () => estado.sessao, modoVerComoLigado: async () => estado.verComo };
});
vi.mock("@/lib/portao-cobranca", async () => {
  const { NextResponse } = await import("next/server");
  return { recusaDaCobranca: async () => (estado.barrada ? NextResponse.json({ erro: "assinatura" }, { status: 402 }) : null) };
});
vi.mock("@/lib/log", () => ({ logger: { info: () => undefined, warn: () => undefined, error: () => undefined, debug: () => undefined, trace: () => undefined, fatal: () => undefined } }));
vi.mock("@/jobs/fila", async (importOriginal) => {
  const original = await importOriginal<typeof import("@/jobs/fila")>();
  return {
    ...original,
    garantirBossPronto: async () => undefined,
    boss: () => ({ send: async (fila: string, dados: unknown) => void estado.enfileirados.push({ fila, dados }) }),
  };
});

import { pedidoDeNovoVideoSchema } from "@/app/(painel)/(completo)/edicao/validacao";
import { LIMITES_DA_EDICAO } from "@/config/edicao";
import { db, getPool } from "@/db";
import { clientes, edicoes, membrosMarca, nichos, preferenciasUsuario, roteiros, user, type EstadoDaEdicao } from "@/db/schema";
import { nomeRelativoDoBruto } from "@/edicao/arquivos";
import { abrirRecebimento, recebimentosDaMarca } from "@/edicao/recebimentos";
import { sondarVideo } from "@/edicao/sondagem";
import { FILAS } from "@/jobs/fila";
import { hojeISO } from "@/lib/config";
import { receberVideoDaEdicao, usoDoMes } from "@/servicos/edicao";
import type { PedidoDeNovoVideo } from "@/servicos/edicao-aba/contrato";
import { criarServicoDoServidor, type DepsDoServicoDaAba } from "@/servicos/edicao-aba/servidor";
import { fraseDaEdicao } from "@/textos/edicao";
import { fraseDeRoteiroQueNaoSeEdita, frasesDoEnvioAindaNaoLigado } from "@/textos/edicao-aba";
import { VERSAO_TERMOS_EM } from "@/textos/termos";

import { resetarSchema } from "../../scripts/resetar-schema";

const { PUT: enviarRota } = await import("@/app/api/edicao-aba/[id]/video/route");
const { PUT: enviarPelaTelaDeHoje } = await import("@/app/api/edicao/[id]/video/route");

let pasta: string;
let volume: string;
const anteriorEdicaoPasta = process.env.EDICAO_PASTA;
let videoBom: Buffer;
let video4k: Buffer;
let marcaA: number;
let marcaB: number;

const enfileirarDecisao = vi.fn(async () => undefined);
/** O serviço como o app o usa: quem cria é a pessoa da sessão do painel. */
const servico = (deps: DepsDoServicoDaAba = {}) => criarServicoDoServidor({ enfileirarDecisao, ...deps });

// ---------------------------------------------------------------------------
// Fixtures
// ---------------------------------------------------------------------------

function ffmpeg(...args: string[]): void {
  execFileSync("ffmpeg", ["-nostdin", "-y", "-v", "error", ...args], { stdio: "pipe" });
}

async function criarPessoa(id: string, clienteId: number): Promise<void> {
  await db().insert(user).values({ id, name: id, email: `${id}@exemplo.teste`, role: "cliente" });
  await db().insert(membrosMarca).values({ usuarioId: id, clienteId, papel: "dono" });
  await db().insert(preferenciasUsuario).values({ usuarioId: id, aceitouTermosEm: new Date() });
}

function entrar(id: string | null, verComo: object | null = null): void {
  estado.sessao = id ? { user: { id, email: `${id}@exemplo.teste`, role: "cliente", name: id }, session: { userId: id }, verComo } : null;
}

async function criarRoteiro(clienteId: number, titulo = "Roteiro", data = hojeISO()): Promise<number> {
  const [r] = await db()
    .insert(roteiros)
    .values({
      clienteId,
      data,
      tema: `tema de ${titulo}`,
      origem: "sugerido",
      objetivo: "alcance",
      conteudo: { titulo, duracaoS: 40, gancho: "g", corpo: "c", fechamento: "f", chamadaFinal: "salve", cartoes: null, porQueAssim: [], cenas: [], ondeGravar: "aqui", edicao: { textoNaTela: [], ritmoDeCorte: "moderado", recursos: [], audio: null, referencia: null }, evidencias: [], semEvidencia: false, forcaEvidencia: null },
    })
    .returning({ id: roteiros.id });
  return r.id;
}

async function inserirEdicao(clienteId: number, roteiroId: number, estadoDaEdicao: EstadoDaEdicao, extra: Partial<typeof edicoes.$inferInsert> = {}) {
  const [e] = await db()
    .insert(edicoes)
    .values({ clienteId, roteiroId, estado: estadoDaEdicao, tamanhoBytes: 1000, tipoDoArquivo: "video/mp4", ...extra })
    .returning({ id: edicoes.id, idPublico: edicoes.idPublico });
  return e;
}

/** Uma edição com a prévia pronta e tudo o que o motor precisa para refazer: o bruto no volume, a fala e a energia. */
async function edicaoNaPrevia(clienteId: number, roteiroId: number) {
  const e = await inserirEdicao(clienteId, roteiroId, "previa_pronta", { palavras: [{ texto: "oi", inicio: 0, fim: 1 }], energia: { db: [-20], duracao: 6 } });
  const relativo = nomeRelativoDoBruto(e.id);
  await mkdir(join(volume, "bruto"), { recursive: true });
  await writeFile(join(volume, ...relativo.split("/")), "bruto");
  await db().update(edicoes).set({ caminhoBruto: relativo }).where(eq(edicoes.id, e.id));
  return e;
}

const arquivo = (bytes: number, extra: Partial<PedidoDeNovoVideo["videos"][number]> = {}) => ({ nome: "take.mp4", duracaoS: 6, bytes, ...extra });
const pedido = (roteiroId: number | null, extra: Partial<PedidoDeNovoVideo> = {}): PedidoDeNovoVideo => ({ videos: [arquivo(videoBom.length)], roteiroId, pedido: { jeito: "nada" }, ...extra });

async function linha(idPublico: string) {
  const [e] = await db().select().from(edicoes).where(eq(edicoes.idPublico, idPublico));
  return e;
}

/** Cria pela aba e devolve o id público. Falha o teste se for recusado. */
async function abrir(clienteId: number, roteiroId: number, bytes = videoBom.length): Promise<string> {
  const r = await servico().criar(clienteId, pedido(roteiroId, { videos: [arquivo(bytes)] }));
  expect(r).toMatchObject({ ok: true });
  if (!r.ok) throw new Error(r.codigo);
  return r.dado.videoId;
}

const DA_PAGINA: Record<string, string> = { host: "localhost", origin: "http://localhost" };

function mandar(idPublico: string, corpo: Buffer | ReadableStream<Uint8Array>, tamanho: number, cabecalhos: Record<string, string> = DA_PAGINA) {
  return enviarRota(
    new Request(`http://localhost/api/edicao-aba/${idPublico}/video`, {
      method: "PUT",
      headers: { "content-type": "video/mp4", "content-length": String(tamanho), ...cabecalhos },
      body: corpo as BodyInit,
      duplex: "half",
    } as RequestInit & { duplex: "half" }),
    { params: Promise.resolve({ id: idPublico }) },
  );
}

async function arquivosNoBruto(): Promise<string[]> {
  return (await readdir(join(volume, "bruto")).catch(() => [])).sort();
}

/** Um corpo que o teste alimenta aos poucos, para cancelar no meio do envio. */
function corpoControlado() {
  let controle!: ReadableStreamDefaultController<Uint8Array>;
  const corpo = new ReadableStream<Uint8Array>({ start: (c) => void (controle = c) });
  return { corpo, controle };
}

/** Espera o arquivo parcial do envio desta edição aparecer com pelo menos `bytes`. */
async function esperarParcial(edicaoId: number, bytes: number): Promise<void> {
  await vi.waitFor(
    async () => {
      const nome = (await arquivosNoBruto()).find((n) => n.startsWith(`ed-${edicaoId}.`) && n.endsWith(".parte"));
      expect(nome).toBeDefined();
      expect((await stat(join(volume, "bruto", nome!))).size).toBeGreaterThanOrEqual(bytes);
    },
    { timeout: 10_000, interval: 25 },
  );
}

beforeAll(async () => {
  pasta = await mkdtemp(join(tmpdir(), "aba-envio-videos-"));
  volume = await mkdtemp(join(tmpdir(), "aba-envio-volume-"));
  process.env.EDICAO_PASTA = volume;
  const imagem = (tamanho: string, taxa: number) => ["-f", "lavfi", "-i", `testsrc2=size=${tamanho}:rate=${taxa}`];
  const som = ["-f", "lavfi", "-i", "sine=frequency=300:sample_rate=16000"];
  const codecs = ["-c:v", "libx264", "-preset", "ultrafast", "-pix_fmt", "yuv420p", "-c:a", "aac", "-shortest"];
  ffmpeg(...imagem("360x640", 15), ...som, "-t", "6", ...codecs, join(pasta, "bom.mp4"));
  ffmpeg(...imagem("2160x3840", 2), ...som, "-t", "4", ...codecs, join(pasta, "quatro-k.mp4"));
  videoBom = await readFile(join(pasta, "bom.mp4"));
  video4k = await readFile(join(pasta, "quatro-k.mp4"));

  await resetarSchema(db());
  const [nicho] = await db().insert(nichos).values({ slug: "aba-envio", nome: "Aba envio", termos: [] }).returning();
  const perfis = { instagram: null, tiktok: null, youtube: null };
  const marcas = await db()
    .insert(clientes)
    .values([
      { nome: "[teste] Marca do envio A", nichoId: nicho.id, perfis },
      { nome: "[teste] Marca do envio B", nichoId: nicho.id, perfis },
    ])
    .returning({ id: clientes.id });
  [marcaA, marcaB] = marcas.map((m) => m.id);
  await criarPessoa("envio-a", marcaA);
  await criarPessoa("envio-a2", marcaA);
  await criarPessoa("envio-b", marcaB);
}, 180_000);

afterAll(async () => {
  if (anteriorEdicaoPasta === undefined) delete process.env.EDICAO_PASTA;
  else process.env.EDICAO_PASTA = anteriorEdicaoPasta;
  await rm(pasta, { recursive: true, force: true });
  await rm(volume, { recursive: true, force: true });
  vi.unstubAllEnvs();
  await getPool().end();
});

beforeEach(async () => {
  await db().delete(edicoes);
  await db().delete(roteiros);
  await db().update(preferenciasUsuario).set({ aceitouTermosEm: new Date() });
  await rm(join(volume, "bruto"), { recursive: true, force: true });
  vi.stubEnv("EDICAO_ABA_ATIVA", "1");
  entrar("envio-a");
  estado.verComo = false;
  estado.barrada = false;
  estado.discoCheio = false;
  estado.enfileirados.length = 0;
  enfileirarDecisao.mockClear();
});

// ---------------------------------------------------------------------------

describe("o tipo que a tela manda é só uma dica do navegador: quem decide são os bytes do envio", () => {
  /** O pedido como a tela o manda: passa pela mesma validação da ação. */
  const daTela = (roteiroId: number, bytes: number, extra: { tipo?: string } = {}) =>
    pedidoDeNovoVideoSchema.parse({ videos: [{ nome: "semextensao", duracaoS: 6, bytes, ...extra }], roteiroId, pedido: { jeito: "nada" } });

  it("um vídeo sem extensão, com tipo de vídeo, é aceito e o tipo chega à edição", async () => {
    const roteiro = await criarRoteiro(marcaA);

    const r = await servico().criar(marcaA, daTela(roteiro, videoBom.length, { tipo: "video/mp4" }));

    expect(r).toMatchObject({ ok: true });
    if (r.ok) expect(await linha(r.dado.videoId)).toMatchObject({ tipoDoArquivo: "video/mp4", estado: "subindo" });
  });

  it("sem extensão e sem tipo continua recusado, sem abrir edição nem gastar", async () => {
    const roteiro = await criarRoteiro(marcaA);

    expect(await servico().criar(marcaA, daTela(roteiro, videoBom.length))).toMatchObject({ ok: false, codigo: "arquivo-tipo" });
    expect(await db().select().from(edicoes)).toEqual([]);
    expect((await usoDoMes(marcaA)).usadas).toBe(0);
  });

  it("dizer que é vídeo não faz passar o que não é: os bytes que chegam são conferidos", async () => {
    const lixo = Buffer.alloc(1000, 7);
    const roteiro = await criarRoteiro(marcaA);
    const r = await servico().criar(marcaA, daTela(roteiro, lixo.length, { tipo: "video/mp4" }));
    expect(r).toMatchObject({ ok: true });
    if (!r.ok) return;

    const resposta = await mandar(r.dado.videoId, lixo, lixo.length);

    expect(resposta.status).toBe(422);
    expect(await resposta.json()).toMatchObject({ codigo: "arquivo-tipo" });
    expect((await linha(r.dado.videoId)).estado).toBe("falhou");
  });
});

describe("criar pela aba: o que se manda", () => {
  it("um vídeo com o roteiro de hoje e 'deixar com a gente' abre a edição da marca, em nome da pessoa, e gasta uma edição do mês", async () => {
    const roteiro = await criarRoteiro(marcaA, "O de hoje");

    const id = await abrir(marcaA, roteiro);

    expect(await linha(id)).toMatchObject({ clienteId: marcaA, roteiroId: roteiro, criadaPor: "envio-a", estado: "subindo", tamanhoBytes: videoBom.length });
    expect(await servico().listar(marcaA)).toMatchObject([{ id, titulo: "O de hoje", estado: "enviando" }]);
    expect((await usoDoMes(marcaA)).usadas).toBe(1);
  });

  it("o .MOV do iPhone, com a extensão em maiúsculas e sem tipo, é aceito", async () => {
    const roteiro = await criarRoteiro(marcaA);

    expect(await servico().criar(marcaA, pedido(roteiro, { videos: [arquivo(1000, { nome: "IMG_1234.MOV" })] }))).toMatchObject({ ok: true });
  });

  it.each([
    ["nenhum vídeo", { videos: [] }, "sem-videos", null],
    ["dois vídeos", { videos: [arquivo(10), arquivo(10)] }, "videos-demais", frasesDoEnvioAindaNaoLigado.umVideoPorVez],
    ["sem roteiro", { roteiroId: null }, "sem-roteiro", frasesDoEnvioAindaNaoLigado.semRoteiro],
    ["pedido escrito", { pedido: { jeito: "escrever" as const, texto: "curtinho" } }, "ainda-nao-ligado", frasesDoEnvioAindaNaoLigado.pedidoPorTexto],
    ["pedido falado", { pedido: { jeito: "falar" as const, texto: "curtinho" } }, "ainda-nao-ligado", frasesDoEnvioAindaNaoLigado.pedidoPorTexto],
    ["referência do setor", { pedido: { jeito: "referencia" as const, origem: { tipo: "setor" as const, referenciaId: "1" } } }, "ainda-nao-ligado", frasesDoEnvioAindaNaoLigado.referencia],
    ["referência por link", { pedido: { jeito: "referencia" as const, origem: { tipo: "link" as const, url: "https://exemplo.invalido/v" } } }, "ainda-nao-ligado", frasesDoEnvioAindaNaoLigado.referencia],
  ])("%s: recusado com o motivo, sem abrir edição nem gastar", async (_nome, extra, codigo, frase) => {
    const roteiro = await criarRoteiro(marcaA);

    const r = await servico().criar(marcaA, pedido(roteiro, extra));

    expect(r).toMatchObject({ ok: false, codigo, ...(frase ? { frase } : {}) });
    expect(await db().select().from(edicoes)).toEqual([]);
    expect((await usoDoMes(marcaA)).usadas).toBe(0);
  });

  it("o roteiro tem de ser de hoje e desta marca: o de ontem, o da outra marca e um inventado respondem igual", async () => {
    const ontem = await criarRoteiro(marcaA, "Ontem", "2020-01-01");
    const daOutra = await criarRoteiro(marcaB, "Da outra");

    const respostas = [await servico().criar(marcaA, pedido(ontem)), await servico().criar(marcaA, pedido(daOutra)), await servico().criar(marcaA, pedido(2_000_000_000))];

    expect(respostas[0]).toMatchObject({ ok: false, codigo: "sem-roteiro" });
    expect(respostas[1]).toEqual(respostas[0]);
    expect(respostas[2]).toEqual(respostas[0]);
    expect(await db().select().from(edicoes)).toEqual([]);
  });

  it("o roteiro de vídeo longo e o sem fala não são oferecidos nem abrem edição", async () => {
    const curto = await criarRoteiro(marcaA, "curto e falado");
    const longo = await criarRoteiro(marcaA, "longo");
    const semFala = await criarRoteiro(marcaA, "sem fala");
    await db().update(roteiros).set({ duracaoDoVideo: "longo" }).where(eq(roteiros.id, longo));
    await db().update(roteiros).set({ estilo: "sem_fala" }).where(eq(roteiros.id, semFala));

    expect((await servico().contexto(marcaA)).roteiros).toEqual([{ id: curto, titulo: "curto e falado" }]);
    for (const roteiro of [longo, semFala]) {
      expect(await servico().criar(marcaA, pedido(roteiro))).toMatchObject({ ok: false, codigo: "sem-roteiro", frase: fraseDeRoteiroQueNaoSeEdita });
    }
    expect(await db().select().from(edicoes)).toEqual([]);
    expect((await usoDoMes(marcaA)).usadas).toBe(0);
  });

  it("sem os termos em vigor aceitos não cria nada", async () => {
    const roteiro = await criarRoteiro(marcaA);
    const recusa = async () => expect(await servico().criar(marcaA, pedido(roteiro))).toMatchObject({ ok: false, codigo: "termos-pendentes" });

    await db().update(preferenciasUsuario).set({ aceitouTermosEm: new Date(VERSAO_TERMOS_EM.getTime() - 1000) }).where(eq(preferenciasUsuario.usuarioId, "envio-a"));
    await recusa();
    await db().update(preferenciasUsuario).set({ aceitouTermosEm: null }).where(eq(preferenciasUsuario.usuarioId, "envio-a"));
    await recusa();
    expect(await db().select().from(edicoes)).toEqual([]);
  });

  it("no 'ver como' e sem sessão não há em nome de quem criar", async () => {
    const roteiro = await criarRoteiro(marcaA);

    entrar("envio-a", { pessoa: "outra" });
    expect(await servico().criar(marcaA, pedido(roteiro))).toMatchObject({ ok: false, codigo: "video-nao-achado" });
    entrar(null);
    expect(await servico().criar(marcaA, pedido(roteiro))).toMatchObject({ ok: false, codigo: "video-nao-achado" });
    expect(await db().select().from(edicoes)).toEqual([]);
  });

  it("disco crítico, tipo errado, vazio e grande demais não abrem edição", async () => {
    const roteiro = await criarRoteiro(marcaA);
    const limparAgora = vi.fn(async () => undefined);
    const comDiscoCheio = servico({ disco: { medir: async () => ({ usadoPercentual: 95 }), limites: { atencao: 80, critico: 90 }, limparAgora } });

    expect(await comDiscoCheio.criar(marcaA, pedido(roteiro))).toMatchObject({ ok: false, codigo: "disco-cheio" });
    expect(limparAgora).toHaveBeenCalled();
    for (const [video, codigo] of [
      [arquivo(1000, { nome: "planilha.avi" }), "arquivo-tipo"],
      [arquivo(1000, { nome: "take.mp4", tipo: "image/png" }), "arquivo-tipo"],
      [arquivo(0), "arquivo-vazio"],
      [arquivo(LIMITES_DA_EDICAO.bytesMax + 1), "arquivo-grande"],
    ] as const) {
      expect(await servico().criar(marcaA, pedido(roteiro, { videos: [video] })), codigo).toMatchObject({ ok: false, codigo });
    }
    expect(await db().select().from(edicoes)).toEqual([]);
  });

  it("o teto de 30 do mês e o teto de gasto valem", async () => {
    const roteiro = await criarRoteiro(marcaA);
    const outro = await criarRoteiro(marcaA);
    await inserirEdicao(marcaA, outro, "falhou", { custoIaUsd: "100" });

    expect(await servico().criar(marcaA, pedido(roteiro))).toMatchObject({ ok: false, codigo: "teto-do-mes" });

    await db().delete(edicoes);
    for (let i = 0; i < LIMITES_DA_EDICAO.edicoesPorMes; i++) await inserirEdicao(marcaA, outro, "pronta");
    expect(await servico().criar(marcaA, pedido(roteiro))).toMatchObject({ ok: false, codigo: "limite-do-mes" });
  });

  it("duplo toque: os dois pedidos voltam com o mesmo id e gastam uma edição só", async () => {
    const roteiro = await criarRoteiro(marcaA);

    const [um, dois] = await Promise.all([servico().criar(marcaA, pedido(roteiro)), servico().criar(marcaA, pedido(roteiro))]);

    expect(um).toMatchObject({ ok: true });
    expect(dois).toEqual(um);
    expect(await db().select().from(edicoes)).toHaveLength(1);
  });

  it("pedir de novo antes de o arquivo começar devolve o mesmo id; outro arquivo, outra pessoa ou o envio já começado, não", async () => {
    const roteiro = await criarRoteiro(marcaA);
    const id = await abrir(marcaA, roteiro);

    expect(await abrir(marcaA, roteiro)).toBe(id);
    expect(await servico().criar(marcaA, pedido(roteiro, { videos: [arquivo(videoBom.length + 1)] }))).toMatchObject({ ok: false, codigo: "em-andamento" });
    entrar("envio-a2");
    expect(await servico().criar(marcaA, pedido(roteiro))).toMatchObject({ ok: false, codigo: "em-andamento" });
    entrar("envio-a");
    await db().update(edicoes).set({ estado: "enviando" });
    expect(await servico().criar(marcaA, pedido(roteiro))).toMatchObject({ ok: false, codigo: "em-andamento" });
    expect(await db().select().from(edicoes)).toHaveLength(1);
  });

  it("na última vaga do mês, dois pedidos ao mesmo tempo: um entra e o outro ouve que o mês acabou", async () => {
    const usado = await criarRoteiro(marcaA);
    for (let i = 0; i < LIMITES_DA_EDICAO.edicoesPorMes - 1; i++) await inserirEdicao(marcaA, usado, "pronta");
    const [um, dois] = [await criarRoteiro(marcaA, "um"), await criarRoteiro(marcaA, "dois")];

    const respostas = await Promise.all([servico().criar(marcaA, pedido(um)), servico().criar(marcaA, pedido(dois))]);

    expect(respostas.filter((r) => r.ok)).toHaveLength(1);
    expect(respostas.find((r) => !r.ok)).toMatchObject({ codigo: "limite-do-mes" });
    const contadas = await db()
      .select({ id: edicoes.id })
      .from(edicoes)
      .where(and(eq(edicoes.clienteId, marcaA), ne(edicoes.estado, "falhou")));
    expect(contadas).toHaveLength(LIMITES_DA_EDICAO.edicoesPorMes);
  });

  it("na última vaga do mês, o pedido repetido devolve o mesmo vídeo em vez de dizer que o mês acabou", async () => {
    const usado = await criarRoteiro(marcaA);
    for (let i = 0; i < LIMITES_DA_EDICAO.edicoesPorMes - 1; i++) await inserirEdicao(marcaA, usado, "pronta");
    const roteiro = await criarRoteiro(marcaA);
    const id = await abrir(marcaA, roteiro);

    expect(await abrir(marcaA, roteiro)).toBe(id);

    expect((await usoDoMes(marcaA)).usadas).toBe(LIMITES_DA_EDICAO.edicoesPorMes);
  });
});

describe("o envio do arquivo pelo id público", () => {
  it("confere os bytes, guarda no volume, põe na fila da transcrição e o vídeo passa a editando", async () => {
    const id = await abrir(marcaA, await criarRoteiro(marcaA));

    const resposta = await mandar(id, videoBom, videoBom.length);

    expect([resposta.status, await resposta.json()]).toEqual([200, { ok: true }]);
    const e = await linha(id);
    expect(e).toMatchObject({ estado: "guardado", caminhoBruto: nomeRelativoDoBruto(e.id), largura: 360, altura: 640 });
    expect((await readFile(join(volume, ...nomeRelativoDoBruto(e.id).split("/")))).equals(videoBom)).toBe(true);
    expect(estado.enfileirados).toEqual([{ fila: FILAS.transcreverEdicao, dados: { edicaoId: e.id } }]);
    expect(await servico().listar(marcaA)).toMatchObject([{ id, estado: "editando", etapa: "ouvindo" }]);
  });

  it("um vídeo que não serve é recusado com a frase, não fica no disco nem conta no mês, e aparece como falha", async () => {
    const id = await abrir(marcaA, await criarRoteiro(marcaA), video4k.length);

    const resposta = await mandar(id, video4k, video4k.length);

    expect([resposta.status, await resposta.json()]).toEqual([422, { erro: fraseDaEdicao("qualidade-alta"), codigo: "qualidade-alta" }]);
    expect(await arquivosNoBruto()).toEqual([]);
    expect((await usoDoMes(marcaA)).usadas).toBe(0);
    expect(await servico().listar(marcaA)).toMatchObject([{ id, estado: "falhou", falha: "qualidade-alta" }]);
  });

  it("outra marca, sem sessão, 'ver como', origem de fora, chave desligada e assinatura vencida: nada é gravado", async () => {
    const id = await abrir(marcaA, await criarRoteiro(marcaA));
    const status = async (cabecalhos?: Record<string, string>) => (await mandar(id, videoBom, videoBom.length, cabecalhos)).status;

    entrar("envio-b");
    expect(await status()).toBe(404);
    entrar(null);
    expect(await status()).toBe(401);
    entrar("envio-a");
    estado.verComo = true;
    expect(await status()).toBe(403);
    estado.verComo = false;
    expect(await status({ host: "localhost", origin: "https://outro.exemplo.teste" })).toBe(403);
    vi.stubEnv("EDICAO_ABA_ATIVA", "");
    expect(await status()).toBe(404);
    vi.stubEnv("EDICAO_ABA_ATIVA", "1");
    estado.barrada = true;
    expect(await status()).toBe(402);

    expect((await linha(id)).estado).toBe("subindo");
    expect(await arquivosNoBruto()).toEqual([]);
  });
});

describe("cancelar o envio", () => {
  const CANCELADO = fraseDaEdicao("envio-cancelado");

  it("antes de o arquivo chegar: some da aba, não conta no mês, cancelar de novo não é erro e dá para mandar outro", async () => {
    const roteiro = await criarRoteiro(marcaA);
    const id = await abrir(marcaA, roteiro);

    expect(await servico().cancelar(marcaA, id)).toEqual({ ok: true, dado: null });

    expect(await linha(id)).toMatchObject({ estado: "falhou", motivo: CANCELADO, caminhoBruto: null });
    expect(await servico().listar(marcaA)).toEqual([]);
    expect(await servico().obter(marcaA, id)).toBeNull();
    expect((await usoDoMes(marcaA)).usadas).toBe(0);
    expect(await servico().cancelar(marcaA, id)).toEqual({ ok: true, dado: null });
    expect(await abrir(marcaA, roteiro)).not.toBe(id);
    // O envio que chega depois do cancelamento não entra na edição cancelada.
    expect((await mandar(id, videoBom, videoBom.length)).status).toBe(409);
    expect(await arquivosNoBruto()).toEqual([]);
  });

  it("no meio do envio: o que chegava não fica no disco, o envio termina recusado e a edição fica cancelada", async () => {
    const id = await abrir(marcaA, await criarRoteiro(marcaA));
    const { id: numero } = await linha(id);
    const { corpo, controle } = corpoControlado();
    const metade = Math.floor(videoBom.length / 2);
    const envio = mandar(id, corpo, videoBom.length);
    controle.enqueue(new Uint8Array(videoBom.subarray(0, metade)));
    await esperarParcial(numero, metade);

    expect(await servico().cancelar(marcaA, id)).toEqual({ ok: true, dado: null });
    controle.enqueue(new Uint8Array(videoBom.subarray(metade)));
    controle.close();

    expect((await envio).status).toBeGreaterThanOrEqual(400);
    expect(await arquivosNoBruto()).toEqual([]);
    expect(await linha(id)).toMatchObject({ estado: "falhou", motivo: CANCELADO, caminhoBruto: null, recebidaEm: null });
    expect(estado.enfileirados).toEqual([]);
  });

  it("no meio de um envio que depois quebra: a falha do envio não passa por cima do cancelado", async () => {
    const id = await abrir(marcaA, await criarRoteiro(marcaA));
    const { id: numero } = await linha(id);
    const { corpo, controle } = corpoControlado();
    const envio = mandar(id, corpo, videoBom.length);
    controle.enqueue(new Uint8Array(videoBom.subarray(0, 1000)));
    await esperarParcial(numero, 1000);

    expect(await servico().cancelar(marcaA, id)).toEqual({ ok: true, dado: null });
    controle.error(new Error("a rede caiu"));

    // O cancelamento já interrompeu o recebimento: a queda da rede que chega depois não conta.
    expect((await envio).status).toBe(409);
    expect(await arquivosNoBruto()).toEqual([]);
    expect(await linha(id)).toMatchObject({ estado: "falhou", motivo: CANCELADO });
  });

  it("o navegador aborta antes de pedir o cancelamento: o envio dado como interrompido vira cancelado", async () => {
    const id = await abrir(marcaA, await criarRoteiro(marcaA));
    const { corpo, controle } = corpoControlado();
    const envio = mandar(id, corpo, videoBom.length);
    controle.enqueue(new Uint8Array(videoBom.subarray(0, 1000)));
    controle.error(new Error("abortado"));
    expect((await envio).status).toBe(400);
    expect(await linha(id)).toMatchObject({ estado: "falhou", motivo: fraseDaEdicao("envio-interrompido") });

    expect(await servico().cancelar(marcaA, id)).toEqual({ ok: true, dado: null });

    expect(await linha(id)).toMatchObject({ estado: "falhou", motivo: CANCELADO });
    expect(await servico().listar(marcaA)).toEqual([]);
  });

  it("só apaga o que é do envio desta edição", async () => {
    const id = await abrir(marcaA, await criarRoteiro(marcaA));
    const { id: numero } = await linha(id);
    const desta = [`ed-${numero}.video`, `ed-${numero}.0123456789ab.parte`];
    const alheios = [`ed-${numero}1.0123456789ab.parte`, `ed-${numero}1.video`, `ed-${numero}.anotacao`, `ed-${numero + 1000}.video`];
    await mkdir(join(volume, "bruto"), { recursive: true });
    for (const nome of [...desta, ...alheios]) await writeFile(join(volume, "bruto", nome), "x");

    await servico().cancelar(marcaA, id);

    expect(await arquivosNoBruto()).toEqual(alheios.sort());
    for (const nome of desta) expect(existsSync(join(volume, "bruto", nome))).toBe(false);
  });

  it("só o que está sendo enviado se cancela, e só pela própria marca", async () => {
    const roteiro = await criarRoteiro(marcaA);
    const outros: [EstadoDaEdicao, Partial<typeof edicoes.$inferInsert>][] = [
      ["guardado", {}],
      ["previa_pronta", {}],
      ["pronta", {}],
      ["falhou", { motivo: fraseDaEdicao("arquivo-tipo") }],
      // Interrompido só vale se o arquivo nunca chegou inteiro.
      ["falhou", { motivo: fraseDaEdicao("envio-interrompido"), recebidaEm: new Date() }],
    ];
    for (const [estadoDaEdicao, extra] of outros) {
      const e = await inserirEdicao(marcaA, roteiro, estadoDaEdicao, extra);
      const antes = await linha(e.idPublico);
      expect(await servico().cancelar(marcaA, e.idPublico), estadoDaEdicao).toMatchObject({ ok: false, codigo: "nao-e-a-hora" });
      expect(await linha(e.idPublico)).toEqual(antes);
    }
    const enviando = await inserirEdicao(marcaA, roteiro, "enviando");
    expect(await servico().cancelar(marcaB, enviando.idPublico)).toMatchObject({ ok: false, codigo: "video-nao-achado" });
    expect((await linha(enviando.idPublico)).estado).toBe("enviando");
  });
});

describe("cancelar para o que está chegando, e o teto de envios abertos por marca", () => {
  const CANCELADO = fraseDaEdicao("envio-cancelado");

  /** Um envio que mandou um pedaço e parou: não manda mais nada, não fecha e não quebra. */
  async function envioParado(idPublico: string) {
    const { id: numero } = await linha(idPublico);
    const { corpo, controle } = corpoControlado();
    const envio = mandar(idPublico, corpo, videoBom.length);
    controle.enqueue(new Uint8Array(videoBom.subarray(0, 1000)));
    await esperarParcial(numero, 1000);
    return { envio, controle, numero };
  }

  /** O mesmo vídeo pela porta da tela de hoje (`PUT /api/edicao/<número>/video`). */
  async function mandarPelaTelaDeHoje(numero: number, corpo: Buffer | ReadableStream<Uint8Array>) {
    return enviarPelaTelaDeHoje(
      new Request(`http://localhost/api/edicao/${numero}/video`, {
        method: "PUT",
        headers: { "content-type": "video/mp4", "content-length": String(videoBom.length) },
        body: corpo as BodyInit,
        duplex: "half",
      } as RequestInit & { duplex: "half" }),
      { params: Promise.resolve({ id: String(numero) }) },
    );
  }

  beforeEach(() => {
    escritas.length = 0;
  });

  it("com o navegador parado, o envio termina na hora, o arquivo fecha antes de a conta baixar, nada fica no disco e dá para mandar de novo", async () => {
    const roteiro = await criarRoteiro(marcaA);
    const id = await abrir(marcaA, roteiro);
    const { envio } = await envioParado(id);
    expect(recebimentosDaMarca(marcaA)).toBe(1);
    let abertosQuandoFechou = -1;
    escritas[0].once("close", () => void (abertosQuandoFechou = recebimentosDaMarca(marcaA)));

    expect(await servico().cancelar(marcaA, id)).toEqual({ ok: true, dado: null });
    // Ninguém mais mexe no corpo: se o cancelamento não acordar a leitura, este `await` não termina.
    const resposta = await envio;

    expect([resposta.status, await resposta.json()]).toEqual([409, { erro: CANCELADO, codigo: "envio-cancelado" }]);
    expect(resposta.headers.get("connection")).toBe("close");
    expect(escritas).toHaveLength(1);
    expect(escritas[0].closed).toBe(true);
    expect(abertosQuandoFechou).toBe(1);
    expect(recebimentosDaMarca(marcaA)).toBe(0);
    expect(await arquivosNoBruto()).toEqual([]);
    expect(await linha(id)).toMatchObject({ estado: "falhou", motivo: CANCELADO, caminhoBruto: null });
    expect(estado.enfileirados).toEqual([]);

    const outro = await abrir(marcaA, roteiro);
    expect((await mandar(outro, videoBom, videoBom.length)).status).toBe(200);
  });

  it("criar, mandar, parar e cancelar em ciclo não acumula envios abertos nem arquivos, e não gasta o mês", async () => {
    const roteiro = await criarRoteiro(marcaA);
    for (let volta = 1; volta <= 5; volta++) {
      const id = await abrir(marcaA, roteiro);
      const { envio } = await envioParado(id);
      expect(await servico().cancelar(marcaA, id)).toEqual({ ok: true, dado: null });
      expect((await envio).status, `volta ${volta}`).toBe(409);
      expect(recebimentosDaMarca(marcaA), `volta ${volta}`).toBe(0);
      expect(await arquivosNoBruto(), `volta ${volta}`).toEqual([]);
    }
    // Cinco arquivos abertos de verdade (sem isto, "todos fechados" valeria para lista vazia).
    expect(escritas).toHaveLength(5);
    expect(escritas.filter((e) => !e.closed)).toEqual([]);
    expect((await usoDoMes(marcaA)).usadas).toBe(0);
  });

  it("no máximo dois vídeos chegando por marca, somando as duas portas; pela aba a recusa não mexe na edição; outra marca passa; cancelar abre a vaga", async () => {
    const [um, dois, tres] = [await criarRoteiro(marcaA, "um"), await criarRoteiro(marcaA, "dois"), await criarRoteiro(marcaA, "três")];
    const primeiro = await abrir(marcaA, um);
    const segundo = await abrir(marcaA, dois);
    const terceiro = await abrir(marcaA, tres);
    const parado = await envioParado(primeiro);
    // O segundo vai pela tela de hoje: as duas portas contam juntas.
    const { id: numeroDoSegundo } = await linha(segundo);
    const naTelaDeHoje = corpoControlado();
    const envioDaTelaDeHoje = mandarPelaTelaDeHoje(numeroDoSegundo, naTelaDeHoje.corpo);
    naTelaDeHoje.controle.enqueue(new Uint8Array(videoBom.subarray(0, 1000)));
    await esperarParcial(numeroDoSegundo, 1000);
    expect(recebimentosDaMarca(marcaA)).toBe(2);

    const { id: numeroDoTerceiro } = await linha(terceiro);
    const recusada = await mandar(terceiro, videoBom, videoBom.length);
    expect([recusada.status, await recusada.json()]).toEqual([429, { erro: fraseDaEdicao("envios-demais"), codigo: "envios-demais" }]);
    expect(recusada.headers.get("retry-after")).toBe("60");
    expect(await linha(terceiro)).toMatchObject({ estado: "subindo", motivo: null });
    expect((await arquivosNoBruto()).filter((n) => n.startsWith(`ed-${numeroDoTerceiro}.`))).toEqual([]);
    expect((await usoDoMes(marcaA)).usadas).toBe(3);

    entrar("envio-b");
    const daOutra = await abrir(marcaB, await criarRoteiro(marcaB));
    expect((await mandar(daOutra, videoBom, videoBom.length)).status).toBe(200);
    entrar("envio-a");

    expect(await servico().cancelar(marcaA, primeiro)).toEqual({ ok: true, dado: null });
    expect((await parado.envio).status).toBe(409);
    expect((await mandar(terceiro, videoBom, videoBom.length)).status).toBe(200);

    // A rede do segundo cai: a vaga dele também volta.
    naTelaDeHoje.controle.error(new Error("a rede caiu"));
    expect((await envioDaTelaDeHoje).status).toBe(400);
    expect(recebimentosDaMarca(marcaA)).toBe(0);
  });

  it("pela tela de hoje, o envio recusado antes de receber dá a edição por falha: a vaga do mês volta e a pessoa manda de novo", async () => {
    const [um, dois, tres] = [await criarRoteiro(marcaA, "um"), await criarRoteiro(marcaA, "dois"), await criarRoteiro(marcaA, "três")];
    const parados = [await envioParado(await abrir(marcaA, um)), await envioParado(await abrir(marcaA, dois))];
    const terceiro = await abrir(marcaA, tres);
    const { id: numero } = await linha(terceiro);
    expect((await usoDoMes(marcaA)).usadas).toBe(3);

    const demais = await mandarPelaTelaDeHoje(numero, videoBom);

    expect([demais.status, await demais.json()]).toEqual([429, { erro: fraseDaEdicao("envios-demais"), codigo: "envios-demais" }]);
    expect(await linha(terceiro)).toMatchObject({ estado: "falhou", motivo: fraseDaEdicao("envios-demais") });
    expect((await usoDoMes(marcaA)).usadas).toBe(2);
    for (const parado of parados) parado.controle.error(new Error("a rede caiu"));
    for (const parado of parados) await parado.envio;

    // Disco cheio: a mesma coisa, e o mesmo roteiro aceita outra edição na hora.
    const outra = await abrir(marcaA, tres);
    expect(outra).not.toBe(terceiro);
    estado.discoCheio = true;
    const cheio = await mandarPelaTelaDeHoje((await linha(outra)).id, videoBom);
    expect(cheio.status).toBe(503);
    expect(await linha(outra)).toMatchObject({ estado: "falhou", motivo: fraseDaEdicao("disco-cheio") });
    // Pela aba, disco cheio não mexe: a tela repete o envio com o mesmo id.
    estado.discoCheio = false;
    const daAba = await abrir(marcaA, tres);
    estado.discoCheio = true;
    expect((await mandar(daAba, videoBom, videoBom.length)).status).toBe(503);
    expect(await linha(daAba)).toMatchObject({ estado: "subindo", motivo: null });
  });

  it("o 429 não derruba a edição que já tem um envio chegando (o segundo toque, entre a reserva e a gravação)", async () => {
    const id = await abrir(marcaA, await criarRoteiro(marcaA));
    const { id: numero } = await linha(id);
    // O primeiro PUT desta edição já reservou o recebimento e ainda não passou a `enviando`; outro vídeo da marca ocupa a segunda vaga.
    const reservas = [abrirRecebimento(marcaA, numero)!, abrirRecebimento(marcaA, numero + 1_000_000)!];
    try {
      expect((await mandarPelaTelaDeHoje(numero, videoBom)).status).toBe(429);
      expect(await linha(id)).toMatchObject({ estado: "subindo", motivo: null });
    } finally {
      for (const reserva of reservas) reserva.fechar();
    }
  });

  it("três PUT juntos no mesmo id (dois pela aba, um pela tela de hoje), dez vezes: sempre um guarda e a edição fica inteira", async () => {
    for (let volta = 1; volta <= 10; volta++) {
      const id = await abrir(marcaA, await criarRoteiro(marcaA, `volta ${volta}`));
      const { id: numero } = await linha(id);

      const respostas = await Promise.all([mandar(id, videoBom, videoBom.length), mandar(id, videoBom, videoBom.length), mandarPelaTelaDeHoje(numero, videoBom)]);

      expect(respostas.filter((r) => r.status === 200), `volta ${volta}: ${respostas.map((r) => r.status).join(",")}`).toHaveLength(1);
      expect(await linha(id), `volta ${volta}`).toMatchObject({ estado: "guardado" });
      // Sai do caminho para a volta seguinte não bater no teto do mês.
      await db().delete(edicoes);
    }
  });

  it("cancelar a edição de outra marca não interrompe o envio dela", async () => {
    const id = await abrir(marcaA, await criarRoteiro(marcaA));
    const { envio, controle } = await envioParado(id);

    expect(await servico().cancelar(marcaB, id)).toMatchObject({ ok: false, codigo: "video-nao-achado" });
    controle.enqueue(new Uint8Array(videoBom.subarray(1000)));
    controle.close();

    expect((await envio).status).toBe(200);
  });
});

describe("pedir mudança na prévia", () => {
  it("o pedido, limpo, entra na decisão seguinte e o vídeo passa a refazendo", async () => {
    const e = await edicaoNaPrevia(marcaA, await criarRoteiro(marcaA));

    const r = await servico().pedirMudanca(marcaA, e.idPublico, "  tirar   o começo\ne deixar a legenda maior ");

    expect(r).toMatchObject({ ok: true, dado: { id: e.idPublico, estado: "editando", etapa: "refazendo", ajustesRestantes: 2, pedido: null } });
    expect(await linha(e.idPublico)).toMatchObject({ estado: "transcrito", refeitas: 1, pedidosDeAjuste: ["tirar o começo e deixar a legenda maior"] });
    expect(enfileirarDecisao).toHaveBeenCalledExactlyOnceWith(e.id, 1);
  });

  it("até três pedidos: o quarto é recusado e o botão apaga", async () => {
    const e = await edicaoNaPrevia(marcaA, await criarRoteiro(marcaA));
    const voltar = () => db().update(edicoes).set({ estado: "previa_pronta" }).where(eq(edicoes.id, e.id));

    for (const n of [1, 2, 3]) {
      expect(await servico().pedirMudanca(marcaA, e.idPublico, `pedido ${n}`), `pedido ${n}`).toMatchObject({ ok: true });
      await voltar();
    }

    expect(await servico().pedirMudanca(marcaA, e.idPublico, "mais um")).toMatchObject({ ok: false, codigo: "refazer-demais" });
    expect((await servico().obter(marcaA, e.idPublico))?.acoes.pedirMudanca).toEqual({ disponivel: false, motivo: "ajustes-esgotados" });
    expect((await linha(e.idPublico)).pedidosDeAjuste).toHaveLength(3);
    expect(enfileirarDecisao).toHaveBeenCalledTimes(3);
  });

  it("vazio, longo demais e fora da hora não gastam nada; 300 letras ainda cabem", async () => {
    const roteiro = await criarRoteiro(marcaA);
    const e = await edicaoNaPrevia(marcaA, roteiro);
    const enviando = await inserirEdicao(marcaA, roteiro, "enviando");

    expect(await servico().pedirMudanca(marcaA, e.idPublico, " \n ")).toMatchObject({ ok: false, codigo: "motivo-vazio" });
    expect(await servico().pedirMudanca(marcaA, e.idPublico, "a".repeat(301))).toMatchObject({ ok: false, codigo: "pedido-grande" });
    expect(await servico().pedirMudanca(marcaA, enviando.idPublico, "x")).toMatchObject({ ok: false, codigo: "nao-e-a-hora" });
    expect(await linha(e.idPublico)).toMatchObject({ estado: "previa_pronta", refeitas: 0, pedidosDeAjuste: null });
    expect(enfileirarDecisao).not.toHaveBeenCalled();

    expect(await servico().pedirMudanca(marcaA, e.idPublico, "a".repeat(300))).toMatchObject({ ok: true });
  });

  it("sem o bruto ou sem a fala guardados, o motor não refaz", async () => {
    const e = await edicaoNaPrevia(marcaA, await criarRoteiro(marcaA));
    await db().update(edicoes).set({ palavras: null }).where(eq(edicoes.id, e.id));

    expect((await servico().obter(marcaA, e.idPublico))?.acoes.pedirMudanca).toEqual({ disponivel: false, motivo: "arquivo-saiu" });
    expect(await servico().pedirMudanca(marcaA, e.idPublico, "x")).toMatchObject({ ok: false, codigo: "arquivo-saiu" });
    expect(enfileirarDecisao).not.toHaveBeenCalled();
  });
});

describe("quem cancelou recebe sempre 409 envio-cancelado", () => {
  const CANCELADO = fraseDaEdicao("envio-cancelado");
  const RESPOSTA = { ok: false, codigo: "envio-cancelado", status: 409 };

  /** Um envio pelo serviço, parado logo depois de o arquivo estar inteiro no disco e antes (ou depois) de o vídeo ser conferido. */
  async function paradoNaConferencia(idPublico: string, momento: "antes" | "depois") {
    const { id: numero } = await linha(idPublico);
    let soltar!: () => void;
    const portao = new Promise<void>((resolver) => (soltar = resolver));
    let chegou!: () => void;
    const naConferencia = new Promise<void>((resolver) => (chegou = resolver));
    const envio = receberVideoDaEdicao(
      { clienteId: marcaA, edicaoId: numero, corpo: new Blob([new Uint8Array(videoBom)]).stream(), tamanhoDoPedido: videoBom.length },
      {
        sondar: async (caminho) => {
          if (momento === "antes") {
            chegou();
            await portao;
            return sondarVideo(caminho);
          }
          const sondagem = await sondarVideo(caminho);
          chegou();
          await portao;
          return sondagem;
        },
      },
    );
    await naConferencia;
    return { envio, soltar, numero };
  }

  it.each(["antes", "depois"] as const)("cancelar com o arquivo já inteiro no disco, %s de o vídeo ser conferido", async (momento) => {
    const id = await abrir(marcaA, await criarRoteiro(marcaA));
    const { envio, soltar } = await paradoNaConferencia(id, momento);

    expect(await servico().cancelar(marcaA, id)).toEqual({ ok: true, dado: null });
    soltar();

    expect(await envio).toMatchObject(RESPOSTA);
    expect(await linha(id)).toMatchObject({ estado: "falhou", motivo: CANCELADO, caminhoBruto: null });
    expect(await arquivosNoBruto()).toEqual([]);
  });

  it("vale a linha mesmo sem o aviso: o cancelar grava a edição antes de avisar quem está recebendo", async () => {
    const id = await abrir(marcaA, await criarRoteiro(marcaA));
    const { envio, soltar, numero } = await paradoNaConferencia(id, "antes");

    await db().update(edicoes).set({ estado: "falhou", motivo: CANCELADO }).where(eq(edicoes.id, numero));
    soltar();

    expect(await envio).toMatchObject(RESPOSTA);
  });

  it("o PUT que chega depois de cancelado ouve que foi cancelado", async () => {
    const id = await abrir(marcaA, await criarRoteiro(marcaA));
    await servico().cancelar(marcaA, id);

    const resposta = await mandar(id, videoBom, videoBom.length);

    expect([resposta.status, await resposta.json()]).toEqual([409, { erro: CANCELADO, codigo: "envio-cancelado" }]);
  });

  it("PUT e cancelar disparados juntos, 12 vezes: quando o cancelar vale, o PUT responde 409 envio-cancelado", async () => {
    for (let volta = 0; volta < 12; volta++) {
      const id = await abrir(marcaA, await criarRoteiro(marcaA, `volta ${volta}`));
      const [envio, cancelar] = await Promise.all([mandar(id, videoBom, videoBom.length), new Promise((resolver) => setTimeout(resolver, (volta % 4) * 4)).then(() => servico().cancelar(marcaA, id))]);

      if (cancelar.ok) expect([envio.status, ((await envio.json()) as { codigo?: string }).codigo], `volta ${volta}`).toEqual([409, "envio-cancelado"]);
      else expect(envio.status, `volta ${volta}`).toBe(200);
      // Sai do caminho para a volta seguinte não bater no teto do mês.
      await db().delete(edicoes);
    }
  });
});

describe("o envio que parou de mandar devolve a vaga", () => {
  it("dois envios parados: passado o prazo, as duas edições ficam interrompidas, os arquivos fecham e o terceiro passa", async () => {
    escritas.length = 0;
    const [um, dois, tres] = [await criarRoteiro(marcaA, "um"), await criarRoteiro(marcaA, "dois"), await criarRoteiro(marcaA, "três")];
    const ids = [await abrir(marcaA, um), await abrir(marcaA, dois)];
    const numeros = await Promise.all(ids.map(async (id) => (await linha(id)).id));

    const envios = numeros.map((numero) => {
      const parado = new ReadableStream<Uint8Array>({ start: (c) => c.enqueue(new Uint8Array(videoBom.subarray(0, 1000))) });
      return receberVideoDaEdicao({ clienteId: marcaA, edicaoId: numero, corpo: parado, tamanhoDoPedido: videoBom.length }, { prazoSemBytesMs: 500 });
    });
    expect(recebimentosDaMarca(marcaA)).toBe(2);

    for (const envio of await Promise.all(envios)) expect(envio).toMatchObject({ ok: false, codigo: "envio-interrompido", status: 400 });
    expect(recebimentosDaMarca(marcaA)).toBe(0);
    expect(escritas).toHaveLength(2);
    expect(escritas.filter((e) => !e.closed)).toEqual([]);
    expect(await arquivosNoBruto()).toEqual([]);
    for (const id of ids) expect(await linha(id)).toMatchObject({ estado: "falhou", motivo: fraseDaEdicao("envio-interrompido") });
    expect((await mandar(await abrir(marcaA, tres), videoBom, videoBom.length)).status).toBe(200);
  });

  it("a resposta do envio interrompido fecha a conexão", async () => {
    const id = await abrir(marcaA, await criarRoteiro(marcaA));

    const resposta = await mandar(id, videoBom, videoBom.length + 1);

    expect(resposta.status).toBe(400);
    expect(resposta.headers.get("connection")).toBe("close");
  });
});
