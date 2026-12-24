import { z } from "zod";

import type { EsforcoIA, NivelIA } from "../tipos";

/**
 * Segunda camada do verificador (src/ia/verificador.ts): checagens locais
 * (regex) ja cobrem travessao, emoji e a lista fixa de jargao da secao 8 do
 * brief-frontend.md, entao esta tarefa nao precisa repetir essa lista. Ela
 * cobre o que regex nao pega: tom, naturalidade e as proibicoes do
 * proprio cliente (P10 do briefing), que sao dado por cliente, nunca uma
 * lista fixa.
 *
 * `genero` (rodada de acabamento de 06/09, item 1): o criterio "soa como
 * uma pessoa falando com outra pessoa" so serve pro texto que o cliente
 * grava (roteiro, tema), o genero "padrao" (default, comportamento de
 * antes). A analise de uma resposta do briefing (avaliarResposta) e
 * feedback, nao esse tipo de texto: o proprio prompt dela manda escrever
 * em tom de instrucao ("o que fazer", "o criterio que faltou"), e em
 * producao isso reprovava com "soar como consultoria" quando a resposta
 * do cliente era uma lista, porque o "como melhorar" nasce mais
 * imperativo. O genero "analise" troca esse criterio por um que aceita
 * instrucao clara sem confundir com propaganda de venda.
 *
 * `roteiro` (dia 1 da etapa 14, `PROXIMO.md`, item 5): no primeiro roteiro
 * real da Dr.Wash, a segunda tentativa reprovou dizendo que era um roteiro
 * técnico de produção, não a tela que o dono de negócio vai ver, por isso
 * não dava para avaliar o tom: o modelo barato não reconheceu o próprio
 * gênero, porque o texto inclui um bloco de instrução de edição (o que
 * aparece na tela, o ritmo de corte) que ele leu como roteiro de produção
 * para um editor, não como o texto que o cliente lê e segue sozinho. O
 * genero "roteiro" descreve isso com todas as letras, para nunca mais
 * reprovar por não reconhecer o gênero.
 *
 * `regra` (E27 parte 2, item 7, achado da medição de custo com chave real):
 * a saída de `aprenderCliente` é uma lista de regras curtas e diretas ("não
 * começar com pergunta: comece mostrando"), do mesmo jeito que uma regra de
 * negócio soa, nunca uma frase de conversa. Sem esse gênero, a tentativa com
 * chave real reprovou duas vezes seguidas dizendo que o texto "parece ser
 * instruções internas... não um texto para a tela do dono de negócio", a
 * mesma classe de erro que motivou o gênero "analise": o modelo barato
 * confunde instrução direta e correta com instrução interna. A regra
 * aparece no Briefing do próprio cliente (`AprendizadoCard.tsx`), então é
 * texto de tela sim, só que no formato de regra, não de conversa.
 *
 * `tema` (29/09/2026, achado do Gustavo em produção, na Dr.Wash): a
 * recomendação de `avaliarTema` diz como ajustar o tema antes de gravar (o
 * que mostrar, em que ordem, com que teste), e o modelo barato reprovou duas
 * vezes seguidas dizendo que era "um briefing de direção de gravação, não um
 * texto para o dono do negócio ler" e depois "instruções detalhadas que soam
 * como briefing interno". A mesma classe de erro dos gêneros "roteiro" e
 * "regra": instrução de gravação escrita para o próprio dono é o formato
 * certo desta recomendação, e o verificador precisa saber disso para não
 * transformar uma avaliação boa (nota 8,6) num erro na tela.
 */

/**
 * O roteiro não inventa fato (achado do Bruno e do Gustavo no teste de 04/10/2026: o roteiro do momento trouxe "o Uli está aqui do meu lado com a mochila", "uma mesa de hotel com café
 * já frio", coisas que ninguém contou). Com `fontes`, o verificador confere também que o texto não AFIRMA fato concreto (pessoa, lugar, objeto, número, data, acontecimento) fora delas; um
 * espaço marcado entre colchetes para a pessoa preencher não é fato. Sem `fontes`, nada muda. Versão 1.6.0.
 *
 * 1.7.0 (golden set com chave, 04/10/2026: o 1.6.0 reprovou 7 de 7 momentos, 5 de 5 stories e 21 de 22 roteiros, o que em produção seria `ErroIA` em quase toda geração): o critério era largo
 * demais e reprovava paráfrase ("89 reais" para "R$ 89"), inferência óbvia ("a clínica fica na Vila Sorriso" para "bairro Vila Sorriso, São Paulo"), conhecimento geral do ofício ("esfregar
 * espalha a gordura"), frase de efeito e até hashtag. Agora só conta o fato ESPECÍFICO sobre a pessoa, o negócio, o lugar, o momento ou um acontecimento (quem está junto, onde, o que
 * aconteceu, quando, quanto custa, nome de produto, de cliente, de cidade, uma cena vivida); fora da regra, e nunca motivo de reprovação: conhecimento do ramo, opinião, frase de efeito,
 * generalização, paráfrase, inferência óbvia da fonte e hashtag. Na dúvida, aprova: só reprova quando aponta o fato específico E afirma que nada na fonte o sustenta, e a saída lista o fato
 * (`fatoEspecifico`) e a frase da fonte mais próxima (`fonteMaisProxima`, ou nenhuma). Os exemplos do prompt são os três casos de paráfrase, inferência e ofício (aprovados) e os quatro fatos
 * do achado do Bruno (reprovados). Versão 1.7.0.
 *
 * 1.7.1 (juiz independente sobre os 34 roteiros do golden set, 04/10/2026): o que sobrava era "prática do negócio" inventada ("testo antes de entrar no kit", "anoto a pergunta ao lado de cada
 * fornecedor", "a gente responde uma por uma", "na nossa loja" numa marca sem loja). O fato específico passa a incluir como a pessoa trabalha, o que ela faz ou oferece; o conhecimento geral do
 * ofício continua livre. Versão 1.7.1.
 *
 * 1.7.2 (golden set com chave, depois do 1.7.1): três falsos positivos que sobraram viram exemplos que APROVAM e saem da regra: a instrução de gravação ("gravar parado no sinal ou estacionado" quando o
 * momento diz "no carro, parado no sinal"), a repetição ou paráfrase do TEMA ou do momento (são fonte) e a frase que o cliente pediu para falar ("o que o vídeo precisa comunicar", o pedido). Versão 1.7.2.
 *
 * 1.7.3 (revisão do PR #127, 05/10/2026): ainda reprovava na 1ª tentativa a frase que está literalmente no perfil ("nunca promete resultado", a "Frase que fala" do cliente, que no sem fala é como a frase
 * dita chega às fontes), o espaço marcado entre colchetes ("sempre faço [conte aqui como você faz isso]") e a pergunta (um Story comparando dois produtos foi lido como fato); viram exclusões e exemplos que APROVAM. Versão 1.7.3.
 *
 * 1.8.0 (achado do Gustavo em produção, 22/10/2026: a nota de um tema reprovou duas vezes porque "recomenda usar comparação com política como abertura, o que contraria a proibição" do briefing, e a tela
 * ficou girando; decisão dele no mesmo dia: quando o TEMA é da própria pessoa, as proibições do briefing são preferências e viram aviso, nunca bloqueio): o parâmetro `proibicaoEhAviso` troca o critério
 * da proibição por `CRITERIO_PROIBICAO_COMO_AVISO` (a avaliação do tema livre e o roteiro que sai dele). A conformidade (atacar ou ofender gente, prometer o que não pode, calão) continua barrando. Sem o
 * parâmetro (os temas sugeridos pelo sistema, o briefing, as regras do cliente), o critério é o de sempre. Versão 1.8.0.
 *
 * 1.8.1 (prova com chave de 22/10/2026: com o critério de aviso, o roteiro curto do tema da eleição ainda reprovou em 2 de 3, porque a entrada levava "Proibicoes do cliente: política" e a linha
 * "Nunca diria ou faria" nas fontes): no tema da própria pessoa a entrada sai sem a lista e as fontes sem essa linha (`fontesSemProibicoes`). O sistema estável não muda. Versão 1.8.1.
 *
 * 1.8.2 (prova com chave de 22/10/2026, dois falsos positivos que o prompt sozinho não segurou): (1) o espaço entre colchetes para a pessoa preencher ("então [conte aqui como você faz para a mancha
 * não voltar]") era lido como prática do negócio inventada, apesar de a regra dizer desde a 1.7.3 que colchete não é fato; agora, por código, o verificador nunca vê o que está dentro do colchete
 * (`neutralizarColchetes`: cada trecho de até 200 caracteres vira "[espaço para a pessoa completar]"; o resto do texto, onde um fato inventado apareceria, segue inteiro, e as conferências locais
 * seguem lendo o texto original); (2) o medo do cliente ideal que o perfil lista ("Medos do cliente: já mandou fazer em outro lugar e o sofá ficou manchado") dito ao público ("você já mandou lavar
 * uma vez e o sofá voltou manchado?") foi lido como caso vivido. Agora o critério separa as duas coisas: falar COM o público sobre o medo ou a dor que o perfil lista, como pergunta ou como situação
 * comum de quem assiste, não é fato; contar um caso específico como ACONTECIDO com um cliente, com a pessoa ou com o negócio ("um cliente meu, na semana passada, ...") continua sendo, e reprova.
 * Versão 1.8.2.
 *
 * 1.9.0 (prova com chave de 23/10/2026 sobre o 1.8.2, rodada 3: o roteiro ainda falhava duas vezes por falso positivo, e o cliente via o erro). Cinco classes, cada uma com o texto que a prova mostrou:
 * (1) instrução de gravação ou de edição lida como fato sobre o negócio ("o cliente vai mostrar a foto de duas figuras eleitorais na tela, mas as fontes não trazem informação sobre o cliente ter
 * acesso ou autorização"): por código, com fontes, o texto chega em dois blocos (`montarTextoParaConferir`): a fala e o que o público lê, e depois as INSTRUÇÕES PARA A PESSOA (onde gravar, o que
 * mostrar, a cena, o ritmo de corte, os recursos, o áudio, o que está na imagem de cada capítulo), que o critério manda nunca conferir como fato; o imperativo ("mostre", "coloque", "grave") em
 * qualquer lugar também é ordem, não afirmação; (2) o número que está nas fontes, repetido com um espaço entre colchetes ao lado ("cento e oitenta reais [espaço para a pessoa completar]"), era lido
 * como preço com condição inventada: o número é o da fonte e o espaço é de quem grava; (3) o "você já...", "já mandou...", "quem já..." dirigido a quem assiste é o público, em pergunta ou em
 * afirmação, nunca um caso da pessoa (a 1.8.2 só cobria a pergunta); caso da pessoa é na primeira pessoa ou atribuído a um cliente identificado; (4) a consequência direta e óbvia de um fato do
 * perfil ("mora em apartamento sem quintal" leva a "precisa resolver a mancha ali mesmo") e o funcionamento geral do tipo de produto ou serviço ("o tempo que o produto fica agindo no tecido")
 * não são fato inventado; número, resultado prometido, cliente, nome ou ingrediente e prática ou diferencial do negócio continuam sendo; (5) no gênero tema, recomendar o fechamento com chamada
 * para comprar (citando o preço) e falar em segunda pessoa de direção ("grave", "abra com") é o trabalho da recomendação, nunca tom errado: só reprova se o texto tentar vender algo ao dono.
 * O que continua reprovando: o caso inventado ("um cliente meu, na semana passada"), o número ou resultado que as fontes não trazem e a prática do negócio não dita. Versão 1.9.0.
 *
 * 1.10.0 (onda 1 de texto, 25/11/2026, `R-COPY-27`): no gênero roteiro, com fontes, o verificador faz o teste "serve para qualquer ramo?" no título e no gancho (`CRITERIO_RAMO`): se os dois continuam
 * verdadeiros trocando o ramo, sem nenhum elemento que só existe nesta marca ou neste ramo (o serviço, o lugar, o público, um fato da ficha ou da evidência), o roteiro volta uma vez para refazer. Na dúvida,
 * aprova (o mesmo princípio do critério de fato). Precisa de prova com chave real antes de valer em produção. *
 * 1.11.0 (prova com chave de 26/11/2026 sobre a onda 2 do roteiro: o caso da marca recontado com outras palavras era lido como fato sem apoio, e a versão 2 do caso 24 reprovou nas duas tentativas):
 * (1) o critério ganha o caso recontado (o mesmo cliente, a mesma cena ou o mesmo número da ficha dito de outro jeito, com os mesmos elementos, é paráfrase e aprova; reprova só o elemento que a
 * ficha não tem); (2) por código, `fatoApoiadoPelasFontes` desfaz a reprovação quando a própria saída do verificador cita como fonte mais próxima uma frase que está mesmo nas fontes, o fato
 * repete o sentido dela e todo número do fato está nas fontes. Fato sem frase de apoio ("nenhuma"), frase que não está nas fontes ou número novo continuam reprovando. Versão 1.11.0.
 *
 * 1.12.0 (achado da revisão de 27/11/2026 sobre a 1.11.0): `fatoApoiadoPelasFontes` conferia a frase citada contra as `fontesDosFatos` inteiras, que trazem também a evidência de vídeos de outras
 * pessoas, as notícias, a pesquisa na hora e as vozes do público; o gancho de outro criador copiado pelo roteiro saía aprovado como paráfrase de um fato da marca. Agora o verificador só desfaz a
 * reprovação contra `fontesDaMarca` (o que a pessoa escreveu ou confirmou, e o tema só quando foi ela quem o escreveu; `ia/fontes-da-marca.ts`); sem esse campo, nada é desfeito. Segunda mudança: a saída ganha `soPorFato` (verdadeiro só quando a
 * única razão de reprovar é um fato sem apoio) e o desfazer exige os três juntos: `soPorFato`, a frase dentro das fontes da marca e as travas de `fatoApoiadoPelasFontes`; assim um motivo de tom,
 * proibição ou ataque não some quando o modelo também preenche um fato apoiado. O critério ganha uma frase explicando o campo. Versão 1.12.0.
 *
 * 1.13.0 (E76 PR 3, a estratégia de idioma): a marca que fala com mais de um país e escolheu escrever também em outro idioma recebe `CRITERIO_VARIOS_IDIOMAS`
 * (o idioma, sozinho, nunca reprova). Sem `variosIdiomas`, o sistema é o da 1.12.0, palavra por palavra. Com `variosIdiomas`, o desfazer da reprovação por
 * paráfrase (`fatoApoiadoPelasFontes`, chamado em `verificador.ts`) não roda: as travas dele são do português e não veem prazo nem promessa em inglês ou espanhol.
 *
 * 1.14.0 (T12, prova com a IA real de 15/12/2026, caso 8): o texto do prompt não mudou; `fatoApoiadoPelasFontes` deixa de contar como elemento novo a moldura do fato ("produto", "marca", "específico") e o nome próprio que as fontes DA MARCA já
 * trazem ("Dr.Wash" em "kit multiuso da Dr.Wash como produto específico da marca"). Continua exigindo a frase citada dentro das fontes da marca, `soPorFato` e as travas de número, prazo e promessa; o que o fato tem de específico
 * (produto, ingrediente, passo) segue tendo de estar na frase.
 *
 * 1.15.0 (T12b, revisão de segurança da T12): o texto do prompt não mudou. A moldura isenta é só de palavra inteira (produto, produtos, servico, servicos, marca, especifico, especifica, proprio, propria), nunca por prefixo
 * ("especialista" e "proprietário" voltam a contar como afirmação nova), e o nome próprio isento é só o que o chamador passa em `nomesDaMarca` (o nome da marca e o que ela vende), não qualquer palavra com maiúscula que
 * apareça nas fontes (um concorrente citado, uma cidade, um mês).
 *
 * 1.16.0 (achado 1 da revisão adversária de 23/12/2026 sobre a T12b): o texto do prompt não mudou. O `oQueVende` é texto livre e lista vários produtos; toda palavra dele que o fato trazia deixava de contar como
 * elemento novo, e o modelo podia trocar o produto da frase citada por dois ou três da lista e sair "apoiado". Agora o primeiro item de `nomesDaMarca` (o nome da marca) segue isento sempre, e o que ela vende só é isento
 * quando a própria frase citada também o traz; o que a frase não traz conta como elemento novo, e o fato só pode ter uma raiz nova.
 *
 * 1.17.0 (segunda revisão adversária de 23/12/2026): o texto do prompt não mudou. O nome da marca deixa de ser isento palavra por palavra: sai do fato só o trecho que é o nome inteiro, em sequência, e as
 * mesmas palavras em outro lugar da frase contam (uma marca com produto no nome, "Implante Total", não deixa mais trocar dois produtos). E o que a marca vende deixa de ser isento por inteiro: o produto que a
 * frase traz já está coberto pela própria frase, e escrevê-lo em maiúscula não faz mais o fato de paráfrase legítima reprovar.
 *
 * 1.18.0 (terceira revisão adversária de 24/12/2026): o texto do prompt não mudou. O nome da marca nunca soma com a folga de uma raiz nova: o fato passa pela conta de sempre, com o nome contando como qualquer palavra; só se
 * não passar, e se trouxer o nome inteiro, tenta sem o nome e sem a folga. E o nome não é isento quando é também um produto do `oQueVende` que a frase citada não traz ("Implante Total" não deixa trocar dois produtos).
 */
export const versao = "1.18.0";
export const nivel: NivelIA = "barato";
export const esforco: EsforcoIA | undefined = undefined;

export type GeneroTexto = "padrao" | "analise" | "roteiro" | "regra" | "tema";

export const schema = z.object({
  aprovado: z.boolean(),
  motivo: z.string().nullable(),
  /** Só na conferência de fatos (com fontes), quando reprova: o fato específico que o texto afirma sem apoio. Nulo nos outros casos. */
  fatoEspecifico: z.string().nullable().catch(null),
  /** Só na conferência de fatos: a frase da fonte mais próxima desse fato, ou "nenhuma". Nulo nos outros casos. */
  fonteMaisProxima: z.string().nullable().catch(null),
  /** Só na conferência de fatos: verdadeiro quando a ÚNICA razão de reprovar é um fato que as fontes não trazem. Ausente ou inválido, falso (e a reprovação nunca é desfeita por paráfrase). */
  soPorFato: z.boolean().catch(false),
});

export type SaidaVerificarTexto = z.infer<typeof schema>;

/** O motivo da reprovação: por fato, leva o fato e a frase das fontes mais próxima (o que a segunda tentativa recebe); senão, o motivo de sempre. */
export function motivoDaConferencia(dados: SaidaVerificarTexto): string {
  if (dados.fatoEspecifico) {
    return `o texto afirma "${dados.fatoEspecifico}" e nada nas fontes o sustenta (fonte mais próxima: ${dados.fonteMaisProxima ?? "nenhuma"})`;
  }
  return dados.motivo ?? "reprovado";
}

const CRITERIO_TOM: Record<GeneroTexto, string> = {
  padrao: "o texto soa como uma pessoa falando com outra pessoa, não como propaganda;",
  analise:
    "o texto é uma análise de feedback sobre uma resposta do cliente: dar instrução clara de " +
    "como melhorar é esperado e correto, não reprove só por isso; reprove apenas se soar como " +
    "propaganda de venda ou usar uma palavra fora do lugar;",
  roteiro: "o texto soa como uma pessoa falando com outra pessoa, não como propaganda;",
  regra:
    "o texto é uma regra curta e direta sobre o que os próximos roteiros deste cliente devem " +
    "seguir ou evitar: frase imperativa, do tipo não fazer X e sim Y, é o formato esperado e " +
    "correto, não reprove só por isso; reprove apenas se soar como propaganda de venda ou usar " +
    "jargão de marketing ou de tecnologia;",
  tema:
    "o texto é a recomendação sobre um tema que o dono do negócio propôs: dizer como ajustar e " +
    "como gravar (o que mostrar, em que ordem, que teste fazer) é esperado e correto, não reprove " +
    "só por isso; falar com o dono em segunda pessoa de direção (grave, abra com, mostre, termine " +
    "com) e recomendar que o vídeo feche com uma chamada para comprar, citando o preço ou a oferta, " +
    "é o trabalho desta recomendação, não é direção para uma equipe nem propaganda, e nunca reprova; " +
    "reprove apenas se o próprio texto tentar vender algo ao dono (exclamação, urgência, promessa) " +
    "ou usar jargão de marketing ou de tecnologia;",
};

/** Só os generos "roteiro", "regra" e "tema" precisam desta explicação extra; os outros não mudam de comportamento. */
const CONTEXTO_GENERO: Partial<Record<GeneroTexto, string>> = {
  roteiro:
    "\nO texto é um roteiro que o próprio dono do negócio vai gravar sozinho no celular: gancho, " +
    "corpo, fechamento e chamada final, mais um bloco de edição com instruções de tela e de " +
    "corte para ele seguir. Essas instruções de edição são parte do texto que ele lê e segue, " +
    "escritas para ele, não para um editor profissional; nunca reprove achando que não é o " +
    "texto que o cliente vê, isso não é um erro de gênero.\n",
  regra:
    "\nO texto é uma regra que resume o que o cliente já reprovou antes, para lembrar os próximos " +
    "roteiros dele do que evitar. Ela aparece numa lista curta na tela do próprio cliente, no " +
    "briefing, ao lado de outras regras assim. Frase curta e imperativa é o formato certo deste " +
    "gênero, não instrução interna de equipe; nunca reprove achando que parece um manual de " +
    "produção ou uma nota técnica, isso não é um erro de gênero.\n",
  tema:
    "\nO texto é a recomendação que o dono do negócio lê depois de propor um tema: ela diz se vale " +
    "gravar hoje e, quando pede ajuste, sugere o ângulo mais próximo do que já funcionou, com " +
    "instruções de gravação (o que mostrar primeiro, que teste fazer, onde parar) escritas para " +
    "ele seguir sozinho no celular. Instrução de gravação é o formato certo deste gênero, não um " +
    "briefing interno nem direção para uma equipe; nunca reprove achando que não é o texto que o " +
    "cliente vê, isso não é um erro de gênero. A recomendação fala com o dono em segunda pessoa de " +
    "direção (grave, abra com, mostre, termine com) e pode dizer que o vídeo deve fechar com uma " +
    "chamada para comprar, citando o preço: isso é recomendar o roteiro, não é soar como briefing " +
    "interno nem como propaganda de venda.\n",
};

/**
 * A definição estreita de "fato que precisa de fonte" (1.7.0). Os exemplos são os sete casos do golden set com chave: três que o 1.6.0 reprovou e NÃO são fato (paráfrase, inferência, ofício) e os
 * quatro fatos do achado do Bruno, que são. Exportada para o teste conferir o texto.
 */
export const CRITERIO_FATOS =
  "\n- o texto não afirma, como real, um fato ESPECÍFICO que as FONTES (depois do texto) não sustentam. Fato específico é o que diz respeito à pessoa, ao negócio, ao lugar, ao momento ou a " +
  "um acontecimento: quem está junto, onde está, o que aconteceu, quando, quanto custa, nome de produto, de cliente ou de cidade, uma cena vivida, e também COMO A PESSOA TRABALHA e o que ela " +
  "faz ou oferece (\"respondo no direct\", \"testo na mão antes\", \"anoto a pergunta de cada fornecedor\", \"tenho loja\", \"na nossa loja\", \"a gente responde uma por uma\"): uma prática do " +
  "negócio que as fontes não trazem é invenção, mesmo parecendo detalhe inocente. NÃO é fato que precise de fonte, e nunca é " +
  "motivo de reprovação: conhecimento geral do ramo (como a gordura espalha, o que mancha o dente), opinião, frase de efeito (\"o passo que quase todo mundo pula\"), generalização (\"muita " +
  "gente\"), paráfrase ou reformulação de algo que está nas fontes (o mesmo número escrito de outro jeito, o mesmo lugar dito de outro jeito), inferência óbvia das fontes (clínica em um bairro " +
  "\"fica\" nesse bairro), repetir ou reformular o TEMA ou o momento (eles são fonte), a frase ou o assunto que o cliente pediu para dizer (\"o que o vídeo precisa comunicar\", o pedido), " +
  "hashtags, instruções de gravação (sugerir como ou onde gravar, mesmo mudando um detalhe do que o momento diz), perguntas (uma pergunta, mesmo comparando dois produtos, não afirma nada), frase que está " +
  "literalmente nas fontes (o perfil traz \"nunca promete resultado\", \"Frase que fala: ...\" e o texto a repete) e o jeito de falar. FALAR COM O PÚBLICO sobre um medo, uma dor ou uma situação que o perfil lista para o cliente ideal (\"Medos do cliente: ...\") é o assunto do perfil dito a quem assiste, e não é fato: vale como pergunta (\"você já mandou lavar e o sofá voltou manchado?\") e também como afirmação dirigida a quem assiste (\"você já mandou lavar uma vez e ele voltou manchado\", \"quem já passou por isso sabe como é\", \"se o seu sofá já voltou manchado de outro lugar\"). O \"você já...\", o \"já mandou...\" e o \"quem já...\" falam do PÚBLICO, nunca da pessoa que grava. O que continua sendo fato, e reprova, é contar um CASO ESPECÍFICO como acontecido na primeira pessoa ou com alguém identificado: com a própria pessoa (\"eu já mandei lavar e voltou manchado\", \"comigo aconteceu\"), com um cliente do negócio ou com uma pessoa identificada (\"um cliente meu, na semana passada, mandou lavar em outro lugar e o sofá voltou manchado\", \"ontem uma cliente me contou\"), porque o medo do perfil não diz que isso aconteceu. INSTRUÇÃO PARA A PESSOA nunca é afirmação sobre o negócio: o que vem depois da linha \"INSTRUÇÕES PARA A PESSOA\" do texto (onde gravar, o que mostrar, a cena, o ritmo de corte, os recursos, o áudio, o que aparece na imagem de cada capítulo) e qualquer ordem no imperativo em qualquer lugar (\"mostre\", \"coloque na tela\", \"grave\", \"filme\", \"aponte\") dizem o que a pessoa vai fazer, não o que o negócio é, tem ou fez. Você não confere essa parte contra as FONTES e nunca reprova por fato por causa dela, mesmo que a foto, o objeto ou a cena citados não apareçam nas fontes: é a pessoa quem decide se tem e se grava. Um número que está nas FONTES, escrito de qualquer jeito (\"R$ 180\", \"cento e oitenta reais\"), e repetido com um espaço marcado entre colchetes ao lado (a condição, o prazo, o detalhe que a pessoa completa: \"custa cento e oitenta reais [espaço para a pessoa completar]\") não é fato novo: o número é o da fonte e o espaço é de quem grava; não reprove por \"condição não dita\". DEDUÇÃO DIRETA e CONHECIMENTO GERAL DO PRODUTO OU DO SERVIÇO também não são fato inventado: a consequência óbvia de um fato do perfil (o perfil diz que o cliente mora em apartamento, sem quintal; \"quem mora em apartamento sem quintal precisa resolver a mancha ali mesmo\" é a consequência, não um fato novo) e o funcionamento geral desse tipo de produto ou serviço (\"o tempo que o produto fica agindo no tecido\", \"a anestesia leva uns minutos para pegar\") são do ramo, não da fonte. Continuam sendo fato, e reprovam: número, prazo ou resultado prometido ou medido que as fontes não trazem (\"tira 100% da mancha\", \"seca em duas horas\", \"em dez minutos\"), cliente ou caso, nome de produto, de marca ou de ingrediente, e prática ou diferencial do negócio (\"damos 30 dias de garantia\"). Um espaço marcado entre colchetes para a pessoa preencher (\"[diga aqui onde você está]\", ou o marcador \"[espaço para a pessoa completar]\") não é fato, é o " +
  "certo quando a fonte não traz a informação. O CASO DA MARCA RECONTADO COM OUTRAS PALAVRAS também não é fato novo: se a ficha ou as fontes trazem o cliente, a cena, a dúvida ou o número, e o texto os conta de outro jeito, na mesma situação e com os mesmos elementos, é paráfrase e APROVA; reprove só o elemento que a fonte não tem (um número, um nome, um desfecho ou um prazo que ela não traz). NA DÚVIDA, APROVE. Só reprove por fato quando você consegue apontar o fato específico E afirmar que nada nas fontes o sustenta; nesse caso " +
  "preencha fatoEspecifico com o fato, fonteMaisProxima com a frase das fontes mais próxima dele (ou \"nenhuma\") e o motivo em uma frase. " +
  "Preencha também soPorFato: true só quando a única razão para reprovar é um fato que as fontes não trazem; se houver qualquer outra razão (tom, proibição, ataque, promessa), soPorFato é false.\n" +
  "  Exemplos que APROVAM: as fontes dizem \"R$ 89\" e o texto diz \"89 reais\"; as fontes dizem \"bairro Vila Sorriso, São Paulo\" e o texto diz \"a clínica fica na Vila Sorriso\"; o texto diz " +
  "\"esfregar a mancha espalha a gordura\" (conhecimento do ofício); o momento diz \"no carro, parado no sinal\" e o texto manda \"gravar parado no sinal ou estacionado\" (instrução de gravação); " +
  "o tema é \"o sofá da cliente de ontem\" e o texto diz \"o sofá da cliente de ontem\"; o tema é \"o erro que apareceu em todo vídeo da semana\" e o texto diz \"você viu esse erro em vídeo atrás de " +
  "vídeo\" (repetição ou paráfrase do tema); o cliente pediu para comunicar \"o horário mudou\" e o texto diz que o horário mudou (a frase que ele pediu para falar); o perfil diz \"nunca promete resultado que não pode cumprir\" e o texto diz " +
  "\"eu nunca prometo resultado\"; o perfil traz \"Frase que fala: aqui a gente aplica igual fábrica, sem bolha\" e o texto diz essa frase (frase do cliente que está no perfil); o texto diz \"sempre faço " +
  "[conte aqui como você faz isso]\" (o espaço marcado entre colchetes não afirma nada); o texto pergunta \"qual dura mais, o produto A ou o B?\" (pergunta, não afirmação); o perfil traz \"Medos do cliente: já mandou fazer em outro lugar e o sofá ficou manchado\" e o texto diz \"você já mandou lavar uma vez e o sofá voltou manchado?\" (o medo do perfil dito ao público); o texto diz \"então [espaço para a pessoa completar]\" (espaço marcado); as fontes dizem \"sofá de 3 lugares por R$ 180\" e o texto diz \"o sofá de três lugares custa cento e oitenta reais [espaço para a pessoa completar]\" (o número é o da fonte, o espaço é de quem grava); o texto manda \"mostre na tela a foto de duas figuras conhecidas\" e as fontes não trazem nada sobre figuras nem fotos (ordem à pessoa, não afirmação sobre o negócio); o perfil traz \"Medos do cliente: já mandou fazer em outro lugar e o sofá ficou manchado\" e o texto afirma ao público \"você já mandou lavar o sofá uma vez e ele voltou manchado\" (fala com quem assiste, não é caso da pessoa); o perfil traz \"Cliente ideal: mora em apartamento, sem quintal\" e o texto diz \"quem mora em apartamento sem quintal precisa resolver a mancha ali mesmo\" (consequência direta do perfil); o texto diz \"o produto precisa de um tempo agindo no tecido\" (funcionamento geral do produto).\n" +
  "  Exemplos que REPROVAM, quando as fontes não os trazem: \"o Uli está aqui do meu lado com a mochila nas costas\"; \"numa mesa de hotel com café já frio\"; \"um país quase caiu do roteiro " +
  "porque a feira repetia o que vejo no Brasil\"; \"uma parada ganhou dois dias a mais por causa da fábrica\"; \"testo antes de entrar no kit\" ou \"na nossa loja\" (prática ou loja que o " +
  "perfil não traz); com o mesmo medo no perfil, \"um cliente meu, na semana passada, mandou lavar em outro lugar e o sofá voltou manchado\" (caso específico contado como acontecido); \"eu já mandei lavar o sofá e ele voltou manchado, por isso criei o meu método\" ou \"ontem uma cliente me contou\" (caso da própria pessoa ou de um cliente que o perfil não traz); \"o produto tira 100% da mancha em dez minutos\" e \"damos 30 dias de garantia\" quando as fontes não trazem esse número, esse resultado nem essa garantia (número, resultado e prática do negócio que o perfil não traz);"

/**
 * 1.10.0 (`R-COPY-27`): o teste "serve para qualquer ramo?". Só no gênero roteiro e só com fontes (sem elas não há como saber o que é específico desta marca). Exportado para o teste conferir o texto.
 */
export const CRITERIO_RAMO =
  "\n- o título e o gancho têm pelo menos UM elemento que só existe nesta marca ou neste ramo: o serviço, o lugar, o público, um fato ou um nome que as FONTES trazem. Teste: troque o ramo " +
  "(dentista por pizzaria, loja de roupa por oficina) e leia de novo; se o título e o gancho continuam verdadeiros e fazem sentido sem mudar mais nada, servem para qualquer página e REPROVAM, " +
  "com o motivo \"serve para qualquer ramo\" e o que faltou (o serviço, o lugar, o público ou o fato). NA DÚVIDA, APROVE: um título curto que cita o assunto do tema, o produto, o serviço ou o bairro " +
  "já passa. Só reprove quando tiver certeza de que nada ali é desta marca nem deste ramo.\n" +
  "  Exemplo que REPROVA: \"Você não vai acreditar no que acontece quando você começa a cuidar de si\" (serve para qualquer ramo). Exemplos que APROVAM: \"Mancha de vinho no sofá de linho: o que não fazer\" " +
  "(o serviço e o material), \"Clareamento em Campinas: quanto custa de verdade\" (o serviço e o lugar).";

/** O que o verificador lê no lugar do que está entre colchetes (1.8.2). */
export const MARCADOR_DE_ESPACO = "[espaço para a pessoa completar]";

/** Tamanho máximo do que um colchete esconde do verificador: um espaço para preencher é curto; um colchete longo seria um jeito de esconder um parágrafo de fato inventado, então fica à vista. */
const MAXIMO_DENTRO_DO_COLCHETE = 200;
const ENTRE_COLCHETES = new RegExp(`\\[[^\\[\\]]{0,${MAXIMO_DENTRO_DO_COLCHETE}}\\]`, "g");

/**
 * 1.8.2: troca cada espaço marcado entre colchetes ("[conte aqui como você faz isso]") por um marcador neutro antes de o texto ir ao verificador. O que a pessoa vai escrever ali é dela, nunca
 * fato que o roteiro afirma, e o modelo barato lia a instrução dentro do colchete como prática inventada. Só o que está DENTRO do colchete some; tudo fora dele segue inteiro, então um fato
 * inventado fora dos colchetes continua à vista. Pura; as conferências locais (travessão, emoji, proibição) seguem lendo o texto original.
 */
export function neutralizarColchetes(texto: string): string {
  return texto.replace(ENTRE_COLCHETES, MARCADOR_DE_ESPACO);
}

/** A linha que abre o bloco das instruções no texto a conferir (1.9.0); o critério de fato (`CRITERIO_FATOS`) e o simulador (`mock.ts`) a reconhecem pelo começo, "INSTRUÇÕES PARA A PESSOA". */
export const TITULO_DAS_INSTRUCOES = "INSTRUÇÕES PARA A PESSOA (gravação e edição: dizem o que ela vai fazer, não afirmam nada sobre o negócio):";

/**
 * 1.9.0: os campos do roteiro que são ordem à pessoa (onde gravar, o ritmo de corte, os recursos, o áudio, o que olhar na referência, a cena, o que mostrar em cada cartão, o que aparece na imagem e como
 * editar cada capítulo). Os nomes vêm de `extrairCamposRoteiro` e `camposDoRoteiroLongo`. De fora ficam os campos que o público lê ou ouve (título, gancho, corpo, fechamento, chamada final, fala do
 * cartão, texto na tela, legenda, miniatura, tema curto) e o "por que assim": um fato inventado ali continua à vista.
 */
const CAMPOS_DE_INSTRUCAO = /^(ondeGravar|ritmoDeCorte|audio|referenciaOQueOlhar|recurso\d+|cena\d+|cartao\d+Mostrar|capitulo\d+(NaImagem|ComoEditar))$/;

export function ehCampoDeInstrucao(nome: string): boolean {
  return CAMPOS_DE_INSTRUCAO.test(nome);
}

/**
 * O texto que vai ao `verificarTexto`. Sem fontes (a conferência de fato desligada), é o de sempre: os campos um por linha. Com fontes, o que o público ouve ou lê vem primeiro e as instruções
 * para a pessoa vêm depois, sob `TITULO_DAS_INSTRUCOES`: o critério manda nunca conferir essa parte como fato (uma ordem como "mostre a foto de X" diz o que a pessoa vai fazer, não o que o negócio
 * tem). Exportada para a produção e para os scripts de avaliação montarem o texto do mesmo jeito.
 */
export function montarTextoParaConferir(campos: Record<string, string>, comFontes: boolean): string {
  if (!comFontes) return Object.values(campos).join("\n");
  const entradas = Object.entries(campos);
  const falas = entradas.filter(([nome]) => !ehCampoDeInstrucao(nome)).map(([, valor]) => valor);
  const instrucoes = entradas.filter(([nome]) => ehCampoDeInstrucao(nome)).map(([, valor]) => valor);
  if (instrucoes.length === 0) return falas.join("\n");
  return [...falas, "", TITULO_DAS_INSTRUCOES, ...instrucoes].join("\n");
}

/** O critério da proibição, como sempre: o texto nunca fere o que o cliente listou no briefing. */
export const CRITERIO_PROIBICAO = "nenhuma proibição que o cliente listou no briefing foi ferida.";

/**
 * O critério quando o TEMA é da própria pessoa (Tema livre: a avaliação do tema e o roteiro que sai dele; decisão do Gustavo em 22/10/2026). As proibições do briefing são preferências dela: viram aviso
 * escrito no texto ("este tema esbarra no que você disse no briefing") e nunca reprovam. Só continuam barrando as regras de conformidade (atacar ou ofender gente, prometer o que não pode cumprir,
 * calão), que valem para qualquer tema. Exportado para o teste conferir.
 */
export const CRITERIO_PROIBICAO_COMO_AVISO =
  "o tema foi escolhido pela própria pessoa, então as proibições do briefing são preferências dela, não motivo de reprovação: citar ou tratar o assunto de uma proibição, dizer que o tema esbarra nela, " +
  "ou escrever sobre ele com cuidado nunca reprova, e nunca fere a proibição. Por este item, reprove só se o texto atacar ou ofender uma pessoa, um candidato, um partido, um concorrente ou um grupo, prometer " +
  "resultado que não pode cumprir ou tiver palavrão.";

/**
 * 1.13.0 (E76 PR 3): a marca que fala com mais de um país e escolheu escrever também em outro idioma. Exportado para o teste conferir o texto;
 * só entra com `variosIdiomas`, e sem ele o sistema é o da 1.12.0, palavra por palavra.
 */
export const CRITERIO_VARIOS_IDIOMAS =
  "\n- o texto pode ter trechos em inglês ou em espanhol, ou ser todo num desses idiomas: a marca fala com público em mais de um país e escolheu assim. O idioma, sozinho, " +
  "nunca é motivo de reprovação; confira o tom, os fatos e as proibições em qualquer idioma.";

export function montarSistemaEstavel(genero: GeneroTexto = "padrao", comFontes = false, proibicaoEhAviso = false, variosIdiomas = false): string {
  return `Você confere um texto que vai para a tela de um dono de pequeno negócio. Aprove só
se:
- o tom é direto, calmo e de parceiro, sem exclamação e sem entusiasmo forçado;
- ${CRITERIO_TOM[genero]}${comFontes ? CRITERIO_FATOS : ""}${genero === "roteiro" && comFontes ? CRITERIO_RAMO : ""}${variosIdiomas ? CRITERIO_VARIOS_IDIOMAS : ""}
- ${proibicaoEhAviso ? CRITERIO_PROIBICAO_COMO_AVISO : CRITERIO_PROIBICAO}
${CONTEXTO_GENERO[genero] ?? ""}
Reprove e diga o motivo em uma frase, sem travessão, quando alguma dessas coisas falhar.
Não repita o texto inteiro na resposta, só o motivo.

Escreva em português do Brasil, com acentuação correta.`;
}

/**
 * As fontes sem a linha das proibições do perfil ("Nunca diria ou faria: ...", de `formatarPerfilCompilado`), para o tema da própria pessoa: lá a proibição é aviso, e a linha nas fontes bastava
 * para o modelo barato reprovar por ela (prova com chave de 22/10/2026). O resto das fontes fica igual.
 */
export function fontesSemProibicoes(fontes: string): string {
  return fontes
    .split("\n")
    .filter((linha) => !linha.trimStart().startsWith("Nunca diria ou faria:"))
    .join("\n");
}

export function montarEntrada(dados: { texto: string; proibicoes: string[]; fontes?: string }): string {
  const listaProibicoes =
    dados.proibicoes.length > 0 ? dados.proibicoes.join("; ") : "nenhuma proibicao registrada";
  const blocoFontes = dados.fontes ? `\n\nFONTES (tudo o que foi dito ou escrito para este texto; só isto vale como fato):\n${dados.fontes}` : "";

  // 1.8.2: com a conferência de fatos (com fontes), o espaço marcado entre colchetes chega como um marcador neutro; vale para a produção e para os scripts de avaliação, que montam a entrada aqui.
  const texto = dados.fontes ? neutralizarColchetes(dados.texto) : dados.texto;

  return `Texto a conferir:\n${texto}\n\nProibicoes do cliente: ${listaProibicoes}${blocoFontes}`;
}


const PALAVRAS_SEM_PESO = new Set(["para", "como", "mais", "mas", "com", "uma", "uns", "umas", "que", "por", "dos", "das", "nos", "nas", "sua", "seu", "isso", "esse", "essa", "esta", "este", "muito", "ainda", "porque", "quando", "onde", "pela", "pelo", "entre", "sobre", "depois", "antes", "tambem", "aqui", "tudo", "cada", "ficou", "esta", "quis", "saber", "dava", "davam", "podia", "pode", "queria", "estava", "tinha", "hora", "horas"]);

function normalizarParaComparar(texto: string): string {
  return texto
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(/[^a-z0-9 ]+/g, " ")
    .replace(/ +/g, " ")
    .trim();
}

/**
 * As palavras de peso (4 letras ou mais, fora as de ligação) reduzidas aos 5 primeiros caracteres, para "atendeu" e "atendimento" valerem o mesmo. `ignorar` são PALAVRAS INTEIRAS já normalizadas que não
 * entram na conta (T12b): nunca por prefixo, senão "proprietário" sumiria junto com "próprio".
 */
function raizesDeConteudo(texto: string, ignorar: ReadonlySet<string> = new Set()): string[] {
  return normalizarParaComparar(texto)
    .split(" ")
    .filter((p) => p.length >= 4 && !PALAVRAS_SEM_PESO.has(p) && !ignorar.has(p) && !/^[0-9]+$/.test(p))
    .map((p) => p.slice(0, 5));
}

const NUMEROS_POR_EXTENSO = new Set(["dois", "duas", "tres", "quatro", "cinco", "seis", "sete", "oito", "nove", "dez", "onze", "doze", "treze", "quatorze", "quinze", "dezesseis", "dezessete", "dezoito", "dezenove", "vinte", "trinta", "cem", "mil", "meia"]);
const QUANTIFICADORES = new Set(["um", "uma", "alguns", "algumas", "poucos", "poucas", "varios", "varias"]);
const UNIDADES_DE_PRAZO = new Set(["hora", "horas", "dia", "dias", "semana", "semanas", "mes", "meses", "ano", "anos"]);
const RESULTADO_OU_PROMESSA = /(^| )(cura|curou|curad[oa]s?|curam|garantia|garante|garantid[oa]|sem dor|resultado|resultados|definitiv[oa]|para sempre|nunca mais)( |$)/g;

const raizDaUnidade = (u: string): string => (u === "meses" ? "mes" : u.replace(/s$/, ""));

/**
 * Os acréscimos que a conferência de raízes não vê (1.11.0, revisão da Central): número por extenso ("duas semanas"), unidade de prazo e palavra de resultado ou de promessa que o fato traz e as fontes não. Devolve true
 * quando o fato acrescenta algo assim. "um/uma" só contam antes de unidade de prazo; "hora" e "dia" só contam depois de número, quantificador ou "em/após/durante/por/dentro de/depois de" ("na hora de comer" não é prazo).
 */
function acrescentaPrazoOuResultado(fatoNormalizado: string, baseNormalizada: string): boolean {
  const palavrasDaBase = new Set(baseNormalizada.split(" "));
  const t = fatoNormalizado.split(" ");
  for (let i = 0; i < t.length; i++) {
    if (NUMEROS_POR_EXTENSO.has(t[i]) && !palavrasDaBase.has(t[i])) return true;
    if (!UNIDADES_DE_PRAZO.has(t[i])) continue;
    const anterior = t[i - 1] ?? "";
    const antes = t[i - 2] ?? "";
    const comoPrazo = NUMEROS_POR_EXTENSO.has(anterior) || QUANTIFICADORES.has(anterior) || ["em", "apos", "durante", "por"].includes(anterior) || (anterior === "de" && ["dentro", "depois"].includes(antes));
    if (!comoPrazo) continue;
    if (QUANTIFICADORES.has(anterior) && !palavrasDaBase.has(anterior)) return true;
    const raiz = raizDaUnidade(t[i]);
    if (![...palavrasDaBase].some((p) => UNIDADES_DE_PRAZO.has(p) && raizDaUnidade(p) === raiz)) return true;
  }
  for (const m of ` ${fatoNormalizado} `.matchAll(RESULTADO_OU_PROMESSA)) {
    if (!` ${baseNormalizada} `.includes(` ${m[2]} `)) return true;
  }
  return false;
}

/**
 * As palavras de moldura que o verificador usa para descrever "o produto da marca" (T12): elas não são elemento novo do fato. Só a palavra inteira (T12b): "especialista", "proprietário" e "produção"
 * são afirmações que a pessoa não fez e continuam contando.
 */
const PALAVRAS_DE_MOLDURA = new Set(["produto", "produtos", "servico", "servicos", "marca", "especifico", "especifica", "proprio", "propria"]);

/**
 * T12 (prova com a IA real de 15/12/2026, caso 8) e T12b: o nome da marca, passado pelo chamador (`nomesDaMarca[0]`, que é `clientes.nome`), não é elemento novo do fato ("Dr.Wash" em "kit multiuso da Dr.Wash"). Um
 * concorrente citado no perfil, uma cidade ou um mês, mesmo presentes nas fontes, continuam sendo elemento novo. Sai do fato só o trecho que é o nome INTEIRO, em sequência (1.17.0); quem decide se vale tirá-lo é
 * `fatoApoiadoPelasFontes`. Pura.
 */
function semONomeDaMarca(fato: string, nomesDaMarca: readonly string[]): string {
  const nome = normalizarParaComparar(nomesDaMarca[0] ?? "");
  const normal = normalizarParaComparar(fato);
  if (!nome) return normal;
  return ` ${normal} `.split(` ${nome} `).join(" ").trim();
}

/**
 * 1.11.0: o verificador reprovou por fato, mas o caso pode ser a paráfrase de algo que as fontes trazem. Só é apoiado quando: a frase que ele mesmo cita como fonte mais próxima existe de fato nas fontes
 * (nada de "nenhuma" nem de frase inventada); o fato repete pelo menos 60% do peso dessa frase (raízes das palavras) e traz no máximo UMA raiz de peso que a frase não tem (o acréscimo de um elemento novo
 * inteiro não passa); todo número do fato aparece nas fontes; e o fato não acrescenta prazo nem resultado ou promessa (`acrescentaPrazoOuResultado`). Pura.
 */
export function fatoApoiadoPelasFontes(fatoEspecifico: string | null, fonteMaisProxima: string | null, fontes: string | undefined, nomesDaMarca: readonly string[] = []): boolean {
  if (!fatoEspecifico || !fonteMaisProxima || !fontes) return false;
  const frase = normalizarParaComparar(fonteMaisProxima);
  if (frase.length < 12 || frase === "nenhuma") return false;
  const base = normalizarParaComparar(fontes);
  if (!base.includes(frase)) return false;
  const numeros = fatoEspecifico.match(/[0-9]+/g) ?? [];
  if (numeros.some((n) => !base.includes(n))) return false;
  if (acrescentaPrazoOuResultado(normalizarParaComparar(fatoEspecifico), base)) return false;
  const raizesDaFrase = new Set(raizesDeConteudo(fonteMaisProxima));
  // T12: a moldura ("produto", "marca", "específico", palavra inteira) não conta como elemento novo. `novasAceitas` é a folga de raízes que a frase não tem.
  const passa = (fato: string, novasAceitas: number): boolean => {
    const raizes = [...new Set(raizesDeConteudo(fato, PALAVRAS_DE_MOLDURA))];
    const cobertas = raizes.filter((r) => raizesDaFrase.has(r)).length;
    return raizes.length > 0 && raizes.length - cobertas <= novasAceitas && cobertas / raizes.length >= 0.6;
  };
  // 1.18.0: primeiro a conta de sempre, com o nome contando como qualquer palavra. O nome só é tirado se ela falhar e o fato trouxer o nome inteiro, e então sem a folga de uma raiz nova: o nome nunca soma com a folga.
  if (passa(fatoEspecifico, 1)) return true;
  const semNome = semONomeDaMarca(fatoEspecifico, nomesDaMarca);
  if (semNome === normalizarParaComparar(fatoEspecifico)) return false;
  // Um nome que é também produto do `oQueVende` e que a frase não traz não é isento ("Implante Total" não deixa trocar dois produtos); comparado por raiz, não por palavra.
  const raizesDoQueVende = new Set(raizesDeConteudo(nomesDaMarca.slice(1).join(" ")));
  const produtosNoNome = raizesDeConteudo(nomesDaMarca[0] ?? "").filter((r) => raizesDoQueVende.has(r) && !raizesDaFrase.has(r)).length;
  return produtosNoNome === 0 && passa(semNome, 0);
}
