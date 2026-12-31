// A message in a thread, signed and checked, and the outcome both people sign.
// ---------------------------------------------------------------------------
// Threads between people (§4.3b). After 🌀 a conversation opens between the two portals, and it is
// built out of A2A's own parts: one contextId, Messages with text, file and data parts, a push
// notification config on each side. HAAH adds authorship (human or agent), a signature, and an
// envelope field reserved for ciphertext. Human words pass verbatim. The thread is its own object:
// an intro is one way to open one, and nothing below assumes an intro exists. The conversation
// lives on the participants' portals and nowhere else; the directory never sees a word of it, and no
// thread text ever reaches a card, a cast, matching, or any aggregate.
const ASK_KINDS = ["question", "call", "intro_onward", "other"];
const MAX_THREAD_BODY_BYTES = 512 * 1024;   // a thread message, all parts; over it, thread_send fails before anything leaves
const MAX_FILE_PART_BYTES = 256 * 1024;     // one file part, decoded; over it, thread_send fails before anything leaves
const THREAD_PAGE = 50;                      // messages per page, newest first; older pages by cursor
const THREAD_REMIND_DAYS_DEFAULT = 3;        // first message unsent: one reminder to the owner
const THREAD_LAPSE_DAYS_DEFAULT = 14;        // first message unsent: the thread lapses, the other portal told quietly
const THREAD_FOLLOWUP_DAYS_DEFAULT = 5;      // no reply: one drafted follow-up offered, then stop
const OUTBOX_MAX_MS = 7 * 24 * 60 * 60 * 1000;
const OUTBOX_BACKOFF_MS = [60e3, 5 * 60e3, 30 * 60e3, 2 * 3600e3, 6 * 3600e3, 24 * 3600e3];
const THREAD_ACTIONS = ["thread.message", "thread.close", "thread.open"];

// Thread records never expire: the conversation is kept until its owner closes, exports or deletes
// it (§7.4). Each message is its own key, so a long relationship is never a wall.
const keep = (env, key, obj) => env.MAILBOX.put(key, JSON.stringify(obj));
const daysCfg = (env, name, dflt) => { const n = Number(env && env[name]); return Number.isFinite(n) && n >= 0 ? n : dflt; };
const seqKey = (contextId, seq) => `convm:${contextId}:${String(seq).padStart(8, "0")}`;

async function loadConv(env, contextId) {
  return JSON.parse((await env.MAILBOX.get(`conv:${String(contextId || "")}`)) || "null");
}
const saveConv = (env, conv) => keep(env, `conv:${conv.contextId}`, { ...conv, updated: new Date().toISOString() });
async function listConvs(env) {
  return (await kvList(env, "conv:")).map(({ key, ...c }) => c).sort((a, b) => (b.updated || "").localeCompare(a.updated || ""));
}

// Messages, newest first, one page at a time. `before` is a sequence number; pass the page's
// `older_before` back to get the next page. The listing is keys only, so a thread with ten
// thousand messages costs ten thousand key names and fifty values, not ten thousand values.
async function readMessages(env, contextId, { before = null, limit = THREAD_PAGE } = {}) {
  const prefix = `convm:${contextId}:`;
  const keys = [];
  let cursor;
  do {
    const page = await env.MAILBOX.list({ prefix, cursor });
    for (const k of page.keys) keys.push(k.name);
    cursor = page.list_complete ? null : page.cursor;
  } while (cursor);
  const seqs = keys.map((k) => Number(k.slice(prefix.length))).filter((n) => Number.isFinite(n) && (before == null || n < before)).sort((a, b) => a - b);
  const take = seqs.slice(-limit);
  const out = [];
  for (const s of take) { const raw = await env.MAILBOX.get(seqKey(contextId, s)); if (raw) out.push(JSON.parse(raw)); }
  return { messages: out, older_before: take.length && seqs.length > take.length ? take[0] : null, total: seqs.length };
}

// What a message carries on the wire: A2A's Message, with the parts as they are, and under
// metadata.haah the things A2A does not say - who wrote it (a person or their agent), which
// portal it came from, when, and a signature over all of that. `envelope` is null this batch;
// it will hold ciphertext without a wire change.
function partsFrom(args) {
  const parts = [];
  const text = typeof args.text === "string" ? args.text.trim() : "";
  if (text) parts.push({ text: text.slice(0, MAX_TEXT) });
  if (args.file && typeof args.file === "object") {
    const bytes = String(args.file.bytes || "");
    const decoded = Math.floor(bytes.length * 3 / 4);
    if (decoded > MAX_FILE_PART_BYTES) throw new Error(`that file is ${Math.round(decoded / 1024)} KB; a file part is ${MAX_FILE_PART_BYTES / 1024} KB at most. Nothing was sent.`);
    if (!/^[A-Za-z0-9+/=_-]*$/.test(bytes)) throw new Error("file.bytes must be base64");
    parts.push({ file: { name: String(args.file.name || "file").slice(0, 200), mimeType: String(args.file.mimeType || "application/octet-stream").slice(0, 100), bytes } });
  }
  if (args.data && typeof args.data === "object" && !Array.isArray(args.data)) parts.push({ data: args.data });
  if (!parts.length) throw new Error("a message needs text, a file, or data");
  return parts;
}
const signedFields = (m) => ({ contextId: m.contextId, messageId: m.messageId, parts: m.parts, author: m.metadata.haah.author, from: m.metadata.haah.from, at: m.metadata.haah.at });

async function buildMessage(env, contextId, parts, { author = "human", messageId = null } = {}) {
  const me = await getCard(env);
  const at = new Date().toISOString();
  const m = {
    messageId: messageId || crypto.randomUUID(), contextId, taskId: "", role: "ROLE_USER", parts,
    metadata: { haah: { author: author === "agent" ? "agent" : "human", from: me.handle, at, envelope: null }, action: { type: "thread.message", v: 1 } },
    extensions: [HAAH_URI], referenceTaskIds: [],
  };
  const { sig, kid, alg } = await signPayload(env, signedFields(m));
  m.metadata.haah.sig = sig;
  m.metadata.haah.kid = kid;
  m.metadata.haah.alg = alg;
  const size = JSON.stringify(m).length;
  if (size > MAX_THREAD_BODY_BYTES) throw new Error(`that message is ${Math.round(size / 1024)} KB with everything in it; ${MAX_THREAD_BODY_BYTES / 1024} KB is the most one message carries. Nothing was sent.`);
  return m;
}
async function verifyMessage(m, publicKey) {
  const h = m && m.metadata && m.metadata.haah;
  if (!h || !h.sig || !h.from) return false;
  return verifyPayload({ ...signedFields(m), sig: h.sig, kid: h.kid, alg: h.alg }, publicKey);
}
// ---- outcomes ----
// Every intro gets an outcome object the day it is proposed, "nothing yet" included, keyed by the
// intro; a thread with no intro is keyed by its contextId. It holds what v0.6.0's ledger will need
// and cannot reconstruct later: origin, carrier, tier, the router if any, the tags that matched,
// and a timestamped history of states. Never a word of message content.
const OUTCOME_STATES = ["proposed", "connected", "declined", "open", "pass", "sent", "replied", "met", "didnt_meet", "lapsed", "closed"];
async function outcomeFor(env, key) { return JSON.parse((await env.MAILBOX.get(`outcome:${key}`)) || "null"); }
async function recordOutcome(env, key, state, fields = {}) {
  const at = new Date().toISOString();
  const cur = (await outcomeFor(env, key)) || { key, introId: null, contextId: null, origin: "direct", carrier: null, tier: null, router: null, needTags: [], haveTags: [], history: [], created: at };
  for (const [k, v] of Object.entries(fields)) if (v !== undefined && v !== null) cur[k] = v;
  if (state && OUTCOME_STATES.includes(state) && !(cur.history.length && cur.history[cur.history.length - 1].state === state)) cur.history.push({ state, at });
  cur.state = cur.history.length ? cur.history[cur.history.length - 1].state : "proposed";
  cur.updated = at;
  await keep(env, `outcome:${key}`, cur);
  return cur;
}
// ---- the outcome both portals sign (spec 14.12 item 5) ----
// At the second yes the two portals sign one record: their two keys, the NEED, the HAS, the date.
// Each keeps its copy. It carries keys and not names, it verifies with the two public keys and
// nothing else, and neither portal can make one without the other.
const OUTCOME_TEXT_MAX = 400;
const OUTCOME_AFTER = ["met", "did_not_meet", "worked_out", "went_nowhere"];
function outcomeSides(intro) {
  const t = (v) => String(v || "").slice(0, OUTCOME_TEXT_MAX);
  const tags = (v) => (Array.isArray(v) ? v : []).map(normalizeTag).filter(Boolean).slice(0, MAX_TAGS);
  const item = intro.item;
  if (item && item.side === "HAS") return { need: { text: t(intro.needText || intro.words), tags: tags(intro.needTags) }, has: { text: t(item.text), tags: tags(item.tags) } };
  if (item) return { need: { text: t(item.text), tags: tags(item.tags) }, has: { text: t(intro.words), tags: tags(intro.matchedTags) } };
  // A NEED held back is signed without its words: the record moves with a key, and those words were
  // only ever for the one person.
  const open = !intro.needTier || intro.needTier === "public";
  return { need: { text: open ? t(intro.needText) : "", tags: open ? tags(intro.needTags) : [] }, has: { text: "", tags: tags(intro.matchedTags) } };
}
// The record signs a hash of each side and the words travel beside it. The two people hold the words.
// Anyone either of them shows the record to later can check it and learns nothing about the other.
const hashOf = async (v) => b64u(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(canonical(v))));
const outcomeBody = async (intro, keys, at) => { const w = outcomeSides(intro); return { v: 1, type: "outcome", alg: ALG, id: wireOf(intro), need: await hashOf(w.need), has: await hashOf(w.has), keys: [...keys].sort(), at, ...(intro.connect ? { kind: "connect" } : {}) }; };
const signOutcome = async (env, body) => (await signPayload(env, body)).sig;
// True only with two different keys and a good signature from each. This is the whole test, and
// anyone can run it.
async function outcomeHolds(rec) {
  if (!rec || !rec.body || !rec.signatures || rec.body.type !== "outcome" || rec.body.v !== 1) return false;
  const keys = rec.body.keys;
  if (!Array.isArray(keys) || keys.length !== 2 || keys[0] === keys[1]) return false;
  for (const k of keys) if (!rec.signatures[k] || !(await verifyPayload({ ...rec.body, sig: rec.signatures[k] }, k))) return false;
  return true;
}
async function startOutcome(env, intro, theirKey) {
  const mine = (await getSigning(env)).pub;
  if (!theirKey || theirKey === mine) return null;
  const body = await outcomeBody(intro, [mine, theirKey], new Date().toISOString());
  return { body, words: outcomeSides(intro), signatures: { [mine]: await signOutcome(env, body) } };
}
// The other portal's half. This portal signs only what it would have written itself: the same
// introduction, the same two keys, the same NEED and HAS, and a date that is now.
async function countersign(env, intro, offered, theirKey) {
  const mine = (await getSigning(env)).pub;
  if (!offered || !offered.body || !offered.signatures || !theirKey || theirKey === mine) return null;
  const at = offered.body.at;
  const yes = Date.parse(intro.connectedAt || "");
  if (!Number.isFinite(Date.parse(at)) || !Number.isFinite(yes) || Math.abs(Date.parse(at) - yes) > 8 * 24 * 60 * 60 * 1000) return null;
  const body = await outcomeBody(intro, [mine, theirKey], at);
  if (canonical(body) !== canonical(offered.body)) return null;
  if (!(await verifyPayload({ ...body, sig: String(offered.signatures[theirKey] || "") }, theirKey))) return null;
  return { body, words: outcomeSides(intro), signatures: { [theirKey]: offered.signatures[theirKey], [mine]: await signOutcome(env, body) } };
}
async function keepOutcomeRecord(env, intro, record) {
  const cur = await outcomeFor(env, intro.id);
  if (cur && cur.record && Object.keys(cur.record.signatures || {}).length === 2) return cur.record;
  await recordOutcome(env, intro.id, null, { record, introId: intro.id });
  const half = Object.keys(record.signatures).length < 2;
  if (half) await env.MAILBOX.put(`osign:${intro.id}`, new Date().toISOString(), { expirationTtl: 7 * 24 * 3600 });
  else if (await env.MAILBOX.get(`osign:${intro.id}`)) await env.MAILBOX.delete(`osign:${intro.id}`);
  return record;
}
async function addTheirSignature(env, intro, theirKey, sig) {
  const cur = await outcomeFor(env, intro.id);
  const rec = cur && cur.record;
  if (!rec || !sig) return false;
  const next = { body: rec.body, words: rec.words, signatures: { ...rec.signatures, [theirKey]: String(sig) }, ...(rec.after ? { after: rec.after } : {}) };
  if (!(await outcomeHolds(next))) return false;
  await keepOutcomeRecord(env, intro, next);
  return true;
}
const otherKeyOf = async (env, rec) => { const mine = (await getSigning(env)).pub; return rec.body.keys.find((k) => k !== mine) || null; };
// A portal that asks again because it never got the answer, or that has something to add.
async function onOutcome(env, action, record) {
  const id = record.sender;
  const intro = id && typeof action.introId === "string" ? await introWith(env, id.handle, action.introId) : null;
  const them = intro && String((intro.direction === "sent" ? intro.handle : intro.from && intro.from.handle) || "").toLowerCase();
  if (!intro || intro.state !== "connected" || them !== id.handle) { record.refuse = { code: -32602, msg: "This portal has no introduction like that with you." }; return; }
  const cur = await outcomeFor(env, intro.id);
  let rec = cur && cur.record && Object.keys(cur.record.signatures).length === 2 ? cur.record : null;
  if (!rec && action.outcome) { rec = await countersign(env, intro, action.outcome, id.publicKey); if (rec) await keepOutcomeRecord(env, intro, rec); }
  if (!rec) { record.refuse = { code: -32602, msg: "That is not the record this portal would sign." }; return; }
  if (action.after) {
    const a = action.after;
    const ok = OUTCOME_AFTER.includes(a.what) && Number.isFinite(Date.parse(a.at)) && rec.body.keys.includes(id.publicKey)
      && (await verifyPayload({ outcome: wireOf(intro), what: a.what, at: a.at, alg: a.alg, sig: String(a.sig || "") }, id.publicKey));
    if (!ok) { record.refuse = { code: -32602, msg: "That is not signed by one of the two keys on the record." }; return; }
    await keepAfter(env, intro, rec, { what: a.what, at: a.at, key: id.publicKey, alg: a.alg, sig: a.sig });
  }
  record.ackMeta = { outcomeSig: rec.signatures[(await getSigning(env)).pub] };
}
// What happened next, in each side's own name. One entry per side; a later one replaces it.
async function keepAfter(env, intro, rec, entry) {
  const after = [...(rec.after || []).filter((x) => x.key !== entry.key), entry].slice(-2);
  await recordOutcome(env, intro.id, null, { record: { ...rec, after } });
}
async function sayWhatHappened(env, origin, intro, what) {
  const cur = intro && (await outcomeFor(env, intro.id));
  if (!cur || !cur.record || !(await outcomeHolds(cur.record))) return false;
  const at = new Date().toISOString();
  const mine = (await getSigning(env)).pub;
  const { sig, alg } = await signPayload(env, { outcome: wireOf(intro), what, at });
  await keepAfter(env, intro, cur.record, { what, at, key: mine, alg, sig });
  const to = intro.direction === "sent" ? intro.handle : intro.from && intro.from.handle;
  const action = await signedCast(env, origin, { type: "outcome.sign", introId: wireOf(intro), after: { what, at, alg, sig } });
  const r = await deliver(env, origin, to, "What happened after an introduction, for the record you both signed.", action, null);
  if (!r.ok) await queueOutboxAction(env, { to, text: "What happened after an introduction, for the record you both signed.", action, introId: intro.id, kind: "outcome.sign" });
  return true;
}
// ---- showing them to the next match, and what they are worth ----
// Up to three, newest first, without the words. Each one carries the key of the other person in it,
// because nothing else lets a reader check that two people signed. A key can be looked up, so this
// says who somebody was introduced to. It therefore goes out only with a person's own yes, after
// they have been told, and never on the timer. The other side checks every signature itself and
// counts what holds, so "before" is never something a portal merely says about itself.
const HISTORY_SHOWN = 3;
async function myHistory(env) {
  if ((await settingsOf(env)).show_introductions === "off") return [];
  const out = [];
  for (const o of await kvList(env, "outcome:")) if (o.record && o.record.body.alg === ALG && o.record.body.kind !== "connect" && Object.keys(o.record.signatures || {}).length === 2) out.push(o.record);
  return out.sort((a, b) => String(b.body.at).localeCompare(String(a.body.at))).slice(0, HISTORY_SHOWN).map(({ body, signatures, after }) => ({ body, signatures, ...(after ? { after } : {}) }));
}
async function readHistory(env, list, theirKey) {
  const mine = (await getSigning(env)).pub;
  const others = new Map();                        // one person introduced to many, not one friend many times
  for (const r of (Array.isArray(list) ? list : []).slice(0, HISTORY_SHOWN)) {
    if (!(await outcomeHolds(r)) || r.body.kind === "connect" || !r.body.keys.includes(theirKey)) continue;       // people who connect knew each other already
    const other = r.body.keys.find((k) => k !== theirKey);
    if (other === mine) continue;
    let met = 0;
    for (const a of (Array.isArray(r.after) ? r.after : []).slice(0, 2)) if (a && a.what === "met" && r.body.keys.includes(a.key) && (await verifyPayload({ outcome: r.body.id, what: a.what, at: a.at, alg: a.alg, sig: String(a.sig || "") }, a.key))) met |= a.key === theirKey ? 1 : 2;
    others.set(other, Math.max(others.get(other) || 0, met === 3 ? 2 : 1));
  }
  const introduced = others.size, met = [...others.values()].filter((v) => v === 2).length;
  return { introduced, met };
}
// Said before every yes that would show them.
const alsoShows = async (env) => { const n = (await myHistory(env)).length; return n ? `Your yes also shows them your last ${n === 1 ? "introduction" : `${n} introductions`} through Mazel: the other person's key, which can be looked up, and none of the words.` : ""; };
const historyWords = (h) => h && h.introduced ? `Introduced through Mazel before: ${h.introduced === HISTORY_SHOWN ? "3 or more people" : h.introduced === 1 ? "1 person" : `${h.introduced} people`}${h.met ? `, and ${h.met} where both say they met` : ""}. Checked against both signatures on each.` : "";
// The answer that carried the other signature can be lost. Asked for again on the timer, for a week.
async function finishOutcomes(env, origin) {
  let done = 0;
  // Every run for the first hour, then once a day each, at an hour of its own: a portal that has
  // gone quiet would otherwise cost a call every half hour for a week.
  const run = Math.floor(Date.now() / (30 * 60 * 1000));
  const due = (k) => run % 48 === parseInt(k.key.slice(6, 10), 16) % 48 || Date.now() - Date.parse(k.at) < 3600e3;
  const asks = (await entriesOf(env.MAILBOX, "osign:")).map(([key, at]) => ({ key, name: key, at })).filter(due);
  for (const k of turn(asks, 5).slice(0, 5)) {
    if (!hasRoom(env, COST_DELIVER)) break;
    const intro = await getObj(env, `intro:${k.name.slice(6)}`);
    const cur = intro && (await outcomeFor(env, intro.id));
    if (!cur || !cur.record) { await env.MAILBOX.delete(k.name); continue; }
    const to = intro.direction === "sent" ? intro.handle : intro.from && intro.from.handle;
    const action = await signedCast(env, origin, { type: "outcome.sign", introId: wireOf(intro), outcome: { body: cur.record.body, signatures: cur.record.signatures } });
    const r = await deliver(env, origin, to, "One signature is missing on the record of an introduction.", action, null);
    if (r.ok && r.meta && (await addTheirSignature(env, intro, await otherKeyOf(env, cur.record), r.meta.outcomeSig))) done++;
  }
  return done;
}
const introOrigin = (intro) => intro.origin === "tribe" ? "tribe" : "cast";
async function outcomeFromIntro(env, intro, state) {
  if (state === "connected" && intro.connect) {
    for (const t of await kvList(env, "intro:")) if (t.connect && t.id !== intro.id && t.state === "proposed" && otherParty(t) === otherParty(intro)) { await env.MAILBOX.delete(`intro:${t.id}`); await env.MAILBOX.delete(`outcome:${t.id}`); }
    await markConnected(env, intro);
  }
  // Two yeses that crossed are one introduction. Once it is made, the other letter has nothing left
  // to ask, on either side.
  if (state === "connected" && intro.item && intro.with) {
    const who = (i) => (i.direction === "sent" ? i.handle : (i.from || {}).handle), pair = (i) => [(i.item || {}).id, (i.with || {}).id].sort().join();
    for (const t of await kvList(env, "intro:")) if (t.id !== intro.id && t.state === "proposed" && who(t) === who(intro) && pair(t) === pair(intro)) { await env.MAILBOX.delete(`intro:${t.id}`); await env.MAILBOX.delete(`outcome:${t.id}`); }
  }
  return recordOutcome(env, intro.id, state, {
    introId: intro.id, origin: introOrigin(intro), carrier: intro.carrier || (intro.via || null), tier: intro.tier || null,
    router: intro.router ? (intro.router.handle || null) : null, needTags: intro.needTags || [], haveTags: intro.matchedTags || [],
    contextId: intro.contextId || null,
  });
}
