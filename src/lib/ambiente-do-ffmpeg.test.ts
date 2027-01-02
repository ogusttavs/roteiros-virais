import { afterEach, describe, expect, it, vi } from "vitest";

import { ambienteDoFfmpeg } from "./ambiente-do-ffmpeg";

afterEach(() => vi.unstubAllEnvs());

describe("ambienteDoFfmpeg", () => {
  it("leva o caminho dos executaveis, a pasta temporaria e a do usuario, e nenhuma chave do aplicativo", () => {
    for (const chave of ["DATABASE_URL", "ANTHROPIC_API_KEY", "GROQ_API_KEY", "BETTER_AUTH_SECRET", "RESEND_API_KEY", "QUALQUER_OUTRA_COISA"]) vi.stubEnv(chave, "segredo-de-teste");
    vi.stubEnv("TMPDIR", "/tmp/pasta");
    vi.stubEnv("HOME", "/home/app");

    const ambiente = ambienteDoFfmpeg();

    expect(Object.values(ambiente)).not.toContain("segredo-de-teste");
    expect(ambiente.PATH).toBe(process.env.PATH);
    expect(ambiente.TMPDIR).toBe("/tmp/pasta");
    expect(ambiente.HOME).toBe("/home/app");
  });
});
