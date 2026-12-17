ALTER TABLE reservations
  ADD COLUMN IF NOT EXISTS visit_kind text NOT NULL DEFAULT '' CHECK (char_length(visit_kind) <= 100),
  ADD COLUMN IF NOT EXISTS budget text NOT NULL DEFAULT '' CHECK (char_length(budget) <= 200),
  ADD COLUMN IF NOT EXISTS treatment_history text NOT NULL DEFAULT '' CHECK (char_length(treatment_history) <= 1000),
  ADD COLUMN IF NOT EXISTS companion text NOT NULL DEFAULT '' CHECK (char_length(companion) <= 1000);
