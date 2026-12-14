ALTER TABLE "edicoes" ADD COLUMN "id_publico" uuid DEFAULT gen_random_uuid() NOT NULL;--> statement-breakpoint
CREATE UNIQUE INDEX "edicoes_id_publico" ON "edicoes" USING btree ("id_publico");