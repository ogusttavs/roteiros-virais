/**
 * O envio do vídeo pela aba Edição, pelo servidor de verdade (`next start`), com o navegador de verdade e um vídeo SINTÉTICO gerado aqui. É o que os testes que chamam a rota direto não enxergam: o
 * middleware (que cortaria o corpo em 10 MB; o caminho fica fora dele) e os cabeçalhos que o navegador manda na conferência de origem. A tela ainda não envia por esta rota: o teste manda o arquivo
 * com `fetch` de dentro da página, como ela vai mandar, numa edição aberta direto no banco.
 *
 * Com a chave ligada (`E2E_EDICAO_ABA=1 npx playwright test edicao-aba`, como na CI) roda o envio; sem ela, só que o caminho não existe.
 */
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { expect, test, type Page } from "@playwright/test";
import { hashPassword } from "better-auth/crypto";
import { eq, inArray } from "drizzle-orm";

import { db } from "../../src/db";
import { account, briefings, clientes, edicoes, membrosMarca, nichos, preferenciasUsuario, roteiros, user, type ConteudoRoteiro } from "../../src/db/schema";

const ATIVA = process.env.E2E_EDICAO_ABA === "1";
const SENHA = "ExemploSenha123";
const DONO = "e2e-aba-envio-dono";
const OUTRO = "e2e-aba-envio-outro";
const CAIXA_LIVRE = 11 * 1024 * 1024;
const UUID_QUALQUER = "11111111-1111-4111-8111-111111111111";

/** A pasta do volume de edição do servidor do e2e: a mesma que `playwright.config.ts` passa ao `next start`. */
const VOLUME = process.env.EDICAO_PASTA ?? "";

const CONTEUDO: ConteudoRoteiro = {
  titulo: "Como guardar as panelas",
  duracaoS: 30,
  gancho: "g",
  corpo: "c",
  fechamento: "f",
  chamadaFinal: "Chame no WhatsApp.",
  cartoes: null,
  porQueAssim: [],
  cenas: [],
  ondeGravar: "na sua cozinha",
  edicao: { textoNaTela: [], ritmoDeCorte: "rápido", recursos: [], audio: null, referencia: null },
  evidencias: [],
  semEvidencia: true,
  forcaEvidencia: null,
};

let marcas: number[] = [];
let pasta: string;
let video: Buffer;

async function criarPessoa(id: string): Promise<number> {
  await db().delete(user).where(eq(user.id, id));
  const [nicho] = await db().select().from(nichos).limit(1);
  await db().insert(user).values({ id, name: `[teste e2e] ${id}`, email: `${id}@exemplo.teste` });
  await db().insert(account).values({ id: `${id}-c`, issuer: "local:credential", accountId: id, providerId: "credential", userId: id, password: await hashPassword(SENHA) });
  await db().insert(preferenciasUsuario).values({ usuarioId: id, aceitouTermosEm: new Date() });
  const [marca] = await db().insert(clientes).values({ nome: `[teste e2e] ${id}`, nichoId: nicho.id, tipo: "negocio", alcance: "brasil" }).returning();
  await db().insert(membrosMarca).values({ usuarioId: id, clienteId: marca.id, papel: "dono" });
  await db().insert(briefings).values({ clienteId: marca.id, completo: true });
  return marca.id;
}

async function entrar(page: Page, id: string): Promise<void> {
  await page.goto("/entrar");
  await page.getByLabel("E-mail").fill(`${id}@exemplo.teste`);
  await page.getByLabel("Senha").fill(SENHA);
  await page.getByRole("button", { name: "entrar", exact: true }).click();
  await expect(page).toHaveURL(/\/(hoje|comecar)/);
}

/** Uma edição aberta e à espera do arquivo, como o `criar` da aba deixa. */
async function abrirNoBanco(tamanhoBytes: number): Promise<{ id: number; idPublico: string }> {
  const [roteiro] = await db()
    .insert(roteiros)
    .values({ clienteId: marcas[0], data: "2026-10-29", tema: "panelas", origem: "livre", objetivo: "alcance", formato: "reels", estilo: "falado", conteudo: CONTEUDO })
    .returning({ id: roteiros.id });
  const [e] = await db().insert(edicoes).values({ clienteId: marcas[0], roteiroId: roteiro.id, tamanhoBytes, tipoDoArquivo: "video/mp4", criadaPor: DONO }).returning({ id: edicoes.id, idPublico: edicoes.idPublico });
  return e;
}

test.describe("o envio pela aba Edição, com a chave desligada", () => {
  test.skip(ATIVA, "com a chave ligada quem prova é o grupo de baixo");

  test("o caminho do envio não existe, e quem responde é a própria rota", async ({ request }) => {
    const resposta = await request.put(`/api/edicao-aba/${UUID_QUALQUER}/video`, { data: "x", maxRedirects: 0 });

    expect(resposta.status()).toBe(404);
  });
});

test.describe("o envio pela aba Edição, com a chave ligada", () => {
  test.skip(!ATIVA, "precisa de E2E_EDICAO_ABA=1 (servidor com a chave ligada)");

  test.beforeAll(async () => {
    expect(VOLUME, "EDICAO_PASTA precisa vir do playwright.config.ts").not.toBe("");
    pasta = mkdtempSync(join(tmpdir(), "edicao-aba-e2e-"));
    execFileSync(
      "ffmpeg",
      ["-nostdin", "-y", "-v", "error", "-f", "lavfi", "-i", "testsrc2=size=360x640:rate=15", "-f", "lavfi", "-i", "sine=frequency=300:sample_rate=16000", "-t", "6", "-c:v", "libx264", "-preset", "ultrafast", "-pix_fmt", "yuv420p", "-c:a", "aac", "-shortest", join(pasta, "bom.mp4")],
      { stdio: "pipe" },
    );
    video = readFileSync(join(pasta, "bom.mp4"));
    marcas = [await criarPessoa(DONO), await criarPessoa(OUTRO)];
  });

  test.afterAll(async () => {
    await db().delete(edicoes).where(inArray(edicoes.clienteId, marcas));
    await db().delete(roteiros).where(inArray(roteiros.clienteId, marcas));
    rmSync(pasta, { recursive: true, force: true });
  });

  test("o navegador manda mais de 10 MB de dentro da página e o arquivo chega inteiro", async ({ page }) => {
    const tamanho = video.byteLength + CAIXA_LIVRE;
    const edicao = await abrirNoBanco(tamanho);
    await entrar(page, DONO);

    // O mesmo MP4 com uma caixa `free` (espaço que todo leitor ignora) no fim, montado na página: fica válido e com mais de 10 MB.
    const resposta = await page.evaluate(
      async ({ base64, caixa, caminho }) => {
        const bytes = Uint8Array.from(atob(base64), (c) => c.charCodeAt(0));
        const livre = new Uint8Array(caixa);
        new DataView(livre.buffer).setUint32(0, caixa);
        livre.set([0x66, 0x72, 0x65, 0x65], 4);
        const feito = await fetch(caminho, { method: "PUT", headers: { "Content-Type": "video/mp4" }, body: new Blob([bytes, livre]) });
        return { status: feito.status, corpo: (await feito.json()) as unknown };
      },
      { base64: video.toString("base64"), caixa: CAIXA_LIVRE, caminho: `/api/edicao-aba/${edicao.idPublico}/video` },
    );

    expect(resposta).toEqual({ status: 200, corpo: { ok: true } });
    const guardado = readFileSync(join(VOLUME, "bruto", `ed-${edicao.id}.video`));
    expect(guardado.byteLength).toBe(tamanho);
    expect(guardado.subarray(0, video.byteLength).equals(video)).toBe(true);
    const [linha] = await db().select({ estado: edicoes.estado }).from(edicoes).where(eq(edicoes.id, edicao.id));
    expect(linha.estado).toBe("guardado");
  });

  test("sem sessão, ver e enviar dão 401 da própria rota; outra marca não envia; de outro site também não", async ({ page, browser, baseURL }) => {
    const edicao = await abrirNoBanco(video.byteLength);
    const caminho = `/api/edicao-aba/${edicao.idPublico}/video`;

    const semSessao = await browser.newContext({ baseURL });
    expect((await semSessao.request.get(caminho, { maxRedirects: 0 })).status()).toBe(401);
    expect((await semSessao.request.put(caminho, { data: video, headers: { origin: baseURL! }, maxRedirects: 0 })).status()).toBe(401);
    await semSessao.close();

    const deFora = await browser.newContext({ baseURL });
    const paginaDeFora = await deFora.newPage();
    await entrar(paginaDeFora, OUTRO);
    expect((await paginaDeFora.request.put(caminho, { data: video, headers: { origin: baseURL! } })).status()).toBe(404);
    await deFora.close();

    await entrar(page, DONO);
    expect((await page.request.put(caminho, { data: video, headers: { origin: "https://outro.exemplo.teste" } })).status()).toBe(403);

    const [linha] = await db().select({ estado: edicoes.estado }).from(edicoes).where(eq(edicoes.id, edicao.id));
    expect(linha.estado).toBe("subindo");
  });
});
