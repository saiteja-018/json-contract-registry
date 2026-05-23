export type SubjectSummary = {
  name: string;
  compatibility_mode: 'BACKWARD' | 'FORWARD' | 'FULL' | 'NONE';
  version_count: number;
  latest_version: number | null;
};

export type SubjectListResponse = {
  subjects: SubjectSummary[];
};

export type VersionDetail = {
  subject: string;
  version: number;
  schema: Record<string, unknown>;
  is_deprecated: boolean;
};

type CompatibilityResponse = {
  is_compatible: boolean;
  reason?: string;
};

type ValidationResponse = {
  status: 'valid' | 'invalid';
  errors?: Array<{ field: string; message: string }>;
};

const apiBaseUrl = import.meta.env.VITE_API_BASE_URL ?? 'http://localhost:3000/api';
const apiKey = import.meta.env.VITE_API_KEY ?? '';

function buildHeaders(includeJson = true): HeadersInit {
  const headers: Record<string, string> = {};

  if (includeJson) {
    headers['Content-Type'] = 'application/json';
  }

  if (apiKey) {
    headers['X-API-KEY'] = apiKey;
  }

  return headers;
}

async function parseResponse<T>(response: Response): Promise<T> {
  const text = await response.text();
  return text ? (JSON.parse(text) as T) : ({} as T);
}

export async function fetchSubjects(): Promise<SubjectSummary[]> {
  const response = await fetch(`${apiBaseUrl}/schemas/subjects`);
  if (!response.ok) {
    throw new Error(`Failed to load subjects: ${response.status}`);
  }

  const payload = await parseResponse<SubjectListResponse>(response);
  return payload.subjects;
}

export async function fetchVersions(subject: string): Promise<number[]> {
  const response = await fetch(`${apiBaseUrl}/schemas/${encodeURIComponent(subject)}/versions`);
  if (!response.ok) {
    throw new Error(`Failed to load versions for ${subject}`);
  }

  const payload = await parseResponse<{ versions: number[] }>(response);
  return payload.versions;
}

export async function fetchVersion(subject: string, version: number): Promise<VersionDetail> {
  const response = await fetch(`${apiBaseUrl}/schemas/${encodeURIComponent(subject)}/versions/${version}`);
  if (!response.ok) {
    throw new Error(`Failed to load version ${version} for ${subject}`);
  }

  return parseResponse<VersionDetail>(response);
}

export async function checkCompatibility(subject: string, againstVersion: number, schema: Record<string, unknown>): Promise<CompatibilityResponse> {
  const response = await fetch(`${apiBaseUrl}/schemas/${encodeURIComponent(subject)}/compatibility?againstVersion=${againstVersion}`, {
    method: 'POST',
    headers: buildHeaders(),
    body: JSON.stringify({ schema, againstVersion })
  });

  if (!response.ok) {
    throw new Error(`Compatibility check failed for ${subject}`);
  }

  return parseResponse<CompatibilityResponse>(response);
}

export async function validatePayload(subject: string, payload: unknown, version?: number): Promise<ValidationResponse> {
  const url = new URL(`${apiBaseUrl}/validate/${encodeURIComponent(subject)}`);

  if (typeof version === 'number') {
    url.searchParams.set('version', String(version));
  }

  const response = await fetch(url.toString(), {
    method: 'POST',
    headers: buildHeaders(),
    body: JSON.stringify(payload)
  });

  return parseResponse<ValidationResponse>(response);
}

export function formatSchema(schema: Record<string, unknown>): string {
  return JSON.stringify(schema, null, 2);
}