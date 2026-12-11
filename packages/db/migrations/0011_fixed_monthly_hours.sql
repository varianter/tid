CREATE TABLE "fixed_monthly_hours" (
	"user_id" bigint NOT NULL,
	"from_month" date NOT NULL,
	"minutes" integer,
	CONSTRAINT "fixed_monthly_hours_user_id_from_month_pk" PRIMARY KEY("user_id","from_month"),
	CONSTRAINT "from_month_is_first_day" CHECK (extract(day from "fixed_monthly_hours"."from_month") = 1),
	CONSTRAINT "minutes_positive" CHECK ("fixed_monthly_hours"."minutes" > 0)
);
--> statement-breakpoint
ALTER TABLE "fixed_monthly_hours" ADD CONSTRAINT "fixed_monthly_hours_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;