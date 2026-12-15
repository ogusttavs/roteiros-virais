import { describe, expect, it } from "vitest";

import type { PerfilCompilado } from "@/db/schema";
import { formatarPerfilCompilado, perfilDaMarca } from "@/servicos/briefing";
import { formatarCamadaExclusiva } from "@/servicos/roteiro";

import { montarFontesDaMarca } from "./fontes-da-marca";
import { montarFontesDosFatos } from "./prompts/roteiro";
import { fatoApoiadoPelasFontes } from "./prompts/verificarTexto";

const MOMENTO = { onde: "na recepção", oQueEstaAcontecendo: "chegou uma paciente com medo", oQueDaParaMostrar: "a sala" };
const GANCHO_DE_OUTRO = "Minha paciente chegou chorando com medo da anestesia";
const FATO = "uma paciente minha chegou chorando com medo da anestesia";

const PERFIL = {
  fatos: { oQueVende: "limpeza de dentes", preco: "R$ 180", clienteIdeal: "mora no bairro", medos: [], frasesDaFala: [], proibicoes: [], cenasFilmaveis: [], concorrentes: [], perfisAdmirados: [] },
  resumo: "clínica odontológica de bairro",
  referencias: [`medo de dentista: ${GANCHO_DE_OUTRO}`],
  contextoConfirmado: [{ categoria: "servicos", texto: "Lido do site: atendemos criança com choro" }],
} as unknown as PerfilCompilado;

const CLIENTE = { alcance: "local", regiao: "Campinas", pais: null, paises: null, camadaExclusiva: { concorrentes: ["@outro.dentista"], perfisAdmirados: [], termos: [] } } as unknown as Parameters<typeof formatarCamadaExclusiva>[0];
const LEITURA = [{ handle: "@outro.dentista", leitura: `Esse perfil conta ${GANCHO_DE_OUTRO.toLowerCase()} e depois mostra o consultório` }];

describe("montarFontesDaMarca", () => {
  it("deriva: com perfil e camada limpos, os rótulos, o tema, o momento, o objetivo e o pedido aparecem literalmente e na ordem em montarFontesDosFatos", () => {
    const limpo = { ...PERFIL, referencias: [], contextoConfirmado: undefined } as PerfilCompilado;
    const casos = [
      { tema: "medo de anestesia", objetivoDoVideo: "mostrar o cuidado", observacao: "fale do preço" },
      { momento: MOMENTO, tema: "ignorado" },
      {},
    ];
    for (const extra of casos) {
      const dados = { perfilCompilado: formatarPerfilCompilado(limpo), camadaExclusiva: formatarCamadaExclusiva(CLIENTE, []), ...extra };
      const marca = montarFontesDaMarca({ ...dados, perfilCompilado: perfilDaMarca(limpo) });
      const completa = montarFontesDosFatos({
        ...dados,
        noticia: { titulo: "Notícia de terceiros", resumo: null, angulo: null },
        evidencias: [{ assunto: "a", gancho: GANCHO_DE_OUTRO, estrutura: "b", fechamento: "", chamadaFinal: "" }],
      });
      for (const parte of marca.split("\n\n")) expect(completa).toContain(parte);
      expect(completa.startsWith(marca)).toBe(true);
    }
  });

  it("não traz a evidência, a notícia, a pesquisa, os comentários nem a marca citada, e traz o perfil", () => {
    const marca = montarFontesDaMarca({ perfilCompilado: perfilDaMarca(PERFIL), camadaExclusiva: "", tema: "tema da pessoa" });
    expect(marca).toContain("clínica odontológica de bairro");
    expect(marca).not.toMatch(/Evidência|Notícia|Dados da pesquisa|comentários|Marca citada/);
  });

  it("porta 1: a referência favoritada (gancho de outra conta, no perfil compilado) fica fora; com o perfil inteiro o fato do outro passaria", () => {
    const camada = formatarCamadaExclusiva(CLIENTE, []);
    const comReferencia = montarFontesDaMarca({ perfilCompilado: formatarPerfilCompilado(PERFIL), camadaExclusiva: camada });
    expect(fatoApoiadoPelasFontes(FATO, GANCHO_DE_OUTRO, comReferencia)).toBe(true);
    const daMarca = montarFontesDaMarca({ perfilCompilado: perfilDaMarca(PERFIL), camadaExclusiva: camada });
    expect(daMarca).not.toContain(GANCHO_DE_OUTRO);
    expect(daMarca).not.toContain("Lido do site");
    expect(fatoApoiadoPelasFontes(FATO, GANCHO_DE_OUTRO, daMarca)).toBe(false);
  });

  it("porta 2: a leitura do perfil de um concorrente (escrita pela IA) fica fora; com ela o fato do outro passaria", () => {
    const comLeitura = montarFontesDaMarca({ perfilCompilado: perfilDaMarca(PERFIL), camadaExclusiva: formatarCamadaExclusiva(CLIENTE, LEITURA) });
    expect(fatoApoiadoPelasFontes(FATO, GANCHO_DE_OUTRO.toLowerCase(), comLeitura)).toBe(true);
    const daMarca = montarFontesDaMarca({ perfilCompilado: perfilDaMarca(PERFIL), camadaExclusiva: formatarCamadaExclusiva(CLIENTE, []) });
    expect(daMarca).not.toContain("Esse perfil conta");
    expect(daMarca).toContain("Concorrente citado pelo cliente: @outro.dentista");
    expect(fatoApoiadoPelasFontes(FATO, GANCHO_DE_OUTRO.toLowerCase(), daMarca)).toBe(false);
  });
});

/**
 * T12 (prova com a IA real de 15/12/2026, casos 5 e 8 do PR #345): o verificador citou como "fonte mais próxima" a linha do perfil que traz o produto, e o fato veio em linguagem de descrição
 * ("kit multiuso da Dr.Wash como produto específico da marca"), que a conferência de raízes reprovava. As strings abaixo são as do log da prova.
 */
describe("o produto nomeado nas fontes DA MARCA, citado como produto da marca", () => {
  const DR_WASH = {
    fatos: { oQueVende: "o kit multiuso", preco: "R$ 65", clienteIdeal: "mora em apartamento pequeno", medos: ["comprar em quantidade e o produto perder a validade"], frasesDaFala: [], proibicoes: [], cenasFilmaveis: [], concorrentes: [], perfisAdmirados: [] },
    resumo: "Marca própria de produtos de limpeza (Dr.Wash).",
    referencias: [],
  } as unknown as PerfilCompilado;
  const MOFO = {
    fatos: { oQueVende: "o removedor de mofo", preco: "R$ 45", clienteIdeal: "mora em apartamento com pouca ventilação no banheiro", medos: [], frasesDaFala: ["o problema não é o produto, é não selar depois"], proibicoes: [], cenasFilmaveis: [], concorrentes: [], perfisAdmirados: [] },
    resumo: "Marca própria de produtos de limpeza (Dr.Wash).",
    referencias: [],
  } as unknown as PerfilCompilado;
  const FATO_8 = "kit multiuso da Dr.Wash como produto específico da marca";
  /** O que o chamador passa ao verificador: o nome da marca (`clientes.nome`) e o que ela vende (`oQueVende` do perfil). */
  const NOMES = ["Dr.Wash", "o kit multiuso"];
  const FRASE_8 = "Vende o kit multiuso por R$ 65";
  const marca = (perfil: PerfilCompilado) => montarFontesDaMarca({ perfilCompilado: perfilDaMarca(perfil), camadaExclusiva: "", tema: "o jeito certo de guardar produto de limpeza" });

  it("caso 8: o kit está nas fontes da marca (a frase citada é a do perfil, escrita de outro jeito) e o texto o cita como da marca: aprova", () => {
    const fontes = marca(DR_WASH);
    expect(fontes).toContain("O que vende: o kit multiuso");
    expect(fatoApoiadoPelasFontes(FATO_8, "O que vende: o kit multiuso", fontes, NOMES)).toBe(true);
    // Sem o nome da marca informado, "Dr.Wash" é elemento novo e nada é desfeito.
    expect(fatoApoiadoPelasFontes(FATO_8, "O que vende: o kit multiuso", fontes)).toBe(false);
    // A mesma frase como o verificador a escreveu no log, "recontada": só vale se estiver nas fontes; fora delas, nada é desfeito.
    expect(fatoApoiadoPelasFontes(FATO_8, FRASE_8, fontes)).toBe(false);
    expect(fatoApoiadoPelasFontes(FATO_8, FRASE_8, `${fontes}\n${FRASE_8}.`, NOMES)).toBe(true);
  });

  it("o mesmo fato com o produto só na evidência de outro criador continua reprovado", () => {
    const semOKit = { ...DR_WASH, fatos: { ...DR_WASH.fatos, oQueVende: "produtos de limpeza", preco: "" } } as PerfilCompilado;
    const daMarca = marca(semOKit);
    const completa = montarFontesDosFatos({
      perfilCompilado: perfilDaMarca(semOKit),
      camadaExclusiva: "",
      tema: "o jeito certo de guardar produto de limpeza",
      evidencias: [{ assunto: "produto", gancho: "O que vende: o kit multiuso, de outro criador", estrutura: "b", fechamento: "", chamadaFinal: "" }],
    });
    expect(completa).toContain("kit multiuso");
    expect(daMarca).not.toContain("kit multiuso");
    expect(fatoApoiadoPelasFontes(FATO_8, "O que vende: o kit multiuso, de outro criador", daMarca, NOMES)).toBe(false);
    expect(fatoApoiadoPelasFontes(FATO_8, "O que vende: o kit multiuso, de outro criador", completa, NOMES)).toBe(true);
  });

  it("um nome próprio que NÃO está nas fontes continua contando como elemento novo", () => {
    const fontes = marca(DR_WASH);
    expect(fatoApoiadoPelasFontes("kit multiuso da Super Brilho como produto específico da marca", "O que vende: o kit multiuso", fontes, NOMES)).toBe(false);
  });

  it("caso 5: o bordão do perfil virado em característica do produto (\"vem com o passo que falta\") continua reprovado", () => {
    const fontes = marca(MOFO);
    const fato = "removedor de mofo da Dr.Wash vem com o passo que falta, que é limpar e selar depois";
    expect(fatoApoiadoPelasFontes(fato, "Frases que ele fala: o problema não é o produto, é não selar depois", fontes, ["Dr.Wash", "o removedor de mofo"])).toBe(false);
    expect(fatoApoiadoPelasFontes(fato, "O que vende: o removedor de mofo", fontes, ["Dr.Wash", "o removedor de mofo"])).toBe(false);
  });

  it("um fato que só tem moldura e o nome da marca (nada específico para apoiar) não é desfeito", () => {
    const fontes = marca(DR_WASH);
    expect(fatoApoiadoPelasFontes("produto específico da marca Dr.Wash", "O que vende: o kit multiuso", fontes, NOMES)).toBe(false);
  });

  it("nada some quando o fato acrescenta número, prazo ou resultado ao produto nomeado", () => {
    const fontes = marca(DR_WASH);
    expect(fatoApoiadoPelasFontes("kit multiuso da Dr.Wash custa R$ 99", "O que vende: o kit multiuso", fontes, NOMES)).toBe(false);
    expect(fatoApoiadoPelasFontes("kit multiuso da Dr.Wash seca em duas horas", "O que vende: o kit multiuso", fontes, NOMES)).toBe(false);
  });

  it("T12b, a moldura é só de palavra inteira: \"proprietário\" e \"especialista\" (título que a pessoa não disse) não são isentos por começarem como \"próprio\" e \"específico\"", () => {
    const clinica = { ...DR_WASH, fatos: { ...DR_WASH.fatos, oQueVende: "implante dentário", preco: "" }, resumo: "Clínica odontológica (Sorriso Novo)." } as PerfilCompilado;
    const fontes = marca(clinica);
    const nomes = ["Sorriso Novo", "implante dentário"];
    expect(fatoApoiadoPelasFontes("é o proprietário e especialista em implante", "O que vende: implante dentário", fontes, nomes)).toBe(false);
    expect(fatoApoiadoPelasFontes("é especialista em implante", "O que vende: implante dentário", fontes, nomes)).toBe(false);
    // As palavras inteiras da moldura continuam isentas (próprio, específico, produtos, serviços).
    expect(fatoApoiadoPelasFontes("implante dentário como serviço específico e próprio da marca", "O que vende: implante dentário", fontes, nomes)).toBe(true);
  });

  it("T12b, só o nome da marca e o que ela vende são isentos: um concorrente citado no perfil, com um fato inventado sobre ele, continua reprovado", () => {
    const comConcorrente = montarFontesDaMarca({ perfilCompilado: perfilDaMarca(DR_WASH), camadaExclusiva: "Concorrente citado pelo cliente: Alfa Limpeza", tema: "o jeito certo de guardar produto de limpeza" });
    expect(comConcorrente).toContain("Alfa Limpeza");
    expect(fatoApoiadoPelasFontes("kit multiuso da Alfa", "O que vende: o kit multiuso", comConcorrente, NOMES)).toBe(false);
    expect(fatoApoiadoPelasFontes("kit multiuso da Dr.Wash", "O que vende: o kit multiuso", comConcorrente, NOMES)).toBe(true);
  });
});
