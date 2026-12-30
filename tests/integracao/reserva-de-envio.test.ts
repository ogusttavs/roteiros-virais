import { afterAll, describe, expect, it, vi } from "vitest";

import { getPool } from "@/db";
import * as primeira from "@/lib/reserva-de-envio";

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
    for (let item = 1; item <= primeira.MAXIMO_DE_RESERVAS_SIMULTANEAS; item += 1) tomadas.push(await primeira.reservarEnvioPorTrava(9001, item, "teste"));
    expect(await segunda.reservarEnvioPorTrava(9001, 99, "teste")).toBe("indisponivel");
    for (const reserva of tomadas) await soltar(reserva);
    const depois = await segunda.reservarEnvioPorTrava(9001, 99, "teste");
    expect(depois).not.toBe("indisponivel");
    await soltar(depois);
  });

  it("com a marca ocupada recusa, chama a recusa ainda com o item reservado e solta o item", async () => {
    const marca = { trava: 9003, id: 7 };
    const dono = await primeira.reservarEnvioPorTrava(9002, 1, "teste", marca);
    let durante: unknown;
    const recusado = await primeira.reservarEnvioPorTrava(9002, 2, "teste", {
      ...marca,
      aoRecusar: async () => {
        durante = await primeira.reservarEnvioPorTrava(9002, 2, "teste");
      },
    });
    expect(recusado).toBe("marca-ocupada");
    expect(durante).toBe("ocupada");
    const item = await primeira.reservarEnvioPorTrava(9002, 2, "teste");
    expect(typeof item).toBe("object");
    await soltar(item);

    // Uma recusa que quebra não prende nada.
    expect(await primeira.reservarEnvioPorTrava(9002, 3, "teste", { ...marca, aoRecusar: () => Promise.reject(new Error("falhou de proposito")) })).toBe("marca-ocupada");

    await soltar(dono);
    const agora = await primeira.reservarEnvioPorTrava(9002, 2, "teste", marca);
    expect(typeof agora).toBe("object");
    await soltar(agora);
  });
});
