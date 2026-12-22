-- Additive migration: Live Warden Duty & Smart Escalation System
ALTER TABLE "staff"
  ADD COLUMN IF NOT EXISTS "is_on_duty" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS "duty_updated_at" TIMESTAMPTZ(3),
  ADD COLUMN IF NOT EXISTS "duty_note" VARCHAR(200);

CREATE INDEX IF NOT EXISTS "staff_is_on_duty_deleted_at_idx" ON "staff"("is_on_duty", "deleted_at");

CREATE TABLE IF NOT EXISTS "warden_duty_logs" (
  "id" UUID NOT NULL,
  "staff_id" UUID NOT NULL,
  "is_on_duty" BOOLEAN NOT NULL,
  "note" VARCHAR(200),
  "changed_by_user_id" UUID,
  "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "warden_duty_logs_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "warden_duty_logs_staff_id_fkey" FOREIGN KEY ("staff_id") REFERENCES "staff"("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE INDEX IF NOT EXISTS "warden_duty_logs_staff_id_created_at_idx" ON "warden_duty_logs"("staff_id", "created_at");

ALTER TABLE "outpass_requests"
  ADD COLUMN IF NOT EXISTS "is_unassigned" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS "assigned_warden_staff_id" UUID,
  ADD COLUMN IF NOT EXISTS "assigned_warden_note" VARCHAR(255);

CREATE INDEX IF NOT EXISTS "outpass_requests_is_unassigned_status_idx" ON "outpass_requests"("is_unassigned", "status");
