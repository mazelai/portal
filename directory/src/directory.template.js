// Mazel directory: a public cache for the Fly stage. One table with an index, on Cloudflare or on any machine.
//
// It is a cache: deleting it loses nothing any portal doesn't hold.
//
// It never carries a message between two people (spec §7.5, the cache principle). It caches signed public
// casts and cards, answers searches over them, and keeps who holds each name@mazel, from signed
// records portals publish. It never pushes anything to anyone: every intro, reply and connect goes
// portal to portal on the A2A wire, and a portal finds what is cached by asking.
//
// No accounts. A signature is the only auth. Everything kept has a day it ends.
//
// POST /cast            signed public need-cast or card-cast          (7 days)
// GET  /search?q=&tags= the portal's paraphrase scorer over cached casts
// POST /publish         signed handle record or rotation record      (90 days)
// GET  /.well-known/mazel/<name>.json   the record of name@mazel
// GET  /.well-known/directory.json      this directory's public key. /.well-known/relay.json, its name before, is the same
// GET  /                the sentence above
//
// Where it runs: on Cloudflare the table is in the directory's own storage object (class Directory below). On any other
// machine it is one SQLite file (directory/src/runner.mjs). Both hand this code the same thing, env.DB, with the
// four calls prepare, bind, all and batch, and nothing in here knows which of the two it is.

const DIRECTORY_VERSION = "@@VERSION@@";   // stamped by directory/build.mjs from the portal
const HAAH_URI = "https://mazel.ai/ext/haah/v1";
const CAST_TTL = 60 * 60 * 24 * 7;
const DIR_TTL = 60 * 60 * 24 * 90;
const MAX_RESULTS = 10;
const SENTENCE = "It is a cache: deleting it loses nothing any portal doesn't hold.";

const directory = {
  async fetch(request, env) {
    // On Cloudflare one object holds the table and answers. A machine, and a test, hand over the table itself.
    if (!env.DB && env.TABLE) return env.TABLE.get(env.TABLE.idFromName("directory")).fetch(request);
    if (!env.DB) return json({ error: "this directory has no table to keep things in" }, 500);
    await ready(env.DB);
    const url = new URL(request.url);
    const fwd = (request.headers.get("x-forwarded-proto") || "").split(",")[0].trim();
    const origin = fwd === "https" || fwd === "http" ? `${fwd}://${url.host}` : url.origin;
    const p = url.pathname;
    try {
      if (p === "/" && request.method === "GET") {
        return text(`Mazel directory ${DIRECTORY_VERSION}. ${SENTENCE}\nCasts: POST /cast   Search: GET /search?q=   Usernames: GET /.well-known/mazel/<name>.json\n`);
      }
      if ((p === "/.well-known/directory.json" || p === "/.well-known/relay.json") && request.method === "GET") {
        const s = await getSigning(env);
        return json({ directory: origin, version: DIRECTORY_VERSION, publicKey: s.pub, keyId: s.kid, sentence: SENTENCE });
      }
      const rec = p.match(/^\/\.well-known\/mazel\/([a-z0-9][a-z0-9._-]*)\.json$/);
      if (rec && request.method === "GET") return await directoryGet(env, rec[1].toLowerCase());
      if (p === "/publish" && request.method === "POST") {
        return await publish(env, await bounded(request));
      }
      if (p === "/cast" && request.method === "POST") return await cast(env, origin, await bounded(request));
      if (p === "/search" && request.method === "GET") return await search(env, url);
      // Everything in here, for whoever runs this directory to open it on another machine. Only while they have set a key.
      if (p === "/copy" && request.method === "GET" && env.COPY_KEY && request.headers.get("authorization") === `Bearer ${env.COPY_KEY}`) return text(await copyOut(env));
      return json({ error: "not found" }, 404);
    } catch (e) {
      return json({ error: e.message || String(e) }, 400);
    }
  },
  copyOut: (env) => copyOut(env),
  copyIn: (env, copy) => copyIn(env, copy),
};
export default directory;

// ---------------------------------------------------------------------------
// The table. A search used to read every line the directory held, one by one, so it stopped working at a thousand of
// them. Now every word of a line is a row in "words", in the order of the words, and a search reads only the rows of
// the words it asks about.
//   kept    the directory's own key, and what one key has cast today
//   names   who holds each name
//   lines   every cast, as it is given back
//   words   word -> line. has: in how many of a card's HAS it stands. about: in its description. need: in a NEED.
//           A whole tag is a word too, written #like-this.
const TABLES = [
  "CREATE TABLE IF NOT EXISTS kept (k TEXT PRIMARY KEY, v TEXT NOT NULL, until INTEGER) WITHOUT ROWID",
  "CREATE TABLE IF NOT EXISTS names (name TEXT PRIMARY KEY, record TEXT NOT NULL, held TEXT, stored TEXT NOT NULL, until INTEGER NOT NULL) WITHOUT ROWID",
  "CREATE TABLE IF NOT EXISTS lines (n INTEGER PRIMARY KEY, id TEXT NOT NULL UNIQUE, said TEXT NOT NULL, at INTEGER NOT NULL, until INTEGER NOT NULL)",
  "CREATE TABLE IF NOT EXISTS words (word TEXT NOT NULL, line INTEGER NOT NULL, has INTEGER NOT NULL, about INTEGER NOT NULL, need INTEGER NOT NULL, PRIMARY KEY (word, line)) WITHOUT ROWID",
  "CREATE INDEX IF NOT EXISTS words_line ON words (line)",
  "CREATE INDEX IF NOT EXISTS lines_until ON lines (until)",
  "CREATE INDEX IF NOT EXISTS names_until ON names (until)",
  "CREATE INDEX IF NOT EXISTS kept_until ON kept (until)",
];
const MADE = new WeakMap();
const ready = (db) => { if (!MADE.has(db)) { const p = db.batch(TABLES.map((q) => db.prepare(q))); MADE.set(db, p); p.catch(() => MADE.delete(db)); } return MADE.get(db); };
const rows = async (env, q, ...x) => (await env.DB.prepare(q).bind(...x).all()).results;
const one = async (env, q, ...x) => (await rows(env, q, ...x))[0] || null;
const q = (env, text, ...x) => env.DB.prepare(text).bind(...x);
// Whatever is past its day goes a little at a time, with each cast. When nothing is, this writes nothing.
const sweep = (env, now) => env.DB.batch([
  q(env, "DELETE FROM words WHERE line IN (SELECT n FROM lines WHERE until < ? ORDER BY until, n LIMIT 20)", now),
  q(env, "DELETE FROM lines WHERE n IN (SELECT n FROM lines WHERE until < ? ORDER BY until, n LIMIT 20)", now),
  q(env, "DELETE FROM names WHERE name IN (SELECT name FROM names WHERE until < ? LIMIT 20)", now),
  q(env, "DELETE FROM kept WHERE k IN (SELECT k FROM kept WHERE until < ? LIMIT 20)", now),
]);

const count = (list) => { const m = new Map(); for (const w of list) m.set(w, (m.get(w) || 0) + 1); return m; };
// The words a line is found by: exactly those the scorer below looks at. A tag is compared in the singular, so a HAS is found by that form too.
function wordsFor(c) {
  const has = new Map(), about = new Set(), need = new Set(), add = (w, n = 1) => has.set(w, (has.get(w) || 0) + n);
  if (c.kind === "card") {
    for (const h of c.have || []) { add(`#${h}`); const ws = [...words(h), ...words((c.glosses || {})[h] || "")]; for (const w of new Set([...ws, ...ws.map(oneForm)])) add(w); }
    for (const w of words(c.description || c.needText || "")) about.add(w);
  } else {
    for (const t of new Set(c.needTags || [])) add(`#${t}`);
    for (const w of [...(c.needTags || []).flatMap(words), ...words(c.needText)]) need.add(w);
  }
  return [...new Set([...has.keys(), ...about, ...need])].map((w) => [w, has.get(w) || 0, about.has(w) ? 1 : 0, need.has(w) ? 1 : 0]);
}
// One line, with its words, in one step: a search sees all of it or none. False when a newer one is there already.
async function keepLine(env, record, until) {
  const at = Date.parse(record.castAt), said = JSON.stringify(record), old = await one(env, "SELECT n, said, at FROM lines WHERE id = ?", record.id);
  if (old && old.at > at) return false;
  const same = old && JSON.stringify({ ...JSON.parse(old.said), castAt: 0 }) === JSON.stringify({ ...record, castAt: 0 });
  const line = q(env, "INSERT INTO lines (id, said, at, until) VALUES (?, ?, ?, ?) ON CONFLICT (id) DO UPDATE SET said = excluded.said, at = excluded.at, until = excluded.until", record.id, said, at, until);
  // The same words sent again, which is most of them, change one row.
  await env.DB.batch(same ? [line] : [line,
    q(env, "DELETE FROM words WHERE line = (SELECT n FROM lines WHERE id = ?)", record.id),
    q(env, "INSERT INTO words (word, line, has, about, need) SELECT j.value ->> 0, l.n, j.value ->> 1, j.value ->> 2, j.value ->> 3 FROM lines l, json_each(?) j WHERE l.id = ?", JSON.stringify(wordsFor(record)), record.id),
  ]);
  return true;
}

// ---- what the directory held before it had a table ----
// Until 2026-12-25 everything was in a key-value store, bound here as OLD_STORE. A directory that still has it takes what is
// there: a name when somebody asks for it, and the lines a few with every search and cast until all are over. Nothing
// is written back and nothing is removed there. Ninety days later that store is empty, and this can go with it.
const CARRY = 8;
async function carryLines(env) {
  if (!env.OLD_STORE) return;
  const at = await one(env, "SELECT v FROM kept WHERE k = 'carried'"); if (at && at.v === "all") return;
  const from = Number((at || {}).v || 0); let keys = []; try { keys = JSON.parse(await env.OLD_STORE.get("idx:casts")).keys || []; } catch { /* there were none */ }
  for (const [key, when] of keys.slice(from, from + CARRY)) {
    const raw = await env.OLD_STORE.get(key); if (!raw) continue;
    try { const c = JSON.parse(raw); if (c.id && Number.isFinite(Date.parse(c.castAt))) await keepLine(env, c, Number(when) + CAST_TTL * 1000); } catch { /* one that can not be read is left */ }
  }
  await q(env, "INSERT INTO kept (k, v) VALUES ('carried', ?) ON CONFLICT (k) DO UPDATE SET v = excluded.v", from + CARRY >= keys.length ? "all" : String(from + CARRY)).all();
}
// The entry for a name: { record, held, stored }, or null.
async function nameOf(env, name) {
  const now = Date.now(), r = await one(env, "SELECT record, held, stored, until FROM names WHERE name = ?", name);
  if (r) return r.until > now ? { ...r, record: JSON.parse(r.record) } : null;
  const raw = env.OLD_STORE ? await env.OLD_STORE.get(`dir:${name}`) : null; if (!raw) return null;
  const { storedAt, heldRecovery, ...record } = JSON.parse(raw), until = Date.parse(storedAt || record.timestamp) + DIR_TTL * 1000;
  if (!(until > now)) return null;
  await q(env, "INSERT INTO names (name, record, held, stored, until) VALUES (?, ?, ?, ?, ?) ON CONFLICT (name) DO NOTHING", name, JSON.stringify(record), heldRecovery !== undefined ? heldRecovery : record.recoveryHash || null, storedAt || record.timestamp, until).all();
  return nameOf({ ...env, OLD_STORE: null }, name);
}

// ---- the whole directory as text, to run it somewhere else ----
// One line for each thing kept: the directory's own key, the names, and the casts. The words are made again from the
// casts. It holds the directory's private key and is for whoever runs the directory, and for nobody else.
async function copyOut(env) {
  await ready(env.DB);
  const out = [JSON.stringify({ mazel: "directory", v: 1, at: new Date().toISOString() })];
  out.push(JSON.stringify({ key: await getSigning(env) }));
  for (const r of await rows(env, "SELECT name, record, held, stored, until FROM names")) out.push(JSON.stringify({ name: r.name, record: JSON.parse(r.record), held: r.held, stored: r.stored, until: r.until }));
  for (const r of await rows(env, "SELECT said, until FROM lines")) out.push(JSON.stringify({ line: JSON.parse(r.said), until: r.until }));
  return `${out.join("\n")}\n`;
}
async function copyIn(env, copy) {
  await ready(env.DB);
  const list = String(copy).split("\n").filter(Boolean).map((l) => JSON.parse(l));
  if (!list.length || !["directory", "relay"].includes(list[0].mazel)) throw new Error("this is not a copy of a Mazel directory");
  if (await one(env, "SELECT 1 AS x FROM names LIMIT 1")) throw new Error("this directory holds usernames already, so nothing was changed");
  let names = 0, lines = 0;
  for (const r of list) {
    if (r.key) await q(env, "INSERT INTO kept (k, v) VALUES ('signing', ?) ON CONFLICT (k) DO UPDATE SET v = excluded.v", JSON.stringify(r.key)).all();
    if (r.name) { await q(env, "INSERT INTO names (name, record, held, stored, until) VALUES (?, ?, ?, ?, ?)", r.name, JSON.stringify(r.record), r.held, r.stored, r.until).all(); names++; }
    if (r.line && (await keepLine(env, r.line, r.until))) lines++;
  }
  return { names, lines };
}

// Ceilings for anything an anonymous caller can put in the cache. Without them one request stores
// as much as it likes, and every later search pays to read it.
const MAX_CAST_BYTES = 16 * 1024;
// Every body this cache accepts has a ceiling before it is even parsed.
async function bounded(request) {
  if (Number(request.headers.get("content-length") || 0) > MAX_CAST_BYTES) throw new Error(`body over ${MAX_CAST_BYTES} bytes`);
  const raw = await request.text();
  if (raw.length > MAX_CAST_BYTES) throw new Error(`body over ${MAX_CAST_BYTES} bytes`);
  return JSON.parse(raw);
}
const CAST_FRESH_MS = 1000 * 60 * 60 * 24 * 2;
const fresh = (at) => {
  const t = Date.parse(at || "");
  if (!Number.isFinite(t)) return false;
  const age = Date.now() - t;
  return age > -60000 && age < CAST_FRESH_MS;
};
const MAX_TAGS_IN = 12;
const MAX_GLOSSES = 12;
const MAX_GLOSS_LEN = 200;
// Per key, per day: nothing bounded how many casts, so one anonymous key could fill the cache all
// day at the operator's cost.
const MAX_CASTS_PER_KEY_PER_DAY = 100;
// Wrong recovery codes are not counted. A code is twenty characters of a thirty-two character alphabet,
// 2^100, and guessing it is not a thing that can be done; every try also has to come from a portal that
// serves a signed record for that name. Counting them by who asks did harm instead: every portal on
// Cloudflare calls from one address, so thirty wrong codes a day from anybody kept the right one out
// for everybody (review of 2026-12-17, N2). The right code is always checked and always wins.
// Counted in one step, so two casts in the same moment are two.
async function underCap(env, what, cap) {
  return !!(await one(env, "INSERT INTO kept (k, v, until) VALUES (?, '1', ?) ON CONFLICT (k) DO UPDATE SET v = CAST(v AS INTEGER) + 1 WHERE CAST(v AS INTEGER) < ? RETURNING v",
    `cap:${what}:${new Date().toISOString().slice(0, 10)}`, Date.now() + 36 * 3600 * 1000, cap));
}
const capTags = (v) => (Array.isArray(v) ? v : []).map(normalizeTag).filter(Boolean).slice(0, MAX_TAGS_IN);
const capGlosses = (g) => {
  const out = {};
  if (!g || typeof g !== "object") return out;
  for (const k of Object.keys(g).slice(0, MAX_GLOSSES)) {
    const tag = normalizeTag(k);
    if (tag) out[tag] = String(g[k] == null ? "" : g[k]).slice(0, MAX_GLOSS_LEN);
  }
  return out;
};

// A name in this directory is ASCII, and the separators people use to make a lookalike are folded
// away: lea, l.e.a and le-a are one name, and anything outside a-z0-9 is refused outright rather
// than left to render as a homoglyph in a line of chat.
function dirName(local) {
  const folded = String(local || "").toLowerCase().normalize("NFKC").replace(/[._-]/g, "");
  if (!/^[a-z0-9]{1,32}$/.test(folded)) return null;
  return folded;
}

async function stableId(...parts) {
  const data = new TextEncoder().encode(parts.join("|"));
  const hash = await crypto.subtle.digest("SHA-256", data);
  return [...new Uint8Array(hash)].map((b) => b.toString(16).padStart(2, "0")).join("").slice(0, 32);
}

// ---------------------------------------------------------------------------
// The directory's own key, served at /.well-known/directory.json so a directory can be named by it.
async function getSigning(env) {
  const have = async () => { const r = await one(env, "SELECT v FROM kept WHERE k = 'signing'"); return r && JSON.parse(r.v); };
  const got = await have(); if (got) return got;
  let raw = env.OLD_STORE ? await env.OLD_STORE.get("config:signing") : null;
  if (!raw) {
    const pair = await crypto.subtle.generateKey({ name: "Ed25519" }, true, ["sign", "verify"]);
    const priv = await crypto.subtle.exportKey("jwk", pair.privateKey);
    const pub = b64u(await crypto.subtle.exportKey("raw", pair.publicKey));
    raw = JSON.stringify({ priv, pub, kid: await keyId(pub), createdAt: new Date().toISOString() });
  }
  await q(env, "INSERT INTO kept (k, v) VALUES ('signing', ?) ON CONFLICT (k) DO NOTHING", raw).all();
  return have();
}
async function directoryGet(env, name) {
  const folded = dirName(name), held = folded && (await nameOf(env, folded));
  return held ? json(held.record) : json({ error: "no such username in this directory", name }, 404);
}

async function chainLinks(fromKey, toKey, rotations) {
  let cur = fromKey;
  if (cur === toKey) return true;
  for (const r of rotations || []) {
    if (r.oldKey !== cur) continue;
    const { sig, kid, newSig, ...base } = r;
    const okOld = await verifyPayload({ ...base, sig }, r.oldKey);
    const okNew = await verifyPayload({ ...base, sig: newSig }, r.newKey);
    if (!okOld || !okNew) return false;
    cur = r.newKey;
    if (cur === toKey) return true;
  }
  return false;
}

// Ask the portal the record points at whether it agrees. It must serve the same name under the
// same key: that is what makes squatting cost a portal rather than a single HTTP request.
// A portal's owner reads in their own log who asked, and some addresses turn away a caller with no name.
const CALLS_ITSELF = "Mazel-directory/1.0 (+https://mazel.ai)";
// How long the directory waits for a portal, and how much it reads of what it says. The one who answers picks neither.
const SERVES_MS = 5000;
async function soon(ms, f) {
  const c = new AbortController(); let t;
  try { return await Promise.race([f(c.signal), new Promise((_, no) => { t = setTimeout(() => { c.abort(); no(new Error("too slow")); }, ms); })]); } finally { clearTimeout(t); }
}
async function upTo(res, most) {
  if (!res.body) return "";
  const r = res.body.getReader(), parts = []; let size = 0;
  for (;;) { const { done, value } = await r.read(); if (done) break; size += value.length; if (size > most) { r.cancel().catch(() => {}); throw new Error("too long"); } parts.push(value); }
  const all = new Uint8Array(size); let at = 0; for (const p of parts) { all.set(p, at); at += p.length; }
  return new TextDecoder().decode(all);
}
async function servesItself(record, name) {
  const base = String(record.rpc || record.cardUrl || "").replace(/\/(a2a|card|\.well-known\/.*)$/, "");
  if (!/^https:\/\//.test(base)) return false;
  try {
    const served = await soon(SERVES_MS, async (signal) => {
      const res = await fetch(`${base}/.well-known/mazel/${name}.json`, { signal, headers: { "user-agent": CALLS_ITSELF, accept: "application/json" } });
      return res.ok ? JSON.parse(await upTo(res, 64 * 1024)) : null;
    });
    if (!served) return false;
    // The same key AND the same name: one portal's record says nothing about another name (L10).
    const says = dirName(mazelName(served && served.handle) || "");
    return served && says === name && served.publicKey === record.publicKey && (await verifyPayload(served, served.publicKey));
  } catch {
    return false;
  }
}

// A recovery code proves a name is the same person's when the key that held it is gone. It travels
// BESIDE the signed record, never inside it: the record is stored and served verbatim, so a field
// stripped before storage would break the signature for every portal that resolves the name.
// Salted with the folded name, which is the name this directory keeps. Codes set before 2026-12-16
// were salted with the handle as typed, so that spelling is still accepted beside it.
async function recoveryHashOf(code, name) {
  const clean = String(code || "").toUpperCase().replace(/[^A-Z0-9]/g, "");
  if (clean.length < 16) return null;
  const bytes = new TextEncoder().encode(`mazel-recovery:${name}:${clean}`);
  return b64u(await crypto.subtle.digest("SHA-256", bytes));
}

const MAX_AHEAD_MS = 5 * 60 * 1000;
const siteOf = (rec) => { try { return new URL(rec.rpc || rec.cardUrl).host; } catch { return "another address"; } };
async function publish(env, body, again = false) {
  // Either a bare record, as every portal has always sent, or { record, recoveryCode }.
  const wrapped = body && typeof body === "object" && body.record && typeof body.record === "object";
  const record = wrapped ? body.record : body;
  const recoveryCode = wrapped ? String(body.recoveryCode || "") : "";
  if (!record || typeof record !== "object") throw new Error("body must be a signed username record");
  const handle = String(record.handle || "").toLowerCase();
  const typed = mazelName(record.handle);
  if (!typed || !/^[a-z0-9][a-z0-9._-]*$/.test(typed)) throw new Error(`this directory holds usernames like ${NAME_ENDINGS.map((e, i) => (i ? `(lea@${e})` : `lea@${e}`)).join(" ")} only`);
  if (!record.publicKey || !record.cardUrl || !record.sig) throw new Error("record needs publicKey, cardUrl, sig");
  if (!(await verifyPayload(record, record.publicKey))) throw new Error("record is not signed by the key it names");
  const name = dirName(typed);
  if (!name) throw new Error("a username in this directory is 1-32 characters of a-z and 0-9; dots, dashes and underscores fold away and anything else is refused");
  // The name has to be backed by a portal that serves the same record under the same key. A
  // directory that takes anyone's word for it hands out names to whoever asks first, for free.
  if (!(await servesItself(record, name))) {
    throw new Error(`the portal at ${record.rpc || record.cardUrl} does not serve this same record at /.well-known/mazel/${name}.json, so this username is not yours to publish`);
  }
  // A date decides which of two records is newer, so it has to be one, and not from the future: a
  // record dated years ahead would shut out everything after it (review of 2026-12-17, H4).
  const when = Date.parse(record.timestamp || "");
  if (!Number.isFinite(when)) throw new Error("record needs a timestamp");
  if (when > Date.now() + MAX_AHEAD_MS) throw new Error("record is dated in the future");
  // A portal that was opened from a backup says which opening it is, in the signed record, and every opening has a
  // higher number than the one before.
  const opened = record.opened === undefined ? 0 : Number(record.opened);
  if (!Number.isSafeInteger(opened) || opened < 0 || opened > Date.now() + MAX_AHEAD_MS) throw new Error("record has a number of openings that can not be right");
  const existing = await nameOf(env, name);
  // The recovery hash is kept beside the record and not read from it. Whoever holds the key writes
  // the record, and a stolen key must not be able to take away the one thing the thief does not have.
  const offered = typeof record.recoveryHash === "string" && record.recoveryHash ? record.recoveryHash : null;
  let heldRecovery = offered, recovery = offered ? "set" : "none";
  if (existing) {
    const held = existing.held;
    const rightCode = async () => !!held && ((await recoveryHashOf(recoveryCode, name)) === held
      || (await recoveryHashOf(recoveryCode, String(existing.record.handle || "").toLowerCase())) === held);
    let byCode = false;
    if (existing.record.publicKey !== record.publicKey) {
      const ok = await chainLinks(existing.record.publicKey, record.publicKey, record.rotations);
      // A rotation is the key on file signing the move. A reinstall cannot do that - the key is
      // gone - so the one other proof is the code the person was shown when the name was first
      // published here, which only they have, and which this directory holds only as a hash.
      if (!ok && recoveryCode) byCode = await rightCode();
      if (!ok && !byCode) {
        throw new Error(held
          ? "username is held by another key. A rotation signed by the old key, or the recovery code this username was given when it was first published, is what moves it."
          : "username is held by another key and no valid rotation chain leads to this one");
      }
    }
    // Two portals opened from one backup have the same key, and the one that was opened last has the name, however
    // new the date is that the other one writes. Only the recovery code, on a new portal, starts the count again.
    if (!byCode && opened < Number(existing.record.opened || 0)) throw new Error(`this username was opened again since, at ${siteOf(existing.record)}, and the portal that was opened last has it`);
    // The right code wins over the date: it is the one thing a thief with the key cannot have. A date
    // on file that lies in the future is no date at all.
    const onFile = Date.parse(existing.record.timestamp || "");
    if (!byCode && Number.isFinite(onFile) && onFile <= Date.now() + MAX_AHEAD_MS && when < onFile) throw new Error("record is older than the one on file");
    if (byCode) {
      // The code is spent. The next one is set in this same step when the record brings it, and else by
      // the new key, which is the only one this name now answers to.
    } else if (!held) {
      // The first one anybody sets.
    } else if (offered === held || !offered) { heldRecovery = held; recovery = "unchanged"; }
    else if (recoveryCode && (await rightCode())) { recovery = "replaced"; }
    else { heldRecovery = held; recovery = "kept"; }       // the record is taken, the code it brings is not
  }
  // Stored verbatim: handle is inside the signed bytes, so the record is never rewritten. What the directory adds is beside it.
  // Between reading what was there and writing this, another one may have come in. Then this one is asked again from the start.
  const now = Date.now(), put = existing
    ? await one(env, "UPDATE names SET record = ?, held = ?, stored = ?, until = ? WHERE name = ? AND record = ? RETURNING name", JSON.stringify(record), heldRecovery, new Date(now).toISOString(), now + DIR_TTL * 1000, name, JSON.stringify(existing.record))
    : await one(env, "INSERT INTO names (name, record, held, stored, until) VALUES (?, ?, ?, ?, ?) ON CONFLICT (name) DO UPDATE SET record = excluded.record, held = excluded.held, stored = excluded.stored, until = excluded.until WHERE names.until < ? RETURNING name", name, JSON.stringify(record), heldRecovery, new Date(now).toISOString(), now + DIR_TTL * 1000, now);
  if (!put) { if (again) throw new Error("this username is being written by somebody else at this moment. Send it again"); return publish(env, body, true); }
  return json({ ok: true, recovery, handle: `${name}@${NAME_ENDINGS.at(-1)}`, keyId: await keyId(record.publicKey), rotations: (record.rotations || []).length });
}

// ---------------------------------------------------------------------------
// Casts: a signed public need or card. The signer's public key rides in the cast; a cast whose
// signature does not verify is dropped. Only public-tier material is ever accepted here.
async function cast(env, origin, body) {
  if (!body || typeof body !== "object") throw new Error("body must be a signed cast");
  if (!body.publicKey || !body.sig) throw new Error("cast needs publicKey and sig");
  if (!(await verifyPayload(body, body.publicKey))) throw new Error("cast is not signed by its publicKey");
  if (body.kind === "blind") throw new Error("this directory holds no buckets: a held-back need travels only to the cards its owner chose");
  const kind = body.kind === "card" ? "card" : "need";
  // A portal says itself that a NEED is for everybody. A message it signed for one person says who it is for, or what kind
  // of message it is, and whoever got it can not make it public by handing it in here.
  if ((body.visibility || kind === "need") && body.visibility !== "public") throw new Error("only public casts belong here");
  if (["type", "to", "introId"].some((k) => body[k] !== undefined)) throw new Error("that is a message to somebody, not a cast");
  const handle = String(body.handle || "").toLowerCase();
  if (!handle.includes("@")) throw new Error("cast needs a username");
  // If this directory holds the name, only the key that holds it may cast under it.
  const local = dirName(mazelName(handle) || "");
  if (local) {
    const held = ((await nameOf(env, local)) || {}).record || null;
    if (held && held.publicKey !== body.publicKey) {
      throw new Error(`${handle} is held in this directory by another key; casts under that username must be signed by it`);
    }
    // And a cast's card lives where the record says it does: a copy of a card at some other host,
    // however right its key, is not the card portals will read for this handle (29e H2).
    const host = (u) => { try { return new URL(u).host; } catch { return null; } };
    if (held && body.cardUrl && host(body.cardUrl) !== host(held.rpc || held.cardUrl)) {
      throw new Error(`${handle}'s record names a card at ${host(held.rpc || held.cardUrl)}; a cast under that username carries that card, not one at ${host(body.cardUrl) || "an unreadable address"}`);
    }
  }
  if (!fresh(body.castAt)) throw new Error("cast is missing a recent castAt; a cast with no time in its signature can be replayed forever");
  if (!(await underCap(env, `cast:${body.publicKey.slice(0, 16)}`, MAX_CASTS_PER_KEY_PER_DAY))) throw new Error("that key has cast enough for one day here");
  // Keyed by the signing key, not by the handle. Keying by handle let anyone with a fresh keypair
  // overwrite the cached card of a handle they do not own, and every portal that searched picked up
  // their rpc for that person.
  const id = kind === "card"
    ? await stableId("card", body.publicKey)
    : await stableId(kind, body.publicKey, body.needId || body.needText || "");
  const record = {
    id, kind, handle, publicKey: body.publicKey, cardUrl: body.cardUrl || null, rpc: body.rpc || null,
    needId: body.needId || null, needText: String(body.needText || "").slice(0, 300), needTags: (body.needTags || []).map(normalizeTag).filter(Boolean),
    have: capTags(body.have), glosses: capGlosses(body.glosses),
    description: String(body.description || "").slice(0, 600), tier: "world", castAt: new Date().toISOString(),
  };
  record.castAt = body.castAt;   // the signed time, not the time it happened to arrive
  // An older one never goes over a newer one. Else a NEED its owner took back could be put up again by
  // anybody who had kept the signed copy.
  await carryLines(env);
  if (!(await keepLine(env, record, Date.now() + CAST_TTL * 1000))) throw new Error("a newer one is on file");
  await sweep(env, Date.now());
  return json({ ok: true, id, kind, expiresInSeconds: CAST_TTL, sentence: SENTENCE });
}

// A cast looks like a known card to the scorer: needs match against haves, and a need-cast is also
// searchable by its own text so two people looking for each other can meet.
function castAsCard(c) {
  return { url: c.cardUrl, handle: c.handle, rpc: c.rpc, description: c.description || c.needText || "", have: c.kind === "card" ? c.have : [], glosses: c.glosses || {}, tier: "world", need: c.needTags || [] };
}

// How many lines one search looks at closely, at most, and how many at a time.
const LOOK_AT = 400, AT_A_TIME = 50;
async function search(env, url) {
  const asked = String(url.searchParams.get("q") || "").trim();
  const tags = [...new Set(String(url.searchParams.get("tags") || "").split(",").map(normalizeTag).filter(Boolean))];
  if (!asked && !tags.length) throw new Error("q or tags required");
  const needWords = needWordsFor(asked, tags);
  await carryLines(env);
  // Which lines share a word with the question, best first, by the most each could score. That number is never less than
  // what the scorer gives, so as soon as the tenth result scores above everything not looked at yet, nothing better is left.
  const inTags = count(tags.flatMap(words).map(oneForm)), ask = [...tags.map((t) => [`#${t}`, 3]), ...[...new Set([...needWords, ...inTags.keys()])].map((w) => [w, Math.max(1, 2 * (inTags.get(w) || 0))])];
  const near = await rows(env, `SELECT w.line AS n, SUM(w.has * (j.value ->> 1) + w.about + w.need) AS most FROM json_each(?) j CROSS JOIN words w ON w.word = j.value ->> 0
    GROUP BY w.line HAVING most >= 2 AND (SUM(w.has) > 0 OR SUM(w.need) >= 2) ORDER BY most DESC, w.line LIMIT ?`, JSON.stringify(ask), LOOK_AT);
  const now = Date.now(); let scored = [], looked = 0;
  while (looked < near.length && !(scored.length >= MAX_RESULTS && scored[MAX_RESULTS - 1].m.score > near[looked].most)) {
    const some = near.slice(looked, looked + AT_A_TIME); looked += some.length;
    for (const { said } of await rows(env, "SELECT l.said FROM json_each(?) j CROSS JOIN lines l ON l.n = j.value WHERE l.until > ?", JSON.stringify(some.map((x) => x.n)), now)) {
      const c = JSON.parse(said), card = castAsCard(c);
      // card-casts match on their haves; need-casts match on the words of the need itself
      const m = c.kind === "card" ? scoreCard(card, tags, needWords) : scoreNeedCast(c, tags, needWords);
      if (m.score >= 2 && m.matched.length) scored.push({ c, m, card });
    }
    scored = scored.sort((a, b) => b.m.score - a.m.score || a.c.handle.localeCompare(b.c.handle)).slice(0, MAX_RESULTS);
  }
  const results = scored.map(({ c, m, card }) => ({
    kind: c.kind, handle: c.handle, cardUrl: c.cardUrl, rpc: c.rpc, publicKey: c.publicKey, tier: "world",
    matched: m.matched, score: m.score, why: c.kind === "card" ? whyLine(card, m, asked || tags.join(" ")) : `${usernameOf(c)} is looking for the same thing: "${c.needText}".`,
    needText: c.needText || null, have: card.have, glosses: card.glosses, castAt: c.castAt,
  }));
  return json({ query: asked, tags, searched: looked, results, sentence: SENTENCE });
}

function scoreNeedCast(c, tags, needWords) {
  const theirs = new Set([...(c.needTags || []).flatMap(words), ...words(c.needText)]);
  const matched = [];
  let score = 0;
  for (const t of tags) if ((c.needTags || []).includes(t)) { score += 3; matched.push(t); }
  let overlap = 0;
  for (const w of needWords) if (theirs.has(w)) overlap++;
  if (overlap >= 2) { score += overlap; if (!matched.length) matched.push(c.needTags[0] || "need"); }
  return { score, matched, descHits: 0 };
}

// ---------------------------------------------------------------------------
function json(obj, status = 200) {
  return new Response(JSON.stringify(obj, null, 2), { status, headers: { "content-type": "application/json", "access-control-allow-origin": "*" } });
}
function text(s, status = 200) {
  return new Response(s, { status, headers: { "content-type": "text/plain; charset=utf-8" } });
}

// ---------------------------------------------------------------------------
// On Cloudflare: one object with its own SQLite table. It runs this same code, one step at a time, next to its data.
const overObject = (storage) => {
  const run = (s) => ({ results: storage.sql.exec(s.text, ...s.x).toArray() });
  const prepare = (text, x = []) => ({ text, x, bind: (...y) => prepare(text, y), all: async () => run({ text, x }) });
  return { prepare, batch: async (list) => storage.transactionSync(() => list.map(run)) };
};
export class Directory {
  constructor(state, env) { this.env = { ...env, DB: overObject(state.storage) }; }
  fetch(request) { return directory.fetch(request, this.env); }
}

// @@SHARED-NAMES@@
// @@SHARED-MATCH@@

// @@SHARED-SIGNING@@
