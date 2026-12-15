/**
 * `index.ts` é onde a aba escolhe o serviço (hoje o exemplo) e o único lugar que o layout do painel toca. Estes testes guardam as duas promessas que o painel inteiro depende delas:
 * com a chave desligada o layout não chama serviço nenhum, e com a chave ligada uma falha do serviço nunca derruba o painel (só some o ponto).
 */
import { afterEach, describe, expect, it, vi } from "vitest";

import type { ServicoDaAbaEdicao } from "./contrato";

import { contarVideosParaVer, servicoDaAba } from "./index";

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

  it("sem serviço passado, usa o da aba (o exemplo): a marca de exemplo tem um vídeo para ver", async () => {
    vi.stubEnv("EDICAO_ABA_ATIVA", "1");

    await expect(contarVideosParaVer(901)).resolves.toBe(1);
  });
});

describe("servicoDaAba", () => {
  it("devolve sempre o mesmo serviço, para a lista e as ações enxergarem os mesmos vídeos", () => {
    expect(servicoDaAba()).toBe(servicoDaAba());
  });

  it("hoje é o exemplo, e a tela sabe disso", () => {
    expect(servicoDaAba().fonte).toBe("exemplo");
  });
});
