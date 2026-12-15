import { cleanup, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { useAtualizacaoPeriodica } from "./useAtualizacaoPeriodica";

function aba(escondida: boolean) {
  Object.defineProperty(document, "hidden", { configurable: true, get: () => escondida });
}

beforeEach(() => {
  vi.useFakeTimers();
  aba(false);
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  aba(false);
});

describe("useAtualizacaoPeriodica", () => {
  it("pergunta de novo a cada volta enquanto está ativa", async () => {
    const atualizar = vi.fn(async () => {});
    renderHook(() => useAtualizacaoPeriodica(true, atualizar, 1000));
    expect(atualizar).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(3000);
    expect(atualizar).toHaveBeenCalledTimes(3);
  });

  it("não pergunta nada enquanto não está ativa, e para quando deixa de estar", async () => {
    const atualizar = vi.fn(async () => {});
    const { rerender } = renderHook(({ ativa }) => useAtualizacaoPeriodica(ativa, atualizar, 1000), { initialProps: { ativa: false } });
    await vi.advanceTimersByTimeAsync(3000);
    expect(atualizar).not.toHaveBeenCalled();
    rerender({ ativa: true });
    await vi.advanceTimersByTimeAsync(2000);
    expect(atualizar).toHaveBeenCalledTimes(2);
    rerender({ ativa: false });
    await vi.advanceTimersByTimeAsync(3000);
    expect(atualizar).toHaveBeenCalledTimes(2);
  });

  it("para de vez quando quem atualiza devolve falso", async () => {
    const atualizar = vi.fn(async () => false as const);
    renderHook(() => useAtualizacaoPeriodica(true, atualizar, 1000));
    await vi.advanceTimersByTimeAsync(5000);
    expect(atualizar).toHaveBeenCalledTimes(1);
  });

  it("um erro lançado não derruba a tela: a volta seguinte tenta de novo", async () => {
    const atualizar = vi.fn(async () => {
      throw new Error("rede caiu");
    });
    renderHook(() => useAtualizacaoPeriodica(true, atualizar, 1000));
    await vi.advanceTimersByTimeAsync(3000);
    expect(atualizar).toHaveBeenCalledTimes(3);
  });

  it("não roda duas ao mesmo tempo: se a anterior não voltou, pula a vez", async () => {
    let solta: () => void = () => {};
    const atualizar = vi.fn(
      () =>
        new Promise<void>((resolver) => {
          solta = resolver;
        }),
    );
    renderHook(() => useAtualizacaoPeriodica(true, atualizar, 1000));
    await vi.advanceTimersByTimeAsync(3000);
    expect(atualizar).toHaveBeenCalledTimes(1);
    solta();
    await vi.advanceTimersByTimeAsync(1000);
    expect(atualizar).toHaveBeenCalledTimes(2);
  });

  it("com a aba escondida não pergunta; ao voltar a ser vista, pergunta na hora", async () => {
    const atualizar = vi.fn(async () => {});
    aba(true);
    renderHook(() => useAtualizacaoPeriodica(true, atualizar, 1000));
    await vi.advanceTimersByTimeAsync(3000);
    expect(atualizar).not.toHaveBeenCalled();
    aba(false);
    document.dispatchEvent(new Event("visibilitychange"));
    await vi.advanceTimersByTimeAsync(0);
    expect(atualizar).toHaveBeenCalledTimes(1);
  });

  it("ao sair da tela, para de perguntar", async () => {
    const atualizar = vi.fn(async () => {});
    const { unmount } = renderHook(() => useAtualizacaoPeriodica(true, atualizar, 1000));
    await vi.advanceTimersByTimeAsync(1000);
    unmount();
    await vi.advanceTimersByTimeAsync(5000);
    expect(atualizar).toHaveBeenCalledTimes(1);
  });
});
