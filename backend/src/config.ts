import { readFile } from 'node:fs/promises';

export type Config = { host: string; port: number; databaseUrl: string; sessionSeconds: number };

export async function loadConfig(env: NodeJS.ProcessEnv = process.env): Promise<Config> {
  const host = env.API_HOST ?? '127.0.0.1';
  const port = Number(env.API_PORT ?? '3000');
  if (!host || !Number.isInteger(port) || port < 1 || port > 65_535) {
    throw new Error('Set API_HOST and a valid API_PORT.');
  }
  const sessionSeconds = Number(env.ACCOUNT_SESSION_SECONDS ?? '28800');
  if (!Number.isInteger(sessionSeconds) || sessionSeconds < 60 || sessionSeconds > 86_400) {
    throw new Error('ACCOUNT_SESSION_SECONDS must be between 60 and 86400.');
  }

  const secretFile = env.DATABASE_URL_FILE;
  if (secretFile && env.DATABASE_URL) {
    throw new Error('Configure one of DATABASE_URL or DATABASE_URL_FILE.');
  }

  let databaseUrl = env.DATABASE_URL;
  if (secretFile) {
    try {
      databaseUrl = (await readFile(secretFile, 'utf8')).trim();
    } catch {
      throw new Error('Could not read DATABASE_URL_FILE.');
    }
  }

  if (!databaseUrl) throw new Error('Configure DATABASE_URL or DATABASE_URL_FILE.');
  try {
    const parsed = new URL(databaseUrl);
    if (!['postgresql:', 'postgres:'].includes(parsed.protocol) || !parsed.hostname || parsed.pathname.length < 2) {
      throw new Error();
    }
  } catch {
    throw new Error('The database URL must identify a PostgreSQL database.');
  }
  return { host, port, databaseUrl, sessionSeconds };
}
