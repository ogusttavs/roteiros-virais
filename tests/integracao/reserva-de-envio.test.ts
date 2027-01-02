import { afterAll, describe, expect, it, vi } from "vitest";

import { getPool } from "@/db";
import * as primeira from "@/lib/reserva-de-envio";
import { TRAVA_DA_GERACAO_DO_CARROSSEL } from "@/servicos/carrossel";
import { TRAVA_DOS_GANCHOS_ALTERNATIVOS } from "@/servicos/ganchos-alternativos";

const soltar = async (reserva: unknown) => {
  if (typeof reserva === "object" && reserva) await (reserva as { soltar: () => Promise<void> }).soltar();
};

afterAll(async () => {
  await getPool().end();
});

describe("a reserva de envio", () => {
  it("o teto vale para o processo inteiro, mesmo com duas cópias do módulo (o build do Next faz isso)", async () => {
    vi.resetModules();
    const segunda = await import("@/lib/reserva-de-envio");
    expect(segunda.reservarEnvioPorTrava).not.toBe(primeira.reservarEnvioPorTrava);

    const tomadas = [];
    for (let item = 1; item <= primeira.MAXIMO_DE_RESERVAS_DE_GERACAO; item += 1) tomadas.push(await primeira.reservarEnvioPorTrava(9001, item, "teste"));
    expect(await segunda.reservarEnvioPorTrava(9001, 99, "teste")).toBe("indisponivel");
    for (const reserva of tomadas) await soltar(reserva);
    const depois = await segunda.reservarEnvioPorTrava(9001, 99, "teste");
    expect(depois).not.toBe("indisponivel");
    await soltar(depois);
  });

  it("as vagas de vídeo cheias não barram o carrossel nem os ganchos, e vice-versa", async () => {
    const videos = [];
    for (let item = 1; item <= primeira.MAXIMO_DE_RESERVAS_DE_VIDEO; item += 1) videos.push(await primeira.reservarEnvioDeVideo(9004, item, "teste", { trava: 9005, id: item }));
    expect(await primeira.reservarEnvioDeVideo(9004, 99, "teste", { trava: 9005, id: 99 })).toBe("sem-vaga");

    const carrossel = await primeira.reservarEnvioPorTrava(TRAVA_DA_GERACAO_DO_CARROSSEL, 1, "teste");
    const ganchos = await primeira.reservarEnvioPorTrava(TRAVA_DOS_GANCHOS_ALTERNATIVOS, 1, "teste");
    const terceira = await primeira.reservarEnvioPorTrava(9006, 1, "teste");
    for (const reserva of [carrossel, ganchos, terceira]) expect(typeof reserva).toBe("object");
    expect(await primeira.reservarEnvioPorTrava(9006, 2, "teste")).toBe("indisponivel");
    for (const reserva of videos) await soltar(reserva);
    const video = await primeira.reservarEnvioDeVideo(9004, 99, "teste", { trava: 9005, id: 99 });
    expect(typeof video).toBe("object");
    for (const reserva of [carrossel, ganchos, terceira, video]) await soltar(reserva);
  });

  it("com a marca ocupada recusa sem tomar a outra vaga, e a marca volta quando o primeiro acaba", async () => {
    const marca = { trava: 9003, id: 7 };
    const dono = await primeira.reservarEnvioDeVideo(9002, 1, "teste", marca);
    expect(typeof dono).toBe("object");
    // Uma rajada da mesma marca, com o mesmo item e com outros, no mesmo instante em que outra marca pede a vaga que sobra.
    const rajada = Array.from({ length: 20 }, (_, i) => primeira.reservarEnvioDeVideo(9002, 1 + (i % 3), "teste", marca));
    const outraMarca = primeira.reservarEnvioDeVideo(9002, 50, "teste", { trava: 9003, id: 8 });
    expect(await Promise.all(rajada)).toEqual(Array.from({ length: 20 }, (_, i) => (i % 3 === 0 ? "ocupada" : "marca-ocupada")));
    expect(typeof (await outraMarca)).toBe("object");
    await soltar(await outraMarca);

    // O item recusado não ficou com trava.
    const item = await primeira.reservarEnvioPorTrava(9002, 2, "teste");
    expect(typeof item).toBe("object");
    await soltar(item);

    await soltar(dono);
    const agora = await primeira.reservarEnvioDeVideo(9002, 2, "teste", marca);
    expect(typeof agora).toBe("object");
    await soltar(agora);
  });

  it("a trava da marca vale também entre processos: com ela tomada por outra conexão, recusa e devolve vaga, item e marca", async () => {
    const marca = { trava: 9007, id: 1 };
    const outroProcesso = await getPool().connect();
    try {
      await outroProcesso.query("select pg_advisory_lock($1, $2)", [marca.trava, marca.id]);
      for (let vez = 0; vez < primeira.MAXIMO_DE_RESERVAS_DE_VIDEO + 1; vez += 1) expect(await primeira.reservarEnvioDeVideo(9008, 1, "teste", marca)).toBe("marca-ocupada");
      await outroProcesso.query("select pg_advisory_unlock($1, $2)", [marca.trava, marca.id]);
      const agora = await primeira.reservarEnvioDeVideo(9008, 1, "teste", marca);
      expect(typeof agora).toBe("object");
      await soltar(agora);
    } finally {
      outroProcesso.release();
    }
  });
});
