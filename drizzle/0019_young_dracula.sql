CREATE TABLE "consumed_mfa_challenges" (
	"challenge_id" text PRIMARY KEY NOT NULL,
	"expires_at" timestamp with time zone NOT NULL
);
--> statement-breakpoint
CREATE INDEX "consumed_mfa_challenges_expires_at_idx" ON "consumed_mfa_challenges" USING btree ("expires_at");