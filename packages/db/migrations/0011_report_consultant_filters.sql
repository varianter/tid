CREATE TABLE "report_consultant_filter_members" (
	"filter_id" bigint NOT NULL,
	"user_id" bigint NOT NULL,
	CONSTRAINT "report_consultant_filter_members_filter_id_user_id_pk" PRIMARY KEY("filter_id","user_id")
);
--> statement-breakpoint
CREATE TABLE "report_consultant_filters" (
	"id" bigint PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "report_consultant_filters_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 9223372036854775807 START WITH 1 CACHE 1),
	"owner_id" bigint NOT NULL,
	"organization" text NOT NULL,
	"name" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "report_consultant_filter_members" ADD CONSTRAINT "report_consultant_filter_members_filter_id_report_consultant_filters_id_fk" FOREIGN KEY ("filter_id") REFERENCES "public"."report_consultant_filters"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "report_consultant_filter_members" ADD CONSTRAINT "report_consultant_filter_members_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "report_consultant_filters" ADD CONSTRAINT "report_consultant_filters_owner_id_users_id_fk" FOREIGN KEY ("owner_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "report_consultant_filter_members_user_id" ON "report_consultant_filter_members" USING btree ("user_id");--> statement-breakpoint
CREATE UNIQUE INDEX "report_consultant_filters_name_unique" ON "report_consultant_filters" USING btree ("owner_id","organization",lower("name"));