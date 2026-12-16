UPDATE "packing_templates" SET "created_at" = now() WHERE "created_at" IS NULL;--> statement-breakpoint
ALTER TABLE "packing_templates" ALTER COLUMN "created_at" SET NOT NULL;
