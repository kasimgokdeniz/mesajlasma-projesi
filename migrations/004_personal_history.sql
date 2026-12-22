ALTER TABLE conversation_members
  ADD COLUMN cleared_through bigint NOT NULL DEFAULT 0,
  ADD COLUMN hidden boolean NOT NULL DEFAULT false;
