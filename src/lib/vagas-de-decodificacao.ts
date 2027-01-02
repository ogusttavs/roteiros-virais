/**
 * Quantas decodificações de fala rodam juntas neste processo. O teto por marca (`servicos/teto-de-fala.ts`) não basta: o contêiner do aplicativo é um
 * só, e cada ffmpeg gasta memória e processador de todo mundo. Uma marca decodifica uma de cada vez (os outros pedidos dela esperam), para que ninguém
 * tome as três vagas sozinho. Quem não consegue a vez num tempo curto é recusado, em vez de empilhar áudio na memória.
 *
 * O contador fica no `globalThis`: o build do Next embute este arquivo em mais de um pacote do servidor, e uma variável de módulo daria um teto para
 * cada cópia (como em `reserva-de-envio.ts`).
 */
export const DECODIFICACOES_JUNTAS_MAXIMAS = 3;
export const FILA_DE_DECODIFICACAO_MAXIMA = 12;
/** Uma decodificação honesta leva bem menos de um segundo: esperar mais que isto é sinal de servidor ocupado. */
export const ESPERA_PELA_VEZ_MS = 5_000;

/** Não houve vaga a tempo. Defeito nenhum no áudio: é o servidor que está ocupado. */
export class ErroServidorOcupado extends Error {}

type Pedido = { marca: number; entrar: () => void };
type Vagas = { decodificando: Set<number>; fila: Pedido[] };

const vagas = ((globalThis as { __rvDecodificacoes?: Vagas }).__rvDecodificacoes ??= { decodificando: new Set<number>(), fila: [] });

const cabe = (marca: number) => vagas.decodificando.size < DECODIFICACOES_JUNTAS_MAXIMAS && !vagas.decodificando.has(marca);

/** Chama, na ordem de chegada, quem já cabe: uma marca que está decodificando não segura a fila das outras. */
function andarAFila(): void {
  for (let i = 0; i < vagas.fila.length; ) {
    if (cabe(vagas.fila[i].marca)) vagas.fila.splice(i, 1)[0].entrar();
    else i++;
  }
}

function esperarAVez(marca: number, esperaMs: number): Promise<void> {
  if (cabe(marca)) {
    vagas.decodificando.add(marca);
    return Promise.resolve();
  }
  if (vagas.fila.length >= FILA_DE_DECODIFICACAO_MAXIMA) return Promise.reject(new ErroServidorOcupado("fila de decodificacao cheia"));
  return new Promise((resolver, rejeitar) => {
    const pedido: Pedido = {
      marca,
      entrar: () => {
        clearTimeout(prazo);
        vagas.decodificando.add(marca);
        resolver();
      },
    };
    const prazo = setTimeout(() => {
      vagas.fila.splice(vagas.fila.indexOf(pedido), 1);
      rejeitar(new ErroServidorOcupado("passou do tempo esperando a vez de decodificar"));
    }, esperaMs);
    vagas.fila.push(pedido);
  });
}

export async function comVezDeDecodificar<T>(marca: number, tarefa: () => Promise<T>, esperaMs: number = ESPERA_PELA_VEZ_MS): Promise<T> {
  await esperarAVez(marca, esperaMs);
  try {
    return await tarefa();
  } finally {
    vagas.decodificando.delete(marca);
    andarAFila();
  }
}
