-- Additive migration: track warden shift start/end times for automatic Off Duty
ALTER TABLE "staff"
  ADD COLUMN IF NOT EXISTS "duty_starts_at" TIMESTAMPTZ(3),
  ADD COLUMN IF NOT EXISTS "duty_ends_at" TIMESTAMPTZ(3);
