/**
 * O relógio de quem manda um vídeo pelo navegador. Dois limites: passado o prazo sem chegar nenhum byte, o envio é dado como parado; e, depois da primeira janela, duas janelas de espera seguidas
 * abaixo do ritmo médio mínimo encerram o envio como lento (uma só é o sinal que caiu e voltou). Conta só o tempo ESPERANDO o navegador: disco lento e Meta lenta não são culpa da pessoa. Serve ao
 * envio que vai para o disco (`gravar-fluxo.ts`) e ao que vai direto para a Meta (`vigiarCorpo`).
 */
import { JANELA_DO_RITMO_DO_ENVIO_MS, PRAZO_SEM_BYTES_DO_ENVIO_MS, RITMO_MINIMO_DO_ENVIO_BYTES_POR_S } from "@/config/publicacao";

/** As mensagens são técnicas (vão para o log) e não levam nada da pessoa. */
export const MOTIVO_PARADO = "o envio ficou parado sem mandar nada";
export const MOTIVO_LENTO = "o envio ficou lento demais";
export const MOTIVO_CAIU = "a conexao do navegador caiu";

/** Só os testes mudam. */
export type LimitesDoEnvio = { prazoSemBytesMs?: number; janelaDoRitmoMs?: number; ritmoMinimoBytesPorS?: number };

/**
 * `esperar()` antes de cada leitura do navegador e `chegou(n)` quando ela volta; `tamanho` é o declarado pelo navegador (chegando tudo, o ritmo não importa mais). `aoDesistir` recebe o motivo.
 */
export function criarVigiaDoEnvio(tamanho: number, aoDesistir: (motivo: string) => void, limites: LimitesDoEnvio = {}) {
  const { prazoSemBytesMs = PRAZO_SEM_BYTES_DO_ENVIO_MS, janelaDoRitmoMs = JANELA_DO_RITMO_DO_ENVIO_MS, ritmoMinimoBytesPorS = RITMO_MINIMO_DO_ENVIO_BYTES_POR_S } = limites;
  let relogio: ReturnType<typeof setTimeout> | undefined;
  let desde: number | undefined;
  // A janela em curso: quanto se esperou e quanto chegou. A primeira não é cobrada (conexão ainda pegando ritmo).
  let esperado = 0;
  let naJanela = 0;
  let janelas = 0;
  let ruinsSeguidas = 0;
  let total = 0;
  const encerrar = () => {
    clearTimeout(relogio);
    relogio = undefined;
  };
  return {
    esperar() {
      desde = performance.now();
      relogio ??= setTimeout(() => aoDesistir(MOTIVO_PARADO), prazoSemBytesMs);
    },
    chegou(bytes: number) {
      if (desde !== undefined) esperado += performance.now() - desde;
      desde = undefined;
      // Um bloco vazio não conta como sinal de vida.
      if (bytes === 0) return;
      encerrar();
      naJanela += bytes;
      total += bytes;
      if (esperado < janelaDoRitmoMs) return;
      const ruim = janelas > 0 && naJanela * 1000 < ritmoMinimoBytesPorS * esperado;
      ruinsSeguidas = ruim ? ruinsSeguidas + 1 : 0;
      janelas += 1;
      esperado = 0;
      naJanela = 0;
      if (ruinsSeguidas >= 2 && total < tamanho) aoDesistir(MOTIVO_LENTO);
    },
    encerrar,
  };
}

/**
 * Os mesmos limites para o vídeo que é repassado sem passar por disco. O corpo do navegador NUNCA é cancelado (com uma leitura pendente isso vira uma exceção solta no processo): quando o relógio
 * desiste, ou quando quem consome desiste (a Meta recusou, a rede caiu), o resto é lido e jogado fora, para não se acumular na memória.
 */
export function vigiarCorpo(corpo: ReadableStream<Uint8Array>, tamanho: number, limites: LimitesDoEnvio = {}) {
  const leitor = corpo.getReader();
  let motivo: string | undefined;
  let encerrado = false;
  let controle!: ReadableStreamDefaultController<Uint8Array>;

  const escoar = async () => {
    try {
      while (!(await leitor.read()).done);
    } catch {
      // A conexão fechou: não há mais o que ler.
    }
  };
  const desistir = () => {
    encerrado = true;
    vigia.encerrar();
    void escoar();
  };
  const vigia = criarVigiaDoEnvio(tamanho, (porque) => {
    if (encerrado) return;
    motivo = porque;
    controle.error(new Error(porque));
    desistir();
  }, limites);

  const vigiado = new ReadableStream<Uint8Array>({
    start(c) {
      controle = c;
    },
    async pull() {
      vigia.esperar();
      try {
        const { done, value } = await leitor.read();
        if (encerrado) return;
        if (done) {
          vigia.encerrar();
          controle.close();
          return;
        }
        vigia.chegou(value.byteLength);
        if (!encerrado) controle.enqueue(value);
      } catch (erro) {
        vigia.encerrar();
        if (encerrado) return;
        motivo = MOTIVO_CAIU;
        controle.error(erro);
      }
    },
    cancel() {
      desistir();
    },
  });

  return {
    corpo: vigiado,
    /** Preenchido quando quem falhou foi o navegador: parou, ficou lento demais ou a conexão caiu. */
    motivo: () => motivo,
    encerrar: vigia.encerrar,
  };
}
