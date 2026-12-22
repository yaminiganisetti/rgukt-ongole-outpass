-- Additive migration: store compressed College ID card front & back images for warden parent verification
ALTER TABLE "outpass_requests"
  ADD COLUMN IF NOT EXISTS "id_card_front_url" TEXT,
  ADD COLUMN IF NOT EXISTS "id_card_back_url" TEXT;
