import cors from 'cors';
import express, { type NextFunction, type Request, type Response } from 'express';
import Ajv from 'ajv';
import type { ErrorObject, ValidateFunction } from 'ajv';
import { config } from './config.js';
import { closePool, pool, withTransaction } from './db.js';
import { checkCompatibility, type CompatibilityMode } from './compatibility.js';
import type { SchemaVersion, SubjectSummary } from './types.js';

type SchemaRecord = {
  id: number;
  subject_id: number;
  version: number;
  schema_definition: Record<string, any>;
  is_deprecated: boolean;
  created_at: string;
};

const AjvClass = Ajv as unknown as new (options: { allErrors: boolean; strict: boolean }) => {
  compile: (schema: Record<string, unknown>) => ValidateFunction;
};

const ajv = new AjvClass({ allErrors: true, strict: false });

const app = express();

app.use(cors({ origin: true, credentials: true }));
app.use(express.json({ limit: '1mb' }));

function sendError(response: Response, statusCode: number, message: string, extra: Record<string, unknown> = {}): Response {
  return response.status(statusCode).json({ error: message, ...extra });
}

function isMutatingRoute(request: Request): boolean {
  if (!['POST', 'PUT', 'PATCH', 'DELETE'].includes(request.method)) {
    return false;
  }

  if (request.path.startsWith('/api/schemas/') && request.path.endsWith('/compatibility')) {
    return false;
  }

  return request.path.startsWith('/api/schemas');
}

function requireApiKey(request: Request, response: Response, next: NextFunction): Response | void {
  if (!isMutatingRoute(request)) {
    return next();
  }

  const providedKey = request.header('x-api-key');
  if (!providedKey || providedKey !== config.apiKey) {
    return response.status(401).json({ error: 'Unauthorized' });
  }

  return next();
}

app.use(requireApiKey);

async function getSubjectByName(subjectName: string): Promise<{ id: number; name: string; compatibility_mode: CompatibilityMode } | null> {
  const result = await pool.query(
    'SELECT id, name, compatibility_mode FROM subjects WHERE name = $1 LIMIT 1',
    [subjectName]
  );

  return result.rows[0] ?? null;
}

async function listSubjects(): Promise<SubjectSummary[]> {
  const result = await pool.query(
    `
      SELECT
        s.name,
        s.compatibility_mode,
        COUNT(v.id)::int AS version_count,
        MAX(v.version)::int AS latest_version
      FROM subjects s
      LEFT JOIN schema_versions v ON v.subject_id = s.id
      GROUP BY s.id
      ORDER BY s.name ASC
    `
  );

  return result.rows.map((row) => ({
    name: row.name,
    compatibility_mode: row.compatibility_mode,
    version_count: Number(row.version_count),
    latest_version: row.latest_version === null ? null : Number(row.latest_version)
  }));
}

async function listVersionsForSubject(subjectName: string): Promise<SchemaVersion[]> {
  const result = await pool.query(
    `
      SELECT s.name AS subject, v.version, v.schema_definition AS schema, v.is_deprecated, v.created_at
      FROM schema_versions v
      INNER JOIN subjects s ON s.id = v.subject_id
      WHERE s.name = $1
      ORDER BY v.version ASC
    `,
    [subjectName]
  );

  return result.rows.map((row) => ({
    subject: row.subject,
    version: Number(row.version),
    schema: row.schema,
    is_deprecated: Boolean(row.is_deprecated),
    created_at: row.created_at
  }));
}

async function getVersionBySubjectAndVersion(subjectName: string, version: number): Promise<SchemaRecord | null> {
  const result = await pool.query(
    `
      SELECT v.id, v.subject_id, v.version, v.schema_definition, v.is_deprecated, v.created_at
      FROM schema_versions v
      INNER JOIN subjects s ON s.id = v.subject_id
      WHERE s.name = $1 AND v.version = $2
      LIMIT 1
    `,
    [subjectName, version]
  );

  return result.rows[0] ?? null;
}

async function getLatestActiveVersion(subjectId: number): Promise<SchemaRecord | null> {
  const active = await pool.query(
    `
      SELECT id, subject_id, version, schema_definition, is_deprecated, created_at
      FROM schema_versions
      WHERE subject_id = $1 AND is_deprecated = false
      ORDER BY version DESC
      LIMIT 1
    `,
    [subjectId]
  );

  if (active.rows[0]) {
    return active.rows[0] as SchemaRecord;
  }

  const latest = await pool.query(
    `
      SELECT id, subject_id, version, schema_definition, is_deprecated, created_at
      FROM schema_versions
      WHERE subject_id = $1
      ORDER BY version DESC
      LIMIT 1
    `,
    [subjectId]
  );

  return latest.rows[0] ?? null;
}

async function getLatestVersionForValidation(subjectId: number): Promise<SchemaRecord | null> {
  return getLatestActiveVersion(subjectId);
}

function compareCandidate(referenceSchema: Record<string, any>, candidateSchema: Record<string, any>, compatibilityMode: CompatibilityMode): { compatible: boolean; reason?: string } {
  return checkCompatibility(referenceSchema, candidateSchema, compatibilityMode);
}

app.get('/api/health', async (_request, response) => {
  try {
    await pool.query('SELECT 1');
    response.json({ status: 'ok' });
  } catch (error) {
    response.status(503).json({ status: 'degraded', error: 'Database unavailable' });
  }
});

app.get('/api/schemas/subjects', async (_request, response) => {
  try {
    const subjects = await listSubjects();
    response.json({ subjects });
  } catch (error) {
    sendError(response, 500, 'Failed to list subjects');
  }
});

app.get('/api/schemas/:subject/versions', async (request, response) => {
  try {
    const versions = await listVersionsForSubject(request.params.subject);

    if (!versions.length) {
      return sendError(response, 404, 'Schema subject not found');
    }

    response.json({ versions: versions.map((entry) => entry.version) });
  } catch (error) {
    sendError(response, 500, 'Failed to list versions');
  }
});

app.get('/api/schemas/:subject/versions/:version', async (request, response) => {
  try {
    const versionNumber = Number.parseInt(request.params.version, 10);
    if (Number.isNaN(versionNumber)) {
      return sendError(response, 404, 'Schema version not found');
    }

    const version = await getVersionBySubjectAndVersion(request.params.subject, versionNumber);

    if (!version) {
      return sendError(response, 404, 'Schema version not found');
    }

    response.json({
      subject: request.params.subject,
      version: version.version,
      schema: version.schema_definition,
      is_deprecated: version.is_deprecated
    });
  } catch (error) {
    sendError(response, 500, 'Failed to fetch version');
  }
});

app.post('/api/schemas/:subject/compatibility', async (request, response) => {
  try {
    const candidateSchema = request.body?.schema;
    const againstVersionRaw = request.body?.againstVersion ?? request.query.againstVersion;
    const againstVersion = Number.parseInt(String(againstVersionRaw ?? ''), 10);
    const subject = await getSubjectByName(request.params.subject);

    if (!subject) {
      return sendError(response, 404, 'Schema subject not found');
    }

    if (!candidateSchema || typeof candidateSchema !== 'object' || Array.isArray(candidateSchema)) {
      return sendError(response, 400, 'schema is required');
    }

    const referenceVersion = Number.isNaN(againstVersion)
      ? await getLatestActiveVersion(subject.id)
      : await getVersionBySubjectAndVersion(request.params.subject, againstVersion);

    if (!referenceVersion) {
      return response.json({ is_compatible: true });
    }

    const compatibility = compareCandidate(referenceVersion.schema_definition, candidateSchema, subject.compatibility_mode);
    response.json({
      is_compatible: compatibility.compatible,
      reason: compatibility.reason
    });
  } catch (error) {
    sendError(response, 500, 'Failed to check compatibility');
  }
});

app.post('/api/schemas/:subject', async (request, response) => {
  const schema = request.body?.schema;

  if (!schema || typeof schema !== 'object' || Array.isArray(schema)) {
    return sendError(response, 400, 'schema is required');
  }

  try {
    const result = await withTransaction(async (client) => {
      const subjectName = request.params.subject;
      const subjectResult = await client.query(
        'INSERT INTO subjects (name) VALUES ($1) ON CONFLICT (name) DO UPDATE SET name = EXCLUDED.name RETURNING id, name, compatibility_mode',
        [subjectName]
      );

      const subject = subjectResult.rows[0];

      await client.query('SELECT id FROM subjects WHERE id = $1 FOR UPDATE', [subject.id]);

      const latestResult = await client.query(
        `
          SELECT id, subject_id, version, schema_definition, is_deprecated, created_at
          FROM schema_versions
          WHERE subject_id = $1 AND is_deprecated = false
          ORDER BY version DESC
          LIMIT 1
        `,
        [subject.id]
      );

      let latestVersion = latestResult.rows[0] as SchemaRecord | undefined;

      if (!latestVersion) {
        const fallback = await client.query(
          `
            SELECT id, subject_id, version, schema_definition, is_deprecated, created_at
            FROM schema_versions
            WHERE subject_id = $1
            ORDER BY version DESC
            LIMIT 1
          `,
          [subject.id]
        );

        latestVersion = fallback.rows[0] as SchemaRecord | undefined;
      }

      if (latestVersion) {
        const compatibility = compareCandidate(latestVersion.schema_definition, schema, subject.compatibility_mode);
        if (!compatibility.compatible) {
          const error = new Error(compatibility.reason ?? 'Schema is not compatible');
          (error as Error & { statusCode?: number }).statusCode = 409;
          throw error;
        }
      }

      const maxVersionResult = await client.query('SELECT COALESCE(MAX(version), 0) + 1 AS next_version FROM schema_versions WHERE subject_id = $1', [subject.id]);
      const nextVersion = Number(maxVersionResult.rows[0].next_version);

      await client.query(
        `
          INSERT INTO schema_versions (subject_id, version, schema_definition, is_deprecated)
          VALUES ($1, $2, $3::jsonb, false)
        `,
        [subject.id, nextVersion, JSON.stringify(schema)]
      );

      return { subject: subjectName, version: nextVersion };
    });

    response.status(201).json(result);
  } catch (error) {
    const typedError = error as Error & { statusCode?: number };

    if (typedError.statusCode === 409) {
      return response.status(409).json({ error: 'Schema is not compatible', reason: typedError.message });
    }

    sendError(response, 500, 'Failed to register schema version');
  }
});

app.delete('/api/schemas/:subject/versions/:version', async (request, response) => {
  try {
    const subject = await getSubjectByName(request.params.subject);
    const versionNumber = Number.parseInt(request.params.version, 10);

    if (!subject || Number.isNaN(versionNumber)) {
      return sendError(response, 404, 'Schema version not found');
    }

    const update = await pool.query(
      `
        UPDATE schema_versions
        SET is_deprecated = true
        WHERE subject_id = $1 AND version = $2
        RETURNING id
      `,
      [subject.id, versionNumber]
    );

    if (!update.rowCount) {
      return sendError(response, 404, 'Schema version not found');
    }

    response.status(204).send();
  } catch (error) {
    sendError(response, 500, 'Failed to deprecate version');
  }
});

app.post('/api/validate/:subject', async (request, response) => {
  try {
    const subject = await getSubjectByName(request.params.subject);

    if (!subject) {
      return sendError(response, 404, 'Schema subject not found');
    }

    const versionParam = request.query.version;
    const versionNumber = versionParam ? Number.parseInt(String(versionParam), 10) : Number.NaN;
    if (versionParam && Number.isNaN(versionNumber)) {
      return sendError(response, 404, 'Schema version not found');
    }

    const selectedVersion = Number.isNaN(versionNumber)
      ? await getLatestVersionForValidation(subject.id)
      : await getVersionBySubjectAndVersion(request.params.subject, versionNumber);

    if (!selectedVersion) {
      return sendError(response, 404, 'Schema version not found');
    }

    const validator = ajv.compile(selectedVersion.schema_definition);
    const valid = validator(request.body);

    if (!valid) {
      const errors = (validator.errors ?? []).map((entry: ErrorObject) => ({
        field: entry.instancePath ? entry.instancePath.replace(/^\//, '').replaceAll('/', '.') : 'root',
        message: entry.message ?? 'is invalid'
      }));

      return response.status(400).json({
        status: 'invalid',
        errors
      });
    }

    response.json({ status: 'valid' });
  } catch (error) {
    sendError(response, 500, 'Failed to validate payload');
  }
});

app.use((_request, response) => {
  response.status(404).json({ error: 'Not found' });
});

app.use((error: unknown, _request: Request, response: Response, _next: NextFunction) => {
  console.error(error);
  response.status(500).json({ error: 'Internal server error' });
});

const server = app.listen(config.apiPort, () => {
  console.log(`API listening on port ${config.apiPort}`);
});

process.on('SIGTERM', async () => {
  server.close(async () => {
    await closePool();
    process.exit(0);
  });
});

process.on('SIGINT', async () => {
  server.close(async () => {
    await closePool();
    process.exit(0);
  });
});