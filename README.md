# JSON Contract Registry

Production-ready JSON schema registry with compatibility enforcement, API key protection for mutating routes, automatic Postgres seeding, and a React visualizer.

## Run locally

1. Copy `.env.example` to `.env` and keep the placeholders or adjust ports if needed.
2. Run `docker compose up --build` from the repository root.
3. Open the frontend at `http://localhost:4173` and the API at `http://localhost:3000/api/health`.

## API summary

- `GET /api/health`
- `GET /api/schemas/subjects`
- `GET /api/schemas/:subject/versions`
- `GET /api/schemas/:subject/versions/:version`
- `POST /api/schemas/:subject`
- `DELETE /api/schemas/:subject/versions/:version`
- `POST /api/schemas/:subject/compatibility`
- `POST /api/validate/:subject`

Mutating schema routes require `X-API-KEY`.

## Seeded data

The database seeds `user-profile` with 2 versions and `order-event` with 1 version, matching `submission.json`.