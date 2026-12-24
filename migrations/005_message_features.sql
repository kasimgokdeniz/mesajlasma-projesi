ALTER TABLE messages
  ADD COLUMN voice boolean NOT NULL DEFAULT false,
  ADD COLUMN edited_at timestamptz,
  ADD COLUMN revision integer NOT NULL DEFAULT 0,
  ADD COLUMN reactions jsonb NOT NULL DEFAULT '{}',
  ADD COLUMN readers text[] NOT NULL DEFAULT '{}',
  ADD COLUMN state_version integer NOT NULL DEFAULT 0;
