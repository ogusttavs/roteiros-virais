/**
 * A aba Edição (PR 8 do plano do editor de vídeo), de ponta a ponta. Dois modos, o mesmo arquivo:
 *
 * - com a chave desligada (a suíte de sempre): a barra de baixo tem os lugares de hoje, a barra lateral não tem Edição e as rotas `/edicao` não existem (404). É a prova de que ligar o código sem
 *   ligar a chave não muda nada para ninguém;
 * - com a chave ligada (`E2E_EDICAO_ABA=1 npx playwright test edicao-aba`, que sobe um servidor novo com `EDICAO_ABA_ATIVA=1`): a aba aparece na barra do celular e na lateral do computador, a
 *   Biblioteca mostra os oito vídeos do serviço de exemplo, o Novo vídeo cria um pedido, a prévia se aprova e se pede mudança, a linha do tempo corta, desfaz e guarda, e uma marca nunca vê o vídeo
 *   de outra.
 *
 * Os vídeos são os de mentira do serviço de exemplo (`src/servicos/edicao-aba/exemplo.ts`), um conjunto por marca, guardado na memória do servidor. Cada teste que MUDA um vídeo usa a sua própria
 * conta (a sua própria marca), para um não depender da ordem do outro nem mexer no vídeo do outro. Os vídeos de cada marca, por número: 1 enviando, 2 editando, 3 para ver, 4 não deu, 5 e 6
 * prontos, 7 e 8 postados; o primeiro vídeo que a pessoa cria é o 9.
 */
import { expect, test, type Locator, type Page } from "@playwright/test";
import { hashPassword } from "better-auth/crypto";
import { eq } from "drizzle-orm";

import { db } from "../../src/db";
import { account, briefings, clientes, membrosMarca, nichos, preferenciasUsuario, user } from "../../src/db/schema";
import { textosComuns } from "../../src/textos/comuns";
import { frasesDeIndisponivel, textosEdicaoAba } from "../../src/textos/edicao-aba";
import { textosNav } from "../../src/textos/nav";

const ATIVA = process.env.E2E_EDICAO_ABA === "1";
const SENHA = "ExemploSenha123";
const CELULAR = { width: 360, height: 780 };
const COMPUTADOR = { width: 1280, height: 800 };
/** O que o serviço de exemplo faz andar leva até 12 segundos; a tela pergunta de novo a cada 3. */
const ESPERA_DO_EXEMPLO_MS = 45_000;
const TOQUE_MINIMO_PX = 44;

type Conta = { id: string; email: string; clienteId: number };

/** Cria (uma vez só, seguro para a repetição automática do Playwright) uma conta de dono com uma marca, os termos aceitos e o briefing completo. */
async function criarConta(sufixo: string): Promise<Conta> {
  const id = `e2e-edicao-aba-${sufixo}`;
  const email = `${id}@exemplo.teste`;
  const [existente] = await db().select({ id: user.id }).from(user).where(eq(user.id, id));
  if (!existente) {
    const [nicho] = await db().select().from(nichos).where(eq(nichos.slug, "limpeza-e-organizacao-da-casa"));
    await db().insert(user).values({ id, name: `[teste] Aba Edição ${sufixo}`, email });
    await db().insert(account).values({ id: `${id}-credential`, issuer: "local:credential", accountId: id, providerId: "credential", userId: id, password: await hashPassword(SENHA) });
    const [cliente] = await db().insert(clientes).values({ usuarioId: id, nome: `[teste] Aba Edição ${sufixo}`, nichoId: nicho.id }).returning();
    await db().insert(membrosMarca).values({ usuarioId: id, clienteId: cliente.id, papel: "dono" });
    await db().insert(preferenciasUsuario).values({ usuarioId: id, aceitouTermosEm: new Date() });
    await db().insert(briefings).values({ clienteId: cliente.id, completo: true });
  }
  const [marca] = await db().select({ id: clientes.id }).from(clientes).where(eq(clientes.usuarioId, id));
  return { id, email, clienteId: marca.id };
}

async function entrar(page: Page, conta: Conta) {
  await page.goto("/entrar");
  await page.getByLabel("E-mail").fill(conta.email);
  await page.getByLabel("Senha").fill(SENHA);
  await page.getByRole("button", { name: "entrar", exact: true }).click();
  await expect(page).toHaveURL(/\/hoje/);
}

function barraDeNavegacao(page: Page) {
  return page.getByRole("navigation", { name: textosNav.navegacaoPrincipal });
}

/** A tela não passa da largura da janela: nada rola de lado por engano. */
async function semRolagemDeLado(page: Page) {
  await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
}

/** A altura do controle na tela, em pixels. O alvo de toque mínimo é de 44. */
async function alturaDe(controle: Locator): Promise<number> {
  await expect(controle).toBeVisible();
  const caixa = await controle.boundingBox();
  if (!caixa) throw new Error("o controle não tem caixa na tela");
  return caixa.height;
}

/** O endereço de um vídeo da marca da conta, pelo número dele na lista de exemplo. */
function enderecoDoVideo(conta: Conta, numero: number): string {
  return `/edicao/ex-${conta.clienteId}-${numero}`;
}

test.describe("com a chave da aba Edição desligada (a suíte de sempre)", () => {
  test.skip(ATIVA, "este bloco é o da suíte de sempre");
  let conta: Conta;

  test.beforeAll(async () => {
    conta = await criarConta("desligada");
  });

  test("no celular, a barra de baixo tem só os lugares de hoje e nenhum é Edição", async ({ page }) => {
    await page.setViewportSize(CELULAR);
    await entrar(page, conta);
    const barra = barraDeNavegacao(page);
    await expect(barra.getByRole("link")).toHaveText([textosNav.hoje, textosNav.criar, textosNav.planejar]);
    await expect(barra.getByRole("button", { name: /^Mais/ })).toBeVisible();
    await expect(barra.getByRole("link", { name: textosNav.edicao })).toHaveCount(0);
  });

  test("no computador, a barra lateral não tem Edição", async ({ page }) => {
    await page.setViewportSize(COMPUTADOR);
    await entrar(page, conta);
    // O nome se procura só na navegação, nunca na lateral inteira: o pé da lateral é o link da conta, e o nome dele leva o nome da marca, que na conta deste teste tem "Edição".
    const barra = barraDeNavegacao(page);
    await expect(barra.getByRole("link", { name: textosNav.hoje })).toBeVisible();
    await expect(barra.getByRole("link", { name: textosNav.edicao })).toHaveCount(0);
    // E na lateral inteira, dentro ou fora da navegação, nenhum link leva para a aba, tenha o nome que tiver.
    await expect(page.locator('aside a[href^="/edicao"]')).toHaveCount(0);
  });

  test("as rotas da aba não existem: /edicao, um vídeo e a linha do tempo respondem 404", async ({ page }) => {
    await entrar(page, conta);
    for (const caminho of ["/edicao", "/edicao/ex-1-3", "/edicao/ex-1-3/linha-do-tempo"]) {
      const resposta = await page.goto(caminho);
      expect(resposta?.status(), caminho).toBe(404);
      await expect(page.getByRole("heading", { name: textosEdicaoAba.biblioteca.titulo })).toHaveCount(0);
    }
  });
});

test.describe("com a chave da aba Edição ligada", () => {
  test.skip(!ATIVA, "precisa de E2E_EDICAO_ABA=1 (servidor com a chave ligada)");

  let navegacao: Conta;
  let novo: Conta;
  let linha: Conta;
  let aprovar: Conta;
  let pedir: Conta;
  let outra: Conta;

  test.beforeAll(async () => {
    navegacao = await criarConta("navegacao");
    novo = await criarConta("novo");
    linha = await criarConta("linha");
    aprovar = await criarConta("aprovar");
    pedir = await criarConta("pedir");
    outra = await criarConta("outra");
  });

  test.describe("no celular", () => {
    test.use({ viewport: CELULAR });

    test("a barra de baixo ganha a aba Edição entre Planejar e Mais, com um ponto e o nome dizendo que há um vídeo para ver", async ({ page }) => {
      await entrar(page, navegacao);
      const barra = barraDeNavegacao(page);
      await expect(barra.getByRole("link")).toHaveText([textosNav.hoje, textosNav.criar, textosNav.planejar, textosNav.edicao]);
      const aba = barra.getByRole("link", { name: textosNav.edicaoParaVer(1) });
      await expect(aba).toBeVisible();
      expect(await alturaDe(aba)).toBeGreaterThanOrEqual(TOQUE_MINIMO_PX);
      await expect(barra.getByRole("button", { name: /^Mais/ })).toBeVisible();

      await aba.click();
      await expect(page).toHaveURL(/\/edicao$/);
      await expect(aba).toHaveAttribute("aria-current", "page");
      await expect(page.getByRole("heading", { level: 1, name: textosEdicaoAba.biblioteca.titulo })).toBeVisible();
    });

    test("a Biblioteca mostra os oito vídeos, conta os filtros, filtra e não rola de lado", async ({ page }) => {
      await entrar(page, navegacao);
      await page.goto("/edicao");
      const t = textosEdicaoAba;
      await expect(page.getByRole("heading", { level: 1, name: t.biblioteca.titulo })).toBeVisible();
      await expect(page.getByText(t.avisoDeExemplo.titulo)).toBeVisible();

      const filtros = page.getByRole("group", { name: t.biblioteca.grupoDosFiltros });
      for (const nome of ["Todos 8", "Editando 2", "Para ver 1", "Prontos 2", "Postados 2", "Não deu 1"]) {
        await expect(filtros.getByRole("button", { name: nome })).toBeVisible();
      }

      const lista = page.getByRole("list", { name: t.biblioteca.titulo });
      await expect(lista.getByRole("link")).toHaveCount(8);
      // Cada estado tem palavra e ícone, nunca só cor: a palavra está no nome de cada cartão.
      for (const palavra of ["Enviando", "Editando", "Para ver", "Pronto", "Postado", "Não deu"]) {
        await expect(lista.getByRole("link", { name: new RegExp(`\\. ${palavra}\\.`) }).first()).toBeVisible();
      }
      await semRolagemDeLado(page);
      expect(await alturaDe(page.getByRole("button", { name: t.biblioteca.novoVideo }))).toBeGreaterThanOrEqual(TOQUE_MINIMO_PX);

      await filtros.getByRole("button", { name: "Prontos 2" }).click();
      await expect(lista.getByRole("link")).toHaveCount(2);
      await expect(filtros.getByRole("button", { name: "Prontos 2" })).toHaveAttribute("aria-pressed", "true");
    });

    test("o aviso de que um vídeo espera a pessoa leva direto para a prévia dele", async ({ page }) => {
      await entrar(page, navegacao);
      await page.goto("/edicao");
      await page.getByRole("link", { name: new RegExp(textosEdicaoAba.biblioteca.esperaVoce(1)) }).click();
      await expect(page).toHaveURL(new RegExp(`${enderecoDoVideo(navegacao, 3)}$`));
      await expect(page.getByRole("heading", { level: 1, name: "Três erros ao escovar os dentes" })).toBeVisible();
      await semRolagemDeLado(page);
    });

    test("Novo vídeo: o botão só acende com o que falta, e enviar leva para a Espera", async ({ page }) => {
      await entrar(page, novo);
      await page.goto("/edicao");
      const t = textosEdicaoAba.novo;
      await page.getByRole("button", { name: textosEdicaoAba.biblioteca.novoVideo }).click();
      const folha = page.getByRole("dialog", { name: t.titulo });
      await expect(folha).toBeVisible();

      const enviar = folha.getByRole("button", { name: t.enviar });
      await expect(enviar).toBeDisabled();
      await expect(folha.getByText(t.motivo.semVideos)).toBeVisible();

      // O aparelho tenta ler a duração; um arquivo sem vídeo de verdade dentro não tem duração, e a tela segue assim mesmo.
      await page.locator("[data-entrada-de-videos]").setInputFiles({ name: "consultorio.mp4", mimeType: "video/mp4", buffer: Buffer.alloc(4096, 1) });
      await expect(folha.getByText(t.videos.nomeDoVideo(1), { exact: true })).toBeVisible();
      await expect(enviar).toBeEnabled({ timeout: 20_000 });

      // O cartão inteiro é o botão: o rádio, invisível, fica por cima do desenho. O toque no nome de um jeito, onde a pessoa toca, tem de marcar.
      const nomeNoCartao = folha.getByText(t.jeitos.referencia.nome, { exact: true });
      await nomeNoCartao.scrollIntoViewIfNeeded();
      const caixa = await nomeNoCartao.boundingBox();
      if (!caixa) throw new Error("o nome do jeito não tem caixa na tela");
      await page.mouse.click(caixa.x + caixa.width / 2, caixa.y + caixa.height / 2);
      await expect(folha.getByRole("radio", { name: new RegExp(t.jeitos.referencia.nome) })).toBeChecked();
      // No exemplo não há como falar: o áudio iria para a transcrição de verdade.
      await expect(folha.getByRole("radio", { name: new RegExp(t.jeitos.falar.nome) })).toHaveCount(0);

      await folha.getByRole("radio", { name: new RegExp(t.jeitos.escrever.nome) }).check();
      await expect(enviar).toBeDisabled();
      await expect(folha.getByRole("button", { name: textosComuns.campoComFala.falar })).toHaveCount(0);
      await expect(folha.getByText(t.motivo.semTexto)).toBeVisible();
      await folha.getByLabel(t.escrever.rotulo, { exact: true }).fill("Deixar a abertura mais curta");
      await expect(enviar).toBeEnabled();
      expect(await alturaDe(enviar)).toBeGreaterThanOrEqual(TOQUE_MINIMO_PX);

      await enviar.click();
      // O primeiro vídeo que a pessoa cria numa marca é o 9 (os oito de exemplo vêm antes).
      await expect(page).toHaveURL(/\/edicao\/ex-\d+-(?:9|[1-9]\d+)$/, { timeout: 30_000 });
      await expect(page.getByRole("list", { name: textosEdicaoAba.espera.etapas })).toBeVisible();
      await expect(page.locator('[aria-current="step"]').first()).toBeVisible();
      await semRolagemDeLado(page);
    });

    test("a linha do tempo: cortar, desfazer, refazer, concluir e achar a linha guardada", async ({ page }) => {
      await entrar(page, linha);
      await page.goto(enderecoDoVideo(linha, 3));
      await page.getByRole("link", { name: new RegExp(textosEdicaoAba.entrega.caminhos.linha.nome) }).click();
      await expect(page).toHaveURL(/\/linha-do-tempo$/);

      const t = textosEdicaoAba.linha;
      await expect(page.getByRole("heading", { level: 1, name: t.titulo })).toBeVisible();
      // A camada cobre a barra de abas: a barra some (e com ela sai do teclado e do leitor de tela).
      await expect(barraDeNavegacao(page)).toBeHidden();

      const trechos = page.getByRole("button", { name: /^Trecho \d+: Vídeo \d+, de / });
      await expect(trechos).toHaveCount(7);
      const cortar = page.getByRole("button", { name: t.ferramentas.cortar, exact: true });
      // Com a linha vertical no começo não dá para cortar: o botão fica apagado, mas continua no teclado.
      await expect(cortar).toHaveAttribute("aria-disabled", "true");
      expect(await alturaDe(cortar)).toBeGreaterThanOrEqual(TOQUE_MINIMO_PX);
      expect(await alturaDe(page.getByRole("button", { name: t.concluir, exact: true }))).toBeGreaterThanOrEqual(TOQUE_MINIMO_PX);

      await page.getByRole("slider", { name: t.reprodutor.posicao }).fill("3");
      await expect(cortar).not.toHaveAttribute("aria-disabled", "true");
      await cortar.click();
      await expect(trechos).toHaveCount(8);
      await expect(page.getByText(t.avisos.cortado)).toBeVisible();

      await page.getByRole("button", { name: t.reprodutor.desfazer, exact: true }).click();
      await expect(trechos).toHaveCount(7);
      await page.getByRole("button", { name: t.reprodutor.refazer, exact: true }).click();
      await expect(trechos).toHaveCount(8);
      await semRolagemDeLado(page);

      await page.getByRole("button", { name: t.concluir, exact: true }).click();
      await expect(page).toHaveURL(new RegExp(`${enderecoDoVideo(linha, 3)}$`));
      // Mexer à mão devolve o vídeo para a prévia, com o aviso de que a mudança é da pessoa.
      await expect(page.getByText(textosEdicaoAba.entrega.pedido.manual)).toBeVisible();

      await page.getByRole("link", { name: new RegExp(textosEdicaoAba.entrega.caminhos.linha.nome) }).click();
      await expect(trechos).toHaveCount(8);
    });
  });

  test.describe("no computador", () => {
    test.use({ viewport: COMPUTADOR });

    test("a barra lateral tem Edição, acesa na aba", async ({ page }) => {
      await entrar(page, navegacao);
      const aba = barraDeNavegacao(page).getByRole("link", { name: textosNav.edicaoParaVer(1) });
      await expect(aba).toBeVisible();
      await aba.click();
      await expect(page).toHaveURL(/\/edicao$/);
      await expect(aba).toHaveAttribute("aria-current", "page");
    });

    test("da lista à entrega: abrir a prévia, aprovar e ver o vídeo ficar pronto, com publicar e baixar apagados e o motivo escrito", async ({ page }) => {
      await entrar(page, aprovar);
      await page.goto("/edicao");
      const t = textosEdicaoAba.entrega;
      await page.getByRole("link", { name: /^Três erros ao escovar os dentes\./ }).click();
      await expect(page).toHaveURL(new RegExp(`${enderecoDoVideo(aprovar, 3)}$`));
      await expect(page.getByRole("heading", { level: 1, name: "Três erros ao escovar os dentes" })).toBeVisible();
      await expect(page.getByRole("heading", { level: 2, name: t.cabeca.previa })).toBeVisible();
      await expect(page.getByText(t.valeConferir)).toBeVisible();
      await expect(page.getByRole("img", { name: /^Plano de cortes: \d+ trechos?, \d+ segundos\.$/ }).first()).toBeVisible();
      await expect(page.getByText(t.player.semArquivo)).toBeVisible();

      await page.getByRole("button", { name: t.aprovar }).click();
      await expect(page.getByText(/^Montando o vídeo final/).first()).toBeVisible();
      await expect(page.getByRole("progressbar", { name: t.montando.progresso })).toBeVisible();

      await expect(page.getByRole("heading", { level: 2, name: t.cabeca.pronto })).toBeVisible({ timeout: ESPERA_DO_EXEMPLO_MS });
      await expect(page.getByRole("button", { name: t.pronto.publicar })).toBeDisabled();
      await expect(page.getByRole("button", { name: t.pronto.baixar })).toBeDisabled();
      await expect(page.getByText(frasesDeIndisponivel["ainda-nao-ligado"]).first()).toBeVisible();
    });

    test("pedir uma mudança por texto: a Espera volta, e a prévia nova só aparece quando a pessoa toca em Ver a prévia", async ({ page }) => {
      await entrar(page, pedir);
      await page.goto(enderecoDoVideo(pedir, 3));
      const t = textosEdicaoAba.pedir;
      await page.getByRole("button", { name: new RegExp(textosEdicaoAba.entrega.caminhos.pedir.nome) }).click();
      const folha = page.getByRole("dialog", { name: t.titulo });
      const enviar = folha.getByRole("button", { name: t.enviar });
      await expect(enviar).toBeDisabled();
      await expect(folha.getByText(t.semTexto)).toBeVisible();

      await folha.getByRole("button", { name: "Tirar o começo" }).click();
      await expect(enviar).toBeEnabled();
      await enviar.click();

      await expect(page.getByRole("list", { name: textosEdicaoAba.espera.etapas })).toBeVisible();
      await expect(page.getByText(textosEdicaoAba.entrega.pedido.voce)).toBeVisible();
      const ver = page.getByRole("button", { name: textosEdicaoAba.espera.pronta.ver });
      await expect(ver).toBeVisible({ timeout: ESPERA_DO_EXEMPLO_MS });
      await ver.click();
      await expect(page.getByRole("heading", { level: 2, name: textosEdicaoAba.entrega.cabeca.previa })).toBeVisible();
      await expect(page.getByText("Tirar o começo")).toBeVisible();
    });

    test("um vídeo postado de exemplo não aponta para o Instagram de ninguém", async ({ page }) => {
      await entrar(page, navegacao);
      await page.goto(enderecoDoVideo(navegacao, 7));
      await expect(page.getByRole("heading", { level: 2, name: textosEdicaoAba.entrega.cabeca.postado })).toBeVisible();
      await expect(page.locator('a[href*="instagram.com"]')).toHaveCount(0);
    });

    test("o vídeo que não deu diz o motivo e leva para mandar outro", async ({ page }) => {
      await entrar(page, navegacao);
      await page.goto(enderecoDoVideo(navegacao, 4));
      await expect(page.getByRole("heading", { level: 1, name: "Antes e depois, sem exagero" })).toBeVisible();
      await expect(page.getByRole("heading", { level: 2, name: textosEdicaoAba.falha.titulo })).toBeVisible();
      await page.getByRole("link", { name: textosEdicaoAba.falha.enviarOutro }).click();
      await expect(page).toHaveURL(/\/edicao\?novo=1$/);
      await expect(page.getByRole("dialog", { name: textosEdicaoAba.novo.titulo })).toBeVisible();
    });
  });

  test.describe("uma marca nunca vê o vídeo de outra", () => {
    test.use({ viewport: COMPUTADOR });

    test("o endereço de um vídeo de outra marca responde igual ao de um vídeo que não existe", async ({ page }) => {
      await entrar(page, outra);
      for (const caminho of [enderecoDoVideo(navegacao, 3), "/edicao/ex-999999-3", `${enderecoDoVideo(navegacao, 3)}/linha-do-tempo`]) {
        await page.goto(caminho);
        await expect(page.getByRole("heading", { name: textosEdicaoAba.naoAchado.titulo }), caminho).toBeVisible();
        await expect(page.getByText(textosEdicaoAba.naoAchado.texto), caminho).toBeVisible();
      }
    });

    test("a Biblioteca só tem os vídeos da própria marca", async ({ page }) => {
      await entrar(page, outra);
      await page.goto("/edicao");
      const cartoes = page.getByRole("list", { name: textosEdicaoAba.biblioteca.titulo }).getByRole("link");
      await expect(cartoes).toHaveCount(8);
      const enderecos = await cartoes.evaluateAll((links) => links.map((link) => link.getAttribute("href") ?? ""));
      expect(enderecos.every((href) => href.startsWith(`/edicao/ex-${outra.clienteId}-`))).toBe(true);
      expect(enderecos.some((href) => href.includes(`ex-${navegacao.clienteId}-`))).toBe(false);
    });
  });
});
