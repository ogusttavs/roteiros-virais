/**
 * Os 16 estados do banco traduzidos para os 6 da aba e para a etapa: um caso por estado, escrito à mão (não tirado da tabela do código). Os dois fatos que o estado não diz (pediu ajuste, foi
 * postado) têm os próprios casos.
 */
import { describe, expect, it } from "vitest";

import type { EstadoDaEdicao } from "@/db/schema";

import type { AcoesDoVideo, EstadoDoVideo } from "./contrato";
import { acoesDoVideo, ESTADOS_FORA_DA_ABA, ESTADOS_PARA_VER, traduzirEstado, type TraducaoDoEstado } from "./estado-da-edicao";

const NADA = { refeita: false, postado: false };

const ESPERADO: Record<EstadoDaEdicao, TraducaoDoEstado | null> = {
  subindo: { estado: "enviando", etapa: "enviando" },
  enviando: { estado: "enviando", etapa: "enviando" },
  guardado: { estado: "editando", etapa: "ouvindo" },
  transcrevendo: { estado: "editando", etapa: "ouvindo" },
  transcrito: { estado: "editando", etapa: "escolhendo" },
  decidindo: { estado: "editando", etapa: "escolhendo" },
  decidido: { estado: "editando", etapa: "escolhendo" },
  verificado: { estado: "editando", etapa: "na_vez" },
  montando_previa: { estado: "editando", etapa: "montando_previa" },
  previa_pronta: { estado: "para_ver", etapa: null },
  aprovada: { estado: "editando", etapa: "montando_final" },
  montando_final: { estado: "editando", etapa: "montando_final" },
  pronta: { estado: "pronto", etapa: null },
  para_revisao: { estado: "falhou", etapa: null },
  falhou: { estado: "falhou", etapa: null },
  expirada: null,
};

const TODOS = Object.keys(ESPERADO) as EstadoDaEdicao[];

describe("traduzirEstado", () => {
  it("cobre os 16 estados do banco", () => {
    expect(TODOS).toHaveLength(16);
  });

  it.each(TODOS)("%s", (estado) => {
    expect(traduzirEstado(estado, NADA)).toEqual(ESPERADO[estado]);
  });

  it("depois de um pedido de ajuste, do texto transcrito até a prévia nova, o vídeo está refazendo", () => {
    const refeita = { refeita: true, postado: false };
    for (const estado of ["transcrito", "decidindo", "decidido", "verificado", "montando_previa"] as const) {
      expect(traduzirEstado(estado, refeita), estado).toEqual({ estado: "editando", etapa: "refazendo" });
    }
  });

  it("um pedido de ajuste não muda o que vem depois da prévia nova nem o que falhou", () => {
    const refeita = { refeita: true, postado: false };
    for (const estado of ["previa_pronta", "aprovada", "montando_final", "pronta", "para_revisao", "falhou", "expirada"] as const) {
      expect(traduzirEstado(estado, refeita), estado).toEqual(ESPERADO[estado]);
    }
  });

  it("só o vídeo pronto vira postado", () => {
    const postado = { refeita: false, postado: true };
    expect(traduzirEstado("pronta", postado)).toEqual({ estado: "postado", etapa: null });
    for (const estado of TODOS.filter((e) => e !== "pronta")) expect(traduzirEstado(estado, postado), estado).toEqual(ESPERADO[estado]);
  });

  it("os estados fora da aba e os de para ver saem da mesma tabela", () => {
    expect(ESTADOS_FORA_DA_ABA).toEqual(["expirada"]);
    expect(ESTADOS_PARA_VER).toEqual(["previa_pronta"]);
  });

  it("devolve um objeto novo a cada vez: quem mexer nele não estraga a tabela", () => {
    const primeiro = traduzirEstado("previa_pronta", NADA)!;
    primeiro.etapa = "enviando";

    expect(traduzirEstado("previa_pronta", NADA)).toEqual({ estado: "para_ver", etapa: null });
  });
});

const TEM_TUDO = { bruto: true, previa: true, final: true, legenda: true, fala: true };
const NADA_NO_SERVIDOR = { bruto: false, previa: false, final: false, legenda: false, fala: false };
const sim = "sim";
/** Cada botão em uma palavra: `sim` ou o motivo de estar apagado. */
function emPalavras(acoes: AcoesDoVideo): Record<keyof AcoesDoVideo, string> {
  return Object.fromEntries(Object.entries(acoes).map(([nome, p]) => [nome, p.disponivel ? sim : p.motivo])) as Record<keyof AcoesDoVideo, string>;
}

describe("acoesDoVideo: ver, aprovar, pedir mudança na prévia, baixar e cancelar o envio funcionam; o resto vem apagado com o motivo", () => {
  const ligar = "ainda-nao-ligado";
  const fora = "nesta-etapa";
  const nenhuma = { assistir: fora, aprovar: fora, pedirMudanca: fora, mexerNaLinhaDoTempo: fora, postar: fora, baixar: fora, baixarLegenda: fora, cancelar: fora };
  const casos: [EstadoDoVideo, Partial<Record<keyof AcoesDoVideo, string>>][] = [
    ["enviando", { cancelar: sim }],
    ["editando", {}],
    ["para_ver", { assistir: sim, aprovar: sim, pedirMudanca: sim, mexerNaLinhaDoTempo: ligar }],
    ["pronto", { assistir: sim, pedirMudanca: ligar, mexerNaLinhaDoTempo: ligar, postar: ligar, baixar: sim, baixarLegenda: sim }],
    ["postado", { assistir: sim, baixar: sim, baixarLegenda: sim }],
    ["falhou", {}],
  ];

  it.each(casos)("%s", (estado, diferentes) => {
    expect(emPalavras(acoesDoVideo(estado, TEM_TUDO, 3))).toEqual({ ...nenhuma, ...diferentes });
  });

  it("o arquivo que já saiu do servidor apaga o botão com esse motivo, e não o motivo de ligação", () => {
    expect(emPalavras(acoesDoVideo("para_ver", NADA_NO_SERVIDOR, 3))).toMatchObject({ assistir: "arquivo-saiu", aprovar: "arquivo-saiu", pedirMudanca: "arquivo-saiu" });
    expect(emPalavras(acoesDoVideo("pronto", NADA_NO_SERVIDOR, 3))).toMatchObject({ assistir: "arquivo-saiu", baixar: "arquivo-saiu", baixarLegenda: "arquivo-saiu", postar: ligar });
  });

  it("pedir mudança precisa do bruto e da fala guardados, e acaba com os ajustes", () => {
    expect(emPalavras(acoesDoVideo("para_ver", { ...TEM_TUDO, fala: false }, 3)).pedirMudanca).toBe("arquivo-saiu");
    expect(emPalavras(acoesDoVideo("para_ver", { ...TEM_TUDO, bruto: false }, 3)).pedirMudanca).toBe("arquivo-saiu");
    expect(emPalavras(acoesDoVideo("para_ver", TEM_TUDO, 0)).pedirMudanca).toBe("ajustes-esgotados");
    // Sem ajuste, o motivo é esse, mesmo que o bruto também já tenha saído.
    expect(emPalavras(acoesDoVideo("para_ver", NADA_NO_SERVIDOR, 0)).pedirMudanca).toBe("ajustes-esgotados");
  });
});
