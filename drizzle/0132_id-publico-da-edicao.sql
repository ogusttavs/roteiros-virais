ALTER TABLE "edicoes" ADD COLUMN "id_publico" uuid DEFAULT gen_random_uuid() NOT NULL;--> statement-breakpoint
CREATE UNIQUE INDEX "edicoes_id_publico" ON "edicoes" USING btree ("id_publico");--> statement-breakpoint
CREATE UNIQUE INDEX "edicoes_id_cliente" ON "edicoes" USING btree ("id","cliente_id");--> statement-breakpoint
DO $$
DECLARE
  tortas integer;
BEGIN
  SELECT count(*) INTO tortas FROM "edicao_arquivos" a LEFT JOIN "edicoes" e ON e."id" = a."edicao_id" AND e."cliente_id" = a."cliente_id" WHERE e."id" IS NULL;
  IF tortas > 0 THEN
    RAISE EXCEPTION 'migracao 0132 parada: % arquivo(s) de edicao com marca diferente da marca da edicao; corrija antes (consulta de conferencia em deploy/volta/0132_id-publico-da-edicao.sql)', tortas;
  END IF;
END $$;--> statement-breakpoint
ALTER TABLE "edicao_arquivos" ADD CONSTRAINT "edicao_arquivos_edicao_marca_fk" FOREIGN KEY ("edicao_id","cliente_id") REFERENCES "public"."edicoes"("id","cliente_id") ON DELETE cascade ON UPDATE no action;
