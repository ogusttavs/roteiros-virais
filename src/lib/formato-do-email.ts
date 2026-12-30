import { z } from "zod";

const formato = z.email();

/**
 * O e-mail serve para entrar? A régua é a do better-auth, que confere o endereço com `z.email()` ao entrar com senha, ao pedir link, ao redefinir a senha e, da versão 1.7.7 em diante, também
 * ao abrir o convite. Criar conta com um endereço que ele recusa (acento, dois pontos seguidos, `_` no domínio) deixaria a pessoa trancada do lado de fora, sem nenhuma porta.
 */
export function emailServeParaEntrar(email: string): boolean {
  return formato.safeParse(email).success;
}
