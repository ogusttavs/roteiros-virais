import { MAXIMO_DE_CARACTERES_DA_RESPOSTA } from "@/config/briefing";

/** T14: a partir daqui a tela avisa que a resposta está perto do teto do servidor. */
export const AVISAR_A_PARTIR_DE_CARACTERES = 18_000;

export type EstadoDoTamanho = "longe" | "perto" | "passou";

/** Sem `maxLength` no campo (cortaria um texto colado sem avisar): a tela só informa, e o servidor é quem recusa. */
export function estadoDoTamanho(caracteres: number): EstadoDoTamanho {
  if (caracteres > MAXIMO_DE_CARACTERES_DA_RESPOSTA) return "passou";
  return caracteres >= AVISAR_A_PARTIR_DE_CARACTERES ? "perto" : "longe";
}
