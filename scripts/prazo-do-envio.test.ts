/**
 * `deploy/prazo-do-envio.cjs` num servidor de mentira, com o prazo comum encurtado: as rotas de envio passam dele, as outras são cortadas nele, e a rota de envio que já respondeu também. O servidor
 * standalone de verdade é conferido depois do build por `npm run checar-prazo-do-envio`.
 */
import { spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { connect } from "node:net";
import { resolve } from "node:path";

import { afterAll, beforeAll, describe, expect, it } from "vitest";

const PRELOAD = resolve("deploy/prazo-do-envio.cjs");
const PRAZO_COMUM_MS = 700;
/** O id público de um envio da aba tem este formato. */
const UUID = randomUUID();

/** Responde na hora quando o endereço tem "recusa"; senão lê o corpo inteiro e devolve quantos bytes chegaram. */
const SERVIDOR = `
const pedidos = [];
const s = require("node:http").createServer((req, res) => {
  if (req.url === "/vivos") {
    return setImmediate(() => { global.gc(); setImmediate(() => { global.gc(); res.end("vivos " + pedidos.filter((p) => p.deref()).length + " de " + pedidos.length); }); });
  }
  pedidos.push(new WeakRef(req));
  req.on("error", () => undefined);
  if (req.url.includes("recusa")) { res.writeHead(401); return res.end("nao"); }
  let n = 0;
  req.on("data", (d) => (n += d.length));
  req.on("end", () => res.end("chegaram " + n));
});
s.listen(0, "127.0.0.1", () => console.log("porta " + s.address().port + " requestTimeout " + s.requestTimeout + " headersTimeout " + s.headersTimeout));
`;

function subir(env: Record<string, string>) {
  const filho = spawn(process.execPath, ["--expose-gc", "--require", PRELOAD, "-e", SERVIDOR], { env: { ...process.env, ...env }, stdio: ["ignore", "pipe", "inherit"] });
  let saida = "";
  const pronto = new Promise<{ porta: number; saida: string }>((resolver) => {
    filho.stdout.on("data", (d) => {
      saida += d;
      const porta = /porta (\d+)/.exec(saida)?.[1];
      if (porta) resolver({ porta: Number(porta), saida });
    });
  });
  return { filho, pronto };
}

/** Declara `bytes` e manda um a cada 100 ms. Devolve o que o servidor respondeu e em quanto tempo a resposta terminou ou a conexão caiu. */
function mandarDevagar(porta: number, caminho: string, bytes: number, metodo = "PUT"): Promise<{ resposta: string; ms: number }> {
  return new Promise((resolver) => {
    const inicio = Date.now();
    let resposta = "";
    let mandados = 0;
    let relogio: ReturnType<typeof setInterval> | undefined;
    const socket = connect(porta, "127.0.0.1", () => {
      socket.write(`${metodo} ${caminho} HTTP/1.1\r\nHost: localhost\r\nContent-Length: ${bytes}\r\n\r\n`);
      relogio = setInterval(() => {
        if (mandados < bytes && socket.writable) {
          socket.write("x");
          mandados += 1;
        }
      }, 100);
    });
    const fim = () => {
      clearInterval(relogio);
      socket.destroy();
      resolver({ resposta, ms: Date.now() - inicio });
    };
    socket.on("data", (d) => {
      resposta += d;
      // A resposta de quem leu o corpo encerra a conversa; a recusa dada sem ler fica esperando a conexão cair.
      if (resposta.includes("chegaram")) fim();
    });
    socket.on("error", () => undefined);
    socket.on("close", fim);
  });
}

describe("o prazo do envio", () => {
  let porta: number;
  let filho: ReturnType<typeof subir>["filho"];

  beforeAll(async () => {
    const servidor = subir({ PRAZO_DO_PEDIDO_MS: String(PRAZO_COMUM_MS) });
    filho = servidor.filho;
    porta = (await servidor.pronto).porta;
  });
  afterAll(() => {
    filho.kill();
  });

  it.each(["/api/publicar/12/video", "/api/edicao/12/video", `/api/edicao-aba/${UUID}/video`, `/api/edicao-aba/${UUID}/video?x=1`])("%s passa do prazo comum e chega inteiro", async (caminho) => {
    const r = await mandarDevagar(porta, caminho, 20);
    expect(r.resposta).toContain("chegaram 20");
    expect(r.ms).toBeGreaterThan(PRAZO_COMUM_MS * 2);
  });

  const vizinhos = ["/api/publicar/12", "/api/edicao/12", `/api/edicao-aba/${UUID}`].flatMap((base) => [`${base}/videoX`, `${base}/video/outra`, `${base}//video`]);
  it.each(["/api/saude", `/api/publicar/${UUID}/video`, `/api/edicao/${UUID}/video`, "/api/publicar//video", "/api/edicao-aba//video", "/api/edicao-aba/a/b/video", "/api/edicao-aba/a%2Fb/video", "/api/edicao-aba/..%2F..%2Fsaude/video", "/api/edicao-aba/a#b/video", `/api/edicao-aba/${UUID}%2Fb/video`, "/outra/api/edicao/12/video", ...vizinhos])(
    "%s é cortado no prazo comum, com 408", async (caminho) => {
    const r = await mandarDevagar(porta, caminho, 100);
    expect(r.resposta).toContain("408 Request Timeout");
    expect(r.ms).toBeGreaterThanOrEqual(PRAZO_COMUM_MS - 100);
    expect(r.ms).toBeLessThan(PRAZO_COMUM_MS * 4);
  },
  );

  it("outro método na rota de envio é cortado no prazo comum", async () => {
    const r = await mandarDevagar(porta, "/api/edicao/12/video", 100, "POST");
    expect(r.resposta).toContain("408 Request Timeout");
    expect(r.ms).toBeLessThan(PRAZO_COMUM_MS * 4);
  });

  it("a rota de envio que já respondeu sem ler o corpo volta ao prazo comum", async () => {
    const r = await mandarDevagar(porta, "/api/edicao/12/video?recusa", 100);
    expect(r.resposta).toContain("401");
    expect(r.resposta).not.toContain("408");
    expect(r.ms).toBeLessThan(PRAZO_COMUM_MS * 4);
  });

  it("o pedido abandonado no meio sai da memória quando a conexão cai, sem esperar o prazo", async () => {
    const servidor = subir({ PRAZO_DO_PEDIDO_MS: "", PRAZO_DO_ENVIO_MS: "" });
    const { porta: outraPorta } = await servidor.pronto;
    const abandonar = (caminho: string) =>
      new Promise<void>((resolver) => {
        const socket = connect(outraPorta, "127.0.0.1", () => {
          socket.write(`PUT ${caminho} HTTP/1.1\r\nHost: localhost\r\nContent-Length: 1000\r\n\r\nxx`);
          setTimeout(() => socket.destroy(), 50);
        });
        socket.on("error", () => undefined);
        socket.on("close", () => resolver());
      });
    await Promise.all(Array.from({ length: 60 }, (_, i) => abandonar(["/api/saude", "/api/edicao/12/video", "/api/edicao/12/video?recusa"][i % 3])));
    await new Promise((resolver) => setTimeout(resolver, 300));
    const texto = await (await fetch(`http://127.0.0.1:${outraPorta}/vivos`)).text();
    servidor.filho.kill();
    const [, vivos, total] = /vivos (\d+) de (\d+)/.exec(texto) ?? [];
    expect(Number(total)).toBe(60);
    // O último pedido pode ainda estar nas mãos do próprio Node; os outros 59 não.
    expect(Number(vivos)).toBeLessThan(5);
  });

  it("sem nada no ambiente: 30 minutos para receber vídeo, 5 nos outros pedidos e os cabeçalhos continuam em 60 segundos", async () => {
    const servidor = subir({ PRAZO_DO_PEDIDO_MS: "", PRAZO_DO_ENVIO_MS: "" });
    const { saida } = await servidor.pronto;
    servidor.filho.kill();
    expect(saida).toContain("prazo do envio: 1800000 ms para receber video, 300000 ms nos outros pedidos, 60000 ms para os cabecalhos");
    expect(saida).toContain("requestTimeout 1800000 headersTimeout 60000");
  });

  it("a imagem do app sobe com ele", () => {
    const dockerfile = readFileSync("deploy/Dockerfile", "utf8").replaceAll("\r\n", "\n");
    expect(dockerfile).toMatch(/^COPY .*deploy\/prazo-do-envio\.cjs \.\/prazo-do-envio\.cjs$/m);
    expect(dockerfile).toMatch(/^CMD \["node", "--require", "\.\/prazo-do-envio\.cjs", "server\.js"\]$/m);
  });
});
