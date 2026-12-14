/**
 * `enderecoDaPropriaOrigem` deixa passar só um caminho do próprio site. O que o navegador entenderia como código (`javascript:`), como outro site (`https://...`, `//outro.com`) ou, depois de limpar o
 * endereço, como outro site (`/\outro.com`, e `/<tabulação>/outro.com`, de onde ele tira a tabulação) fica de fora. Quem usa o endereço é a tela; o que não passa cai no estado "sem arquivo".
 */
import { describe, expect, it } from "vitest";

import { enderecoDaPropriaOrigem } from "./endereco-proprio";

describe("enderecoDaPropriaOrigem", () => {
  it.each(["/api/edicao/ex-1-3/previa.mp4", "/arquivos/final.mp4", "/c.jpg?v=2#t=1", "/", "/a//b", "/%2F%2Foutro.com", "/legenda/ação.srt"])("deixa passar o caminho do próprio site: %s", (caminho) => {
    expect(enderecoDaPropriaOrigem(caminho)).toBe(caminho);
  });

  it.each([
    ["javascript:alert(1)"],
    ["JavaScript:alert(1)"],
    ["  javascript:alert(1)"],
    ["data:text/html;base64,PHNjcmlwdD4="],
    ["blob:https://outro.com/1"],
    ["https://outro.com/x.mp4"],
    ["http://outro.com/x.mp4"],
    ["//outro.com/x.mp4"],
    ["///outro.com"],
    ["/\\outro.com/x.mp4"],
    ["\\\\outro.com\\x"],
    ["\\/outro.com"],
    ["/\t/outro.com"],
    ["/\n/outro.com"],
    ["/\r/outro.com"],
    ["/ /outro.com"],
    ["/x y"],
    ["x.mp4"],
    ["./x.mp4"],
    ["../x.mp4"],
    [""],
    [" "],
    [" /x"],
    ["/x\u007f"],
  ])("recusa %j", (valor) => {
    expect(enderecoDaPropriaOrigem(valor)).toBeNull();
  });

  it("recusa o que não é texto", () => {
    expect(enderecoDaPropriaOrigem(null)).toBeNull();
    expect(enderecoDaPropriaOrigem(undefined)).toBeNull();
    expect(enderecoDaPropriaOrigem(42)).toBeNull();
    expect(enderecoDaPropriaOrigem({})).toBeNull();
    expect(enderecoDaPropriaOrigem(["/x"])).toBeNull();
  });
});
