import { afterEach, describe, expect, it, vi } from "vitest";

import type { Db } from "../src/db";

import { resetarSchema, ResetProibidoError, verificarAmbienteSeguro } from "./resetar-schema";

const BASE = { DATABASE_URL: "postgres://roteiros:roteiros@localhost:5432/roteiros_teste" };

const banco = (nome: string, extra: Record<string, string> = {}) => ({ DATABASE_URL: `postgres://u:p@localhost:5432/${nome}`, ...extra });

function mensagemDaRecusa(env: Parameters<typeof verificarAmbienteSeguro>[0]): string {
  try {
    verificarAmbienteSeguro(env);
  } catch (erro) {
    expect(erro).toBeInstanceOf(ResetProibidoError);
    return (erro as Error).message;
  }
  throw new Error("o reset foi aceito, e devia ter sido recusado");
}

describe("verificarAmbienteSeguro", () => {
  it("permite localhost", () => {
    expect(() => verificarAmbienteSeguro(BASE)).not.toThrow();
  });

  it("permite 127.0.0.1", () => {
    expect(() =>
      verificarAmbienteSeguro({ DATABASE_URL: "postgres://u:p@127.0.0.1:5432/roteiros_teste" }),
    ).not.toThrow();
  });

  it("permite o host postgres do compose", () => {
    expect(() =>
      verificarAmbienteSeguro({ DATABASE_URL: "postgres://u:p@postgres:5432/roteiros_ci" }),
    ).not.toThrow();
  });

  it("recusa quando NODE_ENV e production", () => {
    expect(() => verificarAmbienteSeguro({ ...BASE, NODE_ENV: "production" })).toThrow(
      ResetProibidoError,
    );
  });

  it("recusa host que nao e local", () => {
    expect(() =>
      verificarAmbienteSeguro({ DATABASE_URL: "postgres://u:p@meu-vps.exemplo.com:5432/roteiros" }),
    ).toThrow(ResetProibidoError);
  });

  it("recusa sem DATABASE_URL", () => {
    expect(() => verificarAmbienteSeguro({})).toThrow(ResetProibidoError);
  });

  it("recusa DATABASE_URL invalida", () => {
    expect(() => verificarAmbienteSeguro({ DATABASE_URL: "nao e uma url" })).toThrow(
      ResetProibidoError,
    );
  });

  it("recusa o banco de trabalho roteiros, mesmo em host local (etapa 11, ajuste 1)", () => {
    expect(() =>
      verificarAmbienteSeguro({ DATABASE_URL: "postgres://u:p@localhost:5432/roteiros" }),
    ).toThrow(ResetProibidoError);
  });

  it("permite nome de banco de teste: termina em _teste, _revisao ou _ci, e as variacoes com mais um pedaco", () => {
    for (const nome of ["roteiros_teste", "roteiros_revisao", "roteiros_ci", "roteiros_teste_aba", "roteiros_teste_2", "roteiros_revisao_back"]) {
      expect(() => verificarAmbienteSeguro(banco(nome))).not.toThrow();
    }
  });

  it("recusa o que nao e nome de teste, mesmo parecido", () => {
    for (const nome of ["roteiros_restaurado", "roteiros_cidade", "roteiros_testemunho", "roteiros-teste", "producao", "roteiros_dev_2"]) {
      expect(() => verificarAmbienteSeguro(banco(nome))).toThrow(ResetProibidoError);
    }
  });

  it("recusa endereco sem nome de banco (o pg usaria o do usuario, que pode ser o de trabalho)", () => {
    for (const url of ["postgres://roteiros:p@localhost:5432", "postgres://roteiros:p@localhost:5432/"]) {
      expect(() => verificarAmbienteSeguro({ DATABASE_URL: url })).toThrow(ResetProibidoError);
    }
  });

  it("roteiros_dev: so apaga com a confirmacao que repete o nome do banco, e a mensagem diz como", () => {
    const mensagem = mensagemDaRecusa(banco("roteiros_dev"));
    expect(mensagem).toContain("DB_RESET_CONFIRMA=roteiros_dev");
    for (const errada of ["", "1", "true", "sim", "roteiros", "ROTEIROS_DEV"]) {
      expect(() => verificarAmbienteSeguro(banco("roteiros_dev", { DB_RESET_CONFIRMA: errada }))).toThrow(ResetProibidoError);
    }
    expect(() => verificarAmbienteSeguro(banco("roteiros_dev", { DB_RESET_CONFIRMA: "roteiros_dev" }))).not.toThrow();
  });

  it("a confirmacao nao abre outro banco", () => {
    for (const nome of ["roteiros", "roteiros_restaurado", "producao"]) {
      expect(() => verificarAmbienteSeguro(banco(nome, { DB_RESET_CONFIRMA: nome }))).toThrow(ResetProibidoError);
    }
  });

  it("o banco postgres so vale na CI", () => {
    expect(() => verificarAmbienteSeguro(banco("postgres", { CI: "true" }))).not.toThrow();
    for (const CI of [undefined, "", "0", "false"]) {
      expect(() => verificarAmbienteSeguro(banco("postgres", CI === undefined ? {} : { CI }))).toThrow(ResetProibidoError);
    }
  });

  it("recusa ?host= que aponta para fora: o pg usa esse host no lugar do do endereco", () => {
    const url = "postgres://u:p@localhost:5432/roteiros_teste?host=meu-vps.exemplo.com";
    expect(() => verificarAmbienteSeguro({ DATABASE_URL: url })).toThrow(ResetProibidoError);
  });

  it("com dois ?host=, vale o ultimo, como o pg faz", () => {
    const url = "postgres://u:p@localhost:5432/roteiros_teste?host=localhost&host=meu-vps.exemplo.com";
    expect(() => verificarAmbienteSeguro({ DATABASE_URL: url })).toThrow(ResetProibidoError);
  });

  it("nenhuma mensagem de erro leva a senha nem o endereco", () => {
    const segredo = "Segredo-do-teste-123";
    const enderecos = [
      `postgres://usuario:${segredo}@localhost:porta/roteiros_teste`,
      `host=localhost password=${segredo} dbname=roteiros_teste`,
      `postgres://usuario:${segredo}@meu-vps.exemplo.com:5432/roteiros_teste`,
      `postgres://usuario:${segredo}@localhost:5432/roteiros`,
      `postgres://usuario:${segredo}@localhost:5432/roteiros_dev`,
      `postgres://usuario:${segredo}@localhost:5432/%E0%A4%A`,
      // Senha com "/" depois de digitos: o `new URL` aceita e poe um pedaco dela no lugar do nome do banco.
      `postgres://postgres:12/${segredo}@localhost:5432/roteiros`,
      `postgres://postgres:12/${segredo}@localhost:5432/roteiros_teste`,
      // Senha com "@" e "/" sem codificar: o `pg` le um pedaco dela como o host.
      `postgres://usuario:a@${segredo}/x@localhost:5432/roteiros_teste`,
    ];
    for (const DATABASE_URL of enderecos) {
      let erro: unknown;
      try {
        verificarAmbienteSeguro({ DATABASE_URL });
      } catch (e) {
        erro = e;
      }
      expect(erro, DATABASE_URL.replace(segredo, "***")).toBeInstanceOf(ResetProibidoError);
      const tudo = `${(erro as Error).message} ${(erro as Error).stack ?? ""} ${String((erro as Error).cause ?? "")}`;
      expect(tudo).not.toContain(segredo);
    }
  });
});

describe("resetarSchema confere o nome que o proprio servidor responde", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("endereco de teste mas a conexao caiu no banco de desenvolvimento: recusa sem derrubar nada", async () => {
    vi.stubEnv("DATABASE_URL", "postgres://u:p@localhost:5432/roteiros_teste");
    vi.stubEnv("DB_RESET_CONFIRMA", "");
    const execute = vi.fn().mockResolvedValue({ rows: [{ nome: "roteiros_dev" }] });

    await expect(resetarSchema({ execute } as unknown as Db)).rejects.toThrow(ResetProibidoError);

    expect(execute).toHaveBeenCalledTimes(1);
  });
});
