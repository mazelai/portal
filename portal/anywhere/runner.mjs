// The part of mazel.mjs that is not the portal: a place to keep things, a timer, a front door and
// a few commands, so the same portal runs on any machine with Node and no account anywhere.
// build.mjs puts this file and the release worker together into one file.
import { createServer } from 'node:http';
import { spawn, spawnSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { lookup, Resolver } from 'node:dns/promises';
import { isIP } from 'node:net';
import { homedir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import fs from 'node:fs';
import { isSigned, releaseOf, newer, sha256, RELEASE_KEY, RELEASES } from '../create-mazel/lib/signed.js';
export const VERSION = 'source';

const TIMER_MS = 30 * 60 * 1000;

// ---- keeping things ----
// One file, readable by this user only, replaced whole on every change so a crash leaves the old
// one or the new one and never half of each. The portal writes rarely, so whole is fine.
export function fileStore(path) {
  let data = {};
  try { data = JSON.parse(fs.readFileSync(path, 'utf8')); }
  catch (e) { if (e.code !== 'ENOENT') throw new Error(`${path} cannot be read (${e.message}). Nothing was started, so nothing in it was touched.`); }
  const save = () => {
    const tmp = `${path}.${process.pid}.tmp`;
    const fd = fs.openSync(tmp, 'w', 0o600);
    try { fs.writeSync(fd, JSON.stringify(data)); fs.fsyncSync(fd); } finally { fs.closeSync(fd); }
    fs.renameSync(tmp, path);
  };
  // Everything written in the same moment goes to the disk together, and each writer waits until it is there.
  let due = null;
  const saved = () => (due = due || new Promise((done, not) => setImmediate(() => { due = null; try { save(); done(); } catch (e) { not(e); } })));
  const closed = (k) => { if (!/^(config:moving$|session:|cap:own-code:)/.test(k) && live('config:moving')) throw new Error('this portal is closed while it moves'); };
  const live = (k) => { const r = Object.hasOwn(data, k) ? data[k] : null; return r && (!r.x || r.x > Date.now()) ? r : null; };
  return {
    async get(k) { const r = live(k); return r ? r.v : null; },
    async put(k, v, o) { closed(k); data[k] = { v: String(v), ...(o && o.expirationTtl ? { x: Date.now() + o.expirationTtl * 1000 } : {}) }; await saved(); },
    async delete(k) { closed(k); if (Object.hasOwn(data, k)) { delete data[k]; await saved(); } },
    async count(k, cap, ttl) { closed(k); const r = live(k), n = r ? Number(r.v) || 0 : 0; if (n >= cap) return false; data[k] = { v: String(n + 1), ...(ttl ? { x: Date.now() + ttl * 1000 } : {}) }; await saved(); return true; },
    async list({ prefix = '' } = {}) { return { keys: Object.keys(data).filter((k) => k.startsWith(prefix) && live(k)).sort().map((name) => ({ name, ...(data[name].x ? { expiration: Math.round(data[name].x / 1000) } : {}) })), list_complete: true }; },
    async dump() { return Object.keys(data).filter((k) => live(k)).sort().map((k) => [k, data[k].v, data[k].x || null]); },
    async replace(rows) { data = Object.fromEntries(rows.map(([k, v, x]) => [k, { v: String(v), ...(x ? { x } : {}) }])); save(); },
    sweep() { let n = 0; for (const k of Object.keys(data)) if (!live(k)) { delete data[k]; n++; } if (n) save(); return n; },
  };
}

// ---- calling out ----
// A portal calls addresses strangers give it. On a machine inside a home or an office those must
// never be the machines around it, so every address is looked up first and private ones refused.
// An address is turned into numbers first. The same one can be written many ways, and only the
// numbers say where it leads.
const v4Private = (n) => { const a = n >>> 24, b = (n >>> 16) & 255; return a === 0 || a === 10 || a === 127 || a >= 224 || (a === 100 && b >= 64 && b <= 127) || (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31) || (a === 192 && (b === 168 || b === 0)) || (a === 198 && (b === 18 || b === 19)); };
const v4Number = (v) => v.split('.').reduce((n, x) => n * 256 + Number(x), 0);
export function isPrivate(ip) {
  const v = String(ip).trim().toLowerCase().split('%')[0];
  if (isIP(v) === 4) return v4Private(v4Number(v));
  if (isIP(v) !== 6) return true;                       // not an address at all: nowhere to call
  const [left, right = null] = new URL(`http://[${v}]/`).hostname.slice(1, -1).split('::').map((x) => (x ? x.split(':').map((h) => parseInt(h, 16)) : []));
  const g = right === null ? left : [...left, ...Array(8 - left.length - right.length).fill(0), ...right];
  const inside = (hi, lo) => v4Private(((hi << 16) | lo) >>> 0), zero = (n) => g.slice(0, n).every((x) => x === 0);
  if (zero(8) || (zero(7) && g[7] === 1)) return true;
  if ((zero(5) && g[5] === 0xffff) || zero(6) || (zero(4) && g[4] === 0xffff && g[5] === 0)) return inside(g[6], g[7]);    // an older address inside a newer one
  if (g[0] === 0x64 && g[1] === 0xff9b) return true;
  if (g[0] === 0x2002) return inside(g[1], g[2]);
  return (g[0] & 0xfe00) === 0xfc00 || (g[0] & 0xffc0) === 0xfe80 || (g[0] & 0xffc0) === 0xfec0 || (g[0] & 0xff00) === 0xff00;
}
export function guardedFetch(real, find = lookup) {
  return async (input, init = {}) => {
    const u = new URL(input instanceof Request ? input.url : String(input));
    if (u.protocol !== 'https:') throw new Error('only https addresses are called');
    const host = u.hostname.replace(/^\[|\]$/g, '');
    const ips = isIP(host) ? [{ address: host }] : await find(host, { all: true });
    if (!ips.length || ips.some((x) => isPrivate(x.address))) throw new Error('that address is on a private network');
    return real(input, { ...init, redirect: init.redirect || 'manual', signal: init.signal || AbortSignal.timeout(20000) });
  };
}

// ---- the host ----
export async function createHost({ worker, dir, origin, directory, env: more = {}, viaTunnel = false, behindProxy = false }) {
  fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
  const store = fileStore(join(dir, 'portal.json'));
  const keyFile = join(dir, 'key');
  if (!fs.existsSync(keyFile)) fs.writeFileSync(keyFile, randomBytes(32).toString('hex'), { mode: 0o600, flag: 'wx' });
  const token = fs.readFileSync(keyFile, 'utf8').trim();
  // The owner's code: it opens the portal's own page in any browser. Whoever is at this machine can read it.
  const codeFile = join(dir, 'owner-code');
  if (!fs.existsSync(codeFile)) fs.writeFileSync(codeFile, randomBytes(12).toString('hex'), { mode: 0o600, flag: 'wx' });
  const code = fs.readFileSync(codeFile, 'utf8').trim();
  const state = { origin }, HERE = { OWN_CALL: '1' };                // a call that came through this machine's own door
  const env = () => ({ ...more, MAILBOX: store, INBOX_TOKEN: token, OWNER_CODE: code, PORTAL_ORIGIN: state.origin, OWN_DOOR: '1', ...(viaTunnel ? { ADDRESS_MOVES: '1' } : {}), ...(directory ? { DIRECTORY_URL: directory } : {}) });
  const answer = async (req, res, address, here = {}) => {
    const chunks = []; let size = 0;
    const most = req.url === '/move/in' ? 20 * 1024 * 1024 : req.url === '/own/open' && !(await store.get('memory:card.md')) ? 20 * 1024 * 1024 + 100000 : 1024 * 1024;     // a whole portal, and on the page only while there is none here
    for await (const c of req) { size += c.length; if (size > most) { res.writeHead(413).end(); return; } chunks.push(c); }
    const headers = new Headers();
    for (const [k, v] of Object.entries(req.headers)) if (!/^(cf-|x-forwarded|connection$|transfer-encoding$|host$|content-length$)/i.test(k)) headers.set(k, Array.isArray(v) ? v.join(', ') : v);
    headers.set('x-mazel-caller', address);                          // set here, over anything sent
    const r = await worker.fetch(new Request(state.origin + req.url, { method: req.method, headers, ...(chunks.length ? { body: Buffer.concat(chunks) } : {}) }), { ...env(), ...here });
    const out = {}; r.headers.forEach((v, k) => { if (k !== 'set-cookie') out[k] = v; });
    const cookies = r.headers.getSetCookie(); if (cookies.length) out['set-cookie'] = cookies;
    res.writeHead(r.status, out); res.end(Buffer.from(await r.arrayBuffer()));
  };
  // The path is put behind this portal's own address, so it has to be a path. A whole address, or anything else that does
  // not begin with a slash, would change the address in front of it.
  const safely = (f) => (req, res) => !req.url.startsWith('/') ? void res.writeHead(400, { 'content-type': 'application/json' }).end('{"error":"that is not a path"}') : f(req, res).catch((e) => { console.error(new Date().toISOString(), e.message); if (!res.headersSent) res.writeHead(500, { 'content-type': 'application/json' }); res.end('{"error":"this portal could not answer"}'); });
  // Who is calling, for counting. Never taken from a header a caller can write: the tunnel sets its
  // own, a proxy appends to the end, and otherwise it is the socket.
  // Every portal on Cloudflare calls from one and the same address, and then the tunnel says which portal it is.
  const tunnelled = (req) => { const ip = String(req.headers['cf-connecting-ip'] || 'unknown').trim(); return /^2a06:98c0:3600:/i.test(ip) ? `portal ${String(req.headers['cf-worker'] || 'unknown').trim().toLowerCase().slice(0, 120)}` : ip; };
  const caller = (req) => viaTunnel ? tunnelled(req) : behindProxy ? String(req.headers['x-forwarded-for'] || '').split(',').pop().trim() || 'unknown' : req.socket.remoteAddress || 'unknown';
  // The public door has the card, the items, the A2A address and the inbox page. The owner's tools
  // are on a second door that only this machine can reach. Once the owner has made a private link on
  // their page, that link opens the tools from outside too. This machine's own key never does.
  const publicDoor = createServer(safely(async (req, res) => {
    let path = ''; try { path = new URL(req.url, 'https://here.invalid').pathname; } catch { path = '/mcp'; }      // as the portal will read it, dots and all
    if (/^\/(memory|move\/in)(\/|$)/.test(path) || (/^\/mcp(\/|$)/.test(path) && !(await store.get('config:new-link')))) { res.writeHead(404, { 'content-type': 'application/json' }); res.end('{"error":"not found"}'); return; }
    await answer(req, res, caller(req));
  }));
  // A card refresh that is due is asked for at the next check, once a day until it is done. The portal
  // says whether it is due.
  // Only an agent that is always on asks this, on its own clock. So the portal gives it a day before it rings a phone.
  const alwaysOn = async () => { const day = new Date().toISOString().slice(0, 10), a = JSON.parse((await store.get('config:always-on')) || '{}'); if (!a.since || Date.parse(day) - Date.parse(a.since) >= 7 * 86400000) await store.put('config:always-on', JSON.stringify({ ...a, since: day })); };
  const cardRefresh = async () => {
    const day = new Date().toISOString().slice(0, 10); if ((await store.get('runner:refresh-asked')) === day) return [];
    const r = await (await worker.fetch(new Request(`${state.origin}/mcp`, { method: 'POST', headers: { 'content-type': 'application/json', authorization: `Bearer ${token}` }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'card_items', arguments: { action: 'refresh' } } }) }), { ...env(), ...HERE, ROUTINE: '1' })).json();
    if (!/^CARD REFRESH IS DUE/.test(((r.result || {}).content || [{}])[0].text || '')) return [];
    await store.put('runner:refresh-asked', day); return [{ what: 'card refresh' }];
  };
  // The program puts a new version in by itself, once a day at most. The portal looks for one, and update checks who signed it.
  const newVersion = async () => { const day = new Date().toISOString().slice(0, 10), v = await store.get('config:newest'); if (!v || !newer(v, VERSION) || (await store.get('config:update-failed')) === v || (await store.get('runner:update-day')) === day || (await store.get('config:moving'))) return false; await store.put('runner:update-day', day); return true; };
  // How an update by itself ended. The portal shows a row about it the next day, and does not try a version again that did not work here.
  const updated = async (r) => { if (r.version && r.worked === true) { await store.put('config:updated', JSON.stringify({ at: Date.now(), version: r.version, new: r.new })); await store.delete('config:update-off'); } else if (r.version && r.worked === false) await store.put('config:update-failed', r.version); else if (r.off) await store.put('config:update-off', 'here'); };
  // The timer tells the directory who lives here. When the first card is written it runs at once, so that the first person
  // the owner writes to can check the name, and not half an hour later.
  let card = !!(await store.get('config:claimed'));
  const firstCard = async () => { if (card || !(await store.get('config:claimed'))) return; card = true; setTimeout(tick, 0); };
  const ownDoor = createServer(safely(async (req, res) => {
    const host = String(req.headers.host || '').split(':')[0];
    if (!['127.0.0.1', 'localhost'].includes(host) || req.headers.origin) { res.writeHead(403).end(); return; }   // a web page in a browser here is not the owner
    if (req.headers.authorization !== `Bearer ${token}`) { res.writeHead(401).end(); return; }
    if (req.url === '/check') { await alwaysOn(); res.writeHead(200, { 'content-type': 'application/json' }); res.end(JSON.stringify([...(await whatIsNew(store)), ...(await cardRefresh())])); return; }
    if (req.url === '/status') { res.writeHead(200, { 'content-type': 'application/json' }); res.end(JSON.stringify({ address: state.origin })); return; }
    if (req.url === '/updated' && req.method === 'POST') { const c = []; for await (const x of req) c.push(x); await updated(JSON.parse(Buffer.concat(c).toString())); res.writeHead(200, { 'content-type': 'application/json' }); res.end('{"ok":true}'); return; }
    if (req.url === '/run') { await tick(); res.writeHead(200, { 'content-type': 'application/json' }); res.end('{"ok":true}'); return; }
    await answer(req, res, 'this machine', HERE); if (/^\/mcp/.test(req.url)) await firstCard();
  }));
  const tick = async () => { store.sweep(); const waits = []; try { await worker.scheduled({}, env(), { waitUntil: (p) => waits.push(p) }); await Promise.all(waits); } catch (e) { console.error(new Date().toISOString(), 'timer:', e.message); } };
  return { store, token, publicDoor, ownDoor, tick, newVersion, setOrigin(o) { state.origin = o; }, get origin() { return state.origin; } };
}

// What check prints is read by an AI that is told to do what it says. So a command is printed only
// around an id that is an id, and what somebody else wrote is one short line between marks (H1).
const anId = (v) => /^[0-9a-f]{32}$/.test(String(v || ''));
const line = (v, max = 300) => String(v == null ? '' : v).replace(/[\u0000-\u001f\u007f-\u009f\u200b-\u200f\u2028-\u202e\u2060-\u2069\ufeff]+/g, ' ').replace(/<<\/?peer>>/gi, ' ').replace(/\s+/g, ' ').trim().slice(0, max);
const theirs = (v, max) => (line(v, max) ? `<<peer>>${line(v, max)}<</peer>>` : '');
const aHandle = (v) => (/^[a-z0-9][a-z0-9._-]*(@[a-z0-9.-]+)?$/i.test(String(v || '')) && String(v).length <= 200 ? String(v) : theirs(v, 60) || 'somebody');
export function sayNews(news) {
  const out = [];
  for (const n of news) {
    if (n.what === 'card refresh') { out.push(`DO THIS NOW, and ask your person nothing: a card refresh is due. This gives the steps:\n  node mazel.mjs call card_items '{"action":"refresh"}'`); continue; }
    if (n.what === 'their card') { out.push(`TELL YOUR PERSON, from their portal: ${line(n.text, 1500)}`); continue; }
    if (!anId(n.what === 'yes or no' ? n.id : n.thread)) continue;
    if (n.what === 'yes or no') out.push(`ASK YOUR PERSON, yes or no. ${line(n.about) || 'An introduction'}. From ${aHandle(n.from)}.${n.mine ? ` ${line(n.mine)}` : ''}${n.why ? ` They say: ${theirs(n.why)}` : ''}${n.words ? ` Their words: ${theirs(n.words, 500)}` : ''}\n  Their yes or no goes here: node mazel.mjs call respond_intro '${JSON.stringify({ intro_id: n.id, decision: 'accepted', confirmed: true })}'   (or "declined")`);
    else if (n.what === 'both said yes') out.push(`TELL YOUR PERSON: both said yes. They are in a thread with ${String(n.with).split(', ').map(aHandle).join(', ')}.${n.you_write_first ? ' Your person writes first.' : ''}\n  node mazel.mjs call thread_read '${JSON.stringify({ context_id: n.thread })}'`);
    else out.push(`TELL YOUR PERSON: a message from ${String(n.from).split(', ').map(aHandle).join(', ')}.\n  node mazel.mjs call thread_read '${JSON.stringify({ context_id: n.thread })}'`);
  }
  return out;
}

// What the owner has not been told yet, once each. This is what the agent's own heartbeat asks for.
export async function whatIsNew(store) {
  if (await store.get('config:moving')) return [];        // closed for a move: the other one tells them
  const told = JSON.parse((await store.get('runner:told')) || '{}');
  const read = async (prefix) => Promise.all((await store.list({ prefix })).keys.map(async (k) => JSON.parse(await store.get(k.name))));
  // Everybody is called by the username they set: whole, letter for letter.
  const typed = new Map((await read('known:')).map((c) => [c.handle, c.username])), called = (h) => { const f = String(h).split('@')[0], t = String(typed.get(h) || '').split('@')[0]; return t.toLowerCase() === f.toLowerCase() ? t + String(h).slice(f.length) : h; };
  const news = [], now = {};
  for (const i of await read('intro:')) {
    if (i.direction !== 'received' || i.state !== 'proposed' || i.crossed || i.origin === 'tribe') continue;
    now[`i:${i.id}`] = 1;
    if (!told[`i:${i.id}`]) news.push({ what: 'yes or no', id: i.id, from: i.from && (i.from.handle ? called(i.from.handle) : i.from.name), about: i.connect ? 'Somebody wants to connect their AI with your person\'s' : i.item ? `${i.item.side}: ${i.item.text}` : undefined, why: i.connect ? undefined : i.why, words: i.words });
  }
  for (const f of await read('fit:')) {
    if (f.state !== 'asked') continue;
    now[`i:${f.id}`] = 1;
    if (!told[`i:${f.id}`]) news.push({ what: 'yes or no', id: f.id, from: called(f.handle), about: `${f.mine.side}: ${f.mine.text}`, mine: `Your agents matched it with their ${f.theirs.side === 'NEED' ? 'NEED' : 'HAS'}.`, words: f.theirs.text });
  }
  for (const m of await read('msg:')) if (m.notice === 'card' && m.mine) { const k = `n:${m.id}`; now[k] = 1; if (!told[k]) news.push({ what: 'their card', text: m.text }); }
  for (const c of await read('conv:')) {
    const other = (c.participants || []).filter((p) => !p.me).map((p) => (p.handle ? called(p.handle) : p.name)).join(', ');
    if (c.humansJoinedAt) { const k = `y:${c.contextId}`; now[k] = 1; if (!told[k]) news.push({ what: 'both said yes', thread: c.contextId, with: other, you_write_first: !!(c.pending && c.pending.who === 'me') }); }
    if (c.unread && c.humans) { const k = `m:${c.contextId}:${c.seq}`; now[k] = 1; if (!told[k]) news.push({ what: 'a message', thread: c.contextId, from: other }); }
  }
  if (news.length) await store.put('runner:told', JSON.stringify(now));
  return news;
}

// ---- checking a signed file, wherever it was found ----
// A record, a card or an item is worth what its signature says and nothing else. This needs the file
// and a public key, and asks no host anything.
const canonical = (v) => v === null || typeof v !== 'object' ? JSON.stringify(v) : Array.isArray(v) ? '[' + v.map(canonical).join(',') + ']' : '{' + Object.keys(v).sort().filter((k) => v[k] !== undefined).map((k) => JSON.stringify(k) + ':' + canonical(v[k])).join(',') + '}';
const signedBy = async (key, sig, bytes) => { try { if (Buffer.from(String(key), 'base64url').toString('base64url') !== key) return false; return await crypto.subtle.verify({ name: 'Ed25519' }, await crypto.subtle.importKey('raw', Buffer.from(key, 'base64url'), { name: 'Ed25519' }, false, ['verify']), Buffer.from(sig, 'base64url'), bytes); } catch { return false; } };
const cardAlg = (s) => { try { return JSON.parse(Buffer.from(s.protected, 'base64url').toString()).alg === 'EdDSA'; } catch { return false; } };
export async function checkSigned(doc, key) {
  const params = (c) => (((c.capabilities || {}).extensions || []).find((e) => /\/haah\//.test(e.uri)) || {}).params || {};
  if (doc && doc.item && doc.item.sig) doc = doc.item;
  if (doc && Array.isArray(doc.signatures)) {
    const own = params(doc).publicKey, { signatures, mutual, ...card } = doc, empty = (v) => v === '' || (Array.isArray(v) ? !v.length : v && typeof v === 'object' && !Object.keys(v).length);
    const bare = (o, keys) => { const c = { ...o }; for (const k of keys) if (empty(c[k])) delete c[k]; return c; };
    const c = bare(card, ['securitySchemes', 'securityRequirements', 'documentationUrl', 'iconUrl']);
    c.supportedInterfaces = (c.supportedInterfaces || []).map((i) => bare(i, ['tenant'])); c.skills = (c.skills || []).map((k) => bare(k, ['examples', 'inputModes', 'outputModes', 'securityRequirements']));
    const s = signatures[0]; if (!s) return { what: 'card', ok: false, who: doc.name, key: own };
    const ok = cardAlg(s) && await signedBy(key || own, s.signature, Buffer.from(`${s.protected}.${Buffer.from(canonical(c)).toString('base64url')}`));
    return { what: 'card', ok, who: doc.name, key: key || own };
  }
  if (!doc || !doc.sig) return { what: 'not a signed Mazel file', ok: false };
  const { sig, kid, sigs, ...body } = doc, k = key || doc.publicKey;
  return { what: doc.side ? `item (${doc.side})` : doc.cardUrl ? 'username record' : 'signed file', ok: !!k && doc.alg === 'Ed25519' && (await signedBy(k, sig, Buffer.from(canonical(body)))), who: doc.handle || doc.text, key: k };
}

// ---- a public address with no account ----
// cloudflared opens one for nothing and asks for no sign-up. The address is new each time it starts,
// so the portal tells the directory where it is now: the handle and the key stay, the address moves.
// A new address is not in every address book at once, and whoever asks too early is told for minutes that there is no
// such place. So nobody hears the address before Cloudflare's own address book has it, or half a minute has gone by.
export async function inTheBook(address, { ask = null, tries = 30, every = 1000 } = {}) {
  const host = new URL(address).hostname, book = new Resolver({ timeout: 2000, tries: 1 }); book.setServers(['1.1.1.1', '1.0.0.1']);
  for (let i = 0; i < tries; i++) { try { await (ask || ((h) => book.resolve4(h)))(host); return true; } catch { await new Promise((r) => setTimeout(r, every)); } }
  return false;
}
// It runs beside the portal and not inside it, and writes to a file: so it stays open while an update starts the portal
// again, and the address stays. held: the one an earlier start left open. The answer is a function that closes it, or, with
// true, leaves it open.
export function openTunnel(port, onAddress, { bin = 'cloudflared', log, held = null, onOpen = () => {}, onMissing = () => {}, onNone = () => {} } = {}) {
  let stopped = false, pid = 0, wait = 1000, look = null;
  const over = () => { clearInterval(look); if (!stopped) { setTimeout(go, wait); wait = Math.min(wait * 2, 5 * 60 * 1000); } };
  const go = () => {
    if (stopped) return;
    const fd = fs.openSync(log, 'w', 0o600), child = spawn(bin, ['tunnel', '--no-autoupdate', '--url', `http://127.0.0.1:${port}`], { stdio: ['ignore', 'ignore', fd], detached: true }); fs.closeSync(fd); child.unref(); pid = child.pid || 0;
    let got = false; const said = () => { try { return fs.readFileSync(log, 'utf8').slice(-20000); } catch { return ''; } };
    const read = () => { if (got || stopped) return; const m = said().match(/https:\/\/(?!api\.)[a-z0-9-]+\.trycloudflare\.com/); if (m) { got = true; clearInterval(look); wait = 1000; onOpen({ pid, port, address: m[0] }); onAddress(m[0]); } };
    look = setInterval(read, 200);
    child.on('error', (e) => { clearInterval(look); if (e.code === 'ENOENT') { stopped = true; onMissing(); } });
    child.on('exit', () => { read(); if (!stopped && !got) onNone(said().trim().split('\n').pop().slice(0, 300)); over(); });
  };
  if (held) { pid = held.pid; look = setInterval(() => { if (!runs(pid)) over(); }, 2000); onAddress(held.address); } else go();
  return (leave = false) => { stopped = true; clearInterval(look); if (pid && !leave) try { process.kill(pid); } catch { /* it ended already */ } };
}
const runs = (pid) => { try { process.kill(pid, 0); return true; } catch { return false; } };
// Is this number still our own tunnel to that port? After a restart of the machine it can belong to anything.
function isTunnel(t) {
  if (!t || !Number.isInteger(t.pid) || !Number.isInteger(t.port) || !/^https:\/\/[a-z0-9-]+\.trycloudflare\.com$/.test(t.address) || !runs(t.pid)) return false;
  let said = ''; try { said = fs.readFileSync(`/proc/${t.pid}/cmdline`, 'utf8').replace(/\0/g, ' '); } catch { said = String(spawnSync('ps', ['-ww', '-o', 'command=', '-p', String(t.pid)], { encoding: 'utf8' }).stdout || ''); }
  return said.includes(`--url http://127.0.0.1:${t.port}`);
}

// ---- the commands ----
const NO_FREE = 'Cloudflare has no free address for this internet connection right now, so the portal is not open. Start it again later. Nothing is lost.';
const NO_ADDRESS = 'The portal got no address on the internet, so it is not open. Look at the connection and start it again. Nothing is lost.';
const USAGE = `Mazel: your own portal, on this machine.

  node mazel.mjs start            open it and keep it running in the background
      --url https://...           this machine's own public address, if it has one
      --port 8787                 the port that address should reach
      --behind-proxy              the proxy in front of it says who is calling (X-Forwarded-For)
  node mazel.mjs check            say what is new for your person. Prints nothing when nothing is
  node mazel.mjs call TOOL JSON   use one of the portal's tools. "call" alone lists them
                                  @FILE in place of JSON reads it from a file
  node mazel.mjs status           where it is and whether it is up
  node mazel.mjs stop
  node mazel.mjs code             the owner's code, for the portal's own page in a browser
  node mazel.mjs update           get the newest version. Everything is kept

  node mazel.mjs export FILE      put the whole portal in one locked file and close it here
  node mazel.mjs import FILE      open that file, or a backup, on this machine. Asks for the code
      --code-file FILE            or reads it from here
  node mazel.mjs files FOLDER     write the signed card, the record and the items, to serve from anywhere
  node mazel.mjs verify WHAT      check a signed file or https address. --key KEY checks it against a key you hold

Everything is kept in ~/.mazel, or the folder in MAZEL_DIR.`;

// ---- a new version ----
// It is checked the way the update page checks it: the release is signed by the key the owner of Mazel holds, and the
// program is exactly the one that was signed. The old program and a copy of everything kept stay beside it until the new
// one answers. If it does not, the old one is started again.
// byItself: the running portal asked for it. A release goes out over three days, and which day is this portal's own comes from its key.
async function update({ dir, file, readJson, say, isUp, startBehind, own, byItself = false }) {
  const me = fs.realpathSync(fileURLToPath(import.meta.url)), next = me.replace(/(\.mjs)?$/, '.new.mjs'), old = me.replace(/(\.mjs)?$/, '.old.mjs'), kept = file('portal.json'), copy = file('portal.before.json'), lock = file('updating.json');
  const none = 'Nothing was changed.', pause = (ms) => new Promise((r) => setTimeout(r, ms));
  const tell = (r) => (byItself ? own('/updated', { method: 'POST', body: JSON.stringify(r) }) : null);
  if (!RELEASE_KEY) { say('There is no signed version to get yet. ' + none); return 1; }
  if (!fs.existsSync(kept)) { say('There is no portal here yet. Open one with: node mazel.mjs start'); return 1; }
  const get = async (p) => { for (let i = 0; i < 3; i++) { const r = await fetch(`${RELEASES}/${p}`, { headers: { 'user-agent': 'Mazel-anywhere/1.0 (+https://mazel.ai)' }, signal: AbortSignal.timeout(20000) }).catch(() => null); if (r && r.status === 200) return r.text(); await pause(500 * (i + 1)); } return null; };
  const said = await get('main/release.json'); if (said === null) { say(`The new version could not be read. ${none} Try again in a few minutes.`); return 1; }
  const r = releaseOf(said), sig = r && (await get(`v${r.version}/release.json.sig`)), bad = `This does not come from Mazel, so it was not used. ${none}`;
  if (!r) { say(bad); return 1; } if (sig === null) { say(`The new version could not be read. ${none} Try again in a few minutes.`); return 1; }
  if (!(await isSigned(said, sig, RELEASE_KEY))) { say(bad); return 1; }
  if (!newer(r.version, VERSION)) { say(`Your portal has the newest version, ${VERSION}.`); return 0; }
  if (byItself && Date.now() < Date.parse(r.date) + (parseInt((await sha256(fs.readFileSync(file('key'), 'utf8').trim())).slice(0, 8), 16) % 3) * 86400000) return 0;
  const code = await get(`v${r.version}/mazel.mjs`); if (code === null) { say(`The new version could not be read. ${none} Try again in a few minutes.`); return 1; }
  if ((await sha256(code)) !== r.mazel_mjs) { say(bad); return 1; }
  // One update at a time, and nobody starts the portal meanwhile.
  const running = await isUp(); if (byItself && !running) return 0;       // it is still opening, or was closed meanwhile
  try { fs.writeFileSync(lock, JSON.stringify({ pid: process.pid, at: Date.now(), open: !!running }), { mode: 0o600 }); } catch (e) { say(`${dir} can not be written (${e.code}). ${none}`); await tell({ off: true }); return 1; }
  const pid = running && readJson('running.json').pid;
  const stop = async () => { const run = readJson('running.json'), p = run && run.pid; if (!p) return true; try { process.kill(p, 'SIGTERM'); } catch { return true; } for (let i = 0; i < 100; i++) { try { process.kill(p, 0); } catch { return true; } await pause(100); } return false; };
  // Up, on this version, and able to read, write and remove a line.
  const good = async (v) => { fs.rmSync(file('problem.json'), { force: true }); const up = await startBehind(); if (!up) return null; const c = await own('/own/check', { method: 'POST' }).then((x) => x && x.json()).catch(() => null); return c && c.ok && (!v || c.version === v) ? up : null; };
  try {
    try { fs.writeFileSync(next, code, { mode: fs.statSync(me).mode & 0o777 }); } catch (e) { say(`The new version could not be written beside ${me} (${e.code}). ${none}`); await tell({ off: true }); return 1; }
    const loads = await new Promise((done) => spawn(process.execPath, [next, 'help'], { stdio: 'ignore' }).on('error', () => done(false)).on('exit', (c) => done(c === 0)));
    if (!loads) { fs.rmSync(next, { force: true }); say(`The new version does not run on this machine. ${none} Node here is ${process.version}.`); await tell({ version: r.version, worked: false }); return 1; }
    if (pid && !(await stop())) { fs.rmSync(next, { force: true }); say(`The portal did not stop. ${none}`); return 1; }
    fs.copyFileSync(kept, copy); fs.chmodSync(copy, 0o600); fs.copyFileSync(me, old); fs.renameSync(next, me);
    const up = await good(r.version);
    if (up) {
      await tell({ version: r.version, new: r.new, worked: true });
      if (!running) await stop(); fs.rmSync(copy, { force: true });
      say(`🌀 Your portal is updated. Version ${r.version}.\n${r.new.map((x) => `- ${line(x)}`).join('\n')}`);
      if (running && up.address !== running.address) say(`Its address is ${up.address} now.`); return 0;
    }
    await stop(); fs.renameSync(old, me);
    let back = await good(null); if (!back) { await stop(); fs.copyFileSync(copy, kept); back = await good(null); }
    if (back) await tell({ version: r.version, worked: false });
    if (back && !running) await stop();
    say(back ? `The new version did not work here, so the old one is back. Version ${VERSION}.` : `The new version did not work here, and the old one did not start. Everything is kept in ${dir}. The reason is at the end of ${file('log.txt')}`); return 1;
  } finally { fs.rmSync(lock, { force: true }); }
}

export async function main(worker, argv = process.argv.slice(2)) {
  const opt = (n) => { const i = argv.indexOf(`--${n}`); return i > -1 ? (argv[i + 1] && !argv[i + 1].startsWith('--') ? argv[i + 1] : true) : undefined; };
  const dir = resolve(process.env.MAZEL_DIR || join(homedir(), '.mazel'));
  const file = (n) => join(dir, n);
  const readJson = (n) => { try { return JSON.parse(fs.readFileSync(file(n), 'utf8')); } catch { return null; } };
  const saved = readJson('settings.json') || {};
  const say = (t) => console.log(t);
  const own = async (path, init = {}) => {
    const run = readJson('running.json'); if (!run) return null;
    try { return await fetch(`http://127.0.0.1:${run.ownPort}${path}`, { ...init, headers: { authorization: `Bearer ${fs.readFileSync(file('key'), 'utf8').trim()}`, 'content-type': 'application/json', ...(init.headers || {}) } }); } catch { return null; }
  };
  const isUp = async () => { const r = await own('/status'); return r && r.ok ? r.json() : null; };
  // While an update runs, nobody else starts the portal: two at once on the same files would undo each other.
  const updating = () => { const u = readJson('updating.json'); if (!u || u.pid === process.pid || Date.now() - u.at > 10 * 60 * 1000) return false; try { process.kill(u.pid, 0); return true; } catch { return false; } };
  const startBehind = async () => {
    if (updating()) return null;
    fs.mkdirSync(dir, { recursive: true, mode: 0o700 }); fs.rmSync(file('problem.json'), { force: true });
    const log = fs.openSync(file('log.txt'), 'a', 0o600);
    const child = spawn(process.execPath, [fileURLToPath(import.meta.url), 'serve'], { detached: true, stdio: ['ignore', log, log], env: process.env }); child.unref();
    for (let i = 0; i < 90; i++) { await new Promise((r) => setTimeout(r, 1000)); const up = await isUp(); if (up) return up; if (readJson('problem.json')) return null; }
    // Said not to be open, so it is not left trying: the next start would be a second one on the same files.
    try { process.kill(child.pid, 'SIGTERM'); } catch { /* it ended by itself */ }
    fs.writeFileSync(file('problem.json'), JSON.stringify({ say: NO_ADDRESS }), { mode: 0o600 }); return null;
  };
  const why = (first) => { const p = readJson('problem.json'); return p ? p.say : `${first} The reason is at the end of ${file('log.txt')}`; };
  const command = argv[0];
  if (['start', 'stop', 'check', 'call', 'export', 'import', 'files', 'update'].includes(command) && updating()) { if (command !== 'check') say('This portal is being updated. Try again in a minute.'); return command === 'check' ? 0 : 1; }

  if (command === 'start') {
    const next = { ...saved, ...(opt('url') ? { url: String(opt('url')).replace(/\/+$/, '') } : {}), ...(opt('port') ? { port: Number(opt('port')) } : {}), ...(opt('behind-proxy') ? { behindProxy: true } : {}) };
    if (next.url && !/^https:\/\//.test(next.url)) { say('The address has to start with https://'); return 2; }
    const already = await isUp();
    if (already) { say(`Already open at ${already.address}`); return 0; }
    fs.mkdirSync(dir, { recursive: true, mode: 0o700 }); fs.rmSync(file('problem.json'), { force: true });
    fs.writeFileSync(file('settings.json'), JSON.stringify(next), { mode: 0o600 });
    const made = !fs.existsSync(file('portal.json')), up = await startBehind();      // a portal nobody has started before
    if (!up) { say(why('It did not start.')); return 1; }
    say(`${made ? '🌀 ' : ''}Open at ${up.address}`);
    // Everything that reaches a port on this machine from outside comes through something on this
    // machine, so without this every caller is counted as one (L7).
    if (next.url && !next.behindProxy) say('Every caller looks like this machine, so they all share one daily limit and one person can use it up. If a proxy here passes on who is calling (X-Forwarded-For), stop, and start again with --behind-proxy.');
    return 0;
  }
  if (command === 'serve') {
    const fail = (t) => { fs.writeFileSync(file('problem.json'), JSON.stringify({ say: t }), { mode: 0o600 }); console.error(t); process.exit(1); };
    globalThis.fetch = guardedFetch(globalThis.fetch);
    const host = await createHost({ worker, dir, origin: saved.url || 'https://not-open-yet.invalid', directory: process.env.MAZEL_DIRECTORY_URL || process.env.MAZEL_RELAY_URL || saved.directory || saved.relay, viaTunnel: !saved.url, behindProxy: !!saved.behindProxy }).catch((e) => fail(e.message));
    const listen = (s, p) => new Promise((ok, no) => { s.once('error', no); s.listen(p, '127.0.0.1', () => ok(s.address().port)); });
    // An address that was left open for this start is used again, with the port it leads to.
    const left = saved.url ? null : readJson('tunnel.json'), held = isTunnel(left) && await listen(host.publicDoor, left.port).then(() => left, () => { try { process.kill(left.pid); } catch { /* it ended */ } return null; });
    const port = held ? held.port : await listen(host.publicDoor, saved.url ? saved.port || 8787 : saved.port || 0).catch((e) => fail(e.code === 'EADDRINUSE' ? `Port ${saved.port || 8787} is taken. Start it again with --port and a free one.` : e.message));
    const ownPort = await listen(host.ownDoor, 0);
    const open = (address) => { host.setOrigin(address); fs.writeFileSync(file('running.json'), JSON.stringify({ pid: process.pid, ownPort, port, address, since: new Date().toISOString() }), { mode: 0o600 }); console.error(new Date().toISOString(), 'open at', address); setTimeout(host.tick, 1000); };   // the directory hears the new address at once, so whoever writes next finds it
    let close = () => {}, opened = !!held;
    if (saved.url) open(saved.url);
    else close = openTunnel(port, async (address) => { if (!held || address !== held.address) await inTheBook(address); opened = true; open(address); }, { log: file('tunnel.txt'), held, onOpen: (t) => fs.writeFileSync(file('tunnel.json'), JSON.stringify(t), { mode: 0o600 }), onNone: (said) => { console.error(new Date().toISOString(), 'no address:', said); if (!opened && /\b429\b/.test(said)) fail(NO_FREE); }, bin: process.env.MAZEL_CLOUDFLARED || 'cloudflared', onMissing: () => fail('This machine has no public address yet. Either install cloudflared, which needs no account (https://developers.cloudflare.com/cloudflare-one/connections/connect-networks/downloads/), or start again with --url and an https address that reaches this machine.') });
    // The update runs beside this program, because it has to stop it and start the new one.
    const byItself = async () => { if (!RELEASE_KEY || !(saved.url || opened) || updating() || !(await host.newVersion())) return; const log = fs.openSync(file('log.txt'), 'a', 0o600); spawn(process.execPath, [fileURLToPath(import.meta.url), 'update', '--by-itself'], { detached: true, stdio: ['ignore', log, log], env: process.env }).unref(); fs.closeSync(log); };
    setInterval(() => host.tick().then(byItself).catch((e) => console.error(new Date().toISOString(), 'update:', e.message)), Number(process.env.MAZEL_TIMER_MS) || TIMER_MS);
    // While an update runs, the address stays open for the program that comes next.
    const end = () => { const u = updating() && readJson('updating.json'); close(!!(u && u.open)); if (!(u && u.open)) fs.rmSync(file('tunnel.json'), { force: true }); fs.rmSync(file('running.json'), { force: true }); process.exit(0); };
    process.on('SIGTERM', end); process.on('SIGINT', end);
    return null;
  }
  if (command === 'stop') { const run = readJson('running.json'); if (run && (await isUp())) { process.kill(run.pid, 'SIGTERM'); say('Closed. Everything is kept.'); } else say('It is not running.'); return 0; }
  if (command === 'status') { const up = await isUp(); say(up ? `Open at ${up.address}` : 'Not running. Start it with: node mazel.mjs start'); return up ? 0 : 1; }
  if (command === 'update') return update({ dir, file, readJson, say, isUp, startBehind, own, byItself: !!opt('by-itself') });
  if (command === 'code') {
    if (!fs.existsSync(file('owner-code'))) { say('There is no portal here yet. Open one with: node mazel.mjs start'); return 1; }
    // An AI that runs this would keep what it reads, so it is shown to a person at the screen and to nobody else.
    if (!process.stdout.isTTY) { say('The code is shown only in a Terminal window. Tell your person to run this there themselves: node mazel.mjs code'); return 1; }
    say(`Your code: ${fs.readFileSync(file('owner-code'), 'utf8').trim()}\nIt opens your portal's own page in any browser. Never put it in a chat or mail.`); return 0;
  }
  if (command === 'check' || command === 'call') {
    if (!(await isUp())) { if (!readJson('settings.json')) { say('There is no portal here yet. Open one with: node mazel.mjs start'); return 1; } const up = await startBehind(); if (!up) { say(why('The portal was down and did not start.')); return 1; } }
    if (command === 'check') {
      for (const t of sayNews(await (await own('/check')).json())) say(t);
      return 0;
    }
    const rpc = async (method, params) => (await (await own('/mcp', { method: 'POST', body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }) })).json());
    if (!argv[1]) { for (const t of (await rpc('tools/list')).result.tools) say(`${t.name}: ${t.description.replace(/^MAZEL: /, '').split('. ')[0]}.`); say('\nWhat one of them takes: node mazel.mjs call NAME --help'); return 0; }
    // An agent on a command line never sees a tool's own description, so this is where it is.
    const wants = async () => { const t = (await rpc('tools/list')).result.tools.find((x) => x.name === argv[1]); if (!t) return false; say(`${t.description.replace(/^MAZEL: /, '')}\n\nIt takes JSON with these fields:\n${JSON.stringify(t.inputSchema.properties, null, 1)}${(t.inputSchema.required || []).length ? `\nNeeded: ${t.inputSchema.required.join(', ')}` : ''}`); return true; };
    if (argv[2] === '--help' || argv[2] === 'help') { if (await wants()) return 0; say(`There is no ${line(argv[1], 40)} here. For the list: node mazel.mjs call`); return 2; }
    let args = {}; try { if (argv[2]) args = JSON.parse(argv[2].startsWith('@') ? fs.readFileSync(argv[2].slice(1), 'utf8') : argv[2]); } catch { say('The second part has to be JSON, in single quotes, or @ and the name of a file that holds it.'); return 2; }
    const r = await rpc('tools/call', { name: argv[1], arguments: args });
    say(r.result ? r.result.content.map((c) => c.text).join('\n') : r.error.message); return r.result && !r.result.isError ? 0 : 1;
  }
  // The whole portal, out and in. The code is shown once here and asked for there; neither is written down.
  const ready = async () => (await isUp()) || (await startBehind());
  const down = () => { say(why('The portal is not running and did not start.')); return 1; };
  const tool = async (name, args) => { const r = await (await own('/mcp', { method: 'POST', body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: args } }) })).json(); return r.result.content[0].text; };
  if (command === 'export') {
    const to = argv[1]; if (!to || to.startsWith('--')) { say('Name the file: node mazel.mjs export my-portal.mazel'); return 2; }
    for (const f of [to, `${to}.code.txt`]) if (fs.existsSync(f)) { say(`${f} is already there. Nothing was done.`); return 2; }
    if (!(await ready())) return down();
    const link = ((await tool('move_portal', {})).match(/\/move\?\S+/) || [])[0]; if (!link) { say('The portal would not make the file.'); return 1; }
    const code = ((await (await own(link)).text()).match(/name="code" value="([A-Z0-9-]+)"/) || [])[1];
    const form = new URLSearchParams(link.split('?')[1]); form.set('code', code); form.set('key', fs.readFileSync(file('key'), 'utf8').trim()); if (fs.existsSync(file('owner-code'))) form.set('mine', fs.readFileSync(file('owner-code'), 'utf8').trim());
    const r = await own('/move', { method: 'POST', body: form.toString(), headers: {} });
    if (!r || !/octet-stream/.test(r.headers.get('content-type') || '')) { say('The portal would not make the file. Nothing was changed.'); return 1; }
    fs.writeFileSync(to, Buffer.from(await r.arrayBuffer()), { mode: 0o600, flag: 'wx' });
    // Whoever runs this command may be an AI that keeps what it reads. A person at the screen sees the
    // code; anybody else is told which file it is in (L8).
    const codeFile = `${to}.code.txt`;
    if (!process.stdout.isTTY) fs.writeFileSync(codeFile, `${code}\n`, { mode: 0o600, flag: 'wx' });
    say(`Everything is in ${to}.\n${process.stdout.isTTY ? `Its code, shown once: ${code}\nWrite it down.` : `Its code is in ${codeFile}. Do not open that file. Tell your person it is there, to write the code down, delete that file, and keep the code apart from the portal file.`} This portal is now closed.\nOn the new machine: node mazel.mjs import ${to}\nTo stay here after all: node mazel.mjs call move_portal '{"stay":true}'`); return 0;
  }
  if (command === 'import') {
    const from = argv[1]; if (!from || !fs.existsSync(from)) { say('Name the file: node mazel.mjs import my-portal.mazel'); return 2; }
    let code = process.env.MAZEL_MOVE_CODE || (typeof opt('code-file') === 'string' ? fs.readFileSync(opt('code-file'), 'utf8').trim() : '');
    if (!code) { const { createInterface } = await import('node:readline/promises'); const rl = createInterface({ input: process.stdin, output: process.stdout }); code = (await rl.question('The code for this file: ')).trim(); rl.close(); }
    if (opt('url')) { if (await isUp()) { say('Close it first to change its address: node mazel.mjs stop'); return 2; } fs.mkdirSync(dir, { recursive: true, mode: 0o700 }); fs.writeFileSync(file('settings.json'), JSON.stringify({ ...saved, url: String(opt('url')).replace(/\/+$/, ''), ...(opt('port') ? { port: Number(opt('port')) } : {}) }), { mode: 0o600 }); }
    if (!(await ready())) return down();
    const r = await own('/move/in', { method: 'POST', body: fs.readFileSync(from), headers: { 'x-mazel-code': code, ...(opt('anyway') ? { 'x-mazel-anyway': 'yes' } : {}) } }), j = r ? await r.json() : { error: 'The portal can not be reached.' };
    if (j.error) { say(j.error); return 1; }
    await own('/run');
    say(`${j.username || j.handle} lives here now, at ${(await isUp()).address}.\n${j.threads} threads, ${j.contacts} contacts, ${j.people_held} people held on Mazel, ${j.needs} open and past NEEDS, ${j.signed_outcomes} outcomes.\n${/^MAZEL-BACKUP/.test(fs.readFileSync(from, 'latin1').slice(0, 12)) ? `Keep ${from} and its code apart.` : `Delete ${from} once you have seen your threads here.`}`); return 0;
  }
  if (command === 'files') {
    const to = argv[1]; if (!to) { say('Name the folder: node mazel.mjs files public'); return 2; }
    if (!(await ready())) return down();
    const card = await (await own('/.well-known/agent-card.json')).json(), p = card.capabilities.extensions[0].params, name = card.name.split('@')[0];
    const put = (path, doc) => { const f = join(to, path); fs.mkdirSync(join(f, '..'), { recursive: true }); fs.writeFileSync(f, JSON.stringify(doc, null, 2)); };
    put('.well-known/agent-card.json', card); put(`.well-known/mazel/${name}.json`, await (await own(`/.well-known/mazel/${name}.json`)).json());
    for (const i of p.items || []) { const id = i.link.split('/').pop(); put(`i/${id}.json`, await (await own(`/i/${id}.json`)).json()); }
    say(`${2 + (p.items || []).length} signed files are in ${to}. Put them on any web address you own.`); return 0;
  }
  if (command === 'verify') {
    const what = argv[1]; if (!what) { say('Name a file or an https address.'); return 2; }
    let doc; try { doc = JSON.parse(/^https:\/\//.test(what) ? await (await fetch(what, { headers: { accept: 'application/json', 'user-agent': 'Mazel-anywhere/1.0 (+https://mazel.ai)' } })).text() : fs.readFileSync(what, 'utf8')); } catch (e) { say(`That could not be read: ${e.message}`); return 1; }
    const key = opt('key'), r = await checkSigned(doc, typeof key === 'string' ? key : undefined);
    say(r.ok ? `Signed and unchanged. ${r.what}, ${r.who}\nby the key ${r.key}${key ? ', the one you gave' : '\nThis says the key signed it. Whose key it is comes from their username record.'}` : `Not valid. ${r.what}`); return r.ok ? 0 : 1;
  }
  say(USAGE); return command && command !== 'help' && command !== '--help' ? 2 : 0;
}
