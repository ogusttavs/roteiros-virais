/**
 * E47 PR 2: os arquivos da edição no volume próprio (`EDICAO_PASTA`, volume `roteiros_edicao` em produção, montado no app e no worker no mesmo caminho). Três subdiretórios: `bruto/`
 * (o vídeo que a pessoa mandou, `ed-<id>.video`) e `editado/` (o vídeo pronto, `ed-<id>.mp4`) e `previa/` (a prévia 540p, E47 PR 4). O banco guarda só o caminho RELATIVO ao volume; aqui está a única
 * função que o transforma em caminho de disco, e ela recusa tudo que não seja o nome que nós mesmos geramos (nada de `..` nem de caminho absoluto).
 *
 * PR 3 do editor (vários vídeos por edição): `take/m<marca>/<uuid>.video` e `referencia/m<marca>/<uuid>.video`. O nome sai só do tipo, da marca e do id opaco (UUID v4) que o servidor gerou: nunca de
 * nome que veio do navegador, e a pasta da marca fica fora do alcance da web. Cada um é uma linha de `edicao_arquivos`; a limpeza e a varredura deste módulo conhecem esses nomes.
 *
 * Regras:
 *  - O bruto chega em fluxo, direto para disco (nunca inteiro na memória), num arquivo `.parte` de nome único e só vira `ed-<id>.video` por `rename` quando tem EXATAMENTE o tamanho declarado.
 *  - Nada aqui vai para log além do número da edição.
 *  - A limpeza (`jobs/limpar-edicoes.ts`) apaga pela data de guarda e varre o que não tem dono no banco (processo que caiu no meio, linha apagada).
 */
import { randomBytes } from "node:crypto";
import { once } from "node:events";
import { createWriteStream } from "node:fs";
import { mkdir, open, readdir, rename, rm, stat } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

export function pastaDaEdicao(): string {
  return process.env.EDICAO_PASTA || join(tmpdir(), "roteiros-edicao");
}

export const SUBPASTA_DO_BRUTO = "bruto";
export const SUBPASTA_DO_EDITADO = "editado";
/** E47 PR 4: a prévia 540p (`previa/ed-<id>.mp4`): sai junto com o bruto, quando a pessoa aprova (e o final fica pronto) ou em 48 horas. */
export const SUBPASTA_DA_PREVIA = "previa";

export function nomeRelativoDoBruto(edicaoId: number): string {
  return `${SUBPASTA_DO_BRUTO}/ed-${edicaoId}.video`;
}

export function nomeRelativoDoEditado(edicaoId: number): string {
  return `${SUBPASTA_DO_EDITADO}/ed-${edicaoId}.mp4`;
}

/** PR 3 do editor: os takes que a pessoa grava (`take/m<marca>/<uuid>.video`) e os vídeos de referência que ela escolhe (`referencia/m<marca>/<uuid>.video`). */
export const SUBPASTA_DO_TAKE = "take";
export const SUBPASTA_DA_REFERENCIA = "referencia";
export const TIPOS_DE_ARQUIVO_DA_EDICAO = [SUBPASTA_DO_TAKE, SUBPASTA_DA_REFERENCIA] as const;
export type TipoDeArquivoDaEdicao = (typeof TIPOS_DE_ARQUIVO_DA_EDICAO)[number];

const UUID_V4 = "[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}";
/** Número da marca como o banco o guarda: inteiro positivo, sem zero à esquerda, até 9 dígitos (o mesmo teto dos números de edição). */
const NUMERO_DA_MARCA = "[1-9][0-9]{0,8}";
const ID_DE_ARQUIVO_VALIDO = new RegExp(`^${UUID_V4}$`);
const PASTA_DA_MARCA = new RegExp(`^m${NUMERO_DA_MARCA}$`);
const PARTE_DE_ARQUIVO_DA_EDICAO = new RegExp(`^${UUID_V4}\\.[0-9a-f]{12}\\.parte$`);
const PARTE_DE_ARQUIVO_ANTIGO = /^ed-\d+\.[0-9a-f]{12}\.parte$/;
const NOME_VALIDO = new RegExp(
  `^(bruto/ed-\\d{1,9}\\.video|editado/ed-\\d{1,9}\\.mp4|previa/ed-\\d{1,9}\\.mp4|(?:${SUBPASTA_DO_TAKE}|${SUBPASTA_DA_REFERENCIA})/m${NUMERO_DA_MARCA}/${UUID_V4}\\.video)$`,
);

/** O id opaco de um arquivo da edição: UUID v4 em minúsculas, na forma canônica. Qualquer outra grafia (maiúscula, chaves, sem hífen) é recusada antes de chegar ao banco. */
export function idDeArquivoValido(valor: unknown): valor is string {
  return typeof valor === "string" && ID_DE_ARQUIVO_VALIDO.test(valor);
}

function ehTipoDeArquivoDaEdicao(valor: unknown): valor is TipoDeArquivoDaEdicao {
  return typeof valor === "string" && (TIPOS_DE_ARQUIVO_DA_EDICAO as readonly string[]).includes(valor);
}

/**
 * O nome relativo (no volume) de um arquivo da edição: `<tipo>/m<marca>/<uuid>.video`. É a única maneira de montá-lo: o tipo, o número da marca e o id têm de ser exatamente os que o servidor gera,
 * e nada que veio do navegador (nome do arquivo, extensão) entra aqui. Lança com qualquer outra coisa.
 */
export function nomeRelativoDoArquivoDaEdicao(tipo: TipoDeArquivoDaEdicao, clienteId: number, arquivoId: string): string {
  const nome = `${tipo}/m${clienteId}/${arquivoId}.video`;
  if (!ehTipoDeArquivoDaEdicao(tipo) || !Number.isInteger(clienteId) || !idDeArquivoValido(arquivoId) || !NOME_VALIDO.test(nome)) {
    throw new Error("dados invalidos para o nome do arquivo da edicao");
  }
  return nome;
}

/** O arquivo que um envio escreve enquanto o corpo chega, na pasta da marca: nome único por tentativa, no padrão `.parte` que a varredura reconhece. Vira o nome final por `rename`. */
export function caminhoParcialDoArquivoDaEdicao(tipo: TipoDeArquivoDaEdicao, clienteId: number, arquivoId: string): string {
  nomeRelativoDoArquivoDaEdicao(tipo, clienteId, arquivoId); // confere os três
  return join(pastaDaEdicao(), tipo, `m${clienteId}`, `${arquivoId}.${randomBytes(6).toString("hex")}.parte`);
}

export function nomeRelativoDaPrevia(edicaoId: number): string {
  return `${SUBPASTA_DA_PREVIA}/ed-${edicaoId}.mp4`;
}

/** O arquivo que o render escreve enquanto o ffmpeg trabalha: nome único por tentativa, no mesmo padrão `.parte` que a varredura reconhece. Vira o nome final por `rename` quando termina bem. */
export function caminhoDeSaidaDoRender(subpasta: typeof SUBPASTA_DA_PREVIA | typeof SUBPASTA_DO_EDITADO, edicaoId: number): string {
  return join(pastaDaEdicao(), subpasta, `ed-${edicaoId}.${randomBytes(6).toString("hex")}.parte`);
}

/** Cria a subpasta do volume (o render escreve nela antes de o arquivo existir). */
export async function garantirSubpasta(subpasta: string): Promise<void> {
  await mkdir(join(pastaDaEdicao(), subpasta), { recursive: true });
}

/** Põe o arquivo que o render terminou no nome final. Devolve o nome relativo. */
export async function concluirSaidaDoRender(parcial: string, relativo: string): Promise<string> {
  await rename(parcial, caminhoNoVolume(relativo));
  return relativo;
}

/** O tamanho do arquivo no volume, ou `null` se não existe. */
export async function tamanhoDoArquivoDaEdicao(relativo: string | null): Promise<number | null> {
  if (!relativo) return null;
  try {
    const info = await stat(caminhoNoVolume(relativo));
    return info.isFile() ? info.size : null;
  } catch {
    return null;
  }
}

/** O caminho de disco de um nome relativo. Lança se o nome não é um dos que `nomeRelativoDoBruto` e `nomeRelativoDoEditado` geram. */
export function caminhoNoVolume(relativo: string): string {
  if (!NOME_VALIDO.test(relativo)) throw new Error("nome de arquivo de edicao invalido");
  return join(pastaDaEdicao(), ...relativo.split("/"));
}

/** Falha ao guardar o vídeo (corpo ausente, maior ou menor que o declarado, disco). A mensagem é técnica e não leva nada da pessoa. */
export class ErroDoArquivoDeEdicao extends Error {
  constructor(mensagem: string) {
    super(mensagem);
    this.name = "ErroDoArquivoDeEdicao";
  }
}

/**
 * Grava o corpo do pedido em disco, em fluxo, como `bruto/ed-<id>.video`. O tamanho tem de bater EXATAMENTE com o declarado ao abrir a edição. Em qualquer falha o arquivo parcial é apagado.
 * O `sinal` ("cancelar") interrompe na hora, mesmo com o navegador parado sem mandar nada. Quando a função termina, bem ou mal, o arquivo já está FECHADO. Devolve o nome relativo.
 */
export async function guardarBruto(edicaoId: number, corpo: ReadableStream<Uint8Array>, tamanho: number, sinal?: AbortSignal): Promise<string> {
  const relativo = nomeRelativoDoBruto(edicaoId);
  const final = caminhoNoVolume(relativo);
  await mkdir(join(pastaDaEdicao(), SUBPASTA_DO_BRUTO), { recursive: true });
  const parcial = join(pastaDaEdicao(), SUBPASTA_DO_BRUTO, `ed-${edicaoId}.${randomBytes(6).toString("hex")}.parte`);
  const saida = createWriteStream(parcial);
  const falhouAoEscrever = new Promise<never>((_, rejeitar) => saida.once("error", (erro) => rejeitar(erro)));
  falhouAoEscrever.catch(() => undefined);
  const leitor = corpo.getReader();
  const interrompido = () => new ErroDoArquivoDeEdicao("o envio foi interrompido");
  // Sem bloco novo o laço não acorda sozinho: quem o acorda é o sinal.
  let acordar!: (erro: Error) => void;
  const aoInterromper = new Promise<never>((_, rejeitar) => (acordar = rejeitar));
  const interromper = () => acordar(interrompido());
  sinal?.addEventListener("abort", interromper, { once: true });
  const parou = Promise.race([falhouAoEscrever, aoInterromper]);
  parou.catch(() => undefined);
  let contados = 0;
  try {
    for (;;) {
      // Com o navegador rápido a leitura já vem pronta e ganha a corrida: por isso a conferência a cada volta.
      if (sinal?.aborted) throw interrompido();
      const { done, value } = await Promise.race([leitor.read(), parou]);
      if (done) break;
      contados += value.byteLength;
      if (contados > tamanho) throw new ErroDoArquivoDeEdicao("o video e maior do que o declarado");
      if (!saida.write(value)) await Promise.race([once(saida, "drain"), parou]);
    }
    if (contados !== tamanho) throw new ErroDoArquivoDeEdicao("o video e menor do que o declarado");
    // Espera o arquivo FECHAR (não basta ter sido escrito): a conta dos envios abertos só baixa depois disso.
    await new Promise<void>((resolver, rejeitar) => {
      saida.once("error", rejeitar);
      saida.once("close", () => resolver());
      saida.end();
    });
    if (sinal?.aborted) throw interrompido();
    await rename(parcial, final);
    return relativo;
  } catch (erro) {
    // Fecha o arquivo ANTES de apagar: apagar com ele ainda aberto deixa o arquivo (no Windows nem apaga).
    if (!saida.closed) {
      await new Promise<void>((resolver) => {
        saida.once("close", () => resolver());
        saida.destroy();
      });
    }
    await rm(parcial, { force: true }).catch(() => undefined);
    throw erro instanceof ErroDoArquivoDeEdicao ? erro : new ErroDoArquivoDeEdicao("nao foi possivel guardar o video");
  } finally {
    sinal?.removeEventListener("abort", interromper);
    // Sem `leitor.cancel()`: no Node, cancelar com uma leitura pendente e o envio terminar depois vira uma exceção solta no processo. Quem fecha a conexão é a resposta (`lib/envio-da-edicao.ts`).
    leitor.releaseLock?.();
  }
}

/** Os primeiros bytes (até `quantos`) do arquivo no volume, para conferir o formato pelo conteúdo. Arquivo que não abre devolve vazio. */
export async function primeirosBytesDoArquivoDaEdicao(relativo: string, quantos = 16): Promise<Uint8Array> {
  let arquivo;
  try {
    arquivo = await open(caminhoNoVolume(relativo), "r");
    const buffer = Buffer.alloc(quantos);
    const { bytesRead } = await arquivo.read(buffer, 0, quantos, 0);
    return buffer.subarray(0, bytesRead);
  } catch {
    return new Uint8Array(0);
  } finally {
    await arquivo?.close().catch(() => undefined);
  }
}

/** Apaga um arquivo do volume pelo nome relativo. Não existir não é erro; devolve se algo foi apagado. Falha de disco não lança (a varredura cuida do resto). */
export async function apagarArquivoDaEdicao(relativo: string | null): Promise<boolean> {
  if (!relativo) return false;
  try {
    const caminho = caminhoNoVolume(relativo);
    const existia = await stat(caminho).then(
      () => true,
      () => false,
    );
    await rm(caminho, { force: true });
    return existia;
  } catch {
    return false;
  }
}

/**
 * Apaga o que o envio de uma edição deixou no volume: o bruto já no nome final e os parciais (`ed-<id>.<12 hex>.parte`). O nome sai só do número da edição; quem chama confere antes que ela é da marca.
 * Não lança: um arquivo ainda aberto pelo envio em curso é apagado por ele mesmo (`guardarBruto` e a conferência do recebimento) ou pela varredura.
 */
export async function apagarEnvioDaEdicao(edicaoId: number): Promise<void> {
  await apagarArquivoDaEdicao(nomeRelativoDoBruto(edicaoId));
  const pasta = join(pastaDaEdicao(), SUBPASTA_DO_BRUTO);
  const desteEnvio = new RegExp(`^ed-${edicaoId}\\.[0-9a-f]{12}\\.parte$`);
  const nomes = await readdir(pasta).catch(() => [] as string[]);
  await Promise.all(nomes.filter((nome) => desteEnvio.test(nome)).map((nome) => rm(join(pasta, nome), { force: true }).catch(() => undefined)));
}

export async function arquivoExiste(relativo: string | null): Promise<boolean> {
  if (!relativo) return false;
  try {
    return (await stat(caminhoNoVolume(relativo))).isFile();
  } catch {
    return false;
  }
}

export type SobrasDoVolume = { orfaos: number; partes: number };

/**
 * Varre o volume e apaga o que não tem dono: arquivo `ed-<id>.video` ou `ed-<id>.mp4` cujo nome relativo não está em `nomesComDono` (a linha foi apagada, o arquivo já foi dado como apagado,
 * o worker caiu antes de gravar o caminho) e `.parte` de envio que morreu. Só mexe no que tem mais de `idadeMinimaMs` (um arquivo que acabou de ser renomeado ainda não teve o caminho gravado na linha).
 * Nomes que não são dos que geramos ficam onde estão.
 *
 * PR 3 do editor: as pastas `take/` e `referencia/` (uma subpasta `m<marca>` por marca) só entram na varredura com `comArquivosDaEdicao` ligado, e quem liga TEM de ter posto em `nomesComDono` os
 * caminhos de TODAS as linhas vivas de `edicao_arquivos`: sem essa lista completa, um take guardado e ainda vivo pareceria órfão e seria apagado. Por isso o padrão é desligado (o lado seguro): se a
 * lista não pôde ser lida, a limpeza varre só as pastas antigas. Subpasta de marca que é link simbólico não é percorrida.
 */
export async function varrerSobrasDoVolume(
  nomesComDono: ReadonlySet<string>,
  agora: Date,
  idadeMinimaMs: number,
  idadeMinimaDaParteMs: number,
  comArquivosDaEdicao = false,
): Promise<SobrasDoVolume> {
  let orfaos = 0;
  let partes = 0;

  async function examinar(pastaRelativa: string, nome: string, parteDestaPasta: RegExp): Promise<void> {
    const relativo = `${pastaRelativa}/${nome}`;
    const ehParte = parteDestaPasta.test(nome);
    if (!ehParte && !NOME_VALIDO.test(relativo)) return;
    if (!ehParte && nomesComDono.has(relativo)) return;
    const caminho = join(pastaDaEdicao(), ...pastaRelativa.split("/"), nome);
    try {
      const info = await stat(caminho);
      if (!info.isFile()) return;
      if (agora.getTime() - info.mtimeMs <= (ehParte ? idadeMinimaDaParteMs : idadeMinimaMs)) return;
      await rm(caminho, { force: true });
      if (ehParte) partes += 1;
      else orfaos += 1;
    } catch {
      // Sumiu no meio do caminho: já está resolvido.
    }
  }

  for (const sub of [SUBPASTA_DO_BRUTO, SUBPASTA_DO_EDITADO, SUBPASTA_DA_PREVIA]) {
    let nomes: string[];
    try {
      nomes = await readdir(join(pastaDaEdicao(), sub));
    } catch {
      continue;
    }
    for (const nome of nomes) await examinar(sub, nome, PARTE_DE_ARQUIVO_ANTIGO);
  }

  if (comArquivosDaEdicao) {
    for (const tipo of TIPOS_DE_ARQUIVO_DA_EDICAO) {
      let pastasDasMarcas;
      try {
        pastasDasMarcas = await readdir(join(pastaDaEdicao(), tipo), { withFileTypes: true });
      } catch {
        continue;
      }
      for (const pastaDaMarca of pastasDasMarcas) {
        // `isDirectory()` é falso para link simbólico: o que está do outro lado dele não é deste volume.
        if (!pastaDaMarca.isDirectory() || !PASTA_DA_MARCA.test(pastaDaMarca.name)) continue;
        let nomes: string[];
        try {
          nomes = await readdir(join(pastaDaEdicao(), tipo, pastaDaMarca.name));
        } catch {
          continue;
        }
        for (const nome of nomes) await examinar(`${tipo}/${pastaDaMarca.name}`, nome, PARTE_DE_ARQUIVO_DA_EDICAO);
      }
    }
  }
  return { orfaos, partes };
}
