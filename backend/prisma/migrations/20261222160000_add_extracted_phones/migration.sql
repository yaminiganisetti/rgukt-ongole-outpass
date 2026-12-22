-- Additive migration: store OCR-extracted phone numbers from Student ID card & Undertaking letter
ALTER TABLE "students"
  ADD COLUMN IF NOT EXISTS "extracted_id_phones" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
  ADD COLUMN IF NOT EXISTS "extracted_undertaking_phones" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[];
