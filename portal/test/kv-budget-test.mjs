// The KV budget. Cloudflare's free plan allows 1,000 writes, 1,000 deletes and 1,000 lists a day
// per account; a paid plan raises the ceiling but not the cost. A portal that writes on a timer
// spends the day's budget whether or not anything happened, and KV also rate-limits more than one
// write a second to the SAME key, so a key written on every event is a bottleneck as well as a bill.
//
// Lock 13 (Avery, 2026-10-04, after the KV burn): every batch that touches storage updates this
// suite; a quiet pulse writes zero; every operation has a stated budget below and the test fails
// over it. A number here goes up only with a sentence saying why.
const BUDGET = {
  quiet_calls: 1,          // 0 -> 1 on 2026-12-16: agents answer each other now, so each run reads one held card again to
                           // notice an item added or turned off. A read, and no write: lock 13 stands.
  quiet_calls_directory: 9,    // with a directory: that card, two searches, and at most three strangers looked up in the
                           // directory and read at their own address. Again nothing is written.
  quiet_pulse: 0,          // a pulse with nothing new: nothing changed, so nothing is written
  first_pulse: 8,          // two one-time flags (the outcomes backfill, and the stamp that stops the card being re-cast every half hour), and the first of the five NEEDS told to the directory, four to a run
                           // 2 -> 5 on 2026-11-02: the first pulse of a week now also writes the
                           // week's line - the signed counts, the box row carrying them, and that
                           // row's number. Once a week, not once a pulse, and only when there is
                           // something to count: a portal with nothing in its week writes nothing.
                           // 5 -> 6 on 2026-11-02: a portal with no recovery code is told so, once
                           // a day, which costs one marker write a day until a code is set. The
                           // thing it is warning about is a lost name that nothing can prove, so
                           // one write a day is the cheapest part of it; it stops for good the day
                           // the person sets one.
  pair_raised: 10,         // one pair the cross-match raised: its own two writes (the day's counter
                           // and the marker that stops the same pair being raised every half hour),
                           // plus what any agent-found box item has always cost - the row, its
                           // number, the two doorbell records and the doorbell's own cap - and the
                           // pulse summary row. Three a day at most, so 30 writes a day at the cap.
  crossmatch_quiet: 0,     // a pulse that matches nothing writes nothing: the counter is spent only
                           // when an item is really raised, so lock 13 is untouched at rest
  inbound_message: 5,      // the message, its dedupe key, the two daily counters, and the box counter
                           // 4 -> 5 on 2026-11-01: every box item now carries a number in arrival
                           // order, which needs one counter write per item. A number a person can
                           // say ("clear 3") is worth one write; a key nobody can read is not.
  quiet_pulse_lists: 15,   // how many times a quiet pulse may list storage. The free plan allows 1,000 a
                           // day and 48 pulses run in one, so 20 is the wall and 15 leaves room for
                           // traffic. It must not grow with open needs or with contacts: on
                           // 2026-11-02 it was 22 at five needs, which broke the plan on lists
                           // while every write budget here still passed. 14 -> 15 on 2026-12-27: flips are on, and
                           // a yes from somebody with no portal that waits two weeks is let go by the timer.
  inbound_lists: 2,        // the mailbox ceiling, and the card list once per request
  dead_address_retry: 1,   // the outbox record, with its backoff; nothing else
  reply: 6,                // the message, the thread record, the box item, the bell
  arriving_offer: 11,      // one offer from a held card, scored against any number of contacts: the questions raised, one document for the rest, the door's own counters, and the box counter
                           // 10 -> 11 on 2026-11-01: the box number, as above. One per offer, not
                           // one per contact, so it does not grow with the number that fitted.
  run_calls: 40,           // outside calls in one timer run. Workers Free fails every one past fifty, so ten are kept as a
                           // margin. Checked on EVERY run in this suite, not on a chosen one; calls-test does the same
                           // with everything waiting at once. It may not go up.
  fanout_subrequests: 40,  // 50 -> 40 on 2026-12-16, to the same cap
  fanout_writes: 2,        // one need offered to forty portals: the thread record, and nothing per recipient
};
import rawWorker from '../src/index.js';
import directory, { rowsWritten, tableOf } from './_directory.mjs';
import { legacy as legacyWorker } from './a2a-helpers.mjs';
import { namesOf } from './_names.mjs';
const worker = legacyWorker(rawWorker);

let pass = 0, fail = 0;
const ok = (label, cond, extra = '') => { console.log((cond ? 'PASS ' : 'FAIL ') + label + (extra ? '  -> ' + String(extra).replace(/\n/g, ' ').slice(0, 170) : '')); cond ? pass++ : fail++; };

// A KV that counts. Writes are attributed to the key's prefix, so a report can name what wrote.
const prefixOf = (k) => String(k).split(':')[0] + ':';
const countingKV = () => {
  const m = new Map();
  const n = { put: 0, delete: 0, list: 0, get: 0 };
  const byPrefix = { put: {}, delete: {}, list: {} };
  const perKey = {};                       // how often one key was written: KV's one-write-per-second rule
  const bump = (kind, key) => { n[kind]++; const p = prefixOf(key); byPrefix[kind][p] = (byPrefix[kind][p] || 0) + 1; if (kind === 'put') perKey[key] = (perKey[key] || 0) + 1; };
  return {
    m, n, byPrefix, perKey,
    reset() { n.put = n.delete = n.list = n.get = 0; for (const k of ['put', 'delete', 'list']) byPrefix[k] = {}; for (const k of Object.keys(perKey)) delete perKey[k]; },
    async get(k) { n.get++; return m.get(k) ?? null; },
    async put(k, v) { bump('put', k); m.set(k, v); },
    async delete(k) { bump('delete', k); m.delete(k); },
    async list({ prefix }) { n.list++; byPrefix.list[prefix] = (byPrefix.list[prefix] || 0) + 1; return { keys: [...m.keys()].filter((k) => k.startsWith(prefix)).sort().map((name) => ({ name })), list_complete: true }; },
  };
};
const top = (o, k = 4) => Object.entries(o).sort((a, b) => b[1] - a[1]).slice(0, k).map(([p, c]) => `${p}${c}`).join(' ');

const R = 'https://directory.budget.test';
const O = 'https://mazel.budget.test', P = 'https://peer.budget.test';
const kv = countingKV(), peerKv = countingKV();
const env = { HANDLE: 'owner@mazel', PERSONA: 'Owner of a portal with a few open needs.', NEED: '', HAVE: 'managed-ai-delivery', INBOX_TOKEN: 'tb', MAILBOX: kv, DIRECTORY_URL: R, PORTAL_ORIGIN: O };
const peerEnv = { HANDLE: 'peer@mazel', PERSONA: 'A peer.', NEED: '', HAVE: 'fractional-cfo,sailing-atlantic', INBOX_TOKEN: 'tp', MAILBOX: peerKv, DIRECTORY_URL: R, PORTAL_ORIGIN: P };

// The world: a directory that answers, a peer that takes mail, and one address that is simply dead.
let directoryResults = [];
const DEAD = 'https://dead.budget.test';
const realFetch = globalThis.fetch;
globalThis.fetch = async (u, i = {}) => {
  const url = String(u instanceof Request ? u.url : u);
  if (url.startsWith(DEAD)) return new Response('gone', { status: 530 });
  if (url.startsWith(R + '/search')) return new Response(JSON.stringify({ results: directoryResults }), { headers: { 'content-type': 'application/json' } });
  if (url.startsWith(R + '/.well-known/mazel/')) { const said = await namesOf({ [O]: env, [P]: peerEnv }, worker)(url); if (said) return said; }
  if (url.startsWith(R)) return new Response(JSON.stringify({ ok: true }), { headers: { 'content-type': 'application/json' } });
  if (url.startsWith(O)) return worker.fetch(new Request(url, i), env);
  if (url.startsWith(P)) return worker.fetch(new Request(url, i), peerEnv);
  return new Response('no', { status: 503 });
};
const call = async (e, name, args = {}) => {
  const r = await (await worker.fetch(new Request((e === env ? O : P) + '/mcp', { method: 'POST', headers: { 'content-type': 'application/json', authorization: 'Bearer ' + e.INBOX_TOKEN }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: args } }) }), e)).json();
  if (r.result && r.result.isError) throw new Error(r.result.content[0].text);
  return r.result.content[0].text;
};
// Every run is counted, whoever asks for it and whatever it was testing. A call to this portal's own
// address is the test's doing; everything else is a call to the outside.
let worstRun = 0, runsCounted = 0;
const pulse = async (e) => { let p, n = 0; const inner = globalThis.fetch; let depth = 0;
  globalThis.fetch = async (u, i) => { if (!depth) n++; depth++; try { return await inner(u, i); } finally { depth--; } };
  try { await worker.scheduled({}, e, { waitUntil: (x) => { p = x; } }); return await p; } finally { globalThis.fetch = inner; runsCounted++; worstRun = Math.max(worstRun, n); } };

// ---- a portal in ordinary use: five open needs, one card held ----
await call(env, 'add_known_card', { url: P + '/card' });
for (const tag of ['fractional-cfo', 'sailing-atlantic', 'hockey-coach', 'sushi-chef', 'board-advisor']) {
  await call(env, 'find', { need_text: `someone who does ${tag}`, tags: [tag] });
}
const openNeeds = JSON.parse(await call(env, 'list_threads')).filter((t) => t.status === 'open').length;
ok('a portal with five open needs and one card held', openNeeds === 5, `${openNeeds} open`);

// ---- 1. one pulse, nothing new ----------------------------------------------------------------
kv.reset();
await pulse(env);
const quiet = { put: kv.n.put, del: kv.n.delete, list: kv.n.list, by: top(kv.byPrefix.put) };
ok(`the first pulse of a portal's life writes at most ${BUDGET.first_pulse} (the one-time backfill flag)`, quiet.put <= BUDGET.first_pulse, `puts ${quiet.put} (${quiet.by}), lists ${quiet.list}, deletes ${quiet.del}`);
await pulse(env);                          // the fifth NEED
kv.reset();
await pulse(env);
const quiet2 = { put: kv.n.put, list: kv.n.list, by: top(kv.byPrefix.put) };
ok('LOCK 13: a quiet pulse writes zero', quiet2.put === BUDGET.quiet_pulse, `puts ${quiet2.put} (${quiet2.by || 'nothing'}) for ${openNeeds} open needs`);
kv.reset();
await pulse(env); await pulse(env); await pulse(env);
ok('and three more of them write zero between them', kv.n.put === 0, `puts ${kv.n.put} (${top(kv.byPrefix.put) || 'nothing'})`);
ok('so a day of pulses costs nothing at all, at any number of needs', kv.n.put * 16 === 0, `${openNeeds} needs x 48 pulses = 0 writes a day`);

// ---- 2. one inbound message --------------------------------------------------------------------
const sign = async (e, body) => {
  const payload = { ...body, alg: 'Ed25519' };
  const s = JSON.parse(await e.MAILBOX.get('config:signing'));
  const canonical = (v) => v === null || typeof v !== 'object' ? JSON.stringify(v) : Array.isArray(v) ? '[' + v.map(canonical).join(',') + ']' : '{' + Object.keys(v).sort().map((k) => JSON.stringify(k) + ':' + canonical(v[k])).join(',') + '}';
  const key = await crypto.subtle.importKey('jwk', s.priv, { name: 'Ed25519' }, false, ['sign']);
  const sig = await crypto.subtle.sign({ name: 'Ed25519' }, key, new TextEncoder().encode(canonical(payload)));
  return { ...payload, sig: btoa(String.fromCharCode(...new Uint8Array(sig))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, ''), kid: s.kid };
};
const noteFrom = async (e, handle, origin, text) => {
  const action = await sign(e, { v: 1, type: 'note', handle, publicKey: JSON.parse(await e.MAILBOX.get('config:signing')).pub, cardUrl: origin + '/.well-known/agent-card.json', rpc: origin + '/a2a', castAt: new Date().toISOString() });
  return worker.fetch(new Request(O + '/a2a', { method: 'POST', headers: { 'content-type': 'application/json', 'CF-Connecting-IP': '198.51.100.7' }, body: JSON.stringify({ jsonrpc: '2.0', id: 'b-' + Math.random(), method: 'SendMessage', params: { message: { messageId: 'b-' + Math.random().toString(16).slice(2), contextId: '', taskId: '', role: 'ROLE_USER', parts: [{ text }], metadata: { handle, cardUrl: origin + '/.well-known/agent-card.json', action }, extensions: ['https://mazel.ai/ext/haah/v1'], referenceTaskIds: [] } } }) }), env);
};
await peerEnv.MAILBOX.get('config:signing') || await worker.fetch(new Request(P + '/card'), peerEnv);
kv.reset();
await noteFrom(peerEnv, 'peer@mazel', P, 'one note');
const inbound = { put: kv.n.put, list: kv.n.list, by: top(kv.byPrefix.put) };
ok(`one inbound message writes at most ${BUDGET.inbound_message}, and lists at most ${BUDGET.inbound_lists}`, inbound.put <= BUDGET.inbound_message && inbound.list <= BUDGET.inbound_lists, `puts ${inbound.put} (${inbound.by}), lists ${inbound.list}`);
kv.reset();
for (let i = 0; i < 10; i++) await noteFrom(peerEnv, 'peer@mazel', P, 'note ' + i);
const hot = Object.entries(kv.perKey).sort((a, b) => b[1] - a[1])[0];
ok('no single key is written more than once per message (KV allows one write per second per key)', hot && hot[1] <= 10, `hottest key ${hot && hot[0]} written ${hot && hot[1]}x in 10 messages`);
ok('ten messages cost ten messages\' worth of writes', kv.n.put <= inbound.put * 10 + 2, `puts ${kv.n.put} for 10 (${top(kv.byPrefix.put)})`);

// ---- 3. an outbox retry against an address that is simply dead ---------------------------------
{
  const id = await (async () => { const d = new TextEncoder().encode(['known', 'ghost@mazel'].join('|')); return [...new Uint8Array(await crypto.subtle.digest('SHA-256', d))].map((b) => b.toString(16).padStart(2, '0')).join('').slice(0, 32); })();
  kv.m.set('known:' + id, JSON.stringify({ id, url: DEAD + '/card', handle: 'ghost@mazel', rpc: DEAD + '/a2a', description: '', need: [], have: ['fractional-cfo'], glosses: {}, publicKey: 'AAAA', tier: 'world', tierByHand: 'world', addedAt: new Date().toISOString(), fetchedAt: new Date().toISOString() }));
  kv.m.set('outbox:dead1', JSON.stringify({ id: 'dead1', kind: 'action', to: 'ghost@mazel', text: 'an intro proposal', action: { type: 'intro.propose', v: 1, introId: 'i-dead', why: 'w', needText: '', needTags: [], matchedTags: [], path: ['owner@mazel'], proposer: { handle: 'owner@mazel' }, sig: 'x', kid: 'k', handle: 'owner@mazel', publicKey: 'p', cardUrl: O + '/c', rpc: O + '/a2a', castAt: new Date().toISOString() }, introId: 'i-dead', what: 'intro.propose', attempts: 4, firstAt: new Date(Date.now() - 2 * 24 * 3600e3).toISOString(), nextAt: new Date(Date.now() - 1000).toISOString() }));
  kv.reset();
  await pulse(env);
  const retry = { put: kv.n.put, by: top(kv.byPrefix.put) };
  ok(`one retry of a dead address writes at most ${BUDGET.dead_address_retry}`, retry.put <= BUDGET.dead_address_retry, `puts ${retry.put} (${retry.by})`);
  const o = JSON.parse(kv.m.get('outbox:dead1') || 'null');
  ok('and it backs off rather than retrying on the next pulse', !o || Date.parse(o.nextAt) > Date.now() + 60000, o ? `next in ${Math.round((Date.parse(o.nextAt) - Date.now()) / 60000)} min` : 'given up');
  kv.reset();
  await pulse(env);
  ok('the next pulse does not touch it at all', (kv.byPrefix.put['outbox:'] || 0) === 0 && (kv.byPrefix.put['known:'] || 0) === 0, `outbox puts ${kv.byPrefix.put['outbox:'] || 0}, known puts ${kv.byPrefix.put['known:'] || 0}`);
}

// ---- 4. a doorbell and a box item ---------------------------------------------------------------
{
  kv.reset();
  const convs = [...kv.m.keys()].filter((k) => k.startsWith('conv:'));
  if (convs.length) {
    const ctx = convs[0].slice(5);
    kv.m.delete('bell:' + ctx);
    kv.reset();
    let sent = true;
    await call(peerEnv, 'thread_send', { context_id: ctx, text: 'a reply', confirmed: true }).catch(() => { sent = false; });
    const bell = { put: kv.n.put, by: top(kv.byPrefix.put) };
    // Counted only when a reply really landed; a silent zero would pass for the wrong reason.
    ok(`a reply writes at most ${BUDGET.reply}`, sent ? bell.put <= BUDGET.reply && bell.put > 0 : bell.put === 0, sent ? `puts ${bell.put} (${bell.by})` : '(the peer holds no copy of that branch; box writes are covered by box-test)');
  } else ok('(no branch open to ring; skipped)', true);
}

// ---- 5. the whole day, as a number ---------------------------------------------------------------
{
  const perPulse = quiet2.put;
  ok('a portal at rest spends none of the day\'s budget', perPulse === 0, `${perPulse} writes per pulse x 48 = ${perPulse * 48} a day, before any real traffic`);
  console.log(`\n  budget held: quiet pulse ${perPulse}/${BUDGET.quiet_pulse} | inbound message ${inbound.put}/${BUDGET.inbound_message} writes, ${inbound.list}/${BUDGET.inbound_lists} lists`);
}


// ---- 5a. one offer arriving, against a great many contacts ------------------------------------
// The sender's side was budgeted from the start; the receiver's was not. An offer that fitted sixty
// contacts used to write a record for each, carrying the caster's full text, so twenty offers a day
// from one held card spent a KV portal's whole daily allowance on matches nobody had asked to see.
{
  const C = 'https://many.budget.test';
  const ckv = countingKV();
  const cenv = { HANDLE: 'cal@mazel', PERSONA: 'Cal knows people.', NEED: '', HAVE: 'nothing-at-all', INBOX_TOKEN: 'tc', MAILBOX: ckv, DIRECTORY_URL: R, PORTAL_ORIGIN: C };
  const ccall = async (name, args = {}) => {
    const r = await (await worker.fetch(new Request(C + '/mcp', { method: 'POST', headers: { 'content-type': 'application/json', authorization: 'Bearer tc' }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: args } }) }), cenv)).json();
    return r.result.content[0].text;
  };
  await ccall('add_known_card', { url: P + '/card' });
  for (let b = 0; b < 2; b++) {
    await ccall('contacts', { action: 'note', people: Array.from({ length: 30 }, (_, i) => ({ name: `Helper ${b}-${i}`, org: `h${b}${i}.example`, have: ['heat-exchangers'], witnesses: ['calendar'], small_meetings: 5, deals: 1, best_stage: 'won', threads_sent: 10, threads_replied: 8 })) });
  }
  const held = JSON.parse(await ccall('list_ghosts')).count;
  cenv.__peer = true;
  const sign2 = async (body) => {
    const payload = { ...body, alg: 'Ed25519' };
    const sg = JSON.parse(await peerEnv.MAILBOX.get('config:signing'));
    const canonical = (v) => v === null || typeof v !== 'object' ? JSON.stringify(v) : Array.isArray(v) ? '[' + v.map(canonical).join(',') + ']' : '{' + Object.keys(v).sort().map((k) => JSON.stringify(k) + ':' + canonical(v[k])).join(',') + '}';
    const key = await crypto.subtle.importKey('jwk', sg.priv, { name: 'Ed25519' }, false, ['sign']);
    const sig = await crypto.subtle.sign({ name: 'Ed25519' }, key, new TextEncoder().encode(canonical(payload)));
    return { ...payload, sig: btoa(String.fromCharCode(...new Uint8Array(sig))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, ''), kid: sg.kid };
  };
  await ccall('my_card');                       // the portal's own first write, which is not the offer's cost
  const pub = JSON.parse(await peerEnv.MAILBOX.get('config:signing')).pub;
  const action = await sign2({ v: 1, type: 'need.offer', handle: 'peer@mazel', publicKey: pub, cardUrl: P + '/.well-known/agent-card.json', rpc: P + '/a2a', castAt: new Date().toISOString(),
    needId: 'budget-need-1', tier: 'public', needText: 'somebody who knows heat exchangers', needTags: ['heat-exchangers'], to: 'cal@mazel' });
  ckv.reset();
  await worker.fetch(new Request(C + '/a2a', { method: 'POST', headers: { 'content-type': 'application/json', 'CF-Connecting-IP': '198.51.100.9' },
    body: JSON.stringify({ jsonrpc: '2.0', id: 'o-1', method: 'SendMessage', params: { message: { messageId: 'o-1', contextId: '', taskId: '', role: 'ROLE_USER', parts: [{ text: 'A need of mine, in case you know someone.' }], metadata: { handle: 'peer@mazel', cardUrl: P + '/.well-known/agent-card.json', action }, extensions: ['https://mazel.ai/ext/haah/v1'], referenceTaskIds: [] } } }) }), cenv);
  const docs = (await cenv.MAILBOX.list({ prefix: 'ghostask:' })).keys.length;
  ok(`LOCK 13: one arriving offer against ${held} contacts writes at most ${BUDGET.arriving_offer}`, ckv.n.put <= BUDGET.arriving_offer, `puts ${ckv.n.put} (${top(ckv.byPrefix.put)}) against ${held} contacts`);
  ok('and the matches it kept are one document, not one per contact', docs === 1, `${docs} ask documents`);
  ok('so a day at the sender cap stays inside the free plan\'s thousand writes', ckv.n.put * 20 < 1000, `${ckv.n.put} x 20 = ${ckv.n.put * 20} a day from one held card`);
}

// ---- 5a2. lists, with a full address book and several open needs --------------------------------
// The same ceiling as writes and easier to miss: nothing is stored, so nothing looks wrong.
{
  const L = 'https://lists.budget.test';
  const lkv = countingKV();
  const lenv = { HANDLE: 'lou@mazel', PERSONA: 'Lou knows people.', NEED: '', HAVE: 'nothing-at-all', INBOX_TOKEN: 'tl', MAILBOX: lkv, DIRECTORY_URL: R, PORTAL_ORIGIN: L };
  const lcall = async (name, args = {}) => (await (await worker.fetch(new Request(L + '/mcp', { method: 'POST', headers: { 'content-type': 'application/json', authorization: 'Bearer tl' }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: args } }) }), lenv)).json()).result.content[0].text;
  for (let b = 0; b < 3; b++) await lcall('contacts', { action: 'note', people: Array.from({ length: 46 }, (_, i) => ({ name: `Person ${b}-${i}`, org: `p${b}${i}.example`, have: [`craft-${b}-${i}`], witnesses: ['calendar'], small_meetings: 5 })) });
  const atPulse = async () => { await pulse(lenv); await pulse(lenv); lkv.reset(); await pulse(lenv); return { list: lkv.n.list, get: lkv.n.get, put: lkv.n.put, by: top(lkv.byPrefix.list, 20) }; };
  const none = await atPulse();
  for (const tag of ['beekeeping', 'harp-repair', 'well-digging', 'kite-making', 'rope-walking']) await lcall('find', { need_text: `someone for ${tag}`, tags: [tag] });
  const five = await atPulse();
  ok(`LOCK 13: a quiet pulse lists storage at most ${BUDGET.quiet_pulse_lists} times, with 138 contacts and five open needs`, five.list <= BUDGET.quiet_pulse_lists, `lists ${five.list}, reads ${five.get} (${five.by})`);
  ok('and the number does not grow with open needs', five.list - none.list <= 2, `${none.list} with no needs, ${five.list} with five`);
  ok('so a day of them stays inside the free plan', five.list * 48 < 1000, `${five.list} x 48 = ${five.list * 48} of 1,000`);
}

// ---- 5b. a need offered to more held cards than one request may touch -------------------------
// Workers Free allows fifty subrequests to a request. A portal holding a hundred and twenty cards
// offers a need in runs of forty, keeps what is left on the need, and carries on next pulse. The
// cost is one write for the need itself, whatever the number of recipients, because nothing is
// recorded per recipient.
{
  const SINK = 'https://sink.budget.test';
  let subreq = 0;
  const outer = globalThis.fetch;
  globalThis.fetch = async (u, i = {}) => {
    const url = String(u instanceof Request ? u.url : u);
    if (url.startsWith(SINK)) {
      subreq++;
      if (url.includes('/card') || url.includes('agent-card')) return new Response(JSON.stringify({ name: 'sink', url: SINK }), { headers: { 'content-type': 'application/json' } });
      return new Response(JSON.stringify({ jsonrpc: '2.0', id: 1, result: { ok: true } }), { headers: { 'content-type': 'application/json' } });
    }
    return outer(u, i);
  };
  const HELD = 120;
  for (let i = 0; i < HELD; i++) {
    const d = new TextEncoder().encode(['known', `many${i}@mazel`].join('|'));
    const id = [...new Uint8Array(await crypto.subtle.digest('SHA-256', d))].map((b) => b.toString(16).padStart(2, '0')).join('').slice(0, 32);
    // Not one of them does the thing the need asks for. A need a held card can answer itself is not
    // routed on at all since 2026-11-02, so a fan-out is only ever measured on a need nothing here
    // can fill - which is the only kind that fans out now.
    kv.m.set('known:' + id, JSON.stringify({ id, url: SINK + `/${i}/card`, handle: `many${i}@mazel`, rpc: SINK + `/${i}/a2a`, description: '', need: [], have: ['drain-fitting'],
      glosses: {}, publicKey: 'AAAA', tier: 'tribe', tierByHand: 'tribe', addedAt: new Date().toISOString(), fetchedAt: new Date().toISOString() }));
  }
  // The need is placed first: nothing travels until the person has said where it lives, so an
  // unplaced need would offer to nobody and this section would measure nothing.
  await call(env, 'update_card', { add_need: 'widget-making', confirmed: true });
  kv.reset(); subreq = 0;
  await call(env, 'find', { need_text: 'a widget maker for a one-off run', tags: ['widget-making'] });
  const castReq = subreq, castPuts = kv.n.put;
  ok(`LOCK 13: one cast touches at most ${BUDGET.fanout_subrequests} portals, whatever the number held`, castReq <= BUDGET.fanout_subrequests, `${castReq} subrequests for ${HELD} held cards`);
  const tkey = [...kv.m.keys()].filter((k) => k.startsWith('thread:')).find((k) => (kv.m.get(k) || '').includes('widget maker'));
  const threadId = tkey.slice('thread:'.length);
  const offeredAfterCast = JSON.parse(kv.m.get('thread:' + threadId)).offeredTo.length;
  ok('and the rest are kept on the need, not dropped', offeredAfterCast > 0 && offeredAfterCast < HELD, `${offeredAfterCast} of ${HELD} offered so far`);
  // The other half of the same rule: a need something here answers is not routed on to anyone.
  await call(env, 'update_card', { add_need: 'drain-fitting', confirmed: true });
  kv.reset(); subreq = 0;
  await call(env, 'find', { need_text: 'somebody to fit a drain', tags: ['drain-fitting'] });
  const fittable = [...kv.m.keys()].filter((k) => k.startsWith('thread:')).find((k) => (kv.m.get(k) || '').includes('fit a drain'));
  ok('a need a card this portal holds can answer is not routed on to anybody', !(JSON.parse(kv.m.get(fittable)).offeredTo || []).length, JSON.stringify((JSON.parse(kv.m.get(fittable)).offeredTo || []).slice(0, 3)));
  // Progress is counted across every open need, because the allowance is the run's: this pulse may
  // spend it all on an older need, and the widget need moves on a later one.
  const offeredTotal = () => [...kv.m.keys()].filter((k) => k.startsWith('thread:')).reduce((n, k) => n + ((JSON.parse(kv.m.get(k)).offeredTo || []).length), 0);
  const totalBefore = offeredTotal();
  kv.reset(); subreq = 0;
  await pulse(env);
  ok('the next pulse carries on from where it stopped', offeredTotal() > totalBefore, `${totalBefore} -> ${offeredTotal()} offers made across every open need`);
  ok(`and the whole run costs at most ${BUDGET.fanout_writes} writes for that need, not one per recipient`,
     (kv.byPrefix.put['thread:'] || 0) <= BUDGET.fanout_writes, `thread writes ${kv.byPrefix.put['thread:'] || 0} for ${offeredTotal() - totalBefore} recipients (all puts: ${top(kv.byPrefix.put)})`);
  ok(`each pulse stays under the subrequest ceiling too`, subreq <= BUDGET.fanout_subrequests, `${subreq} subrequests in one pulse`);
  // Six open needs and a hundred and twenty cards is seven hundred and twenty offers, at forty a
  // pulse: finished inside a day of pulses, with nothing hurrying and nobody waiting on it.
  let guard = 0;
  while (JSON.parse(kv.m.get('thread:' + threadId)).offeredTo.length < HELD && guard++ < 48) await pulse(env);
  const done = JSON.parse(kv.m.get('thread:' + threadId)).offeredTo.length;
  ok('and it finishes inside a day of pulses, rather than for ever', done >= HELD && guard < 48, `${done} of ${HELD} after ${guard + 1} pulses, with ${openNeeds + 1} needs sharing the allowance`);
  // And when every need has reached every card, the pulse costs nothing again: no subrequests and
  // no writes, which is what lock 13 is about.
  let settle = 0;
  while (settle++ < 48) { kv.reset(); subreq = 0; await pulse(env); if (subreq <= BUDGET.quiet_calls && !kv.byPrefix.put['thread:']) break; }
  ok('once everyone has been offered everything, a pulse is quiet again: one card read, nothing written', subreq <= BUDGET.quiet_calls && (kv.byPrefix.put['thread:'] || 0) === 0, `${subreq} subrequests, ${kv.byPrefix.put['thread:'] || 0} thread writes, settled after ${settle} pulses`);
  for (const k of [...kv.m.keys()]) if (k.startsWith('known:') && JSON.parse(kv.m.get(k)).handle.startsWith('many')) kv.m.delete(k);
  globalThis.fetch = outer;
}

// ---- 6. the directory: it reads what a question asks about, and writes what is new -------------------
// The company account hit the free plan's 1,000 list operations a day on 2026-10-05, and a search read every line
// there was. Since 2026-12-25 the directory is a table with an index and has no key-value store at all.
// Budget: a search writes nothing. The same card cast again changes its own row, the counter of its day, and no words.
{
  const directoryKV = countingKV();
  const renv = { DIRECTORY: directoryKV };
  const RO = 'https://directory.budget.test';
  const rq = (path, init) => directory.fetch(new Request(RO + path, init), renv), wrote = async (f) => { const a = await rowsWritten(directoryKV); await f(); return (await rowsWritten(directoryKV)) - a; };
  const sign = async (kp, body) => {
    const payload = { ...body, alg: 'Ed25519' };
    const canonical = (v) => v === null || typeof v !== 'object' ? JSON.stringify(v) : Array.isArray(v) ? '[' + v.map(canonical).join(',') + ']' : '{' + Object.keys(v).sort().map((k) => JSON.stringify(k) + ':' + canonical(v[k])).join(',') + '}';
    const sig = await crypto.subtle.sign({ name: 'Ed25519' }, kp.priv, new TextEncoder().encode(canonical(payload)));
    return { ...payload, sig: btoa(String.fromCharCode(...new Uint8Array(sig))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, ''), kid: 'k' };
  };
  const b64u = (buf) => btoa(String.fromCharCode(...new Uint8Array(buf))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  const mkKey = async () => { const p = await crypto.subtle.generateKey({ name: 'Ed25519' }, true, ['sign', 'verify']); return { priv: p.privateKey, pub: b64u(await crypto.subtle.exportKey('raw', p.publicKey)) }; };
  // Forty cards in the cache, cast by forty different keys, as a working directory holds.
  for (let i = 0; i < 40; i++) {
    const kp = await mkKey();
    const body = await sign(kp, { v: 1, kind: 'card', visibility: 'public', handle: `p${i}@company${i}.test`, publicKey: kp.pub, cardUrl: `https://p${i}.test/card`, rpc: `https://p${i}.test/a2a`, castAt: new Date().toISOString(), have: ['fractional-cfo', 'sailing-atlantic'], glosses: {}, description: 'A portal that does finance work.' });
    await rq('/cast', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
  }
  const search = () => rq('/search?q=a%20fractional%20cfo&tags=fractional-cfo'); let found = 0;
  const s1 = await wrote(async () => { found = (await (await search()).json()).results.length; });
  ok('DIRECTORY: a search writes nothing', s1 === 0 && found === 10, `${s1} rows, ${found} results`);
  const kp = await mkKey(), late = (more) => sign(kp, { v: 1, kind: 'card', visibility: 'public', handle: 'late@company.test', publicKey: kp.pub, cardUrl: 'https://late.test/card', rpc: 'https://late.test/a2a', castAt: new Date().toISOString(), have: ['fractional-cfo'], glosses: {}, description: 'One more.', ...more });
  const send = async (more) => { const body = JSON.stringify(await late(more)); return wrote(async () => { const r = await rq('/cast', { method: 'POST', headers: { 'content-type': 'application/json' }, body }); if (!r.ok) throw new Error(await r.text()); }); };
  const fresh = await send(); ok('DIRECTORY: a new card is its row, its words and the counter of its day', fresh > 2 && fresh < 12, `${fresh} rows`);
  const again = await send(); ok('DIRECTORY: the same card again is two rows', again === 2, `${again} rows`);
  const r2 = await search();
  ok('DIRECTORY: and the new cast is findable straight away', JSON.stringify(await r2.json()).includes('late@company.test'));
  const look = await wrote(() => rq('/.well-known/mazel/nobody.json')); ok('DIRECTORY: a directory lookup writes nothing', look === 0, `${look} rows`);
  ok('DIRECTORY: and there is no cron to list from', typeof directory.scheduled !== 'function', typeof directory.scheduled);
}

// ---- 7. a member's day on the free plan, against every limit Cloudflare publishes ---------------
// Read 2026-12-17. A number here changes only when Cloudflare's page does.
//   workers  developers.cloudflare.com/workers/platform/limits/
//   kv       developers.cloudflare.com/kv/platform/limits/
//   objects  developers.cloudflare.com/durable-objects/platform/pricing/
const FREE = {
  requests_day: 100000, outside_calls_run: 50, computing_ms_run: 10,                      // workers
  kv_reads_day: 100000, kv_writes_day: 1000, kv_deletes_day: 1000, kv_lists_day: 1000, kv_operations_run: 1000,   // kv
  object_requests_day: 100000, object_rows_read_day: 5000000, object_rows_written_day: 100000, object_bytes: 5e9,  // objects
};
// The portal may use this share of a day's limit. The rest is room for an account that holds more
// than a portal, and for a day that is busier than the one measured.
const SHARE = 0.5;
// Over the limit today, and known. This list is checked both ways: something new going over fails,
// and so does one of these coming back under without being taken off the list.
const KNOWN_OVER = [];
// What the day's heaviest timer run may compute, in milliseconds, with the code warm. THE FREE PLAN
// ALLOWS TEN AND A REAL PORTAL IS OVER IT: the test peer's own run of 2026-12-17 07:00 took 27 with
// one NEED and one person held. Milliseconds differ from machine to machine, so this is a guard with
// room in it against doing the same work twice again, and not a claim that ten is kept.
const COMPUTING = { quiet: 60, typical: 120, busy: 900 };
// The limits are for a machine that does this fixed piece of work in 4.8 ms, which is the one they
// were measured on. A machine that takes three times as long gets three times the milliseconds, and a
// faster one gets no less. GitHub's was three times slower on one day and not the day before.
const slowness = () => { const once = () => { const a = process.cpuUsage(); let h = 0; for (let i = 0; i < 4000; i++) { const t = JSON.stringify({ i, words: ('restores old wooden boats by hand ' + i).split(' ') }); for (const w of JSON.parse(t).words) h = (h * 31 + w.length) | 0; h ^= t.replace(/[aeiou]/g, '').length; } const c = process.cpuUsage(a); return (c.user + c.system) / 1000; }; once(); once(); return Math.max(1, Array.from({ length: 9 }, once).sort((x, y) => x - y)[4] / 4.8); };
// And what can be held exactly: storage calls in the day's heaviest run. v0.6.8 made 56, 95 and 177.
// The ordinary run of the busiest member is held too, because contacts are compared once a day and
// not forty-eight times: 133 ms on v0.6.8, five since.
// Which daily and weekly jobs land in one run depends on when the portal opened, so each member opens at
// the hour that was worst for it when every hour of a week was tried: late on a Sunday the week's work
// and the day's meet. (HOUR=13 node kv-budget-test.mjs tries another, in hours from Sunday midnight UTC.)
// Before 2026-12-17 the test took whatever hour it was run at, so it passed at night and failed by day.
const START = { quiet: 9, typical: 8, busy: 8 };
// Those worst hours are what these numbers are, which is why they are not the 45, 90 and 145 that were
// here: 49, 94 and 146 were true of v0.6.18 at the same hours. The other three or four are the card's dates, which
// the portal's timer looks at in every run: whose portal it is, whether it is moving, and the card.
// Since 0.6.22 the busy member's ordinary run is held at 120 and not 60. A NEED said out loud goes on
// the card at once now, so all 20 of that member's NEEDS are live in every run: 92 ms. Before, 14 of
// the 20 sat behind a question nobody had answered and cost nothing, which no real day looked like.
// Since 2026-12-25 contacts the owner is less close to are suggested too, so the quiet member's 20 contacts give three
// pairs to say in the day's heaviest run where they gave none, and nine in the morning is that member's worst hour.
// 85 -> 86 on 2026-12-25: on one run a day the portal looks for a new version and reads the number it has. It writes only a new one.
const STORAGE_CALLS = { quiet: 88, typical: 97, busy: 150 }, ORDINARY = { quiet: 60, typical: 60, busy: 120 };
{
  const { Portal } = await import('../src/index.js');
  const F = 'https://free.budget.test', RealDate = Date; let shift = 0;
  globalThis.Date = class extends RealDate { constructor(...x) { super(...(x.length ? x : [RealDate.now() + shift])); } static now() { return RealDate.now() + shift; } };
  const TRADE = 'barrel glass copper cork oak yeast paper bell clock lens boat roof stone silk hemp clay salt lamp rope tin wax felt brick kiln forge loom press anvil mast sail'.split(' ');
  const WORK = 'making repair casting design import storage testing finishing sourcing restoration training inspection leasing shipping research pricing insurance photography writing teaching tooling cleaning mapping brokering auditing painting welding drying bending carving grading packing engraving polishing coating cutting firing folding joining turning'.split(' ');
  let seed = 7; const rnd = () => (seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff, pick = (x) => x[Math.floor(rnd() * x.length)];
  const craft = () => `${pick(TRADE)}-${pick(WORK)}`, say = (t) => `${t.replace('-', ' ')} for a workshop that ships twice a month`;

  // The directory with 5,000 items on it: the real one, and what it reads to answer one question.
  const items = 5000, rkv = countingKV(); delete rkv.m; const rdb = await tableOf(rkv), rawDirectory = (await import('../../directory/src/index.js')).default, copy = [JSON.stringify({ mazel: 'directory', v: 1 })];
  for (let i = 0; i < items; i++) { const t = craft(), need = i % 2, at = new Date().toISOString();
    copy.push(JSON.stringify({ until: Date.now() + 40 * 864e5, line: { id: String(i), kind: need ? 'need' : 'card', handle: `far${i}@mazel`, publicKey: 'k', cardUrl: `https://far${i}.test/card`, rpc: `https://far${i}.test/a2a`, needId: need ? 'n' + i : null, needText: need ? say(t) : '', needTags: need ? [t] : [], have: need ? [] : [t], glosses: need ? {} : { [t]: say(t) }, description: '', tier: 'world', castAt: at } })); }
  const loaded = await rawDirectory.copyIn({ DB: rdb }, copy.join('\n'));
  const answers = new Map(); let calls = 0; const counted = { batch: rdb.batch, prepare: (t) => { const st = rdb.prepare(t), w = (x) => ({ ...x, bind: (...y) => w(x.bind(...y)), all: () => { calls++; return x.all(); } }); return w(st); } };
  const question = async (url) => { const q = new URL(url).search; if (!answers.has(q)) { calls = 0; answers.set(q, await (await rawDirectory.fetch(new Request(url), { DB: counted })).text()); } return new Response(answers.get(q), { headers: { 'content-type': 'application/json' } }); };
  const first = await (await question(`${R}/search?q=bell%20casting&tags=bell-casting`)).json(), over = new Set(), table = [];
  ok('DIRECTORY: with 5,000 items on it, one search looks closely at a few hundred at most', loaded.lines === items && first.results.length === 10 && first.searched <= 400 && calls <= 10, `${first.searched} of ${items} items, ${calls} questions to the table`);

  const MEMBERS = { quiet: { needs: 2, contacts: 20, held: 2, inbound: 2, asks: 5, views: 20 }, typical: { needs: 6, contacts: 150, held: 15, inbound: 10, asks: 20, views: 100 }, busy: { needs: 20, contacts: 2000, held: 200, inbound: 100, asks: 60, views: 500 } };
  const outside = globalThis.fetch;
  for (const [name, m] of Object.entries(MEMBERS)) {
    const at = Number(process.env.HOUR || START[name]), now = new RealDate(), sunday = RealDate.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + 7 - now.getUTCDay()); shift = sunday + at * 3600e3 - RealDate.now();
    const rows = new Map(), used = { calls: 0, read: 0, written: 0, out: 0 }, fkv = countingKV();
    const sql = { exec(q, ...x) {
      if (q.startsWith('CREATE')) return [];
      if (q.startsWith('SELECT v, exp')) { used.read++; const r = rows.get(x[0]); return r ? [{ v: r.v, exp: r.exp }] : []; }
      if (q.startsWith('INSERT')) { used.written += 2; rows.set(x[0], { v: x[1], exp: x[2] }); return []; }           // the row and its index
      if (q.startsWith('DELETE')) { used.written += 2; rows.delete(x[0]); return []; }
      const hit = [...rows].filter(([k]) => k >= x[0] && k < x[1]).sort(([p], [r]) => (p < r ? -1 : 1)); used.read += hit.length + 1; return hit.map(([k, r]) => ({ k, v: r.v, exp: r.exp }));
    } };
    const object = new Portal({ storage: { sql } }), put = (k, v) => rows.set(k, { v: JSON.stringify(v), exp: null });
    const fenv = { HANDLE: 'fay@mazel', PERSONA: 'An invented owner.', NEED: '', HAVE: '', INBOX_TOKEN: 'tf', DIRECTORY_URL: R, PORTAL_ORIGIN: F, STORE: 'do', MAILBOX: fkv,
      PORTAL: { idFromName: () => 'one', get: () => ({ fetch: (u, i) => { used.calls++; return object.fetch(new Request(u, i)); } }) } };
    globalThis.fetch = async (u, i) => { const url = String(u instanceof Request ? u.url : u); if (!url.startsWith(F)) used.out++; return url.startsWith(R + '/search') ? question(url) : outside(u, i); };
    const fcall = async (tool, args = {}) => { const r = await (await worker.fetch(new Request(F + '/mcp', { method: 'POST', headers: { 'content-type': 'application/json', authorization: 'Bearer tf' }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: tool, arguments: args } }) }), fenv)).json(); if (r.error || (r.result && r.result.isError)) throw new Error(JSON.stringify(r).slice(0, 200)); return r.result.content[0].text; };
    for (let i = 0; i < 2; i++) await fcall('update_card', { add_have: craft(), confirmed: true });
    const wants = [...new Set(Array.from({ length: 40 }, craft))].slice(0, m.needs);
    for (const t of wants.slice(0, 6)) await fcall('update_card', { add_need: t, glosses: { [t]: say(t) }, confirmed: true });
    for (const t of wants.slice(6)) await fcall('find', { need_text: say(t), tags: [t] });               // a card shows six until item 7
    await fcall('contacts', { action: 'note', people: Array.from({ length: Math.min(50, m.contacts) }, (_, n) => ({ name: `Invented Person ${n}`, org: `firm${n}.example`, have: [craft(), craft()], role: `Runs ${say(craft())}`, witnesses: ['calendar'], small_meetings: 1 + (n % 8), threads_sent: 14, threads_replied: 12, deals: n % 5 ? 0 : 1, ...(n % 4 ? {} : { needs: [{ kind: 'goal', tags: [craft()], need: say(craft()), source: 'a call', date: '2026-11-30' }] }) })) });
    const made = [...rows].filter(([k]) => k.startsWith('ghost:')).map(([, r]) => JSON.parse(r.v));
    for (let n = made.length; n < m.contacts; n++) { const id = String(n).padStart(32, 'c'); put(`ghost:${id}`, { ...made[n % made.length], id, name: `Invented Person ${n}`, org: `firm${n}.example`, have: [craft(), craft()] }); }
    await fcall('add_known_card', { url: P + '/card' });
    const one = JSON.parse([...rows].find(([k]) => k.startsWith('known:'))[1].v);
    for (let n = 1; n < m.held; n++) { const id = String(n).padStart(32, 'b'), t = craft(); put(`known:${id}`, { ...one, id, handle: `held${n}@mazel`, have: [t], glosses: { [t]: say(t) }, items: [] }); }
    const heldNow = [...rows.keys()].filter((k) => k.startsWith('ghost:')).length;
    ok(`FREE PLAN, ${name}: ${m.needs} NEEDS, ${m.contacts} contacts, ${m.held} people held are really there`, heldNow === m.contacts && [...rows.keys()].filter((k) => k.startsWith('known:')).length === m.held, `${heldNow} contacts`);
    const take = () => { const t = { ...used, kvr: fkv.n.get, kvw: fkv.n.put, kvl: fkv.n.list, kvd: fkv.n.delete }; used.calls = used.read = used.written = used.out = 0; fkv.reset(); return t; };
    const run = async () => { shift += 1800e3; let p; take(); const a = process.cpuUsage(); await worker.scheduled({}, fenv, { waitUntil: (x) => { p = x; } }); await p; const c = process.cpuUsage(a); return { ...take(), ms: (c.user + c.system) / 1000 }; };
    const slowBefore = slowness(), runs = []; for (let i = 0; i < 6; i++) await run();                                             // the first hours, which are not the ordinary day
    for (let i = 0; i < 48; i++) runs.push(await run());
    const slow = Math.max(slowBefore, slowness()), allowed = Math.round(COMPUTING[name] * slow), allowedOrdinary = Math.round(ORDINARY[name] * slow);
    const cost = async (f) => { take(); await f(); return take(); };
    let n = 0; const sg = async (type, extra) => sign(peerEnv, { v: 1, type, handle: 'peer@mazel', publicKey: JSON.parse(await peerEnv.MAILBOX.get('config:signing')).pub, cardUrl: P + '/.well-known/agent-card.json', rpc: P + '/a2a', castAt: new Date().toISOString(), ...extra });
    const t = craft(), offer = await sg('need.offer', { needId: `free-${name}`, tier: 'public', needText: say(t), needTags: [t], to: 'fay@mazel' }); let said;
    const came = await cost(async () => { said = await (await worker.fetch(new Request(F + '/a2a', { method: 'POST', headers: { 'content-type': 'application/json', 'CF-Connecting-IP': '198.51.100.7' }, body: JSON.stringify({ jsonrpc: '2.0', id: ++n, method: 'SendMessage', params: { message: { messageId: 'f' + name, contextId: '', taskId: '', role: 'ROLE_USER', parts: [{ text: 'a NEED' }], metadata: { handle: 'peer@mazel', action: offer } } } }) }), fenv)).json(); });
    ok(`FREE PLAN, ${name}: the message it is charged for was really taken`, !said.error && came.written > 0, JSON.stringify(said).slice(0, 90));
    const ask = await cost(() => fcall('find', { need_text: say(craft()), tags: [craft()] })), view = await cost(async () => (await worker.fetch(new Request(F + '/.well-known/agent-card.json'), fenv)).text());
    const sum = (k) => runs.reduce((z, r) => z + r[k], 0) + came[k] * m.inbound + ask[k] * m.asks + view[k] * m.views;   // every question charged as the dearest, a find
    const worst = (k) => Math.max(...runs.map((r) => r[k])), mid = (k) => runs.map((r) => r[k]).sort((x, y) => x - y)[24], size = [...rows].reduce((z, [k, r]) => z + k.length + r.v.length, 0);
    const day = { requests_day: 48 + m.inbound + m.asks + m.views, kv_reads_day: sum('kvr'), kv_writes_day: sum('kvw'), kv_deletes_day: sum('kvd'), kv_lists_day: sum('kvl'), object_requests_day: sum('calls'), object_rows_read_day: sum('read'), object_rows_written_day: sum('written'), object_bytes: size };
    for (const [k, v] of Object.entries(day)) if (v > FREE[k] * SHARE) over.add(`${k}: ${name}`);
    const outs = Math.max(...runs.map((r) => r.out), came.out, ask.out); if (outs > BUDGET.run_calls || outs > FREE.outside_calls_run) over.add(`outside calls: ${name}`);
    ok(`FREE PLAN, ${name}: the heaviest timer run of the day computes under ${COMPUTING[name]} ms, warm`, worst('ms') <= allowed, `this machine is ${slow.toFixed(1)} times slower than the one it is for, so ${allowed} here: heaviest ${worst('ms').toFixed(1)} ms, middle ${mid('ms').toFixed(1)} ms`);
    ok(`FREE PLAN, ${name}: that run makes at most ${STORAGE_CALLS[name]} storage calls`, worst('calls') <= STORAGE_CALLS[name], `${worst('calls')}`);
    ok(`FREE PLAN, ${name}: the ordinary run computes under ${ORDINARY[name]} ms, warm`, mid('ms') <= allowedOrdinary, `${mid('ms').toFixed(1)} ms`);
    table.push({ member: name, 'ms, heaviest run': +worst('ms').toFixed(1), 'most storage calls in a run': worst('calls'), 'calls a run': outs, ...Object.fromEntries(Object.entries(day).map(([k, v]) => [k.replace('_day', ''), `${v} (${(v / FREE[k] * 100).toFixed(1)}%)`])) });
  }
  globalThis.fetch = outside; globalThis.Date = RealDate;
  for (const r of table) console.log('  ', JSON.stringify(r));
  ok(`FREE PLAN: what goes over ${SHARE * 100}% of a day, or over a run's limit, is exactly what is known to`, JSON.stringify([...over].sort()) === JSON.stringify([...KNOWN_OVER].sort()), [...over].join('; '));
}

ok(`every one of the ${runsCounted} timer runs in this suite stays at or under ${BUDGET.run_calls} outside calls`, worstRun <= BUDGET.run_calls, `worst ${worstRun}`);
console.log(`\nkv-budget: ${pass} passed, ${fail} failed`);
globalThis.fetch = realFetch;
process.exit(fail ? 1 : 0);
