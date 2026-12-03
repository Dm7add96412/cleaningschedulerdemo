CREATE TABLE "row_orders" (
	"user_id" integer NOT NULL,
	"view" text NOT NULL,
	"ids" integer[] NOT NULL,
	CONSTRAINT "row_orders_user_id_view_pk" PRIMARY KEY("user_id","view"),
	CONSTRAINT "row_orders_view" CHECK ("row_orders"."view" in ('location', 'employee'))
);
--> statement-breakpoint
ALTER TABLE "row_orders" ADD CONSTRAINT "row_orders_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;