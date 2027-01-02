/**
 * O Node corta qualquer pedido que não chegue inteiro em 5 minutos (`server.requestTimeout`), e um vídeo de 300 MB num celular comum leva mais. Aqui o prazo sobe para 30 minutos SÓ para receber vídeo;
 * nas outras rotas, e numa rota de envio que já respondeu sem ler o corpo (sem sessão, recusa), continuam os 5. É carregado antes do servidor (`node --require ./prazo-do-envio.cjs server.js`, no
 * `deploy/Dockerfile`), porque o `server.js` do standalone não deixa configurar o servidor. Envio parado ou lento demais é barrado pelo aplicativo (`src/lib/vigia-do-envio.ts`).
 * Conferido por `npm run checar-prazo-do-envio`, depois do build.
 */
"use strict";

// eslint-disable-next-line @typescript-eslint/no-require-imports -- o preload tem de ser CommonJS
const http = require("node:http");

/** Só os testes mudam os prazos. */
function prazo(nome, padrao) {
  const valor = Number(process.env[nome]);
  return Number.isInteger(valor) && valor > 0 ? valor : padrao;
}
const PRAZO_DO_ENVIO_MS = prazo("PRAZO_DO_ENVIO_MS", 30 * 60 * 1000);
const PRAZO_DO_PEDIDO_MS = prazo("PRAZO_DO_PEDIDO_MS", 5 * 60 * 1000);
/** Depois de responder, o mínimo que se espera antes de cortar, para a resposta chegar ao navegador. */
const FOLGA_DEPOIS_DA_RESPOSTA_MS = prazo("PRAZO_DA_FOLGA_MS", Math.min(30 * 1000, PRAZO_DO_PEDIDO_MS));

/** As rotas que recebem o arquivo do vídeo como corpo do pedido. Em publicar e edicao o id é um número; na aba é o id público (UUID), e só ele: um trecho com `%2F` passaria pelo middleware, que segura o corpo inteiro na memória, com os 30 minutos. */
const ROTA_DE_ENVIO = /^\/api\/(?:(?:publicar|edicao)\/\d+|edicao-aba\/[0-9a-fA-F-]{36})\/video(?:\?|$)/;

/** O mesmo que o Node faz no prazo dele: 408 se nada foi respondido, e a conexão cai. */
function cortarSeNaoChegar(req, res, ms) {
  const { socket } = req;
  if (req.complete || socket.destroyed) return;
  const corte = setTimeout(() => {
    desarmar();
    if (req.complete) return;
    if (res.headersSent) socket.destroy();
    else socket.end("HTTP/1.1 408 Request Timeout\r\nConnection: close\r\n\r\n", () => socket.destroy());
  }, ms);
  corte.unref();
  // Quem abandona o pedido no meio nunca chega ao `end`: sem ouvir a conexão cair, o relógio seguraria o pedido inteiro na memória até vencer, e uma rajada sem login derrubaria o servidor.
  const desarmar = () => {
    clearTimeout(corte);
    req.off("end", desarmar);
    socket.off("close", desarmar);
  };
  req.once("end", desarmar);
  socket.once("close", desarmar);
}

function aoPedido(req, res) {
  const temCorpo = req.headers["transfer-encoding"] !== undefined || Number(req.headers["content-length"] ?? 0) > 0;
  if (!temCorpo) return;
  if (req.method !== "PUT" || !ROTA_DE_ENVIO.test(req.url ?? "")) {
    cortarSeNaoChegar(req, res, PRAZO_DO_PEDIDO_MS);
    return;
  }
  const inicio = Date.now();
  res.once("finish", () => cortarSeNaoChegar(req, res, Math.max(FOLGA_DEPOIS_DA_RESPOSTA_MS, PRAZO_DO_PEDIDO_MS - (Date.now() - inicio))));
}

const preparados = new WeakSet();
const escutar = http.Server.prototype.listen;
http.Server.prototype.listen = function escutarComPrazo(...args) {
  if (!preparados.has(this)) {
    preparados.add(this);
    this.requestTimeout = PRAZO_DO_ENVIO_MS;
    this.prependListener("request", aoPedido);
    // Só o `requestTimeout` muda: o prazo dos cabeçalhos segue o do Node (60 s), que é o que segura quem abre conexão e não manda o pedido.
    console.log(`prazo do envio: ${this.requestTimeout} ms para receber video, ${PRAZO_DO_PEDIDO_MS} ms nos outros pedidos, ${this.headersTimeout} ms para os cabecalhos`);
  }
  return escutar.apply(this, args);
};
