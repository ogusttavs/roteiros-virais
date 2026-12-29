import { afterEach, describe, expect, it, vi } from "vitest";
import { z } from "zod";

const gerarEstruturadoMock = vi.fn();
const registrarGeracaoMock = vi.fn().mockResolvedValue(1);

vi.mock("./cliente", () => ({
  gerarEstruturado: (...args: unknown[]) => gerarEstruturadoMock(...args),
}));
vi.mock("./registro", () => ({
  registrarGeracao: (...args: unknown[]) => registrarGeracaoMock(...args),
}));

import type { CartaoStory } from "@/db/schema";
import { logger } from "@/lib/log";

import { ErroIA } from "./erro";
import { montarFontesDaMarca } from "./fontes-da-marca";
import { montarFontesDosFatos } from "./prompts/roteiro";
import { fatoApoiadoPelasFontes } from "./prompts/verificarTexto";
import { ehMotivoMecanico, gerarComVerificacao, MARCADOR_SEGUNDA_TENTATIVA, palavrasDeConteudo, temAlgoParaGuardar, verificarLocalmente } from "./verificador";

const usoZero = { tokensEntrada: 0, tokensSaida: 0, tokensCacheLeitura: 0, tokensCacheEscrita: 0 };

describe("verificarLocalmente", () => {
  it("reprova travessao", () => {
    const r = verificarLocalmente({ corpo: "um texto \u2014 com travessao" });
    expect(r.aprovado).toBe(false);
  });

  it("reprova emoji", () => {
    const r = verificarLocalmente({ corpo: "seu roteiro esta pronto \u{1F389}" });
    expect(r.aprovado).toBe(false);
  });

  it("reprova jargao", () => {
    const r = verificarLocalmente({ corpo: "isso aumenta o engajamento" });
    expect(r.aprovado).toBe(false);
  });

  it("com semJargaoDoMotor, reprova o banco do setor, fora da curva e nicho no campo; sem a opcao, passa como antes", () => {
    const campos = { justificativaViralizar: "o banco do seu setor tem tres videos fora da curva no seu nicho" };
    expect(verificarLocalmente(campos).aprovado).toBe(true);
    const r = verificarLocalmente(campos, { semJargaoDoMotor: true });
    expect(r.aprovado).toBe(false);
    expect(r.motivos.filter((m) => m.startsWith("justificativaViralizar: jargao"))).toHaveLength(3);
    expect(verificarLocalmente({ recomendacao: "Grave o vídeo mostrando o antes e o depois." }, { semJargaoDoMotor: true }).aprovado).toBe(true);
  });

  it("aceita gancho, que e permitido", () => {
    const r = verificarLocalmente({ corpo: "o gancho do video e forte" });
    expect(r.aprovado).toBe(true);
  });

  it("reprova quando exige evidencia e nao ha nenhuma", () => {
    const r = verificarLocalmente(
      { corpo: "texto limpo" },
      { exigeEvidencia: true, evidencias: [] },
    );
    expect(r.aprovado).toBe(false);
    expect(r.motivos.join(" ")).toContain("evidencia");
  });

  it("aprova com evidencia quando exigida", () => {
    const r = verificarLocalmente(
      { corpo: "texto limpo" },
      { exigeEvidencia: true, evidencias: [1, 2] },
    );
    expect(r.aprovado).toBe(true);
  });

  it("reprova quando fere uma proibicao do cliente", () => {
    const r = verificarLocalmente(
      { corpo: "aqui a gente da garantia total para todo mundo" },
      { proibicoes: ["garantia total"] },
    );
    expect(r.aprovado).toBe(false);
  });

  it("aprova texto limpo sem proibicao nem exigencia de evidencia", () => {
    const r = verificarLocalmente({ corpo: "um texto direto e calmo" });
    expect(r.aprovado).toBe(true);
    expect(r.motivos).toEqual([]);
  });

  it("reprova id de evidencia inventado, fora da lista fornecida (revisao do PR #17)", () => {
    const r = verificarLocalmente(
      { corpo: "texto limpo" },
      { evidencias: [255, 359], evidenciasFornecidas: [65, 80] },
    );
    expect(r.aprovado).toBe(false);
    expect(r.motivos.join(" ")).toContain("nao foi fornecida");
    expect(r.motivos.join(" ")).toContain("255");
    expect(r.motivos.join(" ")).toContain("359");
  });

  it("aprova quando todo id citado esta entre os fornecidos", () => {
    const r = verificarLocalmente(
      { corpo: "texto limpo" },
      { evidencias: [65], evidenciasFornecidas: [65, 80] },
    );
    expect(r.aprovado).toBe(true);
  });

  it("aprova lista vazia de evidencias quando fornecidas tambem e vazia e nao exige evidencia", () => {
    const r = verificarLocalmente(
      { corpo: "texto limpo" },
      { evidencias: [], evidenciasFornecidas: [], exigeEvidencia: false },
    );
    expect(r.aprovado).toBe(true);
  });

  describe("ganchosRecentes (achado do primeiro uso no iPad, item 3)", () => {
    it("reprova gancho identico a um recente", () => {
      const r = verificarLocalmente(
        { gancho: "voce ja tentou tirar mancha de vinho do sofa e nao conseguiu?", corpo: "texto" },
        { ganchosRecentes: ["voce ja tentou tirar mancha de vinho do sofa e nao conseguiu?"] },
      );
      expect(r.aprovado).toBe(false);
      expect(r.motivos.join(" ")).toContain("gancho");
    });

    it("reprova parafrase: mesmas seis primeiras palavras, sem acento, sem pontuacao e sem ligar para maiuscula", () => {
      const r = verificarLocalmente(
        { gancho: "Você já tentou tirar mancha de vinho, sem sucesso?", corpo: "texto" },
        { ganchosRecentes: ["voce ja tentou tirar mancha de vinho e nao conseguiu"] },
      );
      expect(r.aprovado).toBe(false);
    });

    it("aprova gancho que comeca diferente, mesmo tema", () => {
      const r = verificarLocalmente(
        { gancho: "isso aqui muda a forma como você limpa o estofado", corpo: "texto" },
        { ganchosRecentes: ["voce ja tentou tirar mancha de vinho e nao conseguiu"] },
      );
      expect(r.aprovado).toBe(true);
    });

    it("aprova quando nao ha campo gancho, mesmo com a lista preenchida", () => {
      const r = verificarLocalmente(
        { corpo: "texto limpo" },
        { ganchosRecentes: ["qualquer gancho recente"] },
      );
      expect(r.aprovado).toBe(true);
    });

    it("aprova quando nao ha gancho recente nenhum", () => {
      const r = verificarLocalmente(
        { gancho: "gancho novo", corpo: "texto" },
        { ganchosRecentes: [] },
      );
      expect(r.aprovado).toBe(true);
    });
  });

  describe("duracaoParaMuitoLongo (E27, parte 1, item 4)", () => {
    it("reprova quando a nova versao nao ficou mais curta que a reprovada", () => {
      const r = verificarLocalmente(
        { corpo: "texto limpo" },
        { duracaoParaMuitoLongo: { anteriorS: 40, novaS: 40 } },
      );
      expect(r.aprovado).toBe(false);
      expect(r.motivos.join(" ")).toContain("duracao");
    });

    it("reprova quando a nova versao ficou mais longa ainda", () => {
      const r = verificarLocalmente(
        { corpo: "texto limpo" },
        { duracaoParaMuitoLongo: { anteriorS: 40, novaS: 55 } },
      );
      expect(r.aprovado).toBe(false);
    });

    it("aprova quando a nova versao ficou mais curta", () => {
      const r = verificarLocalmente(
        { corpo: "texto limpo" },
        { duracaoParaMuitoLongo: { anteriorS: 40, novaS: 28 } },
      );
      expect(r.aprovado).toBe(true);
    });

    it("sem duracaoParaMuitoLongo, nao reprova por duracao nenhuma", () => {
      const r = verificarLocalmente({ corpo: "texto limpo" });
      expect(r.aprovado).toBe(true);
    });
  });

  describe("ganchosUltimos5, a primeira palavra (V4, item 5)", () => {
    it("reprova quando a primeira palavra repete a de um dos ultimos 5, mesmo com o resto diferente", () => {
      const r = verificarLocalmente(
        { gancho: "Espera, isso muda tudo no seu atendimento", corpo: "texto" },
        { ganchosUltimos5: ["Espera ai que eu vou te mostrar uma coisa"] },
      );
      expect(r.aprovado).toBe(false);
      expect(r.motivos.join(" ")).toContain("primeira palavra");
    });

    it("aprova quando a primeira palavra e diferente, mesmo com o resto do gancho parecido", () => {
      const r = verificarLocalmente(
        { gancho: "Olha isso muda tudo no seu atendimento", corpo: "texto" },
        { ganchosUltimos5: ["Espera ai que eu vou te mostrar uma coisa"] },
      );
      expect(r.aprovado).toBe(true);
    });

    it("aprova quando a lista dos ultimos 5 esta vazia", () => {
      const r = verificarLocalmente(
        { gancho: "Espera, isso muda tudo", corpo: "texto" },
        { ganchosUltimos5: [] },
      );
      expect(r.aprovado).toBe(true);
    });
  });

  describe("tipoAbertura contra o roteiro anterior (V4, item 5)", () => {
    it("reprova quando o tipo declarado repete o do roteiro anterior", () => {
      const r = verificarLocalmente(
        { corpo: "texto limpo" },
        { tipoAberturaAtual: "cena", tipoAberturaAnterior: "cena" },
      );
      expect(r.aprovado).toBe(false);
      expect(r.motivos.join(" ")).toContain("tipoAbertura");
    });

    it("aprova quando o tipo declarado e diferente do anterior", () => {
      const r = verificarLocalmente(
        { corpo: "texto limpo" },
        { tipoAberturaAtual: "cena", tipoAberturaAnterior: "resultado" },
      );
      expect(r.aprovado).toBe(true);
    });

    it("aprova sem tipoAberturaAnterior (primeiro roteiro do cliente, ou reuso liberado de proposito pelo servico)", () => {
      const r = verificarLocalmente(
        { corpo: "texto limpo" },
        { tipoAberturaAtual: "cena", tipoAberturaAnterior: null },
      );
      expect(r.aprovado).toBe(true);
    });
  });

  describe("tipoAbertura contra a instrucao do servico (V5, item 0b)", () => {
    it("reprova quando o servico instruiu um tipo concreto e o modelo declarou outro", () => {
      const r = verificarLocalmente(
        { corpo: "texto limpo" },
        {
          tipoAberturaAtual: "cena",
          instrucaoAbertura: { tipo: "resultado", ganchoExemplo: null },
        },
      );
      expect(r.aprovado).toBe(false);
      expect(r.motivos.join(" ")).toContain("tipoAbertura");
    });

    it("aprova quando o modelo declara o mesmo tipo concreto instruido", () => {
      const r = verificarLocalmente(
        { corpo: "texto limpo" },
        {
          tipoAberturaAtual: "resultado",
          instrucaoAbertura: { tipo: "resultado", ganchoExemplo: null },
        },
      );
      expect(r.aprovado).toBe(true);
    });

    it("reprova quando a instrucao era livre e o tipo declarado esta na lista dos proibidos", () => {
      const r = verificarLocalmente(
        { corpo: "texto limpo" },
        {
          tipoAberturaAtual: "cena",
          instrucaoAbertura: { tipo: null, tiposProibidos: ["cena", "resultado"] },
        },
      );
      expect(r.aprovado).toBe(false);
      expect(r.motivos.join(" ")).toContain("tipoAbertura");
    });

    it("aprova quando a instrucao era livre e o tipo declarado nao esta na lista dos proibidos", () => {
      const r = verificarLocalmente(
        { corpo: "texto limpo" },
        {
          tipoAberturaAtual: "cena",
          instrucaoAbertura: { tipo: null, tiposProibidos: ["resultado"] },
        },
      );
      expect(r.aprovado).toBe(true);
    });
  });

  // V9a, item 2: com o momento, o gancho precisa citar pelo menos um elemento concreto do que a pessoa descreveu.
  describe("palavrasDoMomento (V9a, item 2)", () => {
    const PALAVRAS = palavrasDeConteudo("no aeroporto esperando o embarque para a feira de fornecedores");

    it("cita uma palavra do momento no gancho: aprova", () => {
      const r = verificarLocalmente(
        { gancho: "aqui no aeroporto, cinco da manha, já com a mala pronta" },
        { palavrasDoMomento: PALAVRAS },
      );
      expect(r.aprovado).toBe(true);
    });

    it("nao cita nenhuma palavra do momento no gancho: reprova", () => {
      const r = verificarLocalmente(
        { gancho: "olha essa novidade que eu trouxe para você hoje" },
        { palavrasDoMomento: PALAVRAS },
      );
      expect(r.aprovado).toBe(false);
      expect(r.motivos.join(" ")).toContain("elemento concreto do momento");
    });

    it("cita a palavra so no corpo, nunca no gancho: reprova (a regra e sobre os primeiros segundos)", () => {
      const r = verificarLocalmente(
        {
          gancho: "olha essa novidade que eu trouxe para você hoje",
          corpo: "estou aqui no aeroporto esperando o embarque para a feira de fornecedores",
        },
        { palavrasDoMomento: PALAVRAS },
      );
      expect(r.aprovado).toBe(false);
      expect(r.motivos.join(" ")).toContain("elemento concreto do momento");
    });

    it("sem palavrasDoMomento (fora da origem momento), nao aplica a checagem", () => {
      const r = verificarLocalmente({ gancho: "olha essa novidade que eu trouxe para você hoje" });
      expect(r.aprovado).toBe(true);
    });
  });

  // V9c, item 3: as checagens da seção 9.1 conferíveis por código, só com formato "story".
  describe("cartoes de Story (V9c, item 3)", () => {
    const CARTAO_OK: CartaoStory = {
      oQueFalar: "hoje eu vou te mostrar como a gente resolve isso aqui no dia a dia",
      oQueMostrar: "o balcao de atendimento com o produto em cima",
      textoNaTela: "como resolver isso",
      figurinha: "nenhuma",
    };
    const ULTIMO_CARTAO_OK: CartaoStory = {
      ...CARTAO_OK,
      oQueFalar: "manda a sua pergunta aqui na caixinha que eu respondo",
    };

    function cartoes(...extra: CartaoStory[]): CartaoStory[] {
      return [{ ...CARTAO_OK, figurinha: "perguntas" }, ...extra, ULTIMO_CARTAO_OK];
    }

    it("aprova de 2 a 5 cartoes, com figurinha, texto na tela e o ultimo pedindo resposta", () => {
      const r = verificarLocalmente({}, { formato: "story", cartoes: cartoes() });
      expect(r.aprovado).toBe(true);
    });

    // E40, item 3: R-IG-STORY-03 mudou de "2 a 5" para "1 a 5" (decisao do Gustavo, coisa rapida cabe num story so).
    it("aprova com 1 cartao so, quando ele tem figurinha e fecha pedindo resposta", () => {
      const r = verificarLocalmente(
        {},
        { formato: "story", cartoes: [{ ...ULTIMO_CARTAO_OK, figurinha: "perguntas" }] },
      );
      expect(r.aprovado).toBe(true);
    });

    it("reprova com 0 cartoes", () => {
      const r = verificarLocalmente({}, { formato: "story", cartoes: [] });
      expect(r.aprovado).toBe(false);
      expect(r.motivos.join(" ")).toContain("precisa de cartões");
    });

    it("reprova com 6 cartoes", () => {
      const r = verificarLocalmente(
        {},
        { formato: "story", cartoes: cartoes(CARTAO_OK, CARTAO_OK, CARTAO_OK, CARTAO_OK) },
      );
      expect(r.aprovado).toBe(false);
      expect(r.motivos.join(" ")).toContain("R-IG-STORY-03");
    });

    it("reprova cartao com mais de 60s de fala (2,5 palavras por segundo)", () => {
      const falaLonga = Array.from({ length: 160 }, () => "palavra").join(" ");
      const r = verificarLocalmente(
        {},
        { formato: "story", cartoes: cartoes({ ...CARTAO_OK, oQueFalar: falaLonga }) },
      );
      expect(r.aprovado).toBe(false);
      expect(r.motivos.join(" ")).toContain("ate 60s de fala");
    });

    it("reprova cartao sem texto na tela", () => {
      const r = verificarLocalmente(
        {},
        { formato: "story", cartoes: cartoes({ ...CARTAO_OK, textoNaTela: "" }) },
      );
      expect(r.aprovado).toBe(false);
      expect(r.motivos.join(" ")).toContain("R-IG-STORY-05");
    });

    it("reprova quando nenhum cartao pede interacao por figurinha", () => {
      const r = verificarLocalmente(
        {},
        {
          formato: "story",
          cartoes: [
            { ...CARTAO_OK, figurinha: "nenhuma" },
            { ...ULTIMO_CARTAO_OK, figurinha: "nenhuma" },
          ],
        },
      );
      expect(r.aprovado).toBe(false);
      expect(r.motivos.join(" ")).toContain("R-IG-STORY-04");
    });

    it('reprova quando o ultimo cartao pede para "seguir"', () => {
      const r = verificarLocalmente(
        {},
        {
          formato: "story",
          cartoes: [
            { ...CARTAO_OK, figurinha: "perguntas" },
            { ...ULTIMO_CARTAO_OK, oQueFalar: "segue a gente para nao perder" },
          ],
        },
      );
      expect(r.aprovado).toBe(false);
      expect(r.motivos.join(" ")).toContain("R-IG-STORY-01");
    });

    it("reprova quando o ultimo cartao nao fecha pedindo resposta", () => {
      const r = verificarLocalmente(
        {},
        {
          formato: "story",
          cartoes: [{ ...CARTAO_OK, figurinha: "perguntas" }, { ...CARTAO_OK, oQueFalar: "e so isso por hoje" }],
        },
      );
      expect(r.aprovado).toBe(false);
      expect(r.motivos.join(" ")).toContain("R-IG-STORY-07");
    });

    // V9d, item 0: achado do golden set de Stories com chave real, depois do ajuste do prompt
    // ("qual dos dois você já usou aí em casa?" fecha pedindo resposta sem nenhum verbo da lista fixa).
    it("aprova quando o ultimo cartao fecha com uma pergunta direta, mesmo sem nenhum verbo da lista fixa", () => {
      const r = verificarLocalmente(
        {},
        {
          formato: "story",
          cartoes: [
            { ...CARTAO_OK, figurinha: "enquete" },
            { ...CARTAO_OK, oQueFalar: "qual dos dois voce ja usou ai em casa?" },
          ],
        },
      );
      expect(r.aprovado).toBe(true);
    });

    // V9d, item 0, segunda rodada do mesmo golden set com chave real: "me conta aqui qual e a
    // mancha" fecha pedindo resposta (imperativo, sem "?" e sem nenhum verbo da lista antiga).
    it("aprova quando o ultimo cartao pede resposta no imperativo, com 'conta'", () => {
      const r = verificarLocalmente(
        {},
        {
          formato: "story",
          cartoes: [
            { ...CARTAO_OK, figurinha: "perguntas" },
            { ...CARTAO_OK, oQueFalar: "se voce ja passou por isso, me conta aqui qual e a mancha que esta te incomodando" },
          ],
        },
      );
      expect(r.aprovado).toBe(true);
    });

    it("em reels (sem formato story), nao roda checagem de cartao nenhuma mesmo se cartoes vier preenchido", () => {
      const r = verificarLocalmente({}, { cartoes: [ULTIMO_CARTAO_OK] });
      expect(r.aprovado).toBe(true);
    });
  });

  describe("cartoes sem fala (M4, item 4)", () => {
    const CENA_OK: CartaoStory = {
      oQueFalar: "",
      oQueMostrar: "o balcao de atendimento com o produto em cima",
      textoNaTela: "como resolver isso",
      figurinha: "nenhuma",
    };

    function cenas(...extra: CartaoStory[]): CartaoStory[] {
      return [CENA_OK, ...extra, CENA_OK];
    }

    it("aprova de 2 a 5 cenas, sem fala, com texto na tela e legenda", () => {
      const r = verificarLocalmente({}, { estilo: "sem_fala", cartoes: cenas(), legenda: "a legenda pronta" });
      expect(r.aprovado).toBe(true);
    });

    it("reprova com 1 cena so", () => {
      const r = verificarLocalmente({}, { estilo: "sem_fala", cartoes: [CENA_OK], legenda: "a legenda" });
      expect(r.aprovado).toBe(false);
      expect(r.motivos.join(" ")).toContain("2 a 5");
    });

    it("reprova com 6 cenas", () => {
      const r = verificarLocalmente(
        {},
        { estilo: "sem_fala", cartoes: cenas(CENA_OK, CENA_OK, CENA_OK, CENA_OK), legenda: "a legenda" },
      );
      expect(r.aprovado).toBe(false);
      expect(r.motivos.join(" ")).toContain("2 a 5");
    });

    it("reprova cena com fala preenchida", () => {
      const r = verificarLocalmente(
        {},
        { estilo: "sem_fala", cartoes: cenas({ ...CENA_OK, oQueFalar: "oi gente, tudo bem" }), legenda: "a legenda" },
      );
      expect(r.aprovado).toBe(false);
      expect(r.motivos.join(" ")).toContain("tem fala preenchida");
    });

    it("reprova cena sem texto na tela", () => {
      const r = verificarLocalmente({}, { estilo: "sem_fala", cartoes: cenas({ ...CENA_OK, textoNaTela: "" }), legenda: "a legenda" });
      expect(r.aprovado).toBe(false);
      expect(r.motivos.join(" ")).toContain("sem texto na tela");
    });

    it("reprova cena sem o que mostrar", () => {
      const r = verificarLocalmente({}, { estilo: "sem_fala", cartoes: cenas({ ...CENA_OK, oQueMostrar: "" }), legenda: "a legenda" });
      expect(r.aprovado).toBe(false);
      expect(r.motivos.join(" ")).toContain("sem o que mostrar");
    });

    it("reprova texto na tela longo demais", () => {
      const textoLongo = Array.from({ length: 30 }, () => "palavra").join(" ");
      const r = verificarLocalmente(
        {},
        { estilo: "sem_fala", cartoes: cenas({ ...CENA_OK, textoNaTela: textoLongo }), legenda: "a legenda" },
      );
      expect(r.aprovado).toBe(false);
      expect(r.motivos.join(" ")).toContain("palavras de texto na tela passam de");
    });

    it("reprova sem legenda", () => {
      const r = verificarLocalmente({}, { estilo: "sem_fala", cartoes: cenas(), legenda: null });
      expect(r.aprovado).toBe(false);
      expect(r.motivos.join(" ")).toContain("legenda");
    });

    it("reprova cartoes nulo", () => {
      const r = verificarLocalmente({}, { estilo: "sem_fala", cartoes: null, legenda: "a legenda" });
      expect(r.aprovado).toBe(false);
      expect(r.motivos.join(" ")).toContain("cenas");
    });

    it("sem fala tem prioridade sobre o formato story: nao exige figurinha nem fecha pedindo resposta", () => {
      const r = verificarLocalmente(
        {},
        { estilo: "sem_fala", formato: "story", cartoes: cenas(), legenda: "a legenda" },
      );
      expect(r.aprovado).toBe(true);
    });

    it("em falado (sem estilo sem_fala), nao roda checagem de cena nenhuma mesmo com cartoes preenchido", () => {
      const r = verificarLocalmente({}, { cartoes: [{ ...CENA_OK, oQueFalar: "fala qualquer" }] });
      expect(r.aprovado).toBe(true);
    });
  });

  // V9d, item 1: o schema 2.0.0 aceita nulo nos quatro campos de reels e em cartoes, pensado para o
  // outro formato; sem esta checagem, um roteiro em branco (o formato errado devolvendo nulo) passava
  // sem ninguem reprovar.
  describe("roteiro vazio (V9d, item 1)", () => {
    it("reprova story com cartoes nulo", () => {
      const r = verificarLocalmente({}, { formato: "story", cartoes: null });
      expect(r.aprovado).toBe(false);
      expect(r.motivos.join(" ")).toContain("cartões");
    });

    it("reprova story com cartoes um array vazio", () => {
      const r = verificarLocalmente({}, { formato: "story", cartoes: [] });
      expect(r.aprovado).toBe(false);
      expect(r.motivos.join(" ")).toContain("cartões");
    });

    it("reprova reels com gancho nulo", () => {
      const r = verificarLocalmente(
        {},
        { formato: "reels", narrativa: { gancho: null, corpo: "corpo ok", chamadaFinal: "comenta ai" } },
      );
      expect(r.aprovado).toBe(false);
      expect(r.motivos.join(" ")).toContain("gancho");
    });

    it("reprova reels com corpo vazio", () => {
      const r = verificarLocalmente(
        {},
        { formato: "reels", narrativa: { gancho: "gancho ok", corpo: "", chamadaFinal: "comenta ai" } },
      );
      expect(r.aprovado).toBe(false);
      expect(r.motivos.join(" ")).toContain("corpo");
    });

    it("reprova reels com chamadaFinal nula", () => {
      const r = verificarLocalmente(
        {},
        { formato: "reels", narrativa: { gancho: "gancho ok", corpo: "corpo ok", chamadaFinal: null } },
      );
      expect(r.aprovado).toBe(false);
      expect(r.motivos.join(" ")).toContain("chamadaFinal");
    });

    it("aprova reels com os tres campos preenchidos", () => {
      const r = verificarLocalmente(
        {},
        { formato: "reels", narrativa: { gancho: "gancho ok", corpo: "corpo ok", chamadaFinal: "comenta ai" } },
      );
      expect(r.aprovado).toBe(true);
    });

    it("sem narrativa (nao informada), nao reprova por isso mesmo em reels", () => {
      const r = verificarLocalmente({}, { formato: "reels" });
      expect(r.aprovado).toBe(true);
    });
  });

  describe("porQueAssim (V9c, item 3)", () => {
    it("aprova quando toda regra citada existe na lista", () => {
      const r = verificarLocalmente(
        {},
        { porQueAssim: [{ regra: "R-IG-STORY-04", motivo: "pediu enquete para lembrar da marca" }] },
      );
      expect(r.aprovado).toBe(true);
    });

    it("reprova quando cita uma regra que nao existe na lista", () => {
      const r = verificarLocalmente(
        {},
        { porQueAssim: [{ regra: "R-IG-STORY-99", motivo: "regra inventada" }] },
      );
      expect(r.aprovado).toBe(false);
      expect(r.motivos.join(" ")).toContain("R-IG-STORY-99");
    });

    it("sem porQueAssim, nao reprova nada", () => {
      const r = verificarLocalmente({});
      expect(r.aprovado).toBe(true);
    });

    it("porQueAssim vazio (Reels nesta rodada), nao reprova nada", () => {
      const r = verificarLocalmente({}, { porQueAssim: [] });
      expect(r.aprovado).toBe(true);
    });
  });

  /**
   * H2 (achado do Gustavo em 29/09/2026, no briefing da Overtake Pro): a analise saiu sem
   * acento nenhum, apesar de o prompt pedir acentuacao. A resposta do cliente pode vir sem
   * acento; o texto que a IA escreve para o cliente ler nunca pode.
   */
  describe("acentuacao (H2, achado de 29/09/2026)", () => {
    it("reprova 'voce', 'nao', 'tambem' ou 'ja' como palavra inteira, mesmo num campo curto", () => {
      expect(verificarLocalmente({ corpo: "voce ja pensou nisso?" }).aprovado).toBe(false);
      expect(verificarLocalmente({ corpo: "isso nao e dificil" }).aprovado).toBe(false);
      expect(verificarLocalmente({ corpo: "tambem funciona para voce" }).aprovado).toBe(false);
    });

    it("aprova a mesma frase com o acento certo", () => {
      const r = verificarLocalmente({ corpo: "você já pensou nisso? Também não é difícil." });
      expect(r.aprovado).toBe(true);
    });

    it("nao reprova so por 'ja' ou 'nao' dentro de outra palavra (limite de palavra inteira)", () => {
      const r = verificarLocalmente({ corpo: "a janela da sala mostra o jardim e a nação inteira" });
      expect(r.aprovado).toBe(true);
    });

    it("mais de 200 caracteres sem nenhum acento reprova, mesmo sem as quatro palavras do gatilho", () => {
      const semAcentoNenhum =
        "isso resolve o problema de quem precisa de uma resposta rapida sem complicacao, com exemplo " +
        "real, numero concreto e um caso que aconteceu de verdade dentro do negocio para mostrar, " +
        "exatamente como um cliente contaria para outro cliente numa conversa de verdade no balcao.";
      expect(semAcentoNenhum.length).toBeGreaterThan(200);
      const r = verificarLocalmente({ corpo: semAcentoNenhum });
      expect(r.aprovado).toBe(false);
      expect(r.motivos.join(" ")).toContain("sem acentuacao");
    });

    it("ate 200 caracteres sem nenhum acento nao reprova (pode ser so uma coincidencia do texto curto)", () => {
      const curto = "isso resolve o problema de quem precisa de uma resposta rapida sem complicacao.";
      expect(curto.length).toBeLessThanOrEqual(200);
      const r = verificarLocalmente({ corpo: curto });
      expect(r.aprovado).toBe(true);
    });

    /**
     * Revisão do PR #83 (achado do Fable): a P5 e a P9 pedem a frase literal do cliente, que
     * pode vir sem acento; a IA cita entre aspas, e isso não é "a IA escreveu sem acento".
     */
    it("nao reprova palavra sem acento que esta dentro de aspas (retas, curvas ou simples)", () => {
      expect(
        verificarLocalmente({ corpo: 'Você sempre ouve do cliente: "nao sei se vai resolver".' }).aprovado,
      ).toBe(true);
      expect(
        verificarLocalmente({ corpo: "Você sempre ouve do cliente: “nao sei se vai resolver”." }).aprovado,
      ).toBe(true);
      expect(
        verificarLocalmente({ corpo: "Você sempre ouve do cliente: 'nao sei se vai resolver'." }).aprovado,
      ).toBe(true);
    });

    it("nao reprova sigla ou nome proprio em maiusculas que bate por acaso ('JA Envelopamentos')", () => {
      const r = verificarLocalmente({ corpo: "Grave na oficina da JA Envelopamentos, com o carro na frente." });
      expect(r.aprovado).toBe(true);
    });

    it("comeco de frase com so a inicial maiuscula continua reprovando (nao e sigla)", () => {
      const r = verificarLocalmente({ corpo: "Ja virou rotina pedir orcamento antes de fechar o servico." });
      expect(r.aprovado).toBe(false);
    });

    it("palavra sem acento fora de aspas continua reprovando, mesmo com uma aspa acentuada no mesmo texto", () => {
      const r = verificarLocalmente({
        corpo: 'Isso voce resolve rapido. O cliente disse: "ótimo, ficou ótimo".',
      });
      expect(r.aprovado).toBe(false);
    });

    /**
     * 22/10/2026 (prova com chave): uma segunda tentativa saiu inteira sem acento ("sofa", "eleicao", "entao"). O texto trazia também "voce"/"nao"; esse motivo, sozinho, é mecânico, então
     * `corrigirMecanicamente` acentuava as quatro palavras e o texto passava com o resto sem acento. O motivo "nenhum acento" precisa vir primeiro e não ser corrigível por código.
     */
    const TEXTO_SEM_ACENTO =
      "entao voce nao precisa de nada caro para resolver isso: pegue o sofa, passe um pano limpo e veja o que sai, " +
      "sem esfregar, sem pressa, e depois conte nos comentarios se a eleicao do seu proximo produto ficou mais facil.";

    it("texto longo sem nenhum acento, mesmo com 'voce' e 'nao', reprova por 'nenhum acento' e esse motivo não é corrigível por código", () => {
      expect(TEXTO_SEM_ACENTO.length).toBeGreaterThan(200);
      const r = verificarLocalmente({ corpo: TEXTO_SEM_ACENTO });
      expect(r.aprovado).toBe(false);
      expect(r.motivos.join(" ")).toContain("nenhum acento");
      expect(r.motivos.every(ehMotivoMecanico)).toBe(false);
    });
  });
});

describe("palavrasDeConteudo (V9a, item 2)", () => {
  it("so palavras de 4 ou mais letras, minusculas, sem acento, sem repetir", () => {
    expect(palavrasDeConteudo("Estou no Aeroporto, no aeroporto, as 5h")).toEqual(["aeroporto"]);
  });

  it("tira as palavras de parada (para, esta, aqui, muito, hoje...) mesmo com 4 letras ou mais", () => {
    expect(palavrasDeConteudo("estou aqui hoje muito ansiosa")).toEqual(["ansiosa"]);
  });

  it("string vazia devolve lista vazia", () => {
    expect(palavrasDeConteudo("")).toEqual([]);
  });
});

describe("gerarComVerificacao", () => {
  afterEach(() => {
    gerarEstruturadoMock.mockReset();
    registrarGeracaoMock.mockClear();
  });

  const parametrosBase = {
    tarefa: "roteiro" as const,
    nivel: "forte" as const,
    schema: z.object({ corpo: z.string() }),
    sistemaEstavel: "sistema estavel",
    versaoPrompt: "1.0.0",
    extrairCampos: (dados: { corpo: string }) => ({ corpo: dados.corpo }),
  };

  /**
   * M5b, achado 10 da revis\u00e3o do motor (01/10/2026): a reprova\u00e7\u00e3o aqui precisa ser algo que o
   * c\u00f3digo N\u00c3O corrige sozinho (jarg\u00e3o exige escolher uma reformula\u00e7\u00e3o; ver o describe de baixo),
   * sen\u00e3o o caminho mec\u00e2nico resolveria na primeira tentativa e este teste deixaria de exercitar
   * "refaz com o motivo anexado". Antes desta etapa, travess\u00e3o bastava para o mesmo efeito; agora
   * travess\u00e3o tem o caminho mec\u00e2nico pr\u00f3prio, sem chamar o modelo forte de novo.
   */
  it("reprova a primeira tentativa, refaz com o motivo anexado, e devolve a segunda quando aprova", async () => {
    gerarEstruturadoMock
      .mockResolvedValueOnce({
        dados: { corpo: "isso aumenta o alcance" },
        modelo: "mock",
        ...usoZero,
      })
      .mockResolvedValueOnce({ dados: { corpo: "texto limpo" }, modelo: "mock", ...usoZero })
      .mockResolvedValueOnce({
        dados: { aprovado: true, motivo: null },
        modelo: "mock",
        ...usoZero,
      });

    const resultado = await gerarComVerificacao({ ...parametrosBase, entrada: "entrada original" });

    expect(resultado).toEqual({ dados: { corpo: "texto limpo" }, geracaoId: 1, avisos: [] });
    expect(gerarEstruturadoMock).toHaveBeenCalledTimes(3);

    const segundaChamada = gerarEstruturadoMock.mock.calls[1][0] as { entrada: string };
    // V10, item 2: admin-acompanhamento.ts usa este mesmo marcador para achar "reprovada duas
    // vezes" so entre a primeira e a sua propria segunda tentativa; nunca reescrever esta
    // asserção so pelo texto solto "reprovada" sem conferir a constante exportada.
    expect(segundaChamada.entrada).toContain(MARCADOR_SEGUNDA_TENTATIVA);
    expect(segundaChamada.entrada).toContain("alcance");

    // as duas tentativas da tarefa real ficam registradas, mais a chamada de verificarTexto
    expect(registrarGeracaoMock).toHaveBeenCalledTimes(3);
  });

  /** E50 parte 2 (PR 2): `verificarExtra` reprova, o motivo de conformidade (R-CONF) vai antes dos outros na segunda tentativa, e `avisarExtra` chega no resultado da tentativa aprovada. */
  it("as R-CONF vêm primeiro no motivo da segunda tentativa, e os avisos da tentativa aprovada voltam", async () => {
    gerarEstruturadoMock
      .mockResolvedValueOnce({ dados: { corpo: "ruim" }, modelo: "mock", ...usoZero })
      .mockResolvedValueOnce({ dados: { corpo: "bom" }, modelo: "mock", ...usoZero })
      .mockResolvedValueOnce({ dados: { aprovado: true, motivo: null }, modelo: "mock", ...usoZero });

    const resultado = await gerarComVerificacao({
      ...parametrosBase,
      entrada: "entrada original",
      verificarExtra: (d) => (d.corpo === "ruim" ? ["R-COPY-01: grupo", "R-CONF-03: grátis"] : []),
      avisarExtra: (d, tentativa) => [`aviso ${d.corpo} ${tentativa}`],
    });

    expect(resultado.avisos).toEqual(["aviso bom 2"]);
    const segunda = gerarEstruturadoMock.mock.calls[1][0] as { entrada: string };
    expect(segunda.entrada.indexOf("R-CONF-03")).toBeLessThan(segunda.entrada.indexOf("R-COPY-01"));
  });

  /**
   * Achado 11 da revisão do motor (01/10/2026): sem `lembreteFinal`, `gerarComVerificacao`
   * simplesmente colava o motivo depois da entrada inteira; quando a entrada já terminava com um
   * lembrete embutido por `montarEntrada` (o caso do roteiro antes desta correção), o motivo
   * empurrava o lembrete para o meio do texto, não mais a última linha.
   */
  it("com lembreteFinal, ele continua sendo a ultima linha na primeira e na segunda tentativa", async () => {
    gerarEstruturadoMock
      .mockResolvedValueOnce({
        dados: { corpo: "isso aumenta o alcance" },
        modelo: "mock",
        ...usoZero,
      })
      .mockResolvedValueOnce({ dados: { corpo: "texto limpo" }, modelo: "mock", ...usoZero })
      .mockResolvedValueOnce({
        dados: { aprovado: true, motivo: null },
        modelo: "mock",
        ...usoZero,
      });

    await gerarComVerificacao({
      ...parametrosBase,
      entrada: "entrada original",
      lembreteFinal: "lembrete de acentuacao",
    });

    const primeiraChamada = gerarEstruturadoMock.mock.calls[0][0] as { entrada: string };
    expect(primeiraChamada.entrada.endsWith("lembrete de acentuacao")).toBe(true);

    const segundaChamada = gerarEstruturadoMock.mock.calls[1][0] as { entrada: string };
    // o motivo da reprovacao entra antes do lembrete, nunca depois (o que empurraria o lembrete
    // para o meio do texto, onde o modelo ja nao le com a mesma atencao antes de escrever).
    expect(segundaChamada.entrada.endsWith("lembrete de acentuacao")).toBe(true);
    expect(segundaChamada.entrada.indexOf("alcance")).toBeLessThan(
      segundaChamada.entrada.lastIndexOf("lembrete de acentuacao"),
    );
  });

  it("a heurística da ficha 'guardem' vale só na primeira tentativa: a segunda, mesmo sem nada para guardar, é aceita", async () => {
    gerarEstruturadoMock
      .mockResolvedValueOnce({ dados: { corpo: "uma explicação corrida sem nada para usar depois" }, modelo: "mock", ...usoZero })
      .mockResolvedValueOnce({ dados: { corpo: "outra explicação simples e direta" }, modelo: "mock", ...usoZero })
      .mockResolvedValueOnce({ dados: { aprovado: true, motivo: null }, modelo: "mock", ...usoZero });

    const resultado = await gerarComVerificacao({
      ...parametrosBase,
      entrada: "entrada original",
      formato: "reels",
      estilo: "falado",
      ficha: "guardem",
      extrairNarrativa: (d: { corpo: string }) => ({ gancho: "gancho", corpo: d.corpo, chamadaFinal: "guarda este vídeo" }),
    });

    expect(resultado.dados.corpo).toBe("outra explicação simples e direta");
    expect(gerarEstruturadoMock).toHaveBeenCalledTimes(3);
  });

  it("sem lembreteFinal, a entrada segue exatamente como veio (comportamento de sempre)", async () => {
    gerarEstruturadoMock
      .mockResolvedValueOnce({ dados: { corpo: "texto limpo" }, modelo: "mock", ...usoZero })
      .mockResolvedValueOnce({ dados: { aprovado: true, motivo: null }, modelo: "mock", ...usoZero });

    await gerarComVerificacao({ ...parametrosBase, entrada: "entrada original" });

    const primeiraChamada = gerarEstruturadoMock.mock.calls[0][0] as { entrada: string };
    expect(primeiraChamada.entrada).toBe("entrada original");
  });

  it("lanca ErroIA quando as duas tentativas reprovam na checagem local", async () => {
    gerarEstruturadoMock.mockResolvedValue({
      dados: { corpo: "isso aumenta o alcance, sempre" },
      modelo: "mock",
      ...usoZero,
    });

    await expect(
      gerarComVerificacao({ ...parametrosBase, entrada: "entrada original" }),
    ).rejects.toThrow(ErroIA);

    // nunca chega a chamar a tarefa verificarTexto, pois reprova local nas duas vezes
    expect(gerarEstruturadoMock).toHaveBeenCalledTimes(2);
    expect(registrarGeracaoMock).toHaveBeenCalledTimes(2);
  });

  /**
   * M5b, achado 10 da revis\u00e3o do motor (01/10/2026): falha s\u00f3 mec\u00e2nica (travess\u00e3o, emoji, ou o
   * conjunto fechado de palavra sem acento) \u00e9 corrigida por c\u00f3digo, sem gastar o modelo forte de
   * novo numa segunda tentativa inteira. S\u00f3 uma chamada \u00e0 tarefa real, mais a de `verificarTexto`
   * (chamada de qualquer gera\u00e7\u00e3o aprovada, mec\u00e2nica ou n\u00e3o); nunca uma segunda tentativa da
   * tarefa real.
   */
  describe("correcao mecanica (achado 10)", () => {
    it("travessao sozinho e corrigido por codigo, sem segunda tentativa da tarefa real", async () => {
      gerarEstruturadoMock
        .mockResolvedValueOnce({
          dados: { corpo: "texto bom \u2014 com travessao" },
          modelo: "mock",
          ...usoZero,
        })
        .mockResolvedValueOnce({ dados: { aprovado: true, motivo: null }, modelo: "mock", ...usoZero });

      const resultado = await gerarComVerificacao({ ...parametrosBase, entrada: "entrada original" });

      expect(resultado.dados).toEqual({ corpo: "texto bom, com travessao" });
      // uma chamada so da tarefa real (nunca a segunda tentativa), mais o verificarTexto.
      expect(gerarEstruturadoMock).toHaveBeenCalledTimes(2);
      expect(gerarEstruturadoMock.mock.calls[0][0]).toMatchObject({ tarefa: "roteiro" });
      expect(gerarEstruturadoMock.mock.calls[1][0]).toMatchObject({ tarefa: "verificarTexto" });
      // so uma linha para a tarefa real (ja com o texto corrigido), mais a do verificarTexto.
      expect(registrarGeracaoMock).toHaveBeenCalledTimes(2);
    });

    it("emoji sozinho e corrigido por codigo", async () => {
      gerarEstruturadoMock
        .mockResolvedValueOnce({
          dados: { corpo: "seu roteiro esta pronto \u{1F389}" },
          modelo: "mock",
          ...usoZero,
        })
        .mockResolvedValueOnce({ dados: { aprovado: true, motivo: null }, modelo: "mock", ...usoZero });

      const resultado = await gerarComVerificacao({ ...parametrosBase, entrada: "entrada original" });

      expect(resultado.dados).toEqual({ corpo: "seu roteiro esta pronto" });
      expect(gerarEstruturadoMock).toHaveBeenCalledTimes(2);
    });

    it("palavra sem acento do conjunto fechado e corrigida por codigo", async () => {
      gerarEstruturadoMock
        .mockResolvedValueOnce({
          dados: { corpo: "voce ja pode gravar" },
          modelo: "mock",
          ...usoZero,
        })
        .mockResolvedValueOnce({ dados: { aprovado: true, motivo: null }, modelo: "mock", ...usoZero });

      const resultado = await gerarComVerificacao({ ...parametrosBase, entrada: "entrada original" });

      expect(resultado.dados).toEqual({ corpo: "voc\u00ea j\u00e1 pode gravar" });
      expect(gerarEstruturadoMock).toHaveBeenCalledTimes(2);
    });

    /**
     * Mistura de motivo mec\u00e2nico (travess\u00e3o) com n\u00e3o mec\u00e2nico (jarg\u00e3o): o c\u00f3digo s\u00f3 aceita a
     * corre\u00e7\u00e3o quando ela zera TODOS os motivos; jarg\u00e3o sozinho n\u00e3o \u00e9 corrig\u00edvel, ent\u00e3o o
     * caminho de sempre (segunda tentativa na tarefa real) continua valendo.
     */
    it("misturado com jargao, nao usa o caminho mecanico (jargao exige reformular, nao e so travessao)", async () => {
      gerarEstruturadoMock
        .mockResolvedValueOnce({
          dados: { corpo: "isso aumenta o alcance \u2014 de verdade" },
          modelo: "mock",
          ...usoZero,
        })
        .mockResolvedValueOnce({ dados: { corpo: "texto limpo" }, modelo: "mock", ...usoZero })
        .mockResolvedValueOnce({ dados: { aprovado: true, motivo: null }, modelo: "mock", ...usoZero });

      const resultado = await gerarComVerificacao({ ...parametrosBase, entrada: "entrada original" });

      expect(resultado.dados).toEqual({ corpo: "texto limpo" });
      // as tres chamadas de sempre: a primeira tentativa, a segunda, e o verificarTexto da segunda.
      expect(gerarEstruturadoMock).toHaveBeenCalledTimes(3);
    });
  });
});

describe("E49 PR 1, a ficha 'que guardem para depois'", () => {
  const narrativa = (corpo: string) => ({ gancho: "Olha isso", corpo, chamadaFinal: "guarda esse vídeo" });
  const base = { formato: "reels" as const, estilo: "falado" as const, ficha: "guardem" as const };

  it("reprova um corpo sem passo a passo, lista nem algo para copiar", () => {
    const r = verificarLocalmente({}, { ...base, narrativa: narrativa("Eu acho que isso é muito importante para todo mundo que trabalha com isso no dia a dia.") });
    expect(r.aprovado).toBe(false);
    expect(r.motivos.join(" ")).toContain("que guardem para depois");
  });

  it("aprova passo numerado, lista com contagem, receita e passo a passo escrito", () => {
    for (const corpo of ["1. separa o material 2. aplica 3. espera", "Três erros que quase todo mundo comete", "Copia e cola esse modelo pronto", "Primeiro faz a base, depois a cobertura, por fim o acabamento", "Dois erros que você comete", "Oito jeitos de tirar a mancha", "Três cuidados que ninguém conta", "Lava, enxágua e seca, nessa ordem", "Cinco hábitos que salvam o sofá"]) {
      expect(verificarLocalmente({}, { ...base, narrativa: narrativa(corpo) }).aprovado).toBe(true);
    }
  });

  it("só vale para a ficha 'guardem': as outras e o roteiro sem ficha não mudam", () => {
    const corpo = "Uma opinião sincera sobre o assunto, sem lista nenhuma.";
    expect(verificarLocalmente({}, { ...base, ficha: "comentem", narrativa: narrativa(corpo) }).aprovado).toBe(true);
    expect(verificarLocalmente({}, { formato: "reels", estilo: "falado", narrativa: narrativa(corpo) }).aprovado).toBe(true);
  });

  it("não se deixa enganar por número de preço, narrativa corrida nem 'lista de espera'", () => {
    expect(temAlgoParaGuardar("O orçamento ficou em R$ 2.500 e depois eu expliquei tudo")).toBe(false);
    expect(temAlgoParaGuardar("Primeiro eu acordei cedo e fui trabalhar")).toBe(false);
    expect(temAlgoParaGuardar("A lista de espera estava grande hoje")).toBe(false);
    expect(temAlgoParaGuardar("Eu gosto da receita da minha avó")).toBe(false);
    expect(temAlgoParaGuardar("Um checklist de ideias soltas")).toBe(false);
  });

  it("aceita etapa, dica e primeiro passo escritos de outro jeito", () => {
    expect(temAlgoParaGuardar("Etapa 1: separe o material")).toBe(true);
    expect(temAlgoParaGuardar("O primeiro passo é lavar bem")).toBe(true);
    expect(temAlgoParaGuardar("Dica 1 é não esfregar")).toBe(true);
  });

  it("a lista numerada aparece de vários jeitos (o caso 15 do golden set, 'cinco coisas'): em linhas, em negrito, entre parênteses, fora de sequência, em tópicos e contada em voz alta", () => {
    const corpos = [
      "Cinco coisas que você limpa errado:\n1. A esponja de cozinha\n2. O pano de chão\n3. O ralo\n4. O controle\n5. O celular",
      "**1.** A esponja de cozinha. **2.** O pano de chão. **3.** O ralo.",
      "(1) esponja (2) pano (3) ralo",
      "Número 1: a esponja. Número 2: o pano.",
      "As coisas são estas. 3) o ralo, 4) o controle, 5) o celular",
      "- a esponja\n- o pano\n- o ralo",
      "Um: a esponja. Dois: o pano de chão. Três: o ralo.",
      "1º a esponja, 2º o pano, 3º o ralo",
      "Erro 1 é a esponja. O segundo é o pano.",
    ];
    for (const corpo of corpos) expect(temAlgoParaGuardar(corpo), corpo).toBe(true);
  });

  it("dinheiro, decimal, intervalo e uma conta solta continuam não sendo lista", () => {
    for (const corpo of ["O orçamento ficou em R$ 2.500 e R$ 3.200 no total", "A fila tinha de 5 a 10 pessoas e demorou 1,5 hora", "Fechei em 12 meses e 3 parcelas sem juros", "Foram 2 dias, 1 sofá e muita pressa"]) {
      expect(temAlgoParaGuardar(corpo), corpo).toBe(false);
    }
  });

  it("temAlgoParaGuardar lê o texto sem acento", () => {
    expect(temAlgoParaGuardar("Cinco dicas rápidas")).toBe(true);
    expect(temAlgoParaGuardar("Eu gosto muito disso")).toBe(false);
  });
});

describe("verificarExtra (E52 PR 3, a conferência que só a tarefa conhece)", () => {
  afterEach(() => {
    gerarEstruturadoMock.mockReset();
    registrarGeracaoMock.mockClear();
  });

  const base = {
    tarefa: "roteiro" as const,
    nivel: "forte" as const,
    schema: z.object({ corpo: z.string(), capitulos: z.number() }),
    sistemaEstavel: "sistema estavel",
    versaoPrompt: "1.0.0",
    extrairCampos: (dados: { corpo: string; capitulos: number }) => ({ corpo: dados.corpo }),
    entrada: "entrada original",
    verificarExtra: (dados: { corpo: string; capitulos: number }) => (dados.capitulos < 3 ? [`capitulos: ${dados.capitulos}, o YouTube pede pelo menos 3 (R-YT-VIDEO-07)`] : []),
  };

  const aprovado = { dados: { aprovado: true, motivo: null }, modelo: "mock", ...usoZero };

  it("reprova a primeira tentativa pelo motivo da tarefa, manda o motivo para a segunda e aceita a segunda", async () => {
    gerarEstruturadoMock
      .mockResolvedValueOnce({ dados: { corpo: "texto limpo", capitulos: 2 }, modelo: "mock", ...usoZero })
      .mockResolvedValueOnce({ dados: { corpo: "texto limpo de novo", capitulos: 4 }, modelo: "mock", ...usoZero })
      .mockResolvedValueOnce(aprovado);

    const resultado = await gerarComVerificacao(base);

    expect(resultado.dados).toEqual({ corpo: "texto limpo de novo", capitulos: 4 });
    const segunda = gerarEstruturadoMock.mock.calls[1][0] as { entrada: string };
    expect(segunda.entrada).toContain(MARCADOR_SEGUNDA_TENTATIVA);
    expect(segunda.entrada).toContain("R-YT-VIDEO-07");
    // a conferência de texto (a IA) só roda na que passou: a primeira nem chegou nela
    expect(gerarEstruturadoMock).toHaveBeenCalledTimes(3);
    expect((gerarEstruturadoMock.mock.calls[0][0] as { tarefa: string }).tarefa).toBe("roteiro");
    expect((gerarEstruturadoMock.mock.calls[2][0] as { tarefa: string }).tarefa).toBe("verificarTexto");
  });

  it("reprovar nas duas tentativas é ErroIA, com as duas registradas e a conferência de texto nunca chamada", async () => {
    gerarEstruturadoMock.mockResolvedValue({ dados: { corpo: "texto limpo", capitulos: 1 }, modelo: "mock", ...usoZero });

    await expect(gerarComVerificacao(base)).rejects.toThrow(ErroIA);

    expect(gerarEstruturadoMock).toHaveBeenCalledTimes(2);
    expect(registrarGeracaoMock).toHaveBeenCalledTimes(2);
  });

  it("junta o motivo da tarefa com os motivos de sempre", async () => {
    gerarEstruturadoMock.mockResolvedValue({ dados: { corpo: "isso aumenta o alcance", capitulos: 1 }, modelo: "mock", ...usoZero });

    await expect(gerarComVerificacao(base)).rejects.toThrow(ErroIA);

    // a segunda tentativa recebe os dois: o jargão da conferência de sempre e o número de capítulos da tarefa
    const segunda = gerarEstruturadoMock.mock.calls[1][0] as { entrada: string };
    expect(segunda.entrada).toContain("alcance");
    expect(segunda.entrada).toContain("R-YT-VIDEO-07");
  });

  it("a correção mecânica não esconde o motivo da tarefa: travessão mais capítulos faltando continua reprovado", async () => {
    gerarEstruturadoMock
      .mockResolvedValueOnce({ dados: { corpo: "texto \u2014 com travessao", capitulos: 2 }, modelo: "mock", ...usoZero })
      .mockResolvedValueOnce({ dados: { corpo: "texto limpo", capitulos: 5 }, modelo: "mock", ...usoZero })
      .mockResolvedValueOnce(aprovado);

    const resultado = await gerarComVerificacao(base);

    // sem a conferência da tarefa depois da correção, a primeira tentativa (travessão corrigido por código, mas com 2 capítulos) passaria
    expect(resultado.dados).toEqual({ corpo: "texto limpo", capitulos: 5 });
    expect(gerarEstruturadoMock).toHaveBeenCalledTimes(3);
  });

  it("a correção mecânica só vale se a conferência da tarefa continua satisfeita com o texto corrigido", async () => {
    // uma conferência que depende do próprio texto: a tarefa exige o marcador (o travessão, aqui) que a correção tira
    const exigeOTravessao = { ...base, verificarExtra: (dados: { corpo: string; capitulos: number }) => (dados.corpo.includes("\u2014") ? [] : ["corpo: precisa do marcador"]) };
    gerarEstruturadoMock
      .mockResolvedValueOnce({ dados: { corpo: "texto \u2014 com marcador", capitulos: 4 }, modelo: "mock", ...usoZero })
      .mockResolvedValueOnce({ dados: { corpo: "texto \u2014 de novo, com marcador", capitulos: 4 }, modelo: "mock", ...usoZero });

    // sem a conferência da tarefa na correção, a primeira tentativa (travessão tirado por código) passaria; com ela, reprova e a segunda também (o marcador é o travessão)
    await expect(gerarComVerificacao(exigeOTravessao)).rejects.toThrow(ErroIA);
    expect(gerarEstruturadoMock).toHaveBeenCalledTimes(2);
  });

  it("só o travessão, com a tarefa satisfeita: a correção mecânica segue valendo, sem segunda tentativa", async () => {
    gerarEstruturadoMock
      .mockResolvedValueOnce({ dados: { corpo: "texto \u2014 com travessao", capitulos: 4 }, modelo: "mock", ...usoZero })
      .mockResolvedValueOnce(aprovado);

    const resultado = await gerarComVerificacao(base);

    expect(resultado.dados.capitulos).toBe(4);
    expect(resultado.dados.corpo).not.toContain("\u2014");
    expect(gerarEstruturadoMock).toHaveBeenCalledTimes(2);
  });

  it("sem verificarExtra nada muda (a entrada e as chamadas são as de sempre)", async () => {
    gerarEstruturadoMock
      .mockResolvedValueOnce({ dados: { corpo: "texto limpo", capitulos: 1 }, modelo: "mock", ...usoZero })
      .mockResolvedValueOnce(aprovado);

    const resultado = await gerarComVerificacao({ ...base, verificarExtra: undefined });

    expect(resultado.dados.capitulos).toBe(1);
    expect(gerarEstruturadoMock).toHaveBeenCalledTimes(2);
  });
});

describe("22/10/2026: a segunda tentativa não escapa sem acento, e o colchete não chega ao verificador de fatos", () => {
  afterEach(() => {
    gerarEstruturadoMock.mockReset();
    registrarGeracaoMock.mockClear();
  });

  const parametrosBase = {
    tarefa: "roteiro" as const,
    nivel: "forte" as const,
    schema: z.object({ corpo: z.string() }),
    sistemaEstavel: "sistema estavel",
    versaoPrompt: "1.0.0",
    extrairCampos: (dados: { corpo: string }) => ({ corpo: dados.corpo }),
  };
  const SEM_ACENTO =
    "entao voce nao precisa de nada caro para resolver isso: pegue o sofa, passe um pano limpo e veja o que sai, " +
    "sem esfregar, sem pressa, e depois conte nos comentarios se a eleicao do seu proximo produto ficou mais facil.";
  const COM_ACENTO = "Então você não precisa de nada caro: pegue o sofá, passe um pano limpo e veja o que sai, sem esfregar e sem pressa.";
  const LEMBRETE = "lembrete de acentuacao";

  it("o roteiro todo sem acento (com 'voce' e 'nao') não é consertado por código: refaz com o motivo, e a segunda tentativa termina com o lembrete de acentuação", async () => {
    gerarEstruturadoMock
      .mockResolvedValueOnce({ dados: { corpo: SEM_ACENTO }, modelo: "mock", ...usoZero })
      .mockResolvedValueOnce({ dados: { corpo: COM_ACENTO }, modelo: "mock", ...usoZero })
      .mockResolvedValueOnce({ dados: { aprovado: true, motivo: null }, modelo: "mock", ...usoZero });

    const resultado = await gerarComVerificacao({ ...parametrosBase, entrada: "entrada original", lembreteFinal: LEMBRETE });

    expect(resultado.dados.corpo).toBe(COM_ACENTO);
    expect(gerarEstruturadoMock).toHaveBeenCalledTimes(3);
    const primeira = gerarEstruturadoMock.mock.calls[0][0] as { entrada: string };
    const segunda = gerarEstruturadoMock.mock.calls[1][0] as { entrada: string };
    expect(primeira.entrada.endsWith(LEMBRETE)).toBe(true);
    expect(segunda.entrada.endsWith(LEMBRETE)).toBe(true);
    expect(segunda.entrada).toContain(MARCADOR_SEGUNDA_TENTATIVA);
    expect(segunda.entrada).toContain("nenhum acento");
  });

  it("se a segunda tentativa também sai sem acento, o resultado é o ErroIA (nunca um texto sem acento na tela)", async () => {
    gerarEstruturadoMock.mockResolvedValue({ dados: { corpo: SEM_ACENTO }, modelo: "mock", ...usoZero });

    await expect(gerarComVerificacao({ ...parametrosBase, entrada: "entrada original", lembreteFinal: LEMBRETE })).rejects.toThrow(ErroIA);
    expect(gerarEstruturadoMock).toHaveBeenCalledTimes(2);
  });

  describe("colchetes na conferência de fatos", () => {
    const COM_COLCHETE = "Você já passou por isso. Então [conte aqui como você faz para a mancha não voltar] e grave.";

    function entradaDoVerificador(): string {
      const chamada = gerarEstruturadoMock.mock.calls.map((c) => c[0] as { tarefa: string; entrada: string }).find((c) => c.tarefa === "verificarTexto");
      expect(chamada).toBeDefined();
      return chamada!.entrada;
    }

    it("com as fontes dos fatos, o verificador lê o marcador neutro no lugar do colchete, e o registro guarda o texto original", async () => {
      gerarEstruturadoMock
        .mockResolvedValueOnce({ dados: { corpo: COM_COLCHETE }, modelo: "mock", ...usoZero })
        .mockResolvedValueOnce({ dados: { aprovado: true, motivo: null }, modelo: "mock", ...usoZero });

      await gerarComVerificacao({ ...parametrosBase, entrada: "entrada original", fontesDosFatos: "Perfil: lavagem de sofá" });

      const entrada = entradaDoVerificador();
      expect(entrada).toContain("Então [espaço para a pessoa completar] e grave.");
      expect(entrada).not.toContain("conte aqui como você faz");
      const registroDoVerificador = registrarGeracaoMock.mock.calls.map((c) => c[0] as { tarefa: string; entradas: { texto: string } }).find((c) => c.tarefa === "verificarTexto");
      expect(registroDoVerificador?.entradas.texto).toContain("conte aqui como você faz");
    });

    it("um fato inventado FORA dos colchetes continua à vista do verificador", async () => {
      gerarEstruturadoMock
        .mockResolvedValueOnce({ dados: { corpo: "O Uli está aqui do meu lado. Então [conte aqui como você faz] e grave." }, modelo: "mock", ...usoZero })
        .mockResolvedValueOnce({ dados: { aprovado: true, motivo: null }, modelo: "mock", ...usoZero });

      await gerarComVerificacao({ ...parametrosBase, entrada: "entrada original", fontesDosFatos: "Perfil: lavagem de sofá" });

      expect(entradaDoVerificador()).toContain("O Uli está aqui do meu lado.");
    });

    it("1.11.0: reprovado por fato, mas a frase citada está nas fontes e o fato a reconta: aprova (paráfrase)", async () => {
      const FONTES = "Caso: uma paciente perguntou se o aparelho transparente machuca a boca e se podia tirar para comer.";
      const texto = { corpo: "Uma paciente quis saber se o aparelho transparente machucava a boca e se dava para tirar na hora de comer." };
      gerarEstruturadoMock
        .mockResolvedValueOnce({ dados: texto, modelo: "mock", ...usoZero })
        .mockResolvedValueOnce({
          dados: { aprovado: false, soPorFato: true, motivo: "fato sem apoio", fatoEspecifico: "uma paciente quis saber se o aparelho transparente machucava a boca e se dava para tirar na hora de comer", fonteMaisProxima: "uma paciente perguntou se o aparelho transparente machuca a boca e se podia tirar para comer" },
          modelo: "mock",
          ...usoZero,
        });
      const ok = await gerarComVerificacao({ ...parametrosBase, entrada: "entrada original", fontesDosFatos: FONTES, fontesDaMarca: FONTES });
      expect(ok.dados).toEqual(texto);
      expect(gerarEstruturadoMock).toHaveBeenCalledTimes(2);
    });

    it("T12b: o nome da marca que o chamador passa (`nomesDaMarca`) é o que deixa o caso 8 aprovar; sem ele, ou com o nome de um concorrente, reprova", async () => {
      const FONTES = "Perfil do cliente:\nMarca própria de produtos de limpeza (Dr.Wash).\nO que vende: o kit multiuso\nPreço: R$ 65";
      const texto = { corpo: "Um produto que serve para mais de uma superfície, como o kit multiuso da Dr.Wash, ocupa uma vaga só na prateleira." };
      // Um objeto novo a cada uso: o verificador troca o `dados` do resultado quando desfaz a reprovação.
      const reprovado = () => ({ dados: { aprovado: false, soPorFato: true, motivo: "fato sem apoio", fatoEspecifico: "kit multiuso da Dr.Wash como produto específico da marca", fonteMaisProxima: "O que vende: o kit multiuso" }, modelo: "mock", ...usoZero });
      gerarEstruturadoMock.mockResolvedValueOnce({ dados: texto, modelo: "mock", ...usoZero }).mockResolvedValueOnce(reprovado());
      const ok = await gerarComVerificacao({ ...parametrosBase, entrada: "entrada original", fontesDosFatos: FONTES, fontesDaMarca: FONTES, nomesDaMarca: ["Dr.Wash", "o kit multiuso"] });
      expect(ok.dados).toEqual(texto);
      expect(gerarEstruturadoMock).toHaveBeenCalledTimes(2);

      gerarEstruturadoMock.mockReset();
      gerarEstruturadoMock.mockResolvedValueOnce({ dados: texto, modelo: "mock", ...usoZero }).mockResolvedValueOnce(reprovado()).mockResolvedValueOnce({ dados: texto, modelo: "mock", ...usoZero }).mockResolvedValueOnce(reprovado());
      await expect(gerarComVerificacao({ ...parametrosBase, entrada: "entrada original", fontesDosFatos: FONTES, fontesDaMarca: FONTES, nomesDaMarca: ["Alfa Limpeza"] })).rejects.toThrow();
      expect(gerarEstruturadoMock).toHaveBeenCalledTimes(4);
    });

    it("1.13.0: com vários idiomas, a paráfrase não desfaz a reprovação (as travas do prazo e da promessa são do português)", async () => {
      const FONTES = "Caso: my client flew from Texas to get her veneers done.";
      const texto = { corpo: "My client flew from Texas to get her veneers done in two days." };
      const reprovado = {
        dados: { aprovado: false, soPorFato: true, motivo: "prazo sem apoio", fatoEspecifico: "my client flew from Texas to get her veneers done in two days", fonteMaisProxima: "my client flew from Texas to get her veneers done" },
        modelo: "mock",
        ...usoZero,
      };
      // Sem a opção, a função de paráfrase não vê o "two days" e aprova, mesmo com soPorFato e a frase nas fontes da marca: é o que a 1.13.0 impede com vários idiomas.
      expect(fatoApoiadoPelasFontes(reprovado.dados.fatoEspecifico, reprovado.dados.fonteMaisProxima, FONTES)).toBe(true);
      gerarEstruturadoMock
        .mockResolvedValueOnce({ dados: texto, modelo: "mock", ...usoZero })
        .mockResolvedValueOnce(reprovado)
        .mockResolvedValueOnce({ dados: texto, modelo: "mock", ...usoZero })
        .mockResolvedValueOnce(reprovado);
      await expect(gerarComVerificacao({ ...parametrosBase, entrada: "entrada original", fontesDosFatos: FONTES, fontesDaMarca: FONTES, variosIdiomas: true })).rejects.toThrow();
      expect(gerarEstruturadoMock).toHaveBeenCalledTimes(4);
    });

    it("1.12.0: a paráfrase de um fato da FICHA, com as fontes montadas pelos montadores, continua aprovando", async () => {
      const dados = { perfilCompilado: "Clínica de ortodontia.", camadaExclusiva: "Caso: uma paciente perguntou se o aparelho transparente machuca a boca e se podia tirar para comer." };
      const texto = { corpo: "Uma paciente quis saber se o aparelho transparente machucava a boca e se dava para tirar na hora de comer." };
      gerarEstruturadoMock
        .mockResolvedValueOnce({ dados: texto, modelo: "mock", ...usoZero })
        .mockResolvedValueOnce({
          dados: { aprovado: false, soPorFato: true, motivo: "fato sem apoio", fatoEspecifico: "uma paciente quis saber se o aparelho transparente machucava a boca e se dava para tirar na hora de comer", fonteMaisProxima: "uma paciente perguntou se o aparelho transparente machuca a boca e se podia tirar para comer" },
          modelo: "mock",
          ...usoZero,
        });
      const ok = await gerarComVerificacao({ ...parametrosBase, entrada: "entrada original", fontesDosFatos: montarFontesDosFatos(dados), fontesDaMarca: montarFontesDaMarca(dados) });
      expect(ok.dados).toEqual(texto);
    });

    it("1.12.0: o gancho de OUTRO dentista, que está só na evidência, copiado pelo roteiro, reprova (não é fato da marca)", async () => {
      const dados = {
        perfilCompilado: "Clínica odontológica de bairro.",
        camadaExclusiva: "",
        tema: "medo de anestesia",
        evidencias: [{ assunto: "medo de dentista", gancho: "Minha paciente chegou chorando com medo da anestesia", estrutura: "história em primeira pessoa", fechamento: "", chamadaFinal: "" }],
      };
      const copia = { corpo: "Uma paciente minha chegou chorando com medo da anestesia." };
      const reprovado = {
        dados: { aprovado: false, soPorFato: true, motivo: "fato sem apoio", fatoEspecifico: "uma paciente minha chegou chorando com medo da anestesia", fonteMaisProxima: "Minha paciente chegou chorando com medo da anestesia" },
        modelo: "mock",
        ...usoZero,
      };
      gerarEstruturadoMock.mockResolvedValueOnce({ dados: copia, modelo: "mock", ...usoZero }).mockResolvedValueOnce(reprovado).mockResolvedValueOnce({ dados: copia, modelo: "mock", ...usoZero }).mockResolvedValueOnce(reprovado);
      await expect(
        gerarComVerificacao({ ...parametrosBase, entrada: "entrada original", fontesDosFatos: montarFontesDosFatos(dados), fontesDaMarca: montarFontesDaMarca(dados) }),
      ).rejects.toThrow();
    });

    describe("1.12.0: o desfazer exige `soPorFato`", () => {
      const FONTES_DA_MARCA = "Caso: uma paciente perguntou se o aparelho transparente machuca a boca e se podia tirar para comer.";
      const texto = { corpo: "Uma paciente quis saber se o aparelho transparente machucava a boca e se dava para tirar na hora de comer." };
      const apoiado = {
        motivo: "o texto ataca o concorrente",
        fatoEspecifico: "uma paciente quis saber se o aparelho transparente machucava a boca e se dava para tirar na hora de comer",
        fonteMaisProxima: "uma paciente perguntou se o aparelho transparente machuca a boca e se podia tirar para comer",
      };
      const rodar = (saida: Record<string, unknown>, vezes = 1) => {
        for (let i = 0; i < vezes; i += 1) {
          gerarEstruturadoMock.mockResolvedValueOnce({ dados: texto, modelo: "mock", ...usoZero }).mockResolvedValueOnce({ dados: saida, modelo: "mock", ...usoZero });
        }
        registrarGeracaoMock.mockClear();
        return gerarComVerificacao({ ...parametrosBase, entrada: "entrada original", fontesDosFatos: FONTES_DA_MARCA, fontesDaMarca: FONTES_DA_MARCA });
      };

      it("reprovado por proibição ou ataque (`soPorFato: false`), mesmo com o fato apoiado nas fontes da marca: continua reprovado", async () => {
        await expect(rodar({ aprovado: false, soPorFato: false, ...apoiado }, 2)).rejects.toThrow();
      });

      it("sem o campo `soPorFato` na saída do verificador: continua reprovado", async () => {
        await expect(rodar({ aprovado: false, ...apoiado }, 2)).rejects.toThrow();
      });

      it("reprovado só por fato (`soPorFato: true`) e apoiado nas fontes da marca: aprova, e o registro e o log trazem o desfazer", async () => {
        const info = vi.spyOn(logger, "info").mockImplementation(() => undefined);
        const ok = await rodar({ aprovado: false, soPorFato: true, ...apoiado });
        expect(ok.dados).toEqual(texto);
        const registro = registrarGeracaoMock.mock.calls.map((c) => c[0] as { tarefa: string; saida: Record<string, unknown> }).find((c) => c.tarefa === "verificarTexto");
        expect(registro?.saida.aprovado).toBe(true);
        expect(registro?.saida.desfeitoPorParafrase).toEqual({ fato: apoiado.fatoEspecifico, frase: apoiado.fonteMaisProxima });
        expect(info).toHaveBeenCalledWith(expect.objectContaining({ tarefa: parametrosBase.tarefa, fato: apoiado.fatoEspecifico, frase: apoiado.fonteMaisProxima }), expect.stringContaining("desfeita"));
        info.mockRestore();
      });
    });

    it("1.12.0: sem `fontesDaMarca`, nada é desfeito, nem com a frase presente nas fontesDosFatos (o padrão é o seguro)", async () => {
      const FONTES = "Caso: uma paciente perguntou se o aparelho transparente machuca a boca e se podia tirar para comer.";
      const texto = { corpo: "Uma paciente quis saber se o aparelho transparente machucava a boca e se dava para tirar na hora de comer." };
      const reprovado = {
        dados: { aprovado: false, soPorFato: true, motivo: "fato sem apoio", fatoEspecifico: "uma paciente quis saber se o aparelho transparente machucava a boca e se dava para tirar na hora de comer", fonteMaisProxima: "uma paciente perguntou se o aparelho transparente machuca a boca e se podia tirar para comer" },
        modelo: "mock",
        ...usoZero,
      };
      gerarEstruturadoMock.mockResolvedValueOnce({ dados: texto, modelo: "mock", ...usoZero }).mockResolvedValueOnce(reprovado).mockResolvedValueOnce({ dados: texto, modelo: "mock", ...usoZero }).mockResolvedValueOnce(reprovado);
      await expect(gerarComVerificacao({ ...parametrosBase, entrada: "entrada original", fontesDosFatos: FONTES })).rejects.toThrow();
    });

    it("1.11.0: fato novo, com 'nenhuma' como fonte mais próxima, reprova como antes", async () => {
      const novo = { corpo: "O Uli está aqui do meu lado com a mochila." };
      const reprovado = { dados: { aprovado: false, motivo: "fato sem apoio", fatoEspecifico: "o Uli está do meu lado", fonteMaisProxima: "nenhuma" }, modelo: "mock", ...usoZero };
      gerarEstruturadoMock
        .mockResolvedValueOnce({ dados: novo, modelo: "mock", ...usoZero })
        .mockResolvedValueOnce(reprovado)
        .mockResolvedValueOnce({ dados: novo, modelo: "mock", ...usoZero })
        .mockResolvedValueOnce(reprovado);
      await expect(gerarComVerificacao({ ...parametrosBase, entrada: "entrada original", fontesDosFatos: "Perfil: lavagem de sofá" })).rejects.toThrow();
    });

    it("sem as fontes dos fatos, o texto vai ao verificador como veio", async () => {
      gerarEstruturadoMock
        .mockResolvedValueOnce({ dados: { corpo: COM_COLCHETE }, modelo: "mock", ...usoZero })
        .mockResolvedValueOnce({ dados: { aprovado: true, motivo: null }, modelo: "mock", ...usoZero });

      await gerarComVerificacao({ ...parametrosBase, entrada: "entrada original" });

      expect(entradaDoVerificador()).toContain("conte aqui como você faz");
    });
  });
});

/** E76 PR 3: a marca de mais de um país que escreve também em inglês ou espanhol. Um parágrafo em inglês não tem acento e não é erro. */
describe("verificarLocalmente, a estratégia de idioma (aceitaTextoSemAcento)", () => {
  const emIngles =
    "Most people clean the sofa with too much water and the stain comes back two days later. Use a dry cloth first, press without rubbing, " +
    "and only then use the product. Save this video and send it to the friend who always spills coffee on the couch.";

  it("sem a opção, o parágrafo longo em inglês reprova por falta de acento, como sempre", () => {
    expect(emIngles.length).toBeGreaterThan(200);
    const r = verificarLocalmente({ corpo: emIngles });
    expect(r.aprovado).toBe(false);
    expect(r.motivos.some((m) => m.includes("sem nenhum acento"))).toBe(true);
  });

  it("com a opção, o mesmo parágrafo passa", () => {
    expect(verificarLocalmente({ corpo: emIngles }, { aceitaTextoSemAcento: true }).aprovado).toBe(true);
  });

  it("com a opção, o português sem acento nas quatro palavras continua reprovando", () => {
    const r = verificarLocalmente({ corpo: `${emIngles} E voce nao precisa esfregar.` }, { aceitaTextoSemAcento: true });
    expect(r.aprovado).toBe(false);
    expect(r.motivos.some((m) => m.includes("voce"))).toBe(true);
  });
});
