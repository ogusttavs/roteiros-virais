import { tmpdir } from "node:os";
import { join } from "node:path";

import { defineConfig, devices } from "@playwright/test";

/**
 * E47 PR 2: o volume da edicao de video do servidor do e2e. Definido aqui (e nao so no `webServer.env`) para os arquivos de teste, que herdam o ambiente deste processo, apontarem para a mesma pasta
 * que o `next start` usa e conferirem o que ele guardou. Uma pasta de teste, apagada pelo proprio spec.
 */
process.env.EDICAO_PASTA ??= join(tmpdir(), "roteiros-edicao-e2e");

/**
 * A 3000 costuma estar ocupada por outro projeto do Gustavo na mesma
 * maquina; reuseExistingServer abaixo reaproveitaria esse servidor errado
 * sem avisar. PLAYWRIGHT_PORT deixa rodar numa porta livre (etapa 5,
 * PROXIMO.md): `PLAYWRIGHT_PORT=3100 npm run test:e2e`.
 */
const porta = Number(process.env.PLAYWRIGHT_PORT ?? 3000);
const baseURL = `http://localhost:${porta}`;

/**
 * Segredos de teste com 32 caracteres ou mais (etapa 13, parte 3, decisão 2
 * do `PROXIMO.md`): `next start` sempre roda com `NODE_ENV=production`
 * (diferente de `next dev`), e `verificarSegredosDeProducao`
 * (`src/lib/config.ts`) recusa iniciar em produção com o valor de exemplo
 * do `.env.example`. Só de teste, nunca os segredos reais.
 */
const SEGREDO_E2E = "e2e-teste-nao-e-producao-".padEnd(32, "0");

/**
 * E19 PR 2: a porta do servidor local que faz o papel do diálogo e da Graph API da Meta (`tests/fixtures/meta-simulada.ts`). `tests/e2e/seu-instagram.spec.ts` sobe o
 * simulador nesta porta; o aplicativo só fala com ele por causa de `META_SIMULADOR_E2E` abaixo (que só vale com `MODO_E2E=1`).
 */
const portaMeta = Number(process.env.PLAYWRIGHT_META_PORTA ?? 4747);

/**
 * O terceiro modo da aba Edição: a chave ligada com o SERVIDOR DE VERDADE, sem o serviço de exemplo, para o envio de um arquivo de verdade pela tela. Sobe um servidor novo, numa porta sem servidor de
 * outro modo: `E2E_EDICAO_ABA_SERVIDOR=1 npx playwright test edicao-aba-tela-envio`. Os outros specs da aba não rodam neste modo (eles contam com o exemplo ou com a chave desligada).
 */
const ABA_COM_O_SERVIDOR = process.env.E2E_EDICAO_ABA_SERVIDOR === "1";
if (ABA_COM_O_SERVIDOR && process.env.E2E_EDICAO_ABA === "1") {
  throw new Error("E2E_EDICAO_ABA (com o exemplo) e E2E_EDICAO_ABA_SERVIDOR (com o servidor de verdade) não podem ir juntas.");
}

export default defineConfig({
  testDir: "./tests/e2e",
  fullyParallel: true,
  /**
   * Mais de um arquivo de e2e reseta o schema inteiro no beforeAll (o mesmo
   * padrao dos testes de integracao do Vitest). Com mais de um worker, dois
   * arquivos rodando em paralelo podiam derrubar o schema um do outro no
   * meio do teste. Vitest resolve isso com fileParallelism: false no projeto
   * de integracao; aqui o equivalente e travar num worker so (etapa 5, parte
   * 2, achado ao acrescentar o segundo arquivo que toca o banco).
   */
  workers: 1,
  /**
   * Com um worker so, os arquivos de e2e rodam no mesmo processo Node, e
   * dividem o mesmo pool do Postgres (globalThis, src/db/index.ts). Fechar o
   * pool no afterAll de um arquivo quebrava o proximo arquivo no mesmo
   * worker. O teardown global fecha uma vez so, depois de todos os arquivos.
   */
  globalSetup: "./tests/e2e/global-setup.ts",
  globalTeardown: "./tests/e2e/global-teardown.ts",
  forbidOnly: !!process.env.CI,
  /**
   * `retries: 1` em CI esconde corrida de teste (achado da revisão da etapa
   * 12, parte 1): toda falha que só aparece local, sob carga, e passa na
   * segunda tentativa é corrida de teste ou corrida de produto de verdade,
   * nunca "ambiente". Investigar a causa real em vez de confiar no retry.
   */
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? "github" : "list",
  /**
   * O padrao (5s) reprova em servidor de desenvolvimento frio: a primeira
   * visita a uma rota nova (ex.: /admin/clientes logo depois do login)
   * ainda compila a pagina sob demanda, e isso sozinho pode passar de 5s.
   */
  expect: { timeout: 10_000 },
  use: {
    baseURL,
    // O navegador da suíte no fuso de quem usa o app (22/10/2026): o runner da CI roda em UTC, e das 21:00 à meia-noite de Brasília
    // o "hoje" do navegador já era amanhã enquanto o do servidor (hojeISO, America/Sao_Paulo) ainda era hoje; a agenda.spec caía só nesse horário.
    timezoneId: "America/Sao_Paulo",
    // Em CI, o rastro de toda tentativa que falha (item 0c, 29/09/2026): "on-first-retry" so gravava
    // a segunda tentativa, e a corrida de referencias.spec.ts que estamos cacando as vezes passa na
    // segunda, levando o rastro da primeira embora. Localmente continua leve.
    trace: process.env.CI ? "retain-on-failure" : "on-first-retry",
  },
  webServer: {
    /**
     * e2e contra build de producao (etapa 13, parte 3, decisao 2 do
     * `PROXIMO.md`): `next dev` recompila pagina sob demanda, a fonte de
     * toda oscilacao que este projeto ja viu; `next start` serve o build
     * pronto, igual ao Dockerfile de producao. Em CI, o build ja roda como
     * passo proprio antes deste arquivo (`PLAYWRIGHT_SEM_BUILD=1`), entao o
     * comando so inicia; localmente, builda e inicia toda vez que nao ha
     * servidor ja rodando na porta (reuseExistingServer abaixo).
     */
    command: process.env.PLAYWRIGHT_SEM_BUILD === "1" ? "npm run start" : "npm run build && npm run start",
    url: baseURL,
    reuseExistingServer: !process.env.CI,
    timeout: 180_000,
    /**
     * plataforma/CLAUDE.md: todo teste roda em mock. So vale para um
     * servidor novo, que este comando sobe; um servidor ja rodando na
     * porta e reusado do jeito que esta (reuseExistingServer acima), com o
     * provedor que ele ja tinha.
     *
     * BETTER_AUTH_URL e APP_URL tambem seguem a porta: o better-auth recusa
     * request de uma origem diferente da configurada ("Invalid origin"), e
     * o .env local tem os dois fixos em localhost:3000.
     */
    env: {
      AI_PROVIDER: "mock",
      PORT: String(porta),
      BETTER_AUTH_URL: baseURL,
      APP_URL: baseURL,
      BETTER_AUTH_SECRET: SEGREDO_E2E,
      JOBS_API_KEY: SEGREDO_E2E,
      /**
       * Desliga o limite de taxa do better-auth (várias telas entram pela
       * mesma conta de exemplo em sequência) e faz `enviarEmail` cair no
       * log em vez de mandar de verdade, mesmo com `NODE_ENV=production`
       * (`next start`). `verificarSegredosDeProducao` (`src/lib/config.ts`)
       * recusa essa flag fora de `localhost`/`127.0.0.1`; `baseURL` acima é
       * sempre `localhost`, então a trava nunca dispara aqui. Nunca setar
       * `MODO_E2E` fora deste arquivo (achado da revisão desta etapa: sem
       * essa flag existir ainda, a suíte rodando contra produção mandou
       * e-mail de verdade pelo Resend).
       */
      MODO_E2E: "1",
      /**
       * Defesa em profundidade: mesmo que o `.env` local tenha chave de
       * verdade, o `dotenv/config` de `src/lib/config.ts` não sobrescreve
       * variável já definida no processo, então zerar aqui garante que
       * nenhuma chave real chega ao servidor do e2e.
       */
      /**
       * E48 PR 2: a chave PÚBLICA de teste do aviso por push (a do exemplo do `web-push`, sem par privado em lugar nenhum): sem ela a tela não pede
       * a permissão. A privada fica vazia: `enviarPush` cai no log em modo e2e, nada sai para o serviço de push.
       */
      VAPID_PUBLIC_KEY: "BEl62iUYgUivxIkv69yViEuiBIa-Ib9-SkvMeAtA3LFgDzkrxZJjSgSnfckjBJuBkr3qBUYIHBQFLXYp5Nksh8U",
      VAPID_PRIVATE_KEY: "",
      VAPID_SUBJECT: "",
      RESEND_API_KEY: "",
      SENTRY_DSN: "",
      ANTHROPIC_API_KEY: "",
      /**
       * E22 PR 1: o Stripe simulado no e2e (a chave de teste do `.env` nunca chega ao servidor) e o segredo do aviso só de teste, o mesmo que
       * `tests/e2e/assinatura.spec.ts` usa para assinar o corpo. O portão da cobrança fica desligado, como em produção.
       */
      STRIPE_PROVIDER: "mock",
      STRIPE_SECRET_KEY: "",
      STRIPE_WEBHOOK_SECRET: "whsec_e2e_nao_e_um_segredo_de_verdade",
      COBRANCA_ATIVA: "",
      /**
       * E63 PR 2: o cadastro sozinho fica DESLIGADO na suíte (como em produção hoje), e a página de vendas e o "Quero testar" são os de sempre. `tests/e2e/cadastro-proprio.spec.ts` prova o
       * caminho inteiro com a chave ligada: `E2E_CADASTRO_ABERTO=1 npx playwright test cadastro-proprio` (sobe um servidor novo com a chave; sem a variável, o mesmo arquivo prova o cadastro fechado).
       */
      CADASTRO_ABERTO: process.env.E2E_CADASTRO_ABERTO === "1" ? "1" : "",
      /**
       * PR 8 do plano do editor: a aba Edição fica DESLIGADA na suíte (como em produção hoje). `tests/e2e/edicao-aba.spec.ts` prova a aba inteira com a chave ligada:
       * `E2E_EDICAO_ABA=1 npx playwright test edicao-aba` (sobe um servidor novo com a chave; sem a variável, o mesmo arquivo prova que nada muda).
       */
      EDICAO_ABA_ATIVA: process.env.E2E_EDICAO_ABA === "1" || ABA_COM_O_SERVIDOR ? "1" : "",
      // O spec prova a aba com os vídeos de exemplo (vale aqui, no build de produção com MODO_E2E; em produção de verdade a variável nunca vale).
      EDICAO_ABA_EXEMPLO: process.env.E2E_EDICAO_ABA === "1" ? "1" : "",
      COBRANCA_TESTE_DIAS: "7",
      COBRANCA_TESTE_EXIGE_CARTAO: "0",
      /**
       * E19 PR 2 e E19b: a ligação do Instagram (pela via do Instagram) LIGADA no e2e, mas só contra a Meta simulada (nenhum destes dados é de verdade; o aplicativo da Meta de verdade nunca é tocado). A chave que
       * cifra o acesso é de 32 bytes fixos e só de teste. `META_APP_APROVADO` fica vazio de propósito: a tela mostra o aviso de que a ligação direta ainda abre para poucas pessoas.
       */
      META_IG_APP_ID: "1000000000000001",
      META_IG_APP_SECRET: "segredo-do-app-do-instagram-so-de-teste-e2e",
      // E19b: a via do Facebook (código antigo) fica desligada, como em produção; as variáveis dela ficam vazias.
      META_APP_ID: "",
      META_APP_SECRET: "",
      META_LOGIN_CONFIG_ID: "",
      META_VIA_FACEBOOK: "",
      META_TOKEN_CHAVE: Buffer.alloc(32, 7).toString("base64"),
      META_APP_APROVADO: "",
      META_SIMULADOR_E2E: `http://127.0.0.1:${portaMeta}`,
      GROQ_API_KEY: "",
      EDICAO_PASTA: process.env.EDICAO_PASTA,
      // O alarme do disco (29/10/2026) mede o disco de verdade: o e2e que manda video nao pode depender de quanto a maquina de quem roda tem livre.
      DISCO_ATENCAO_PERCENTUAL: "99",
      DISCO_CRITICO_PERCENTUAL: "100",
      APIFY_TOKEN: "",
      YOUTUBE_API_KEY: "",
      /**
       * V9d, item 0b: o piso de 50 mil views para referência/evidência (padrão de
       * `src/lib/config.ts`) quebraria fixture de vídeo com views pequenas em várias
       * suítes e2e (`historico.spec.ts`, `layout.spec.ts`, o TikTok de `referencias.spec.ts`).
       * Mesma solução do `vitest.config.mts`: zera aqui, e um teste próprio confere o piso de
       * verdade sem depender de fixture de e2e nenhuma.
       */
      PISO_VIEWS_REFERENCIA: "0",
    },
  },
  projects: [
    {
      name: "chromium",
      use: {
        ...devices["Desktop Chrome"],
        /**
         * P2, item 2: "Responder falando" precisa de um microfone de verdade para o
         * `MediaRecorder` gravar algo; sem hardware real (nem na maquina do Gustavo, nem em
         * CI), o Chromium ganha um dispositivo de audio sintetico (um tom constante, nunca
         * silencio puro: `useGravadorDeAudio` descarta blob vazio como "audioVazio"), e a
         * permissao de microfone e aceita sozinha, sem dialogo. So afeta este navegador de
         * teste, nunca producao. `GROQ_API_KEY` continua vazia no `webServer.env` acima; a
         * rota de transcricao e interceptada pelo teste (`page.route`), nunca chama a Groq
         * de verdade.
         */
        launchOptions: {
          args: ["--use-fake-device-for-media-stream", "--use-fake-ui-for-media-stream"],
        },
      },
    },
  ],
});
