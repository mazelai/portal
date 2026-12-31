// The record two portals sign at the second yes. Same bytes on both, good with nothing but the two
// public keys, and impossible for either portal to make alone.
// Every person in here is invented.
import worker from '../src/index.js';
import directory from './_directory.mjs';
import { readFileSync } from 'node:fs';

const mkKV = () => { const m = new Map(); const k = { m, puts: 0 }; return Object.assign(k, { get: async x => m.get(x) ?? null, put: async (x, v) => { k.puts++; m.set(x, v); }, delete: async x => m.delete(x),
  list: async ({ prefix }) => ({ keys: [...m.keys()].filter(x => x.startsWith(prefix)).map(name => ({ name })), list_complete: true }) }); };
const R = 'https://directory.out.example'; const renv = { DIRECTORY: mkKV() }; const portals = {};
const add = (o, handle, extra = {}) => { portals[o] = { HANDLE: handle, PERSONA: '', NEED: '', HAVE: '', INBOX_TOKEN: 't', MAILBOX: mkKV(), DIRECTORY_URL: R, PORTAL_ORIGIN: o, ...extra }; };
let tamper = null, loseAck = false; const wire = [];
globalThis.fetch = async (u, i = {}) => { const url = String(u instanceof Request ? u.url : u); const o = new URL(url).origin; let body = i.body;
  if (o === R) return directory.fetch(new Request(url, i), renv);
  if (!portals[o]) return new Response('no', { status: 503 });
  if (body && url.endsWith('/a2a')) { wire.push(JSON.parse(body)); if (tamper) body = JSON.stringify(tamper(JSON.parse(body))); }
  const r = await worker.fetch(new Request(url, { ...i, body }), portals[o]);
  if (loseAck && body && /intro\.respond|outcome\.sign/.test(body)) { const j = await r.json(); if (j.result) j.result.message.metadata = {}; return new Response(JSON.stringify(j), { headers: { 'content-type': 'application/json' } }); }
  return r; };
const call = async (o, name, args = {}) => (await (await worker.fetch(new Request(o + '/mcp', { method: 'POST', headers: { 'content-type': 'application/json', authorization: 'Bearer t' }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: args } }) }), portals[o])).json()).result.content[0].text;
let pass = 0, fail = 0;
const ok = (l, c, x = '') => { console.log((c ? 'PASS ' : 'FAIL ') + l + (x ? '  -> ' + String(x).replace(/\s+/g, ' ').slice(0, 150) : '')); c ? pass++ : fail++; };

// An independent checker: no portal code, only the published rule.
const b64 = (v) => Uint8Array.from(atob(String(v).replace(/-/g, '+').replace(/_/g, '/')), c => c.charCodeAt(0));
const canon = (v) => v === null || typeof v !== 'object' ? JSON.stringify(v) : Array.isArray(v) ? '[' + v.map(canon).join(',') + ']' : '{' + Object.keys(v).sort().map(k => JSON.stringify(k) + ':' + canon(v[k])).join(',') + '}';
const good = async (body, key, sig) => { try { return await crypto.subtle.verify({ name: 'Ed25519' }, await crypto.subtle.importKey('raw', b64(key), { name: 'Ed25519' }, false, ['verify']), b64(sig), new TextEncoder().encode(canon(body))); } catch { return false; } };
const holds = async (r) => !!r && r.body.keys.length === 2 && r.body.keys[0] !== r.body.keys[1] && (await good(r.body, r.body.keys[0], r.signatures[r.body.keys[0]])) && (await good(r.body, r.body.keys[1], r.signatures[r.body.keys[1]]));

const hashed = async (v) => btoa(String.fromCharCode(...new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(canon(v)))))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');

let n = 0;
const pair = async (extra = {}) => { n++; const A = `https://mazel.a${n}.example`, B = `https://mazel.b${n}.example`; add(A, `ida${n}@mazel`, { HAVE: 'book-keeping', ...extra }); add(B, `rolf${n}@mazel`, { HAVE: 'boat-timber' });
  for (const o of [A, B]) await call(o, 'pulse');
  await call(A, 'update_card', { add_need: 'boat-timber', confirmed: true }); await call(A, 'update_card', { gloss_tag: 'boat-timber', gloss_text: 'Seasoned larch for a 9-metre hull', names: { Seasoned: 'word' }, confirmed: true });
  const link = JSON.parse(await call(A, 'my_card')).links.find(l => l.side === 'NEED').link;
  await call(B, 'open_link', { link, confirmed: true });
  const intro = [...portals[A].MAILBOX.m].filter(([k]) => k.startsWith('intro:')).map(([, v]) => JSON.parse(v))[0];
  return { A, B, id: intro.id, yes: () => call(A, 'respond_intro', { intro_id: intro.id, decision: 'accepted', confirmed: true }), no: () => call(A, 'respond_intro', { intro_id: intro.id, decision: 'declined', confirmed: true }) }; };
const rec = (o, id) => { const v = portals[o].MAILBOX.m.get('outcome:' + id); return v ? JSON.parse(v).record : null; };
const keyOf = (o) => JSON.parse(portals[o].MAILBOX.m.get('config:signing')).pub;

// ---- the record ----
const p = await pair();
ok('one yes makes no record', !rec(p.A, p.id) && !rec(p.B, p.id));
await p.yes();
const a = rec(p.A, p.id), b = rec(p.B, p.id);
ok('the second yes does, on both portals, the same one', !!a && canon(a.body) === canon(b.body) && canon(a.signatures) === canon(b.signatures));
ok('it holds for anyone with the two public keys and nothing else', await holds(a));
ok('it says the NEED, the HAS, the date and the two keys', a.body.need === await hashed(a.words.need) && a.body.has === await hashed(a.words.has) && a.words.need.text === 'Seasoned larch for a 9-metre hull' && a.words.has.tags[0] === 'boat-timber' && Date.parse(a.body.at) > 0 && a.body.keys.includes(keyOf(p.A)) && a.body.keys.includes(keyOf(p.B)), JSON.stringify(a.body));
ok('and no name or handle', !/ida1|rolf1|@mazel/.test(JSON.stringify(a)));
ok('a no makes none', await (async () => { const q = await pair(); await q.no(); return !rec(q.A, q.id) && !rec(q.B, q.id); })());

// ---- one party cannot make one ----
{
  const forge = async (o, body) => { const s = JSON.parse(portals[o].MAILBOX.m.get('config:signing')); const k = await crypto.subtle.importKey('jwk', s.priv, { name: 'Ed25519' }, false, ['sign']); return btoa(String.fromCharCode(...new Uint8Array(await crypto.subtle.sign({ name: 'Ed25519' }, k, new TextEncoder().encode(canon(body)))))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, ''); };
  const body = { ...a.body, need: { text: 'Anything I like', tags: [] } }; const mine = keyOf(p.A), theirs = keyOf(p.B);
  ok('ONE PARTY ALONE: its own signature in both places does not hold', !(await holds({ body, signatures: { [mine]: await forge(p.A, body), [theirs]: await forge(p.A, body) } })));
  ok('ONE PARTY ALONE: the other\'s real signature does not carry to different words', !(await holds({ body, signatures: { [mine]: await forge(p.A, body), [theirs]: a.signatures[theirs] } })));
  ok('ONE PARTY ALONE: nor to a different date', await (async () => { const d = { ...a.body, at: new Date(0).toISOString() }; return !(await holds({ body: d, signatures: { [mine]: await forge(p.A, d), [theirs]: a.signatures[theirs] } })); })());
  ok('ONE PARTY ALONE: nor is one key twice two parties', await (async () => { const d = { ...a.body, keys: [mine, mine] }; const s = await forge(p.A, d); return !(await holds({ body: d, signatures: { [mine]: s } })); })());
  // Asked over the wire to sign something that did not happen.
  const q = await pair(); await q.yes();
  const asked = async (o, to, fields) => { const s = JSON.parse(portals[o].MAILBOX.m.get('config:signing')); const act = { v: 1, type: 'outcome.sign', handle: o === q.B ? `rolf${n}@mazel` : `ida${n}@mazel`, publicKey: s.pub, cardUrl: o + '/.well-known/agent-card.json', rpc: o + '/a2a', castAt: new Date().toISOString(), ...fields }; act.sig = await forge(o, act); act.kid = s.kid;
    return (await (await worker.fetch(new Request(to + '/a2a', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'SendMessage', params: { message: { messageId: crypto.randomUUID(), role: 'ROLE_USER', parts: [{ text: 'x' }], metadata: { handle: act.handle, action: act } } } }) }), portals[to])).json()); };
  const r1 = await asked(q.B, q.A, { introId: 'f'.repeat(32), outcome: { body: a.body, signatures: {} } });
  ok('a portal signs nothing about an introduction it never had', !!r1.error, JSON.stringify(r1.error));
  portals[q.A].MAILBOX.m.set('outcome:' + q.id, JSON.stringify({ ...JSON.parse(portals[q.A].MAILBOX.m.get('outcome:' + q.id)), record: undefined }));
  const lie = { ...rec(q.B, q.id).body, need: { text: 'A much bigger NEED', tags: [] } };
  const r2 = await asked(q.B, q.A, { introId: q.id, outcome: { body: lie, signatures: { [keyOf(q.B)]: await forge(q.B, lie) } } });
  ok('nor one that says something else happened', !!r2.error && !rec(q.A, q.id), JSON.stringify(r2.error));
  const C = p.B; const r3 = await (async () => { const s = JSON.parse(portals[C].MAILBOX.m.get('config:signing')); const act = { v: 1, type: 'outcome.sign', handle: 'rolf1@mazel', publicKey: s.pub, cardUrl: C + '/.well-known/agent-card.json', rpc: C + '/a2a', castAt: new Date().toISOString(), introId: q.id }; act.sig = await forge(C, act); act.kid = s.kid; return (await (await worker.fetch(new Request(q.A + '/a2a', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'SendMessage', params: { message: { messageId: 'third', role: 'ROLE_USER', parts: [{ text: 'x' }], metadata: { handle: 'rolf1@mazel', action: act } } } }) }), portals[q.A])).json()); })();
  ok('and a third portal cannot ask about somebody else\'s', !!r3.error, JSON.stringify(r3.error));
}

// ---- what is tampered with on the way is not signed ----
{
  const q = await pair();
  tamper = (m) => { const x = m.params.message.metadata.action; if (x.outcome) x.outcome.body.need.text = 'Changed on the way'; return m; };
  await q.yes(); tamper = null;
  ok('changed on the way, the whole answer is refused and nothing is signed', !rec(q.B, q.id), JSON.stringify(rec(q.B, q.id)));
}

// ---- the answer with the second signature got lost ----
{
  const q = await pair(); loseAck = true; await q.yes(); loseAck = false;
  ok('a lost answer leaves half a record, and half a record does not hold', Object.keys(rec(q.A, q.id).signatures).length === 1 && !(await holds(rec(q.A, q.id))));
  await call(q.A, 'pulse');
  ok('the timer asks again and finishes it', await holds(rec(q.A, q.id)));
  // The earlier pairs share this directory, so this portal first meets them. That ends, and then it is silent.
  for (let k = 0; k < 12; k++) { portals[q.A].MAILBOX.puts = 0; await call(q.A, 'pulse'); if (!portals[q.A].MAILBOX.puts) break; }
  portals[q.A].MAILBOX.puts = 0; const before = wire.filter(m => /outcome\.sign/.test(JSON.stringify(m))).length; await call(q.A, 'pulse');
  ok('LOCK 13: and then never asks or writes again', portals[q.A].MAILBOX.puts === 0 && wire.filter(m => /outcome\.sign/.test(JSON.stringify(m))).length === before, portals[q.A].MAILBOX.puts);
}

// ---- what happened next ----
{
  const conv = JSON.parse([...portals[p.A].MAILBOX.m].find(([k]) => k.startsWith('conv:'))[1]);
  await call(p.A, 'thread_mark', { context_id: conv.contextId, what: 'met' });
  const x = rec(p.A, p.id), y = rec(p.B, p.id);
  ok('"met" is added to both copies, in the name of the side that said it', x.after.length === 1 && y.after.length === 1 && y.after[0].key === keyOf(p.A) && y.after[0].what === 'met', JSON.stringify(y.after));
  ok('signed, so it cannot be put in their mouth', await good({ outcome: p.id, what: 'met', at: y.after[0].at, alg: y.after[0].alg }, y.after[0].key, y.after[0].sig) && !(await good({ outcome: p.id, what: 'worked_out', at: y.after[0].at, alg: y.after[0].alg }, y.after[0].key, y.after[0].sig)));
  ok('and the first two signatures still hold', await holds(y));
}

// ---- a NEED held back is signed without its words ----
{
  const A = 'https://mazel.held-a.example', B = 'https://mazel.held-b.example'; add(A, 'vera@mazel'); add(B, 'nils@mazel', { HAVE: 'wind-tunnel' });
  for (const o of [A, B]) await call(o, 'pulse');
  await call(A, 'cards', { action: 'add', url: B + '/card' }); await call(B, 'cards', { action: 'add', url: A + '/card' });
  await call(A, 'update_card', { add_need: 'wind-tunnel', need_visibility: 'matched-only', confirmed: true });
  const f = JSON.parse(await call(A, 'find', { need_text: 'A wind tunnel for a secret glider', tags: ['wind-tunnel'] }));
  const proposed = await call(A, 'propose_intro', { thread_id: f.thread_id, card_url: (f.candidates[0] || {}).card_url || B + '/card', confirmed: true });
  if (!/^🪽 Proposed/.test(proposed)) console.log('   propose said:', proposed.slice(0, 300));
  const i = [...portals[B].MAILBOX.m].filter(([k]) => k.startsWith('intro:')).map(([, v]) => JSON.parse(v))[0];
  await call(B, 'respond_intro', { intro_id: i.id, decision: 'accepted', confirmed: true });
  const r = rec(A, i.id);
  ok('an introduction made any other way is signed too', await holds(r) && canon(r.body) === canon(rec(B, i.id).body));
  ok('a held-back NEED leaves no words in the record', !/glider|secret/.test(JSON.stringify(r)) && r.words.need.text === '' && r.body.need === await hashed(r.words.need));
}

// ---- no score ----
const src = readFileSync(new URL('../src/index.js', import.meta.url), 'utf8');
const card = await (await worker.fetch(new Request(p.A + '/card'), portals[p.A])).json();
ok('nothing about outcomes is on the public card: no count, no score', !/outcome|score|rating/i.test(JSON.stringify(card)));
console.log(`\noutcome: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
