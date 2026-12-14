/**
 * Job `limpar-edicoes` (E47 PR 2): de hora em hora, cuida da guarda dos vídeos da edição. Decisão do Gustavo em 29/10/2026: o vídeo bruto sai sozinho em 48 horas e o editado em 7 dias. O que
 * este job faz, nesta ordem:
 *
 *  1. Falha o envio que parou (a edição ficou `subindo` ou `enviando` por mais de 45 minutos: o celular dormiu, a aba fechou).
 *  2. Devolve a `guardado` (ou falha, se já foram 3 tentativas) a transcrição que parou no meio (o worker caiu).
 *  3. Apaga o bruto que passou de `bruto_expira_em` (menos o de quem espera o render: esse ganha até 6 horas a mais, achado 8 da revisão de 03/11/2026) e o editado que passou de `editado_expira_em`. Junto com o bruto saem as palavras e a curva de energia (são a fala da pessoa). Quando não sobra
 *     nenhum arquivo, a edição passa a `expirada`; a linha fica, para a cota do mês e o histórico.
 *  3b. (PR 3 do editor) Os arquivos de vários vídeos por edição (`edicao_arquivos`, pastas `take/` e `referencia/`): a mesma guarda de 48 horas e a mesma espera do render. Uma falha nesta parte nunca
 *     derruba o resto da limpeza (vai ao log, sem caminho nem id). Se o banco não disser quais edições ainda têm arquivo vivo, ninguém vira `expirada` naquela rodada (a próxima tenta de novo).
 *  4. Enfileira de novo a transcrição que a fila perdeu (edição `guardado` há mais de 10 minutos) e a decisão da edição (E47 PR 3: `transcrito` ou `decidido` há mais de 10 minutos, até 3 rodadas);
 *     a decisão que parou no meio (`decidindo` há mais de 20 minutos) volta ao passo anterior ou, na terceira rodada, falha. O plano e a decisão saem junto com o último arquivo (têm a fala da pessoa).
 *  4c. (E47 PR 4) O render: o que está sendo montado sem sinal há 40 minutos volta para a vez (ou falha na terceira tentativa) e o que espera a vez há mais de 10 minutos é enfileirado de novo. Junto
 *     com o bruto sai a prévia (só serve com o bruto por perto).
 *  4d. (achado 2 da revisão de 03/11/2026) Apaga a `saida` antiga das gerações `decidirEdicao` e `verificarEdicao`: antes de 03/11 ela guardava texto copiado da fala (motivo do trecho, pares da
 *     correção da legenda, avisos, descrição do verificador). Hoje essas gerações guardam só números, e o formato antigo (listas em `trechos` e `problemas`) é o que esta rotina reconhece e zera.
 *     Idempotente e sem apagar coluna.
 *  5. Varre o volume: arquivo cujo nome não está em nenhuma linha viva (a linha foi apagada, o arquivo já tinha sido dado como apagado, o processo caiu antes de gravar o caminho) e `.parte` de
 *     envio que morreu. Assim nunca sobra arquivo órfão. As pastas `take/` e `referencia/` só entram na varredura se a lista de donos delas (as linhas vivas de `edicao_arquivos`) foi lida inteira:
 *     se o banco não respondeu, essas duas pastas são puladas (nunca se apaga o que não se sabe de quem é) e as antigas são varridas como sempre.
 *
 * O resumo (que a tela de rotinas do admin mostra) tem só números.
 */
import { and, eq, inArray, isNotNull, isNull, lt, lte, notInArray, or, sql } from "drizzle-orm";

import {
  DECISAO_ESQUECIDA_APOS_MS,
  DECISAO_PARADA_APOS_MS,
  ESPERA_MAXIMA_DO_RENDER_APOS_O_PRAZO_MS,
  ENVIO_DA_EDICAO_PARADO_APOS_MS,
  PARTE_VELHA_APOS_MS,
  RENDER_ESQUECIDO_APOS_MS,
  RENDER_PARADO_APOS_MS,
  TENTATIVAS_DA_DECISAO,
  TENTATIVAS_DO_RENDER,
  TENTATIVAS_DA_TRANSCRICAO,
  TRANSCRICAO_ESQUECIDA_APOS_MS,
  TRANSCRICAO_PARADA_APOS_MS,
} from "@/config/edicao";
import { db } from "@/db";
import { edicoes, geracoesIA } from "@/db/schema";
import { apagarArquivoDaEdicao, varrerSobrasDoVolume } from "@/edicao/arquivos";
import type { PerfilDeRender } from "@/edicao/render-grafo";
import { TAREFAS_DA_EDICAO_COM_FALA } from "@/edicao/resumo-numerico";
import { boss, FILAS, garantirBossPronto } from "@/jobs/fila";
import { logger } from "@/lib/log";
import { limparAnimacoes } from "@/servicos/limpar-animacoes";
import { apagarArquivosVencidosDaEdicao, edicoesComArquivoVivo, nomesDosArquivosDaEdicaoComDono } from "@/servicos/limpar-arquivos-da-edicao";
import { enfileirarRender, ESTADOS_DO_RENDER } from "@/servicos/render-edicao";
import { fraseDaEdicao } from "@/textos/edicao";

/** Um arquivo sem dono só é apagado depois de tanto tempo: o que acabou de ser renomeado ainda não teve o caminho gravado na linha. */
export const IDADE_MINIMA_DO_ORFAO_MS = 10 * 60 * 1000;

/** Os estados em que o render ainda precisa do bruto (a prévia e o final são montados a partir dele). */
export const ESTADOS_QUE_PRECISAM_DO_BRUTO = ["verificado", "montando_previa", "aprovada", "montando_final"] as const;

export type DepsDaLimpeza = {
  agora?: () => Date;
  enfileirar?: (edicaoId: number) => Promise<void>;
  /** Quem enfileira a decisão da edição que ficou parada (o padrão põe na fila `decidir-edicao`). */
  enfileirarDecisao?: (edicaoId: number) => Promise<void>;
  /** E47 PR 4: quem enfileira o render da prévia ou do final que ficou parado (o padrão põe na fila `renderizar-edicao`). */
  enfileirarRender?: (edicaoId: number, perfil: PerfilDeRender, emSegundos: number) => Promise<void>;
};

async function enfileirarTranscricao(edicaoId: number): Promise<void> {
  await garantirBossPronto();
  await boss().send(FILAS.transcreverEdicao, { edicaoId }, { singletonKey: `edicao-${edicaoId}` });
}

async function enfileirarDecisao(edicaoId: number): Promise<void> {
  await garantirBossPronto();
  await boss().send(FILAS.decidirEdicao, { edicaoId }, { singletonKey: `decisao-${edicaoId}` });
}

export async function rodarLimparEdicoes(deps: DepsDaLimpeza = {}): Promise<Record<string, unknown>> {
  const agora = deps.agora ? deps.agora() : new Date();
  const antes = (ms: number) => new Date(agora.getTime() - ms);

  // 1. O envio que parou.
  const enviosParados = await db()
    .update(edicoes)
    .set({ estado: "falhou", motivo: fraseDaEdicao("envio-parado"), atualizadaEm: agora })
    .where(and(inArray(edicoes.estado, ["subindo", "enviando"]), lt(edicoes.atualizadaEm, antes(ENVIO_DA_EDICAO_PARADO_APOS_MS))))
    .returning({ id: edicoes.id });

  // 2. A transcrição que parou no meio.
  const paradas = await db()
    .select({ id: edicoes.id, tentativas: edicoes.tentativas, caminhoBruto: edicoes.caminhoBruto })
    .from(edicoes)
    .where(and(eq(edicoes.estado, "transcrevendo"), lt(edicoes.atualizadaEm, antes(TRANSCRICAO_PARADA_APOS_MS))));
  let transcricoesDevolvidas = 0;
  let transcricoesDesistidas = 0;
  for (const parada of paradas) {
    if (parada.tentativas < TENTATIVAS_DA_TRANSCRICAO) {
      await db().update(edicoes).set({ estado: "guardado", atualizadaEm: agora }).where(and(eq(edicoes.id, parada.id), eq(edicoes.estado, "transcrevendo")));
      transcricoesDevolvidas += 1;
    } else {
      await apagarArquivoDaEdicao(parada.caminhoBruto);
      await db()
        .update(edicoes)
        .set({ estado: "falhou", motivo: fraseDaEdicao("demorou"), caminhoBruto: null, brutoApagadoEm: agora, atualizadaEm: agora })
        .where(and(eq(edicoes.id, parada.id), eq(edicoes.estado, "transcrevendo")));
      transcricoesDesistidas += 1;
    }
  }

  // 2b. A decisão que parou no meio (E47 PR 3): volta ao passo anterior (`decidido`, se o plano já estava guardado; senão `transcrito`) ou, na terceira rodada, falha.
  const decisoesParadas = await db()
    .select({ id: edicoes.id, tentativas: edicoes.tentativasDaDecisao, caminhoBruto: edicoes.caminhoBruto })
    .from(edicoes)
    .where(and(eq(edicoes.estado, "decidindo"), lt(edicoes.atualizadaEm, antes(DECISAO_PARADA_APOS_MS))));
  let decisoesDevolvidas = 0;
  let decisoesDesistidas = 0;
  for (const parada of decisoesParadas) {
    if (parada.tentativas < TENTATIVAS_DA_DECISAO) {
      await db()
        .update(edicoes)
        .set({ estado: sql`case when ${edicoes.resultado} is not null then 'decidido' else 'transcrito' end`, atualizadaEm: agora })
        .where(and(eq(edicoes.id, parada.id), eq(edicoes.estado, "decidindo")));
      decisoesDevolvidas += 1;
    } else {
      await apagarArquivoDaEdicao(parada.caminhoBruto);
      await db()
        .update(edicoes)
        .set({ estado: "falhou", motivo: fraseDaEdicao("nao-montou"), caminhoBruto: null, brutoApagadoEm: agora, palavras: null, energia: null, decisao: null, resultado: null, timeline: null, atualizadaEm: agora })
        .where(and(eq(edicoes.id, parada.id), eq(edicoes.estado, "decidindo")));
      decisoesDesistidas += 1;
    }
  }

  // 3. A guarda: o bruto em 48 horas e o editado em 7 dias.
  const brutosVencidos = await db()
    .select({ id: edicoes.id, caminhoBruto: edicoes.caminhoBruto, caminhoPrevia: edicoes.caminhoPrevia })
    .from(edicoes)
    .where(
      and(
        isNull(edicoes.brutoApagadoEm),
        isNotNull(edicoes.brutoExpiraEm),
        lte(edicoes.brutoExpiraEm, agora),
        // Achado 8 da revisão de 03/11/2026: o bruto de quem espera o render (ou está sendo montado) ganha até 6 horas depois do prazo, para a fila andar. Passado o limite, sai de qualquer jeito.
        or(notInArray(edicoes.estado, [...ESTADOS_QUE_PRECISAM_DO_BRUTO]), lte(edicoes.brutoExpiraEm, antes(ESPERA_MAXIMA_DO_RENDER_APOS_O_PRAZO_MS))),
      ),
    );
  for (const vencido of brutosVencidos) {
    await apagarArquivoDaEdicao(vencido.caminhoBruto);
    // A prévia só serve enquanto o bruto existe (aprovar e refazer precisam dele): sai junto.
    await apagarArquivoDaEdicao(vencido.caminhoPrevia);
    await db()
      .update(edicoes)
      .set({ caminhoBruto: null, caminhoPrevia: null, brutoApagadoEm: agora, palavras: null, energia: null, pedidosDeAjuste: null, progressoDoRender: null })
      .where(eq(edicoes.id, vencido.id));
  }
  const editadosVencidos = await db()
    .select({ id: edicoes.id, caminhoEditado: edicoes.caminhoEditado })
    .from(edicoes)
    .where(and(isNull(edicoes.editadoApagadoEm), isNotNull(edicoes.editadoExpiraEm), lte(edicoes.editadoExpiraEm, agora)));
  for (const vencido of editadosVencidos) {
    await apagarArquivoDaEdicao(vencido.caminhoEditado);
    await db().update(edicoes).set({ caminhoEditado: null, editadoApagadoEm: agora, resultado: null, decisao: null, timeline: null }).where(eq(edicoes.id, vencido.id));
  }

  // 3b. (PR 3 do editor) Os arquivos de vários vídeos por edição vencidos saem do volume e a linha vira `apagado`. Falha aqui vai ao log e a limpeza da E47 segue.
  let arquivosDaEdicaoApagados = 0;
  try {
    arquivosDaEdicaoApagados = await apagarArquivosVencidosDaEdicao(agora, ESTADOS_QUE_PRECISAM_DO_BRUTO);
  } catch (erro) {
    logger.error({ err: erro }, "edicao: a guarda dos arquivos de varios videos falhou");
  }
  // Sem nenhum arquivo e com o bruto já apagado pela guarda: a edição acabou. (PR 3 do editor: "nenhum arquivo" inclui os de `edicao_arquivos`. Se o banco não diz quais edições ainda têm arquivo vivo,
  // ninguém expira nesta rodada: expirar zera o plano, a decisão e a timeline, e esperar uma hora custa muito menos que perder o trabalho de quem ainda tem vídeo no servidor.)
  let comArquivoVivo: number[] | null = [];
  try {
    comArquivoVivo = await edicoesComArquivoVivo();
  } catch (erro) {
    comArquivoVivo = null;
    logger.error({ err: erro }, "edicao: nao foi possivel saber quais edicoes ainda tem arquivos de varios videos; ninguem expira nesta rodada");
  }
  const expiradas =
    comArquivoVivo === null
      ? []
      : await db()
          .update(edicoes)
          .set({ estado: "expirada", decisao: null, resultado: null, timeline: null, atualizadaEm: agora })
          .where(
            and(
              inArray(edicoes.estado, ["guardado", "transcrevendo", "transcrito", "decidindo", "decidido", "verificado", "montando_previa", "previa_pronta", "aprovada", "montando_final", "pronta", "para_revisao"]),
              isNotNull(edicoes.brutoApagadoEm),
              isNull(edicoes.caminhoBruto),
              isNull(edicoes.caminhoEditado),
              comArquivoVivo.length > 0 ? notInArray(edicoes.id, comArquivoVivo) : undefined,
            ),
          )
          .returning({ id: edicoes.id });

  // 4. A transcrição que a fila perdeu.
  const esquecidas = await db()
    .select({ id: edicoes.id })
    .from(edicoes)
    .where(and(eq(edicoes.estado, "guardado"), lt(edicoes.atualizadaEm, antes(TRANSCRICAO_ESQUECIDA_APOS_MS)), lt(edicoes.tentativas, TENTATIVAS_DA_TRANSCRICAO)));
  let reenfileiradas = 0;
  for (const esquecida of esquecidas) {
    try {
      await (deps.enfileirar ?? enfileirarTranscricao)(esquecida.id);
      reenfileiradas += 1;
    } catch (erro) {
      logger.warn({ err: erro, edicaoId: esquecida.id }, "edicao: nao foi possivel enfileirar a transcricao esquecida");
    }
  }

  // 4b. A decisão que a fila perdeu, ou que parou porque a IA estava fora do ar (E47 PR 3): `transcrito` ou `decidido` há mais de 10 minutos.
  const decisoesEsquecidas = await db()
    .select({ id: edicoes.id })
    .from(edicoes)
    .where(and(inArray(edicoes.estado, ["transcrito", "decidido"]), lt(edicoes.atualizadaEm, antes(DECISAO_ESQUECIDA_APOS_MS)), lt(edicoes.tentativasDaDecisao, TENTATIVAS_DA_DECISAO)));
  let decisoesReenfileiradas = 0;
  for (const esquecida of decisoesEsquecidas) {
    try {
      await (deps.enfileirarDecisao ?? enfileirarDecisao)(esquecida.id);
      decisoesReenfileiradas += 1;
    } catch (erro) {
      logger.warn({ err: erro, edicaoId: esquecida.id }, "edicao: nao foi possivel enfileirar a decisao esquecida");
    }
  }

  // 4c. O render (E47 PR 4). O que está sendo montado sem sinal há muito tempo (o contêiner de render caiu) volta para a vez ou, na terceira tentativa perdida, falha; o que espera a vez e a
  // fila perdeu é enfileirado de novo.
  let rendersDevolvidos = 0;
  let rendersDesistidos = 0;
  let rendersReenfileirados = 0;
  for (const perfil of ["previa", "final"] as const) {
    const { espera, montando } = ESTADOS_DO_RENDER[perfil];
    const paradas = await db()
      .select({ id: edicoes.id, tentativas: edicoes.tentativasDoRender, caminhoBruto: edicoes.caminhoBruto, caminhoPrevia: edicoes.caminhoPrevia })
      .from(edicoes)
      .where(and(eq(edicoes.estado, montando), lt(edicoes.atualizadaEm, antes(RENDER_PARADO_APOS_MS))));
    for (const parada of paradas) {
      if (parada.tentativas < TENTATIVAS_DO_RENDER) {
        await db()
          .update(edicoes)
          .set({ estado: espera, progressoDoRender: null, atualizadaEm: agora })
          .where(and(eq(edicoes.id, parada.id), eq(edicoes.estado, montando)));
        rendersDevolvidos += 1;
      } else {
        await apagarArquivoDaEdicao(parada.caminhoBruto);
        await apagarArquivoDaEdicao(parada.caminhoPrevia);
        await db()
          .update(edicoes)
          .set({
            estado: "falhou",
            motivo: fraseDaEdicao("nao-montou"),
            caminhoBruto: null,
            caminhoPrevia: null,
            brutoApagadoEm: agora,
            palavras: null,
            energia: null,
            decisao: null,
            resultado: null,
            timeline: null,
            pedidosDeAjuste: null,
            progressoDoRender: null,
            atualizadaEm: agora,
          })
          .where(and(eq(edicoes.id, parada.id), eq(edicoes.estado, montando)));
        rendersDesistidos += 1;
      }
    }
    const esquecidas = await db()
      .select({ id: edicoes.id, tentativas: edicoes.tentativasDoRender })
      .from(edicoes)
      .where(and(eq(edicoes.estado, espera), lt(edicoes.atualizadaEm, antes(RENDER_ESQUECIDO_APOS_MS)), lt(edicoes.tentativasDoRender, TENTATIVAS_DO_RENDER)));
    for (const esquecida of esquecidas) {
      try {
        await (deps.enfileirarRender ?? ((id, p, s) => enfileirarRender(id, p, s, esquecida.tentativas)))(esquecida.id, perfil, 0);
        rendersReenfileirados += 1;
      } catch (erro) {
        logger.warn({ err: erro, edicaoId: esquecida.id }, "edicao: nao foi possivel enfileirar o render esquecido");
      }
    }
  }

  // 4d. O registro de IA que ainda guarda a fala da pessoa (formato antigo da `saida`): zera. O formato novo tem números onde o antigo tinha listas, então não é tocado.
  const geracoesLimpas = await db()
    .update(geracoesIA)
    .set({ saida: null })
    .where(
      and(
        inArray(geracoesIA.tarefa, [...TAREFAS_DA_EDICAO_COM_FALA]),
        or(sql`jsonb_typeof(${geracoesIA.saida} -> 'trechos') = 'array'`, sql`jsonb_typeof(${geracoesIA.saida} -> 'problemas') = 'array'`),
      ),
    )
    .returning({ id: geracoesIA.id });

  // 5. O que ficou no volume sem dono.
  const comArquivo = await db()
    .select({ bruto: edicoes.caminhoBruto, editado: edicoes.caminhoEditado, previa: edicoes.caminhoPrevia })
    .from(edicoes)
    .where(or(isNotNull(edicoes.caminhoBruto), isNotNull(edicoes.caminhoEditado), isNotNull(edicoes.caminhoPrevia)));
  const nomesComDono = new Set<string>();
  for (const linha of comArquivo) {
    if (linha.bruto) nomesComDono.add(linha.bruto);
    if (linha.editado) nomesComDono.add(linha.editado);
    if (linha.previa) nomesComDono.add(linha.previa);
  }
  // PR 3 do editor: os donos dos arquivos de vários vídeos. Sem a lista inteira, as pastas `take/` e `referencia/` não são varridas (um take vivo pareceria órfão); as antigas são, como sempre.
  let comArquivosDaEdicao = false;
  try {
    for (const nome of await nomesDosArquivosDaEdicaoComDono()) nomesComDono.add(nome);
    comArquivosDaEdicao = true;
  } catch (erro) {
    logger.error({ err: erro }, "edicao: nao foi possivel ler os donos dos arquivos de varios videos; a varredura de take e referencia foi pulada");
  }
  const sobras = await varrerSobrasDoVolume(nomesComDono, agora, IDADE_MINIMA_DO_ORFAO_MS, PARTE_VELHA_APOS_MS, comArquivosDaEdicao);

  // 4e. (E68 A2) O vídeo de animação tem a mesma guarda de 7 dias e a mesma varredura; uma falha aqui nunca derruba a limpeza da edição.
  const animacoesLimpas = await limparAnimacoes(agora).catch((erro: unknown) => {
    logger.warn({ err: erro }, "animacao: a limpeza dos videos de animacao falhou");
    return {};
  });

  return {
    ...animacoesLimpas,
    enviosParados: enviosParados.length,
    transcricoesDevolvidas,
    transcricoesDesistidas,
    decisoesDevolvidas,
    decisoesDesistidas,
    decisoesReenfileiradas,
    rendersDevolvidos,
    rendersDesistidos,
    rendersReenfileirados,
    brutosApagados: brutosVencidos.length,
    editadosApagados: editadosVencidos.length,
    expiradas: expiradas.length,
    reenfileiradas,
    geracoesLimpas: geracoesLimpas.length,
    arquivosDaEdicaoApagados,
    arquivosSemDono: sobras.orfaos,
    partesVelhas: sobras.partes,
    varreduraDosArquivosDaEdicaoPulada: comArquivosDaEdicao ? 0 : 1,
  };
}
