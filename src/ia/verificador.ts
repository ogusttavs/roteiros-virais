/**
 * Verificador em duas camadas (plano de execucao, etapa 4): checagens
 * locais primeiro (travessao, emoji, jargao, proibicoes do briefing, ids de
 * evidencia quando exigidos), depois a tarefa barata verificarTexto.
 * Reprovou, refaz uma vez com o motivo anexado a entrada; reprovou de novo,
 * ErroIA nomeado. As duas tentativas ficam registradas em geracoes_ia.
 */
import type { CartaoStory, EstiloRoteiro, Ficha, FormatoRoteiro, TipoAbertura } from "@/db/schema";
import { logger } from "@/lib/log";
import { PALAVRAS_VAZIAS } from "@/lib/palavras-vazias";
import { EMOJI, encontrarJargaoDoMotor, encontrarProblemas, MOTIVO_EMOJI, MOTIVO_TRAVESSAO } from "@/lib/regras-de-texto";
import { dadosForaDasFontes } from "@/servicos/conferencia-da-pesquisa";

import { gerarEstruturado, type ParametrosGeracao } from "./cliente";
import { ErroReprovadoDuasVezes } from "./erro";
import { acharCitacaoDeComentarios, frasesQueAparecem } from "./falas-da-marca";
import { NUMEROS_REGRAS_STORY } from "./prompts/regras-formato";
import * as repararFato from "./prompts/repararFato";
import type { InstrucaoAbertura } from "./prompts/roteiro";
import * as verificarTexto from "./prompts/verificarTexto";
import type { GeneroTexto } from "./prompts/verificarTexto";
import { registrarGeracao } from "./registro";

/**
 * A nota do tema (06/10/2026, achado do Gustavo): a justificativa citava ids internos de vídeo ("o 109181 do Luan Santana") na tela. Um número solto de cinco dígitos ou mais não é um
 * dado que a pessoa entenda; o vídeo se refere pela conta e pelo assunto. Números com separador ("45.000") e anos nunca casam. Devolve o primeiro achado, ou nulo.
 */
export function acharIdSolto(texto: string): string | null {
  return /(?<![\d.,])\d{5,}(?!\d)/.exec(texto)?.[0] ?? null;
}

const SUBSTANTIVOS_DA_PESSOA =
  "experiencia|perfil|autoridade|tom|briefing|negocio|marca|publico|cliente|jeito|estilo|historia|rotina|produto|servico|audiencia|canal|conta|objetivo|nicho|setor|equipe|loja|empresa|trabalho|fala";
const TERCEIRA_PESSOA = new RegExp(
  [
    // "ele quer ficar conhecido", "ela se posiciona".
    String.raw`\b(ele|ela)\s+(quer|precisa|fez|se|usa|fala|disse|prefere|gosta|trabalha|vende|atende|ja\s+fez|nao\s+quer)\b`,
    // "a experiência dele", "o tom dela".
    String.raw`\b(${SUBSTANTIVOS_DA_PESSOA})s?\s+(dele|dela)\b`,
    // "este cliente quer", "a pessoa precisa".
    String.raw`\b(este|esse|o|um)\s+cliente\s+(quer|e|esta|ja|tem|precisa|se|pode|vai|usa|fala|disse|prefere|gosta|vende|atende)\b`,
    String.raw`\b(a|esta|essa)\s+pessoa\s+(quer|esta|ja|tem|precisa|se|pode|vai|usa|fala|disse|prefere|gosta|vende|atende)\b`,
  ].join('|'),
);

/** A nota do tema fala com a pessoa em segunda pessoa ("você", "seu"); terceira ("ele quer", "a experiência dele", "o cliente tem") reprova. Devolve o trecho, ou nulo. */
export function acharTerceiraPessoa(texto: string): string | null {
  return TERCEIRA_PESSOA.exec(normalizar(texto))?.[0] ?? null;
}

export type ResultadoVerificacaoLocal = {
  aprovado: boolean;
  motivos: string[];
};

/**
 * E49 PR 1, a ficha "Que guardem para depois": o corpo precisa ter algo para usar mais tarde, em passos numerados ou na ordem, uma lista com contagem, uma receita ou um modelo
 * para copiar. Heurística de texto de propósito (o que ela não pega fica para a revisão com a chave real): procura os sinais mais comuns e só reprova quando não há nenhum.
 */
export function temAlgoParaGuardar(corpo: string): boolean {
  const t = corpo
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase();
  // Passos numerados: o 1 e o 2 (um "R$ 2.500" ou um "em 3. Depois" sozinhos não bastam).
  if (/(^|[^\d.,$])1\s*[.):-]\s*\S[\s\S]*?(^|[^\d.,$])2\s*[.):-]\s*\S/.test(t)) return true;
  // Marcadores de lista com dois números diferentes de 1 a 9, em qualquer formato ("1.", "2)", "3 -", "4:", "5º", em negrito ou entre parênteses), sem exigir que sejam o 1 e o 2 nem que venham em
  // sequência: o falso positivo do caso 15 do golden set ("cinco coisas", corpo com lista numerada de 1 a 5, reprovado como "sem lista"). Dinheiro ("R$ 2.500") e decimais não contam.
  const marcadores = new Set<string>();
  for (const m of t.matchAll(/(?:^|[\s*_(>])([1-9])(?:\s*[.):\-]|[oa]\b|[ºª°])\s*(?=\S)/g)) {
    const depois = t.slice((m.index ?? 0) + m[0].length - 1, (m.index ?? 0) + m[0].length + 2);
    if (/^\d/.test(depois) || /^[.,]\d/.test(depois)) continue;
    marcadores.add(m[1]);
  }
  if (marcadores.size >= 2) return true;
  // "Passo 1", "etapa 1", "dica 1", "erro 1", "coisa 1", "número 1", "1o passo", "passo a passo".
  if (/\b(passo|etapa|dica|erro|coisa|item|motivo|jeito|forma|cuidado|truque|mito|sinal|regra|numero)\s*(1|um)\b|\b1(o|a)?\s*(passo|etapa|dica)\b|\bpasso a passo\b|\bprimeiro passo\b/.test(t)) return true;
  // Contagem falada ("um: a esponja. dois: o pano."): dois números por extenso em marcador, no começo de frase.
  if (/(^|[.!?\n]\s*)(um|uma)\s*[:,]\s*\S[\s\S]*?(^|[.!?\n]\s*)(dois|duas)\s*[:,]\s*\S/.test(t)) return true;
  // Lista em tópicos: três linhas ou mais começando com marcador.
  if ((t.match(/^\s*[-*•]\s+\S/gm) ?? []).length >= 3) return true;
  // Na ordem, escrito: pelo menos dois marcadores de ordem diferentes ("primeiro ... depois ... por fim"), ou a ordem dita ("nessa ordem").
  if (/\b(nessa|nesta|na|essa|esta) ordem\b|\bordem certa\b/.test(t)) return true;
  const ordem = ["primeiro", "primeira", "segundo", "segunda", "terceiro", "terceira", "depois", "em seguida", "por fim", "por ultimo", "no final"].filter((m) => new RegExp(String.raw`\b${m}\b`).test(t));
  if (ordem.length >= 2) return true;
  // Lista anunciada com contagem: "dois erros", "oito jeitos", "5 dicas", "tres cuidados".
  if (
    /\b(dois|duas|tres|quatro|cinco|seis|sete|oito|nove|dez|[2-9]|10)\s+(dicas?|passos?|erros?|jeitos?|formas?|maneiras?|coisas?|itens?|truques?|motivos?|sinais?|ingredientes?|etapas?|regras?|habitos?|cuidados?|produtos?|perguntas?|mitos?|segredos?|razoes|ideias?|opcoes|exemplos?|situacoes|mudancas?)\b/.test(t)
  ) {
    return true;
  }
  // Três verbos seguidos no imperativo, em sequência ("lava, enxagua e seca"): uma sequência de ações para repetir.
  if (/\b[a-z]{3,}(a|e|i)\s*,\s*[a-z]{3,}(a|e|i)\s+e\s+[a-z]{3,}(a|e|i)\b/.test(t) && /\b(ordem|depois|sequencia|assim)\b/.test(t)) return true;
  // Algo para copiar.
  if (/\b(modelo pronto|copia e cola|copie e cole|prompt pronto)\b/.test(t)) return true;
  return false;
}

/**
 * So checagem local, sem chamada de IA: pura, facil de testar. Uma
 * proibicao e considerada ferida quando a frase inteira (sem acento,
 * minuscula) aparece dentro do texto gerado; e uma checagem simples de
 * proposito, o que ela nao pega fica para a tarefa verificarTexto.
 */
export function verificarLocalmente(
  campos: Record<string, string>,
  opcoes: {
    proibicoes?: string[];
    evidencias?: number[];
    exigeEvidencia?: boolean;
    /**
     * Os ids que de fato entraram na entrada (revisao do PR #17, etapa 11):
     * sem isto, o verificador so conferia se a lista de evidencias citadas
     * nao estava vazia, nunca se os ids citados eram reais. Na rodada com
     * chave real o modelo inventou ids (a segunda tentativa, depois de
     * reprovado por "sem evidencia", preferiu inventar a admitir que nao
     * tinha nenhuma). Quando informado, todo id citado que nao esta aqui
     * reprova a geracao.
     */
    evidenciasFornecidas?: number[];
    /**
     * O gancho dos roteiros recentes do mesmo cliente (achado do primeiro
     * uso no iPad, item 3): segunda camada de defesa, por codigo, alem da
     * instrucao no prompt (mesmo espirito da licao do PR #17, so instrucao
     * no prompt nao bastava). So reprova quando `campos.gancho` existe;
     * tarefas sem esse campo ignoram a checagem mesmo se a lista vier.
     */
    ganchosRecentes?: string[];
    /** A nota do tema (06/10/2026): nenhum campo de texto pode ter um número de identificação solto (cinco dígitos ou mais) nem falar da pessoa em terceira pessoa. */
    semIdInterno?: boolean;
    soSegundaPessoa?: boolean;
    /**
     * A nota do tema (23/10/2026): nenhuma palavra que o motor usa por dentro e o cliente não entende ("banco do setor",
     * "fora da curva", "nicho", "gancho", "elemento que prende", "evidência"; `JARGAO_DO_MOTOR`), além do jargão de sempre.
     */
    semJargaoDoMotor?: boolean;
    /**
     * E76 PR 3: a marca de mais de um país cuja estratégia de idioma põe texto fora do português (`estrategiaTemOutroIdioma`). Um parágrafo em
     * inglês não tem acento e não é erro: ligado, a reprovação de "mais de 200 caracteres sem nenhum acento" não roda. O conjunto fechado
     * "voce/nao/tambem/ja" continua valendo (são palavras do português, e o que ficar em português sai acentuado).
     */
    aceitaTextoSemAcento?: boolean;
    /**
     * V4, item 5, roteiro sem vício: a primeira palavra do gancho (sem
     * acento, minúscula) não pode repetir a de nenhum dos últimos 5
     * roteiros do cliente ("Espera", "Para", "Olha" são o vício que motivou
     * a etapa). Checagem separada da de `ganchosRecentes` acima: aquela
     * compara as seis primeiras palavras contra os roteiros dos últimos 10
     * dias (achado do iPad, um jeito de pegar o mesmo ângulo reaparecendo);
     * esta pega só o tique de abrir sempre pela mesma palavra, mesmo quando
     * o resto do gancho muda, contra os últimos 5 (contagem, não dias).
     */
    ganchosUltimos5?: string[];
    /**
     * V4, item 5: o tipo de abertura que este roteiro declarou usar, e o do
     * roteiro anterior do cliente. Reprova quando são iguais, a menos que
     * `tipoAberturaAnterior` já venha `null` (quem chama zera isso quando o
     * próprio serviço mandou repetir de propósito, `escolherTipoAbertura`
     * "libera o tipo usado há mais tempo" por falta de alternativa: aí não é
     * vício do modelo, é a única opção que a evidência de hoje tinha).
     */
    /** Nulo em Story (V9c): `escolherTipoAbertura` (V4) não se aplica, a checagem abaixo não roda. */
    tipoAberturaAtual?: TipoAbertura | null;
    tipoAberturaAnterior?: TipoAbertura | null;
    /**
     * V5, item 0b (revisão do PR #48): o que `escolherTipoAbertura` de fato
     * instruiu para este roteiro. Reprova quando o serviço instruiu um tipo
     * concreto e o modelo declarou outro, e quando a instrução era livre e o
     * tipo declarado está na lista dos proibidos. Cinto de segurança: na
     * prova com chave real o modelo obedeceu 9 de 9, mas o checo antigo (só
     * contra o roteiro anterior) deixava passar um modelo que ignorasse a
     * instrução e declarasse um tipo qualquer nunca usado antes.
     */
    instrucaoAbertura?: InstrucaoAbertura;
    /**
     * E27, parte 1, item 4: quando o cliente reprovou por "muito longo", a
     * nova versão precisa ficar mais curta que a reprovada. `campos` só tem
     * texto; duração é numérica, por isso entra à parte, já calculada por
     * quem chama.
     */
    duracaoParaMuitoLongo?: { anteriorS: number; novaS: number };
    /**
     * M5b, achado 4 da revisão do motor (01/10/2026): a duração real do roteiro (`duracaoS` da
     * saída) e a faixa de percentis 25 a 75 do modelo do nicho (`ModeloNicho.duracaoTipicaS`,
     * calculada por SQL em `jobs/modelo-nicho.ts`, nunca mais inventada pelo modelo). Fora da
     * faixa, reprova aqui; antes disto o roteiro era só encaixado na faixa depois de escrito
     * (`respeitarDuracaoDoNicho`, removida). Sem faixa (nicho sem modelo ainda, ou sem vídeo com
     * duração gravada o bastante para medir), a checagem não roda, igual a antes.
     */
    duracaoS?: number;
    faixaDuracaoNicho?: { min: number; max: number };
    /**
     * V9a, item 2: com o momento (o gancho precisa nascer da cena que está
     * na frente do celular), as palavras de conteúdo de `onde` e
     * `oQueEstaAcontecendo` (`palavrasDeConteudo`, abaixo). Reprova quando
     * `campos.gancho` existe e nenhuma delas aparece nele; campos.corpo não
     * conta, a regra é sobre os primeiros três segundos.
     */
    palavrasDoMomento?: string[];
    /**
     * V9c, item 3: as checagens conferíveis por código da seção 9.1
     * (`R-IG-STORY-03` a `07`), só quando `formato === "story"`.
     * `porQueAssim` é conferido sempre que vier, mesmo em Reels (vazio lá,
     * a checagem não encontra nada para reprovar).
     */
    formato?: FormatoRoteiro;
    /**
     * M4, item 4: sem fala sempre usa `cartoes` (a mesma estrutura de Story), nos dois formatos;
     * tem prioridade sobre o `formato === "story"` abaixo, que checa fala e figurinha, coisas que
     * não existem aqui. Nenhum `oQueFalar` preenchido, texto na tela dentro do limite, `legenda`
     * presente.
     */
    estilo?: EstiloRoteiro;
    /** E49 PR 1: a ficha do Reels falado; "guardem" exige algo para usar mais tarde no corpo (`temAlgoParaGuardar`). */
    ficha?: Ficha;
    cartoes?: CartaoStory[] | null;
    legenda?: string | null;
    porQueAssim?: { regra: string; motivo: string }[];
    /**
     * R1, item 2: os números válidos para `porQueAssim`, pelo formato e pela rede de verdade deste
     * roteiro (Story sempre usa `R-IG-STORY`; Reels falado usa a rede principal da marca,
     * `regrasDoReels`). Sem valor, usa `R-IG-STORY` (o único conjunto que existia antes da R1).
     */
    numerosRegrasPlataforma?: Set<string>;
    /** R12: reprova a fala que cita número de comentários ou "nos comentários de vídeos" (dado de outras pessoas como se fosse dela). Só roteiro, longo, carrossel e ganchos: o tema do dia diz de onde a dúvida veio. */
    semCitacaoDeComentarios?: boolean;
    /** Achado 2 de 23/12/2026: o que a pessoa escreveu neste pedido; a contagem de comentários que já está nele é dado dela e não reprova (o número que ela não escreveu continua reprovando). */
    pedidoDaPessoa?: readonly (string | null | undefined)[];
    /** R12: frases marcantes dela que já saíram nos roteiros desta semana (`servicos/frases-usadas.ts`): não podem voltar. */
    frasesSemRepetir?: string[];
    /**
     * E54 (parte 2): o roteiro nasceu de uma pesquisa na hora. O texto das fontes dos fatos (as mesmas `fontesDosFatos`: perfil, tema, os dados marcados com o trecho, a posição da pessoa):
     * todo número com cara de dado no roteiro (porcentagem, valor em dinheiro, ano e quantidade de mil para cima) tem de estar escrito lá, com a MESMA unidade e escala, a mesma trava que o
     * motor aplicou ao dado. Sem isto o roteiro reabriria a porta que a pesquisa fechou. Também exige que "o que pode aparecer" (`pesquisaObjecao*`) seja possibilidade e nunca previsão.
     */
    fontesDosNumeros?: string;
    /**
     * V9d, item 1: os valores brutos de `gancho`, `corpo` e `chamadaFinal`, antes do filtro de
     * `extrairCamposRoteiro` (que já tira do `campos` qualquer um vazio ou nulo, em qualquer
     * formato). Sem isto, um roteiro em Reels que saísse com `gancho` nulo (o schema 2.0.0 aceita,
     * pensado para Story) não tinha nenhum campo `campos.gancho` para reprovar, e um roteiro em
     * branco passava. Só confere em `formato === "reels"`; em Story a estrutura é `cartoes`, abaixo.
     */
    narrativa?: { gancho: string | null; corpo: string | null; chamadaFinal: string | null };
  } = {},
): ResultadoVerificacaoLocal {
  const motivos: string[] = [];

  for (const [nomeCampo, valor] of Object.entries(campos)) {
    for (const problema of encontrarProblemas(valor)) {
      motivos.push(`${nomeCampo}: ${problema}`);
    }
    const semAcento = problemaDeAcentuacao(valor, opcoes.aceitaTextoSemAcento);
    if (semAcento) {
      motivos.push(`${nomeCampo}: ${semAcento}`);
    }
    if (opcoes.semJargaoDoMotor) {
      for (const problema of encontrarJargaoDoMotor(valor)) motivos.push(`${nomeCampo}: ${problema}`);
    }
    if (opcoes.semIdInterno) {
      const id = acharIdSolto(valor);
      if (id) motivos.push(`${nomeCampo}: tem um número de identificação solto ("${id}"); refira-se ao vídeo pela conta e pelo assunto, nunca por número`);
    }
    if (opcoes.soSegundaPessoa) {
      const trecho = acharTerceiraPessoa(valor);
      if (trecho) motivos.push(`${nomeCampo}: fala da pessoa em terceira pessoa ("${trecho}"); escreva sempre com "você", "seu" e "sua"`);
    }
  }

  const textoJunto = normalizar(Object.values(campos).join(" "));
  for (const proibicao of opcoes.proibicoes ?? []) {
    if (proibicao.trim() && textoJunto.includes(normalizar(proibicao))) {
      motivos.push(`fere a proibicao do cliente: "${proibicao}"`);
    }
  }

  if (campos.gancho && opcoes.ganchosRecentes && opcoes.ganchosRecentes.length > 0) {
    const inicioNovo = inicioDoGancho(campos.gancho);
    const repeteRecente = opcoes.ganchosRecentes.some(
      (recente) => inicioDoGancho(recente) === inicioNovo,
    );
    if (repeteRecente) {
      motivos.push(
        "gancho: repete ou parafraseia as primeiras palavras de um gancho recente do mesmo cliente",
      );
    }
  }

  if (campos.gancho && opcoes.ganchosUltimos5 && opcoes.ganchosUltimos5.length > 0) {
    const palavraNova = primeiraPalavra(campos.gancho);
    const repetePrimeiraPalavra =
      palavraNova !== "" && opcoes.ganchosUltimos5.some((g) => primeiraPalavra(g) === palavraNova);
    if (repetePrimeiraPalavra) {
      motivos.push(
        `gancho: começa com a mesma primeira palavra ("${palavraNova}") de um dos últimos 5 roteiros do cliente`,
      );
    }
  }

  if (
    opcoes.tipoAberturaAtual &&
    opcoes.tipoAberturaAnterior &&
    opcoes.tipoAberturaAtual === opcoes.tipoAberturaAnterior
  ) {
    motivos.push(
      `tipoAbertura: repete o tipo de abertura do roteiro anterior ("${opcoes.tipoAberturaAtual}")`,
    );
  }

  if (opcoes.tipoAberturaAtual && opcoes.instrucaoAbertura) {
    const instrucao = opcoes.instrucaoAbertura;
    if (instrucao.tipo !== null && opcoes.tipoAberturaAtual !== instrucao.tipo) {
      motivos.push(
        `tipoAbertura: o serviço instruiu "${instrucao.tipo}" e o modelo declarou "${opcoes.tipoAberturaAtual}"`,
      );
    } else if (
      instrucao.tipo === null &&
      instrucao.tiposProibidos.includes(opcoes.tipoAberturaAtual)
    ) {
      motivos.push(
        `tipoAbertura: a instrução era livre, evitando ${instrucao.tiposProibidos.join(", ")}, e o modelo declarou "${opcoes.tipoAberturaAtual}", um dos proibidos`,
      );
    }
  }

  if (campos.gancho && opcoes.palavrasDoMomento && opcoes.palavrasDoMomento.length > 0) {
    const ganchoNormalizado = normalizar(campos.gancho);
    const citaAlguma = opcoes.palavrasDoMomento.some((palavra) =>
      ganchoNormalizado.includes(palavra),
    );
    if (!citaAlguma) {
      motivos.push(
        "gancho: não cita nenhum elemento concreto do momento descrito (onde ou o que está acontecendo) nos primeiros segundos",
      );
    }
  }

  const evidenciasCitadas = opcoes.evidencias ?? [];

  if (opcoes.exigeEvidencia && evidenciasCitadas.length === 0) {
    motivos.push("sem ids de evidencia, e a tarefa exige evidencia");
  }

  if (
    opcoes.duracaoParaMuitoLongo &&
    opcoes.duracaoParaMuitoLongo.novaS >= opcoes.duracaoParaMuitoLongo.anteriorS
  ) {
    motivos.push(
      `duracao: reprovado por "muito longo" (${opcoes.duracaoParaMuitoLongo.anteriorS}s), mas a nova ` +
        `versao ficou com ${opcoes.duracaoParaMuitoLongo.novaS}s, nao mais curta`,
    );
  }

  if (
    opcoes.duracaoS !== undefined &&
    opcoes.faixaDuracaoNicho &&
    (opcoes.duracaoS < opcoes.faixaDuracaoNicho.min || opcoes.duracaoS > opcoes.faixaDuracaoNicho.max)
  ) {
    motivos.push(
      `duracao: ${opcoes.duracaoS}s fora da faixa tipica do nicho (${opcoes.faixaDuracaoNicho.min}s a ` +
        `${opcoes.faixaDuracaoNicho.max}s, M5b achado 4)`,
    );
  }

  if (opcoes.evidenciasFornecidas) {
    const fornecidas = new Set(opcoes.evidenciasFornecidas);
    const inventadas = evidenciasCitadas.filter((id) => !fornecidas.has(id));
    if (inventadas.length > 0) {
      motivos.push(`cita evidencia que nao foi fornecida: ${inventadas.join(", ")}`);
    }
  }

  if (opcoes.estilo === "sem_fala") {
    if (!opcoes.cartoes || opcoes.cartoes.length === 0) {
      motivos.push("cartoes: nulo ou vazio, um roteiro sem fala precisa de cenas (M4, item 4)");
    } else {
      motivos.push(...verificarCartoesSemFala(opcoes.cartoes, opcoes.legenda));
    }
  } else if (opcoes.formato === "story") {
    if (!opcoes.cartoes || opcoes.cartoes.length === 0) {
      motivos.push("cartoes: nulo ou vazio, um roteiro em story precisa de cartões (V9d, item 1)");
    } else {
      motivos.push(...verificarCartoesStory(opcoes.cartoes));
    }
  }

  if (opcoes.estilo !== "sem_fala" && opcoes.formato === "reels" && opcoes.narrativa) {
    const { gancho, corpo, chamadaFinal } = opcoes.narrativa;
    if (!gancho?.trim()) {
      motivos.push("gancho: nulo ou vazio, um roteiro em reels precisa de gancho (V9d, item 1)");
    }
    if (!corpo?.trim()) {
      motivos.push("corpo: nulo ou vazio, um roteiro em reels precisa de corpo (V9d, item 1)");
    }
    if (!chamadaFinal?.trim()) {
      motivos.push(
        "chamadaFinal: nula ou vazia, um roteiro em reels precisa de chamada final (V9d, item 1)",
      );
    }
    if (opcoes.ficha === "guardem" && corpo?.trim() && !temAlgoParaGuardar(corpo)) {
      motivos.push("corpo: a ficha 'que guardem para depois' pede passo a passo, lista ou algo para copiar, e o corpo nao tem nenhum (E49 PR 1)");
    }
  }

  if (opcoes.semCitacaoDeComentarios || (opcoes.frasesSemRepetir?.length ?? 0) > 0) {
    for (const [nomeCampo, valor] of Object.entries(campos)) {
      // O "por que assim" é explicação para a pessoa, não fala.
      if (nomeCampo.startsWith("porQueAssim")) continue;
      const citacao = opcoes.semCitacaoDeComentarios ? acharCitacaoDeComentarios(valor, opcoes.pedidoDaPessoa) : null;
      if (citacao) {
        motivos.push(`${nomeCampo}: diz "${citacao}", que é de vídeos de outras pessoas, não dado dela; use só a dúvida ou a dor, sem número de comentários, data nem de onde veio`);
      }
      for (const frase of frasesQueAparecem(valor, opcoes.frasesSemRepetir ?? [])) {
        motivos.push(`${nomeCampo}: repete a frase "${frase}", que já saiu num roteiro desta semana; escreva sem ela e sem parecido`);
      }
    }
  }
  if (opcoes.fontesDosNumeros !== undefined) {
    // O que a pesquisa entrega além da fala (ganchos alternativos, objeções, atenção) não passa por aqui: `montarEntregaDaPesquisa` tira, por código, o que falha, e o roteiro não cai por
    // um item secundário. Aqui valem os campos do roteiro de verdade.
    for (const [nomeCampo, valor] of Object.entries(campos)) {
      if (nomeCampo.startsWith("pesquisa")) continue;
      const fora = dadosForaDasFontes(valor, opcoes.fontesDosNumeros);
      if (fora.length > 0) {
        motivos.push(
          `${nomeCampo}: tem ${fora.map((f) => `"${f}"`).join(", ")} que não está nas fontes (os dados da pesquisa, o perfil, o tema); use só os números e as quantidades dos dados, do mesmo jeito, e escreva "por exemplo" no que for exemplo`,
        );
      }
    }
  }

  if (opcoes.porQueAssim && opcoes.porQueAssim.length > 0) {
    const numerosValidos = opcoes.numerosRegrasPlataforma ?? NUMEROS_REGRAS_STORY;
    const invalidas = opcoes.porQueAssim
      .map((item) => item.regra)
      .filter((regra) => !numerosValidos.has(regra));
    if (invalidas.length > 0) {
      motivos.push(`porQueAssim cita regra que nao existe na lista: ${invalidas.join(", ")}`);
    }
  }

  return { aprovado: motivos.length === 0, motivos };
}

function normalizar(texto: string): string {
  return texto.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
}

/**
 * H2, item 2 (achado do Gustavo em 29/09/2026: a análise de uma resposta saiu sem acento
 * nenhum, "voce", "nao", "ja", "tambem", apesar de o prompt pedir acentuação; reproduzido em
 * local com uma resposta do cliente digitada sem acento, o modelo imitou o jeito de escrever
 * dela). A resposta do cliente pode vir sem acento; o texto que a IA escreve para o cliente ler
 * nunca pode. Duas checagens, nunca aplicadas ao que o cliente escreveu (`campos` aqui é sempre
 * saída da IA, nunca entrada: `extrairCampos` de cada tarefa já filtra isso antes de chegar
 * aqui). `voce`/`nao`/`tambem`/`ja` como palavra inteira reprova em qualquer tamanho, sinal
 * forte demais para esperar 200 caracteres; nenhum caractere acentuado só reprova a partir de
 * 200, porque um texto curto pode não ter nenhuma vogal acentuável por acaso.
 *
 * Revisão do PR #83 (achado do Fable): a checagem de palavra inteira reprovava texto legítimo
 * em dois casos. Primeiro, quando a IA cita entre aspas uma frase literal do cliente (a P5 e a
 * P9 pedem isso; a frase do cliente pode vir sem acento, a checagem não sabia separar "a IA
 * escreveu" de "a IA citou"). Segundo, sigla ou nome próprio em maiúsculas ("JA Envelopamentos")
 * batia na mesma palavra por acaso, sem ser o advérbio "já". Duas defesas: tira do texto o que
 * está entre aspas (retas, curvas e simples) antes de testar; e ignora o bater quando a palavra
 * inteira encontrada está toda em maiúsculas (sigla), nunca quando é só a inicial maiúscula
 * (começo de frase, "Ja virou rotina", continua reprovando).
 */
const ENTRE_ASPAS = /"[^"]*"|'[^']*'|“[^”]*”|‘[^’]*’/g;
const PALAVRAS_SEM_ACENTO = /\b(voce|nao|tambem|ja)\b/gi;
const TEM_CARACTERE_ACENTUADO = /[áàâãéèêíïóôõöúüçÁÀÂÃÉÈÊÍÏÓÔÕÖÚÜÇ]/;
const MINIMO_CARACTERES_PARA_EXIGIR_ACENTO = 200;
/**
 * M5b, achado 10: só este motivo (o conjunto fechado de quatro palavras) é corrigível por código
 * de forma determinística (`corrigirMecanicamente`, abaixo); o outro ramo de `problemaDeAcentuacao`
 * ("200 caracteres sem nenhum acento") não diz ONDE falta acento, não dá para corrigir por código.
 */
const MOTIVO_PALAVRA_SEM_ACENTO = 'sem acentuacao: tem "voce", "nao", "tambem" ou "ja" sem o acento (H2, achado de 29/09/2026)';

function temPalavraSemAcento(texto: string): boolean {
  for (const encontrada of texto.matchAll(PALAVRAS_SEM_ACENTO)) {
    const palavra = encontrada[0];
    if (palavra !== palavra.toUpperCase()) return true;
  }
  return false;
}

function problemaDeAcentuacao(texto: string, aceitaTextoSemAcento = false): string | null {
  const semAspas = texto.replace(ENTRE_ASPAS, "");
  // O texto inteiro sem nenhum acento vem ANTES do conjunto fechado de quatro palavras (22/10/2026): com a ordem de antes, um roteiro todo sem acento ("sofa", "eleicao", "entao") que também
  // trazia "voce" ou "nao" só reprovava pelo motivo mecânico, `corrigirMecanicamente` acentuava essas quatro palavras e o texto passava com o resto sem acento. Reprovando pelo motivo que
  // não se corrige por código, a segunda tentativa recebe o motivo certo (ou, na segunda, o ErroIA).
  if (!aceitaTextoSemAcento && semAcentoNenhum(semAspas)) return motivoSemNenhumAcento();
  if (temPalavraSemAcento(semAspas)) {
    return MOTIVO_PALAVRA_SEM_ACENTO;
  }
  return null;
}

function semAcentoNenhum(semAspas: string): boolean {
  return semAspas.length > MINIMO_CARACTERES_PARA_EXIGIR_ACENTO && !TEM_CARACTERE_ACENTUADO.test(semAspas);
}

function motivoSemNenhumAcento(): string {
  return `sem acentuacao: mais de ${MINIMO_CARACTERES_PARA_EXIGIR_ACENTO} caracteres sem nenhum acento (H2, achado de 29/09/2026)`;
}

const PALAVRAS_INICIO_GANCHO = 6;

/** Minusculas, sem acento, sem pontuacao: as seis primeiras palavras, para comparar ganchos entre si. */
function inicioDoGancho(texto: string): string {
  return normalizar(texto)
    .replace(/[^\p{L}\p{N}\s]/gu, "")
    .trim()
    .split(/\s+/)
    .slice(0, PALAVRAS_INICIO_GANCHO)
    .join(" ");
}

/** So a primeira palavra, minuscula, sem acento, sem pontuacao (V4, item 5: o tique de abrir sempre igual). */
function primeiraPalavra(texto: string): string {
  return (
    normalizar(texto)
      .replace(/[^\p{L}\p{N}\s]/gu, "")
      .trim()
      .split(/\s+/)[0] ?? ""
  );
}

/**
 * Palavras curtas ou de ligação demais para contar como "elemento concreto" do momento (V9a,
 * item 2). M5b, achado 6: vem de `PALAVRAS_VAZIAS` (`lib/palavras-vazias.ts`), a mesma lista que
 * `servicos/pesquisa.ts` usa para a evidência do tema e do roteiro, para as duas nunca divergirem;
 * normalizada aqui (sem acento) porque este verificador compara contra `normalizar(texto)`.
 */
const PALAVRAS_PARADA_MOMENTO = new Set([...PALAVRAS_VAZIAS].map((palavra) => normalizar(palavra)));

/**
 * As palavras de conteúdo de um texto (V9a, item 2, verificador local do
 * momento): minúsculas, sem acento, com 4 letras ou mais, fora da lista de
 * parada acima. Pura e exportada para o teste unitário (3 casos: cita, não
 * cita, cita só no corpo) e para `servicos/roteiro.ts` montar
 * `palavrasDoMomento` a partir de `onde` e `oQueEstaAcontecendo`.
 */
export function palavrasDeConteudo(texto: string): string[] {
  const palavras = normalizar(texto)
    .replace(/[^\p{L}\p{N}\s]/gu, "")
    .split(/\s+/)
    .filter((palavra) => palavra.length >= 4 && !PALAVRAS_PARADA_MOMENTO.has(palavra));
  return [...new Set(palavras)];
}

/**
 * 2,5 palavras por segundo, até 60 segundos por story (`R-IG-STORY-03`, decisão do Gustavo em
 * 01/10/2026, E40: era 15s, número nosso sem base; 60 é o teto que a documentação da Central de
 * Ajuda dá, acima disso o aplicativo oferece o cortador).
 */
const PALAVRAS_POR_SEGUNDO_STORY = 2.5;
const SEGUNDOS_MAX_POR_CARTAO = 60;
const PALAVRAS_MAX_POR_CARTAO = Math.floor(PALAVRAS_POR_SEGUNDO_STORY * SEGUNDOS_MAX_POR_CARTAO);

/** Verbo que fecha a conversa no último cartão (`R-IG-STORY-07`): "me chama" e "no direct" contam como duas palavras. */
const VERBOS_RESPOSTA_STORY = ["responde", "vota", "manda", "toca", "chama", "comenta", "conta"];

/**
 * V9d, item 0 (achados do golden set de Stories rodado com chave real depois do ajuste do prompt):
 * "qual dos dois você já usou?" fecha pedindo resposta tanto quanto "vota aqui", mas não usa nenhum
 * verbo da lista acima. Uma pergunta direta no último cartão (termina com "?") também conta como
 * pedir resposta; basta um dos dois sinais (o verbo ou a pergunta) para aprovar. Rodada seguinte do
 * mesmo golden set: "me conta aqui qual é a mancha" também fecha pedindo resposta, e "conta" (de
 * "contar") entrou na lista.
 */
function fechaPedindoResposta(ultimoCartaoFalar: string): boolean {
  return (
    VERBOS_RESPOSTA_STORY.some((verbo) => ultimoCartaoFalar.includes(verbo)) ||
    ultimoCartaoFalar.includes("?")
  );
}

function contarPalavras(texto: string): number {
  return normalizar(texto).trim().split(/\s+/).filter(Boolean).length;
}

/**
 * O que a seção 9.1 marca como "sim" (conferível por código) para Story
 * (V9c, item 3; contagem ajustada na E40): número de stories entre 1 e 5 e
 * até 60 segundos de fala por story (`R-IG-STORY-03`, o schema permite 1 a
 * 5, esta é a segunda camada, mesmo espírito do resto do verificador);
 * algum story com figurinha (`R-IG-STORY-04`); texto na tela em todo story
 * (`R-IG-STORY-05`, já que todo story tem fala, `oQueFalar` é obrigatório
 * no schema); o último story com verbo de resposta e sem "segue"
 * (`R-IG-STORY-01` e `R-IG-STORY-07`; com um story só, ele é o primeiro e o
 * último ao mesmo tempo, e o índice `cartoes.length - 1` já cobre os dois).
 */
function verificarCartoesStory(cartoes: CartaoStory[]): string[] {
  const motivos: string[] = [];

  if (cartoes.length < 1 || cartoes.length > 5) {
    motivos.push(`cartoes: ${cartoes.length} story(ies), a regra R-IG-STORY-03 pede de 1 a 5`);
  }

  cartoes.forEach((cartao, indice) => {
    const palavras = contarPalavras(cartao.oQueFalar);
    if (palavras > PALAVRAS_MAX_POR_CARTAO) {
      motivos.push(
        `cartao ${indice + 1}: ${palavras} palavras passam de ${PALAVRAS_MAX_POR_CARTAO} (R-IG-STORY-03, ate 60s de fala)`,
      );
    }
    if (!cartao.textoNaTela.trim()) {
      motivos.push(`cartao ${indice + 1}: sem texto na tela (R-IG-STORY-05)`);
    }
  });

  const temFigurinha = cartoes.some((cartao) => cartao.figurinha !== "nenhuma");
  if (!temFigurinha) {
    motivos.push("cartoes: nenhum pede interacao por figurinha (R-IG-STORY-04)");
  }

  const ultimo = normalizar(cartoes[cartoes.length - 1]?.oQueFalar ?? "");
  if (/\bsegue\b|\bseguir\b/.test(ultimo)) {
    motivos.push('ultimo cartao: pede para "seguir", quem ve story ja segue (R-IG-STORY-01)');
  }
  if (!fechaPedindoResposta(ultimo)) {
    motivos.push("ultimo cartao: nao fecha pedindo resposta (R-IG-STORY-07)");
  }

  return motivos;
}

/**
 * M4, item 4: "o texto que entra na tela (curto, no máximo 8 palavras por vez)" do prompt é por
 * troca de texto, não por cartão inteiro (um cartão pode trocar o texto mais de uma vez); o teto
 * aqui é generoso o bastante para caber três trocas de 8 palavras num só cartão, sem abrir espaço
 * para um parágrafo inteiro disfarçado de "texto na tela".
 */
const PALAVRAS_MAX_TEXTO_NA_TELA_SEM_FALA = 24;

/**
 * As checagens conferíveis por código do roteiro sem fala (M4, item 4): nenhum cartão com fala
 * preenchida, texto na tela presente e dentro do limite, o que mostrar presente, e a legenda do
 * post presente (o roteiro falado não precisa dela, a chamada final já é fala).
 */
function verificarCartoesSemFala(
  cartoes: CartaoStory[],
  legenda: string | null | undefined,
): string[] {
  const motivos: string[] = [];

  if (cartoes.length < 2 || cartoes.length > 5) {
    motivos.push(`cartoes: ${cartoes.length} cena(s), um roteiro sem fala precisa de 2 a 5`);
  }

  cartoes.forEach((cartao, indice) => {
    if (cartao.oQueFalar.trim()) {
      motivos.push(
        `cena ${indice + 1}: tem fala preenchida, um roteiro sem fala não pode ter fala em bloco nenhum`,
      );
    }
    if (!cartao.oQueMostrar.trim()) {
      motivos.push(`cena ${indice + 1}: sem o que mostrar`);
    }
    if (!cartao.textoNaTela.trim()) {
      motivos.push(`cena ${indice + 1}: sem texto na tela`);
    } else {
      const palavras = contarPalavras(cartao.textoNaTela);
      if (palavras > PALAVRAS_MAX_TEXTO_NA_TELA_SEM_FALA) {
        motivos.push(
          `cena ${indice + 1}: ${palavras} palavras de texto na tela passam de ${PALAVRAS_MAX_TEXTO_NA_TELA_SEM_FALA}`,
        );
      }
    }
  });

  if (!legenda || !legenda.trim()) {
    motivos.push("legenda: nula ou vazia, um roteiro sem fala precisa da legenda do post pronta");
  }

  return motivos;
}

export type ParametrosGeracaoVerificada<T> = ParametrosGeracao<T> & {
  versaoPrompt: string;
  proibicoes?: string[];
  exigeEvidencia?: boolean;
  /** Os ids que entraram na entrada, para o verificador reprovar qualquer id citado fora daqui. */
  evidenciasFornecidas?: number[];
  /** O gancho dos roteiros recentes do mesmo cliente (ver `verificarLocalmente`). */
  ganchosRecentes?: string[];
  /** A nota do tema: sem id solto e só em segunda pessoa (ver `verificarLocalmente`). */
  semIdInterno?: boolean;
  soSegundaPessoa?: boolean;
  /** A nota do tema: sem as palavras do motor ("banco do setor", "fora da curva", "nicho"...; ver `verificarLocalmente`). */
  semJargaoDoMotor?: boolean;
  /**
   * E76 PR 3: a estratégia de idioma da marca põe texto fora do português. A conferência local não reprova o texto longo sem acento (ver
   * `verificarLocalmente`) e o `verificarTexto` ganha o critério de que outro idioma não é motivo de reprovação. Ausente, nada muda.
   */
  variosIdiomas?: boolean;
  /**
   * Decisão do Gustavo, 22/10/2026: quando o tema é da PRÓPRIA pessoa (Tema livre), as proibições do briefing dela são preferências e viram aviso, nunca bloqueio, na avaliação do tema e no roteiro que
   * sai dele. Ligado, a conferência local não reprova a proibição escrita no texto e o `verificarTexto` troca o critério da proibição pelo de aviso (continua barrando atacar ou ofender gente, prometer
   * o que não pode cumprir e calão; as R-CONF do roteiro seguem em `verificarExtra`). Ausente (os temas sugeridos pelo sistema, o briefing, as regras do cliente), a proibição filtra como sempre.
   */
  citarProibicaoVale?: boolean;
  /** R12: ver `verificarLocalmente`. */
  semCitacaoDeComentarios?: boolean;
  /** Achado 2 de 23/12/2026: ver `verificarLocalmente`. */
  pedidoDaPessoa?: readonly (string | null | undefined)[];
  frasesSemRepetir?: string[];
  /** V4, item 5: o gancho dos últimos 5 roteiros do cliente, para a checagem de primeira palavra (ver `verificarLocalmente`). */
  ganchosUltimos5?: string[];
  /** V4, item 5: o tipo de abertura do roteiro anterior do cliente (ver `verificarLocalmente`). */
  tipoAberturaAnterior?: TipoAbertura | null;
  /** V5, item 0b: o que `escolherTipoAbertura` instruiu, para o verificador conferir contra a instrução (ver `verificarLocalmente`). */
  instrucaoAbertura?: InstrucaoAbertura;
  extrairTipoAbertura?: (dados: T) => TipoAbertura | null;
  /**
   * Duração da versão reprovada, em segundos (E27, parte 1, item 4): só
   * informada quando o cliente reprovou por "muito longo", junto com
   * `extrairDuracaoS` (a tarefa é genérica em `T`, não sabe de antemão se a
   * saída tem duração). A nova versão precisa ficar mais curta que esta.
   */
  duracaoReprovadaS?: number;
  extrairDuracaoS?: (dados: T) => number;
  /** M5b, achado 4: a faixa de percentis 25 a 75 do modelo do nicho, para `verificarLocalmente` reprovar fora dela (ver lá). */
  faixaDuracaoNicho?: { min: number; max: number };
  /**
   * "padrao" (default) ou "analise" (rodada de acabamento de 06/09, item
   * 1): qual criterio de tom a tarefa verificarTexto usa. Ver
   * `prompts/verificarTexto.ts`.
   */
  generoTexto?: GeneroTexto;
  /** V9a, item 2: as palavras de conteúdo do momento, para `verificarLocalmente` (ver lá). */
  palavrasDoMomento?: string[];
  /**
   * O roteiro não inventa fato: tudo o que foi dito ou escrito para o texto (o momento, o perfil, o tema, a evidência), para o `verificarTexto` reprovar o fato concreto que não
   * está aqui (ver `prompts/verificarTexto.ts`). Ausente, a conferência não roda (as outras tarefas não mudam).
   */
  fontesDosFatos?: string;
  /**
   * Só o que a pessoa escreveu ou confirmou (`montarFontesDaMarca`, em `ia/fontes-da-marca.ts`): o perfil, a ficha, a camada exclusiva, o tema, o momento, o objetivo e o pedido dela. É o único texto que
   * pode desfazer uma reprovação por fato (`fatoApoiadoPelasFontes`, 1.12.0), porque as `fontesDosFatos` trazem também a evidência de vídeos de outras pessoas, as notícias, a pesquisa na hora e as vozes do
   * público, e o fato de outro criador não pode passar por fato da marca. Ausente, a reprovação nunca é desfeita (o padrão seguro).
   */
  fontesDaMarca?: string;
  /** T12b: o nome da marca (`clientes.nome`) e o que ela vende (`oQueVende`), as únicas palavras próprias que `fatoApoiadoPelasFontes` não conta como elemento novo (`nomesDaMarca` em `ia/fontes-da-marca.ts`). A POSIÇÃO importa (achado 1 de 23/12/2026): o item 0 é o nome da marca (isento sempre), os demais o que ela vende (isento só se a frase citada também o traz); use o helper, que mantém o lugar. */
  nomesDaMarca?: string[];
  /** V9c, item 3: o formato do roteiro, e como extrair os cartões e o "por que assim" da saída, quando houver. */
  formato?: FormatoRoteiro;
  /** M4, item 4: o estilo do roteiro; sem fala troca a checagem de cartões (ver `verificarLocalmente`). */
  estilo?: EstiloRoteiro;
  /** E49 PR 1: a ficha do Reels falado (ver `verificarLocalmente`). */
  ficha?: Ficha;
  extrairCartoes?: (dados: T) => CartaoStory[] | null;
  extrairPorQueAssim?: (dados: T) => { regra: string; motivo: string }[];
  /** R1, item 2: os números válidos para `porQueAssim` deste roteiro específico (ver `verificarLocalmente`). */
  numerosRegrasPlataforma?: Set<string>;
  /** E54 (parte 2): confere os números com cara de dado (porcentagem, valor, ano) contra as `fontesDosFatos`, com a mesma unidade e escala (ver `verificarLocalmente`). */
  conferirNumerosNasFontes?: boolean;
  /** M4, item 4: a legenda do post, só no estilo sem fala. */
  extrairLegenda?: (dados: T) => string | null;
  /** V9d, item 1: gancho, corpo e chamadaFinal brutos, para `verificarLocalmente` reprovar um Reels vazio (ver lá). */
  extrairNarrativa?: (dados: T) => {
    gancho: string | null;
    corpo: string | null;
    chamadaFinal: string | null;
  };
  extrairCampos: (dados: T) => Record<string, string>;
  extrairEvidencias?: (dados: T) => number[];
  /**
   * E52 (PR 3): conferências por código de uma saída que só uma tarefa conhece (os capítulos do roteiro longo, R-YT-VIDEO-05 a 08, `lib/capitulos-do-roteiro.ts`). Cada motivo reprova a
   * tentativa como os locais, e vai para a segunda tentativa; vazio aprova. Vale nas duas tentativas; `tentativa` diz qual é, para a tarefa relaxar o que é preferência (a faixa de
   * duração dos curtos faz o mesmo) e manter duro o que é regra.
   */
  verificarExtra?: (dados: T, tentativa: 1 | 2) => string[];
  /**
   * E50 parte 2 (PR 2): avisos que nunca reprovam (regra de força "indício", ou regra de calibração na segunda tentativa): o que `verificarExtra` não pega e vale registrar. Saem em
   * `ResultadoVerificacao.avisos` da tentativa aprovada.
   */
  avisarExtra?: (dados: T, tentativa: 1 | 2) => string[];
  /**
   * Achado 11 da revisão do motor (01/10/2026): o lembrete de acentuação (quando a tarefa tem
   * um) precisa continuar sendo a última linha da entrada mesmo na segunda tentativa; antes,
   * `gerarComVerificacao` colava o motivo da reprovação depois da entrada inteira (que já vinha
   * com o lembrete embutido no fim), empurrando o lembrete para o meio do texto. Quem monta a
   * entrada não inclui mais o próprio lembrete: passa o texto dele aqui, e `gerarComVerificacao`
   * garante que ele vem por último nas duas tentativas.
   */
  lembreteFinal?: string;
  /**
   * T80 (26/11/2026): o reparo dirigido do que ainda reprova depois das duas tentativas por fato sem apoio nas fontes (ou pelo que `motivoReparavel` aceitar, como a promessa em saúde). Com ele, a segunda
   * tentativa recebe a ordem de tirar a frase ou trocar por um espaço entre colchetes (sem reescrever o resto nem inventar outro fato), e, se mesmo assim reprovar só por isso, um modelo barato
   * (`prompts/repararFato.ts`) recebe os campos, o motivo e as fontes e devolve só os campos a trocar; `aplicarCampos` devolve a saída com eles trocados, e o resultado passa de novo por TODAS as
   * conferências (até `RODADAS_DE_REPARO` vezes). Sem este parâmetro, nada muda.
   */
  repararFato?: {
    aplicarCampos: (dados: T, campos: Record<string, string>) => T;
    motivoReparavel: (motivo: string) => boolean;
  };
};

/** Quantas vezes o reparo roda: o verificador de texto aponta um fato por vez, então duas rodadas pegam dois. */
export const RODADAS_DE_REPARO = 2;

export type ResultadoVerificacao<T> = {
  dados: T;
  /**
   * Id da linha de `geracoes_ia` da tentativa aprovada (etapa 11, decisão 4
   * do `PROXIMO.md`): quem chama pode gravar a avaliação do cliente
   * ("gostei", "não gostei", o motivo de pedir outro ângulo) nessa mesma
   * linha depois, sem precisar buscar de novo por tarefa e cliente.
   */
  geracaoId: number;
  /** E50 parte 2 (PR 2): os avisos da tentativa aprovada (`avisarExtra`); vazio quando a tarefa não os pede. */
  avisos: string[];
};

/**
 * V10, item 2 (achado da revisão): o texto que marca a entrada da segunda
 * tentativa. `admin-acompanhamento.ts` usa esta mesma constante para achar
 * "reprovada duas vezes" só entre uma primeira e a sua própria segunda
 * tentativa (nunca entre duas tarefas de invocações diferentes que por
 * acaso caíram lado a lado em `geracoes_ia`, ex. duas perguntas seguidas do
 * briefing, mesma tarefa, mesmo cliente, cada uma com a sua própria
 * primeira tentativa).
 */
export const MARCADOR_SEGUNDA_TENTATIVA = "A tentativa anterior foi reprovada.";

/**
 * Gera, verifica em duas camadas, e refaz uma vez se reprovar. As duas
 * tentativas (quando houver a segunda) ficam registradas em geracoes_ia.
 */
export async function gerarComVerificacao<T>(
  params: ParametrosGeracaoVerificada<T>,
): Promise<ResultadoVerificacao<T>> {
  // Achado 11: o lembrete (quando houver) sempre por último, nas duas tentativas.
  const comLembrete = (entrada: string): string =>
    params.lembreteFinal ? `${entrada}\n\n${params.lembreteFinal}` : entrada;

  const primeira = await tentarGerarEVerificar({ ...params, entrada: comLembrete(params.entrada) });
  if (primeira.aprovado) return { dados: primeira.dados, geracaoId: primeira.geracaoId, avisos: primeira.avisos };

  /**
   * Revisão do Fable no PR #102 (M5b, achado 4): a faixa de duração do nicho reprova a primeira
   * tentativa (o modelo recebe o motivo e tem a chance de acertar), mas nunca derruba a geração
   * sozinha. Na segunda tentativa a faixa não é conferida: a duração que vier é gravada como é,
   * sem encaixe. A pessoa esperando o roteiro não pode receber um erro porque o vídeo saiu alguns
   * segundos fora dos percentis do setor.
   */
  const segunda = await tentarGerarEVerificar({
    ...params,
    faixaDuracaoNicho: undefined,
    // E49 PR 1: a heurística da ficha "que guardem" vale só na primeira tentativa, como a faixa de duração: nunca derruba a geração sozinha.
    ficha: undefined,
    entrada: comLembrete(`${params.entrada}\n\n${MARCADOR_SEGUNDA_TENTATIVA} Motivo: ${primeira.motivos.join("; ")}. Corrija isso.${primeira.reparavel ? ` ${ORDEM_DE_TIRAR_O_FATO}` : ""}`),
  }, 2);
  if (segunda.aprovado) return { dados: segunda.dados, geracaoId: segunda.geracaoId, avisos: segunda.avisos };

  const reparado = segunda.reparavel ? await repararOQueSobrou(params, segunda) : null;
  if (reparado) return reparado;

  const motivos = [...motivosSemAsFrases(segunda.motivos, params.frasesSemRepetir ?? []), ...segunda.frasesRepetidas];
  throw new ErroReprovadoDuasVezes(`tarefa "${params.tarefa}" reprovada duas vezes: ${motivos.join("; ")}`, segunda.dados);
}

/** O que a segunda tentativa lê a mais quando a primeira reprovou por fato sem apoio (T80): tirar a frase, não reescrever o slide e não inventar outro costume. */
const ORDEM_DE_TIRAR_O_FATO =
  "Para isso, tire só a frase apontada (ou troque por um espaço entre colchetes para a pessoa completar, como [conte aqui como é na sua clínica]) e mantenha o resto do texto como estava. " +
  "Não escreva nenhum costume, frequência, público atendido, estrutura, produto ou caso da marca que as fontes não tragam; na dúvida, fale do ofício em geral, sem afirmar nada sobre a marca.";

/**
 * T80: o reparo dirigido (ver `repararFato` em `ParametrosGeracaoVerificada`). Devolve o resultado aprovado, ou nulo quando o reparo não resolveu (quem chama segue para o `ErroIA` de sempre).
 * A saída consertada é registrada como uma geração da própria tarefa (modelo "reparo"), com os custos do reparo e das conferências já nas suas linhas.
 */
async function repararOQueSobrou<T>(
  params: ParametrosGeracaoVerificada<T>,
  ultima: { dados: T; motivos: string[] },
): Promise<ResultadoVerificacao<T> | null> {
  const reparo = params.repararFato;
  if (!reparo) return null;
  let atual = ultima;
  for (let rodada = 0; rodada < RODADAS_DE_REPARO; rodada += 1) {
    const campos = params.extrairCampos(atual.dados);
    const inicio = Date.now();
    const resposta = await gerarEstruturado({
      clienteId: params.clienteId,
      tarefa: "repararFato",
      nivel: repararFato.nivel,
      effort: repararFato.esforco,
      schema: repararFato.schema,
      sistemaEstavel: repararFato.montarSistemaEstavel(),
      entrada: repararFato.montarEntrada({ campos, motivos: atual.motivos, fontes: params.fontesDosFatos ?? "" }),
    });
    await registrarGeracao({
      tarefa: "repararFato",
      versaoPrompt: repararFato.versao,
      modelo: resposta.modelo,
      nivel: repararFato.nivel,
      clienteId: params.clienteId,
      entradas: { motivos: atual.motivos },
      saida: resposta.dados,
      uso: {
        tokensEntrada: resposta.tokensEntrada,
        tokensSaida: resposta.tokensSaida,
        tokensCacheLeitura: resposta.tokensCacheLeitura,
        tokensCacheEscrita: resposta.tokensCacheEscrita,
      },
      duracaoMs: Date.now() - inicio,
    });
    // Só os campos que existem e mudaram de verdade; o resto da saída fica como está.
    const trocas: Record<string, string> = {};
    for (const { campo, texto } of resposta.dados.campos) {
      if (campo in campos && texto.trim() !== "" && texto.trim() !== campos[campo].trim()) trocas[campo] = texto.trim();
    }
    if (Object.keys(trocas).length === 0) return null;

    const conferencia = await conferirSaida(params, reparo.aplicarCampos(atual.dados, trocas), 2);
    if (conferencia.aprovado) {
      const geracaoId = await registrarGeracao({
        tarefa: params.tarefa,
        versaoPrompt: params.versaoPrompt,
        modelo: "reparo",
        nivel: params.nivel,
        clienteId: params.clienteId,
        entradas: { entrada: params.entrada, reparoDeFato: true, camposTrocados: Object.keys(trocas) },
        evidencias: conferencia.evidencias,
        saida: conferencia.dados as Record<string, unknown>,
        uso: { tokensEntrada: 0, tokensSaida: 0, tokensCacheLeitura: 0, tokensCacheEscrita: 0 },
      });
      return { dados: conferencia.dados, geracaoId, avisos: [...avisosDasFrases(conferencia.frasesRepetidas), ...(params.avisarExtra?.(conferencia.dados, 2) ?? [])] };
    }
    if (!conferencia.reparavel) return null;
    atual = { dados: conferencia.dados, motivos: conferencia.motivos };
  }
  return null;
}

/**
 * As opções locais de `verificarLocalmente` a partir dos parâmetros genéricos da tarefa e de uma
 * saída concreta (M5b, achado 10): extraída para `tentarGerarEVerificar` poder chamar de novo
 * depois de `corrigirMecanicamente`, sem duplicar a montagem.
 */
function opcoesVerificacaoLocal<T>(params: ParametrosGeracaoVerificada<T>, dados: T) {
  return {
    proibicoes: params.citarProibicaoVale ? undefined : params.proibicoes,
    evidencias: params.extrairEvidencias?.(dados) ?? [],
    exigeEvidencia: params.exigeEvidencia,
    evidenciasFornecidas: params.evidenciasFornecidas,
    ganchosRecentes: params.ganchosRecentes,
    semIdInterno: params.semIdInterno,
    soSegundaPessoa: params.soSegundaPessoa,
    semJargaoDoMotor: params.semJargaoDoMotor,
    aceitaTextoSemAcento: params.variosIdiomas,
    ganchosUltimos5: params.ganchosUltimos5,
    semCitacaoDeComentarios: params.semCitacaoDeComentarios,
    pedidoDaPessoa: params.pedidoDaPessoa,
    frasesSemRepetir: params.frasesSemRepetir,
    tipoAberturaAtual: params.extrairTipoAbertura?.(dados),
    tipoAberturaAnterior: params.tipoAberturaAnterior,
    instrucaoAbertura: params.instrucaoAbertura,
    duracaoParaMuitoLongo:
      params.duracaoReprovadaS !== undefined && params.extrairDuracaoS
        ? { anteriorS: params.duracaoReprovadaS, novaS: params.extrairDuracaoS(dados) }
        : undefined,
    duracaoS: params.extrairDuracaoS?.(dados),
    faixaDuracaoNicho: params.faixaDuracaoNicho,
    palavrasDoMomento: params.palavrasDoMomento,
    formato: params.formato,
    estilo: params.estilo,
    ficha: params.ficha,
    cartoes: params.extrairCartoes?.(dados),
    legenda: params.extrairLegenda?.(dados),
    porQueAssim: params.extrairPorQueAssim?.(dados),
    numerosRegrasPlataforma: params.numerosRegrasPlataforma,
    fontesDosNumeros: params.conferirNumerosNasFontes ? (params.fontesDosFatos ?? "") : undefined,
    narrativa: params.extrairNarrativa?.(dados),
  };
}

type ConferenciaDaSaida<T> = { aprovado: boolean; dados: T; motivos: string[]; evidencias: number[]; reparavel: boolean; frasesRepetidas: string[] };

/**
 * A conferência de uma saída (locais, correção mecânica, `verificarExtra` e o verificador de texto), sem gerar nada: serve à saída de uma tentativa e à saída consertada pelo reparo. `reparavel`
 * diz que o que reprovou é só fato sem apoio (o verificador de texto apontou o fato) ou o que a tarefa aceita consertar por reparo (`repararFato.motivoReparavel`, a promessa em saúde do carrossel).
 */
export async function conferirSaida<T>(params: ParametrosGeracaoVerificada<T>, dadosDaSaida: T, tentativa: 1 | 2): Promise<ConferenciaDaSaida<T>> {
  let dados = dadosDaSaida;
  let campos = params.extrairCampos(dados);
  let evidencias = params.extrairEvidencias?.(dados) ?? [];
  // As conferências locais de sempre mais as da tarefa (`verificarExtra`); a correção mecânica abaixo é conferida pelas duas, nunca só pelas de sempre.
  const conferirLocalmente = (camposDaTentativa: Record<string, string>, dadosDaTentativa: T) => {
    const conferidos = verificarLocalmente(camposDaTentativa, opcoesVerificacaoLocal(params, dadosDaTentativa));
    // R12 (achado da segurança): a frase dela repetida pede a reescrita uma vez, mas na segunda tentativa não reprova mais; ninguém fica sem roteiro por isso.
    const repetidas = tentativa === 2 ? conferidos.motivos.flatMap((m) => avisoDaFraseRepetida(m, params.frasesSemRepetir ?? [])) : [];
    const motivosDaBase = tentativa === 2 ? conferidos.motivos.filter((m) => !MOTIVO_DE_FRASE_REPETIDA.test(m)) : conferidos.motivos;
    const base = { aprovado: motivosDaBase.length === 0, motivos: motivosDaBase, repetidas };
    const extras = params.verificarExtra?.(dadosDaTentativa, tentativa) ?? [];
    if (extras.length === 0) return base;
    // E50 parte 2 (PR 2): as de conformidade (R-CONF) vêm antes de todas as outras no que a tentativa seguinte lê.
    const todos = [...base.motivos, ...extras];
    const conformidade = todos.filter((m) => m.startsWith("R-CONF-"));
    return { aprovado: false, motivos: [...conformidade, ...todos.filter((m) => !m.startsWith("R-CONF-"))], repetidas };
  };
  let local = conferirLocalmente(campos, dados);

  /**
   * M5b, achado 10 da revisão do motor (01/10/2026): quando a única coisa que reprovou é
   * mecânica (travessão, emoji, ou o conjunto fechado "voce/nao/tambem/ja" sem acento), corrige
   * por código em vez de gastar o modelo forte de novo numa segunda tentativa inteira
   * (`gerarComVerificacao`, abaixo). Só aceita a correção se ela realmente zera os motivos
   * locais; sobrou algum motivo (ou a correção introduziu um novo, caso que não deveria
   * acontecer dado que as três transformações são seguras), segue com os dados originais e o
   * motivo original, para `gerarComVerificacao` decidir a segunda tentativa normalmente.
   */
  if (!local.aprovado && local.motivos.every(ehMotivoMecanico)) {
    const corrigidos = corrigirMecanicamente(dados);
    const camposCorrigidos = params.extrairCampos(corrigidos);
    const localCorrigido = conferirLocalmente(camposCorrigidos, corrigidos);
    if (localCorrigido.aprovado) {
      dados = corrigidos;
      campos = camposCorrigidos;
      evidencias = params.extrairEvidencias?.(corrigidos) ?? [];
      local = localCorrigido;
    }
  }

  let aprovado = local.aprovado;
  let motivos = local.motivos;
  let reparavel = !aprovado && Boolean(params.repararFato) && motivos.length > 0 && motivos.every((m) => params.repararFato?.motivoReparavel(m));

  /**
   * Sem nenhum campo (segunda rodada do PR #42, item 4: a saída vazia do
   * `aprenderCliente`, regra dura 2 do prompt, "sem padrão real, devolva
   * lista vazia"), não há texto nenhum para conferir tom ou proibição: o
   * aprovado local já basta, e chamar `verificarTexto` com uma string vazia
   * só gastaria uma chamada de IA para nada, registrando uma linha de
   * verificação sem sentido em `geracoes_ia`.
   */
  if (aprovado && Object.keys(campos).length > 0) {
    // 1.9.0: com a conferência de fato (com fontes), as instruções de gravação e de edição vão num bloco à parte, que o critério manda nunca conferir como fato (`montarTextoParaConferir`).
    const textoJunto = verificarTexto.montarTextoParaConferir(campos, Boolean(params.fontesDosFatos));
    const inicioDaConferencia = Date.now();
    const verificacao = await gerarEstruturado({
      clienteId: params.clienteId,
      tarefa: "verificarTexto",
      nivel: verificarTexto.nivel,
      effort: verificarTexto.esforco,
      schema: verificarTexto.schema,
      sistemaEstavel: verificarTexto.montarSistemaEstavel(params.generoTexto, Boolean(params.fontesDosFatos), Boolean(params.citarProibicaoVale), Boolean(params.variosIdiomas)),
      // Tema da própria pessoa: a proibição não chega ao verificador nem pela lista nem pela linha "Nunca diria ou faria" das fontes (prova com chave de 22/10/2026: com ela na entrada, o
      // modelo barato reprovou a analogia com eleição em 2 de 3 roteiros, mesmo com o critério de aviso no sistema).
      entrada: verificarTexto.montarEntrada({
        texto: textoJunto,
        proibicoes: params.citarProibicaoVale ? [] : (params.proibicoes ?? []),
        fontes: params.citarProibicaoVale && params.fontesDosFatos ? verificarTexto.fontesSemProibicoes(params.fontesDosFatos) : params.fontesDosFatos,
      }),
    });
    const duracaoDaConferenciaMs = Date.now() - inicioDaConferencia;
    // 1.11.0: o caso recontado com outras palavras, apoiado por uma frase que as fontes trazem de fato, não reprova (`fatoApoiadoPelasFontes`); o aprovado vale também para o registro abaixo.
    // 1.12.0: só as fontes DA MARCA valem aqui (`fontesDaMarca`), nunca a evidência, as notícias ou a pesquisa que vêm junto nas `fontesDosFatos`.
    // 1.12.0 (segunda mudança): só quando o verificador diz que o ÚNICO motivo é o fato (`soPorFato`); um motivo de tom, proibição ou ataque nunca some atrás de um fato apoiado.
    let desfeitoPorParafrase: { fato: string; frase: string } | null = null;
    // 1.13.0 (E76 PR 3): com vários idiomas, não desfaz. As travas dessa conferência (número por extenso, prazo, palavra de resultado ou promessa) são do português e não
    // enxergam "in two days", "guaranteed" ou "sin dolor"; com o texto em inglês ou espanhol, vale o veredito do verificador.
    if (
      !verificacao.dados.aprovado &&
      !params.variosIdiomas &&
      verificacao.dados.soPorFato === true &&
      verificarTexto.fatoApoiadoPelasFontes(verificacao.dados.fatoEspecifico, verificacao.dados.fonteMaisProxima, params.fontesDaMarca, params.nomesDaMarca)
    ) {
      desfeitoPorParafrase = { fato: verificacao.dados.fatoEspecifico as string, frase: verificacao.dados.fonteMaisProxima as string };
      verificacao.dados = { ...verificacao.dados, aprovado: true, motivo: null };
      logger.info({ clienteId: params.clienteId, tarefa: params.tarefa, fato: desfeitoPorParafrase.fato, frase: desfeitoPorParafrase.frase }, "verificador: a reprovação por fato foi desfeita (paráfrase apoiada pelas fontes da marca)");
    }
    aprovado = verificacao.dados.aprovado;
    // Reprovando por fato, o motivo carrega o fato e a frase mais próxima das fontes (`motivoDaConferencia`): é o que a segunda tentativa recebe para corrigir.
    motivos = verificacao.dados.aprovado ? [] : [verificarTexto.motivoDaConferencia(verificacao.dados)];
    reparavel = !verificacao.dados.aprovado && Boolean(verificacao.dados.fatoEspecifico) && Boolean(params.repararFato);

    await registrarGeracao({
      tarefa: "verificarTexto",
      versaoPrompt: verificarTexto.versao,
      modelo: verificacao.modelo,
      nivel: verificarTexto.nivel,
      clienteId: params.clienteId,
      entradas: { texto: textoJunto },
      duracaoMs: duracaoDaConferenciaMs,
      saida: desfeitoPorParafrase ? { ...verificacao.dados, desfeitoPorParafrase } : verificacao.dados,
      uso: {
        tokensEntrada: verificacao.tokensEntrada,
        tokensSaida: verificacao.tokensSaida,
        tokensCacheLeitura: verificacao.tokensCacheLeitura,
        tokensCacheEscrita: verificacao.tokensCacheEscrita,
      },
    });
  }

  const frasesRepetidas = local.repetidas;
  if (aprovado && frasesRepetidas.length > 0) logger.warn({ clienteId: params.clienteId, tarefa: params.tarefa, avisos: frasesRepetidas }, "verificador: frase dela repetida, aceita na segunda tentativa");

  return { aprovado, dados, motivos, evidencias, reparavel, frasesRepetidas };
}

const MOTIVO_DE_FRASE_REPETIDA = /^(.+?): repete a frase "(.+)", que já saiu/;

/** O motivo de frase repetida sem a frase: o campo e a posição dela na lista (é o que pode ir para o log e para o erro). */
function avisoDaFraseRepetida(motivo: string, frases: readonly string[]): string[] {
  const achado = MOTIVO_DE_FRASE_REPETIDA.exec(motivo);
  return achado ? [`${achado[1]}: repete a frase ${frases.indexOf(achado[2]) + 1} da lista das já usadas`] : [];
}

/** Os motivos como podem sair no erro (log e Sentry): o que citar uma frase dela é trocado pela posição da frase na lista. */
function motivosSemAsFrases(motivos: readonly string[], frases: readonly string[]): string[] {
  return motivos.map((motivo) => {
    const indice = frases.findIndex((frase) => frasesQueAparecem(motivo, [frase]).length > 0);
    return indice < 0 ? motivo : `motivo omitido por citar a frase ${indice + 1} da lista`;
  });
}

const avisosDasFrases = (repetidas: readonly string[]) => repetidas.map((aviso) => `${aviso}; aceito na segunda tentativa`);

async function tentarGerarEVerificar<T>(
  params: ParametrosGeracaoVerificada<T>,
  tentativa: 1 | 2 = 1,
): Promise<{ aprovado: boolean; dados: T; motivos: string[]; geracaoId: number; avisos: string[]; reparavel: boolean; frasesRepetidas: string[] }> {
  const inicio = Date.now();
  const resultado = await gerarEstruturado(params);
  const duracaoMs = Date.now() - inicio;

  const { aprovado, dados, motivos, evidencias, reparavel, frasesRepetidas } = await conferirSaida(params, resultado.dados, tentativa);

  const geracaoId = await registrarGeracao({
    tarefa: params.tarefa,
    versaoPrompt: params.versaoPrompt,
    modelo: resultado.modelo,
    nivel: params.nivel,
    clienteId: params.clienteId,
    // R3: a tentativa (1 ou 2) fica na linha, para a taxa de segunda tentativa se contar por consulta, sem procurar texto dentro da entrada.
    entradas: { entrada: params.entrada, tentativa },
    evidencias,
    saida: dados as Record<string, unknown>,
    uso: {
      tokensEntrada: resultado.tokensEntrada,
      tokensSaida: resultado.tokensSaida,
      tokensCacheLeitura: resultado.tokensCacheLeitura,
      tokensCacheEscrita: resultado.tokensCacheEscrita,
    },
    motivoAvaliacao: motivos.length > 0 ? motivos.join("; ") : undefined,
    duracaoMs,
  });

  return { aprovado, dados, motivos, geracaoId, avisos: [...avisosDasFrases(frasesRepetidas), ...(params.avisarExtra?.(dados, tentativa) ?? [])], reparavel, frasesRepetidas };
}

/**
 * M5b, achado 10 da revisão do motor: só reprovações que uma transformação determinística de
 * texto resolve sozinha, sem precisar de nenhum julgamento (jargão, por exemplo, exige escolher
 * uma reformulação, então não entra aqui; o segundo ramo de `problemaDeAcentuacao`, "200
 * caracteres sem nenhum acento", também não, porque não diz onde o acento falta).
 */
export function ehMotivoMecanico(motivo: string): boolean {
  return motivo.includes(MOTIVO_TRAVESSAO) || motivo.includes(MOTIVO_EMOJI) || motivo.includes(MOTIVO_PALAVRA_SEM_ACENTO);
}

const EMOJI_GLOBAL = new RegExp(EMOJI.source, "gu");
const SUBSTITUICOES_ACENTO: Record<string, string> = { voce: "você", nao: "não", tambem: "também", ja: "já" };

/**
 * Mesma regra de `temPalavraSemAcento` (preserva o que está entre aspas, ignora sigla toda em
 * maiúsculas), mas substitui em vez de só detectar.
 */
function corrigirAcentuacao(texto: string): string {
  let ultimo = 0;
  let corrigido = "";
  for (const m of texto.matchAll(ENTRE_ASPAS)) {
    corrigido += substituirPalavrasSemAcento(texto.slice(ultimo, m.index));
    corrigido += m[0];
    ultimo = (m.index ?? 0) + m[0].length;
  }
  corrigido += substituirPalavrasSemAcento(texto.slice(ultimo));
  return corrigido;
}

function substituirPalavrasSemAcento(trecho: string): string {
  return trecho.replace(/\b(voce|nao|tambem|ja)\b/gi, (palavra) =>
    palavra === palavra.toUpperCase() ? palavra : SUBSTITUICOES_ACENTO[palavra.toLowerCase()],
  );
}

/**
 * As três correções mecânicas (M5b, achado 10): tira emoji, troca travessão por vírgula (regra 1
 * do CLAUDE.md: "vírgula, dois-pontos ou reformular a frase"; vírgula é a troca mecânica segura) e
 * corrige o conjunto fechado de palavras sem acento. Pura, sobre uma string só.
 */
function corrigirTextoMecanicamente(texto: string): string {
  const semEmoji = texto.replace(EMOJI_GLOBAL, "").replace(/ {2,}/g, " ");
  const semTravessao = semEmoji
    .replaceAll("—", ",")
    .replace(/\s+([,.;:!?])/g, "$1")
    .replace(/,([,.;:!?])/g, "$1")
    .replace(/ {2,}/g, " ")
    .replace(/^,\s*/, "")
    .replace(/\s*,$/, "");
  return corrigirAcentuacao(semTravessao).trim();
}

/**
 * Aplica `corrigirTextoMecanicamente` em toda folha de string de uma saída de IA, não importa a
 * forma (roteiro, briefing, tema): percorre objetos e arrays, sem precisar saber o schema de cada
 * tarefa. As três transformações nunca dependem de qual campo é, então são seguras em qualquer
 * folha. Devolve um valor novo, nunca muta `dados`.
 */
export function corrigirMecanicamente<T>(dados: T): T {
  return corrigirValorMecanicamente(dados) as T;
}

function corrigirValorMecanicamente(valor: unknown): unknown {
  if (typeof valor === "string") return corrigirTextoMecanicamente(valor);
  if (Array.isArray(valor)) return valor.map(corrigirValorMecanicamente);
  if (valor !== null && typeof valor === "object") {
    return Object.fromEntries(Object.entries(valor).map(([chave, v]) => [chave, corrigirValorMecanicamente(v)]));
  }
  return valor;
}
