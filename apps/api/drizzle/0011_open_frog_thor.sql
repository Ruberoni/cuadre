CREATE TABLE "billing"."payments" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"goods_receipt_id" uuid NOT NULL,
	"document_date" date NOT NULL,
	"currency" text NOT NULL,
	"amount_minor" bigint NOT NULL,
	"status" text DEFAULT 'DRAFT' NOT NULL,
	"frozen_rate" numeric(20, 8),
	"applied_amount_minor" bigint,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "payments_currency" CHECK ("billing"."payments"."currency" in ('USD', 'VES')),
	CONSTRAINT "payments_status" CHECK ("billing"."payments"."status" in ('DRAFT', 'ISSUED')),
	CONSTRAINT "payments_amount_positive" CHECK ("billing"."payments"."amount_minor" > 0),
	CONSTRAINT "payments_frozen_rate_matches_status" CHECK (("billing"."payments"."status" = 'DRAFT' and "billing"."payments"."frozen_rate" is null) or ("billing"."payments"."status" = 'ISSUED' and "billing"."payments"."frozen_rate" is not null and "billing"."payments"."frozen_rate" > 0)),
	CONSTRAINT "payments_settlement_matches_status" CHECK (("billing"."payments"."status" = 'DRAFT' and "billing"."payments"."applied_amount_minor" is null) or ("billing"."payments"."status" = 'ISSUED' and "billing"."payments"."applied_amount_minor" is not null and "billing"."payments"."applied_amount_minor" > 0))
);
--> statement-breakpoint
CREATE INDEX "payments_goods_receipt_id_idx" ON "billing"."payments" USING btree ("goods_receipt_id");