// Connect (spec 14.12, piece 3) and the link on the card itself (piece 2). Everybody here is invented.
import worker, { Portal } from '../src/index.js';
import './_plain.mjs';
import { signCard } from './_card.mjs';
import { press } from './press.mjs';
const directory = (await import('./_directory.mjs')).default;
let pass = 0, fail = 0; const ok = (l, c, x = '') => { console.log((c ? 'PASS ' : 'FAIL ') + l + (x !== '' ? '  -> ' + String(x).replace(/\s+/g, ' ').slice(0, 260) : '')); c ? pass++ : fail++; };
const R = 'https://directory.connect.example', portals = {}, world = new Map(); let down = null;
const mapKV = () => { const m = new Map(); return { m, get: async (k) => (Array.isArray(k) ? new Map(k.map((x) => [x, m.get(x) ?? null])) : m.get(k) ?? null), put: async (k, v) => { m.set(k, v); }, delete: async (k) => { m.delete(k); }, list: async ({ prefix = '', limit = 1000 } = {}) => ({ keys: [...m.keys()].filter((k) => k.startsWith(prefix)).sort().slice(0, limit).map((name) => ({ name })), list_complete: true }) }; };
const directoryKV = mapKV(), wire = [];
const J = (o, s = 200) => new Response(JSON.stringify(o), { status: s, headers: { 'content-type': 'application/json' } });
globalThis.fetch = async (u, i = {}) => { const url = String(u instanceof Request ? u.url : u), o = new URL(url).origin, init = { ...i, signal: undefined };
  if (o === R) return directory.fetch(new Request(url, init), { DIRECTORY: directoryKV });
  if (o === down) throw new Error('down');
  if (i.body && /\/a2a$/.test(url)) { const b = JSON.parse(i.body); wire.push({ to: o, message: b.params.message, action: (b.params.message.metadata || {}).action }); }
  if (world.has(o)) return world.get(o)(new URL(url), init);
  return portals[o] ? worker.fetch(new Request(url, init), portals[o]) : J({}, 404); };
const call = async (o, name, args = {}) => { const r = await (await worker.fetch(new Request(o + '/mcp', { method: 'POST', headers: { 'content-type': 'application/json', authorization: `Bearer ${portals[o].INBOX_TOKEN}` }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: args } }) }), portals[o])).json(); return r.result ? r.result.content[0].text : `Error: ${r.error.message}`; };
const timer = async (o) => { let p; await worker.scheduled({}, portals[o], { waitUntil: (x) => { p = x; } }); return p; };
const all = (o, p) => [...portals[o].MAILBOX.m].filter(([k]) => k.startsWith(p)).map(([key, v]) => { try { return { key, ...JSON.parse(v) }; } catch { return { key, v }; } });
const open = async (name, { need = {}, has = {} } = {}) => { const o = `https://mazel.${name}.example`;
  portals[o] = { HANDLE: `${name}@mazel`, PERSONA: '', NEED: '', HAVE: '', INBOX_TOKEN: `t-${name}`, MAILBOX: mapKV(), DIRECTORY_URL: R, PORTAL_ORIGIN: o };
  await call(o, 'update_card', { persona: `${name}, an invented person.`, ...(Object.keys(need).length ? { add_need: Object.keys(need) } : {}), ...(Object.keys(has).length ? { add_have: Object.keys(has) } : {}), confirmed: true });
  for (const [t, text] of Object.entries({ ...need, ...has })) await call(o, 'update_card', { gloss_tag: t, gloss_text: text, confirmed: true });
  await timer(o); return o; };
const h = (o) => portals[o].HANDLE, held = (o, who) => all(o, 'known:').find((c) => c.handle === h(who)) || null, waits = (o) => all(o, 'intro:').filter((i) => i.direction === 'received' && i.state === 'proposed');
const connected = (a, b) => !!((held(a, b) || {}).mutualAt && (held(b, a) || {}).mutualAt);
const both = async (a, b) => { await call(b, 'connect', { link: `${a}/card`, confirmed: true }); return call(a, 'respond_intro', { intro_id: waits(a).find((i) => i.from.handle === h(b)).id, decision: 'accepted', confirmed: true }); };

// ---- the card's link ----
const A = await open('ronja', { need: { 'sail-repair': 'Someone to restitch a gaff mainsail' }, has: { 'organ-tuning': 'Church organs tuned by ear' } }), B = await open('birk', { has: { 'bee-keeping': 'Keeps bees on three roofs' } });
// ---- the preview on Cloudflare's page after Claim ----
{ const go = (path, dest, more = {}) => fetch(A + path, { headers: { accept: 'text/html', ...(dest ? { 'sec-fetch-dest': dest, 'sec-fetch-site': 'cross-site' } : {}), ...more } }), may = (r) => (r.headers.get('content-security-policy').match(/frame-ancestors [^;]*/) || [''])[0], p = await go('/', 'iframe'), h = await p.text(), seen = h.replace(/<style[\s\S]*?<\/style>|<title>.*?<\/title>|<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
  ok('PREVIEW: with no setup page to go to, a picture and two lines, and nothing else', /<img src="\/look\/mark\.png"/.test(h) && seen === '🌀 Your portal is yours. Its address is above, for later.', seen);
  ok('PREVIEW: one swirl, the one in the words', /main h1::before\{content:none!important\}/.test(h));
  ok('PREVIEW: nothing to press, nothing that runs, and no name', !/<a |<button|<form|<script/.test(h) && !/ronja/i.test(h));
  ok('PREVIEW: only Cloudflare\'s own page can show it', may(p) === 'frame-ancestors https://dash.cloudflare.com', may(p));
  ok('PREVIEW: opened directly, the portal is what it was, and no page can show it', (await Promise.all([null, 'document'].map((d) => go('/', d)))).every((r) => may(r) === "frame-ancestors 'none'") && !/portal is saved/.test(await (await go('/', 'document')).text()));
  ok('PREVIEW: every other page of the portal still refuses, in a frame too', (await Promise.all(['/card', '/inbox', '/inbox/open?k=x'].map((x) => go(x, 'iframe')))).every((r) => /frame-ancestors 'none'/.test(r.headers.get('content-security-policy') || '') || r.headers.get('x-frame-options') === 'DENY' || r.status >= 300)); }
const page = await (await fetch(A + '/card', { headers: { accept: 'text/html' } })).text(), asAgent = await (await fetch(A + '/card')).json();
ok('the card has one link, and opened in a browser it is a page', page.includes(`<code id="link">${A}/card</code>`) && /Copy link for your AI/.test(page) && /Your portal's address/.test(page));
ok('an AI reading it is told what to call, and that nothing goes without a yes', /call connect on it with https:\/\/mazel\.ronja\.example\/card\. Nothing is sent until they say yes/.test(page));
ok('every item on it has its own link', (page.match(/href="https:\/\/mazel\.ronja\.example\/i\/[a-z0-9]{12}"/g) || []).length === 2);
ok('an agent gets the signed card at the same address', (asAgent.signatures || []).length === 1);
ok('no word on the page that a person should not hear', !/invite|friend|allowed list|\bkey\b|pulse|tribe|ghost/i.test(page.replace(/<style>[\s\S]*?<\/style>|<script[\s\S]*?<\/script>/g, '')));

// ---- one sends the link, the other opens it ----
const mine = JSON.parse(await call(A, 'connect')); ok('with no link it hands back their own, for them to send', mine.send_this === `Connect your AI with mine: ${A}/card` && /Send nothing for them/.test(mine.do_now), mine.send_this);
ok('and nothing went anywhere', !wire.length && !all(A, 'intro:').length);
const look = await call(B, 'connect', { link: A + '/card' }); ok('opening it says whose it is and sends nothing', /ronja@mazel/.test(look) && JSON.parse(look).not_sent === true && !wire.length && !all(B, 'intro:').length, look);
const sent = await call(B, 'connect', { link: A + '/card', words: 'It was good to see you on Sunday.', confirmed: true }); const p = wire.find((w) => w.action.type === 'intro.propose').action;
ok('on their yes one signed proposal goes out, with no NEED and no HAS in it', p.connect === true && p.to === 'ronja@mazel' && p.alg === 'Ed25519' && !!p.sig && !p.item && !p.with && !p.needText && !p.history, sent);
const q = waits(A)[0]; ok('the other person is asked, in words', !!q && q.connect && /birk@mazel wants to connect their AI with yours\. They say: It was good/.test(all(A, 'msg:').map((m) => m.text).join(' ')), all(A, 'msg:').map((m) => m.text).join(' '));
ok('nobody is connected on one yes', !(held(A, B) || {}).mutualAt && !(held(B, A) || {}).mutualAt && !all(A, 'conv:').length && !all(B, 'conv:').length);
ok('opened again it only says it is waiting', /waiting for their yes/.test(await call(B, 'connect', { link: A + '/card', confirmed: true })) && wire.filter((w) => w.action.type === 'intro.propose').length === 1);
const un = await call(A, 'respond_intro', { intro_id: q.id, decision: 'accepted' }); ok('the question says what a yes does, and a yes needs the person', JSON.parse(un).not_sent === true && /A yes connects/.test(un) && !(held(A, B) || {}).mutualAt, un);
const yes = await call(A, 'respond_intro', { intro_id: q.id, decision: 'accepted', confirmed: true }); ok('at the second yes both held cards are marked', connected(A, B), yes);
const oa = all(A, 'outcome:').find((o) => o.record), ob = all(B, 'outcome:').find((o) => o.record);
ok('the outcome is signed by both, says it is about connecting, and is the same on both sides', !!oa && !!ob && oa.record.body.kind === 'connect' && Object.keys(oa.record.signatures).length === 2 && JSON.stringify(oa.record.body) === JSON.stringify(ob.record.body) && Object.keys(ob.record.signatures).length === 2);
const ca = all(A, 'conv:')[0], cb = all(B, 'conv:')[0]; ok('one thread is open, the same on both sides, and nobody is told to write first', !!ca && ca.contextId === cb.contextId && ca.pending === null && cb.pending === null);
const t = await call(A, 'thread_read', { context_id: ca.contextId }); ok('it starts with what happened', /Connected\. You have both said yes\./.test(t) && /good to see you on Sunday/.test(t));
await call(A, 'thread_send', { context_id: ca.contextId, text: 'Likewise.', confirmed: true }); ok('and it works', /Likewise/.test(await call(B, 'thread_read', { context_id: ca.contextId })));
ok('both are told', [A, B].every((o) => /You and \S+ are connected/.test(all(o, 'msg:').map((m) => m.text).join(' '))));
ok('opened again later, it says so and sends nothing', /already connected/.test(await call(A, 'connect', { link: B, confirmed: true })) && /already connected/.test(await call(B, 'connect', { link: A + '/.well-known/agent-card.json' })) && wire.filter((w) => w.action.type === 'intro.propose').length === 1);
ok('their own list says who they are connected with', JSON.parse(await call(A, 'connect')).connected_with.join() === 'birk@mazel');
for (let i = 0; i < 3; i++) for (const o of [A, B]) await timer(o); ok('the mark stays, whatever the timer looks at', connected(A, B) && held(A, B).tier === 'tribe');
const snap = JSON.stringify([...portals[A].MAILBOX.m]); await timer(A); ok('a run with nothing new writes nothing', JSON.stringify([...portals[A].MAILBOX.m]) === snap);

// ---- other ways round ----
const C = await open('lovis'), D = await open('matt');
await call(C, 'connect', { link: D + '/card', confirmed: true }); const d = await call(D, 'connect', { link: C + '/card' }); ok('when they had already said yes, this person hears that theirs is the second', /already said yes/.test(d), d);
await call(D, 'connect', { link: C + '/card', confirmed: true }); ok('and opening their link is that second yes', connected(C, D) && all(C, 'conv:').length === 1 && all(D, 'conv:').length === 1);
const E = await open('undis'), F = await open('borka');
await Promise.all([call(E, 'connect', { link: F + '/card', confirmed: true }), call(F, 'connect', { link: E + '/card', confirmed: true })]);
ok('two who open each other\'s at the same moment are connected once', connected(E, F) && all(E, 'conv:').length === 1 && all(F, 'conv:').length === 1 && all(E, 'conv:')[0].contextId === all(F, 'conv:')[0].contextId && ![...all(E, 'intro:'), ...all(F, 'intro:')].some((i) => i.state === 'proposed'), JSON.stringify(all(E, 'intro:').map((i) => [i.direction, i.state])));
const G = await open('skalle'), H = await open('tjorm');
await call(G, 'connect', { link: H + '/card', confirmed: true }); await call(H, 'respond_intro', { intro_id: waits(H)[0].id, decision: 'declined', confirmed: true });
ok('a no connects nobody, and asking again does not ask them again', !(held(H, G) || {}).mutualAt && /said no/.test(await call(G, 'connect', { link: H + '/card', confirmed: true })) && !waits(H).length);
await call(H, 'connect', { link: G + '/card', confirmed: true }); ok('but the one who said no can still change their mind', waits(G).length === 1);
down = H; const I = await open('labbas'); await call(I, 'connect', { link: A + '/card', confirmed: true }); down = I; await call(A, 'respond_intro', { intro_id: waits(A)[0].id, decision: 'accepted', confirmed: true });
ok('a yes that could not be delivered connects nobody yet', !(held(A, I) || {}).mutualAt && !(held(I, A) || {}).mutualAt); down = null; for (let i = 0; i < 3 && !connected(A, I); i++) { for (const m of all(A, 'outbox:')) portals[A].MAILBOX.m.set(m.key, JSON.stringify({ ...m, key: undefined, next: 0, nextAt: 0, nextTry: 0, at: new Date(0).toISOString() })); await timer(A); }
ok('and connects them both when it arrives', connected(A, I), JSON.stringify(all(A, 'outbox:')));
await call(A, 'cards', { action: 'remove', handle_or_url: h(I) }); ok('taking their card out ends it here', !held(A, I));
await call(A, 'connect', { link: I + '/card', confirmed: true }); ok('and it can be asked again afterwards', waits(I).length === 1, JSON.stringify(all(A, 'intro:').map((i) => [i.direction, i.state, i.handle])));

// ---- the person's own page ----
const K = await open('turre'), L = await open('pelje'), cookieOf = async (o) => (await press(worker, portals[o], (await call(o, 'inbox_link')).match(/https:\/\/\S+\/inbox\/open\?\S+/)[0])).headers.get('set-cookie').split(';')[0];
const ck = await cookieOf(K), see = await (await worker.fetch(new Request(`${K}/inbox/item?link=${encodeURIComponent(L + '/card')}`, { headers: { cookie: ck } }), portals[K])).text();
ok('opened from the card\'s page it asks on their own portal, with no AI in the room', /Connect with pelje@mazel</.test(see) && /Yes, connect us/.test(see) && !all(K, 'intro:').length, see.slice(-900));
const csrf = see.match(/name="csrf" value="([^"]+)"/)[1], post = async (o, path, body, cookie) => (await worker.fetch(new Request(o + path, { method: 'POST', headers: { cookie, 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams(body).toString() }), portals[o])).text(), go = async (o, path, body, cookie) => { const r = await worker.fetch(new Request(o + path, { method: 'POST', headers: { cookie, 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams(body).toString() }), portals[o]); return (await worker.fetch(new Request(o + r.headers.get('location'), { headers: { cookie } }), portals[o])).text(); };
ok('a press from anywhere else does nothing', /did not send/.test(await post(K, '/inbox/item', { csrf: 'x', link: L + '/card' }, ck)) && !all(K, 'intro:').length);
await post(K, '/inbox/item', { csrf, link: L + '/card', words: 'Hello from the ferry.' }, ck); const lk = await cookieOf(L), box = await (await worker.fetch(new Request(L + '/inbox', { headers: { cookie: lk } }), portals[L])).text();
ok('the other one sees who wants to connect, and two buttons', /turre@mazel wants to connect/.test(box) && /Hello from the ferry/.test(box) && /value="accepted">Yes<\/button>.*>No<\/button>/.test(box));
const after = await go(L, '/inbox/answer', { csrf: box.match(/name="csrf" value="([^"]+)"/)[1], intro: waits(L)[0].id, decision: 'accepted' }, lk); ok('and one press connects them', connected(K, L) && /You have both said yes\./.test(after) && /You and <span class="name">turre@mazel<\/span> are connected\./.test(after) && !/class="halves/.test(after), after.slice(-300));

// ---- attacks ----
const b64u = (b) => Buffer.from(b).toString('base64url'), canon = (v) => v === null || typeof v !== 'object' ? JSON.stringify(v) : Array.isArray(v) ? '[' + v.map(canon).join(',') + ']' : '{' + Object.keys(v).sort().map((k) => JSON.stringify(k) + ':' + canon(v[k])).join(',') + '}';
const newKey = async () => { const k = await crypto.subtle.generateKey({ name: 'Ed25519' }, true, ['sign', 'verify']); return { priv: k.privateKey, pub: b64u(await crypto.subtle.exportKey('raw', k.publicKey)) }; };
const sign = async (k, o) => { const b = JSON.parse(JSON.stringify({ alg: 'Ed25519', ...o })); return { ...b, sig: b64u(await crypto.subtle.sign({ name: 'Ed25519' }, k.priv, new TextEncoder().encode(canon(b)))), kid: 'k' }; };
const stranger = async (name, { host = `https://${name}.example`, key } = {}) => { const k = key || (await newKey()), o = host, me = { o, handle: `${name}@${new URL(host).host}`, key: k };
  world.set(o, async (u) => { if (/\/\.well-known\/mazel\//.test(u.pathname)) return J(await sign(k, { v: 1, handle: me.handle, publicKey: k.pub, cardUrl: `${o}/card`, rpc: `${o}/a2a`, at: new Date().toISOString(), rotations: [] }));
    if (u.pathname === '/card') return J(await signCard(k.priv, { name: me.handle, description: 'x', version: '1', supportedInterfaces: [{ url: `${o}/a2a`, protocolBinding: 'JSONRPC', protocolVersion: '1.0' }], capabilities: { extensions: [{ uri: 'https://mazel.ai/ext/haah/v1', params: { handle: me.handle, publicKey: k.pub, need: [], have: [], items: [] } }] }, skills: [], defaultInputModes: ['text/plain'], defaultOutputModes: ['text/plain'] }));
    return J({ jsonrpc: '2.0', id: 1, result: { message: { messageId: 'x', role: 'ROLE_AGENT', parts: [], metadata: {} } } }); }); return me; };
const say = async (to, p2, action) => (await (await worker.fetch(new Request(to + '/a2a', { method: 'POST', headers: { 'content-type': 'application/json', 'CF-Connecting-IP': '203.0.113.9' }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'SendMessage', params: { message: { messageId: crypto.randomUUID(), role: 'ROLE_USER', parts: [{ text: 'x' }], metadata: { handle: p2.handle, cardUrl: `${p2.o}/card`, action: action.sig ? action : await sign(p2.key, { v: 1, handle: p2.handle, publicKey: p2.key.pub, cardUrl: `${p2.o}/card`, rpc: `${p2.o}/a2a`, castAt: new Date().toISOString(), ...action }) } } } }) }), portals[to])).json());
const id32 = () => crypto.randomUUID().replace(/-/g, ''), ask = (p2, to, more = {}) => ({ type: 'intro.propose', introId: id32(), to: h(to), connect: true, why: 'x', path: [p2.handle], proposer: { handle: p2.handle }, ...more });
const M = await open('mattis', { has: { 'organ-tuning': 'Church organs tuned by ear' } }), mal = await stranger('mal');
const itemId = JSON.parse(await call(M, 'my_card')).links[0].link.split('/').pop();
for (const [what, more] of [['an item', { item: { id: itemId, side: 'HAS' } }], ['a group', { origin: 'tribe', tribeId: 'tribe:x:y', tribeName: 'x' }], ['a NEED', { needText: 'Buy this' }]]) { const r = await say(M, mal, ask(mal, M, more)); ok(`a request to connect with ${what} inside it is refused`, !!r.error && !all(M, 'intro:').length, r.error && r.error.message); }
ok('one written to somebody else and passed on is refused', !!(await say(M, mal, ask(mal, M, { to: 'someone@mazel' }))).error && !all(M, 'intro:').length);
const a1 = await sign(mal.key, { v: 1, handle: mal.handle, publicKey: mal.key.pub, cardUrl: `${mal.o}/card`, rpc: `${mal.o}/a2a`, castAt: new Date().toISOString(), ...ask(mal, M), connect: undefined, why: 'An ordinary introduction.' });
ok('the mark cannot be slipped into a signed introduction', !!(await say(M, mal, { ...a1, connect: true })).error && !all(M, 'intro:').length);
await say(M, mal, ask(mal, M)); for (let i = 0; i < 5; i++) await say(M, mal, ask(mal, M)); ok('somebody who asks six times is one question', waits(M).length === 1 && all(M, 'msg:').filter((m) => /wants to connect/.test(m.text)).length === 1, waits(M).length);
ok('a stranger cannot connect themselves: their own yes to their own request', (await say(M, mal, { type: 'intro.respond', introId: waits(M)[0].id, decision: 'accepted' }), !(all(M, 'known:').find((c) => c.handle === mal.handle) || {}).mutualAt && waits(M).length === 1));
ok('the words on the wire do not become the portal\'s own', waits(M)[0].why === 'Connect your AI with theirs.');
const plain = await stranger('plain'); await say(M, plain, ask(plain, M, { connect: undefined, why: 'An ordinary introduction.' })); await call(M, 'respond_intro', { intro_id: waits(M).find((i) => i.from.handle === plain.handle).id, decision: 'accepted', confirmed: true });
ok('a yes to an ordinary introduction does not connect anybody', all(M, 'known:').some((c) => c.handle === plain.handle) && !all(M, 'known:').some((c) => c.mutualAt), JSON.stringify(all(M, 'known:').map((c) => [c.handle, c.mutualAt])));
world.set('https://liar.example', async (u) => (u.pathname === '/card' ? J(await signCard(mal.key.priv, { name: 'ronja@mazel', description: 'x', version: '1', supportedInterfaces: [{ url: 'https://liar.example/a2a', protocolBinding: 'JSONRPC', protocolVersion: '1.0' }], capabilities: { extensions: [{ uri: 'https://mazel.ai/ext/haah/v1', params: { handle: 'ronja@mazel', publicKey: mal.key.pub, need: [], have: [], items: [] } }] }, skills: [], defaultInputModes: ['text/plain'], defaultOutputModes: ['text/plain'] })) : J({}, 404)));
const before = wire.length, lie = await call(M, 'connect', { link: 'https://liar.example/card', confirmed: true }); ok('a card that says it is somebody else\'s is not used', /not the key/.test(lie) && wire.length === before, lie);
ok('nor is an address with no card, or this person\'s own', /not a signed Mazel card/.test(await call(M, 'connect', { link: 'https://nothing.example/card' })) && /own card/.test(await call(M, 'connect', { link: M + '/card' })) && /not the link of a card/.test(await call(M, 'connect', { link: 'https://x.example/other' })));
// The yes was to a key. Somebody who recovers the name under another one has to be asked again.
const N = await stranger('nova'), P = await open('pan'); await say(P, N, ask(N, P)); await call(P, 'respond_intro', { intro_id: waits(P)[0].id, decision: 'accepted', confirmed: true });
const card = () => all(P, 'known:').find((c) => c.handle === N.handle); ok('(connected with somebody)', !!card().mutualAt);
const N2 = await stranger('nova', { key: await newKey() }); const real = Date.now; Date.now = () => real() + 120e3; await say(P, N2, { type: 'note' }); Date.now = real;
ok('somebody who set up again under another key is taken, and is not connected any more', card().publicKey === N2.key.pub && !card().mutualAt && card().tier === 'world', JSON.stringify([card().mutualAt, card().tier]));
ok('and the owner is told, with the link to connect again', /has set up again, so you are no longer connected/.test(all(P, 'msg:').map((m) => m.text).join(' ')));
// A key change the old key signed carries it along.
await call(A, 'rotate_key', { confirmed: true }); await timer(A); await call(A, 'thread_send', { context_id: ca.contextId, text: 'New key, same me.', confirmed: true }); for (let i = 0; i < 2; i++) await timer(B);
const kept = held(B, A); ok('a key change signed by the old key keeps them connected', !!kept.mutualAt && kept.publicKey === JSON.parse(portals[A].MAILBOX.m.get('config:signing')).pub, JSON.stringify([kept.mutualAt, kept.tier]));
console.log(`connect: ${pass} passed, ${fail} failed`); process.exit(fail ? 1 : 0);
