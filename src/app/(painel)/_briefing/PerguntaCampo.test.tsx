/**
 * `PerguntaCampo` (P2b, item 0a da revisão do PR #77): "a fala soma, não substitui, quando o
 * campo já tem texto". Primeiro teste de componente do projeto; `useGravadorDeAudio` e a Server
 * Action `organizarFalaBriefingAction` saem mockados (o gancho já tem o próprio teste de unidade,
 * `useGravadorDeAudio.test.tsx`; aqui o que importa é só o que `PerguntaCampo` faz com o
 * `onTranscrito` que o gancho chama).
 */
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi, type Mock } from "vitest";

import type { PerguntaBriefing } from "@/config/briefing";
import { ErroDeAcao } from "@/lib/resultado-acao";
import { textosBriefing } from "@/textos/briefing";

let onTranscritoCapturado: ((texto: string, duracaoS: number) => void | Promise<void>) | null = null;
/** O aviso de teto de voz que o gancho de mentira devolve (a frase vem do servidor). */
let avisoDoTeto: string | null = null;

vi.mock("@/ui/componentes/useGravadorDeAudio", () => ({
  LIMITE_SEGUNDOS_PADRAO: 120,
  useGravadorDeAudio: (opcoes: { onTranscrito: (texto: string, duracaoS: number) => void | Promise<void> }) => {
    onTranscritoCapturado = opcoes.onTranscrito;
    return { fase: "inicial", segundos: 0, semMicrofone: false, erro: null, avisoDoTeto, iniciarGravacao: vi.fn(), pararGravacao: vi.fn() };
  },
}));

vi.mock("./acoes", () => ({
  organizarFalaBriefingAction: vi.fn(async (_pergunta: string, textoFalado: string) => `organizado: ${textoFalado}`),
}));

const conexaoEstavel = { semConexao: false, avisarRedeOk: () => undefined };
// Identidade estável, como o `useCallback` do real: uma função nova a cada render refaria o efeito que salva ao desmontar.
const tratarFalhaEstavel = (erro: unknown, padrao: string) => (erro instanceof ErroDeAcao ? erro.message : padrao);

vi.mock("@/ui/ConexaoContext", () => ({
  useConexao: () => conexaoEstavel,
  useTratarFalha: () => tratarFalhaEstavel,
}));

vi.mock("../_casca/TrocaMarcaContext", () => ({
  useTrocaMarcaOpcional: () => null,
}));

import { PerguntaCampo } from "./PerguntaCampo";

const PERGUNTA: PerguntaBriefing = {
  id: "p1",
  bloco: 1,
  blocoNome: "Sobre o negócio",
  peso: 1,
  enunciado: "o que o seu negócio faz hoje",
  ajuda: "",
  oQueAIAProcura: "",
  rotuloCurto: "o que o negócio faz",
  oQueUmaBoaRespostaTem: "o que você faz, para quem, e o que muda na vida de quem compra",
};

afterEach(() => {
  cleanup();
  onTranscritoCapturado = null;
  avisoDoTeto = null;
  vi.restoreAllMocks();
});

describe("PerguntaCampo, Responder falando", () => {
  it("campo vazio: a fala organizada substitui (comportamento de sempre)", async () => {
    const onSalvarRascunho = vi.fn().mockResolvedValue({ ok: true, dado: undefined });
    render(
      <PerguntaCampo
        pergunta={PERGUNTA}
        resposta=""
        avaliacao={null}
        onSalvarRascunho={onSalvarRascunho}
        onAvaliar={vi.fn()}
        onAtualizado={vi.fn()}
        meta={9}
      />,
    );

    expect(onTranscritoCapturado).not.toBeNull();
    await act(async () => {
      await onTranscritoCapturado!("fala transcrita do aparelho", 12);
    });

    const campo = screen.getByLabelText(PERGUNTA.enunciado) as HTMLTextAreaElement;
    expect(campo.value).toBe("organizado: fala transcrita do aparelho");
    expect(screen.getByText("Resposta substituída pelo que você falou")).toBeTruthy();
  });

  it("campo com texto: a fala organizada entra numa linha nova, sem apagar o que já estava", async () => {
    const onSalvarRascunho = vi.fn().mockResolvedValue({ ok: true, dado: undefined });
    render(
      <PerguntaCampo
        pergunta={PERGUNTA}
        resposta="Primeira parte da resposta, gravada antes."
        avaliacao={null}
        onSalvarRascunho={onSalvarRascunho}
        onAvaliar={vi.fn()}
        onAtualizado={vi.fn()}
        meta={9}
      />,
    );

    expect(onTranscritoCapturado).not.toBeNull();
    await act(async () => {
      await onTranscritoCapturado!("segunda parte, gravada depois do limite de dois minutos", 30);
    });

    const campo = screen.getByLabelText(PERGUNTA.enunciado) as HTMLTextAreaElement;
    expect(campo.value).toBe(
      "Primeira parte da resposta, gravada antes.\norganizado: segunda parte, gravada depois do limite de dois minutos",
    );
    expect(screen.getByText("Acrescentamos o que você falou")).toBeTruthy();
  });

  it("desfazer depois de somar volta exatamente ao texto de antes da segunda gravação", async () => {
    const onSalvarRascunho = vi.fn().mockResolvedValue({ ok: true, dado: undefined });
    render(
      <PerguntaCampo
        pergunta={PERGUNTA}
        resposta="Primeira parte."
        avaliacao={null}
        onSalvarRascunho={onSalvarRascunho}
        onAvaliar={vi.fn()}
        onAtualizado={vi.fn()}
        meta={9}
      />,
    );

    await act(async () => {
      await onTranscritoCapturado!("segunda parte", 10);
    });
    const campo = screen.getByLabelText(PERGUNTA.enunciado) as HTMLTextAreaElement;
    expect(campo.value).toContain("segunda parte");

    act(() => {
      screen.getByRole("button", { name: "Desfazer" }).click();
    });
    expect(campo.value).toBe("Primeira parte.");
  });
});

describe("PerguntaCampo, sugestão de resposta (E37a, item 2)", () => {
  const AVALIACAO = {
    nota: 7,
    bom: "Conta o que o negócio faz.",
    melhorar: "Falta um exemplo real.",
    como: "Dê um caso concreto.",
    impacto: "Ajuda o roteiro a soar real.",
    exemplo: "Semana passada um cliente chegou com uma mancha de vinho e saiu com o sofá limpo.",
  };

  it("nunca tem textarea nem papel de campo: só o rótulo, o texto, o aviso fixo e o botão", () => {
    render(
      <PerguntaCampo
        pergunta={PERGUNTA}
        resposta="O que o negócio faz."
        avaliacao={AVALIACAO}
        onSalvarRascunho={vi.fn().mockResolvedValue({ ok: true, dado: undefined })}
        onAvaliar={vi.fn()}
        onAtualizado={vi.fn()}
        meta={9}
        variante="wizard"
      />,
    );

    // Só o campo de resposta é textarea; a sugestão nunca é um segundo campo.
    expect(screen.getAllByRole("textbox")).toHaveLength(1);

    expect(screen.getByText("Sugestão de resposta")).toBeTruthy();
    expect(screen.getByText(AVALIACAO.exemplo)).toBeTruthy();
    expect(screen.getByText("É um exemplo escrito pela IA com o que você contou. Só vale se for verdade.")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Usar esta sugestão" })).toBeTruthy();
  });

  it("no briefing vivo, o campo já está editável (sem botão 'editar'), e mudar o texto troca a análise pela nota antiga", () => {
    render(
      <PerguntaCampo
        pergunta={PERGUNTA}
        resposta="O que o negócio faz."
        avaliacao={AVALIACAO}
        onSalvarRascunho={vi.fn().mockResolvedValue({ ok: true, dado: undefined })}
        onAvaliar={vi.fn()}
        onAtualizado={vi.fn()}
        meta={9}
        variante="vivo"
      />,
    );

    // E37a, item 1: nunca existe um botão "editar" nem um card fechado; o campo já está aberto.
    expect(screen.queryByRole("button", { name: "editar" })).toBeNull();
    expect(screen.getByText("Sugestão de resposta")).toBeTruthy();

    const campo = screen.getByLabelText(PERGUNTA.enunciado) as HTMLTextAreaElement;
    fireEvent.change(campo, { target: { value: "O que o negócio faz, agora editado." } });

    expect(screen.getByText("de antes da edição. A nota nova vem quando você avaliar.")).toBeTruthy();
    expect(screen.queryByText("Sugestão de resposta")).toBeNull();
    expect(screen.getByRole("button", { name: "Avaliar de novo" })).toBeTruthy();
  });
});

describe("PerguntaCampo, sugestão com dado para completar (E76 PR 1)", () => {
  const EXEMPLO = "Já atendemos [quantas empresas?] desde [que ano?], do pedido até a entrega.";
  const AVALIACAO_COM_COLCHETE = {
    nota: 7,
    bom: "Conta o que o negócio faz.",
    melhorar: "Falta um número real.",
    como: "Diga quantas empresas já atendeu.",
    impacto: "Ajuda o roteiro a soar real.",
    exemplo: EXEMPLO,
  };

  function renderizar(onAvaliar = vi.fn()) {
    render(
      <PerguntaCampo
        pergunta={PERGUNTA}
        resposta="O que o negócio faz."
        avaliacao={AVALIACAO_COM_COLCHETE}
        onSalvarRascunho={vi.fn().mockResolvedValue({ ok: true, dado: undefined })}
        onAvaliar={onAvaliar}
        onAtualizado={vi.fn()}
        meta={9}
        variante="wizard"
      />,
    );
    return onAvaliar;
  }

  it("destaca cada trecho entre colchetes, explica o que falta e troca o botão", () => {
    renderizar();
    const destacados = [...document.querySelectorAll("mark[data-colchete]")].map((m) => m.textContent);
    expect(destacados).toEqual(["[quantas empresas?]", "[que ano?]"]);
    expect(screen.getByText("O que está entre colchetes só você sabe. Complete com o dado verdadeiro, ou apague o trecho.")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Usar e completar" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Usar esta sugestão" })).toBeNull();
  });

  it("aceitar põe a sugestão no campo, e avaliar fica desligado até a pessoa completar", () => {
    const onAvaliar = renderizar();
    fireEvent.click(screen.getByRole("button", { name: "Usar e completar" }));

    const campo = screen.getByLabelText(PERGUNTA.enunciado) as HTMLTextAreaElement;
    expect(campo.value).toBe(EXEMPLO);
    expect((screen.getByRole("button", { name: "Avaliar esta resposta" }) as HTMLButtonElement).disabled).toBe(true);
    expect(screen.getByText("Complete o que está entre colchetes, ou apague o trecho, antes de avaliar.")).toBeTruthy();

    // Sair do campo com o colchete ainda lá não avalia sozinho.
    fireEvent.blur(campo);
    expect(onAvaliar).not.toHaveBeenCalled();

    fireEvent.change(campo, { target: { value: "Já atendemos 12 empresas desde 2021, do pedido até a entrega." } });
    expect((screen.getByRole("button", { name: "Avaliar esta resposta" }) as HTMLButtonElement).disabled).toBe(false);
    expect(screen.queryByText("Complete o que está entre colchetes, ou apague o trecho, antes de avaliar.")).toBeNull();
  });
});

describe("PerguntaCampo, resposta na meta (retorno de 14/12, item 4)", () => {
  const NA_META = { nota: 9, bom: "Conta o que faz.", melhorar: "Um caso real ajudaria.", como: "", impacto: "Ajuda o roteiro.", exemplo: "" };

  function renderizar(avaliacao: typeof NA_META, variante: "wizard" | "vivo") {
    render(
      <PerguntaCampo
        pergunta={PERGUNTA}
        resposta="O que o negócio faz."
        avaliacao={avaliacao}
        onSalvarRascunho={vi.fn().mockResolvedValue({ ok: true, dado: undefined })}
        onAvaliar={vi.fn()}
        onAtualizado={vi.fn()}
        meta={8}
        variante={variante}
      />,
    );
  }

  it.each(["wizard", "vivo"] as const)("%s: sem 'como' e sem sugestão, não sobra título nem bloco", (variante) => {
    renderizar(NA_META, variante);
    expect(screen.queryByText("Como melhorar")).toBeNull();
    expect(screen.queryByText("Sugestão de resposta")).toBeNull();
    expect(screen.queryByRole("button", { name: "Usar esta sugestão" })).toBeNull();
    expect(screen.getByText("Se quiser, dá para melhorar")).toBeTruthy();
  });

  it.each(["wizard", "vivo"] as const)("%s: se vier sugestão na meta, ela aparece como opcional", (variante) => {
    renderizar({ ...NA_META, exemplo: "Lavo sofá em casa, sem levar o móvel." }, variante);
    expect(screen.getByText("Se quiser, dá para responder assim")).toBeTruthy();
    expect(screen.queryByText("Sugestão de resposta")).toBeNull();
    expect(screen.getByRole("button", { name: "Usar esta sugestão" })).toBeTruthy();
  });
});

describe("PerguntaCampo, o teto de caracteres da resposta (T14)", () => {
  const OK = { ok: true, dado: undefined };
  const GRANDE_DEMAIS = textosBriefing.pergunta.respostaGrandeDemais;

  function montar(onSalvarRascunho: Mock, variante: "wizard" | "vivo" = "wizard") {
    render(
      <PerguntaCampo
        pergunta={PERGUNTA}
        resposta=""
        avaliacao={null}
        onSalvarRascunho={onSalvarRascunho}
        onAvaliar={vi.fn()}
        onAtualizado={vi.fn()}
        meta={8}
        variante={variante}
      />,
    );
    return screen.getByLabelText(PERGUNTA.enunciado) as HTMLTextAreaElement;
  }

  async function digitarESalvar(campo: HTMLTextAreaElement, tamanho: number) {
    vi.useFakeTimers();
    try {
      fireEvent.change(campo, { target: { value: "a".repeat(tamanho) } });
      await act(async () => {
        await vi.advanceTimersByTimeAsync(900);
      });
    } finally {
      vi.useRealTimers();
    }
  }

  it("20.001 caracteres ao salvar: mostra a frase do servidor, em alerta", async () => {
    const salvar = vi.fn().mockResolvedValue({ ok: false, erro: GRANDE_DEMAIS });
    const campo = montar(salvar);
    await digitarESalvar(campo, 20_001);
    expect(salvar).toHaveBeenCalledTimes(1);
    expect(screen.getByRole("alert").textContent).toContain(GRANDE_DEMAIS);
  });

  it("a recusa do teto não mostra o aviso de rascunho só nesta tela (e não passa pelo caminho que acende 'Sem conexão')", async () => {
    const salvar = vi.fn().mockResolvedValue({ ok: false, erro: GRANDE_DEMAIS });
    const campo = montar(salvar);
    await digitarESalvar(campo, 20_001);
    expect(screen.queryByText(textosBriefing.pergunta.rascunhoComErro)).toBeNull();
    // O indicador segue como "ainda não salvo", sem a cor nem a frase de erro de rascunho.
    expect(screen.getByText(textosBriefing.pergunta.rascunhoAindaNao)).toBeTruthy();
  });

  it("erro de outro tipo ao salvar: só a mensagem genérica de hoje, sem alerta", async () => {
    const salvar = vi.fn().mockRejectedValue(new Error("falhou"));
    const campo = montar(salvar);
    await digitarESalvar(campo, 100);
    expect(screen.getByText(textosBriefing.pergunta.rascunhoComErro)).toBeTruthy();
    expect(screen.queryByText(GRANDE_DEMAIS)).toBeNull();
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("a frase do servidor some quando a pessoa encurta e o salvamento volta a dar certo", async () => {
    const salvar = vi.fn().mockResolvedValueOnce({ ok: false, erro: GRANDE_DEMAIS }).mockResolvedValue(OK);
    const campo = montar(salvar);
    await digitarESalvar(campo, 20_001);
    expect(screen.queryByText(GRANDE_DEMAIS)).not.toBeNull();
    await digitarESalvar(campo, 500);
    expect(screen.queryByText(GRANDE_DEMAIS)).toBeNull();
  });

  it.each(["wizard", "vivo"] as const)("%s: o aviso de tamanho não aparece antes de 18 mil", (variante) => {
    const campo = montar(vi.fn().mockResolvedValue(OK), variante);
    fireEvent.change(campo, { target: { value: "a".repeat(17_999) } });
    expect(screen.queryByTestId("aviso-de-tamanho")).toBeNull();
  });

  it.each(["wizard", "vivo"] as const)("%s: aparece a partir de 18 mil, perto do teto", (variante) => {
    const campo = montar(vi.fn().mockResolvedValue(OK), variante);
    fireEvent.change(campo, { target: { value: "a".repeat(18_000) } });
    const aviso = screen.getByTestId("aviso-de-tamanho");
    expect(aviso.textContent).toContain(textosBriefing.pergunta.pertoDoTeto(20_000));
    expect(aviso.getAttribute("role")).toBe("status");
  });

  it("passou de 20 mil: o aviso diz que passou, com texto (não só cor)", () => {
    const campo = montar(vi.fn().mockResolvedValue(OK));
    fireEvent.change(campo, { target: { value: "a".repeat(20_001) } });
    const aviso = screen.getByTestId("aviso-de-tamanho");
    expect(aviso.textContent).toContain(textosBriefing.pergunta.passouDoTeto(20_000));
    expect(aviso.getAttribute("role")).toBe("status");
  });
});

describe("PerguntaCampo no teto do dia de voz", () => {
  it("mostra a frase do servidor como aviso e o campo, com o que estava escrito, segue utilizável", () => {
    avisoDoTeto = "Você chegou ao limite de gravação de voz por hoje. Amanhã ele volta; por enquanto, é só escrever.";
    render(<PerguntaCampo pergunta={PERGUNTA} resposta="o que eu já tinha escrito" avaliacao={null} onSalvarRascunho={vi.fn()} onAvaliar={vi.fn()} onAtualizado={vi.fn()} meta={9} />);

    expect(screen.getByRole("alert").textContent).toBe(avisoDoTeto);
    expect(screen.queryByText(textosBriefing.pergunta.dicaResponderFalando)).toBeNull();
    const campo = screen.getByRole("textbox") as HTMLTextAreaElement;
    expect(campo.value).toBe("o que eu já tinha escrito");
    expect(campo.disabled).toBe(false);
  });
});
