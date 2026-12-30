/**
 * Grava o corpo de um pedido em disco, em fluxo, nos envios de vídeo (para editar, `edicao/arquivos.ts`; para publicar, `lib/video-temporario.ts`).
 *
 * A regra deste laço: nada que viva o envio inteiro pode guardar o resultado de um passo. Cada espera (a leitura, o `drain`) é uma promessa nova, que o erro de escrita ou o "cancelar" encerram por
 * um aviso só (`parar`). Disputar cada leitura contra uma mesma promessa que nunca termina prendia todos os blocos na memória (medido em 30/12/2026: 100 MB enviados, 100 MB presos), e alguns
 * envios de 300 MB juntos derrubariam o app.
 */
import { once } from "node:events";
import { createWriteStream } from "node:fs";
import { rename, rm } from "node:fs/promises";
import { finished } from "node:stream/promises";

import { PRAZO_SEM_BYTES_DO_ENVIO_MS } from "@/config/publicacao";

/** A mensagem é técnica e não leva nada da pessoa: quem chama a repete no erro dele. */
export class ErroAoGravarFluxo extends Error {
  constructor(mensagem: string) {
    super(mensagem);
    this.name = "ErroAoGravarFluxo";
  }
}

/**
 * O corpo vai para `parcial` e só vira `destino` (por `rename`) quando chega inteiro, com exatamente o tamanho declarado. O `sinal` interrompe na hora, mesmo com o navegador parado sem mandar nada.
 * Navegador que para de mandar: passado o prazo sem chegar nenhum byte, o envio termina como interrompido (não depende do corte do servidor).
 * Quando a função termina, bem ou mal, o arquivo está FECHADO; em qualquer falha o parcial é apagado.
 */
export async function gravarFluxoNoDisco(entrada: {
  corpo: ReadableStream<Uint8Array>;
  parcial: string;
  destino: string;
  tamanho: number;
  sinal?: AbortSignal;
  /** Só os testes encurtam. */
  prazoSemBytesMs?: number;
}): Promise<void> {
  const { corpo, parcial, destino, tamanho, sinal, prazoSemBytesMs = PRAZO_SEM_BYTES_DO_ENVIO_MS } = entrada;
  const saida = createWriteStream(parcial);
  const leitor = corpo.getReader();

  let falha: Error | undefined;
  let pararAtual: ((erro: Error) => void) | undefined;
  const parar = (erro: Error) => {
    falha ??= erro;
    pararAtual?.(falha);
  };
  const ouParar = <T>(passo: Promise<T>) =>
    new Promise<T>((resolver, rejeitar) => {
      pararAtual = rejeitar;
      passo.then(resolver, rejeitar);
      if (falha) rejeitar(falha);
    });
  const aoCancelar = () => parar(new ErroAoGravarFluxo("o envio foi interrompido"));
  saida.on("error", parar);
  sinal?.addEventListener("abort", aoCancelar, { once: true });
  if (sinal?.aborted) aoCancelar();

  // O relógio do navegador parado: corre só enquanto se espera a leitura (a do disco não é culpa da pessoa) e zera quando chegam bytes.
  let relogio: ReturnType<typeof setTimeout> | undefined;
  const desarmar = () => {
    clearTimeout(relogio);
    relogio = undefined;
  };
  let contados = 0;
  try {
    for (;;) {
      // Com o navegador rápido a leitura já vem pronta e ganharia do aviso: por isso a conferência a cada volta.
      if (falha) throw falha;
      relogio ??= setTimeout(() => parar(new ErroAoGravarFluxo("o envio ficou parado sem mandar nada")), prazoSemBytesMs);
      const { done, value } = await ouParar(leitor.read());
      if (done) break;
      if (value.byteLength === 0) continue;
      desarmar();
      contados += value.byteLength;
      if (contados > tamanho) throw new ErroAoGravarFluxo("o video e maior do que o declarado");
      if (!saida.write(value)) await ouParar(once(saida, "drain"));
    }
    desarmar();
    if (contados !== tamanho) throw new ErroAoGravarFluxo("o video e menor do que o declarado");
    // Espera o arquivo FECHAR (não basta ter sido escrito): a conta dos envios abertos só baixa depois disto.
    saida.end();
    await finished(saida);
    if (falha) throw falha;
    await rename(parcial, destino);
  } catch (erro) {
    // Fecha o arquivo ANTES de apagar: apagar com ele ainda aberto deixa o arquivo (no Windows nem apaga).
    if (!saida.closed) {
      await new Promise<void>((resolver) => {
        saida.once("close", () => resolver());
        saida.destroy();
      });
    }
    await rm(parcial, { force: true }).catch(() => undefined);
    throw erro instanceof ErroAoGravarFluxo ? erro : new ErroAoGravarFluxo("nao foi possivel guardar o video");
  } finally {
    desarmar();
    sinal?.removeEventListener("abort", aoCancelar);
    // Sem `leitor.cancel()`: no Node, cancelar com uma leitura pendente e o envio terminar depois vira uma exceção solta no processo. Quem fecha a conexão é a resposta (`lib/envio-da-edicao.ts`).
    leitor.releaseLock?.();
  }
}
