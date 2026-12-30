/**
 * A prova de que o dado de uma marca nunca aparece para outra (critério de aceite 4 do PR 8). É uma FUNÇÃO COMUM que recebe qualquer `ServicoDaAbaEdicao`, e não um teste preso ao exemplo:
 * o `exemplo.test.ts` a roda contra o exemplo, e `tests/integracao/edicao-aba-servidor.test.ts` a roda contra a implementação de verdade (`servidor.ts`), no banco, com os vídeos de cada estado
 * inseridos para as duas marcas. Se ela passar nas duas, o contrato vale nas duas.
 *
 * O que ela cobre, método por método: a lista e a contagem de uma marca não trazem vídeo da outra; `obter` e `obterLinhaDoTempo` com o id de outra marca respondem IGUAL a um id que não existe; cada ação
 * que muda algo (`cancelar`, `aprovar`, `pedirMudanca`, `salvarLinhaDoTempo`, `postar`), com o id de outra marca, recusa com a MESMA resposta de um id que não existe (nem o código nem a frase podem
 * dizer "existe, mas não é seu") e deixa o vídeo da outra marca como estava; `criar` com o roteiro do dia de outra marca, ou com um vídeo de referência que o setor da marca não tem, recusa igual a um
 * id que não existe e não cria nem gasta nada; o que uma marca cria só aparece para ela; os roteiros do dia de uma marca não aparecem na outra.
 *
 * O que uma implementação ainda não liga (`semLigar`, DECLARADO pelo cenário, nunca adivinhado pela resposta): com essa parte declarada, o dono do vídeo tem de ouvir `ainda-nao-ligado` (senão o
 * "video-nao-achado" da outra marca não provaria nada, seria a resposta de todo mundo), e quem não é o dono continua recebendo a resposta de um id que não existe. Com `criar` sem ligar, também os
 * pedidos com o que é da própria marca recebem a mesma recusa, e a parte "o que B cria só aparece para B" não se aplica. Sem nada declarado, tudo é cobrado como ligado.
 *
 * O que o cenário precisa ter (no banco, o mesmo que o exemplo já tem): vídeos de A em três estados e um de B; um roteiro do dia que só A tem; B com vaga no limite do mês (senão todo `criar` volta
 * "limite-do-mes" e os casos de recusa passariam sem provar nada).
 *
 * Um limite desta prova: o vídeo de referência é do SETOR, não da marca. A conferência "uma referência que A tem e B não" só tem o que provar se A e B estão em setores diferentes. No exemplo todas as
 * marcas têm as mesmas três referências, então ali esse laço fica vazio e o caso vale pela referência inventada (`REFERENCIA_QUE_NAO_EXISTE`). Contra o banco, ponha A e B em setores diferentes: com os dois
 * no mesmo setor o laço também fica vazio, e a prova passa sem provar que a referência de outro setor é recusada.
 */
import assert from "node:assert/strict";

import type { IdDoVideo, LinhaDoTempo, MarcaId, PedidoDeNovoVideo, Resultado, ServicoDaAbaEdicao, VideoCompleto } from "./contrato";

/** O que a implementação ainda não liga. `linhaDoTempo` vale para ler e para salvar. */
export type ParteSemLigar = "criar" | "cancelar" | "pedirMudanca" | "linhaDoTempo" | "postar";

export type CenarioDeIsolamento = {
  servico: ServicoDaAbaEdicao;
  marcaA: MarcaId;
  marcaB: MarcaId;
  /** Um vídeo de A em cada estado em que A poderia agir, para a recusa de B não poder ser confundida com "este vídeo não está nesta etapa". */
  deA: { enviando: IdDoVideo; paraVer: IdDoVideo; pronto: IdDoVideo };
  /** Um vídeo de B, qualquer, para ver que B enxerga os que são dele. */
  deB: IdDoVideo;
  /** O que esta implementação ainda não liga (ver o alto do arquivo). Vazio ou ausente: tudo ligado. */
  semLigar?: readonly ParteSemLigar[];
};

/** Um id que nenhuma marca tem. */
export const ID_QUE_NAO_EXISTE: IdDoVideo = "nao-existe-em-lugar-nenhum";
/** Um número de roteiro que nenhuma marca tem. Cabe em 4 bytes (o maior é 2.147.483.647): a prova também roda contra o banco, onde um número maior seria erro do banco e não uma recusa. */
export const ROTEIRO_QUE_NAO_EXISTE = 2_000_000_000;
/** Um id de vídeo de referência que nenhum setor tem. */
export const REFERENCIA_QUE_NAO_EXISTE = "referencia-que-nao-existe-em-lugar-nenhum";

const UM_ARQUIVO = { nome: "take.mp4", duracaoS: 20, bytes: 30_000_000 };

/** Uma linha do tempo qualquer, para chamar `salvarLinhaDoTempo` quando a implementação não devolve nenhuma (sem ligar). */
const LINHA_DE_PROVA: LinhaDoTempo = { fontes: [], clipes: [], estiloDaLegenda: { tamanho: 1, cor: "#ffffff", caixaAlta: false, posicao: { vertical: "base" } } };

/** O que de um vídeo uma ação de outra marca não pode mexer. */
function marcasDoEstado(v: VideoCompleto | null) {
  assert.ok(v, "o vídeo de A sumiu");
  return { estado: v.estado, etapa: v.etapa, ajustesRestantes: v.ajustesRestantes, pedido: v.pedido, postadoEm: v.postadoEm, titulo: v.titulo };
}

export async function provarIsolamentoEntreMarcas(c: CenarioDeIsolamento): Promise<void> {
  const { servico, marcaA, marcaB, deA, deB } = c;
  const semLigar = new Set<ParteSemLigar>(c.semLigar ?? []);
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
  if (semLigar.has("linhaDoTempo")) assert.equal(linhaDeA, null, "a linha do tempo foi declarada sem ligar, mas o vídeo de A trouxe uma");
  else assert.ok(linhaDeA, "o cenário precisa de uma linha do tempo para o vídeo de A que está para ver");
  assert.equal(await servico.obterLinhaDoTempo(marcaB, ID_QUE_NAO_EXISTE), null);
  for (const id of idsDeA) assert.equal(await servico.obterLinhaDoTempo(marcaB, id), null, `B leu a linha do tempo de ${id}, que é de A`);

  // 3. Mudar com o id de outra marca: a mesma recusa de um id que não existe, e nada mudou em A.
  const antes = {
    enviando: marcasDoEstado(await servico.obter(marcaA, deA.enviando)),
    paraVer: marcasDoEstado(await servico.obter(marcaA, deA.paraVer)),
    pronto: marcasDoEstado(await servico.obter(marcaA, deA.pronto)),
  };
  const tentativas: { nome: string; parte: ParteSemLigar | null; com: (marca: MarcaId, id: IdDoVideo) => Promise<Resultado<unknown>> }[] = [
    { nome: "cancelar", parte: "cancelar", com: (marca, id) => servico.cancelar(marca, id) },
    { nome: "aprovar", parte: null, com: (marca, id) => servico.aprovar(marca, id) },
    { nome: "pedirMudanca", parte: "pedirMudanca", com: (marca, id) => servico.pedirMudanca(marca, id, "tirar o começo e deixar a legenda maior") },
    { nome: "salvarLinhaDoTempo", parte: "linhaDoTempo", com: (marca, id) => servico.salvarLinhaDoTempo(marca, id, linhaDeA?.linha ?? LINHA_DE_PROVA, linhaDeA?.revisao ?? 1) },
    { nome: "postar", parte: "postar", com: (marca, id) => servico.postar(marca, id, { onde: "reels", legenda: "legenda qualquer" }) },
  ];
  for (const t of tentativas) {
    const referencia = await t.com(marcaB, ID_QUE_NAO_EXISTE);
    assert.equal(referencia.ok, false, `${t.nome}: um id que não existe precisa ser recusado`);
    assert.equal(referencia.ok ? null : referencia.codigo, "video-nao-achado", `${t.nome}: um id que não existe precisa responder "video-nao-achado"`);
    for (const id of idsDeA) assert.deepEqual(await t.com(marcaB, id), referencia, `${t.nome}: com o id ${id}, de A, B recebeu uma resposta diferente da de um id que não existe`);
    if (t.parte && semLigar.has(t.parte)) {
      for (const id of idsDeA) {
        const doDono = await t.com(marcaA, id);
        assert.equal(doDono.ok ? null : doDono.codigo, "ainda-nao-ligado", `${t.nome}: declarado sem ligar, o dono do vídeo ${id} precisa ouvir "ainda-nao-ligado" (senão a recusa de B não prova nada)`);
      }
    }
  }
  assert.deepEqual(marcasDoEstado(await servico.obter(marcaA, deA.enviando)), antes.enviando, "uma ação de B mexeu no vídeo de A que está enviando");
  assert.deepEqual(marcasDoEstado(await servico.obter(marcaA, deA.paraVer)), antes.paraVer, "uma ação de B mexeu no vídeo de A que está para ver");
  assert.deepEqual(marcasDoEstado(await servico.obter(marcaA, deA.pronto)), antes.pronto, "uma ação de B mexeu no vídeo de A que está pronto");
  assert.deepEqual((await servico.obterLinhaDoTempo(marcaA, deA.paraVer))?.revisao, linhaDeA?.revisao, "uma ação de B mudou a linha do tempo de A");

  // 4. Os dois ids que o navegador manda ao criar um vídeo, o do roteiro do dia e o do vídeo de referência do setor, valem só para quem os tem: com o de outra marca, ou com um que não existe, a recusa é a
  // mesma, e nada é criado nem gasto.
  const contextoA = await servico.contexto(marcaA);
  const contextoB = await servico.contexto(marcaB);
  // Sem isto, com B no limite do mês todo pedido voltaria "limite-do-mes" e os casos abaixo passariam sem provar nada.
  if (!semLigar.has("criar")) assert.equal(contextoB.podeEnviar.disponivel, true, "o cenário precisa de uma marca B que ainda pode enviar vídeo, senão os casos de criar abaixo passam sem provar nada");
  const roteiroDeA = contextoA.roteiros.find((r) => !contextoB.roteiros.some((o) => o.id === r.id));
  assert.ok(roteiroDeA, "o cenário precisa de um roteiro do dia que só A tem");
  assert.ok(![...contextoA.roteiros, ...contextoB.roteiros].some((r) => r.id === ROTEIRO_QUE_NAO_EXISTE), "o número de roteiro inventado existe de verdade");
  assert.ok(![...contextoA.referenciasDoSetor, ...contextoB.referenciasDoSetor].some((r) => r.id === REFERENCIA_QUE_NAO_EXISTE), "o id de referência inventado existe de verdade");
  const idsDe = async (marca: MarcaId) => (await servico.listar(marca)).map((v) => v.id).sort();
  const idsDeAAntes = await idsDe(marcaA);
  const idsDeBAntes = await idsDe(marcaB);
  const criarComoB = (extra: Pick<PedidoDeNovoVideo, "roteiroId" | "pedido">) => servico.criar(marcaB, { videos: [UM_ARQUIVO], ...extra });

  // 4a. O roteiro: o de A é recusado igual a um roteiro que não existe.
  const semRoteiro = await criarComoB({ roteiroId: ROTEIRO_QUE_NAO_EXISTE, pedido: { jeito: "nada" } });
  assert.equal(semRoteiro.ok, false, "criar com um roteiro que não existe precisa ser recusado");
  assert.deepEqual(
    await criarComoB({ roteiroId: roteiroDeA.id, pedido: { jeito: "nada" } }),
    semRoteiro,
    "B usou o roteiro de A para criar um vídeo: a recusa precisa ser igual à de um roteiro que não existe",
  );

  // 4b. O vídeo de referência do setor: um que ninguém tem, e os de A que B não tem (só existem se os setores forem diferentes).
  const criarComReferencia = (referenciaId: string) => criarComoB({ roteiroId: null, pedido: { jeito: "referencia", origem: { tipo: "setor", referenciaId } } });
  const semReferencia = await criarComReferencia(REFERENCIA_QUE_NAO_EXISTE);
  assert.equal(semReferencia.ok, false, "criar com uma referência que não existe precisa ser recusado");
  for (const r of contextoA.referenciasDoSetor.filter((r) => !contextoB.referenciasDoSetor.some((o) => o.id === r.id))) {
    assert.deepEqual(await criarComReferencia(r.id), semReferencia, `B usou a referência ${r.id}, que não é do setor dela: a recusa precisa ser igual à de uma referência que não existe`);
  }

  // Com `criar` sem ligar, também o que é de B recebe a mesma recusa: senão a recusa do que é de A poderia contar o que existe.
  if (semLigar.has("criar")) {
    assert.equal(semRoteiro.ok ? null : semRoteiro.codigo, "ainda-nao-ligado", "criar foi declarado sem ligar, mas a recusa não é \"ainda-nao-ligado\"");
    assert.deepEqual(await criarComoB({ roteiroId: contextoB.roteiros[0]?.id ?? null, pedido: { jeito: "nada" } }), semRoteiro, "criar sem ligar respondeu diferente para o roteiro da própria B");
  }

  // Nenhum desses pedidos criou vídeo, para B nem para A, nem gastou uma edição do mês de B.
  assert.deepEqual(await idsDe(marcaB), idsDeBAntes, "um pedido recusado criou um vídeo para B");
  assert.deepEqual(await idsDe(marcaA), idsDeAAntes, "um pedido de B criou um vídeo para A");
  assert.equal((await servico.contexto(marcaB)).uso.usadas, contextoB.uso.usadas, "um pedido recusado gastou uma edição do mês de B");

  if (!semLigar.has("criar")) {
    // 4c. O que B cria com o que é dela (o roteiro do dia e, quando a referência está ligada, o vídeo de referência do setor dela) só aparece para B.
    const roteiroDeB = contextoB.roteiros[0];
    const referenciaDeB = contextoB.ligado.jeitos.includes("referencia") ? contextoB.referenciasDoSetor[0] : undefined;
    const criado = await servico.criar(marcaB, {
      videos: [UM_ARQUIVO],
      roteiroId: roteiroDeB?.id ?? null,
      pedido: referenciaDeB ? { jeito: "referencia", origem: { tipo: "setor", referenciaId: referenciaDeB.id } } : { jeito: "nada" },
    });
    assert.equal(criado.ok, true, "B não conseguiu criar um vídeo com o roteiro e a referência dela");
    if (criado.ok) {
      assert.ok((await servico.listar(marcaB)).some((v) => v.id === criado.dado.videoId), "o vídeo que B criou não aparece para B");
      assert.ok(!(await servico.listar(marcaA)).some((v) => v.id === criado.dado.videoId), "o vídeo que B criou apareceu para A");
      assert.equal(await servico.obter(marcaA, criado.dado.videoId), null, "A abriu o vídeo que B criou");
    }
  }

  // 5. O contexto: os roteiros do dia de uma marca não aparecem na outra.
  for (const r of contextoA.roteiros) assert.ok(!contextoB.roteiros.some((o) => o.id === r.id), `o roteiro ${r.id} de A apareceu no contexto de B`);

  // 6. No fim (porque muda os vídeos de A): o que está ligado, o DONO consegue. Sem isto, uma ação que responde "video-nao-achado" para todo mundo passaria na parte 3.
  const doDono: { parte: ParteSemLigar; nome: string; com: () => Promise<Resultado<unknown>> }[] = [
    { parte: "pedirMudanca", nome: "pedirMudanca", com: () => servico.pedirMudanca(marcaA, deA.paraVer, "tirar o começo") },
    { parte: "cancelar", nome: "cancelar", com: () => servico.cancelar(marcaA, deA.enviando) },
  ];
  for (const t of doDono.filter((t) => !semLigar.has(t.parte))) {
    const r = await t.com();
    assert.ok(r.ok, `${t.nome}: o dono do vídeo precisa conseguir (veio "${r.ok ? "" : r.codigo}")`);
  }
}
