// HAAH v1: the page matches the code, the vectors check without our code, our portal passes the
// published test end to end, and a portal that breaks a rule fails it by name.
import worker from '../src/index.js';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { run, makePeer, signed, outcomeHolds, canonical } from '../../haah/conformance.mjs';

let pass = 0, fail = 0;
const ok = (l, c, x = '') => { console.log((c ? 'PASS ' : 'FAIL ') + l + (x ? '  -> ' + String(x).replace(/\s+/g, ' ').slice(0, 170) : '')); c ? pass++ : fail++; };
const here = (f) => fileURLToPath(new URL('../../haah/' + f, import.meta.url));

ok('the page, the html and the vectors are what the code writes now', (() => { try { execFileSync(process.execPath, [here('build.mjs'), '--check'], { stdio: 'pipe' }); return true; } catch (e) { console.log(String(e.stdout)); return false; } })());
const v = JSON.parse(readFileSync(here('vectors.json'), 'utf8'));
ok('every signed example checks with the published test alone', (await Promise.all(Object.values(v.signed).map(o => signed(o, o.publicKey)))).every(Boolean) && await outcomeHolds(v.outcome));
ok('and the exact bytes are the ones printed', (() => { const { sig, kid, ...r } = v.signed.item; return canonical(r) === v.canonical.item && canonical(v.outcome.body) === v.canonical.outcome; })());
const md = readFileSync(here('haah-v1.md'), 'utf8');
const test = readFileSync(here('conformance.mjs'), 'utf8');
const rules = [...new Set([...md.matchAll(/\(([A-Z]\d)\)/g)].map(m => m[1]))], tested = [...new Set([...test.matchAll(/check\("([A-Z]\d)"/g)].map(m => m[1]))];
ok('every rule on the page is tested, and every check names a rule on the page', rules.every(r => tested.includes(r)) && tested.every(r => rules.includes(r)), `${rules.length} rules; not tested: ${rules.filter(r => !tested.includes(r))}; not on the page: ${tested.filter(r => !rules.includes(r))}`);
const RETIRED = /\b(haves|ghosts?|tribes?|tiers?|casts?|witness\w*|known cards?|memory file|box|mailbox|doorbell|pulse|warm note|vouch\w*|morph)\b/i;
ok('WORDS: the page uses none of the retired words', !RETIRED.test(md.replace(/```[\s\S]*?```/g, '').replace(/`[^`]*`/g, '')), (md.replace(/```[\s\S]*?```/g, '').replace(/`[^`]*`/g, '').match(RETIRED) || [])[0]);

// ---- our portal, and the other side played by the published test ----
const mkKV = () => { const m = new Map(); return { m, get: async k => m.get(k) ?? null, put: async (k, x) => m.set(k, x), delete: async k => m.delete(k), list: async ({ prefix }) => ({ keys: [...m.keys()].filter(k => k.startsWith(prefix)).map(name => ({ name })), list_complete: true }) }; };
const T = 'https://portal.under.example', P = 'https://peer.test.example';
async function trial(bend = {}) {
  const env = { HANDLE: 'una@under.example', PERSONA: 'An invented person.', NEED: '', HAVE: 'stone-carving', INBOX_TOKEN: 't', MAILBOX: mkKV(), DIRECTORY_URL: 'none', PORTAL_ORIGIN: T };
  const peer = await makePeer(P);
  const net = async (u, i = {}) => { const url = String(u instanceof Request ? u.url : u), o = new URL(url).origin;
    if (o === P) return peer.handle_(new Request(url, i));
    if (o === 'https://under.example') return worker.fetch(new Request(url.replace('https://under.example', T)), env);
    if (o !== T) return new Response('no', { status: 503 });
    const body = typeof i.body === 'string' ? (() => { try { return JSON.parse(i.body); } catch { return null; } })() : null;
    if (bend.before) { const r = await bend.before(url, body, i); if (r) return r; }
    const res = await worker.fetch(new Request(url, i), env);
    return bend.after ? (await bend.after(url, body, res, i)) || res : res; };
  globalThis.fetch = net;
  const call = async (name, args = {}) => (await (await worker.fetch(new Request(T + '/mcp', { method: 'POST', headers: { 'content-type': 'application/json', authorization: 'Bearer t' }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: args } }) }), env)).json()).result.content[0].text;
  await call('update_card', { add_need: 'letter-cutting', confirmed: true });
  const lines = [];
  const r = await run({ target: T, fetch: net, peer, waitMs: 500, log: (l) => lines.push(l), ownerSaysYes: (id) => call('respond_intro', { intro_id: id, decision: 'accepted', confirmed: true }) });
  return { ...r, lines, broke: [...new Set(r.results.filter(x => !x.ok).map(x => x.rule))] };
}
const ours = await trial();
ok('our own portal passes the whole test, introduction and outcome included', ours.failed === 0 && ours.results.some(r => r.rule === 'O2') && ours.results.some(r => r.rule === 'T2'), `${ours.results.length} checks. ${ours.lines.filter(l => /FAIL/.test(l)).join(' ')}`);

// ---- portals that break one rule each ----
const J = (o, s = 200) => new Response(JSON.stringify(o), { status: s, headers: { 'content-type': 'application/json' } });
const act = (b) => (((b || {}).params || {}).message || { metadata: {} }).metadata.action || {};
const taken = (b, meta = {}) => J({ jsonrpc: '2.0', id: b.id, result: { message: { messageId: 'x', role: 'ROLE_AGENT', parts: [{ text: 'ok' }], metadata: meta } } });
const broken = {
  L2: ['an item whose words were changed after signing', { after: async (u, b, r) => /\/i\/[a-z2-7]+$/.test(u) && /json/.test(r.headers.get('content-type')) && r.ok ? (async () => { const j = await r.json(); j.item.text += ' and more'; return J(j); })() : null }],
  L4: ['an item page that says whose it is', { after: async (u, b, r, i) => /\/i\//.test(u) && /html/.test((i.headers || {}).accept || '') ? new Response('una@under.example needs this', { headers: { 'content-type': 'text/html' } }) : null }],
  L5: ['an item that never existed answered as if it did', { after: async (u, b, r) => /aaaaaaaaaaaa/.test(u) ? J({ item: null }) : null }],
  D2: ['a door that takes unsigned introductions', { before: async (u, b) => act(b).type === 'intro.propose' && !act(b).sig ? taken(b) : null }],
  D3: ['a door that takes old messages', { before: async (u, b) => Date.now() - Date.parse(act(b).castAt || Date.now()) > 864e5 ? taken(b) : null }],
  L6: ['a door that takes answers to items it does not have', { before: async (u, b) => (act(b).item || {}).id === 'aaaaaaaaaaaa' ? taken(b) : null }],
  Y1: ['a portal that opens the thread on one yes', { before: async (u, b) => act(b).type === 'intro.propose' && act(b).handle.startsWith('conformance') && !/^(a|b|c)+$/.test(act(b).introId) && (act(b).item || {}).id !== 'aaaaaaaaaaaa' && Date.now() - Date.parse(act(b).castAt) < 864e5 ? (async () => { const r = taken(b); const j = await r.json(); j.result.message.contextId = act(b).contextId; return J(j); })() : null }],
  O3: ['a portal that signs outcomes for introductions that never happened', { before: async (u, b) => act(b).type === 'outcome.sign' && act(b).introId[0] === 'e' ? taken(b, { outcomeSig: 'AAAA' }) : null }],
  T2: ['a thread that takes a message signed by anybody', { before: async (u, b) => act(b).type === 'thread.message' ? taken(b) : null }],
};
for (const [rule, [what, bend]] of Object.entries(broken)) { const r = await trial(bend); ok(`it fails ${what}, and says ${rule}`, r.broke.includes(rule), r.broke.join(' ')); }

console.log(`\nhaah: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
