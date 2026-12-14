-- Plano de volta da migracao 0131 (PR 3 do editor: varios arquivos por edicao).
--
-- Quase sempre NAO precisa rodar: o jeito mais seguro de voltar e so subir de novo a imagem anterior (deploy/deploy.sh <sha anterior>). Ela ignora a tabela e as colunas novas,
-- e o banco migrado continua servindo a imagem antiga. So rode este arquivo para desfazer a migracao em si.
--
-- ORDEM, sem excecao:
--   1. PRIMEIRO suba a imagem anterior a PR 3. A imagem da PR 3 le a linha inteira de edicoes (inclusive timeline e versao_resultado): apagar essas colunas com ela no ar quebra as
--      telas e os jobs da edicao para todas as marcas.
--   2. Confira que ninguem gravou nas partes novas (select count(*) from edicao_arquivos; select count(*) from edicoes where timeline is not null); se houver linha, faca o backup
--      (deploy/backup) antes: apagar a tabela e as colunas apaga o que estiver nelas.
--   3. So entao rode este arquivo (so contra um banco que voce escolheu de proposito; nunca por engano contra producao):
--        psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f deploy/volta/0131_arquivos-da-edicao.sql
--
-- APLICAR DE NOVO: o `npm run db:migrate` so aplica migracao mais nova que a ultima aplicada. Ele traz a 0131 de volta somente se ela era a ultima; com uma 0132 ou outra mais nova
-- aplicada, apagar a linha da 0131 faria o migrador pula-la para sempre (e ainda assim dizer "Migracoes aplicadas"). Por isso este arquivo RECUSA rodar nesse caso: desfaca antes, com o
-- arquivo de volta de cada uma, da mais nova para a mais antiga; depois disso o `db:migrate` reaplica todas, na ordem.
BEGIN;
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM "drizzle"."__drizzle_migrations" WHERE "created_at" > 1797283639858) THEN
    RAISE EXCEPTION 'ha uma migracao mais nova que a 0131 aplicada: desfaca a mais nova primeiro';
  END IF;
END $$;
DROP TABLE IF EXISTS "edicao_arquivos";
ALTER TABLE "edicoes" DROP COLUMN IF EXISTS "timeline";
ALTER TABLE "edicoes" DROP COLUMN IF EXISTS "versao_resultado";
DELETE FROM "drizzle"."__drizzle_migrations" WHERE "created_at" = 1797283639858;
COMMIT;
