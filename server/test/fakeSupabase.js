import { randomUUID } from 'node:crypto';

/** A tiny in-memory stand-in for the parts of supabase-js the server uses. */
export function createFakeSupabase({ users = {}, tables = {} } = {}) {
  const db = { profiles: [], media_generations: [], films: [], film_contributions: [], messages: [], ...tables };

  function builder(table) {
    const state = { op: 'select', filters: [], values: null, returning: false, head: false, count: false, limit: null, order: null };
    const rows = () => db[table].filter((r) => state.filters.every((f) => f(r)));

    function run() {
      if (state.op === 'insert') {
        const now = new Date().toISOString();
        const row = { id: randomUUID(), created_at: now, updated_at: now, video_url: null, error: null, ...state.values };
        db[table].push(row);
        return [row];
      }
      if (state.op === 'update') {
        const hit = rows();
        hit.forEach((r) => Object.assign(r, state.values));
        return state.returning ? hit : [];
      }
      let out = rows();
      if (state.order) out = [...out].sort((a, b) => (a[state.order] < b[state.order] ? 1 : -1) * (state.ascending ? -1 : 1));
      if (state.limit) out = out.slice(0, state.limit);
      return out;
    }

    const api = {
      select(_cols, opts = {}) {
        if (state.op !== 'select') state.returning = true;
        state.head = !!opts.head;
        state.count = !!opts.count;
        return api;
      },
      insert(values) { state.op = 'insert'; state.values = values; return api; },
      update(values) { state.op = 'update'; state.values = values; return api; },
      eq(col, v) { state.filters.push((r) => r[col] === v); return api; },
      in(col, vs) { state.filters.push((r) => vs.includes(r[col])); return api; },
      gt(col, v) { state.filters.push((r) => r[col] > v); return api; },
      order(col, opts = {}) { state.order = col; state.ascending = !!opts.ascending; return api; },
      limit(n) { state.limit = n; return api; },
      async maybeSingle() { return { data: run()[0] ? { ...run.last } && { ...api._once()[0] } : null, error: null }; },
      async single() { const r = api._once(); return r[0] ? { data: { ...r[0] }, error: null } : { data: null, error: new Error('no rows') }; },
      then(resolve, reject) {
        try {
          const r = api._once();
          resolve(state.count ? { count: r.length, data: state.head ? null : r, error: null } : { data: r, error: null });
        } catch (e) { reject(e); }
      },
      _once() { if (!api._result) api._result = run(); return api._result; },
    };
    // maybeSingle must not run the operation twice.
    api.maybeSingle = async () => { const r = api._once(); return { data: r[0] ? { ...r[0] } : null, error: null }; };
    return api;
  }

  return {
    db,
    from: (table) => builder(table),
    auth: {
      async getUser(token) {
        const user = users[token];
        return user ? { data: { user }, error: null } : { data: { user: null }, error: new Error('bad token') };
      },
    },
  };
}
