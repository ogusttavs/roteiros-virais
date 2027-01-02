/**
 * O momento (V9a, item 3, "Gravar agora"): transcreve o áudio enviado pela
 * Groq e separa os três campos com a tarefa `lerMomento`.
 * `src/app/api/momento/transcrever/route.ts` só cuida de sessão e do corpo
 * da requisição; a lógica de verdade mora aqui, e `momento/acoes.ts` chama
 * `lerMomentoDeTexto` direto no caminho por texto (a pessoa ignorou o áudio
 * e escreveu) e via Server Action depois da transcrição (o caminho por
 * áudio).
 *
 * V9b, item 1 ("mesmo botão de áudio da V9a, mesma rota, mesmo limite"): a
 * transcrição (`transcreverAudioEnviado`) saiu daqui separada de
 * `lerMomentoDeTexto`, para a rota devolver só o texto transcrito e quem
 * chama decidir se separa em momento (`lerMomento`) ou em dias de agenda
 * (`lerAgenda`, `servicos/plano.ts`). Antes da V9b, a rota fazia as duas
 * coisas numa chamada só; a divisão custa uma chamada a mais do navegador
 * para a Server Action, sem chamada de IA extra.
 */
import { randomUUID } from "node:crypto";
import { writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { sql } from "drizzle-orm";

import { SEGUNDOS_MINIMOS_COBRADOS_GROQ } from "@/config/precos-ia";
import { db } from "@/db";
import { consumoApi } from "@/db/schema";
import { gerarEstruturado } from "@/ia/cliente";
import * as lerMomentoIA from "@/ia/prompts/lerMomento";
import { registrarGeracao } from "@/ia/registro";
import { apagarAudio } from "@/jobs/audio";
import { decodificarFala, ErroAudioIlegivel, ErroAudioLongo } from "@/jobs/decodificar-fala";
import { ErroGroqTempoLimite, transcreverAudio } from "@/jobs/groq-api";
import { hojeISO } from "@/lib/config";
import { logger } from "@/lib/log";
import { encerrarFala, reservarFala, type ReservaDeFala } from "@/servicos/teto-de-fala";
import { textosMomento } from "@/textos/momento";

export class ErroMomento extends Error {}

/** O `MediaRecorder` do navegador para no máximo isso (PROXIMO.md, item 3); a rota recusa áudio mais longo. */
export const LIMITE_SEGUNDOS_AUDIO = 120;

/**
 * O maior arquivo que a rota aceita. A maior gravação das telas é de 2 minutos (`useGravadorDeAudio`), e o navegador grava áudio a bem menos de
 * 320 kbit/s (4,8 MB em 2 minutos): 8 MB é folga, e não os 25 MB da Groq. A rota confere isto antes de ler `audio.arrayBuffer()`, pelo `size`
 * do próprio `File` do FormData (item 0.2 da revisão do PR #55).
 */
export const LIMITE_TAMANHO_AUDIO_BYTES = 8 * 1024 * 1024;

/**
 * Passou disto, o áudio nem vai para a Groq (`jobs/decodificar-fala.ts` mede antes). A tela para em 2 minutos (o relógio do celular pode atrasar um
 * pouco), então um áudio bem mais longo só chega de quem passou por cima dela.
 */
export const LIMITE_SEGUNDOS_TRANSCRITOS = 180;

/**
 * `MediaRecorder` grava webm/opus no Chrome e no Android, mp4/aac no Safari
 * (PROXIMO.md, item 3: "aceitar os dois com mimeType"). A extensão é só
 * para o arquivo temporário ter um nome legível: o ffmpeg decide o formato
 * pelos primeiros bytes, e a Groq recebe o WAV que ele gera.
 */
const EXTENSAO_POR_TIPO_MIME: Record<string, string> = {
  "audio/webm": "webm",
  "audio/mp4": "mp4",
  "audio/aac": "aac",
  "audio/mpeg": "mp3",
  "audio/ogg": "ogg",
  "audio/wav": "wav",
};

export function extensaoDoTipoMime(tipoMime: string): string {
  const base = tipoMime.split(";")[0]?.trim() ?? tipoMime;
  return EXTENSAO_POR_TIPO_MIME[base] ?? "webm";
}

/** Escreve o áudio enviado num arquivo temporário; devolve o caminho (`apagarAudio` limpa depois). */
export async function salvarAudioTemporario(bytes: Buffer, tipoMime: string): Promise<string> {
  const caminho = join(tmpdir(), `momento-${randomUUID()}.${extensaoDoTipoMime(tipoMime)}`);
  await writeFile(caminho, bytes);
  return caminho;
}

/**
 * Registra o consumo da Groq em `consumo_api`, fonte "groq" (PROXIMO.md,
 * item 3, "o custo entra em consumo_api na fonte groq como a transcrição de
 * vídeo"). Divergência registrada em `TODO.md`: `jobs/transcrever.ts` não
 * grava em `consumo_api` hoje, só no resumo do job
 * (`custoEstimadoGroqUsd`); esta é a primeira vez que a Groq entra nessa
 * tabela. `unidades` são segundos de áudio, como a Groq mediu.
 */
async function registrarConsumoGroq(segundos: number): Promise<void> {
  const unidades = Math.max(1, Math.round(segundos));
  await db()
    .insert(consumoApi)
    .values({ fonte: "groq", data: hojeISO(), unidades })
    .onConflictDoUpdate({
      target: [consumoApi.fonte, consumoApi.data],
      set: { unidades: sql`${consumoApi.unidades} + ${unidades}`, atualizadoEm: new Date() },
    });
}

export type CamposMomento = { onde: string; oQueEstaAcontecendo: string; oQueDaParaMostrar: string };

/**
 * A tarefa `lerMomento` (barata, sem verificador, mesmo espírito de
 * `classificarAbertura`, ver `ia/prompts/lerMomento.ts`): separa o texto
 * (falado ou digitado) nos três campos da folha.
 *
 * `clienteId` (achado A4 da auditoria de 26/11/2026): a marca de quem pediu. Com ela a chamada passa pelo freio de gasto
 * (`ia/freio.ts`) e o custo conta para a marca; antes a leitura não levava marca e ficava fora da conta do freio.
 */
export async function lerMomentoDeTexto(texto: string, clienteId?: number): Promise<CamposMomento> {
  const resultado = await gerarEstruturado({
    clienteId,
    tarefa: "lerMomento",
    nivel: lerMomentoIA.nivel,
    effort: lerMomentoIA.esforco,
    schema: lerMomentoIA.schema,
    sistemaEstavel: lerMomentoIA.montarSistemaEstavel(),
    entrada: lerMomentoIA.montarEntrada({ texto }),
  });

  await registrarGeracao({
    tarefa: "lerMomento",
    versaoPrompt: lerMomentoIA.versao,
    modelo: resultado.modelo,
    nivel: lerMomentoIA.nivel,
    clienteId,
    entradas: { texto },
    saida: resultado.dados,
    uso: {
      tokensEntrada: resultado.tokensEntrada,
      tokensSaida: resultado.tokensSaida,
      tokensCacheLeitura: resultado.tokensCacheLeitura,
      tokensCacheEscrita: resultado.tokensCacheEscrita,
    },
  });

  return resultado.dados;
}

export type ResultadoTranscricao = { transcricao: string };

/**
 * `/api/momento/transcrever` (V9a e V9b, "mesma rota" para o momento e para
 * a agenda): decodifica o áudio enviado no servidor, chama a Groq com o som
 * decodificado, e sempre apaga os temporários (sucesso ou erro). Devolve só o
 * texto transcrito; separar em campos (momento ou agenda) é responsabilidade
 * de quem chama, depois desta função. `duracaoS` vem do navegador e só serve
 * para recusar cedo: o teto diário da marca (`teto-de-fala.ts`) reserva o que
 * o servidor mediu e acerta pelo que a Groq mede.
 */
export async function transcreverAudioEnviado(
  bytes: Buffer,
  tipoMime: string,
  duracaoS: number,
  clienteId: number,
  /** Pedaço da prévia ao vivo: tem menos vagas juntas que a fala definitiva (`teto-de-fala.ts`). */
  previa = false,
): Promise<ResultadoTranscricao> {
  if (duracaoS > LIMITE_SEGUNDOS_AUDIO) {
    throw new ErroMomento(`audio maior que o limite de ${LIMITE_SEGUNDOS_AUDIO}s: ${duracaoS}s`);
  }

  const temporarios: string[] = [];
  let reserva: ReservaDeFala | undefined;
  // 0 devolve a reserva: é o que vale se algo falhar antes de a Groq ouvir o áudio.
  let usados = 0;
  try {
    let somDecodificado = "";
    // A vaga da marca vem antes do ffmpeg; o que se reserva é a duração medida aqui, com o mínimo que a Groq cobra.
    reserva = await reservarFala(
      clienteId,
      async () => {
        const enviado = await salvarAudioTemporario(bytes, tipoMime);
        temporarios.push(enviado);
        const { wav, segundos } = await decodificarFala(enviado, bytes, LIMITE_SEGUNDOS_TRANSCRITOS, { marca: clienteId });
        somDecodificado = await salvarAudioTemporario(wav, "audio/wav");
        temporarios.push(somDecodificado);
        return Math.max(SEGUNDOS_MINIMOS_COBRADOS_GROQ, Math.ceil(segundos));
      },
      { previa, minimo: SEGUNDOS_MINIMOS_COBRADOS_GROQ },
    );

    let ouvido;
    try {
      ouvido = await transcreverAudio(somDecodificado, "pt");
    } catch (erro) {
      // Tempo esgotado: o áudio pode ter sido ouvido e cobrado; devolver deixaria repetir isso de graça.
      if (erro instanceof ErroGroqTempoLimite) usados = reserva.segundos;
      throw erro;
    }
    // Sem duração na resposta, vale o reservado: de graça, nunca. No teto entra o que a Groq cobra (o mínimo por pedido incluído).
    const ouvidosS = ouvido.duracaoS > 0 ? Math.ceil(ouvido.duracaoS) : reserva.segundos;
    usados = Math.max(SEGUNDOS_MINIMOS_COBRADOS_GROQ, ouvidosS);
    await registrarConsumoGroq(ouvidosS).catch((erro) => {
      // Nunca derruba a transcrição por causa da cota (mesmo espírito de curva-cliente.ts): registrar é
      // um bônus para acompanhar custo, não uma condição para a pessoa conseguir o roteiro.
      logger.error({ err: erro }, "nao foi possivel registrar o consumo da groq (momento)");
    });

    if (!ouvido.texto.trim()) {
      throw new ErroMomento("a transcricao veio vazia.");
    }

    return { transcricao: ouvido.texto };
  } catch (erro) {
    if (erro instanceof ErroAudioIlegivel) throw new ErroMomento(textosMomento.audioIlegivel);
    if (erro instanceof ErroAudioLongo) throw new ErroMomento(textosMomento.audioLongo);
    throw erro;
  } finally {
    if (reserva) {
      await encerrarFala(reserva, usados).catch((erro) => {
        logger.error({ err: erro, clienteId }, "nao foi possivel acertar o teto de fala");
      });
    }
    await Promise.all(temporarios.map(apagarAudio));
  }
}
