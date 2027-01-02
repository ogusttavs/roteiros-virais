/**
 * O teto de decodificações juntas no processo, com o ffmpeg trocado por um falso que só termina quando o teste manda: conta quantos rodam ao mesmo tempo.
 */
import { afterEach, describe, expect, it, vi } from "vitest";

const { rodando, execFileFalso } = vi.hoisted(() => {
  const rodando: { argumentos: string[]; env: Record<string, string | undefined> | undefined; soltar: () => void }[] = [];
  const execFileFalso = (_comando: string, argumentos: string[], opcoes: { env?: Record<string, string | undefined> }, pronto: (erro: null, saida: { stdout: Buffer; stderr: string }) => void) => {
    // Um segundo de som (16 kHz, um canal, 16 bits).
    rodando.push({ argumentos, env: opcoes.env, soltar: () => pronto(null, { stdout: Buffer.alloc(32_000), stderr: "" }) });
  };
  return { rodando, execFileFalso };
});
vi.mock("node:child_process", () => ({ execFile: execFileFalso }));

import { DECODIFICACOES_JUNTAS_MAXIMAS, ErroServidorOcupado, FILA_DE_DECODIFICACAO_MAXIMA } from "@/lib/vagas-de-decodificacao";

import { decodificarFala } from "./decodificar-fala";

/** O começo de um webm: o bastante para o formato ser reconhecido. */
const FALA = Buffer.from([0x1a, 0x45, 0xdf, 0xa3, 0, 0, 0, 0, 0, 0, 0, 0]);
const pedir = (marca: number, esperaMs = 60_000) => decodificarFala("fala.webm", FALA, 180, { marca, esperaMs });
const assentar = () => new Promise((resolver) => setImmediate(resolver));

let soltos = 0;
/** Termina, um a um, tudo o que estiver rodando e o que entrar no lugar. */
async function soltarTudo(): Promise<void> {
  await assentar();
  while (soltos < rodando.length) {
    rodando[soltos++].soltar();
    await assentar();
  }
}

afterEach(async () => {
  await soltarTudo();
  vi.unstubAllEnvs();
  rodando.length = 0;
  soltos = 0;
});

describe("vagas de decodificacao", () => {
  it("de marcas diferentes, no maximo tres juntas; a quarta entra quando uma sai", async () => {
    const pedidos = [1, 2, 3, 4, 5].map((marca) => pedir(marca));
    await assentar();
    expect(DECODIFICACOES_JUNTAS_MAXIMAS).toBe(3);
    expect(rodando).toHaveLength(3);

    rodando[soltos++].soltar();
    await assentar();
    expect(rodando).toHaveLength(4);

    await soltarTudo();
    await expect(Promise.all(pedidos)).resolves.toHaveLength(5);
  });

  it("uma marca decodifica uma de cada vez, e as outras nao esperam por ela", async () => {
    const pedidos = [pedir(7), pedir(7), pedir(7), pedir(8)];
    await assentar();
    expect(rodando).toHaveLength(2);

    await soltarTudo();
    await expect(Promise.all(pedidos)).resolves.toHaveLength(4);
    expect(rodando).toHaveLength(4);
  });

  it("sem vaga a tempo: erro proprio, o ffmpeg nem roda, e a vaga nao se perde", async () => {
    const pedidos = [1, 2, 3].map((marca) => pedir(marca));

    await expect(pedir(4, 30)).rejects.toThrow(ErroServidorOcupado);
    expect(rodando).toHaveLength(3);

    await soltarTudo();
    await Promise.all(pedidos);
    const depois = pedir(4);
    await assentar();
    expect(rodando).toHaveLength(4);
    await soltarTudo();
    await expect(depois).resolves.toMatchObject({ segundos: 1 });
  });

  it("o ffmpeg nao recebe as chaves do aplicativo", async () => {
    vi.stubEnv("GROQ_API_KEY", "chave-de-teste");
    vi.stubEnv("DATABASE_URL", "postgres://teste.invalido/teste");
    const pedido = pedir(1);
    await assentar();

    expect(Object.values(rodando[0].env ?? {})).not.toContain("chave-de-teste");
    expect(rodando[0].env?.DATABASE_URL).toBeUndefined();
    expect(rodando[0].env?.PATH).toBe(process.env.PATH);
    await soltarTudo();
    await pedido;
  });

  it("a fala em MP4 abre sem os capitulos; nos outros formatos a opcao nem existe", async () => {
    const mp4 = Buffer.from([0, 0, 0, 24, 0x66, 0x74, 0x79, 0x70, 0, 0, 0, 0]);
    const doMp4 = decodificarFala("fala.mp4", mp4, 180, { marca: 1 });
    const doWebm = pedir(2);
    await assentar();

    const [a, b] = rodando.map((r) => r.argumentos.join(" "));
    expect(a).toContain("-ignore_chapters 1");
    expect(a.indexOf("-ignore_chapters")).toBeLessThan(a.indexOf("-i "));
    expect(b).not.toContain("-ignore_chapters");
    await soltarTudo();
    await Promise.all([doMp4, doWebm]);
  });

  it("fila cheia: recusa na hora, sem esperar", async () => {
    const pedidos = Array.from({ length: DECODIFICACOES_JUNTAS_MAXIMAS + FILA_DE_DECODIFICACAO_MAXIMA }, (_, i) => pedir(100 + i));
    await assentar();

    await expect(pedir(999)).rejects.toThrow(ErroServidorOcupado);

    await soltarTudo();
    await expect(Promise.all(pedidos)).resolves.toHaveLength(15);
  });
});
