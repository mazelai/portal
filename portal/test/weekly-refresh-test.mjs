// The weekly card refresh (2026-12-26): when the phone rings, when it does not, the note in the inbox, the line an AI gets, and
// the page the ring opens. The clock is moved. Every person in here is invented.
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
const Z = 'America/Los_Angeles', START = Real.parse('2027-06-07T16:30:00Z');     // a Monday, half past nine in the morning there
shift = START - Real.now(); const to = (day, hour, min = 0) => { shift = START + day * DAY + (hour - 9.5) * 3600e3 + min * 60e3 - Real.now(); };
const write = async (o, handle, items, more = {}) => J(await raw(o, 'write_card', { handle, persona: 'An invented person.', reached: { transcripts: true, documents: true, ai_work: true }, items, ...more }));
const timer = async (o) => { let p; await worker.scheduled({}, portals[o], { waitUntil: (x) => { p = x; } }); await p; }, rings = []; const web = globalThis.fetch; globalThis.fetch = async (u, i) => { const at = String(u && u.url || u); if (at.startsWith('https://push.example/')) { rings.push({ at: Date.now(), who: at }); return new Response(null, { status: 201 }); } return web(u, i); };
const LINES = [said('NEED', 'Looking for a cooper who mends oak barrels of 200 litres.', 'barrel-mending'), said('NEED', 'Looking for a barn of 90 square metres near a river.', 'barn'), ...REST];
const kv = (o) => portals[o].MAILBOX.m, open = async (o, c, path = '/inbox') => (await get(o, path, c)).text(), ding = async (o, c) => (await get(o, '/inbox/ding', c)).json();
const person = async (name, { ring = true, ...env } = {}) => { const o = fresh(name, env); await write(o, `${name}@mazel`, LINES, { read_everything: true }); await raw(o, 'card_items', { action: 'keep_open', numbers: JSON.parse(await raw(o, 'my_card')).numbered.filter((i) => i.side === 'NEED').map((i) => i.no), confirmed: true }); const c = await signIn(o); kv(o).delete('config:uses'); if (ring) { kv(o).set('config:zone', Z); kv(o).set('push:1', JSON.stringify({ id: '1', endpoint: `https://push.example/${name}`, keys: PUSH_KEYS })); } return { o, c, n: () => rings.filter((r) => r.who.endsWith(`/${name}`)).length }; };
const pk = await crypto.subtle.generateKey({ name: 'ECDH', namedCurve: 'P-256' }, true, ['deriveBits']), PUSH_KEYS = { p256dh: Buffer.from(await crypto.subtle.exportKey('raw', pk.publicKey)).toString('base64url'), auth: Buffer.from(crypto.getRandomValues(new Uint8Array(16))).toString('base64url') };
const refresh = async (o) => { const l = JSON.parse(await raw(o, 'my_card')).numbered.filter((i) => i.side === 'NEED').map((i) => i.no); return write(o, undefined, [], { handle: undefined, card_refresh: true, no_sign: l }); };
const RING = 'Time to refresh your Mazel card.', NOTE = /<b>Time to refresh your Mazel card\.<\/b> <a href="\/inbox\/refresh">Press here\.<\/a>/;

// ---- one ring a week, at nine ----
{ to(0, 9.5); const { o, c, n } = await person('ida');
  for (const [d, h] of [[1, 9], [3, 9], [6, 9], [6, 12]]) { to(d, h); await timer(o); } ok('six days: nothing rings, and the inbox says nothing', n() === 0 && !NOTE.test(await open(o, c)));
  kv(o).delete('config:uses'); to(7, 7); await timer(o); to(7, 8.6); await timer(o); ok('seven days: not before nine', n() === 0); to(7, 9, 5); await timer(o); ok('seven days: one ring at nine where the person is', n() === 1);
  const d = await ding(o, c); ok('the ring, word for word', d.title === RING && d.body === 'Press here.' && d.url === '/inbox/refresh?ring=phone' && d.tag === 'mazel-refresh', JSON.stringify(d));
  const w = portals[o].MAILBOX; for (const h of [9.6, 10.2, 15, 20]) { to(7, h); await timer(o); } to(8, 9.2); await timer(o); to(9, 9.2); await timer(o); ok('and no other that day or the days after', n() === 1);
  to(14, 9.2); await timer(o); to(15, 9.2); await timer(o); to(21, 9.2); await timer(o); ok('a week later with no action, and two weeks later, none is sent', n() === 1);
  to(22, 13); await raw(o, 'my_card'); to(22, 13.5); await timer(o); ok('after the person uses Mazel, the next one is due again', n() === 2); to(23, 9.2); await timer(o); to(25, 9.2); await timer(o); ok('once', n() === 2);
  to(25, 12); await refresh(o); await open(o, c); to(26, 9.2); await timer(o); to(31, 9.2); await timer(o); ok('refreshed this week: nothing is sent', n() === 2 && !NOTE.test(await open(o, c))); to(33, 9.2); await timer(o); ok('and seven days after it, one again', n() === 3); }

// ---- seen and used, and still not refreshed ----
{ to(0, 9.5); const { o, c, n } = await person('ben'); to(7, 9.1); await timer(o); to(7, 9.3); await get(o, '/inbox/refresh?ring=phone', c); for (const d of [8, 10, 13]) { to(d, 9.2); await timer(o); } ok('a ring that was pressed and not followed: nothing more that week', n() === 1); to(14, 9.2); await timer(o); ok('and one the week after', n() === 2); }

// ---- the backup: the inbox and the next answer ----
{ to(0, 9.5); const { o, c, n } = await person('cleo', { ring: false }); to(7, 9.2); await timer(o); ok('with the ring off nothing rings', n() === 0); const p = await open(o, c); ok('the note is at the top of the inbox', NOTE.test(p) && p.search(NOTE) < p.indexOf('Your card'));
  const r = await (await worker.fetch(new Request(o + '/mcp', { method: 'POST', headers: { 'content-type': 'application/json', authorization: 'Bearer t' }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'contacts', arguments: { action: 'list' } } }) }), portals[o])).json(), l = r.result.content.map((x) => x.text);
  ok('and one line comes with the next answer to their AI', l.filter((x) => /^CARD REFRESH IS DUE/.test(x) && /every 7 days/.test(x)).length === 1, JSON.stringify(l).slice(0, 300)); await refresh(o); ok('both stop when it is done', !NOTE.test(await open(o, c)) && !/CARD REFRESH IS DUE/.test(JSON.stringify(await raw(o, 'my_card'))));
  to(40, 9.2); await timer(o); ok('no notice after 21 days any more', !all(o, 'msg:').some((m) => /last refreshed on/.test(m.text))); }

// ---- the page ----
{ to(0, 9.5); const { o, c } = await person('dov'); const hello = (name) => worker.fetch(new Request(o + '/mcp', { method: 'POST', headers: { 'content-type': 'application/json', authorization: 'Bearer t' }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name, version: '1' } } }) }), portals[o]);
  const p = await open(o, c, '/inbox/refresh'), text = p.replace(/<script>[\s\S]*<\/script>/, '').replace(/<[^>]+>/g, '\n').replace(/\n+/g, '\n'); ok('the page, word for word and in order', /Refresh your card\nPress the button\. Your AI opens\.\nPress send\. If the box is empty, paste first\.\nYou keep: a card with what is new this week\. You can remove any line\.\n🌀 Refresh my card\nAnother AI\n/.test(text), text.slice(-400));
  ok('the button copies the words the portal knows', p.includes('data-say="refresh my Mazel card"') && !/Your AI does the rest|Open Claude/.test(p)); ok('an AI it does not know yet: the button shows the list', /id="go"[^>]*href="#ais"/.test(p));
  await hello('Anthropic/ClaudeAI'); ok('Claude: a new chat with the words in it', (await open(o, c, '/inbox/refresh')).includes('id="go" data-say="refresh my Mazel card" href="https://claude.ai/new?q=refresh%20my%20Mazel%20card" target="_blank"')); await hello('openai-mcp'); ok('ChatGPT: the same button', /id="go"[^>]*href="https:\/\/chatgpt\.com\/\?q=refresh%20my%20Mazel%20card"[^>]*>🌀 Refresh my card</.test(await open(o, c, '/inbox/refresh'))); await hello('some-tool'); ok('a name it does not know changes nothing', kv(o).get('config:ai') === 'chatgpt');
  ok('nobody but the owner opens it', (await get(o, '/inbox/refresh')).status === 401); }

// ---- the hour and the day they use Mazel ----
{ to(0, 9.5); const { o, n } = await person('eli'); for (let k = 0; k < 4; k++) { for (const [d, h] of [[2, 11], [2, 20], [4, 20]]) { to(k * 7 + d, h); await raw(o, 'my_card'); } to(k * 7 + 4, 20.5); await raw(o, 'my_card'); } to(23, 20.2); await refresh(o); const was = n();
  for (const [d, h] of [[30, 9.2], [30, 13], [30, 18.9]]) { to(d, h); await timer(o); } ok('with enough to go by, not at nine any more', n() === was); to(30, 20.1); await timer(o); ok('but on the day and at the hour they mostly use it', n() === was + 1, `${n() - was}`);
  const u = JSON.parse(kv(o).get('config:uses')); ok('what is kept is hours and nothing else', Object.keys(u).sort().join() === 'hours,last' && u.hours.every(Number.isInteger) && u.hours.length <= 60); }
{ to(0, 9.5); const { o, n } = await person('fay'); for (let k = 0; k < 4; k++) { to(k * 7 + 1, 15); await raw(o, 'my_card'); to(k * 7 + 1, 16.2); await raw(o, 'my_card'); to(k * 7 + 1, 15.2); await raw(o, 'my_card'); } to(25, 12); await refresh(o); const was = n(); to(32, 15.3); await timer(o); ok('refreshed on another day: it waits for their day', n() === was); to(36, 15.3); await timer(o); ok('and rings on it', n() === was + 1); }

// ---- an always-on agent ----
{ to(0, 9.5); const { o, n } = await person('gus'); for (let h = 0; h < 24; h += 0.5) { to(1, h - 8 + 0.1); await raw(o, 'check_mailbox'); } ok('an agent that looks every half hour is known for what it is', !!JSON.parse(kv(o).get('config:always-on')).since); const before = kv(o).get('config:uses'); to(3, 12); await raw(o, 'check_mailbox'); await raw(o, 'my_card'); ok('its routine checks do not count as the person', kv(o).get('config:uses') === before);
  kv(o).delete('config:uses'); to(7, 9.2); await timer(o); ok('it gets one day: no ring on the seventh day', n() === 0); to(8, 9.2); await timer(o); ok('and the phone rings on the eighth', n() === 1); to(9, 12); await raw(o, 'check_mailbox'); to(16, 9.2); await timer(o); ok('its checks after a ring do not bring another', n() === 1);
  await refresh(o); to(24, 9.2); await timer(o); ok('a refresh it did does', n() === 2); }

// ---- rings that ask for something ----
{ to(0, 9.5); const { o, c, n } = await person('hal', { GUESTS: '1' }); to(7, 9.05); kv(o).set('bell:last', JSON.stringify({ ring: 'reply', receivedAt: new Date().toISOString() })); await timer(o); ok('a ring that asks for something is not written over', n() === 0 && (await ding(o, c)).title === 'You have a new message.'); to(7, 9.55); await timer(o); ok('this one waits for the next run', n() === 1);
  to(8, 9.2); await timer(o); const f = globalThis.fetch; ok('quiet after it', n() === 1); kv(o).set('bell:owed', '1'); await timer(o); ok('and other rings still come', n() === 2 && f === globalThis.fetch); }

// ---- lock 13 and the public copy ----
{ to(0, 9.5); const { o } = await person('ivy'); to(3, 9.6); await timer(o); await timer(o); const w = portals[o].MAILBOX.writes ?? null; let puts = 0; const m = portals[o].MAILBOX, put = m.put; m.put = async (...a) => { puts++; return put(...a); }; to(3, 12); await timer(o); ok('LOCK 13: a run with nothing due writes nothing', puts === 0, `${puts}`); to(8, 9.2); await timer(o); puts = 0; to(8, 12); await timer(o); ok('LOCK 13: nor does one after the ring', puts === 0, `${puts}`);
  const p = await open(o, await signIn(o)); ok('the ring is offered with nothing turned on for it', /data-ring="1"/.test(p) && /id="ring"/.test(p)); ok('and each line can be flipped from the inbox page', /\/inbox\/line\?no=/.test(p)); const s = JSON.parse(await raw(o, 'settings', { quiet_hours: 'on' })); ok('their AI can set quiet hours and turn the ring off', s.quiet_hours === '9 PM to 8 AM' && JSON.parse(await raw(o, 'settings', { phone_ring: 'off' })).phone_ring === 'off' && !('email_ring' in s), JSON.stringify(s)); }
console.log(`weekly-refresh: ${pass} passed, ${fail} failed`); process.exit(fail ? 1 : 0);
