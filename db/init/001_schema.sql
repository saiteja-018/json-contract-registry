CREATE TABLE IF NOT EXISTS subjects (
  id SERIAL PRIMARY KEY,
  name VARCHAR(255) NOT NULL UNIQUE,
  compatibility_mode VARCHAR(16) NOT NULL DEFAULT 'BACKWARD' CHECK (compatibility_mode IN ('BACKWARD', 'FORWARD', 'FULL', 'NONE')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS schema_versions (
  id SERIAL PRIMARY KEY,
  subject_id INTEGER NOT NULL REFERENCES subjects(id) ON DELETE CASCADE,
  version INTEGER NOT NULL,
  schema_definition JSONB NOT NULL,
  is_deprecated BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (subject_id, version)
);

CREATE INDEX IF NOT EXISTS idx_schema_versions_subject_id_version ON schema_versions(subject_id, version DESC);
CREATE INDEX IF NOT EXISTS idx_schema_versions_subject_id_active ON schema_versions(subject_id, is_deprecated, version DESC);