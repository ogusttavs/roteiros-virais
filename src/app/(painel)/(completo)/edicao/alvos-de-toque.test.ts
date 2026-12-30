/**
 * Os alvos de toque da aba Edição: todo controle que a pessoa aperta tem pelo menos 44 px (critério de aceite da tarefa e WCAG 2.2). O jsdom não aplica CSS, então este teste lê os arquivos de estilo e
 * confere a medida mínima que cada controle declara. A exceção do desenho é o trecho de 1 segundo na linha do tempo, que no zoom inicial fica mais estreito que 44 px de largura: ele tem os botões
 * Trecho anterior e Trecho seguinte (44 px) e o zoom, e a faixa de cortes tem 56 px de altura.
 */
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

import { describe, expect, it } from "vitest";

const PX_DO_REM = 16;
const PISO_PX = 44;

function ler(relativo: string): string {
  return readFileSync(fileURLToPath(new URL(relativo, import.meta.url)), "utf8").replace(/\/\*[\s\S]*?\*\//g, "");
}

const TOKENS = ler("../../../../ui/tokens.css");

/** O valor, em rem, de um token de medida (o primeiro que o arquivo declara). */
function tokenEmPx(nome: string): number {
  const m = new RegExp(`${nome}:\\s*([\\d.]+)rem`).exec(TOKENS);
  if (!m) throw new Error(`o token ${nome} não está em tokens.css`);
  return Number(m[1]) * PX_DO_REM;
}

/** Uma medida escrita no estilo (`44px`, `3rem` ou um dos tokens de altura de toque) em pixels, ou `null` se não dá para saber. */
function emPx(valor: string): number | null {
  const v = valor.trim();
  if (v === "var(--altura-toque)") return tokenEmPx("--altura-toque");
  if (v === "var(--altura-toque-lg)") return tokenEmPx("--altura-toque-lg");
  const rem = /^([\d.]+)rem$/.exec(v);
  if (rem) return Number(rem[1]) * PX_DO_REM;
  const px = /^([\d.]+)px$/.exec(v);
  if (px) return Number(px[1]);
  return null;
}

type Propriedade = "min-height" | "height" | "width";

/** A medida que a primeira regra `.classe { ... }` do arquivo declara para a propriedade, em pixels. */
function piso(css: string, classe: string, propriedade: Propriedade): number | null {
  for (const regra of css.matchAll(new RegExp(`(?:^|[},\\s])\\.${classe}\\s*\\{([^}]*)\\}`, "g"))) {
    const declaracao = new RegExp(`(?:^|[;{\\s])${propriedade}\\s*:\\s*([^;}]+)`).exec(regra[1]);
    if (declaracao) return emPx(declaracao[1]);
  }
  return null;
}

const CONTROLES: { arquivo: string; classe: string; propriedades: Propriedade[]; descricao: string }[] = [
  { arquivo: "./BibliotecaTela.module.css", classe: "avisoVer", propriedades: ["min-height"], descricao: "o aviso de que um vídeo espera você" },

  { arquivo: "./_pecas/Pecas.module.css", classe: "linha", propriedades: ["min-height"], descricao: "a linha que leva a outra tela" },
  { arquivo: "./_pecas/Pecas.module.css", classe: "botaoLink", propriedades: ["min-height"], descricao: "o link com cara de botão" },

  { arquivo: "./[id]/VideoTela.module.css", classe: "voltar", propriedades: ["min-height"], descricao: "o link de voltar" },
  { arquivo: "./[id]/VideoTela.module.css", classe: "linkBotao", propriedades: ["min-height"], descricao: "o link com cara de botão da tela do vídeo" },
  { arquivo: "./[id]/VideoTela.module.css", classe: "botaoLinkPrimario", propriedades: ["min-height"], descricao: "o link principal da tela do vídeo" },
  { arquivo: "./[id]/VideoTela.module.css", classe: "ideia", propriedades: ["min-height"], descricao: "a ideia de pedido" },

  { arquivo: "./NovoVideo.module.css", classe: "remover", propriedades: ["height", "width"], descricao: "o botão de tirar um vídeo" },
  { arquivo: "./NovoVideo.module.css", classe: "linkDoAviso", propriedades: ["min-height"], descricao: "o caminho para resolver um aviso" },
  { arquivo: "./NovoVideo.module.css", classe: "jeitoCorpo", propriedades: ["min-height"], descricao: "cada jeito de pedir" },

  { arquivo: "./[id]/linha-do-tempo/LinhaDoTempoTela.module.css", classe: "voltar", propriedades: ["min-height"], descricao: "o Voltar da linha do tempo" },
  { arquivo: "./[id]/linha-do-tempo/LinhaDoTempoTela.module.css", classe: "botaoIcone", propriedades: ["height", "width"], descricao: "os botões só com ícone" },
  { arquivo: "./[id]/linha-do-tempo/LinhaDoTempoTela.module.css", classe: "botaoSecundario", propriedades: ["min-height"], descricao: "os botões dos painéis" },
  { arquivo: "./[id]/linha-do-tempo/LinhaDoTempoTela.module.css", classe: "chip", propriedades: ["min-height"], descricao: "as opções de cor e posição da legenda" },
  { arquivo: "./[id]/linha-do-tempo/LinhaDoTempoTela.module.css", classe: "ferr", propriedades: ["min-height"], descricao: "as seis ferramentas" },
  { arquivo: "./[id]/linha-do-tempo/LinhaDoTempoTela.module.css", classe: "linkBotao", propriedades: ["min-height"], descricao: "o Pronto dos painéis" },
  { arquivo: "./[id]/linha-do-tempo/LinhaDoTempoTela.module.css", classe: "pede", propriedades: ["min-height"], descricao: "a barra Peça uma mudança" },
  { arquivo: "./[id]/linha-do-tempo/LinhaDoTempoTela.module.css", classe: "alca", propriedades: ["width"], descricao: "as alças de aparar do trecho escolhido" },
  { arquivo: "./[id]/linha-do-tempo/LinhaDoTempoTela.module.css", classe: "scrub", propriedades: ["height"], descricao: "o controle que leva a linha vertical" },
  { arquivo: "./[id]/linha-do-tempo/LinhaDoTempoTela.module.css", classe: "fioVideo", propriedades: ["height"], descricao: "a faixa de cortes" },
  { arquivo: "./[id]/linha-do-tempo/LinhaDoTempoTela.module.css", classe: "fioLegenda", propriedades: ["height"], descricao: "a faixa de legenda" },
];

describe("os alvos de toque da aba Edição", () => {
  it("o piso de 44 px é o mesmo dos tokens do painel", () => {
    expect(tokenEmPx("--altura-toque")).toBe(PISO_PX);
  });

  it.each(CONTROLES)("$descricao ($classe) tem pelo menos 44 px", ({ arquivo, classe, propriedades }) => {
    const css = ler(arquivo);
    for (const propriedade of propriedades) {
      const medida = piso(css, classe, propriedade);
      expect(medida, `.${classe} em ${arquivo} precisa declarar ${propriedade}`).not.toBeNull();
      expect(medida!, `.${classe} (${propriedade})`).toBeGreaterThanOrEqual(PISO_PX);
    }
  });
});
