import { mkdir, mkdtemp, readdir, rm, symlink, utimes, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";

import {
  apagarArquivoDaEdicao,
  arquivoExiste,
  caminhoNoVolume,
  caminhoParcialDoArquivoDaEdicao,
  guardarBruto,
  idDeArquivoValido,
  nomeRelativoDoArquivoDaEdicao,
  nomeRelativoDoBruto,
  nomeRelativoDoEditado,
  pastaDaEdicao,
  varrerSobrasDoVolume,
} from "./arquivos";

let pasta: string;
let anterior: string | undefined;

function fluxo(...pedacos: number[][]): ReadableStream<Uint8Array> {
  return new ReadableStream<Uint8Array>({
    start(c) {
      for (const p of pedacos) c.enqueue(new Uint8Array(p));
      c.close();
    },
  });
}

async function arquivosDe(sub: string): Promise<string[]> {
  return (await readdir(join(pasta, sub)).catch(() => [])).sort();
}

beforeAll(async () => {
  anterior = process.env.EDICAO_PASTA;
  pasta = await mkdtemp(join(tmpdir(), "edicao-teste-"));
  process.env.EDICAO_PASTA = pasta;
});

afterAll(async () => {
  if (anterior === undefined) delete process.env.EDICAO_PASTA;
  else process.env.EDICAO_PASTA = anterior;
  await rm(pasta, { recursive: true, force: true });
});

beforeEach(async () => {
  for (const sub of ["bruto", "editado", "previa", "take", "referencia"]) await rm(join(pasta, sub), { recursive: true, force: true });
});

describe("caminhoNoVolume", () => {
  it("só aceita os nomes que o código gera", () => {
    expect(caminhoNoVolume(nomeRelativoDoBruto(7))).toBe(join(pastaDaEdicao(), "bruto", "ed-7.video"));
    expect(caminhoNoVolume(nomeRelativoDoEditado(7))).toBe(join(pastaDaEdicao(), "editado", "ed-7.mp4"));
  });

  it("recusa subida de pasta, caminho absoluto e nome estranho", () => {
    for (const ruim of ["../etc/passwd", "bruto/../../x", "/etc/passwd", "bruto/ed-1.video/../../x", "bruto/ed-1.txt", "outro/ed-1.video", "bruto/ed-x.video", ""]) {
      expect(() => caminhoNoVolume(ruim), ruim).toThrow();
    }
  });
});

describe("guardarBruto", () => {
  it("grava em fluxo, com o tamanho exato, e só deixa o arquivo final", async () => {
    const relativo = await guardarBruto(5, fluxo([1, 2, 3], [4, 5]), 5);
    expect(relativo).toBe("bruto/ed-5.video");
    expect(await arquivosDe("bruto")).toEqual(["ed-5.video"]);
    expect(await arquivoExiste(relativo)).toBe(true);
  });

  it("maior que o declarado: falha e não deixa nada (nem o parcial)", async () => {
    await expect(guardarBruto(6, fluxo([1, 2, 3, 4, 5, 6]), 5)).rejects.toThrow();
    expect(await arquivosDe("bruto")).toEqual([]);
  });

  it("menor que o declarado: falha e não deixa nada", async () => {
    await expect(guardarBruto(7, fluxo([1, 2, 3]), 5)).rejects.toThrow();
    expect(await arquivosDe("bruto")).toEqual([]);
  });

  it("um envio que falha não apaga o arquivo bom de outro envio da mesma edição", async () => {
    await guardarBruto(8, fluxo([1, 2, 3, 4, 5]), 5);
    await expect(guardarBruto(8, fluxo([1]), 5)).rejects.toThrow();
    expect(await arquivosDe("bruto")).toEqual(["ed-8.video"]);
  });
});

describe("guardarBruto com o sinal de cancelar", () => {
  /** Um corpo que manda um pedaço e para: não manda mais nada e não fecha. */
  const parado = () => new ReadableStream<Uint8Array>({ start: (c) => c.enqueue(new Uint8Array([1, 2, 3])) });

  it("acorda a leitura parada, falha e não deixa nada", async () => {
    const aborto = new AbortController();
    const guardando = guardarBruto(11, parado(), 5, aborto.signal);
    setTimeout(() => aborto.abort(), 50);
    await expect(guardando).rejects.toThrow("o envio foi interrompido");
    expect(await arquivosDe("bruto")).toEqual([]);
  });

  it("cancelado antes de começar: não grava nem o que já tinha chegado inteiro", async () => {
    const aborto = new AbortController();
    aborto.abort();
    await expect(guardarBruto(12, fluxo([1, 2, 3, 4, 5]), 5, aborto.signal)).rejects.toThrow("o envio foi interrompido");
    expect(await arquivosDe("bruto")).toEqual([]);
  });
});

describe("apagarArquivoDaEdicao", () => {
  it("apaga, e apagar o que não existe não é erro", async () => {
    const relativo = await guardarBruto(9, fluxo([1, 2]), 2);
    expect(await apagarArquivoDaEdicao(relativo)).toBe(true);
    expect(await apagarArquivoDaEdicao(relativo)).toBe(false);
    expect(await apagarArquivoDaEdicao(null)).toBe(false);
    expect(await apagarArquivoDaEdicao("../fora")).toBe(false);
  });
});

describe("varrerSobrasDoVolume", () => {
  const agora = new Date("2026-10-29T12:00:00Z");
  const horas = (h: number) => new Date(agora.getTime() - h * 3_600_000);

  async function criar(relativo: string, idade: Date): Promise<void> {
    const caminho = join(pasta, ...relativo.split("/"));
    await mkdir(join(caminho, ".."), { recursive: true });
    await writeFile(caminho, "x");
    await utimes(caminho, idade, idade);
  }

  it("apaga o que não tem dono e é velho; guarda o que tem dono, o recente e o que não é nosso", async () => {
    await criar("bruto/ed-1.video", horas(5)); // tem dono
    await criar("bruto/ed-2.video", horas(5)); // sem dono e velho: sai
    await criar("bruto/ed-3.video", horas(0.05)); // sem dono mas acabou de chegar: fica
    await criar("editado/ed-2.mp4", horas(30)); // sem dono e velho: sai
    await criar("bruto/ed-4.aabbccddeeff.parte", horas(5)); // parte velha: sai
    await criar("bruto/ed-5.112233445566.parte", horas(0.5)); // parte recente (envio em curso): fica
    await criar("bruto/leia-me.txt", horas(100)); // não é nosso: fica
    const r = await varrerSobrasDoVolume(new Set(["bruto/ed-1.video"]), agora, 10 * 60_000, 2 * 3_600_000);
    expect(r).toEqual({ orfaos: 2, partes: 1 });
    expect(await arquivosDe("bruto")).toEqual(["ed-1.video", "ed-3.video", "ed-5.112233445566.parte", "leia-me.txt"]);
    expect(await arquivosDe("editado")).toEqual([]);
  });

  it("volume que ainda não existe não é erro", async () => {
    expect(await varrerSobrasDoVolume(new Set(), agora, 1, 1)).toEqual({ orfaos: 0, partes: 0 });
  });
});

// ---------------------------------------------------------------------------
// PR 3 do editor: vários arquivos por edição (take/ e referencia/), com um id opaco (UUID) e uma pasta por marca.
// ---------------------------------------------------------------------------

const ID_A = "3f2b8c1e-9d4a-4e6b-8a1f-0c5d7e9b2a41";
const ID_B = "c0a8e9f4-7b21-4d3c-9e55-1a2b3c4d5e6f";
const ID_C = "0d9b6a52-18c3-4f7e-b0a4-6e2d91c8f735";

describe("idDeArquivoValido (id opaco do arquivo da edição)", () => {
  it("aceita só UUID v4 em minúsculas, na forma canônica", () => {
    expect(idDeArquivoValido(ID_A)).toBe(true);
    expect(idDeArquivoValido(ID_B)).toBe(true);
  });

  it("recusa maiúscula, chaves, sem hífen, espaço, quebra de linha, outra versão, outra variante e o que não é texto", () => {
    const ruins: unknown[] = [
      ID_A.toUpperCase(),
      `{${ID_A}}`,
      ID_A.replaceAll("-", ""),
      ` ${ID_A}`,
      `${ID_A} `,
      `${ID_A}\n`,
      "3f2b8c1e-9d4a-1e6b-8a1f-0c5d7e9b2a41",
      "3f2b8c1e-9d4a-4e6b-0a1f-0c5d7e9b2a41",
      "",
      "7",
      "../x",
      `${ID_A}/../x`,
      42,
      null,
      undefined,
      {},
      [ID_A],
    ];
    for (const ruim of ruins) expect(idDeArquivoValido(ruim), String(ruim)).toBe(false);
  });
});

describe("nomeRelativoDoArquivoDaEdicao", () => {
  it("gera <tipo>/m<marca>/<uuid>.video, e só isso", () => {
    expect(nomeRelativoDoArquivoDaEdicao("take", 7, ID_A)).toBe(`take/m7/${ID_A}.video`);
    expect(nomeRelativoDoArquivoDaEdicao("referencia", 12, ID_B)).toBe(`referencia/m12/${ID_B}.video`);
  });

  it("nunca leva nome nem extensão que viria de fora: o nome sai só do tipo, da marca e do id", () => {
    expect(nomeRelativoDoArquivoDaEdicao("take", 999_999_999, ID_C)).toBe(`take/m999999999/${ID_C}.video`);
  });

  it("recusa tipo, marca e id que o servidor não gera", () => {
    expect(() => nomeRelativoDoArquivoDaEdicao("bruto" as never, 7, ID_A)).toThrow();
    expect(() => nomeRelativoDoArquivoDaEdicao("../take" as never, 7, ID_A)).toThrow();
    for (const marca of [0, -1, 1.5, Number.NaN, Number.POSITIVE_INFINITY, 1_000_000_000, "7" as never]) {
      expect(() => nomeRelativoDoArquivoDaEdicao("take", marca, ID_A), String(marca)).toThrow();
    }
    for (const id of ["../x", ID_A.toUpperCase(), "x", ""]) {
      expect(() => nomeRelativoDoArquivoDaEdicao("take", 7, id), id).toThrow();
    }
  });
});

describe("caminhoNoVolume com os nomes novos", () => {
  it("resolve take/ e referencia/ dentro da pasta da marca, no volume", () => {
    expect(caminhoNoVolume(`take/m7/${ID_A}.video`)).toBe(join(pastaDaEdicao(), "take", "m7", `${ID_A}.video`));
    expect(caminhoNoVolume(`referencia/m12/${ID_B}.video`)).toBe(join(pastaDaEdicao(), "referencia", "m12", `${ID_B}.video`));
  });

  it("recusa as variações que o servidor nunca gera (subida de pasta, outra extensão, maiúscula, zero à esquerda, pasta sem marca)", () => {
    const ruins = [
      `take/m7/${ID_A}.mp4`,
      `take/m7/${ID_A}.VIDEO`,
      `take/m7/${ID_A.toUpperCase()}.video`,
      `take/m07/${ID_A}.video`,
      `take/m0/${ID_A}.video`,
      `take/7/${ID_A}.video`,
      `take/m/${ID_A}.video`,
      `take/m7/../m8/${ID_A}.video`,
      `take/m7/${ID_A}.video/../../x`,
      `take//${ID_A}.video`,
      `take/m7/x.video`,
      `take/m7/ed-1.video`,
      `take/${ID_A}.video`,
      `take/m7/${ID_A}.video.parte`,
      `referencia/m7/${ID_A}.video\n`,
      `outro/m7/${ID_A}.video`,
      `bruto/m7/${ID_A}.video`,
      `/take/m7/${ID_A}.video`,
      `../take/m7/${ID_A}.video`,
    ];
    for (const ruim of ruins) expect(() => caminhoNoVolume(ruim), ruim).toThrow();
  });

  it("os nomes antigos continuam valendo, do mesmo jeito", () => {
    expect(caminhoNoVolume("bruto/ed-3.video")).toBe(join(pastaDaEdicao(), "bruto", "ed-3.video"));
    expect(caminhoNoVolume("previa/ed-3.mp4")).toBe(join(pastaDaEdicao(), "previa", "ed-3.mp4"));
    expect(() => caminhoNoVolume("bruto/ed-3.mp4")).toThrow();
  });
});

describe("caminhoParcialDoArquivoDaEdicao", () => {
  it("fica na pasta da marca, tem nome único por tentativa e termina em .parte", () => {
    const a = caminhoParcialDoArquivoDaEdicao("take", 7, ID_A);
    const b = caminhoParcialDoArquivoDaEdicao("take", 7, ID_A);
    expect(a).not.toBe(b);
    for (const parcial of [a, b]) {
      expect(parcial.startsWith(join(pastaDaEdicao(), "take", "m7") + "/")).toBe(true);
      expect(parcial).toMatch(new RegExp(`/${ID_A}\\.[0-9a-f]{12}\\.parte$`));
    }
  });

  it("recusa tipo, marca e id que o servidor não gera", () => {
    expect(() => caminhoParcialDoArquivoDaEdicao("bruto" as never, 7, ID_A)).toThrow();
    expect(() => caminhoParcialDoArquivoDaEdicao("take", 0, ID_A)).toThrow();
    expect(() => caminhoParcialDoArquivoDaEdicao("take", 7, "../x")).toThrow();
  });
});

describe("varrerSobrasDoVolume nas pastas take/ e referencia/", () => {
  const agora = new Date("2026-12-14T12:00:00Z");
  const horas = (h: number) => new Date(agora.getTime() - h * 3_600_000);
  const DEZ_MIN = 10 * 60_000;
  const DUAS_HORAS = 2 * 3_600_000;

  async function criar(relativo: string, idade: Date): Promise<void> {
    const caminho = join(pasta, ...relativo.split("/"));
    await mkdir(join(caminho, ".."), { recursive: true });
    await writeFile(caminho, "x");
    await utimes(caminho, idade, idade);
  }

  async function listar(sub: string): Promise<string[]> {
    const nomes: string[] = [];
    for (const entrada of await readdir(join(pasta, sub), { withFileTypes: true }).catch(() => [])) {
      if (entrada.isDirectory()) for (const nome of await readdir(join(pasta, sub, entrada.name))) nomes.push(`${entrada.name}/${nome}`);
      else nomes.push(entrada.name);
    }
    return nomes.sort();
  }

  it("sem a lista de quem é dono dos arquivos novos, não apaga nada nessas pastas (o padrão é o lado seguro)", async () => {
    await criar(`take/m7/${ID_A}.video`, horas(500));
    await criar(`referencia/m7/${ID_B}.video`, horas(500));
    await criar("bruto/ed-2.video", horas(500));
    const r = await varrerSobrasDoVolume(new Set(), agora, DEZ_MIN, DUAS_HORAS);
    expect(r).toEqual({ orfaos: 1, partes: 0 });
    expect(await listar("take")).toEqual([`m7/${ID_A}.video`]);
    expect(await listar("referencia")).toEqual([`m7/${ID_B}.video`]);
  });

  it("com a lista: apaga o velho sem dono, guarda o que tem dono (mesmo muito velho), o recente e o que não é nosso", async () => {
    await criar(`take/m7/${ID_A}.video`, horas(500)); // tem dono, e é velho: fica
    await criar(`take/m7/${ID_B}.video`, horas(5)); // sem dono e velho: sai
    await criar(`take/m8/${ID_C}.video`, horas(0.05)); // sem dono mas acabou de chegar: fica
    await criar(`referencia/m7/${ID_B}.video`, horas(5)); // sem dono e velho: sai
    await criar(`referencia/m9/${ID_A}.video`, horas(5)); // o mesmo id em outra marca é outro nome: sem dono, sai
    await criar("take/m7/leia-me.txt", horas(900)); // não é nosso: fica
    await criar(`take/solto-${ID_A}.video`, horas(900)); // fora de pasta de marca: fica
    await criar(`take/m07/${ID_C}.video`, horas(900)); // pasta com zero à esquerda: não é a que geramos, fica
    await criar(`take/mx/${ID_C}.video`, horas(900)); // pasta que não é de marca: fica
    await criar(`take/m7/${ID_C}.VIDEO`, horas(900)); // extensão em maiúscula: não é nosso, fica
    await criar(`referencia/m7/sub/${ID_C}.video`, horas(900)); // dentro de outra pasta: fica
    const dono = new Set([`take/m7/${ID_A}.video`]);
    const r = await varrerSobrasDoVolume(dono, agora, DEZ_MIN, DUAS_HORAS, true);
    expect(r).toEqual({ orfaos: 3, partes: 0 });
    expect(await listar("take")).toEqual([`m07/${ID_C}.video`, `m7/${ID_A}.video`, `m7/${ID_C}.VIDEO`, "m7/leia-me.txt", `m8/${ID_C}.video`, `mx/${ID_C}.video`, `solto-${ID_A}.video`].sort());
    expect(await listar("referencia")).toEqual(["m7/sub"]); // só a pasta de dentro, que a varredura não percorre
    expect(await arquivoExiste(`take/m7/${ID_A}.video`)).toBe(true);
  });

  it(".parte velha de take e de referência sai; a recente (envio em curso) fica; e o parcial que o gerador faz é reconhecido", async () => {
    await criar(`take/m7/${ID_A}.aabbccddeeff.parte`, horas(5));
    await criar(`take/m7/${ID_B}.112233445566.parte`, horas(0.5));
    await criar(`referencia/m7/${ID_C}.0123456789ab.parte`, horas(5));
    await criar(`referencia/m7/${ID_C}.nao-e-hex-12.parte`, horas(5)); // nome que não geramos: fica
    const r = await varrerSobrasDoVolume(new Set(), agora, DEZ_MIN, DUAS_HORAS, true);
    expect(r).toEqual({ orfaos: 0, partes: 2 });
    expect(await listar("take")).toEqual([`m7/${ID_B}.112233445566.parte`]);
    expect(await listar("referencia")).toEqual([`m7/${ID_C}.nao-e-hex-12.parte`]);

    const parcial = caminhoParcialDoArquivoDaEdicao("take", 7, ID_C);
    await mkdir(join(parcial, ".."), { recursive: true });
    await writeFile(parcial, "x");
    await utimes(parcial, horas(5), horas(5));
    expect(await varrerSobrasDoVolume(new Set(), agora, DEZ_MIN, DUAS_HORAS, true)).toEqual({ orfaos: 0, partes: 1 });
  });

  it("pasta de marca que é link simbólico não é percorrida (o que há do outro lado não é do volume)", async () => {
    const fora = await mkdtemp(join(tmpdir(), "edicao-fora-"));
    try {
      await writeFile(join(fora, `${ID_A}.video`), "x");
      await utimes(join(fora, `${ID_A}.video`), horas(500), horas(500));
      await mkdir(join(pasta, "take"), { recursive: true });
      await symlink(fora, join(pasta, "take", "m7"));
      const r = await varrerSobrasDoVolume(new Set(), agora, DEZ_MIN, DUAS_HORAS, true);
      expect(r).toEqual({ orfaos: 0, partes: 0 });
      expect(await readdir(fora)).toEqual([`${ID_A}.video`]);
    } finally {
      await rm(fora, { recursive: true, force: true });
    }
  });

  it("as pastas antigas seguem as mesmas regras de sempre, com ou sem a lista nova", async () => {
    await criar("bruto/ed-1.video", horas(5));
    await criar("previa/ed-1.mp4", horas(5));
    await criar("bruto/ed-9.video", horas(5));
    const r = await varrerSobrasDoVolume(new Set(["bruto/ed-9.video"]), agora, DEZ_MIN, DUAS_HORAS, true);
    expect(r).toEqual({ orfaos: 2, partes: 0 });
    expect(await arquivosDe("bruto")).toEqual(["ed-9.video"]);
  });
});
