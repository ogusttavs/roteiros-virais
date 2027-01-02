/**
 * Funções puras sobre perfil nas redes (handle, URL de perfil), sem banco
 * nem nenhuma outra dependência de servidor: moram aqui, não em
 * `servicos/curva.ts` ou `servicos/nichos.ts` (onde viviam antes), para dar
 * para importar também de componente de cliente (V12c, item 3b, a E37b,
 * `CampoPerfilRede.tsx`). Os dois serviços reexportam daqui, para nenhum
 * import existente quebrar.
 */
import type { Plataforma } from "@/db/schema";

/**
 * A coleta grava `contas.handle` sem "@" no TikTok e no Instagram, e com
 * "@" no YouTube (`analisarUrlPerfil`, abaixo); o cliente digita o perfil
 * dele no briefing do jeito que quiser. Sem normalizar os dois lados da
 * mesma forma, a comparação nunca batia (rodada de acabamento de 06/09,
 * item 4).
 */
export function normalizarHandle(handle: string, plataforma: Plataforma): string {
  const limpo = handle.replace(/\s+/g, "").replace(/^@+/, "");
  return plataforma === "youtube" ? `@${limpo}` : limpo;
}

/**
 * Só a forma da URL (sem consultar a plataforma na hora de salvar, decisão
 * 2 do `PROXIMO.md`). O handle devolvido bate com o formato que a coleta de
 * verdade grava em `contas.handle` para cada plataforma (upsertConta,
 * normalizadores/*), para uma conta semente e a mesma conta descoberta pela
 * coleta nunca virarem duas linhas: YouTube guarda com "@" (ou o id do
 * canal em /channel/), TikTok e Instagram guardam sem "@".
 */
export function analisarUrlPerfil(bruta: string): { plataforma: Plataforma; handle: string } | null {
  let url: URL;
  try {
    url = new URL(bruta.trim());
  } catch {
    return null;
  }

  const host = url.hostname.toLowerCase().replace(/^(www\.|m\.)/, "");
  const segmentos = url.pathname.split("/").filter(Boolean);

  if (host === "youtube.com") {
    if (segmentos.length === 1 && segmentos[0].startsWith("@")) {
      return { plataforma: "youtube", handle: segmentos[0] };
    }
    if (segmentos[0] === "channel" && segmentos[1]) {
      return { plataforma: "youtube", handle: segmentos[1] };
    }
    return null;
  }
  if (host === "tiktok.com") {
    if (segmentos.length === 1 && segmentos[0].startsWith("@")) {
      return { plataforma: "tiktok", handle: segmentos[0].slice(1) };
    }
    return null;
  }
  if (host === "instagram.com") {
    if (segmentos.length === 1) {
      return { plataforma: "instagram", handle: segmentos[0] };
    }
    return null;
  }
  return null;
}

/**
 * V12c, item 3b, a E37b: limpa o que a pessoa colou no campo de um perfil
 * (começo do endereço fixo, ela digita só o nome): endereço inteiro, com
 * arroba ou sem, espaço e barra no fim. Nunca pede link; se vier um link de
 * outra plataforma (colou o do Instagram no campo do TikTok, por exemplo),
 * trata como texto solto, não como link.
 */
export function limparCampoPerfil(valor: string, plataforma: Plataforma): string {
  const aparado = valor.trim();
  if (!aparado) return "";
  // Nenhum perfil de verdade chega perto disto; o limite (e o laço linear de `semBarrasNoFim`, no lugar de `/\/+$/`, que é
  // quadrático numa linha de barras) existe porque o campo chega do servidor sem teto, por uma ação que a tela não mandou.
  if (aparado.length > TAMANHO_MAXIMO_DO_CAMPO_DE_PERFIL) return "";
  const comoUrl = analisarUrlPerfil(aparado);
  if (comoUrl && comoUrl.plataforma === plataforma) {
    return normalizarHandle(comoUrl.handle, plataforma);
  }
  return normalizarHandle(semBarrasNoFim(aparado), plataforma);
}

/** Um endereço das redes, com ou sem "https://" (há quem cole "instagram.com/loja" no campo). */
const ENDERECO_DE_REDE = /^(?:https?:\/\/)?(?:www\.|m\.)?(instagram|youtube|tiktok)\.com\//i;

/** O nome da conta dentro do caminho de um endereço; vazio quando o endereço não diz de quem é. */
function nomeNoCaminho(partes: string[], plataforma: Plataforma): string {
  const [primeiro = "", segundo = ""] = partes;
  const prefixo = primeiro.toLowerCase();
  if (plataforma === "youtube" && ["channel", "c", "user"].includes(prefixo)) return segundo;
  if (plataforma === "instagram") {
    // Stories e o link de compartilhar trazem o nome depois; publicação e destaque não dizem de quem são.
    if (prefixo === "stories" || prefixo === "_u") return segundo.toLowerCase() === "highlights" ? "" : segundo;
    if (["p", "reel", "reels", "tv", "explore"].includes(prefixo)) return "";
  }
  return primeiro;
}

/**
 * A mesma conta escrita de jeitos diferentes ("@Loja", "loja", "instagram.com/loja/reels") vira a mesma chave. Serve só para COMPARAR: nunca
 * grave nem mande à rede o que sai daqui. Um endereço de outra rede não é lido como perfil desta.
 *
 * Limite: "youtube.com/channel/UC…" vira o id do canal, e do id não se tira o "@" dele (nem o contrário). Onde a rede já devolveu os dois (a
 * promoção para a base do setor), quem chama compara pelos dois.
 */
export function chaveDoPerfil(valor: string, plataforma: Plataforma): string {
  // A tela grava com "@" na frente do que foi colado, mesmo quando é um endereço ("@youtube.com/c/Nome"): o "@" sai antes de ler.
  let texto = valor.trim().slice(0, TAMANHO_MAXIMO_DO_CAMPO_DE_PERFIL).replace(/^@+/, "");
  const endereco = ENDERECO_DE_REDE.exec(texto);
  if (endereco && endereco[1].toLowerCase() === plataforma) {
    texto = nomeNoCaminho(texto.slice(endereco[0].length).split(/[?#]/)[0].split("/").filter(Boolean), plataforma);
  }
  return semBarrasNoFim(texto.replace(/\s+/g, "")).replace(/^@+/, "").toLowerCase();
}

/** O que cabe no campo de um perfil (um endereço inteiro cola nele): acima disto o servidor recusa e a limpeza devolve vazio. */
export const TAMANHO_MAXIMO_DO_CAMPO_DE_PERFIL = 300;

/** Tira as barras do fim, num laço (a regex `/\/+$/` testa cada posição de uma linha de barras e é quadrática). */
export function semBarrasNoFim(texto: string): string {
  let fim = texto.length;
  while (fim > 0 && texto[fim - 1] === "/") fim -= 1;
  return texto.slice(0, fim);
}

/**
 * Para o aviso "Confira o nome do perfil" (sem travar o passo, o bloco é
 * opcional): caractere que a plataforma não aceita. Regra simples e
 * generosa (letras, números, ponto, underscore e hífen), o mesmo conjunto
 * que as três redes aceitam em handle.
 */
export function perfilPareceValido(handleLimpo: string): boolean {
  if (!handleLimpo) return true;
  const semArroba = handleLimpo.replace(/^@/, "");
  return /^[a-zA-Z0-9._-]+$/.test(semArroba);
}

/**
 * Mostra o handle com um "@" só (E38 PR 2, achado do levantamento do PR 1): o YouTube é guardado
 * com "@" (`normalizarHandle`), o Instagram e o TikTok sem; escrever `@${handle}` na tela e no
 * prompt do roteiro dava "@@canal" no YouTube.
 */
export function comArroba(handle: string): string {
  return handle.startsWith("@") ? handle : `@${handle}`;
}
