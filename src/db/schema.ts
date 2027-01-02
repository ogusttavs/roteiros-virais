/**
 * Schema do banco. Postgres 16, local (compose.dev.yml) e em producao, o mesmo
 * banco nos dois lugares. Nomes em portugues para bater com os documentos do
 * projeto; as quatro tabelas do better-auth (user, session, account,
 * verification) ficam em ingles, que e o nome usual delas (CLAUDE.md,
 * convencao de nomes).
 *
 * Regra de ouro (escopo 5.8): o banco e a fonte da verdade. O roteiro sai sempre
 * do que esta guardado aqui, nunca de busca ao vivo.
 */
import { sql } from "drizzle-orm";
import {
  boolean,
  check,
  customType,
  date,
  foreignKey,
  index,
  integer,
  jsonb,
  numeric,
  pgTable,
  primaryKey,
  text,
  timestamp,
  uniqueIndex,
  uuid,
  type AnyPgColumn,
} from "drizzle-orm/pg-core";

import type { CenaDeEntrada } from "@/animacao/tipos";
import type { EstadoDaAnimacao } from "@/config/animacao-fila";
import type { EstadoDoCarrossel, OrigemDoCarrossel, SlideDoCarrossel } from "@/config/carrossel";
import type { TipoDeArquivoDaEdicao } from "@/edicao/arquivos";
import type { Edl, Legendas, PalavraFalada } from "@/edicao/tipos";
import type { PorQueDoBloco } from "@/lib/por-que-do-bloco";

const id = () => integer("id").primaryKey().generatedAlwaysAsIdentity();
const criadoEm = () => timestamp("criado_em", { withTimezone: true }).notNull().defaultNow();

/** Coluna bytea (Drizzle nao tem um tipo pronto para ela): a capa guardada do video (`capas_video`). */
const bytea = customType<{ data: Buffer }>({
  dataType() {
    return "bytea";
  },
});

/** Coluna tsvector (Drizzle nao tem um tipo pronto para ela). */
const tsvector = customType<{ data: string }>({
  dataType() {
    return "tsvector";
  },
});

// ---------------------------------------------------------------------------
// Autenticacao (better-auth, adaptador Drizzle). Schema gerado a partir de
// betterAuth({ emailAndPassword: { enabled: true },
// plugins: [magicLink(...), admin()] }) via better-auth/db getSchema, na
// versao instalada (1.7.2). src/db/schema.auth.test.ts trava esse schema
// contra a versao instalada, porque o @better-auth/cli (o jeito documentado
// de gerar isso) esta desencontrado da versao do pacote principal (TODO.md,
// decisoes pendentes).
// ---------------------------------------------------------------------------

export const user = pgTable("user", {
  id: text("id").primaryKey(),
  name: text("name").notNull(),
  email: text("email").notNull().unique(),
  emailVerified: boolean("emailVerified").notNull().default(false),
  image: text("image"),
  createdAt: timestamp("createdAt", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updatedAt", { withTimezone: true }).notNull().defaultNow(),
  /** "admin" ou "cliente" (plugin admin do better-auth). */
  role: text("role"),
  banned: boolean("banned").default(false),
  banReason: text("banReason"),
  banExpires: timestamp("banExpires", { withTimezone: true }),
});

export const session = pgTable("session", {
  id: text("id").primaryKey(),
  expiresAt: timestamp("expiresAt", { withTimezone: true }).notNull(),
  token: text("token").notNull().unique(),
  createdAt: timestamp("createdAt", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updatedAt", { withTimezone: true }).notNull().defaultNow(),
  ipAddress: text("ipAddress"),
  userAgent: text("userAgent"),
  userId: text("userId")
    .notNull()
    .references(() => user.id, { onDelete: "cascade" }),
  /** Preenchido quando um admin esta vendo o painel como este cliente. */
  impersonatedBy: text("impersonatedBy"),
});

/** O valor que o better-auth 1.7.2 gravava em `account.issuer` para a conta de senha, o mesmo que `criarUsuarioComSenhaGerada` e o cadastro gravam. */
export const EMISSOR_DA_CONTA_LEGADO = "local:credential";

export const account = pgTable("account", {
  id: text("id").primaryKey(),
  /**
   * Sobra do better-auth 1.7.0 a 1.7.2, que criou esta coluna obrigatória; da 1.7.3 em diante o pacote voltou ao schema da 1.6 e nunca mais a escreve (guia de
   * atualização da 1.7, "Account identity keeps the provider key"). Obrigatória e sem padrão, ela quebrava toda escrita de conta feita pelo pacote e a conferência
   * do schema que ele roda ao iniciar recusava entrar no aplicativo. O `$defaultFn` só existe no Drizzle (não muda o banco, não gera migração): preenche a coluna
   * quando quem grava não manda o valor, e conta como padrão para a conferência. A limpeza de vez (tornar a coluna opcional ou apagá-la) é uma migração que altera
   * coluna e espera o sim do Gustavo; até lá, `schema.auth.test.ts` aceita esta coluna a mais e confere que ela tem o padrão.
   */
  issuer: text("issuer")
    .notNull()
    .$defaultFn(() => EMISSOR_DA_CONTA_LEGADO),
  accountId: text("accountId").notNull(),
  providerId: text("providerId").notNull(),
  userId: text("userId")
    .notNull()
    .references(() => user.id, { onDelete: "cascade" }),
  accessToken: text("accessToken"),
  refreshToken: text("refreshToken"),
  idToken: text("idToken"),
  accessTokenExpiresAt: timestamp("accessTokenExpiresAt", { withTimezone: true }),
  refreshTokenExpiresAt: timestamp("refreshTokenExpiresAt", { withTimezone: true }),
  scope: text("scope"),
  /** So a conta do provedor "credential" tem senha. */
  password: text("password"),
  createdAt: timestamp("createdAt", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updatedAt", { withTimezone: true }).notNull().defaultNow(),
});

export const verification = pgTable("verification", {
  id: text("id").primaryKey(),
  identifier: text("identifier").notNull(),
  value: text("value").notNull(),
  expiresAt: timestamp("expiresAt", { withTimezone: true }).notNull(),
  createdAt: timestamp("createdAt", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updatedAt", { withTimezone: true }).notNull().defaultNow(),
});

/**
 * Quem ainda usa a senha provisoria do convite (E58). Uma linha por pessoa: nasce quando o admin cria o acesso ou gera uma senha nova, some quando a pessoa escolhe a dela
 * (primeiro acesso, Conta ou "esqueci a senha"). Enquanto existe, o painel leva a pessoa para a tela de trocar a senha antes do resto. Tabela a parte, e nao uma coluna em `user`,
 * porque `user` e do better-auth e `schema.auth.test.ts` trava as colunas dela contra o pacote.
 */
export const senhasProvisorias = pgTable("senhas_provisorias", {
  usuarioId: text("usuario_id")
    .primaryKey()
    .references(() => user.id, { onDelete: "cascade" }),
  criadoEm: criadoEm(),
});

// ---------------------------------------------------------------------------
// Pessoas e contas de acesso
// ---------------------------------------------------------------------------

export const nichos = pgTable("nichos", {
  id: id(),
  slug: text("slug").notNull().unique(),
  nome: text("nome").notNull(),
  descricao: text("descricao"),
  /** Termos de busca do nicho (chave de cache da pesquisa). */
  termos: jsonb("termos").$type<string[]>().notNull().default([]),
  ativo: boolean("ativo").notNull().default(true),
  criadoEm: criadoEm(),
  /**
   * M3, a régua por setor: os três ajustes que hoje são globais
   * (`config.regras`) passam a poder ser mudados por setor no admin, sem
   * mexer em `.env` nem em código. Nulo usa o padrão de `config.regras`
   * (`reguaDoSetor`, `servicos/pesquisa.ts`); "voltar ao padrão" só grava
   * nulo de novo.
   */
  pisoViews: integer("piso_views"),
  /** Fração de 0 a 1 (`config.regras.proporcaoBrasil` é 0.7). */
  proporcaoBrasil: numeric("proporcao_brasil", { precision: 4, scale: 3 }),
  /** Vídeo sem fala (transcrição curta) vale como referência via análise visual. Padrão: não. */
  videoSemFalaVale: boolean("video_sem_fala_vale"),
  /**
   * E45, PR 1: o ramo do catálogo (`src/config/ramos.ts`) a que este setor corresponde, pelo `slug` do ramo. Nulo nos setores que
   * o admin criou à mão e ainda não foram encaixados. Único (onde não nulo): um ramo do catálogo tem um setor só, e é isso que
   * deixa duas pessoas que escolhem o mesmo ramo ao mesmo tempo caírem na mesma base de vídeos. O setor de um ramo sem conta nem
   * existe: nasce quando a primeira marca escolhe o ramo (`garantirNichoDoRamo`, `servicos/ramos.ts`), e é aí que a pesquisa começa.
   */
  ramoCatalogo: text("ramo_catalogo"),
  /**
   * E28: "as vozes do público" do setor, o que o público mais pergunta, reclama e pede nos comentários dos vídeos mais vistos da
   * semana (`jobs/comentarios-semana.ts`). Uma só, refeita toda semana; `vozesEm` é de quando. Nulo até a primeira leitura.
   */
  vozes: jsonb("vozes").$type<VozesDoSetor>(),
  vozesEm: timestamp("vozes_em", { withTimezone: true }),
},
(t) => [uniqueIndex("nichos_ramo_catalogo_unico").on(t.ramoCatalogo).where(sql`${t.ramoCatalogo} is not null`)]);

/**
 * Quem grava os videos do cliente (briefing-e-rubricas.md, secao 1). V12c,
 * item 3: "equipe" (so a equipe, o dono nao aparece) e "outra_pessoa" (um
 * apresentador, criador ou cliente) sao valores novos; a pergunta deixou de
 * dizer que e fixo ("pode mudar a cada video. aqui e so o mais comum").
 */
export type QuemGrava = "propria_pessoa" | "pessoa_e_equipe" | "equipe" | "outra_pessoa";
export const VALORES_QUEM_GRAVA = ["propria_pessoa", "pessoa_e_equipe", "equipe", "outra_pessoa"] as const;

/**
 * V12c, item 1: onde estao os clientes do negocio, substitui cidade/bairro na tela. E42a, item 1
 * (achado do Gustavo em 02/10, no Comecar pelo celular: "ta muito limitado ao Brasil"):
 * "outro_pais" (um pais, campo `clientes.pais`) e "mais_de_um_pais" (campo `clientes.paises`,
 * texto livre com quais) entram ao lado de "brasil" e "local".
 */
export type Alcance = "brasil" | "local" | "outro_pais" | "mais_de_um_pais";

/**
 * E76 PR 3 (avaliação externa do cadastro da Skyline, 26/11/2026): a estratégia de idioma da marca que fala com mais de um país. Só vale com
 * `alcance = "mais_de_um_pais"`; nas outras, a coluna fica nula e nada muda no que a IA escreve. `modo` diz como os idiomas se misturam no
 * que o público ouve e lê: "so_portugues" e "so_ingles" (um idioma só, que é o principal), "linha_no_outro" (o principal com uma linha no
 * segundo), "metade" (o conteúdo no principal e o texto de apoio no segundo, sem repetir) e "outro" (o jeito que a pessoa descreveu, em
 * `comoOutro`). As instruções para quem grava continuam em português, a língua do aplicativo. Regras de validação em
 * `lib/estrategia-de-idioma.ts`; o texto que vai ao prompt, em `ia/prompts/idioma.ts`.
 */
export type IdiomaDoConteudo = "portugues" | "ingles" | "espanhol";
export type ModoDeIdioma = "so_portugues" | "so_ingles" | "linha_no_outro" | "metade" | "outro";
export type EstrategiaIdioma = {
  modo: ModoDeIdioma;
  principal: IdiomaDoConteudo;
  /** Obrigatório em "linha_no_outro" e "metade" (e diferente do principal); nulo nos outros modos. */
  segundo: IdiomaDoConteudo | null;
  /** Só em "outro": como a pessoa descreveu a mistura, em poucas palavras. */
  comoOutro: string | null;
};

/** Perfis do cliente nas redes, coletados no briefing (secao 1). */
export type PerfisCliente = {
  instagram: string | null;
  tiktok: string | null;
  youtube: string | null;
};

/**
 * "negocio" vende o proprio produto ou servico; "criador" quer atrair marca.
 * "conhecido" e "negocios" (P1, item 2, marca do tipo pessoa): quer ficar
 * conhecido no que faz, ou levar gente para os proprios negocios (quando ela
 * tem); "vender o meu produto ou servico" nao existe para pessoa, por isso
 * nao reusa "negocio". Sao valores de texto (`$type`, nunca `pgEnum`, ver
 * `clientes.persona` abaixo), entao nao pedem migracao para crescer.
 */
export type Persona = "negocio" | "criador" | "conhecido" | "negocios";

/**
 * "negocio" fala como a marca ("a gente", "nossa loja"); "pessoa" fala em
 * primeira pessoa do singular (V9a, item 4, escopo 5.13, o pedaco da E33 que
 * a viagem precisa: o perfil do Bruno vira uma marca de tipo pessoa). Nao e
 * o mesmo campo que `Persona` (acima): `persona` diz quem se beneficia do
 * video (a propria marca vendendo, ou um criador atraindo marca patrocinadora);
 * `tipo` diz so a voz gramatical do roteiro. Uma marca "criador" pode muito
 * bem ser "negocio" (vende o proprio curso, por exemplo) ou "pessoa" (o
 * criador fala de si). As perguntas de briefing proprias de pessoa
 * (P1, briefing-e-rubricas.md, secao 2b) usam os mesmos ids, blocos e pesos
 * do negocio; so o enunciado, o que a IA procura e o rotulo curto mudam,
 * por `perguntasDoBriefing(tipo)` em `config/briefing.ts`.
 */
export type TipoMarca = "negocio" | "pessoa";

/** Preferencia de tema salva pelo cliente em /conta (etapa D, parte 2). */
export type TemaPreferido = "claro" | "escuro" | "sistema";

/**
 * O nivel de assinatura da marca (V9b-0, decisao do Gustavo em 22/09/2026):
 * `sem_limite` gera quantos roteiros quiser no mesmo dia, todos visiveis no
 * Hoje; `padrao` continua com um roteiro por dia. Interruptor por marca ate
 * os niveis de assinatura serem desenhados (E22).
 */
export type PlanoMarca = "padrao" | "sem_limite";

export const clientes = pgTable("clientes", {
  id: id(),
  /**
   * Usuario do better-auth que criou esta marca (V3, item 1: com varias
   * marcas por usuario, este campo deixa de ser unico e de ser a porta de
   * entrada; quem decide acesso e a tabela `membrosMarca`, abaixo). Nulo
   * (V12b, item 2, migracao 0035): uma marca pode existir sem ninguem, criada
   * so pelo admin; a primeira pessoa a ganhar acesso (`darAcesso`) vira o
   * dono em `membrosMarca`, este campo nunca e escrito depois da criacao.
   */
  usuarioId: text("usuario_id").references(() => user.id, { onDelete: "cascade" }),
  nome: text("nome").notNull(),
  nichoId: integer("nicho_id").references(() => nichos.id),
  /** E65: a cor da marca ("#rrggbb"), escolhida no primeiro carrossel e trocável depois; nula usa o neutro escuro do produto. */
  corMarca: text("cor_marca"),
  /** Migração 0125: a linha do responsável técnico de marca de saúde ("Dra. Maria Souza, CRO-SP 12345"), no último slide do carrossel. Nula: o slide não desenha a linha. O app nunca inventa. */
  responsavelTecnico: text("responsavel_tecnico"),
  /** V12c, item 1: ficam no banco, sem uso na tela desde que `alcance` existe. */
  cidade: text("cidade"),
  bairro: text("bairro"),
  /**
   * V12c, item 1 (decisao do Gustavo em 29/09): cidade e bairro nao
   * importam para quem vende para o Brasil inteiro; o que importa e saber
   * se a venda e nacional ou local. Nulo em cliente criado antes desta
   * coluna (a migracao preenche a partir de `cidade`).
   */
  alcance: text("alcance").$type<Alcance>(),
  /** Texto livre ("Campinas e regiao"), so usado quando `alcance = "local"`. */
  regiao: text("regiao"),
  /** E42a, item 1: texto livre ("Estados Unidos"), so usado quando `alcance = "outro_pais"`. */
  pais: text("pais"),
  /** E42a, item 1: texto livre ("Estados Unidos e Mexico"), so usado quando `alcance = "mais_de_um_pais"`. */
  paises: text("paises"),
  /**
   * E76 PR 3, migração 0130 (era a 0128 até o merge de 27/11; renomeada para o generate do drizzle ler o snapshot certo, que ele escolhe pelo nome do arquivo): a estratégia de idioma (`EstrategiaIdioma`, acima), só com `alcance = "mais_de_um_pais"`. Nula em toda marca de um
   * país só e em quem ainda não escolheu: o roteiro, o carrossel e a legenda saem em português, como sempre. Quem troca o `alcance` para outro
   * valor apaga esta coluna junto (`salvarDadosFixosComPedido`, `salvarOndeConta`).
   */
  estrategiaIdioma: jsonb("estrategia_idioma").$type<EstrategiaIdioma>(),
  /** V12c, item 6, a E37b: endereco publico da marca, opcional. Validado como URL publica. */
  site: text("site"),
  /** Texto do ramo quando o cliente escolheu "outro" na lista (briefing-e-rubricas.md, secao 1). */
  ramoOutro: text("ramo_outro"),
  persona: text("persona").$type<Persona>().notNull().default("negocio"),
  tipo: text("tipo").$type<TipoMarca>().notNull().default("negocio"),
  plano: text("plano").$type<PlanoMarca>().notNull().default("padrao"),
  perfis: jsonb("perfis").$type<PerfisCliente>(),
  quemGrava: text("quem_grava").$type<QuemGrava>(),
  tema: text("tema").$type<TemaPreferido>().notNull().default("sistema"),
  /**
   * Camada exclusiva de pesquisa (escopo 5.6): concorrentes, termos e perfis
   * admirados citados pelo cliente (nao confundir com clientes.perfis, que
   * sao os @ do proprio cliente).
   */
  camadaExclusiva: jsonb("camada_exclusiva")
    .$type<{ concorrentes: string[]; termos: string[]; perfisAdmirados: string[] }>()
    .notNull()
    .default({ concorrentes: [], termos: [], perfisAdmirados: [] }),
  ativo: boolean("ativo").notNull().default(true),
  /**
   * Atualizado pelo layout do painel uma vez por dia, por qualquer pessoa
   * com acesso (etapa 12, decisao 5; V3: e da marca, nao da pessoa, porque
   * o lembrete de um membro considera a marca aberta quando qualquer outro
   * membro dela ja abriu hoje).
   */
  ultimoAcessoEm: timestamp("ultimo_acesso_em", { withTimezone: true }),
  /**
   * O id numerico da conta do Instagram do cliente na Graph API da Meta (V8,
   * item 1): so preenchido quando essa conta esta entre as Paginas que o
   * usuario do sistema do token enxerga (`meta-ig-cliente.ts`,
   * `resolverMetaIgId`). Nulo enquanto nao resolvido, ou quando o cliente nao
   * tem Instagram ligado a nenhuma Pagina do nosso portfolio: nesse caso a
   * curva continua pelo Apify, sem erro.
   */
  metaIgId: text("meta_ig_id"),
  /**
   * A rede onde a marca mais posta (V12, item 3a): perguntada uma vez, na
   * primeira vez que a porta Reels abre ("Onde você posta mais?"), nula até
   * responder, trocável pelo chip a qualquer hora. Prefere vídeos dessa rede
   * na evidência do roteiro (nunca exclui as outras) e prefiltra as
   * Referências.
   */
  redePrincipal: text("rede_principal").$type<Plataforma>(),
  /**
   * E61 PR 1 (28/10/2026): o foco da conta dentro do setor ("sobre o que você fala e para quem", ex.: "marketing e automação com IA para donos de pequena empresa"). A pesquisa continua por setor; o foco
   * é o que faz o roteiro (PR 1) e os temas do dia (PR 2) puxarem para o assunto desta conta e não de todas as do setor. Três estados, todos por estas colunas: sem foco (`foco` nulo, tudo como
   * antes); sugerido e ainda sem resposta (`foco` preenchido, `focoOrigem = "sugerido"`, `focoConfirmadoEm` nulo: aparece na tela, NUNCA chega ao roteiro); e confirmado (`focoConfirmadoEm`
   * preenchido, por "Está certo" ou porque a própria pessoa escreveu). Colunas próprias de propósito: `camadaExclusiva` é reescrita inteira a cada recompilação do briefing e apagaria o foco.
   */
  foco: text("foco"),
  focoOrigem: text("foco_origem").$type<OrigemDoFoco>(),
  focoConfirmadoEm: timestamp("foco_confirmado_em", { withTimezone: true }),
  /**
   * E22 PR 1 (22/10/2026): marca que usa sem pagar (a do Gustavo, a do Bruno, as de teste). Só vale quando o portão da cobrança está ligado
   * (`COBRANCA_ATIVA`): ligado, a marca sem assinatura ativa e sem cortesia vai para `/assinar`. Quem liga e desliga é o admin, em `/admin/clientes/[id]`.
   */
  cortesia: boolean("cortesia").notNull().default(false),
  criadoEm: criadoEm(),
});

/** E61 PR 1: de onde veio o foco da conta. "sugerido" nasceu da IA (mesmo depois de a pessoa dizer "Está certo"); "escrito" é o que a pessoa digitou ou corrigiu. */
export type OrigemDoFoco = "sugerido" | "escrito";

/** "dono" criou a marca e nao perde o acesso pela tela; "membro" foi convidado (V3, item 1). */
export type PapelMarca = "dono" | "membro";

/**
 * O vinculo entre pessoa e marca (V3, item 1, escopo 4.13): um usuario pode
 * ser membro de varias marcas (`clientes`), e uma marca pode ter varios
 * membros. `clienteDaSessaoAtual` so abre uma marca de que o usuario e
 * membro aqui, nunca por `clientes.usuarioId` sozinho.
 */
export const membrosMarca = pgTable(
  "membros_marca",
  {
    id: id(),
    usuarioId: text("usuario_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    clienteId: integer("cliente_id")
      .notNull()
      .references(() => clientes.id, { onDelete: "cascade" }),
    papel: text("papel").$type<PapelMarca>().notNull().default("membro"),
    /**
     * Diferente de `clientes.ultimoAcessoEm` (a marca inteira, atualizado por
     * qualquer membro): este e o acesso de uma pessoa especifica a esta
     * marca especifica, para o cartao "Quem tem acesso" do admin (item 5).
     */
    ultimoAcessoEm: timestamp("ultimo_acesso_em", { withTimezone: true }),
    criadoEm: criadoEm(),
  },
  (t) => [
    uniqueIndex("membros_marca_usuario_cliente").on(t.usuarioId, t.clienteId),
    index("membros_marca_usuario_id").on(t.usuarioId),
    index("membros_marca_cliente_id").on(t.clienteId),
  ],
);

/**
 * O que e da pessoa, nao da marca (V3, itens 4, 6 e 7): hora do lembrete,
 * quando o lembrete foi mandado pela ultima vez, e quando aceitou os termos.
 * Antes da V3 ficavam em `clientes` (a marca); com uma pessoa em varias
 * marcas, isso teria que valer para todas ao mesmo tempo, o que nao faz
 * sentido (o Bruno pode querer lembrete as 8h de uma marca e as 20h de
 * outra, mas so aceita os termos uma vez, na conta, nao por marca).
 */
export const preferenciasUsuario = pgTable("preferencias_usuario", {
  usuarioId: text("usuario_id")
    .primaryKey()
    .references(() => user.id, { onDelete: "cascade" }),
  /** "HH:00", hora cheia de Brasilia (etapa 12, decisao 5 do PROXIMO.md: job lembrete). */
  horaLembrete: text("hora_lembrete").notNull().default("08:00"),
  /**
   * Gravado pelo job `lembrete` ao mandar o e-mail (etapa 13, ajuste 3; V3,
   * item 6: agora um e-mail por pessoa, nao por marca): evita mandar duas
   * vezes no mesmo dia.
   */
  ultimoLembreteEm: timestamp("ultimo_lembrete_em", { withTimezone: true }),
  /** Nulo ate aceitar; quem nao aceitou nao passa do layout (completo) (etapa 12, decisao 7; V3, item 7: da pessoa). */
  aceitouTermosEm: timestamp("aceitou_termos_em", { withTimezone: true }),
  /**
   * E48 PR 1: o convite de instalar o aplicativo no celular. "Agora não" adia por sete dias (`conviteInstalarAdiadoAte`); no servidor, e não no
   * navegador, para valer em qualquer aparelho da pessoa. `instaladoEm` é gravado uma vez, na primeira abertura em modo aplicativo (tela cheia).
   */
  conviteInstalarAdiadoAte: timestamp("convite_instalar_adiado_ate", { withTimezone: true }),
  instaladoEm: timestamp("instalado_em", { withTimezone: true }),
  /** E48 PR 2: onde o aplicativo foi instalado (`iphone`, `android` ou `computador`), gravado junto de `instaladoEm`: o admin diz onde e o aviso por push sabe se é um celular. */
  instaladoEmSistema: text("instalado_em_sistema").$type<SistemaInstalado>(),
  /** E48 PR 2: "agora não" no pedido de permissão do aviso de manhã: a folha não volta antes disto (sete dias, como o convite de instalar). */
  pushAdiadoAte: timestamp("push_adiado_ate", { withTimezone: true }),
});

export type SistemaInstalado = "iphone" | "android" | "computador";

/**
 * E48 PR 2: o aviso de manhã por push. Uma linha por aparelho que a pessoa deixou receber (pode ter mais de um); o endpoint é único. `falhasSeguidas` conta
 * os envios que falharam um atrás do outro (a segunda seguida apaga a inscrição; 404 e 410 do serviço de push apagam na hora, o aparelho já não existe).
 */
export const inscricoesPush = pgTable(
  "inscricoes_push",
  {
    id: id(),
    usuarioId: text("usuario_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    endpoint: text("endpoint").notNull(),
    p256dh: text("p256dh").notNull(),
    auth: text("auth").notNull(),
    sistema: text("sistema").$type<SistemaInstalado>().notNull(),
    criadoEm: criadoEm(),
    /**
     * Quando começou a falha CORRENTE (a primeira de uma sequência sem nenhum envio aceito); nulo quando está tudo certo. Um envio aceito a zera. Uma
     * inscrição que falha por mais de 14 dias sem nenhum envio aceito (401, 403, 429, 5xx: falhas que não contam como do aparelho) é apagada.
     */
    ultimaFalhaEm: timestamp("ultima_falha_em", { withTimezone: true }),
    falhasSeguidas: integer("falhas_seguidas").notNull().default(0),
    /** Quando o serviço de push aceitou um envio pela última vez (A2). */
    ultimoSucessoEm: timestamp("ultimo_sucesso_em", { withTimezone: true }),
  },
  (t) => [uniqueIndex("inscricoes_push_endpoint").on(t.endpoint), index("inscricoes_push_usuario").on(t.usuarioId)],
);
export type InscricaoPush = typeof inscricoesPush.$inferSelect;

// ---------------------------------------------------------------------------
// Briefing vivo (escopo 4.1)
// ---------------------------------------------------------------------------

/** R4: o que sobra da avaliação que o rascunho apagou: nota e data, mais o tamanho e o hash do texto avaliado, para saber se o texto novo só acrescentou. Nunca o texto. */
export type AvaliacaoAnterior = { nota: number; data: string; tamanho: number; impressao: string };

export type AvaliacaoResposta = {
  nota: number;
  bom: string;
  melhorar: string;
  como: string;
  impacto: string;
  /**
   * A resposta melhorada, no formato que o cliente deveria ter escrito, em
   * primeira pessoa (briefing-e-rubricas.md, secao 3; avaliarResposta 1.2.0).
   * Opcional: avaliacoes gravadas antes desta versao nao tem o campo.
   */
  exemplo?: string;
  /**
   * E76 PR 2: a versão do enunciado que esta avaliação leu (`PerguntaBriefing.versao`), gravada só nas
   * perguntas que mudaram de sentido depois de ter respostas (a P12, separada da P13). Ausente numa
   * avaliação antiga: ela leu o enunciado de antes. Campo dentro do jsonb, sem coluna nova.
   */
  versaoPergunta?: number;
};

/** Perfil compilado (briefing-e-rubricas.md, secao 4; tarefa compilarPerfil). */
export type PerfilCompilado = {
  fatos: {
    oQueVende: string;
    preco: string;
    clienteIdeal: string;
    medos: string[];
    frasesDaFala: string[];
    proibicoes: string[];
    cenasFilmaveis: string[];
    concorrentes: string[];
    perfisAdmirados: string[];
    /**
     * Só marca do tipo pessoa (P1, item 4, briefing-e-rubricas.md, secao 2b):
     * o episódio da virada (P3) e as opiniões que geram conversa (P6), com o
     * porquê de cada uma. Ausentes (ou `undefined`) no negócio; opcionais
     * também num perfil de pessoa compilado antes desta versão do prompt.
     */
    historia?: string;
    posicionamentos?: string[];
  };
  resumo: string;
  /**
   * Vídeos que o cliente favoritou em `/referencias` (etapa 12, decisão 1 do
   * `PROXIMO.md`), preenchido por código depois da chamada de IA, mesma
   * lógica de `clientes.camadaExclusiva`. Ausente em perfil compilado antes
   * desta etapa; `formatarPerfilCompilado` trata como lista vazia.
   */
  referencias: string[];
  /**
   * Concorrentes e perfis admirados citados pelo cliente nas duas listas de
   * @ da P12 (`perfis_citados`, V12c, item 8, a E37b), preenchido por
   * código depois da chamada de IA, mesma lógica de `referencias` acima.
   * Nesta etapa só guarda e mostra; conferir na API, analisar e levar ao
   * setor é a E38. Ausente em perfil compilado antes desta etapa;
   * `formatarPerfilCompilado` trata como listas vazias.
   */
  perfisCitados?: { concorrentes: string[]; admira: string[] };
  /**
   * E38 PR 2 ("o que entendemos da sua marca"): o que a pessoa CONFIRMOU ou CORRIGIU na seção "O
   * que a IA tirou das suas redes e do seu site" do briefing. Nunca mora neste JSON: `briefings.perfil`
   * é reescrito inteiro a cada edição de resposta (`compilarEGravarPerfil`), o que apagaria o
   * campo. A fonte é a tabela `contexto_marca_itens`; `perfilDoCliente` (src/servicos/briefing.ts)
   * mescla o campo na hora de ler, para todo consumidor do perfil (roteiro, tema, plano) ver a
   * versão em vigor sem recompilar nada. Opcional, nunca obrigatório: mais de 15 arquivos montam
   * literais deste tipo. Só item que a pessoa confirmou entra; pendente nunca vai para um prompt.
   */
  contextoConfirmado?: { categoria: CategoriaContextoMarca; texto: string }[];
};

export const briefings = pgTable("briefings", {
  id: id(),
  clienteId: integer("cliente_id")
    .notNull()
    .references(() => clientes.id)
    .unique(),
  /** perguntaId -> resposta do cliente */
  respostas: jsonb("respostas").$type<Record<string, string>>().notNull().default({}),
  /** perguntaId -> avaliacao em quatro partes */
  avaliacoes: jsonb("avaliacoes").$type<Record<string, AvaliacaoResposta>>().notNull().default({}),
  /** R4: por pergunta, a avaliação apagada por um rascunho que só acrescentou texto; a avaliação seguinte consome. */
  avaliacoesAnteriores: jsonb("avaliacoes_anteriores").$type<Record<string, AvaliacaoAnterior>>().notNull().default({}),
  /**
   * P2, item 3: perguntaId -> a fala tal como veio da transcrição, antes de `organizarFalaBriefing`
   * tirar as muletas de fala. Opcional, para análise e auditoria; só existe quando a resposta veio
   * pelo microfone. Coluna nova (não um campo dentro de `respostas[id]`, que já é `string` em
   * produção com respostas reais de cliente: trocar a forma quebraria toda leitura existente).
   */
  transcricoesBrutas: jsonb("transcricoes_brutas")
    .$type<Record<string, string>>()
    .notNull()
    .default({}),
  notaGeral: numeric("nota_geral", { precision: 4, scale: 2 }),
  /** true quando a nota geral chegou a 8 (gate da plataforma) */
  completo: boolean("completo").notNull().default(false),
  /** Gerado na liberacao e recompilado a cada edicao posterior (tarefa compilarPerfil). */
  perfil: jsonb("perfil").$type<PerfilCompilado>(),
  atualizadoEm: timestamp("atualizado_em", { withTimezone: true }).notNull().defaultNow(),
});

/** "concorrente" ou perfil que o cliente admira, citado na P12 (V12c, item 7, a E37b). */
export type TipoPerfilCitado = "concorrente" | "admira";

/**
 * Concorrentes e perfis admirados citados pelo cliente, em campos de @ (V12c,
 * item 7, a E37b): substitui o texto solto que a pessoa digitava na P12.
 * Nesta etapa só guarda e mostra (sem conferir na API nem analisar, isso é a
 * E38). `migrar-perfis-citados.ts` preenche a partir das respostas antigas de
 * P12, sem duplicar numa segunda rodada (único por cliente, tipo, rede e
 * handle).
 */
export const perfisCitados = pgTable(
  "perfis_citados",
  {
    id: id(),
    clienteId: integer("cliente_id")
      .notNull()
      .references(() => clientes.id, { onDelete: "cascade" }),
    tipo: text("tipo").$type<TipoPerfilCitado>().notNull(),
    rede: text("rede").$type<Plataforma>().notNull(),
    handle: text("handle").notNull(),
    criadoEm: criadoEm(),
  },
  (t) => [uniqueIndex("perfis_citados_cliente_tipo_rede_handle").on(t.clienteId, t.tipo, t.rede, t.handle)],
);

/** "citado" (de `perfisCitados`) ou "propria_marca" (de `clientes.perfis`), E38 parte 2 e 3. */
export type OrigemPerfilAnalisado = "citado" | "propria_marca";

/**
 * Por que um perfil analisado não tem leitura (E38 PR 2, acabamento a). Separado de `erro`: a
 * tela escolhe a frase pelo motivo, e só "nao_encontrado" é de fato um @ digitado errado. Linhas
 * antigas têm `motivo` nulo; `estadoDoPerfilAnalisado` (src/lib/perfil-analisado-motivo.ts) deriva na leitura (pela frase antiga em `erro`).
 */
export type MotivoPerfilNaoLido = "tiktok_desligado" | "nao_encontrado" | "sem_videos" | "conta_restrita";

/**
 * A camada exclusiva de verdade (E38, partes 2 e 3; `clientes.camadaExclusiva`, acima, é só texto
 * livre para o prompt, sem vídeo nem conferência nenhuma). Uma linha por perfil citado pelo
 * cliente ou pela própria marca, conferido na API da rede de verdade (nunca por memória do
 * modelo), com a leitura curta que `src/ia/prompts/analisarPerfilCitado.ts` escreve. Separada de
 * `contas`/`videos` de propósito (nunca uma coluna `clienteId` ali): é pequena e exclusiva de um
 * cliente, nunca entra na base compartilhada do nicho nem aparece para outra marca.
 *
 * `perfilCitadoId` nulo é o perfil da própria marca (`clientes.perfis`); preenchido é um dos
 * citados. `qualificaParaSetor` é a mesma régua do `pesquisa-de-setor` (M2): só o admin liga
 * (`viraDoSetorEm`), nunca automático.
 */
export const perfisAnalisados = pgTable(
  "perfis_analisados",
  {
    id: id(),
    clienteId: integer("cliente_id")
      .notNull()
      .references(() => clientes.id, { onDelete: "cascade" }),
    perfilCitadoId: integer("perfil_citado_id").references(() => perfisCitados.id, { onDelete: "cascade" }),
    origem: text("origem").$type<OrigemPerfilAnalisado>().notNull(),
    rede: text("rede").$type<Plataforma>().notNull(),
    handle: text("handle").notNull(),
    /** A conta não existe na rede, ou a API recusou (perfil pessoal, restrição de idade). */
    existeNaRede: boolean("existe_na_rede").notNull().default(true),
    seguidores: integer("seguidores"),
    contagemVideosLidos: integer("contagem_videos_lidos").notNull().default(0),
    /** "o que esse perfil faz que você provavelmente gosta" (citado) ou "o que rende no seu
     * próprio perfil" (própria marca); nulo enquanto o job ainda não terminou. */
    leitura: text("leitura"),
    qualificaParaSetor: boolean("qualifica_para_setor").notNull().default(false),
    /** Preenchido quando o admin liga (parte 3): vira uma linha em `contas`, vigiada. */
    viraDoSetorEm: timestamp("vira_do_setor_em", { withTimezone: true }),
    /** A conferência ou a leitura falharam de um jeito que não vale tentar nesta mesma hora. */
    erro: text("erro"),
    /** Por que não há leitura (E38 PR 2, acabamento a); nulo em linha antiga e quando há leitura. */
    motivo: text("motivo").$type<MotivoPerfilNaoLido>(),
    atualizadoEm: timestamp("atualizado_em", { withTimezone: true }).notNull().defaultNow(),
    criadoEm: criadoEm(),
  },
  (t) => [uniqueIndex("perfis_analisados_cliente_rede_handle").on(t.clienteId, t.rede, t.handle)],
);

/** As quatro coisas que "o que entendemos da sua marca" diz (plano, E38, item 1). */
export type CategoriaContextoMarca = "vende" | "fala" | "posta" | "rendeu";
/** De onde veio o item; só o que foi lido de verdade naquela leitura pode ser declarado. */
export type FonteContextoMarca = "site" | "instagram" | "youtube";
/** `para_confirmar`: a proposta da IA ainda sem resposta; `recusado`: a pessoa tirou, nunca volta. */
export type EstadoItemContextoMarca = "para_confirmar" | "confirmado" | "corrigido" | "recusado";
/** O que a pílula "novidade" diz: item novo, texto que mudou, ou algo que a pessoa não tinha contado. */
export type NovidadeContextoMarca = "nova" | "mudou" | "alem_do_briefing";

/** O estado de cada fonte na última leitura, para a tela dizer o que foi lido e o que não deu. */
export type FonteDoContexto = {
  tipo: FonteContextoMarca | "tiktok";
  lida: boolean;
  /** Por que não foi lida (ver `MotivoLeituraSite` e `MotivoPerfilNaoLido`); ausente quando lida. */
  motivo?: string;
  /** Páginas do site ou vídeos da rede que entraram na leitura. */
  quantidade?: number;
};

/**
 * E38 PR 2: o estado da leitura mensal do site e das redes da própria marca, uma linha por
 * cliente. Nada daqui alimenta a base do setor (nenhuma ligação com `nichos`, `contas` ou
 * `videos`): é a camada exclusiva do cliente, como `perfis_analisados`. ESTA tabela não guarda o
 * texto bruto das páginas, só o hash, a quantidade e o estado. Atenção: o texto lido (até cinco
 * páginas) vai na entrada da chamada de IA, e `geracoes_ia.entradas` guarda a entrada inteira de
 * toda chamada, sem prazo (ver "decisões pendentes" do TODO: privacidade e exclusão da marca).
 */
export const contextoMarca = pgTable("contexto_marca", {
  id: id(),
  clienteId: integer("cliente_id")
    .notNull()
    .references(() => clientes.id, { onDelete: "cascade" })
    .unique(),
  /** sha256 do texto das páginas, dos títulos lidos e do resumo do briefing usado; igual ao anterior e a IA não é chamada (o briefing pronto depois refaz a leitura). */
  hashFontes: text("hash_fontes"),
  ultimaLeituraOkEm: timestamp("ultima_leitura_ok_em", { withTimezone: true }),
  ultimaTentativaEm: timestamp("ultima_tentativa_em", { withTimezone: true }),
  /** Depois de uma falha esperada (site fora do ar, bloqueio, IA reprovada): não insistir antes. */
  proximaTentativaEm: timestamp("proxima_tentativa_em", { withTimezone: true }),
  /** Trava atômica: duas leituras da mesma marca nunca rodam juntas (hotfix de 01/10, jobs repetidos). */
  lendoDesde: timestamp("lendo_desde", { withTimezone: true }),
  fontes: jsonb("fontes").$type<FonteDoContexto[]>().notNull().default([]),
  criadoEm: criadoEm(),
  atualizadoEm: timestamp("atualizado_em", { withTimezone: true }).notNull().defaultNow(),
});

/**
 * Uma afirmação sobre a marca que a pessoa confirma, corrige ou tira. `texto` é a última proposta
 * da IA; `textoConfirmado` é o que está em vigor (o texto da IA que ela aceitou, ou o que ela
 * escreveu no lugar) e é o único que chega aos prompts. Se uma leitura nova propõe outro texto,
 * `texto` muda e o item volta a `para_confirmar`, mas `textoConfirmado` continua valendo até a
 * pessoa decidir. A correção da pessoa nunca é sobrescrita pela IA; item `recusado` nunca volta.
 */
export const contextoMarcaItens = pgTable(
  "contexto_marca_itens",
  {
    id: id(),
    clienteId: integer("cliente_id")
      .notNull()
      .references(() => clientes.id, { onDelete: "cascade" }),
    categoria: text("categoria").$type<CategoriaContextoMarca>().notNull(),
    origem: text("origem").$type<FonteContextoMarca>().notNull(),
    texto: text("texto").notNull(),
    textoConfirmado: text("texto_confirmado"),
    estado: text("estado").$type<EstadoItemContextoMarca>().notNull().default("para_confirmar"),
    /** O estado de antes de a pessoa tirar o item, para "Desfazer" devolver o que era. */
    estadoAnterior: text("estado_anterior").$type<EstadoItemContextoMarca>(),
    novidade: text("novidade").$type<NovidadeContextoMarca>(),
    /** A última leitura que leu a fonte do item e não o propôs de novo. */
    sumiuEm: timestamp("sumiu_em", { withTimezone: true }),
    ultimaVezVistoEm: timestamp("ultima_vez_visto_em", { withTimezone: true }).notNull().defaultNow(),
    confirmadoEm: timestamp("confirmado_em", { withTimezone: true }),
    criadoEm: criadoEm(),
    atualizadoEm: timestamp("atualizado_em", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("contexto_marca_itens_cliente_id").on(t.clienteId)],
);

/** O pedido de ramo: aberto até o admin olhar; atendido (encaixado ou ramo criado) ou cancelado (a pessoa escolheu um ramo da lista antes). */
export type EstadoPedidoDeRamo = "aberto" | "atendido" | "cancelado";
export type ResolucaoPedidoDeRamo = "encaixado" | "ramo_criado";

/**
 * E45, PR 2: o "Não achei o meu". A pessoa que não se achou no catálogo escreve o ramo com as palavras dela; o texto vira um pedido ao
 * admin, e a marca entra PROVISORIAMENTE no ramo mais próximo do que escreveu (`setorProvisorioId`, nulo quando nada casou) para não ficar
 * sem temas. O admin decide (nunca setor novo automático): encaixa a marca num ramo que existe, ou cria o ramo. Uma marca tem no máximo um
 * pedido aberto (índice único parcial): escrever de novo atualiza o mesmo. O texto também fica em `clientes.ramo_outro` enquanto o pedido
 * está aberto.
 */
export const pedidosDeRamo = pgTable(
  "pedidos_de_ramo",
  {
    id: id(),
    clienteId: integer("cliente_id")
      .notNull()
      .references(() => clientes.id, { onDelete: "cascade" }),
    texto: text("texto").notNull(),
    /** O setor em que a marca entrou enquanto espera; nulo quando nada casou (ou o teto de setores novos do dia segurou). */
    setorProvisorioId: integer("setor_provisorio_id").references(() => nichos.id),
    estado: text("estado").$type<EstadoPedidoDeRamo>().notNull().default("aberto"),
    /** Como o admin resolveu (só em `atendido`). */
    resolucao: text("resolucao").$type<ResolucaoPedidoDeRamo>(),
    /** O setor em que a marca ficou ao resolver (o encaixado, ou o que o admin criou). */
    setorFinalId: integer("setor_final_id").references(() => nichos.id),
    criadoEm: criadoEm(),
    resolvidoEm: timestamp("resolvido_em", { withTimezone: true }),
  },
  (t) => [
    uniqueIndex("pedidos_de_ramo_um_aberto_por_marca").on(t.clienteId).where(sql`${t.estado} = 'aberto'`),
    index("pedidos_de_ramo_estado").on(t.estado),
  ],
);

/**
 * E45, PR 3: os ramos alternativos de uma marca. `clientes.nicho_id` continua sendo o ramo principal (os temas do dia vêm só dele); aqui ficam
 * até dois alternativos, que o admin liga e desliga (o cliente não liga sozinho, decisão do Gustavo de 02/10/2026). Entram no tema livre, nas
 * Referências e na evidência do roteiro. A regra do máximo de dois mora no serviço (`ramos-da-conta.ts`); o índice único impede o mesmo setor duas vezes.
 */
export const ramosDaConta = pgTable(
  "ramos_da_conta",
  {
    id: id(),
    clienteId: integer("cliente_id")
      .notNull()
      .references(() => clientes.id, { onDelete: "cascade" }),
    nichoId: integer("nicho_id")
      .notNull()
      .references(() => nichos.id),
    ligadoPorUsuarioId: text("ligado_por_usuario_id").references(() => user.id, { onDelete: "set null" }),
    ligadoEm: timestamp("ligado_em", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex("ramos_da_conta_marca_setor").on(t.clienteId, t.nichoId), index("ramos_da_conta_setor").on(t.nichoId)],
);
export type RamoDaConta = typeof ramosDaConta.$inferSelect;

/**
 * E44 PR 1: as chaves de formato de uma marca. Uma linha só existe quando alguém decidiu: sem linha, vale o padrão do estudo (`config/formatos.ts`). `quem` é
 * `cliente` (a resposta do briefing) ou `admin` (a correção do Gustavo, que vale por cima); "voltar ao que o cliente escolheu" apaga a linha do admin.
 * Uma marca "tem resposta" quando tem qualquer linha aqui (o corte global de meme e recorte da H4 só sai para ela, até o PR 2).
 */
export const formatosDaMarca = pgTable(
  "formatos_da_marca",
  {
    id: id(),
    clienteId: integer("cliente_id")
      .notNull()
      .references(() => clientes.id, { onDelete: "cascade" }),
    chave: text("chave").notNull(),
    ligada: boolean("ligada").notNull(),
    quem: text("quem").$type<"cliente" | "admin">().notNull(),
    decididoPorUsuarioId: text("decidido_por_usuario_id").references(() => user.id, { onDelete: "set null" }),
    decididoEm: timestamp("decidido_em", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex("formatos_da_marca_chave").on(t.clienteId, t.chave, t.quem)],
);
export type FormatoDaMarca = typeof formatosDaMarca.$inferSelect;

/**
 * E46 PR 1: o registro de tudo o que o admin troca na página de uma conta (ramo, tipo, rede, público, limite): quem, o quê, quando, com o antes e o depois em
 * texto curto. Só se acrescenta, nunca se edita. A conta apagada leva o registro junto (cascade); a pessoa apagada deixa a linha sem nome (set null).
 */
export const alteracoesDoAdmin = pgTable(
  "alteracoes_do_admin",
  {
    id: id(),
    clienteId: integer("cliente_id")
      .notNull()
      .references(() => clientes.id, { onDelete: "cascade" }),
    porUsuarioId: text("por_usuario_id").references(() => user.id, { onDelete: "set null" }),
    /** Chave curta do que mudou: "ramo", "tipo", "rede_principal", "publico", "roteiros_por_dia". */
    campo: text("campo").notNull(),
    antes: text("antes"),
    depois: text("depois"),
    em: timestamp("em", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("alteracoes_do_admin_cliente_em").on(t.clienteId, t.em)],
);
export type AlteracaoDoAdmin = typeof alteracoesDoAdmin.$inferSelect;

/**
 * E46 PR 3: um custo fixo cadastrado no admin (o servidor, as contas de desenvolvimento, as coletas compartilhadas). Em reais ou em dólar, por mês ou por ano. "Tirar" não
 * apaga: `ativo = false` e `tiradoEm`, porque o que já custou continua nos meses que passaram.
 */
export const custosFixos = pgTable("custos_fixos", {
  id: id(),
  nome: text("nome").notNull(),
  /** O valor na moeda de cobrança, por período. */
  valor: numeric("valor", { precision: 12, scale: 2 }).notNull(),
  moeda: text("moeda").$type<"brl" | "usd">().notNull().default("brl"),
  periodo: text("periodo").$type<"mensal" | "anual">().notNull().default("mensal"),
  /** Texto livre: "todo dia 5", "cartão, no começo do mês". */
  cobra: text("cobra"),
  ativo: boolean("ativo").notNull().default(true),
  tiradoEm: timestamp("tirado_em", { withTimezone: true }),
  /** E49 PR 1, item 0: quem cadastrou, quem editou por último e quem tirou. */
  criadoPorUsuarioId: text("criado_por_usuario_id").references(() => user.id, { onDelete: "set null" }),
  atualizadoPorUsuarioId: text("atualizado_por_usuario_id").references(() => user.id, { onDelete: "set null" }),
  tiradoPorUsuarioId: text("tirado_por_usuario_id").references(() => user.id, { onDelete: "set null" }),
  criadoEm: criadoEm(),
});
export type CustoFixo = typeof custosFixos.$inferSelect;

/**
 * E46 PR 2: o registro do "ver como". Cada entrada do admin no painel de uma conta, como uma pessoa dela: quem (o admin), em qual pessoa e conta, quando entrou, quando o modo acaba
 * por si (30 minutos) e, quando termina, quando e por quê (`saiu` pelo botão, `expirou`, `trocou` por outra entrada do mesmo admin, `sessao` quando o cookie sobrou sem a sessão do admin).
 * Nunca se apaga: é o rastro de quem olhou o quê.
 */
export const verComoEntradas = pgTable("ver_como_entradas", {
  id: id(),
  // `restrict`: o rastro de quem olhou o quê não some junto com a pessoa, o admin ou a conta (nenhum fluxo do produto apaga usuário ou conta; quem precisar apagar decide à mão).
  adminId: text("admin_id")
    .notNull()
    .references(() => user.id, { onDelete: "restrict" }),
  pessoaId: text("pessoa_id")
    .notNull()
    .references(() => user.id, { onDelete: "restrict" }),
  clienteId: integer("cliente_id")
    .notNull()
    .references(() => clientes.id, { onDelete: "restrict" }),
  entrouEm: timestamp("entrou_em", { withTimezone: true }).notNull().defaultNow(),
  expiraEm: timestamp("expira_em", { withTimezone: true }).notNull(),
  saiuEm: timestamp("saiu_em", { withTimezone: true }),
  motivoSaida: text("motivo_saida").$type<"saiu" | "expirou" | "trocou" | "sessao">(),
}, (t) => [index("ver_como_entradas_conta").on(t.clienteId, t.entrouEm), index("ver_como_entradas_admin").on(t.adminId, t.saiuEm)]);
export type VerComoEntrada = typeof verComoEntradas.$inferSelect;

/**
 * Custo que falta no admin: o que o sistema paga fora da IA e hoje só aparecia como unidade (a transcrição pela Groq, por minuto de áudio; a coleta pelo Apify, por execução). Uma linha por chamada
 * paga, com o custo em dólar (da API quando ela devolve, senão pelo preço da data em `config/precos-ia.ts`), a unidade medida e, quando se sabe, a execução e o ramo.
 */
export const custosExternos = pgTable(
  "custos_externos",
  {
    id: id(),
    /** De onde veio o gasto: "groq" (transcrição), "apify" (coleta) ou "proxy" (o tráfego do proxy do YouTube, por gigabyte). */
    fonte: text("fonte").$type<"groq" | "apify" | "proxy">().notNull(),
    custoUsd: numeric("custo_usd", { precision: 10, scale: 6 }).notNull().default("0"),
    /** Quantas unidades a chamada gastou: minutos de áudio na Groq, resultados no Apify, megabytes no proxy. */
    unidades: numeric("unidades", { precision: 12, scale: 3 }).notNull().default("0"),
    unidade: text("unidade").$type<"minutos" | "resultados" | "megabytes">().notNull(),
    /** O ramo do gasto, quando se sabe (nulo na rodada de todos os ramos e no que não é de ramo). */
    ramoId: integer("ramo_id").references(() => nichos.id, { onDelete: "set null" }),
    /** A execução (`execucoes_job`) em que o gasto aconteceu, quando houve. */
    execucaoId: integer("execucao_id").references(() => execucoesJob.id, { onDelete: "set null" }),
    /** Se o custo veio da API ("api") ou foi estimado pelo preço da data ("estimado"). */
    origemDoCusto: text("origem_do_custo").$type<"api" | "estimado">().notNull().default("estimado"),
    detalhe: jsonb("detalhe").$type<Record<string, unknown>>(),
    criadoEm: criadoEm(),
  },
  (t) => [index("custos_externos_criado_em").on(t.criadoEm), index("custos_externos_ramo").on(t.ramoId, t.criadoEm)],
);
export type CustoExterno = typeof custosExternos.$inferSelect;

/** E46 PR 3: cada "rodar agora" que o admin dispara em Rotinas (quem, qual fila, quando), para o detalhe da rotina dizer "rodada à mão por fulano às 07:23". */
export const disparosDoAdmin = pgTable(
  "disparos_do_admin",
  {
    id: id(),
    fila: text("fila").notNull(),
    porUsuarioId: text("por_usuario_id").references(() => user.id, { onDelete: "set null" }),
    em: timestamp("em", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("disparos_do_admin_fila_em").on(t.fila, t.em)],
);
export type DisparoDoAdmin = typeof disparosDoAdmin.$inferSelect;

/** E46 PR 3: ajustes do admin que valem para o sistema todo, uma linha por chave ("teto_diario_brl"). Texto, para qualquer valor caber. */
export const configuracaoAdmin = pgTable("configuracao_admin", {
  chave: text("chave").primaryKey(),
  valor: text("valor").notNull(),
  atualizadoPorUsuarioId: text("atualizado_por_usuario_id").references(() => user.id, { onDelete: "set null" }),
  atualizadoEm: timestamp("atualizado_em", { withTimezone: true }).notNull().defaultNow(),
});

// ---------------------------------------------------------------------------
// Motor de pesquisa (escopo 5)
// ---------------------------------------------------------------------------

export type Plataforma = "youtube" | "tiktok" | "instagram";

/**
 * De onde `medianaViews` veio (PROXIMO.md, E6 parte 3, item 2): "conta" e a
 * mediana de verdade (5 ou mais videos nos ultimos 90 dias); sem isso,
 * "seguidores" e o substituto por seguidor (`seguidores * taxa tipica do
 * nicho e da plataforma`, `src/jobs/pontuar.ts`); sem seguidores nem,
 * "setor" e a mediana de views do nicho inteiro naquela plataforma. Assim
 * que a conta ganha uma mediana de nivel melhor, a origem muda e o
 * multiplo de todo video da conta e recalculado no `pontuar` seguinte.
 *
 * V9d, item 0b (achado do Gustavo em 25/09, usando o painel): a formula do
 * substituto por seguidor mudou (`seguidores * taxa tipica`, no lugar de
 * `views do video / seguidores * 100`); o nome "seguidores" da origem
 * continua o mesmo, só a conta por trás dele mudou.
 */
export type MedianaOrigem = "conta" | "seguidores" | "setor";

export const contas = pgTable(
  "contas",
  {
    id: id(),
    plataforma: text("plataforma").$type<Plataforma>().notNull(),
    handle: text("handle").notNull(),
    nome: text("nome"),
    url: text("url"),
    seguidores: integer("seguidores"),
    nichoId: integer("nicho_id").references(() => nichos.id),
    /** Entra na lista de vigilancia do nicho (escopo 5.3) */
    vigiada: boolean("vigiada").notNull().default(false),
    /** Mediana de views dos videos coletados da conta (base do fora-da-curva) */
    medianaViews: numeric("mediana_views", { precision: 14, scale: 2 }),
    /** Nivel de `medianaViews` (nulo quando a conta nao tem nenhuma mediana ainda) */
    medianaOrigem: text("mediana_origem").$type<MedianaOrigem>(),
    /**
     * Menos de 5 videos nos ultimos 90 dias (etapa 7): a mediana normal fica
     * pouco confiavel, entao `medianaViews` vira o substituto por seguidor
     * (ver `src/jobs/pontuar.ts`) e esta coluna avisa quem le o dado.
     */
    baseFraca: boolean("base_fraca").notNull().default(false),
    /** Mediana da velocidade (views/hora) dos videos de 2 a 30 dias da conta (etapa 7) */
    medianaVelocidade: numeric("mediana_velocidade", { precision: 14, scale: 3 }),
    /** Fracao dos videos da conta que ficaram fora da curva (ranking da vigilancia) */
    taxaForaDaCurva: numeric("taxa_fora_da_curva", { precision: 6, scale: 4 }),
    /**
     * "coleta" veio do motor (upsertConta durante uma coleta), "seed" e
     * exemplo de desenvolvimento, "curadoria" foi acrescentada pelo admin
     * como conta semente (etapa 24, parte 1), "pesquisa" foi achada e
     * conferida pelo job `pesquisa-de-setor` (M2): mesmo tratamento de
     * semente que "curadoria" na vigilância, só que descoberta pela
     * máquina em vez de colada pela pessoa. "indicada" é um perfil citado por
     * um cliente (`perfisAnalisados`, E38) que o admin confirmou virar conta
     * do setor. Mesma forma de videos.origem.
     */
    origem: text("origem")
      .$type<"coleta" | "seed" | "curadoria" | "pesquisa" | "indicada">()
      .notNull()
      .default("coleta"),
    /**
     * Coleta por perfil falhou de um jeito conhecido e nao vale gastar cota
     * tentando de novo na mesma hora (rodada de acabamento de 06/09, item 2:
     * `@ninadobre` com 404 na playlist de uploads). A tela do nicho mostra
     * este texto ao lado da conta; `avisoColetaEm` e o que garante no maximo
     * uma tentativa por dia (limpo assim que uma coleta volta a funcionar).
     */
    avisoColeta: text("aviso_coleta"),
    avisoColetaEm: timestamp("aviso_coleta_em", { withTimezone: true }),
    /**
     * Job `contas-base` (E6 parte 3, item 5) ja tentou trazer o catch-up de
     * ate 10 videos recentes desta conta. Nulo faz a conta candidata a
     * selecao do job; marcado uma vez, nunca mais e selecionada de novo,
     * mesmo que continue com menos de 5 videos (a plataforma pode nao ter
     * mais que isso para ela).
     */
    baseCompletaEm: timestamp("base_completa_em", { withTimezone: true }),
    /**
     * A conta e pessoal ou tem restricao de idade: a Business Discovery da
     * Meta devolve erro para ela (E6 parte 3, segunda rodada, item 2).
     * Marcada uma vez, o job de Instagram pela API nunca mais tenta essa
     * conta, e ela volta a ser coberta pelo Apify.
     */
    apiIndisponivelEm: timestamp("api_indisponivel_em", { withTimezone: true }),
    /** Ultima vez que esta conta foi lida pela Business Discovery da Meta (admin, item 5). */
    ultimaLeituraMetaEm: timestamp("ultima_leitura_meta_em", { withTimezone: true }),
    /**
     * Pais da conta, duas letras (V2b, item 1, escopo 5.11: o Brasil
     * primeiro), nulo quando nao da para saber. Hoje so "BR" e gravado (pelo
     * indicio de Brasil da Meta ou pelo pais do canal do YouTube); a
     * vigilancia (`vigilancia.ts`) usa para preferir conta brasileira.
     */
    pais: text("pais"),
    /**
     * Idioma predominante da conta (V2b, item 4): a moda do `videos.idioma`
     * dos videos da conta nos ultimos 90 dias, calculada pelo `pontuar`
     * quando ha pelo menos 3 videos com idioma conhecido; nulo ate la.
     */
    idiomaPrincipal: text("idioma_principal"),
    /**
     * "Tirar" uma conta semente no admin do setor (M2, item 3): marca em vez
     * de apagar, para o histórico de vídeo já coletado continuar valendo.
     * `pesquisa-de-setor` nunca propõe de novo um handle com `removidaEm`
     * preenchido, e a vigilância para de marcar `vigiada` para ela.
     */
    removidaEm: timestamp("removida_em", { withTimezone: true }),
    atualizadoEm: timestamp("atualizado_em", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex("contas_plataforma_handle").on(t.plataforma, t.handle)],
);

/**
 * A faxina das contas fora do setor (22/10/2026, achado do Gustavo: 9 dos 30 vídeos mais vistos do ramo "Empreendedorismo" eram de UMA conta de curiosidades e ciência, que a coleta por termo
 * e hashtag trouxe para o ramo). Uma conta marcada aqui, para um ramo, sai da lista de vigilância desse ramo e os vídeos dela naquele ramo deixam de ser referência, tema, evidência e
 * voz do público (`CONTA_FORA_DO_SETOR`, `servicos/pesquisa.ts`). A marca é por (conta, ramo): a mesma conta continua valendo em outro ramo em que seja do setor. NADA é apagado: o vídeo
 * e a conta continuam no banco, e "Voltar para o setor" só preenche `desfeitaEm`. Uma conta desfeita pelo admin nunca é marcada de novo pela rotina (a decisão da pessoa vale mais).
 * "automatica" é a conferência por conta (`jobs/faxina-de-contas.ts`); "manual" é o "Tirar do setor" do admin.
 */
export const contasForaDoSetor = pgTable(
  "contas_fora_do_setor",
  {
    id: id(),
    contaId: integer("conta_id")
      .notNull()
      .references(() => contas.id, { onDelete: "cascade" }),
    nichoId: integer("nicho_id")
      .notNull()
      .references(() => nichos.id, { onDelete: "cascade" }),
    origem: text("origem").$type<"automatica" | "manual">().notNull(),
    /** Em língua de gente, para o admin: "6 de 8 vídeos conferidos são de outro assunto (ex.: ...)" ou "tirada à mão". */
    motivo: text("motivo").notNull(),
    /** Quantos vídeos da conta nesse ramo entraram na decisão e quantos deles eram de outro assunto (nulos na marca manual). */
    videosConferidos: integer("videos_conferidos"),
    videosForaDoSetor: integer("videos_fora_do_setor"),
    marcadaEm: timestamp("marcada_em", { withTimezone: true }).notNull().defaultNow(),
    /** Preenchido por "Voltar para o setor": a marca deixa de valer (a linha fica, para a rotina não marcar de novo). */
    desfeitaEm: timestamp("desfeita_em", { withTimezone: true }),
  },
  (t) => [uniqueIndex("contas_fora_do_setor_conta_nicho").on(t.contaId, t.nichoId)],
);
export type ContaForaDoSetor = typeof contasForaDoSetor.$inferSelect;

/**
 * Uma linha por rodada do job `pesquisa-de-setor` (M2): quando o setor nasce
 * pesquisado, quando o admin pede "Pesquisar o mercado de novo", e uma vez
 * por mês para os setores ativos. `resumo` é a prestação de contas que a
 * regra do projeto exige (nada entra por memória do modelo, toda conta
 * proposta é conferida): quantas foram sugeridas, quantas confirmadas na
 * API, quantas descartadas e por quê, quanto custou, mais os termos e
 * hashtags extras que a sugestão trouxe, para o admin aceitar com um toque.
 */
export const pesquisasSetor = pgTable("pesquisas_setor", {
  id: id(),
  nichoId: integer("nicho_id")
    .notNull()
    .references(() => nichos.id),
  resumo: jsonb("resumo").$type<ResumoPesquisaSetor>().notNull(),
  criadoEm: criadoEm(),
});

export type ResumoPesquisaSetor = {
  sugeridas: { youtube: number; instagram: number; tiktok: number };
  confirmadas: { youtube: number; instagram: number; tiktok: number };
  /** "sugerido e nao existe", "fora do setor", "nao brasileiro", "video longo demais", "sem alcance", etc, com a contagem. */
  descartadas: Record<string, number>;
  contasNovas: number;
  contasAtualizadas: number;
  termosSugeridos: string[];
  hashtagsSugeridas: string[];
  custo: {
    unidadesYoutube: number;
    chamadasMeta: number;
    resultadosApify: number;
    custoIaUsd: number;
  };
};

/**
 * O tipo de abertura de um vídeo (V4, roteiro sem vício, escopo 5.12, item
 * 5): a extração declara o tipo que já funcionou (`videos.tipoAbertura`), o
 * serviço do roteiro escolhe qual repetir a partir da evidência do dia sem
 * repetir os últimos 5 do cliente (`roteiros.tipoAbertura`), e o modelo
 * declara o que de fato escreveu. Fonte única para as duas colunas e para
 * os dois schemas de saída de IA que usam este enum.
 */
export const TIPOS_ABERTURA = [
  "cena",
  "resultado",
  "objeto",
  "fala_direta",
  "numero",
  "contraste",
  "pergunta",
  "outro",
] as const;
export type TipoAbertura = (typeof TIPOS_ABERTURA)[number];

/**
 * A emoção que um gancho alternativo puxa (R-COPY-22: espanto e graça estão liberados; indignação só contra o problema, nunca contra pessoa, concorrente ou grupo; medo só com o limite de R-CONF-06,
 * que aqui é o "alerta"). Rótulo de tela em `textos/ganchos.ts`.
 */
export const EMOCOES_DO_GANCHO = ["curiosidade", "espanto", "graca", "identificacao", "alerta", "desejo", "saudade", "indignacao"] as const;
export type EmocaoDoGancho = (typeof EMOCOES_DO_GANCHO)[number];

/** Um gancho alternativo: a frase, o tipo de abertura (a lista de `TIPOS_ABERTURA`, sem "outro") e a emoção. */
export type GanchoAlternativo = { texto: string; tipoAbertura: TipoAbertura; emocao: EmocaoDoGancho };

/** O que `roteiros.ganchosAlternativos` guarda. `original` é o gancho de quando a pessoa pediu pela primeira vez (ou o que valia antes da primeira troca). `escolhido` é o índice de `alternativas` que vale agora; nulo é o original. */
export type GanchosDoRoteiro = {
  original: { texto: string; tipoAbertura: TipoAbertura | null };
  alternativas: GanchoAlternativo[];
  escolhido: number | null;
  geradoEm: string;
  geracaoId: number | null;
};

/**
 * H4, item 2 (achado do Gustavo em produção em 01/10, o caso do roteiro 12): "original"
 * quando quem publica é quem aparece e fala; "recorte" quando é trecho de outra pessoa,
 * programa ou podcast repostado; "meme" quando é humor, POV, dublagem ou montagem;
 * "noticia" já existia como sinal de assunto, agora classificado junto com o resto. A
 * extração grava este campo (`extrairVideo.ts`); nulo em todo vídeo extraído antes dele
 * existir, até a reclassificação em lote rodar.
 */
export const TIPOS_CONTEUDO = ["original", "recorte", "meme", "noticia"] as const;
export type TipoConteudo = (typeof TIPOS_CONTEUDO)[number];

/**
 * O formato do roteiro (V9c, E34 enxuta): "reels" continua a estrutura de
 * gancho, corpo, fechamento e chamada; "story" sai em cartões numerados
 * (`ConteudoRoteiro.cartoes`), a partir das regras `R-IG-STORY`
 * (`src/ia/prompts/regras-formato.ts`). Coluna em `roteiros` e em
 * `plano_gravacoes` (a sugestão de `planejarDia` já nasce com um formato).
 */
export const FORMATOS_ROTEIRO = ["reels", "story"] as const;
export type FormatoRoteiro = (typeof FORMATOS_ROTEIRO)[number];

/**
 * M4: o estilo do roteiro, ortogonal ao formato (um Reels ou um Story podem ser `falado` ou
 * `sem_fala`). "sem_fala" usa a mesma estrutura de cartões do Story (`ConteudoRoteiro.cartoes`),
 * com `oQueFalar` sempre vazio: cada cartão é uma cena (o que mostrar, texto na tela), nunca fala.
 * Decisão do Gustavo em 30/09/2026 ("a gente não pode pensar em apenas vídeos falando").
 */
export const ESTILOS_ROTEIRO = ["falado", "sem_fala"] as const;
export type EstiloRoteiro = (typeof ESTILOS_ROTEIRO)[number];

/**
 * E52 (PR 3): quanto o vídeo dura, ortogonal ao formato e ao estilo. "curto" é o de sempre (o Reels de até um minuto, o padrão); "longo" é o vídeo do YouTube de mais de 3 minutos, por
 * capítulos (`ConteudoRoteiro.capitulos`, `servicos/roteiro-longo.ts`), com a duração-alvo medida nos vídeos longos do próprio ramo.
 */
export const DURACOES_DO_VIDEO = ["curto", "longo"] as const;
export type DuracaoDoVideo = (typeof DURACOES_DO_VIDEO)[number];

/**
 * E39a: em que parte do dia um Story acontece, pergunta só para Story (um Reels não tem "quando
 * no dia", só "quando no calendário"). A pessoa completa o rótulo com as próprias palavras ("Manhã,
 * saindo de casa"); estas quatro chaves são só a parte fixa, do jeito que o desenho do Opus
 * (`Hoje.dc.html`, dúvida 12) define. Nulo em Reels, e em Story sem a pergunta respondida ainda.
 */
export const MOMENTOS_DO_DIA = ["manha", "meio_dia", "fim_tarde", "noite"] as const;
export type MomentoDoDia = (typeof MOMENTOS_DO_DIA)[number];

/** O resultado da conferência "este vídeo é do setor?" (hotfix de 22/10/2026), com a versão do prompt que decidiu e de quando. */
export type ConferenciaDoSetor = { pertence: boolean; motivo: string; versao: string; em: string };

export type AnaliseVideo = {
  assunto: string;
  gancho: string;
  estrutura: string;
  fechamento: string;
  /** Chamada final do video (nome interno; nunca "CTA" em texto de tela). */
  chamadaFinal: string;
  formato: "fala_para_camera" | "podcast" | "caixinha" | "esquete" | "outro";
  porQueFuncionou: string;
  /**
   * A vigilancia (etapa 7) escolhe conta, nao assunto: nem todo video da
   * conta vigiada fala do nicho (etapa 10, ajuste da revisao da etapa 9).
   * Ausente em analise gravada antes desse campo existir; nesse caso conta
   * como relevante (ver `PERTENCE_AO_NICHO` em `src/servicos/pesquisa.ts`).
   */
  pertenceAoNicho?: boolean;
  motivoNicho?: string;
  /**
   * H4, item 2 (achado do Gustavo em produção em 01/10, o caso do roteiro 12, um meme virando
   * referência): o que o vídeo é e se serve de modelo de estrutura para um roteiro. Também
   * gravado nas colunas próprias `videos.tipoConteudo`/`videos.serveDeModelo` (para
   * `evidenciaParaRoteiro` filtrar por SQL); aqui dentro só para o registro completo da
   * extração. Ausente em toda análise gravada antes destes campos existirem.
   */
  tipoConteudo?: TipoConteudo;
  serveDeModelo?: boolean;
};

/**
 * E52 (PR 2), a leitura de um vídeo longo do YouTube (`jobs/ler-longos.ts`): a estrutura de um vídeo de alguns minutos, que a ficha de um curto (`AnaliseVideo`) não descreve. Fica
 * numa coluna própria (`videos.analise_longa`) de propósito: `videos.analise` é a ficha que Referências, temas e evidência leem, e o longo está fora deles pelo teto de duração.
 *
 * Os tempos são em segundos. Quando os capítulos vêm da descrição (`origemDosCapitulos: "descricao"`) os tempos são os que o dono escreveu, exatos; quando o modelo os propõe a
 * partir do texto (`"leitura"`) são aproximados, porque a transcrição entra sem o tempo de cada fala (só a posição no texto, na proporção da duração). A retenção de verdade
 * é dado privado do dono do vídeo: `ondeSairia` é leitura do modelo, nunca número da plataforma.
 */
export type AnaliseVideoLonga = {
  versaoPrompt: string;
  origemDosCapitulos: "descricao" | "leitura";
  assunto: string;
  /** O que o título promete, em que segundo a abertura entrega (nulo se não entrega) e como o vídeo abre. */
  abertura: { promessa: string; entregaAteS: number | null; tipo: TipoAbertura };
  capitulos: {
    inicioS: number;
    nome: string;
    oQueFaz: string;
    /** O que segura a pessoa até o próximo capítulo (uma pergunta deixada aberta, uma promessa, uma virada); nulo no último. */
    gancho: string | null;
  }[];
  /** Laços: o que o vídeo promete mais adiante e onde paga (nulo quando não paga). */
  lacos: { abertoEmS: number; pagoEmS: number | null; oQue: string }[];
  ondeSairia: { segundo: number; porQue: string }[];
  fechamento: { oQueFaz: string; apontaParaProximoVideo: boolean };
  porQueFuncionou: string;
};

export type AnaliseVisual = {
  falaParaCamera: boolean;
  textoNaTela: { quando: string; onde: string; oQue: string }[];
  cenario: string;
  ritmoDeCorte: string;
  recursos: string[];
  momentoChave: { segundo: number; oQue: string } | null;
};

/**
 * Audio do video (etapa 6): TikTok e Instagram entregam isso junto com os
 * metadados da coleta; o YouTube nao expoe pela API, fica nulo. Fonte do
 * "audio da semana" (etapa 9).
 */
export type VideoAudio = {
  id?: string;
  nome?: string;
  autor?: string;
  original?: boolean;
};

/** E28: uma coisa que o público disse nos comentários de um vídeo, reescrita por nós, com quantos comentários diziam isso (contado por código, nunca pelo modelo). */
export type ItemDoPublico = { texto: string; vezes: number };

/**
 * E28: o que o público disse nos comentários de UM vídeo (`videos.comentarios_analise`). Nunca guarda quem disse: o texto é nosso,
 * reescrito, e `frasesDoPublico` são trechos curtos conferidos letra por letra contra um comentário, sem @ nem endereço.
 * `lidos` é quantos comentários (depois da limpeza) o modelo leu.
 */
export type ComentariosAnalise = {
  duvidas: ItemDoPublico[];
  objecoes: ItemDoPublico[];
  pedidos: ItemDoPublico[];
  oQueElogiaram: ItemDoPublico[];
  frasesDoPublico: string[];
  sentimento: "mais_positivo" | "dividido" | "mais_negativo";
  lidos: number;
};

/**
 * E28: uma voz do público de um setor: a mesma pergunta (ou reclamação, ou pedido) vista em vários vídeos, com a soma dos comentários,
 * os vídeos de onde veio e as plataformas deles. A plataforma vai junto de cada achado porque o público de um vídeo longo do YouTube
 * não é o do Reels: nenhuma tela nem prompt diz "o público pergunta X" sem dizer onde.
 */
export type VozDoPublico = { texto: string; vezes: number; videos: number[]; plataformas: Plataforma[] };

/**
 * E28: "as vozes do público" de um setor (`nichos.vozes`), refeita uma vez por semana. `videos` e `comentarios` dizem quantos
 * vídeos e comentários entraram, para a frase da tela contar a verdade. Substitui a anterior; `nichos.vozes_em` diz de quando é.
 */
export type VozesDoSetor = {
  duvidas: VozDoPublico[];
  objecoes: VozDoPublico[];
  pedidos: VozDoPublico[];
  /** Quantos vídeos entraram, de quais plataformas e quantos comentários foram lidos (para a frase da tela dizer a verdade). */
  videos: number;
  comentarios: number;
  plataformas: Plataforma[];
};

export const videos = pgTable(
  "videos",
  {
    id: id(),
    plataforma: text("plataforma").$type<Plataforma>().notNull(),
    idExterno: text("id_externo").notNull(),
    url: text("url").notNull(),
    contaId: integer("conta_id").references(() => contas.id),
    nichoId: integer("nicho_id").references(() => nichos.id),
    titulo: text("titulo"),
    descricao: text("descricao"),
    publicadoEm: timestamp("publicado_em", { withTimezone: true }),
    duracaoS: integer("duracao_s"),
    views: integer("views").notNull().default(0),
    likes: integer("likes").notNull().default(0),
    comentarios: integer("comentarios").notNull().default(0),
    /** views / mediana da conta (escopo 5.1) */
    foraDaCurva: numeric("fora_da_curva", { precision: 10, scale: 3 }),
    /** views por hora desde a postagem */
    velocidade: numeric("velocidade", { precision: 14, scale: 3 }),
    /** velocidade / mediana de velocidade da conta */
    velocidadeRelativa: numeric("velocidade_relativa", { precision: 10, scale: 3 }),
    transcricao: text("transcricao"),
    analise: jsonb("analise").$type<AnaliseVideo>(),
    /** E52 (PR 2): a leitura de um vídeo longo, separada de `analise` (ver `AnaliseVideoLonga`). Nula em todo curto e no longo ainda não lido. */
    analiseLonga: jsonb("analise_longa").$type<AnaliseVideoLonga>(),
    analiseLongaEm: timestamp("analise_longa_em", { withTimezone: true }),
    /**
     * E52 (PR 2): a leitura do longo falhou (a IA fora, a saída que o código recusou): nenhuma nova tentativa antes desta data (agora mais 7 dias, o mesmo raciocínio de
     * `proximaTentativaTranscricao`). Sem isto, o mesmo longo ruim ocuparia a vaga da semana em toda rodada.
     */
    proximaTentativaAnaliseLonga: timestamp("proxima_tentativa_analise_longa", { withTimezone: true }),
    analiseVisual: jsonb("analise_visual").$type<AnaliseVisual>(),
    audio: jsonb("audio").$type<VideoAudio>(),
    /** Palavras-chave da extracao (etapa 8), usadas em filtro e evidencia. */
    etiquetas: jsonb("etiquetas").$type<string[]>().notNull().default([]),
    /**
     * Transcricao falhou de vez (sem audio, erro definitivo): preenchida com
     * "agora + 7 dias" (etapa 8, decisao 3 do PROXIMO.md). `transcrever`
     * nunca seleciona video com essa data no futuro.
     */
    proximaTentativaTranscricao: timestamp("proxima_tentativa_transcricao", { withTimezone: true }),
    /**
     * Item 0 da E45 (decisão 21 do M5c): quando a ÚLTIMA falha da transcrição foi de infraestrutura, e não do vídeo: o `yt-dlp`
     * ou a Groq passaram do tempo limite, ou o YouTube bloqueou o robô. Preenchida junto com `proximaTentativaTranscricao` nesses
     * dois casos, e apagada (nula) por qualquer falha comum e por uma transcrição que saiu. Existe porque `extrair-sem-fala`
     * aceitava "tentou e falhou" (`proximaTentativaTranscricao` não nula) como porta de entrada sem olhar o motivo: um vídeo
     * FALADO que só estourou o tempo ganhava uma ficha só por quadros, com o selo "sem fala", e o `transcrever` nunca mais o lia.
     */
    falhaDeInfraEm: timestamp("falha_de_infra_em", { withTimezone: true }),
    /**
     * M4/P2b, item 0e: o download ou a leitura falhou no caminho sem fala (`extrair-sem-fala.ts`);
     * preenchida com "agora + 7 dias", mesmo raciocínio de `proximaTentativaTranscricao`. Sem isto,
     * o mesmo vídeo que sempre falha (um link morto, por exemplo) ocupava vaga do teto diário em
     * toda rodada, achado em produção em 30/09 no setor da Overtake (7 das 15 vagas, três rodadas
     * seguidas).
     */
    proximaTentativaSemFala: timestamp("proxima_tentativa_sem_fala", { withTimezone: true }),
    /**
     * M4, item 1: `true` quando a análise veio do caminho sem fala (`extrair-sem-fala`, quadros e
     * legenda, sem transcrição); `false` quando veio do caminho normal (`extrair`, `extrair-agora`,
     * `extrair-coleta`, com transcrição). Nulo no que já estava analisado antes desta coluna existir
     * (conta como falado: é a leitura de longe mais comum). Usado para sugerir o estilo do roteiro
     * pela evidência (`sugerirEstiloPelaEvidencia`) e para a etiqueta "sem fala" em Referências.
     */
    semFala: boolean("sem_fala"),
    /** titulo + descricao + transcricao + analise.assunto, para busca de evidencia. */
    busca: tsvector("busca").generatedAlwaysAs(
      sql`to_tsvector('portuguese', coalesce(titulo, '') || ' ' || coalesce(descricao, '') || ' ' || coalesce(transcricao, '') || ' ' || coalesce(analise ->> 'assunto', ''))`,
    ),
    /**
     * E17 parte 1 (refeita em 23/10/2026): a busca por significado com o que o Postgres já traz. Título, assunto e os primeiros 1.500 caracteres da transcrição,
     * sem acento e com radical em português ("sofá" acha "sofas", "dente" acha "dentes"). `f_unaccent` é a versão imutável do `unaccent`, criada na migração
     * (a original é `stable`, e coluna gerada só aceita função imutável). Só é lida com `BUSCA_POR_SIGNIFICADO=1`, para ordenar os candidatos do modelo barato; a `busca` de sempre não muda. Sem índice GIN de propósito: a consulta lê o conjunto elegível inteiro do setor (já cortado por setor, janela e piso), então nenhum índice de texto seria usado.
     */
    buscaSemAcento: tsvector("busca_sem_acento").generatedAlwaysAs(
      sql`to_tsvector('portuguese', f_unaccent(coalesce(titulo, '') || ' ' || coalesce(analise ->> 'assunto', '') || ' ' || left(coalesce(transcricao, ''), 1500)))`,
    ),
    /** E17 parte 1: título e assunto, minúsculos e sem acento, para o `pg_trgm` achar grafia parecida ("dente" e "dental"). Curto de propósito: trigrama sobre transcrição inteira pesa. */
    textoCurto: text("texto_curto").generatedAlwaysAs(
      sql`lower(f_unaccent(coalesce(titulo, '') || ' ' || coalesce(analise ->> 'assunto', '')))`,
    ),
    /**
     * "coleta" veio do Apify ou da YouTube Data API, "seed" e exemplo de
     * desenvolvimento, "curadoria" foi posto pela equipe, "meta" veio da
     * Business Discovery ou da Hashtag Search da Meta (E6 parte 3, segunda
     * rodada, item 2).
     */
    origem: text("origem")
      .$type<"coleta" | "seed" | "curadoria" | "meta">()
      .notNull()
      .default("coleta"),
    /**
     * Video da Hashtag Search da Meta (E6 parte 3, segunda rodada, item 3):
     * `contaId` fica nulo (a Hashtag Search nunca devolve a conta dona).
     * Nunca recebe mediana nem multiplo (nao ha conta para comparar); so
     * serve de sinal de assunto para o tema do dia, via a transcricao e a
     * extracao, como qualquer outro video.
     */
    semDono: boolean("sem_dono").notNull().default(false),
    /**
     * Execucao de job que trouxe este video (E6 parte 3, terceira rodada,
     * item 5): so preenchida na insercao (nunca no ON CONFLICT DO UPDATE de
     * `upsertVideo`), nula para todo video que ja existia antes desta
     * coluna. E como o admin de jobs calcula, por execucao de coleta paga,
     * quantos dos resultados novos viraram fora da curva (a "taxa de
     * acerto" da rodada).
     */
    execucaoId: integer("execucao_id").references(() => execucoesJob.id),
    /**
     * Endereço de mídia direto (CDN) que a Business Discovery da Meta
     * devolve, quando devolve (V2a, item 3): `transcrever` e
     * `analisar-visual` baixam por ele em vez do `yt-dlp` contra a página
     * do Instagram, sem precisar do extrator específico da plataforma.
     * Expira (a Meta não documenta em quanto tempo); `midiaUrlEm` é quando
     * foi lida, para só usar a url enquanto ainda está fresca.
     */
    midiaUrl: text("midia_url"),
    midiaUrlEm: timestamp("midia_url_em", { withTimezone: true }),
    /**
     * Quando a leitura de verdade aconteceu (ajuste 1 da revisão do PR #45,
     * V2a): `transcrever` (e o `meta-hashtags`, que transcreve na hora) grava
     * `transcritoEm` no sucesso, `analisar-visual` grava `analiseVisualEm`.
     * `atualizadoEm` não serve para isso: `upsertVideo` grava em toda
     * recoleta, e a coleta recolhe mais de mil vídeos por dia (medido em
     * produção em 19/09: 77 "transcritos hoje" contra 8 transcrições de
     * verdade). `upsertVideo` nunca toca nestas duas. Nulas para tudo que
     * já existia antes da migração 0023: não há como saber quando foi lido.
     */
    transcritoEm: timestamp("transcrito_em", { withTimezone: true }),
    analiseVisualEm: timestamp("analise_visual_em", { withTimezone: true }),
    /**
     * E28: o que o público disse nos comentários deste vídeo (a quarta camada de análise, só dos vídeos mais vistos da semana de
     * cada setor, só do YouTube: a API da Meta não devolve o texto dos comentários de vídeo de outra conta). `comentariosColetadosEm`
     * é de quando a leitura foi tentada: preenchida também quando os comentários estão desligados ou não vieram, para o mesmo vídeo
     * não gastar cota toda semana. `comentariosAnalise` fica nula nesse caso.
     */
    comentariosAnalise: jsonb("comentarios_analise").$type<ComentariosAnalise>(),
    comentariosColetadosEm: timestamp("comentarios_coletados_em", { withTimezone: true }),
    /**
     * Hotfix de 22/10/2026 (vozes do público): a conferência barata "este vídeo é do setor?", feita só para o vídeo que ainda não tem a
     * análise com `pertenceAoNicho` (a coleta por termo e hashtag traz vídeo de outro assunto para o setor, e a análise só roda em 30 a
     * 50 vídeos por dia). Guardada para o mesmo vídeo não ser perguntado de novo; vídeo marcado como fora do setor não tem os comentários lidos.
     */
    conferenciaSetor: jsonb("conferencia_setor").$type<ConferenciaDoSetor>(),
    /**
     * Idioma do video (V2b, item 1, escopo 5.11: o Brasil primeiro), nulo
     * quando nao da para saber. Detectado por codigo na coleta a partir do
     * titulo e da descricao (`detectarIdioma`, `src/config/idioma.ts`) e
     * sobrescrito pela extracao em lote, que le a transcricao inteira
     * (item 3, mais confiavel que titulo/descricao). Valores: "pt", "en",
     * "es", "outro" (alfabeto nao latino ou idioma nao reconhecido).
     */
    idioma: text("idioma"),
    /**
     * Achado 3 da revisao do motor (01/10/2026): `true` quando `idioma` veio da fala de verdade
     * (a Groq ou a legenda do YouTube detectaram, `transcrever.ts`), nao so do titulo/descricao
     * nem do palpite da extracao a partir de um texto que pode ter saido forcado no idioma errado.
     * `aplicarResultadoExtracao` nao sobrescreve `idioma` quando isto e verdadeiro: a extracao lendo
     * a transcricao ja correta so repetiria o mesmo palpite, com mais chance de errar num texto
     * curto do que a deteccao da propria Groq.
     */
    idiomaConfirmado: boolean("idioma_confirmado").notNull().default(false),
    /**
     * O tipo de abertura deste vídeo (V4, escopo 5.12, item 5), gravado pela
     * extração em lote a partir do gancho e do formato (`extrair-coleta.ts`).
     * Nulo em todo vídeo extraído antes desta coluna existir, até
     * `scripts/preencher-tipo-abertura.ts` rodar (item 2). É o que
     * `escolherTipoAbertura` (`servicos/roteiro.ts`) lê para decidir a
     * abertura do próximo roteiro sem repetir os últimos 5 do cliente.
     */
    tipoAbertura: text("tipo_abertura").$type<TipoAbertura>(),
    /**
     * H4, item 2 (achado do Gustavo em produção em 01/10, o caso do roteiro 12): o que a
     * extração classificou este vídeo como, e se ele serve de modelo de estrutura para um
     * roteiro. `serveDeModelo` é falso para "recorte" e "meme": continuam contando como sinal
     * de assunto para o tema do dia, nunca como modelo de roteiro nem como "de onde veio"
     * (`evidenciaParaRoteiro`, `pesquisa.ts`, filtra por esta coluna; `evidenciaParaTema` não
     * filtra, o sinal de assunto continua valendo para qualquer tipo). Colunas próprias, não só
     * dentro de `analise`, para o filtro valer em SQL. Nulas em todo vídeo analisado antes
     * delas existirem, até a reclassificação em lote rodar (`scripts/reclassificar-tipo-conteudo.ts`);
     * nulo não exclui da evidência do roteiro, só `false` explícito exclui.
     */
    tipoConteudo: text("tipo_conteudo").$type<TipoConteudo>(),
    serveDeModelo: boolean("serve_de_modelo"),
    /**
     * E44 PR 1: o formato do vídeo pela lista fechada do estudo (`config/formatos.ts`: as treze chaves do cliente mais os valores que nunca servem de modelo),
     * gravado pela extração. Nulo em todo vídeo analisado antes dele existir, até a reclassificação em lote rodar (`scripts/reclassificar-formato.ts`); nulo
     * passa como antes (o corte da H4). O `analise.formato` de cinco valores e o `tipo_conteudo` continuam gravados até o PR 2.
     */
    formatoCatalogo: text("formato_catalogo"),
    /** E49 PR 2: "para que o vídeo parece feito" (as cinco fichas, `config/fichas.ts`), lido pela extração; nulo até ser classificado (valor fora da lista também vira nulo). */
    fichaCatalogo: text("ficha_catalogo").$type<Ficha>(),
    /**
     * E49 PR 2 (ajuste da revisão): quando a extração tentou ler o tipo e a ficha pela última vez. Um vídeo cujo valor o modelo devolveu nulo não volta a ser
     * candidato da reclassificação por 30 dias (sem isso pagaria a extração em toda rodada); nulo é "nunca tentado".
     */
    formatoTentadoEm: timestamp("formato_tentado_em", { withTimezone: true }),
    fichaTentadaEm: timestamp("ficha_tentada_em", { withTimezone: true }),
    /**
     * A miniatura do vídeo (V9d, item 0b, migração 0033): o cartão de
     * Referências não tinha prévia nenhuma (lacuna do PR #52), e o Gustavo
     * leu isso como "não aparece a prévia". YouTube monta a url por código
     * (`https://i.ytimg.com/vi/<id>/hqdefault.jpg`, sem chamada nova, nunca
     * gravada aqui); Instagram guarda o `thumbnail_url` que a Business
     * Discovery já devolve; TikTok, a capa que o Apify devolve (suspenso
     * desde 09/09). A Meta expira link de mídia; se o `<img>` falhar no
     * cliente, o cartão volta ao retângulo neutro, nunca quebrado.
     */
    capaUrl: text("capa_url"),
    coletadoEm: timestamp("coletado_em", { withTimezone: true }).notNull().defaultNow(),
    atualizadoEm: timestamp("atualizado_em", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("videos_plataforma_id_externo").on(t.plataforma, t.idExterno),
    index("videos_nicho_publicado").on(t.nichoId, t.publicadoEm),
    index("videos_nicho_fora_da_curva").on(t.nichoId, t.foraDaCurva),
    index("videos_busca_idx").using("gin", t.busca),
    /** Janela de 90 dias por conta, usada pelo job `pontuar` (etapa 7). */
    index("videos_conta_publicado").on(t.contaId, t.publicadoEm),
    /** Consulta "subindo hoje" (etapa 7, src/servicos/pesquisa.ts). */
    index("videos_nicho_velocidade_relativa").on(t.nichoId, t.velocidadeRelativa),
    /** Taxa de acerto por execucao (E6 parte 3, terceira rodada, item 5). */
    index("videos_execucao_id").on(t.execucaoId),
    /** Proporcao 70/30 por nicho (V2b, item 6): filtra por idioma dentro do nicho. */
    index("videos_nicho_idioma").on(t.nichoId, t.idioma),
    /**
     * R2b, item 1: o segmento "Todos" ordena por views sem o corte do piso nem do múltiplo, então
     * pode varrer um volume bem maior que "Fora da curva"; sem este índice, `ordem: "views"` cairia
     * no mesmo plano de `videos_nicho_publicado` (ordena por data, teria que reordenar tudo em
     * memória). `foraDaCurva` e `velocidadeRelativa` já tinham índice próprio; só `views` faltava.
     */
    index("videos_nicho_views").on(t.nichoId, t.views),
    // E44 PR 1: o filtro por formato ligado da marca (`formato_catalogo`).
    index("videos_nicho_formato").on(t.nichoId, t.formatoCatalogo),
    // E49 PR 2: os exemplos por ficha do Criar e o filtro "Parece feito para" das Referências.
    index("videos_nicho_ficha").on(t.nichoId, t.fichaCatalogo),
    // E46 PR 3: o Início e as Rotinas contam o que o dia coletou, transcreveu e analisou.
    index("videos_coletado_em").on(t.coletadoEm),
    index("videos_transcrito_em").on(t.transcritoEm),
    index("videos_analise_visual_em").on(t.analiseVisualEm),
  ],
);

/**
 * E28: os comentários que o público deixou num vídeo muito visto do setor (só texto, curtidas e data). **Nunca** quem escreveu: nem
 * nome, nem foto, nem endereço de perfil, nem o id do autor; o texto sai limpo de @, de endereço e de e-mail antes de gravar
 * (`lib/comentarios.ts`). É conteúdo público, mas o produto guarda o padrão, não a pessoa. `idExterno` é o id do comentário na
 * plataforma, só para não gravar o mesmo duas vezes.
 */
export const comentariosVideo = pgTable(
  "comentarios_video",
  {
    id: id(),
    videoId: integer("video_id")
      .notNull()
      .references(() => videos.id, { onDelete: "cascade" }),
    idExterno: text("id_externo").notNull(),
    texto: text("texto").notNull(),
    curtidas: integer("curtidas").notNull().default(0),
    publicadoEm: timestamp("publicado_em", { withTimezone: true }),
    coletadoEm: timestamp("coletado_em", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex("comentarios_video_unico").on(t.videoId, t.idExterno)],
);
export type ComentarioVideo = typeof comentariosVideo.$inferSelect;

/** E54: um dado achado pela pesquisa na hora, já conferido por código (fonte da lista, citação, números no trecho, data). */
export type AchadoDaPesquisa = {
  /** 1, 2, 3... dentro da pesquisa: o que a pessoa marca e o que o roteiro cita. */
  id: number;
  /** A afirmação, uma frase nossa, que a citação sustenta. */
  texto: string;
  /** "IBGE", "G1": quem publicou (da lista curada, nunca o que o modelo disse). */
  fonteNome: string;
  fonteTipo: "oficial" | "imprensa";
  url: string;
  /** O título da página, como a ferramenta devolveu. */
  titulo: string | null;
  /** A data da página (AAAA-MM-DD) quando a ferramenta a deu e deu para ler; nula sem data. */
  dataDaPagina: string | null;
  /** A data como a ferramenta devolveu, para a pessoa ver o que não deu para ler. */
  dataTexto: string | null;
  /** Mais velho que `pesquisaNaHoraDadoAntigoMeses`: aparece marcado como antigo, e o roteiro só o usa se a pessoa marcar. */
  antigo: boolean;
  /** O trecho literal da página que sustenta o dado (`cited_text`, até 150 caracteres). */
  citacao: string;
};

/** E54: o que a conferência da premissa achou. `nao_confere` só existe com pelo menos um dado que o sustente. */
export type PremissaDaPesquisa = {
  situacao: "sem_premissa" | "confere" | "nao_confere";
  /** "O que você escreveu não bate com as fontes: ..." (só em `nao_confere`). */
  aviso: string | null;
  /** O ângulo que fica de pé com o que as fontes dizem (só em `nao_confere`). */
  anguloSugerido: string | null;
  /** Os dados (`AchadoDaPesquisa.id`) que sustentam o aviso. */
  achadoIds: number[];
};

/** E54: a pergunta, em uma frase, que a pesquisa faz quando falta a posição da pessoa sobre o tema (nunca inventar a opinião dela). */
export type PerguntaDePosicao = { pergunta: string; opcoes: string[] };

/**
 * E54 (parte 3): para onde a pesquisa leva quando a pessoa marca os dados e escreve. O pedido que a pessoa estava fazendo fica guardado AQUI (no servidor), para o "Voltar depois" funcionar
 * em outro aparelho e para a tela da pesquisa não depender do que o navegador lembra. `objetivo` é o Tema livre (a próxima tela é a do objetivo, com o tema e o que veio preso a ele);
 * `momento` é "Contar o momento" e "Gravar agora" (a tela da pesquisa escreve o roteiro com o que a pessoa contou).
 */
export type DestinoDaPesquisa =
  | { tipo: "objetivo"; consulta: { livre: string; data?: string; noticiaId?: string; noticiaAssuntoId?: string; alta?: string; pergunta?: string } }
  | {
      tipo: "momento";
      dados: {
        onde: string;
        oQueEstaAcontecendo: string;
        oQueDaParaMostrar: string;
        objetivo: Objetivo;
        ficha?: string;
        formato?: string;
        estilo?: string;
        marcaId?: number;
        transcricao?: string;
        objetivoDoVideo?: string;
        quemAparece?: string;
        data?: string;
        momentoDoDia?: string;
      };
    };

/** `pesquisando` está na fila; `executando` foi reivindicada por um worker (uma segunda execução não paga de novo). */
export type StatusDaPesquisa = "pesquisando" | "executando" | "pronta" | "sem_achados" | "erro";

/**
 * E54: uma pesquisa na hora, pedida pela pessoa para um vídeo só ("Pesquisar antes de escrever"): a ferramenta de busca na web da
 * Anthropic, só nas fontes da lista curada, no modelo barato. Os dados voltam conferidos por código e a pessoa marca os que usa; só
 * esses entram como fonte do roteiro (parte 2). É a única parte do produto em que o roteiro não nasce só do banco, por isso opcional,
 * pedida e aprovada pela pessoa, com teto por pesquisa e por marca por dia.
 */
export const pesquisasNaHora = pgTable(
  "pesquisas_na_hora",
  {
    id: id(),
    clienteId: integer("cliente_id")
      .notNull()
      .references(() => clientes.id, { onDelete: "cascade" }),
    /** O que a pessoa pediu para pesquisar, como escreveu. */
    pedido: text("pedido").notNull(),
    /** O assunto do vídeo (o tema livre, o momento), com a premissa da pessoa dentro; é o que a conferência compara com os dados. */
    tema: text("tema"),
    profundidade: text("profundidade").$type<"normal" | "aprofundada">().notNull().default("normal"),
    status: text("status").$type<StatusDaPesquisa>().notNull().default("pesquisando"),
    achados: jsonb("achados").$type<AchadoDaPesquisa[]>().notNull().default([]),
    /** Os `AchadoDaPesquisa.id` que a pessoa marcou para o roteiro. */
    selecionados: jsonb("selecionados").$type<number[]>().notNull().default([]),
    premissa: jsonb("premissa").$type<PremissaDaPesquisa>(),
    perguntaDePosicao: jsonb("pergunta_de_posicao").$type<PerguntaDePosicao>(),
    /** A resposta da pessoa à pergunta de posição (a opção que ela marcou ou o que ela escreveu). */
    posicaoDaPessoa: text("posicao_da_pessoa"),
    /** O que a pessoa decidiu diante de "as fontes dizem outra coisa". */
    decisaoDaPremissa: text("decisao_da_premissa").$type<"fontes" | "mudar" | "manter">(),
    /** Buscas que a ferramenta fez de verdade (`usage.server_tool_use.web_search_requests`). */
    buscas: integer("buscas").notNull().default(0),
    custoUsd: numeric("custo_usd", { precision: 10, scale: 6 }).notNull().default("0"),
    /** Em língua de gente, quando a pesquisa não deu dado ou não terminou. */
    motivo: text("motivo"),
    /** E54 (parte 3): para onde a pesquisa leva depois de marcar os dados (ver `DestinoDaPesquisa`). Nulo nas pesquisas pedidas só pelo motor (parte 1). */
    destino: jsonb("destino").$type<DestinoDaPesquisa>(),
    /** E54 (parte 3): quando a pessoa marcou os dados e seguiu para escrever. Pesquisa pronta e ainda sem isto é "pronta para ver" no Criar. */
    confirmadaEm: timestamp("confirmada_em", { withTimezone: true }),
    criadoEm: timestamp("criado_em", { withTimezone: true }).notNull().defaultNow(),
    terminadoEm: timestamp("terminado_em", { withTimezone: true }),
  },
  (t) => [index("pesquisas_na_hora_cliente").on(t.clienteId, t.criadoEm)],
);
export type PesquisaNaHora = typeof pesquisasNaHora.$inferSelect;

export const noticias = pgTable("noticias", {
  id: id(),
  nichoId: integer("nicho_id").references(() => nichos.id),
  titulo: text("titulo").notNull(),
  url: text("url").notNull().unique(),
  fonte: text("fonte"),
  publicadoEm: timestamp("publicado_em", { withTimezone: true }),
  resumo: text("resumo"),
  relevante: boolean("relevante"),
  /** Angulo sugerido para virar roteiro ("saiu hoje que X, explique o que muda para o seu cliente") */
  angulo: text("angulo"),
  /** E53 (foto do setor): a foto do veículo, só do que o RSS direto do portal traz (a notícia do Google News não tem foto, o link é um redirecionador), e o crédito ("Foto: G1"). Nulos sem foto. */
  imagemUrl: text("imagem_url"),
  imagemCredito: text("imagem_credito"),
  coletadoEm: timestamp("coletado_em", { withTimezone: true }).notNull().defaultNow(),
});

/** Coluna bytea para a foto da matéria (Drizzle não tem um tipo pronto para ela). */
const byteaDaFotoDaMateria = customType<{ data: Buffer }>({
  dataType() {
    return "bytea";
  },
});

/**
 * A foto da matéria guardada do nosso lado (fix de 22/10/2026, Notícias). O Google News não traz foto no RSS; o job `filtrar-noticias` resolve o link dele até a página do veículo, lê o
 * `og:image` (ou o `twitter:image`) e baixa a foto UMA vez, só das notícias que o filtro marcou como relevantes e que a capa ainda mostra. Uma linha por notícia: `guardada` com os bytes como
 * vieram (teto de 1,5 MB, só JPEG, PNG ou WebP, conferidos pelos bytes e não pelo cabeçalho), ou `sem_foto` quando a página não deu foto que servisse (o job tenta de novo no máximo uma vez, por
 * rede passageira). O crédito é o `noticias.imagem_credito` ("Foto: G1"). Foto de matéria é dado público do veículo, igual para todas as marcas; a rota `/api/imagem-noticia/<noticiaId>`
 * só serve a quem está logado e é do setor da notícia. Apaga sozinha 14 dias depois.
 */
export type SituacaoDaFotoDaMateria = "guardada" | "sem_foto";

export const imagensNoticia = pgTable("imagens_noticia", {
  noticiaId: integer("noticia_id")
    .primaryKey()
    .references(() => noticias.id, { onDelete: "cascade" }),
  situacao: text("situacao").$type<SituacaoDaFotoDaMateria>().notNull(),
  /** "image/jpeg", "image/png" ou "image/webp", pelos bytes; nulo em `sem_foto`. */
  tipo: text("tipo"),
  bytes: byteaDaFotoDaMateria("bytes"),
  /** O endereço da foto na página do veículo (para depurar), quando achou. */
  origem: text("origem"),
  tentativas: integer("tentativas").notNull().default(1),
  tentouEm: timestamp("tentou_em", { withTimezone: true }).notNull().defaultNow(),
  criadoEm: criadoEm(),
});
export type ImagemNoticia = typeof imagensNoticia.$inferSelect;

/**
 * E53, assuntos que eu acompanho: até cinco por marca (texto livre mais os termos que a pessoa deu), acompanhados todo dia pelas notícias, nunca por vídeo. O sistema nunca sugere
 * assunto sozinho. Some sozinho depois de 30 dias sem a pessoa abrir uma notícia dele (`ultimoAbertoEm`, ou `criadoEm` se nunca abriu), a não ser que esteja fixado.
 */
export const assuntosDaMarca = pgTable(
  "assuntos_da_marca",
  {
    id: id(),
    clienteId: integer("cliente_id")
      .notNull()
      .references(() => clientes.id, { onDelete: "cascade" }),
    /** O que a pessoa escreveu ("política", "eleição 2026"). */
    texto: text("texto").notNull(),
    /** O que casa com uma notícia: o texto e os termos dados, todos comparados sem acento e sem maiúscula. */
    termos: jsonb("termos").$type<string[]>().notNull().default([]),
    fixado: boolean("fixado").notNull().default(false),
    ativo: boolean("ativo").notNull().default(true),
    criadoEm: criadoEm(),
    ultimoAbertoEm: timestamp("ultimo_aberto_em", { withTimezone: true }),
    /** Quando o assunto saiu sozinho por falta de uso (nulo: ainda ativo ou tirado à mão). */
    expiradoEm: timestamp("expirado_em", { withTimezone: true }),
  },
  (t) => [
    index("assuntos_da_marca_cliente").on(t.clienteId, t.ativo),
    // Um assunto ativo por texto (sem diferença de maiúscula) em cada marca: o que a tela confere, o banco garante.
    uniqueIndex("assuntos_da_marca_texto_unico").on(t.clienteId, sql`lower(${t.texto})`).where(sql`${t.ativo}`),
  ],
);
export type AssuntoDaMarca = typeof assuntosDaMarca.$inferSelect;

/**
 * Melhoria da E53 (23/10/2026): as palavras de busca que o modelo barato sugeriu para um assunto que não está no catálogo ("sugerir palavras" na folha dos assuntos), guardadas pelo texto
 * do assunto (sem acento, sem maiúscula) para a mesma pergunta não custar duas vezes, de nenhuma marca. Só palavras de busca de um assunto, nunca dado de uma marca. Vale 90 dias.
 */
export const sugestoesDePalavras = pgTable(
  "sugestoes_de_palavras",
  {
    id: id(),
    /** O assunto como a pessoa escreveu, sem acento, sem maiúscula e com os espaços juntos (`normalizarTexto`). */
    chave: text("chave").notNull(),
    palavras: jsonb("palavras").$type<string[]>().notNull(),
    criadoEm: criadoEm(),
  },
  (t) => [uniqueIndex("sugestoes_de_palavras_chave").on(t.chave)],
);
export type SugestaoDePalavras = typeof sugestoesDePalavras.$inferSelect;

/**
 * E53 (parte 3): a notícia de um assunto da marca que deu origem a um roteiro ("Criar roteiro com esta notícia" na capa), guardada como cópia no roteiro: o título, o veículo, o link e o dia. Sem
 * chave estrangeira de propósito: tirar o assunto ou ele expirar só o marca como inativo (a linha da notícia fica), mas excluir a marca apaga tudo em cascata e uma limpeza futura de notícias
 * antigas também apagaria, e o "De onde veio" do roteiro não pode sumir junto. (A do setor tem a chave `roteiros.noticia_id`, que o setor mantém.)
 */
export type NoticiaDeOrigemGuardada = { id: number; titulo: string; veiculo: string; url: string | null; publicadoEm: string | null };

/**
 * E28 (parte 3): a pergunta (ou reclamação, ou pedido) do público a que um roteiro responde, como a vimos quando a pessoa a prendeu ao Tema livre ("Responder em vídeo"): a frase, o tipo,
 * quantos comentários, de que plataformas e o dia em que foi lida. Cópia de propósito (as vozes do setor mudam toda semana): o roteiro reescrito e o "De onde veio" continuam com a pergunta que
 * a motivou.
 */
export type PerguntaDeOrigemGuardada = {
  chave: string;
  tipo: "duvida" | "objecao" | "pedido";
  texto: string;
  vezes: number;
  plataformas: Plataforma[];
  /** O dia da leitura (ISO), de `nichos.vozes_em`. */
  lidaEm: string;
};

/**
 * E54 (parte 2): a pesquisa na hora de que um roteiro nasceu, como a pessoa a aprovou: os dados que ela MARCOU (cada um com fonte, data da
 * página, trecho e link), a posição dela, o que decidiu diante do aviso de premissa e o dia da pesquisa. Cópia de propósito, como a pergunta
 * do público: o roteiro reescrito, o "Gerar outra" e o "Fontes" do roteiro continuam com o que a pessoa aprovou, mesmo que a pesquisa seja
 * refeita. Dado de terceiros: entra no roteiro sempre como dado datado com a fonte, nunca como prova de viralizar nem como fato do setor.
 */
export type PesquisaDeOrigemGuardada = {
  pesquisaId: number;
  /** Os dados marcados, na ordem da pesquisa (com o `id` que o roteiro cita em `entregaDaPesquisa.fontes`). */
  dados: AchadoDaPesquisa[];
  /** A resposta da pessoa à "uma pergunta antes de escrever"; nula quando a pesquisa não perguntou. */
  posicaoDaPessoa: string | null;
  /** O que a pessoa decidiu diante de "as fontes dizem outra coisa"; nulo quando não houve aviso. */
  decisaoDaPremissa: "fontes" | "mudar" | "manter" | null;
  /** O aviso da premissa (só quando houve), para o "Atenção" do roteiro quando a pessoa seguiu com o que escreveu. */
  avisoDaPremissa: string | null;
  /** O dia da pesquisa (ISO). */
  pesquisadaEm: string;
};

/**
 * E54 (parte 2): o que o roteiro entrega ALÉM da fala quando nasceu de uma pesquisa (o método do Gustavo para responder o assunto do dia):
 * três opções de gancho (a primeira é a recomendada), as objeções que PODEM aparecer (nunca "vão dizer": é uma lista de objeções prováveis,
 * a partir dos dados e das vozes do setor), os dados usados (os ids de `PesquisaDeOrigemGuardada.dados`, de onde sai "Fontes" com nome e
 * link) e o "Atenção" (o que a pessoa confere ou decide antes de postar; parte escrita por código: dado antigo, premissa mantida, saúde,
 * preço, política).
 */
export type EntregaDaPesquisa = {
  ganchos: { texto: string; recomendado: boolean }[];
  oQueVaoTeResponder: { objecao: string; resposta: string }[];
  fontes: number[];
  atencao: string[];
};

/**
 * E53: a notícia de um assunto. NUNCA o texto da matéria: o título, o veículo, a hora, o link para o original, a foto do veículo com o crédito (do RSS ou do `og:image` da página) e o resumo
 * NOSSO de duas linhas. Uma por assunto e por endereço.
 */
export const noticiasDoAssunto = pgTable(
  "noticias_do_assunto",
  {
    id: id(),
    assuntoId: integer("assunto_id")
      .notNull()
      .references(() => assuntosDaMarca.id, { onDelete: "cascade" }),
    titulo: text("titulo").notNull(),
    veiculo: text("veiculo").notNull(),
    url: text("url").notNull(),
    publicadoEm: timestamp("publicado_em", { withTimezone: true }),
    imagemUrl: text("imagem_url"),
    /** "Foto: G1" (o veículo da notícia, nunca a nossa). */
    imagemCredito: text("imagem_credito"),
    /** O resumo nosso, em duas linhas, escrito pelo modelo barato a partir do título e do trecho que o próprio feed oferece. */
    resumoNosso: text("resumo_nosso"),
    /** De onde veio: o RSS direto do veículo ou a busca do Google News. */
    origem: text("origem").$type<"rss" | "google">().notNull(),
    coletadoEm: timestamp("coletado_em", { withTimezone: true }).notNull().defaultNow(),
    /** A pessoa abriu esta notícia (mantém o assunto vivo). */
    abertaEm: timestamp("aberta_em", { withTimezone: true }),
  },
  (t) => [uniqueIndex("noticias_do_assunto_url").on(t.assuntoId, t.url), index("noticias_do_assunto_recentes").on(t.assuntoId, t.publicadoEm)],
);
export type NoticiaDoAssunto = typeof noticiasDoAssunto.$inferSelect;

export type ModeloNicho = {
  resumo: string;
  ganchos: { tipo: string; exemplo: string; frequencia: string }[];
  /**
   * M5b, achado 4 da revisão do motor (01/10/2026): percentis 25 a 75 da duração dos vídeos de
   * referência, calculados por SQL (`faixaDeDuracao`, `jobs/modelo-nicho.ts`), não mais inventados
   * pelo modelo (o schema exigia o campo, a entrada não tinha a duração de nenhum vídeo). Nulo
   * quando nenhum vídeo da evidência tem `duracaoS` gravado (comum em setor majoritariamente
   * Instagram, que não traz duração do ator).
   */
  duracaoTipicaS: { min: number; max: number } | null;
  estruturas: string[];
  fechamentos: string[];
  chamadasFinais: string[];
  formatos: { formato: string; participacao: string }[];
  edicao: {
    textoNaTela: string;
    ritmoDeCorte: string;
    recursos: string[];
    audio: string | null;
  };
  assuntosQuentes: string[];
  baseadoEm: number;
  /**
   * Quantos dos `baseadoEm` vídeos estão de fato fora da curva (etapa 10,
   * ajuste da revisão da etapa 9): `baseadoEm` pode incluir um complemento
   * abaixo do limiar para não modelar com pouca evidência (mínimo 10),
   * `acimaDoLimiar` diz quantos vieram da evidência forte de verdade.
   */
  acimaDoLimiar: number;
};

/**
 * Audio da semana (etapa 9, decisao 3 do PROXIMO.md): calculado por
 * matematica pura em `videos.audio` (so TikTok e Instagram), antes de
 * chamar a IA, nao gerado pelo modelo.
 */
export type AudioDaSemana = {
  nome: string | null;
  autor: string | null;
  contagem: number;
  videoExemploId: number;
};

export const modelosNicho = pgTable("modelos_nicho", {
  id: id(),
  nichoId: integer("nicho_id")
    .notNull()
    .references(() => nichos.id),
  semana: date("semana").notNull(),
  modelo: jsonb("modelo").$type<ModeloNicho>().notNull(),
  audiosDaSemana: jsonb("audios_da_semana").$type<AudioDaSemana[]>().notNull().default([]),
  criadoEm: criadoEm(),
});

export type TemaDoDia = {
  titulo: string;
  descricao: string;
  porQue: string;
  /** ids de videos que sustentam o tema (evidencia) */
  evidencias: number[];
  /**
   * ids de noticias que sustentam o tema (correcao do dia 1 da etapa 14,
   * `PROXIMO.md`): opcional porque nao ha linha em `temas_dia` de producao
   * com este campo; le como `[]` quando ausente.
   */
  evidenciasNoticias?: number[];
  /** objetivo que o tema puxa mais: alcance, engajamento ou conversao (taxonomia interna, escopo 4.3) */
  puxaPara: "alcance" | "engajamento" | "conversao";
  /**
   * E28: a pergunta (ou reclamação, ou pedido) do público que o tema responde, nascida dos comentários de vídeos do YouTube do setor.
   * Guardada como a vimos na hora (a frase, quantos comentários, de que plataformas), com a chave para achar a voz de novo; o tema
   * continua com a prova de vídeo de sempre. Opcional: temas de antes e setores sem vozes não têm.
   */
  perguntaDoPublico?: {
    chave: string;
    tipo: "duvida" | "objecao" | "pedido";
    texto: string;
    vezes: number;
    plataformas: Plataforma[];
  };
  /**
   * E55: o tema "do momento", nascido de um assunto em alta no Brasil (`tendencias_brasil`). É para o mesmo dia: só vale enquanto o assunto continua na lista do que está em alta, some do Hoje e
   * do Criar quando sai, e não vai para outro dia. Guarda de onde veio (o assunto, as palavras dele e a fonte) para conferir se ele ainda vale.
   */
  doMomento?: {
    chave: string;
    assunto: string;
    termos: string[];
    /** "Em alta no Google no Brasil" ou "Em alta no YouTube no Brasil", para a tela citar a fonte. */
    fonte: string;
    url: string | null;
    /** A rodada de tendências (ISO) de onde o tema nasceu. */
    coletadaEm: string;
    /** O encaixe com o setor, de 0 a 10, que o modelo deu e passou do mínimo. */
    encaixe: number;
  };
  /**
   * E61 PR 2: o tema é do setor em geral, não do foco da conta. Só existe na linha de `temas_dia_conta`: quando o foco da conta não achou vídeo de prova que feche os três temas do dia, o que falta vem
   * dos temas do setor (copiados, com este selo) e a tela diz isso em uma frase. Nunca é gravado em `temas_dia`.
   */
  doSetor?: true;
};

/**
 * E55 PR 2: o que o roteiro guarda do assunto em alta de onde nasceu (a cópia do `doMomento` do tema, sem o encaixe, no instante de criar). O tema some de `temas_dia` quando o assunto sai da
 * lista, então só o roteiro lembra: é daqui que vêm o selo "Assunto do momento", o "já passou", o selo do Histórico, a recusa de mudar de dia e o pedido de "mais fácil de gravar hoje" na reescrita.
 */
export type TemaDoMomentoGuardado = Pick<NonNullable<TemaDoDia["doMomento"]>, "chave" | "assunto" | "termos" | "fonte" | "url" | "coletadaEm"> & {
  /** O "por que este assunto serve a este setor hoje" que o modelo escreveu para o tema; fica para o "De onde veio" do roteiro depois que o tema some. Nulo no tema livre (a ligação é a que a pessoa escreveu). */
  ligacao?: string | null;
};

export const temasDia = pgTable(
  "temas_dia",
  {
    id: id(),
    nichoId: integer("nicho_id")
      .notNull()
      .references(() => nichos.id),
    data: date("data").notNull(),
    /**
     * M5b, item 3: `[]` quando o setor tentou hoje e ficou sem prova (nunca sobrescreve uma linha
     * com tema de verdade; `temas-do-dia.ts` confere antes de gravar). Não é "sem tentativa", é "já
     * tentou, sem sucesso".
     */
    temas: jsonb("temas").$type<TemaDoDia[]>().notNull(),
    /**
     * M5b, item 3: quantos vídeos (subindo hoje mais sem dono) havia na última tentativa sem
     * prova; nulo quando `temas` tem conteúdo de verdade (a contagem só importa para decidir se
     * vale tentar de novo). Evita que cada análise nova dispare outra rodada no modelo forte sem
     * ter chegado evidência nenhuma a mais desde a última tentativa.
     */
    candidatosNaUltimaTentativa: integer("candidatos_na_ultima_tentativa"),
    /**
     * Hotfix de 23/10/2026 (os temas de hoje só vinham 1): o id da notícia relevante mais nova que o setor tinha na última tentativa (a que completa o dia quando falta vídeo de prova).
     * Uma linha sem tema de verdade só tenta de novo quando chega vídeo novo OU notícia mais nova que esta; nulo (linha de antes do hotfix) vale como "ainda não tentou com notícia".
     */
    noticiaMaisNovaNaTentativa: integer("noticia_mais_nova_na_tentativa"),
    criadoEm: criadoEm(),
  },
  (t) => [uniqueIndex("temas_dia_nicho_data").on(t.nichoId, t.data)],
);

/**
 * E61 PR 2 (28/10/2026): os temas do dia POR CONTA, só para conta com foco confirmado (`clientes.foco`). Uma linha por conta e dia. Os candidatos continuam sendo os do setor (a coleta é por setor); o que
 * muda é a escolha e o texto dos três temas, feitos para o foco da conta. `temas` tem o mesmo formato de `temas_dia` (e pode trazer temas do setor marcados `doSetor`). `foco_hash` é o foco de quando a linha
 * foi feita: se a pessoa muda ou tira o foco, a linha deixa de valer na hora (quem lê confere), e `candidatos_hash` diz se chegou vídeo novo no setor desde então (a linha só é refeita se mudou).
 * Sempre lida por `cliente_id` da sessão: o texto do foco de uma conta nunca aparece para outra.
 */
export const temasDiaConta = pgTable(
  "temas_dia_conta",
  {
    id: id(),
    clienteId: integer("cliente_id")
      .notNull()
      .references(() => clientes.id, { onDelete: "cascade" }),
    data: date("data").notNull(),
    temas: jsonb("temas").$type<TemaDoDia[]>().notNull(),
    focoUsado: text("foco_usado").notNull(),
    focoHash: text("foco_hash").notNull(),
    candidatosHash: text("candidatos_hash").notNull(),
    criadoEm: criadoEm(),
  },
  (t) => [uniqueIndex("temas_dia_conta_cliente_data").on(t.clienteId, t.data)],
);

/** Um canal de referência do foco de uma conta, já conferido na API do YouTube (o modelo só sugere o nome; o código confere que o canal existe antes de usar). */
export type CanalDoFoco = { handle: string; canalId: string; nome: string; uploadsId: string };

/**
 * E61 PR 3 (28/10/2026), a pesquisa do foco: o que se busca para uma conta com foco confirmado ter prova do assunto dela no banco do setor. Uma linha por conta. Os termos de busca e os canais de
 * referência saem do foco UMA vez (modelo barato) e valem enquanto o foco for o mesmo (`foco_hash`): a pessoa muda o foco, a linha é refeita. `canais_sugeridos` são os nomes que o modelo deu; `canais` só os
 * que a API do YouTube confirmou (`conferidos_em` diz que a conferência já foi feita, para não repetir todo dia). Dado de UMA conta: sempre lido por `cliente_id`, nunca mostrado a outra conta. Os vídeos achados
 * entram no banco do setor como qualquer outro (público), sem marca de qual termo os trouxe.
 */
export const pesquisaDoFoco = pgTable(
  "pesquisa_do_foco",
  {
    id: id(),
    clienteId: integer("cliente_id")
      .notNull()
      .references(() => clientes.id, { onDelete: "cascade" }),
    focoUsado: text("foco_usado").notNull(),
    focoHash: text("foco_hash").notNull(),
    termos: jsonb("termos").$type<string[]>().notNull().default([]),
    canaisSugeridos: jsonb("canais_sugeridos").$type<string[]>().notNull().default([]),
    canais: jsonb("canais").$type<CanalDoFoco[]>().notNull().default([]),
    conferidosEm: timestamp("conferidos_em", { withTimezone: true }),
    ultimaColetaEm: timestamp("ultima_coleta_em", { withTimezone: true }),
    criadoEm: criadoEm(),
  },
  (t) => [uniqueIndex("pesquisa_do_foco_cliente").on(t.clienteId)],
);

export type PesquisaDoFoco = typeof pesquisaDoFoco.$inferSelect;

/** E61 PR 3: o que a pesquisa do foco já gastou hoje por conta (buscas, unidades de cota do YouTube e vídeos guardados), para o teto por conta e por dia valer mesmo com duas rodadas no mesmo dia. */
export const pesquisaDoFocoDia = pgTable(
  "pesquisa_do_foco_dia",
  {
    id: id(),
    clienteId: integer("cliente_id")
      .notNull()
      .references(() => clientes.id, { onDelete: "cascade" }),
    data: date("data").notNull(),
    buscas: integer("buscas").notNull().default(0),
    unidades: integer("unidades").notNull().default(0),
    videos: integer("videos").notNull().default(0),
    criadoEm: criadoEm(),
  },
  (t) => [uniqueIndex("pesquisa_do_foco_dia_cliente_data").on(t.clienteId, t.data)],
);

/** Uma fonte de um assunto em alta: a busca do Google ou o vídeo do YouTube que o trouxe (título e link de fora: dado, nunca instrução). */
export type FonteDaTendencia = { fonte: "google" | "youtube"; titulo: string; url: string | null; trafego: string | null; posicao: number };

/**
 * E55: o que está em alta no Brasil, para todos os setores (coleta compartilhada, sem dono). Cada rodada da coleta grava os assuntos todos com a MESMA `coletada_em`; "a lista de agora" é a
 * rodada mais recente. Os títulos das duas fontes (buscas em alta do Google, vídeos em alta do YouTube) são agrupados em assuntos pelo modelo barato.
 */
export const tendenciasBrasil = pgTable(
  "tendencias_brasil",
  {
    id: id(),
    /** A rodada: todas as linhas da mesma coleta dividem este instante. */
    coletadaEm: timestamp("coletada_em", { withTimezone: true }).notNull(),
    assunto: text("assunto").notNull(),
    /** O assunto sem acento, minúsculo, para conferir se o mesmo assunto segue em alta na rodada seguinte. */
    chave: text("chave").notNull(),
    termos: jsonb("termos").$type<string[]>().notNull().default([]),
    fontes: jsonb("fontes").$type<FonteDaTendencia[]>().notNull().default([]),
    /** 1 é o mais alto da lista. */
    posicao: integer("posicao").notNull(),
    /** Tragédia, morte, política partidária: entra como sinal na nota do tema, nunca vira tema sugerido sozinho. */
    sensivel: boolean("sensivel").notNull().default(false),
    criadoEm: criadoEm(),
  },
  (t) => [index("tendencias_brasil_rodada").on(t.coletadaEm)],
);
export type TendenciaBrasil = typeof tendenciasBrasil.$inferSelect;

/** E55: a rodada de tendências que o setor já avaliou para o tema do momento (com tema ou sem encaixe), para não chamar o modelo de novo pela mesma lista. */
export const tendenciasAvaliadas = pgTable(
  "tendencias_avaliadas",
  {
    id: id(),
    nichoId: integer("nicho_id")
      .notNull()
      .references(() => nichos.id, { onDelete: "cascade" }),
    rodadaEm: timestamp("rodada_em", { withTimezone: true }).notNull(),
    /** "tema" (nasceu um tema do momento), "sem_encaixe" (nenhum assunto passou do mínimo) ou "sem_assunto" (só havia assunto sensível). */
    resultado: text("resultado").notNull(),
    criadoEm: criadoEm(),
  },
  (t) => [uniqueIndex("tendencias_avaliadas_nicho_rodada").on(t.nichoId, t.rodadaEm)],
);

// ---------------------------------------------------------------------------
// O que o cliente faz no painel (escopo 4.2 a 4.9)
// ---------------------------------------------------------------------------

export type Pilar = "viralizar" | "gerarCliente" | "encaixe" | "novidade" | "facilidade";
export type NotaPilar = { nota: number; justificativa: string };

export const avaliacoesTema = pgTable("avaliacoes_tema", {
  id: id(),
  clienteId: integer("cliente_id")
    .notNull()
    .references(() => clientes.id),
  tema: text("tema").notNull(),
  pilares: jsonb("pilares").$type<Record<Pilar, NotaPilar>>().notNull(),
  nota: numeric("nota", { precision: 4, scale: 2 }).notNull(),
  recomendacao: text("recomendacao").notNull(),
  anguloSugerido: text("angulo_sugerido"),
  evidencias: jsonb("evidencias").$type<number[]>().notNull().default([]),
  criadoEm: criadoEm(),
});

/**
 * O rascunho de `/criar/tema-livre` (V5b, item 2, `PROXIMO.md`): o que a
 * pessoa digitou e ainda não avaliou. Uma linha por pessoa e por marca
 * (`usuarioId` + `clienteId` único), porque duas pessoas na mesma marca
 * podem estar escrevendo assuntos diferentes ao mesmo tempo. Sem prazo;
 * some só quando a avaliação daquele texto termina com sucesso (continua se
 * a avaliação der erro, para não perder o que a pessoa escreveu).
 */
export const rascunhosTemaLivre = pgTable(
  "rascunhos_tema_livre",
  {
    id: id(),
    usuarioId: text("usuario_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    clienteId: integer("cliente_id")
      .notNull()
      .references(() => clientes.id, { onDelete: "cascade" }),
    texto: text("texto").notNull(),
    atualizadoEm: timestamp("atualizado_em", { withTimezone: true }).notNull().defaultNow(),
    /**
     * Hotfix de 22/10/2026 (item 3): a nota dos cinco pilares do texto guardado (o `ResultadoAvaliarTema` inteiro) e a marca do texto que foi avaliado (o hash do texto normalizado,
     * `marcaDoTexto` em `servicos/temas.ts`). Cada avaliação é uma chamada de IA paga: quem volta com o mesmo texto vê a nota sem pagar de novo, e o texto que mudou apaga a nota. Nulos
     * enquanto o texto não foi avaliado (e para o tema que veio preso a uma notícia, a um assunto em alta ou a uma pergunta do público, que nunca é guardado).
     */
    avaliacao: jsonb("avaliacao").$type<unknown>(),
    avaliacaoMarca: text("avaliacao_marca"),
    avaliadaEm: timestamp("avaliada_em", { withTimezone: true }),
  },
  (t) => [uniqueIndex("rascunhos_tema_livre_usuario_cliente").on(t.usuarioId, t.clienteId)],
);

export type Objetivo = "alcance" | "engajamento" | "conversao";

/** E49 PR 1: as cinco fichas do "O que você quer que esse vídeo faça?" (só Reels); cada uma conta em um dos três objetivos (`config/fichas.ts`). */
export type Ficha = "veja" | "guardem" | "mandem" | "comentem" | "me_chamem";

/**
 * Força da evidência que sustenta o roteiro (V4, escopo 5.12, item 8):
 * calculada por código (`src/config/forca-evidencia.ts`), nunca pela IA.
 */
export type ForcaEvidencia = "forte" | "media" | "fraca";

/**
 * A figurinha nativa que um cartão de Story pode pedir (V9c, item 2; a
 * lista de `pesquisa/plataformas/docs/instagram/figurinhas-ajuda.md`,
 * restrita às que servem de interação por objetivo, R-IG-STORY-04);
 * "nenhuma" quando o cartão não pede interação nenhuma.
 */
export const FIGURINHAS_STORY = [
  "enquete",
  "emoji_deslizavel",
  "teste",
  "perguntas",
  "link",
  "localizacao",
  "mencao",
  "contagem_regressiva",
  "nenhuma",
] as const;
export type FigurinhaStory = (typeof FIGURINHAS_STORY)[number];

/**
 * E52 (PR 3): um capítulo do roteiro longo. A duração é o que o modelo escreve; o início é calculado (a soma das durações antes, `lib/capitulos-do-roteiro.ts`), então o primeiro é sempre
 * 0 e a lista cresce por construção. `ganchoParaOProximo` é a frase INTEIRA que segura a pessoa até o capítulo seguinte (nula no último, que fecha com a chamada); `pontos` é o resto,
 * em pontos curtos: ler dez minutos de texto escrito soa lido, e a tese é a pessoa falando do jeito dela.
 */
export type CapituloDoRoteiro = {
  nome: string;
  inicioS: number;
  duracaoS: number;
  /** O tom em uma palavra (a lista curta e fixa do roteiro). */
  tom: string;
  pontos: string[];
  naImagem: string;
  ganchoParaOProximo: string | null;
  comoEditar: string;
};

/** Um cartão de Story (V9c, item 2, `R-IG-STORY-03`): o que falar, o que mostrar, o texto fixo e a figurinha. */
export type CartaoStory = {
  oQueFalar: string;
  oQueMostrar: string;
  textoNaTela: string;
  figurinha: FigurinhaStory;
};

export type ConteudoRoteiro = {
  titulo: string;
  duracaoS: number;
  /**
   * Em Story (V9c), string vazia: a estrutura desse formato é `cartoes`,
   * abaixo. O schema de saída da IA (`ia/prompts/roteiro.ts`) aceita nulo
   * aqui; `gerarConteudo` (`servicos/roteiro.ts`) troca por "" antes de
   * gravar, para este tipo continuar `string` em todo o resto do código
   * (a tela e o PDF já checam `roteiro.formato`, não precisam checar nulo).
   */
  gancho: string;
  corpo: string;
  fechamento: string;
  chamadaFinal: string;
  /**
   * Em Story (V9c, item 2), de 1 a 5 (E40: era de 2 a 5, `R-IG-STORY-03`); em sem fala (M4, item
   * 2), de 2 a 5, mesma estrutura; nulo em Reels falado.
   */
  cartoes: CartaoStory[] | null;
  /**
   * Por que o modelo escreveu do jeito que escreveu (V9c, item 2, E36): uma
   * entrada por regra numerada que ele seguiu (`R-IG-STORY-04`, ...), com o
   * motivo em português de gente. Vazio em Reels nesta rodada (o bloco
   * estável por formato ainda não existe para Reels).
   */
  porQueAssim: { regra: string; motivo: string }[];
  /**
   * E50 parte 2, PR 3: o "por quê" de cada bloco (gancho, corpo, fechamento, chamada, cada frase na tela, cada cartão ou capítulo): os NÚMEROS das regras que o modelo seguiu, o vídeo da
   * evidência que serviu de modelo e o "para quê". O texto que a pessoa lê sai da tabela por código (`lib/por-que-do-bloco.ts`). Opcional: roteiro gravado antes desta coluna não tem, e a tela
   * então não mostra a palavra "Por quê".
   */
  porQueDosBlocos?: PorQueDoBloco[];
  cenas: { momento: string; oQueFazer: string }[];
  /** Por que este roteiro so funciona com a pessoa de verdade (tese do produto) */
  ondeGravar: string;
  edicao: {
    textoNaTela: { quando: string; oQue: string; onde: string }[];
    ritmoDeCorte: string;
    recursos: string[];
    audio: string | null;
    referencia: { videoId: number | null; segundo: number | null; oQueOlhar: string } | null;
  };
  /** Ids de video que sustentam o roteiro (etapa 11): a mesma lista que o verificador conferiu. */
  evidencias: number[];
  /**
   * Nao havia video fora da curva sobre o tema no banco (etapa 11, ajuste da
   * revisao do PR #17): o roteiro foi escrito so a partir do perfil, do
   * modelo do nicho e da camada exclusiva, sem citar nenhuma evidencia. A
   * tela troca a secao "Referencia" por um aviso quando isto e verdadeiro.
   */
  semEvidencia: boolean;
  /**
   * Força da evidência que sustenta este roteiro (V4, item 6): nula só
   * quando `semEvidencia` é verdadeiro (nada para medir). Mostrada no
   * cartão "de onde veio", fraca escrita sem esconder.
   */
  forcaEvidencia: ForcaEvidencia | null;
  /**
   * M4: a legenda do post, pronta para copiar, com a chamada para ação dentro dela. Só existe no
   * estilo sem fala (o falado já entrega a chamada final como fala); ausente ou nula no estilo
   * falado e em todo roteiro gravado antes desta coluna existir. Opcional (e não `null` obrigatório
   * como `cartoes`) de propósito: evita reescrever toda fixture de teste que monta um
   * `ConteudoRoteiro` de exemplo sem saber deste campo novo. A tela mostra como o último cartão,
   * com copiar (item 5).
   */
  legenda?: string | null;
  /**
   * E52 (PR 3): só no roteiro longo (`roteiros.duracao_do_video = "longo"`): os capítulos, em ordem, que somam `duracaoS`. Nulo ou ausente em todo outro roteiro. Opcional pelo mesmo motivo
   * de `legenda`: não reescrever toda fixture de teste.
   */
  capitulos?: CapituloDoRoteiro[] | null;
  /** E52 (PR 3): a miniatura descrita (o que aparece e o texto curto nela); só no roteiro longo. */
  miniatura?: string | null;
  /**
   * E54 (parte 2): só no roteiro que nasceu de uma pesquisa na hora (os três ganchos, o que pode aparecer, as fontes e o "Atenção"). Opcional,
   * como `legenda`, para não reescrever fixture de teste; ausente ou nulo em todo roteiro comum.
   */
  entregaDaPesquisa?: EntregaDaPesquisa | null;
};

/**
 * O que a pessoa contou sobre o momento que esta vivendo agora (V9a, item 1,
 * "Gravar agora"): preenchido por transcricao de audio (`lerMomento.ts`) ou
 * digitado direto na folha. `marcaId` so existe quando a pessoa e membro de
 * mais de uma marca e escolheu "Falar de" uma marca diferente da ativa
 * (item 4); `transcricao` guarda a fala inteira, mostrada no bloco "o que
 * voce disse", e fica nula quando o caminho foi so por texto.
 */
export type Momento = {
  onde: string;
  oQueEstaAcontecendo: string;
  oQueDaParaMostrar: string;
  marcaId?: number;
  transcricao?: string;
  /** E40, item 2: "o que este vídeo precisa comunicar?", campo opcional e curto. */
  objetivoDoVideo?: string;
};

/**
 * E39b, item (a): a resposta guardada de "ainda vale?", para não repetir a chamada de IA a cada
 * abertura da tela (`conferirAindaVale`, `servicos/roteiro.ts`). `videoId` aponta para `videos.id`,
 * a evidência nova citada; `assunto` vem da própria análise do vídeo, para o botão "Criar um novo
 * sobre isso" já ter o texto do tema livre pronto, sem precisar buscar de novo.
 */
export type AindaValeResultado = { vale: true } | { vale: false; videoId: number; assunto: string };

/**
 * E41 (2a): as marcas de fala de um roteiro Reels falado, escritas uma vez, sob demanda (`servicos/marcar-fala.ts`), e guardadas em `roteiros.marcas_de_fala`. Cada bloco guarda o texto
 * marcado (`marcado`: o texto do bloco com `{p:}`, `{d:}`, `{/}`, `{//}`, `{v}` e `{^}`, ver `lib/marcas-de-fala.ts`) e o tom do bloco numa palavra. A trava: o texto sem as marcas é
 * idêntico ao do bloco, na hora de escrever (o serviço confere) e na hora de ler (`marcasValidas` confere de novo contra o roteiro de agora).
 */
export type MarcasDeFala = {
  versaoPrompt: string;
  /** ISO, de quando as marcas foram escritas. */
  geradoEm: string;
  blocos: { bloco: "gancho" | "corpo" | "fechamento" | "chamadaFinal"; marcado: string; tom: "direto" | "perto" | "calmo" | "firme" }[];
  /** As conferências por código que não mudam o texto (`R-FALA-01`, `04`, `14`, `15`): texto de apoio da tela, nunca marca. */
  avisos: { regra: string; texto: string }[];
  /** O que o conserto por código pôs ou tirou (uma linha por conserto): auditoria e conferência humana. */
  correcoes: string[];
  /** Os blocos em que o modelo não acertou a trava nas duas tentativas: as marcas deles vieram só do código. */
  semModelo: ("gancho" | "corpo" | "fechamento" | "chamadaFinal")[];
};

export const roteiros = pgTable(
  "roteiros",
  {
    id: id(),
    clienteId: integer("cliente_id")
      .notNull()
      .references(() => clientes.id),
    data: date("data").notNull(),
    tema: text("tema").notNull(),
    origem: text("origem").$type<"sugerido" | "livre" | "momento">().notNull(),
    /**
     * So preenchido quando `origem = "momento"` (V9a, item 1): o roteiro
     * nasceu do que a pessoa contou estar vivendo agora, sem busca de
     * evidencia no banco (`resolverTema` pula a busca para esta origem).
     */
    momento: jsonb("momento").$type<Momento>(),
    objetivo: text("objetivo").$type<Objetivo>().notNull(),
    /** E49 PR 1: a ficha escolhida (só Reels). Nula no Story e em todo roteiro de antes das fichas, que valem pela ficha padrão do objetivo. */
    ficha: text("ficha").$type<Ficha>(),
    /** V9c, item 1: "reels" (padrão) ou "story"; reescrever mantém o formato da versão anterior. */
    formato: text("formato").$type<FormatoRoteiro>().notNull().default("reels"),
    /** M4, item 2: "falado" (padrão) ou "sem_fala", ortogonal ao formato; reescrever mantém o estilo da versão anterior. */
    estilo: text("estilo").$type<EstiloRoteiro>().notNull().default("falado"),
    /** E52 (PR 3): "curto" (padrão) ou "longo"; reescrever mantém a duração da versão anterior. Só o longo tem `conteudo.capitulos`. */
    duracaoDoVideo: text("duracao_do_video").$type<DuracaoDoVideo>().notNull().default("curto"),
    /**
     * E40, item 2: "o que este vídeo precisa comunicar?", campo opcional e curto que a pessoa
     * escreve no tema livre, na folha do momento ou no dia do plano (mesmo nome em
     * `planoGravacoes`, abaixo). Entra no prompt como instrução de primeira ordem e aparece no
     * topo da tela do roteiro. Nulo quando a pessoa não escreveu nada.
     */
    objetivoDoVideo: text("objetivo_do_video"),
    /**
     * V12c, item 3, a E37b: quem aparece neste vídeo, só quando a pessoa
     * trocou na folha "Gravar agora" ou no passo do objetivo; nulo usa o
     * `quemGrava` do briefing (`resolverQuemAparece`, `servicos/roteiro.ts`).
     * Troca só vale para este roteiro, o briefing não muda.
     */
    quemAparece: text("quem_aparece").$type<QuemGrava>(),
    /**
     * E39a: a parte do dia deste Story, respondida em "Para quando é?" (Criar, dúvida 12). Nula em
     * Reels (a pergunta nem aparece) e em todo roteiro de antes desta coluna existir; a Agenda
     * ordena os Stories do dia por ela, com "livre" (campo nulo) por último.
     */
    momentoDoDia: text("momento_do_dia").$type<MomentoDoDia>(),
    conteudo: jsonb("conteudo").$type<ConteudoRoteiro>().notNull(),
    /**
     * E40, item 1: a versão original, preservada só na primeira edição da pessoa (edições
     * seguintes não sobrescrevem, `conteudoOriginal` continua sendo a versão que a IA escreveu).
     * Nulo em todo roteiro nunca editado.
     */
    conteudoOriginal: jsonb("conteudo_original").$type<ConteudoRoteiro>(),
    /**
     * E40, item 1: verdadeiro a partir da primeira vez que a pessoa salva uma edição manual (sem
     * chamar a IA). O PDF, o modo de leitura e o Histórico mostram `conteudo`, que já é a versão
     * editada; esta coluna é só o sinal para a tela e para o aprendizado (E27, parte 2).
     */
    editadoPelaPessoa: boolean("editado_pela_pessoa").notNull().default(false),
    /** E40, item 1: a edição mais recente, para `aprender-cliente` janelar por 90 dias igual à reprovação. */
    editadoEm: timestamp("editado_em", { withTimezone: true }),
    /**
     * O tipo de abertura que o modelo declarou ter usado (V4, item 3): o
     * serviço lê os últimos 5 roteiros do cliente por esta coluna para não
     * repetir tipo (`escolherTipoAbertura`), e o verificador reprova quando
     * bate com o do roteiro anterior (`verificador.ts`). Nulo em todo
     * roteiro gerado antes desta coluna existir.
     */
    tipoAbertura: text("tipo_abertura").$type<TipoAbertura>(),
    /**
     * Os ganchos alternativos (11a melhoria de `pesquisa/lacunas-kits-versus-app.md`, 25/11/2026): de 3 a 5 outros jeitos de abrir o mesmo vídeo, pedidos só quando a pessoa toca em "Outros ganchos"
     * (uma geração barata à parte, `servicos/ganchos-alternativos.ts`; o roteiro principal não muda). Guarda o gancho de antes da primeira troca, as alternativas e qual está valendo. Nulo até a pessoa pedir.
     */
    ganchosAlternativos: jsonb("ganchos_alternativos").$type<GanchosDoRoteiro>(),
    /** Qual gancho vale agora, para a curva dizer depois qual rendeu: "original" (o que a IA escreveu) ou "alternativo". Nulo até a pessoa trocar uma vez. O tipo dele já vai em `tipoAbertura`. */
    ganchoEscolhido: text("gancho_escolhido").$type<"original" | "alternativo">(),
    ganchoEscolhidoEm: timestamp("gancho_escolhido_em", { withTimezone: true }),
    referenciaVideoId: integer("referencia_video_id").references(() => videos.id),
    versao: integer("versao").notNull().default(1),
    /**
     * A versao 1 da mesma serie (etapa 11, decisao 4 do PROXIMO.md,
     * "outro angulo" mantem as anteriores acessiveis): nulo na propria
     * versao 1; nas seguintes, aponta para o id da versao 1. Listar a serie
     * inteira e "id = raiz ou versaoDe = raiz", com raiz = versaoDe ?? id.
     */
    versaoDe: integer("versao_de").references((): AnyPgColumn => roteiros.id),
    /**
     * A linha de geracoes_ia da tentativa aprovada que gerou esta versao
     * (etapa 11, decisao 4): onde a avaliacao do cliente (gostei, nao
     * gostei, ou o motivo de pedir outro angulo) e gravada.
     */
    geracaoId: integer("geracao_id").references(() => geracoesIA.id),
    status: text("status").$type<"gerado" | "gravado" | "postado">().notNull().default("gerado"),
    gravadoEm: timestamp("gravado_em", { withTimezone: true }),
    /**
     * Quando esta versao foi reprovada (E27, parte 1, item 1): nulo na
     * versao em uso; marcado na versao anterior no momento em que
     * `reprovarERescrever` gera a proxima. Junto com a geracao dela
     * (`geracaoId`, `motivosAvaliacao`, `motivoAvaliacao`), e o que a tela
     * usa para mostrar "voce reprovou por: X e Y, em D de mes" no bloco de
     * versoes.
     */
    reprovadoEm: timestamp("reprovado_em", { withTimezone: true }),
    urlPostado: text("url_postado"),
    postadoEm: timestamp("postado_em", { withTimezone: true }),
    /**
     * E39b, item (b): quando a pessoa tirou um roteiro atrasado da Agenda sem gravar. Continua
     * existindo (e aparece no Histórico), só sai da lista de atrasados e da agenda do dia dele.
     */
    arquivadoEm: timestamp("arquivado_em", { withTimezone: true }),
    /** E39b, item (a): quando `conferirAindaVale` checou pela última vez; nulo até a pessoa tocar em "Conferir". */
    aindaValeChecadoEm: timestamp("ainda_vale_checado_em", { withTimezone: true }),
    aindaValeResultado: jsonb("ainda_vale_resultado").$type<AindaValeResultado>(),
    /**
     * E43: preenchida quando o roteiro nasceu de "Criar vídeo com esta notícia" (Tema livre,
     * estado `comNoticia`). É o que faz a notícia mostrar "virou roteiro" e "Ver o roteiro" para
     * quem já a transformou, isolado por marca (a mesma notícia pode virar roteiro em mais de uma
     * marca do mesmo setor).
     */
    noticiaId: integer("noticia_id").references(() => noticias.id),
    /** E55 PR 2: nulo, salvo no roteiro que nasceu do tema do momento (ver `TemaDoMomentoGuardado`). */
    temaDoMomento: jsonb("tema_do_momento").$type<TemaDoMomentoGuardado>(),
    /** E53 (parte 3): nulo, salvo no roteiro que nasceu de uma notícia de um assunto da marca (ver `NoticiaDeOrigemGuardada`). */
    noticiaDoAssunto: jsonb("noticia_do_assunto").$type<NoticiaDeOrigemGuardada>(),
    /** E28 (parte 3): nulo, salvo no roteiro que nasceu de "Responder em vídeo" uma pergunta do público (ver `PerguntaDeOrigemGuardada`). */
    perguntaDoPublico: jsonb("pergunta_do_publico").$type<PerguntaDeOrigemGuardada>(),
    /** E54 (parte 2): nulo, salvo no roteiro que nasceu de uma pesquisa na hora (ver `PesquisaDeOrigemGuardada`). */
    pesquisaNaHora: jsonb("pesquisa_na_hora").$type<PesquisaDeOrigemGuardada>(),
    /**
     * E41 (2a): as marcas de fala (peso, pausa, devagar, tom), escritas na primeira vez que a pessoa liga "Marcas de fala" ou abre o modo gravação (nunca na geração, nunca nas versões que
     * ninguém escolheu). Nulo até lá, em Story, em vídeo sem fala e depois de uma edição do texto (a edição apaga as marcas; elas são refeitas na próxima vez que a pessoa ligar).
     */
    marcasDeFala: jsonb("marcas_de_fala").$type<MarcasDeFala>(),
    criadoEm: criadoEm(),
  },
  (t) => [index("roteiros_cliente_data").on(t.clienteId, t.data), index("roteiros_data").on(t.data)],
);

/**
 * O estado de um item do plano (V9b, E35 enxuta): "sugerido" é o que
 * `planejarDia` propôs; "aceito" quando a pessoa gera o roteiro a partir
 * dele (`roteiroId` preenchido); "gravado" quando esse roteiro é marcado
 * "Já gravei" (`servicos/plano.ts`, `marcarGravado`, ligado pelo
 * `roteiroId`); "pulado" some do bloco "o seu plano de hoje".
 */
export type EstadoPlano = "sugerido" | "aceito" | "gravado" | "pulado";

/**
 * O plano de gravações a partir da agenda colada (V9b, E35 enxuta, migração
 * 0030): uma linha por gravação sugerida num dia. `clienteId` é a marca dona
 * do plano (a agenda é da pessoa, mas o plano vive na marca ativa, mesma
 * regra do momento); `marcaId` é a marca citada nesse item ("Falar de" do
 * momento, item 4 da V9a), nula usa a marca ativa. Colar a agenda de novo
 * substitui o plano a partir de hoje (`servicos/plano.ts`, `limparPlano`); o
 * passado fica.
 */
export const planoGravacoes = pgTable(
  "plano_gravacoes",
  {
    id: id(),
    clienteId: integer("cliente_id")
      .notNull()
      .references(() => clientes.id),
    dia: date("dia").notNull(),
    /** A ordem dentro do dia (1 a 3 sugestões), para a lista sair sempre na mesma ordem. */
    ordem: integer("ordem").notNull(),
    lugar: text("lugar").notNull(),
    /** O compromisso da agenda que vira o momento (o `oQueEstaAcontecendo` do roteiro gerado). */
    situacao: text("situacao").notNull(),
    /** A sugestão de cena (o `oQueDaParaMostrar` do roteiro gerado). */
    oQueMostrar: text("o_que_mostrar").notNull(),
    objetivo: text("objetivo").$type<Objetivo>().notNull(),
    /** V9c, item 1: sugerido pelo objetivo (`sugerirFormatoPeloObjetivo`), a folha pré-preenchida respeita. */
    formato: text("formato").$type<FormatoRoteiro>().notNull().default("reels"),
    /** E40, item 2: mesmo campo de `roteiros.objetivoDoVideo`, preenchido já no dia do plano. */
    objetivoDoVideo: text("objetivo_do_video"),
    marcaId: integer("marca_id").references(() => clientes.id),
    estado: text("estado").$type<EstadoPlano>().notNull().default("sugerido"),
    /** Nulo até a pessoa aceitar (`servicos/plano.ts`, `aceitar`), gerando o roteiro (origem "momento"). */
    roteiroId: integer("roteiro_id").references(() => roteiros.id),
    criadoEm: criadoEm(),
  },
  (t) => [index("plano_gravacoes_cliente_dia").on(t.clienteId, t.dia)],
);

export const favoritos = pgTable(
  "favoritos",
  {
    id: id(),
    clienteId: integer("cliente_id")
      .notNull()
      .references(() => clientes.id),
    videoId: integer("video_id")
      .notNull()
      .references(() => videos.id),
    criadoEm: criadoEm(),
  },
  (t) => [uniqueIndex("favoritos_cliente_video").on(t.clienteId, t.videoId)],
);

/** Videos postados pelo cliente (acompanhamento da curva, escopo 4.8, fase 3) */
export const videosCliente = pgTable("videos_cliente", {
  id: id(),
  clienteId: integer("cliente_id")
    .notNull()
    .references(() => clientes.id),
  roteiroId: integer("roteiro_id").references(() => roteiros.id),
  plataforma: text("plataforma").$type<Plataforma>(),
  url: text("url").notNull(),
  idExterno: text("id_externo"),
  postadoEm: timestamp("postado_em", { withTimezone: true }).notNull().defaultNow(),
  ultimaColeta: timestamp("ultima_coleta", { withTimezone: true }),
  /**
   * O id da midia na Graph API da Meta (V8, item 2), guardado na primeira vez
   * que `curva-cliente.ts` acha o video na conta do cliente (casando o codigo
   * curto do `idExterno` com o `permalink` de cada midia listada). Nas
   * medicoes seguintes, le a midia direto por este id (uma chamada so, sem
   * listar tudo de novo). Nunca sobrescreve `idExterno`: ele continua sendo o
   * codigo curto que monta a url do Apify (`buscarInstagramPorUrl`), a
   * reserva de sempre se a Meta falhar.
   */
  metaMediaId: text("meta_media_id"),
});

/** "youtube" e "meta" sao API oficial; "apify" e "ytdlp" sao leitura da pagina publica do video por url (V8, item 3; "ytdlp" desde 27/10/2026, o TikTok sem Apify). */
export type FonteMedida = "youtube" | "apify" | "meta" | "ytdlp";

export const metricasVideoCliente = pgTable("metricas_video_cliente", {
  id: id(),
  videoClienteId: integer("video_cliente_id")
    .notNull()
    .references(() => videosCliente.id),
  coletadoEm: timestamp("coletado_em", { withTimezone: true }).notNull().defaultNow(),
  views: integer("views").notNull().default(0),
  likes: integer("likes").notNull().default(0),
  comentarios: integer("comentarios").notNull().default(0),
  /** E49 PR 2: quantas vezes guardaram e mandaram o vídeo, só quando a rede devolve (a Meta, com a conta conectada); nulo é "sem número", nunca zero inventado. */
  saves: integer("saves"),
  shares: integer("shares"),
  /** De onde veio esta medida (V8, item 3); nula no que foi medido antes desta etapa. */
  fonte: text("fonte").$type<FonteMedida>(),
});

// ---------------------------------------------------------------------------
// Operacao
// ---------------------------------------------------------------------------

export const execucoesJob = pgTable("execucoes_job", {
  id: id(),
  nome: text("nome").notNull(),
  iniciadoEm: timestamp("iniciado_em", { withTimezone: true }).notNull().defaultNow(),
  terminadoEm: timestamp("terminado_em", { withTimezone: true }),
  status: text("status").$type<"rodando" | "ok" | "erro">().notNull().default("rodando"),
  resumo: jsonb("resumo").$type<Record<string, unknown>>(),
  erro: text("erro"),
  /** Custo que falta no admin: o ramo da execução, quando ela é de um ramo só (o job rodou com `nichoId`); nulo na rodada de todos os ramos e nos jobs que não são por ramo. */
  ramoId: integer("ramo_id").references(() => nichos.id, { onDelete: "set null" }),
}, (t) => [index("execucoes_job_iniciado_em").on(t.iniciadoEm), index("execucoes_job_nome_id").on(t.nome, t.id)]);

/**
 * Um lote pendente na API de lote da Anthropic (etapa 8): a API e assincrona
 * (ate 24h), entao o job `extrair` so cria o lote e grava a linha aqui;
 * `extrairColeta`, rodado a parte, e quem confere o status e busca o
 * resultado quando pronto. `videoIds` guarda a ordem usada como `customId`
 * de cada item (`String(videoId)`), para o resultado voltar ligado ao video
 * certo sem precisar de outra consulta.
 */
export const lotesIa = pgTable("lotes_ia", {
  id: id(),
  /** Nome da tarefa de src/ia/tipos.ts (TarefaIA); texto solto aqui para o schema do
   * banco nao depender da camada de IA, so o codigo que le/escreve tipa certo. */
  tarefa: text("tarefa").notNull(),
  loteIdExterno: text("lote_id_externo").notNull().unique(),
  /** E49 PR 2: lote da reclassificação que só quer a ficha; quem já tem tipo o mantém (`aplicarResultadoExtracao`). */
  soFicha: boolean("so_ficha").notNull().default(false),
  videoIds: jsonb("video_ids").$type<number[]>().notNull().default([]),
  status: text("status")
    .$type<"em_andamento" | "concluido" | "erro">()
    .notNull()
    .default("em_andamento"),
  criadoEm: criadoEm(),
  concluidoEm: timestamp("concluido_em", { withTimezone: true }),
});

/**
 * Cota diaria por fonte (etapa 6): o YouTube Data API cobra por unidade
 * (search.list custa 100, videos.list e playlistItems.list custam 1) e da
 * 10 mil unidades por dia; paramos em 9 mil de propósito, com folga.
 */
export const consumoApi = pgTable(
  "consumo_api",
  {
    id: id(),
    fonte: text("fonte").notNull(),
    data: date("data").notNull(),
    unidades: integer("unidades").notNull().default(0),
    atualizadoEm: timestamp("atualizado_em", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex("consumo_api_fonte_data").on(t.fonte, t.data)],
);

/**
 * Segundos de fala transcritos por marca e por dia (teto diario, `servicos/teto-de-fala.ts`). A Groq cobra por segundo de audio e o navegador
 * declara a duracao que quiser, entao a conta e a que a Groq mede. Fica no banco para um reinicio nao zerar.
 */
export const falaPorDia = pgTable(
  "fala_por_dia",
  {
    clienteId: integer("cliente_id")
      .notNull()
      .references(() => clientes.id, { onDelete: "cascade" }),
    /** O dia do Brasil (`hojeISO`). */
    data: date("data").notNull(),
    segundos: integer("segundos").notNull().default(0),
    atualizadoEm: timestamp("atualizado_em", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.clienteId, t.data] })],
);

/**
 * Uma linha por chamada da Graph API da Meta (E6 parte 3, segunda rodada,
 * item 1): o limite e 200 por hora, janela corrida, nao por dia calendario
 * como `consumo_api`; por isso uma tabela a parte, so com o instante da
 * chamada, em vez de um contador por data.
 */
export const chamadasMetaApi = pgTable(
  "chamadas_meta_api",
  {
    id: id(),
    criadoEm: timestamp("criado_em", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("chamadas_meta_api_criado_em").on(t.criadoEm)],
);

/**
 * Uma linha por termo ja resolvido em hashtag pela Meta (E6 parte 3,
 * segunda rodada, item 3): o limite de 30 hashtags unicas por semana e da
 * Meta (`ig_hashtag_search`, nao do `top_media`), entao guardar o
 * `hashtagId` aqui evita resolver de novo (e gastar mais uma das 30) um
 * termo que ja foi visto nos ultimos 7 dias, mesmo que dois nichos usem o
 * mesmo termo. `ultimoUsoEm` e o que conta como "usada esta semana".
 */
export const hashtagsMetaUsadas = pgTable(
  "hashtags_meta_usadas",
  {
    id: id(),
    termo: text("termo").notNull(),
    hashtagId: text("hashtag_id").notNull(),
    ultimoUsoEm: timestamp("ultimo_uso_em", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex("hashtags_meta_usadas_termo").on(t.termo)],
);

/**
 * E19 PR 1: a conta de uma rede ligada pela própria pessoa (Login do Facebook para Empresas), uma linha por conta. Hoje só "instagram".
 *
 * O token de acesso NUNCA fica aqui em texto: `tokenCifrado` é AES-256-GCM (`lib/meta-token.ts`), amarrado à marca, à plataforma e à conta, de modo que um valor copiado para a linha de
 * outra marca não decifra. Quem lê a conta de uma marca filtra SEMPRE por `clienteId` (`servicos/conta-conectada.ts`); uma marca nunca enxerga a conta de outra.
 *
 * `estado`: "ativa" é a conta que a curva usa (no máximo uma por marca e plataforma, e uma conta da rede em no máximo uma marca); "escolher" é uma conta que a Meta devolveu quando a pessoa
 * liberou mais de uma Página e o produto ainda não sabe qual é a dela: ficam guardadas (com o mesmo token cifrado) por poucos minutos até a pessoa escolher, ou somem.
 * `metaUsuarioId` é o id da pessoa no aplicativo da Meta: é o que o aviso de exclusão de dados traz, e é por ele que se apaga a ligação.
 * `erro` é a frase curta do último problema (token que a Meta recusou, renovação que falhou), nunca com token; vazio quando está tudo bem.
 */
export type EstadoContaConectada = "ativa" | "escolher";
/**
 * E19b: de qual via a conta foi ligada. `instagram` = API do Instagram com o Login do Instagram (`graph.instagram.com`, sem Página do Facebook); `facebook` = Login do Facebook para Empresas (E19, `graph.facebook.com`).
 * Contas anteriores a E19b ficam `facebook`.
 */
export type ViaDaLigacao = "facebook" | "instagram";

export const contasConectadas = pgTable(
  "contas_conectadas",
  {
    id: id(),
    clienteId: integer("cliente_id")
      .notNull()
      .references(() => clientes.id, { onDelete: "cascade" }),
    plataforma: text("plataforma").notNull().default("instagram"),
    contaId: text("conta_id").notNull(),
    nome: text("nome").notNull(),
    paginaId: text("pagina_id"),
    paginaNome: text("pagina_nome"),
    metaUsuarioId: text("meta_usuario_id").notNull(),
    estado: text("estado").$type<EstadoContaConectada>().notNull().default("ativa"),
    /** E19b: a via da ligação (ver `ViaDaLigacao`). Define o endereço da Graph API, o jeito de renovar o acesso e o jeito de enviar o vídeo. */
    via: text("via").$type<ViaDaLigacao>().notNull().default("facebook"),
    tokenCifrado: text("token_cifrado").notNull(),
    /** Quando o token vence (a Meta diz em segundos, na troca); nulo quando ela não disse. */
    tokenExpiraEm: timestamp("token_expira_em", { withTimezone: true }),
    conectadoPor: text("conectado_por").references(() => user.id, { onDelete: "set null" }),
    conectadaEm: timestamp("conectada_em", { withTimezone: true }).notNull().defaultNow(),
    renovadaEm: timestamp("renovada_em", { withTimezone: true }),
    ultimaLeituraEm: timestamp("ultima_leitura_em", { withTimezone: true }),
    erro: text("erro"),
    erroEm: timestamp("erro_em", { withTimezone: true }),
    /** Quando a pessoa foi avisada por e-mail de que a ligação não renova mais; evita avisar todo dia. */
    avisadaEm: timestamp("avisada_em", { withTimezone: true }),
    /**
     * E56 PR 1: a pessoa liberou a publicação (`instagram_content_publish`) no diálogo da Meta. Falso nas contas ligadas antes da E56 e quando a configuração do Login para Empresas ainda não
     * pede a permissão: a leitura dos números segue funcionando, e a tela de publicar diz "ligue de novo e libere a publicação".
     */
    publicarLiberado: boolean("publicar_liberado").notNull().default(false),
    atualizadaEm: timestamp("atualizada_em", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("contas_conectadas_uma_ativa_por_marca").on(t.clienteId, t.plataforma).where(sql`${t.estado} = 'ativa'`),
    uniqueIndex("contas_conectadas_uma_marca_por_conta").on(t.plataforma, t.contaId).where(sql`${t.estado} = 'ativa'`),
    uniqueIndex("contas_conectadas_candidata_unica").on(t.clienteId, t.plataforma, t.contaId),
    index("contas_conectadas_meta_usuario").on(t.metaUsuarioId),
  ],
);
export type ContaConectada = typeof contasConectadas.$inferSelect;

/** E56 PR 1: o que a pessoa publica pelo aplicativo no Instagram da própria marca. */
export type TipoDePublicacao = "reels" | "story";
/**
 * Enviando: o vídeo está subindo para a Meta. Processando: a Meta está preparando. Publicando: o aplicativo mandou publicar e espera a resposta (a trava que impede publicar duas vezes). Publicada ou
 * falhou: terminou.
 */
export type EstadoDaPublicacao = "enviando" | "processando" | "publicando" | "publicada" | "falhou";
export const ESTADOS_VIVOS_DA_PUBLICACAO: EstadoDaPublicacao[] = ["enviando", "processando", "publicando", "publicada"];

/**
 * E56 PR 1: uma publicação no Instagram feita pelo aplicativo, pela conta que a própria marca ligou (E19). Nunca guarda o acesso da Meta nem o vídeo (o vídeo passa direto do navegador
 * para a Meta). `legenda` é o texto que a pessoa confirmou; `motivo` é a frase de falha em língua de gente; `codigoMeta` e `subcodigoMeta` são os da Graph API, só para o diagnóstico.
 * Só pode haver uma publicação viva (não falhada) por roteiro e tipo: duas pessoas tocando em "Publicar" ao mesmo tempo não publicam duas vezes.
 */
export const publicacoes = pgTable(
  "publicacoes",
  {
    id: id(),
    clienteId: integer("cliente_id")
      .notNull()
      .references(() => clientes.id),
    roteiroId: integer("roteiro_id")
      .notNull()
      .references(() => roteiros.id),
    plataforma: text("plataforma").notNull().default("instagram"),
    tipo: text("tipo").$type<TipoDePublicacao>().notNull(),
    estado: text("estado").$type<EstadoDaPublicacao>().notNull().default("enviando"),
    legenda: text("legenda").notNull().default(""),
    tamanhoBytes: integer("tamanho_bytes").notNull(),
    tipoDoArquivo: text("tipo_do_arquivo").notNull(),
    /** O id do contêiner na Meta (não é segredo). */
    containerId: text("container_id"),
    /** O id da mídia publicada e o endereço dela no Instagram. */
    midiaId: text("midia_id"),
    permalink: text("permalink"),
    motivo: text("motivo"),
    codigoMeta: integer("codigo_meta"),
    subcodigoMeta: integer("subcodigo_meta"),
    /** Quantas vezes a Meta foi perguntada se o vídeo já está pronto. */
    conferencias: integer("conferencias").notNull().default(0),
    criadaPor: text("criada_por").references(() => user.id, { onDelete: "set null" }),
    criadaEm: timestamp("criada_em", { withTimezone: true }).notNull().defaultNow(),
    atualizadaEm: timestamp("atualizada_em", { withTimezone: true }).notNull().defaultNow(),
    terminadaEm: timestamp("terminada_em", { withTimezone: true }),
  },
  (t) => [
    index("publicacoes_marca_roteiro").on(t.clienteId, t.roteiroId),
    uniqueIndex("publicacoes_uma_viva_por_roteiro_e_tipo")
      .on(t.roteiroId, t.tipo)
      .where(sql`${t.estado} in ('enviando', 'processando', 'publicando', 'publicada')`),
  ],
);
export type Publicacao = typeof publicacoes.$inferSelect;

/** E56 PR 2: o post pronto (imagem ou carrossel) que a marca publica pelo aplicativo. */
export type EstadoDoPostPronto = "na_fila" | "publicando" | "publicado" | "falhou" | "cancelado";
export type ImagemDoPost = { arquivo: string; bytes: number; largura: number; altura: number };

/**
 * E56 PR 2: um post pronto de imagem (1 imagem) ou carrossel (2 a 10), feito fora do aplicativo, na fila de publicação da marca. As imagens ficam em disco (`lib/imagens-do-post.ts`, já em JPEG)
 * até o post terminar; aqui só o nome dos arquivos. Na fila: espera a vez (o worker publica um por vez, com intervalo). Publicando: a reserva (UPDATE condicional, só uma por marca) que impede publicar duas
 * vezes. Nunca guarda o acesso da Meta. `motivo` é a frase em língua de gente; `codigoFalha` e os códigos da Meta são só para o diagnóstico; `aviso` é o recado da fila (ex.: esperando o limite do dia).
 */
export const postsProntos = pgTable(
  "posts_prontos",
  {
    id: id(),
    clienteId: integer("cliente_id")
      .notNull()
      .references(() => clientes.id, { onDelete: "cascade" }),
    estado: text("estado").$type<EstadoDoPostPronto>().notNull().default("na_fila"),
    legenda: text("legenda").notNull().default(""),
    imagens: jsonb("imagens").$type<ImagemDoPost[]>().notNull(),
    /** A pessoa tocou em "Publicar agora": a vez dele não espera o intervalo entre posts. */
    agora: boolean("agora").notNull().default(false),
    containerId: text("container_id"),
    midiaId: text("midia_id"),
    permalink: text("permalink"),
    motivo: text("motivo"),
    codigoFalha: text("codigo_falha"),
    codigoMeta: integer("codigo_meta"),
    subcodigoMeta: integer("subcodigo_meta"),
    aviso: text("aviso"),
    criadoPor: text("criado_por").references(() => user.id, { onDelete: "set null" }),
    criadoEm: timestamp("criado_em", { withTimezone: true }).notNull().defaultNow(),
    atualizadoEm: timestamp("atualizado_em", { withTimezone: true }).notNull().defaultNow(),
    terminadoEm: timestamp("terminado_em", { withTimezone: true }),
  },
  (t) => [index("posts_prontos_marca_estado").on(t.clienteId, t.estado), uniqueIndex("posts_prontos_um_publicando_por_marca").on(t.clienteId).where(sql`${t.estado} = 'publicando'`)],
);
export type PostPronto = typeof postsProntos.$inferSelect;

/**
 * Subindo: a edição foi aberta e o vídeo ainda não começou a chegar. Enviando: o corpo do vídeo está chegando (a reserva do envio, um UPDATE condicional; a limpeza de 45 minutos recolhe o que morreu). Guardado: o vídeo chegou inteiro, foi conferido (duração, qualidade, som) e espera a transcrição. Transcrevendo: o worker está ouvindo
 * o áudio. Transcrito: as palavras com tempo e a curva de energia estão guardadas e o motor de corte já pode trabalhar. Falhou: recusada ou parada, com a frase em `motivo`. Expirada: o vídeo
 * bruto (e o editado, se houve) já foi apagado pela guarda e não há mais o que fazer com ela.
 *
 * E47 PR 3 (a decisão da edição): Decidindo: o worker está pedindo à IA o que fica no vídeo, o título e as correções da legenda, e conferindo o resultado. Decidido: a decisão passou nas
 * conferências do código e espera o verificador barato (a edição volta a este estado se a IA do verificador estava fora do ar). Verificado: decisão e verificador aprovaram; `resultado` tem
 * o plano de corte, a legenda e o título, prontos para o render (PR 4). Para revisão: reprovou nas duas tentativas; a edição não segue sozinha e o que foi tentado fica em `resultado`.
 */
/**
 * Os passos de uma edição. E47 PR 4 acrescenta o render: `verificado` (o plano está pronto) é também "esperando a vez da prévia"; `montando_previa` -> `previa_pronta` (a pessoa assiste e
 * decide); `aprovada` é "esperando a vez do vídeo final"; `montando_final` -> `pronta` (o MP4 final, com 7 dias de guarda). "Refazer com motivo" volta de `previa_pronta` a `transcrito`.
 */
export type EstadoDaEdicao =
  | "subindo"
  | "enviando"
  | "guardado"
  | "transcrevendo"
  | "transcrito"
  | "decidindo"
  | "decidido"
  | "verificado"
  | "montando_previa"
  | "previa_pronta"
  | "aprovada"
  | "montando_final"
  | "pronta"
  | "para_revisao"
  | "falhou"
  | "expirada";

/** A curva de energia do áudio (dB em janelas de 10 ms, com uma casa) guardada junto das palavras: o motor de corte (`src/edicao/`) precisa dela, e o bruto não fica guardado para recalcular. */
export type EnergiaGuardada = { db: number[]; duracao: number };

/**
 * E47 PR 3: o que o modelo forte decidiu para uma edição, SEMPRE por índice de palavra (nunca por segundo inventado): quais trechos ficam, qual tentativa do gancho abre o vídeo, o título do
 * primeiro quadro, as correções de nome para a legenda e os avisos para a pessoa. É a entrada do motor de corte; o cálculo dos tempos é do código (`src/edicao/`).
 */
export type DecisaoDaEdicao = {
  trechos: { deIndice: number; ateIndice: number; motivo: string; transicao: "nenhuma" | "combinar" | "direita" | "desfocar" }[];
  gancho: { deIndice: number; ateIndice: number; tentativasDescartadas: number; porQue: string };
  titulo: { texto: string; subtitulo: string | null };
  correcoesDaLegenda: { de: string; para: string }[];
  avisos: string[];
};

/** A conferência do vídeo montado (a prévia): o que o ffmpeg mediu e o que o código achou. Texto técnico, só o admin lê; nada da fala. */
export type ConferenciaDoVideo = {
  /** Quantas vezes o vídeo foi montado e conferido (1, ou 2 se a primeira teve defeito grave). */
  rodada: number;
  desfecho: "ok" | "aviso" | "refeito" | "revisao" | "nao-conferido";
  graves: string[];
  leves: string[];
  medidas: Record<string, number | boolean | null>;
  segundosDaConferencia: number;
  conferidaEm: string;
};

/** O plano de edição pronto para o render: o `Edl` do motor, a legenda (blocos e SubRip), o título e o que a conferência achou. Guardado em `edicoes.resultado`. */
export type ResultadoDaEdicao = {
  edl: Edl;
  legenda: Legendas;
  titulo: { texto: string; subtitulo: string | null };
  avisos: string[];
  /** Quantas decisões o modelo forte precisou (1 ou 2) e o que cada conferência achou, em texto técnico (só o admin lê). */
  tentativas: number;
  problemas: string[];
  verificadaEm: string | null;
};

/**
 * E47 PR 2: uma edição de vídeo pela IA. A pessoa grava com o roteiro do dia, sobe o vídeo bruto (`PUT /api/edicao/<id>/video`), o servidor confere e guarda num volume próprio, e o worker
 * transcreve com palavras e tempos. Os caminhos dos arquivos são relativos ao volume (`EDICAO_PASTA`), nunca absolutos. O bruto sai sozinho em 48 horas (`bruto_expira_em`) e o editado em
 * 7 dias (`editado_expira_em`); ao sair, as palavras e a curva de energia também são apagadas (são a fala da pessoa). A linha continua, para a conta do mês e o histórico.
 * Uma edição que falhou antes de gastar não conta nas 30 do mês.
 */
export const edicoes = pgTable(
  "edicoes",
  {
    id: id(),
    /** O id que o navegador vê (R7: opaco, no lugar do número sequencial). Nunca basta sozinho: a busca é sempre junto da marca da sessão (`servicos/edicao-id-publico.ts`). */
    idPublico: uuid("id_publico").notNull().defaultRandom(),
    clienteId: integer("cliente_id")
      .notNull()
      .references(() => clientes.id),
    roteiroId: integer("roteiro_id")
      .notNull()
      .references(() => roteiros.id),
    estado: text("estado").$type<EstadoDaEdicao>().notNull().default("subindo"),
    /** A frase de falha em língua de gente (`textos/edicao.ts`). */
    motivo: text("motivo"),
    tamanhoBytes: integer("tamanho_bytes").notNull(),
    tipoDoArquivo: text("tipo_do_arquivo").notNull(),
    /** Relativos ao volume de edição. `null` enquanto não existe (ou depois de apagado). */
    caminhoBruto: text("caminho_bruto"),
    caminhoEditado: text("caminho_editado"),
    /** O que o ffprobe leu do bruto: duração, tamanho da imagem como a pessoa vê (já girada) e a rotação gravada no arquivo. */
    duracaoS: numeric("duracao_s", { precision: 8, scale: 3 }),
    largura: integer("largura"),
    altura: integer("altura"),
    rotacao: integer("rotacao"),
    /** Quantas vezes o worker pegou esta edição para transcrever (a Groq pode falhar; depois de 3, a edição falha de vez). */
    tentativas: integer("tentativas").notNull().default(0),
    /** O idioma que a Groq ouviu, quando ela diz. */
    idioma: text("idioma"),
    palavras: jsonb("palavras").$type<PalavraFalada[]>(),
    energia: jsonb("energia").$type<EnergiaGuardada>(),
    /** E47 PR 3: a decisão do modelo forte (por índice de palavra) e o plano que o motor tirou dela. Saem junto com o bruto/editado (têm a fala da pessoa). */
    decisao: jsonb("decisao").$type<DecisaoDaEdicao>(),
    resultado: jsonb("resultado").$type<ResultadoDaEdicao>(),
    /** E47 PR 3: quantas vezes o worker pegou esta edição para decidir (a IA pode estar fora do ar; depois de 3, a edição falha de vez). */
    tentativasDaDecisao: integer("tentativas_da_decisao").notNull().default(0),
    /** Em dólar: a transcrição na Groq e a IA da decisão e do verificador (E47 PR 3). */
    custoTranscricaoUsd: numeric("custo_transcricao_usd", { precision: 10, scale: 6 }).notNull().default("0"),
    custoIaUsd: numeric("custo_ia_usd", { precision: 10, scale: 6 }).notNull().default("0"),
    criadaPor: text("criada_por").references(() => user.id, { onDelete: "set null" }),
    criadaEm: timestamp("criada_em", { withTimezone: true }).notNull().defaultNow(),
    atualizadaEm: timestamp("atualizada_em", { withTimezone: true }).notNull().defaultNow(),
    /** Quando o bruto chegou inteiro e foi aceito. */
    recebidaEm: timestamp("recebida_em", { withTimezone: true }),
    brutoExpiraEm: timestamp("bruto_expira_em", { withTimezone: true }),
    brutoApagadoEm: timestamp("bruto_apagado_em", { withTimezone: true }),
    editadoExpiraEm: timestamp("editado_expira_em", { withTimezone: true }),
    editadoApagadoEm: timestamp("editado_apagado_em", { withTimezone: true }),
    /** E47 PR 4: a prévia 540p (`previa/ed-<id>.mp4`), que sai junto com o bruto; o que a pessoa assiste antes de aprovar. */
    caminhoPrevia: text("caminho_previa"),
    /** E47 PR 4: quanto do render em curso já foi feito (0 a 100), para a tela mostrar o andamento. `null` fora de um render. */
    progressoDoRender: integer("progresso_do_render"),
    /** E47 PR 4: quantas vezes o worker de render pegou esta edição (a prévia e o final contam separado, zerando entre eles); depois de 3 a edição falha de vez. */
    tentativasDoRender: integer("tentativas_do_render").notNull().default(0),
    /** E47 PR 4: o que a pessoa pediu ao "Refazer com motivo" (até 3 pedidos); entra na decisão seguinte. Saem junto com o bruto (podem citar a fala). */
    pedidosDeAjuste: jsonb("pedidos_de_ajuste").$type<string[]>(),
    /** E47 PR 4: quantas vezes a pessoa pediu para refazer (teto de 3, porque cada uma é outra decisão da IA e outra prévia). */
    refeitas: integer("refeitas").notNull().default(0),
    /** Conferência do vídeo montado (a prévia), antes de a pessoa ver. Zerada quando a pessoa pede para refazer com motivo. */
    conferenciaDoVideo: jsonb("conferencia_do_video").$type<ConferenciaDoVideo>(),
    /**
     * PR 3 do editor (vários vídeos por edição): a timeline do editor novo, ao lado do `Edl` antigo de `resultado`. Nada do app lê nem grava esta coluna ainda (a PR 4 em diante). Tem a fala da pessoa
     * (legenda e cortes), então a limpeza a zera junto com `resultado` e `decisao`. O tipo é `unknown` de propósito: o formato é dos pacotes do editor e só entra aqui quando alguém passar a gravá-lo.
     */
    timeline: jsonb("timeline").$type<unknown>(),
    /** PR 3 do editor: qual dos dois formatos vale. 1 é o `Edl` da E47 em `resultado` (todas as edições que existem hoje); a timeline ganha outro número quando passar a ser gravada. */
    versaoResultado: integer("versao_resultado").notNull().default(1),
  },
  (t) => [index("edicoes_marca_mes").on(t.clienteId, t.criadaEm), index("edicoes_marca_roteiro").on(t.clienteId, t.roteiroId), uniqueIndex("edicoes_id_publico").on(t.idPublico),
    // Alvo da chave estrangeira composta de `edicao_arquivos` (a marca do arquivo é a da edição). `id` já é único; o índice existe só porque o Postgres exige um índice único na coluna referenciada.
    uniqueIndex("edicoes_id_cliente").on(t.id, t.clienteId),
  ],
);
export type Edicao = typeof edicoes.$inferSelect;

/**
 * Subindo: a linha foi reservada e o vídeo ainda não chegou inteiro. Guardado: chegou, foi medido pelo servidor e espera. Analisando e analisado: a IA está olhando o take (ou a referência) e já olhou.
 * Falhou: o envio ou a análise não deu certo. Apagado: a guarda venceu e o arquivo saiu do volume (a linha fica, sem o caminho, para o histórico). A coluna é texto e este tipo é só do código (como em `edicoes`).
 */
export type EstadoDoArquivoDaEdicao = "subindo" | "guardado" | "analisando" | "analisado" | "falhou" | "apagado";

/**
 * PR 3 do editor: um vídeo de uma edição que tem vários. `take` é o que a pessoa grava e `referencia` é o vídeo que ela escolhe para imitar. A edição antiga (E47) guarda o bruto em `edicoes.caminho_bruto`
 * e não usa esta tabela; nada do app a lê ou grava ainda (a PR 4 em diante), só a limpeza (`servicos/limpar-arquivos-da-edicao.ts`).
 *
 * Segurança (R1, R3, R4 e R7 de `docs/seguranca-aba-edicao-exigencias.md` do editor):
 *  - `id` é UUID v4, o único que pode aparecer fora do servidor. Toda consulta filtra também por `cliente_id` (a marca da sessão), e `cliente_id` é copiado da edição dona, nunca de quem pede.
 *  - O banco só aceita `caminho` igual ao nome que o servidor gera (`take/m<marca>/<id>.video` ou `referencia/m<marca>/<id>.video`): nada que veio do navegador vira nome de arquivo.
 *  - `ordem` é a ordem de cada tipo dentro da edição e nunca se repete (nem depois de apagar). Contar e gravar acontece na mesma transação (`servicos/edicao-arquivos.ts`).
 *  - `tamanho_bytes` e `duracao_s` valem o que o servidor mediu quando o arquivo chega (estado `guardado`); antes disso, `tamanho_bytes` é o tamanho declarado e `duracao_s` é nulo.
 *  - `expira_em` é a guarda do arquivo (48 horas, como o bruto da E47); `apagado_em` marca que ele já saiu do volume.
 * `edicao_id` apaga em cascata (a linha da edição sair leva as linhas dos arquivos; o arquivo no volume sai pela varredura de órfãos) e `cliente_id` recusa (uma marca com edições não some).
 */
export const edicaoArquivos = pgTable(
  "edicao_arquivos",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    edicaoId: integer("edicao_id")
      .notNull()
      .references(() => edicoes.id, { onDelete: "cascade" }),
    clienteId: integer("cliente_id")
      .notNull()
      .references(() => clientes.id),
    tipo: text("tipo").$type<TipoDeArquivoDaEdicao>().notNull(),
    /** Relativo ao volume de edição. `null` quando o arquivo ainda não está lá ou já saiu. */
    caminho: text("caminho"),
    tamanhoBytes: integer("tamanho_bytes").notNull(),
    duracaoS: numeric("duracao_s", { precision: 8, scale: 3 }),
    estado: text("estado").$type<EstadoDoArquivoDaEdicao>().notNull().default("subindo"),
    ordem: integer("ordem").notNull(),
    expiraEm: timestamp("expira_em", { withTimezone: true }).notNull(),
    apagadoEm: timestamp("apagado_em", { withTimezone: true }),
    criadoEm: criadoEm(),
    atualizadoEm: timestamp("atualizado_em", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index("edicao_arquivos_edicao").on(t.edicaoId),
    index("edicao_arquivos_marca").on(t.clienteId),
    uniqueIndex("edicao_arquivos_ordem").on(t.edicaoId, t.tipo, t.ordem),
    index("edicao_arquivos_vencendo").on(t.expiraEm).where(sql`${t.apagadoEm} is null`),
    // O banco recusa um arquivo cuja marca não é a da edição (além das duas chaves simples acima, que aceitam as duas marcas separadas).
    foreignKey({ name: "edicao_arquivos_edicao_marca_fk", columns: [t.edicaoId, t.clienteId], foreignColumns: [edicoes.id, edicoes.clienteId] }).onDelete("cascade"),
    check("edicao_arquivos_tipo_valido", sql`${t.tipo} in ('take', 'referencia')`),
    check("edicao_arquivos_tamanho_positivo", sql`${t.tamanhoBytes} > 0`),
    check("edicao_arquivos_ordem_positiva", sql`${t.ordem} > 0`),
    check("edicao_arquivos_caminho_do_servidor", sql`${t.caminho} is null or ${t.caminho} = ${t.tipo} || '/m' || ${t.clienteId}::text || '/' || ${t.id}::text || '.video'`),
  ],
);
export type ArquivoDaEdicao = typeof edicaoArquivos.$inferSelect;

/**
 * E19 PR 1: os pedidos de exclusão de dados que a Meta mandou (o aviso assinado de "a pessoa removeu o aplicativo e pediu para apagar"). O `codigo` é o que a Meta mostra à pessoa e
 * o que a página pública de status lê (`/dados/exclusao?codigo=...`). Não guarda o id da pessoa nem de quem quer que seja: só que o pedido chegou, quando foi atendido e quantas ligações
 * foram apagadas.
 */
export const exclusoesMeta = pgTable(
  "exclusoes_meta",
  {
    id: id(),
    codigo: text("codigo").notNull(),
    recebidoEm: timestamp("recebido_em", { withTimezone: true }).notNull().defaultNow(),
    concluidoEm: timestamp("concluido_em", { withTimezone: true }),
    ligacoesApagadas: integer("ligacoes_apagadas").notNull().default(0),
  },
  (t) => [uniqueIndex("exclusoes_meta_codigo").on(t.codigo)],
);

/**
 * Como o cliente avaliou a geracao. "outro_angulo" e o nome antigo do fluxo
 * de reprovar (etapa 11); linhas gravadas antes da E27 continuam com esse
 * valor, nunca reescritas. "reprovado" e o fluxo novo (E27, parte 1),
 * sempre com `motivosAvaliacao` preenchido.
 */
export type AvaliacaoGeracao = "gostei" | "nao_gostei" | "outro_angulo" | "reprovado";

/** Registro de toda chamada de IA (escopo 5.9): entrada, saida, custo e nota. */
export const geracoesIA = pgTable("geracoes_ia", {
  id: id(),
  tarefa: text("tarefa").notNull(),
  versaoPrompt: text("versao_prompt").notNull(),
  modelo: text("modelo").notNull(),
  /** Nulo em tarefas de nicho ou do sistema, sem cliente especifico. */
  clienteId: integer("cliente_id").references(() => clientes.id),
  /** Nunca inclui dado de outro cliente (isolamento entre clientes). */
  entradas: jsonb("entradas").$type<Record<string, unknown>>().notNull(),
  /** ids de video ou noticia usados como evidencia. */
  evidencias: jsonb("evidencias").$type<number[]>().notNull().default([]),
  saida: jsonb("saida").$type<Record<string, unknown>>(),
  tokensEntrada: integer("tokens_entrada").notNull().default(0),
  tokensSaida: integer("tokens_saida").notNull().default(0),
  tokensCache: integer("tokens_cache").notNull().default(0),
  custoUsd: numeric("custo_usd", { precision: 10, scale: 6 }).notNull().default("0"),
  /**
   * Custo que falta no admin: o ramo (setor) da geração, para a aba Custos separar o custo por ramo de verdade. Preenchido por `registrarGeracao`: o que a chamada diz, senão o `nichoId` das
   * entradas (tarefas de ramo), senão o ramo do vídeo (`entradas.videoId`), senão o ramo da conta (`clienteId`). Nulo em toda geração anterior a esta coluna e nas que não são de ramo.
   */
  ramoId: integer("ramo_id").references(() => nichos.id, { onDelete: "set null" }),
  /**
   * R1, item 0b (pedido do Gustavo em 01/10, captura do celular, "sempre demora mais"): quanto
   * tempo a chamada à IA levou, do pedido à resposta. Nulo em toda geração registrada antes
   * desta coluna existir. Fonte de dado real para calibrar a frase de espera (`TelaEscrevendo`,
   * `esperaDuracao`) em vez de impressão.
   */
  duracaoMs: integer("duracao_ms"),
  avaliacao: text("avaliacao").$type<AvaliacaoGeracao>(),
  motivoAvaliacao: text("motivo_avaliacao"),
  /**
   * Ids de `MOTIVOS_REPROVACAO` (E27, parte 1): so preenchido quando
   * `avaliacao = "reprovado"`; nulo nas linhas antigas de "outro_angulo" e
   * em toda avaliacao que nao e reprovacao. `motivoAvaliacao` continua com
   * o texto livre, dos dois fluxos.
   */
  motivosAvaliacao: jsonb("motivos_avaliacao").$type<string[]>(),
  criadoEm: criadoEm(),
}, (t) => [index("geracoes_ia_criado_em").on(t.criadoEm), index("geracoes_ia_ramo").on(t.ramoId, t.criadoEm)]);

/**
 * A memória do cliente (E27, parte 2): o que ele reprovou vira regra dele.
 * Um job barato (`src/jobs/aprender-cliente.ts`) lê as reprovações dos
 * últimos 90 dias e substitui o conjunto de regras ativas de origem
 * "reprovacao" a cada rodada; "manual" fica reservado, nada grava ainda.
 * Sem chave estrangeira para a geração que originou a regra: a regra é um
 * resumo consolidado, não um vínculo com uma reprovação específica.
 */
export type OrigemAprendizado = "reprovacao" | "manual";

export const aprendizadoCliente = pgTable(
  "aprendizado_cliente",
  {
    id: id(),
    clienteId: integer("cliente_id")
      .notNull()
      .references(() => clientes.id),
    /** Uma frase, em português de gente (tarefa `aprenderCliente`). */
    regra: text("regra").notNull(),
    /** Id de `MOTIVOS_REPROVACAO`; nulo quando a regra veio só do texto livre da reprovação. */
    motivoOrigem: text("motivo_origem"),
    /** Reprovações que sustentam esta regra nos últimos 90 dias; >= 2 é regra firme. */
    contagem: integer("contagem").notNull().default(1),
    primeiraEm: timestamp("primeira_em", { withTimezone: true }).notNull().defaultNow(),
    ultimaEm: timestamp("ultima_em", { withTimezone: true }).notNull().defaultNow(),
    /** Uma vez desativada (`"Não é bem assim"`), nunca volta sozinha, mesmo que o modelo a proponha de novo. */
    ativa: boolean("ativa").notNull().default(true),
    desativadaEm: timestamp("desativada_em", { withTimezone: true }),
    origem: text("origem").$type<OrigemAprendizado>().notNull().default("reprovacao"),
    criadoEm: criadoEm(),
    atualizadoEm: timestamp("atualizado_em", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("aprendizado_cliente_cliente_id").on(t.clienteId)],
);

export type Nicho = typeof nichos.$inferSelect;
export type Cliente = typeof clientes.$inferSelect;
export type Briefing = typeof briefings.$inferSelect;
export type Conta = typeof contas.$inferSelect;
export type Video = typeof videos.$inferSelect;
export type Noticia = typeof noticias.$inferSelect;
export type Roteiro = typeof roteiros.$inferSelect;

/**
 * E26 (4b): as três notas de uma versão do roteiro, escritas por um juiz separado (`ia/prompts/notaDaVersao.ts`). `viralizar`, `chamarem` e `lembrarem` vão de 0 a 10, uma casa; a do objetivo
 * que a pessoa escolheu ordena as versões. `fraseDoObjetivo` é o porquê dessa nota, e `jeitoDiferente` o jeito próprio de contar desta versão.
 */
export type NotasDaVersao = {
  viralizar: number;
  chamarem: number;
  lembrarem: number;
  fraseDoObjetivo: string;
  jeitoDiferente: string;
};

/**
 * E26 (4b): uma VERSÃO de roteiro ainda não escolhida. A pessoa recebe três jeitos de gravar o mesmo tema, lê cada um inteiro e fica com um ("Ficar com esta"); só aí nasce o roteiro de
 * verdade (a linha de `roteiros`), com a mesma cópia do que foi gerado. Por isso as versões moram numa tabela própria e não em `roteiros`: três linhas de roteiro a cada geração entrariam na
 * agenda do Hoje, no Histórico, no planejador, no lembrete e na curva sem ninguém ter escolhido nenhuma.
 *
 * `grupo` junta as versões escritas para o mesmo tema e o mesmo objetivo (um texto, não uma chave: nasce com a primeira). `parametros` é o pedido de geração como veio (para "Gerar outra" escrever
 * mais uma igual: o pedido e o tema já resolvido uma vez, `{ pedido, tema }`, ver `ParametrosDaVersao`), `valores` é a linha de `roteiros` pronta, sem a marca. `notas` é nulo enquanto o juiz não respondeu (ou quando falhou: a tela mostra a versão sem nota e ordena pela ordem de
 * escrita). `escolhidaEm` e `roteiroId` dizem que esta versão virou o roteiro do dia.
 */
export const versoesDoRoteiro = pgTable(
  "versoes_do_roteiro",
  {
    id: id(),
    clienteId: integer("cliente_id")
      .notNull()
      .references(() => clientes.id, { onDelete: "cascade" }),
    grupo: text("grupo").notNull(),
    ordem: integer("ordem").notNull(),
    parametros: jsonb("parametros").$type<Record<string, unknown>>().notNull(),
    valores: jsonb("valores").$type<Record<string, unknown>>().notNull(),
    notas: jsonb("notas").$type<NotasDaVersao>(),
    escolhidaEm: timestamp("escolhida_em", { withTimezone: true }),
    roteiroId: integer("roteiro_id").references(() => roteiros.id, { onDelete: "set null" }),
    criadoEm: criadoEm(),
  },
  (t) => [uniqueIndex("versoes_do_roteiro_grupo_ordem").on(t.grupo, t.ordem), index("versoes_do_roteiro_cliente").on(t.clienteId, t.criadoEm)],
);
/**
 * E57a: quem preencheu o "Quero testar" da página de entrada (`/`). Não é conta nem cliente: é um contato que pediu para falar sobre o teste. Só o admin lê (lista em
 * `/admin/interessados`). `email` é guardado em minúsculas e é único: inscrever o mesmo e-mail de novo não cria outra linha nem outro aviso (e a resposta é a mesma, para a
 * página não revelar quem já está na lista). `whatsapp` são só dígitos, com DDD e sem o 55. `aceitouContatoEm` é o aceite do contato (LGPD): sem ele a linha não existe.
 * Nenhum IP é guardado.
 */
export const interessados = pgTable(
  "interessados",
  {
    id: id(),
    nome: text("nome").notNull(),
    email: text("email").notNull(),
    whatsapp: text("whatsapp").notNull(),
    ramo: text("ramo").notNull(),
    aceitouContatoEm: timestamp("aceitou_contato_em", { withTimezone: true }).notNull(),
    criadoEm: criadoEm(),
  },
  (t) => [uniqueIndex("interessados_email").on(t.email), index("interessados_criado_em").on(t.criadoEm)],
);

export type VersaoDoRoteiro = typeof versoesDoRoteiro.$inferSelect;

/**
 * E22 PR 1: o estado da assinatura de uma marca no Stripe (plano trimestral, `escopo` 5.x / `PROXIMO.md`, E22). Uma linha por assinatura do Stripe (a marca pode ter uma cancelada
 * e uma nova depois). Só guarda os ids e o estado que o webhook trouxe; nunca número de cartão. `ultimoEventoEm` é o `created` do evento que escreveu por último: um evento mais
 * velho que ele não desfaz o mais novo (o Stripe não garante a ordem de entrega).
 */
export type StatusAssinatura = "incomplete" | "incomplete_expired" | "trialing" | "active" | "past_due" | "canceled" | "unpaid" | "paused";

export const assinaturas = pgTable(
  "assinaturas",
  {
    id: id(),
    /**
     * `restrict`, não `cascade` (E22 PR 3): apagar a marca não leva a assinatura junto, porque o Stripe continuaria cobrando uma conta que não existe mais. O caminho de apagar marca
     * (`servicos/apagar-marca.ts`) cancela no Stripe e apaga a linha da assinatura antes de apagar a marca; qualquer outro `delete from clientes` é recusado pelo banco.
     */
    clienteId: integer("cliente_id")
      .notNull()
      .references(() => clientes.id, { onDelete: "restrict" }),
    status: text("status").$type<StatusAssinatura>().notNull(),
    stripeClienteId: text("stripe_cliente_id").notNull(),
    stripeAssinaturaId: text("stripe_assinatura_id").notNull(),
    stripePrecoId: text("stripe_preco_id"),
    periodoInicio: timestamp("periodo_inicio", { withTimezone: true }),
    periodoFim: timestamp("periodo_fim", { withTimezone: true }),
    /** A pessoa cancelou no portal e a assinatura vale até o fim do período já pago. */
    cancelaNoFimDoPeriodo: boolean("cancela_no_fim_do_periodo").notNull().default(false),
    ultimoEventoEm: timestamp("ultimo_evento_em", { withTimezone: true }).notNull(),
    /** E22, o teste grátis: quando o e-mail "seu teste acaba em 2 dias" saiu (a trava para não mandar duas vezes). Nulo: ainda não mandou. */
    lembreteFimDoTesteEm: timestamp("lembrete_fim_do_teste_em", { withTimezone: true }),
    /** A assinatura começou como teste grátis (o Stripe a criou `trialing`, ou o aviso traz `trial_start`). Nunca volta para falso. Com `primeiroPagamentoEm` nulo, é o que separa "o teste terminou" de "a assinatura terminou". */
    comecouComoTeste: boolean("comecou_como_teste").notNull().default(false),
    /** Quando chegou o primeiro pagamento de verdade (fatura paga com valor, ou assinatura `active`). Nulo: ninguém nunca pagou por esta assinatura. */
    primeiroPagamentoEm: timestamp("primeiro_pagamento_em", { withTimezone: true }),
    /** Desde quando o status é `past_due` (o cartão falhou); nulo fora desse status. A tolerância de quem nunca pagou conta daqui. */
    atrasadaDesde: timestamp("atrasada_desde", { withTimezone: true }),
    /** O Stripe diz que a assinatura tem forma de pagamento (`default_payment_method` no aviso). No teste sem cartão, é o que diz se a pessoa já cadastrou o cartão. */
    temFormaDePagamento: boolean("tem_forma_de_pagamento").notNull().default(false),
    /** Quando saiu o e-mail "o seu teste grátis terminou" (uma vez só). Nulo: ainda não mandou. */
    fimDoTesteAvisadoEm: timestamp("fim_do_teste_avisado_em", { withTimezone: true }),
    criadoEm: criadoEm(),
    atualizadoEm: timestamp("atualizado_em", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex("assinaturas_stripe_assinatura").on(t.stripeAssinaturaId), index("assinaturas_cliente").on(t.clienteId)],
);
export type Assinatura = typeof assinaturas.$inferSelect;

/**
 * E22 PR 1: os eventos do Stripe já tratados. O `eventoId` é único: o webhook insere aqui na mesma transação que trata o evento, e um evento repetido (o Stripe reenvia) bate
 * no índice e não faz nada. Só entra evento nosso (com `metadata.produto = roteiros`); os do OdontoTech, que chegam na mesma conta, são ignorados sem deixar rastro.
 */
export const eventosStripe = pgTable(
  "eventos_stripe",
  {
    id: id(),
    eventoId: text("evento_id").notNull(),
    tipo: text("tipo").notNull(),
    recebidoEm: timestamp("recebido_em", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex("eventos_stripe_evento").on(t.eventoId)],
);
export type EventoStripe = typeof eventosStripe.$inferSelect;

/**
 * A capa do vídeo guardada do nosso lado (hotfix de 22/10/2026). O link da capa do Instagram (`videos.capa_url`) é um link assinado do CDN da Meta e vence em dias; um vídeo coletado em 01/10 já devolvia 403
 * em 22/10 e a Referência virava um quadro preto. Aqui fica uma linha por vídeo: `guardada` com os bytes do JPEG como vieram (teto de 300 KB, `servicos/capas.ts`), ou `vencida` quando o link já não
 * abre (sem bytes; a tela mostra o embed ou um quadro neutro, nunca preto); `grande` quando passou do teto e não coube (a tela usa o link enquanto ele vale); `tentando` quando a rede falhou e o job volta
 * a tentar. Quando uma recoleta traz um link novo (`url_tentada` diferente do `capa_url`), o job tenta de novo, mesmo se a anterior venceu. Capa de vídeo é dado público da plataforma, igual para todas as marcas; a rota `/api/capa/<videoId>` só serve a quem está logado.
 */
export type SituacaoDaCapa = "guardada" | "vencida" | "grande" | "tentando";

export const capasVideo = pgTable("capas_video", {
  videoId: integer("video_id")
    .primaryKey()
    .references(() => videos.id, { onDelete: "cascade" }),
  situacao: text("situacao").$type<SituacaoDaCapa>().notNull(),
  /** O tipo da imagem como a plataforma devolveu ("image/jpeg"); nulo quando a capa venceu. */
  tipo: text("tipo"),
  bytes: bytea("bytes"),
  /** O link que o job tentou por último; se o `capa_url` do vídeo mudar (recoleta com link novo), vale tentar de novo. */
  urlTentada: text("url_tentada"),
  /** Quantas vezes o link já foi tentado sem dar certo por motivo passageiro (rede, 5xx): depois do teto o job desiste e marca vencida. */
  tentativas: integer("tentativas").notNull().default(0),
  criadoEm: criadoEm(),
  atualizadoEm: timestamp("atualizado_em", { withTimezone: true }).notNull().defaultNow(),
});
export type CapaVideo = typeof capasVideo.$inferSelect;

/**
 * E22 PR 2, item 0b: o Checkout aberto de cada marca. Uma linha por marca (índice único): o segundo clique em "Assinar" reaproveita a sessão que o primeiro abriu em vez de criar
 * outra (duas sessões abertas deixariam a pessoa pagar duas vezes). Só o id da sessão fica aqui; o endereço do pagamento o Stripe devolve de novo quando a sessão ainda está aberta.
 */
export const checkoutsStripe = pgTable(
  "checkouts_stripe",
  {
    id: id(),
    clienteId: integer("cliente_id")
      .notNull()
      .references(() => clientes.id, { onDelete: "cascade" }),
    stripeSessaoId: text("stripe_sessao_id").notNull(),
    criadoEm: criadoEm(),
  },
  (t) => [uniqueIndex("checkouts_stripe_cliente").on(t.clienteId)],
);
export type CheckoutStripe = typeof checkoutsStripe.$inferSelect;

/**
 * E63 PR 1: a marca nasceu do cadastro sozinho (a pessoa criou a conta pela página, sem o admin). Uma linha por marca de cadastro próprio, e é ela que diz quem está sujeito à
 * confirmação do e-mail e aos tetos do teste: contas que o admin criou nunca têm linha aqui e nada muda para elas. `termosVersao` é a versão dos termos aceita na tela (a data
 * de `VERSAO_TERMOS_EM` vigente no dia), gravada junto de `preferencias_usuario.aceitou_termos_em`.
 */
export const cadastrosProprios = pgTable(
  "cadastros_proprios",
  {
    usuarioId: text("usuario_id")
      .primaryKey()
      .references(() => user.id, { onDelete: "cascade" }),
    clienteId: integer("cliente_id")
      .notNull()
      .references(() => clientes.id, { onDelete: "cascade" }),
    termosVersao: text("termos_versao").notNull(),
    criadoEm: criadoEm(),
  },
  (t) => [uniqueIndex("cadastros_proprios_cliente").on(t.clienteId), index("cadastros_proprios_criado_em").on(t.criadoEm)],
);

/**
 * E63 PR 1: o link de confirmar o e-mail. Só o hash do código fica aqui (o código vai no e-mail); vale até `expiraEm` e só uma vez (`usadoEm`). Cada envio é uma linha, e é a contagem
 * delas por pessoa que limita o reenvio.
 */
export const confirmacoesDeEmail = pgTable(
  "confirmacoes_de_email",
  {
    id: id(),
    usuarioId: text("usuario_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    codigoHash: text("codigo_hash").notNull().unique(),
    expiraEm: timestamp("expira_em", { withTimezone: true }).notNull(),
    usadoEm: timestamp("usado_em", { withTimezone: true }),
    criadoEm: criadoEm(),
  },
  (t) => [index("confirmacoes_de_email_usuario").on(t.usuarioId, t.criadoEm)],
);

/** E63 PR 1: o setor que nasceu porque uma marca de cadastro próprio escolheu um ramo novo (e a pesquisa de setor, que gasta Apify e YouTube, começou sozinha). O teto de ramos novos por dia conta estas linhas. */
export const setoresDeCadastro = pgTable("setores_de_cadastro", {
  nichoId: integer("nicho_id")
    .primaryKey()
    .references(() => nichos.id, { onDelete: "cascade" }),
  criadoEm: criadoEm(),
});

export type AvaliacaoTema = typeof avaliacoesTema.$inferSelect;
export type GeracaoIA = typeof geracoesIA.$inferSelect;
export type ExecucaoJob = typeof execucoesJob.$inferSelect;
export type ConsumoApi = typeof consumoApi.$inferSelect;
export type AprendizadoCliente = typeof aprendizadoCliente.$inferSelect;
export type ContextoMarca = typeof contextoMarca.$inferSelect;
export type ContextoMarcaItem = typeof contextoMarcaItens.$inferSelect;
export type PedidoDeRamo = typeof pedidosDeRamo.$inferSelect;
export type Interessado = typeof interessados.$inferSelect;
export type CadastroProprio = typeof cadastrosProprios.$inferSelect;

/**
 * E65 PR 1: o carrossel (um formato novo, ao lado do roteiro: 5, 7 ou 9 slides que ensinam, uma imagem 1080 por 1350 por slide, mais a legenda). Sempre preso a uma marca (`cliente_id`);
 * nenhuma consulta lê um carrossel sem filtrar pela marca da sessão. `origem` diz de onde o tema veio (`tema` do dia ou livre, `roteiro` já escrito, `noticia` do setor) e `origem_ref` guarda a
 * cópia do que o aplicativo viu (o id do roteiro ou da notícia, o título do tema), para o "De onde veio" não sumir depois. `slides` é a lista de `SlideDoCarrossel` (`config/carrossel.ts`).
 */
export const carrosseis = pgTable(
  "carrosseis",
  {
    id: id(),
    clienteId: integer("cliente_id")
      .notNull()
      .references(() => clientes.id, { onDelete: "cascade" }),
    origem: text("origem").$type<OrigemDoCarrossel>().notNull(),
    origemRef: jsonb("origem_ref").$type<Record<string, unknown>>(),
    tema: text("tema").notNull(),
    quantidade: integer("quantidade").notNull(),
    /** A cor de destaque, "#rrggbb": derivada da marca ou escolhida pela pessoa. */
    cor: text("cor").notNull(),
    slides: jsonb("slides").$type<SlideDoCarrossel[]>().notNull(),
    legenda: text("legenda").notNull(),
    hashtags: jsonb("hashtags").$type<string[]>().notNull(),
    estado: text("estado").$type<EstadoDoCarrossel>().notNull().default("gerado"),
    geracaoId: integer("geracao_id").references(() => geracoesIA.id, { onDelete: "set null" }),
    /** O que o código registrou ao gerar (por exemplo, um texto que teve de ser cortado para caber). */
    avisos: jsonb("avisos").$type<string[]>().notNull().default([]),
    criadoEm: criadoEm(),
    atualizadoEm: timestamp("atualizado_em", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("carrosseis_marca").on(t.clienteId, t.criadoEm)],
);
export type Carrossel = typeof carrosseis.$inferSelect;

/**
 * As fotos do cliente num carrossel (até 9, jpg, png ou webp): os bytes como vieram, guardados no banco como as capas de vídeo (`capas_video`). Presas à marca duas vezes (`cliente_id` e o
 * carrossel), para uma foto nunca servir a outra marca. Nunca imagem gerada.
 */
export const carrosselFotos = pgTable(
  "carrossel_fotos",
  {
    id: id(),
    carrosselId: integer("carrossel_id")
      .notNull()
      .references(() => carrosseis.id, { onDelete: "cascade" }),
    clienteId: integer("cliente_id")
      .notNull()
      .references(() => clientes.id, { onDelete: "cascade" }),
    ordem: integer("ordem").notNull(),
    tipo: text("tipo").notNull(),
    bytes: bytea("bytes").notNull(),
    tamanho: integer("tamanho").notNull(),
    /** Foto de paciente (E65 PR 5): só em marca de saúde, mandada com a autorização escrita do paciente confirmada; só ela entra em antes e depois e em resultado, e nunca em outro tipo de slide. */
    dePaciente: boolean("de_paciente").notNull().default(false),
    criadoEm: criadoEm(),
  },
  (t) => [index("carrossel_fotos_carrossel").on(t.carrosselId, t.ordem)],
);
export type CarrosselFoto = typeof carrosselFotos.$inferSelect;

/**
 * E69 PR A: a ilustracao de um slide do carrossel, gerada fora do aplicativo (o Codex da maquina do Gustavo, por enquanto) e mandada pelo admin. Uma por slide (`indice` a partir de 0, indice unico por
 * carrossel: mandar de novo troca a anterior), sempre em JPEG de 1080 por 1350. Presa a marca duas vezes (`cliente_id` e o carrossel), como as fotos. Nunca entra em antes e depois nem em resultado; a foto
 * da pessoa sempre vence. `generica` marca a imagem que nao e sobre o assunto do slide (recepcao, bancada): o render a desenha no estilo forte.
 */
export const carrosselIlustracoes = pgTable(
  "carrossel_ilustracoes",
  {
    id: id(),
    carrosselId: integer("carrossel_id")
      .notNull()
      .references(() => carrosseis.id, { onDelete: "cascade" }),
    clienteId: integer("cliente_id")
      .notNull()
      .references(() => clientes.id, { onDelete: "cascade" }),
    indice: integer("indice").notNull(),
    tipo: text("tipo").notNull(),
    bytes: bytea("bytes").notNull(),
    tamanho: integer("tamanho").notNull(),
    generica: boolean("generica").notNull().default(false),
    criadoEm: criadoEm(),
  },
  (t) => [uniqueIndex("carrossel_ilustracoes_slide").on(t.carrosselId, t.indice)],
);
export type CarrosselIlustracao = typeof carrosselIlustracoes.$inferSelect;

/**
 * E68 A2: o vídeo de animação de texto de um roteiro (sem ninguém na tela), o plano B do dia em que a pessoa não consegue gravar. Sempre preso a uma marca (`cliente_id`): nenhuma consulta lê uma
 * animação sem filtrar pela marca da sessão. Estados em `config/animacao-fila.ts`. `cenas` é o texto do roteiro (já passou pelo verificador) cortado em blocos curtos; `progresso` nulo quer dizer
 * "esperando a vez na fila", um número é "sendo montado agora". `codigoDoErro` é só um código curto (o erro técnico vai para o log), `motivo` é a frase para a pessoa. Os arquivos são relativos ao
 * volume de edição (`animacao/an-<id>-previa.mp4` e `animacao/an-<id>-final.mp4`). Uma animação por marca fora de um estado final (índice único parcial).
 */
export const animacoes = pgTable(
  "animacoes",
  {
    id: id(),
    clienteId: integer("cliente_id")
      .notNull()
      .references(() => clientes.id, { onDelete: "cascade" }),
    roteiroId: integer("roteiro_id")
      .notNull()
      .references(() => roteiros.id, { onDelete: "cascade" }),
    estado: text("estado").$type<EstadoDaAnimacao>().notNull().default("pedida"),
    molde: text("molde").notNull(),
    cenas: jsonb("cenas").$type<CenaDeEntrada[]>().notNull(),
    /** O texto das cenas que ficaram de fora por o roteiro passar dos limites do vídeo (a tela da prévia lista, nunca em silêncio). */
    foraDoVideo: jsonb("fora_do_video").$type<string[]>().notNull().default([]),
    /** A duração do vídeo, em segundos, como o montador calculou ao pedir (para a tela dizer quanto tempo costuma levar). */
    duracaoS: numeric("duracao_s", { precision: 8, scale: 3 }).notNull(),
    caminhoPrevia: text("caminho_previa"),
    caminhoFinal: text("caminho_final"),
    progresso: integer("progresso"),
    tentativas: integer("tentativas").notNull().default(0),
    motivo: text("motivo"),
    codigoDoErro: text("codigo_do_erro"),
    criadaPor: text("criada_por").references(() => user.id, { onDelete: "set null" }),
    criadaEm: criadoEm(),
    atualizadaEm: timestamp("atualizada_em", { withTimezone: true }).notNull().defaultNow(),
    /** Quando o vídeo final fica pronto + 7 dias: depois disso o arquivo e a linha saem na limpeza. */
    finalExpiraEm: timestamp("final_expira_em", { withTimezone: true }),
  },
  (t) => [
    index("animacoes_marca_roteiro").on(t.clienteId, t.roteiroId),
    uniqueIndex("animacoes_uma_em_andamento_por_marca")
      .on(t.clienteId)
      .where(sql`${t.estado} in ('pedida', 'fazendo_previa', 'previa_pronta', 'fazendo_final')`),
  ],
);
export type Animacao = typeof animacoes.$inferSelect;

/**
 * Convite de grupo (27/11/2026): um link de uso único que o admin gera para um dono de varias empresas (o Leandro e as clinicas dele). Só o hash do código fica aqui (o código vai no link,
 * mostrado uma vez). Quem abre o link cria a conta e a primeira empresa, no ramo (`nichoId`) do convite; depois cria outras até `marcasMax`. `cortesia` é a das marcas que nascem dele.
 * Sem cadastro próprio: estas marcas não entram em `cadastros_proprios` (sem teto de teste, sem faxina de 7 dias).
 */
export const convitesDeGrupo = pgTable(
  "convites_de_grupo",
  {
    id: id(),
    codigoHash: text("codigo_hash").notNull().unique(),
    rotulo: text("rotulo").notNull(),
    nichoId: integer("nicho_id")
      .notNull()
      .references(() => nichos.id),
    marcasMax: integer("marcas_max").notNull().default(5),
    cortesia: boolean("cortesia").notNull().default(true),
    expiraEm: timestamp("expira_em", { withTimezone: true }).notNull(),
    usadoPor: text("usado_por").references(() => user.id, { onDelete: "set null" }),
    usadoEm: timestamp("usado_em", { withTimezone: true }),
    desativadoEm: timestamp("desativado_em", { withTimezone: true }),
    criadoEm: criadoEm(),
  },
  () => [],
);

/** As empresas (marcas) que nasceram de um convite de grupo: é por esta tabela que o dono pode criar outras e dar acesso à equipe. */
export const marcasDoGrupo = pgTable(
  "marcas_do_grupo",
  {
    clienteId: integer("cliente_id")
      .primaryKey()
      .references(() => clientes.id, { onDelete: "cascade" }),
    conviteId: integer("convite_id")
      .notNull()
      .references(() => convitesDeGrupo.id, { onDelete: "cascade" }),
    usuarioId: text("usuario_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    criadaEm: timestamp("criada_em", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("marcas_do_grupo_usuario_id").on(t.usuarioId)],
);
