// Every time a person reads on a page is in their own time zone. The moment here is 16:21 on December 29 in Los Angeles,
// which is already December 30 in Greenwich. Each page is read by somebody in Los Angeles, in Tokyo and in Paris, with the
// page's own few lines run the way their browser runs them. Every person in here is invented.
import fs from 'node:fs'; import vm from 'node:vm';
const NOW = Date.parse('2026-12-30T00:21:00Z'), Real = Date; let now = NOW;
globalThis.Date = class extends Real { constructor(...a) { a.length ? super(...a) : super(now); } static now() { return now; } };
const { default: worker } = await import('../src/index.js'), { default: directory } = await import('./_directory.mjs'), { press } = await import('./press.mjs');
let pass = 0, fail = 0; const ok = (l, c, x = '') => { console.log((c ? 'PASS ' : 'FAIL ') + l + (x !== '' && !c ? '  -> ' + String(x).slice(0, 700) : '')); c ? pass++ : fail++; };
const mkKV = () => { const m = new Map(); return { m, get: async (k) => (Array.isArray(k) ? new Map(k.map((x) => [x, m.get(x) ?? null])) : m.get(k) ?? null), put: async (k, v) => { m.set(k, String(v)); }, delete: async (k) => { m.delete(k); }, list: async ({ prefix = '' } = {}) => ({ keys: [...m.keys()].filter((k) => k.startsWith(prefix)).sort().map((name) => ({ name })), list_complete: true }) }; };
const D = 'https://directory.times.example', P = {}, denv = { DIRECTORY: mkKV() };
globalThis.fetch = async (u, i = {}) => { const url = String(u instanceof Request ? u.url : u), o = new URL(url).origin, q = () => (u instanceof Request ? u : new Request(url, { ...i, signal: undefined })); if (o === D) return directory.fetch(q(), denv); return P[o] ? worker.fetch(q(), P[o]) : new Response('no', { status: 503 }); };
const fresh = (n) => { const o = `https://mazel.${n}.example`; P[o] = { MAILBOX: mkKV(), DIRECTORY_URL: D, PORTAL_ORIGIN: o, INBOX_TOKEN: 't', GUESTS: '1', RING_OFFER: '1' }; return o; };
const call = async (o, name, args = {}) => (await (await worker.fetch(new Request(`${o}/mcp`, { method: 'POST', headers: { 'content-type': 'application/json', authorization: 'Bearer t' }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: args } }) }), P[o])).json()).result.content[0].text;
const all = (o, p) => [...P[o].MAILBOX.m].filter(([k]) => k.startsWith(p)).map(([, v]) => JSON.parse(v)), J = (t) => JSON.parse(t), page = async (o, path, cookie = '') => (await worker.fetch(new Request(path.startsWith('http') ? path : o + path, { headers: { accept: 'text/html', cookie } }), P[o])).text();
// A page as somebody in this zone reads it. bare: with the times taken out.
const unesc = (t) => t.replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, '&'), plain = (h) => unesc(h.replace(/<(style|script)[\s\S]*?<\/\1>/g, ' ').replace(/<[^>]*>/g, ' ')).replace(/\s+/g, ' ');
const read = (h, zone) => { process.env.TZ = zone; const js = (h.match(/function times\(\)[\s\S]*?times\(\);/) || [''])[0], marks = [...h.matchAll(/<time data-as="(\w+)" datetime="([^"]+)">([^<]*)<\/time>/g)].map((m) => ({ dataset: { as: m[1] }, dateTime: m[2], textContent: m[3] }));
  vm.runInNewContext(js, { Date: globalThis.Date, Intl, document: { querySelectorAll: () => marks } }); let i = 0; return { text: plain(h.replace(/<time data-as=[\s\S]*?<\/time>/g, () => marks[i++].textContent)), times: marks.map((m) => m.textContent), bare: plain(h.replace(/<time data-as=[\s\S]*?<\/time>/g, '')), js }; };

const said = (side, text, tag) => ({ side, text, tag, from: 'said' }), REST = [['HAS', 'Can fix a bicycle wheel with 36 spokes.', 'wheel-truing'], ['HAS', 'Can cook soup for 80 people.', 'soup'], ['HAS', 'Can read a tide table to a beginner.', 'tides'], ['HAS', 'Can sew a canvas bag that carries 20 kilos.', 'canvas-bags'], ['NEED', 'Looking for a second-hand kayak for one person.', 'kayak']].map((x) => said(...x));
const A = fresh('lea'), B = fresh('ines'); now = NOW - 3 * 864e5;
await call(A, 'write_card', { username: 'Lea', persona: 'An invented person.', reached: { files: true }, items: [said('NEED', 'Looking for a groundsman for 3 cricket fields.', 'groundsman'), ...REST] });
await call(B, 'write_card', { username: 'Ines', persona: 'An invented person.', reached: { files: true }, items: [said('HAS', 'Can keep 5 cricket fields through a dry summer.', 'groundsman'), ...REST] });
const link = J(await call(A, 'my_card')).links.find((x) => /3 cricket fields/.test(x.text)).link; await call(B, 'open_link', { link, confirmed: true });
await call(A, 'respond_intro', { intro_id: all(A, 'intro:')[0].id, decision: 'yes', confirmed: true }); const ctx = all(A, 'conv:')[0].contextId;
now = NOW - 26 * 36e5; await call(A, 'thread_send', { context_id: ctx, text: 'The fields crack in July.', confirmed: true });
now = NOW; await call(B, 'thread_send', { context_id: ctx, text: 'I can come on Saturday.', author: 'human', confirmed: true });
const cookie = (await press(worker, P[A], (await call(A, 'inbox_link')).match(/https:\/\/[^\s"\\]+\/inbox\/open\?[^\s"\\]+/)[0])).headers.get('set-cookie').split(';')[0];

{ const h = await page(A, `/inbox/t/${ctx}`, cookie), la = read(h, 'America/Los_Angeles'), tokyo = read(h, 'Asia/Tokyo'), paris = read(h, 'Europe/Paris');
  ok('CONVERSATION: a message of 16:21 in Los Angeles says 4:21 PM there', la.times.at(-1) === '4:21 PM' && / 4:21 PM /.test(la.text), la.times.join(' | '));
  ok('and the one of the day before says so, with its hour', la.times.at(-2) === 'Yesterday, 2:21 PM', la.times.join(' | '));
  ok('the same page says 9:21 AM in Tokyo', tokyo.times.at(-1) === '9:21 AM' && tokyo.times.at(-2) === 'Yesterday, 7:21 AM', tokyo.times.join(' | ')); ok('and 1:21 AM in Paris', paris.times.at(-1) === '1:21 AM', paris.times.join(' | '));
  now = NOW + 2 * 864e5; ok('two days later it has the day, the way the inbox writes one', read(h, 'America/Los_Angeles').times.at(-1) === 'Dec 29, 4:21 PM', read(h, 'America/Los_Angeles').times.join(' | '));
  now = NOW + 8 * 864e5; ok('and in January the year too', read(h, 'America/Los_Angeles').times.at(-1) === 'Dec 29, 2026, 4:21 PM', read(h, 'America/Los_Angeles').times.join(' | ')); now = NOW; }
{ const h = await page(A, '/inbox', cookie), la = read(h, 'America/Los_Angeles'); ok('INBOX: the conversation is of today there, not of tomorrow', la.times.includes('Today') && !/Dec 30|2026-12/.test(la.text.replace(/Refreshed \w+ \d+, \d+/g, '')), la.times.join(' | ')); }
{ now = NOW - 30 * 36e5; const f = await call(A, 'flip', { number: J(await call(A, 'my_card')).numbered.find((i) => i.side === 'HAS').no, to: 'Quill' }), url = f.match(/https:\/\/[^\s"\\]+\/i\/[^\s"\\]+\?f=[a-z2-7]+/)[0]; now = NOW;
  const h = await page(A, url), la = read(h, 'America/Los_Angeles'), tokyo = read(h, 'Asia/Tokyo'); ok('FLIP: the friend reads the day where they are', /Flipped yesterday/.test(la.text) && /Flipped yesterday/.test(tokyo.text), la.times.join()); now = NOW + 8 * 36e5; ok('and it moves on at their own midnight, not at Greenwich', /Flipped Dec 28/.test(read(h, 'America/Los_Angeles').text) && /Flipped Dec 29/.test(read(h, 'Asia/Tokyo').text.replace('yesterday', 'Dec 29')), read(h, 'America/Los_Angeles').times.join() + read(h, 'Asia/Tokyo').times.join()); now = NOW; }
{ await call(A, 'contacts', { action: 'note', people: [{ name: 'Rook Tamsin', org: 'coil.example', email: 'rook@coil.example', have: ['tides'], witnesses: ['calendar'], edge_score: 80 }] }); const id = (all(A, 'ghost')[0] || {}).id || JSON.parse(P[A].MAILBOX.m.get([...P[A].MAILBOX.m.keys()].find((k) => P[A].MAILBOX.m.get(k).includes('Rook Tamsin')))).id;
  const more = await call(A, 'more_tools', { name: 'thread_share', arguments: { context_id: ctx, contact_id: id } }), url = (more.match(/https:\/\/[^\s"\\]+\/t\/[a-f0-9]{32}\?s=[\w-]+/) || [''])[0], la = url ? read(await page(A, url), 'America/Los_Angeles') : { times: [more] };
  ok('BY LINK: somebody with no portal reads their own hour', la.times.at(-1) === '4:21 PM', la.times.join(' | ')); }
// A browser that runs nothing, and a moment that is none.
{ P[A].MAILBOX.m.set('config:zone', 'America/Los_Angeles'); const h = await page(A, `/inbox/t/${ctx}`, cookie); ok('without a script the page has the zone the owner\'s own browser gave', / 4:21 PM /.test(plain(h)));
  const seq = [...P[A].MAILBOX.m.keys()].filter((k) => P[A].MAILBOX.m.get(k).includes('come on Saturday') && P[A].MAILBOX.m.get(k).includes('"dir":"in"')), was = P[A].MAILBOX.m.get(seq[0]), o = JSON.parse(was); o.message.metadata.haah.at = '"><script>x</script>'; P[A].MAILBOX.m.set(seq[0], JSON.stringify(o)); const bad = await page(A, `/inbox/t/${ctx}`, cookie);
  ok('what another portal calls a time and is none is written as text', !bad.includes('<script>x') && bad.includes('&lt;script&gt;x')); P[A].MAILBOX.m.set(seq[0], was); }
// The source: a page writes a time in one way only.
{ const dir = new URL('../src/', import.meta.url), bad = fs.readdirSync(dir).filter((f) => /^\d\d-.*\.js$/.test(f)).flatMap((f) => fs.readFileSync(new URL(f, dir), 'utf8').split('\n').map((l, i) => [f, i + 1, l])).filter(([, , l]) => /esc\((?:String\()?[^`]{0,60}\.slice\(0, ?1[06]\)|fullDay\([^`]{0,60}slice\(0, ?10\)/.test(l) && /<\w+/.test(l)).map(([f, n]) => `${f}:${n}`); ok('no page cuts a day or an hour out of a moment by itself', !bad.length, bad.join(' ')); }
console.log(`${pass} passed, ${fail} failed`); process.exit(fail ? 1 : 0);
