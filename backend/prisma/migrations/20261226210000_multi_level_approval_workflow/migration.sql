-- Safe additive migration: multi-level approval workflow statuses, stages, and permanent audit trail columns.
-- Preserves all existing enum values, rows, and constraints.

ALTER TYPE "OutpassStatus" ADD VALUE IF NOT EXISTS 'CARETAKER_PENDING';
ALTER TYPE "OutpassStatus" ADD VALUE IF NOT EXISTS 'ASSOCIATE_DSW_PENDING';
ALTER TYPE "OutpassStatus" ADD VALUE IF NOT EXISTS 'DSW_PENDING';
ALTER TYPE "OutpassStatus" ADD VALUE IF NOT EXISTS 'QR_GENERATED';

ALTER TYPE "ApprovalStage" ADD VALUE IF NOT EXISTS 'CARETAKER';
ALTER TYPE "ApprovalStage" ADD VALUE IF NOT EXISTS 'ASSOCIATE_DSW';
ALTER TYPE "ApprovalStage" ADD VALUE IF NOT EXISTS 'DSW';

ALTER TABLE "outpass_requests"
  ADD COLUMN IF NOT EXISTS "current_stage_role" VARCHAR(40),
  ADD COLUMN IF NOT EXISTS "assigned_authority_staff_id" UUID;

ALTER TABLE "approvals"
  ADD COLUMN IF NOT EXISTS "from_status" "OutpassStatus",
  ADD COLUMN IF NOT EXISTS "to_status" "OutpassStatus",
  ADD COLUMN IF NOT EXISTS "action" VARCHAR(60),
  ADD COLUMN IF NOT EXISTS "actor_role" VARCHAR(40),
  ADD COLUMN IF NOT EXISTS "assigned_next_staff_id" UUID,
  ADD COLUMN IF NOT EXISTS "assigned_next_role" VARCHAR(40);

CREATE INDEX IF NOT EXISTS "approvals_request_id_created_at_idx" ON "approvals"("request_id", "created_at");
