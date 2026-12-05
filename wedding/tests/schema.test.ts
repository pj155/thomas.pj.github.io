import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { PGlite } from "@electric-sql/pglite";
import { EVENT_IDS } from "@/config/wedding.config";

const sql = readFileSync(new URL("../db/schema.sql", import.meta.url), "utf8");
const TOKEN = "00000000-0000-4000-8000-000000000001";

describe("db/schema.sql (real Postgres via PGlite)", async () => {
  const db = new PGlite();
  await db.exec(sql);

  it("is idempotent", async () => {
    await expect(db.exec(sql)).resolves.toBeDefined();
  });
  it("event_id CHECK matches config event ids", () => {
    for (const id of EVENT_IDS) expect(sql).toContain(`'${id}'`);
  });
  it("enforces content and URL constraints", async () => {
    const msg = (content: string) =>
      db.query("insert into messages (guest_name, guest_token, content) values ('A', $1, $2)", [TOKEN, content]);
    await expect(msg("   ")).rejects.toThrow();
    await expect(msg("x".repeat(1001))).rejects.toThrow();
    await expect(msg("hello")).resolves.toBeDefined();
    await expect(
      db.query("insert into photos (guest_name, guest_token, thumb_url, original_url) values ('A', $1, 'javascript:x', 'https://a')", [TOKEN]),
    ).rejects.toThrow();
    await expect(
      db.query("insert into photos (guest_name, guest_token, event_id, thumb_url, original_url) values ('A', $1, 'nope', 'https://a', 'https://a')", [TOKEN]),
    ).rejects.toThrow();
  });
  it("makes retried posts idempotent via client_id", async () => {
    const cid = "00000000-0000-4000-8000-0000000000aa";
    const q = "insert into messages (client_id, guest_name, guest_token, content) values ($1, 'A', $2, 'hi') on conflict (client_id) do nothing returning id";
    expect((await db.query(q, [cid, TOKEN])).rows).toHaveLength(1);
    expect((await db.query(q, [cid, TOKEN])).rows).toHaveLength(0);
  });
  it("keyset pagination has no duplicates or gaps while new rows arrive", async () => {
    await db.exec("truncate messages");
    await db.exec(`insert into messages (guest_name, guest_token, content, created_at)
      select 'G', '${TOKEN}', 'm' || g, now() - (g || ' seconds')::interval from generate_series(1, 95) g`);
    const seen: string[] = [];
    let cursor: { created_at: string; id: string } | null = null;
    for (let page = 0; page < 20; page++) {
      const res: { rows: { id: string; created_at: string }[] } = cursor
        ? await db.query(
            "select id, created_at::text from messages where (created_at, id) < ($1::timestamptz, $2::uuid) order by created_at desc, id desc limit 20",
            [cursor.created_at, cursor.id])
        : await db.query("select id, created_at::text from messages order by created_at desc, id desc limit 20");
      // Simulate a burst of new posts between page loads.
      await db.exec(`insert into messages (guest_name, guest_token, content) select 'N', '${TOKEN}', 'new' from generate_series(1, 5)`);
      if (res.rows.length === 0) break;
      seen.push(...res.rows.map((r) => r.id));
      cursor = res.rows.at(-1)!;
    }
    expect(new Set(seen).size).toBe(seen.length);
    expect(seen).toHaveLength(95);
  });
  it("uses the created_at index for the feed query", async () => {
    await db.exec("set enable_seqscan = off");
    const plan = await db.query<{ "QUERY PLAN": string }>(
      "explain select id from photos where not is_hidden order by created_at desc, id desc limit 30");
    expect(plan.rows.map((r) => r["QUERY PLAN"]).join("\n")).toContain("photos_created_at_idx");
  });
});
