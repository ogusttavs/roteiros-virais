/**
 * A prova de que o dado de uma marca nunca aparece para outra (critério de aceite 4 do PR 8). É uma FUNÇÃO COMUM que recebe qualquer `ServicoDaAbaEdicao`, e não um teste preso ao exemplo:
 * hoje o `exemplo.test.ts` a roda contra o exemplo; quem trocar o exemplo pela implementação de verdade (os PRs 3 a 7) roda a MESMA função contra o banco, com os vídeos de cada estado inseridos
 * para as duas marcas. Se ela passar nas duas, o contrato vale nas duas.
 *
 * O que ela cobre, método por método: a lista e a contagem de uma marca não trazem vídeo da outra; `obter` e `obterLinhaDoTempo` com o id de outra marca respondem IGUAL a um id que não existe; cada ação
 * que muda algo (`cancelar`, `aprovar`, `pedirMudanca`, `salvarLinhaDoTempo`, `postar`), com o id de outra marca, recusa com a MESMA resposta de um id que não existe (nem o código nem a frase podem
 * dizer "existe, mas não é seu") e deixa o vídeo da outra marca como estava; o que uma marca cria só aparece para ela; os roteiros do dia de uma marca não aparecem na outra.
 */
import assert from "node:assert/strict";

import type { IdDoVideo, MarcaId, ServicoDaAbaEdicao, VideoCompleto } from "./contrato";

export type CenarioDeIsolamento = {
  servico: ServicoDaAbaEdicao;
  marcaA: MarcaId;
  marcaB: MarcaId;
  /** Um vídeo de A em cada estado em que A poderia agir, para a recusa de B não poder ser confundida com "este vídeo não está nesta etapa". */
  deA: { enviando: IdDoVideo; paraVer: IdDoVideo; pronto: IdDoVideo };
  /** Um vídeo de B, qualquer, para ver que B enxerga os que são dele. */
  deB: IdDoVideo;
};

/** Um id que nenhuma marca tem. */
export const ID_QUE_NAO_EXISTE: IdDoVideo = "nao-existe-em-lugar-nenhum";

/** O que de um vídeo uma ação de outra marca não pode mexer. */
function marcasDoEstado(v: VideoCompleto | null) {
  assert.ok(v, "o vídeo de A sumiu");
  return { estado: v.estado, etapa: v.etapa, ajustesRestantes: v.ajustesRestantes, pedido: v.pedido, postadoEm: v.postadoEm, titulo: v.titulo };
}

export async function provarIsolamentoEntreMarcas(c: CenarioDeIsolamento): Promise<void> {
  const { servico, marcaA, marcaB, deA, deB } = c;
  assert.notEqual(marcaA, marcaB, "o cenário precisa de duas marcas diferentes");
  const idsDeA = Object.values(deA);

  // 1. A lista e a contagem: cada marca só vê os seus.
  const listaB = await servico.listar(marcaB);
  const listaA = await servico.listar(marcaA);
  for (const id of idsDeA) assert.ok(!listaB.some((v) => v.id === id), `a lista de B trouxe o vídeo ${id}, que é de A`);
  assert.ok(!listaA.some((v) => v.id === deB), "a lista de A trouxe um vídeo de B");
  assert.ok(listaB.some((v) => v.id === deB), "a lista de B não trouxe o vídeo dela");
  for (const id of idsDeA) assert.ok(listaA.some((v) => v.id === id), `a lista de A não trouxe ${id}`);
  assert.equal(await servico.contarParaVer(marcaB), listaB.filter((v) => v.estado === "para_ver").length, "o ponto da aba de B não bate com a lista de B");
  assert.equal(await servico.contarParaVer(marcaA), listaA.filter((v) => v.estado === "para_ver").length, "o ponto da aba de A não bate com a lista de A");

  // 2. Ler com o id de outra marca é igual a ler um id que não existe.
  const inexistente = await servico.obter(marcaB, ID_QUE_NAO_EXISTE);
  assert.equal(inexistente, null);
  for (const id of idsDeA) assert.deepEqual(await servico.obter(marcaB, id), inexistente, `B leu o vídeo ${id}, que é de A`);
  assert.ok(await servico.obter(marcaB, deB), "B não conseguiu abrir o vídeo dela");
  assert.equal(await servico.obter(marcaA, deB), null, "A abriu um vídeo de B");
  const linhaDeA = await servico.obterLinhaDoTempo(marcaA, deA.paraVer);
  assert.ok(linhaDeA, "o cenário precisa de uma linha do tempo para o vídeo de A que está para ver");
  assert.equal(await servico.obterLinhaDoTempo(marcaB, ID_QUE_NAO_EXISTE), null);
  for (const id of idsDeA) assert.equal(await servico.obterLinhaDoTempo(marcaB, id), null, `B leu a linha do tempo de ${id}, que é de A`);

  // 3. Mudar com o id de outra marca: a mesma recusa de um id que não existe, e nada mudou em A.
  const antes = {
    enviando: marcasDoEstado(await servico.obter(marcaA, deA.enviando)),
    paraVer: marcasDoEstado(await servico.obter(marcaA, deA.paraVer)),
    pronto: marcasDoEstado(await servico.obter(marcaA, deA.pronto)),
  };
  const tentativas: { nome: string; com: (id: IdDoVideo) => Promise<unknown> }[] = [
    { nome: "cancelar", com: (id) => servico.cancelar(marcaB, id) },
    { nome: "aprovar", com: (id) => servico.aprovar(marcaB, id) },
    { nome: "pedirMudanca", com: (id) => servico.pedirMudanca(marcaB, id, "tirar o começo e deixar a legenda maior") },
    { nome: "salvarLinhaDoTempo", com: (id) => servico.salvarLinhaDoTempo(marcaB, id, linhaDeA.linha, linhaDeA.revisao) },
    { nome: "postar", com: (id) => servico.postar(marcaB, id, { onde: "reels", legenda: "legenda qualquer" }) },
  ];
  for (const t of tentativas) {
    const referencia = await t.com(ID_QUE_NAO_EXISTE);
    assert.equal((referencia as { ok: boolean }).ok, false, `${t.nome}: um id que não existe precisa ser recusado`);
    assert.equal((referencia as { codigo: string }).codigo, "video-nao-achado", `${t.nome}: um id que não existe precisa responder "video-nao-achado"`);
    for (const id of idsDeA) assert.deepEqual(await t.com(id), referencia, `${t.nome}: com o id ${id}, de A, B recebeu uma resposta diferente da de um id que não existe`);
  }
  assert.deepEqual(marcasDoEstado(await servico.obter(marcaA, deA.enviando)), antes.enviando, "uma ação de B mexeu no vídeo de A que está enviando");
  assert.deepEqual(marcasDoEstado(await servico.obter(marcaA, deA.paraVer)), antes.paraVer, "uma ação de B mexeu no vídeo de A que está para ver");
  assert.deepEqual(marcasDoEstado(await servico.obter(marcaA, deA.pronto)), antes.pronto, "uma ação de B mexeu no vídeo de A que está pronto");
  assert.deepEqual((await servico.obterLinhaDoTempo(marcaA, deA.paraVer))?.revisao, linhaDeA.revisao, "uma ação de B mudou a linha do tempo de A");

  // 4. O que B cria só aparece para B.
  const contextoB = await servico.contexto(marcaB);
  const criado = await servico.criar(marcaB, { videos: [{ nome: "take.mp4", duracaoS: 20, bytes: 30_000_000 }], roteiroId: null, pedido: { jeito: "nada" } });
  assert.equal(criado.ok, true, "B não conseguiu criar um vídeo");
  if (criado.ok) {
    assert.ok((await servico.listar(marcaB)).some((v) => v.id === criado.dado.videoId), "o vídeo que B criou não aparece para B");
    assert.ok(!(await servico.listar(marcaA)).some((v) => v.id === criado.dado.videoId), "o vídeo que B criou apareceu para A");
    assert.equal(await servico.obter(marcaA, criado.dado.videoId), null, "A abriu o vídeo que B criou");
  }

  // 5. O contexto: os roteiros do dia de uma marca não aparecem na outra.
  const contextoA = await servico.contexto(marcaA);
  for (const r of contextoA.roteiros) assert.ok(!contextoB.roteiros.some((o) => o.id === r.id), `o roteiro ${r.id} de A apareceu no contexto de B`);
}
