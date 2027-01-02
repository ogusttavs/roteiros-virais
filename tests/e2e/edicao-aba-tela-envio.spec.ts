/**
 * A tela de envio da aba Edição contra o servidor de VERDADE: a chave ligada e o serviço de exemplo desligado. A pessoa escolhe o vídeo no "Novo vídeo", o arquivo sobe por XMLHttpRequest e chega
 * inteiro ao volume. É o que o teste de unidade da tela não enxerga: o navegador de verdade, a rota de verdade e o banco.
 *
 * Só roda no terceiro modo do `playwright.config.ts`, num servidor novo: `E2E_EDICAO_ABA_SERVIDOR=1 npx playwright test edicao-aba-tela-envio`. Sem a variável o arquivo inteiro se pula (a chave
 * desligada é provada por `edicao-aba.spec.ts`). Os vídeos são sintéticos (ffmpeg), nunca de ninguém.
 */
import { execFileSync } from "node:child_process";
import { createHash, randomBytes } from "node:crypto";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { request as pedidoHttp } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { expect, test, type BrowserContext, type Locator, type Page } from "@playwright/test";
import { hashPassword } from "better-auth/crypto";
import { eq } from "drizzle-orm";

import { db } from "../../src/db";
import { account, briefings, clientes, edicoes, membrosMarca, nichos, preferenciasUsuario, roteiros, user, type ConteudoRoteiro } from "../../src/db/schema";
import { hojeISO } from "../../src/lib/config";
import { fraseDaEdicao } from "../../src/textos/edicao";
import { textosEdicaoAba } from "../../src/textos/edicao-aba";

const SERVIDOR = process.env.E2E_EDICAO_ABA_SERVIDOR === "1";
const SENHA = "ExemploSenha123";
const CELULAR = { width: 360, height: 780 };
const COMPUTADOR = { width: 1280, height: 800 };
/** Sobra para passar do limite de 10 MB que o middleware corta (o caminho do envio fica fora dele). */
const CAIXA_LIVRE = 11 * 1024 * 1024;
const DEZ_MEGAS = 10 * 1024 * 1024;
/** A subida estrangulada: os 11 MB levam uns 10 segundos, tempo de ver o andamento, avisar ao sair e cancelar. */
const SUBIDA_LENTA_BYTES_POR_SEGUNDO = 1_000_000;

/** A pasta do volume de edição do servidor do e2e: a mesma que `playwright.config.ts` passa ao `next start`. */
const VOLUME = process.env.EDICAO_PASTA ?? "";

const CONTEUDO: ConteudoRoteiro = {
  titulo: "Como guardar as panelas",
  duracaoS: 30,
  gancho: "A sua gaveta de panelas está um caos?",
  corpo: "Separe por tamanho, guarde as tampas em pé e deixe na frente o que você usa todo dia.",
  fechamento: "Em cinco minutos a gaveta fica em ordem.",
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

type Conta = { id: string; email: string; clienteId: number };
type Arquivo = { caminho: string; bytes: number; sha: string };

let pasta: string;
let grande: Arquivo;
let ruim: Arquivo;

function sha256(conteudo: Buffer): string {
  return createHash("sha256").update(conteudo).digest("hex");
}

/** Grava o arquivo no disco: a tela escolhe pelo caminho, como a pessoa. */
function gravar(nome: string, conteudo: Buffer): Arquivo {
  const caminho = join(pasta, nome);
  writeFileSync(caminho, conteudo);
  return { caminho, bytes: conteudo.byteLength, sha: sha256(conteudo) };
}

async function criarConta(sufixo: string): Promise<Conta> {
  const id = `e2e-aba-tela-${sufixo}`;
  const email = `${id}@exemplo.teste`;
  const [existente] = await db().select({ id: user.id }).from(user).where(eq(user.id, id));
  if (!existente) {
    const [nicho] = await db().select().from(nichos).where(eq(nichos.slug, "limpeza-e-organizacao-da-casa"));
    await db().insert(user).values({ id, name: `[teste] Envio pela tela ${sufixo}`, email });
    await db().insert(account).values({ id: `${id}-credential`, issuer: "local:credential", accountId: id, providerId: "credential", userId: id, password: await hashPassword(SENHA) });
    const [cliente] = await db().insert(clientes).values({ usuarioId: id, nome: `[teste] Envio pela tela ${sufixo}`, nichoId: nicho.id }).returning();
    await db().insert(membrosMarca).values({ usuarioId: id, clienteId: cliente.id, papel: "dono" });
    await db().insert(preferenciasUsuario).values({ usuarioId: id, aceitouTermosEm: new Date() });
    await db().insert(briefings).values({ clienteId: cliente.id, completo: true });
  }
  const [marca] = await db().select({ id: clientes.id }).from(clientes).where(eq(clientes.usuarioId, id));
  return { id, email, clienteId: marca.id };
}

/** Começa o teste limpo (a repetição automática da CI reusa a conta): sem edições e com um roteiro de HOJE, calculado agora (o dia pode virar entre um teste e outro). */
async function prepararDia(conta: Conta): Promise<void> {
  await db().delete(edicoes).where(eq(edicoes.clienteId, conta.clienteId));
  await db().delete(roteiros).where(eq(roteiros.clienteId, conta.clienteId));
  await db().insert(roteiros).values({ clienteId: conta.clienteId, data: hojeISO(), tema: "panelas", origem: "livre", objetivo: "alcance", formato: "reels", estilo: "falado", conteudo: CONTEUDO });
}

function edicoesDaMarca(conta: Conta) {
  return db().select({ id: edicoes.id, idPublico: edicoes.idPublico, estado: edicoes.estado, motivo: edicoes.motivo }).from(edicoes).where(eq(edicoes.clienteId, conta.clienteId));
}

/** Um envio aberto e à espera do arquivo, de um roteiro antigo (não aparece no "Novo vídeo" de hoje). */
async function abrirNoBanco(conta: Conta): Promise<{ id: number; idPublico: string }> {
  const [roteiro] = await db().insert(roteiros).values({ clienteId: conta.clienteId, data: "2026-10-29", tema: "panelas", origem: "livre", objetivo: "alcance", formato: "reels", estilo: "falado", conteudo: CONTEUDO }).returning({ id: roteiros.id });
  const [e] = await db().insert(edicoes).values({ clienteId: conta.clienteId, roteiroId: roteiro.id, tamanhoBytes: 4096, tipoDoArquivo: "video/mp4", criadaPor: conta.id }).returning({ id: edicoes.id, idPublico: edicoes.idPublico });
  return e;
}

/** Deixa esses envios chegando sem terminar (manda o começo e para), como a internet de quem está mandando outro vídeo. Devolve como soltar. */
async function segurarEnvios(context: BrowserContext, baseURL: string, abertas: { idPublico: string }[]): Promise<() => void> {
  const cookie = (await context.cookies()).map((c) => `${c.name}=${c.value}`).join("; ");
  const presos = abertas.map(({ idPublico }) => {
    const pedido = pedidoHttp(`${baseURL}/api/edicao-aba/${idPublico}/video`, { method: "PUT", headers: { cookie, origin: baseURL, "content-type": "video/mp4", "content-length": "4096" } });
    pedido.on("error", () => undefined);
    pedido.write(Buffer.alloc(100));
    return pedido;
  });
  return () => presos.forEach((pedido) => pedido.destroy());
}

async function entrar(page: Page, conta: Conta): Promise<void> {
  await page.goto("/entrar");
  await page.getByLabel("E-mail").fill(conta.email);
  await page.getByLabel("Senha").fill(SENHA);
  await page.getByRole("button", { name: "entrar", exact: true }).click();
  await expect(page).toHaveURL(/\/hoje/);
}

/** A tela não passa da largura da janela: nada rola de lado por engano. */
async function semRolagemDeLado(page: Page) {
  await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
}

/** Abre o "Novo vídeo" pela Biblioteca e confere que é o servidor de verdade: sem o aviso de exemplo e com o que ele aceita (um vídeo, o roteiro de hoje, um jeito só). */
async function abrirNovoVideo(page: Page) {
  const t = textosEdicaoAba.novo;
  await page.goto("/edicao");
  await page.getByRole("button", { name: textosEdicaoAba.biblioteca.novoVideo }).click();
  const folha = page.getByRole("dialog");
  await expect(folha.getByRole("heading", { name: t.um.titulo })).toBeVisible();
  await expect(folha.getByText(t.avisoDoExemplo)).toHaveCount(0);
  await expect(folha.getByText(t.roteiro.deHoje, { exact: true })).toBeVisible();
  await expect(folha.getByRole("heading", { name: t.jeitos.tituloSemEscolha })).toBeVisible();
  await expect(folha.getByRole("radio")).toHaveCount(0);
  await semRolagemDeLado(page);
  return folha;
}

/** O vídeo na lista do "Novo vídeo" (o título da seção tem o mesmo texto, por isso o item da lista). */
function videoEscolhido(folha: Locator) {
  return folha.getByRole("listitem").getByText(textosEdicaoAba.novo.um.nomeDoVideo(), { exact: true });
}

/** Escolhe o arquivo e espera o botão acender (a tela tenta ler a duração antes; o navegador que não decodifica o vídeo desiste e segue). */
async function escolher(page: Page, arquivo: Arquivo) {
  const folha = page.getByRole("dialog");
  await page.locator("[data-entrada-de-videos]").setInputFiles(arquivo.caminho);
  await expect(videoEscolhido(folha)).toBeVisible();
  const enviar = folha.getByRole("button", { name: textosEdicaoAba.novo.enviar });
  await expect(enviar).toBeEnabled({ timeout: 25_000 });
  return enviar;
}

/** A página do vídeo abriu e há UMA edição da marca que não falhou, guardada, com o arquivo inteiro no volume. Devolve o número dela. */
async function chegouInteiro(page: Page, conta: Conta, arquivo: Arquivo): Promise<number> {
  await expect(page).toHaveURL(/\/edicao\/[0-9a-f-]{36}$/, { timeout: 60_000 });
  const endereco = new URL(page.url()).pathname.split("/").pop();
  const vivas = (await edicoesDaMarca(conta)).filter((e) => e.estado !== "falhou");
  expect(vivas.map((e) => [e.estado, e.idPublico])).toEqual([["guardado", endereco]]);
  const guardado = readFileSync(join(VOLUME, "bruto", `ed-${vivas[0].id}.video`));
  expect(guardado.byteLength).toBe(arquivo.bytes);
  expect(sha256(guardado)).toBe(arquivo.sha);
  return vivas[0].id;
}

/** Segura a subida numa velocidade de internet lenta, pelo próprio navegador. Devolve como soltar. */
async function estrangularSubida(page: Page): Promise<() => Promise<void>> {
  const cdp = await page.context().newCDPSession(page);
  const condicoes = (uploadThroughput: number) => cdp.send("Network.emulateNetworkConditions", { offline: false, latency: 0, downloadThroughput: -1, uploadThroughput });
  await cdp.send("Network.enable");
  await condicoes(SUBIDA_LENTA_BYTES_POR_SEGUNDO);
  return async () => {
    await condicoes(-1);
  };
}

test.describe("o envio pela tela, com o servidor de verdade", () => {
  test.skip(!SERVIDOR, "precisa de E2E_EDICAO_ABA_SERVIDOR=1 (servidor com a chave ligada e sem o serviço de exemplo)");

  test.beforeAll(() => {
    expect(VOLUME, "EDICAO_PASTA precisa vir do playwright.config.ts").not.toBe("");
    pasta = mkdtempSync(join(tmpdir(), "edicao-aba-tela-"));
    const base = join(pasta, "base.mp4");
    execFileSync(
      "ffmpeg",
      ["-nostdin", "-y", "-v", "error", "-f", "lavfi", "-i", "testsrc2=size=360x640:rate=15", "-f", "lavfi", "-i", "sine=frequency=300:sample_rate=16000", "-t", "6", "-c:v", "libx264", "-preset", "ultrafast", "-pix_fmt", "yuv420p", "-c:a", "aac", "-shortest", base],
      { stdio: "pipe" },
    );
    // O mesmo MP4 com uma caixa `free` (espaço que todo leitor ignora) no fim: continua válido e passa de 10 MB. O recheio é aleatório para um arquivo velho no volume nunca passar por este.
    const livre = randomBytes(CAIXA_LIVRE);
    livre.writeUInt32BE(CAIXA_LIVRE, 0);
    livre.write("free", 4, "latin1");
    grande = gravar("grande.mp4", Buffer.concat([readFileSync(base), livre]));
    ruim = gravar("ruim.mp4", randomBytes(200_000));
    expect(grande.bytes).toBeGreaterThan(DEZ_MEGAS);
  });

  test.afterAll(() => {
    if (pasta) rmSync(pasta, { recursive: true, force: true });
  });

  test.describe("no celular", () => {
    test.use({ viewport: CELULAR });
    test.setTimeout(120_000);

    test("o vídeo de mais de 10 MB escolhido na tela chega inteiro, e o toque duplo cria um só", async ({ page }) => {
      const conta = await criarConta("celular");
      await prepararDia(conta);
      await entrar(page, conta);
      await abrirNovoVideo(page);
      const enviar = await escolher(page, grande);
      await semRolagemDeLado(page);

      await enviar.dblclick();

      const numero = await chegouInteiro(page, conta, grande);
      expect((await edicoesDaMarca(conta)).map((e) => e.id)).toEqual([numero]);
      await semRolagemDeLado(page);
    });

    test("sem internet na hora de pedir, a tela avisa, não trava e guarda o vídeo escolhido", async ({ page, context }) => {
      const conta = await criarConta("sem-internet");
      await prepararDia(conta);
      await entrar(page, conta);
      const folha = await abrirNovoVideo(page);
      const enviar = await escolher(page, grande);

      await context.setOffline(true);
      await enviar.click();

      await expect(folha.getByRole("alert")).toContainText(textosEdicaoAba.novo.envio.caiu);
      await expect(videoEscolhido(folha)).toBeVisible();
      await expect(enviar).toBeEnabled();
      expect(await edicoesDaMarca(conta)).toEqual([]);

      await context.setOffline(false);
      await enviar.click();
      await chegouInteiro(page, conta, grande);
    });

    test("o envio que cai no meio não gasta outra edição: tocar de novo manda o mesmo vídeo", async ({ page }) => {
      const conta = await criarConta("caiu");
      await prepararDia(conta);
      await entrar(page, conta);
      const folha = await abrirNovoVideo(page);
      const enviar = await escolher(page, grande);
      let primeira = true;
      await page.route("**/api/edicao-aba/*/video", (rota) => {
        if (!primeira) return rota.continue();
        primeira = false;
        return rota.abort("connectionfailed");
      });

      await enviar.click();
      await expect(folha.getByRole("alert")).toContainText(textosEdicaoAba.novo.envio.caiu);
      await expect(videoEscolhido(folha)).toBeVisible();

      await enviar.click();
      await chegouInteiro(page, conta, grande);
    });

    test("o vídeo chegou inteiro e a resposta se perdeu: a tela pergunta ao servidor e abre o vídeo, sem culpar a internet", async ({ page }) => {
      const conta = await criarConta("resposta-perdida");
      await prepararDia(conta);
      await entrar(page, conta);
      await abrirNovoVideo(page);
      const enviar = await escolher(page, grande);
      const conteudo = readFileSync(grande.caminho);
      await page.route("**/api/edicao-aba/*/video", async (rota) => {
        if (rota.request().method() !== "PUT") return rota.continue();
        // O servidor recebe o arquivo inteiro e confere; o navegador só vê a conexão cair.
        await rota.fetch({ postData: conteudo, timeout: 60_000 });
        await rota.abort("connectionreset");
      });

      await enviar.click();

      const numero = await chegouInteiro(page, conta, grande);
      expect((await edicoesDaMarca(conta)).map((e) => e.id)).toEqual([numero]);
    });

    test("o proxy responde 502 com o vídeo inteiro no servidor: a tela pergunta, abre o vídeo e nada é desfeito", async ({ page }) => {
      const conta = await criarConta("proxy-502");
      await prepararDia(conta);
      await entrar(page, conta);
      await abrirNovoVideo(page);
      const enviar = await escolher(page, grande);
      const conteudo = readFileSync(grande.caminho);
      await page.route("**/api/edicao-aba/*/video", async (rota) => {
        if (rota.request().method() !== "PUT") return rota.continue();
        // O servidor recebe o arquivo inteiro e confere; quem está no meio do caminho responde 502 no lugar dele.
        await rota.fetch({ postData: conteudo, timeout: 60_000 });
        await rota.fulfill({ status: 502, contentType: "text/html", body: "<html><body>502 Bad Gateway</body></html>" });
      });

      await enviar.click();

      const numero = await chegouInteiro(page, conta, grande);
      expect((await edicoesDaMarca(conta)).map((e) => e.id)).toEqual([numero]);
    });

    /**
     * Dois roteiros hoje; o servidor recebe o vídeo inteiro e a internet do aparelho vai embora antes da resposta; com ela de volta, a pessoa troca o roteiro e toca de novo. Devolve a edição que já
     * tinha chegado.
     */
    async function caiuETrocouORoteiro(page: Page, context: BrowserContext, conta: Conta) {
      await prepararDia(conta);
      await db().insert(roteiros).values({ clienteId: conta.clienteId, data: hojeISO(), tema: "forno", origem: "livre", objetivo: "alcance", formato: "reels", estilo: "falado", conteudo: { ...CONTEUDO, titulo: "Como limpar o forno" } });
      await entrar(page, conta);
      await page.goto("/edicao");
      await page.getByRole("button", { name: textosEdicaoAba.biblioteca.novoVideo }).click();
      const folha = page.getByRole("dialog");
      await expect(folha.getByRole("radio")).toHaveCount(2);
      const enviar = await escolher(page, grande);
      const conteudo = readFileSync(grande.caminho);
      let primeira = true;
      await page.route("**/api/edicao-aba/*/video", async (rota) => {
        if (rota.request().method() !== "PUT" || !primeira) return rota.continue();
        primeira = false;
        await rota.fetch({ postData: conteudo, timeout: 60_000 });
        await context.setOffline(true);
        await rota.abort("connectionreset");
      });

      await enviar.click();
      await expect(folha.getByRole("alert")).toBeVisible({ timeout: 45_000 });
      const [anterior] = await edicoesDaMarca(conta);
      expect(anterior.estado).toBe("guardado");

      await context.setOffline(false);
      await folha.locator("label").filter({ has: page.locator('input[type="radio"]:not(:checked)') }).click();
      await enviar.click();
      await expect(folha.getByRole("alert")).toContainText(textosEdicaoAba.novo.envio.anteriorChegou, { timeout: 30_000 });
      return { folha, enviar, anterior };
    }

    test("caiu com o vídeo já no servidor e a pessoa troca o roteiro: o anterior não abre no lugar, e o novo só vai no toque seguinte", async ({ page, context }) => {
      const conta = await criarConta("outro-roteiro");
      const { folha, enviar, anterior } = await caiuETrocouORoteiro(page, context, conta);

      await expect(folha.getByText(/Você usou 1 de \d+ edições/)).toBeVisible();
      await expect(page).toHaveURL(/\/edicao$/);
      expect((await edicoesDaMarca(conta)).map((e) => [e.id, e.estado])).toEqual([[anterior.id, "guardado"]]);
      // A lista de fora também passa a mostrar o anterior.
      await expect(page.locator(`ul[aria-label="${textosEdicaoAba.biblioteca.titulo}"] > li`)).toHaveCount(1);
      await semRolagemDeLado(page);

      await enviar.click();
      await expect(page).toHaveURL(/\/edicao\/[0-9a-f-]{36}$/, { timeout: 60_000 });
      expect(page.url()).not.toContain(anterior.idPublico);
      expect((await edicoesDaMarca(conta)).map((e) => e.estado)).toEqual(["guardado", "guardado"]);
    });

    test("o link do aviso leva ao vídeo anterior, e o Voltar cai na lista sem a folha", async ({ page, context }) => {
      const conta = await criarConta("link-do-anterior");
      const { folha, anterior } = await caiuETrocouORoteiro(page, context, conta);

      await folha.getByRole("link", { name: textosEdicaoAba.novo.envio.verAnterior }).click();
      await expect(page).toHaveURL(new RegExp(`/edicao/${anterior.idPublico}$`));

      await page.goBack();
      await expect(page).toHaveURL(/\/edicao$/);
      await expect(page.getByRole("dialog")).toHaveCount(0);
    });

    test("o arquivo que o servidor não aceita mostra o porquê, não gasta edição e a pessoa manda outro", async ({ page }) => {
      const conta = await criarConta("recusado");
      await prepararDia(conta);
      await entrar(page, conta);
      const folha = await abrirNovoVideo(page);
      const enviar = await escolher(page, ruim);

      await enviar.click();

      await expect(folha.getByRole("alert")).toContainText(new RegExp([fraseDaEdicao("arquivo-tipo"), fraseDaEdicao("nao-abriu")].map((f) => f.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("|")));
      expect((await edicoesDaMarca(conta)).filter((e) => e.estado !== "falhou")).toEqual([]);

      await escolher(page, grande);
      await folha.getByRole("button", { name: textosEdicaoAba.novo.enviar }).click();
      await chegouInteiro(page, conta, grande);
    });

    test("com a sessão vencida, a tela diz o que fazer e nada é criado", async ({ page, context }) => {
      const conta = await criarConta("sessao");
      await prepararDia(conta);
      await entrar(page, conta);
      const folha = await abrirNovoVideo(page);
      const enviar = await escolher(page, grande);
      await context.clearCookies();

      await enviar.click();

      await expect(folha.getByRole("alert")).toContainText(textosEdicaoAba.novo.recusa.semSessao);
      await expect(folha.getByRole("link", { name: textosEdicaoAba.novo.recusa.entrar })).toHaveAttribute("href", "/entrar");
      expect(await edicoesDaMarca(conta)).toEqual([]);
    });
  });

  test.describe("no computador", () => {
    test.use({ viewport: COMPUTADOR });
    test.setTimeout(120_000);

    test("cancelado em outra tela no meio do envio: a tela que envia diz que foi cancelado, e dá para mandar de novo", async ({ page, context }) => {
      const conta = await criarConta("outra-tela");
      await prepararDia(conta);
      await entrar(page, conta);
      await abrirNovoVideo(page);
      const enviar = await escolher(page, grande);
      const soltar = await estrangularSubida(page);
      const folha = page.getByRole("dialog");
      await enviar.click();
      await expect.poll(async () => Number(await folha.getByRole("progressbar").getAttribute("aria-valuenow"))).toBeGreaterThan(0);

      const [aberta] = await edicoesDaMarca(conta);
      const outra = await context.newPage();
      await outra.goto(`/edicao/${aberta.idPublico}`);
      // Com o servidor de verdade o vídeo "enviando" vem sem andamento: a tela do vídeo não finge uma barra e diz o que é certo sobre o envio.
      await expect(outra.getByText(textosEdicaoAba.espera.lista(1)[0].ajuda)).toBeVisible();
      await expect(outra.getByRole("progressbar")).toHaveCount(0);
      await outra.getByRole("button", { name: textosEdicaoAba.espera.cancelarEnvio }).click();
      await expect.poll(async () => (await edicoesDaMarca(conta)).map((e) => e.estado)).toEqual(["falhou"]);

      await expect(folha.getByRole("alert")).toContainText(fraseDaEdicao("envio-cancelado"), { timeout: 45_000 });
      await expect(videoEscolhido(folha)).toBeVisible();

      await soltar();
      await folha.getByRole("button", { name: textosEdicaoAba.novo.enviar }).click();
      await chegouInteiro(page, conta, grande);
    });

    test("com dois envios da conta já chegando, o terceiro diz o porquê, nada é desfeito e depois passa para o mesmo vídeo", async ({ page, context, baseURL }) => {
      const conta = await criarConta("dois-abertos");
      await prepararDia(conta);
      const presas = [await abrirNoBanco(conta), await abrirNoBanco(conta)];
      await entrar(page, conta);
      await abrirNovoVideo(page);
      const enviar = await escolher(page, grande);
      const soltar = await segurarEnvios(context, baseURL!, presas);
      try {
        const folha = page.getByRole("dialog");
        await expect.poll(async () => (await edicoesDaMarca(conta)).map((e) => e.estado).sort()).toEqual(["enviando", "enviando"]);

        await enviar.click();

        await expect(folha.getByRole("alert")).toContainText(fraseDaEdicao("envios-demais"), { timeout: 30_000 });
        const nova = (await edicoesDaMarca(conta)).find((e) => !presas.some((p) => p.id === e.id));
        expect(nova?.estado).toBe("subindo");

        soltar();
        await expect.poll(async () => (await edicoesDaMarca(conta)).filter((e) => presas.some((p) => p.id === e.id)).map((e) => e.estado)).toEqual(["falhou", "falhou"]);
        await enviar.click();
        expect(await chegouInteiro(page, conta, grande)).toBe(nova?.id);
      } finally {
        // As conexões presas contam no teto da marca dentro do servidor: soltas mesmo quando o teste falha, para a repetição não herdar.
        soltar();
      }
    });

    test("com o envio andando, sair avisa; cancelar para na hora e desfaz; depois dá para mandar de novo", async ({ page }) => {
      const conta = await criarConta("cancelar");
      await prepararDia(conta);
      await entrar(page, conta);
      await abrirNovoVideo(page);
      const enviar = await escolher(page, grande);
      const soltar = await estrangularSubida(page);
      const folha = page.getByRole("dialog");

      await enviar.click();
      const barra = folha.getByRole("progressbar", { name: textosEdicaoAba.novo.um.progresso });
      await expect.poll(async () => Number(await barra.getAttribute("aria-valuenow"))).toBeGreaterThan(0);
      expect(Number(await barra.getAttribute("aria-valuenow"))).toBeLessThan(100);
      await expect(folha.getByRole("button", { name: textosEdicaoAba.novo.envio.cancelar })).toBeFocused();

      // Sair no meio pergunta antes: o navegador mostra o aviso dele, e ficando o envio continua.
      const aviso = page.waitForEvent("dialog");
      void page.close({ runBeforeUnload: true });
      const dialogo = await aviso;
      expect(dialogo.type()).toBe("beforeunload");
      await dialogo.dismiss();
      await expect(barra).toBeVisible();

      // O Voltar do aparelho e o Esc não fecham a folha nem param o envio.
      await page.goBack();
      await page.keyboard.press("Escape");
      await expect(barra).toBeVisible();
      await expect(page).toHaveURL(/\/edicao$/);

      await folha.getByRole("button", { name: textosEdicaoAba.novo.envio.cancelar }).click();

      await expect(folha.getByRole("alert")).toContainText(textosEdicaoAba.novo.envio.cancelado, { timeout: 3_000 });
      await expect(barra).toHaveCount(0);
      await expect(videoEscolhido(folha)).toBeVisible();
      await expect(folha.getByRole("button", { name: textosEdicaoAba.novo.enviar })).toBeFocused();
      await expect.poll(async () => (await edicoesDaMarca(conta)).map((e) => e.estado)).toEqual(["falhou"]);
      const [cancelada] = await edicoesDaMarca(conta);
      await expect.poll(() => existsSync(join(VOLUME, "bruto", `ed-${cancelada.id}.video`))).toBe(false);

      await soltar();
      await folha.getByRole("button", { name: textosEdicaoAba.novo.enviar }).click();
      await chegouInteiro(page, conta, grande);
    });
  });
});
