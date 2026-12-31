// A yes from both (2026-12-26): the page it opens, the lines that are new on the owner's own card page, the two symbols an
// answer to an AI starts with, and the directory being told at once. Every person in here is invented.
import worker from '../src/index.js';
import './_plain.mjs';
import directory from './_directory.mjs';
import { press } from './press.mjs';
const mkKV = () => { const m = new Map(); return { m, get: async (k) => m.get(k) ?? null, put: async (k, v) => { m.set(k, v); }, delete: async (k) => { m.delete(k); }, list: async ({ prefix }) => ({ keys: [...m.keys()].filter((k) => k.startsWith(prefix)).sort().map((name) => ({ name })), list_complete: true }) }; };
const R = 'https://directory.both.example', portals = {}; let renv = { DIRECTORY: mkKV() }, wire = [], down = false;
globalThis.fetch = async (u, i = {}) => { const url = String(u instanceof Request ? u.url : u), o = new URL(url).origin; wire.push(`${i.method || 'GET'} ${url}`); if (o === R) return down ? new Response('no', { status: 503 }) : directory.fetch(new Request(url, { ...i, signal: undefined }), renv); if (portals[o]) return worker.fetch(new Request(url, { ...i, signal: undefined }), portals[o]); return new Response('no', { status: 503 }); };
let shift = 0; const Real = Date; globalThis.Date = class extends Real { constructor(...a) { if (a.length) super(...a); else super(Real.now() + shift); } static now() { return Real.now() + shift; } };
const DAY = 24 * 3600e3, today = () => new Date().toISOString().slice(0, 10);
const fresh = (name, over = {}) => { const o = `https://mazel.${name}.example`; portals[o] = { MAILBOX: mkKV(), DIRECTORY_URL: R, PORTAL_ORIGIN: o, INBOX_TOKEN: 't', ...over }; return o; };
const raw = async (o, name, args = {}) => { const r = await (await worker.fetch(new Request(o + '/mcp', { method: 'POST', headers: { 'content-type': 'application/json', authorization: 'Bearer t' }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: args } }) }), portals[o])).json(); return r.result.content[0].text; };
const J = (t) => { try { return JSON.parse(t); } catch { return { text: t }; } };
const write = async (o, args) => J(await raw(o, 'write_card', { reached: { transcripts: true, documents: true, ai_work: true }, ...args }));
const said = (side, text, tag) => ({ side, text, tag, from: 'said' });
const all = (o, p) => [...portals[o].MAILBOX.m].filter(([k]) => k.startsWith(p)).map(([, v]) => JSON.parse(v));
const get = (o, path, cookie, accept = 'text/html') => worker.fetch(new Request(o + path, { headers: { accept, ...(cookie ? { cookie } : {}) } }), portals[o]);
const pageOf = async (...a) => (await get(...a)).text();
const form = (o, path, cookie, body) => worker.fetch(new Request(o + path, { method: 'POST', headers: { cookie, 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams(body).toString() }), portals[o]);
const signIn = async (o) => (await press(worker, portals[o], (await raw(o, 'inbox_link')).match(/https:\/\/\S+\/inbox\/open\?\S+/)[0])).headers.get('set-cookie').split(';')[0];
const mark = async (o, cookie) => { const c = (await get(o, '/inbox', cookie)).headers.getSetCookie().find((x) => x.startsWith('mz_card=')); return { whole: c || '', pair: String(c || '').split(';')[0] }; };
const words = (h) => h.replace(/<\/?time\b[^>]*>/g, '').replace(/<style[\s\S]*?<\/style>|<script[\s\S]*?<\/script>|<[^>]+>/g, ' ').replace(/&#39;/g, "'").replace(/\s+/g, ' ');
const plain = (h) => h.replace(/nonce[-="A-Za-z0-9_ ']{4,40}/g, '');
let pass = 0, fail = 0; const ok = (l, c, x = '') => { console.log((c ? 'PASS ' : 'FAIL ') + l + (x !== '' ? '  -> ' + String(x).replace(/\s+/g, ' ').slice(0, 380) : '')); c ? pass++ : fail++; };
// A card of the least size, so that what comes after it is no longer setup.
const REST = [said('HAS', 'Can fix a bicycle wheel with 36 spokes.', 'wheel-truing'), said('HAS', 'Can cook soup for 80 people.', 'soup'), said('HAS', 'Can read a tide table to a beginner.', 'tides'), said('HAS', 'Can sew a canvas bag that carries 20 kilos.', 'canvas-bags'), said('HAS', 'Can prune an apple tree of 30 years.', 'pruning'), said('NEED', 'Looking for a second-hand kayak for one person.', 'kayak'), said('NEED', 'Looking for a choir that sings on Thursdays.', 'choir')];
const person = async (name, items, over) => { const o = fresh(name, over), r = await write(o, { handle: `${name}@mazel`, persona: 'An invented person.', items: [...items, ...REST] }); return { o, r }; };

// ---- F. the directory knows a portal the moment its first card is written ----
const BREAD = 'Can bake 200 loaves of rye a night in a wood oven, and has done it for 6 years.', FLOUR = 'Looking for a mill that sells stone-ground rye flour by the pallet.';
wire = []; const A = (await person('orla', [said('HAS', BREAD, 'rye-baking'), said('NEED', FLOUR, 'rye-flour')])).o;
const record = await directory.fetch(new Request(R + '/.well-known/mazel/orla.json'), renv);
ok('F: the name is in the directory right after the first card, with no timer run', record.status === 200 && (await record.json()).cardUrl === A + '/.well-known/agent-card.json');
ok('F: it is told once in that request, however often the card was saved', wire.filter((l) => l === `POST ${R}/publish`).length === 1, wire.join(' | '));
const find = async (q) => (await (await directory.fetch(new Request(`${R}/search?q=${encodeURIComponent(q)}`), renv)).json()).results || [];
ok('F: and what is on the card can be found', (await find('rye flour pallet')).length > 0);
await write(A, { items: [said('HAS', 'Can repair a cracked oven floor with fire clay in one day.', 'oven-repair')] });
ok('F: a line added later is there at once too', (await find('cracked oven fire clay')).length > 0);
const no = async (o, re) => (JSON.parse(await raw(o, 'my_card')).numbered.find((i) => re.test(i.text)) || {}).no;
await raw(A, 'card_items', { action: 'remove', numbers: [await no(A, /cracked oven/)] });
ok('F: and a line removed is gone at once', (await find('cracked oven fire clay')).length === 0);
{ down = true; const { o, r } = await person('birk', [said('HAS', BREAD, 'rye-baking'), said('NEED', FLOUR, 'rye-flour')]);
  ok('F: with the directory out of reach the card is written all the same', (r.on_the_card || []).length === 9 && !!portals[o].MAILBOX.m.get('config:claimed'));
  down = false; let p; await worker.scheduled({}, portals[o], { waitUntil: (x) => { p = x; } }); await p;
  ok('F: and the timer tells it', (await directory.fetch(new Request(R + '/.well-known/mazel/birk.json'), renv)).status === 200); }
{ const o = fresh('nobody'); wire = []; await raw(o, 'my_card'); await get(o, '/card'); ok('F: a portal with no card yet tells it nothing', !wire.some((l) => l.startsWith('POST')), wire.join(' ')); }
{ const M = (await person('ulrik', [said('HAS', 'Can sharpen 40 band saw blades in a morning.', 'saw-sharpening')])).o, waits = []; let told = 0;
  const f0 = globalThis.fetch; globalThis.fetch = async (u, i) => { if (String(u).startsWith(R) && (i || {}).method === 'POST') told++; return f0(u, i); };
  await worker.fetch(new Request(M + '/mcp', { method: 'POST', headers: { 'content-type': 'application/json', authorization: 'Bearer t' }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'write_card', arguments: { items: [said('HAS', 'Can weld a cracked band saw wheel.', 'saw-welding')] } } }) }), portals[M], { waitUntil: (p) => waits.push(p) });
  ok('F: after the first time the person does not wait for the directory', waits.length === 1); await Promise.all(waits); globalThis.fetch = f0; ok('F: and it is still told', told > 0, told); }
{ const D = fresh('dora', { DIRECTORY_URL: 'none' }); wire = []; await write(D, { handle: 'dora@mazel', persona: 'x', items: [said('HAS', BREAD, 'rye-baking')] }); ok('F: a portal that uses no directory calls nobody', wire.length === 0, wire.join(' ')); }

// ---- E. one sentence, wherever an AI reads how to write a card ----
const ONLY = 'Write only what the person said or what their own records show. Add nothing of your own.';
const tools = (await (await worker.fetch(new Request(A + '/mcp', { method: 'POST', headers: { 'content-type': 'application/json', authorization: 'Bearer t' }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/list' }) }), portals[A])).json()).result.tools;
for (const t of ['write_card', 'update_card', 'find']) ok(`E: ${t} says it`, tools.find((x) => x.name === t).description.includes(ONLY));
const first = await raw(fresh('empty'), 'my_card'); ok('E: the steps on a new portal say it, where a card is written and where it is written again', first.split(ONLY).length === 3, first.split(ONLY).length - 1);
for (const action of ['refresh', 'brain_dump', 'full_read']) ok(`E: the steps for ${action} say it`, (await raw(A, 'card_items', { action })).includes(ONLY));

// ---- A. the two symbols ----
const T = (w) => String(w.tell_them || JSON.stringify(w)); const n1 = await no(A, /200 loaves/), n2 = await no(A, /stone-ground/);
{ const w = T(await write(A, { items: [said('HAS', 'Can teach a class of 8 to shape a rye loaf by hand.', 'baking-class')] })); ok('A: added', w.startsWith('🌀 New on your Mazel card:'), w); }
{ const w = T((await person('signe', [said('HAS', BREAD, 'rye-baking')])).r); ok('A: a new portal\'s first card', w.startsWith('🌀 Your Mazel card is up: '), w); }
ok('A: changed by the one exact change', /^🌀 Written: /.test(await raw(A, 'update_card', { persona: 'An invented baker.', confirmed: true })));
ok('A: hidden', (await raw(A, 'card_items', { action: 'hide', numbers: [n1] })).startsWith('🌀 '));
ok('A: a question before anything is done has none', !/🌀|🪽/.test(await raw(A, 'card_items', { action: 'show', numbers: [n1] })));
ok('A: shown again', JSON.parse(await raw(A, 'card_items', { action: 'show', numbers: [n1], confirmed: true })).tell_them === `🌀 It is on your card.\nTo hide it again, say "hide ${n1}".`);
ok('A: who may see it', (await raw(A, 'card_items', { action: 'for', who: 'connected', numbers: [n1], confirmed: true })).startsWith('🌀 '));
await raw(A, 'card_items', { action: 'show', numbers: [n1], confirmed: true });
ok('A: a NEED renewed has none', !/🌀|🪽/.test((await raw(A, 'card_items', { action: 'renew', numbers: [n2], confirmed: true })).slice(0, 4)));
{ const k = await no(A, /class of 8/); ok('A: removed', (await raw(A, 'card_items', { action: 'remove', numbers: [k] })).startsWith('🌀 ')); }
ok('A: the list has none', !/^🌀|^🪽/.test(await raw(A, 'card_items', { action: 'list' })) && !/^🌀|^🪽/.test(await raw(A, 'card_items', { action: 'refresh' })));
{ const w = await write(A, { items: [said('HAS', 'Can taste a mill\'s flour and say what 1 thing to change. Call Priya at +44 7700 900123.', 'flour-tasting')] }); ok('A: a line that did not go up has none', !w.tell_them || /^🌀 New/.test(w.tell_them) || !/🌀|🪽/.test(w.tell_them), JSON.stringify(w).slice(0, 200)); }

// ---- C. the page, for every kind of introduction ----
const MILL = 'Can mill rye between stones and send it by the pallet, 900 kilos a week.', WHEEL = 'Looking for a wheelwright to rebuild a water wheel of 4 metres.';
const lineUrl = async (o, re) => { const l = (await (await get(o, '/items.json', null, 'application/json')).json()); const list = l.items || l.item || []; return (list.map((x) => x.item || x).find((x) => re.test(x.text)) || {}).link; };
const B = (await person('sam', [said('HAS', MILL, 'rye-flour'), said('NEED', WHEEL, 'wheelwright')])).o;
const url = await lineUrl(B, /between stones/);
const y1 = await raw(A, 'open_link', { link: url, confirmed: true });
ok('A: a yes that waits for the other person starts with the wing, and its words stay', /^🪽 Your yes is (sent|saved)/.test(JSON.parse(y1).tell_them), y1);
ok('A: answered already, it has none', !/🌀|🪽/.test(await raw(A, 'open_link', { link: url, confirmed: true })));
const bc = await signIn(B), ac = await signIn(A), iB = all(B, 'intro:')[0]; const csrf = async (o, c) => (await pageOf(o, '/inbox', c)).match(/name="csrf" value="([^"]+)"/)[1];
ok('C: before both have said yes there is no such page', (await get(B, `/inbox/both/${iB.id}`, bc)).headers.get('location') === '/inbox');
const went = await form(B, '/inbox/answer', bc, { intro: iB.id, decision: 'accepted', csrf: await csrf(B, bc) });
ok('C: the Yes that completes it opens the page', went.status === 303 && went.headers.get('location') === `/inbox/both/${iB.id}`, went.status);
const halves = (h) => [...h.matchAll(/<div class="(need|has)"><h3>(NEED|HAS)<\/h3><p><span class="name">([^<]*)<\/span><\/p>(?:<p class="said">([^<]*)<\/p>)?<\/div>/g)].map((m) => [m[2], m[3], m[4] || ''].join(' | '));
const open1 = await pageOf(B, `/inbox/both/${iB.id}`, bc), open2 = await pageOf(B, `/inbox/both/${iB.id}`, bc);
ok('C: the NEED at the left and the HAS at the right, each with its name and its line', JSON.stringify(halves(open1)) === JSON.stringify([`NEED | orla@mazel | ${FLOUR}`, `HAS | You | ${MILL}`]), JSON.stringify(halves(open1)));
ok('C: heading, sentence and one button, word for word', /<h1>You have both said yes\.<\/h1>/.test(open1) && words(open1).includes('You and orla@mazel are connected. A conversation is open between you.') && /<a class="go" [^>]*><span>Write to <span class="name">orla@mazel<\/span><\/span><\/a>/.test(open1) && (open1.match(/<a /g) || []).length === 1 && !/Thank/.test(open1));
const talk = open1.match(/class="go" href="([^"]+)"/)[1]; ok('C: the button opens the conversation', /^\/inbox\/t\/[a-f0-9]{32}$/.test(talk) && (await get(B, talk, bc)).status === 200, talk);
ok('C: it moves the first time and not again', /class="halves play"/.test(open1) && /class="halves"/.test(open2));
const iA = all(A, 'intro:').find((i) => i.state === 'connected'), sideA = await pageOf(A, `/inbox/both/${iA.id}`, ac);
ok('C: the other person sees the same two lines, with the names the other way round', JSON.stringify(halves(sideA)) === JSON.stringify([`NEED | You | ${FLOUR}`, `HAS | sam@mazel | ${MILL}`]), JSON.stringify(halves(sideA)));
const ding = await (await get(A, '/inbox/ding', ac)).json(); ok('C: the ring for it leads there', ding.title === 'You have both said yes.' && ding.url === `/inbox/both/${iA.id}?ring=phone`, JSON.stringify(ding));
ok('C: and so does its row in the inbox', (await pageOf(A, '/inbox', ac)).includes(`href="/inbox/both/${iA.id}"`));
ok('C: nobody else can open it', (await get(A, `/inbox/both/${iA.id}`)).status !== 200 || !(await pageOf(A, `/inbox/both/${iA.id}`)).includes('sam'));
for (const x of ['x', '0'.repeat(32), `${iA.id}/..`, '%3Cscript%3E']) ok(`C: an address that is no introduction goes to the inbox: ${x.slice(0, 12)}`, (await get(A, `/inbox/both/${x}`, ac)).headers.get('location') === '/inbox');
// in their own words, and with an AI
const C1 = (await person('tomas', [said('HAS', 'Can teach the accordion to beginners of 60 and over.', 'accordion')])).o, y2 = await raw(C1, 'open_link', { link: await lineUrl(B, /water wheel/), words: 'My uncle <b>builds</b> wheels', confirmed: true });
const w2 = all(B, 'intro:').find((i) => i.state === 'proposed'), done = await raw(B, 'respond_intro', { intro_id: w2.id, decision: 'accepted', confirmed: true });
ok('A: the yes that completes it keeps its 🌀', /🌀/.test(done) && !/🪽/.test(done), `${y2.slice(0, 40)} / ${done}`);
const own = halves(await pageOf(B, `/inbox/both/${w2.id}`, bc)); ok('C: somebody who answered in their own words has those words in their half, and nothing in them runs', own[0] === `NEED | You | ${WHEEL}` && /^HAS \| tomas@mazel \| My uncle &lt;b&gt;builds/.test(own[1]), own.join(' // '));
{ const i = all(B, 'intro:').find((x) => x.id === w2.id), k = `intro:${w2.id}`, cut = { ...i }; delete cut.words; delete cut.with; portals[B].MAILBOX.m.set(k, JSON.stringify(cut)); const h = halves(await pageOf(B, `/inbox/both/${w2.id}`, bc)); ok('C: a line that is not here leaves the name alone in its half', h[1] === 'HAS | tomas@mazel | ', h.join(' // ')); }
{ const Q = (await person('nora', [said('HAS', 'Can sort 1000 stamps by year.', 'stamps')])).o, V = (await person('viggo', [said('NEED', 'Looking for somebody to sort 1000 old stamps.', 'stamps')])).o, l = await lineUrl(V, /old stamps/), env = portals[V]; const f0 = globalThis.fetch;
  globalThis.fetch = async (u, i) => (new URL(String(u instanceof Request ? u.url : u)).origin === V && /a2a/.test(String(u)) ? new Response('no', { status: 503 }) : f0(u, i));
  const w = await raw(Q, 'open_link', { link: l, confirmed: true }); globalThis.fetch = f0; ok('A: a yes that waits because their portal can not be reached has the wing', /^🪽 Your yes is saved/.test(JSON.parse(w).tell_them) && !!env, w); }
// two people who only connect
const E1 = (await person('ines', [said('HAS', 'Can tune a harpsichord by ear.', 'tuning')])).o, c1 = await raw(E1, 'open_link', { link: B + '/card', confirmed: true }), w3 = all(B, 'intro:').find((i) => i.connect && i.state === 'proposed');
ok('A: a yes to connect that waits starts with the wing', /^🪽 /.test(JSON.parse(c1).tell_them), c1);
await form(B, '/inbox/answer', bc, { intro: w3.id, decision: 'accepted', csrf: await csrf(B, bc) }); const con = await pageOf(B, `/inbox/both/${w3.id}`, bc);
ok('C: two people who only connect see the page without the halves', !/class="halves/.test(con) && words(con).includes('You and ines@mazel are connected. A conversation is open between you.') && words(con).includes('Write to ines@mazel'), words(con));

// ---- B. what is new, on the owner's own card page ----
{ const O = (await person('lea', [said('HAS', 'Can move a database of 2 TB in nine minutes.', 'databases'), said('HAS', 'Can write a runbook of 40 steps.', 'runbooks'), said('NEED', 'Looking for a climbing partner on Tuesdays.', 'climbing')])).o;
  const visitor = await pageOf(O, '/card'), s = await signIn(O), m = await mark(O, s), row = (h, re) => (h.match(/<li>[\s\S]*?<\/li>/g) || []).find((x) => re.test(x)) || '';
  ok('B: opening the inbox leaves the mark, for the card page alone, out of reach of a page\'s own code', /^mz_card=\d{13}\.[\w-]+; Path=\/card; HttpOnly; Secure; SameSite=Lax/.test(m.whole), m.whole.replace(/\.[\w-]+/, '.x'));
  const h0 = await pageOf(O, '/card', m.pair); ok('B: no marks for the first card', !/is on your card/.test(words(h0)) && !/Added today/.test(h0));
  await raw(O, 'card_items', { action: 'hide', numbers: [await no(O, /runbook/)] });
  await write(O, { items: [said('NEED', 'Looking for a second database person, remote, by the spring.', 'database-hire')] }); await write(O, { items: [said('HAS', 'Can share a checklist for an audit of 30 days.', 'audit-checklist')] });
  const nHas = await no(O, /checklist/), nNeed = await no(O, /second database/), seen = await pageOf(O, '/card'), r1 = await get(O, '/card', m.pair), h1 = await r1.text(), h2 = await pageOf(O, '/card', m.pair);
  ok('B: there is no strip, at the first look or later', !/is on your card/.test(words(h1) + words(h2)) && !/class="strip/.test(h1) && h1.replace(/nonce\S+/g, '') === h2.replace(/nonce\S+/g, ''));
  ok('B: both new rows are marked, before their usual words, and no other', (h1.match(/Added today/g) || []).length === 2 && /<p class="note">🌀 <mark>Added today<\/mark> [^<]/.test(row(h1, /second database/)) && !/Added today/.test(row(h1, /2 TB/)), row(h1, /second database/));
  ok('B: the rows carry the numbers their AI uses', row(h1, /checklist/).includes(`>${nHas}<`) && row(h1, /climbing/).includes(`>${await no(O, /climbing/)}<`));
  ok('B: the owner\'s page is kept by nobody on the way', /no-store/.test(r1.headers.get('cache-control')));
  ok('B: a visitor sees no strip, no mark and no hole in the numbers', !/is on your card|Added today|🌀 <mark/.test(seen) && [...seen.matchAll(/<span class="half">(\d+)</g)].map((x) => x[1]).join() === Array.from({ length: 11 }, (_, i) => i + 1).join(), [...seen.matchAll(/<span class="half">(\d+)</g)].map((x) => x[1]).join());
  const other = fresh('eve'); await write(other, { handle: 'eve@mazel', persona: 'x', items: [said('HAS', BREAD, 'rye-baking')] }); const theirs = await mark(other, await signIn(other)), [d, seal] = m.pair.slice(8).split('.');
  for (const [what, c] of [['none', ''], ['made up', `mz_card=${Date.now() + DAY}.${'A'.repeat(43)}`], ['another portal\'s', theirs.pair], ['a later date on a real one', `mz_card=${Number(d) + DAY}.${seal}`], ['cut short', m.pair.slice(0, -1)], ['empty', 'mz_card=.'], ['the inbox\'s own with nothing else', s]]) ok(`B: a visitor with a mark that is ${what} gets exactly the visitor's page`, plain(await pageOf(O, '/card', c)) === plain(seen));
  shift += 25 * 3600e3; ok('B: after 24 hours the marks are gone', !/Added today/.test(await pageOf(O, '/card', m.pair))); 
  const w5 = await write(O, { items: [said('NEED', 'Looking for 2 old oars for a wooden boat.', 'oars'), said('NEED', 'Looking for a cellist who reads 3 clefs.', 'cellist'), said('NEED', 'Looking for a shed of 12 square metres to rent.', 'shed'), said('NEED', 'Looking for somebody to translate 40 letters from Danish.', 'danish'), said('NEED', 'Looking for a beekeeper with 5 hives to learn from.', 'bees')] }); const added = (w5.on_the_card || []).length, long = await pageOf(O, '/card', m.pair), out0 = long.replace(/<details[\s\S]*?<\/details>/g, ''), strangers = await pageOf(O, '/card');
  ok('B: every marked row is in view on a long card, and only the others are behind "more"', (out0.match(/Added today/g) || []).length === added && !(long.match(/<details[\s\S]*?<\/details>/g) || []).some((x) => /Added today/.test(x)) && /<summary>\d+ more/.test(long) && added > 3, JSON.stringify(w5.not_written || '') + added + ' ' + (out0.match(/Added today/g) || []).length);
  ok('B: for a visitor the same card is folded as before', (strangers.replace(/<details[\s\S]*?<\/details>/g, '').match(/<li>/g) || []).length <= 8 + (strangers.match(/<ol>[\s\S]*?<\/ol>/)[0].match(/<li>/g) || []).length);
  shift += 30 * DAY; ok('B: the mark runs out after 30 days', plain(await pageOf(O, '/card', m.pair)) === plain(await pageOf(O, '/card'))); shift = 0;
  const s2 = await signIn(O), m2 = await mark(O, s2), out = await get(O, '/inbox/out', s2); ok('B: signing out takes the mark away', out.headers.getSetCookie().some((x) => /^mz_card=; Path=\/card;.*Max-Age=0/.test(x)), out.headers.getSetCookie().map((x) => x.slice(0, 20)).join(' ')); }
{ const O = fresh('thea'); await write(O, { handle: 'thea@mazel', persona: 'x', items: [said('HAS', 'Can tune a harp of 34 strings.', 'harp')] }); const m = await mark(O, await signIn(O)), look = () => pageOf(O, '/card', m.pair);
  await write(O, { items: [said('NEED', 'Looking for a room with a high ceiling.', 'room')] }); ok('B: what an AI adds in the first half hour of a card still being written is the first card', !/Added today|is on your card/.test(words(await look())));
  shift += 31 * 60e3; await write(O, { items: [said('HAS', 'Can string a lyre in 1 evening.', 'lyre')] }); ok('B: after that a line on a thin card is new like any other', /Added today/.test(await look())); shift = 0; }
// ---- the username, as it was typed ----
{ const O = fresh('sports'), w = await write(O, { handle: 'LASportsWorldMediaGroupWestLLC@Mazel', persona: 'x', items: [said('NEED', 'Looking for a groundsman for 3 cricket fields.', 'groundsman'), ...REST] });
  const V = (await person('greta', [said('HAS', 'Can keep 5 cricket fields through a dry summer.', 'groundsman')])).o; await write(O, { handle: 'lasportsworldmediagroupwestllc@mazel', items: [said('HAS', 'Can lend 40 cricket bats.', 'bats')] });
  await raw(V, 'open_link', { link: await lineUrl(O, /cricket fields/), confirmed: true }); const i = all(O, 'intro:')[0]; await raw(O, 'respond_intro', { intro_id: i.id, decision: 'accepted', confirmed: true });
  const j = all(V, 'intro:').find((x) => x.state === 'connected'), h = await pageOf(V, `/inbox/both/${j.id}`, await signIn(V)), N = 'LASportsWorldMediaGroupWestLLC@mazel';
  ok('name: whole, with its capitals, in the half, the sentence and the button', halves(h)[0].startsWith(`NEED | ${N} | `) && words(h).includes(`You and ${N} are connected.`) && words(h).includes(`Write to ${N}`) && !words(h).includes(N.toLowerCase()), words(h));
  ok('name: it is looked up in small letters', j.handle === N.toLowerCase(), j.handle); ok('name: their AI reads it as they typed it', JSON.parse(await raw(O, 'my_card')).username === N);
  ok('name: an answer to an AI says it the same way, as set', all(V, 'msg:').some((m) => String(m.text).includes(N)) && !all(V, 'msg:').some((m) => String(m.text).includes(N.toLowerCase()))); }

// ---- somebody who flipped another person's line is on bcc ----
{ const G = { GUESTS: '1', RING_OFFER: '1' }, own = (await person('otto', [said('NEED', 'Looking for a rigger with a hoist for a church tower.', 'rigger')], G)).o, F = (await person('fay', [said('HAS', 'Can climb a church tower of 60 metres with a rigger.', 'rigger')], G)).o, D = (await person('dov', [said('HAS', 'Can lift a bell of 900 kilos with a hoist.', 'rigger')], G)).o;
  const join = async (a, b) => { await raw(a, 'open_link', { link: b + '/card', confirmed: true }); const i = all(b, 'intro:').find((x) => x.connect && x.state === 'proposed'); await raw(b, 'respond_intro', { intro_id: i.id, decision: 'accepted', confirmed: true }); }; await join(F, own); await join(F, D);
  await raw(own, 'open_link', { link: await lineUrl(F, /church tower of 60/), confirmed: true }); const fc = await signIn(F), at = all(F, 'msg:').find((m) => m.no && m.action && m.action.introId && all(F, 'intro:').some((i) => i.id === m.action.introId && i.with)), flipped = J(await raw(F, 'flip', { where: 'inbox', number: at && at.no, to: 'dov@mazel', confirmed: true }));
  const out = all(F, 'flipout:')[0], sent = all(D, 'flipin:')[0]; ok('bcc: the line reached the friend', !!out && !!sent, JSON.stringify(flipped).slice(0, 300));
  const SAID = `My hoist lifts 900 kilos. ${'It has a rope and a brake on it, and I can bring it over. '.repeat(12)}Ask me on Monday.`; ok('bcc: the answer in this test is over 600 letters', SAID.length > 600, SAID.length);
  if (out && sent) { portals[F].MAILBOX.m.set('push:x', '{}'); const yes = await raw(D, 'respond_intro', { intro_id: sent.id, decision: 'accepted', note: SAID, confirmed: true }); ok('bcc: the friend says yes', /^🪽/.test(JSON.parse(yes).tell_them), yes);
    ok('bcc: nothing to look at before both have said yes', (await get(F, `/inbox/both/${out.id}`, fc)).headers.get('location') === '/inbox');
    const k = all(own, 'intro:').find((x) => x.state === 'proposed' && x.direction !== 'sent' && !x.connect), before = all(F, 'msg:').length; await raw(own, 'respond_intro', { intro_id: k.id, decision: 'accepted', confirmed: true });
    const told = all(F, 'msg:').slice(before), d = await (await get(F, '/inbox/ding', fc)).json(), box = await pageOf(F, '/inbox', fc);
    ok('bcc: one notice', told.length === 1 && /Your flip worked\./.test(told[0].text) && d.title === 'Your flip worked.' && !/dov|otto/i.test(JSON.stringify(d)) && /dov@mazel and otto@mazel are connected/i.test(told[0].text), JSON.stringify(told.map((m) => m.text)));
    const top = words(box); ok('inbox: "Your flip worked." is on top, before anything that waits and before the card', top.indexOf('Your flip worked.') > 0 && top.indexOf('Your flip worked.') < 120 && !/Earlier[\s\S]*Your flip worked\. dov/i.test(top), top.slice(0, 500));
    const fl = box.slice(box.indexOf('Looking for a rigger')).split('<div class="rest')[0]; ok('inbox: the line they flipped is there, says so, and asks nothing', /Flipped today\. Your flip worked\./.test(words(fl)) && /Flip to another friend/.test(words(fl)) && !/Can you help\?|name="decision"/.test(fl), words(fl)); ok('inbox: it is not counted, and an AI is not given it as waiting', /0 waiting/.test(top) && !/Looking for a rigger/.test(JSON.parse(await raw(F, 'check_mailbox')).tell_them), top.slice(0, 80));
    ok('bcc: the ring and the row lead to the page', d.url.startsWith(`/inbox/both/${out.id}`) && box.includes(`href="/inbox/both/${out.id}"`), d.url);
    const h = await pageOf(F, `/inbox/both/${out.id}`, fc); ok('bcc: the two halves, both names, and no button or link', JSON.stringify(halves(h)) === JSON.stringify(['NEED | otto@mazel | ', 'HAS | dov@mazel | ']) && words(h).includes('Your flip worked.') && words(h).includes('dov@mazel and otto@mazel are connected.') && !/<a |<button|<form/.test(h), words(h));
    ok('bcc: what the friend wrote is whole, under the halves', h.includes(SAID) && h.indexOf(SAID) > h.indexOf('seam"') && h.includes('theirs"'));
    for (const n of [2, 3]) { const again = await pageOf(F, `/inbox/both/${out.id}`, fc); ok(`bcc: it opens again, time ${n}, and moves only the first time`, again.includes(SAID) && words(again).includes('Your flip worked.') && !/halves play/.test(again) && /halves play/.test(h)); }
    { const later = words(await pageOf(F, '/inbox', fc)); ok('inbox: once its page was opened, the news is under Earlier', later.lastIndexOf('Your flip worked.') > later.indexOf('Earlier') && later.indexOf('Earlier') > 0, later.slice(0, 200)); }
    ok('bcc: the row still leads there, and it is still one notice', (await pageOf(F, '/inbox', fc)).includes(`href="/inbox/both/${out.id}"`) && all(F, 'msg:').slice(before).length === 1);
    const cid = all(own, 'intro:').find((x) => x.id === k.id).contextId, n = all(F, 'msg:').length; const sentMsg = await raw(own, 'thread_send', { context_id: cid, text: 'The tower is 30 metres high.', confirmed: true }); let p; await worker.scheduled({}, portals[own], { waitUntil: (x) => { p = x; } }); await p; await worker.scheduled({}, portals[D], { waitUntil: (x) => { p = x; } }); await p;
    ok('bcc: they write to each other and nothing of it reaches the person who flipped', all(D, 'conv:').some((c) => c.contextId === cid) && all(F, 'msg:').length === n && !JSON.stringify([...portals[F].MAILBOX.m]).includes('30 metres high') && !all(F, 'conv:').some((c) => c.contextId === cid), sentMsg.slice(0, 200));
    ok('bcc: one of the two still has the button', /class="go"/.test(await pageOf(own, `/inbox/both/${k.id}`, await signIn(own)))); } }
console.log(`yes-from-both: ${pass} passed, ${fail} failed`); process.exit(fail ? 1 : 0);
