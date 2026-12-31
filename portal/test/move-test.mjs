// A portal moves off Cloudflare and back, with somebody writing to it the whole way. One side is the
// storage object a Cloudflare portal has, the other is the one-file install. The directory is the real
// one. Every person in here is invented.
import rawWorker, { Portal } from '../src/index.js';
import directory from './_directory.mjs';
import { createHost, checkSigned, fileStore } from '../anywhere/runner.mjs';
import { legacy } from './a2a-helpers.mjs';
import fs from 'node:fs'; import os from 'node:os'; import { join } from 'node:path'; import { spawnSync } from 'node:child_process';
const worker = legacy(rawWorker);
let pass = 0, fail = 0; const ok = (l, c, x = '') => { console.log((c ? 'PASS ' : 'FAIL ') + l + (x !== '' ? '  -> ' + String(x).replace(/\s+/g, ' ').slice(0, 220) : '')); c ? pass++ : fail++; };
const RealDate = Date; let shift = 0;
globalThis.Date = class extends RealDate { constructor(...a) { super(...(a.length ? a : [RealDate.now() + shift])); } static now() { return RealDate.now() + shift; } };
const later = (min) => { shift += min * 60000; };
const tmp = fs.mkdtempSync(join(os.tmpdir(), 'mazel-move-'));

const R = 'https://directory.move.example', CF = 'https://mazel.cloud.example', HOME = 'https://home.move.example', PEER = 'https://mazel.pia.example', OTHER = 'https://mazel.other.example', OWN = 'https://nora.example', FRESH = 'https://mazel.fresh.example';
const mapKV = () => { const m = new Map(); return { m, get: async (k) => m.get(k) ?? null, put: async (k, v) => { m.set(k, v); }, delete: async (k) => { m.delete(k); }, list: async ({ prefix = '' } = {}) => ({ keys: [...m.keys()].filter((k) => k.startsWith(prefix)).sort().map((name) => ({ name })), list_complete: true }) }; };
// The object exactly as deployed, over a small stand-in for its database.
function object() {
  const rows = new Map();
  const sql = { exec(q, ...x) { if (q.startsWith('CREATE')) return []; if (q.startsWith('SELECT v, exp')) { const r = rows.get(x[0]); return r ? [r] : []; } if (q.startsWith('INSERT')) { rows.set(x[0], { k: x[0], v: x[1], exp: x[2] }); return []; } if (q.startsWith('DELETE')) { rows.delete(x[0]); return []; } return [...rows.values()].filter((r) => r.k >= x[0] && r.k < x[1]).sort((a, b) => (a.k < b.k ? -1 : 1)); } };
  const o = new Portal({ storage: { sql } });
  return { rows, ns: { idFromName: () => 'one', get: () => ({ fetch: (u, i) => o.fetch(new Request(u, i)) }) } };
}
const cloud = (handle, origin, token) => { const o = object(); return { HANDLE: handle, PERSONA: handle ? 'An invented person.' : '', NEED: '', HAVE: '', INBOX_TOKEN: token, OWNER_CODE: `own-code-${token}-12`, MAILBOX: mapKV(), STORE: 'do', PORTAL: o.ns, rows: o.rows, DIRECTORY_URL: R, PORTAL_ORIGIN: origin }; };
const directoryKV = mapKV();
const cf = cloud('', CF, 'tok-cloud'), pia = cloud('pia@mazel', PEER, 'tok-pia'), other = cloud('otto@mazel', OTHER, 'tok-other'), fresh = cloud('', FRESH, 'tok-fresh');
const portals = { [CF]: cf, [PEER]: pia, [OTHER]: other, [FRESH]: fresh };
const home = await createHost({ worker: rawWorker, dir: join(tmp, 'home'), origin: HOME, directory: R });
const homeEnv = { MAILBOX: home.store, INBOX_TOKEN: home.token, OWNER_CODE: 'own-code-of-home', PORTAL_ORIGIN: HOME, DIRECTORY_URL: R }; portals[HOME] = homeEnv;
const statics = new Map();
const realFetch = globalThis.fetch;
globalThis.fetch = async (u, i = {}) => {
  let url = String(u instanceof Request ? u.url : u);
  for (let hop = 0; hop < 4; hop++) {
    const o = new URL(url).origin, req = new Request(url, u instanceof Request ? { method: u.method, headers: u.headers, body: i.body } : { ...i, redirect: undefined });
    const r = o === R ? await directory.fetch(req, { DIRECTORY: directoryKV }) : portals[o] ? await rawWorker.fetch(req, portals[o]) : statics.has(url) ? new Response(statics.get(url), { headers: { 'content-type': 'application/json' } }) : new Response('{}', { status: 404 });
    if (r.status < 300 || r.status >= 400 || i.redirect === 'manual') return r;
    url = r.headers.get('location');
  }
};
const rpc = async (o, name, args = {}) => (await (await rawWorker.fetch(new Request(o + '/mcp', { method: 'POST', headers: { 'content-type': 'application/json', authorization: `Bearer ${portals[o].INBOX_TOKEN}` }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: args } }) }), portals[o])).json()).result;
const call = async (...a) => (await rpc(...a)).content[0].text;
const timer = async (o) => { let p; await rawWorker.scheduled({}, portals[o], { waitUntil: (x) => { p = x; } }); return p; };
const get = (o, path, headers = {}) => rawWorker.fetch(new Request(o + path, { headers }), portals[o]);
const held = (o) => o === HOME ? home.store.dump() : Promise.resolve([...portals[o].rows.values()].map((r) => [r.k, r.v, r.exp]));
const makeFile = async (o, { key = portals[o].OWNER_CODE } = {}) => {
  const link = (await call(o, 'move_portal')).match(/\/move\?\S+/)[0], page = await (await get(o, link)).text(), code = page.match(/name="code" value="([^"]+)"/)[1];
  const form = new URLSearchParams(link.split('?')[1]); form.set('code', code); form.set('mine', key);
  const r = await rawWorker.fetch(new Request(o + '/move', { method: 'POST', body: form.toString() }), portals[o]);
  return { code, type: r.headers.get('content-type'), bytes: new Uint8Array(await r.arrayBuffer()) };
};
const takeFile = async (o, bytes, code, token = portals[o].INBOX_TOKEN) => { const r = await rawWorker.fetch(new Request(o + '/move/in', { method: 'POST', headers: { authorization: `Bearer ${token}`, 'x-mazel-code': code }, body: bytes }), portals[o]); return { status: r.status, ...(await r.json()) }; };

// ---- 1. a life worth moving ----
await call(CF, 'update_card', { handle: 'nora@mazel', persona: 'Nora restores old boats.', add_have: 'boat-restoring', glosses: { 'boat-restoring': 'Wooden boats restored by hand' }, confirmed: true });
await call(CF, 'update_card', { add_need: 'copper-rivets', glosses: { 'copper-rivets': 'Copper rivets in old sizes' }, confirmed: true });
await call(CF, 'contacts', { action: 'note', people: Array.from({ length: 30 }, (_, i) => ({ name: `Invented Person ${i}`, org: `firm${i}.example`, have: ['sail-making'], witnesses: ['calendar'] })) });
for (const o of [CF, PEER, OTHER]) await timer(o);
await call(CF, 'cards', { action: 'add', url: PEER + '/.well-known/agent-card.json' }); await call(PEER, 'cards', { action: 'add', url: CF + '/.well-known/agent-card.json' });
const ask = async (o, need, tag, who) => { const f = JSON.parse(await call(o, 'find', { need_text: need, tags: [tag] })), c = (f.candidates || []).find((x) => x.username === who); return c ? call(o, 'propose_intro', { thread_id: f.thread_id, card_url: c.card_url, why: 'My person needs exactly this.', confirmed: true }) : `not found: ${JSON.stringify(f).slice(0, 200)}`; };
await call(PEER, 'update_card', { add_need: 'boat-restoring', confirmed: true });
await ask(PEER, 'someone who restores boats', 'boat-restoring', 'nora@mazel');
const intro = [...cf.rows.values()].find((r) => r.k.startsWith('intro:')); await call(CF, 'respond_intro', { intro_id: JSON.parse(intro.v).id, decision: 'accepted', confirmed: true });
for (let i = 0; i < 2; i++) for (const o of [CF, PEER]) { later(31); await timer(o); }
const conv = JSON.parse([...cf.rows.values()].find((r) => r.k.startsWith('conv:')).v), ctx = conv.contextId;
await call(CF, 'thread_send', { context_id: ctx, text: 'The hull is sound.', confirmed: true }); await call(PEER, 'thread_send', { context_id: ctx, text: 'Good, what about the deck?', confirmed: true });
const says = async (o, t) => (await call(o, 'thread_read', { context_id: ctx })).includes(t);
ok('a thread with words from both sides, before anything moves', (await says(CF, 'The hull is sound.')) && (await says(CF, 'what about the deck')), ctx);
const before = await held(CF), countOf = (rows, p) => rows.filter(([k]) => k.startsWith(p)).length, kinds = ['conv:', 'ghost:', 'known:', 'intro:', 'outcome:', 'thread:', 'msg:'];
const itemLink = JSON.parse(await (await get(CF, '/.well-known/agent-card.json')).text()).capabilities.extensions[0].params.items[0].link;

// ---- 2. making the file ----
const wrong = await makeFile(CF, { key: portals[CF].INBOX_TOKEN });
ok('without the owner\'s code there is no file, and the portal stays open', !/octet/.test(wrong.type) && !cf.rows.has('config:moving'), wrong.type);
const said = await call(CF, 'move_portal');
ok('the AI is given a link, and never the file or the code', /\/move\?/.test(said) && !/[A-Z0-9]{5}-[A-Z0-9]{5}/.test(said));
const out = await makeFile(CF), asText = Buffer.from(out.bytes).toString('latin1');
ok('the file says nothing to somebody without the code', /octet/.test(out.type) && !/nora|Invented|hull|"d":|priv/i.test(asText) && !asText.includes(out.code), `${out.bytes.length} bytes`);

// ---- 3. closed: nothing lost, nothing in two places ----
const atClose = JSON.stringify((await held(CF)).filter(([k]) => k !== 'config:moving'));
await call(PEER, 'thread_send', { context_id: ctx, text: 'Sent while you were moving.', confirmed: true });
ok('a message sent to a closed portal stays with its sender and waits', [...pia.rows.keys()].some((k) => k.startsWith('outbox:')));
const refused = await rpc(CF, 'thread_send', { context_id: ctx, text: 'Should not go.', confirmed: true });
ok('the owner cannot write in the closed one either, and is told why', refused.isError && /closed while it moves/.test(refused.content[0].text));
const late = await portals[CF].PORTAL.get().fetch('https://portal/store', { method: 'POST', body: JSON.stringify({ op: 'put', key: 'msg:late', value: '{}' }) });
ok('a message already half handled when it closed is refused by the storage itself', late.status === 423 && !cf.rows.has('msg:late'), late.status);
await timer(CF);
ok('and its timer changes nothing', JSON.stringify((await held(CF)).filter(([k]) => k !== 'config:moving')) === atClose);
ok('the card and the items can still be read there meanwhile', (await get(CF, '/card')).status === 200 && (await get(CF, new URL(itemLink).pathname)).status === 200);

// ---- 4. what the new host refuses ----
const tampered = out.bytes.slice(); tampered[tampered.length - 40] ^= 1;
const top = out.bytes.slice(); top[40] ^= 1;
for (const [what, bytes, code] of [['a wrong code', out.bytes, 'AAAAA-AAAAA-AAAAA-AAAAA'], ['one changed byte', tampered, out.code], ['a changed first line', top, out.code], ['half a file', out.bytes.slice(0, out.bytes.length / 2), out.code], ['some other file', new TextEncoder().encode('hello\nthere\n'), out.code]]) { const r = await takeFile(HOME, bytes, code); ok(`refused: ${what}, and nothing is written`, r.status === 409 && !(await home.store.get('memory:card.md')), r.error); }
ok('refused: without this portal\'s own private link', (await takeFile(HOME, out.bytes, out.code, 'guess')).status === 401);
await call(OTHER, 'my_card'); const others = JSON.stringify(await held(OTHER)), onOther = await takeFile(OTHER, out.bytes, out.code);
ok('refused: onto somebody else\'s portal, which is left exactly as it was', onOther.status === 409 && JSON.stringify(await held(OTHER)) === others, onOther.error);

// ---- 5. off Cloudflare ----
const inn = await takeFile(HOME, out.bytes, out.code), now = new Map((await held(HOME)).map(([k, v]) => [k, v]));
ok('it opens on the other host, and the directory has the new address at once', inn.ok && inn.handle === 'nora@mazel' && inn.directory_told === true, JSON.stringify(inn));
const host = /^(session:|config:(origin|moving|setup-key|card-cast|contacts-compared|run-error)$)/;
const missing = before.filter(([k, v]) => !host.test(k) && now.get(k) !== v && !/^(cap:|seen:)/.test(k));
ok('every record arrived, letter for letter', !missing.length, missing.map(([k]) => k).join(' ') || kinds.map((k) => `${k}${countOf(before, k)}`).join(' '));
ok('the thread reads the same on the new host', (await says(HOME, 'The hull is sound.')) && (await says(HOME, 'what about the deck')));
ok('the welcome conversation is there on the new host', JSON.parse(await call(HOME, 'thread_read', { context_id: 'welcome' })).text.startsWith('Welcome to Mazel'));
later(31); await timer(HOME); later(31); await timer(PEER); later(31); await timer(PEER);
ok('what was sent during the move arrives at the new address, once', JSON.parse(await call(HOME, 'thread_read', { context_id: ctx })).messages.filter((m) => JSON.stringify(m.parts).includes('Sent while you were moving.')).length === 1 && ![...pia.rows.keys()].some((k) => k.startsWith('outbox:')));
await call(HOME, 'thread_send', { context_id: ctx, text: 'Writing from home now.', confirmed: true });
ok('and the thread goes on, from the new one to them', await says(PEER, 'Writing from home now.'));

// ---- 6. the old address ----
ok('the old portal finds out by itself where it went', /moved to https:\/\/home\.move\.example/.test(await timer(CF)));
const sent = await get(CF, new URL(itemLink).pathname, { accept: 'text/html' });
ok('an item link given out before the move leads to the new place', sent.status === 308 && sent.headers.get('location') === HOME + new URL(itemLink).pathname && (await get(HOME, new URL(itemLink).pathname)).status === 200, sent.headers.get('location'));
for (const p of ['/g/', '/f/', '/t/']) { const r = await get(CF, `${p}${'a'.repeat(32)}?x=1`); ok(`and so does a link that starts with ${p}`, r.status === 308 && r.headers.get('location') === `${HOME}${p}${'a'.repeat(32)}?x=1`, r.status); }
ok('opening the old one again is refused, because two would answer with one key', /Not opened/.test(await call(CF, 'move_portal', { stay: true })) && cf.rows.has('config:moving'));
const quiet = JSON.stringify(await held(CF)); await timer(CF); ok('LOCK 13: a portal that has moved writes nothing on its timer', JSON.stringify(await held(CF)) === quiet);

// ---- 7. and back, with a key changed on the way ----
await call(HOME, 'rotate_key', { confirmed: true }); later(5);
const back = await makeFile(HOME);
const old = await takeFile(CF, out.bytes, out.code);
ok('the first file is refused now, or everything since would be lost', old.status === 409 && /older/.test(old.error), old.error);
const again = await takeFile(CF, back.bytes, back.code);
ok('it comes back to Cloudflare, under the key it changed to meanwhile', again.ok && again.directory_told === true, JSON.stringify(again));
const end = await held(CF);
ok('every thread, contact, person held and signed outcome is still there', ['conv:', 'ghost:', 'known:', 'intro:', 'outcome:', 'thread:'].every((p) => countOf(end, p) >= countOf(before, p)) && countOf(end, 'ghost:') === 30, kinds.map((k) => `${k}${countOf(before, k)}→${countOf(end, k)}`).join(' '));
for (const t of ['The hull is sound.', 'what about the deck', 'Sent while you were moving.', 'Writing from home now.']) ok(`the thread still has "${t}"`, await says(CF, t));
for (let i = 0; i < 2; i++) for (const o of [CF, PEER, HOME]) { later(31); await timer(o); }
await call(PEER, 'thread_send', { context_id: ctx, text: 'Welcome back.', confirmed: true }); await call(CF, 'thread_send', { context_id: ctx, text: 'Thank you.', confirmed: true });
ok('and both write on as if nothing had happened', (await says(CF, 'Welcome back.')) && (await says(PEER, 'Thank you.')));
ok('the one-file portal now sends people back to Cloudflare', (await get(HOME, '/card')).status === 308);
const open = await takeFile(CF, back.bytes, back.code);
ok('a file is refused where the same portal is open, or it would undo what came since', open.status === 409 && /is open/.test(open.error), open.error);

// ---- 8. one file, opened once ----
{ const twice = cloud('', 'https://mazel.second.example', 'tok-second'); portals['https://mazel.second.example'] = twice;
  const r = await takeFile('https://mazel.second.example', back.bytes, back.code);
  ok('the same file is refused on a second host while the first one answers', r.status === 409 && /is already at|open again/.test(r.error) && !twice.rows.has('memory:card.md'), r.error); }

// ---- 8b. changing your mind ----
const f2 = await makeFile(OTHER); ok('a portal closed by its owner opens again when they change their mind', cfHas(other, 'config:moving') && /Open again/.test(await call(OTHER, 'move_portal', { stay: true })) && !cfHas(other, 'config:moving') && f2.bytes.length > 100);
{ const r = await takeFile(FRESH, f2.bytes, f2.code); ok('and the file made before that is refused, because the portal it came from is open again', r.status === 409 && /open again/.test(r.error) && !fresh.rows.has('memory:card.md'), r.error);
  const f3 = await makeFile(OTHER); portals[OTHER] = undefined;
  const there = 'https://mazel.third.example'; portals[there] = cloud('', there, 'tok-third'); const q = await takeFile(there, f3.bytes, f3.code);
  ok('a file still opens when the host it came from is gone, which is what it is for', q.ok && q.handle === 'otto@mazel', JSON.stringify(q)); portals[OTHER] = other; }
function cfHas(e, k) { return e.rows.has(k); }

// ---- 9. signed files, checked with the key and nothing else ----
const pub = JSON.parse(cf.rows.get('config:signing').v).pub, card = await (await get(CF, '/.well-known/agent-card.json')).json(), rec = await (await get(CF, '/.well-known/mazel/nora.json')).json(), item = await (await get(CF, new URL(itemLink).pathname)).json();
const strangerKey = JSON.parse(pia.rows.get('config:signing').v).pub;
for (const [what, doc, change] of [['the card', card, (d) => { d.description = 'Somebody else.'; }], ['the handle record', rec, (d) => { d.rpc = 'https://evil.example/a2a'; }], ['an item', item, (d) => { d.item.text = 'Something else.'; }]]) {
  const bad = structuredClone(doc); change(bad);
  ok(`${what} checks out with the public key alone, and not once a word is changed or under another key`, (await checkSigned(doc, pub)).ok && !(await checkSigned(bad, pub)).ok && !(await checkSigned(doc, strangerKey)).ok, (await checkSigned(doc, pub)).what);
}
ok('the card says who it is for: the same key in the record, the card and the signature', rec.publicKey === pub && card.capabilities.extensions[0].params.publicKey === pub && JSON.parse(Buffer.from(card.signatures[0].protected, 'base64url')).alg === 'EdDSA');

// ---- 10. a handle on the member's own domain ----
// The name leads to nora.example, which is nothing but files somebody put there. The portal behind it
// is wherever it is, and nobody asks the directory.
await call(FRESH, 'update_card', { handle: 'nora@nora.example', persona: 'Nora, under her own name.', add_have: 'boat-restoring', confirmed: true }); fresh.DIRECTORY_URL = 'none';
statics.set(`${OWN}/.well-known/mazel/nora.json`, await (await get(FRESH, '/.well-known/mazel/nora.json')).text());
const dir0 = directoryKV.m.size;
await call(FRESH, 'cards', { action: 'add', url: PEER + '/.well-known/agent-card.json' });
await call(PEER, 'cards', { action: 'add', url: FRESH + '/.well-known/agent-card.json' });
const asked = await ask(PEER, 'someone who restores boats', 'boat-restoring', 'nora@nora.example');
ok('a name on the member\'s own domain works from files on that domain, with no directory', [...fresh.rows.keys()].some((k) => k.startsWith('intro:')) && directoryKV.m.size >= dir0 && !directoryKV.m.has('dir:noranora'), asked);

// ---- 11. the same thing typed by a person, on two folders ----
{ const bin = new URL('../anywhere/mazel.mjs', import.meta.url).pathname, a = join(tmp, 'a'), b = join(tmp, 'b'), f = join(tmp, 'moved.mazel');
  globalThis.Date = RealDate;
  const run = (dir, args, more = {}) => { const r = spawnSync(process.execPath, [bin, ...args], { env: { ...process.env, MAZEL_DIR: dir, MAZEL_DIRECTORY_URL: 'none', ...more }, encoding: 'utf8', timeout: 60000 }); return { code: r.status, out: r.stdout + r.stderr }; };
  const port = 20000 + Math.floor(Math.random() * 20000);
  run(a, ['start', '--url', 'https://a.example', '--port', String(port)]); run(a, ['call', 'update_card', JSON.stringify({ handle: 'ada@mazel', persona: 'Ada, invented.', add_need: 'old-maps', confirmed: true })]);
  const ex = run(a, ['export', f]), code = fs.existsSync(`${f}.code.txt`) ? fs.readFileSync(`${f}.code.txt`, 'utf8').trim() : null;
  ok('one command makes the file, readable by this user only', ex.code === 0 && !!code && (fs.statSync(f).mode & 0o777) === 0o600, ex.out.split('\n')[0]);
  const im = run(b, ['import', f, '--url', 'https://b.example', '--port', String(port + 1)], { MAZEL_MOVE_CODE: code });
  ok('one command opens it on the other machine', im.code === 0 && /ada@mazel lives here now, at https:\/\/b\.example/.test(im.out), im.out);
  const card = run(b, ['call', 'my_card']); ok('with the card in it', /old-maps/.test(card.out));
  const fl = run(b, ['files', join(tmp, 'public')]), list = fs.readdirSync(join(tmp, 'public'), { recursive: true }).filter((x) => x.endsWith('.json'));
  const checks = list.map((x) => run(b, ['verify', join(tmp, 'public', x)]).code);
  ok('and the signed files it writes check out wherever they lie', fl.code === 0 && list.length === 3 && checks.every((c) => c === 0), list.join(' '));
  fs.writeFileSync(join(tmp, 'bad.json'), fs.readFileSync(join(tmp, 'public', '.well-known/agent-card.json'), 'utf8').replace('Ada, invented.', 'Not Ada.'));
  ok('one changed word and the check says so', run(b, ['verify', join(tmp, 'bad.json')]).code === 1);
  const door = async (path) => { try { return (await realFetch(`http://127.0.0.1:${port + 1}${path}`, { method: 'POST' })).status; } catch (e) { return e.message; } };
  const raw = (path) => new Promise((done) => import('node:http').then(({ request }) => { const q = request({ host: '127.0.0.1', port: port + 1, path, method: 'POST' }, (r) => { r.resume(); done(r.statusCode); }); q.on('error', (e) => done(e.message)); q.end(); }));
  ok('the owner\'s tools and moving in are not on the public door, however the address is written', (await Promise.all(['/mcp', '/./mcp', '/x/../mcp', '/move/in', '/move/./in', '/memory?x'].map(raw))).every((c) => c === 404), (await Promise.all(['/mcp', '/./mcp', '/x/../mcp', '/move/in', '/move/./in'].map(raw))).join(' '));
  for (const d of [a, b]) run(d, ['stop']); }

// ---- 12. the Cloudflare installer, against a stand-in for Cloudflare on this machine ----
{ const http = await import('node:http'), { spawn } = await import('node:child_process'), bin = new URL('../create-mazel/bin/create-mazel.js', import.meta.url).pathname;
  // Three portals by turns: a new one, the same one after it moved to a machine that is off now, and somebody else's.
  let here = null, exists = false; const uploads = [];
  const srv = http.createServer(async (q, r) => { const b = []; for await (const c of q) b.push(c); const body = Buffer.concat(b), path = q.url.split('?')[0], api = (x) => { r.writeHead(200, { 'content-type': 'application/json' }); r.end(JSON.stringify({ success: true, result: x })); };
    if (path.startsWith('/v4/')) { if (path === '/v4/accounts') return api([{ id: 'acc', name: 'Invented' }]); if (path.endsWith('/workers/scripts')) return api(exists ? [{ id: 'mazel' }] : []); if (path.endsWith('/workers/subdomain')) return api({ subdomain: 'invented' }); if (path.endsWith('/namespaces')) return api(q.method === 'GET' ? [] : { id: 'ns' }); if (path.endsWith('/settings')) return api({ bindings: [{ name: 'INBOX_TOKEN', type: 'secret_text' }, { name: 'STORE', type: 'plain_text' }] }); if (q.method === 'PUT' && path.endsWith('/scripts/mazel')) uploads.push(body.length); return api({}); }
    const a = await rawWorker.fetch(new Request(`http://127.0.0.1:${srv.address().port}${q.url}`, { method: q.method, headers: q.headers, ...(body.length ? { body } : {}) }), here); r.writeHead(a.status, Object.fromEntries(a.headers)); r.end(Buffer.from(await a.arrayBuffer())); });
  await new Promise((d) => srv.listen(0, '127.0.0.1', d)); const at = `http://127.0.0.1:${srv.address().port}`;
  const install = (args, more = {}) => new Promise((d) => { const c = spawn(process.execPath, [bin, '--yes', '--token', 'cf-test', ...args], { env: { ...process.env, MAZEL_API_BASE: `${at}/v4`, MAZEL_PORTAL_BASE: at, ...more } }); let out = ''; c.stdout.on('data', (x) => { out += x; }); c.stderr.on('data', (x) => { out += x; }); c.on('close', (code) => d({ code, out })); });
  globalThis.Date = RealDate;
  const start = cloud('lena@mazel', 'https://mazel.lena.example', 'tok-lena'); portals['https://mazel.lena.example'] = start;
  const f = await makeFile('https://mazel.lena.example'), path = join(tmp, 'lena.mazel'); fs.writeFileSync(path, f.bytes);
  const none = await install(['--import', path]); ok('the installer does nothing at all without the code', none.code === 1 && /needs its code/.test(none.out) && !uploads.length, none.out.slice(-60));
  here = { ...cloud('', at, 'tok-new'), DIRECTORY_URL: 'none' };
  const one = await install(['--import', path], { MAZEL_MOVE_CODE: f.code, MAZEL_TOKEN: 'tok-new' });
  ok('npx create-mazel --import opens the file on a new Cloudflare portal', one.code === 0 && /lena@mazel lives here now/.test(one.out) && here.rows.has('memory:card.md'), one.out.slice(-200));
  ok('and neither the code nor the file\'s key is printed', !one.out.includes(f.code) && !one.out.includes(JSON.parse(here.rows.get('config:signing').v).priv.d));
  // It moves on to a machine, and back, after that machine was switched off.
  portals[at] = here; const g = await makeFile(at); here.rows.set('config:moving', { k: 'config:moving', v: JSON.stringify({ at: new Date(Date.now() - 60000).toISOString(), to: 'https://off.example' }), exp: null }); exists = true; fs.writeFileSync(path, g.bytes);
  const two = await install(['--import', path], { MAZEL_MOVE_CODE: g.code, MAZEL_PRIVATE_LINK: `${at}/mcp?token=tok-new` });
  ok('and it moves back into the old portal, even when that one points at a machine that is off', two.code === 0 && /lena@mazel lives here now/.test(two.out) && !here.rows.has('config:moving'), two.out.slice(-200));
  const bad = await install(['--import', path], { MAZEL_MOVE_CODE: g.code, MAZEL_PRIVATE_LINK: 'guess' }); ok('not with a private link that is not its own', bad.code === 1 && /not this portal's private link/.test(bad.out), bad.out.slice(-80));
  srv.close(); srv.closeAllConnections(); }
fs.rmSync(tmp, { recursive: true, force: true });
console.log(`\nmove: ${pass} passed, ${fail} failed`); process.exit(fail ? 1 : 0);
