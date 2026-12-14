-- Plano de volta da migracao 0131 (PR 3 do editor: varios arquivos por edicao).
--
-- Quase sempre NAO precisa rodar: o jeito mais seguro de voltar e subir de novo a imagem anterior (deploy/deploy.sh <sha anterior>). Ela ignora a tabela e as colunas novas,
-- e o banco migrado continua servindo a imagem antiga. So rode este arquivo para desfazer a migracao em si (por exemplo, para gerar outra no lugar).
--
-- Antes de rodar: a PR 3 nao grava nada nas partes novas, mas confira que ninguem gravou (select count(*) from edicao_arquivos; select count(*) from edicoes where timeline is not null)
-- e, se houver linha, faca o backup (deploy/backup) primeiro: apagar a tabela e as colunas apaga o que estiver nelas.
--
-- Como rodar (so contra um banco que voce escolheu de proposito; nunca por engano contra producao):
--   psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f deploy/volta/0131_arquivos-da-edicao.sql
-- Depois disto, o `npm run db:migrate` aplica a 0131 de novo, se ela ainda estiver no journal (drizzle/meta/_journal.json).
BEGIN;
DROP TABLE IF EXISTS "edicao_arquivos";
ALTER TABLE "edicoes" DROP COLUMN IF EXISTS "timeline";
ALTER TABLE "edicoes" DROP COLUMN IF EXISTS "versao_resultado";
DELETE FROM "drizzle"."__drizzle_migrations" WHERE "created_at" = 1797283639858;
COMMIT;
