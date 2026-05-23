INSERT INTO subjects (name, compatibility_mode)
VALUES ('user-profile', 'BACKWARD')
ON CONFLICT (name) DO NOTHING;

INSERT INTO subjects (name, compatibility_mode)
VALUES ('order-event', 'BACKWARD')
ON CONFLICT (name) DO NOTHING;

INSERT INTO schema_versions (subject_id, version, schema_definition, is_deprecated)
SELECT s.id, 1, '{
  "type": "object",
  "properties": {
    "id": { "type": "string" }
  },
  "required": ["id"]
}'::jsonb, false
FROM subjects s
WHERE s.name = 'user-profile'
ON CONFLICT (subject_id, version) DO NOTHING;

INSERT INTO schema_versions (subject_id, version, schema_definition, is_deprecated)
SELECT s.id, 2, '{
  "type": "object",
  "properties": {
    "id": { "type": "string" },
    "email": { "type": "string" }
  },
  "required": ["id"]
}'::jsonb, false
FROM subjects s
WHERE s.name = 'user-profile'
ON CONFLICT (subject_id, version) DO NOTHING;

INSERT INTO schema_versions (subject_id, version, schema_definition, is_deprecated)
SELECT s.id, 1, '{
  "type": "object",
  "properties": {
    "eventId": { "type": "string" },
    "amount": { "type": "number" },
    "currency": { "type": "string" }
  },
  "required": ["eventId", "amount"]
}'::jsonb, false
FROM subjects s
WHERE s.name = 'order-event'
ON CONFLICT (subject_id, version) DO NOTHING;