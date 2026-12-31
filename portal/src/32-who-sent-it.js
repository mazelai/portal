// Who a message is really from: its signature is checked, and that the username it names has that key.
// ---------------------------------------------------------------------------
// The inbound gate (decided 2026-09-28). One rule for everything that arrives claiming to be from
// somebody, and nothing below checks identity any other way:
//   1. the action is signed, and fresh;
//   2. the handle it names resolves to a key - a card this person holds by hand (above world), or
//      the card at the address the action gives, whose handle is that handle and whose key the
//      directory's signed record for that handle names;
//   3. the key on the action is that key, and the signature verifies against it.
// A card is a person only through (2): a card on any host saying "I am sarah" is not sarah. The
// directory's search answers carry no signature of their own, so a result is a person only through (2)
// as well. Reply-by-link is the one door with no handle behind it: it is gated by the link's MAC,
// its expiry and its cap, and what comes through it is stored as the named contact's words, never as
// a portal's. Every id a stranger could otherwise compute - a need, a branch, a thread - is random.
// Everything about a handle - its key, its door, what its card says - comes from the directory's
// signed record for it and from the card at the address that record names. A card at any other
// address is at most a pointer: the url a message carries is not read for content, because a
// public key is public and a copy of someone's card with an extra have passes a key check anywhere
// it is hosted (29e H2). Where the mail goes is the record's to say (28d).
// A card has to carry a good signature by the key it names, and one with none is refused (L2).
async function cardSignatureHolds(card) {
  const sigs = card && Array.isArray(card.signatures) ? card.signatures : [];
  if (!sigs.length) return false;
  const ext = ((card.capabilities && card.capabilities.extensions) || []).find((e) => e && e.uri === HAAH_URI), key = ext && ext.params && ext.params.publicKey;
  if (!key || canonicalKey(key) !== key) return false;
  const body = b64uLong(new TextEncoder().encode(cardToSign(card)));
  for (const x of sigs.slice(0, 4)) {
    try {
      if (JSON.parse(new TextDecoder().decode(unb64u(x.protected))).alg !== "EdDSA") continue;
      const k = await crypto.subtle.importKey("raw", unb64u(key), { name: "Ed25519" }, false, ["verify"]);
      if (await crypto.subtle.verify({ name: "Ed25519" }, k, unb64u(x.signature), new TextEncoder().encode(`${x.protected}.${body}`))) return true;
    } catch { /* not this one */ }
  }
  return false;
}
async function readCard(env, url) {
  if (!/^https:\/\//.test(String(url || ""))) return null;
  try {
    const res = await callOut(env, url, { headers: { accept: "application/json" }, maxBytes: MAX_CARD_BYTES });
    if (!res.ok) return null;
    const card = await res.json();
    return (await cardSignatureHolds(card)) ? parseAgentCard(card, url, res.url) : null;
  } catch { return null; }
}
async function cardIdentity(env, cardUrl, handle, { allowKeyChange = false } = {}) {
  const h = String(handle || "").toLowerCase();
  if (!h.includes("@")) return null;
  let rec;
  try { rec = await resolveHandle(env, h, { allowKeyChange }); } catch { return null; }
  const parsed = await readCard(env, rec.cardUrl);
  if (!parsed || !parsed.publicKey || parsed.publicKey !== rec.publicKey || String(parsed.handle || "").toLowerCase() !== h) return null;
  return { handle: h, publicKey: rec.publicKey, cardUrl: rec.cardUrl, rpc: rec.rpc || null, held: false, card: parsed, rotations: Array.isArray(rec.rotations) ? rec.rotations : [] };
}
// A card held by hand, re-read at the address the owner pinned: taken only while it still carries
// the pinned key for the same handle, else what is held stands.
async function freshHeldCard(env, person) {
  const fresh = await cardOf(env, person.card || person);
  return fresh && fresh.publicKey === person.publicKey && String(fresh.handle || "").toLowerCase() === person.handle ? fresh : person.card || null;
}
// Who a handle is, to this portal: the card the person holds by hand, else the card and the directory.
async function pinIdentity(env, handle, cardUrl) {
  const h = String(handle || "").toLowerCase();
  if (!h) return null;
  const held = (await knownCards(env)).find((c) => c.handle === h && c.tier !== "world" && c.publicKey);
  if (held) return { handle: h, publicKey: held.publicKey, cardUrl: held.url, rpc: held.rpc || null, held: true, card: held };
  return cardIdentity(env, cardUrl, h);
}
// A signed action, through the gate. Returns the identity it is prepared to stand behind, or null.
// A person who reinstalls has no rotation chain to offer: the portal that could have signed one is
// gone. Before this, every peer holding their card refused them for ever and told nobody why, and
// the only way through was somebody deleting a card by hand on each of those portals.
//
// So when a signature does not match the key this portal holds, the directory is asked once: if it
// now names the key the message was signed with, on a record that key signed, the held card is
// replaced and the message is taken.
//
// What the directory said is remembered for a minute, by name, in memory alone. Junk costs no writes, a
// stream of it costs the directory one question a minute, and whoever holds the key it named is taken
// at once, so nothing a stranger sends keeps a person who recovered their name out (N2, L1). What slips
// past is found on the timer, which reads the records of the people this portal holds (keepKeysRight).
const ASKED_EVERY_MS = 60 * 1000;
const SAID = new Map();
async function keyNow(env, handle, heldKey, tier, isTheirs) {
  const k = String(handle || "").toLowerCase(), at = `${env.PORTAL_ORIGIN || ""} ${k}`, before = SAID.get(at);
  if (before && Date.now() - before.at < ASKED_EVERY_MS && !(await isTheirs(before.key))) return null;
  let moved = false, now = await cardIdentity(env, null, k);
  if (!now) { now = await cardIdentity(env, null, k, { allowKeyChange: true }); moved = !!now; }
  if (!now) return null;
  if (SAID.size >= 500) SAID.clear();
  SAID.set(at, { at: Date.now(), key: now.publicKey });
  if (now.publicKey === heldKey) return null;
  // Whoever it was that wrote, the directory names another key than the one held here, and that counts.
  const r = await pinCard(env, { identity: now, card: now.card, tier, by_hand: false, directoryMoved: moved });
  return r.known && (await isTheirs(now.publicKey)) ? { ...now, held: true, card: r.known } : null;
}
// A name that was recovered answers to a new key, and the one that was stolen would go on working with
// everybody who already held it (N6). So a few people a run, everybody in turn and last of all the work, are looked up again,
// and a key their own record no longer names stops counting here that moment.
const KEYS_PER_RUN = 4;
async function keepKeysRight(env) {
  const me = String((await getCard(env)).handle).toLowerCase();
  const talks = (env.CALLS && env.CALLS.talks) || new Set();      // gathered by sweepThreads, which has just read them all
  const held = (await knownCards(env)).filter((c) => c.publicKey && c.handle !== me && (c.tier !== "world" || talks.has(c.handle))).sort((a, b) => a.handle.localeCompare(b.handle));
  let changed = 0;
  // One when phones are waiting to ring, and never none: otherwise whoever keeps them ringing would
  // keep a stolen key alive.
  const many = env.CALLS && (env.CALLS.ring || (await env.MAILBOX.get("bell:owed"))) ? 1 : KEYS_PER_RUN;
  for (const c of turn(held, many).slice(0, many)) {
    if (!hasRoom(env, COST_LOOKUP * 2)) break;
    let rec; try { rec = await resolveHandle(env, c.handle, { allowKeyChange: true }); } catch { continue; }
    if (rec.publicKey === c.publicKey) continue;
    const now = await cardIdentity(env, null, c.handle, { allowKeyChange: true });
    if (!now) continue;
    await pinCard(env, { identity: now, card: now.card, tier: c.tier, by_hand: false, directoryMoved: true });
    changed++;
  }
  return changed;
}

async function verifyInbound(env, action, { handle = null, cardUrl = null, stale = false } = {}) {
  if (!action || typeof action !== "object" || !action.sig || !action.publicKey) return null;
  if (!stale && !fresh(action.castAt)) return null;
  let id = await pinIdentity(env, handle || action.handle, cardUrl || action.cardUrl);
  if (id && id.held && id.publicKey !== action.publicKey) {
    // A held card, and a signature under another key: the directory decides. A chain of rotations from
    // the held key is followed; without one the key it names still has to be the one that signed this
    // very message (30g M2). Checked under the key it claims first, or anybody's unsigned junk would be
    // a question to the directory (finding 4).
    if (!(await verifyPayload(asSent(action), action.publicKey))) return null;
    id = await keyNow(env, id.handle, id.publicKey, id.card.tier || "world", (k) => k === action.publicKey);
  }
  if (!id || id.publicKey !== action.publicKey) return null;
  if (!(await verifyPayload(asSent(action), id.publicKey))) return null;
  return id;
}
// A thread message, through the same gate: the participant's pinned key, or the card at the address
// the thread holds for them and the directory's word on it.
async function verifyInboundMessage(env, message, participant) {
  const h = message && message.metadata && message.metadata.haah;
  if (!h || !h.sig || !participant) return null;
  if (String(h.from || "").toLowerCase() !== String(participant.handle || "").toLowerCase()) return null;
  const id = participant.publicKey ? { handle: participant.handle, publicKey: participant.publicKey, held: true } : await pinIdentity(env, participant.handle, null);
  if (!id) return null;
  if (await verifyMessage(message, id.publicKey)) return id;
  if (!participant.publicKey) return null;
  // Pinned to one key, signed with another: theirs, if the directory says so (30g M2).
  const held = (await knownCards(env)).find((c) => c.handle === String(participant.handle).toLowerCase());
  const id2 = await keyNow(env, participant.handle, participant.publicKey, (held && held.tier) || "world", async (k) => (await keyId(k)) === h.kid);
  return id2 && (await verifyMessage(message, id2.publicKey)) ? id2 : null;
}

async function onThreadOpen(env, origin, action, sender = null) {
  if (await env.MAILBOX.get(`deleted:${action.contextId}`)) return;
  const id = sender || (await verifyInbound(env, action));
  if (!id) return;
  // Signed says who wrote it, not who it was for. Without this a captured open replays at every
  // portal on earth for as long as it stays fresh.
  const meHandle = String((await getCard(env)).handle).toLowerCase();
  const named = Array.isArray(action.participants) ? action.participants : [];
  if (!named.some((p) => p && String(p.handle || "").toLowerCase() === meHandle)) return;
  if (!named.some((p) => p && String(p.handle || "").toLowerCase() === id.handle)) return;
  if ((await blockedKey(env, id.publicKey)) || (await blockedHandle(env, id.handle))) return;
  // The one kind of open there is: a need, from the portal that holds it, screened here. Anything
  // naming a third person waits for routing as that person's own signed cast (§12.3 item 11).
  if (await loadConv(env, action.contextId)) return;
  return onNeedBranch(env, origin, action, { handle: id.handle, publicKey: id.publicKey });
}

async function onThreadAction(env, origin, action, senderKey) {
  const conv = await loadConv(env, action.contextId);
  if (!conv) return;
  const from = conv.participants.find((p) => !p.me && p.publicKey && p.publicKey === senderKey);
  if (!from) return;
  if (action.type === "thread.close" && conv.state !== "closed") {
    conv.state = "closed"; conv.closedAt = new Date().toISOString(); conv.closedBy = from.handle; conv.pending = null;
    await recordOutcome(env, conv.origin.introId || conv.contextId, "closed");
  }
  await saveConv(env, conv);
}

async function tellThread(env, origin, conv, type) {
  const action = await signedCast(env, origin, { type, contextId: conv.contextId });
  for (const p of conv.participants) {
    if (p.me || !p.handle) continue;
    await deliver(env, origin, p.handle, "This thread is closed.", action, null).catch(() => {});
  }
}

const BELL_QUIET_MS = 10 * 60 * 1000;   // one ring per thread per ten minutes; the rest is in the thread

// ---- edge behaviour, on the pulse ----
async function sweepThreads(env, origin) {
  const lines = [];
  const now = Date.now();
  const day = 24 * 60 * 60 * 1000;
  const remind = daysCfg(env, "THREAD_REMIND_DAYS", THREAD_REMIND_DAYS_DEFAULT) * day;
  const lapse = daysCfg(env, "THREAD_LAPSE_DAYS", THREAD_LAPSE_DAYS_DEFAULT) * day;
  const followup = daysCfg(env, "THREAD_FOLLOWUP_DAYS", THREAD_FOLLOWUP_DAYS_DEFAULT) * day;
  const convs = await listConvs(env);
  if (env.CALLS) env.CALLS.talks = new Set(convs.filter((c) => c.humans && !c.blocked).flatMap((c) => c.participants.map((p) => String(p.handle || "").toLowerCase())));
  for (const conv of convs) {
    const me = conv.participants.find((p) => p.me);
    // A branch with someone the owner knows has a name and no handle, because there is no portal on
    // the other side. Mapping handles alone left the nudge reading "write first to , and it has
    // been 3 days", which is what it said in a real box for three days.
    const other = (await Promise.all(conv.participants.filter((p) => !p.me).map((p) => (p.handle ? usernameFor(env, p.handle) : p.name || "someone you know")))).join(", ");
    const age = now - Date.parse(conv.created);
    // A lapse is the day-14 timeout on a first message that never went (§4.3b). Each side's own
    // clock says so; nothing crosses the wire for it, so nobody can be told a lie about it.
    if (conv.state === "open" && conv.humans !== false && age >= lapse) {
      conv.state = "lapsed"; conv.lapsedAt = new Date().toISOString(); conv.pending = null;
      await saveConv(env, conv);
      await recordOutcome(env, conv.origin.introId || conv.contextId, "lapsed");
      if (conv.firstWriter === (me && me.handle)) lines.push(`The thread with ${other} lapsed: the first message never went, and it has been ${Math.round(age / day)} days. Nobody was written to.`);
      continue;
    }
    if (conv.state === "open" && conv.firstWriter === (me && me.handle)) {
      if (age >= remind && !conv.timers.remindedAt) {
        conv.timers.remindedAt = new Date().toISOString();
        await saveConv(env, conv);
        lines.push(`You are the one to write first to ${other}, and it has been ${Math.round(age / day)} days. The draft is waiting: thread_read(${conv.contextId}). It lapses at ${Math.round(lapse / day)}.`);
      }
    }
    if (conv.state === "sent" && conv.lastHumanOut && !conv.lastHumanIn && !conv.timers.followupOfferedAt && now - Date.parse(conv.lastHumanOut) >= followup) {
      conv.timers.followupOfferedAt = new Date().toISOString();
      conv.pending = { kind: "followup", who: "me", hint: `No reply from ${other} in ${Math.round(followup / day)} days. Offer the person one short follow-up, drafted; if they pass, this is the last time it is raised.` };
      await saveConv(env, conv);
      lines.push(`No reply yet from ${other}, ${Math.round(followup / day)} days on. One follow-up is drafted and waiting: thread_read(${conv.contextId}). After that, quiet.`);
    }
  }
  return lines;
}

