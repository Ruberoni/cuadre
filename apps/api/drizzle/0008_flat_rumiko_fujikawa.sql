CREATE TABLE "sales"."invoice_lines" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"invoice_id" uuid NOT NULL,
	"position" integer NOT NULL,
	"product_id" uuid NOT NULL,
	"quantity" numeric(15, 3) NOT NULL,
	"unit_price_minor" bigint NOT NULL,
	"tax_rate" text NOT NULL,
	CONSTRAINT "invoice_lines_position_non_negative" CHECK ("sales"."invoice_lines"."position" >= 0),
	CONSTRAINT "invoice_lines_quantity_positive" CHECK ("sales"."invoice_lines"."quantity" > 0),
	CONSTRAINT "invoice_lines_unit_price_positive" CHECK ("sales"."invoice_lines"."unit_price_minor" > 0),
	CONSTRAINT "invoice_lines_tax_rate" CHECK ("sales"."invoice_lines"."tax_rate" in ('GENERAL', 'REDUCED', 'EXEMPT'))
);
--> statement-breakpoint
CREATE TABLE "sales"."invoice_number_sequence" (
	"id" integer PRIMARY KEY NOT NULL,
	"last_number" integer DEFAULT 0 NOT NULL,
	CONSTRAINT "invoice_number_sequence_singleton" CHECK ("sales"."invoice_number_sequence"."id" = 1),
	CONSTRAINT "invoice_number_sequence_non_negative" CHECK ("sales"."invoice_number_sequence"."last_number" >= 0)
);
--> statement-breakpoint
CREATE TABLE "sales"."invoices" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"sales_order_id" uuid NOT NULL,
	"customer_id" uuid NOT NULL,
	"currency" text NOT NULL,
	"document_date" date NOT NULL,
	"status" text DEFAULT 'DRAFT' NOT NULL,
	"invoice_number" integer,
	"frozen_rate" numeric(20, 8),
	"customer_legal_name" text,
	"customer_rif" text,
	"outstanding_balance_minor" bigint,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "invoices_currency" CHECK ("sales"."invoices"."currency" in ('USD', 'VES')),
	CONSTRAINT "invoices_status" CHECK ("sales"."invoices"."status" in ('DRAFT', 'ISSUED')),
	CONSTRAINT "invoices_frozen_rate_matches_status" CHECK (("sales"."invoices"."status" = 'DRAFT' and "sales"."invoices"."frozen_rate" is null) or ("sales"."invoices"."status" = 'ISSUED' and "sales"."invoices"."frozen_rate" is not null and "sales"."invoices"."frozen_rate" > 0)),
	CONSTRAINT "invoices_number_matches_status" CHECK (("sales"."invoices"."status" = 'DRAFT' and "sales"."invoices"."invoice_number" is null) or ("sales"."invoices"."status" = 'ISSUED' and "sales"."invoices"."invoice_number" is not null and "sales"."invoices"."invoice_number" >= 1)),
	CONSTRAINT "invoices_customer_snapshot_matches_status" CHECK (("sales"."invoices"."status" = 'DRAFT' and "sales"."invoices"."customer_legal_name" is null and "sales"."invoices"."customer_rif" is null) or ("sales"."invoices"."status" = 'ISSUED' and "sales"."invoices"."customer_legal_name" is not null and length(trim("sales"."invoices"."customer_legal_name")) > 0 and "sales"."invoices"."customer_rif" is not null and length(trim("sales"."invoices"."customer_rif")) > 0)),
	CONSTRAINT "invoices_outstanding_balance_matches_status" CHECK (("sales"."invoices"."status" = 'DRAFT' and "sales"."invoices"."outstanding_balance_minor" is null) or ("sales"."invoices"."status" = 'ISSUED' and "sales"."invoices"."outstanding_balance_minor" is not null and "sales"."invoices"."outstanding_balance_minor" >= 0))
);
--> statement-breakpoint
ALTER TABLE "sales"."invoice_lines" ADD CONSTRAINT "invoice_lines_invoice_id_invoices_id_fk" FOREIGN KEY ("invoice_id") REFERENCES "sales"."invoices"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sales"."invoices" ADD CONSTRAINT "invoices_sales_order_id_sales_orders_id_fk" FOREIGN KEY ("sales_order_id") REFERENCES "sales"."sales_orders"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "invoice_lines_invoice_position_unique" ON "sales"."invoice_lines" USING btree ("invoice_id","position");--> statement-breakpoint
CREATE UNIQUE INDEX "invoices_sales_order_unique" ON "sales"."invoices" USING btree ("sales_order_id");--> statement-breakpoint
CREATE UNIQUE INDEX "invoices_invoice_number_unique" ON "sales"."invoices" USING btree ("invoice_number");