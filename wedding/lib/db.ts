/**
 * Database access. Production: Postgres via DATABASE_URL (use the *pooled*
 * connection string: Supabase port 6543 / Neon "-pooler" host).
 * Development without DATABASE_URL: embedded PGlite in .data/pglite, schema auto-applied.
 */
import { readFileSync } from "node:fs";
import path from "node:path";

export interface Db {
  query<T = Record<string, unknown>>(text: string, params?: unknown[]): Promise<T[]>;
}

const g = globalThis as typeof globalThis & { __weddingDb?: Promise<Db> };

export function getDb(): Promise<Db> {
  g.__weddingDb ??= connect().catch((err) => {
    g.__weddingDb = undefined; // allow a retry on the next request
    throw err;
  });
  return g.__weddingDb;
}

/** Test hook: use an already-open database. */
export function setDb(db: Db | undefined): void {
  g.__weddingDb = db ? Promise.resolve(db) : undefined;
}

async function connect(): Promise<Db> {
  const url = process.env.DATABASE_URL;
  if (url) {
    const { default: postgres } = await import("postgres");
    const sql = postgres(url, {
      max: Number(process.env.DB_POOL_MAX ?? 5),
      idle_timeout: 20,
      connect_timeout: 10,
      prepare: false, // required behind PgBouncer transaction pooling
    });
    return {
      query: async <T,>(text: string, params: unknown[] = []) =>
        (await sql.unsafe(text, params as never[])) as unknown as T[],
    };
  }
  if (process.env.VERCEL) throw new Error("DATABASE_URL is not set");
  return openPglite(process.env.PGLITE_DATA_DIR ?? path.join(process.cwd(), ".data", "pglite"));
}

export async function openPglite(dataDir?: string): Promise<Db> {
  const { PGlite } = await import("@electric-sql/pglite");
  const pg = dataDir && dataDir !== "memory" ? new PGlite(dataDir) : new PGlite();
  await pg.exec(readFileSync(path.join(process.cwd(), "db", "schema.sql"), "utf8"));
  return { query: async <T,>(text: string, params: unknown[] = []) => (await pg.query<T>(text, params)).rows };
}
