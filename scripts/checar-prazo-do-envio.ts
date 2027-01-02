/**
 * `npm run checar-prazo-do-envio`, depois de `npm run build`: sobe o servidor standalone com o MESMO `CMD` do `deploy/Dockerfile` e confere que o prazo do envio vale nele. Três provas: a linha do
 * início, com os 30 minutos lidos do próprio servidor; o corte de um pedido comum que não chega; e um envio pela rota da aba, com id público (UUID), que passa desse prazo. Os prazos curtos vêm por
 * variável (senão levaria 5 minutos). Sem sessão a rota recusa na hora, então o que distingue a rota de envio é a folga depois da resposta, encompridada aqui.
 */
import { spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import { copyFileSync, existsSync, readFileSync } from "node:fs";
import { connect, createServer, type AddressInfo } from "node:net";
import { join } from "node:path";

const STANDALONE = join(".next", "standalone");
const PRAZO_CURTO_MS = 2000;
const FOLGA_MS = 6000;
const ROTA_DA_ABA = `/api/edicao-aba/${randomUUID()}/video`;
const LINHA = `prazo do envio: ${30 * 60 * 1000} ms para receber video, ${PRAZO_CURTO_MS} ms nos outros pedidos, ${60 * 1000} ms para os cabecalhos`;

function falhar(motivo: string): never {
  console.error(`checar-prazo-do-envio: ${motivo}`);
  process.exit(1);
}

const dockerfile = readFileSync(join("deploy", "Dockerfile"), "utf8").replaceAll("\r\n", "\n");
if (!/^COPY .*deploy\/prazo-do-envio\.cjs \.\/prazo-do-envio\.cjs$/m.test(dockerfile)) falhar("o deploy/Dockerfile não copia o deploy/prazo-do-envio.cjs para a imagem.");
const comando = [...dockerfile.matchAll(/^CMD (\[.*\])$/gm)].at(-1)?.[1];
if (!comando) falhar("o deploy/Dockerfile não tem um CMD em forma de lista.");
const [programa, ...argumentos] = JSON.parse(comando) as string[];
if (programa !== "node") falhar(`o CMD do deploy/Dockerfile não começa por node: ${comando}`);
if (!existsSync(join(STANDALONE, "server.js"))) falhar("não há build standalone. Rode antes: npm run build");
copyFileSync(join("deploy", "prazo-do-envio.cjs"), join(STANDALONE, "prazo-do-envio.cjs"));

const portaLivre = () =>
  new Promise<number>((resolver) => {
    const s = createServer();
    s.listen(0, "127.0.0.1", () => {
      const { port } = s.address() as AddressInfo;
      s.close(() => resolver(port));
    });
  });

const dormir = (ms: number) => new Promise((resolver) => setTimeout(resolver, ms));

/** Declara 1000 bytes e manda um a cada meio segundo. Devolve em quanto tempo o servidor fechou a conexão (`null`: passaram 15 segundos) e o que ele respondeu. */
function pedidoQueNaoChega(porta: number, pedido: string): Promise<{ ms: number | null; resposta: string }> {
  return new Promise((resolver) => {
    const inicio = Date.now();
    let resposta = "";
    let relogio: ReturnType<typeof setInterval> | undefined;
    const socket = connect(porta, "127.0.0.1", () => {
      socket.write(`${pedido} HTTP/1.1\r\nHost: localhost\r\nContent-Type: video/mp4\r\nContent-Length: 1000\r\n\r\nx`);
      relogio = setInterval(() => {
        if (socket.writable) socket.write("x");
      }, 500);
    });
    const desiste = setTimeout(() => {
      clearInterval(relogio);
      resolver({ ms: null, resposta });
      socket.destroy();
    }, 15_000);
    socket.on("error", () => undefined);
    socket.on("data", (d) => (resposta += d));
    socket.on("close", () => {
      clearTimeout(desiste);
      clearInterval(relogio);
      resolver({ ms: Date.now() - inicio, resposta });
    });
  });
}

async function principal(): Promise<void> {
  const porta = await portaLivre();
  const servidor = spawn(process.execPath, argumentos, {
    cwd: STANDALONE,
    env: { ...process.env, NODE_ENV: "production", PORT: String(porta), HOSTNAME: "127.0.0.1", PRAZO_DO_PEDIDO_MS: String(PRAZO_CURTO_MS), PRAZO_DA_FOLGA_MS: String(FOLGA_MS) },
    stdio: ["ignore", "pipe", "pipe"],
  });
  let saida = "";
  servidor.stdout.on("data", (d) => (saida += d));
  servidor.stderr.on("data", (d) => (saida += d));
  let problema: string | undefined;
  try {
    let pronto = false;
    for (let i = 0; i < 120 && !pronto && servidor.exitCode === null; i += 1) {
      await dormir(500);
      pronto = await fetch(`http://127.0.0.1:${porta}/api/saude`).then(
        () => true,
        () => false,
      );
    }
    if (!pronto) problema = "o servidor standalone não respondeu.";
    else if (!saida.includes(LINHA)) problema = `o servidor subiu sem aplicar o prazo (faltou a linha "${LINHA}").`;
    else {
      const [comum, daAba] = await Promise.all([pedidoQueNaoChega(porta, "POST /api/saude"), pedidoQueNaoChega(porta, `PUT ${ROTA_DA_ABA}`)]);
      const em = (ms: number | null) => (ms === null ? "nada em 15 s" : `${ms} ms`);
      if (comum.ms === null || comum.ms < PRAZO_CURTO_MS - 100 || comum.ms >= FOLGA_MS - 1000) problema = `um pedido comum que não chega devia ser cortado em ${PRAZO_CURTO_MS} ms; foi: ${em(comum.ms)}.`;
      else if (daAba.ms === null || daAba.ms < FOLGA_MS - 1000) problema = `o PUT da aba com id público devia passar do prazo comum (cortado só depois de ${FOLGA_MS} ms); foi: ${em(daAba.ms)}. A rota caiu no prazo dos outros pedidos?`;
      else console.log(`checar-prazo-do-envio: prazo aplicado no servidor standalone (pedido comum cortado em ${comum.ms} ms; envio pela aba com id público, em ${daAba.ms} ms).`);
    }
  } finally {
    servidor.kill();
  }
  if (problema) falhar(`${problema}\n${saida.slice(-1500)}`);
}

void principal();
