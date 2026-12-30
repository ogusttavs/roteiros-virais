/**
 * Sem o cookie de sessão, o middleware manda a ação do servidor para /entrar e o Next só devolve "resposta inesperada", igual a qualquer outro erro. Para dizer a coisa certa, a tela pergunta ao login se
 * a sessão ainda existe. Na dúvida (não deu para perguntar), responde que não acabou: fica a frase de sempre.
 */
import { authClient } from "@/lib/auth-client";

export async function sessaoAcabou(): Promise<boolean> {
  try {
    const { data, error } = await authClient.getSession();
    return !error && !data;
  } catch {
    return false;
  }
}
