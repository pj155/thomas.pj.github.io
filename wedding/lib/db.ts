/**
 * Database access. Production: Postgres via DATABASE_URL (or POSTGRES_URL, as the
 * Vercel storage integrations name it). Use the *pooled* connection string.
 * Development without either: embedded PGlite in .data/pglite.
 * Either way db/schema.sql is applied automatically whenever it changes.
 */
import { createHash } from "node:crypto";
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

/** Identifies this version of db/schema.sql; stored in app_settings once applied. */
export function schemaHash(): string {
  return createHash("sha256").update(schemaSql()).digest("hex").slice(0, 16);
}

/** A query running longer than this is cancelled (a stuck query must not hold a function for minutes). */
const QUERY_TIMEOUT_MS = Number(process.env.DB_QUERY_TIMEOUT_MS ?? 8_000);

/**
 * Errors worth retrying: connection trouble, overload, cancelled (timed-out) queries,
 * serialization failures. The API answers these with 503 + Retry-After, not 500.
 */
const TRANSIENT = new Set([
  "CONNECT_TIMEOUT", "CONNECTION_CLOSED", "CONNECTION_ENDED", "CONNECTION_DESTROYED",
  "ECONNREFUSED", "ECONNRESET", "ETIMEDOUT", "ENOTFOUND", "EAI_AGAIN", "EPIPE",
  "57014", "57P01", "57P02", "57P03", "53300", "53400", "40001", "40P01",
]);
export function isTransientDbError(err: unknown): boolean {
  const code = (err as { code?: unknown } | null)?.code;
  return typeof code === "string" && (TRANSIENT.has(code) || code.startsWith("08"));
}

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
      query: async <T,>(text: string, params: unknown[] = []) => {
        const q = sql.unsafe(text, params as never[]);
        const timer = setTimeout(() => void q.cancel(), QUERY_TIMEOUT_MS);
        try {
          return (await q) as unknown as T[];
        } finally {
          clearTimeout(timer);
        }
      },
    };
    if (process.env.DB_AUTO_SCHEMA !== "0") await ensureSchema(db, (script) => sql.unsafe(script).simple());
    return db;
  }
  if (process.env.VERCEL) throw new Error("DATABASE_URL is not set");
  return openPglite(process.env.PGLITE_DATA_DIR ?? path.join(process.cwd(), ".data", "pglite"));
}

/**
 * Applies db/schema.sql when the database doesn't have this version yet. Cheap and
 * lock-free when it does (one or two tiny queries per cold start). The advisory lock
 * stops simultaneous cold starts racing the statements, which are all idempotent.
 * Returns whether the script ran.
 */
export async function ensureSchema(db: Db, runScript: (script: string) => Promise<unknown>): Promise<boolean> {
  const want = schemaHash();
  const [t] = await db.query<{ has: boolean }>(`select to_regclass('public.app_settings') is not null as has`);
  const [row] = t?.has ? await db.query<{ value: string }>(`select value from app_settings where key = 'schema_hash'`) : [];
  if (row?.value === want) return false;
  await runScript(
    `begin; select pg_advisory_xact_lock(726354); ${schemaSql()};
     insert into app_settings (key, value) values ('schema_hash', '${want}')
       on conflict (key) do update set value = excluded.value;
     commit;`,
  );
  return true;
}

export async function openPglite(dataDir?: string): Promise<Db> {
  const { PGlite } = await import("@electric-sql/pglite");
  const pg = dataDir && dataDir !== "memory" ? new PGlite(dataDir) : new PGlite();
  await pg.exec(schemaSql());
  return { query: async <T,>(text: string, params: unknown[] = []) => (await pg.query<T>(text, params)).rows };
}
