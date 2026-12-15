/**
 * Porta unica para toda chamada de IA (plataforma/CLAUDE.md: nada fora de
 * src/ia/ importa o SDK; scripts/verificar-import-sdk.test.ts trava isso).
 * Uso e formas exatas em estrategia/referencia-sdk-anthropic.md.
 */
import Anthropic, { APIConnectionError, APIError, RateLimitError } from "@anthropic-ai/sdk";
import { zodOutputFormat } from "@anthropic-ai/sdk/helpers/zod";
import type { z } from "zod";

import { config } from "@/lib/config";

import { causaDoErroDaApi, ErroIA, FRASE_GENERICA_DO_CLIENTE } from "./erro";
import { registrarFalhaDaIA } from "./falha-da-ia";
import { comFreioDeGasto } from "./freio";
import { gerarMock } from "./mock";
import type { EsforcoIA, ImagemEntrada, NivelIA, ResultadoGeracao, TarefaIA } from "./tipos";

const LIMITE_STREAMING = 4000;
const MAX_TOKENS_PADRAO = 16000;

let clienteAnthropic: Anthropic | null = null;

/** O cliente do SDK, um só por processo. Exportado só para `busca-na-web.ts` (a busca na web não é saída estruturada), que também mora em `src/ia/`. */
export function anthropic(): Anthropic {
  if (!clienteAnthropic) clienteAnthropic = new Anthropic();
  return clienteAnthropic;
}

export type ParametrosGeracao<T> = {
  tarefa: TarefaIA;
  nivel: NivelIA;
  schema: z.ZodType<T>;
  /** Regras, rubrica, perfil compilado, modelo do nicho: cacheado, nunca data ou id. */
  sistemaEstavel: string;
  /** Bloco de sistema nao cacheado, raro; a parte que muda vai em `entrada`. */
  sistemaVariavel?: string;
  entrada: string;
  imagens?: ImagemEntrada[];
  maxTokens?: number;
  effort?: EsforcoIA;
  /**
   * A marca que paga esta chamada (achado A4 da auditoria de 26/11/2026): com ela a chamada passa pelo freio de gasto (`freio.ts`), que recusa quando a marca passou do limite da hora ou
   * do dia. Sem ela (tarefa do setor ou do sistema), não há freio. Quem registra a geração com `clienteId` passa o mesmo aqui.
   */
  clienteId?: number;
  /**
   * R3: avisa quando a resposta começa a chegar (`message_start`), que é quando o cache do sistema já existe para a próxima chamada igual. Pode ser chamado mais de uma vez (segunda
   * tentativa); quem não pede não muda nada. Sem transmissão (saída curta), avisa quando a resposta chega.
   */
  aoComecarAResponder?: () => void;
};

/** O aviso nunca derruba a chamada que já está paga. */
function avisarComeco(params: { aoComecarAResponder?: () => void }): void {
  try {
    params.aoComecarAResponder?.();
  } catch {
    // quem escuta trata o próprio erro
  }
}

export async function gerarEstruturado<T>(
  params: ParametrosGeracao<T>,
): Promise<ResultadoGeracao<T>> {
  // O freio vale também no simulador (custo zero, então só freia quando o teste grava gasto de propósito): é assim que o teste prova o caminho inteiro.
  return comFreioDeGasto(params.clienteId, params.tarefa, async () => {
    try {
      if (config.ia.provedor === "mock") {
        avisarComeco(params);
        return await gerarMock(params);
      }
      return await gerarReal(params);
    } catch (erro) {
      // A causa conhecida (crédito, sobrecarga, chave) fica anotada para o Início do admin; a anotação nunca muda o erro que sobe.
      if (erro instanceof ErroIA && erro.causa) await registrarFalhaDaIA(erro.causa, params.tarefa);
      throw erro;
    }
  });
}

async function gerarReal<T>(params: ParametrosGeracao<T>): Promise<ResultadoGeracao<T>> {
  const modelo = params.nivel === "forte" ? config.ia.modeloForte : config.ia.modeloBarato;
  const maxTokens = params.maxTokens ?? MAX_TOKENS_PADRAO;

  // Hotfix de 30/09/2026 (achado em produção na primeira pesquisa de setor): um texto com metade
  // de emoji solta (par substituto partido por um `slice`) vira `\ud83d` no JSON e o servidor
  // rejeita o corpo inteiro com 400 ("unexpected end of hex escape"). `toWellFormed` troca a
  // metade solta por U+FFFD; texto bem formado passa igual.
  const system: Anthropic.TextBlockParam[] = [
    { type: "text", text: params.sistemaEstavel.toWellFormed(), cache_control: { type: "ephemeral" } },
  ];
  if (params.sistemaVariavel) {
    system.push({ type: "text", text: params.sistemaVariavel.toWellFormed() });
  }

  const entrada = params.entrada.toWellFormed();
  const content: Anthropic.MessageParam["content"] = params.imagens?.length
    ? [
        ...params.imagens.map((imagem): Anthropic.ImageBlockParam => ({
          type: "image",
          source: { type: "base64", media_type: imagem.mediaType, data: imagem.base64 },
        })),
        { type: "text", text: entrada },
      ]
    : entrada;

  const outputConfig: Anthropic.OutputConfig = { format: zodOutputFormat(params.schema) };
  if (params.effort && params.nivel === "forte") {
    outputConfig.effort = params.effort;
  }

  const corpo: Anthropic.MessageCreateParamsNonStreaming = {
    model: modelo,
    max_tokens: maxTokens,
    system,
    messages: [{ role: "user", content }],
    output_config: outputConfig,
  };

  let mensagem: Anthropic.Message & { parsed_output?: T | null };
  try {
    if (maxTokens > LIMITE_STREAMING) {
      const transmissao = anthropic().messages.stream(corpo);
      if (params.aoComecarAResponder) {
        transmissao.on("streamEvent", (evento) => {
          if (evento.type === "message_start") avisarComeco(params);
        });
      }
      mensagem = await transmissao.finalMessage();
    } else {
      mensagem = await anthropic().messages.parse(corpo);
      avisarComeco(params);
    }
  } catch (erro) {
    throw traduzirErro(erro, params.tarefa);
  }

  if (mensagem.stop_reason === "refusal") {
    throw new ErroIA(`recusa do modelo na tarefa "${params.tarefa}"`);
  }
  if (mensagem.stop_reason === "max_tokens") {
    throw new ErroIA(`saida truncada na tarefa "${params.tarefa}" (max_tokens ${maxTokens})`);
  }

  const dados = mensagem.parsed_output;
  if (dados === null || dados === undefined) {
    throw new ErroIA(`saida da tarefa "${params.tarefa}" nao validou o schema`);
  }

  return {
    dados,
    modelo,
    tokensEntrada: mensagem.usage.input_tokens,
    tokensSaida: mensagem.usage.output_tokens,
    tokensCacheLeitura: mensagem.usage.cache_read_input_tokens ?? 0,
    tokensCacheEscrita: mensagem.usage.cache_creation_input_tokens ?? 0,
  };
}

/** Exportado para `busca-na-web.ts`: o mesmo texto de erro das outras tarefas. */
export function traduzirErro(erro: unknown, tarefa: TarefaIA): ErroIA {
  if (erro instanceof RateLimitError) {
    return new ErroIA(`limite de taxa da API na tarefa "${tarefa}": ${erro.message}`, FRASE_GENERICA_DO_CLIENTE, causaDoErroDaApi(erro.status, erro.message) ?? "sobrecarga");
  }
  if (erro instanceof APIConnectionError) {
    return new ErroIA(`falha de rede com a API na tarefa "${tarefa}": ${erro.message}`);
  }
  if (erro instanceof APIError) {
    return new ErroIA(`erro da API (${erro.status}) na tarefa "${tarefa}": ${erro.message}`, FRASE_GENERICA_DO_CLIENTE, causaDoErroDaApi(erro.status, erro.message));
  }
  return new ErroIA(`erro inesperado na tarefa "${tarefa}": ${String(erro)}`);
}
