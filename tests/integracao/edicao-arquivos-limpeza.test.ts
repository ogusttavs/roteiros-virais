/**
 * PR 3 do editor: a limpeza de hora em hora da E47 (`jobs/limpar-edicoes.ts`) aprende os arquivos de vários vídeos por edição (`take/m<marca>/<uuid>.video` e `referencia/m<marca>/<uuid>.video`).
 * Contra o Postgres local e um volume temporário. Prova, olhando o DISCO (não só o resumo da rotina, que pode dizer que apagou sem ter apagado):
 *  - o take e a referência vencidos saem do volume e a linha vira `apagado`, sem caminho; os que ainda valem ficam;
 *  - o take vivo e muito velho NÃO é apagado pela varredura de órfãos (o dono dele é a linha, e a lista de donos entra na varredura);
 *  - o órfão de verdade, o `.parte` que morreu e a linha apagada que deixou arquivo para trás saem; o recente e o que não é nosso ficam;
 *  - se a parte nova falhar, a limpeza da E47 segue inteira e a varredura das pastas novas é PULADA (nunca se apaga o que não se sabe de quem é);
 *  - quem espera o render ganha até 6 horas, como o bruto; a edição só vira `expirada` sem nenhum arquivo vivo; a timeline sai junto com o plano e a decisão (têm a fala da pessoa).
 */
import { mkdir, mkdtemp, readdir, rm, stat, utimes, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { eq, sql } from "drizzle-orm";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

const estado = vi.hoisted(() => ({ logs: [] as unknown[][], enfileirados: [] as { fila: string; dados: unknown }[] }));

vi.mock("@/lib/log", () => {
  const guardar = (...args: unknown[]) => void estado.logs.push(args);
  return { logger: { info: guardar, warn: guardar, error: guardar, debug: guardar, trace: guardar, fatal: guardar } };
});
vi.mock("@/jobs/fila", async (importOriginal) => {
  const original = await importOriginal<typeof import("@/jobs/fila")>();
  return {
    ...original,
    garantirBossPronto: async () => undefined,
    boss: () => ({ send: async (fila: string, dados: unknown) => void estado.enfileirados.push({ fila, dados }) }),
  };
});

import { ESPERA_MAXIMA_DO_RENDER_APOS_O_PRAZO_MS, GUARDA_DO_BRUTO_MS, TENTATIVAS_DA_DECISAO, TENTATIVAS_DO_RENDER } from "@/config/edicao";
import { db } from "@/db";
import { clientes, edicaoArquivos, edicoes, nichos, roteiros, user, type DecisaoDaEdicao, type EstadoDaEdicao, type ResultadoDaEdicao } from "@/db/schema";
import { nomeRelativoDoArquivoDaEdicao, type TipoDeArquivoDaEdicao } from "@/edicao/arquivos";
import { rodarLimparEdicoes } from "@/jobs/limpar-edicoes";

import { resetarSchema } from "../../scripts/resetar-schema";

let pasta: string;
let volume: string;
let marcaA: number;
let marcaB: number;
let roteiroA: number;
let roteiroB: number;
const anteriorEdicaoPasta = process.env.EDICAO_PASTA;

// "Agora" é o relógio de verdade (o que o banco usa nos `default now()`), sem os milissegundos: assim as datas gravadas pelo banco e as que o teste passa à rotina nunca ficam fora de ordem.
const AGORA = new Date(Math.floor(Date.now() / 1000) * 1000);
const horasAntes = (h: number) => new Date(AGORA.getTime() - h * 3_600_000);
const horasDepois = (h: number) => new Date(AGORA.getTime() + h * 3_600_000);
const UUID = /[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}/;

const CONTEUDO = {
  titulo: "t",
  duracaoS: 40,
  gancho: "g",
  corpo: "c",
  fechamento: "f",
  chamadaFinal: "x",
  cartoes: null,
  porQueAssim: [],
  cenas: [],
  ondeGravar: "aqui",
  edicao: { textoNaTela: [], ritmoDeCorte: "moderado", recursos: [], audio: null, referencia: null },
  evidencias: [],
  semEvidencia: false,
  forcaEvidencia: null,
};

async function criarEdicao(clienteId: number, roteiroId: number, extra: Partial<typeof edicoes.$inferInsert> = {}): Promise<number> {
  const [e] = await db()
    .insert(edicoes)
    .values({ clienteId, roteiroId, tamanhoBytes: 1000, tipoDoArquivo: "video/mp4", ...extra })
    .returning({ id: edicoes.id });
  return e.id;
}

let contador = 0;
/** Um id v4 que o servidor poderia gerar, diferente a cada chamada. */
function novoId(): string {
  contador += 1;
  const fim = contador.toString(16).padStart(12, "0");
  return `a1b2c3d4-0000-4000-8000-${fim}`;
}

async function colocarNoDisco(relativo: string, idadeH: number): Promise<void> {
  const caminho = join(volume, ...relativo.split("/"));
  await mkdir(join(caminho, ".."), { recursive: true });
  await writeFile(caminho, "x");
  const t = horasAntes(idadeH);
  await utimes(caminho, t, t);
}

type EntradaDaLinha = {
  edicaoId: number;
  clienteId: number;
  tipo?: TipoDeArquivoDaEdicao;
  expiraEm: Date;
  estadoDoArquivo?: "subindo" | "guardado" | "falhou";
  ordem?: number;
  /** Idade do arquivo no disco, em horas antes de AGORA. `null`: não cria arquivo. */
  idadeNoDiscoH?: number | null;
};

/** Uma linha de `edicao_arquivos` como o servidor a grava (caminho gerado) e, por padrão, o arquivo no disco. Devolve o id e o caminho. */
async function criarLinha(e: EntradaDaLinha): Promise<{ id: string; caminho: string }> {
  const tipo = e.tipo ?? "take";
  const id = novoId();
  const caminho = nomeRelativoDoArquivoDaEdicao(tipo, e.clienteId, id);
  await db()
    .insert(edicaoArquivos)
    .values({ id, edicaoId: e.edicaoId, clienteId: e.clienteId, tipo, caminho, tamanhoBytes: 10, estado: e.estadoDoArquivo ?? "guardado", ordem: e.ordem ?? ++contador, expiraEm: e.expiraEm });
  if (e.idadeNoDiscoH !== null) await colocarNoDisco(caminho, e.idadeNoDiscoH ?? 0.01);
  return { id, caminho };
}

async function listarVolume(): Promise<string[]> {
  const todos: string[] = [];
  async function andar(relativo: string): Promise<void> {
    for (const entrada of await readdir(join(volume, ...relativo.split("/").filter(Boolean)), { withFileTypes: true }).catch(() => [])) {
      const filho = relativo ? `${relativo}/${entrada.name}` : entrada.name;
      if (entrada.isDirectory()) await andar(filho);
      else todos.push(filho);
    }
  }
  await andar("");
  return todos.sort();
}

async function linhaDoArquivo(id: string) {
  const [l] = await db().select().from(edicaoArquivos).where(eq(edicaoArquivos.id, id));
  return l;
}

async function linhaDaEdicao(id: number) {
  const [l] = await db().select().from(edicoes).where(eq(edicoes.id, id));
  return l;
}

const rodar = (agora: Date = AGORA) => rodarLimparEdicoes({ agora: () => agora, enfileirar: async () => undefined, enfileirarDecisao: async () => undefined, enfileirarRender: async () => undefined });

beforeAll(async () => {
  pasta = await mkdtemp(join(tmpdir(), "edicao-arquivos-limpeza-"));
  volume = join(pasta, "volume");
  process.env.EDICAO_PASTA = volume;
  await resetarSchema(db());
  const [nicho] = await db().insert(nichos).values({ slug: "limpeza-arquivos", nome: "Limpeza arquivos", termos: [] }).returning();
  await db().insert(user).values([
    { id: "lim-dono-a", name: "Dono A", email: "lim-dono-a@exemplo.teste", role: "cliente" },
    { id: "lim-dono-b", name: "Dono B", email: "lim-dono-b@exemplo.teste", role: "cliente" },
  ]);
  const perfis = { instagram: null, tiktok: null, youtube: null };
  const marcas = await db()
    .insert(clientes)
    .values([
      { usuarioId: "lim-dono-a", nome: "[teste] Marca Alfa", nichoId: nicho.id, perfis },
      { usuarioId: "lim-dono-b", nome: "[teste] Marca Beta", nichoId: nicho.id, perfis },
    ])
    .returning();
  [marcaA, marcaB] = marcas.map((m) => m.id);
  roteiroA = (await db().insert(roteiros).values({ clienteId: marcaA, data: "2026-12-14", tema: "tema", origem: "sugerido", objetivo: "alcance", conteudo: CONTEUDO }).returning({ id: roteiros.id }))[0].id;
  roteiroB = (await db().insert(roteiros).values({ clienteId: marcaB, data: "2026-12-14", tema: "tema", origem: "sugerido", objetivo: "alcance", conteudo: CONTEUDO }).returning({ id: roteiros.id }))[0].id;
}, 180_000);

afterAll(async () => {
  if (anteriorEdicaoPasta === undefined) delete process.env.EDICAO_PASTA;
  else process.env.EDICAO_PASTA = anteriorEdicaoPasta;
  await rm(pasta, { recursive: true, force: true });
});

beforeEach(async () => {
  await db().delete(edicoes); // leva as linhas de edicao_arquivos junto (cascata)
  await rm(volume, { recursive: true, force: true });
  estado.logs.length = 0;
  estado.enfileirados.length = 0;
});

afterEach(() => {
  // Nenhum caminho do volume, nome de arquivo nem id de arquivo pode ter ido parar no log.
  const tudo = JSON.stringify(estado.logs);
  expect(tudo).not.toContain(volume.replaceAll("\\", "\\\\"));
  expect(tudo).not.toMatch(UUID);
  expect(tudo).not.toMatch(/(take|referencia)\/m\d+/);
});

describe("a guarda dos arquivos de vários vídeos (48 horas)", () => {
  it("o take e a referência vencidos saem do disco e a linha vira apagado, sem caminho; o que ainda vale fica (de todas as marcas: a limpeza é do sistema)", async () => {
    const edicaoA = await criarEdicao(marcaA, roteiroA, { estado: "transcrito" });
    const edicaoB = await criarEdicao(marcaB, roteiroB, { estado: "transcrito" });
    // Arquivos recém-chegados ao disco (mtime de 1 minuto): quem apaga é a guarda, não a varredura de órfãos.
    const takeVencido = await criarLinha({ edicaoId: edicaoA, clienteId: marcaA, expiraEm: horasAntes(1) });
    const referenciaVencida = await criarLinha({ edicaoId: edicaoA, clienteId: marcaA, tipo: "referencia", expiraEm: horasAntes(1) });
    const takeDaOutraMarca = await criarLinha({ edicaoId: edicaoB, clienteId: marcaB, expiraEm: horasAntes(30) });
    const takeQueVale = await criarLinha({ edicaoId: edicaoA, clienteId: marcaA, expiraEm: horasDepois(10) });
    const referenciaQueVale = await criarLinha({ edicaoId: edicaoB, clienteId: marcaB, tipo: "referencia", expiraEm: horasDepois(0.5) });
    expect(await listarVolume()).toHaveLength(5);

    const resumo = await rodar();

    expect(await listarVolume()).toEqual([referenciaQueVale.caminho, takeQueVale.caminho].sort());
    for (const vencido of [takeVencido, referenciaVencida, takeDaOutraMarca]) {
      expect(await linhaDoArquivo(vencido.id)).toMatchObject({ estado: "apagado", caminho: null, apagadoEm: AGORA });
    }
    expect(await linhaDoArquivo(takeQueVale.id)).toMatchObject({ estado: "guardado", caminho: takeQueVale.caminho, apagadoEm: null });
    expect(await linhaDoArquivo(referenciaQueVale.id)).toMatchObject({ estado: "guardado", caminho: referenciaQueVale.caminho, apagadoEm: null });
    expect(resumo).toMatchObject({ arquivosDaEdicaoApagados: 3, arquivosSemDono: 0, varreduraDosArquivosDaEdicaoPulada: 0 });
  });

  it("a guarda é de 48 horas a partir da reserva: antes do prazo nada sai, depois do prazo sai", async () => {
    const edicao = await criarEdicao(marcaA, roteiroA, { estado: "transcrito" });
    const reservadaEm = AGORA;
    const arquivo = await criarLinha({ edicaoId: edicao, clienteId: marcaA, expiraEm: new Date(reservadaEm.getTime() + GUARDA_DO_BRUTO_MS), idadeNoDiscoH: 0.01 });
    await rodar(new Date(reservadaEm.getTime() + GUARDA_DO_BRUTO_MS - 60_000));
    expect(await listarVolume()).toEqual([arquivo.caminho]);
    expect(await linhaDoArquivo(arquivo.id)).toMatchObject({ estado: "guardado" });
    const resumo = await rodar(new Date(reservadaEm.getTime() + GUARDA_DO_BRUTO_MS + 60_000)); // um minuto depois do prazo
    expect(await listarVolume()).toEqual([]);
    expect(resumo).toMatchObject({ arquivosDaEdicaoApagados: 1 });
    expect(await linhaDoArquivo(arquivo.id)).toMatchObject({ estado: "apagado", caminho: null });
    // Rodar de novo não faz nada (idempotente).
    expect(await rodar(new Date(reservadaEm.getTime() + GUARDA_DO_BRUTO_MS + 120_000))).toMatchObject({ arquivosDaEdicaoApagados: 0 });
  });

  it("quem espera o render ganha até 6 horas depois do prazo, como o bruto; passado o limite, sai; quem não espera sai na hora", async () => {
    const montando = await criarEdicao(marcaA, roteiroA, { estado: "montando_previa" });
    const esperando: EstadoDaEdicao = "verificado";
    const aguardando = await criarEdicao(marcaA, roteiroA, { estado: esperando });
    const parada = await criarEdicao(marcaB, roteiroB, { estado: "transcrito" });
    const doRender = await criarLinha({ edicaoId: montando, clienteId: marcaA, expiraEm: horasAntes(2) });
    const naFila = await criarLinha({ edicaoId: aguardando, clienteId: marcaA, expiraEm: horasAntes(5.5) });
    const semRender = await criarLinha({ edicaoId: parada, clienteId: marcaB, expiraEm: horasAntes(2) });

    expect(await rodar()).toMatchObject({ arquivosDaEdicaoApagados: 1 });
    expect(await listarVolume()).toEqual([doRender.caminho, naFila.caminho].sort());
    expect(await linhaDoArquivo(semRender.id)).toMatchObject({ estado: "apagado" });

    // Quatro horas depois: o primeiro já passou de 6 horas de atraso; o segundo ainda não (vencido há 9,5 horas, passou: sai também). Confere os dois lados do limite.
    const limite = ESPERA_MAXIMA_DO_RENDER_APOS_O_PRAZO_MS / 3_600_000;
    expect(limite).toBe(6);
    const depois = await rodar(horasDepois(4.1)); // doRender venceu há 6,1 horas; naFila há 9,6
    expect(depois).toMatchObject({ arquivosDaEdicaoApagados: 2 });
    expect(await listarVolume()).toEqual([]);
  });
});

describe("a varredura de órfãos nas pastas take/ e referencia/", () => {
  it("o take vivo e muito velho NÃO é apagado: o dono dele é a linha (a lista de donos entra na varredura)", async () => {
    const edicao = await criarEdicao(marcaA, roteiroA, { estado: "transcrito" });
    const take = await criarLinha({ edicaoId: edicao, clienteId: marcaA, expiraEm: horasDepois(24), idadeNoDiscoH: 24 * 30 });
    const referencia = await criarLinha({ edicaoId: edicao, clienteId: marcaA, tipo: "referencia", expiraEm: horasDepois(24), idadeNoDiscoH: 24 * 30 });
    const subindo = await criarLinha({ edicaoId: edicao, clienteId: marcaA, expiraEm: horasDepois(24), estadoDoArquivo: "subindo", idadeNoDiscoH: 24 * 30 });
    const resumo = await rodar();
    expect(await listarVolume()).toEqual([referencia.caminho, subindo.caminho, take.caminho].sort());
    expect(resumo).toMatchObject({ arquivosSemDono: 0, arquivosDaEdicaoApagados: 0, varreduraDosArquivosDaEdicaoPulada: 0 });
  });

  it("o órfão de verdade e o .parte que morreu saem; o recente, o que não é nosso e a pasta torta ficam", async () => {
    const edicao = await criarEdicao(marcaA, roteiroA, { estado: "transcrito" });
    const dono = await criarLinha({ edicaoId: edicao, clienteId: marcaA, expiraEm: horasDepois(24), idadeNoDiscoH: 100 });
    const semDono = nomeRelativoDoArquivoDaEdicao("take", marcaA, novoId());
    const semDonoRef = nomeRelativoDoArquivoDaEdicao("referencia", marcaB, novoId());
    const recente = nomeRelativoDoArquivoDaEdicao("take", marcaA, novoId());
    const parteVelha = `take/m${marcaA}/${novoId()}.aabbccddeeff.parte`;
    const parteRecente = `referencia/m${marcaA}/${novoId()}.112233445566.parte`;
    const pastaTorta = `take/m0${marcaA}/${novoId()}.video`; // zero à esquerda: não é a pasta que o servidor gera
    await colocarNoDisco(semDono, 30);
    await colocarNoDisco(semDonoRef, 30);
    await colocarNoDisco(recente, 0.02);
    await colocarNoDisco(parteVelha, 5);
    await colocarNoDisco(parteRecente, 0.5);
    await colocarNoDisco(`take/m${marcaA}/leia-me.txt`, 900);
    await colocarNoDisco(pastaTorta, 900);
    const resumo = await rodar();
    expect(await listarVolume()).toEqual([dono.caminho, recente, parteRecente, `take/m${marcaA}/leia-me.txt`, pastaTorta].sort());
    expect(resumo).toMatchObject({ arquivosSemDono: 2, partesVelhas: 1, arquivosDaEdicaoApagados: 0 });
  });

  it("a linha apagada não é dona de nada: arquivo que reapareceu com o nome dela, e velho, sai", async () => {
    const edicao = await criarEdicao(marcaA, roteiroA, { estado: "transcrito" });
    const vencido = await criarLinha({ edicaoId: edicao, clienteId: marcaA, expiraEm: horasAntes(3), idadeNoDiscoH: 0.01 });
    await rodar();
    expect(await linhaDoArquivo(vencido.id)).toMatchObject({ estado: "apagado", caminho: null });
    expect(await listarVolume()).toEqual([]);
    await colocarNoDisco(vencido.caminho, 40); // o mesmo nome volta ao disco por algum erro
    expect(await rodar(horasDepois(1))).toMatchObject({ arquivosSemDono: 1 });
    expect(await listarVolume()).toEqual([]);
  });

  it("sem nada para fazer (tabelas vazias, pastas que não existem): resumo zerado, sem erro", async () => {
    const resumo = await rodar();
    expect(resumo).toMatchObject({ arquivosDaEdicaoApagados: 0, arquivosSemDono: 0, partesVelhas: 0, varreduraDosArquivosDaEdicaoPulada: 0, guardaDosArquivosFalhou: 0, expiracaoPulada: 0 });
  });
});

describe("se a parte nova falhar, a limpeza da E47 segue e nada vivo é apagado", () => {
  it("a tabela fora do ar: o bruto vencido e o órfão antigo da E47 saem, o take vivo velho fica, o erro vai ao log sem caminho nem id", async () => {
    // Esta edição já teria acabado pela regra de antes (bruto apagado, nenhum arquivo da E47); só o take vivo a segura.
    const edicao = await criarEdicao(marcaA, roteiroA, { estado: "transcrito", brutoApagadoEm: horasAntes(50) });
    const takeVivo = await criarLinha({ edicaoId: edicao, clienteId: marcaA, expiraEm: horasDepois(24), idadeNoDiscoH: 24 * 30 });
    // Um bruto da E47 vencido (a guarda antiga tem de continuar valendo) e um órfão antigo da E47.
    await colocarNoDisco("bruto/ed-777.video", 60);
    await colocarNoDisco("editado/ed-778.mp4", 60);
    const edicaoAntiga = await criarEdicao(marcaB, roteiroB, { estado: "transcrito", caminhoBruto: "bruto/ed-9999.video", brutoExpiraEm: horasAntes(1), recebidaEm: horasAntes(49) });
    await colocarNoDisco("bruto/ed-9999.video", 49);
    // Uma edição que pela regra de antes acabaria nesta rodada (bruto já apagado, nenhum arquivo da E47): com a tabela nova fora do ar, não dá para saber se ela tem arquivo vivo, então não expira.
    const expiravel = await criarEdicao(marcaB, roteiroB, { estado: "transcrito", brutoApagadoEm: horasAntes(50), caminhoBruto: null, caminhoEditado: null });
    await db().execute(sql`alter table edicao_arquivos rename to edicao_arquivos_fora_do_ar`);
    try {
      const resumo = await rodar();
      expect(await listarVolume()).toEqual([takeVivo.caminho]);
      expect(resumo).toMatchObject({ brutosApagados: 1, arquivosSemDono: 2, arquivosDaEdicaoApagados: 0, varreduraDosArquivosDaEdicaoPulada: 1, expiradas: 0, guardaDosArquivosFalhou: 1, expiracaoPulada: 1 });
      expect((await linhaDaEdicao(edicaoAntiga)).caminhoBruto).toBeNull();
      expect((await linhaDaEdicao(edicaoAntiga)).estado).toBe("transcrito");
      expect((await linhaDaEdicao(expiravel)).estado).toBe("transcrito");
      // O erro foi registrado (e o afterEach garante que sem caminho nem id de arquivo).
      expect(estado.logs.some((l) => typeof l[1] === "string" && l[1].includes("varios videos"))).toBe(true);
    } finally {
      await db().execute(sql`alter table edicao_arquivos_fora_do_ar rename to edicao_arquivos`);
    }
    // Com a tabela de volta, o take vivo continua sendo dono do seu arquivo e as edições sem arquivo vivo expiram, como sempre.
    await rodar();
    expect(await listarVolume()).toEqual([takeVivo.caminho]);
    expect((await linhaDaEdicao(expiravel)).estado).toBe("expirada");
    expect((await linhaDaEdicao(edicaoAntiga)).estado).toBe("expirada");
    expect((await linhaDaEdicao(edicao)).estado).toBe("transcrito");
  });
});

describe("a edição só expira sem nenhum arquivo vivo, e a timeline sai com o plano e a decisão", () => {
  const TIMELINE = { versao: 1, cortes: [{ de: 0, ate: 3 }], legenda: ["frase que a pessoa falou"] };
  // O conteúdo não importa para a limpeza (só se a coluna está preenchida ou não), por isso os dois são mínimos e entram com o tipo da coluna.
  const RESULTADO = { edl: { duracao: 10, respiroFinal: 0.5 }, legenda: { blocos: [], srt: "" }, titulo: { texto: "t", subtitulo: null }, avisos: [], tentativas: 1, problemas: [], verificadaEm: null } as unknown as ResultadoDaEdicao;
  const DECISAO = { trechos: [], gancho: { deIndice: 0, ateIndice: 1, tentativasDescartadas: 0, porQue: "x" }, titulo: { texto: "t", subtitulo: null }, correcoesDaLegenda: [], avisos: [] } as unknown as DecisaoDaEdicao;

  it("edição com o bruto da E47 já apagado mas com arquivo vivo não vira expirada; vira quando o último arquivo sai (na mesma rodada) e a timeline sai junto", async () => {
    const edicao = await criarEdicao(marcaA, roteiroA, { estado: "transcrito", brutoApagadoEm: horasAntes(50), caminhoBruto: null, caminhoEditado: null, resultado: RESULTADO, decisao: DECISAO, timeline: TIMELINE });
    const arquivo = await criarLinha({ edicaoId: edicao, clienteId: marcaA, expiraEm: horasDepois(10) });
    await rodar();
    expect(await linhaDaEdicao(edicao)).toMatchObject({ estado: "transcrito", timeline: TIMELINE });
    expect(await listarVolume()).toEqual([arquivo.caminho]);

    await rodar(horasDepois(11)); // o arquivo venceu: sai, e a edição, sem nenhum arquivo, expira na mesma rodada
    expect(await listarVolume()).toEqual([]);
    expect(await linhaDaEdicao(edicao)).toMatchObject({ estado: "expirada", resultado: null, decisao: null, timeline: null });
  });

  it("a edição que expira pela regra antiga (sem arquivo novo) continua expirando, e a timeline sai", async () => {
    const edicao = await criarEdicao(marcaB, roteiroB, { estado: "pronta", brutoApagadoEm: horasAntes(50), caminhoBruto: null, caminhoEditado: null, resultado: RESULTADO, timeline: TIMELINE });
    await rodar();
    expect(await linhaDaEdicao(edicao)).toMatchObject({ estado: "expirada", resultado: null, timeline: null });
  });

  it("o editado vencido leva o plano, a decisão e a timeline; uma edição sem nada vencido guarda a timeline", async () => {
    const vencida = await criarEdicao(marcaA, roteiroA, { estado: "pronta", caminhoEditado: "editado/ed-4242.mp4", editadoExpiraEm: horasAntes(1), resultado: RESULTADO, decisao: DECISAO, timeline: TIMELINE });
    await colocarNoDisco("editado/ed-4242.mp4", 0.02);
    const naGuarda = await criarEdicao(marcaB, roteiroB, { estado: "pronta", caminhoEditado: "editado/ed-4343.mp4", editadoExpiraEm: horasDepois(100), resultado: RESULTADO, decisao: DECISAO, timeline: TIMELINE });
    await colocarNoDisco("editado/ed-4343.mp4", 0.02);
    await rodar();
    expect(await linhaDaEdicao(vencida)).toMatchObject({ caminhoEditado: null, resultado: null, decisao: null, timeline: null });
    expect(await linhaDaEdicao(naGuarda)).toMatchObject({ caminhoEditado: "editado/ed-4343.mp4", timeline: TIMELINE });
  });

  it("a decisão desistida e o render desistido também levam a timeline", async () => {
    const decidindo = await criarEdicao(marcaA, roteiroA, { estado: "decidindo", tentativasDaDecisao: TENTATIVAS_DA_DECISAO, atualizadaEm: horasAntes(5), resultado: RESULTADO, decisao: DECISAO, timeline: TIMELINE });
    const montando = await criarEdicao(marcaB, roteiroB, { estado: "montando_previa", tentativasDoRender: TENTATIVAS_DO_RENDER, atualizadaEm: horasAntes(5), resultado: RESULTADO, decisao: DECISAO, timeline: TIMELINE });
    const resumo = await rodar();
    expect(resumo).toMatchObject({ decisoesDesistidas: 1, rendersDesistidos: 1 });
    expect(await linhaDaEdicao(decidindo)).toMatchObject({ estado: "falhou", resultado: null, decisao: null, timeline: null });
    expect(await linhaDaEdicao(montando)).toMatchObject({ estado: "falhou", resultado: null, decisao: null, timeline: null });
  });
});

describe("com muitas edições com arquivo vivo", () => {
  // O protocolo do Postgres aceita no máximo 65535 parâmetros num comando: uma lista com o número de cada edição viva estouraria e derrubaria o resto da limpeza.
  it("mais de 65535 edições com arquivo vivo: a limpeza termina, nenhuma delas expira e a que não tem arquivo expira", async () => {
    await db().execute(sql`
      insert into edicoes (cliente_id, roteiro_id, estado, tamanho_bytes, tipo_do_arquivo, bruto_apagado_em)
      select ${marcaA}, ${roteiroA}, 'transcrito', 1000, 'video/mp4', now() - interval '50 hours' from generate_series(1, 66000)`);
    await db().execute(sql`
      insert into edicao_arquivos (edicao_id, cliente_id, tipo, tamanho_bytes, estado, ordem, expira_em)
      select id, cliente_id, 'take', 1000, 'guardado', 1, now() + interval '24 hours' from edicoes`);
    const semArquivo = await criarEdicao(marcaB, roteiroB, { estado: "transcrito", brutoApagadoEm: horasAntes(50) });
    const resumo = await rodar();
    expect(resumo).toMatchObject({ expiradas: 1, expiracaoPulada: 0 });
    expect((await linhaDaEdicao(semArquivo)).estado).toBe("expirada");
    const contagem = await db().execute(sql`select count(*)::int as total from edicoes where estado = 'transcrito'`);
    expect(Number((contagem.rows[0] as { total: number }).total)).toBe(66000);
  }, 180_000);
});

describe("o disco continua do jeito que estava para os nomes antigos", () => {
  it("nada muda na guarda e na varredura do bruto, do editado e da prévia da E47", async () => {
    const dono = await criarEdicao(marcaA, roteiroA, { estado: "transcrito", caminhoBruto: "bruto/ed-100.video", brutoExpiraEm: horasDepois(10), recebidaEm: horasAntes(2) });
    await colocarNoDisco("bruto/ed-100.video", 50);
    await colocarNoDisco("bruto/ed-101.video", 50); // sem dono: sai
    await colocarNoDisco("previa/ed-101.mp4", 50); // sem dono: sai
    const resumo = await rodar();
    expect(await listarVolume()).toEqual(["bruto/ed-100.video"]);
    expect(resumo).toMatchObject({ arquivosSemDono: 2 });
    expect((await linhaDaEdicao(dono)).caminhoBruto).toBe("bruto/ed-100.video");
    expect((await stat(join(volume, "bruto", "ed-100.video"))).isFile()).toBe(true);
  });
});
