/**
 * A chave da aba Edição (`EDICAO_ABA_ATIVA`): desligada é o padrão e nada muda para ninguém. Lida a cada chamada, nunca na carga do módulo, para a chave valer sem reiniciar
 * e para o teste ligar e desligar. Só o valor "1" liga (o mesmo do carrossel e da animação).
 */
import { afterEach, describe, expect, it, vi } from "vitest";

import { abaEdicaoAtiva } from "./chave";

afterEach(() => {
  vi.unstubAllEnvs();
});

describe("abaEdicaoAtiva", () => {
  it("sem a variável, a aba está desligada", () => {
    vi.stubEnv("EDICAO_ABA_ATIVA", "");
    expect(abaEdicaoAtiva()).toBe(false);
  });

  it("só o valor 1 liga", () => {
    vi.stubEnv("EDICAO_ABA_ATIVA", "1");
    expect(abaEdicaoAtiva()).toBe(true);
  });

  it.each(["0", "true", "sim", "on", " 1", "1 ", "2"])("o valor %j não liga", (valor) => {
    vi.stubEnv("EDICAO_ABA_ATIVA", valor);
    expect(abaEdicaoAtiva()).toBe(false);
  });

  it("é lida a cada chamada: ligar e desligar vale na hora, sem recarregar o módulo", () => {
    vi.stubEnv("EDICAO_ABA_ATIVA", "1");
    expect(abaEdicaoAtiva()).toBe(true);
    vi.stubEnv("EDICAO_ABA_ATIVA", "");
    expect(abaEdicaoAtiva()).toBe(false);
    vi.stubEnv("EDICAO_ABA_ATIVA", "1");
    expect(abaEdicaoAtiva()).toBe(true);
  });
});
