CREATE TYPE "public"."working_time" AS ENUM('full_time', 'as_needed');--> statement-breakpoint
ALTER TABLE "users" ADD COLUMN "working_time" "working_time" DEFAULT 'full_time' NOT NULL;