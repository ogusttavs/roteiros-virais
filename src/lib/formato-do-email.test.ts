import { describe, expect, it } from "vitest";

import { emailServeParaEntrar } from "./formato-do-email";

describe("emailServeParaEntrar", () => {
  it.each(["maria@clinica.com.br", "MisTa@Cadastro.Teste", "maria.silva+klaki@gmail.com", "o'brien@exemplo.com", "maria_silva@exemplo.com"])("aceita %s", (email) => {
    expect(emailServeParaEntrar(email)).toBe(true);
  });

  it.each(["", "maria", "maria@clínica.com.br", "joão@exemplo.com", "maria..silva@exemplo.com", ".maria@exemplo.com", "maria.@exemplo.com", "maria@minha_clinica.com", " maria@exemplo.com", "maria@127.0.0.1"])(
    "recusa %j, que o better-auth recusaria ao entrar",
    (email) => {
      expect(emailServeParaEntrar(email)).toBe(false);
    },
  );
});
