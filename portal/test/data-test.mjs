// The number on what a portal holds, and the steps that bring older data up to date (portal/src/39-data-version.js).
// The version before really runs here, from its tag, on the same storage at the same time as this one: after an update
// Cloudflare goes on running it for some seconds. Every person in here is invented.
import { execSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import fs from 'node:fs';
import { fileStore } from '../anywhere/runner.mjs';
const now = await import('../src/index.js'), HERE = new URL('../../', import.meta.url), tmp = fs.mkdtempSync(join(tmpdir(), 'mazel-data-'));
const OLD = process.env.OLD_TAG || 'v0.6.20-refresh'; let was = null;
try { execSync(`git archive ${OLD} portal/src | tar -x -C "${tmp}"`, { cwd: HERE, stdio: ['ignore', 'ignore', 'ignore'], shell: '/bin/bash' }); was = await import(pathToFileURL(join(tmp, 'portal/src/index.js')).href); }
catch { console.log(`data: the tag ${OLD} is not here, so only this version is tried`); }
let pass = 0, fail = 0; const ok = (l, c, x = '') => { console.log((c ? 'PASS ' : 'FAIL ') + l + (x !== '' && !c ? '  -> ' + String(x).replace(/\s+/g, ' ').slice(0, 400) : '')); c ? pass++ : fail++; };
const RealDate = Date; let shift = 0;
globalThis.Date = class extends RealDate { constructor(...a) { super(...(a.length ? a : [RealDate.now() + shift])); } static now() { return RealDate.now() + shift; } };
globalThis.fetch = async () => new Response('{}', { status: 404 });
const quietly = async (f) => { const e = console.error; const said = []; console.error = (...a) => said.push(a.join(' ')); try { await f(); } finally { console.error = e; } return said.join(' '); };

// ---- three places to keep things: what each run uses is chosen for every request ----
let code = now, objectCode = now, breakOn = null, writes = 0;
const O = 'https://mazel.data.example', TOKEN = 't'.repeat(64);
const places = {
  'the storage object': () => { const rows = new Map(), alarm = { at: null };
    const sql = { exec(q, ...x) { if (q.startsWith('CREATE')) return []; if (q.startsWith('SELECT v, exp')) { const r = rows.get(x[0]); return r ? [r] : []; }
      if (q.startsWith('INSERT')) { writes++; if (breakOn && breakOn(x[0])) throw new Error('the disk is full'); rows.set(x[0], { k: x[0], v: x[1], exp: x[2] }); return []; } if (q.startsWith('DELETE')) { writes++; rows.delete(x[0]); return []; }
      return [...rows.values()].filter((r) => r.k >= x[0] && r.k < x[1]).sort((a, b) => (a.k < b.k ? -1 : 1)); } };
    const kv = new Map(), KV = { get: async (k) => kv.get(k) ?? null, put: async (k, v) => { kv.set(k, v); }, delete: async (k) => { kv.delete(k); }, list: async () => ({ keys: [] }) };
    return { env: { STORE: 'do', PORTAL: { idFromName: () => 'one', get: () => ({ fetch: async (u, i) => new objectCode.Portal({ storage: { sql } }).fetch(new Request(u, i)) }) }, MAILBOX: KV },
      get: (k) => (rows.get(k) || {}).v ?? null, set: (k, v) => rows.set(k, { k, v, exp: null }), del: (k) => rows.delete(k), all: () => [...rows.values()].map((r) => [r.k, r.v]) }; },
  'the older storage': () => { const m = new Map();
    return { env: { MAILBOX: { get: async (k) => (Array.isArray(k) ? new Map(k.map((x) => [x, m.get(x) ?? null])) : m.get(k) ?? null), put: async (k, v) => { writes++; if (breakOn && breakOn(k)) throw new Error('the disk is full'); m.set(k, v); }, delete: async (k) => { writes++; m.delete(k); }, list: async ({ prefix = '' } = {}) => ({ keys: [...m.keys()].filter((k) => k.startsWith(prefix)).sort().map((name) => ({ name })), list_complete: true }) } },
      get: (k) => m.get(k) ?? null, set: (k, v) => m.set(k, v), del: (k) => m.delete(k), all: () => [...m] }; },
  "a person's own machine": () => { const path = join(tmp, `p${Math.random()}.json`), s = fileStore(path), read = () => { try { return JSON.parse(fs.readFileSync(path, 'utf8')); } catch { return {}; } };
    const store = { ...s, put: async (k, v, o) => { writes++; if (breakOn && breakOn(k)) throw new Error('the disk is full'); return s.put(k, v, o); }, delete: async (k) => { if (read()[k]) writes++; return s.delete(k); } };
    return { env: { MAILBOX: store, OWN_DOOR: '1', OWN_CALL: '1' }, get: (k) => (read()[k] || {}).v ?? null, set: (k, v) => s.put(k, v), del: (k) => s.delete(k), all: () => Object.entries(read()).map(([k, r]) => [k, r.v]) }; },
};
const portal = (kind, name = 'olle', origin = O) => { const p = places[kind](); Object.assign(p.env, { HANDLE: `${name}@mazel`, PERSONA: '', NEED: '', HAVE: '', INBOX_TOKEN: TOKEN, DIRECTORY_URL: 'none', PORTAL_ORIGIN: origin });
  p.call = async (tool, args = {}) => { const r = await (await code.default.fetch(new Request(origin + '/mcp', { method: 'POST', headers: { 'content-type': 'application/json', authorization: `Bearer ${TOKEN}` }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: tool, arguments: args } }) }), p.env)).json(); return r.result ? r.result.content[0].text : `Error: ${JSON.stringify(r.error || r)}`; };
  p.timer = async () => { let w; await code.default.scheduled({}, p.env, { waitUntil: (x) => { w = x; } }); return w; };
  p.obj = (k) => { try { return JSON.parse(p.get(k)); } catch { return null; } };
  p.under = (pre) => p.all().filter(([k]) => k.startsWith(pre)); return p; };
const fill = async (p) => { await p.call('update_card', { persona: 'Tunes organs by ear.', add_have: ['organ-tuning'], add_need: ['bellows-leather'], confirmed: true });
  await p.call('update_card', { gloss_tag: 'organ-tuning', gloss_text: 'Church organs tuned by ear', confirmed: true });
  for (const n of ['Bo Ek', 'Ida Falk']) await p.call('contacts', { action: 'note', name: n, org: 'loft.example', have: ['map-drawing'], witnesses: ['calendar'] }); };
const day = (n) => new Date(Date.now() + n * 864e5).toISOString();
const quiet = (id, over = {}) => JSON.stringify({ id, sig: 's', need_text: 'someone who mends old looms', tags: ['loom-mending'], created: day(-70), expires: day(9), status: 'quiet', quietBecause: '3 passes in a row', quietAt: day(-5), passes: 3, cap: 5, candidates: [], ...over });
const Q = `thread:${'a'.repeat(32)}`, Q2 = `thread:${'b'.repeat(32)}`, ASKED = `thread:${'c'.repeat(32)}`;
const olden = async (p) => { await p.set(Q, quiet('a'.repeat(32))); await p.set(ASKED, quiet('c'.repeat(32), { status: 'open', quietBecause: undefined, tags: ['hive-records'] })); await p.set('config:pending-needs', JSON.stringify({ ['c'.repeat(32)]: { tag: 'hive-records' } })); };
const newest = 2;

for (const kind of Object.keys(places)) {
  console.log(`\n---- ${kind} ----`); shift = 0; const p = portal(kind);
  code = objectCode = now; writes = 0; await p.env.MAILBOX.get('x');
  // ---- nothing here yet ----
  await code.default.fetch(new Request(`${O}/look/mark.png`), p.env); ok('an empty portal is given no number and nothing is written', writes === 0 && !p.get('config:data'), writes);
  // ---- data from before, brought up to date ----
  code = objectCode = was || now; await fill(p); await p.del('config:data'); await olden(p);
  const before = new Map(p.all()); code = objectCode = now; await p.call('my_card');
  const d = p.obj('config:data'); ok('the first thing that reads brings it up to date and writes the number', d && d.v === newest && !!d.by && Date.parse(d.again) > Date.now(), JSON.stringify(d));
  ok('a search that had gone quiet is open', p.obj(Q).status === 'open' && !('quietBecause' in p.obj(Q))); ok('a question from before is closed and gone', p.obj(ASKED).status === 'closed' && !p.get('config:pending-needs'));
  ok('what was changed is kept aside as it was', p.get(`aside:${Q}`) === before.get(Q) && p.get('aside:config:pending-needs') === before.get('config:pending-needs'));
  ok('and nothing that was there is lost', [...before.keys()].every((k) => p.get(k) !== null || k === 'config:pending-needs'), [...before.keys()].filter((k) => p.get(k) === null).join(' '));
  if (was) {
    // ---- both versions at once, on one storage ----
    const names = [], lost = []; let n = 0;
    for (let i = 0; i < 12; i++) { code = i % 2 ? was : now; objectCode = (i >> 1) % 2 ? was : now; const name = `Person ${String.fromCharCode(65 + i)}`; names.push(name);
      await p.call('contacts', { action: 'note', name, org: `place${i}.example`, have: ['map-drawing'], witnesses: ['notes'] });
      if (i % 3 === 0) { n++; await p.call('update_card', { add_have: [`craft-${i}`], confirmed: true }); }
      for (const c of [was, now]) for (const o of [was, now]) { code = c; objectCode = o; const l = await p.call('contacts', { action: 'list', q: name }), m = await p.call('my_card'); if (!l.includes(name) || (i % 3 === 0 && !m.includes(`craft-${i}`))) lost.push(`${name} ${c === was ? 'old' : 'new'}/${o === was ? 'old' : 'new'}`); } }
    ok('old and new code take turns, and each reads at once what the other wrote', !lost.length, lost.join(', '));
    code = was; objectCode = now; const all = await p.call('contacts', { action: 'list' }); ok('the version before still reads everything after the steps', names.every((x) => all.includes(x)) && all.includes('Bo Ek') && /organ-tuning/.test(await p.call('my_card')), all);
    ok('and it leaves the number alone', p.obj('config:data').v === newest);
  }
  // ---- what the version before wrote after the steps were taken ----
  code = objectCode = now; await p.set(Q2, quiet('b'.repeat(32))); await p.call('my_card'); ok('(set up: written in the old way after the steps were taken, so still as it was)', p.obj(Q2).status === 'quiet');
  shift = 11 * 60 * 1000; await p.timer(); ok('ten minutes later the steps are taken once more, and it is brought up to date too', p.obj(Q2).status === 'open' && !p.obj('config:data').again, p.get(Q2));
  await p.timer(); const s = JSON.stringify(p.all()); writes = 0; shift += 30 * 60 * 1000; await p.timer(); ok('and from then on a run with nothing new writes nothing', JSON.stringify(p.all()) === s, `${writes} writes`);
  // ---- a step that fails ----
  await olden(p); await p.del('config:data'); for (const [k] of p.under('aside:')) await p.del(k); const held = JSON.stringify([p.get(Q), p.get(ASKED), p.get('config:pending-needs')]); let first = true;
  breakOn = (k) => k === ASKED && first && !(first = false); const said = await quietly(() => p.call('my_card')); breakOn = null;
  ok('a step that fails leaves everything as it was, with no number', JSON.stringify([p.get(Q), p.get(ASKED), p.get('config:pending-needs')]) === held && !p.get('config:data') && /left as it was/.test(said), said);
  ok('the portal still answers, and the next request takes the steps', /organ-tuning/.test(await p.call('my_card')) && p.obj('config:data').v === newest && p.obj(Q).status === 'open');
  // A free account has a number of writes for the day. With none left, the portal still answers.
  await olden(p); await p.del('config:data'); breakOn = () => true; await quietly(async () => ok('with no writes left the portal still answers', /organ-tuning/.test(await p.call('my_card')))); breakOn = null; await p.call('my_card'); ok('and it is brought up to date when there are', p.obj('config:data')?.v === newest && p.obj(Q).status === 'open' && !p.get('config:pending-needs'));
  // ---- a number from a newer version, a newer release with the same number, and a portal that is closed ----
  await p.set('config:data', JSON.stringify({ v: 99, by: '99.0.0', at: day(0) })); await p.set(Q, quiet('a'.repeat(32))); await p.call('my_card'); ok('a number from a newer version is left alone', p.obj('config:data').v === 99 && p.obj(Q).status === 'quiet');
  await p.set('config:data', JSON.stringify({ v: newest, by: '0.1.0', at: day(0) })); await p.call('my_card'); ok('a newer release takes the steps again, for a portal that had gone back to an older one', p.obj(Q).status === 'open');
  await p.del('config:data'); await p.set('config:moving', JSON.stringify({ at: day(0) })); await quietly(() => p.timer()); ok('a portal closed for a move is not written to', !p.get('config:data')); await p.del('config:moving');
}

// ---- a file from an older portal, opened here ----
{ shift = 0; code = objectCode = was || now; const from = portal('the storage object', 'tora'); await fill(from); await from.del('config:data'); await olden(from); from.env.OWNER_CODE = 'own-code-of-tora';
  const link = (await from.call('move_portal')).match(/https:\/\/\S+\/move\?\S+/)[0], page = await (await code.default.fetch(new Request(link), from.env)).text(), pin = page.match(/name="code" value="([^"]+)"/)[1];
  const r = await code.default.fetch(new Request(`${O}/move`, { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ ...Object.fromEntries(new URL(link).searchParams), code: pin, key: TOKEN, mine: 'own-code-of-tora' }).toString() }), from.env), file = await r.arrayBuffer();
  code = objectCode = now; const N = 'https://mazel.elsewhere.example', to = portal('the storage object', 'new', N);
  const got = await (await code.default.fetch(new Request(`${N}/move/in`, { method: 'POST', headers: { authorization: `Bearer ${TOKEN}`, 'x-mazel-code': pin }, body: file }), to.env)).json();
  ok('a portal moved in from an older version is brought up to date where it opens', got.ok === true && to.obj('config:data')?.v === newest && to.obj(Q)?.status === 'open', JSON.stringify(got) + to.get(Q));
  ok('what was put aside stays behind', !to.under('aside:').some(([k]) => from.get(k))); }

fs.rmSync(tmp, { recursive: true, force: true });
console.log(`data: ${pass} passed, ${fail} failed`); process.exit(fail ? 1 : 0);
