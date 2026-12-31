// A portal full of what an older version wrote, updated in place. Nothing is supported on the wire
// before this version (everybody moves together), and nothing a person has is lost on the way.
// The older versions come out of the project's own history: 0.6.5, and 0.6.20, which is the one that is live. In them the
// directory was still called relay, so its folder and its settings have that name there.
// Where the history is not there this can not run. That is so in the public copy, which has no setup page beside it, and
// nowhere else: with the setup page there and no history this fails. It said "skipping" once for four days, and nobody saw it.
import { execSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import fs from 'node:fs';
const HERE = new URL('../../', import.meta.url), tmp = fs.mkdtempSync(join(tmpdir(), 'mazel-update-'));
const HERE_ALL = fs.existsSync(new URL('door/', HERE));
const tagged = (tag) => { const d = join(tmp, tag); if (!fs.existsSync(d)) { fs.mkdirSync(d); execSync(`git archive ${tag} portal/src relay/src | tar -x -C "${d}"`, { cwd: HERE, stdio: ['ignore', 'ignore', 'ignore'], shell: '/bin/bash' }); } for (const f of ['portal/src/index.js', 'relay/src/index.js']) if (!fs.existsSync(join(d, f))) throw new Error(`${tag} has no ${f} here`); return d; };
const OLD = [['0.6.5', 'v0.6.5-answers', 'v0.5.10-door'], ['0.6.20', 'v0.6.20-refresh', 'v0.6.20-refresh']];
try { for (const [, a, b] of OLD) { tagged(a); tagged(b); } }
catch (e) { fs.rmSync(tmp, { recursive: true, force: true }); if (!HERE_ALL) { console.log('update: this copy has no history, skipping'); process.exit(0); } console.log(`FAIL the older versions are not here: ${e.message}`); console.log('update: 0 passed, 1 failed'); process.exit(1); }
const load = async (root, p) => import(pathToFileURL(join(resolve(root), p)).href), now = await import('../src/index.js'), nowDirectory = (await import('../../directory/src/index.js')).default;
let was, wasDirectory;
const { openTable } = await import('../../directory/src/runner.mjs');
let portalCode, directoryCode, table;
let pass = 0, fail = 0; const ok = (l, c, x = '') => { console.log((c ? 'PASS ' : 'FAIL ') + l + (x !== '' ? '  -> ' + String(x).replace(/\s+/g, ' ').slice(0, 220) : '')); c ? pass++ : fail++; };

const R = 'https://directory.update.example', portals = {};
const mapKV = () => { const m = new Map(); return { m, get: async (k) => (Array.isArray(k) ? new Map(k.map((x) => [x, m.get(x) ?? null])) : m.get(k) ?? null), put: async (k, v) => { m.set(k, v); }, delete: async (k) => { m.delete(k); }, list: async ({ prefix = '', limit = 1000 } = {}) => ({ keys: [...m.keys()].filter((k) => k.startsWith(prefix)).sort().slice(0, limit).map((name) => ({ name })), list_complete: true }) }; };
const object = () => { const rows = new Map();
  const sql = { exec(q, ...x) { if (q.startsWith('CREATE')) return []; if (q.startsWith('SELECT v, exp')) { const r = rows.get(x[0]); return r ? [r] : []; } if (q.startsWith('INSERT')) { rows.set(x[0], { k: x[0], v: x[1], exp: x[2] }); return []; } if (q.startsWith('DELETE')) { rows.delete(x[0]); return []; } return [...rows.values()].filter((r) => r.k >= x[0] && (x.length < 2 || r.k < x[1])).sort((a, b) => (a.k < b.k ? -1 : 1)); } };
  return { rows, ns: { idFromName: () => 'one', get: () => ({ fetch: async (u, i) => new portalCode.Portal({ storage: { sql } }).fetch(new Request(u, i)) }) } }; };
const directoryKV = mapKV();
globalThis.fetch = async (u, i = {}) => { const url = String(u instanceof Request ? u.url : u), o = new URL(url).origin, init = { ...i, signal: undefined };
  if (o === R) return directoryCode.fetch(new Request(url, init), directoryCode === nowDirectory ? { OLD_STORE: directoryKV, DB: table } : { RELAY: directoryKV });
  return portals[o] ? portalCode.default.fetch(new Request(url, init), portals[o]) : new Response('{}', { status: 404 }); };
const call = async (o, name, args = {}) => { const r = await (await portalCode.default.fetch(new Request(o + '/mcp', { method: 'POST', headers: { 'content-type': 'application/json', authorization: `Bearer ${portals[o].INBOX_TOKEN}` }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: args } }) }), portals[o])).json(); return r.result ? r.result.content[0].text : `Error: ${r.error.message}`; };
const timer = async (o) => { let p; await portalCode.default.scheduled({}, portals[o], { waitUntil: (x) => { p = x; } }); return p; };
const rows = (o) => (portals[o].STORE ? [...portals[o].rows.values()].map((r) => [r.k, r.v]) : [...portals[o].MAILBOX.m]);
const all = (o, p) => rows(o).filter(([k]) => k.startsWith(p)).map(([key, v]) => { try { return { key, ...JSON.parse(v) }; } catch { return { key, v }; } });
const open = async (name, { need = {}, has = {}, kv }) => { const o = `https://mazel.${name}.example`, s = object();
  portals[o] = { HANDLE: `${name}@mazel`, PERSONA: 'An invented person.', NEED: '', HAVE: '', INBOX_TOKEN: `t-${name}`, MAILBOX: mapKV(), ...(kv ? {} : { STORE: 'do', PORTAL: s.ns }), DIRECTORY_URL: R, RELAY_URL: R, PORTAL_ORIGIN: o, rows: s.rows };
  await call(o, 'update_card', { persona: 'An invented person.', ...(Object.keys(need).length ? { add_need: Object.keys(need) } : {}), ...(Object.keys(has).length ? { add_have: Object.keys(has) } : {}), confirmed: true });
  for (const [t, text] of Object.entries({ ...need, ...has })) await call(o, 'update_card', { gloss_tag: t, gloss_text: text, confirmed: true });
  return o; };
const links = async (o) => JSON.parse(await call(o, 'my_card')).links.map((l) => `${l.side} ${l.text} ${l.link}`).sort();
const keyOf = async (o) => (await (await fetch(`${o}/.well-known/mazel/${portals[o].HANDLE.split('@')[0]}.json`)).json()).publicKey;

for (const [version, tag, itsDirectory] of OLD) for (const kv of [false, true]) {
  was = await load(tagged(tag), 'portal/src/index.js'); wasDirectory = (await load(tagged(itsDirectory), 'relay/src/index.js')).default;
  const as = `${version}, ${kv ? 'older storage' : 'storage object'}`, n = kv ? 'k' : 'd';
  portalCode = was; directoryCode = wasDirectory; directoryKV.m.clear(); table = await openTable(':memory:');
  const A = await open(`olle${n}`, { need: { 'sail-repair': 'Someone to restitch a gaff mainsail', 'bee-keeping': 'Someone to look after two hives' }, has: { 'organ-tuning': 'Church organs tuned by ear' }, kv });
  const B = await open(`tora${n}`, { has: { 'sail-repair': 'Hand stitching of traditional sails' }, kv }), C = await open(`vigo${n}`, { has: { 'bee-keeping': 'Keeps bees on three roofs' }, need: { 'organ-tuning': 'Somebody to tune a small organ' }, kv }), D = await open(`dagny${n}`, { need: { 'map-drawing': 'Someone who draws maps by hand' }, kv });
  const everyone = [A, B, C, D], h = (o) => portals[o].HANDLE; for (const o of everyone) await timer(o);
  for (const p of ['Bo Ek', 'Ida Falk', 'Nils Holm']) await call(A, 'contacts', { action: 'note', name: p, email: `${p.split(' ')[0].toLowerCase()}@post.example`, have: ['map-drawing'], source: 'their calendar' });
  for (const [x, y] of [[A, B], [B, A], [A, C], [C, A], [D, A]]) await call(x, 'cards', { action: 'add', url: `${y}/card` });
  // One introduction all the way through, and words in both directions.
  const item = (await links(A)).find((l) => /mainsail/.test(l)).split(' ').pop(); await call(B, 'open_link', { link: item, words: 'I could do this in March.', confirmed: true });
  const first = all(A, 'intro:')[0]; await call(A, 'respond_intro', { intro_id: first.id, decision: 'accepted', confirmed: true });
  const thread = () => all(A, 'conv:').find((c) => c.participants.some((p) => p.handle === h(B))), ctx = thread().contextId;
  await call(A, 'thread_send', { context_id: ctx, text: 'Can you come on Thursday?', confirmed: true }); await call(B, 'thread_send', { context_id: ctx, text: 'Yes, at nine.', confirmed: true });
  // One that still waits for an answer when the update comes.
  await call(C, 'open_link', { link: (await links(A)).find((l) => /hives/.test(l)).split(' ').pop(), words: 'I keep bees nearby.', confirmed: true });
  const waits = all(A, 'intro:').find((i) => i.state === 'proposed'); ok(`${as}: (set up: a thread with words both ways, and one introduction that waits)`, !!ctx && !!waits && all(A, 'convm:').length >= 3);
  const count = async () => ({ contacts: all(A, 'ghost:').length, cards: all(A, 'known:').length, threads: all(A, 'conv:').length, introductions: all(A, 'intro:').length, outcomes: all(A, 'outcome:').length, 'things said': all(A, 'convm:').length });
  const said = async () => { const t = await call(A, 'thread_read', { context_id: ctx }); return ['Can you come on Thursday?', 'Yes, at nine.'].every((x) => t.includes(x)); };
  const state = async () => ({ count: await count(), links: await links(A), key: [await keyOf(A), (all(A, 'config:signing')[0] || {}).pub].join(), words: await said(), inbox: all(A, 'msg:').length }), before = await state();
  // What an update lost, in words. Nothing is what it has to be.
  const lost = (x, y) => [...Object.keys(x.count).filter((k) => !x.count[k] || y.count[k] < x.count[k]).map((k) => `${k}: ${x.count[k]} and ${y.count[k]}`), ...(x.links.length === 3 && JSON.stringify(y.links) === JSON.stringify(x.links) ? [] : ['a link']), ...(x.key && y.key === x.key ? [] : ['the key']), ...(x.words && y.words ? [] : ['a word of the thread']), ...(y.inbox >= x.inbox ? [] : [`messages: ${x.inbox} and ${y.inbox}`])];

  // Everybody moves at once: the directory first, then each portal.
  directoryCode = nowDirectory; const held = [...directoryKV.m].map(([k, v]) => k + v).join('\n');
  // Before any portal has said anything to the new directory: it knows what the old one knew.
  ok(`${as}: the new directory has every name the old one had`, (await Promise.all(everyone.map(async (o) => (await (await fetch(`${R}/.well-known/mazel/${h(o).split('@')[0]}.json`)).json()).rpc === `${o}/a2a`))).every(Boolean));
  const directoryFound = async () => JSON.stringify((await (await fetch(`${R}/search?q=hand%20stitching%20of%20sails&tags=sail-repair`)).json()).results); await directoryFound(); const hits = await directoryFound();
  directoryCode = wasDirectory; const hitsBefore = await directoryFound(); directoryCode = nowDirectory; ok(`${as}: and finds who the old one found`, /tora/.test(hits) && hits === hitsBefore, `${hits.length} and ${hitsBefore.length}`);
  portalCode = now;
  for (let i = 0; i < 3; i++) for (const o of everyone) await timer(o);
  ok(`${as}: nothing is written to the old store, and nothing is taken out of it`, [...directoryKV.m].map(([k, v]) => k + v).join('\n') === held);
  const after = await state(); ok(`${as}: nothing was lost: ${Object.entries(before.count).map(([k, n]) => `${n} ${k}`).join(', ')}, 3 links, the key, the words and ${before.inbox} messages`, !lost(before, after).length, lost(before, after).join('; '));
  // And this would say so. One thing at a time is taken out of what the updated portal holds, looked for, and put back.
  { const cell = portals[A].STORE ? portals[A].rows : portals[A].MAILBOX.m, blind = [];
    for (const p of ['ghost:', 'known:', 'conv:', 'intro:', 'outcome:', 'convm:', 'msg:', 'config:signing']) { const gone = [...cell].filter(([k]) => k.startsWith(p)), few = p === 'conv:' || p === 'convm:' ? gone : gone.slice(0, 1 + gone.length - (before.count[{ 'ghost:': 'contacts', 'known:': 'cards', 'intro:': 'introductions', 'outcome:': 'outcomes' }[p]] ?? (p === 'msg:' ? before.inbox : gone.length)));
      if (!gone.length) blind.push(`${p} was not there`); for (const [k] of few) cell.delete(k); const seen = lost(before, await state()); if (!seen.length) blind.push(p); for (const k of [...cell.keys()].filter((k) => k.startsWith(p))) cell.delete(k); for (const [k, v] of gone) cell.set(k, v); }
    ok(`${as}: with one of them gone this test would fail`, !blind.length, blind.join(', ')); ok(`${as}: (and it is all back)`, !lost(before, await state()).length); }
  // The welcome conversation is there after the update, though no older version ever wrote it.
  { const r = JSON.parse(await call(A, 'thread_read', { context_id: 'welcome' })); ok(`${as}: the welcome conversation is there`, r.with.join() === 'Mazel' && /^Welcome to Mazel\nYour portal is yours\./.test(r.text)); }
  const card = await (await fetch(`${A}/.well-known/agent-card.json`)).json(); ok(`${as}: the card is signed, and every item names the method`, (card.signatures || []).length === 1 && (await (await fetch(`${before.links[0].split(' ').pop()}.json`)).json()).item.alg === 'Ed25519');
  const sent = await call(A, 'thread_send', { context_id: ctx, text: 'See you then.', confirmed: true }); const inB = await call(B, 'thread_read', { context_id: ctx }); ok(`${as}: the thread goes on`, /See you then/.test(inB), sent);
  await call(B, 'thread_send', { context_id: ctx, text: 'I will bring the palm.', confirmed: true }); ok(`${as}: in both directions`, /bring the palm/.test(await call(A, 'thread_read', { context_id: ctx })));
  const yes = await call(A, 'respond_intro', { intro_id: waits.id, decision: 'accepted', confirmed: true }); ok(`${as}: the introduction that was waiting gets its yes`, all(C, 'intro:').some((i) => i.id === waits.id && /connected|accepted/.test(i.state)) && all(A, 'conv:').length === before.count.threads + 1, yes);
  const word = await call(D, 'cards', { action: 'add', url: `${B}/card` }); ok(`${as}: a card is still taken by hand, now with its signature checked`, /Added/.test(word), word);
  const snap = () => JSON.stringify(rows(A)); for (let i = 0; i < 3; i++) for (const o of everyone) await timer(o); const s1 = snap(); await timer(A); ok(`${as}: and then a timer run with nothing new writes nothing`, snap() === s1);
}
fs.rmSync(tmp, { recursive: true, force: true });
console.log(`update: ${pass} passed, ${fail} failed`); process.exit(fail ? 1 : 0);
