/**
 * `npm run checar-prazo-do-envio`, depois de `npm run build`: sobe o servidor standalone com o MESMO `CMD` do `deploy/Dockerfile` e confere que o prazo do envio vale nele. Duas provas: a linha do
 * início, com os 30 minutos lidos do próprio servidor, e o corte de um pedido comum que não chega (com o prazo comum encurtado por variável, senão levaria 5 minutos).
 */
import { spawn } from "node:child_process";
import { copyFileSync, existsSync, readFileSync } from "node:fs";
import { connect, createServer, type AddressInfo } from "node:net";
import { join } from "node:path";

const STANDALONE = join(".next", "standalone");
const PRAZO_CURTO_MS = 2000;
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

/** Um POST que declara 1000 bytes e manda 1. Devolve em quanto tempo o servidor fechou a conexão, ou `null` se passaram 15 segundos. */
function pedidoQueNaoChega(porta: number): Promise<number | null> {
  return new Promise((resolver) => {
    const inicio = Date.now();
    const socket = connect(porta, "127.0.0.1", () => socket.write("POST /api/saude HTTP/1.1\r\nHost: localhost\r\nContent-Type: text/plain\r\nContent-Length: 1000\r\n\r\nx"));
    const desiste = setTimeout(() => {
      resolver(null);
      socket.destroy();
    }, 15_000);
    socket.on("error", () => undefined);
    socket.on("data", () => undefined);
    socket.on("close", () => {
      clearTimeout(desiste);
      resolver(Date.now() - inicio);
    });
  });
}

async function principal(): Promise<void> {
  const porta = await portaLivre();
  const servidor = spawn(process.execPath, argumentos, {
    cwd: STANDALONE,
    env: { ...process.env, NODE_ENV: "production", PORT: String(porta), HOSTNAME: "127.0.0.1", PRAZO_DO_PEDIDO_MS: String(PRAZO_CURTO_MS) },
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
      const fechou = await pedidoQueNaoChega(porta);
      if (fechou === null || fechou < PRAZO_CURTO_MS - 100) problema = `um pedido comum que não chega devia ser cortado em ${PRAZO_CURTO_MS} ms; foi: ${fechou === null ? "nada em 15 s" : `${fechou} ms`}.`;
      else console.log(`checar-prazo-do-envio: prazo aplicado no servidor standalone (pedido comum cortado em ${fechou} ms).`);
    }
  } finally {
    servidor.kill();
  }
  if (problema) falhar(`${problema}\n${saida.slice(-1500)}`);
}

void principal();
