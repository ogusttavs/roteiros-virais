/**
 * O que o arquivo DECLARA ter, lido direto das caixas do MP4 e do MOV, em pedaços de 4 kB. O ffmpeg reserva a tabela de amostras por essas contagens (`stsz` e `trun`) ao abrir, antes de ler
 * pacote nenhum, e o ffprobe não as mostra: quando a tabela passa do teto de memória da sondagem ele a descarta em silêncio, e o worker e o render, com teto maior, a montam (18 faixas de dados
 * mentirosas num arquivo de 440 kB: 402 MB por abertura). As contagens de `stts` e `ctts` foram medidas e não custam memória (ffmpeg 9.1); `stco` e `stsc` além do que a caixa traz o próprio ffmpeg ignora ou recusa.
 */
import { open, type FileHandle } from "node:fs/promises";

/** As caixas em que o ffmpeg entra. Faixa escondida fora delas aparece no ffprobe e não aqui: a contagem de faixas não bate e o arquivo é recusado. */
const CONTEINERES = new Set(["moov", "trak", "mdia", "minf", "stbl", "edts", "dinf", "udta", "meta", "mvex", "moof", "traf", "tref", "wave", "sinf", "schi", "clip", "matt"]);
/** O ffmpeg recusa além de 10. */
const PROFUNDIDADE_MAXIMA = 10;
/** Três minutos com um fragmento por quadro a 240 quadros por segundo dão umas 360 mil. */
const CAIXAS_MAXIMAS = 500_000;
const JANELA = 4096;

export type Declarado = {
  /** As amostras de cada `trak`, na ordem do arquivo, que é a ordem das faixas no ffprobe. */
  faixas: number[];
  /** As amostras dos fragmentos (`trun`) e de tabela fora de `trak`. */
  soltas: number;
  /** `moov` comprimido (`cmov`), ou caixas demais ou fundas demais: o ffmpeg pode abrir o que não se lê aqui. */
  ilegivel: boolean;
};

export async function lerDeclarado(caminho: string): Promise<Declarado> {
  const arquivo = await open(caminho, "r");
  try {
    return await percorrerArquivo(arquivo);
  } finally {
    await arquivo.close();
  }
}

async function percorrerArquivo(arquivo: FileHandle): Promise<Declarado> {
  const { size } = await arquivo.stat();
  const declarado: Declarado = { faixas: [], soltas: 0, ilegivel: false };
  let janela = Buffer.alloc(0);
  let inicioDaJanela = 0;
  let caixas = 0;

  const ler = async (posicao: number, quantos: number): Promise<Buffer> => {
    if (posicao < inicioDaJanela || posicao + quantos > inicioDaJanela + janela.length) {
      const nova = Buffer.alloc(JANELA);
      const { bytesRead } = await arquivo.read(nova, 0, JANELA, posicao);
      janela = nova.subarray(0, bytesRead);
      inicioDaJanela = posicao;
    }
    return janela.subarray(posicao - inicioDaJanela, posicao - inicioDaJanela + quantos);
  };
  const numero = async (posicao: number) => {
    const b = await ler(posicao, 4);
    return b.length === 4 ? b.readUInt32BE(0) : 0;
  };

  const percorrer = async (inicio: number, fim: number, profundidade: number, faixa: number | null): Promise<void> => {
    let posicao = inicio;
    while (posicao + 8 <= fim && !declarado.ilegivel) {
      const cabecalho = await ler(posicao, 16);
      if (cabecalho.length < 8) return;
      let tamanho = cabecalho.readUInt32BE(0);
      const nome = cabecalho.toString("latin1", 4, 8);
      let cabeca = 8;
      if (tamanho === 1) {
        if (cabecalho.length < 16) return;
        tamanho = Number(cabecalho.readBigUInt64BE(8));
        cabeca = 16;
      } else if (tamanho === 0) tamanho = fim - posicao;
      // Como o ffmpeg: caixa menor que o próprio cabeçalho encerra o nível; maior que a de fora é cortada nela.
      if (tamanho < cabeca) return;
      const fimDaCaixa = Math.min(posicao + tamanho, fim);
      const corpo = posicao + cabeca;
      if (++caixas > CAIXAS_MAXIMAS || profundidade > PROFUNDIDADE_MAXIMA || nome === "cmov") {
        declarado.ilegivel = true;
        return;
      }

      if (nome === "stsz" || nome === "stz2") {
        const amostras = await numero(corpo + 8);
        if (faixa === null) declarado.soltas += amostras;
        else declarado.faixas[faixa] += amostras;
      } else if (nome === "trun") declarado.soltas += await numero(corpo + 4);
      else if (CONTEINERES.has(nome)) {
        const daqui = nome === "trak" ? declarado.faixas.push(0) - 1 : faixa;
        // O `meta` do MP4 tem 4 bytes de versão antes das caixas de dentro; o do QuickTime não.
        const pulo = nome === "meta" && (await ler(corpo + 4, 4)).toString("latin1") !== "hdlr" ? 4 : 0;
        await percorrer(corpo + pulo, fimDaCaixa, profundidade + 1, daqui);
      }
      posicao = fimDaCaixa;
    }
  };

  await percorrer(0, size, 0, null);
  return declarado;
}
