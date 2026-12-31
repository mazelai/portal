// How many calls to the outside one timer run makes. Workers Free allows fifty, and everything past
// the fiftieth fails. So a run has a cap below that, what does not fit waits for the next run, and
// this suite fails on ANY run over the cap. The portal here has everything waiting at once.
// Every person in here is invented. MAZEL_WORKER points the same load at another copy of the portal.
import { pathToFileURL } from 'node:url';
const worker = (await import(process.env.MAZEL_WORKER ? pathToFileURL(process.env.MAZEL_WORKER).href : '../src/index.js')).default;
const FREE = 50, CAP = 40, STORE = 1000;       // the plan's limit, ours, and the plan's limit on storage calls

let pass = 0, fail = 0; const facts = [];
const ok = (l, c, x = '') => { console.log((c ? 'PASS ' : 'FAIL ') + l + (x !== '' ? '  -> ' + String(x).replace(/\s+/g, ' ').slice(0, 220) : '')); c ? pass++ : fail++; };
import { signCard } from './_card.mjs';
const RealDate = Date; let shift = 0;
globalThis.Date = class extends RealDate { constructor(...a) { super(...(a.length ? a : [RealDate.now() + shift])); } static now() { return RealDate.now() + shift; } };
const b64u = (b) => Buffer.from(b).toString('base64url');
const canon = (v) => v === null || typeof v !== 'object' ? JSON.stringify(v) : Array.isArray(v) ? '[' + v.map(canon).join(',') + ']' : '{' + Object.keys(v).sort().map(k => JSON.stringify(k) + ':' + canon(v[k])).join(',') + '}';
const sha = async (...p) => Buffer.from(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(p.join('|')))).toString('hex').slice(0, 32);
const signed = async (k, b, o = { ...b, alg: 'Ed25519' }) => ({ ...o, sig: b64u(await crypto.subtle.sign({ name: 'Ed25519' }, k.privateKey, new TextEncoder().encode(canon(o)))), kid: 'k' });
const J = (o, s = 200) => new Response(JSON.stringify(o), { status: s, headers: { 'content-type': 'application/json' } });

const CRAFTS = ['barrel-making', 'copper-stills', 'peat-cutting', 'cork-presses', 'yeast-strains', 'oak-staves'];
const R = 'https://directory.calls.example', O = 'https://mazel.calls.example';
async function person(name, craft, side = 'have') {
  const k = await crypto.subtle.generateKey({ name: 'Ed25519' }, true, ['sign', 'verify']), origin = `https://mazel.${name}.example`, handle = `${name}@mazel`;
  const pub = b64u(await crypto.subtle.exportKey('raw', k.publicKey)), id = [...name].map(c => 'abcdefghijklmnopqrstuvwxyz234567'[c.charCodeAt(0) % 32]).join('').padEnd(12, 'a').slice(0, 12);
  const items = craft ? [{ side: side === 'have' ? 'HAS' : 'NEED', tag: craft, text: craft.replace('-', ' ') + ' done by hand', link: `${origin}/i/${id}` }] : [];
  const params = { handle, cardUrl: `${origin}/card`, need: side === 'need' && craft ? [craft] : [], have: side === 'have' && craft ? [craft] : [], glosses: {}, items, publicKey: pub };
  return { key: k, name, handle, origin, pub, rpc: `${origin}/a2a`, craft, side,
    record: await signed(k, { v: 1, handle, publicKey: pub, cardUrl: `${origin}/card`, rpc: `${origin}/a2a`, rotations: [], timestamp: new Date().toISOString() }),
    card: await signCard(k.privateKey, { name: handle, description: 'An invented person.', supportedInterfaces: [{ url: `${origin}/a2a`, protocolBinding: 'JSONRPC', protocolVersion: '1.0' }], capabilities: { extensions: [{ uri: 'https://mazel.ai/ext/haah/v1', params }] } }) };
}

// mode: up, down (nobody answers their door, so every door is looked up again), hop (everything redirects once)
async function load({ mode = 'up', replies = 30, yeses = 10, signatures = 5, held = 120, close = 40, strangers = 24, phones = 4, quiet = false, aliases = '' } = {}) {
  const m = new Map(); let store = 0; const puts = [];
  const KV = { get: async k => { store++; return Array.isArray(k) ? new Map(k.map(x => [x, m.get(x) ?? null])) : m.get(k) ?? null; }, put: async (k, v) => { store++; puts.push(k); m.set(k, v); }, delete: async k => { store++; m.delete(k); }, list: async ({ prefix }) => { store++; return { keys: [...m.keys()].filter(k => k.startsWith(prefix)).sort().map(name => ({ name })), list_complete: true }; } };
  const env = { HANDLE: 'owner@mazel', PERSONA: '', NEED: '', HAVE: '', INBOX_TOKEN: 't', MAILBOX: KV, DIRECTORY_URL: R, PORTAL_ORIGIN: O, ALIAS_HANDLES: aliases };
  const world = new Map(); let calls = [], counting = false, mode_ = 'up';
  const base = async (url, init) => {
    const u = new URL(url), body = init.body && typeof init.body === 'string' ? JSON.parse(init.body) : null;
    if (u.origin === O) return worker.fetch(new Request(url, init), env);
    if (mode_ === 'hop' && !u.searchParams.has('hop')) { u.searchParams.set('hop', '1'); return new Response('', { status: 307, headers: { location: u.href } }); }
    if (u.origin === R) {
      if (u.pathname === '/search') { const q = `${u.searchParams.get('q')} ${u.searchParams.get('tags')}`; return J({ results: [...world.values()].filter(p => p.stranger && p.craft && q.includes(p.craft)).slice(0, 10).map(p => ({ kind: p.side === 'have' ? 'card' : 'need', handle: p.handle, cardUrl: p.record.cardUrl, rpc: p.rpc, matched: [p.craft], score: 6, needText: p.side === 'need' ? p.craft.replace('-', ' ') : null, have: p.side === 'have' ? [p.craft] : [], glosses: {} })) }); }
      const w = u.pathname.match(/mazel\/(.+)\.json$/); if (w) return w[1] === 'owner' ? J({}, 404) : world.get(w[1]) ? J(world.get(w[1]).record) : J({}, 404);
      return J({ ok: true });
    }
    if (u.hostname === 'push.calls.example') return new Response('', { status: 201 });
    const p = world.get((u.hostname.match(/^mazel\.(.+)\.example$/) || [])[1]);
    if (!p) return J({}, 404);
    if (u.pathname === '/a2a') return mode_ === 'down' ? J({}, 503) : J({ jsonrpc: '2.0', id: body.id, result: { message: { messageId: 'x', role: 'ROLE_AGENT', parts: [{ text: 'ok' }], metadata: {} } } });
    return J(p.card);
  };
  globalThis.fetch = async (u, i = {}) => {
    let url = String(u instanceof Request ? u.url : u); const init = u instanceof Request ? { method: u.method, headers: u.headers, body: u.method === 'POST' ? await u.text() : undefined, redirect: u.redirect } : i;
    for (let hop = 0; ; hop++) {
      if (counting) { const b = init.body && typeof init.body === 'string' ? JSON.parse(init.body) : {}; const msg = ((b.params || {}).message || {}); const a = (msg.metadata || {}).action || {};
        const to = new URL(url); calls.push({ what: to.origin === R ? to.pathname.replace(/mazel\/.*/, 'mazel') + (b.kind ? ':' + b.kind : '') : to.hostname.startsWith('push') ? 'push' : a.type || (msg.messageId ? 'thread.message' : 'card'), to: to.hostname, need: b.kind === 'need' ? (b.needTags || [])[0] : undefined, hop: to.searchParams.has('hop'), id: msg.messageId }); }
      const r = await base(url, init);
      if (r.status >= 300 && r.status < 400 && init.redirect !== 'manual') { url = new URL(r.headers.get('location'), url).href; if (hop > 5) throw new Error('too many redirects'); continue; }
      return r;
    }
  };
  const call = async (name, args = {}) => (await (await worker.fetch(new Request(O + '/mcp', { method: 'POST', headers: { 'content-type': 'application/json', authorization: 'Bearer t' }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: args } }) }), env)).json()).result.content[0].text;
  const pulse = async () => { let p; await worker.scheduled({}, env, { waitUntil: x => { p = x; } }); return p; };
  const run = async () => { calls = []; store = 0; puts.length = 0; counting = true; await pulse(); counting = false; shift += 30 * 60e3; return { n: calls.length, calls: [...calls], store, puts: [...puts] }; };
  const now = new Date().toISOString(), ago = new Date(Date.now() - 3600e3).toISOString();

  // Set up with nobody to tell, then everything at once.
  await call('update_card', { persona: 'An invented owner.', add_need: CRAFTS, confirmed: true });
  if (!quiet) for (const c of CRAFTS) await call('find', { need_text: `someone who does ${c.replace('-', ' ')}`, tags: [c] });
  if (!quiet) { await call('update_card', { add_need: 'secret-recipe', need_visibility: 'matched-only', confirmed: true }); await call('find', { need_text: 'someone to take over a secret recipe', tags: ['secret-recipe'] }); }
  const all = [];
  for (let i = 0; i < held; i++) { const p = await person(`held${i}`, null); all.push(p); world.set(p.name, p);
    m.set('known:' + await sha('known', p.handle), JSON.stringify({ id: await sha('known', p.handle), url: p.record.cardUrl, handle: p.handle, description: 'An invented person.', rpc: p.rpc, publicKey: p.pub, need: [], have: [], items: [], glosses: {}, tier: 'tribe', ...(i < close ? { tierByHand: 'tribe' } : {}), fetchedAt: now })); }
  for (let i = 0; i < strangers; i++) { const p = await person(`far${i}`, CRAFTS[i % CRAFTS.length]); p.stranger = true; world.set(p.name, p); }
  const conv = async (i, p) => { const contextId = await sha('conv', i), messageId = `reply-${i}`, message = { messageId, contextId, role: 'ROLE_USER', parts: [{ text: 'A reply' }], metadata: { haah: { author: 'human', from: 'owner@mazel', at: ago, sig: 'x', kid: 'k' } } };
    m.set('conv:' + contextId, JSON.stringify({ contextId, participants: [{ handle: 'owner@mazel', me: true }, { handle: p.handle, publicKey: p.pub, rpc: p.rpc, me: false }], origin: { kind: 'intro', introId: contextId }, state: 'live', blocked: false, humans: true, firstWriter: p.handle, seq: 1, created: now, timers: {}, pending: null, lastHumanOut: ago, lastHumanIn: ago }));
    m.set('outbox:' + await sha('out', i), JSON.stringify({ id: await sha('out', i), contextId, to: p.handle, messageId, message, attempts: 1, firstAt: ago, nextAt: ago })); };
  for (let i = 0; i < replies; i++) await conv(i, all[i % all.length]);
  for (let i = 0; i < yeses; i++) { const id = await sha('yes', i), p = all[(replies + i) % all.length];
    m.set('outbox:' + id, JSON.stringify({ id, kind: 'action', to: p.handle, text: 'yes', action: { type: 'intro.respond', introId: id, decision: 'accepted', sig: 'old' }, introId: id, what: 'intro.respond', attempts: 1, firstAt: ago, nextAt: ago }));
    m.set('intro:' + id, JSON.stringify({ id, direction: 'received', from: { handle: p.handle, publicKey: p.pub }, verified: true, state: 'proposed', queued: true, contextId: await sha('yconv', i), needText: 'x', needTags: [], matchedTags: [], created: ago })); }
  const me = JSON.parse(m.get('config:signing')).pub;
  for (let i = 0; i < signatures; i++) { const id = await sha('sign', i), p = all[(replies + yeses + i) % all.length];
    m.set('intro:' + id, JSON.stringify({ id, direction: 'sent', handle: p.handle, publicKey: p.pub, state: 'connected', needTags: [], matchedTags: [], created: ago }));
    m.set('outcome:' + id, JSON.stringify({ key: id, introId: id, state: 'connected', history: [{ state: 'connected', at: ago }], created: ago, updated: ago, record: { body: { v: 1, type: 'outcome', id, need: 'x', has: 'y', keys: [me, p.pub].sort(), at: ago }, signatures: { [me]: 'x' } } }));
    m.set('osign:' + id, ago); }
  for (let i = 0; i < phones; i++) m.set('push:p' + i, JSON.stringify({ endpoint: `https://push.calls.example/p${i}`, keys: {} }));
  if (!quiet) await call('contacts', { action: 'note', people: [0, 1, 2].map(i => ({ name: `Invented Person ${i}`, org: `firm${i}.example`, have: [`glass-${i}-blowing`], role: 'Glass', witnesses: ['calendar'], small_meetings: 9, threads_sent: 22, threads_replied: 20, deals: 3, best_stage: 'closed-won', needs: [{ kind: 'goal', tags: [`glass-${(i + 1) % 3}-blowing`], need: `glass-${(i + 1) % 3}-blowing for a chapel`, source: 'a call', date: '2026-10-30' }] })) });
  // The directory could not be reached while all this was put in, so the timer has that to do as well.
  for (const k of ['config:card-cast', 'config:needs-posted']) m.delete(k);
  mode_ = mode;
  const count_ = async (f) => { calls = []; store = 0; counting = true; const said = await f(); counting = false; return { n: calls.length, calls: [...calls], store, said }; };
  // A signed message from one of the people out there, the way their portal would send it.
  const from = async (p, action) => { const a = await signed(p.key, { v: 1, handle: p.handle, publicKey: p.pub, cardUrl: p.record.cardUrl, rpc: p.rpc, castAt: new Date().toISOString(), ...action });
    return (await worker.fetch(new Request(O + '/a2a', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'SendMessage', params: { message: { messageId: crypto.randomUUID(), role: 'ROLE_USER', parts: [{ text: 'hello' }], metadata: { handle: p.handle, action: a } } } }) }), env)).json(); };
  const group = async (organizer, members) => { const id = 'tribe:calls'; m.set('entity:' + id, JSON.stringify({ id, kind: 'tribe', name: 'An invented group', key: 'calls', organizer }));
    for (const h of members) { const e = await sha('edge', h, 'member_of', id); m.set('edge:' + e, JSON.stringify({ id: e, from: h, type: 'member_of', to: id, witnesses: [], tier: 'tribe', since: now, until: null })); } return id; };
  return { m, env, count: count_, from, group, all, world, me, run, call, world, set mode(v) { mode_ = v; }, has: (p) => [...m.keys()].filter(k => k.startsWith(p)) };
}
const tally = (calls) => Object.entries(calls.reduce((o, c) => (o[c.what] = (o[c.what] || 0) + 1, o), {})).sort((a, b) => b[1] - a[1]).map(([k, n]) => `${k} ${n}`).join(', ');

const PART = { 'thread.message': 1, 'intro.respond': 1, 'outcome.sign': 1, '/cast:need': 2, 'need.offer': 2, 'find.blind': 2, 'item.answer': 3, 'thread.open': 4, push: 5 };
const hours = (runs) => `${runs} run${runs === 1 ? '' : 's'}, ${runs / 2} hour${runs === 2 ? '' : 's'}`;
const count = (calls, what) => calls.filter(c => c.what === what && !c.hop).length;

for (const mode of ['up', 'down', 'hop']) {
  const w = await load({ mode }), runs = []; const until = {}; const mark = (k, c) => { if (until[k] === undefined && c) until[k] = runs.length; };
  const before = new Map(w.has('outbox:').map(k => [k, w.m.get(k)]));
  for (let i = 0; i < 110; i++) {
    const r = await w.run(); runs.push(r);
    if (!i) { r.left = w.has('outbox:').filter(k => before.has(k)); r.untouched = r.left.filter(k => w.m.get(k) === before.get(k)).length; }
    mark('replies', !w.has('outbox:').length); mark('signatures', runs.reduce((n, x) => n + count(x.calls, 'outcome.sign'), 0) >= 5);
    mark('offers', JSON.parse(w.m.get(w.has('thread:').find(k => /barrel/.test(w.m.get(k))))) && w.has('thread:').map(k => JSON.parse(w.m.get(k))).filter(t => !/secret/.test(t.need_text)).every(t => (t.offeredTo || []).length >= 120));
    mark('held back', w.has('thread:').map(k => JSON.parse(w.m.get(k))).filter(t => /secret/.test(t.need_text)).every(t => t.blindCastAt));
    mark('answers', runs.reduce((n, x) => n + count(x.calls, 'item.answer'), 0) > 0);
  }
  const top = runs.reduce((a, b) => (b.n > a.n ? b : a)), all = runs.flatMap(r => r.calls), worstStore = Math.max(...runs.map(r => r.store));
  ok(`${mode}: none of 110 runs makes more than ${CAP} outside calls, redirects counted`, top.n <= CAP, `worst ${top.n}: ${tally(top.calls)}`);
  ok(`${mode}: nor more than ${STORE} storage calls`, worstStore <= STORE, `worst ${worstStore}`);
  facts.push(`${mode}: worst ${top.n} outside, ${worstStore} storage; done after: ${Object.entries(until).map(([k, n]) => `${k} ${hours(n)}`).join('; ')}`);
  if (mode !== 'down') ok(`${mode}: a long queue of NEEDS does not shut out answering others`, until.answers <= 12, hours(until.answers));
  if (mode === 'up') {
    const part = runs[0].calls.map(c => PART[c.what]).filter(Boolean);
    ok('replies and yeses go first, then new NEEDS, then answers to others, then looking again, then the phones', part.every((x, i) => !i || x >= part[i - 1]), part.join(''));
    ok('while a reply still waits, no NEED is offered round and nobody is answered', runs.every((r, i) => i || !r.left.length || !r.calls.some(c => ['need.offer', 'find.blind', 'item.answer', 'thread.open'].includes(c.what))), `${runs[0].left.length} still waiting after the first run`);
    ok('what a run had no room for is untouched: not tried, not counted as a failure', runs[0].left.length > 0 && runs[0].untouched === runs[0].left.length, `${runs[0].untouched} of ${runs[0].left.length}`);
  }
  if (mode !== 'down') {
    const replies = all.filter(c => c.what === 'thread.message' && !c.hop && (mode === 'up' || true)).map(c => c.id);
    ok(`${mode}: every reply arrives, and arrives once`, new Set(replies).size === 30 && replies.length === 30, `${replies.length} sent, ${new Set(replies).size} different`);
    ok(`${mode}: every yes arrives once and is settled`, count(all, 'intro.respond') === 10 && w.has('intro:').filter(k => JSON.parse(w.m.get(k)).direction === 'received').every(k => JSON.parse(w.m.get(k)).state === 'connected'), count(all, 'intro.respond'));
    const firstDay = runs.slice(0, until['held back']).flatMap(r => r.calls).filter(c => c.what === 'find.blind' && !c.hop).map(c => c.to);
    ok(`${mode}: a held-back NEED reaches each of the 40 chosen people once in its round`, firstDay.length === 40 && new Set(firstDay).size === 40, firstDay.length);
  } else ok('down: everything that could not be delivered is still waiting', w.has('outbox:').length === 40, w.has('outbox:').length);
}

// ---- more phones than a run has room for ----
{ const w = await load({ replies: 2, yeses: 1, signatures: 0, held: 5, close: 0, strangers: 0, phones: 70, quiet: true });
  const rung = []; let most = 0, runs = 0; for (; runs < 8; runs++) { const r = await w.run(); most = Math.max(most, r.n); rung.push(...r.calls.filter(c => c.what === 'push')); }
  ok('seventy phones: never over the cap, each rings once, and the rest of them ring on the next run', most <= CAP && rung.length === 70, `${rung.length} rings, worst run ${most}`); }

// ---- one bad record ----
{ const w = await load({ replies: 3, yeses: 2, signatures: 0, held: 5, close: 0, strangers: 0, phones: 0, quiet: true });
  for (const k of w.has('intro:')) { const i = JSON.parse(w.m.get(k)); if (i.direction === 'received') { delete i.contextId; w.m.set(k, JSON.stringify(i)); break; } }
  const r = await w.run(), r2 = await w.run();
  ok('one broken record does not stop the rest of the run', count(r.calls, 'thread.message') === 3 && count(r.calls, 'intro.respond') === 2 && count(r.calls, '/publish') === 1);
  ok('and the owner is told once a day, not every run', w.has('msg:').filter(k => /did not finish/.test(w.m.get(k))).length === 1); }

// ---- direct requests: what a person asks for, and what arrives from outside ----
// The same fifty, and the same cap. Each of these is the worst of its kind, in all three worlds, and
// what it had no room for has to be out by itself within a few runs of the timer.
for (const mode of ['up', 'down', 'hop']) {
  const none = { mode, replies: 0, yeses: 0, signatures: 0, close: 0 };
  const worst = [];
  const check = (what, r) => { worst.push([what, r]); ok(`${mode}: ${what}: at most ${CAP} outside calls, ${STORE} storage calls`, r.n <= CAP && r.store <= STORE, `${r.n} calls, ${r.store} storage: ${tally(r.calls)}`); };
  { const w = await load({ ...none, phones: 70, quiet: true });
    const r = await w.count(() => w.call('find', { need_text: 'someone who does barrel making', tags: ['barrel-making'] })); check('a find, 120 people held, strangers who fit, 70 phones', r);
    const found = JSON.parse(r.said).candidates || []; ok(`${mode}: and the person sees everyone found, told or not`, found.length >= 4, found.length);
    const opened = new Set(r.calls.filter(c => c.what === 'thread.open' && !c.hop).map(c => c.to)), rung = r.calls.filter(c => c.what === 'push' && !c.hop).length;
    let later = [], bells = 0; for (let i = 0; i < 5; i++) { const x = await w.run(); ok(`${mode}: run ${i + 1} after it stays under too`, x.n <= CAP, x.n); later.push(...x.calls.filter(c => c.what === 'thread.open' && !c.hop).map(c => c.to)); bells += x.calls.filter(c => c.what === 'push' && !c.hop).length; }
    if (mode !== 'down') ok(`${mode}: everyone found is told, by the request or by the timer, once`, new Set([...opened, ...later]).size === found.length && opened.size + later.length === found.length, `${opened.size} then ${later.length} of ${found.length}`);
    if (mode === 'up') ok('up: and all 70 phones ring', rung + bells >= 70, `${rung} then ${bells}`); }
  { const w = await load({ ...none, quiet: true });
    for (const c of CRAFTS) await w.call('update_card', { remove_need: c, confirmed: true });
    for (const c of CRAFTS) await w.call('find', { need_text: `someone who does ${c.replace('-', ' ')}`, tags: [c] });
    for (const c of CRAFTS) await w.call('update_card', { remove_need: c, confirmed: true });
    const r = await w.count(() => w.call('update_card', { add_need: CRAFTS, confirmed: true })); check('six NEEDS put on the card at once', r); if (mode === 'up') ok('up: and they go to the directory in that same request', r.calls.filter(c => c.what === '/cast:need').length >= 1, r.n);   // since 0.6.22: no question was waiting on them, so nothing is let go at the answer
    const asked = new Set(); const look = (x) => { for (const c of x.calls) if (c.what === '/cast:need' && !c.hop) asked.add(c.need); }; look(r); let runs = 0; while (asked.size < 6 && runs < 12) { const x = await w.run(); look(x); runs++; if (x.n > CAP) ok(`${mode}: a run after it`, false, x.n); }
    ok(`${mode}: and all six reach the directory`, asked.size === 6, `${asked.size}, after ${hours(runs)}`); }
  { const w = await load({ mode, close: 40 }); check('the timer, asked for by hand, with everything waiting', await w.count(() => w.call('pulse'))); }
  const top = worst.reduce((a, b) => (b[1].n > a[1].n ? b : a)); facts.push(`direct, ${mode}: worst ${top[1].n} outside calls (${top[0]}), ${Math.max(...worst.map(x => x[1].store))} storage`);
}
// No way round the meter: the only bare fetch in the portal is the one inside it.
{ const src = (await import('node:fs')).readFileSync(new URL('../src/index.js', import.meta.url), 'utf8');
  const bare = src.split('\n').filter(l => /(^|[^.\w])fetch\(/.test(l) && !/^\s*\/\//.test(l) && !/async fetch\(/.test(l) && !/'\/inbox\//.test(l));
  ok('every outside call in the portal goes through the meter', bare.length === 2 && bare.every(l => /if \(!meter\) return upTo\(await fetch\(url, init\), maxBytes\)|res = await upTo\(await fetch\(to, /.test(l)), bare.map(l => l.trim().slice(0, 80)).join(' | ')); }

// ---- nothing to do ----
{ const w = await load({ replies: 0, yeses: 0, signatures: 0, strangers: 0, quiet: true }); for (let i = 0; i < 6; i++) await w.run();
  let most = 0, wrote = 0; for (let i = 0; i < 6; i++) { const r = await w.run(); most = Math.max(most, r.n); wrote += r.puts.length; }
  ok('LOCK 13: a run with nothing new writes nothing and makes ten calls at most, one of them the look for a new version on one run a day', wrote === 0 && most <= 10, `${most} calls, ${wrote} writes`); facts.push(`nothing new: ${most} outside calls, ${wrote} writes`); }

// ---- the owner changes the card while a run is waiting on the network ----
// A run keeps the card it read so as not to read it fifty times. If it kept it across a wait, and
// then wrote the card back for a reason of its own, it would write over what the owner just said.
{ const m = new Map(), env = { HANDLE: 'owner@mazel', PERSONA: '', NEED: '', HAVE: '', INBOX_TOKEN: 't', DIRECTORY_URL: R, PORTAL_ORIGIN: O,
    MAILBOX: { get: async k => m.get(k) ?? null, put: async (k, v) => { m.set(k, v); }, delete: async k => { m.delete(k); }, list: async ({ prefix }) => ({ keys: [...m.keys()].filter(k => k.startsWith(prefix)).sort().map(name => ({ name })), list_complete: true }) } };
  const tool = async (name, args) => (await worker.fetch(new Request(O + '/mcp', { method: 'POST', headers: { 'content-type': 'application/json', authorization: 'Bearer t' }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: args } }) }), env)).text();
  globalThis.fetch = async () => J({ ok: true });
  await tool('update_card', { persona: 'Before.', add_have: 'peat-cutting', confirmed: true });
  const K = 'memory:card.md', old = new Date(Date.now() - 500 * 24 * 3600e3).toISOString().slice(0, 10);
  m.set(K, m.get(K).replace(/^(- \[public\] peat-cutting.*)$/m, (l) => `${l.replace(/ \(seen:[^)]*\)/, '')} (seen: ${old})`));
  // at every place a run can wait, in turn: the owner's change lands during that wait
  let lost = [], slid = 0, places = 0; const start = new Map(m);
  for (let at = 1; at <= 8; at++) { m.clear(); for (const [k, v] of start) m.set(k, v); let n = 0, done = false;
    globalThis.fetch = async (u) => { if (++n === at) { m.set(K, m.get(K).replace('Before.', 'After.')); done = true; } return J({ ok: true }); };
    let p; await worker.scheduled({}, env, { waitUntil: (x) => { p = x; } }); await p;
    if (!done) break; places++;
    if (!m.get(K).includes('After.')) lost.push(at); if (m.get(K) !== start.get(K).replace('Before.', 'After.')) slid++; }
  ok('a run never writes the card: an item stays as it is until its owner says otherwise', places > 0 && slid === 0, `${slid} of ${places}`);
  ok('what the owner changes while a run waits on the network is never written over', places > 0 && !lost.length, lost.length ? `lost when it landed in wait ${lost.join(', ')} of ${places}` : `${places} waits tried`); }

if (process.env.MEASURE) console.log('\n' + facts.join('\n'));
console.log(`\ncalls: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
