/**
 * Arquivos MP4 cujas tabelas de amostras mentem, como os montados para gastar memória: o ffmpeg reserva o índice pelo número declarado, não pelo tamanho do arquivo. Só para os testes.
 */
import { readFileSync, writeFileSync } from "node:fs";
import { deflateSync } from "node:zlib";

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

type Caixa = { nome: string; corpo: number; fim: number };

function caixas(bytes: Buffer, inicio: number, fim: number): Caixa[] {
  const lista: Caixa[] = [];
  for (let i = inicio; i + 8 <= fim; ) {
    const tamanho = bytes.readUInt32BE(i);
    if (tamanho < 8) break;
    lista.push({ nome: bytes.toString("latin1", i + 4, i + 8), corpo: i + 8, fim: i + tamanho });
    i += tamanho;
  }
  return lista;
}

const achar = (bytes: Buffer, de: Caixa[], nome: string): Caixa[] => de.flatMap((c) => caixas(bytes, c.corpo, c.fim).filter((d) => d.nome === nome));

/** Muda as tabelas de amostras só das faixas do tipo `tipo` (o do `hdlr`: `tmcd`, `text`...) e apaga a lista de edição delas, que cortaria o índice. */
function nasTabelas(origem: string, destino: string, tipo: string, mudar: (bytes: Buffer, nome: string, corpo: number) => void): string {
  return alterar(origem, destino, (bytes) => {
    const moov = caixas(bytes, 0, bytes.length).filter((c) => c.nome === "moov");
    const faixas = achar(bytes, moov, "trak").filter((t) => achar(bytes, achar(bytes, [t], "mdia"), "hdlr").some((h) => bytes.toString("latin1", h.corpo + 8, h.corpo + 12) === tipo));
    if (faixas.length === 0) throw new Error(`nenhuma faixa ${tipo} em ${origem}`);
    for (const faixa of faixas) {
      for (const edts of caixas(bytes, faixa.corpo, faixa.fim).filter((c) => c.nome === "edts")) bytes.write("free", edts.corpo - 4, "latin1");
      const stbl = achar(bytes, achar(bytes, achar(bytes, [faixa], "mdia"), "minf"), "stbl");
      for (const tabela of stbl.flatMap((s) => caixas(bytes, s.corpo, s.fim))) mudar(bytes, tabela.nome, tabela.corpo);
    }
  });
}

/** Só as faixas do tipo `tipo` mentem: `n` amostras de 1 byte num bloco só. A tabela de tempos fica como está (o `nb_frames` do ffprobe não mostra a mentira). */
export function mentirNaFaixa(origem: string, destino: string, tipo: string, n: number): string {
  return nasTabelas(origem, destino, tipo, (bytes, nome, corpo) => {
    if (nome === "stsz") [1, n].forEach((valor, k) => bytes.writeUInt32BE(valor, corpo + 4 + 4 * k));
    if (nome === "stsc") [1, 1, n, 1].forEach((valor, k) => bytes.writeUInt32BE(valor, corpo + 4 + 4 * k));
  });
}

/** As faixas do tipo `tipo` ficam sem amostra nenhuma, como uma faixa de dados criada e nunca escrita. */
export function esvaziarFaixa(origem: string, destino: string, tipo: string): string {
  return nasTabelas(origem, destino, tipo, (bytes, nome, corpo) => {
    if (nome === "stsz") bytes.fill(0, corpo + 4, corpo + 12);
    if (nome === "stsc" || nome === "stco" || nome === "stts") bytes.writeUInt32BE(0, corpo + 4);
  });
}

/** O `moov` (no fim do arquivo) comprimido em `cmov`, que o ffmpeg abre e a leitura das caixas não. */
export function comprimirMoov(origem: string, destino: string): string {
  const bytes = readFileSync(origem);
  const inicio = bytes.lastIndexOf("moov") - 4;
  const moov = bytes.subarray(inicio, inicio + bytes.readUInt32BE(inicio));
  if (inicio + moov.length !== bytes.length) throw new Error("o moov precisa estar no fim");
  const caixa = (nome: string, corpo: Buffer) => {
    const cabecalho = Buffer.alloc(8);
    cabecalho.writeUInt32BE(8 + corpo.length, 0);
    cabecalho.write(nome, 4, "latin1");
    return Buffer.concat([cabecalho, corpo]);
  };
  const tamanho = Buffer.alloc(4);
  tamanho.writeUInt32BE(moov.length, 0);
  const cmov = caixa("cmov", Buffer.concat([caixa("dcom", Buffer.from("zlib")), caixa("cmvd", Buffer.concat([tamanho, deflateSync(moov)]))]));
  writeFileSync(destino, Buffer.concat([bytes.subarray(0, inicio), caixa("moov", cmov)]));
  return destino;
}
