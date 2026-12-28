ALTER TABLE reservations
  ADD COLUMN IF NOT EXISTS needs_check boolean NOT NULL DEFAULT false;
