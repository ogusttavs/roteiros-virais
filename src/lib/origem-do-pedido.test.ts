import { describe, expect, it } from "vitest";

import { pedidoDaPropriaPagina } from "./origem-do-pedido";

const pedido = (cabecalhos: Record<string, string>) => new Request("http://interno:3000/x", { method: "PUT", headers: cabecalhos });

describe("pedidoDaPropriaPagina", () => {
  it("vale quando o Origin é o do endereço que a pessoa usa (o Host), com ou sem porta", () => {
    expect(pedidoDaPropriaPagina(pedido({ host: "app.exemplo.teste", origin: "https://app.exemplo.teste" }))).toBe(true);
    expect(pedidoDaPropriaPagina(pedido({ host: "localhost:3000", origin: "http://localhost:3000", "sec-fetch-site": "same-origin" }))).toBe(true);
    expect(pedidoDaPropriaPagina(pedido({ host: "APP.exemplo.teste", origin: "https://app.exemplo.teste" }))).toBe(true);
  });

  it("atrás do proxy vale o X-Forwarded-Host (o primeiro da lista)", () => {
    expect(pedidoDaPropriaPagina(pedido({ host: "app:3000", "x-forwarded-host": "app.exemplo.teste, outro.exemplo.teste", origin: "https://app.exemplo.teste" }))).toBe(true);
    expect(pedidoDaPropriaPagina(pedido({ host: "app.exemplo.teste", "x-forwarded-host": "outro.exemplo.teste", origin: "https://app.exemplo.teste" }))).toBe(false);
  });

  it.each([
    ["sem Origin", { host: "app.exemplo.teste" }],
    ["Origin 'null'", { host: "app.exemplo.teste", origin: "null" }],
    ["Origin de outro site", { host: "app.exemplo.teste", origin: "https://outro.exemplo.teste" }],
    ["subdomínio irmão", { host: "app.exemplo.teste", origin: "https://ruim.app.exemplo.teste" }],
    ["outra porta", { host: "localhost:3000", origin: "http://localhost:4000" }],
    ["nem Host", { origin: "https://app.exemplo.teste" }],
    ["mesmo host, mas o navegador diz que é de outro site", { host: "app.exemplo.teste", origin: "https://app.exemplo.teste", "sec-fetch-site": "cross-site" }],
    ["mesmo host, mas o navegador diz que é de um site irmão", { host: "app.exemplo.teste", origin: "https://app.exemplo.teste", "sec-fetch-site": "same-site" }],
  ])("recusa: %s", (_nome, cabecalhos) => {
    expect(pedidoDaPropriaPagina(pedido(cabecalhos as Record<string, string>))).toBe(false);
  });
});
