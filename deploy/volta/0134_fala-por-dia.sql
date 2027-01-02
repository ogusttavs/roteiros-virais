-- Plano de volta da migracao 0134_fala-por-dia (teto diario de transcricao de voz por marca).
--
-- Quase sempre NAO precisa rodar: o jeito mais seguro de voltar e subir de novo a imagem anterior (deploy/deploy.sh <sha anterior>). Ela nem conhece a tabela nova, que
-- fica parada no banco.
--
-- PRIMEIRO suba a imagem anterior a esta PR, SEMPRE antes de rodar este arquivo: a imagem nova grava em fala_por_dia a cada fala, e apagar a tabela com ela no ar
-- quebra a transcricao de voz de todas as marcas.
--
-- O que se perde: so a contagem de segundos de fala de cada marca em cada dia (o teto recomeca do zero). Nenhum audio nem texto transcrito fica nesta tabela.
--
-- Este arquivo recusa se houver migracao mais nova aplicada.
--
-- Como rodar (so contra um banco que voce escolheu de proposito; nunca por engano contra producao):
--   psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f deploy/volta/0134_fala-por-dia.sql
BEGIN;
-- Recusa rodar se houver migracao mais nova aplicada: o migrador so aplica o que e mais novo que a ultima, entao esta nunca mais voltaria.
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM "drizzle"."__drizzle_migrations" WHERE "created_at" > 1798897013512) THEN
    RAISE EXCEPTION 'ha uma migracao mais nova que a de fala por dia aplicada: desfaca a mais nova primeiro';
  END IF;
END $$;
DROP TABLE IF EXISTS "fala_por_dia";
DELETE FROM "drizzle"."__drizzle_migrations" WHERE "created_at" = 1798897013512;
COMMIT;
