/**
 * Middleware de sessao (etapa 6, parte 2, achado rodando contra o servidor
 * de verdade): `/api/jobs/[nome]` tem autenticacao propria (`x-jobs-key`,
 * nunca cookie de sessao) e precisa passar direto pelo middleware, senao
 * toda chamada de fora (cron, admin, disparo manual) volta redirecionada
 * para `/entrar` em vez de chegar na rota. `getSessionCookie` mockado
 * porque o middleware so confere se ela existe, nao se e valida.
 */
import { getSessionCookie } from "better-auth/cookies";
import { unstable_doesMiddlewareMatch } from "next/experimental/testing/server";
import { NextRequest } from "next/server";
import { describe, expect, it, vi } from "vitest";

import { config, middleware } from "./middleware";

/** `vi.mock` e hoisted pelo Vitest para o topo do arquivo, antes de todos os imports acima. */
vi.mock("better-auth/cookies", () => ({ getSessionCookie: vi.fn() }));

function requisicao(caminho: string): NextRequest {
  return new NextRequest(new URL(caminho, "http://localhost:3000"));
}

function foiRedirecionada(resposta: ReturnType<typeof middleware>): boolean {
  return resposta.headers.get("location") !== null;
}

describe("middleware", () => {
  it("/entrar passa sem cookie de sessao (rota publica)", () => {
    vi.mocked(getSessionCookie).mockReturnValue(null);
    expect(foiRedirecionada(middleware(requisicao("/entrar")))).toBe(false);
  });

  it("/ (a pagina de vendas e de captura, E57a) passa sem cookie de sessao", () => {
    vi.mocked(getSessionCookie).mockReturnValue(null);
    expect(foiRedirecionada(middleware(requisicao("/")))).toBe(false);
  });

  it("so a raiz exata e publica: o resto do aplicativo continua pedindo sessao", () => {
    vi.mocked(getSessionCookie).mockReturnValue(null);
    for (const caminho of ["/hoje", "/criar", "/admin", "/admin/interessados", "/roteiros/1", "/qualquer-coisa"]) {
      const resposta = middleware(requisicao(caminho));
      expect(resposta.status, caminho).toBe(307);
      expect(new URL(resposta.headers.get("location")!).pathname).toBe("/entrar");
    }
  });

  it("/api/saude exata e publica, /api/saude/viagem (dado de operacao) pede sessao (T100, M2)", () => {
    vi.mocked(getSessionCookie).mockReturnValue(null);
    expect(foiRedirecionada(middleware(requisicao("/api/saude")))).toBe(false);
    for (const caminho of ["/api/saude/viagem", "/api/saude/qualquer", "/api/saudeX"]) {
      const resposta = middleware(requisicao(caminho));
      expect(resposta.status, caminho).toBe(307);
      expect(new URL(resposta.headers.get("location")!).pathname).toBe("/entrar");
    }
    vi.mocked(getSessionCookie).mockReturnValue("cookie");
    expect(foiRedirecionada(middleware(requisicao("/api/saude/viagem")))).toBe(false);
  });

  it("/dados passa sem cookie de sessao (rota publica, exclusao de dados da Meta, E6 parte 3, item 8)", () => {
    vi.mocked(getSessionCookie).mockReturnValue(null);
    expect(foiRedirecionada(middleware(requisicao("/dados")))).toBe(false);
  });

  it("/redefinir-senha passa sem cookie de sessao (o link do e-mail de esqueci a senha, E58)", () => {
    vi.mocked(getSessionCookie).mockReturnValue(null);
    expect(foiRedirecionada(middleware(requisicao("/redefinir-senha?token=abc")))).toBe(false);
  });

  it("/trocar-senha exige sessao (E58: so quem entrou escolhe a senha do primeiro acesso)", () => {
    vi.mocked(getSessionCookie).mockReturnValue(null);
    expect(foiRedirecionada(middleware(requisicao("/trocar-senha")))).toBe(true);
  });

  it("/api/jobs/[nome] passa sem cookie de sessao (autenticacao propria por x-jobs-key)", () => {
    vi.mocked(getSessionCookie).mockReturnValue(null);
    expect(foiRedirecionada(middleware(requisicao("/api/jobs/coleta-noticias")))).toBe(false);
  });

  it("/api/webhooks/stripe passa sem cookie de sessao (autenticacao propria: a assinatura do corpo)", () => {
    vi.mocked(getSessionCookie).mockReturnValue(null);
    expect(foiRedirecionada(middleware(requisicao("/api/webhooks/stripe")))).toBe(false);
  });

  it("E19: so o aviso de exclusao da Meta passa sem cookie; o comeco e a volta da ligacao do Instagram continuam atras da sessao; a pagina de status e publica", () => {
    vi.mocked(getSessionCookie).mockReturnValue(null);
    expect(foiRedirecionada(middleware(requisicao("/api/meta/exclusao")))).toBe(false);
    expect(foiRedirecionada(middleware(requisicao("/api/meta/conectar")))).toBe(true);
    expect(foiRedirecionada(middleware(requisicao("/api/meta/retorno")))).toBe(true);
    expect(foiRedirecionada(middleware(requisicao("/api/meta/outra")))).toBe(true);
    expect(foiRedirecionada(middleware(requisicao("/dados/exclusao")))).toBe(false);
  });

  it("E19b: so o arquivo de video que a Meta baixa passa sem cookie; o envio do video pela pessoa e o prefixo parecido continuam atras da sessao", () => {
    vi.mocked(getSessionCookie).mockReturnValue(null);
    expect(foiRedirecionada(middleware(requisicao("/api/publicar-arquivo/12.1792792153212.assinatura/video.mp4")))).toBe(false);
    expect(foiRedirecionada(middleware(requisicao("/api/publicar/12/video")))).toBe(true);
    expect(foiRedirecionada(middleware(requisicao("/api/publicar")))).toBe(true);
    expect(foiRedirecionada(middleware(requisicao("/api/publicar-outra-coisa")))).toBe(true);
  });

  it("outra rota de webhooks, ou o prefixo parecido, continua protegida", () => {
    vi.mocked(getSessionCookie).mockReturnValue(null);
    expect(foiRedirecionada(middleware(requisicao("/api/webhooks/outro")))).toBe(true);
    expect(foiRedirecionada(middleware(requisicao("/api/webhook")))).toBe(true);
  });

  it("uma rota protegida sem cookie de sessao redireciona para /entrar", () => {
    vi.mocked(getSessionCookie).mockReturnValue(null);
    const resposta = middleware(requisicao("/admin/nichos"));
    expect(resposta.status).toBe(307);
    expect(new URL(resposta.headers.get("location")!).pathname).toBe("/entrar");
  });

  it("uma rota protegida com cookie de sessao passa direto", () => {
    vi.mocked(getSessionCookie).mockReturnValue("algum-token-de-sessao");
    expect(foiRedirecionada(middleware(requisicao("/admin/nichos")))).toBe(false);
  });

  describe("/roteiros/[id]/imprimir (roteiro em PDF, achado do primeiro uso no iPad, item 5)", () => {
    it("passa sem cookie de sessao (autenticacao propria pelo token de impressao)", () => {
      vi.mocked(getSessionCookie).mockReturnValue(null);
      expect(foiRedirecionada(middleware(requisicao("/roteiros/42/imprimir")))).toBe(false);
    });

    it("/roteiros/[id] (a tela de verdade) continua exigindo cookie de sessao", () => {
      vi.mocked(getSessionCookie).mockReturnValue(null);
      const resposta = middleware(requisicao("/roteiros/42"));
      expect(resposta.status).toBe(307);
      expect(new URL(resposta.headers.get("location")!).pathname).toBe("/entrar");
    });

    it("/roteiros/[id]/gravar continua exigindo cookie de sessao", () => {
      vi.mocked(getSessionCookie).mockReturnValue(null);
      const resposta = middleware(requisicao("/roteiros/42/gravar"));
      expect(resposta.status).toBe(307);
      expect(new URL(resposta.headers.get("location")!).pathname).toBe("/entrar");
    });
  });

  /**
   * O `matcher` decide quais pedidos chegam ate a funcao `middleware` (o
   * Next.js confere isto antes de rodar o codigo acima); testar a funcao nao
   * basta. Achado de seguranca, 20/09/2026: a exclusao antiga por formato
   * (`.*\.\w+$`) tratava `/admin/clientes/1.0` como se fosse um arquivo com
   * extensao ".0", e esse pedido nunca chegava ao middleware.
   */
  describe("matcher (lista explicita de arquivo estatico, nao exclusao por formato)", () => {
    const regexDoMatcher = new RegExp(`^${config.matcher[0]}$`);

    function passaPeloMiddleware(pathname: string): boolean {
      return regexDoMatcher.test(pathname);
    }

    it("um id de cliente com falsa extensao (1.0) continua passando pelo middleware", () => {
      expect(passaPeloMiddleware("/admin/clientes/1.0")).toBe(true);
      expect(passaPeloMiddleware("/admin/geracoes/1.0")).toBe(true);
    });

    it("uma tela comum continua passando pelo middleware", () => {
      expect(passaPeloMiddleware("/hoje")).toBe(true);
      expect(passaPeloMiddleware("/roteiros/42")).toBe(true);
    });

    it("os arquivos estaticos da lista explicita ficam de fora do middleware", () => {
      expect(passaPeloMiddleware("/favicon.ico")).toBe(false);
      expect(passaPeloMiddleware("/favicon.svg")).toBe(false);
      expect(passaPeloMiddleware("/favicon-16.png")).toBe(false);
      expect(passaPeloMiddleware("/favicon-32.png")).toBe(false);
      expect(passaPeloMiddleware("/favicon-48.png")).toBe(false);
      expect(passaPeloMiddleware("/apple-touch-icon.png")).toBe(false);
      expect(passaPeloMiddleware("/icone-192.png")).toBe(false);
      expect(passaPeloMiddleware("/icone-512.png")).toBe(false);
      expect(passaPeloMiddleware("/icone-maskable-512.png")).toBe(false);
      expect(passaPeloMiddleware("/manifest.webmanifest")).toBe(false);
      expect(passaPeloMiddleware("/marca/klaki-logotipo.svg")).toBe(false);
    });

    /**
     * V7, itens 6 e 8: o service worker e a pagina "Sem conexao" sao estaticos
     * de `public/` sem dado de ninguem; o navegador busca o `sw.js` sem
     * cookie em algumas atualizacoes, e a pagina offline tem de abrir para
     * quem ja perdeu a sessao. Entram na lista pelo nome, nunca por formato.
     */
    it("o service worker e a pagina offline ficam de fora do middleware", () => {
      expect(passaPeloMiddleware("/sw.js")).toBe(false);
      expect(passaPeloMiddleware("/offline.html")).toBe(false);
    });

    it("um caminho parecido (formato .js ou .html qualquer) continua passando pelo middleware", () => {
      expect(passaPeloMiddleware("/admin/outro.js")).toBe(true);
      expect(passaPeloMiddleware("/admin/pagina.html")).toBe(true);
      expect(passaPeloMiddleware("/roteiros/42.html")).toBe(true);
    });

    it("_next/static, _next/image e api/auth continuam de fora", () => {
      expect(passaPeloMiddleware("/_next/static/chunk.js")).toBe(false);
      expect(passaPeloMiddleware("/_next/image/foo")).toBe(false);
      expect(passaPeloMiddleware("/api/auth/session")).toBe(false);
    });

    /**
     * E56 PR 1: o corpo do pedido de `/api/publicar/<id>/video` e o video. Com o middleware no caminho, o Next.js clonaria o corpo e entregaria a rota so os primeiros 10 MB (o teto
     * `middlewareClientMaxBodySize`), o que cortaria um Reels de 300 MB no meio sem erro nenhum. A rota confere a sessao sozinha.
     */
    it("o envio de video da publicacao fica de fora, para o corpo chegar inteiro; o resto de /api/publicar e as outras rotas de API continuam passando", () => {
      expect(passaPeloMiddleware("/api/publicar/7/video")).toBe(false);
      expect(passaPeloMiddleware("/api/publicar/123456/video")).toBe(false);
      expect(passaPeloMiddleware("/api/publicarmesmo")).toBe(true);
      expect(passaPeloMiddleware("/api/transcrever")).toBe(true);
      expect(passaPeloMiddleware("/api/meta/conectar")).toBe(true);
    });
  });
});

/**
 * O envio de video: quando o middleware roda, o Next.js clona o corpo do pedido e, passando de 10 MB, a rota recebe so o comeco. Fora do matcher so o caminho EXATO do envio. Aqui vale a mesma
 * compilacao do matcher que o Next usa (o teste de cima, com `new RegExp`, nao enxerga o que o Next acrescenta ao padrao).
 */
describe("matcher: o envio do video fica de fora, e so ele", () => {
  const passa = (caminho: string) => unstable_doesMiddlewareMatch({ config, url: caminho });

  it("o envio da edicao (PUT /api/edicao/<id>/video) fica de fora", () => {
    expect(passa("/api/edicao/12/video")).toBe(false);
  });

  it("o envio da aba (/api/edicao-aba/<id>/video) fica de fora, e os vizinhos dele nao", () => {
    expect(passa("/api/edicao-aba/0b7e5c1a-9d2f-4b7e-8a31-5f6c7d8e9f10/video")).toBe(false);
    for (const caminho of [
      "/api/edicao-aba/abc/videoX",
      "/api/edicao-aba/abc/video/outra",
      "/api/edicao-aba//video",
      "/api/edicao-aba/video",
      "/api/edicao-aba/abc/previa",
      "/api/edicao-aba/abc/legenda",
      "/api/edicao-aba/abc",
      "/edicao-aba/abc/video",
    ]) {
      expect(passa(caminho), caminho).toBe(true);
    }
  });

  it("os caminhos vizinhos continuam passando pelo middleware", () => {
    for (const caminho of [
      "/api/edicao/12/videoX",
      "/api/edicao/12/video/outra",
      "/api/edicao/12/video/",
      "/api/edicao/12/video.json",
      "/api/edicao//video",
      "/api/edicao/video",
      "/api/edicao/1/2/video",
      "/api/edicao/12/previa",
      "/api/edicao/12/pronto",
      "/api/edicao/12/legenda",
      "/api/edicao/12",
      "/api/edicao",
      "/api/edicao-outra/12/video",
      "/x/api/edicao/12/video",
    ]) {
      expect(passa(caminho), caminho).toBe(true);
    }
  });
});
