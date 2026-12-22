-- Additive migration: store student gender, College ID card front/back, and undertaking letter on Student profile
ALTER TABLE "students"
  ADD COLUMN IF NOT EXISTS "gender" VARCHAR(16),
  ADD COLUMN IF NOT EXISTS "id_card_front_url" TEXT,
  ADD COLUMN IF NOT EXISTS "id_card_back_url" TEXT,
  ADD COLUMN IF NOT EXISTS "undertaking_letter_url" TEXT;
