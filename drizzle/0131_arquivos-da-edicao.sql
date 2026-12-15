CREATE TABLE "edicao_arquivos" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"edicao_id" integer NOT NULL,
	"cliente_id" integer NOT NULL,
	"tipo" text NOT NULL,
	"caminho" text,
	"tamanho_bytes" integer NOT NULL,
	"duracao_s" numeric(8, 3),
	"estado" text DEFAULT 'subindo' NOT NULL,
	"ordem" integer NOT NULL,
	"expira_em" timestamp with time zone NOT NULL,
	"apagado_em" timestamp with time zone,
	"criado_em" timestamp with time zone DEFAULT now() NOT NULL,
	"atualizado_em" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "edicao_arquivos_tipo_valido" CHECK ("edicao_arquivos"."tipo" in ('take', 'referencia')),
	CONSTRAINT "edicao_arquivos_tamanho_positivo" CHECK ("edicao_arquivos"."tamanho_bytes" > 0),
	CONSTRAINT "edicao_arquivos_ordem_positiva" CHECK ("edicao_arquivos"."ordem" > 0),
	CONSTRAINT "edicao_arquivos_caminho_do_servidor" CHECK ("edicao_arquivos"."caminho" is null or "edicao_arquivos"."caminho" = "edicao_arquivos"."tipo" || '/m' || "edicao_arquivos"."cliente_id"::text || '/' || "edicao_arquivos"."id"::text || '.video')
);
--> statement-breakpoint
ALTER TABLE "edicoes" ADD COLUMN "timeline" jsonb;--> statement-breakpoint
ALTER TABLE "edicoes" ADD COLUMN "versao_resultado" integer DEFAULT 1 NOT NULL;--> statement-breakpoint
ALTER TABLE "edicao_arquivos" ADD CONSTRAINT "edicao_arquivos_edicao_id_edicoes_id_fk" FOREIGN KEY ("edicao_id") REFERENCES "public"."edicoes"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "edicao_arquivos" ADD CONSTRAINT "edicao_arquivos_cliente_id_clientes_id_fk" FOREIGN KEY ("cliente_id") REFERENCES "public"."clientes"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "edicao_arquivos_edicao" ON "edicao_arquivos" USING btree ("edicao_id");--> statement-breakpoint
CREATE INDEX "edicao_arquivos_marca" ON "edicao_arquivos" USING btree ("cliente_id");--> statement-breakpoint
CREATE UNIQUE INDEX "edicao_arquivos_ordem" ON "edicao_arquivos" USING btree ("edicao_id","tipo","ordem");--> statement-breakpoint
CREATE INDEX "edicao_arquivos_vencendo" ON "edicao_arquivos" USING btree ("expira_em") WHERE "edicao_arquivos"."apagado_em" is null;