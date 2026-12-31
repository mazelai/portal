// Storage: the one object that keeps everything a portal holds, and the older storage it can still read.
// Mazel portal: one Worker per person. A2A v1.0 with the HAAH extension.
// GET  /.well-known/agent-card.json  -> this person's A2A Agent Card (public); GET /card is the same document
// POST /card         -> update the stored card (requires INBOX_TOKEN)
// POST /a2a          -> A2A JSON-RPC: SendMessage from peer agents (public, queues to mailbox);
//                       A2A push (Create, Get, List and DeleteTaskPushNotificationConfig) is refused: not done yet;
//                       SendStreamingMessage = SSE, not released
// GET  /inbox        -> queued messages (requires INBOX_TOKEN)
//
// Crawl Stage 1 (one-hop finding): known cards, threads, intros, typed actions.
// Every message/send carries metadata.action = { type, v } ("note" by default).
// Types: note, find.request, intro.propose, intro.respond. Unknown types are kept as-is and shown as text.
// POST /inbox/clear  -> delete listed message ids (requires INBOX_TOKEN)
//
// INBOX_TOKEN is a Worker secret set at setup. It is the only key. The Worker never
// generates, stores, or displays a token; the connector URL is built at setup from the secret.


// ---------------------------------------------------------------------------
// v0.5.9-live, batch 1. The portal's state lives in one Durable Object with the SQLite storage
// backend, named "portal", one per Worker. SQLite-backed objects run on Workers Free (100,000 rows
// written a day against KV's 1,000 writes, 2 MB a value against the KV-backed object's 128 KiB), so
// the install promise does not change: a free Cloudflare account is still enough.
//
// Nothing above this line knows. The object speaks the same four verbs KV speaks - get, put,
// delete, list - so the 177 places that read and write storage are untouched, and `storeFor(env)`
// decides which one answers. A portal without the binding, or without STORE=do, behaves exactly as
// it did in v0.5.8.2: this is why an existing portal cannot be broken by deploying this. Batch 2
// migrates the portals that predate it; batch 3 takes the pulse's work into alarms.
// What a closed portal still writes: where it went, and what lets its owner in to read it.
const OPEN_WHEN_CLOSED = /^(config:moving$|session:|cap:own-code:)/;
export class Portal {
  constructor(state, env) {
    this.sql = state.storage.sql;
    this.sql.exec("CREATE TABLE IF NOT EXISTS kv (k TEXT PRIMARY KEY, v TEXT NOT NULL, exp INTEGER)");
    // A portal opened from a page, before the person has a Cloudflare account, can have no Cron Trigger:
    // the limit there is none. TIMER=object says this object wakes itself instead. It is also the better
    // place on Workers Free, where a request that computes too long is ended and an object has 30 seconds.
    this.state = state; this.env = env || {};
    if (this.env.TIMER === "object" && state.storage.getAlarm) state.blockConcurrencyWhile(async () => { if ((await state.storage.getAlarm()) == null) await state.storage.setAlarm(Date.now() + firstLook(this.env)); });
  }
  // The next run is set before this one starts, so a run that is ended halfway never stops the timer.
  async alarm() {
    // Its own storage is reached by hand: an object that called itself over the network would wait for itself.
    const env = { ...this.env, MAILBOX: objectStore({ fetch: (u, init) => this.fetch(new Request(u, init)) }), kv: this.env.MAILBOX };
    if (await saveAlarm(this, env)) return;
    if (await updateAlarm(this, env)) return;
    if (this.env.TIMER !== "object") return;
    await this.state.storage.setAlarm(Date.now() + timerEvery(this.env));
    try { dropCardCache(env); await runPulse(env, env.PORTAL_ORIGIN || (await env.MAILBOX.get("config:origin")) || "", "timer"); } catch (e) { console.error("timer:", e && e.message); }
  }
  // One request, one operation, so the Worker side can stay a plain object with four methods.
  async fetch(request) {
    let body;
    try { body = await request.json(); } catch { return new Response("bad request", { status: 400 }); }
    const { op, key, value, prefix, ttl } = body || {};
    const now = Date.now();
    // Closed for a move: from that moment nothing is written here but where the portal went. A message
    // already half handled when it closed is refused too, so its sender keeps it, instead of being
    // taken in after everything was read out.
    if ((op === "put" || op === "delete" || op === "count") && !OPEN_WHEN_CLOSED.test(String(key))) {
      if (this.shut === undefined) this.shut = [...this.sql.exec("SELECT v, exp FROM kv WHERE k = ?", "config:moving")].length > 0;
      if (this.shut) return new Response("closed for a move", { status: 423 });
    }
    if (key === "config:moving" || op === "replace") this.shut = undefined;
    if (op === "get") {
      const row = [...this.sql.exec("SELECT v, exp FROM kv WHERE k = ?", key)][0];
      if (!row) return Response.json({ value: null });
      if (row.exp && row.exp <= now) { this.sql.exec("DELETE FROM kv WHERE k = ?", key); return Response.json({ value: null }); }
      return Response.json({ value: row.v });
    }
    if (op === "put") {
      const exp = ttl ? now + ttl * 1000 : null;
      this.sql.exec("INSERT INTO kv (k, v, exp) VALUES (?, ?, ?) ON CONFLICT(k) DO UPDATE SET v = excluded.v, exp = excluded.exp", key, value, exp);
      return Response.json({ ok: true });
    }
    if (op === "delete") {
      this.sql.exec("DELETE FROM kv WHERE k = ?", key);
      return Response.json({ ok: true });
    }
    // One more, unless that is too many. Reading and writing are one step here.
    if (op === "count") {
      const row = [...this.sql.exec("SELECT v, exp FROM kv WHERE k = ?", key)][0];
      const n = row && !(row.exp && row.exp <= now) ? Number(row.v) || 0 : 0;
      if (n >= body.cap) return Response.json({ ok: false });
      this.sql.exec("INSERT INTO kv (k, v, exp) VALUES (?, ?, ?) ON CONFLICT(k) DO UPDATE SET v = excluded.v, exp = excluded.exp", key, String(n + 1), ttl ? now + ttl * 1000 : null);
      return Response.json({ ok: true });
    }
    if (op === "list") {
      // Expired rows are dropped as they are met rather than on a timer: a sweep is a write nobody
      // asked for, and lock 13 counts those.
      const rows = [...this.sql.exec("SELECT k, exp FROM kv WHERE k >= ? AND k < ? ORDER BY k", prefix, prefix + "\uffff")];
      const keys = [];
      for (const r of rows) {
        if (r.exp && r.exp <= now) { this.sql.exec("DELETE FROM kv WHERE k = ?", r.k); continue; }
        keys.push({ name: r.k, ...(r.exp ? { expiration: Math.round(r.exp / 1000) } : {}) });       // in seconds, as the older storage says it
      }
      return Response.json({ keys, list_complete: true, ends: true });
    }
    // Every record under a prefix with its value, in one call. A run of the timer may make a thousand
    // storage calls on any plan, and reading a hundred held cards one by one spends a tenth of that.
    if (op === "entries") {
      const rows = [...this.sql.exec("SELECT k, v, exp FROM kv WHERE k >= ? AND k < ? ORDER BY k", prefix, prefix + "\uffff")];
      return Response.json({ entries: rows.filter((r) => !(r.exp && r.exp <= now)).map((r) => [r.k, r.v]) });
    }
    // Which version this object runs. After an update it can be the one before for a while, and that one does not know this question.
    if (op === "version") return Response.json({ version: PORTAL_VERSION });
    // The portal is putting a new version of itself in (42-new-version.js).
    if (op === "update") return Response.json(await updateOp(this, body));
    // When the next run of the timer is, for a portal whose storage object keeps it.
    if (op === "timer") return Response.json({ next: this.state && this.state.storage.getAlarm ? await this.state.storage.getAlarm() : null });
    // Everything out, with what it has left to live, and everything in. The whole change happens in one
    // synchronous stretch, so the object holds what it held before or what it was given, never half.
    if (op === "dump") {
      const rows = [...this.sql.exec("SELECT k, v, exp FROM kv WHERE k >= ? AND k < ? ORDER BY k", "", "\uffff")];
      return Response.json({ rows: rows.filter((r) => !(r.exp && r.exp <= now)).map((r) => [r.k, r.v, r.exp || null]) });
    }
    if (op === "replace") {
      if (!Array.isArray(body.rows) || !body.rows.every((r) => Array.isArray(r) && typeof r[0] === "string" && typeof r[1] === "string")) return new Response("bad rows", { status: 422 });
      for (const r of [...this.sql.exec("SELECT k, v, exp FROM kv WHERE k >= ? AND k < ? ORDER BY k", "", "\uffff")]) this.sql.exec("DELETE FROM kv WHERE k = ?", r.k);
      for (const [k, v, x] of body.rows) this.sql.exec("INSERT INTO kv (k, v, exp) VALUES (?, ?, ?) ON CONFLICT(k) DO UPDATE SET v = excluded.v, exp = excluded.exp", k, v, x || null);
      return Response.json({ ok: true });
    }
    return new Response("unknown op", { status: 400 });
  }
}

// The Worker's side of it: the same shape as a KV namespace, so nothing else changes.
const timerEvery = (env) => Math.max(1, Number(env.TIMER_MINUTES) || 30) * 60000;
function objectStore(stub) {
  let old = false;
  const call = async (body) => {
    const res = await stub.fetch("https://portal/store", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
    if (res.status === 423) throw new Error("this portal is closed while it moves");
    return res.json();
  };
  const whole = async (body) => {
    const res = await stub.fetch("https://portal/store", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
    if (!res.ok) throw new Error("This portal was updated a moment ago and its storage is still the version before. Nothing was changed. Try again in ten minutes.");
    return res.json();
  };
  return {
    async get(key) { return (await call({ op: "get", key })).value; },
    async put(key, value, opts) { await call({ op: "put", key, value, ttl: opts && opts.expirationTtl }); },
    async delete(key) { await call({ op: "delete", key }); },
    async list({ prefix }) { return call({ op: "list", prefix: prefix || "" }); },
    // After an update Cloudflare goes on running the object it has for a while, and that one is the
    // version before. It does not know this question, so null says: read them one by one.
    async entries(prefix) {
      if (old) return null;
      const res = await stub.fetch("https://portal/store", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ op: "entries", prefix }) });
      if (res.status === 400) { old = true; return null; }
      return (await res.json()).entries;
    },
    async count(key, cap, ttl) {
      if (old) return null;
      const res = await stub.fetch("https://portal/store", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ op: "count", key, cap, ttl }) });
      if (res.status === 423) throw new Error("this portal is closed while it moves");
      if (res.status === 400) return null;
      return (await res.json()).ok;
    },
    async timer() { return (await call({ op: "timer" })).next; },
    async update(q) { return call({ ...q, op: "update" }); },
    async version() { const res = await stub.fetch("https://portal/store", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ op: "version" }) }); return res.ok ? (await res.json()).version : ""; },
    async dump() { return whole({ op: "dump" }).then((r) => r.rows); },
    async replace(rows) { await whole({ op: "replace", rows }); },
  };
}

// Which store answers. STORE=do with the binding present means the object; anything else means KV,
// exactly as before. The installer sets STORE=do on a new portal; batch 2 sets it on an old one
// once its state has been copied across. `kv` is kept on the wrapped env because one thing still
// belongs in KV: the published record, below.
const inObject = (env) => String(env.STORE || "") === "do" && !!env.PORTAL;
// A fresh stub every request, and nothing cached on `env`. The env object is reused across requests
// in the same isolate, so a stub held on it belongs to whichever request made it, and the next
// request to use it dies with "Cannot perform I/O on behalf of a different request". Caught on the
// test peer the moment a real portal with a real mailbox read it; a stubbed object in a test cannot
// show it. Getting a stub is cheap, so there is nothing to save by keeping one.
function storeFor(env) {
  if (!inObject(env)) return env;
  const stub = env.PORTAL.get(env.PORTAL.idFromName("portal"));
  return { ...env, MAILBOX: objectStore(stub), kv: env.MAILBOX };
}

// The free plan gives one run ten milliseconds of computing, and every storage call is some of it.
// Two records were read again by nearly everything a request does: the signing key and the card.
// They are now read once between two waits on the network. Every call to the outside forgets them
// when it comes back, and so does each stage of the timer, so a change the owner makes meanwhile is
// never written over with what was read before it.
const READ_ONCE = ["memory:card.md", "config:signing"];
// `first` is waited for before anything is read or written: it brings what is held up to date (39-data-version.js).
function readOnce(inner, first = null) {
  let held = new Map(), matters = false, ready = null;
  const is = () => (first ? (ready = ready || first()) : null);
  const store = {}; for (const [k, f] of Object.entries(inner)) store[k] = f;
  for (const k of ["entries", "count", "dump", "timer", "version", "update", "replace", "list", "get", "put", "delete"]) if (typeof inner[k] === "function") store[k] = async (...a) => { await is(); return inner[k](...a); };
  const wrote = (k) => { held.delete(k); if (/^(ghost|ghostask):|^memory:/.test(k)) matters = true; };
  return {
    ...(store.entries ? { entries: (p) => store.entries(p) } : {}),
    ...(store.count ? { count: (...a) => store.count(...a) } : {}),
    ...(store.dump ? { dump: () => store.dump() } : {}),
    ...(store.timer ? { timer: () => store.timer() } : {}),
    ...(store.version ? { version: () => store.version() } : {}),
    ...(store.update ? { update: (q) => store.update(q) } : {}),
    ...(store.replace ? { replace: async (rows) => { held = new Map(); await store.replace(rows); held = new Map(); } } : {}),
    list: (o) => store.list(o),
    async get(k, ...o) {
      if (!READ_ONCE.includes(k)) return store.get(k, ...o);
      if (!held.has(k)) { const asked = store.get(k); held.set(k, asked); asked.catch(() => held.delete(k)); }
      return held.get(k);
    },
    async put(k, v, o) { wrote(k); await store.put(k, v, o); held.delete(k); },
    async delete(k) { wrote(k); await store.delete(k); held.delete(k); },
    forget() { held = new Map(); },
    changedWhoIsKnown: () => matters,
  };
}
const forget = (env) => { if (env.MAILBOX && env.MAILBOX.forget) env.MAILBOX.forget(); };

// The published record: a portal's public face, kept in KV even when everything else lives in the
// object. It is the one thing strangers read - the gate makes every portal fetch a card before it
// will believe anything, and a handle resolves through the record a portal serves for itself - and
// those reads have no business waking the object. So the object writes them here whenever the card
// changes, and the two public routes read them from here.
//
// It is also why a portal's public face survives an object that is unreachable: a stranger fetching
// the card never fails, even when the portal can take no mail.
