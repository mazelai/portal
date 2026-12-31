// The directory for a test that keeps its data in a Map. The directory itself keeps a table; this gives each of those Maps a
// table of its own and shows in the Map what is in the table, under the names the tests know: dir:<name> and
// cast:<kind>:<id>. What a test writes into the Map, or takes out of it, is put into the table before the next call.
import real from '../../directory/src/index.js';
import { openTable } from '../../directory/src/runner.mjs';
const tables = new WeakMap();
const open = async (kv) => { let t = tables.get(kv); if (!t) tables.set(kv, t = openTable(':memory:').then((DB) => ({ DB, shown: new Map() }))); return t; };
export const tableOf = async (kv) => (await open(kv)).DB;
// How many rows the directory has written for this Map's table so far.
export const rowsWritten = async (kv) => { const { DB } = await open(kv); return DB.sqlite.prepare('SELECT total_changes() AS n').get().n; };
const YEAR = 365 * 864e5;
export default {
  async fetch(request, env) {
    const kv = env.DIRECTORY, { DB, shown } = await open(kv), m = kv.m, db = DB.sqlite;
    if (m) {
      for (const [k, v] of m) if (/^dir:/.test(k) && shown.get(k) !== v) { const { heldRecovery, storedAt, ...rec } = JSON.parse(v); await real.fetch(new Request('https://x.invalid/'), { DB }); db.prepare('INSERT OR REPLACE INTO names (name, record, held, stored, until) VALUES (?, ?, ?, ?, ?)').run(k.slice(4), JSON.stringify(rec), heldRecovery ?? rec.recoveryHash ?? null, storedAt || rec.timestamp || new Date().toISOString(), Date.now() + YEAR); }
      for (const k of shown.keys()) if (!m.has(k)) { if (/^dir:/.test(k)) db.prepare('DELETE FROM names WHERE name = ?').run(k.slice(4)); else { db.prepare('DELETE FROM words WHERE line = (SELECT n FROM lines WHERE id = ?)').run(k.split(':')[2]); db.prepare('DELETE FROM lines WHERE id = ?').run(k.split(':')[2]); } }
    }
    const answer = await real.fetch(request, { DB });
    if (m) {
      const now = new Map();
      for (const r of db.prepare('SELECT * FROM names').all()) now.set(`dir:${r.name}`, JSON.stringify({ ...JSON.parse(r.record), heldRecovery: r.held, storedAt: r.stored }));
      for (const r of db.prepare('SELECT said FROM lines').all()) { const c = JSON.parse(r.said); now.set(`cast:${c.kind}:${c.id}`, r.said); }
      for (const k of shown.keys()) if (!now.has(k)) m.delete(k);
      for (const [k, v] of now) if (m.get(k) !== v) m.set(k, v);
      shown.clear(); for (const [k, v] of now) shown.set(k, v);
    }
    return answer;
  },
};
