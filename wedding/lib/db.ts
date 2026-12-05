/**
 * Database access. Production: Postgres via DATABASE_URL (or POSTGRES_URL, as the
 * Vercel storage integrations name it). Use the *pooled* connection string.
 * Development without either: embedded PGlite in .data/pglite.
 * Either way db/schema.sql is applied automatically when the tables are missing.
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

export function schemaSql(): string {
  return readFileSync(path.join(process.cwd(), "db", "schema.sql"), "utf8");
}

/** Present only once the whole of db/schema.sql has run (its last object + latest column). */
const SCHEMA_READY = `select to_regclass('public.photos_guest_token_idx') is not null
  and exists (select 1 from information_schema.columns where table_name = 'messages' and column_name = 'is_hidden') as ready`;

async function connect(): Promise<Db> {
  const url = process.env.DATABASE_URL ?? process.env.POSTGRES_URL;
  if (url) {
    const { default: postgres } = await import("postgres");
    const sql = postgres(url, {
      max: Number(process.env.DB_POOL_MAX ?? 5),
      idle_timeout: 20,
      connect_timeout: 10,
      prepare: false, // required behind PgBouncer transaction pooling
    });
    const db: Db = {
      query: async <T,>(text: string, params: unknown[] = []) =>
        (await sql.unsafe(text, params as never[])) as unknown as T[],
    };
    // One cheap, lock-free check per cold start; DDL only on a fresh database.
    // The advisory lock stops simultaneous cold starts from racing the CREATEs.
    const [check] = await db.query<{ ready: boolean }>(SCHEMA_READY);
    if (!check?.ready && process.env.DB_AUTO_SCHEMA !== "0") {
      await sql.unsafe(`begin; select pg_advisory_xact_lock(726354); ${schemaSql()}; commit;`).simple();
    }
    return db;
  }
  if (process.env.VERCEL) throw new Error("DATABASE_URL is not set");
  return openPglite(process.env.PGLITE_DATA_DIR ?? path.join(process.cwd(), ".data", "pglite"));
}

export async function openPglite(dataDir?: string): Promise<Db> {
  const { PGlite } = await import("@electric-sql/pglite");
  const pg = dataDir && dataDir !== "memory" ? new PGlite(dataDir) : new PGlite();
  await pg.exec(schemaSql());
  return { query: async <T,>(text: string, params: unknown[] = []) => (await pg.query<T>(text, params)).rows };
}
