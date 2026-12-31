// Threads between two people: opening one after both say yes, sending, trying again, receiving.
// ---- opening ----
// Who writes first (§4.3b): the side with the need, which is the proposer, since the proposer is
// the side whose agent found the match. Routing returns with §12.3 item 11 and its own rule.

// Message one is the intro note (§4.5): the why, the need and what matched, the ask and its size,
// the path. Built on both portals from the same intro with the same id, so the two copies agree
// without anything crossing.
function introNoteParts(intro, proposerHandle, otherHandle) {
  const note = {
    why: intro.why || "", needText: intro.needText || "", needTags: intro.needTags || [], matchedTags: intro.matchedTags || [],
    ask: intro.ask && ASK_KINDS.includes(intro.ask.kind) ? { kind: intro.ask.kind, size: String(intro.ask.size || "").slice(0, 80) } : { kind: "other", size: "" },
    parties: [proposerHandle, otherHandle].filter(Boolean), path: intro.path || [], origin: introOrigin(intro),
  };
  const askLine = note.ask.kind === "question" ? `a question by message${note.ask.size ? ` (${note.ask.size})` : ""}`
    : note.ask.kind === "call" ? `a call${note.ask.size ? `, ${note.ask.size}` : ""}`
    : note.ask.kind === "intro_onward" ? "an introduction to somebody else" : note.ask.size || "to be decided";
  if (intro.connect) return [{ text: `Connected. You have both said yes.${intro.words ? ` In their words: ${intro.words}` : ""}` }, { data: { introNote: { ...note, connect: true } } }];
  if (intro.item) note.item = { id: intro.item.id, side: intro.item.side };
  if (intro.item) return [{ text: `${note.why}${intro.words ? ` In their words: ${intro.words}` : ""}` }, { data: { introNote: note } }];
  return [{ text: `${note.why}${note.needText ? ` Looking for: ${ended(note.needText)}` : ""} The ask: ${askLine}.` }, { data: { introNote: note } }];
}

async function openThreadFromIntro(env, origin, intro, side) {
  const counterpart = String((side === "proposer" ? intro.handle : intro.from && intro.from.handle) || "").toLowerCase();
  // The thread id was minted at random by whichever side spoke first about it - the proposer, or
  // the answer when the proposal carried none. Nothing here is derived from anything public.
  if (!(intro.contextId && /^[a-f0-9]{32}$/.test(intro.contextId))) throw new Error("this introduction carries no thread id, so there is nothing to open");
  // Two people who are connected have a thread already, and a match between them goes on in it.
  if (!intro.connect && intro.origin !== "tribe") {
    const c = (await knownCards(env)).find((x) => x.handle === counterpart);
    const home = isConnected(c) && (await kvList(env, "intro:")).find((i) => i.connect && i.state === "connected" && otherParty(i) === counterpart);
    const conv = home && (await loadConv(env, home.contextId));
    if (conv && conv.humans && conv.state !== "closed" && conv.state !== "lapsed" && !conv.blocked) {
      if (side === "proposer") { try { await sendInThread(env, origin, conv, [{ text: `You have both said yes to this. ${intro.why}${intro.words ? ` In their words: ${intro.words}` : ""}` }], { author: "agent" }); } catch { /* it is in both inboxes either way */ } }
      await recordOutcome(env, intro.id, "open", { contextId: conv.contextId, introId: intro.id });
      await boxItem(env, origin, "both_yes", conv, `You and ${counterpart} both said yes to a match. It goes on in the thread you have.`, { both: intro.id });
      return conv.contextId;
    }
  }
  const contextId = intro.contextId;
  const already = await loadConv(env, contextId);
  // A thread at that id that is not with this intro's counterpart is somebody else's, and the yes
  // never joins it.
  if (already && !already.participants.some((p) => !p.me && String(p.handle || "").toLowerCase() === counterpart)) throw new Error("that thread id is taken by a conversation with someone else");
  // On a received proposal the branch joined is one the proposer opened; a branch this portal
  // opened is joined only by this portal's own proposal about that need (29f H3).
  if (already && side !== "proposer" && String(already.firstWriter || "").toLowerCase() !== counterpart) throw new Error("that thread id names a conversation this portal opened, which a proposal from elsewhere cannot join");
  if (already && side === "proposer" && already.branch && !already.humans && already.origin && already.origin.needId && already.origin.needId !== intro.threadId) throw new Error("that thread id belongs to a different NEED");
  if (already) {
    if (already.branch && !already.humans) {
      // The people join the branch the agents opened, history and all.
      const me = (await getCard(env)).handle;
      already.humans = true; already.humansJoinedAt = new Date().toISOString(); already.origin.introId = intro.id; already.state = "open";
      already.pending = already.firstWriter === me
        ? { kind: "first_message", who: "me", hint: "Draft the first message for the person: two or three free slots from their calendar if a calendar tool is present, and the ask from the note above. They send it with one tap." }
        : { kind: "first_message", who: "them", hint: `${await usernameFor(env, already.firstWriter)} writes first.` };
      await saveConv(env, already);
      await recordOutcome(env, contextId, "connected", { introId: intro.id });
      // The 🌀 line names the one person whose yes this portal holds: the intro's counterpart (lock 12).
      await boxItem(env, origin, "both_yes", already, `Both said yes: you and ${counterpart} are in the thread.`, { both: intro.id });
          // The held-back words are released only by the portal that holds the need, into its own
      // branch, on a yes to the intro about that need and nothing else (29f H3).
      if (already.needTier === "matched-only" && already.firstWriter === me && side === "proposer" && already.origin.needId && already.origin.needId === intro.threadId) {
        const root = JSON.parse((await env.MAILBOX.get(`thread:${already.origin.needId}`)) || "null");
        if (root) { try { await sendInThread(env, origin, already, [{ text: `The need, now that you both said yes: ${root.need_text}` }, { data: { need: { needId: root.id, tier: "matched-only", text: root.need_text, tags: root.tags || [] } } }], { author: "agent" }); } catch { /* released on the next try */ } }
      }
    }
    return contextId;
  }
  const me = publicCard(await getCard(env), origin);
  const mine = { handle: me.handle, publicKey: (await getSigning(env)).pub, me: true };
  let other;
  if (side === "proposer") {
    const held = (await knownCards(env)).find((c) => c.handle === intro.handle) || {};
    other = { handle: intro.handle, publicKey: held.publicKey || null, me: false };
  } else {
    other = { handle: intro.from.handle, publicKey: intro.from.publicKey || null, me: false };
  }
  const proposerHandle = side === "proposer" ? me.handle : intro.from.handle;
  // Whoever holds the NEED writes first. Through a link to a NEED, that is the one who was answered.
  const needHandle = intro.item && intro.item.side === "NEED" ? (side === "proposer" ? other.handle : me.handle) : proposerHandle;
  const kind = introOrigin(intro) === "cast" ? "direct" : introOrigin(intro);
  // Two participants, and only two: the people whose yes each portal verifiably holds (29e H1).
  const participants = [mine, other];
  for (const p of participants) p.role = p.handle === needHandle ? "need" : "have";
  const conv = {
    contextId, participants, origin: { kind, introId: intro.id }, state: "open", blocked: false,
    firstWriter: needHandle, seq: 0, created: new Date().toISOString(),
    pending: null, timers: {},
  };
  // Message one, the same on both sides.
  const m1 = await buildMessage(env, contextId, introNoteParts(intro, proposerHandle, other.handle), { author: "agent", messageId: await stableId("m1", contextId) });
  m1.metadata.haah.from = proposerHandle;                  // the note is the proposing agent's, on both copies
  conv.seq = 1;
  await keep(env, seqKey(contextId, 1), { seq: 1, at: m1.metadata.haah.at, dir: proposerHandle === me.handle ? "out" : "in", message: m1 });
  conv.pending = intro.connect ? null : conv.firstWriter === me.handle
    ? { kind: "first_message", who: "me", hint: "Draft the first message for the person: two or three free slots from their calendar if a calendar tool is present, and the ask from message one. They send it with one tap." }
    : { kind: "first_message", who: "them", hint: `${await usernameFor(env, conv.firstWriter)} writes first.` };
  conv.humans = true; conv.humansJoinedAt = conv.created;
  await saveConv(env, conv);
  await recordOutcome(env, intro.id, "open", { contextId, introId: intro.id });
  await recordOutcome(env, contextId, "connected", { contextId, introId: intro.id });
  await boxItem(env, origin, "both_yes", conv, intro.connect ? `You and ${await usernameFor(env, other.handle)} are connected.` : `Both said yes: you and ${await usernameFor(env, other.handle)} are in the thread.`, { both: intro.id });
  return contextId;
}

// ---- sending ----
async function deliverThread(env, origin, p, message) {
  if (!p.handle) return { ok: false, reason: "no portal" };
  const rpc = await doorFor(env, p.handle);
  if (!rpc) return { ok: false, reason: `no door held for ${await usernameFor(env, p.handle)}` };
  let r = await postMessage(env, rpc, message);
  if (!r.ok && !r.refused && looksMoved(r)) { const fresh = await refreshDoor(env, p.handle); if (fresh && fresh !== rpc) r = await postMessage(env, fresh, message); }
  return r;
}
async function postMessage(env, rpc, message) {
  try {
    const res = await callOut(env, rpc, { method: "POST", headers: { "content-type": "application/json", accept: "application/json", "A2A-Version": A2A_VERSION },
      body: JSON.stringify({ jsonrpc: "2.0", id: message.messageId, method: "SendMessage", params: { message } }) });
    const raw = await res.text();
    if (!res.ok) return { ok: false, reason: `door returned HTTP ${res.status}: ${raw.slice(0, 200)}` };
    let body; try { body = JSON.parse(raw); } catch { return { ok: false, reason: "door returned something that is not JSON" }; }
    if (body.error) return { ok: false, reason: `door returned JSON-RPC error ${body.error.code}: ${body.error.message}`, refused: body.error.code === -32603 };
    return { ok: true };
  } catch (e) {
    return { ok: false, reason: `network error (${e.message})` };
  }
}

// Unreachable: the message waits in the outbox and the pulse retries with backoff for seven days,
// then the owner is told once. A door that refused it outright (blocked) is not retried.
async function queueOutbox(env, conv, p, message, reason) {
  const id = await stableId("outbox", conv.contextId, p.handle, message.messageId);
  const now = Date.now();
  await keep(env, `outbox:${id}`, { id, contextId: conv.contextId, to: p.handle, messageId: message.messageId, message, attempts: 1, firstAt: new Date(now).toISOString(), nextAt: new Date(now + OUTBOX_BACKOFF_MS[0]).toISOString(), lastReason: reason });
}
async function sweepOutbox(env, origin) {
  const out = { sent: 0, waiting: 0, gaveUp: 0 };
  const now = Date.now();
  // Replies and yeses before anything else that waits, and the longest waiting first.
  const first = (o) => (o.kind !== "action" || o.action.type === "intro.respond" ? 0 : 1);
  const due = (await kvList(env, "outbox:")).sort((a, b) => first(a) - first(b) || String(a.nextAt).localeCompare(String(b.nextAt)));
  for (const o of due) {
    if (Date.parse(o.nextAt) > now) { out.waiting++; continue; }
    if (!hasRoom(env, COST_DELIVER)) { out.waiting++; continue; }      // not tried, so not a failed try
    try {
    if (o.kind === "action") {
      // A fresh envelope each time: the receiver's gate refuses anything older than two days, and
      // a stale envelope it drops must never read as delivered here (29f M2).
      const { sig: _s, kid: _k, castAt: _c, handle: _h, publicKey: _p, cardUrl: _u, rpc: _r, v: _v, ...fields } = o.action;
      const action = o.action.sig ? await signedCast(env, origin, fields) : o.action;
      const r = await deliver(env, origin, o.to, o.text, action, null);
      if (r.ok) {
        await env.MAILBOX.delete(o.key); out.sent++;
        if (o.introId) await onQueuedIntroDelivered(env, origin, o.introId, action);
        continue;
      }
      // A door's "not accepted" (-32603: refused at the gate, or blocked) is an answer; a ceiling or a
      // full mailbox (-32600) is a wait, retried like an outage, never shown as a refusal (30g M1).
      const refusedOutright = /JSON-RPC error -32603/.test(String(r.reason || ""));
      if (now - Date.parse(o.firstAt) > OUTBOX_MAX_MS || refusedOutright) {
        await env.MAILBOX.delete(o.key); out.gaveUp++;
        if (o.quiet) continue;
        if (o.introId) { const i = JSON.parse((await env.MAILBOX.get(`intro:${o.introId}`)) || "null"); if (i) { i.queued = false; i.lastError = r.reason; await putObj(env, `intro:${o.introId}`, i); } }
        await keepMsg(env, `msg:${Date.now()}:${o.id}`, { id: o.id, mine: true, from: "your own portal", receivedAt: new Date().toISOString(),
          text: `Your ${o.what === "intro.respond" ? "yes or no to an introduction" : o.what === "intro.propose" ? "introduction" : "message"} for ${await usernameFor(env, o.to)} could not be delivered${refusedOutright ? `: their portal refused it (${r.reason})` : " in seven days of trying; their portal has been unreachable or full the whole time, and looking them up again found no new address"}. Nothing more will be tried unless you ask again.` });
        continue;
      }
      const { key, ...rest } = o;
      const attempts = rest.attempts + 1;
      await keep(env, key, { ...rest, attempts, lastReason: r.reason, nextAt: new Date(now + OUTBOX_BACKOFF_MS[Math.min(attempts - 1, OUTBOX_BACKOFF_MS.length - 1)]).toISOString() });
      out.waiting++;
      continue;
    }
    const conv = await loadConv(env, o.contextId);
    const p = conv && conv.participants.find((x) => x.handle === o.to);
    if (!conv || !p || conv.state === "closed") { await env.MAILBOX.delete(o.key); continue; }
    const r = await deliverThread(env, origin, p, o.message);
    if (r.ok) { await env.MAILBOX.delete(o.key); out.sent++; await markDelivered(env, conv, o.messageId, o.to); continue; }
    if (r.refused || now - Date.parse(o.firstAt) > OUTBOX_MAX_MS) {
      await env.MAILBOX.delete(o.key);
      out.gaveUp++;
      await keepMsg(env, `msg:${Date.now()}:${o.id}`, { id: o.id, mine: true, from: "your own portal", receivedAt: new Date().toISOString(),
        text: r.refused ? `${await usernameFor(env, o.to)}'s portal refused a message in your thread with them; they may have blocked it. Nothing more will be tried.`
          : `A message to ${await usernameFor(env, o.to)} could not be delivered in seven days of trying; their portal has been unreachable the whole time. It is still in your thread, marked undelivered. Reach them another way, or send it again when they are back.` });
      continue;
    }
    const { key, ...rest } = o;
    const attempts = rest.attempts + 1;
    await keep(env, key, { ...rest, attempts, lastReason: r.reason, nextAt: new Date(now + OUTBOX_BACKOFF_MS[Math.min(attempts - 1, OUTBOX_BACKOFF_MS.length - 1)]).toISOString() });
    out.waiting++;
    } catch (e) { out.broken = (out.broken || 0) + 1; console.error("outbox", o.key, e.message); }      // one bad record does not hold up the others
  }
  return out;
}
async function markDelivered(env, conv, messageId, to) {
  const { messages } = await readMessages(env, conv.contextId, { limit: 200 });
  const m = messages.find((x) => x.message.messageId === messageId);
  if (!m) return;
  m.delivered = { ...(m.delivered || {}), [to]: new Date().toISOString() };
  await keep(env, seqKey(conv.contextId, m.seq), m);
}

async function sendInThread(env, origin, conv, parts, { author = "human", permission = false } = {}) {
  if (conv.state === "closed") throw new Error("this thread is closed; nothing more can be sent in it");
  if (conv.state === "lapsed") throw new Error("this thread lapsed; a new introduction opens a new one");
  const message = await buildMessage(env, conv.contextId, parts, { author });
  const me = conv.participants.find((p) => p.me);
  conv.seq = (conv.seq || 0) + 1;
  const rec = { seq: conv.seq, at: message.metadata.haah.at, dir: "out", message, delivered: {}, ...(permission ? { permission: message.metadata.haah.at } : {}) };
  const results = {};
  for (const p of conv.participants) {
    if (p.me) continue;
    if (!p.handle) { results[p.name || "contact"] = "no portal - they read it by link"; continue; }
    const r = await deliverThread(env, origin, p, message);
    if (r.ok) { rec.delivered[p.handle] = new Date().toISOString(); results[p.handle] = "delivered"; }
    else { await queueOutbox(env, conv, p, message, r.reason); results[p.handle] = `queued (${r.reason}); retried with backoff for seven days`; }
  }
  await keep(env, seqKey(conv.contextId, conv.seq), rec);
  if (author === "human") {
    if (conv.state === "open") { conv.state = "sent"; conv.sentAt = message.metadata.haah.at; conv.pending = null; await recordOutcome(env, conv.origin.introId || conv.contextId, "sent"); }
    if (conv.state === "sent" && conv.lastHumanIn) { conv.state = "replied"; conv.repliedAt = message.metadata.haah.at; await recordOutcome(env, conv.origin.introId || conv.contextId, "replied"); }
    conv.lastHumanOut = message.metadata.haah.at;
    if (conv.pending && (conv.pending.kind === "followup" || conv.pending.kind === "first_message")) conv.pending = null;
  }
  await saveConv(env, conv);
  return { message, results, seq: conv.seq };
}

// ---- receiving ----
// The door hands a message here when its contextId names a thread this portal holds. Only a
// participant may write, and only over their own signature; a blocked portal is refused with an
// error the sender can read; a repeat of a messageId this portal has already stored is stored once.
// A block is a decision about a portal, not about one thread. Written by thread_block under the
// portal's key and its handle; read at the door before anything else, so a blocked portal's notes,
// proposals, needs and thread messages are all refused the same way.
const blockedKey = async (env, key) => !!key && !!(await env.MAILBOX.get(`blocked:${key}`));
const blockedHandle = async (env, h) => !!h && !!(await env.MAILBOX.get(`blocked:h:${String(h).toLowerCase()}`));

async function onThreadMessage(env, origin, message) {
  const conv = await loadConv(env, message.contextId);
  if (!conv) return { ok: false, code: -32001, msg: "no such thread here" };
  const h = message.metadata && message.metadata.haah;
  const from = conv.participants.find((p) => !p.me && p.handle === (h && h.from));
  if (!from) return { ok: false, code: -32003, msg: "not a participant in that thread" };
  const id = await verifyInboundMessage(env, message, from);
  if (!id) return { ok: false, code: -32003, msg: "not signed by that participant" };
  // The per-sender ceiling counts a sender the signature proved, never a name a message claimed (30g M1).
  if (!(await underCap(env, `a2a:from:${String(from.handle).slice(0, 64)}`, MAX_A2A_PER_SENDER_PER_DAY))) return { ok: false, code: -32600, msg: "Too many messages under that username today." };
  // A verified rotation moves the participant's key with it (30g M2).
  if (!from.publicKey || from.publicKey !== id.publicKey) { from.publicKey = id.publicKey; await saveConv(env, conv); }
  if (conv.blocked || (await blockedKey(env, from.publicKey)) || (await blockedHandle(env, from.handle))) return { ok: false, code: -32603, msg: "this thread does not take messages from that portal" };
  if (conv.state === "closed") return { ok: false, code: -32603, msg: "this thread is closed" };
  if (JSON.stringify(message).length > MAX_THREAD_BODY_BYTES) return { ok: false, code: -32600, msg: "that message is larger than a thread message may be" };
  const { messages } = await readMessages(env, conv.contextId, { limit: 200 });
  if (messages.some((m) => m.message.messageId === message.messageId)) return { ok: true, repeat: true };
  // Authorship is not the sender's to assert where this portal already knows the answer: in a
  // branch the people have not joined, everything is an agent talking to an agent.
  const author = h.author === "agent" || (conv.branch && !conv.humans) ? "agent" : "human";
  conv.seq = (conv.seq || 0) + 1;
  await keep(env, seqKey(conv.contextId, conv.seq), { seq: conv.seq, at: h.at || new Date().toISOString(), dir: "in", author, message });
  if (author === "human") {
    // Replied means two people have spoken: this portal's owner and the other.
    const prevFrom = conv.lastHumanInFrom;
    conv.lastHumanIn = h.at || new Date().toISOString();
    conv.lastHumanInFrom = from.handle;
    if (conv.state === "open") { conv.state = "sent"; conv.sentAt = conv.lastHumanIn; }
    if (conv.state === "sent" && (conv.lastHumanOut || (prevFrom && prevFrom !== from.handle))) { conv.state = "replied"; conv.repliedAt = conv.lastHumanIn; await recordOutcome(env, conv.origin.introId || conv.contextId, "replied"); }
    else if (conv.state === "sent" && !conv.lastHumanOut) { await recordOutcome(env, conv.origin.introId || conv.contextId, "sent"); }
    if (conv.pending && conv.pending.kind === "first_message" && conv.pending.who === "them") conv.pending = null;
    if (conv.pending && conv.pending.kind === "followup") conv.pending = null;
    conv.unread = (conv.unread || 0) + 1;
    await boxItem(env, origin, "reply", conv, `A reply from ${await usernameFor(env, from.handle)}.`, { collapse: conv.unread > 1 });
  } else {
    conv.unread = (conv.unread || 0) + 1;
  }
  await saveConv(env, conv);
  return { ok: true };
}

