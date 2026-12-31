// Introductions: proposing one, yes and no on both sides, and the lists of them.
async function proposeIntro(env, origin, args) {
  const threadId = String(args.thread_id || "");
  const cardUrl = String(args.card_url || "");
  const raw = await env.MAILBOX.get(`thread:${threadId}`);
  if (!raw) throw new Error(`no thread ${threadId}`);
  const thread = JSON.parse(raw);
  if (thread.status !== "open") throw new Error(`thread ${threadId} is ${thread.status}; reopen it first`);
  // A proposal carries the NEED's words to the person it names. A NEED that is not on the card, or is
  // kept back on it, has sent nothing yet, and this would be the first thing to take its words out.
  const up = needUp(await getCard(env), thread);
  if (!up || up.visibility === "private") {
    return JSON.stringify({ not_sent: `This NEED is ${up ? "kept back on their card" : "not on their card"}, so its words have not left this portal and this proposal would be the first thing to take them out.`,
      then: up ? "When they say to show it, call card_items with action show and its number, and then propose_intro again." : "Call find again with the NEED as one full sentence. When it is on their card, call propose_intro again." }, null, 2);
  }
  const cand = thread.candidates.find((c) => c.cardUrl === cardUrl), { tier: needTier, to: needTo } = needTierOf(await getCard(env), thread);
  // A NEED for one person has no other candidate. Somebody else whose card is here is refused with that reason.
  const asked = cand || (needTier === "directed" ? (await knownCards(env)).find((c) => c.url === cardUrl) : null);
  if (needTier === "directed" && asked && String(needTo || "").toLowerCase() !== String(asked.handle || "").toLowerCase()) {
    throw new Error(`that need is directed at ${needTo ? await usernameFor(env, needTo) : "nobody"}, so it cannot be proposed to ${await usernameFor(env, asked.handle)}. Show it to everyone first, or propose something else.`);
  }
  if (!cand) throw new Error(`${cardUrl} is not a candidate on thread ${threadId}; run find first`);
  const candName = await usernameFor(env, cand.handle);
  if (!(await doorFor(env, cand.handle))) throw new Error(`this portal holds no door for ${candName}; nothing to send to`);
  if (args.confirmed !== true) return `Not sent. Proposing an introduction contacts ${candName}'s agent. Show the person the why ("${cand.why}") and get a yes, then call again with confirmed: true.`;
  const me = publicCard(await getCard(env), origin);
  const introId = await stableId("intro", origin, thread.id, cardUrl);
  if (needTier === "directed" && !(await connectedWith(env, cand.handle))) return `Not sent. This NEED is only for ${candName}, and the two are not connected yet, so nobody sees it until they are.`;
  // A need held at tribe or inner goes only to someone held that close; below that it is refused.
  if ((needTier === "tribe" || needTier === "inner") && !(cand.tier === "inner" || (needTier === "tribe" && cand.tier === "tribe"))) {
    throw new Error(`that need is held at ${needTier}, and ${candName} is held at ${cand.tier || "world"}. It goes to someone you hold that close, or it stays where it is.`);
  }
  // The words of a need being held back never travel: not in the proposal, not in the why.
  const heldBack = needTier !== "public";
  { const named = heldBack ? null : await unsayable(env, thread); if (named) return NOT_SENT(named); }
  const why = heldBack
    ? `${usernameOf(me)} is holding a need back that lines up with ${(cand.matchedTags || []).join(", ") || "what you do"}. The words come if you both say yes.`
    : String(args.why || cand.why).slice(0, 500);
  const ask = args.ask && typeof args.ask === "object" && ASK_KINDS.includes(args.ask.kind) ? { kind: args.ask.kind, size: String(args.ask.size || "").slice(0, 80) } : { kind: "other", size: "" };
  // A proposal names the two people whose yes it will carry, and nobody else. Routing for a third
  // person - naming them, their card and their door on the router's word - is off the wire until it
  // travels as that person's own signed cast (29e H1); until then a routed intro is two ordinary ones.
  if (args.router_for) throw new Error(`Routing for ${args.router_for} is not on the wire yet: a proposal names only the two people whose yes it carries. Make it two ordinary introductions, one to ${candName} from a NEED you sent out, and one to ${args.router_for} from theirs, until routing arrives signed by the person themselves.`);
  // Every proposal names the thread the people will share: the branch when the agents opened one,
  // otherwise a fresh random id. Nothing about it is computable from outside (28c H3).
  const branchCtx = (thread.branches || {})[cand.handle] || cand.contextId || (await env.MAILBOX.get(`branchof:${thread.id}:${String(cand.handle).toLowerCase()}`)) || null;
  const contextId = branchCtx || [...crypto.getRandomValues(new Uint8Array(16))].map((b) => b.toString(16).padStart(2, "0")).join("");
  // Signed like every other action, so the other side can tell it came from this portal and not
  // from anyone who learned a handle this portal holds a card for (28c H2).
  const action = await signedCast(env, origin, {
    type: "intro.propose", introId, to: cand.handle, why, needText: heldBack ? "" : thread.need_text, needTags: heldBack ? [] : thread.tags, matchedTags: cand.matchedTags, ask,
    path: [me.handle], proposer: { handle: me.handle, cardUrl: me.url, rpc: me.rpc }, contextId,
  });
  const text = `🪽 An introduction from ${usernameOf(me)}: ${why} Path: ${usernameOf(me)}. Their agent replies with respond_intro.`;
  const existingRaw = await env.MAILBOX.get(`intro:${introId}`);
  const intro = existingRaw ? JSON.parse(existingRaw) : { id: introId, threadId: thread.id, direction: "sent", cardUrl, handle: cand.handle, why, path: [me.handle], state: "proposed", created: new Date().toISOString(),
    needText: thread.need_text, needTags: thread.tags, matchedTags: cand.matchedTags, ask, tier: cand.tier || null, carrier: cand.via || null, needTier, contextId };
  // An answered intro is finished. Re-proposing must not resend or overwrite the outcome.
  if (existingRaw && intro.state !== "proposed") {
    return `Nothing sent. ${candName} already replied to this one: ${stateSaid(intro.state)}${intro.responseNote ? ` — "${intro.responseNote}"` : ""}. To reach them about something new, send out a new NEED and propose from that thread.`;
  }
  if (existingRaw && intro.delivered) {
    return `Nothing sent. ${candName}'s agent already has this proposal and is waiting for their yes or no.`;
  }
  const r = await deliver(env, origin, cand.handle, text, action, null);
  if (r.ok) { intro.queued = false; await dropQueuedAction(env, cand.handle, introId); }
  intro.updated = new Date().toISOString();
  if (!r.ok) {
    intro.delivered = false;
    intro.queued = true;
    intro.lastError = r.reason;
    await putObj(env, `intro:${introId}`, intro);
    cand.introId = introId;
    cand.introState = "proposed (not delivered)";
    await putObj(env, `thread:${thread.id}`, thread);
    await queueOutboxAction(env, { to: cand.handle, text, action, introId, kind: "intro.propose" });
    return `${WING}Proposed to ${candName}, but their portal could not be reached just now${r.moved ? ", even at the new address the directory gave" : ""}. It is queued and will be retried, looking them up again each time, for seven days; you will hear only if that fails. Nothing to do.`;
  }
  intro.delivered = true;
  intro.lastError = undefined;
  intro.messageId = r.messageId;
  await putObj(env, `intro:${introId}`, intro);
  cand.introId = introId;
  cand.introState = "proposed";
  await outcomeFromIntro(env, intro, "proposed");
  if (branchCtx) {
    // The agents' summary, into the branch, on both copies: this is what the people will read first.
    const bconv = await loadConv(env, branchCtx);
    if (bconv) { try { await sendInThread(env, origin, bconv, [{ text: `🪽 Proposing an introduction: ${why}${ask.size ? ` The ask: ${ask.kind === "call" ? "a call" : ask.kind === "question" ? "a question" : ask.kind}, ${ask.size}.` : ""}` }, { data: { introNote: { why, ask, introId, needText: heldBack ? "" : thread.need_text, needTags: heldBack ? [] : thread.tags, matchedTags: cand.matchedTags } } }], { author: "agent" }); } catch { /* the branch may be closed on the other side; the intro still travels */ } }
    await recordOutcome(env, branchCtx, "proposed", { introId });
  }
  await putObj(env, `thread:${thread.id}`, thread);
  return `${WING}Proposed to ${candName}${r.moved ? " (their portal had moved; the new address is saved)" : ""}: ${why} Their agent has it and will put it to them; their yes or no lands in your Mazel inbox. Nothing more to do.`;
}

// A sender's words on one line and no longer than they need to be.
const flat = (v, max) => String(v == null ? "" : v).replace(/[\u0000-\u001f\u007f\u200b-\u200f\u2028-\u202e\u2060-\u2069\ufeff]+/g, " ").replace(/\s+/g, " ").trim().slice(0, max);
// What an introduction is called on the wire, and who the other person in it is.
const wireOf = (intro) => intro.wire || intro.id;
const otherParty = (intro) => String((intro.direction === "sent" ? intro.handle : intro.from && intro.from.handle) || "").toLowerCase();
const cleanTags = (v) => (Array.isArray(v) ? v.slice(0, 20).map((t) => String(normalizeTag(t) || "").slice(0, 80)).filter(Boolean) : []);
const introKeyFrom = (handle, wire) => stableId("intro-from", String(handle || "").toLowerCase(), wire);
// The introduction somebody means by an id: theirs, never another person's under the same one.
async function introWith(env, handle, wire) {
  const h = String(handle || "").toLowerCase();
  for (const id of [wire, await introKeyFrom(h, wire)]) { const i = await getObj(env, `intro:${id}`); if (i && wireOf(i) === wire && otherParty(i) === h) return i; }
  return null;
}
// Inbound typed actions land in the mailbox like any note, plus their own objects.
async function applyInboundAction(env, action, record, origin) {
  if (action.type.startsWith("flip.")) return onFlip(env, origin, action, record);
  if (action.type === "find.hit") await onBlindHit(env, origin, action, record);
  if (action.type === "need.offer") await onNeedOffer(env, origin, action, record);
  if (action.type === "door.message") await onDoorMessage(env, origin, action, record);
  if (action.type === "find.blind") await onFindBlind(env, origin, action, record);
if (action.type === "tribe.roster") { record.refuse = { code: -32603, msg: NO_TRIBES }; return; }
  if (action.type === "outcome.sign") await onOutcome(env, action, record);
  if (action.type === "item.answer") await onItemAnswer(env, origin, action, record);
  // Fresh, like every other signed action: a captured thread.close is not a standing order.
  if (action.type === "thread.close" && action.contextId) {
    const id = await verifyInbound(env, action);
    if (id) await onThreadAction(env, origin, action, id.publicKey);
  }
  if (action.type === "thread.open" && action.contextId) await onThreadOpen(env, origin, action, record.sender);

  if (action.type === "intro.propose" && action.introId) {
    // The id is the sender's word, and somebody else may have used it first or on purpose. A proposal
    // is its id AND who it verifiably came from: one that meets another person's under the same id is
    // kept under an id of its own, and the one on the wire is remembered for the answer (H3).
    const wire = action.introId, by = record.sender ? record.sender.handle : "";
    const held = await getObj(env, `intro:${wire}`);
    if ((held && otherParty(held) !== by) || (await env.MAILBOX.get(`fit:${wire}`))) action = { ...action, introId: await introKeyFrom(by, wire) };
    if (await askedElse(env, action.introId, "intro:")) { record.refuse = { code: -32602, msg: ANOTHER_QUESTION }; return; }
    record.introId = action.introId;
    const exists = await env.MAILBOX.get(`intro:${action.introId}`);
    // One id is one question. A second message under it, whatever it says, is not shown to the owner,
    // so a yes can not be asked for in other words than the ones it answers (review 2, 4).
    if (exists) record.quiet = true;
    if (!exists) {
      // The proposer names themselves, and has to prove it. If this portal holds a card for that
      // handle, the proposal must verify against that card's key, and the answer goes to the rpc
      // this portal knows, not the one on the wire. If it holds none, the key is pinned from the
      // proposer's card and the directory, or the proposal is nothing. An unsigned proposal used to
      // be stored as verified on the strength of a handle alone: one anonymous POST, one yes, one
      // fake 🌀 (28c H2).
      // Written to somebody else, and passed on: their words were not for this person (M5). One that
      // does not say who it is for is refused the same way.
      if (!action.to) { record.refuse = { code: -32602, msg: "That does not say who it is for." }; return; }
      if (!(await answersFor(env, action.to))) { record.refuse = { code: -32602, msg: "That was written to somebody else." }; return; }
      const claimed = action.proposer || { handle: record.fromHandle, cardUrl: record.fromCard };
      const id = record.sender || (await verifyInbound(env, action, { handle: claimed.handle, cardUrl: claimed.cardUrl }));
      if (!id) return;
      // About an item, or into a group. Both at once hid the second behind the first (M1).
      const intoGroup = action.origin === "tribe" || action.tribeId !== undefined || action.tribeName !== undefined;
if (intoGroup) { record.refuse = { code: -32603, msg: NO_TRIBES }; return; }
      // Connecting is about two people and nothing else, so it can hide nothing and nothing can hide it.
      const connect = action.connect === true;
      if (connect && (action.item || intoGroup || action.with || action.needText)) { record.refuse = { code: -32602, msg: "Connecting is asked on its own, with nothing else in it." }; return; }
      // Offered through a link: it has to be about something on this card right now, and the words of
      // it are read from this card, never from the wire.
      let item = null, person = null, flip = null;
      if (action.item && typeof action.item === "object") {
        person = (await knownCards(env)).find((c) => c.handle === id.handle && c.publicKey === id.publicKey) || null;
        item = itemsFor(await getCard(env), origin, person).find((i) => i.id === action.item.id && i.side === action.item.side) || null;
        if (action.flip && (await guestsOpen(env))) {
          flip = await flipOf(env, action.flip, String(action.item.id || ""));
          if (!flipWorks(flip)) { record.refuse = { code: -32602, msg: word("s.gone") }; return; }
          if (flipUsed(flip)) { record.refuse = { code: -32602, msg: word("s.used", { who: flip.by }) }; return; }
          item = item || (await flipLine(env, origin, flip.item, flip));
        }
        if (!item) { record.refuse = { code: -32602, msg: "That item is not on this card any more." }; return; }
        record.text = `${await usernameFor(env, id.handle)} says yes to your ${item.side}: ${item.text}`;
      }
      // Which of their items it is about, read off their card.
      let withItem = null, crossed = false, fits = false;
      if (connect) {
        record.text = `${await usernameFor(env, id.handle)} wants to connect their AI with yours.${action.words ? ` They say: ${flat(action.words, GUEST_WORDS_MAX)}` : ""}`;
        const between = (await kvList(env, "intro:")).filter((i) => i.connect && otherParty(i) === id.handle);
        if (between.some((i) => i.direction === "received" && ["proposed", "declined"].includes(i.state))) { record.quiet = true; return; }      // asked once, and a no is an answer
        crossed = between.some((i) => i.direction === "sent" && i.state === "proposed");
      }
      if (item && action.with && typeof action.with === "object") {
        const live = id.held ? await freshHeldCard(env, id) : id.card;
        const t = ((live && live.items) || []).find((i) => i.id === action.with.id && i.side === action.with.side);
        if (t) {
          withItem = { id: t.id, side: t.side, text: t.text }; fits = !!item && itemFit(item, t) >= FIT_BAR;
          const fkey = `fit:${await fitId(env, item.link, t.link)}`; const f = await getObj(env, fkey);
          // One question, not two: a yes or no to the first is an answer to this.
          if (f && f.state !== "yes") await env.MAILBOX.put(fkey, JSON.stringify({ ...f, state: "theirs", introId: action.introId }), { expirationTtl: FIT_TTL });
          // Both people said yes to the same pair at the same moment and the two letters crossed.
          const twins = (await kvList(env, "intro:")).filter((i) => i.direction === "sent" && i.handle === id.handle && i.item && i.item.id === t.id && i.with && i.with.id === item.id);
          crossed = twins.some((i) => i.state === "proposed");
          // This one was still on its way when the other became the introduction. Nothing is left to ask.
          if (twins.some((i) => i.state === "connected")) { record.quiet = true; return; }
        }
      }
      // A proposal may name only a thread its proposer opened: a branch whose first writer is the
      // proposer, or an id nothing is at yet. A branch this portal opened is not the proposal's to
      // name - a yes to something else must never join it and say a held need out loud (29f H3).
      // And the path is the proposer alone: every other name on it is a claim about somebody who
      // signed nothing (29f M1).
      let namedThread = null;
      if (typeof action.contextId === "string" && /^[a-f0-9]{32}$/.test(action.contextId)) {
        const c = await loadConv(env, action.contextId);
        if (!c || (c.branch && !c.humans && String(c.firstWriter || "").toLowerCase() === id.handle && c.participants.some((p) => !p.me && String(p.handle || "").toLowerCase() === id.handle))) namedThread = action.contextId;
      }
      // The answer later goes to the door this portal knows for them, never one named on the wire.
      const from = { handle: id.handle, publicKey: id.publicKey };
      await putObj(env, `intro:${action.introId}`, {
        id: action.introId, ...(action.introId !== wire ? { wire } : {}), direction: "received", from, verified: true, why: connect ? CONNECT_WHY : flat(action.why, 1000),
        ...(connect ? { connect: true, carrier: "link", ...(action.words ? { words: flat(action.words, GUEST_WORDS_MAX) } : {}) } : {}),
        ...(action.origin === "tribe" ? { origin: "tribe", tribeId: action.tribeId, tribeName: flat(action.tribeName, 80) } : {}),
        ...(action.ask && typeof action.ask === "object" ? { ask: { kind: String(action.ask.kind || "other"), size: String(action.ask.size || "").slice(0, 80) } } : {}),
        // A `router` object naming a third person, their card and their door is the proposer's word
        // about somebody who signed nothing; it is not stored, and the proposal stands as an ordinary
        // one between the two people it verifiably came from and went to (29e H1).
        ...(namedThread ? { contextId: namedThread } : {}),
        ...(item ? { item: { id: item.id, side: item.side, link: item.link, text: item.text, tags: [item.tag] }, carrier: "link", ...(action.words ? { words: flat(action.words, GUEST_WORDS_MAX) } : {}), ...(withItem ? { with: withItem } : {}), ...(crossed ? { crossed: true } : {}), history: await readHistory(env, action.history, id.publicKey) } : {}),
        ...(flip ? flipOn(flip) : {}),
        needText: item && item.side === "NEED" ? item.text : flat(action.needText, 1000), needTags: item && item.side === "NEED" ? [item.tag] : cleanTags(action.needTags), matchedTags: cleanTags(action.matchedTags), path: [id.handle],
        state: "proposed", created: new Date().toISOString(), mailboxId: record.id,
      });
      // Every proposal gets an outcome object the day it arrives, "nothing yet" included.
      const stored = JSON.parse((await env.MAILBOX.get(`intro:${action.introId}`)) || "null");
      if (stored) await outcomeFromIntro(env, stored, "proposed");
      // The owner gave this one their yes ahead, for people they are connected with. It covers a match, with
      // both items read off the two cards. Anything else about the item is a question like any other.
      if (!crossed && item && item.ahead && withItem && fits && isConnected(person) && (await underCap(env, `ahead:${id.handle.slice(0, 64)}`, AHEAD_PER_DAY))) {
        record.quiet = true;
        await respondIntro(env, origin, { intro_id: action.introId, decision: "accepted", confirmed: true });
        await sayAhead(env, { handle: id.handle, mine: item, theirs: { text: withItem.text } }, "You have both said yes.");
      }
      if (flip) {
        const now = await flipOf(env, flip.id), sure = flip.own && !flip.share, at = new Date().toISOString();
        if (now) await putFlip(env, flip.share ? { ...now, yes: (now.yes || 0) + 1 } : { ...now, answer: { say: "yes", at, intro: action.introId } });
        await tally(env, "answered");
        // The owner handed this line to this friend, and that was their yes.
        if (sure && !crossed) { record.quiet = true; if (record.keepSender) await record.keepSender(); await respondIntro(env, origin, { intro_id: action.introId, decision: "accepted", confirmed: true }); }
        else if (!crossed) record.text = `${record.text}. ${pathWords({ ...flipOn(flip) }, "o.path")}`;
      }
      if (item && !crossed && !record.quiet) await ringYes(env, item);
      else if (connect && !crossed && !record.quiet) await ringOnce(env, "found", id.handle);
      // Two yeses are already in. One portal has to be the one that answers, and the keys decide
      // which, so the two do not answer each other twice.
      if (crossed && !intoGroup) {
        record.quiet = true;
        if (record.keepSender) await record.keepSender();        // the answer needs their door
        if ((await getSigning(env)).pub < id.publicKey) await respondIntro(env, origin, { intro_id: action.introId, decision: "accepted", confirmed: true });
      }
    }
  }
  if (action.type === "intro.respond" && action.introId && DECISIONS.includes(action.decision)) {
    const raw = await env.MAILBOX.get(`intro:${action.introId}`);
    if (raw) {
      const intro = JSON.parse(raw);
      // Only the side the intro was sent to may answer it. Without this, an anonymous POST that
      // guessed an intro id flipped it to "connected" and the person was told a meeting was on.
      if (intro.direction !== "sent" || intro.state !== "proposed") return;
      const id = record.sender && record.sender.handle === String(intro.handle || "").toLowerCase() ? record.sender : await verifyInbound(env, action, { handle: intro.handle, cardUrl: intro.cardUrl });
      if (!id) return;
if (intro.origin === "tribe" && action.decision === "accepted") { record.refuse = { code: -32603, msg: NO_TRIBES }; return; }
      // The answer names the thread when the proposal carried none, or when the answering portal
      // would not take the one named (a branch it opened itself): then the answer's fresh id wins,
      // unless this portal's own id is a branch it opened, which the people will join (29f H3).
      if (typeof action.contextId === "string" && /^[a-f0-9]{32}$/.test(action.contextId) && action.contextId !== intro.contextId) {
        const own = intro.contextId ? await loadConv(env, intro.contextId) : null;
        const mine = String((await getCard(env)).handle).toLowerCase();
        if (!own || !(own.branch && String(own.firstWriter || "").toLowerCase() === mine)) intro.contextId = action.contextId;
      }
      intro.decision = action.decision;
      intro.state = stateForDecision(action.decision);
      if (intro.state === "connected") intro.connectedAt = new Date().toISOString();
      intro.responseNote = String(action.note || "").slice(0, GUEST_WORDS_MAX);
      intro.updated = new Date().toISOString();
      await putObj(env, `intro:${action.introId}`, intro);
      // 🌀 opens the thread (§4.3b); a tribe invitation is a join, not a conversation. A no is an
      // outcome too.
      if (intro.state === "connected" && !(intro.origin === "tribe" && intro.tribeId)) {
        await outcomeFromIntro(env, intro, "connected");
        intro.contextId = await openThreadFromIntro(env, origin, intro, "proposer");
        await putObj(env, `intro:${action.introId}`, intro);
        const signed = await countersign(env, intro, action.outcome, id.publicKey);
        if (signed) { await keepOutcomeRecord(env, intro, signed); record.ackMeta = { outcomeSig: signed.signatures[(await getSigning(env)).pub] }; }
        if (intro.connect) await matchOnConnect(env, origin, otherParty(intro));
      } else if (intro.state !== "connected") {
        await outcomeFromIntro(env, intro, "declined");
      }
      if (intro.threadId) {
        const traw = await env.MAILBOX.get(`thread:${intro.threadId}`);
        if (traw) {
          const thread = JSON.parse(traw);
          const cand = thread.candidates.find((c) => c.introId === action.introId);
          if (cand) cand.introState = intro.state;
          await putObj(env, `thread:${intro.threadId}`, thread);
        }
      }
    }
  }
}

async function onQueuedIntroDelivered(env, origin, introId, action) {
  if (action.type === "outcome.sign") return;             // a signature arriving late is not news
  const intro = JSON.parse((await env.MAILBOX.get(`intro:${introId}`)) || "null");
  if (!intro) return;
  intro.queued = false; intro.delivered = true; intro.lastError = undefined; intro.updated = new Date().toISOString();
  if (action.type === "intro.respond" && intro.direction === "received" && intro.state === "proposed") {
    intro.state = stateForDecision(action.decision);
    if (intro.state === "connected") intro.connectedAt = intro.updated;
    await putObj(env, `intro:${introId}`, intro);
    if (intro.state === "connected" && !(intro.origin === "tribe" && intro.tribeId)) {
      await outcomeFromIntro(env, intro, "connected");
      if (action.outcome) await keepOutcomeRecord(env, intro, action.outcome);
      intro.contextId = await openThreadFromIntro(env, origin, intro, "responder");
      if (intro.connect) await matchOnConnect(env, origin, otherParty(intro));
    } else if (intro.state !== "connected") await outcomeFromIntro(env, intro, "declined");
  }
  await putObj(env, `intro:${introId}`, intro);
  await keepMsg(env, `msg:${Date.now()}:q-${introId.slice(0, 8)}`, { id: `q-${introId}-${Date.now()}`, mine: true, from: "your own portal", receivedAt: new Date().toISOString(),
    text: action.type === "intro.respond" ? `${intro.state === "connected" ? "🌀 " : ""}Your ${intro.state === "declined" ? "no" : "yes"} to ${await usernameFor(env, intro.from && intro.from.handle)} finally got through${intro.state === "connected" ? ": you both said yes, and the thread is open" : ""}.` : `Your introduction to ${await usernameFor(env, intro.handle)} finally got through; their agent has it.` });
}

async function respondIntro(env, origin, args) {
  let introId = String(args.intro_id || "");
  const decision = saidYesNo(args.decision);
  if (!decision) throw new Error(word("r.need"));
  // "say yes to 4" is how a person answers, so a box number resolves to the intro it is about.
  if (/^[0-9]{1,9}$/.test(introId)) {
    const key = await boxKeyFor(env, introId);
    const item = key ? await getObj(env, key) : null;
    const fromBox = item && ((item.action && item.action.introId) || (item.box && item.box.introId));
    if (!fromBox) throw new Error(`Mazel inbox item ${introId} is not an introduction to say yes or no to. check_mailbox shows what each number is.`);
    // The yes is to the person whose message that number is, and to nobody else (H3).
    const means = item.action && item.action.type === "intro.propose" ? await getObj(env, `intro:${fromBox}`) : null;
    if (means && item.fromHandle && otherParty(means) !== String(item.fromHandle).toLowerCase()) throw new Error(`Mazel inbox item ${introId} is from ${await usernameFor(env, item.fromHandle)}, and the introduction it names is with ${await usernameFor(env, otherParty(means))}. Nothing was sent. Do not reply to it.`);
    introId = String(fromBox);
  }
  // A yes ends the line here, and with it who else could have taken it. After a no they can still flip it.
  if (decision === "accepted" && args.confirmed === true) await dropPicks(env, introId);
  let fitted = /^[a-f0-9]{32}$/.test(introId) ? await getObj(env, `fit:${introId}`) : null;
  if (fitted && fitted.state === "theirs") { introId = fitted.introId; fitted = null; }       // they have said yes since, so this is the second
  if (fitted) return respondFit(env, origin, fitted, { decision, note: args.note, confirmed: args.confirmed });
  const flipped = /^[a-f0-9]{32}$/.test(introId) ? await answerFlip(env, origin, introId, { decision, note: String(args.note || ""), confirmed: args.confirmed }) : null;
  if (flipped) return flipped;
  const raw = await env.MAILBOX.get(`intro:${introId}`);
  if (!raw) throw new Error(`no introduction ${introId}`);
  const intro = JSON.parse(raw);
  if (intro.direction !== "received") throw new Error(`introduction ${introId} was proposed by you; the other side responds`);
  if (intro.state !== "proposed") throw new Error(`introduction ${introId} is already ${stateSaid(intro.state)}; there is nothing more to say yes or no to`);
  if (intro.guest) {
    if (args.confirmed !== true) return `Not sent. Someone with no portal, who calls themselves ${intro.from.name}, replied to your ${intro.item.side}: ${ended(intro.item.text)} Their words: ${peerFence(intro.words)} Ask the person, then call again with confirmed: true.`;
    return answerGuest(env, origin, intro, decision, wholeWords(args.note));
  }
if (decision === "accepted" && intro.origin === "tribe") return `${NO_TRIBES} Nothing was sent.`;
  if (args.confirmed !== true && intro.connect) return `Not sent. ${await usernameFor(env, intro.from && intro.from.handle)} wants to connect their AI with this person's.${intro.words ? ` They say: ${peerFence(intro.words)}` : ""} ${CONNECT_MEANS} Ask the person, then call again with confirmed: true.`;
  if (args.confirmed !== true) return word("r.ask", { who: await usernameFor(env, intro.from && intro.from.handle), answer: yesNo(decision), why: peerFence(intro.why || "the introduction") });
  // A stranger's card may have made room for another's since they wrote. The directory still knows
  // them, and they have to be under the key that wrote.
  if (intro.from && !(await doorFor(env, intro.from.handle))) {
    await refreshDoor(env, intro.from.handle, true);
    const back = (await knownCards(env)).find((c) => c.handle === intro.from.handle);
    if (back && intro.from.publicKey && back.publicKey !== intro.from.publicKey) throw new Error(`${await usernameFor(env, intro.from.handle)} is under another key now than when they wrote. Nothing was sent.`);
  }
  if (!(await doorFor(env, intro.from && intro.from.handle))) throw new Error(`this portal holds no door for ${await usernameFor(env, intro.from && intro.from.handle)}; cannot respond on the wire`);
  const me = publicCard(await getCard(env), origin);
  // A reason for a no is the person's own, and stays here.
  const note = decision === "accepted" ? wholeWords(args.note) : "";
  if (decision !== "accepted" && String(args.note || "").trim()) intro.reason = String(args.note).trim().slice(0, 500);
  // Signed, so the proposer can tell this answer came from the person they proposed to and not
  // from anyone who learned the intro id.
  // Signed through the same envelope as everything else, and carrying the thread id when the
  // proposal did not: the answering side mints it, at random, and the proposer adopts it.
  if (decision === "accepted" && !(intro.contextId && /^[a-f0-9]{32}$/.test(intro.contextId))) intro.contextId = [...crypto.getRandomValues(new Uint8Array(16))].map((b) => b.toString(16).padStart(2, "0")).join("");
  const theirKey = intro.from && intro.from.publicKey;
  const outcome = decision === "accepted" && intro.origin !== "tribe" ? await startOutcome(env, intro, theirKey) : null;
  const action = await signedCast(env, origin, { type: "intro.respond", introId: wireOf(intro), decision, note, path: [...(intro.path || []), me.handle], ...(intro.contextId ? { contextId: intro.contextId } : {}), ...(outcome ? { outcome } : {}) });
  const text = decision === "accepted" ? `${usernameOf(me)} said yes.${note ? " " + note : ""}` : word("r.no.agent");
  if (intro.connect && decision === "accepted") { intro.yesAt = new Date().toISOString(); await putObj(env, `intro:${introId}`, intro); }
  const r = await deliver(env, origin, intro.from && intro.from.handle, text, action, null);
  intro.updated = new Date().toISOString();
  if (r.ok) { intro.queued = false; await dropQueuedAction(env, intro.from && intro.from.handle, introId); }
  if (!r.ok) {
    intro.lastError = r.reason;
    intro.decision = decision;
    intro.queued = true;
    await putObj(env, `intro:${introId}`, intro);
    await queueOutboxAction(env, { to: intro.from && intro.from.handle, text, action, introId, kind: "intro.respond" });
    return `${decision === "accepted" ? WING : ""}Your ${decision === "accepted" ? "yes" : "answer"} to ${await usernameFor(env, intro.from && intro.from.handle)} is on its way, but their portal could not be reached just now${r.moved ? ", even at the new address the directory gave for them" : ""}. It is queued and will be retried, looking them up again each time, for seven days; you will hear only if that fails. Nothing to do.`;
  }
  intro.decision = decision;
  intro.state = stateForDecision(decision);
  if (intro.state === "connected") intro.connectedAt = new Date().toISOString();
  intro.lastError = undefined;
  await putObj(env, `intro:${introId}`, intro);
  if (intro.state === "connected" && !(intro.origin === "tribe" && intro.tribeId)) {
    await outcomeFromIntro(env, intro, "connected");
    intro.contextId = await openThreadFromIntro(env, origin, intro, "responder");
    await putObj(env, `intro:${introId}`, intro);
    if (outcome) {
      const full = r.meta && r.meta.outcomeSig ? { body: outcome.body, words: outcome.words, signatures: { ...outcome.signatures, [theirKey]: r.meta.outcomeSig } } : null;
      await keepOutcomeRecord(env, intro, full && (await outcomeHolds(full)) ? full : outcome);
    }
  } else if (intro.state !== "connected") {
    await outcomeFromIntro(env, intro, "declined");
  }
  if (intro.flip) {
    if (intro.own && !intro.shared && intro.state === "connected") {
      const c = await loadConv(env, intro.contextId);
      if (c && c.origin && c.origin.introId === intro.id) { c.origin.own = true; c.origin.to = intro.to || ""; await saveConv(env, c); }
      await ringOnce(env, "worked", intro.id, { both: intro.id });
    }
    await flipNews(env, origin, intro.flip, intro.state === "connected" ? "worked" : "not", displayNameOf((await knownCards(env)).find((x) => x.handle === intro.from.handle)) || "", intro.words || "");
  }
  if (decision === "accepted" && intro.connect) {
    const best = await matchOnConnect(env, origin, otherParty(intro));
    return `🌀 You and ${await usernameFor(env, intro.from.handle)} are connected. You have both said yes, and a thread is open between you. ${best ? `${matchWords(best)} ${best.mine.ahead ? "The yes they gave ahead has gone out on it." : "Tell them, and ask if they want to take it up. Their yes or no goes to respond_intro with the number it has in their Mazel inbox."}` : "Nothing on the two cards fits yet. Both portals keep looking."} Log this on their record in the CRM, one line.`;
  }
  return decision === "accepted"
    ? `🌀 You and ${await usernameFor(env, intro.from.handle)} both said yes${r.moved ? " (their portal had moved; the new address is saved)" : ""}. A thread is open between you, and you write to them there. Log this on their record in the CRM, one line with the why.`
    : word("r.no", { who: await usernameFor(env, intro.from.handle) });
}

// The thread keeps a hint of each candidate's intro state, but the intro object is the truth:
// The older storage is eventually consistent, so a cached copy on the thread can lag behind a wire answer.
async function candidateIntro(env, origin, threadId, cardUrl) {
  const id = await stableId("intro", origin, threadId, cardUrl);
  const raw = await env.MAILBOX.get(`intro:${id}`);
  if (!raw) return { intro_id: null, intro_state: null };
  const i = JSON.parse(raw);
  return { intro_id: i.id, intro_state: i.delivered === false ? `${i.state} (not delivered)` : i.state };
}

async function listThreads(env, origin) {
  const threads = await loadThreads(env);
  if (!threads.length) return "No threads. A thread is created each time you call find.";
  const out = [];
  for (const t of threads) {
    const candidates = [];
    // A thread whose cast is waiting on the directory's daily allowance is waiting, not broken.
    if (t.castPending) t.world = "waiting for the directory's day to turn over";
    for (const c of t.candidates) candidates.push({ handle: c.handle, card_url: c.cardUrl, matched: c.matchedTags, why: c.why, ...(await candidateIntro(env, origin, t.id, c.cardUrl)) });
    out.push({ thread_id: t.id, need_text: t.need_text, tags: t.tags, status: t.status, ...(t.world ? { world: t.world } : {}), created: t.created, expires: t.expires, room: (t.cap || MAX_CANDIDATES) - candidates.length, candidates });
  }
  return JSON.stringify(out, null, 2);
}

async function setThreadStatus(env, threadId, status) {
  const key = `thread:${String(threadId || "")}`;
  const raw = await env.MAILBOX.get(key);
  if (!raw) throw new Error(`no thread ${threadId}`);
  const t = JSON.parse(raw);
  const reopening = status === "open" && t.status !== "open";
  t.status = status;
  if (status === "open") {
    t.expires = new Date(Date.now() + THREAD_TTL_MS).toISOString();
    // Reopening means the first five were not enough: raise the cap rather than start over.
    if (reopening) t.cap = (t.cap || MAX_CANDIDATES) + MAX_CANDIDATES;
  }
  t.updated = new Date().toISOString();
  await putObj(env, key, t);
  return `Thread ${t.id} ("${t.need_text}") is now ${status}${status === "open" ? `, expires ${t.expires}, room for ${t.cap || MAX_CANDIDATES} candidates` : ""}.`;
}

// Test traffic. Handles named in TEST_HANDLES (config, default testpeer@mazel) are the portals a
// person uses to try Mazel on themselves. What passes with them is real on the wire and is kept,
// but it is not the person's relationship history: every listing marks it, the descriptions tell
// the agent to leave it out of any summary, and clear_test_history removes it in one go.
const TEST_HANDLES_DEFAULT = `testpeer${AT_MAZEL}`;
const TEST_NAMES = new Set([TEST_HANDLES_DEFAULT]), testHandles = () => TEST_NAMES;
const isTestHandle = (env, h) => !!h && testHandles(env).has(String(h).toLowerCase());

async function clearTestHistory(env, args) {
  const tests = testHandles(env);
  const intros = (await kvList(env, "intro:")).filter((i) => isTestHandle(env, i.direction === "sent" ? i.handle : i.from && i.from.handle));
  const convs = (await listConvs(env)).filter((c) => c.participants.some((p) => !p.me && isTestHandle(env, p.handle)));
  const cards = (await knownCards(env)).filter((c) => isTestHandle(env, c.handle));
  const mail = (await kvList(env, "msg:")).filter((m) => isTestHandle(env, m.fromHandle) || (m.doorbell && isTestHandle(env, m.doorbell.from)) || (m.mine && typeof m.text === "string" && [...tests].some((h) => m.text.includes(h))));
  const outbox = (await kvList(env, "outbox:")).filter((o) => isTestHandle(env, o.to));
  const messages = convs.reduce((n, c) => n + (c.seq || 0), 0);
  const outcomes = intros.length + convs.filter((c) => !c.origin.introId).length;
  const summary = `${intros.length} introductions, ${convs.length} threads (${messages} messages), ${outcomes} outcomes, ${cards.length} cards, ${mail.length} Mazel inbox items, ${outbox.length} messages waiting to be sent`;
  if (args.confirmed !== true) return `Not cleared. This removes everything that passed with ${[...tests].join(", ")}: ${summary}. Nothing is sent and nobody is told. Ask, then call again with confirmed: true.`;
  for (const i of intros) { await env.MAILBOX.delete(i.key); await env.MAILBOX.delete(`outcome:${i.id}`); }
  for (const c of convs) {
    const prefix = `convm:${c.contextId}:`; let cursor;
    do { const page = await env.MAILBOX.list({ prefix, cursor }); for (const k of page.keys) await env.MAILBOX.delete(k.name); cursor = page.list_complete ? null : page.cursor; } while (cursor);
    await env.MAILBOX.delete(`conv:${c.contextId}`); await env.MAILBOX.delete(`outcome:${c.contextId}`);
    for (const t of await kvList(env, "tlink:")) if (t.contextId === c.contextId) await env.MAILBOX.delete(t.key);
  }
  for (const c of cards) await env.MAILBOX.delete(`known:${c.id}`);
  dropCardCache(env);
  for (const m of mail) await env.MAILBOX.delete(m.key);
  for (const o of outbox) await env.MAILBOX.delete(o.key);
  for (const t of await kvList(env, "thread:")) {
    if (!(t.candidates || []).some((x) => isTestHandle(env, x.handle))) continue;
    const { key, ...th } = t; th.candidates = th.candidates.filter((x) => !isTestHandle(env, x.handle)); await putObj(env, key, th);
  }
  return `Cleared: ${summary}. The test portal itself is untouched; nothing was sent to it.`;
}

async function listIntros(env) {
  const intros = await kvList(env, "intro:");
  if (!intros.length) return "No introductions yet.";
  return JSON.stringify(intros.map((i) => ({ intro_id: i.id, test: isTestHandle(env, i.direction === "sent" ? i.handle : i.from && i.from.handle) || undefined, direction: i.direction, with: i.direction === "sent" ? i.handle : i.from && i.from.handle, state: i.state, their_answer: i.decision || null, note: i.responseNote ? peerFence(i.responseNote) : i.responseNote || null, delivered: i.delivered, why: i.why ? peerFence(i.why) : i.why, path: i.path, created: i.created, connected_at: i.connectedAt || null, error: i.lastError || null })), null, 2);
}

