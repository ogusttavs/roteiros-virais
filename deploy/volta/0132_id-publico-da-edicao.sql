-- Plano de volta da migracao 0132 (id publico da edicao).
--
-- Quase sempre NAO precisa rodar: o jeito mais seguro de voltar e subir de novo a imagem anterior (deploy/deploy.sh <sha anterior>). Ela ignora a coluna nova, e o que ela grava
-- ganha o id pelo valor padrao do banco.
--
-- PRIMEIRO suba a imagem anterior a esta PR, SEMPRE antes de rodar este arquivo: a imagem com a 0132 le a linha inteira de edicoes (inclusive id_publico), e apagar a coluna com
-- ela no ar quebra as telas e os jobs da edicao para todas as marcas.
--
-- Os ids apagados nao voltam: ao aplicar de novo, cada edicao ganha um id NOVO, e qualquer link ja enviado deixa de valer.
--
-- ORDEM: a 0132 volta ANTES da 0131. Este arquivo recusa se houver migracao mais nova que a 0132.
--
-- Como rodar (so contra um banco que voce escolheu de proposito; nunca por engano contra producao):
--   psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f deploy/volta/0132_id-publico-da-edicao.sql
BEGIN;
-- Recusa rodar se houver migracao mais nova aplicada: o migrador so aplica o que e mais novo que a ultima, entao a 0132 nunca mais voltaria.
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM "drizzle"."__drizzle_migrations" WHERE "created_at" > 1797290644512) THEN
    RAISE EXCEPTION 'ha uma migracao mais nova que a 0132 aplicada: desfaca a mais nova primeiro';
  END IF;
END $$;
DROP INDEX IF EXISTS "edicoes_id_publico";
ALTER TABLE "edicoes" DROP COLUMN IF EXISTS "id_publico";
DELETE FROM "drizzle"."__drizzle_migrations" WHERE "created_at" = 1797290644512;
COMMIT;
