// NEEDS that stay open until the person removes them, beside the ones that come off after 30 days (2026-12-26). The clock is moved
// by 31 days. Every person in here is invented.
import worker from '../src/index.js';
import directory from './_directory.mjs';
import { press } from './press.mjs';
const mkKV = () => { const m = new Map(); return { m, get: async (k) => m.get(k) ?? null, put: async (k, v) => { m.set(k, v); }, delete: async (k) => { m.delete(k); }, list: async ({ prefix }) => ({ keys: [...m.keys()].filter((k) => k.startsWith(prefix)).sort().map((name) => ({ name })), list_complete: true }) }; };
const R = 'https://directory.name.example', portals = {}, renv = { DIRECTORY: mkKV() };
globalThis.fetch = async (u, i = {}) => { const url = String(u instanceof Request ? u.url : u), o = new URL(url).origin; if (o === R) return directory.fetch(new Request(url, i), renv); if (portals[o]) return worker.fetch(new Request(url, i), portals[o]); return new Response('no', { status: 404 }); };
const fresh = (name, over = {}) => { const o = `https://mazel.${name}.example`; portals[o] = { MAILBOX: mkKV(), DIRECTORY_URL: R, PORTAL_ORIGIN: o, INBOX_TOKEN: 't', ...over }; return o; };
const raw = async (o, name, args = {}) => { const r = await (await worker.fetch(new Request(o + '/mcp', { method: 'POST', headers: { 'content-type': 'application/json', authorization: 'Bearer t' }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: args } }) }), portals[o])).json(); return r.result ? r.result.content[0].text : JSON.stringify(r); };
const J = (t) => { try { return JSON.parse(t); } catch { return { text: t }; } };
const said = (side, text, tag) => ({ side, text, tag, from: 'said' });
const get = (o, path, cookie) => worker.fetch(new Request(o + path, { headers: { accept: 'text/html', ...(cookie ? { cookie } : {}) } }), portals[o]);
const words = (h) => h.replace(/<style[\s\S]*?<\/style>|<script[\s\S]*?<\/script>|<[^>]+>/g, ' ').replace(/&#39;/g, "'").replace(/\s+/g, ' ');
const signIn = async (o) => (await press(worker, portals[o], (await raw(o, 'inbox_link')).match(/https:\/\/\S+\/inbox\/open\?\S+/)[0])).headers.get('set-cookie').split(';')[0];
const all = (o, p) => [...portals[o].MAILBOX.m].filter(([k]) => k.startsWith(p)).map(([, v]) => JSON.parse(v));
let pass = 0, fail = 0; const ok = (l, c, x = '') => { console.log((c ? 'PASS ' : 'FAIL ') + l + (x !== '' ? '  -> ' + String(x).replace(/\s+/g, ' ').slice(0, 380) : '')); c ? pass++ : fail++; };
let shift = 0; const Real = Date; globalThis.Date = class extends Real { constructor(...a) { if (a.length) super(...a); else super(Real.now() + shift); } static now() { return Real.now() + shift; } }; const DAY = 24 * 3600e3;
const REST = [said('HAS', 'Can fix a bicycle wheel with 36 spokes.', 'wheel-truing'), said('HAS', 'Can cook soup for 80 people.', 'soup'), said('HAS', 'Can read a tide table to a beginner.', 'tides'), said('HAS', 'Can sew a canvas bag that carries 20 kilos.', 'sewing'), said('HAS', 'Can bind a book of 300 pages by hand.', 'binding')];
const STAY = 'Always looking for old church bells that weigh over 300 kilos.', ONCE = 'Looking for a cooper who mends oak barrels of 200 litres.';
const write = async (o, handle, items, more = {}) => J(await raw(o, 'write_card', { handle, persona: 'An invented person.', reached: { transcripts: true, documents: true, ai_work: true }, items, ...more }));
const timer = async (o) => { let p; await worker.scheduled({}, portals[o], { waitUntil: (x) => { p = x; } }); await p; }, mem = (o) => portals[o].MAILBOX.m.get('memory:card.md');
const rows = async (o) => JSON.parse(await raw(o, 'my_card')).numbered, row = async (o, re) => (await rows(o)).find((i) => re.test(i.text)), act = async (o, a) => raw(o, 'card_items', a), open = async (o, c) => (await get(o, '/card', c)).text();
const mark = async (o, cookie) => String((await get(o, '/inbox', cookie)).headers.getSetCookie().find((x) => x.startsWith('mz_card=')) || '').split(';')[0], WORDS = 'Stays open until you remove it.';

const A = fresh('ida'); await write(A, 'ida@mazel', [said('NEED', STAY, 'church-bells'), said('NEED', ONCE, 'barrel-mending'), ...REST], { read_everything: true });
const n = (await row(A, /church bells/)).no, m = (await row(A, /cooper/)).no, h = (await row(A, /bicycle/)).no;
{ const a = await act(A, { action: 'keep_open', numbers: [n] }); ok('nothing changes before they have said it', /^Not yet\. This would stay open until they remove it/.test(a) && !/church-bells.*stays: yes/.test(mem(A)), a);
  ok('a HAS has nothing to keep open', /is a HAS/.test(await act(A, { action: 'keep_open', numbers: [h], confirmed: true })));
  const b = await act(A, { action: 'keep_open', numbers: [n], confirmed: true }); ok('"keep NEED 4 open" makes it stay', /stays open until they remove it/.test(b) && /church-bells.*\(stays: yes\)/.test(mem(A)) && !/church-bells.*\(until:/.test(mem(A)), b);
  const r = await row(A, /church bells/), o = await row(A, /cooper/); ok('their AI sees which kind each one is', r.stays && !r.until && o.until && !o.stays, JSON.stringify([r, o])); }
{ const c = await signIn(A), own = await open(A, await mark(A, c)), visitor = await open(A), li = own.split('<li>').find((x) => x.includes('church bells')); ok('the owner sees the sentence under it', li.includes(WORDS) && own.split(WORDS).length === 2);
  ok('a visitor sees the NEED as any other', visitor.includes('church bells') && !visitor.includes(WORDS)); const pub = await (await worker.fetch(new Request(A + '/items.json'), portals[A])).text(), card = await (await worker.fetch(new Request(A + '/.well-known/agent-card.json'), portals[A])).text(); ok('and nothing another portal reads says so', !/stays/i.test(pub + card)); }
await raw(A, 'find', { need_text: STAY, tags: ['church-bells'], confirmed: true }); await raw(A, 'find', { need_text: ONCE, tags: ['barrel-mending'], confirmed: true });

// ---- 31 days on, with no refresh ----
shift = 31 * DAY; await timer(A);
{ const p = await open(A), l = await rows(A); ok('31 days: the standing NEED is still on the card', p.includes('church bells') && l.some((i) => /church bells/.test(i.text) && !i.held)); ok('31 days: the one-time NEED is gone', !p.includes('cooper') && l.some((i) => /cooper/.test(i.text) && i.held === 'private'));
  const told = all(A, 'msg:').filter((x) => x.notice === 'card' && /removed from your Mazel card/.test(x.text)); ok('31 days: they hear about the one that went, and nothing about the other', told.length === 1 && /cooper/.test(told[0].text) && !/church bells/.test(told[0].text)); }
{ const t = all(A, 'thread:'); ok('31 days: the portal still looks for the standing one and not for the other', t.find((x) => /church bells/.test(x.need_text)).status === 'open' && t.find((x) => /cooper/.test(x.need_text)).status === 'expired', JSON.stringify(t.map((x) => [x.need_text.slice(0, 30), x.status])));
  const B = fresh('ben'); await write(B, 'ben@mazel', [said('HAS', 'Can sell old church bells that weigh 400 kilos, from 3 closed churches.', 'church-bells'), said('HAS', 'Can mend oak barrels of 200 litres, as a cooper of 20 years.', 'barrel-mending'), ...REST.slice(0, 3), said('NEED', 'Looking for a truck with a crane.', 'crane'), said('NEED', 'Looking for a rope of 90 metres.', 'rope')]);
  for (let i = 0; i < 3; i++) { shift += 3600e3; await timer(B); await timer(A); } const after = all(A, 'thread:'), found = (re) => (after.find((x) => re.test(x.need_text)).candidates || []).map((x) => x.handle);
  ok('31 days: somebody new who fits the standing NEED is found', found(/church bells/).includes('ben@mazel'), JSON.stringify(found(/church bells/))); ok('31 days: and the one that is gone is not matched', !found(/cooper/).length); }

// ---- what a record says never ends it ----
{ const a = await act(A, { action: 'hide', numbers: [n], met: true }); ok('an AI that reads it is settled does not take it off', /^Nothing was changed\. NEED \d+ stays open until they remove it/.test(a) && (await open(A)).includes('church bells'), a);
  const r = await write(A, undefined, [], { handle: undefined, card_refresh: true, settled: [{ no: n, sign: 'bought a bell, Dec 17' }] }); ok('nor does a card refresh', (await open(A)).includes('church bells') && /stays open until they remove it/.test(JSON.stringify(r.not_written)), JSON.stringify(r).slice(0, 300));
  const s = await act(A, { action: 'refresh' }); ok('the refresh says which one stays', /church bells.*stays open until they remove it/.test(s)); const d = await write(A, undefined, [], { handle: undefined, card_refresh: true }); ok('and is finished without a word about it', !/Nothing was said about NEED/.test(JSON.stringify(d)), JSON.stringify(d).slice(0, 260));
  await write(A, undefined, [{ ...said('NEED', STAY, 'church-bells'), no: n }], { handle: undefined }); ok('written again, it still stays', /church-bells.*\(stays: yes\)/.test(mem(A)) && !/church-bells.*\(until:/.test(mem(A)));
  await act(A, { action: 'for', numbers: [n], who: 'connected', confirmed: true }); await act(A, { action: 'show', numbers: [n], confirmed: true }); ok('and changing who sees it leaves it standing', /church-bells.*\(stays: yes\)/.test(mem(A))); }

// ---- ended the same way, or removed ----
{ const q = await act(A, { action: 'keep_open', numbers: [n], end: true }); ok('ending it waits for their word too', /^Not yet\. This would come off 30 days from today/.test(q), q); const a = await act(A, { action: 'keep_open', numbers: [n], end: true, confirmed: true }); ok('"stop keeping NEED 4 open" gives it 30 days', /It stays until /.test(a) && /church-bells.*\(until:/.test(mem(A)) && !/church-bells.*stays: yes/.test(mem(A)), a);
  await act(A, { action: 'keep_open', numbers: [m], confirmed: true }); ok('one that came off can be put back and kept open', (await open(A)).includes('cooper') && /barrels of 200.*\(stays: yes\)/.test(mem(A))); shift += 31 * DAY; await timer(A); ok('and 31 days later each does what it should', (await open(A)).includes('cooper') && !(await open(A)).includes('church bells'));
  await act(A, { action: 'remove', numbers: [m] }); ok('removing it takes it off at once', !(await open(A)).includes('cooper') && !/barrels of 200/.test(mem(A))); }
console.log(`standing-need: ${pass} passed, ${fail} failed`); process.exit(fail ? 1 : 0);
