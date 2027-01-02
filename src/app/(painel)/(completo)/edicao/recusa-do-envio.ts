/**
 * O que a pessoa lê quando o servidor recusa o envio de um vídeo, e para onde ir para resolver. A frase sai sempre dos textos: o que a resposta diz em `erro` pode ser um recado técnico
 * ("nao autenticado", "origem nao permitida"), e não vai para a tela.
 */
import type { CodigoDeRecusa } from "@/servicos/edicao-aba/contrato";
import { textosCadastro } from "@/textos/cadastro";
import { fraseDaEdicao, textosEdicao, type CodigoDaEdicao } from "@/textos/edicao";
import { fraseDeRecusa, textosEdicaoAba } from "@/textos/edicao-aba";

/** `aoTocar`: quando o link sai pela folha em vez de navegar direto. */
export type AvisoDeErro = { frase: string; link?: { href: string; rotulo: string; aoTocar?: () => void } };

const ehCodigoDaEdicao = (codigo: string): codigo is CodigoDaEdicao => Object.prototype.hasOwnProperty.call(textosEdicao.frases, codigo);

const t = textosEdicaoAba.novo;

export const avisoSemSessao = (): AvisoDeErro => ({ frase: t.recusa.semSessao, link: { href: "/entrar", rotulo: t.recusa.entrar } });

/** A recusa do envio do arquivo (`PUT`): o número da resposta e, quando há, o código. */
export function avisoDaRecusaDoEnvio({ status, codigo, erro }: { status: number; codigo: string | null; erro: string | null }): AvisoDeErro {
  if (status === 401) return avisoSemSessao();
  if (status === 402) {
    const frase = erro === textosCadastro.limiteDoTesteCurto ? erro : t.recusa.semAssinatura;
    return { frase, link: { href: "/assinar", rotulo: t.recusa.assinar } };
  }
  if (status === 403) return { frase: erro === textosCadastro.confirmeSeuEmailCurto ? erro : t.recusa.semPermissao };
  if (codigo === "videos-demais") return { frase: fraseDeRecusa("videos-demais") };
  if (codigo && ehCodigoDaEdicao(codigo)) return { frase: fraseDaEdicao(codigo) };
  if (status === 413) return { frase: fraseDaEdicao("arquivo-grande") };
  if (status === 404) return { frase: fraseDaEdicao("nao-achou") };
  return { frase: t.envio.falhou };
}

/** A recusa de `criar` e de `cancelar`: a frase que o servidor mandou já é a da pessoa. */
export function avisoDaRecusaDoPedido({ erro, codigo }: { erro: string; codigo?: CodigoDeRecusa }): AvisoDeErro {
  // Sem sessão o servidor responde como se o vídeo não existisse: quem manda um vídeo novo precisa ouvir outra coisa.
  if (codigo === "video-nao-achado") return avisoSemSessao();
  if (codigo === "sem-roteiro") return { frase: erro, link: { href: "/criar", rotulo: t.roteiro.fazer } };
  return { frase: erro };
}
