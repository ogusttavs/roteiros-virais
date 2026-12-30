/**
 * A parte da prova que trata o que ainda não está ligado (`semLigar`). Como a implementação de verdade só liga "ver" e "aprovar", a prova precisa continuar pegando vazamento nesse jeito. Estes
 * testes plantam os defeitos no exemplo, vestido do jeito do servidor, sem banco.
 */
import { describe, expect, it } from "vitest";

import type { IdDoVideo, MarcaId, Recusa, ServicoDaAbaEdicao } from "./contrato";
import { criarServicoDeExemplo } from "./exemplo";
import { ROTEIRO_QUE_NAO_EXISTE, provarIsolamentoEntreMarcas, type ParteSemLigar } from "./prova-de-isolamento";

const MARCA_A: MarcaId = 11;
const MARCA_B: MarcaId = 22;
const TUDO_SEM_LIGAR: ParteSemLigar[] = ["criar", "cancelar", "pedirMudanca", "linhaDoTempo", "postar"];

const recusa = (codigo: Recusa["codigo"]): Recusa => ({ ok: false, codigo, frase: codigo });

/** O exemplo no jeito do servidor: ver e aprovar funcionam; o resto responde "ainda não ligado" ao dono e "não achado" aos outros. */
function comoOServidor(servico: ServicoDaAbaEdicao): ServicoDaAbaEdicao {
  const sobreOVideo = async (marca: MarcaId, id: IdDoVideo) => recusa((await servico.obter(marca, id)) ? "ainda-nao-ligado" : "video-nao-achado");
  return {
    ...servico,
    criar: async () => recusa("ainda-nao-ligado"),
    cancelar: sobreOVideo,
    pedirMudanca: sobreOVideo,
    obterLinhaDoTempo: async () => null,
    salvarLinhaDoTempo: sobreOVideo,
    postar: sobreOVideo,
  };
}

async function cenario(servico: ServicoDaAbaEdicao) {
  const de = async (marca: MarcaId, estado: string): Promise<IdDoVideo> => {
    const achado = (await servico.listar(marca)).find((v) => v.estado === estado);
    if (!achado) throw new Error(`a marca ${marca} não tem vídeo ${estado}`);
    return achado.id;
  };
  return {
    marcaA: MARCA_A,
    marcaB: MARCA_B,
    deA: { enviando: await de(MARCA_A, "enviando"), paraVer: await de(MARCA_A, "para_ver"), pronto: await de(MARCA_A, "pronto") },
    deB: await de(MARCA_B, "para_ver"),
    semLigar: TUDO_SEM_LIGAR,
  };
}

describe("a prova de isolamento com partes sem ligar", () => {
  it("passa com o jeito do servidor", async () => {
    const exemplo = criarServicoDeExemplo();
    const servico = comoOServidor(exemplo);

    await provarIsolamentoEntreMarcas({ servico, ...(await cenario(exemplo)) });
  });

  it("sem declarar o que não está ligado, cobra tudo: o jeito do servidor reprova", async () => {
    const exemplo = criarServicoDeExemplo();

    await expect(provarIsolamentoEntreMarcas({ servico: comoOServidor(exemplo), ...(await cenario(exemplo)), semLigar: undefined })).rejects.toThrow(/linha do tempo/);
  });

  it("pega quem diz \"ainda não ligado\" antes de conferir o dono: com o vídeo de A, B ouviria que ele existe", async () => {
    const exemplo = criarServicoDeExemplo();
    const vazando: ServicoDaAbaEdicao = { ...comoOServidor(exemplo), cancelar: async (_marca, id) => recusa((await exemplo.obter(MARCA_A, id)) ? "ainda-nao-ligado" : "video-nao-achado") };

    await expect(provarIsolamentoEntreMarcas({ servico: vazando, ...(await cenario(exemplo)) })).rejects.toThrow(/cancelar: com o id/);
  });

  it("pega quem recusa todo mundo com \"não achado\": a recusa de B não provaria nada", async () => {
    const exemplo = criarServicoDeExemplo();
    const cego: ServicoDaAbaEdicao = { ...comoOServidor(exemplo), pedirMudanca: async () => recusa("video-nao-achado") };

    await expect(provarIsolamentoEntreMarcas({ servico: cego, ...(await cenario(exemplo)) })).rejects.toThrow(/pedirMudanca: declarado sem ligar/);
  });

  it("pega um criar sem ligar que responde diferente conforme o roteiro existe", async () => {
    const exemplo = criarServicoDeExemplo();
    const vazando: ServicoDaAbaEdicao = {
      ...comoOServidor(exemplo),
      criar: async (_marca, pedido) => recusa(pedido.roteiroId !== null && pedido.roteiroId !== ROTEIRO_QUE_NAO_EXISTE ? "sem-roteiro" : "ainda-nao-ligado"),
    };

    await expect(provarIsolamentoEntreMarcas({ servico: vazando, ...(await cenario(exemplo)) })).rejects.toThrow(/roteiro de A/);
  });

  it("pega uma linha do tempo que aparece apesar de declarada sem ligar", async () => {
    const exemplo = criarServicoDeExemplo();
    const vazando: ServicoDaAbaEdicao = { ...comoOServidor(exemplo), obterLinhaDoTempo: (marca, id) => exemplo.obterLinhaDoTempo(marca, id) };

    await expect(provarIsolamentoEntreMarcas({ servico: vazando, ...(await cenario(exemplo)) })).rejects.toThrow(/sem ligar/);
  });
});
