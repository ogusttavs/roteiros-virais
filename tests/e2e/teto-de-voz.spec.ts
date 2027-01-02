/**
 * O teto do dia de gravação de voz nas três telas que gravam voz (momento, agenda e briefing), no celular (375) e no computador: a frase que a rota manda aparece como aviso, o que a pessoa já
 * escreveu fica, dá para continuar escrevendo e a prévia para de pedir. A rota `/api/transcrever` é interceptada (a recusa é a do servidor: 429 com `codigo: "teto_diario"`); o microfone é o
 * sintético do Chromium (`playwright.config.ts`).
 */
import { expect, test, type Locator, type Page } from "@playwright/test";
import { hashPassword } from "better-auth/crypto";
import { eq } from "drizzle-orm";

import { db } from "../../src/db";
import { account, briefings, clientes, membrosMarca, nichos, preferenciasUsuario, user } from "../../src/db/schema";
import { textosBriefing } from "../../src/textos/briefing";
import { textosMomento } from "../../src/textos/momento";
import { textosPlano } from "../../src/textos/plano";

const SENHA = "ExemploSenha123";
const FRASE_DO_TETO = "Você chegou ao limite de gravação de voz por hoje. Amanhã ele volta; por enquanto, é só escrever.";

const CELULAR = { width: 375, height: 812 };
const COMPUTADOR = { width: 1280, height: 800 };

async function prepararCliente(id: string, { comBriefing }: { comBriefing: boolean }) {
  await db().delete(user).where(eq(user.id, id));
  const [nicho] = await db().select().from(nichos).where(eq(nichos.slug, "dentistas"));
  await db().insert(user).values({ id, name: "[teste] Teto de voz", email: `${id}@exemplo.teste` });
  await db()
    .insert(account)
    .values({ id: `${id}-credential`, issuer: "local:credential", accountId: id, providerId: "credential", userId: id, password: await hashPassword(SENHA) });
  const [cliente] = await db().insert(clientes).values({ usuarioId: id, nome: "[teste] Marca Teto de voz", alcance: "brasil", nichoId: nicho.id }).returning();
  await db().insert(membrosMarca).values({ usuarioId: id, clienteId: cliente.id, papel: "dono" });
  await db().insert(preferenciasUsuario).values({ usuarioId: id, aceitouTermosEm: new Date() });
  if (comBriefing) {
    await db().insert(briefings).values({
      clienteId: cliente.id,
      completo: true,
      perfil: {
        fatos: { oQueVende: "clareamento dental", preco: "sessao a partir de 350 reais", clienteIdeal: "quer sorriso mais branco", medos: [], frasesDaFala: [], proibicoes: [], cenasFilmaveis: [], concorrentes: [], perfisAdmirados: [] },
        resumo: "clinica odontologica",
        referencias: [],
      },
    });
  }
}

/** A rota de voz recusa como no teto do dia. Devolve a conta dos pedidos (cada pedaço da prévia e o áudio inteiro são um pedido). */
async function recusarPorTeto(page: Page) {
  const pedidos = { total: 0 };
  await page.route("**/api/transcrever", async (rota) => {
    pedidos.total += 1;
    await rota.fulfill({ status: 429, json: { erro: FRASE_DO_TETO, codigo: "teto_diario" } });
  });
  return pedidos;
}

async function entrar(page: Page, id: string, destino: RegExp) {
  await page.goto("/entrar");
  await page.getByLabel("E-mail").fill(`${id}@exemplo.teste`);
  await page.getByLabel("Senha").fill(SENHA);
  await page.getByRole("button", { name: "entrar", exact: true }).click();
  await expect(page).toHaveURL(destino);
}

/** Grava um instante e para: o dispositivo sintético do Chromium produz áudio contínuo. */
async function gravarEParar(page: Page, escopo: Locator, gravar: string, parar: string) {
  await escopo.getByRole("button", { name: gravar, exact: true }).click();
  await expect(escopo.getByRole("button", { name: parar, exact: true })).toBeVisible();
  await page.waitForTimeout(600);
  await escopo.getByRole("button", { name: parar, exact: true }).click();
}

for (const [aparelho, tamanho] of [
  ["celular", CELULAR],
  ["computador", COMPUTADOR],
] as const) {
  test.describe(`teto do dia de voz, no ${aparelho}`, () => {
    test.use({ permissions: ["microphone"], viewport: tamanho });

    test("momento: a frase do servidor aparece, o que estava escrito fica e a prévia para de pedir", async ({ page }) => {
      const id = `e2e-teto-momento-${aparelho}`;
      await prepararCliente(id, { comBriefing: true });
      const pedidos = await recusarPorTeto(page);
      // Sem reconhecimento de fala do aparelho, a prévia vem por pedaços do servidor: é ela que precisa parar.
      await page.addInitScript(() => {
        Object.assign(window, { SpeechRecognition: undefined, webkitSpeechRecognition: undefined });
      });
      await entrar(page, id, /\/hoje/);
      await page.goto("/criar");
      await page.getByRole("button", { name: "Contar o momento" }).click();
      const folha = page.getByRole("dialog", { name: textosMomento.tituloFolha });
      await folha.getByLabel("Onde você está").fill("na cozinha da loja");

      await folha.getByRole("button", { name: textosMomento.botaoGravar, exact: true }).click();
      // O primeiro pedaço da prévia (5 s) volta com o teto: o aviso aparece ainda durante a gravação e nenhum outro pedaço é mandado.
      await expect(folha.getByRole("alert")).toHaveText(FRASE_DO_TETO, { timeout: 15_000 });
      await page.waitForTimeout(6_000);
      expect(pedidos.total).toBe(1);
      await folha.getByRole("button", { name: textosMomento.botaoParar, exact: true }).click();

      // Ao parar vai só o áudio inteiro.
      await expect.poll(() => pedidos.total).toBe(2);
      await expect(folha.getByRole("alert")).toHaveText(FRASE_DO_TETO);
      await expect(folha.getByText(textosMomento.erroTranscricao)).toHaveCount(0);
      await expect(folha.getByLabel("Onde você está")).toHaveValue("na cozinha da loja");
      await folha.getByLabel("O que está acontecendo").fill("continuo escrevendo");
      await expect(folha.getByLabel("O que está acontecendo")).toHaveValue("continuo escrevendo");
    });

    test("agenda: a frase aparece, o texto escrito fica e dá para continuar", async ({ page }) => {
      const id = `e2e-teto-agenda-${aparelho}`;
      await prepararCliente(id, { comBriefing: true });
      const pedidos = await recusarPorTeto(page);
      await entrar(page, id, /\/hoje/);
      await page.goto("/planejamento");
      await page.getByRole("button", { name: textosPlano.botaoContarAgenda }).first().click();
      const folha = page.getByRole("dialog", { name: textosPlano.tituloFolhaContar });
      const campo = folha.getByLabel(textosPlano.rotuloTextoAgenda);
      await campo.fill("segunda na feira de fornecedores");

      await gravarEParar(page, folha, textosPlano.botaoGravarAgenda, textosPlano.pararGravacaoAgenda);

      await expect.poll(() => pedidos.total).toBe(1);
      await expect(folha.getByRole("alert")).toHaveText(FRASE_DO_TETO);
      await expect(campo).toHaveValue("segunda na feira de fornecedores");
      await campo.fill("segunda na feira de fornecedores e terça no salão");
      await expect(campo).toHaveValue("segunda na feira de fornecedores e terça no salão");
    });

    test("briefing: a frase aparece na pergunta, a resposta escrita fica e o campo segue livre", async ({ page }) => {
      const id = `e2e-teto-briefing-${aparelho}`;
      await prepararCliente(id, { comBriefing: false });
      const pedidos = await recusarPorTeto(page);
      await entrar(page, id, /\/comecar/);
      const cartao = page.locator("#pergunta-p1");
      const campo = page.getByLabel("o que o seu negócio faz hoje");
      await campo.fill("clareamento dental com hora marcada");

      await gravarEParar(page, cartao, textosBriefing.pergunta.botaoResponderFalando, textosBriefing.pergunta.botaoPararDeFalar);

      await expect.poll(() => pedidos.total).toBe(1);
      await expect(cartao.getByRole("alert")).toHaveText(FRASE_DO_TETO);
      await expect(campo).toHaveValue("clareamento dental com hora marcada");
      await expect(campo).toBeEnabled();
      await campo.fill("clareamento dental com hora marcada e avaliação grátis");
      await expect(campo).toHaveValue("clareamento dental com hora marcada e avaliação grátis");
    });
  });
}
