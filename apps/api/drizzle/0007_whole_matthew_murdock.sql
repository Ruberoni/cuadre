CREATE SCHEMA "sales";
--> statement-breakpoint
CREATE TABLE "sales"."sales_order_lines" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"sales_order_id" uuid NOT NULL,
	"position" integer NOT NULL,
	"product_id" uuid NOT NULL,
	"quantity" numeric(15, 3) NOT NULL,
	"unit_price_minor" bigint NOT NULL,
	CONSTRAINT "sales_order_lines_position_non_negative" CHECK ("sales"."sales_order_lines"."position" >= 0),
	CONSTRAINT "sales_order_lines_quantity_positive" CHECK ("sales"."sales_order_lines"."quantity" > 0),
	CONSTRAINT "sales_order_lines_unit_price_positive" CHECK ("sales"."sales_order_lines"."unit_price_minor" > 0)
);
--> statement-breakpoint
CREATE TABLE "sales"."sales_orders" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"customer_id" uuid NOT NULL,
	"document_date" date NOT NULL,
	"status" text DEFAULT 'DRAFT' NOT NULL,
	"frozen_rate" numeric(20, 8),
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "sales_orders_status" CHECK ("sales"."sales_orders"."status" in ('DRAFT', 'ISSUED')),
	CONSTRAINT "sales_orders_frozen_rate_matches_status" CHECK (("sales"."sales_orders"."status" = 'DRAFT' and "sales"."sales_orders"."frozen_rate" is null) or ("sales"."sales_orders"."status" = 'ISSUED' and "sales"."sales_orders"."frozen_rate" is not null and "sales"."sales_orders"."frozen_rate" > 0))
);
--> statement-breakpoint
ALTER TABLE "sales"."sales_order_lines" ADD CONSTRAINT "sales_order_lines_sales_order_id_sales_orders_id_fk" FOREIGN KEY ("sales_order_id") REFERENCES "sales"."sales_orders"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "sales_order_lines_order_position_unique" ON "sales"."sales_order_lines" USING btree ("sales_order_id","position");