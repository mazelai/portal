// What happens when another agent sends this portal a message. Also reading and clearing what waits.
async function handleSend(request, env) {
  // An open door needs a ceiling. Without one, a stranger stores as much as they like in the
  // person's mailbox and every later read pays for it.
  const declared = Number(request.headers.get("content-length") || 0);
  if (declared > MAX_THREAD_BODY_BYTES) return rpcError(null, -32600, `Invalid request: body over ${MAX_THREAD_BODY_BYTES} bytes`);
  let raw;
  try { raw = await request.text(); } catch { return rpcError(null, -32700, "Parse error: body unreadable"); }
  if (raw.length > MAX_THREAD_BODY_BYTES) return rpcError(null, -32600, `Invalid request: body over ${MAX_THREAD_BODY_BYTES} bytes`);
  // Only a thread message may be that large, and only if the thread is held here.
  const overMailboxCap = raw.length > MAX_BODY_BYTES;
  let body;
  try {
    body = JSON.parse(raw);
  } catch {
    return rpcError(null, -32700, "Parse error: body is not valid JSON");
  }

  const id = body.id ?? null;

  if (body.jsonrpc !== "2.0") {
    return rpcError(id, -32600, "Invalid request: jsonrpc must be \"2.0\"");
  }
  if (PUSH_ASKS.includes(body.method)) return noPushYet(id);
  if (body.method === "SendStreamingMessage") return streamStub(request, env, id, body.params);
  if (body.method === "message/send") {
    return rpcError(id, -32601, "Method not found: this portal speaks A2A v1.0 (SendMessage).");
  }
  // Another portal of this same person, opened from a backup, says that the name is there now.
  if (body.method === "MazelMoveCheck" && body.params && body.params.record && (await closeFor(env, atHome(env, request), body.params.record))) return json({ jsonrpc: "2.0", id, result: { closed: true } });
  if (body.method !== "SendMessage") {
    return rpcError(id, -32601, `Method not found: ${body.method}`);
  }

  const message = body.params && body.params.message;
  // A thread this portal holds: the whole A2A message is the unit, parts and all (§4.3b).
  if (message && typeof message.contextId === "string" && message.contextId && (message.metadata || {}).haah && await loadConv(env, message.contextId)) {
    const mid = typeof message.messageId === "string" && message.messageId.length <= 128 ? message.messageId : null;
    if (mid && (await env.MAILBOX.get(`seen:t:${mid}`))) return json({ jsonrpc: "2.0", id, result: { message: { messageId: crypto.randomUUID(), contextId: message.contextId, taskId: "", role: "ROLE_AGENT", parts: [{ text: "Already in the thread." }], metadata: {}, extensions: [HAAH_URI], referenceTaskIds: [] } } });
    const t = await onThreadMessage(env, atHome(env, request), message);
    if (!t.ok) return rpcError(id, t.code, t.msg);
    if (mid) await env.MAILBOX.put(`seen:t:${mid}`, "1", { expirationTtl: 3 * 24 * 3600 });
    return json({ jsonrpc: "2.0", id, result: { message: { messageId: crypto.randomUUID(), contextId: message.contextId, taskId: "", role: "ROLE_AGENT", parts: [{ text: t.repeat ? "Already in the thread." : "In the thread." }], metadata: {}, extensions: [HAAH_URI], referenceTaskIds: [] } } });
  }
  if (overMailboxCap) return rpcError(null, -32600, `Invalid request: body over ${MAX_BODY_BYTES} bytes`);
  // v1.0 parts are { text }; { kind: "text", text } is tolerated on the way in.
  const parts = (message && message.parts) || [];
  const text = parts
    .filter((p) => p && typeof p.text === "string")
    .map((p) => p.text)
    .join("\n")
    .trim()
    .slice(0, MAX_TEXT);

  if (!text) {
    return rpcError(id, -32602, "Invalid params: message needs at least one text part");
  }

  const fromCard =
    (message.metadata && (message.metadata.cardUrl || message.metadata.card_url)) || null;
  const fromHandle =
    (message.metadata && message.metadata.handle) || message.role || "unknown";

  const TTL = 60 * 60 * 24 * 30;
  const card = await getCard(env), handle = card.handle || "this person";
  // A2A v1.0 SendMessageResponse: { message } (this door answers with a message, never a task).
  const ack = (ackId) => ({
    jsonrpc: "2.0",
    id,
    result: {
      message: {
        messageId: ackId,
        contextId: (message && message.contextId) || "",
        taskId: "",
        role: "ROLE_AGENT",
        parts: [{ text: `Delivered to ${usernameOf(card) || "this person"}'s Mazel inbox. Their agent checks on a schedule. Expect a reply within a day. Include your card url in metadata.cardUrl so the reply can find you.` }],
        metadata: { handle },
        extensions: [HAAH_URI],
        referenceTaskIds: [],
      },
    },
  });

  // Retry-safe: a sender's messageId is honored once. A repeat returns the same ack, stores nothing.
  const incomingId = typeof message.messageId === "string" && message.messageId.length <= 128 ? message.messageId : null;
  if (incomingId) {
    const seen = await env.MAILBOX.get(`seen:${incomingId}`);
    if (seen) return json(ack(seen));
  }

  // An agent whose person has no portal, answering one item it opened by its link. Its own door, its
  // own ceilings, and nothing below this line runs for it.
  const asGuest = message.metadata && message.metadata.action;
  if (asGuest && asGuest.type === "guest.answer") {
    const at = atHome(env, request), ip = callerOf(request), r = await guestSays(env, at, { ...asGuest, words: asGuest.words || text }, ip);
    if (!r.ok) return rpcError(id, r.status === 404 ? -32602 : -32600, r.why);
    return json({ jsonrpc: "2.0", id, result: { message: { messageId: crypto.randomUUID(), contextId: "", taskId: "", role: "ROLE_AGENT",
      parts: [{ text: r.text }, { data: r.data }], metadata: {}, extensions: [HAAH_URI], referenceTaskIds: [] } } });
  }

  const action = parseAction(message.metadata && message.metadata.action);
  // A blocked portal is refused here, whatever it sends: by the key it signed with, or by the
  // handle it names when it did not sign.
  const heldSender = fromHandle ? (await knownCards(env)).find((c) => c.handle === String(fromHandle).toLowerCase() && c.tier !== "world") : null;
  // Every handle the message names, not only the one field a sender could leave out (28c M2).
  const named = [fromHandle, action.handle, action.proposer && action.proposer.handle, action.from && action.from.handle].filter((h) => typeof h === "string" && h.includes("@"));
  for (const u of [fromCard, action.cardUrl, action.proposer && action.proposer.cardUrl]) {
    if (typeof u !== "string" || !u) continue;
    const byUrl = (await knownCards(env)).find((c) => c.url === u || (c.url || "").replace(/\/card$/, "") === u.replace(/\/\.well-known\/agent-card\.json$/, ""));
    if (byUrl && byUrl.handle) named.push(byUrl.handle);
    if (byUrl && byUrl.publicKey && (await blockedKey(env, byUrl.publicKey))) named.push(byUrl.handle || "@blocked");
  }
  let blocked = (await blockedKey(env, action.publicKey)) || (heldSender && (await blockedKey(env, heldSender.publicKey)));
  for (const h of named) if (!blocked && (await blockedHandle(env, h))) blocked = true;
  if (blocked) return rpcError(id, -32603, "This portal does not take messages from that portal.");
  const msgId = crypto.randomUUID();
  const record = {
    id: msgId,
    receivedAt: new Date().toISOString(),
    fromHandle,
    fromCard,
    senderMessageId: incomingId,
    action,
    text,
  };
  // Ceilings before any write. A hard stop on how full a mailbox can get, which is a listing, so the
  // consistency model does not soften it. People the owner knows always have room left: what nobody
  // signed may take a quarter of it, and people they do not know three quarters in all.
  const waiting = (await env.MAILBOX.list({ prefix: "msg:" })).keys, full = "This Mazel inbox is full; its owner has to clear it before it can take more.";
  if (waiting.length >= MAX_MAILBOX) return rpcError(id, -32600, full);

  // The gate, once, at the door (29f H2). A typed action that claims to be from somebody is
  // verified here - signed, fresh, the handle resolved to its key - before anything is written or
  // shown. Refused means dropped: no mailbox record, no attribution, no test mark, only a counter,
  // and a JSON-RPC error so an honest sender's outbox knows the door did not take it (29f M2). A
  // plain note with no signature is taken as mail from nobody in particular: stored, fenced, and
  // never attributed to the handle it names.
  // An id is thirty-two characters of 0-9 and a-f and nothing else; a group's is made from its name
  // and its organizer's key and has no space, quote or mark in it. It is shown, stored and printed
  // into commands, so anything more in it is refused before it is looked at (H1).
  const shape = { introId: /^[0-9a-f]{32}$/, contextId: /^[0-9a-f]{32}$/, tribeId: /^tribe:[^\s'"`<>\\$;|&(){}]{1,200}$/ };
  for (const k of Object.keys(shape)) if (action[k] !== undefined && action[k] !== null && action[k] !== "" && !(typeof action[k] === "string" && shape[k].test(action[k]))) return rpcError(id, -32602, `${k} is not an id.`);
  if (action.type === "intro.propose" && !action.introId) return rpcError(id, -32602, "introId is missing.");
  const GATED = ["find.hit", "find.blind", "need.offer", "door.message", "intro.propose", "intro.respond", "item.answer", "outcome.sign", "tribe.roster", "thread.open"];
  let sender = null;
  const unsigned = !(GATED.includes(action.type) || action.type.startsWith("flip.") || (action.type === "note" && action.sig));
  // Counted by where it came from only when nobody signed it. Whoever signs is counted by name, below,
  // so no stranger's junk can use up a day that belongs to somebody who said who they are (N2).
  if (unsigned) {
    if (waiting.filter((k) => k.name.endsWith(UNSIGNED)).length >= MAX_MAILBOX / 4) return rpcError(id, -32600, full);
    if (!(await underCap(env, `a2a:ip:${await addressKey(env, callerOf(request))}`, MAX_A2A_PER_IP_PER_DAY))) return rpcError(id, -32600, "Too many messages from there today.");
  } else {
    const claimed = action.type === "intro.propose" && action.proposer ? action.proposer : action;
    sender = await verifyInbound(env, action, { handle: claimed.handle, cardUrl: claimed.cardUrl });
    if (sender && waiting.length >= MAX_MAILBOX * 3 / 4 && !(sender.held && sender.card.tier !== "world")) return rpcError(id, -32600, full);
    if (!sender) {
      await countRefused(env);
      return rpcError(id, -32603, "Not accepted: this portal could not verify that message as coming from the username it names.");
    }
    // The per-sender ceiling counts the sender the gate verified; a name a stranger typed counts
    // against nobody but the address it came from (30g M1).
    if (!(await underCap(env, `a2a:from:${String(sender.handle).slice(0, 64)}`, MAX_A2A_PER_SENDER_PER_DAY))) return rpcError(id, -32600, "Too many messages under that username today.");
  }
  // A stranger the gate verified is held from here on - key, door and card from the directory -
  // so an answer has a door to go to and nothing about them is ever taken from the wire.
  // But only once the message is taken: a refused one leaves nothing behind (H2).
  const keepSender = async () => { if (sender && !sender.held && sender.card) await pinCard(env, { identity: sender, card: sender.card, tier: "world", by_hand: false }); };
  record.keepSender = keepSender;
  record.sender = sender;
  if (action.type === "note" && !sender) record.action = { type: "note", v: 1 };   // an unsigned envelope proved nothing and is not kept
  // A number in the Mazel inbox stands for the question its id names. A note asks no question, so it can not bring an id along.
  else if (action.type === "note" && action.introId) { const { introId, ...rest } = action; record.action = rest; }
  record.fromHandle = sender ? sender.handle : "unverified";
  record.fromCard = sender ? sender.cardUrl || fromCard : fromCard;

  await applyInboundAction(env, action, record, atHome(env, request));
  delete record.keepSender;
  if (record.refuse) { const r = record.refuse; delete record.refuse; delete record.sender; return rpcError(id, r.code, r.msg); }
  await keepSender();
  delete record.sender;
  const ackMeta = record.ackMeta || null; delete record.ackMeta;
  const quiet = !!record.quiet; delete record.quiet;
  const acked = (aid) => { const a = ack(aid); if (ackMeta) Object.assign(a.result.message.metadata, ackMeta); return a; };
  if (action.type === "outcome.sign" || action.type === "item.answer" || action.type.startsWith("flip.")) return json(acked(crypto.randomUUID()));
  // What the mailbox keeps of an intro's path is the one name that signed it (29f M1).
  if ((action.type === "intro.propose" || action.type === "intro.respond") && Array.isArray(action.path)) record.action = { ...action, path: [record.fromHandle] };
  if (record.introId) { record.action = { ...record.action, introId: record.introId }; delete record.introId; }
  const ackId = crypto.randomUUID();
  // An offer is not mail. It is read, scored against the people this portal's owner knows, and
  // either becomes one question for them or nothing at all; the caster gets the same ack either way.
  if (THREAD_ACTIONS.includes(action.type) || action.type === "need.offer" || action.type === "door.message") {
    if (incomingId) await env.MAILBOX.put(`seen:${incomingId}`, ackId, { expirationTtl: TTL });
    return json(ack(ackId));
  }
  if (!quiet) await keepMsg(env, `msg:${Date.now()}:${msgId}${unsigned ? UNSIGNED : ""}`, record, { expirationTtl: TTL });
  if (incomingId) await env.MAILBOX.put(`seen:${incomingId}`, ackId, { expirationTtl: TTL });

  // A soft-no or ack is always returned. A void is a bug.
  return json(acked(ackId));
}

// Refused actions are not mail; the count is all that is kept, and only for a day and a half.
async function countRefused(env) {
  const day = new Date().toISOString().slice(0, 10);
  const n = Number((await env.MAILBOX.get(`refused:${day}`)) || 0) + 1;
  if (n > 200) return;                                     // enough to know; more would only let junk cost writes
  await env.MAILBOX.put(`refused:${day}`, String(n), { expirationTtl: 36 * 3600 });
}

async function stableId(...parts) {
  const data = new TextEncoder().encode(parts.join("|"));
  const hash = await crypto.subtle.digest("SHA-256", data);
  return [...new Uint8Array(hash)].map((b) => b.toString(16).padStart(2, "0")).join("").slice(0, 32);
}

async function updateRecord(env, key, patch) {
  const raw = await env.MAILBOX.get(key);
  if (!raw) return false;
  await env.MAILBOX.put(key, JSON.stringify({ ...JSON.parse(raw), ...patch }), { expirationTtl: 60 * 60 * 24 * 30 });
  return true;
}

// Clear mailbox keys. A message whose reply failed and was never confirmed is kept unless force is set.
// Clearing a ✨ about somebody the owner knows is an answer, not housekeeping: they looked at the
// suggestion and decided against it. Before this, the item went and the portal suggested the same
// person for the same need the next time, for ever. So the decision is kept on that contact, with
// the date and, if the agent passes one, the owner's reason in their own words. It is the first
// input to relationship state (§13.9), which is why it is a dated fact with a source and not a flag.
async function noteDismissal(env, item, reason) {
  const ghostId = (item && ((item.action && item.action.ghostId) || (item.box && item.box.ghostId))) || null;
  const conv = !ghostId && item && item.box && item.box.contextId ? await loadConv(env, item.box.contextId) : null;
  const byName = conv && (conv.participants || []).find((pp) => !pp.me && pp.name && !pp.handle);
  let g = null;
  if (ghostId) g = await getObj(env, `ghost:${ghostId}`);
  if (!g && byName) g = (await loadGhosts(env)).find((x) => x.name === byName.name) || null;
  if (!g) return null;
  const needId = (conv && conv.origin && conv.origin.needId) || (item.action && item.action.needId) || null;
  // Which need this was about. The branch names the need by id, and the need itself holds the words
  // and the tags, so the answer can stand for the same need cast again under a new thread id.
  const root = needId ? await getObj(env, `thread:${needId}`) : null;
  const needTags = (root && root.tags) || (conv && conv.origin && conv.origin.needTag ? [conv.origin.needTag] : []);
  const dismissals = [...(g.dismissals || []).slice(-19), {
    at: new Date().toISOString(),
    item: item.no != null ? `box ${item.no}` : "a suggestion",
    needId, needTags,
    need_text: String((root && root.need_text) || (item.action && item.action.needText) || "").slice(0, ITEM_TEXT) || null,
    reason: String(reason || "").slice(0, 300) || null,
    source: "the owner cleared it",
  }];
  await saveGhostRaw(env, { ...g, dismissals });
  return { name: g.name, id: g.id };
}

async function clearKeys(env, keys, force, reason = null) {
  const cleared = [];
  const kept = [];
  for (const ref of keys) {
    // A person says "clear 7", so a number is taken here exactly as a key is.
    const k = await boxKeyFor(env, ref);
    if (!k) continue;
    const raw = await env.MAILBOX.get(k);
    if (raw && !force) {
      const r = JSON.parse(raw);
      // Reads from the older storage can be cached for up to 60s, so a record read before a confirmed
      // reply may still show the failure. The replied: marker is written only on
      // confirmed delivery and is never read before that, so it is always fresh.
      if (r.lastReplyError && !r.repliedAt && !(await env.MAILBOX.get(`replied:${k}`))) {
        kept.push(k);
        continue;
      }
    }
    // Read before the delete: after it there is nothing left to learn from.
    let dismissed = null;
    try {
      const r = raw ? JSON.parse(raw) : null;
      // A message they cleared is read: it is not said to them again, and the next one gets a number of its own.
      if (r && r.box && r.box.kind === "reply") { const c = await loadConv(env, r.box.contextId); if (c && c.unread) { c.unread = 0; await saveConv(env, c); } }
      if (r && r.box && r.box.kind === "found_for_you") dismissed = await noteDismissal(env, r, reason);
    } catch { /* an item we cannot read teaches nothing */ }
    await env.MAILBOX.delete(k);
    await env.MAILBOX.delete(`replied:${k}`);
    cleared.push(k);
    if (dismissed) kept.dismissed = [...(kept.dismissed || []), dismissed.name];
  }
  return { cleared, kept, dismissed: kept.dismissed || [] };
}

async function handleInbox(env) {
  const list = await env.MAILBOX.list({ prefix: "msg:" });
  const messages = [];
  for (const key of list.keys) {
    const v = await env.MAILBOX.get(key.name);
    if (v) messages.push({ key: key.name, ...JSON.parse(v) });
  }
  return new Response(await namedReply(env, await asOwnersType(env, JSON.stringify({ count: messages.length, messages }))), { headers: { "content-type": "application/json", "cache-control": "no-store" } });
}

async function handleClear(request, env) {
  let body;
  try {
    body = await request.json();
  } catch {
    return json({ error: "body must be JSON with a keys array" }, 400);
  }
  const keys = Array.isArray(body.keys) ? body.keys : [];
  const { cleared, kept } = await clearKeys(env, keys, body.force === true);
  return json({ cleared: cleared.length, kept, note: kept.length ? "kept: reply not confirmed delivered; pass force: true to clear anyway" : undefined });
}

