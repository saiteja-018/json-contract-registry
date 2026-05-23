# Run And Test Guide

This guide shows how to run the full application and verify all core requirements.

## 1. Prerequisites

- Docker Desktop (or Docker Engine + Compose plugin)
- Ports available: `3000`, `4173`, `5432`

## 2. Start The Stack

From the repository root:

```powershell
docker compose up -d --build
docker compose ps
```

Expected:

- `schema-registry-db` is `healthy`
- `schema-registry-api` is `healthy`
- `schema-registry-frontend` is `healthy`

Open:

- Frontend: `http://localhost:4173`
- API health: `http://localhost:3000/api/health`

## 3. Reset To Fresh Seeded State

If you want a guaranteed clean database before testing:

```powershell
docker compose down -v
docker compose up -d --build
docker compose ps
```

This recreates the DB volume and reruns SQL seeds from `db/init`.

## 4. Quick API Smoke Checks

### Health

```powershell
curl.exe -s http://localhost:3000/api/health
```

Expected: `{"status":"ok"}`

### Seeded subjects

```powershell
curl.exe -s http://localhost:3000/api/schemas/subjects
```

Expected subjects include:

- `user-profile` (2 versions)
- `order-event` (1 version)

### Seeded version list

```powershell
curl.exe -s http://localhost:3000/api/schemas/user-profile/versions
```

Expected: `{"versions":[1,2]}`

## 5. Full Automated API Verification

Run this one command from repo root to validate auth, compatibility, versioning, deprecation, and payload validation:

```powershell
npm run test:e2e
```

Helper commands:

```powershell
npm run test:e2e:up
npm run test:e2e:clean
```

- `test:e2e`: runs the assertion script against running services.
- `test:e2e:up`: rebuilds/starts services, then runs E2E checks.
- `test:e2e:clean`: resets DB volume, rebuilds services, then runs E2E checks.

Reference (the script behind `npm run test:e2e`):

```powershell
node scripts/e2e-check.mjs
```

Key expected statuses:

- Unauthorized checks: `401`
- Valid schema registration: `201`
- Incompatible schema registration: `409`
- Compatibility endpoint: `200` with `is_compatible: true/false`
- Payload validation: valid `200`, invalid `400`
- Soft delete: `204`, and version still retrievable with `is_deprecated: true`

## 6. Frontend Verification Checklist

Open `http://localhost:4173` and verify:

- Subject list appears and includes `user-profile` and `order-event`
- Version diff area is visible after selecting two versions
- Compatibility matrix is visible
- Payload validator accepts JSON and shows valid/invalid output

Required test IDs present in DOM elements:

- `data-testid=subject-list`
- `data-testid=version-diff-view`
- `data-testid=compatibility-matrix`
- `data-testid=payload-validator-input`
- `data-testid=payload-validator-output`

## 7. Stop The Stack

```powershell
docker compose down
```

Use `docker compose down -v` if you also want to remove DB data.