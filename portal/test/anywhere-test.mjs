// The portal on any machine: one file, no packages, no account. The same portal, the same rules,
// and the things a machine at home has to get right that a cloud gets for nothing.
// Every person in here is invented.
import { worker, createHost, fileStore, guardedFetch, isPrivate, whatIsNew, openTunnel, inTheBook } from '../anywhere/mazel.mjs';
import cloud from '../create-mazel/worker/index.js';
import directory from './_directory.mjs';
import { run, makePeer } from '../../haah/conformance.mjs';
import { execFileSync, spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path';
import { fileURLToPath } from 'node:url';

let pass = 0, fail = 0;
const ok = (l, c, x = '') => { console.log((c ? 'PASS ' : 'FAIL ') + l + (x ? '  -> ' + String(x).replace(/\s+/g, ' ').slice(0, 150) : '')); c ? pass++ : fail++; };
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'mz-'));
const file = (f) => fileURLToPath(new URL('../anywhere/' + f, import.meta.url));
const realFetch = globalThis.fetch;

// ---- the files ----
ok('mazel.mjs and the install file are what the code writes now', (() => { try { execFileSync(process.execPath, [file('build.mjs'), '--check'], { stdio: 'pipe' }); return true; } catch (e) { console.log(String(e.stdout)); return false; } })());
const md = fs.readFileSync(file('MAZEL-AGENT.md'), 'utf8'), prog = fs.readFileSync(file('mazel.mjs'), 'utf8');
ok('the install file names the exact program', md.includes(createHash('sha256').update(prog).digest('hex')));
ok('it uses no packages', !/^import .* from '(?!node:)/m.test(prog) && !/require\(/.test(prog));
ok('it asks the person first, and ends with a line for the agent\'s own heartbeat', md.indexOf('Ask first') < md.indexOf('Get the program') && /Add this line to your heartbeat/.test(md) && /mazel\.mjs check/.test(md));
ok('it needs no one lab\'s agent', !/claude|chatgpt|openai|anthropic|gemini/i.test(md));
const RETIRED = /\b(haves|ghosts?|tribes?|tiers?|casts?|witness\w*|known cards?|memory file|box|mailbox|doorbell|pulse|intros?|warm note|vouch\w*)\b/i;
ok('WORDS: it uses none of the retired words', !RETIRED.test(md), (md.match(RETIRED) || [])[0]);

// ---- keeping things ----
{
  const d = tmp(), f = path.join(d, 'portal.json'); const s = fileStore(f);
  await s.put('a:1', 'one'); await s.put('a:2', 'two', { expirationTtl: 1 }); await s.put('b:1', 'x'); await s.delete('b:1');
  ok('what is kept is there after a restart', (await fileStore(f).get('a:1')) === 'one' && (await fileStore(f).get('b:1')) === null);
  ok('only this user can read it', (fs.statSync(f).mode & 0o777) === 0o600);
  const j = JSON.parse(fs.readFileSync(f)); j['a:2'].x = Date.now() - 1; fs.writeFileSync(f, JSON.stringify(j));
  const t = fileStore(f); ok('what has run out is gone, and is cleared away', (await t.get('a:2')) === null && (await t.list({ prefix: 'a:' })).keys.length === 1 && t.sweep() === 1);
  ok('a name like __proto__ is only a name', (await t.get('__proto__')) === null && (await t.get('constructor')) === null);
  fs.writeFileSync(f, '{"half'); let said = ''; try { fileStore(f); } catch (e) { said = e.message; }
  ok('a damaged file stops it, untouched, instead of starting empty over it', /Nothing was started/.test(said) && fs.readFileSync(f, 'utf8') === '{"half');
}

{ let n = 0; const late = async () => { if (++n < 3) throw new Error('no such place'); }, never = async () => { throw new Error('no such place'); };
  ok('a new address is said only when it can be found, and a book that never answers does not hold the portal up', (await inTheBook('https://new.example', { ask: late, every: 1 })) === true && n === 3 && (await inTheBook('https://new.example', { ask: never, tries: 4, every: 1 })) === false); }
// ---- calling out ----
{
  ok('private addresses are known for what they are', ['127.0.0.1', '10.1.2.3', '172.20.0.1', '192.168.1.1', '169.254.169.254', '100.64.0.1', '0.0.0.0', '::1', 'fd00::1', 'fe80::1', '::ffff:10.0.0.1'].every(isPrivate) && !['1.1.1.1', '172.32.0.1', '2606:4700::1111'].some(isPrivate));
  let called = 0; const g = (ips) => guardedFetch(async () => { called++; return new Response('ok'); }, async () => ips.map(address => ({ address })));
  const refused = async (u, ips) => { try { await g(ips)(u); return false; } catch { return true; } };
  ok('an address a stranger gives that leads into the house is never called', (await refused('https://router.evil.example/card', ['192.168.1.1'])) && (await refused('https://mixed.example/', ['1.1.1.1', '127.0.0.1'])) && (await refused('http://plain.example/', ['1.1.1.1'])) && (await refused('https://[::1]/', [])) && called === 0);
  ok('a public one is', !(await refused('https://fine.example/', ['1.1.1.1'])) && called === 1);
}

// ---- the same portal, introduced to one in the cloud ----
const R = 'https://directory.any.example', renv = { DIRECTORY: (() => { const m = new Map(); return { m, get: async k => m.get(k) ?? null, put: async (k, v) => m.set(k, v), delete: async k => m.delete(k), list: async ({ prefix }) => ({ keys: [...m.keys()].filter(k => k.startsWith(prefix)).map(name => ({ name })), list_complete: true }) }; })() };
const doors = {};
globalThis.fetch = async (u, i = {}) => { const url = String(u instanceof Request ? u.url : u), o = new URL(url).origin; if (o.startsWith('http://127')) return realFetch(u, i); if (o === R) return directory.fetch(new Request(url, i), renv); return doors[o] ? doors[o](new Request(url, i)) : new Response('gone', { status: 530 }); };
const listen = (s) => new Promise(r => s.listen(0, '127.0.0.1', () => r(s.address().port)));
async function home(dir, origin) {
  const h = await createHost({ worker, dir, origin, directory: R }); h.port = await listen(h.publicDoor); h.ownPort = await listen(h.ownDoor);
  doors[origin] = async (r) => { const u = new URL(r.url); return realFetch(`http://127.0.0.1:${h.port}${u.pathname}${u.search}`, { method: r.method, headers: { accept: r.headers.get('accept') || '*/*', 'content-type': r.headers.get('content-type') || '' }, ...(r.method === 'POST' ? { body: await r.text() } : {}), redirect: 'manual' }); };
  h.call = async (name, args = {}) => (await (await realFetch(`http://127.0.0.1:${h.ownPort}/mcp`, { method: 'POST', headers: { authorization: `Bearer ${h.token}`, 'content-type': 'application/json' }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: args } }) })).json()).result.content[0].text;
  h.close = () => Promise.all([h.publicDoor, h.ownDoor].map(s => new Promise(r => { s.closeAllConnections(); s.close(r); }))); return h; }
const C = 'https://mazel.cloud.example', cenv = { HANDLE: 'orla@mazel', PERSONA: '', NEED: '', HAVE: 'kiln-building', INBOX_TOKEN: 't', DIRECTORY_URL: R, PORTAL_ORIGIN: C, MAILBOX: (() => { const m = new Map(); return { m, get: async k => m.get(k) ?? null, put: async (k, v) => m.set(k, v), delete: async k => m.delete(k), list: async ({ prefix }) => ({ keys: [...m.keys()].filter(k => k.startsWith(prefix)).map(name => ({ name })), list_complete: true }) }; })() };
doors[C] = (r) => cloud.fetch(r, cenv);
const ccall = async (name, args = {}) => (await (await cloud.fetch(new Request(C + '/mcp', { method: 'POST', headers: { 'content-type': 'application/json', authorization: 'Bearer t' }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: args } }) }), cenv)).json()).result.content[0].text;
await ccall('pulse');
const dir = tmp(); let h = await home(dir, 'https://first.tunnel.example');
await h.tick();
ok('a portal with no card yet says nothing to anyone', ![...renv.DIRECTORY.m.keys()].some(k => /unnamed|you/.test(k + renv.DIRECTORY.m.get(k))));
{ const early = await h.call('connect', { link: C + '/card', confirmed: true }); ok('a yes before there is a card is not sent, and it says the card comes first', /^Not sent yet\. Your card is not up/.test(JSON.parse(early).tell_them), early); }
await h.call('update_card', { handle: 'piet@mazel', persona: 'Piet throws pots.', add_have: ['stoneware'], add_need: ['kiln-building'], confirmed: true });
for (let i = 0; i < 50 && !renv.DIRECTORY.m.get('dir:piet'); i++) await new Promise((r) => setTimeout(r, 100));
ok('the directory knows the name as soon as the first card is written, without waiting for the timer', !!renv.DIRECTORY.m.get('dir:piet')); await h.tick();
ok('its handle is in the directory, at its own address', JSON.parse(renv.DIRECTORY.m.get('dir:piet')).rpc === 'https://first.tunnel.example/a2a');
const conf = await run({ target: 'https://first.tunnel.example', peer: await (async () => { const p = await makePeer('https://peer.conf.example'); doors[p.origin] = (r) => p.handle_(r); return p; })(), waitMs: 1000, log: () => {}, ownerSaysYes: (id) => h.call('respond_intro', { intro_id: id, decision: 'accepted', confirmed: true }) });
ok('it passes the whole HAAH test, like any portal', conf.failed === 0, `${conf.results.length} checks; ${conf.results.filter(r => !r.ok).map(r => r.what)}`);
await whatIsNew(h.store);
const link = JSON.parse(await h.call('my_card')).links.find(l => l.side === 'NEED').link;
await ccall('open_link', { link, confirmed: true });
let news = await whatIsNew(h.store);
ok('the heartbeat check asks for the yes, with who and what', news.length === 1 && news[0].what === 'yes or no' && news[0].from === 'orla@mazel' && /kiln building/.test(news[0].about), JSON.stringify(news));
ok('and asks once', (await whatIsNew(h.store)).length === 0);
await h.call('respond_intro', { intro_id: news[0].id, decision: 'accepted', confirmed: true });
news = await whatIsNew(h.store);
ok('then says both said yes, and who writes first', news.length === 1 && news[0].what === 'both said yes' && news[0].you_write_first, JSON.stringify(news));
await h.call('thread_send', { context_id: news[0].thread, text: 'A 60-litre gas kiln, please', confirmed: true });
ok('a message crosses', /60-litre/.test(await ccall('thread_read', { context_id: news[0].thread })));

// ---- who may come in ----
const pub = (p, o = {}) => realFetch(`http://127.0.0.1:${h.port}${p}`, o);
ok('the owner\'s tools are not on the public address, even with the key', (await pub('/mcp', { method: 'POST', headers: { authorization: `Bearer ${h.token}` }, body: '{}' })).status === 404 && (await pub('/memory?token=' + h.token)).status === 404);
const ownReq = (hd) => realFetch(`http://127.0.0.1:${h.ownPort}/check`, { headers: hd });
ok('on this machine they need the key', (await ownReq({})).status === 401 && (await ownReq({ authorization: 'Bearer x' })).status === 401);
ok('and a web page open in a browser here cannot use them', (await ownReq({ authorization: `Bearer ${h.token}`, origin: 'https://evil.example' })).status === 403);
for (let i = 0; i < 3; i++) await pub('/a2a', { method: 'POST', headers: { 'content-type': 'application/json', 'cf-connecting-ip': `9.9.9.${i}`, 'x-forwarded-for': `8.8.8.${i}` }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'SendMessage', params: { message: { messageId: 'm' + i, role: 'ROLE_USER', parts: [{ text: 'hi' }] } } }) });
ok('a caller cannot look like many by writing a header', (await h.store.list({ prefix: 'cap:a2a:ip:' })).keys.length === 1);
ok('too much is refused', (await pub('/a2a', { method: 'POST', body: 'x'.repeat(1100000) }).catch(() => ({ status: 413 }))).status === 413);

// ---- the address changes, the person does not ----
const key1 = JSON.parse(await h.call('my_card')).identity.publicKey; await h.close(); delete doors['https://first.tunnel.example'];
h = await home(dir, 'https://second.tunnel.example'); await h.tick();
ok('after a restart at a new address: the same key, the same handle, the same threads', JSON.parse(await h.call('my_card')).identity.publicKey === key1 && /60-litre/.test(await h.call('thread_read', { context_id: news[0].thread })));
ok('the directory knows the new address', JSON.parse(renv.DIRECTORY.m.get('dir:piet')).rpc === 'https://second.tunnel.example/a2a');
await ccall('thread_send', { context_id: news[0].thread, text: 'Firing on Tuesday', confirmed: true });
const thread = news[0].thread; news = await whatIsNew(h.store);
ok('and the other person\'s next message finds it, with nothing done by anyone', /Firing on Tuesday/.test(await h.call('thread_read', { context_id: thread })));
ok('which the next check says', news.some(n => n.what === 'a message' && n.from === 'orla@mazel'), JSON.stringify(news));
await h.close();

// ---- as a program, the way an agent runs it ----
{
  const d = tmp(), bin = path.join(d, 'cloudflared'); fs.writeFileSync(bin, '#!/bin/sh\necho "INF |  https://api.trycloudflare.com" >&2\necho "INF |  https://a-made-up-name.trycloudflare.com  |" >&2\nexec sleep 60\n', { mode: 0o755 });
  const env = { ...process.env, MAZEL_DIR: path.join(d, 'home'), MAZEL_CLOUDFLARED: bin, MAZEL_DIRECTORY_URL: 'none' };
  const sh = (...a) => { try { return { out: execFileSync(process.execPath, [file('mazel.mjs'), ...a], { env, encoding: 'utf8' }), code: 0 }; } catch (e) { return { out: String(e.stdout), code: e.status }; } };
  ok('before it is opened, check says how to', /start/.test(sh('check').out));
  ok('start says where it is', /^🌀 Open at https:\/\/a-made-up-name\.trycloudflare\.com/.test(sh('start').out));
  ok('starting twice opens one', /Already open/.test(sh('start').out));
  const first = sh('call', 'my_card').out; ok('a tool can be used from the command line, and a new portal says how to write the card', /username/.test(first) && !/handle/.test(first));
  const secret = fs.readFileSync(path.join(d, 'home', 'key'), 'utf8');
  ok('the key is in none of what it prints or logs', !first.includes(secret) && !sh('status').out.includes(secret) && !fs.readFileSync(path.join(d, 'home', 'log.txt'), 'utf8').includes(secret));
  ok('with nothing new, check prints nothing at all', sh('check').out === '');
  process.kill(JSON.parse(fs.readFileSync(path.join(d, 'home', 'running.json'))).pid, 'SIGKILL');
  ok('if the machine went down, the next check brings it back', sh('check').out === '' && /Open at/.test(sh('status').out));
  ok('stop stops it', /Closed/.test(sh('stop').out) && sh('status').code === 1);
  env.MAZEL_CLOUDFLARED = path.join(d, 'nowhere'); fs.rmSync(path.join(d, 'home', 'running.json'), { force: true });
  const none = sh('start'); ok('with no way to an address it says exactly what to do', none.code === 1 && /install cloudflared, which needs no account/.test(none.out) && /--url/.test(none.out), none.out);
  // No free address to be had: it says so, and nothing is left running that a second start would double.
  const quick = path.join(d, 'quick.mjs'); fs.writeFileSync(quick, fs.readFileSync(file('mazel.mjs'), 'utf8').replace('for (let i = 0; i < 90; i++) { await new Promise((r) => setTimeout(r, 1000)); const up', 'for (let i = 0; i < 4; i++) { await new Promise((r) => setTimeout(r, 1000)); const up'));
  const left = () => { try { return execFileSync('pgrep', ['-f', `${quick} serve`], { encoding: 'utf8' }).trim(); } catch { return ''; } }, sq = (...a) => { try { return { out: execFileSync(process.execPath, [quick, ...a], { env, encoding: 'utf8' }), code: 0 }; } catch (e) { return { out: String(e.stdout), code: e.status }; } };
  env.MAZEL_CLOUDFLARED = path.join(d, 'full'); fs.writeFileSync(env.MAZEL_CLOUDFLARED, '#!/bin/sh\necho "quick tunnel provisioning failed with status 429: error code: 1015" >&2\nexit 1\n', { mode: 0o755 });
  const f = sq('start'); ok('with no free address left it says so in plain words, and nothing keeps running', f.code === 1 && /has no free address for this internet connection right now/.test(f.out) && !left(), f.out + left());
  ok('and the log holds the reason', /no address: .*429/.test(fs.readFileSync(path.join(d, 'home', 'log.txt'), 'utf8')));
  env.MAZEL_CLOUDFLARED = path.join(d, 'silent'); fs.writeFileSync(env.MAZEL_CLOUDFLARED, '#!/bin/sh\nexec sleep 60\n', { mode: 0o755 });
  const q = sq('start'); await new Promise((r) => setTimeout(r, 500)); ok('with no answer at all it says that, and nothing keeps running either', q.code === 1 && /got no address on the internet/.test(q.out) && !left(), q.out + left());
  env.MAZEL_CLOUDFLARED = bin; ok('and once there is an address, the next check opens it: the old reason is not kept', sh('check').code === 0 && /Open at/.test(sh('status').out)); sh('stop');
}
console.log(`\nanywhere: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
