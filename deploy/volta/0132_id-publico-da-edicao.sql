-- Plano de volta da migracao 0132 (id publico da edicao).
--
-- Quase sempre NAO precisa rodar: o jeito mais seguro de voltar e subir de novo a imagem anterior (deploy/deploy.sh <sha anterior>). Ela ignora a coluna nova, e o que ela grava
-- ganha o id pelo valor padrao do banco.
--
-- PRIMEIRO suba a imagem anterior a esta PR, SEMPRE antes de rodar este arquivo: a imagem com a 0132 le a linha inteira de edicoes (inclusive id_publico), e apagar a coluna com
-- ela no ar quebra as telas e os jobs da edicao para todas as marcas.
--
-- A volta tira tambem a chave estrangeira composta de edicao_arquivos e o indice unico (id, cliente_id) de edicoes; as chaves simples continuam como estavam.
--
-- Os ids apagados nao voltam: ao aplicar de novo, cada edicao ganha um id NOVO, e qualquer link ja enviado deixa de valer.
--
-- ORDEM: a 0132 volta ANTES da 0131. Este arquivo recusa se houver migracao mais nova que a 0132.
--
-- CONFERENCIA ANTES DE SUBIR a 0132 (so leitura; precisa dar 0 linhas): arquivo de edicao cuja marca nao e a da edicao. Se a 0131 ainda nao estiver no banco, a tabela nem existe e nao ha o que conferir.
--   SELECT a.id, a.edicao_id, a.cliente_id AS marca_do_arquivo, e.cliente_id AS marca_da_edicao
--     FROM edicao_arquivos a LEFT JOIN edicoes e ON e.id = a.edicao_id
--    WHERE e.id IS NULL OR e.cliente_id <> a.cliente_id;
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
ALTER TABLE "edicao_arquivos" DROP CONSTRAINT IF EXISTS "edicao_arquivos_edicao_marca_fk";
DROP INDEX IF EXISTS "edicoes_id_cliente";
DROP INDEX IF EXISTS "edicoes_id_publico";
ALTER TABLE "edicoes" DROP COLUMN IF EXISTS "id_publico";
DELETE FROM "drizzle"."__drizzle_migrations" WHERE "created_at" = 1797290644512;
COMMIT;
