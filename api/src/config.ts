import dotenv from 'dotenv';

dotenv.config();

function required(name: string): string {
  const value = process.env[name];

  if (!value) {
    throw new Error(`Missing required environment variable: ${name}`);
  }

  return value;
}

function intFromEnv(name: string, fallback: number): number {
  const value = process.env[name];
  const parsed = value ? Number.parseInt(value, 10) : fallback;

  if (Number.isNaN(parsed)) {
    throw new Error(`Invalid numeric environment variable: ${name}`);
  }

  return parsed;
}

export const config = {
  apiPort: intFromEnv('API_PORT', 3000),
  databaseUrl: required('DATABASE_URL'),
  apiKey: required('API_KEY'),
  frontendOrigin: process.env.FRONTEND_ORIGIN ?? 'http://localhost:4173'
};