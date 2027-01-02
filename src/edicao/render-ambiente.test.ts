/**
 * O ffmpeg do render abre o vídeo de quem está do outro lado: recebe só o ambiente restrito (`lib/ambiente-do-ffmpeg.ts`), nunca as chaves do aplicativo. O processo aqui é falso: o que se
 * confere é o que ele receberia.
 */
import { describe, expect, it, vi } from "vitest";

const { recebidos } = vi.hoisted(() => ({ recebidos: [] as (NodeJS.ProcessEnv | undefined)[] }));
vi.mock("node:child_process", async (original) => {
  const real = await original<typeof import("node:child_process")>();
  const { EventEmitter } = await import("node:events");
  const { PassThrough } = await import("node:stream");
  const spawn = (_comando: string, _argumentos: string[], opcoes: { env?: NodeJS.ProcessEnv }) => {
    recebidos.push(opcoes.env);
    const filho = Object.assign(new EventEmitter(), { stdout: new PassThrough(), stderr: new PassThrough(), kill: () => true });
    setImmediate(() => filho.emit("close", 0, null));
    return filho;
  };
  return { ...real, spawn };
});

import { renderizar } from "./render";
import { montarCasoSintetico } from "./sintetica-video";

describe("renderizar", () => {
  it("o ffmpeg recebe o caminho dos programas e nenhuma chave do aplicativo", async () => {
    vi.stubEnv("GROQ_API_KEY", "segredo-de-teste");
    const caso = montarCasoSintetico(12);

    await renderizar({ perfil: "previa", bruto: "/nao/importa.mp4", saida: "/nao/importa-saida.mp4", edl: caso.edl, blocos: caso.legenda.blocos, titulo: caso.titulo, hdr: null });

    expect(recebidos).toHaveLength(1);
    expect(recebidos[0]?.PATH).toBe(process.env.PATH);
    expect(Object.values(recebidos[0] ?? {})).not.toContain("segredo-de-teste");
    vi.unstubAllEnvs();
  });
});
