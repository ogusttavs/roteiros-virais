/**
 * POST /api/transcrever (P2, item 1): a rota nova, antes "do momento" (`/api/momento/transcrever`,
 * que agora só reexporta este `POST`, coberto em `momento-transcrever-route.test.ts`). Sessão
 * protegida, salva o áudio enviado num arquivo temporário, chama a Groq (mockada aqui, nunca a
 * rede de verdade) e devolve só o texto transcrito; separar em campos (momento, agenda) ou
 * organizar a fala (briefing) é responsabilidade de quem chama depois.
 */
import { readFileSync } from "node:fs";
import path from "node:path";

import { eq } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/sessao", () => ({ sessaoAtual: vi.fn() }));
vi.mock("@/jobs/groq-api", async (importarOriginal) => {
  const original = await importarOriginal<typeof import("@/jobs/groq-api")>();
  return { ...original, transcreverAudio: vi.fn() };
});

import { db, getPool } from "@/db";
import { clientes, consumoApi, membrosMarca, nichos, falaPorDia, user } from "@/db/schema";
import { ErroGroqTempoLimite, transcreverAudio } from "@/jobs/groq-api";
import { sessaoAtual } from "@/lib/sessao";

import { resetarSchema } from "../../scripts/resetar-schema";

const transcreverAudioMock = vi.mocked(transcreverAudio);

function sessaoDe(usuarioId: string) {
  return { user: { id: usuarioId, role: "cliente" } } as never;
}

const AUDIO_FIXTURE = path.resolve(__dirname, "../fixtures/momento/audio-pequeno.webm");

function requisicao(forma: FormData): Request {
  return new Request("http://localhost/api/transcrever", { method: "POST", body: forma });
}

function formaComAudio(duracaoS = "12"): FormData {
  const bytes = readFileSync(AUDIO_FIXTURE);
  const forma = new FormData();
  forma.append("audio", new File([bytes], "audio-pequeno.webm", { type: "audio/webm" }));
  forma.append("duracaoS", duracaoS);
  return forma;
}

/** M4, item 0b: um usuario novo por teste de limite, para nunca herdar chamada de outro teste. */
async function criarUsuarioDeTeste(id: string, nichoId: number) {
  await db().insert(user).values({ id, name: `[teste] ${id}`, email: `${id}@teste.invalido` });
  const [cliente] = await db().insert(clientes).values({ usuarioId: id, nome: "[teste] marca", nichoId }).returning();
  await db().insert(membrosMarca).values({ usuarioId: id, clienteId: cliente.id, papel: "dono" });
}

beforeAll(async () => {
  await resetarSchema(db());
  const [nicho] = await db().insert(nichos).values({ slug: "transcrever-rota-teste", nome: "Transcrever rota teste" }).returning();
  await criarUsuarioDeTeste("transcrever-rota", nicho.id);
  await criarUsuarioDeTeste("transcrever-rota-limite-previa", nicho.id);
  await criarUsuarioDeTeste("transcrever-rota-limite-definitiva", nicho.id);
  for (const id of ["teto-medido", "teto-curto", "teto-cheio", "teto-falha", "teto-prazo", "teto-vazia", "teto-longo", "teto-grande", "teto-vagas"]) await criarUsuarioDeTeste(id, nicho.id);
  // A primeira importação da rota é lenta a frio: paga aqui, para o primeiro teste não estourar o tempo e deixar o pedido rodando por cima do seguinte.
  await import("@/app/api/transcrever/route");
}, 60_000);

afterAll(async () => {
  await getPool().end();
});

async function marcaDe(usuarioId: string): Promise<number> {
  const [linha] = await db().select({ id: membrosMarca.clienteId }).from(membrosMarca).where(eq(membrosMarca.usuarioId, usuarioId));
  return linha.id;
}

async function gastoDe(usuarioId: string): Promise<number[]> {
  const linhas = await db().select({ s: falaPorDia.segundos }).from(falaPorDia).where(eq(falaPorDia.clienteId, await marcaDe(usuarioId)));
  return linhas.map((l) => l.s);
}

const ouvido = (duracaoS: number, texto = "texto qualquer") => ({ texto, idiomaDetectado: "pt" as const, semFala: false, duracaoS });

describe("POST /api/transcrever, o teto diario de fala por marca", () => {
  async function enviar(usuarioId: string, duracaoS = "5"): Promise<{ status: number; corpo: Record<string, unknown> }> {
    vi.mocked(sessaoAtual).mockResolvedValue(sessaoDe(usuarioId));
    const { POST } = await import("@/app/api/transcrever/route");
    const resposta = await POST(requisicao(formaComAudio(duracaoS)));
    return { status: resposta.status, corpo: (await resposta.json()) as Record<string, unknown> };
  }

  it("conta o que a Groq mediu, nao o que o navegador declarou", async () => {
    transcreverAudioMock.mockResolvedValue(ouvido(95.2));
    await db().delete(consumoApi);

    const { status } = await enviar("teto-medido", "1");

    expect(status).toBe(200);
    expect(await gastoDe("teto-medido")).toEqual([96]);
    const [consumo] = await db().select({ unidades: consumoApi.unidades }).from(consumoApi).where(eq(consumoApi.fonte, "groq"));
    expect(consumo.unidades).toBe(96);
  });

  it("pedido curto conta o minimo que a Groq cobra (10 s); o consumo guarda o audio de verdade", async () => {
    transcreverAudioMock.mockResolvedValue(ouvido(2.4));
    await db().delete(consumoApi);

    await enviar("teto-curto");

    expect(await gastoDe("teto-curto")).toEqual([10]);
    const [consumo] = await db().select({ unidades: consumoApi.unidades }).from(consumoApi).where(eq(consumoApi.fonte, "groq"));
    expect(consumo.unidades).toBe(3);
  });

  it("no teto: 429 com frase em portugues, sem chamar a Groq", async () => {
    transcreverAudioMock.mockResolvedValue(ouvido(10));
    const { hojeISO } = await import("@/lib/config");
    await db().insert(falaPorDia).values({ clienteId: await marcaDe("teto-cheio"), data: hojeISO(), segundos: 14_399 });
    transcreverAudioMock.mockClear();

    const { status, corpo } = await enviar("teto-cheio");

    expect(status).toBe(429);
    expect(corpo.codigo).toBe("teto_diario");
    expect(corpo.erro).toBe("Você chegou ao limite de gravação de voz por hoje. Amanhã ele volta; por enquanto, é só escrever.");
    expect(transcreverAudioMock).not.toHaveBeenCalled();
    expect(await gastoDe("teto-cheio")).toEqual([14_399]);
  });

  it("a Groq falha: a reserva volta", async () => {
    transcreverAudioMock.mockRejectedValue(new Error("ECONNREFUSED simulado"));

    const { status } = await enviar("teto-falha");

    expect(status).toBe(502);
    expect(await gastoDe("teto-falha")).toEqual([0]);
  });

  it("a Groq passa do tempo: a reserva fica, porque o audio pode ter sido processado e cobrado", async () => {
    transcreverAudioMock.mockRejectedValue(new ErroGroqTempoLimite("passou do tempo"));

    const { status } = await enviar("teto-prazo");

    expect(status).toBe(502);
    expect(await gastoDe("teto-prazo")).toEqual([120]);
  });

  it("transcricao vazia ou sem duracao: conta mesmo assim", async () => {
    transcreverAudioMock.mockResolvedValue(ouvido(0, "   "));

    const { status } = await enviar("teto-vazia");

    expect(status).toBe(422);
    expect(await gastoDe("teto-vazia")).toEqual([120]);
  });

  it("audio muito mais longo do que a tela grava: o texto nao volta, e a conta leva tudo", async () => {
    transcreverAudioMock.mockResolvedValue(ouvido(3_600, "uma hora de conversa"));

    const { status, corpo } = await enviar("teto-longo", "1");

    expect(status).toBe(422);
    expect(JSON.stringify(corpo)).not.toContain("uma hora de conversa");
    expect(await gastoDe("teto-longo")).toEqual([3_600]);
  });

  it("arquivo acima de 8 MB: 413, sem chamar a Groq e sem gastar o teto", async () => {
    transcreverAudioMock.mockClear();
    vi.mocked(sessaoAtual).mockResolvedValue(sessaoDe("teto-grande"));
    const { POST } = await import("@/app/api/transcrever/route");
    const forma = new FormData();
    forma.append("audio", new File([new Uint8Array(8 * 1024 * 1024 + 1)], "grande.webm", { type: "audio/webm" }));
    forma.append("duracaoS", "5");

    const resposta = await POST(requisicao(forma));

    expect(resposta.status).toBe(413);
    expect(transcreverAudioMock).not.toHaveBeenCalled();
    expect(await gastoDe("teto-grande")).toEqual([]);
  });
});

describe("POST /api/transcrever", () => {
  it("sem sessao, recusa com 401", async () => {
    vi.mocked(sessaoAtual).mockResolvedValue(null);
    const { POST } = await import("@/app/api/transcrever/route");

    const resposta = await POST(requisicao(formaComAudio()));
    expect(resposta.status).toBe(401);
  });

  it("sem o campo audio, recusa com 400", async () => {
    vi.mocked(sessaoAtual).mockResolvedValue(sessaoDe("transcrever-rota"));
    const { POST } = await import("@/app/api/transcrever/route");

    const forma = new FormData();
    forma.append("duracaoS", "10");
    const resposta = await POST(requisicao(forma));
    expect(resposta.status).toBe(400);
  });

  it("com sessao e audio validos, transcreve pela Groq (mockada) e devolve so o texto transcrito", async () => {
    vi.mocked(sessaoAtual).mockResolvedValue(sessaoDe("transcrever-rota"));
    transcreverAudioMock.mockResolvedValue({
      texto: "Eu atendo bastante gente que liga perguntando se a gente faz orcamento pelo whatsapp mesmo, e eu falo que sim.",
      idiomaDetectado: "pt",
      semFala: false,
      duracaoS: 30,
    });
    const { POST } = await import("@/app/api/transcrever/route");

    const resposta = await POST(requisicao(formaComAudio("18")));
    const corpo = (await resposta.json()) as { transcricao: string };

    expect(resposta.status).toBe(200);
    expect(transcreverAudioMock).toHaveBeenCalledOnce();
    expect(corpo.transcricao).toContain("orcamento");
    expect(Object.keys(corpo)).toEqual(["transcricao"]);
  });

  it("audio maior que o limite de 2 minutos: recusa com 422, sem chamar a Groq", async () => {
    vi.mocked(sessaoAtual).mockResolvedValue(sessaoDe("transcrever-rota"));
    transcreverAudioMock.mockClear();
    const { POST } = await import("@/app/api/transcrever/route");

    const resposta = await POST(requisicao(formaComAudio("121")));
    expect(resposta.status).toBe(422);
    expect(transcreverAudioMock).not.toHaveBeenCalled();
  });

  it("a Groq falha: recusa com 502, mensagem legivel para o cliente", async () => {
    vi.mocked(sessaoAtual).mockResolvedValue(sessaoDe("transcrever-rota"));
    transcreverAudioMock.mockRejectedValue(new Error("ECONNREFUSED simulado"));
    const { POST } = await import("@/app/api/transcrever/route");

    const resposta = await POST(requisicao(formaComAudio("5")));
    const corpo = (await resposta.json()) as { erro: string };
    expect(resposta.status).toBe(502);
    expect(corpo.erro).not.toMatch(/ECONNREFUSED/);
  });

  describe("M4, item 0b: previa e definitiva tem limites de taxa independentes", () => {
    function formaDePrevia(duracaoS = "5"): FormData {
      const forma = formaComAudio(duracaoS);
      forma.append("previa", "1");
      return forma;
    }

    it("estourar o limite da previa (40 na janela) nao bloqueia a chamada definitiva do mesmo usuario", async () => {
      vi.mocked(sessaoAtual).mockResolvedValue(sessaoDe("transcrever-rota-limite-previa"));
      transcreverAudioMock.mockResolvedValue({ texto: "texto qualquer", idiomaDetectado: "pt", semFala: false, duracaoS: 30 });
      const { POST } = await import("@/app/api/transcrever/route");

      for (let i = 0; i < 40; i += 1) {
        const resposta = await POST(requisicao(formaDePrevia()));
        expect(resposta.status).toBe(200);
      }
      const resposta41 = await POST(requisicao(formaDePrevia()));
      expect(resposta41.status).toBe(429);

      // A chamada definitiva (sem "previa") do mesmo usuario: limite a parte, continua liberada.
      const respostaDefinitiva = await POST(requisicao(formaComAudio("5")));
      expect(respostaDefinitiva.status).toBe(200);
    });

    it("a chamada definitiva tem o seu proprio limite, mais apertado (10 na janela)", async () => {
      vi.mocked(sessaoAtual).mockResolvedValue(sessaoDe("transcrever-rota-limite-definitiva"));
      transcreverAudioMock.mockResolvedValue({ texto: "texto qualquer", idiomaDetectado: "pt", semFala: false, duracaoS: 30 });
      const { POST } = await import("@/app/api/transcrever/route");

      for (let i = 0; i < 10; i += 1) {
        const resposta = await POST(requisicao(formaComAudio("5")));
        expect(resposta.status).toBe(200);
      }
      const resposta11 = await POST(requisicao(formaComAudio("5")));
      expect(resposta11.status).toBe(429);

      // Um pedaco de previa do mesmo usuario: limite a parte, continua liberado.
      const respostaPrevia = await POST(requisicao(formaDePrevia()));
      expect(respostaPrevia.status).toBe(200);
    });

    it("com a Groq lenta, os pedacos de previa acumulados nao tiram a vaga da fala definitiva", async () => {
      vi.mocked(sessaoAtual).mockResolvedValue(sessaoDe("teto-vagas"));
      const pendentes: (() => void)[] = [];
      transcreverAudioMock.mockImplementation(() => new Promise((resolver) => pendentes.push(() => resolver(ouvido(5)))));
      const { POST } = await import("@/app/api/transcrever/route");

      let recusadas = 0;
      const mandar = async (forma: FormData) => {
        const resposta = await POST(requisicao(forma));
        if (resposta.status === 429) recusadas += 1;
        return resposta.status;
      };
      // Cada pedido ou fica esperando a Groq ou volta recusado.
      const chegaram = (quantos: number) => vi.waitFor(() => expect(pendentes.length + recusadas).toBe(quantos), { timeout: 10_000 });

      const previas = Array.from({ length: 8 }, () => mandar(formaDePrevia()));
      await chegaram(8);
      const definitiva = mandar(formaComAudio("5"));
      await chegaram(9);
      pendentes.forEach((soltar) => soltar());

      expect(await definitiva).toBe(200);
      expect((await Promise.all(previas)).filter((status) => status === 200)).toHaveLength(4);
      transcreverAudioMock.mockReset();
    }, 30_000);
  });
});
