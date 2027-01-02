CREATE TABLE "fala_por_dia" (
	"cliente_id" integer NOT NULL,
	"data" date NOT NULL,
	"segundos" integer DEFAULT 0 NOT NULL,
	"atualizado_em" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "fala_por_dia_cliente_id_data_pk" PRIMARY KEY("cliente_id","data"),
	CONSTRAINT "fala_por_dia_cliente_id_clientes_id_fk" FOREIGN KEY ("cliente_id") REFERENCES "public"."clientes"("id") ON DELETE cascade ON UPDATE no action
);
