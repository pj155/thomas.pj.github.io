import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { PGlite } from "@electric-sql/pglite";
import { PGLiteSocketServer } from "@electric-sql/pglite-socket";
import { getDb, setDb } from "@/lib/db";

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
});
