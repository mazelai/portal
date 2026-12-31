// The directory on a table (2026-12-25): the same answers as when it read every line, a bounded amount of reading, the
// directory with the number that goes up at each opening, what an older directory held, and the same directory on any machine.
import fs from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawn, execSync } from 'node:child_process';
import real, { Directory } from '../../directory/src/index.js';
import { openTable, frontDoor, guardedFetch, directory as single } from '../../directory/directory.mjs';
let pass = 0, fail = 0; const ok = (l, c, x = '') => { console.log((c ? 'PASS ' : 'FAIL ') + l + (x !== '' ? '  -> ' + String(x).replace(/\s+/g, ' ').slice(0, 300) : '')); c ? pass++ : fail++; };
const dir = fs.mkdtempSync(join(tmpdir(), 'mazel-directory-')), R = 'https://directory.table.example', DAY = 864e5, outside = globalThis.fetch;
const table = async () => { const DB = await openTable(':memory:'), seen = { calls: 0, rows: 0 }; const count = (s) => ({ ...s, bind: (...x) => count(s.bind(...x)), all: async () => { const r = await s.all(); seen.calls++; seen.rows += r.results.length; return r; } }); return { DB: { ...DB, prepare: (t) => count(DB.prepare(t)) }, raw: DB, seen }; };
const ask = async (env, path, body) => { const r = await real.fetch(new Request(R + path, body ? { method: 'POST', body: JSON.stringify(body) } : {}), env); return { status: r.status, ...(await r.json()) }; };
const canonical = (v) => (v === null || typeof v !== 'object' ? JSON.stringify(v) : Array.isArray(v) ? `[${v.map(canonical).join(',')}]` : `{${Object.keys(v).sort().map((k) => JSON.stringify(k) + ':' + canonical(v[k])).join(',')}}`);
const b64u = (b) => Buffer.from(b).toString('base64url');
const key = async () => { const p = await crypto.subtle.generateKey({ name: 'Ed25519' }, true, ['sign', 'verify']); return { priv: p.privateKey, pub: b64u(await crypto.subtle.exportKey('raw', p.publicKey)) }; };
const sign = async (k, body) => { const p = { ...body, publicKey: k.pub, alg: 'Ed25519' }; return { ...p, sig: b64u(await crypto.subtle.sign('Ed25519', k.priv, new TextEncoder().encode(canonical(p)))), kid: 'k' }; };

// ---- 1. the same answers as reading everything ----
// Two ways to read everything: six hundred directories with one line each, so nothing of the index decides what is looked at,
// and the directory as it was before the table.
{
  let seed = 11; const rnd = () => (seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff, pick = (l) => l[Math.floor(rnd() * l.length)], some = (n, f) => Array.from({ length: n }, f);
  const W = 'barrel glass copper cork oak yeast paper bell clock lens boat roof stone silk hemp clay salt lamp rope tin repair casting design storage testing finishing restoration training inspection leasing shipping research pricing insurance photography writing teaching ai hr io cleaning boats castings repairing designer'.split(' ');
  const tag = () => some(1 + Math.floor(rnd() * 3), () => pick(W)).join('-'), text = (n) => some(n, () => pick([...W, 'the', 'a', 'for', 'with', 'someone', 'who'])).join(' ');
  const line = (i) => { const need = rnd() < 0.4, have = need ? [] : [...new Set(some(1 + Math.floor(rnd() * 6), tag))], at = new Date().toISOString();
    return { id: String(i).padStart(32, '0'), kind: need ? 'need' : 'card', handle: `p${i % 211}@firm${i}.example`, publicKey: 'k', cardUrl: `https://p${i}.example/card`, rpc: `https://p${i}.example/a2a`, needId: null, needText: need ? text(7) : '', needTags: need ? some(Math.floor(rnd() * 3), tag) : [], have, glosses: Object.fromEntries(have.filter(() => rnd() < 0.7).map((t) => [t, text(6)])), description: rnd() < 0.5 ? text(12) : '', tier: 'world', castAt: at }; };
  const copy = (l) => [JSON.stringify({ mazel: 'directory', v: 1 }), ...l.map((x) => JSON.stringify({ line: x, until: Date.now() + DAY }))].join('\n');
  const lines = some(600, (_, i) => line(i)), all = await table(); await real.copyIn(all, copy(lines));
  const one = await Promise.all(lines.map(async (l) => { const t = await table(); await real.copyIn(t, copy([l])); return t; }));
  const oldAt = process.env.OLD_DIRECTORY || (() => { try { const f = join(dir, 'old.mjs'); fs.writeFileSync(f, execSync('git show step-5b-with-notes:relay/src/index.js', { stdio: ['ignore', 'pipe', 'ignore'] })); return f; } catch { return null; } })();
  const old = oldAt ? (await import(oldAt)).default : null, kv = new Map(lines.map((l) => [`cast:${l.kind}:${l.id}`, JSON.stringify(l)])); kv.set('idx:casts', JSON.stringify({ v: 1, keys: lines.map((l) => [`cast:${l.kind}:${l.id}`, Date.now()]) }));
  const show = (r) => JSON.stringify(r.results.map((x) => [x.handle, x.score, x.kind, x.matched, x.why, x.cardUrl])); // The sentence says the username without its @ part now; the one before it said it whole.
  const sayAlike = (r) => show({ results: r.results.map((x) => ({ ...x, why: String(x.why).split(x.handle).join(x.handle.split('@')[0]) })) });
  let same = 0, close = 0, full = 0, sameOld = 0, plural = 0, asked = 0, off = '';
  // Since 2026-12-31 a tag meets its word in the singular and in the plural. In this list that is boat and casting; every other question is answered as before.
  for (let i = 0; i < 60; i++) { const q = i % 9 ? text(1 + (i % 7)) : '', tags = i % 4 ? some(1 + (i % 3), tag) : []; if (!q && !tags.length) continue; asked++;
    const path = `/search?q=${encodeURIComponent(q)}&tags=${encodeURIComponent(tags.join(','))}`, got = await ask(all, path); if (got.results.length === 10) full++;
    if (i < 13) { close++; const every = (await Promise.all(one.map((t) => ask(t, path)))).flatMap((r) => r.results).sort((a, b) => b.score - a.score || a.handle.localeCompare(b.handle)).slice(0, 10); if (JSON.stringify(every.map((x) => x.score)) === JSON.stringify(got.results.map((x) => x.score))) same++; else off = path; }
    if (old) { const was = await (await old.fetch(new Request(R + path), { RELAY: { get: async (k) => kv.get(k) ?? null, put: async () => {} } })).json(); if (tags.some((t) => /\b(boat|casting)s?\b/.test(t))) plural++; else if (sayAlike(was) === sayAlike(got)) sameOld++; else off = `${path} ${show(was)} ${show(got)}`; } }
  ok('SEARCH: the best ten are the best ten of every line there is', same === close && close >= 12 && full > 20, `${same} of ${close} questions, ${full} with ten answers ${off}`);
  if (old) ok('SEARCH: and word for word what the directory before it answered', sameOld === asked - plural && sameOld > 25, `${sameOld} of ${asked} questions, ${plural} with a word that has both forms ${off}`);
}

// ---- 2. how much it reads ----
{
  const t = await table(), plan = (q, ...x) => t.raw.sqlite.prepare(`EXPLAIN QUERY PLAN ${q}`).all(...x).map((r) => r.detail).join(' | ');
  const src = fs.readFileSync(new URL('../../directory/src/index.js', import.meta.url), 'utf8'); await ask(t, '/.well-known/directory.json');
  // Every question the directory asks its table, as the table itself says it will answer it. Only a whole copy reads all.
  const asked = [...src.matchAll(/(?:rows|one|q)\(env, (["`])((?:SELECT|INSERT|UPDATE|DELETE)[\s\S]*?)\1/g)].map((m) => m[2]), scans = asked.map((q) => [q, plan(q, ...Array((q.match(/\?/g) || []).length).fill(null))]).filter(([, p]) => /\bSCAN (?!j\b|CONSTANT|\(?subquery)/.test(p)).map(([q]) => q.slice(0, 60));
  ok('READS: no question but a whole copy, and one asked before a copy is put in, walks through a table', asked.length >= 20 && scans.every((q) => /^SELECT (name, record, held, stored, until FROM names|said, until FROM lines|1 AS x)/.test(q)), `${asked.length} questions; ${scans.join(' ; ')}`);
  const at = new Date().toISOString(), many = Array.from({ length: 12000 }, (_, i) => ({ until: Date.now() + DAY, line: { id: `m${i}`, kind: 'card', handle: `m${i}@firm.example`, publicKey: 'k', cardUrl: null, rpc: null, needText: '', needTags: [], have: i % 400 ? [`stone-${i % 997}`] : ['bell-casting'], glosses: {}, description: '', tier: 'world', castAt: at } }));
  await real.copyIn(t, [JSON.stringify({ mazel: 'directory', v: 1 }), ...many.map((x) => JSON.stringify(x))].join('\n'));
  t.seen.calls = t.seen.rows = 0; const began = performance.now(), r = await ask(t, '/search?q=bell%20casting&tags=bell-casting'), ms = performance.now() - began;
  ok('READS: with 12,000 lines on it a search reads the lines that share a word with the question', r.results.length === 10 && r.searched === 30 && t.seen.rows <= 62 && t.seen.calls <= 4, `${t.seen.rows} rows given back in ${t.seen.calls} questions, ${Math.round(ms)} ms`);
  t.seen.calls = t.seen.rows = 0; const wide = await ask(t, '/search?q=stone&tags=stone'); ok('READS: a word that thousands of lines have costs no more than 400 lines looked at', wide.searched === 400 && wide.results.length === 10 && t.seen.calls <= 10, `${wide.searched} looked at`);
}

// ---- 3. casts ----
{
  const t = await table(), k = await key(), RealNow = Date.now, cast = async (more = {}, at = Date.now()) => ask(t, '/cast', await sign(k, { v: 1, kind: 'card', visibility: 'public', handle: 'ada@firm.example', cardUrl: 'https://ada.example/card', rpc: 'https://ada.example/a2a', have: ['bell-casting'], glosses: {}, description: '', castAt: new Date(at).toISOString(), ...more }));
  const words = () => t.raw.sqlite.prepare('SELECT count(*) AS n FROM words').get().n, found = async (q) => (await ask(t, `/search?q=${q}`)).results.length;
  await cast(); const n = words(); await cast(); ok('CAST: the same card again changes no words', words() === n && n > 0 && (await found('bell%20casting')) === 1);
  await cast({ have: ['clock-repair'] }); ok('CAST: a changed card is found by its new words and by none of the old', (await found('clock%20repair')) === 1 && (await found('bell%20casting')) === 0 && words() === n);
  const late = await cast({ have: ['bell-casting'] }, Date.now() - 3600e3); ok('CAST: an older one never goes over a newer one', late.status === 400 && /a newer one is on file/.test(late.error) && (await found('clock%20repair')) === 1);
  /* one time for all, so none is older than another */ const when = Date.now(), all = await Promise.all(Array.from({ length: 120 }, () => cast({ have: ['clock-repair'] }, when))); ok('CAST: a hundred a day from one key, also when they come at the same moment', all.filter((r) => r.ok).length === 96, `${all.filter((r) => r.ok).length} of 120 after four`);
  try { Date.now = () => RealNow() + 8 * DAY; ok('CAST: after seven days it is not found', (await found('clock%20repair')) === 0); const k2 = await key(); await ask(t, '/cast', await sign(k2, { v: 1, kind: 'need', visibility: 'public', handle: 'bo@firm.example', needText: 'someone for a tin roof', needTags: ['tin-roof'], castAt: new Date(Date.now()).toISOString() }));
    ok('CAST: and the next cast takes it out of the table', t.raw.sqlite.prepare('SELECT count(*) AS n FROM lines').get().n === 1 && (await found('tin%20roof')) === 1 && !t.raw.sqlite.prepare("SELECT 1 FROM words WHERE word = 'clock'").get()); } finally { Date.now = RealNow; }
}

// ---- 4. the directory, and the number that goes up at each opening ----
const serves = new Map(), asWhom = [];
globalThis.fetch = async (u, i = {}) => { const url = new URL(String(u)); if (/^127\./.test(url.hostname)) return outside(u, i); asWhom.push((i.headers || {})['user-agent']); const s = serves.get(url.origin); return s ? new Response(JSON.stringify(s)) : new Response('{}', { status: 404 }); };
const record = async (k, host, more = {}) => { const r = await sign(k, { v: 1, handle: 'nora@mazel', cardUrl: `https://${host}/card`, rpc: `https://${host}/a2a`, timestamp: new Date().toISOString(), rotations: [], ...more }); serves.set(`https://${host}`, r); return r; };
{
  const t = await table(), k = await key(), now = Date.now(), put = async (host, more) => ask(t, '/publish', await record(k, host, more)), where = async () => (await ask(t, '/.well-known/mazel/nora.json')).rpc;
  ok('NAME: a record with no number is taken, as every portal has always sent it', (await put('a.example')).ok === true && (await where()) === 'https://a.example/a2a');
  ok('NAME: the directory says who it is when it asks a portal (the held fix)', asWhom.length === 1 && asWhom[0] === 'Mazel-directory/1.0 (+https://mazel.ai)', asWhom[0]);
  ok('NAME: opened again from a backup, the name goes there', (await put('b.example', { opened: now - 5000 })).ok === true && (await where()) === 'https://b.example/a2a');
  const old = await put('a.example', { timestamp: new Date(now + 60000).toISOString() }); ok('NAME: the portal it was made from cannot take it back, however new its date', old.status === 400 && /was opened again since, at b\.example/.test(old.error) && (await where()) === 'https://b.example/a2a', old.error);
  ok('NAME: nor with a lower number', (await put('a.example', { opened: now - 9000 })).status === 400);
  ok('NAME: the same number is the same portal, saying it again', (await put('b.example', { opened: now - 5000 })).ok === true);
  ok('NAME: a third opening has it', (await put('c.example', { opened: now - 1000 })).ok === true && (await where()) === 'https://c.example/a2a');
  for (const [say, opened] of [['from the future', now + DAY], ['below nothing', -1], ['with a comma', 1.5], ['that is no number', 'x']]) ok(`NAME: a number ${say} is refused`, (await put('d.example', { opened })).status === 400);
  ok('NAME: and changed nothing', (await where()) === 'https://c.example/a2a');
  // A lost portal comes back with its recovery code, under a new key and with no number at all.
  const code = 'ABCDE-FGHJK-MNPQR-STUVW', hash = b64u(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(`mazel-recovery:nora:${code.replace(/-/g, '')}`)));
  await put('c.example', { opened: now - 1000, recoveryHash: hash }); const k2 = await key(), fresh = await record(k2, 'e.example');
  ok('NAME: another key without the code does not get it', (await ask(t, '/publish', { record: fresh, recoveryCode: 'ABCDE-FGHJK-MNPQR-STUVX' })).status === 400);
  ok('NAME: the recovery code does, and the count starts again', (await ask(t, '/publish', { record: fresh, recoveryCode: code })).ok === true && (await where()) === 'https://e.example/a2a');
  const race = await Promise.all(['f.example', 'g.example', 'h.example'].map(async (h) => { const x = await key(), r = await sign(x, { v: 1, handle: 'uma@mazel', cardUrl: `https://${h}/card`, rpc: `https://${h}/a2a`, timestamp: new Date().toISOString(), rotations: [] }); serves.set(`https://${h}`, r); return ask(t, '/publish', r); }));
  ok('NAME: of three who ask for one name in the same moment, one has it', race.filter((r) => r.ok).length === 1, race.map((r) => r.status).join(' '));
  ok('NAME: a cast under a name is still for its own key only', (await ask(t, '/cast', await sign(k, { v: 1, kind: 'card', visibility: 'public', handle: 'nora@mazel', cardUrl: 'https://e.example/card', have: ['x-y'], castAt: new Date().toISOString() }))).status === 400);
}

// ---- 5. what a directory from before the table held ----
{
  const kv = new Map(), gets = { n: 0 }, OLD_STORE = { get: async (k) => { gets.n++; return kv.get(k) ?? null; }, put: async () => { throw new Error('written to'); }, delete: async () => { throw new Error('deleted from'); } }, k = await key();
  const rec = await record(k, 'was.example', { handle: 'vera@mazel' }); kv.set('dir:vera', JSON.stringify({ ...rec, heldRecovery: 'the-hash', storedAt: new Date(Date.now() - 10 * DAY).toISOString() })); kv.set('dir:over', JSON.stringify({ ...rec, storedAt: new Date(Date.now() - 91 * DAY).toISOString() }));
  kv.set('config:signing', JSON.stringify({ priv: {}, pub: 'the-old-public-key', kid: 'old', createdAt: 'x' }));
  const keys = Array.from({ length: 20 }, (_, i) => { const c = { id: `c${i}`, kind: 'card', handle: `c${i}@firm.example`, publicKey: 'k', have: ['bell-casting'], glosses: {}, needTags: [], needText: '', description: '', castAt: new Date(Date.now() - DAY).toISOString() }; kv.set(`cast:card:c${i}`, JSON.stringify(c)); return [`cast:card:c${i}`, Date.now() - DAY]; }); keys.push(['cast:card:gone', Date.now()]); kv.set('idx:casts', JSON.stringify({ v: 1, keys }));
  const t = { ...(await table()), OLD_STORE }, before = JSON.stringify([...kv]);
  const got = await ask(t, '/.well-known/mazel/vera.json'); delete got.status; ok('BEFORE: a name is there, byte for byte as it was signed', JSON.stringify(got) === JSON.stringify(rec));
  const r = t.raw.sqlite.prepare("SELECT held, until FROM names WHERE name = 'vera'").get(); ok('BEFORE: with its recovery code, and the day it ends', r.held === 'the-hash' && Math.abs(r.until - (Date.now() + 80 * DAY)) < 60000);
  ok('BEFORE: a name that was over is over', (await ask(t, '/.well-known/mazel/over.json')).status === 404); ok('BEFORE: the directory keeps the key it had', (await ask(t, '/.well-known/directory.json')).publicKey === 'the-old-public-key');
  for (let i = 0; i < 3; i++) await ask(t, '/search?q=bell%20casting'); gets.n = 0; const s = await ask(t, '/search?q=bell%20casting');
  ok('BEFORE: the lines come over a few at a time, and then the old store is not asked again', s.searched === 20 && gets.n === 0, `${s.searched} of 20, ${gets.n} asked`); ok('BEFORE: nothing in the old store changes', JSON.stringify([...kv]) === before);
}

// ---- 6. on Cloudflare: the storage object ----
{
  const { sqlite } = await openTable(':memory:'), state = { storage: { sql: { exec: (q, ...x) => { const r = sqlite.prepare(q).all(...x); return { toArray: () => r }; } }, transactionSync: (f) => { sqlite.exec('BEGIN'); try { const r = f(); sqlite.exec('COMMIT'); return r; } catch (e) { sqlite.exec('ROLLBACK'); throw e; } } } };
  const object = new Directory(state, { COPY_KEY: 'a-long-key' }), env = { TABLE: { idFromName: (n) => n, get: (n) => (n === 'directory' ? object : null) } }, k = await key();
  const c = await ask(env, '/cast', await sign(k, { v: 1, kind: 'card', visibility: 'public', handle: 'ada@firm.example', have: ['bell-casting'], castAt: new Date().toISOString() })); ok('CLOUDFLARE: the same code, in an object with its own table', c.ok === true && (await ask(env, '/search?q=bell%20casting')).results.length === 1, c.error);
  await ask(env, '/publish', await record(k, 'ob.example', { handle: 'olga@mazel' })); const copy = (auth) => real.fetch(new Request(`${R}/copy`, { headers: auth ? { authorization: `Bearer ${auth}` } : {} }), env);
  ok('COPY: nobody gets one without the key', (await copy()).status === 404 && (await copy('another')).status === 404 && (await (async () => { const t = await table(); return real.fetch(new Request(`${R}/copy`, { headers: { authorization: 'Bearer undefined' } }), t); })()).status === 404);
  const text = await (await copy('a-long-key')).text(), t = await table(), n = await real.copyIn(t, text); ok('COPY: it opens somewhere else, with the names, the lines and the directory\'s own key', n.names === 1 && n.lines === 1 && (await ask(t, '/.well-known/directory.json')).publicKey === (await ask(env, '/.well-known/directory.json')).publicKey && (await ask(t, '/search?q=bell%20casting')).results.length === 1 && (await ask(t, '/.well-known/mazel/olga.json')).handle === 'olga@mazel');
  ok('COPY: one made before 2026-12-25, when it was called something else, opens too', (await real.copyIn(await table(), text.replace('"mazel":"directory"', '"mazel":"relay"'))).names === 1);
  ok('KEY: the address of its key before that still answers', (await ask(t, '/.well-known/relay.json')).publicKey === (await ask(t, '/.well-known/directory.json')).publicKey);
  ok('COPY: and never over a directory that has names', await real.copyIn(t, text).then(() => false, (e) => /holds usernames already/.test(e.message)));
  fs.writeFileSync(join(dir, 'copy.txt'), text);
}

// ---- 7. on any machine: one file ----
{
  const file = new URL('../../directory/directory.mjs', import.meta.url).pathname, at = join(dir, 'home'), cli = (...a) => new Promise((done) => { const c = spawn(process.execPath, [file, ...a, '--dir', at]); let out = ''; c.stdout.on('data', (d) => { out += d; }); c.stderr.on('data', (d) => { out += d; }); c.on('close', (status) => done({ status, out })); });
  const start = (port) => new Promise((up, not) => { const c = spawn(process.execPath, [file, 'start', '--dir', at, '--port', String(port), '--url', 'https://directory.home.example']); let out = ''; c.stdout.on('data', (d) => { out += d; if (/answers at/.test(out)) up({ c, out, stop: () => new Promise((d2) => { c.on('close', d2); c.kill('SIGTERM'); }) }); }); c.stderr.on('data', (d) => { out += d; }); c.on('close', () => not(new Error(out))); });
  const port = 20000 + (process.pid % 20000), get = async (p, i) => { const r = await outside(`http://127.0.0.1:${port}${p}`, i); return { status: r.status, ...(await r.json()) }; };
  const l = await cli('load', join(dir, 'copy.txt')); ok('ANYWHERE: a copy is put in with one command', l.status === 0 && /1 usernames and 1 lines/.test(l.out), l.out);
  let s = await start(port); const id = await get('/.well-known/directory.json'); ok('ANYWHERE: it answers, at the address it was given', id.directory === 'https://directory.home.example' && !!id.publicKey && !/Warning/.test(s.out), s.out);
  ok('ANYWHERE: with what the other one held', (await get('/.well-known/mazel/olga.json')).handle === 'olga@mazel' && (await get('/search?q=bell%20casting')).results.length === 1);
  const k = await key(), c = await get('/cast', { method: 'POST', body: JSON.stringify(await sign(k, { v: 1, kind: 'card', visibility: 'public', handle: 'bo@firm.example', have: ['tin-roof'], castAt: new Date().toISOString() })) }); ok('ANYWHERE: it takes a cast', c.ok === true, c.error);
  const inside = await get('/publish', { method: 'POST', body: JSON.stringify(await record(k, '127.0.0.1', { handle: 'bo@mazel' })) }); ok('ANYWHERE: it never calls an address on its own network', inside.status === 400 && /does not serve this same record/.test(inside.error)); ok('ANYWHERE: because every address is looked up first', await guardedFetch(async () => 'called')('https://10.0.0.4/').then(() => false, (e) => /private network/.test(e.message)));
  ok('ANYWHERE: a body that is too big is turned away', (await outside(`http://127.0.0.1:${port}/cast`, { method: 'POST', body: 'x'.repeat(200000) }).then((r) => r.status, () => 413)) >= 400);
  await s.stop(); s = await start(port); ok('ANYWHERE: stopped and started, it has everything', (await get('/search?q=tin%20roof')).results.length === 1 && (await get('/.well-known/directory.json')).publicKey === id.publicKey); await s.stop();
  ok('ANYWHERE: only this user can read what it keeps', (fs.statSync(join(at, 'directory.db')).mode & 0o077) === 0 && (fs.statSync(at).mode & 0o077) === 0);
  const w = await cli('copy', join(dir, 'again.txt')); ok('ANYWHERE: and it makes a copy of itself, for this user only', w.status === 0 && fs.readFileSync(join(dir, 'again.txt'), 'utf8').split('\n').filter(Boolean).length === 5 && (fs.statSync(join(dir, 'again.txt')).mode & 0o077) === 0, w.out);
  ok('ANYWHERE: it is the same directory', typeof single.fetch === 'function' && typeof frontDoor === 'function' && fs.readFileSync(file, 'utf8').includes(fs.readFileSync(new URL('../../directory/src/index.js', import.meta.url), 'utf8').replace('export default directory;\n', '').replace('export class Directory {', 'class Directory {')));
}
// ---- 8. where portals ask ----
{
  const portal = (await import('../src/index.js')).default, mkKV = () => { const m = new Map(); return { get: async (k) => m.get(k) ?? null, put: async (k, v) => { m.set(k, v); }, delete: async (k) => { m.delete(k); }, list: async ({ prefix = '' } = {}) => ({ keys: [...m.keys()].filter((k) => k.startsWith(prefix)).map((name) => ({ name })), list_complete: true }) }; }, was = globalThis.fetch;
  const asks = async (DIRECTORY_URL, more = {}) => { const to = []; globalThis.fetch = async (u) => { to.push(new URL(String(u instanceof Request ? u.url : u)).origin); return new Response('{}', { status: 404 }); }; await portal.fetch(new Request('https://p.example/mcp', { method: 'POST', headers: { 'content-type': 'application/json', authorization: 'Bearer t' }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'cards', arguments: { action: 'add', handle: 'someone@mazel' } } }) }), { HANDLE: 'me@mazel', PERSONA: 'x', NEED: '', HAVE: '', INBOX_TOKEN: 't', MAILBOX: mkKV(), PORTAL_ORIGIN: 'https://p.example', ...(DIRECTORY_URL ? { DIRECTORY_URL } : {}), ...more }); globalThis.fetch = was; return [...new Set(to)].join(' '); };
  const N = 'https://directory.mazel.ai'; ok('ADDRESS: a portal asks directory.mazel.ai, also one that was set to the address before it', (await asks()) === N && (await asks('https://relay.mazel-peer.workers.dev')) === N && (await asks('https://relay.mazel-peer.workers.dev/')) === N);
  ok('ADDRESS: a portal that still has the setting under its old name keeps working, and the new name wins', (await asks('', { RELAY_URL: 'https://directory.own.example' })) === 'https://directory.own.example' && (await asks('', { RELAY_URL: 'https://relay.mazel-peer.workers.dev' })) === N && (await asks('', { RELAY_URL: 'none' })) === '' && (await asks('https://a.example', { RELAY_URL: 'https://b.example' })) === 'https://a.example');
  ok('ADDRESS: a directory of their own stays their own, and none is none', (await asks('https://directory.own.example')) === 'https://directory.own.example' && (await asks('none')) === '');
}
fs.rmSync(dir, { recursive: true, force: true });
console.log(`directory-table: ${pass} passed, ${fail} failed`); process.exit(fail ? 1 : 0);
