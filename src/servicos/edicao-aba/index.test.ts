/**
 * `index.ts` é onde a aba escolhe o serviço (o de verdade; o exemplo só pela variável dele) e o único lugar que o layout do painel toca. Estes testes guardam as promessas que o painel inteiro
 * depende delas: com a chave desligada o layout não chama serviço nenhum, com a chave ligada uma falha do serviço nunca derruba o painel (só some o ponto), e em produção o exemplo nunca responde.
 */
import { afterEach, describe, expect, it, vi } from "vitest";

import { verificarSegredosDeProducao } from "@/lib/config";

import type { ServicoDaAbaEdicao } from "./contrato";

import { contarVideosParaVer, exemploLigado, servicoDaAba } from "./index";

// Aqui só importa QUAL serviço é escolhido. O de verdade precisa do banco e é provado em `tests/integracao/edicao-aba-servidor.test.ts`.
vi.mock("./servidor", () => ({ criarServicoDoServidor: () => ({ fonte: "servidor" }) }));

afterEach(() => {
  vi.unstubAllEnvs();
});

/**
 * Um serviço que anota quem mexeu nele: qualquer método, qualquer propriedade, e responde 99 a tudo. Ele NÃO lança erro de propósito: `contarVideosParaVer` engole a falha do serviço (devolve zero), e um
 * serviço que lançasse deixaria o teste passar mesmo sem a trava da chave (achado pelo defeito plantado S17 em 14/12/2026). Anotando, quem o tocou aparece na lista, e a resposta 99 aparece no número.
 */
function servicoQueAnotaOAcesso(): { servico: ServicoDaAbaEdicao; acessos: string[] } {
  const acessos: string[] = [];
  const servico = new Proxy({}, {
    get(_alvo, nome) {
      acessos.push(String(nome));
      return async () => 99;
    },
  }) as ServicoDaAbaEdicao;
  return { servico, acessos };
}

function servicoQueConta(resposta: () => Promise<number>): ServicoDaAbaEdicao {
  return { contarParaVer: resposta } as unknown as ServicoDaAbaEdicao;
}

describe("contarVideosParaVer", () => {
  it("com a chave desligada devolve zero sem chamar o serviço", async () => {
    vi.stubEnv("EDICAO_ABA_ATIVA", "");
    const { servico, acessos } = servicoQueAnotaOAcesso();

    await expect(contarVideosParaVer(7, servico)).resolves.toBe(0);
    expect(acessos).toEqual([]);
  });

  it("com a chave ligada devolve quantos vídeos esperam a pessoa", async () => {
    vi.stubEnv("EDICAO_ABA_ATIVA", "1");

    await expect(contarVideosParaVer(7, servicoQueConta(async () => 3))).resolves.toBe(3);
  });

  it("com a chave ligada pergunta pela marca que veio, e só por ela", async () => {
    vi.stubEnv("EDICAO_ABA_ATIVA", "1");
    const perguntou: number[] = [];

    await contarVideosParaVer(42, { contarParaVer: async (marcaId: number) => (perguntou.push(marcaId), 1) } as unknown as ServicoDaAbaEdicao);

    expect(perguntou).toEqual([42]);
  });

  it("uma falha do serviço não derruba o painel: devolve zero", async () => {
    vi.stubEnv("EDICAO_ABA_ATIVA", "1");

    await expect(
      contarVideosParaVer(7, servicoQueConta(async () => {
        throw new Error("o banco caiu");
      })),
    ).resolves.toBe(0);
  });

  it("um número que não serve (negativo, quebrado, que não é número) vira zero", async () => {
    vi.stubEnv("EDICAO_ABA_ATIVA", "1");

    for (const lixo of [-2, 1.5, Number.NaN, Number.POSITIVE_INFINITY]) {
      await expect(contarVideosParaVer(7, servicoQueConta(async () => lixo)), String(lixo)).resolves.toBe(0);
    }
  });

  it("sem serviço passado, usa o da aba: com o exemplo ligado, a marca de exemplo tem um vídeo para ver", async () => {
    vi.stubEnv("EDICAO_ABA_ATIVA", "1");
    vi.stubEnv("EDICAO_ABA_EXEMPLO", "1");

    await expect(contarVideosParaVer(901)).resolves.toBe(1);
  });
});

describe("servicoDaAba: o exemplo só entra pela variável dele", () => {
  it("sem a variável, é o serviço de verdade, sempre o mesmo", () => {
    vi.stubEnv("EDICAO_ABA_ATIVA", "1");
    vi.stubEnv("EDICAO_ABA_EXEMPLO", "");

    expect(servicoDaAba().fonte).toBe("servidor");
    expect(servicoDaAba()).toBe(servicoDaAba());
  });

  it("com a variável fora de produção, é o exemplo, um só para a lista e as ações enxergarem os mesmos vídeos", () => {
    vi.stubEnv("EDICAO_ABA_EXEMPLO", "1");

    expect(servicoDaAba().fonte).toBe("exemplo");
    expect(servicoDaAba()).toBe(servicoDaAba());
  });

  it("só o valor 1 liga o exemplo", () => {
    for (const valor of ["", "0", "true", "sim", " 1", "1 "]) {
      vi.stubEnv("EDICAO_ABA_EXEMPLO", valor);
      expect(servicoDaAba().fonte, JSON.stringify(valor)).toBe("servidor");
    }
  });

  it("em produção, com a aba ligada, o exemplo nunca responde, mesmo com a variável dele ligada", () => {
    vi.stubEnv("NODE_ENV", "production");
    vi.stubEnv("MODO_E2E", "");
    vi.stubEnv("EDICAO_ABA_ATIVA", "1");
    vi.stubEnv("EDICAO_ABA_EXEMPLO", "1");

    expect(exemploLigado()).toBe(false);
    expect(servicoDaAba().fonte).toBe("servidor");
  });

  it("a suíte e2e (build de produção com MODO_E2E, que a config só aceita em localhost) continua com o exemplo", () => {
    vi.stubEnv("NODE_ENV", "production");
    vi.stubEnv("MODO_E2E", "1");
    vi.stubEnv("EDICAO_ABA_EXEMPLO", "1");

    expect(exemploLigado()).toBe(true);
    expect(servicoDaAba().fonte).toBe("exemplo");
  });

  it("MODO_E2E fora de localhost é recusado na partida, então não serve de porta para o exemplo em produção", () => {
    const producao = { NODE_ENV: "production", BETTER_AUTH_SECRET: "x", JOBS_API_KEY: "y", AI_PROVIDER: "mock", MODO_E2E: "1" };

    expect(() => verificarSegredosDeProducao({ ...producao, APP_URL: "https://exemplo.test", BETTER_AUTH_URL: "https://exemplo.test" })).toThrow(/MODO_E2E=1 exige APP_URL/);
    expect(() => verificarSegredosDeProducao({ ...producao, APP_URL: "http://localhost:3000", BETTER_AUTH_URL: "https://exemplo.test" })).toThrow(/BETTER_AUTH_URL/);
  });
});
