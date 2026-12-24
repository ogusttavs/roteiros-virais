import { describe, expect, it } from "vitest";

import type { PerfilCompilado } from "@/db/schema";
import { formatarPerfilCompilado, perfilDaMarca } from "@/servicos/briefing";
import { formatarCamadaExclusiva } from "@/servicos/roteiro";

import { montarFontesDaMarca, nomesDaMarca } from "./fontes-da-marca";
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

/**
 * Achado 1 da revisão adversária de 23/12/2026 (#345): o `oQueVende` é texto livre e lista vários produtos. Toda palavra dele que o fato trazia, mesmo ausente da frase citada, deixava de contar como
 * elemento novo, e o modelo podia trocar o produto da frase por dois ou três da lista. Agora a palavra do `oQueVende` só é isenta quando TAMBÉM está na frase citada; o nome da marca (`clientes.nome`, o
 * primeiro de `nomesDaMarca`) segue isento (com a ressalva da terceira revisão, mais abaixo), porque é um nome só e é o que o caso 8 da T12 pede ("Dr.Wash" não está na linha "O que vende: o kit multiuso").
 */
describe("achado 1 (23/12): o que a marca vende só é isento quando a frase citada também o traz", () => {
  const FONTES =
    "Perfil do cliente:\nClínica odontológica (Clinica Sorriso).\nO que vende: Clareamento, Implante, Lente de Contato, Ortodontia Invisivel\nO que o consultório faz: o clareamento a laser e feito em uma sessao no consultorio.";
  const FRASE = "o clareamento a laser e feito em uma sessao no consultorio";
  const NOMES = ["Clinica Sorriso", "Clareamento, Implante, Lente de Contato, Ortodontia Invisivel"];
  const apoiado = (fato: string, nomes: readonly string[] = NOMES) => fatoApoiadoPelasFontes(fato, FRASE, FONTES, nomes);

  it("a tabela do veredito, com os nomes: uma troca ainda passa, duas ou três reprovam, minúscula e marca de terceiro reprovam", () => {
    expect(apoiado("o Implante e feito a laser em uma sessao no consultorio")).toBe(true);
    expect(apoiado("o Implante e a Lente sao feitos a laser em uma sessao no consultorio")).toBe(false);
    expect(apoiado("o Implante, a Lente e a Ortodontia Invisivel sao feitos a laser em uma sessao no consultorio")).toBe(false);
    expect(apoiado("o implante e a lente sao feitos a laser em uma sessao no consultorio")).toBe(false);
    expect(apoiado("a Colgate garante que o clareamento a laser e feito em uma sessao no consultorio")).toBe(false);
  });

  it("a mesma tabela sem os nomes dá o mesmo resultado: a mudança não depende de passar a lista", () => {
    expect(apoiado("o Implante e feito a laser em uma sessao no consultorio", [])).toBe(true);
    expect(apoiado("o Implante e a Lente sao feitos a laser em uma sessao no consultorio", [])).toBe(false);
    expect(apoiado("o Implante, a Lente e a Ortodontia Invisivel sao feitos a laser em uma sessao no consultorio", [])).toBe(false);
  });

  it("o nome da marca continua isento sem estar na frase, e o que a frase já traz continua apoiado", () => {
    expect(apoiado("a Clinica Sorriso faz o clareamento a laser em uma sessao no consultorio")).toBe(true);
    expect(apoiado("o Clareamento e feito a laser em uma sessao no consultorio")).toBe(true);
  });

  it("o nome da marca isento não leva junto o produto: nome mais dois produtos da lista continua reprovado", () => {
    expect(apoiado("a Clinica Sorriso faz o Implante e a Lente a laser em uma sessao no consultorio")).toBe(false);
  });

  it("um produto da lista que a frase citada TAMBÉM traz fica isento: a frase do implante apoia o fato do implante com o nome da marca", () => {
    const fontes = `${FONTES}\nO implante e feito em duas etapas no consultorio.`;
    expect(fatoApoiadoPelasFontes("o Implante da Clinica Sorriso e feito no consultorio", "O implante e feito em duas etapas no consultorio", fontes, NOMES)).toBe(true);
  });

  it("a lista de nomes sem o nome da marca (blank) não faz o primeiro item do que ela vende virar nome da marca", () => {
    // `nomesDaMarca` mantém o lugar do nome mesmo vazio: a posição 0 é sempre `clientes.nome`.
    expect(nomesDaMarca("", "Clareamento, Implante, Lente de Contato")[0]).toBe("");
    expect(nomesDaMarca("Clinica Sorriso", "Implante")).toEqual(["Clinica Sorriso", "Implante"]);
    const semNome = nomesDaMarca("", "Clareamento, Implante, Lente de Contato, Ortodontia Invisivel");
    expect(apoiado("o Implante e a Lente sao feitos a laser em uma sessao no consultorio", semNome)).toBe(false);
  });
});

/**
 * Achados 1 e 2 da segunda revisão de 23/12/2026 (#345): o nome da marca só é isento quando aparece INTEIRO e em sequência no fato (não palavra por palavra), e o que a marca vende não é mais isento
 * de jeito nenhum. Uma marca com produto no nome ("Implante Total") não pode deixar o produto passar de graça em outro lugar da frase.
 */
describe("achados 1 e 2 (23/12, segunda revisão): o nome da marca isento é só o nome inteiro, em sequência", () => {
  const FR = "o clareamento a laser é feito em uma sessão no consultório";
  const VENDE = "Clareamento, Implante, Lente de Contato";
  const fontesDe = (nome: string) => `Perfil do cliente:\nClínica odontológica (${nome}).\nO que vende: ${VENDE}\nO que o consultório faz: ${FR}.`;
  const apoiado = (nome: string, fato: string) => fatoApoiadoPelasFontes(fato, FR, fontesDe(nome), [nome, VENDE]);

  it("a tabela do veredito: com um produto no nome da marca, trocar dois produtos fora do nome reprova", () => {
    expect(apoiado("Implante Total", "o Implante e a Lente são feitos a laser em uma sessão no consultório")).toBe(false);
    expect(apoiado("Odonto Implantes", "os Implantes e as Lentes são feitos a laser em uma sessão no consultório")).toBe(false);
    expect(apoiado("Sorriso Implante e Lente", "o Implante e a Lente são feitos a laser em uma sessão no consultório")).toBe(false);
  });

  it("A8: o nome inteiro da marca é isento, mas as mesmas palavras soltas, depois dele, continuam contando", () => {
    expect(apoiado("Sorriso Implante e Lente", "a Sorriso Implante e Lente faz Implante e Lente a laser em uma sessão no consultório")).toBe(false);
  });

  it("controle: marca sem produto no nome, com o mesmo fato, também reprova (como na main)", () => {
    expect(apoiado("Clinica Sorriso", "o Implante e a Lente são feitos a laser em uma sessão no consultório")).toBe(false);
  });

  it("o nome inteiro da marca, em sequência, é isento quando não é também um produto: a paráfrase legítima passa", () => {
    // Terceira revisão (24/12): a marca "Implante Total" é também um produto da lista; o nome não é isento e o fato reprova, como na main.
    expect(apoiado("Implante Total", "a Implante Total faz o clareamento a laser em uma sessão no consultório")).toBe(false);
    expect(apoiado("Clinica Sorriso", "a Clinica Sorriso faz o clareamento a laser em uma sessão no consultório")).toBe(true);
  });

  it("marca de uma palavra só que é igual a um produto: não é isenta, e o produto trocado não ganha dois", () => {
    // Nome "Implante": é também um produto da lista, então não é isento (24/12, terceira revisão); dois produtos além do nome reprovam.
    expect(apoiado("Implante", "o Implante e a Lente e a Ortodontia são feitos a laser em uma sessão no consultório")).toBe(false);
    expect(apoiado("Implante", "o Implante e a Lente e a Faceta são feitos a laser em uma sessão no consultório")).toBe(false);
  });

  it("L1 e L2, o caso 8: o produto que a frase traz passa mesmo em maiúscula, porque não há isenção do que a marca vende", () => {
    const fontes = "Marca própria de produtos de limpeza (Dr.Wash). Vende o kit multiuso por R$ 65. Vende o removedor de mofo por R$ 45.";
    const nomes = ["Dr.Wash", "kit multiuso, removedor de mofo"];
    expect(fatoApoiadoPelasFontes("kit multiuso da Dr.Wash", "Vende o kit multiuso por R$ 65", fontes, nomes)).toBe(true);
    expect(fatoApoiadoPelasFontes("o Kit Multiuso da Dr.Wash", "Vende o kit multiuso por R$ 65", fontes, nomes)).toBe(true);
    expect(fatoApoiadoPelasFontes("o removedor de mofo da Dr.Wash vem com o passo que falta", "Vende o removedor de mofo por R$ 45", fontes, nomes)).toBe(false);
  });

  it("a paráfrase do clareamento passa com maiúscula ou sem: \"o Clareamento a laser é rápido\"", () => {
    expect(apoiado("Clinica Sorriso", "o Clareamento a laser é rápido")).toBe(true);
    expect(apoiado("Clinica Sorriso", "o clareamento a laser é rápido")).toBe(true);
  });
});

/**
 * Terceira revisão adversária de 24/12/2026 (#345): a marca que traz um produto no nome ("Implante", "Implante Total") não pode isentar o produto e ainda ganhar a folga de uma raiz nova. O fato passa pela conta
 * de sempre, com o nome contando como qualquer palavra; só se não passar, e se trouxer o nome inteiro, tenta sem o nome e sem a folga. Aqui cada linha da tabela do veredito (N, X e R) e os que continuam apoiados (L e N17).
 */
describe("achados 1 e 2 (24/12, terceira revisão): o nome da marca nunca soma com a folga de uma raiz nova", () => {
  const FR = "o clareamento a laser é feito em uma sessão no consultório";
  const VENDE = "Clareamento, Implante, Lente de Contato, Ortodontia Invisível";
  const fontesDe = (nome: string, vende: string) => `Perfil do cliente:\nClínica odontológica (${nome}).\nO que vende: ${vende}\nO que o consultório faz: ${FR}.`;
  const apoiado = (nome: string, fato: string, vende: string = VENDE) => fatoApoiadoPelasFontes(fato, FR, fontesDe(nome, vende), [nome, vende]);
  const NO_CONSULTORIO = "são feitos a laser em uma sessão no consultório";

  it("N1 a N6 e X1: o nome é também um produto, e o fato troca dois produtos: reprova, como na main", () => {
    expect(apoiado("Implante", `o Implante e a Lente ${NO_CONSULTORIO}`)).toBe(false);
    expect(apoiado("Implante", `Implante e Lente ${NO_CONSULTORIO}`)).toBe(false);
    expect(apoiado("Implante e Lente", `o Implante e Lente ${NO_CONSULTORIO}`)).toBe(false);
    expect(apoiado("Implante e Lente", "Implante e Lente a laser em uma sessão no consultório")).toBe(false);
    expect(apoiado("Implante Total", `o implante total e a Lente ${NO_CONSULTORIO}`)).toBe(false);
    expect(apoiado("Ortodontia Invisível", `a ortodontia invisível e o Implante ${NO_CONSULTORIO}`)).toBe(false);
    expect(apoiado("Implante Total", `o Implante Total e a Lente ${NO_CONSULTORIO}`)).toBe(false);
  });

  it("R1: o nome no plural com a lista no singular também reprova (a conta é por raiz, não por palavra)", () => {
    expect(apoiado("Implantes e Lentes", "Implantes e Lentes a laser em uma sessão no consultório")).toBe(false);
  });

  it("R2 e R3: o produto do nome fora da lista, ou a lista vazia, reprova", () => {
    expect(apoiado("Implante", `o Implante e a Lente ${NO_CONSULTORIO}`, "Clareamento")).toBe(false);
    expect(apoiado("Implante", `o Implante e a Lente ${NO_CONSULTORIO}`, "")).toBe(false);
  });

  it("o nome que também é produto, com o produto no singular na frase: \"o Implante Total é feito...\" reprova, como na main", () => {
    expect(apoiado("Implante Total", "o Implante Total é feito a laser em uma sessão no consultório")).toBe(false);
  });

  it("X3: o nome repete palavras da frase citada e a paráfrase legítima continua apoiada", () => {
    expect(apoiado("Clareamento a Laser", "o clareamento a laser é rápido")).toBe(true);
  });

  it("L1, L2, L5 e N17 continuam apoiados: o nome usado como nome, o produto da frase em maiúscula", () => {
    const fontes = "Marca própria de produtos de limpeza (Dr.Wash). Vende o kit multiuso por R$ 65. Vende o removedor de mofo por R$ 45.";
    const nomes = ["Dr.Wash", "kit multiuso, removedor de mofo"];
    expect(fatoApoiadoPelasFontes("kit multiuso da Dr.Wash", "Vende o kit multiuso por R$ 65", fontes, nomes)).toBe(true);
    expect(fatoApoiadoPelasFontes("o Kit Multiuso da Dr.Wash", "Vende o kit multiuso por R$ 65", fontes, nomes)).toBe(true);
    expect(apoiado("Clinica Sorriso", "o Clareamento a laser é rápido")).toBe(true);
    expect(apoiado("Clinica Sorriso", "a Clinica Sorriso faz o clareamento a laser em uma sessão")).toBe(true);
  });
});
