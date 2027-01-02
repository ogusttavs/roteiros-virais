/**
 * Derruba o schema "public" (e o "drizzle", que guarda o historico de
 * migracoes, senao o migrate acha que ja aplicou tudo) e reaplica as
 * migracoes do zero. Sem process.exit, para reusar no db:reset e no teste de
 * integracao do seed.
 *
 * Guarda (PROXIMO.md, etapa 3): nunca roda em producao nem contra um banco
 * que nao seja claramente local, porque derruba dados de verdade. E so apaga
 * banco de teste; o de desenvolvimento pede confirmacao (ver `motivoDaRecusa`).
 */
import { sql } from "drizzle-orm";
import { migrate } from "drizzle-orm/node-postgres/migrator";
import { parse } from "pg-connection-string";

import type { Db } from "../src/db";

const HOSTS_LOCAIS = new Set(["localhost", "127.0.0.1", "postgres"]);

/** Nome de banco de teste: termina em _teste, _revisao ou _ci, ou tem mais um pedaco depois disso (roteiros_teste_aba). */
const BANCO_DE_TESTE = /_(teste|revisao|ci)(_[a-z0-9]+)*$/i;
/** O banco de desenvolvimento (`.env.example`): tem o que a pessoa montou a mao, entao pede confirmacao. */
const BANCO_DE_DESENVOLVIMENTO = "roteiros_dev";
/** O banco padrao do servidor, que a CI usa (ci.yml). So vale com a variavel CI ligada. */
const BANCO_DA_CI = "postgres";
/** Confirmacao explicita: o valor tem de repetir o nome do banco que vai ser apagado. */
export const VARIAVEL_DE_CONFIRMACAO = "DB_RESET_CONFIRMA";
/** Um nome de banco daqui. Um endereço torto ainda passa no `new URL` e põe um pedaço da senha no lugar do nome: o que foge disto é recusado sem ser mostrado. */
const NOME_DE_BANCO = /^[\w-]+$/;

export class ResetProibidoError extends Error {}

type Ambiente = { NODE_ENV?: string; DATABASE_URL?: string; CI?: string; DB_RESET_CONFIRMA?: string };

function rodandoNaCi(valor: string | undefined): boolean {
  return Boolean(valor) && !["0", "false"].includes(valor!.toLowerCase());
}

/**
 * Nulo quando o banco pode ser apagado; senao, a frase que explica. So recebe o nome: quem chama nunca passa o endereco, que leva a senha.
 */
export function motivoDaRecusa(nomeBanco: string, env: Ambiente): string | null {
  if (!nomeBanco) return "db:reset recusa: a DATABASE_URL nao diz o nome do banco.";
  if (!NOME_DE_BANCO.test(nomeBanco)) {
    return "db:reset recusa: o nome do banco na DATABASE_URL tem caracteres estranhos (endereco torto?) e nao e mostrado, porque pode levar um pedaco da senha.";
  }
  if (BANCO_DE_TESTE.test(nomeBanco)) return null;
  if (nomeBanco === BANCO_DA_CI && rodandoNaCi(env.CI)) return null;
  if (nomeBanco === BANCO_DE_DESENVOLVIMENTO) {
    if (env.DB_RESET_CONFIRMA === nomeBanco) return null;
    return (
      `db:reset apaga o banco "${nomeBanco}" inteiro. Para confirmar, rode com a variavel ${VARIAVEL_DE_CONFIRMACAO}=${nomeBanco} ` +
      `(bash: ${VARIAVEL_DE_CONFIRMACAO}=${nomeBanco} npm run db:reset; PowerShell: $env:${VARIAVEL_DE_CONFIRMACAO}="${nomeBanco}"; npm run db:reset).`
    );
  }
  return (
    `db:reset recusa o banco "${nomeBanco}": so apaga banco de teste (nome terminado em _teste, _revisao ou _ci) ` +
    `ou, com ${VARIAVEL_DE_CONFIRMACAO}=${BANCO_DE_DESENVOLVIMENTO}, o de desenvolvimento.`
  );
}

export function verificarAmbienteSeguro(env: Ambiente = process.env): void {
  if (env.NODE_ENV === "production") {
    throw new ResetProibidoError("NODE_ENV e production; db:reset nunca roda em producao.");
  }

  if (!env.DATABASE_URL) {
    throw new ResetProibidoError("DATABASE_URL nao definida, nada para resetar.");
  }

  let host: string;
  let nomeBanco: string;
  try {
    // A mesma leitura que o `pg` faz: o `?host=` vale mais que o host do endereco, e com dois vale o ultimo.
    const lido = parse(env.DATABASE_URL);
    host = lido.host ?? "";
    nomeBanco = lido.database ?? "";
  } catch {
    // Sem o endereco nem o erro original: os dois levam a senha.
    throw new ResetProibidoError("DATABASE_URL invalida (o endereco nao e mostrado porque leva a senha).");
  }

  if (!HOSTS_LOCAIS.has(host)) {
    // Sem o host na frase: com "@" ou "/" sem codificar, um pedaco da senha cai no lugar dele.
    throw new ResetProibidoError(
      "db:reset so roda contra um banco local (localhost, 127.0.0.1 ou postgres); a DATABASE_URL aponta para outro lugar (se a senha tem @ ou /, codifique).",
    );
  }

  const motivo = motivoDaRecusa(nomeBanco, env);
  if (motivo) throw new ResetProibidoError(motivo);
}

export async function resetarSchema(db: Db): Promise<void> {
  verificarAmbienteSeguro();

  // O endereco pode nao contar tudo: quem diz em que banco a conexao caiu e o proprio servidor.
  const { rows } = await db.execute<{ nome: string }>(sql`select current_database() as nome`);
  const motivo = motivoDaRecusa(String(rows[0]?.nome ?? ""), process.env);
  if (motivo) throw new ResetProibidoError(motivo);

  await db.execute(sql`
    drop schema if exists public cascade;
    create schema public;
    drop schema if exists drizzle cascade;
  `);
  await migrate(db, { migrationsFolder: process.env.MIGRATIONS_DIR || "./drizzle" });
}
