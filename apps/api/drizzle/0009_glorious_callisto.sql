CREATE SCHEMA "billing";
--> statement-breakpoint
CREATE TABLE "billing"."receipts" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"invoice_id" uuid NOT NULL,
	"customer_id" uuid NOT NULL,
	"document_date" date NOT NULL,
	"currency" text NOT NULL,
	"amount_minor" bigint NOT NULL,
	"status" text DEFAULT 'DRAFT' NOT NULL,
	"frozen_rate" numeric(20, 8),
	"applied_amount_minor" bigint,
	"igtf_rate_percent" integer,
	"igtf_minor" bigint,
	"total_paid_minor" bigint,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "receipts_currency" CHECK ("billing"."receipts"."currency" in ('USD', 'VES')),
	CONSTRAINT "receipts_status" CHECK ("billing"."receipts"."status" in ('DRAFT', 'ISSUED')),
	CONSTRAINT "receipts_amount_positive" CHECK ("billing"."receipts"."amount_minor" > 0),
	CONSTRAINT "receipts_frozen_rate_matches_status" CHECK (("billing"."receipts"."status" = 'DRAFT' and "billing"."receipts"."frozen_rate" is null) or ("billing"."receipts"."status" = 'ISSUED' and "billing"."receipts"."frozen_rate" is not null and "billing"."receipts"."frozen_rate" > 0)),
	CONSTRAINT "receipts_settlement_matches_status" CHECK (("billing"."receipts"."status" = 'DRAFT' and "billing"."receipts"."applied_amount_minor" is null and "billing"."receipts"."igtf_rate_percent" is null and "billing"."receipts"."igtf_minor" is null and "billing"."receipts"."total_paid_minor" is null) or ("billing"."receipts"."status" = 'ISSUED' and "billing"."receipts"."applied_amount_minor" is not null and "billing"."receipts"."applied_amount_minor" > 0 and "billing"."receipts"."igtf_rate_percent" is not null and "billing"."receipts"."igtf_rate_percent" >= 0 and "billing"."receipts"."igtf_minor" is not null and "billing"."receipts"."igtf_minor" >= 0 and "billing"."receipts"."total_paid_minor" is not null and "billing"."receipts"."total_paid_minor" = "billing"."receipts"."amount_minor" + "billing"."receipts"."igtf_minor"))
);
--> statement-breakpoint
CREATE INDEX "receipts_invoice_id_idx" ON "billing"."receipts" USING btree ("invoice_id");