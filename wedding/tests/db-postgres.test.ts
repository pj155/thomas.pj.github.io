import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { PGlite } from "@electric-sql/pglite";
import { PGLiteSocketServer } from "@electric-sql/pglite-socket";
import { ensureSchema, getDb, schemaHash, setDb, type Db } from "@/lib/db";

/** Exercises the production driver (postgres.js over TCP) against a fresh, empty database. */
describe("production DB driver auto-applies the schema", () => {
  let pg: PGlite;
  let server: PGLiteSocketServer;
  const port = 54329;

  beforeAll(async () => {
    pg = await PGlite.create();
    server = new PGLiteSocketServer({ db: pg, port, host: "127.0.0.1" });
    await server.start();
    process.env.DATABASE_URL = `postgres://postgres@127.0.0.1:${port}/postgres`;
    process.env.DB_POOL_MAX = "1"; // PGlite serves one connection
    setDb(undefined);
  });
  afterAll(async () => {
    delete process.env.DATABASE_URL;
    setDb(undefined);
    await server.stop();
    await pg.close();
  });

  it("creates tables on first connect and works for queries", async () => {
    const before = await pg.query("select to_regclass('public.messages') as t");
    expect((before.rows[0] as { t: unknown }).t).toBeNull();
    const db = await getDb();
    const rows = await db.query<{ n: number }>("select count(*)::int as n from messages");
    expect(rows[0]!.n).toBe(0);
    const idx = await db.query<{ ok: boolean }>("select to_regclass('public.photos_guest_token_idx') is not null as ok");
    expect(idx[0]!.ok).toBe(true);
  });
  it("records the applied schema version and creates the shared tables", async () => {
    const db = await getDb();
    const [row] = await db.query<{ value: string }>("select value from app_settings where key = 'schema_hash'");
    expect(row?.value).toBe(schemaHash());
    const [t] = await db.query<{ ok: boolean }>("select to_regclass('public.rate_limits') is not null as ok");
    expect(t?.ok).toBe(true);
  });
});

describe("schema updates itself when db/schema.sql changes", () => {
  it("runs on a fresh database, skips an up-to-date one, reruns on an old one", async () => {
    const pg = await PGlite.create();
    const db: Db = { query: async <T,>(text: string, params: unknown[] = []) => (await pg.query<T>(text, params)).rows };
    const runs: string[] = [];
    const run = async (script: string) => { runs.push(script); await pg.exec(script); };

    expect(await ensureSchema(db, run)).toBe(true);
    expect(await ensureSchema(db, run)).toBe(false); // same version: no DDL, no lock
    expect(runs).toHaveLength(1);

    // An older deployment's database: missing the newer index and an old version stamp.
    await pg.exec("drop index messages_admin_idx; update app_settings set value = 'old' where key = 'schema_hash'");
    await pg.query("insert into messages (client_id, guest_name, guest_token, content) values (gen_random_uuid(), 'Kept', gen_random_uuid(), 'data survives')");
    expect(await ensureSchema(db, run)).toBe(true);
    const idx = await pg.query<{ ok: boolean }>("select to_regclass('public.messages_admin_idx') is not null as ok");
    expect(idx.rows[0]?.ok).toBe(true);
    const kept = await pg.query<{ n: number }>("select count(*)::int as n from messages");
    expect(kept.rows[0]?.n).toBe(1); // re-running the script never touches data
    await pg.close();
  });
});
