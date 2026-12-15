-- Plano de volta da migracao 0131_avaliacoes-anteriores (nota de reserva do briefing).
--
-- Quase sempre NAO precisa rodar: o jeito mais seguro de voltar e subir de novo a imagem anterior (deploy/deploy.sh <sha anterior>). Ela ignora a coluna nova, e o que ela grava
-- recebe o valor padrao do banco ('{}').
--
-- PRIMEIRO suba a imagem anterior a esta PR, SEMPRE antes de rodar este arquivo: a imagem nova le a linha inteira de briefings (inclusive a coluna), e apagar a coluna com ela
-- no ar quebra o briefing de todas as marcas.
--
-- O que se perde: so as notas de reserva ainda nao consumidas; respostas e avaliacoes continuam como estao.
--
-- Este arquivo recusa se houver migracao mais nova aplicada.
--
-- Como rodar (so contra um banco que voce escolheu de proposito; nunca por engano contra producao):
--   psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f deploy/volta/0131_avaliacoes-anteriores.sql
BEGIN;
-- Recusa rodar se houver migracao mais nova aplicada: o migrador so aplica o que e mais novo que a ultima, entao esta nunca mais voltaria.
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM "drizzle"."__drizzle_migrations" WHERE "created_at" > 1797307430667) THEN
    RAISE EXCEPTION 'ha uma migracao mais nova que a das avaliacoes anteriores aplicada: desfaca a mais nova primeiro';
  END IF;
END $$;
ALTER TABLE "briefings" DROP COLUMN IF EXISTS "avaliacoes_anteriores";
DELETE FROM "drizzle"."__drizzle_migrations" WHERE "created_at" = 1797307430667;
COMMIT;
