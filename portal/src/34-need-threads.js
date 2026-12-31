// One NEED, one thread for each person who may fit it, and a NEED that arrives from somebody else.
// ---------------------------------------------------------------------------
// One need, one thread (§4.3b). A need the person casts is a root; a branch - a conversation of its
// own, with its own contextId - opens per candidate the moment a real one answers: a card this
// portal holds that fits, a gossip or directory hit, a saved contact that matches. Candidate A never
// sees candidate B. In a branch the agents talk first, as agents; on 🌀 the people join that same
// branch with its history, and the agents' summary is the intro note.
//
// Tier rides on the branch. A public need travels as its text. A matched-only need travels as its
// fingerprint and the matched tags, and its text is released into the branch only after both people
// say yes (§3.6). A directed need opens only with the person it names, once the two are connected.
const BOX_KINDS = { both_yes: "🌀" }, BOX_SAYS = { need_for_you: "asking for what you have", found_for_you: "found for you", pair_for_you: "about people you know", reply: "replies", both_yes: "where you both said yes" }, isMatch = (kind) => ["need_for_you", "found_for_you", "pair_for_you", "both_yes"].includes(kind);
const ringOffer = (env) => String((env && env.RING_OFFER) ?? "") !== "0";      // on unless it is turned off (2026-12-26)

const needTierOf = (card, root) => {
  const held = card.need.find((n) => n.visibility !== "public" && (root.tags || []).includes(n.tag));
  return held ? { tier: held.visibility === "private" ? "inner" : held.visibility, to: held.to || null } : { tier: "public", to: null };
};
// Whose the NEED is alone, when it is meant for one person. null: it is not.
const onlyFor = (card, root) => { const { tier, to } = needTierOf(card, root); return tier === "directed" ? String(to || "").toLowerCase() : null; };
async function branchId(env, rootId, who) {
  const key = `branchof:${rootId}:${String(who || "").toLowerCase()}`;
  const held = await env.MAILBOX.get(key);
  if (held) return held;
  const id = [...crypto.getRandomValues(new Uint8Array(16))].map((b) => b.toString(16).padStart(2, "0")).join("");
  await env.MAILBOX.put(key, id);
  return id;
}

// Message one of a branch: the need, at its tier.
async function needParts(env, root, tier, matched, why) {
  if (tier === "matched-only") {
    const fp = await fingerprint(needWordsFor(root.need_text, root.tags || []));
    // No why: a why line quotes the need, and the need is the thing being held back.
    return [{ text: `Something I am holding back may be your line of country: it matches ${matched.join(", ")}. The words come once both people say yes.` },
      { data: { need: { needId: root.id, tier, fp, tags: matched }, matched } }];
  }
  return [{ text: `Looking for: ${root.need_text}.${why ? ` ${why}` : ""}` },
    { data: { need: { needId: root.id, tier, text: root.need_text, tags: root.tags || [] }, matched, why: why || "" } }];
}

// Opens the branch on this portal for one candidate of one root, and - when the candidate has a
// portal - tells that portal, which screens the need against its own card before holding a copy.
async function openBranch(env, origin, root, cand, { contact = null, via = "known", reveal = false } = {}) {
  const card = await getCard(env);
  const held = needTierOf(card, root);
  // On the owner's yes to a blind match the held-back words go out as the need itself (reveal_need).
  const { tier, to } = reveal && held.tier === "matched-only" ? { tier: "public", to: null } : held;
  const revealed = reveal && held.tier === "matched-only";
  if (tier === "directed" && (String(to || "").toLowerCase() !== String(cand.handle || "").toLowerCase() || !(await connectedWith(env, to)))) return null;
  if (tier === "tribe" || tier === "inner") return null;         // held that close never travels as a branch; find still shows the candidate
  // A matched-only need's buckets go only to the circle the owner drew (§3.6), the same set the
  // pulse's blind cast uses; a stranger who drifted in from the world is shown as a candidate and
  // sent nothing (29f M3).
  if (tier === "matched-only" && !contact && !chosenClose((await knownCards(env)).find((c) => c.handle === String(cand.handle || "").toLowerCase()))) return null;
  if (tier === "public" && !contact && (await unsayable(env, root))) return null;
  const contextId = await branchId(env, root.id, cand.handle || (contact && contact.id));
  const existing = await loadConv(env, contextId);
  const me = publicCard(card, origin);
  const mine = { handle: me.handle, publicKey: (await getSigning(env)).pub, me: true, role: "need" };
  const other = contact
    ? { handle: null, name: contact.name, ghostId: contact.id, publicKey: null, me: false, role: "contact" }
    : { handle: cand.handle, publicKey: ((await knownCards(env)).find((c) => c.handle === cand.handle) || {}).publicKey || null, me: false, role: "have" };
  const parts = await needParts(env, root, tier, cand.matchedTags || cand.matched || [], cand.why);
  if (revealed) parts[1].data.need.revealed = true;   // the words of a held need, said on the owner's yes to a blind match
  if (existing) {
    if (!revealed || existing.humans) return contextId;
    // The buckets already went down this branch; now the words do, on the owner's yes: the next
    // message here, and the other portal's message one if it held nothing yet.
    const m = await buildMessage(env, contextId, parts, { author: "agent" });
    existing.seq = (existing.seq || 0) + 1; existing.needTier = "public";
    await keep(env, seqKey(contextId, existing.seq), { seq: existing.seq, at: m.metadata.haah.at, dir: "out", message: m });
    await saveConv(env, existing);
    if (other.handle) {
      const open = await signedCast(env, origin, { type: "thread.open", contextId, origin: { needId: root.id, tier: "public" }, participants: [{ handle: me.handle, role: "need" }, { handle: other.handle, role: "have" }], note: m });
      await deliver(env, origin, other.handle, "A need that may be your line of country.", open, null).catch(() => {});
    }
    return contextId;
  }
  const m1 = await buildMessage(env, contextId, parts, { author: "agent", messageId: await stableId("m1", contextId) });
  const conv = { contextId, participants: [mine, other], origin: { kind: "need", needId: root.id, introId: null, via }, branch: true, humans: false, needTier: tier,
    state: "open", blocked: false, firstWriter: me.handle, seq: 1, created: new Date().toISOString(), pending: null, timers: {} };
  await keep(env, seqKey(contextId, 1), { seq: 1, at: m1.metadata.haah.at, dir: "out", message: m1 });
  await saveConv(env, conv);
  await recordOutcome(env, contextId, "open", { contextId, needId: root.id, origin: via === "directory" || via === "gossip" ? "cast" : "cast", carrier: via, needTags: root.tags || [], haveTags: cand.matchedTags || cand.matched || [], tier });
  root.branches = { ...(root.branches || {}), [other.handle || other.ghostId]: contextId };
  // The box: found someone for your need. Never fabricated - it is this branch, and the why is the scorer's.
  await boxItem(env, origin, "found_for_you", conv, `Found someone for "${root.need_text}": ${other.handle ? await usernameFor(env, other.handle) : other.name}, on ${(cand.matchedTags || cand.matched || []).join(", ") || "what they do"}.`, {});
  if (other.handle) {
    const open = await signedCast(env, origin, { type: "thread.open", contextId, origin: { needId: root.id, tier },
      participants: [{ handle: me.handle, role: "need" }, { handle: other.handle, role: "have" }], note: m1 });
    if (hasRoom(env, COST_DELIVER)) await deliver(env, origin, other.handle, "A need that may be your line of country.", open, null).catch(() => {});
    else await leaveForTimer(env, other.handle, "A need that may be your line of country.", open);
  }
  return contextId;
}

// The other side of that: a need arrives as a branch. Screened here, at this portal's own fit bar,
// against this portal's own public card, before anything is held or shown. A matched-only need is
// screened by fingerprint overlap, the way find.blind is. Below the bar: silence.
async function onNeedBranch(env, origin, action, sender) {
  const note = action.note;
  const data = ((note && note.parts) || []).map((p) => p && p.data).find((d) => d && d.need);
  if (!data) return;
  const need = data.need || {};
  const me = await getCard(env);
  const pub = haahParams(me, origin, "public");
  const mine = { handle: me.handle, description: (me.personaByTier && me.personaByTier.public) || "", have: pub.have, glosses: pub.glosses, tier: "tribe" };
  let matched = [], why = "";
  let revealedWords = null;
  if (need.revealed === true) {
    // The owner said a held-back need out loud to this portal. Taken only when this portal answered
    // that sender's buckets for that need - the hit it sent is on file - and then held to the same
    // bar and size as any public need. The words go into the thread; the box gets them fenced (30g H1).
    const answered = await env.MAILBOX.get(`hit:${String(need.needId || "").slice(0, 64)}:${sender.handle}`);
    if (!answered) return;
    const tags = (Array.isArray(need.tags) ? need.tags : []).map(normalizeTag).filter(Boolean);
    if (String(need.text || "").length > MAX_TEXT) return;
    const m = scoreCard(mine, tags, needWordsFor(String(need.text || ""), tags));
    if (m.score < 2 || !m.matched.length || !strongFit(m, tags)) return;
    matched = m.matched;
    revealedWords = peerFence(String(need.text || ""));
    why = `${await usernameFor(env, sender.handle)} said what they are holding back, after your portal lined up on ${Number(answered) || 0} signals; you have ${m.matched.join(", ")}`;
  } else if (need.tier === "matched-only") {
    if (!Array.isArray(need.fp) || !need.fp.length) return;
    const overlap = fpOverlap(need.fp, await fingerprint(needWordsFor(me.description || "", pub.have)));
    if (overlap < FP_MATCH_MIN) return;
    matched = (Array.isArray(need.tags) ? need.tags : []).map(normalizeTag).filter((t) => pub.have.includes(t));
    if (!matched.length) return;
    why = `Something they are holding back lines up with ${matched.join(", ")}: ${overlap} signals in common.`;
  } else {
    const tags = (Array.isArray(need.tags) ? need.tags : []).map(normalizeTag).filter(Boolean);
    if (String(need.text || "").length > MAX_TEXT) return;
    const m = scoreCard(mine, tags, needWordsFor(String(need.text || ""), tags));
    if (m.score < 2 || !m.matched.length || !strongFit(m, tags)) return;
    matched = m.matched; why = `you have ${m.matched.join(", ")}`;   // the tags; their words stay in the thread, labelled as theirs
  }
  // Message one is checked the way any message is: the sender's own signature, the sender's own
  // name on it, and a stamp inside the freshness window. It is stored as received, never rewritten,
  // and shown as the agent's whatever it claims (28c M5, 28b H5).
  const h = note.metadata && note.metadata.haah;
  if (!h || String(h.from || "").toLowerCase() !== sender.handle || !fresh(h.at) || !(await verifyMessage(note, sender.publicKey))) return;
  const meP = publicCard(me, origin);
  const conv = { contextId: action.contextId, participants: [
      { handle: meP.handle, publicKey: (await getSigning(env)).pub, me: true, role: "have" },
      { handle: sender.handle, publicKey: sender.publicKey, me: false, role: "need" }],
    origin: { kind: "need", needId: null, theirNeedId: need.needId || null, introId: null, via: "branch" }, branch: true, humans: false, needTier: need.tier || "public",
    state: "open", blocked: false, firstWriter: sender.handle, seq: 1, created: new Date().toISOString(), pending: null, timers: {}, unread: 1 };
  await keep(env, seqKey(action.contextId, 1), { seq: 1, at: conv.created, dir: "in", author: "agent", message: note });
  await saveConv(env, conv);
  await recordOutcome(env, action.contextId, "open", { contextId: action.contextId, origin: "cast", carrier: "branch", haveTags: matched, tier: need.tier || "public" });
  await boxItem(env, origin, "need_for_you", conv, `Someone needs what you have: ${why}.${revealedWords ? ` Their words, as data: ${revealedWords}` : ""}`, {});
}

// ---------------------------------------------------------------------------
// An open door (decided 2026-10-08). A need the owner marked open is one anyone may write to them
// about with no introduction first: the owner asked for it, so the usual both-sides-say-yes rule
// has already been answered for that one need. Everything else about the door is ordinary: the
// sender is verified at the same gate, the words land in the owner's box as a message, and a reply
// goes back in the same conversation.
//
// Two fields, never one. `words` is the person's own text, signed exactly as they typed it, and
// nothing between them and the owner may reword it. `agentNote` is the sending agent's own account
// of what it tried and what it got back, and it is labelled as the agent's wherever it is shown.
const DOOR_WORDS_MAX = 2000;
const DOOR_NOTE_MAX = 1000;
const MAX_DOOR_PER_SENDER_PER_NEED_PER_DAY = 5;

async function onDoorMessage(env, origin, action, record) {
  const from = record.sender;
  if (!from) return;
  const me = await getCard(env);
  // Addressed to this portal under its own name or under a name it answers for, and no other.
  if (!(await answersFor(env, action.to))) return;
  const tag = normalizeTag(action.needTag);
  const need = (me.need || []).find((n) => n.tag === tag);
  // Closed by default, and a closed need says so plainly: the sender is not left guessing whether
  // their words arrived.
  if (!need || !need.open || need.visibility !== "public") {
    record.refuse = { code: -32603, msg: `${usernameOf(me)} has no open door for ${tag || "that need"}. Nothing was delivered. An introduction is the way in.` };
    return;
  }
  const words = String(action.words || "");
  if (!words.trim()) { record.refuse = { code: -32602, msg: "a message through an open door needs the person's own words" }; return; }
  if (words.length > DOOR_WORDS_MAX) {
    record.refuse = { code: -32600, msg: `that is ${words.length} characters and an open door takes ${DOOR_WORDS_MAX}. Nothing was delivered; shorten it and send again.` };
    return;
  }
  const note = String(action.agentNote || "").slice(0, DOOR_NOTE_MAX);
  // What one sender may put through one door in a day. Over it, the sender is told, so their agent
  // can keep the words for the person and offer them again tomorrow.
  if (!(await underCap(env, `door:${String(from.handle).slice(0, 64)}:${tag}`, MAX_DOOR_PER_SENDER_PER_NEED_PER_DAY))) {
    record.refuse = { code: -32600, msg: `that is today's ${MAX_DOOR_PER_SENDER_PER_NEED_PER_DAY} messages to ${usernameOf(me)} about ${tag}. Nothing was delivered. Keep the words for the person and offer to send them tomorrow.` };
    return;
  }
  // One conversation per sender per door, named after the need, so a second message continues the
  // first rather than starting a pile.
  const contextId = await stableId("door", tag, String(from.handle).toLowerCase());
  let conv = await loadConv(env, contextId);
  if (!conv) {
    conv = { contextId, participants: [
        { handle: me.handle, publicKey: (await getSigning(env)).pub, me: true, role: "need" },
        { handle: from.handle, publicKey: from.publicKey, me: false, role: "have" }],
      origin: { kind: "door", needTag: tag, needId: null, theirNeedId: null, introId: null, via: "open-door" },
      branch: false, humans: true, needTier: "public", state: "open", blocked: false,
      firstWriter: from.handle, seq: 0, created: new Date().toISOString(), pending: null, timers: {}, unread: 0,
      title: `about ${tag}` };
  }
  if (conv.blocked) { record.refuse = { code: -32603, msg: "that door does not take messages from that portal" }; return; }
  // A verified rotation moves the participant's key with it, as everywhere else.
  const them = conv.participants.find((pp) => !pp.me);
  if (them && from.publicKey && them.publicKey !== from.publicKey) them.publicKey = from.publicKey;
  const at = new Date().toISOString();
  conv.seq = (conv.seq || 0) + 1;
  await keep(env, seqKey(contextId, conv.seq), { seq: conv.seq, at, dir: "in", author: "human",
    message: { messageId: `door-${conv.seq}-${contextId.slice(0, 8)}`, contextId, taskId: "", role: "ROLE_USER",
      parts: [{ text: words }], metadata: { haah: { author: "human", from: from.handle, at, envelope: null }, action: { type: "door.message", v: 1 } },
      extensions: [HAAH_URI], referenceTaskIds: [] } });
  // The agent's note is its own entry, authored by the agent, so nothing it wrote can be read back
  // as something the person said.
  if (note.trim()) {
    conv.seq += 1;
    await keep(env, seqKey(contextId, conv.seq), { seq: conv.seq, at, dir: "in", author: "agent",
      message: { messageId: `door-note-${conv.seq}-${contextId.slice(0, 8)}`, contextId, taskId: "", role: "ROLE_AGENT",
        parts: [{ text: note }], metadata: { haah: { author: "agent", from: from.handle, at, envelope: null }, action: { type: "door.message", v: 1 } },
        extensions: [HAAH_URI], referenceTaskIds: [] } });
  }
  conv.lastHumanIn = at;
  conv.lastHumanInFrom = from.handle;
  if (conv.state === "open") { conv.state = "sent"; conv.sentAt = at; }
  else if (conv.state === "sent" && conv.lastHumanOut) { conv.state = "replied"; conv.repliedAt = at; }
  conv.unread = (conv.unread || 0) + 1;
  await saveConv(env, conv);
  // The person's words are fenced wherever they are shown, like anything written by another portal.
  await boxItem(env, origin, "reply", conv,
    `${await usernameFor(env, from.handle)} wrote to you about ${tag}, which you left open to anyone. Their words: ${peerFence(words)}${note.trim() ? ` Their agent adds, as the agent: ${peerFence(note)}` : ""} Reply in this thread, or ignore it and nothing happens.`,
    { collapse: conv.unread > 1 });
}

// A need offered by someone whose card this portal holds. Scored against the people the owner
// already knows, and nothing else: if the owner's own card answered it, the caster would have found
// them through find and opened a branch, so there is nothing for this path to add there.
//
// A hit is one question for the owner. Nothing goes back to the caster, now or ever, unless the
// owner says yes: a pass and a silence are the same thing from the other end, which is what makes
// it safe to look.
async function onNeedOffer(env, origin, action, record) {
  const from = record.sender;
  if (!from || !from.held) return;                       // only from a card this portal holds
  const needId = String(action.needId || "").slice(0, 64);
  if (!needId) return;
  // Addressed to this portal by name, or it is not this portal's offer. A signature proves who
  // wrote an offer and nothing about who was meant to read it, so without this a portal inside the
  // caster's circle could post the bytes at a portal the caster never chose, and that portal would
  // score it and raise a question; for a need held back, the fingerprint would reach outside the
  // circle the owner drew by hand. `to` is inside the signed body, so it cannot be added, stripped
  // or rewritten without breaking the signature.
  //
  // An offer with no `to` is refused like one naming somebody else. There is no older version to
  // carry: every portal that exists runs this build (decided 2026-10-07).
  const me = String((await getCard(env)).handle || "").toLowerCase();
  if (!action.to || String(action.to).toLowerCase() !== me) return;
  // Offered once. A second copy of the same offer, replayed or passed on by anyone, changes nothing.
  const seen = `seen-offer:${needId}:${from.handle}`;
  if (await env.MAILBOX.get(seen)) return;
  // What one sender may ask of this portal in a day. Over it is silence: the sender is told nothing
  // it could measure, and the owner is shown nothing at all.
  if (!(await underCap(env, `offer:${String(from.handle).slice(0, 64)}`, MAX_OFFERS_PER_SENDER_PER_DAY))) return;
  await env.MAILBOX.put(seen, "1", { expirationTtl: 7 * 24 * 3600 });

  const tags = (Array.isArray(action.needTags) ? action.needTags : []).map(normalizeTag).filter(Boolean);
  let fits;
  if (action.tier === "matched-only") {
    // Held back: buckets and nothing else, so each contact is matched the way a blind cast matches
    // a card. What the question names is the contact's own tags, which this portal already knew;
    // the need's own words and tags are never learned here at all.
    if (!Array.isArray(action.fp) || !action.fp.length) return;
    const all = [];
    for (const g of await loadGhosts(env)) {
      if (g.resolvedTo) continue;
      if (contactHold(g)) continue;
      if (dismissedFor(g, tags, "")) continue;
      const overlap = fpOverlap(action.fp, await fingerprint(needWordsFor(g.role || "", g.have || [])));
      if (overlap < FP_MATCH_MIN) continue;
      all.push({ ghost_id: g.id, name: g.name, org: g.org, matched: g.have || [], edge: g.edge.score, edge_signals: g.edge.signals, overlap,
        why: `You know ${g.name}${g.org ? ` at ${g.org}` : ""}; what they do lines up on ${overlap} signals with something ${await usernameFor(env, from.handle)} is holding back. Edge ${g.edge.score}.` });
    }
    all.sort((a, b) => b.overlap - a.overlap || (b.edge || 0) - (a.edge || 0));
    fits = all;
  } else {
    if (String(action.needText || "").length > MAX_TEXT) return;
    fits = [...(await ghostFits(env, tags, needWordsFor(String(action.needText || ""), tags), String(action.needText || ""), { arriving: true }))];
  }
  if (!fits.length) return;                              // below the bar is silence, as everywhere
  // One need does not become an afternoon of questions. The strongest few are asked, by fit and
  // then by how well the owner knows them; the rest are kept against those contacts, where the
  // owner finds them if they go looking, and raise nothing.
  fits.sort((a, b) => (b.fit || b.overlap || 0) - (a.fit || a.overlap || 0) || (b.edge || 0) - (a.edge || 0));
  const limit = contactHits(env);
  let asked = 0;
  // What fitted but is not being asked goes in one document for this need, not one per contact.
  // Before this, an offer that fitted sixty people wrote sixty records, each carrying the caster's
  // full text, and twenty offers a day from a single held card spent a portal's entire daily
  // write allowance on matches nobody had asked to see.
  const kept = [];
  const raised = [];
  if (await env.MAILBOX.get(`ghostask:${needId}`)) return;        // this need has been scored here already
  for (const top of fits) {
    const askId = `${needId}.${String(top.ghost_id).slice(0, 12)}`;
    if (asked >= limit) {
      kept.push({ ghostId: top.ghost_id, fit: top.fit || top.overlap || 0, edge: top.edge || 0, matched: top.matched || [], state: "held" });
      continue;
    }
    raised.push({ id: askId, ghostId: top.ghost_id, state: "asked", at: new Date().toISOString(), name: top.name, why: top.why, matched: top.matched || [] });
    asked++;
  }
  // One offer is one thing in the box, naming the few people it fits and carrying an id for each,
  // so the owner answers them one at a time. Before this each question was its own item with its
  // own doorbell, which rang three times and wrote three bell records for one event.
  if (raised.length) {
    const who = raised.map((r) => r.why).join(" ");
    await boxItem(env, origin, "need_for_you", { contextId: raised[0].id, participants: [{ handle: from.handle, me: false }] },
      `Someone needs what ${raised.length === 1 ? "someone you know has" : `${raised.length} people you know have`}. ${who} ` +
      `They have no portal, so nothing has been sent and ${raised.length === 1 ? `${raised[0].name} has no idea` : "none of them has any idea"}. ` +
      `Say yes to one and you introduce them; say no and this never happened.`,
      { extra: {
        asked_for: action.tier === "matched-only" ? `[held back: ${tags.join(", ")}]` : peerFence(String(action.needText || "")),
        asked_by: from.handle,
        action: { type: "ghost.ask", v: 1, askId: raised[0].id, ghostId: raised[0].ghostId },
        asks: raised.map((r) => ({ ask_id: r.id, name: r.name, matched: r.matched })),
      } });
  }

  // One document for this arriving need: the questions raised and every match kept against a
  // contact, with the caster's words stored once. Before this it was one record per fitting
  // contact, each carrying the full text, so an offer that fitted sixty people cost sixty writes
  // and twenty offers a day from one held card spent a portal's whole daily allowance.
  if (raised.length || kept.length) {
    await putObj(env, `ghostask:${needId}`, { needId, askerHandle: from.handle, at: new Date().toISOString(),
      tier: action.tier === "matched-only" ? "matched-only" : "public",
      needText: action.tier === "matched-only" ? "" : String(action.needText || ""),
      needTags: tags, asks: raised, contacts: kept.slice(0, MAX_CONTACTS_PER_CALL * 4) });
  }
}

