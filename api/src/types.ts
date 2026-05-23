export type SubjectSummary = {
  name: string;
  compatibility_mode: 'BACKWARD' | 'FORWARD' | 'FULL' | 'NONE';
  version_count: number;
  latest_version: number | null;
};

export type SchemaVersion = {
  subject: string;
  version: number;
  schema: Record<string, any>;
  is_deprecated: boolean;
  created_at: string;
};