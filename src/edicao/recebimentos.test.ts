import { describe, expect, it } from "vitest";

import { RECEBIMENTOS_ABERTOS_POR_MARCA } from "@/config/edicao";

import { abrirRecebimento, interromperRecebimentos, recebimentosDaMarca } from "./recebimentos";

describe("recebimentos abertos por marca", () => {
  it("para no teto, só na marca cheia, e a vaga volta quando quem recebia fecha", () => {
    const abertos = Array.from({ length: RECEBIMENTOS_ABERTOS_POR_MARCA }, (_, i) => abrirRecebimento(1, 10 + i)!);
    expect(abertos.every(Boolean)).toBe(true);
    expect(abrirRecebimento(1, 99)).toBeNull();
    const deOutra = abrirRecebimento(2, 99)!;
    expect(deOutra).not.toBeNull();

    abertos[0].fechar();
    abertos[0].fechar(); // fechar de novo não devolve a vaga duas vezes
    expect(recebimentosDaMarca(1)).toBe(RECEBIMENTOS_ABERTOS_POR_MARCA - 1);
    const novo = abrirRecebimento(1, 99)!;
    expect(novo).not.toBeNull();

    for (const r of [novo, deOutra, ...abertos.slice(1)]) r.fechar();
    expect(recebimentosDaMarca(1)).toBe(0);
    expect(recebimentosDaMarca(2)).toBe(0);
  });

  it("interromper avisa só o recebimento daquela marca e edição, e não tira ninguém da conta", () => {
    const alvo = abrirRecebimento(1, 7)!;
    const outraEdicao = abrirRecebimento(1, 8)!;
    const outraMarca = abrirRecebimento(2, 7)!;

    interromperRecebimentos(1, 7);

    expect([alvo.sinal.aborted, outraEdicao.sinal.aborted, outraMarca.sinal.aborted]).toEqual([true, false, false]);
    expect(recebimentosDaMarca(1)).toBe(2);
    for (const r of [alvo, outraEdicao, outraMarca]) r.fechar();
  });
});
