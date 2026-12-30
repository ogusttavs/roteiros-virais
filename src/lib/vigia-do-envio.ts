/**
 * O relógio de quem manda um vídeo pelo navegador: passado o prazo sem chegar nenhum byte, o envio é dado como parado. Conta só o tempo ESPERANDO o navegador: disco lento e Meta lenta não são culpa
 * da pessoa. Serve ao envio que vai para o disco (`gravar-fluxo.ts`) e ao que vai direto para a Meta (`vigiarCorpo`).
 */
import { PRAZO_SEM_BYTES_DO_ENVIO_MS } from "@/config/publicacao";

/** As mensagens são técnicas (vão para o log) e não levam nada da pessoa. */
export const MOTIVO_PARADO = "o envio ficou parado sem mandar nada";

/** Só os testes encurtam. */
export type LimitesDoEnvio = { prazoSemBytesMs?: number };

/** `esperar()` antes de cada leitura do navegador e `chegou(n)` quando ela volta. `aoDesistir` é chamado uma vez, com o motivo. */
export function criarVigiaDoEnvio(aoDesistir: (motivo: string) => void, limites: LimitesDoEnvio = {}) {
  const { prazoSemBytesMs = PRAZO_SEM_BYTES_DO_ENVIO_MS } = limites;
  let relogio: ReturnType<typeof setTimeout> | undefined;
  const encerrar = () => {
    clearTimeout(relogio);
    relogio = undefined;
  };
  return {
    esperar() {
      relogio ??= setTimeout(() => aoDesistir(MOTIVO_PARADO), prazoSemBytesMs);
    },
    chegou(bytes: number) {
      // Um bloco vazio não conta como sinal de vida.
      if (bytes > 0) encerrar();
    },
    encerrar,
  };
}

/**
 * O mesmo relógio para o vídeo que é repassado sem passar por disco. O corpo do navegador NUNCA é cancelado (com uma leitura pendente isso vira uma exceção solta no processo): quando o relógio
 * desiste, ou quando quem consome desiste (a Meta recusou, a rede caiu), o resto é lido e jogado fora, para não se acumular na memória.
 */
export function vigiarCorpo(corpo: ReadableStream<Uint8Array>, limites: LimitesDoEnvio = {}) {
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
  const vigia = criarVigiaDoEnvio((porque) => {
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
        if (!encerrado) controle.error(erro);
      }
    },
    cancel() {
      desistir();
    },
  });

  return {
    corpo: vigiado,
    /** Preenchido só quando foi o relógio que encerrou. */
    motivo: () => motivo,
    encerrar: vigia.encerrar,
  };
}
