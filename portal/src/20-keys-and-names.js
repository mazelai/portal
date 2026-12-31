// The portal's key, its username, its recovery code, and finding the portal behind a username.
async function getSigning(env) {
  const raw = await env.MAILBOX.get("config:signing");
  if (raw) return JSON.parse(raw);
  const pair = await crypto.subtle.generateKey({ name: "Ed25519" }, true, ["sign", "verify"]);
  const priv = await crypto.subtle.exportKey("jwk", pair.privateKey);
  const pubRaw = await crypto.subtle.exportKey("raw", pair.publicKey);
  const rec = { priv, pub: b64u(pubRaw), kid: await keyId(b64u(pubRaw)), createdAt: new Date().toISOString(), rotations: [] };
  await env.MAILBOX.put("config:signing", JSON.stringify(rec));
  return rec;
}

let signer = { d: null, key: null };
async function signingKey(s) {
  if (!signer.key || signer.d !== s.priv.d) signer = { d: s.priv.d, key: await crypto.subtle.importKey("jwk", s.priv, { name: "Ed25519" }, false, ["sign"]) };
  return signer.key;
}
async function signPayload(env, body) {
  const s = await getSigning(env), payload = { ...body, alg: ALG };
  const sig = await crypto.subtle.sign({ name: "Ed25519" }, await signingKey(s), new TextEncoder().encode(canonical(payload)));
  return { ...payload, sig: b64u(sig), kid: s.kid };
}

// Names besides this portal's own that it answers for. A project handle like feedback@mazel is one
// of these: the directory's owner points it at whichever portal should receive that mail, and the
// portal proves it by serving and signing the record for that name. ALIAS_HANDLES is a deploy
// variable, so no address is ever a literal in here.
const aliasHandles = (env) => String(env.ALIAS_HANDLES || "")
  .split(",").map((h) => h.trim().toLowerCase()).filter((h) => /^[a-z0-9][a-z0-9._-]*@[a-z0-9.-]+$/.test(h)).slice(0, 8);
const answersFor = async (env, handle) => {
  const want = String(handle || "").trim().toLowerCase();
  if (!want) return false;
  const me = String((await getCard(env)).handle || "").toLowerCase();
  return want === me || aliasHandles(env).includes(want);
};

// The signed handle record: what /.well-known/mazel/<name>.json serves, and what gets published
// to the directory for name@mazel. Holds public key, portal url, timestamp.
// The recovery code. A portal's key is its identity, and a reinstall loses the key - so until now
// the directory refused the new key for ever (no rotation chain can start from a key that is gone)
// and the handle was held by a dead key for the record's whole ninety days. The code is the one
// thing the person keeps that is not on the machine: shown once at setup, stored nowhere in the
// clear, and worth exactly one thing - telling the directory that a new key for this name is the
// same person.
const RECOVERY_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";     // no I, O, 0 or 1: it gets read aloud
function newRecoveryCode() {
  const raw = crypto.getRandomValues(new Uint8Array(20));
  const chars = [...raw].map((b) => RECOVERY_ALPHABET[b % RECOVERY_ALPHABET.length]);
  return [0, 5, 10, 15].map((i) => chars.slice(i, i + 5).join("")).join("-");
}
// Hashed with the handle, so the same code under another name is a different hash and a stolen
// directory copy is not a dictionary.
//
// The name is folded exactly as the directory folds it: l.ea@mazel, le-a@mazel and lea@mazel.ai
// are one name there, so a right code must not be refused over how the handle was typed (finding 7).
const recoveryName = (handle) => {
  const h = String(handle || "").trim().toLowerCase();
  const name = mazelName(h);
  return name ? name.normalize("NFKC").replace(/[._-]/g, "") : h;
};
async function recoveryHashOf(code, handle) {
  const clean = String(code || "").toUpperCase().replace(/[^A-Z0-9]/g, "");
  if (clean.length < 16) return null;
  const bytes = new TextEncoder().encode(`mazel-recovery:${recoveryName(handle)}:${clean}`);
  return b64u(await crypto.subtle.digest("SHA-256", bytes));
}
// Made once per portal, and the code is returned exactly once: the caller shows it and it is gone.
// What stays here is the hash, which proves a code is right and cannot produce one.
async function mintRecovery(env, handle) {
  const code = newRecoveryCode();
  const hash = await recoveryHashOf(code, handle);
  await env.MAILBOX.put("config:recovery", JSON.stringify({ hash, at: new Date().toISOString(), handle: String(handle || "").toLowerCase() }));
  return code;
}
const recoveryOf = async (env) => { try { return JSON.parse(await env.MAILBOX.get("config:recovery")) || null; } catch { return null; } };

async function handleRecord(env, origin, card, asHandle = null, { withoutCode = false } = {}) {
  const s = await getSigning(env);
  // No email bucket. It was published as k-anonymous; measured against a twelve-address shortlist
  // for one named person, exactly one survived - the right one. That is a membership test on a
  // guessed address, not anonymity, and no salt fixes it because the salt would have to be public
  // to be usable. Resolution waits for real private set intersection (§6.5).
  // The hash of the recovery code travels with the record, signed, so the directory knows what to
  // check a future code against. A hash is not a secret and proves nothing about the code.
  const rec = withoutCode ? null : await recoveryOf(env), home = await getObj(env, HOME);
  const payload = {
    v: 1, handle: asHandle || card.handle, publicKey: s.pub, cardUrl: `${origin}/.well-known/agent-card.json`, rpc: `${origin}/a2a`,
    timestamp: new Date().toISOString(), rotations: s.rotations,
    ...(rec && rec.hash && !rec.kept ? { recoveryHash: rec.hash } : {}),
    // Which opening this is, for a portal that was ever opened from a backup. The highest one has the name.
    ...(home && home.opened ? { opened: home.opened } : {}),
  };
  return signPayload(env, payload);
}

// A ghost becomes a card when a person says so: the owner pastes a handle or a card url, or the
// ghost takes the invitation and sends theirs. There is no automatic matching, because the only
// way to do it without a published identifier is private set intersection, which does not exist
// here yet.
async function linkGhost(env, ghostId, handleOrUrl) {
  const raw = await env.MAILBOX.get(`ghost:${ghostId}`);
  if (!raw) throw new Error(`nobody saved here with id ${ghostId}`);
  const g = JSON.parse(raw);
  const held = await knownCards(env);
  const card = held.find((c) => c.handle === String(handleOrUrl).toLowerCase() || c.url === handleOrUrl);
  if (!card) throw new Error(`this portal holds no card for ${handleOrUrl}. Add it first with cards (action add, by url or username), then link.`);
  g.resolvedTo = card.handle;
  g.resolvedAt = new Date().toISOString();
  await putPerson(env, `ghost:${g.id}`, g);
  dropGhostCache(env);
  // Everything they were part of moves with them. A person who installs late is the same person,
  // in the same tribes, from the same day.
  let carried = 0;
  for (const e of await loadEdges(env)) {
    if (e.from !== g.id) continue;
    await saveEdge(env, { ...e, from: card.handle, since: e.since });
    await env.MAILBOX.delete(`edge:${e.id}`);
    carried++;
  }
  return { ghost: g, card, carried };
}

// Rotation: a record signed by the OLD key naming the new key, countersigned by the new key.
// Threads and intros are keyed by handle and id, so nothing about them changes.
async function rotateKey(env, origin) {
  const old = await getSigning(env);
  const pair = await crypto.subtle.generateKey({ name: "Ed25519" }, true, ["sign", "verify"]);
  const priv = await crypto.subtle.exportKey("jwk", pair.privateKey);
  const pub = b64u(await crypto.subtle.exportKey("raw", pair.publicKey));
  const kid = await keyId(pub);
  const card = await getCard(env);
  const base = { v: 1, type: "rotation", alg: ALG, handle: card.handle, oldKey: old.pub, oldKid: old.kid, newKey: pub, newKid: kid, timestamp: new Date().toISOString() };
  const byOld = await signPayload(env, base); // signed with the old key (still current at this moment)
  const newKeyObj = await crypto.subtle.importKey("jwk", priv, { name: "Ed25519" }, false, ["sign"]);
  const counter = b64u(await crypto.subtle.sign({ name: "Ed25519" }, newKeyObj, new TextEncoder().encode(canonical(base))));
  const rotation = { ...byOld, newSig: counter };
  const next = { priv, pub, kid, createdAt: new Date().toISOString(), rotations: [...(old.rotations || []), rotation] };
  await env.MAILBOX.put("config:signing", JSON.stringify(next));
  return rotation;
}

// Walk a rotation chain from a key someone remembers to the key a record now shows.
// Each link must be signed by the previous key and countersigned by the next.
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

// Resolve a handle to its signed record. name@mazel is kept by the Mazel directory,
// from records portals publish. Any other domain serves its own.
function directoryUrlFor(handle, env) {
  const m = String(handle || "").trim().toLowerCase().match(/^([a-z0-9][a-z0-9._-]*)@([a-z0-9.-]+)$/);
  if (!m) throw new Error(`that is not a whole username: it looks like lea${AT_MAZEL}`);
  const [, name, domain] = m;
  const base = mazelName(handle) ? directoryUrl(env) : `https://${domain}`;
  if (!base) throw new Error(`this portal has no directory (DIRECTORY_URL=none), so it cannot look up ${handle}. Give the address of their card instead`);
  return { name, domain, url: `${base}/.well-known/mazel/${name}.json` };
}

// allowKeyChange is for one caller only: the reinstall path, which is overriding precisely the
// continuity test below and nothing else. The record's own signature and its handle are still
// checked here, and the caller then requires that the key is the one that signed the message it is
// holding. Three things have to agree before a held card moves.
async function resolveHandle(env, handle, { allowKeyChange = false } = {}) {
  const { url } = directoryUrlFor(handle, env);
  const res = await callOut(env, url, { headers: { accept: "application/json" }, maxBytes: MAX_CARD_BYTES });
  if (!res.ok) throw new Error(`no record for ${handle} at ${url} (HTTP ${res.status})`);
  const rec = await res.json();
  if (!rec || !rec.publicKey || !rec.cardUrl) throw new Error(`record at ${url} is not a Mazel username record`);
  if (!(await verifyPayload(rec, rec.publicKey))) throw new Error(`record at ${url} is not signed by the key it names`);
  // Continuity. A valid signature only says the record signed itself. If this portal already knew a
  // key for this handle, a different key is a different person until a rotation chain proves it is
  // the same one: old key signs the move, new key countersigns.
  // Continuity is measured against a card the person holds, never one that drifted in from the
  // world: a stranger who planted a card under this handle must not be the reason the real one fails.
  const held = allowKeyChange ? null : (await knownCards(env)).find((c) => c.handle === String(handle).toLowerCase() && c.tier !== "world");
  if (held && held.publicKey && held.publicKey !== rec.publicKey) {
    if (!(await chainLinks(held.publicKey, rec.publicKey, rec.rotations || []))) {
      throw new Error(`${handle} now answers with a different key, and no signed rotation chain leads from the one you already hold to it. Treat this as a different party until they show a rotation.`);
    }
  }
  // Compared as the directory compares them: @mazel and @mazel.ai are one domain, and dots and dashes
  // are not part of a name there.
  if (recoveryName(rec.handle) !== recoveryName(handle)) {
    throw new Error(`record at ${url} is for ${usernameOf(rec)}, not ${handle}`);
  }
  return rec;
}

async function dropQueuedAction(env, to, introId) {
  for (const o of await kvList(env, "outbox:")) if (o.kind === "action" && o.to === to && (o.introId || null) === (introId || null)) await env.MAILBOX.delete(o.key);
}
// Not tried, only not yet: there was no room for it in the request that wanted it. First out on the
// next timer run, and silent if the other portal does not want it, because no person wrote it.
async function leaveForTimer(env, to, text, action) {
  const id = await stableId("outbox", "later", to, action.type, action.contextId || action.tribeId || action.needId || "");
  const at = new Date().toISOString();
  await keep(env, `outbox:${id}`, { id, kind: "action", to, text, action, introId: null, what: action.type, attempts: 0, firstAt: at, nextAt: at, quiet: true });
}
async function queueOutboxAction(env, { to, text, action, introId, kind }) {
  const id = await stableId("outbox", "action", to, introId || "", action.type, text);
  const now = Date.now();
  await keep(env, `outbox:${id}`, { id, kind: "action", to, text, action, introId: introId || null, what: kind || action.type, attempts: 1, firstAt: new Date(now).toISOString(), nextAt: new Date(now + OUTBOX_BACKOFF_MS[0]).toISOString() });
  return id;
}

