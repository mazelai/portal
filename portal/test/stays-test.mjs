// What stays until its owner ends it: a person they are connected with, "never ask", and a conversation. The clock is
// moved by hand, on a storage that keeps to its end dates. Every person in here is invented.
import worker, { Portal } from '../src/index.js';
import './_plain.mjs';
import directory from './_directory.mjs';
import fs from 'node:fs'; import { tmpdir } from 'node:os'; import { join } from 'node:path'; import { pathToFileURL } from 'node:url';
let pass = 0, fail = 0; const ok = (l, c, x = '') => { console.log((c ? 'PASS ' : 'FAIL ') + l + (x !== '' && !c ? '  -> ' + String(x).replace(/\s+/g, ' ').slice(0, 400) : '')); c ? pass++ : fail++; };
const Real = Date, DAY = 864e5, D = 'https://directory.stays.example'; let shift = 0, breakOn = null, puts = 0;
globalThis.Date = class extends Real { constructor(...a) { super(...(a.length ? a : [Real.now() + shift])); } static now() { return Real.now() + shift; } };
// The older storage as Cloudflare has it: its methods are on the class, a list gives each end date in seconds.
class KV { constructor() { this.m = new Map(); } live(k) { const r = this.m.get(k); if (r && r.x && r.x <= Date.now()) { this.m.delete(k); return null; } return r || null; }
  async get(k) { return Array.isArray(k) ? new Map(k.map((x) => [x, (this.live(x) || {}).v ?? null])) : (this.live(k) || {}).v ?? null; }
  async put(k, v, o) { puts++; if (breakOn && breakOn(k)) throw new Error('the disk is full'); this.m.set(k, { v: String(v), x: o && o.expirationTtl ? Date.now() + o.expirationTtl * 1000 : null }); }
  async delete(k) { this.m.delete(k); }
  async list({ prefix = '' } = {}) { return { keys: [...this.m.keys()].filter((k) => k.startsWith(prefix) && this.live(k)).sort().map((name) => { const x = this.m.get(name).x; return { name, ...(x ? { expiration: Math.round(x / 1000) } : {}) }; }), list_complete: true }; } }
const P = {}, down = new Set(), denv = { DIRECTORY: new KV() };
globalThis.fetch = async (u, i = {}) => { const url = String(u instanceof Request ? u.url : u), o = new URL(url).origin, q = () => new Request(url, { ...i, signal: undefined }); if (o === D) return directory.fetch(q(), denv); return P[o] && !down.has(o) ? worker.fetch(q(), P[o]) : new Response('no', { status: 503 }); };
const call = async (o, name, args = {}, env = P[o]) => { const r = await (await worker.fetch(new Request(o + '/mcp', { method: 'POST', headers: { 'content-type': 'application/json', authorization: 'Bearer t' }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: args } }) }), env)).json(); return r.result ? r.result.content[0].text : JSON.stringify(r); };
const make = async (n, line) => { const o = `https://mazel.${n}.example`; P[o] = { MAILBOX: new KV(), DIRECTORY_URL: D, PORTAL_ORIGIN: o, INBOX_TOKEN: 't' }; await call(o, 'write_card', { username: n, persona: 'An invented person.', reached: { files: true }, items: [{ side: 'HAS', text: line, from: 'said' }] }); return o; };
const tick = async (o) => { let p; await worker.scheduled({}, P[o], { waitUntil: (x) => { p = x; } }); await p; };
const rows = (o, pre) => [...P[o].MAILBOX.m.keys()].filter((k) => k.startsWith(pre) && P[o].MAILBOX.live(k)), one = (o, pre) => { const k = rows(o, pre)[0]; return k ? { ...JSON.parse(P[o].MAILBOX.m.get(k).v), ends: P[o].MAILBOX.m.get(k).x } : null; };
const connect = async (a, b) => { await call(a, 'connect', { link: `${b}/card`, words: 'Hello', confirmed: true }); const id = JSON.parse(P[b].MAILBOX.m.get(rows(b, 'intro:')[0]).v).id; await call(b, 'respond_intro', { intro_id: id, decision: 'accepted', confirmed: true }); };
// 200 days, a run every six and a half hours.
const days = async (to, ...who) => { for (let at = shift; at < to * DAY; at += 6.5 * 36e5) { shift = at; for (const o of who) await tick(o); } shift = to * DAY; };
const held = async (o) => { try { return JSON.parse(await call(o, 'cards', { action: 'list' })); } catch { return []; } };

// ---- 1. a person they are connected with ----
{ const [a, still, gone, out] = await Promise.all([make('ada', 'Can fix a wheel with 36 spokes.'), make('still', 'Can cook soup for 80 people.'), make('gone', 'Can prune an apple tree of 30 years.'), make('out', 'Can sew a canvas bag for 20 kilos.')]);
  for (const b of [still, gone, out]) await connect(a, b);
  const start = await held(a); ok('three people are connected, each with their line and the day of the yes', start.length === 3 && start.every((c) => c.have.length === 1 && c.connected_since), JSON.stringify(start));
  ok('their records have no end date', rows(a, 'known:').every((k) => !P[a].MAILBOX.m.get(k).x)); const said = [...rows(a, 'conv:'), ...rows(a, 'convm:')];
  down.add(gone); await call(a, 'cards', { action: 'remove', username_or_url: 'out@mazel' }); ok('removed: gone from the list at once', (await held(a)).length === 2);
  await days(50, a, still); puts = 0; for (let n = 0; n < 8; n++) { shift += 18e5; await tick(a); } ok('lock 13: runs in which nothing is due write nothing', puts === 0, puts);
  await days(89, a, still); const before = await held(a); ok('day 89: both still have their lines', before.length === 2 && before.every((c) => c.have && c.have.length === 1), JSON.stringify(before));
  await days(200, a, still); const now = await held(a), S = now.find((c) => c.username === 'still@mazel'), G = now.find((c) => c.username === 'gone@mazel');
  ok('day 200: a card that never changed is still there with its line, because the portal checked it', S && S.have.length === 1 && S.connected_since === start.find((c) => c.username === 'still@mazel').connected_since, JSON.stringify(now));
  ok('day 200: a person whose portal is gone is still there, with the day of the yes and without lines', G && G.connected_since && !('have' in G) && !('need' in G) && !/apple|prune/i.test(JSON.stringify(G)), JSON.stringify(G));
  ok('day 200: nor does a search find a line that was not checked', !/gone/.test(await call(a, 'find', { need_text: 'Looking for somebody who prunes an apple tree.', tags: ['prune-apple-tree'] })) && /still/.test(await call(a, 'find', { need_text: 'Looking for somebody who cooks soup for 80 people.', tags: ['cook-soup'] })));
  ok('day 200: a person the owner removed is gone', !now.some((c) => c.username === 'out@mazel') && !rows(a, 'known:').some((k) => /out@mazel/.test(P[a].MAILBOX.m.get(k).v)));
  ok('day 200: every conversation from the first day is there, with every message', said.length > 3 && said.every((k) => P[a].MAILBOX.live(k)));
  // ---- what the owner reads, in the two places ----
  const day = new Real().toLocaleDateString('en-US', { timeZone: 'UTC', year: 'numeric', month: 'long', day: 'numeric' }), away = `You and gone@mazel have been connected since ${day}. gone@mazel's portal can't be reached, so their NEEDS and HAS are not shown. They show again when it can be reached.`;
  ok('their AI has the sentence for the person who can not be reached, and for nobody else', G.when_asked === away && now.filter((c) => c.when_asked).length === 1, G.when_asked);
  const talkOf = (h) => rows(a, 'conv:').map((k) => JSON.parse(P[a].MAILBOX.m.get(k).v)).find((c) => c.participants.some((p) => p.handle === h)).contextId, front = await worker.fetch(new Request((await call(a, 'inbox_link')).match(/https:\S+/)[0]), P[a]).then((r) => r.text()).catch(() => ''), F = new URLSearchParams([...front.matchAll(/name="(k|e|s)" value="([^"]*)"/g)].map((m) => [m[1], m[2]]));
  const cookie = ((await worker.fetch(new Request(`${a}/inbox/open`, { method: 'POST', body: F, headers: { 'content-type': 'application/x-www-form-urlencoded', origin: a } }), P[a])).headers.get('set-cookie') || '').split(';')[0], look = async (h) => (await (await worker.fetch(new Request(`${a}/inbox/t/${talkOf(h)}`, { headers: { cookie } }), P[a])).text()).replace(/&#0?39;/g, "'").replace(/<\/?(?:b|time)\b[^>]*>/g, '');
  const g1 = await look('gone@mazel'), s1 = await look('still@mazel'); ok('the conversation page says it under the name, once', g1.split(away).length === 2 && g1.indexOf('</h1>') < g1.indexOf(away) && g1.indexOf(away) < g1.indexOf('class="m '), g1.replace(/<style[\s\S]*?<\/style>/g, '').slice(0, 400));
  ok('and the page of the person who was reached does not', /<h1>/.test(s1) && !/can't be reached/.test(s1)); ok('an AI that reads the conversation has it too', JSON.parse(await call(a, 'thread_read', { context_id: talkOf('gone@mazel') })).when_asked === away);
  // This portal was the one that was off: nobody else is called unreachable for it.
  { const kv = P[a].MAILBOX, k = rows(a, 'known:').find((x) => /still@mazel/.test(kv.m.get(x).v)), r = kv.m.get(k), c = JSON.parse(r.v); r.v = JSON.stringify({ ...c, fetchedAt: new Real(Date.now() - 120 * DAY).toISOString() }); const l = (await held(a)).find((x) => x.username === 'still@mazel'); ok('a portal that was off itself asks first: the person is there with their line, and nothing is said', l.have && l.have.length === 1 && !l.when_asked, JSON.stringify(l)); }
  // ---- they come back ----
  down.delete(gone); await days(206, a, gone); const back = (await held(a)).find((c) => c.username === 'gone@mazel'); ok('their portal answers again: their line is shown again by itself', back && back.have && back.have.length === 1 && !back.when_asked, JSON.stringify(back)); ok('and the page says nothing any more', !/can't be reached/.test(await look('gone@mazel'))); shift = 0; }

// ---- 2. "never ask" ----
{ const o = await make('ulla', 'Can weld a cracked saw wheel.'), note = (p) => call(o, 'contacts', { action: 'note', people: [p] }), g = () => one(o, 'ghost:');
  await note({ name: 'Tomas Berg', org: 'loft.example', email: 'tomas@loft.example', have: ['map-drawing'], witnesses: ['calendar'] }); const id = g().id; ok('a contact is kept for a year', Math.round((g().ends - Date.now()) / DAY) === 365);
  await call(o, 'contacts', { action: 'heard', ghost_id: id }); ok('and for a year again after something was noted on them, not 90 days', Math.round((g().ends - Date.now()) / DAY) === 365);
  await call(o, 'contacts', { action: 'never_ask', ghost_id: id }); ok('"never ask" has no end date', g().neverAsk && !g().ends);
  for (const [what, p] of [['with the same address', { name: 'Tomas Berg', email: 'tomas@loft.example' }], ['with the same address and another company', { name: 'T. Berg', org: 'mill.example', email: 'tomas@loft.example' }], ['with no address, at the same company', { name: 'Tomas Berg', org: 'loft.example' }]]) {
    await note(p); if (p.org === 'mill.example') await note({ name: 'Tomas Berg', org: 'loft.example', email: 'tomas@loft.example' }); ok(`imported again ${what}: one person, still "never ask", no end date`, rows(o, 'ghost:').length === 1 && g().neverAsk && !g().ends, JSON.stringify(rows(o, 'ghost:').map((k) => P[o].MAILBOX.m.get(k).v)).slice(0, 300)); }
  await days(400, o); ok('day 400: still there and still "never ask"', g() && g().neverAsk && !g().ends);
  await note({ name: 'Tomas Berg', org: 'loft.example', email: 'tomas@loft.example' }); ok('day 400, imported again: still "never ask"', rows(o, 'ghost:').length === 1 && g().neverAsk && !g().ends);
  await call(o, 'contacts', { action: 'never_ask', ghost_id: id, off: true }); ok('the owner lifts it: they can be asked again, and are kept for a year', !g().neverAsk && Math.round((g().ends - Date.now()) / DAY) === 365); shift = 0; }

// ---- 3. a conversation ----
const object = () => { const m = new Map(), sql = { exec(q, ...x) { if (q.startsWith('CREATE')) return []; if (q.startsWith('SELECT v, exp')) return m.has(x[0]) ? [m.get(x[0])] : []; if (q.startsWith('INSERT')) { if (breakOn && breakOn(x[0])) throw new Error('the disk is full'); m.set(x[0], { k: x[0], v: x[1], exp: x[2] }); return []; } if (q.startsWith('DELETE')) { m.delete(x[0]); return []; } return [...m.values()].filter((r) => r.k >= x[0] && r.k < x[1]).sort((a, b) => (a.k < b.k ? -1 : 1)); } };
  let older = false; return { m, older: (on) => { older = on; }, PORTAL: { idFromName: () => 'one', get: () => ({ fetch: async (u, i) => { const r = await new Portal({ storage: { sql } }).fetch(new Request(u, i)); if (!older || JSON.parse(i.body).op !== 'list') return r; const j = await r.json(); return Response.json({ keys: j.keys.map(({ name }) => ({ name })), list_complete: true }); } }) } }; };
const stay = (k, v) => /^convm?:/.test(k) || (k.startsWith('known:') && JSON.parse(v).mutualAt) || (k.startsWith('ghost:') && JSON.parse(v).neverAsk), quietly = async (f) => { const e = console.error; console.error = () => {}; try { return await f(); } finally { console.error = e; } };
const talk = async (n) => { const [a, b] = [await make(`${n}a`, 'Can read a tide table to a beginner.'), await make(`${n}b`, 'Can mend a net of 40 metres.')]; await connect(a, b); const c = one(a, 'conv:').contextId; await call(a, 'thread_send', { context_id: c, text: 'Shall we meet on Tuesday?', confirmed: true }); await call(a, 'contacts', { action: 'note', name: 'Ida Falk', org: 'loft.example', witnesses: ['calendar'] }); await call(a, 'contacts', { action: 'never_ask', ghost_id: one(a, 'ghost:').id }); return a; };
{ const a = await talk('copy'), kv = P[a].MAILBOX, box = object(), n = rows(a, 'convm:').length, env = { ...P[a], PORTAL: box.PORTAL };
  await call(a, 'migrate_store', { confirmed: true }, env); const conv = () => [...box.m.values()].filter((r) => /^convm?:/.test(r.k)), all = () => [...box.m.values()].filter((r) => stay(r.k, r.v));
  ok('an older portal copied to the new storage: its conversation has no end date', n > 0 && conv().length === n + 1 && conv().every((r) => !r.exp), JSON.stringify(conv().map((r) => [r.k, r.exp])));
  ok('nor has the person they are connected with, nor "never ask"', all().length === n + 3 && all().every((r) => !r.exp)); ok('and what does end still ends', [...box.m.values()].some((r) => r.k.startsWith('intro:') || r.k.startsWith('thread:') || r.k.startsWith('msg:') ? r.exp : false));
  for (const r of [...kv.m.values()]) r.x = r.x || null; await call(a, 'migrate_store', { direction: 'to-kv', confirmed: true }, { ...env, STORE: 'do' }); ok('copied back the other way: the same', rows(a, 'conv').every((k) => !kv.m.get(k).x));
  // ---- a portal that was copied before today ----
  const old = () => { for (const r of all()) r.exp = Date.now() + 90 * DAY; box.m.set('config:data', { k: 'config:data', v: JSON.stringify({ v: 1, by: '0.6.25', at: new Date().toISOString() }), exp: null }); }, E = { ...env, STORE: 'do', INBOX_TOKEN: 't' };
  const same = () => JSON.stringify(all().map((r) => [r.k, r.v])); old(); const was = same(); await call(a, 'settings', {}, E); ok('copied before today: the first thing that reads takes every such end date away, and changes no word', all().every((r) => !r.exp) && same() === was); ok('and puts nothing aside for it', ![...box.m.keys()].some((k) => /^aside:conv/.test(k)));
  old(); box.older(true); await call(a, 'settings', {}, E); box.older(false); ok('the same while Cloudflare still runs the storage part of the version before', all().every((r) => !r.exp)); }
{ const a = await talk('undo'), kv = P[a].MAILBOX, live = () => rows(a, 'conv').map((k) => kv.m.get(k)); kv.m.set('config:data', { v: JSON.stringify({ v: 1, by: '0.6.25', at: new Date().toISOString() }), x: null });
  // A step wrote to the conversation, and the one after it failed. This is the undo itself, with a real step that changes one.
  const conv = rows(a, 'conv:')[0], thread = { ...JSON.parse(kv.m.get(conv).v) }; kv.m.set('known:x', { v: JSON.stringify({ mutualAt: '2026-10-01', handle: 'x@mazel' }), x: Date.now() + 9 * DAY });
  for (const k of rows(a, 'conv')) kv.m.get(k).x = Date.now() + 30 * DAY; let n = 0; breakOn = (k) => k === 'config:data' && !n++;
  await quietly(() => call(a, 'settings')); breakOn = null; ok('a run that failed at the end: the conversation has no end date all the same', live().length > 1 && live().every((r) => !r.x) && JSON.parse(kv.m.get(conv).v).contextId === thread.contextId, JSON.stringify(live().map((r) => r.x)));
  await call(a, 'settings'); ok('and the next request takes the step to its end', JSON.parse(kv.m.get('config:data').v).v === 2);
  // The older storage has 1,000 writes a day: 500 are done today, and the rest tomorrow.
  for (let i = 0; i < 700; i++) kv.m.set(`convm:big:${String(i).padStart(8, '0')}`, { v: '{}', x: Date.now() + 90 * DAY }); kv.m.set('config:data', { v: JSON.stringify({ v: 1, by: '0.6.25', at: new Date().toISOString() }), x: null }); await call(a, 'settings'); const left = () => rows(a, 'convm:big').filter((k) => kv.m.get(k).x).length;
  ok('the older storage: 500 in one day', left() === 200, left()); shift = 25 * 36e5; await call(a, 'settings'); ok('and the rest the day after', left() === 0, left()); shift = 0; }
// No step changes a conversation, so for this one the portal gets a step that does, and that fails right after.
{ const a = await talk('back'), kv = P[a].MAILBOX, src = fs.readFileSync(new URL('../src/index.js', import.meta.url), 'utf8'), dir = fs.mkdtempSync(join(tmpdir(), 'mazel-stays-')), bad = src.replace('const DATA_STEPS = [', `const DATA_STEPS = [
  async (env) => { for (const p of ["conv:", "convm:", "known:", "ghost:"]) for (const [k, v] of await entriesOf(env.MAILBOX, p)) await env.MAILBOX.put(k, JSON.stringify({ ...JSON.parse(v), changed: 1 }), { expirationTtl: 60 }); if (globalThis.STEP_FAILS) throw new Error("a step that fails"); },`);
  ok('(set up: a portal with one more step)', bad !== src); fs.writeFileSync(join(dir, 'index.mjs'), bad); const other = (await import(pathToFileURL(join(dir, 'index.mjs')).href)).default; kv.m.delete('config:data');
  const keys = ['conv:', 'convm:', 'known:', 'ghost:'].flatMap((p) => rows(a, p)), was = JSON.stringify(keys.map((k) => kv.m.get(k).v)); globalThis.STEP_FAILS = true;
  await quietly(() => other.fetch(new Request(`${a}/card`), P[a])); ok('a step changed the conversation and was undone: every word is back', JSON.stringify(keys.map((k) => kv.m.get(k).v)) === was); ok('and the undo gave no end date to the conversation, the person or "never ask"', keys.length > 4 && keys.every((k) => !kv.m.get(k).x), JSON.stringify(keys.map((k) => [k, kv.m.get(k).x])));
  fs.rmSync(dir, { recursive: true, force: true }); }
console.log(`\nstays: ${pass} passed, ${fail} failed`); process.exit(fail ? 1 : 0);
