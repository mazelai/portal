// A portal takes its username in the directory once it is settled on its host. The real portal, its real storage object and the
// real directory, against an invented Cloudflare: an account for an hour, its permission, and what Cloudflare deletes.
import { mkKV, worker, ok, done } from './_harness.mjs';
import directory from './_directory.mjs';
import { Portal } from '../src/index.js';
const DIR = 'https://directory.invented.example', A = 'a'.repeat(32), REAL = Date.now, MIN = 60000; let now = REAL(); Date.now = () => now;
const dir = { DIRECTORY: mkKV() }, hosts = {}, accounts = {}, was = globalThis.fetch; let asked = 0;
globalThis.fetch = async (u, i = {}) => { const url = new URL(String(u.url || u));
  if (url.origin === DIR) return directory.fetch(new Request(url, i), dir);
  if (url.hostname === 'api.cloudflare.com') { asked++; const t = (new Headers(i.headers).get('authorization') || '').replace('Bearer ', ''), a = accounts[t]; return new Response('{}', { status: a && !a.saved && !a.down && now < a.ends ? 200 : a && a.down ? 503 : 403 }); }
  if (hosts[url.origin]) return hosts[url.origin].ask(url.pathname + url.search, i);
  return new Response('{}', { status: 404 }); };
const sqlOf = (rows) => ({ exec(q, ...a) { if (q.startsWith('CREATE')) return []; if (q.startsWith('INSERT')) { rows.set(a[0], { v: a[1], exp: a[2] }); return []; } if (q.startsWith('DELETE')) { rows.delete(a[0]); return []; } if (/WHERE k = \?/.test(q)) { const r = rows.get(a[0]); return r ? [r] : []; } return [...rows].filter(([k]) => k >= a[0] && k < a[1]).sort().map(([k, r]) => ({ k, ...r })); } });
let n = 0;
const make = async (user, { hour = true } = {}) => {
  const origin = `https://mazel.invented-${++n}.workers.dev`, token = `invented-permission-${n}`, rows = new Map(), p = { origin, rows, alarm: null, on: true, account: (accounts[token] = { saved: !hour, ends: now + 60 * MIN }) }, kv = mkKV();
  const storage = { sql: sqlOf(rows), getAlarm: async () => p.alarm, setAlarm: async (t) => { p.alarm = t; }, deleteAlarm: async () => { p.alarm = null; } };
  const env = { MAILBOX: kv, STORE: 'do', TIMER: 'object', PORTAL: { idFromName: () => 'p', get: () => ({ fetch: (u, i) => p.object.fetch(new Request(u, i)) }) }, PORTAL_ORIGIN: origin, INBOX_TOKEN: 't'.repeat(64), OWNER_CODE: 'a1b2c3d4e5f6a7b8', DIRECTORY_URL: DIR, ...(hour ? { UNTIL_SAVED: `${A}/${now}/${now + 60 * MIN}/${token}` } : {}) };
  p.object = new Portal({ storage, blockConcurrencyWhile: (f) => f() }, env); await new Promise((r) => setTimeout(r, 5)); if (p.alarm == null) p.alarm = now + 40000;
  p.ask = async (path, i) => (p.on ? worker.fetch(new Request(origin + path, i), env, { waitUntil: () => {} }) : new Response('There is nothing here yet', { status: 404 }));
  hosts[origin] = p;
  p.tool = async (name, args) => (await (await p.ask('/mcp', { method: 'POST', headers: { 'content-type': 'application/json', authorization: `Bearer ${env.INBOX_TOKEN}` }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: args } }) })).json()).result.content.map((c) => c.text).join('\n');
  await p.tool('update_card', { handle: `${user}@mazel`, persona: 'Mends clocks.', confirmed: true });
  return p; };
// Time goes by ten seconds at a time. The storage object wakes when its time has come.
const pass = async (ms) => { const end = now + ms; while (now < end) { now += 10000; for (const p of Object.values(hosts)) if (p.on && p.alarm != null && p.alarm <= now) { p.alarm = null; try { await p.object.alarm(); } catch (e) { console.log('timer', e.message); } } } };
const inDirectory = async (user) => { const r = await directory.fetch(new Request(`${DIR}/.well-known/mazel/${user}.json`), dir); return r.status === 200 ? (await r.json()).rpc : null; };
// The wait between two looks at the permission is real time in the portal. Two seconds each are nothing to a test.
const later = globalThis.setTimeout; globalThis.setTimeout = (f, ms, ...a) => later(f, ms === 2000 ? 0 : ms, ...a);

{ const p = await make('lea'); await pass(30 * MIN); ok('a portal that is made and not saved is not in the directory', (await inDirectory('lea')) === null);
  await p.tool('update_card', { persona: 'Mends old clocks.', confirmed: true }); ok('a changed card does not put it there either', (await inDirectory('lea')) === null);
  await pass(35 * MIN); p.on = false; await pass(120 * MIN); ok('and when Cloudflare\'s hour is over and it is deleted, it never was there', (await inDirectory('lea')) === null);
  const q = await make('lea'); await pass(5 * MIN); q.account.saved = true; const t = now; let took = null; while (now - t < 3 * MIN && !took) { await pass(10000); if (await inDirectory('lea')) took = now - t; }
  ok('made again with the same username, and saved: it works', (await inDirectory('lea')) === `${q.origin}/a2a`, await inDirectory('lea')); ok('a saved portal is in the directory within a minute of saving', took !== null && took <= MIN, `${took / 1000} seconds`);
  const before = asked; await pass(40 * MIN); ok('after that it asks Cloudflare nothing more', asked === before, asked - before); }
{ const p = await make('wren'); p.account.down = true; await pass(20 * MIN); ok('Cloudflare not answering is not a save', (await inDirectory('wren')) === null); p.account.down = false; await pass(20 * MIN); ok('nor is Cloudflare answering again', (await inDirectory('wren')) === null);
  p.account.saved = true; await pass(MIN); ok('the save after that is seen', (await inDirectory('wren')) !== null); }
{ const p = await make('otto'); await pass(65 * MIN); ok('the end of the hour alone is not a save', (await inDirectory('otto')) === null); await pass(24 * 60 * MIN); ok('a portal that is still there a day later was saved', (await inDirectory('otto')) === `${p.origin}/a2a`); }
{ const p = await make('mina', { hour: false }); await pass(31 * MIN); ok('a portal made in its owner\'s own account is in the directory as before', (await inDirectory('mina')) === `${p.origin}/a2a`); }
{ const a = await make('ines'), b = await make('ines'); b.account.saved = true; await pass(2 * MIN); a.account.saved = true; await pass(2 * MIN); ok('two with one username: the first one that is saved has it', (await inDirectory('ines')) === `${b.origin}/a2a`); }
{ const p = await make('hana'); await pass(5 * MIN); ok('the permission is in no storage, so in no backup', ![...p.rows.values()].some((r) => String(r.v).includes('invented-permission'))); }
done();
