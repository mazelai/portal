// The shape of every message between portals, reading a card, and reading and writing what is stored.
const KV_TTL = 60 * 60 * 24 * 90;

// Only fields this portal knows about survive into the stored record. Spreading the sender's
// object let them put anything they liked next to the real fields, and it came back out of
// check_mailbox verbatim, into the agent's context, looking like part of the protocol.
// Everything signedCast puts inside the signature has to survive, or the signature stops verifying.
const SIGNED_ENVELOPE = ["handle", "publicKey", "cardUrl", "rpc", "sig", "kid", "alg"];
const ACTION_FIELDS = {
  "note": [...SIGNED_ENVELOPE, "castAt"],
  "find.blind": [...SIGNED_ENVELOPE, "needId", "fp", "castAt"],
  // No path and no hops: an offer is one hop by construction, and there is nothing in it to forward.
  "need.offer": [...SIGNED_ENVELOPE, "castAt", "needId", "tier", "needText", "needTags", "fp", "to"],
  // A message through an open door. `words` is the sender's own person, typed by them and signed as
  // it was typed; `agentNote` is their agent's, and is labelled as such on the other side. The need
  // tag is in the signature, so a message cannot be re-aimed at a need the owner never opened.
  "door.message": [...SIGNED_ENVELOPE, "castAt", "needTag", "words", "agentNote", "to"],
  "find.hit": [...SIGNED_ENVELOPE, "needId", "blind", "overlap", "castAt"],
  "intro.propose": [...SIGNED_ENVELOPE, "castAt", "introId", "proposer", "why", "needText", "needTags", "matchedTags", "path", "origin", "tribeId", "tribeName", "ask", "contextId", "item", "with", "words", "history", "to", "connect"],
  "intro.respond": [...SIGNED_ENVELOPE, "castAt", "introId", "decision", "note", "path", "contextId", "outcome"],
  // One agent to another, on the timer: this item of mine fits that item of yours. Nobody's yes.
  "item.answer": [...SIGNED_ENVELOPE, "castAt", "to", "item", "with"],
  // The record both sides sign: asked for again when an answer was lost, or added to afterwards.
  "outcome.sign": [...SIGNED_ENVELOPE, "castAt", "introId", "outcome", "after"],
  "tribe.roster": [...SIGNED_ENVELOPE, "castAt", "tribeId", "tribeName", "members"],
  "thread.message": ["v"],
  "thread.close": [...SIGNED_ENVELOPE, "castAt", "contextId"],
  "thread.open": [...SIGNED_ENVELOPE, "castAt", "contextId", "participants", "origin", "note"],
};

ACTION_TYPES.push("flip.ask", "flip.news", "flip.send");
ACTION_FIELDS["intro.propose"].push("flip");
Object.assign(ACTION_FIELDS, {
  "flip.ask": [...SIGNED_ENVELOPE, "castAt", "to", "item", "name", "share", "parent"],
  "flip.news": [...SIGNED_ENVELOPE, "castAt", "to", "flip", "state", "name", "words", "link", "page"],
  "flip.send": [...SIGNED_ENVELOPE, "castAt", "to", "link", "name"],
});
// The signature is checked over what was sent, and only then is anything this version does not know
// dropped. Dropped first, every new field would break every portal that had not heard of it.
const AS_SENT = new WeakMap();
const asSent = (action) => AS_SENT.get(action) || action;
function parseAction(a) {
  if (!a || typeof a !== "object" || typeof a.type !== "string") return { type: "note", v: 1 };
  if (!ACTION_TYPES.includes(a.type)) return { type: "note", v: 1 };
  const out = { type: a.type, v: Number.isInteger(a.v) ? a.v : 1 };
  for (const f of ACTION_FIELDS[a.type]) if (a[f] !== undefined) out[f] = a[f];
  AS_SENT.set(out, a);
  return out;
}


// Every key under a prefix, following the cursor. The older storage answers a list with at most 1,000 keys and a
// cursor for the rest, so a single call is the first page and nothing more. The object's own list
// returns everything and sets list_complete, so this works the same against either store. Seeding
// aims at hundreds of contacts in one pass, which is what made the first page stop being enough.
// What a copied key's life should be. The older storage will not tell us how much of the original TTL is left, so
// the copy starts a fresh one from the prefix's own rule: a mailbox that cleared itself after thirty
// days keeps doing that, rather than filling MAX_MAILBOX for good because every row arrived
// immortal. A prefix with no rule here is a key that never expired anyway.
// Built on first use, not at load: GHOST_TTL and KV_TTL are declared further down the file.
let COPY_TTL = null;
// What has no end date, whatever is done with it: a conversation, a person this owner is connected with, and a
// contact marked "never ask". Only the owner ends one of these. Every place that writes one asks here.
function staysForGood(key, value) {
  if (/^convm?:/.test(key)) return true;
  if (!/^(known|ghost):/.test(key)) return false;
  let r = value; if (typeof r === "string") { try { r = JSON.parse(r); } catch { return false; } }
  return !!(r && (key.startsWith("known:") ? r.mutualAt : r.neverAsk));
}
function ttlFor(key, value) {
  if (staysForGood(key, value)) return undefined;
  COPY_TTL = COPY_TTL || [
    ["msg:", 30 * 24 * 3600], ["seen-offer:", 7 * 24 * 3600], ["seen:", 30 * 24 * 3600],
    ["cap:", 36 * 3600], ["bell:", 36 * 3600], ["tlink:", 14 * 24 * 3600], ["flip:", 60 * 24 * 3600], ["flipout:", 60 * 24 * 3600], ["flipin:", 30 * 24 * 3600], ["flipask:", 30 * 24 * 3600], ["shared:", 30 * 24 * 3600], ["gwait:", 14 * 24 * 3600], ["fitsent:", FIT_TTL], ["fit:", FIT_TTL], ["osign:", 7 * 24 * 3600],
    ["ghost:", GHOST_TTL], ["ghostask:", GHOST_TTL],
    ["thread:", KV_TTL], ["known:", KV_TTL], ["needsig:", KV_TTL],
  ];
  for (const [p, ttl] of COPY_TTL) if (String(key).startsWith(p)) return { expirationTtl: ttl };
  return undefined;
}

async function listAll(store, prefix = "") {
  const out = [];
  let cursor;
  for (let page = 0; page < 1000; page++) {
    const r = await store.list(cursor ? { prefix, cursor } : { prefix });
    out.push(...(r.keys || []));
    if (r.list_complete || !r.cursor) break;
    cursor = r.cursor;
  }
  return out;
}

async function kvList(env, prefix) {
  const out = [];
  for (const [key, v] of await entriesOf(env.MAILBOX, prefix)) if (v) out.push({ key, ...JSON.parse(v) });
  return out;
}
// A whole group of records for as few storage calls as the store allows: one from the object, one
// per hundred from the older storage, and one each only where a store knows neither.
async function entriesOf(store, prefix) {
  const whole = typeof store.entries === "function" ? await store.entries(prefix) : null;
  if (whole) return whole;
  const keys = (await listAll(store, prefix)).map((k) => k.name), out = [];
  for (let i = 0; i < keys.length; i += 100) {
    const some = keys.slice(i, i + 100);
    let many = null;
    if (some.length > 1 && !store.entries) { try { many = await store.get(some); } catch { many = null; } }
    for (const k of some) out.push([k, many instanceof Map ? many.get(k) ?? null : await store.get(k)]);
  }
  return out;
}
const putObj = (env, key, obj) => env.MAILBOX.put(key, JSON.stringify(obj), { expirationTtl: KV_TTL });
// Somebody the owner knows: a card held here (known:) or a contact with no portal (ghost:).
const putPerson = (env, key, obj) => env.MAILBOX.put(key, JSON.stringify(obj), ttlFor(key, obj));

// A short number per box item, in the order they arrived. 1 is the first thing that ever landed
// here; every new item takes the next number; a number is never reused and never shifts when
// something is cleared, so "number 7" means the same item tomorrow as it does now. A person says
// a number, not a key: the keys are forty characters of timestamp and uuid, which nobody reads out.
//
// It costs one write per item, for the counter. That is the whole price of a stable name and it is
// stated in the budget rather than hidden.
async function nextBoxNo(env) {
  const n = Number((await env.MAILBOX.get("config:box-seq")) || 0) + 1;
  await env.MAILBOX.put("config:box-seq", String(n));
  return n;
}
// Every box item is written through here, so none can be born without a number.
async function keepMsg(env, key, record, opts = null) {
  const withNo = { ...record, no: await nextBoxNo(env) };
  return opts ? env.MAILBOX.put(key, JSON.stringify(withNo), opts) : putObj(env, key, withNo);
}
// What a person said, resolved to the key the portal uses: a number, or the key itself. Anything
// that takes a key takes a number, because a number is the only one of the two a person can say.
async function boxKeyFor(env, ref) {
  const want = String(ref == null ? "" : ref).trim();
  if (!want) return null;
  if (want.startsWith("msg:")) return want;
  if (!/^[0-9]+$/.test(want)) return null;
  const n = Number(want);
  for (const k of await listAll(env.MAILBOX, "msg:")) {
    const raw = await env.MAILBOX.get(k.name);
    if (!raw) continue;
    try { if (Number(JSON.parse(raw).no) === n) return k.name; } catch { /* not ours */ }
  }
  return null;
}
const getObj = async (env, key) => { try { return JSON.parse(await env.MAILBOX.get(key)); } catch { return null; } };

// Read a peer's A2A v1.0 AgentCard. Mazel fields come from the HAAH extension; the talk
// address from supportedInterfaces. A card without the extension is a plain A2A agent:
// still storable, with no need/have to match on.
// Every field is cut to a size and every list to a length, because a card is a stranger's and is kept.
const CARD_TAGS = 100;
const CARD_TEXT = SHOWN_TEXT;
function parseAgentCard(card, url, servedAt = "") {
  if (!card || typeof card !== "object") throw new Error("card is not an object");
  if (!Array.isArray(card.supportedInterfaces) && !card.capabilities) {
    throw new Error("not an A2A v1.0 Agent Card (no supportedInterfaces/capabilities). If this is a Mazel portal, it needs updating");
  }
  const exts = (card.capabilities && Array.isArray(card.capabilities.extensions)) ? card.capabilities.extensions : [];
  const haah = exts.find((e) => e && e.uri === HAAH_URI);
  const params = (haah && haah.params) || {};
  const ifaces = Array.isArray(card.supportedInterfaces) ? card.supportedInterfaces : [];
  const iface = ifaces.find((i) => i && /jsonrpc/i.test(String(i.protocolBinding || ""))) || ifaces[0];
  const rpc = iface && typeof iface.url === "string" ? iface.url : null;
  const handle = String(params.handle || card.name || "").trim();
  if (!handle) throw new Error("card has no username");
  if (handle.length > 200 || String(rpc || "").length > 500) throw new Error("card is invalid: its username or its talk address is too long");
  const tagsOf = (v) => (Array.isArray(v) ? v.slice(0, CARD_TAGS).map((t) => normalizeTag(t)).filter(Boolean).map((t) => t.slice(0, 80)) : []);
  const need = tagsOf(params.need), have = tagsOf(params.have);
  const glosses = {};
  if (params.glosses && typeof params.glosses === "object") for (const t of [...need, ...have]) if (typeof params.glosses[t] === "string") glosses[t] = params.glosses[t].slice(0, CARD_TEXT);
  // An item is the card's own only at the card's own address. A link to somebody else's portal would
  // send this person's yes to someone they were never shown (M3).
  const homes = [url, servedAt].map((u) => { try { return new URL(u).origin; } catch { return null; } }).filter(Boolean);
  const ownItem = (link) => { const u = publicHttps(link); return !!u && homes.includes(u.origin); };
  if (rpc && rpc === (params.cardUrl || url)) throw new Error("card is invalid: talk address equals card address");
  return {
    handle, username: typeof params.username === "string" && frontOf(params.username).toLowerCase() === frontOf(handle).toLowerCase() ? frontOf(params.username) : null,
    // The name a person would write on a card, when it is not just the handle again. An invitation
    // is read by someone who has never heard of Mazel and must not contain a handle.
    displayName: typeof card.name === "string" && card.name.trim() && !card.name.includes("@") ? card.name.trim().slice(0, 80) : null,
    description: String(card.description || "").slice(0, 600),
    rpc,
    need, have, glosses,
    items: (Array.isArray(params.items) ? params.items : []).filter((i) => i && (i.side === "NEED" || i.side === "HAS") && /\/i\/[a-z2-7]{12}$/.test(String(i.link || "")) && ownItem(i.link))
      .slice(0, MAX_ITEMS_READ).map((i) => ({ id: String(i.link).slice(-12), side: i.side, tag: String(normalizeTag(i.tag) || "").slice(0, 80), text: String(i.text || "").slice(0, CARD_TEXT), link: String(i.link), ...(i.for === "you" || i.for === "connected" ? { for: i.for } : {}) })),
    publicKey: typeof params.publicKey === "string" && params.publicKey.length <= 100 ? params.publicKey : null,
    haah: !!haah,
  };
}

// resolve_handle: name@domain -> signed record -> the card behind it, stored as a known card.
async function resolveHandleTool(env, args) {
  const handle = String(args.handle || "").trim();
  const rec = await resolveHandle(env, handle);
  // The card stored is the one the record names, carrying the key the record names; a host that
  // serves another key under that address pins nothing (29f L1).
  const id = await cardIdentity(env, null, handle);
  if (!id) return `Not stored. ${handle}'s record is signed by key ${await keyId(rec.publicKey)}, but the card at ${rec.cardUrl} does not carry that key, so there is nothing here to pin to the username. Ask them to check their portal.`;
  const added = await addKnownCard(env, { identity: id, card: id.card, tier: args.tier });
  return `Resolved ${handle}: record signed by key ${await keyId(rec.publicKey)} (${rec.rotations && rec.rotations.length ? rec.rotations.length + " rotation(s) on file" : "no rotations"}), card at ${rec.cardUrl}. ${added}`;
}

async function myIdentity(env, origin) {
  const s = await getSigning(env);
  const card = await getCard(env);
  let dir = null;
  try { dir = directoryUrlFor(card.handle, env).url; } catch { dir = null; }
  return JSON.stringify({
    handle: card.handle, keyId: s.kid, publicKey: s.pub, createdAt: s.createdAt, rotations: (s.rotations || []).length,
    recordServedAt: `${origin}/.well-known/mazel/${card.handle.split("@")[0]}.json`,
    directoryUrl: dir,
    note: "The key is the identity; the username is a label. Keep the key safe. If it may have leaked, call more_tools with name \"rotate_key\".",
  }, null, 2);
}

// rotate_key: new key, rotation record signed by the old key and countersigned by the new,
// published to the directory, which follows it. Threads and intros are untouched.
async function rotateKeyTool(env, origin, args) {
  if (args.confirmed !== true) return "Not rotated. Rotating changes the key every peer will verify against; the old key stops signing. Confirm with the person, then call again with confirmed: true.";
  const rotation = await rotateKey(env, origin);
  const card = await getCard(env);
  let published = directoryUrl(env) ? "not published (the directory could not be reached)" : "not published (this portal has no directory)";
  try {
    if (!directoryUrl(env)) throw new Error("this portal has no directory");
    const rec = await handleRecord(env, origin, card);
    const res = await directoryPost(env, "/publish", rec);
    if (!res.status) throw new Error(res.body.error);
    published = res.ok ? "published to the directory" : `the directory answered HTTP ${res.status}`;
  } catch (e) { published = `not published (${e.message})`; }
  return `🌀 Key rotated: ${rotation.oldKid} → ${rotation.newKid}. Rotation record signed by the old key and countersigned by the new; ${published}. Threads, introductions and the people they know on Mazel are unchanged. Peers that remember the old key re-resolve and follow the chain.`;
}

// Taking a handle back after losing the key. The directory cannot accept a new key for a name on a
// signature alone - that is how a stranger would take somebody's name - and a rotation needs the
// old key, which a reinstall does not have. The recovery code shown at setup is the third way, and
// the only one the person can use on their own.
// Hands over a link to the page above. Writes nothing: the code does not exist until the person
// presses the button in their own browser, which is also what keeps it out of the transcript.
