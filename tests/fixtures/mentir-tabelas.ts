/**
 * Arquivos MP4 cujas tabelas de amostras mentem, como os montados para gastar memória: o ffmpeg reserva o índice pelo número declarado, não pelo tamanho do arquivo. Só para os testes.
 */
import { readFileSync, writeFileSync } from "node:fs";

function cada(bytes: Buffer, tipo: string, faz: (posicao: number) => void): void {
  for (let i = bytes.indexOf(tipo); i !== -1; i = bytes.indexOf(tipo, i + 4)) faz(i);
}

function alterar(origem: string, destino: string, mudar: (bytes: Buffer) => void): string {
  const bytes = Buffer.from(readFileSync(origem));
  mudar(bytes);
  writeFileSync(destino, bytes);
  return destino;
}

/** Toda faixa declara `n` amostras de 1 byte num bloco só, e o índice de `n` entradas é escrito de verdade. */
export function mentirTabelas(origem: string, destino: string, n: number): string {
  return alterar(origem, destino, (bytes) => {
    cada(bytes, "stsz", (i) => {
      bytes.writeUInt32BE(1, i + 8); // tamanho fixo
      bytes.writeUInt32BE(n, i + 12);
    });
    cada(bytes, "stsc", (i) => [1, 1, n, 1].forEach((valor, k) => bytes.writeUInt32BE(valor, i + 8 + 4 * k)));
    cada(bytes, "stts", (i) => [1, n].forEach((valor, k) => bytes.writeUInt32BE(valor, i + 8 + 4 * k)));
  });
}

/** Só a contagem da tabela de tamanhos (`stsz`) mente: o som continua onde está, e só o índice pedido cresce. */
export function inflarContagemDeAmostras(origem: string, destino: string, n: number): string {
  return alterar(origem, destino, (bytes) => cada(bytes, "stsz", (i) => bytes.writeUInt32BE(n, i + 12)));
}

/** MP4 em pedaços: do segundo pedaço em diante, cada `trun` declara `n` amostras sem nenhum campo por amostra. */
export function mentirPedacos(origem: string, destino: string, n: number): string {
  return alterar(origem, destino, (bytes) => {
    const primeiro = bytes.indexOf("moof");
    const segundo = bytes.indexOf("moof", primeiro + 4);
    cada(bytes, "trun", (i) => {
      if (i < segundo) return;
      bytes[i + 5] = 0; // as marcas de campo por amostra ficam todas zeradas
      bytes[i + 6] = 0;
      bytes[i + 7] &= 0x05;
      bytes.writeUInt32BE(n, i + 8);
    });
  });
}
