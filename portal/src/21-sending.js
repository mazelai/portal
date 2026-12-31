// Sending to another portal, the limits of a day, and what a contact is worth to a NEED.
// ---------------------------------------------------------------------------
// Delivery. One path for every outbound message/send. Success = HTTP 2xx AND a
// JSON-RPC result. Message ids are stable per (target, reply-to, action, text).
// One place doors are read. A handle's door is the one on the card this portal holds for it - by
// hand, from a roster, or pinned at the door by the gate - and nowhere else. A door that has moved
// is looked up again through the directory (cardIdentity: the record's door, continuity checked)
// and stored through the one writer, then tried once more.
async function doorFor(env, handle) {
  const h = String(handle || "").toLowerCase();
  const c = h ? (await knownCards(env)).find((c) => c.handle === h) : null;
  return c && /^https:\/\//.test(String(c.rpc || "")) ? c.rpc : null;
}
async function refreshDoor(env, handle, wanted = false) {
  const id = await cardIdentity(env, null, handle);
  if (!id || !id.rpc) return null;
  const r = await pinCard(env, { identity: id, card: id.card, tier: "world", by_hand: false, wanted });
  return r.known ? r.known.rpc : null;
}
// The door said no in JSON-RPC: that is an answer, not an outage, and looking the handle up again
// will not change it. Anything else - a network error, a non-2xx, not JSON - may be a move.
const looksMoved = (r) => !r.ok && !/JSON-RPC error/.test(String(r.reason || ""));
async function deliver(env, origin, to, text, action, inReplyTo) {
  const rpc = await doorFor(env, to);
  if (!rpc) return { ok: false, messageId: null, reason: `no door held for ${to}`, moved: false };
  let r = await postTo(env, origin, rpc, text, action, inReplyTo);
  if (r.ok || !looksMoved(r)) return { ...r, moved: false };
  const fresh = await refreshDoor(env, to);
  if (!fresh || fresh === rpc) return { ...r, moved: false };
  r = await postTo(env, origin, fresh, text, action, inReplyTo);
  return { ...r, moved: true };
}
// The wire itself: one A2A SendMessage at an address. Only deliver() and the owner's own
// send_to_peer call it.
async function postTo(env, origin, rpc, text, action, inReplyTo) {
  if (!/^https:\/\//.test(rpc || "")) throw new Error("rpc must be https");
  const me = publicCard(await getCard(env), origin);
  const messageId = await stableId(origin, rpc, inReplyTo || "", JSON.stringify(action || {}), text);
  let res;
  try {
    res = await callOut(env, rpc, {
      method: "POST",
      headers: { "content-type": "application/json", accept: "application/json", "A2A-Version": A2A_VERSION },
      body: JSON.stringify({
        jsonrpc: "2.0",
        id: messageId,
        method: "SendMessage",
        params: {
          message: {
            messageId,
            contextId: "",
            taskId: "",
            role: "ROLE_USER",
            parts: [{ text }],
            metadata: { handle: me.handle, cardUrl: me.url, action: !action || (action.type === "note" && !action.sig) ? await signedCast(env, origin, { type: "note" }) : action },
            extensions: [HAAH_URI],
            referenceTaskIds: [],
          },
        },
      }),
    });
  } catch (e) {
    return { ok: false, messageId, reason: `network error (${e.message})` };
  }
  const raw = await res.text();
  if (!res.ok) return { ok: false, messageId, reason: `door returned HTTP ${res.status}: ${raw.slice(0, 300)}` };
  let body;
  try {
    body = JSON.parse(raw);
  } catch {
    return { ok: false, messageId, reason: `door returned HTTP ${res.status} but not JSON: ${raw.slice(0, 300)}` };
  }
  if (!body || body.jsonrpc !== "2.0") return { ok: false, messageId, reason: `door returned HTTP ${res.status} but not a JSON-RPC 2.0 reply` };
  if (body.error) return { ok: false, messageId, reason: `door returned JSON-RPC error ${body.error.code}: ${body.error.message}` };
  if (body.result === undefined || body.result === null) return { ok: false, messageId, reason: "door returned JSON-RPC reply with no result" };
  // v1.0: result is { message } or { task }. Either is an accepted send.
  const r = body.result.message || body.result.task || body.result;
  const parts = r.parts || (r.status && r.status.message && r.status.message.parts) || [];
  const ackText = parts.map((p) => p.text).filter(Boolean).join(" ");
  return { ok: true, messageId, ackText: (ackText || JSON.stringify(body.result)).slice(0, 500), meta: r.metadata && typeof r.metadata === "object" ? r.metadata : null };
}

// ---------------------------------------------------------------------------
// Crawl Stage 1: typed actions, known cards, threads, intros.
const ACTION_TYPES = ["note", "find.hit", "find.blind", "need.offer", "door.message", "intro.propose", "intro.respond", "item.answer", "outcome.sign", "tribe.roster", "thread.message", "thread.close", "thread.open"];
// What an unauthenticated door will do for strangers in a day. A find.request makes this portal
// send: one answer to the asker, and one forward to each known card. Without a ceiling, one remote
// caller turns a portal into a mailing list for whoever they point it at.
// What an open door will accept in a day, and how much of it the owner will ever have to read.
// A cap on one message's size bounded nothing about how many arrive; a stranger could fill a
// mailbox until the owner could no longer read or clear it.
const MAX_A2A_PER_IP_PER_DAY = 200;
const MAX_A2A_PER_SENDER_PER_DAY = 100;
const MAX_MAILBOX = 400;
const UNSIGNED = "-unsigned";            // on the key of what nobody signed, so it can be counted without reading it
const MAX_MAILBOX_READ = 100;

// The older storage is eventually consistent, so this counter is approximate inside the read-lag window: a burst
// arriving faster than the lag can overshoot. It is a cost ceiling, not an access control, and the
// hard stop that does hold is MAX_MAILBOX, which is checked against a listing rather than a counter.
// Is there room left, without taking any.
const roomUnder = async (env, what, cap) => Number((await env.MAILBOX.get(`cap:${what}:${new Date().toISOString().slice(0, 10)}`)) || 0) < cap;
async function underCap(env, what, cap) {
  const key = `cap:${what}:${new Date().toISOString().slice(0, 10)}`;
  // Where the storage can count in one step it does, so messages arriving together cannot all read
  // the same number (L4). The older storage cannot.
  const counted = env.MAILBOX.count ? await env.MAILBOX.count(key, cap, 60 * 60 * 36) : null;
  if (counted !== null) return counted;
  const n = Number((await env.MAILBOX.get(key)) || 0);
  if (n >= cap) return false;
  await env.MAILBOX.put(key, String(n + 1), { expirationTtl: 60 * 60 * 36 });
  return true;
}
// How old a signed cast may be before it is treated as a replay rather than news. Generous enough
// for a slow hop, short enough that a captured cast is not a permanent bearer object.
const CAST_FRESH_MS = 1000 * 60 * 60 * 24 * 2;
const fresh = (at) => {
  const t = Date.parse(at || "");
  if (!Number.isFinite(t)) return false;
  const age = Date.now() - t;
  return age > -60000 && age < CAST_FRESH_MS;   // small tolerance for clock skew, no future-dating
};
const MAX_TEXT = 4000;
// Mazel's own open door. The handle is a deploy variable and never a literal in here: a portal is
// shipped to everyone and no person's address belongs in a file strangers install. The installer
// sets FEEDBACK_HANDLE; a portal without one simply has no feedback door, and says so.
const FEEDBACK_HANDLE_DEFAULT = `feedback${AT_MAZEL}`;
const FEEDBACK_NEED = "mazel-product-feedback";

// What a person can say to their own agent. One list, because a portal nobody knows how to talk to
// is a portal nobody talks to. Said once when the card is written, and again whenever they ask.
const YOU_CAN_SAY = [
  '"show my mazel card"',
  '"mazel, I need ..."',
  '"mazel, brain dump"',
  '"connect my AI with ..."',
  '"change something on my mazel card"',
  '"check my mazel"',
  '"give product feedback to mazel"',
];
const youCanSay = () => ({
  say_this_once: "Tell them, as a short list and nothing more, that from now on they can say:",
  lines: YOU_CAN_SAY,
  then: "Then stop. Do not explain the list, do not add to it, and do not repeat it unless they ask.",
});

// Does this portal's own directory record name this portal's own key? After a reinstall it does
// not: the old portal's key is still there, no signed chain leads from it to the new one, and every
// peer that looks the owner up refuses their card. Nothing about identity changes here; the owner
// is simply told, because the alternative is being invisible and not knowing.
async function keyMismatch(env) {
  const card = await getCard(env);
  if (!card.handle) return null;
  let rec = null;
  try { rec = await resolveHandle(env, card.handle); } catch { return null; }
  if (!rec || !rec.publicKey) return null;
  const mine = (await getSigning(env)).pub;
  if (rec.publicKey === mine) return null;
  return { handle: card.handle, theirs: String(rec.publicKey).slice(0, 12), mine: String(mine).slice(0, 12) };
}
const mismatchWords = (m) =>
  `The Mazel directory still holds a different key for ${usernameOf(m)} than this portal's own, so other people's agents will refuse your card and nobody will tell you why. ` +
  `This happens when a username has been used by an earlier portal. If that earlier portal was yours and you still have its recovery code, say so and the username comes back to this portal on the spot: recover_handle with the code. ` +
  `Otherwise: open this portal again under a username nobody has used, which cannot go wrong, or ask Mazel to clear the old record for ${usernameOf(m)} and then run the portal's timer (more_tools, name timer). ` +
  `Nothing else about your portal is affected, and nothing you have said to anyone is lost.`;
const MAX_BODY_BYTES = 32 * 1024;

// A rolling daily counter in the older storage, self-expiring. Approximate under concurrency, which is fine:
// it exists to bound cost, not to be exact.

const TIERS = ["inner", "tribe", "world"];
// An introduction is proposed (the proposer said yes by sending it), then connected (the other side
// said yes too, computed from the wire answer by both portals, never inferred) or declined.
const DECISIONS = ["accepted", "declined"];
// A person says yes or no. The words inside the messages stay, so older portals keep working.
const saidYesNo = (v) => ({ yes: "accepted", accepted: "accepted", no: "declined", declined: "declined" })[String(v || "").trim().toLowerCase()] || null, yesNo = (d) => (d === "accepted" ? "yes" : "no");
const stateForDecision = (d) => (d === "accepted" ? "connected" : "declined");
const THREAD_TTL_MS = 30 * 24 * 60 * 60 * 1000;
const MAX_CANDIDATES = 5, INVITES_AT_ONCE = 5;

// What a have, a contact or a need is worth, and what it cost to earn. Written when the thing is
// first stored and never read by anything yet (decided 2026-10-06): the fields exist so ranking can
// be tuned later with no migration. One document rather than a field on each record, because a
// have lives in the memory file as markdown and could not carry one.
const EVIDENCE_KEY = "config:evidence";
const EVIDENCE_COSTS = ["meeting", "deal", "reply", "connection"];
const evidenceOf = (over = {}) => ({
  date: new Date().toISOString(),          // when this was first seen
  source: over.source || null,             // where it was read, as a kind of tool, or typed
  cost: EVIDENCE_COSTS.includes(over.cost) ? over.cost : null,   // what it cost to earn
  matched: 0,                              // times it has answered a need
  yes: 0,                                  // times that ended in a yes
  passed: 0,                               // times it was passed over
  outcome: null,                           // the last outcome recorded against it
});
async function noteEvidence(env, kind, id, over = {}) {
  let doc = {};
  try { doc = JSON.parse(await env.MAILBOX.get(EVIDENCE_KEY)) || {}; } catch { doc = {}; }
  let first = false;
  for (const [one, what] of Array.isArray(id) ? id : [[id, over]]) {
    const key = `${kind}:${one}`;
    if (doc[key]) continue;                // first sighting only; later ones do not reset the count
    doc[key] = evidenceOf(what); first = true;
  }
  if (first) await env.MAILBOX.put(EVIDENCE_KEY, JSON.stringify(doc));
}

// ---------------------------------------------------------------------------
// The offer (decided 2026-10-06). A need is offered to the cards this portal holds, one hop, signed
// by the caster and verified at the door like everything else. It is not gossip: there is no path,
// no hop count, and a receiver never passes it on, so nothing on the wire is a claim about anybody
// but the signer.
//
// What it is for, with invented people: Nadia does not do revenue cycle, but she knows Tomas, who
// does. Without this the need never reaches Nadia at all, because a need travels only to a card that
// itself fits. With it, the need reaches her, is scored against the people she already knows, and
// becomes one question for her. Tomas's name does not leave her portal, and the caster is told
// nothing unless Nadia says yes.
//
// Tier decides what travels (§3.6): a public need travels as its words, a matched-only need as its
// fingerprint and matched tags and is scored that way, and a directed need goes to one person.
// A person you know is not a queue. Three rules stand between a match and a question, and all
// three are about the contact rather than the need (decided 2026-10-06).
// What a relationship looks like from the outside, and nothing about whether it was any good.
// Nothing here says a relationship ended or went badly, because a portal cannot know that and
// a person should never read it about someone they know. "cooled" is the owner's own word for a
// thing that has gone quiet on both sides; a reader may never infer it.
// Evidence in, scores out. A reader hands over what it counted from one source; the portal decides
// what that is worth, in one place, so two agents reading the same mailbox cannot disagree about a
// person. The funnel of §8.2 sets the weights: met beats dealt beats wrote beats connected, and a
// small meeting beats a large one, because five people in a room is a relationship and fifty is a
// conference.
// The bar an arriving need has to clear against a contact. Before this it was: score two or more
// and one matched tag, where a single word shared between a need tag and a contact tag scored two.
// So "clinic-revenue" matched "revenue-cycle" on the word revenue, and with hundreds of contacts a
// need about clients or partners matched half of them. Now a word is worth what it is worth here:
// a word this portal's own contacts share is worth nothing, a rare one carries the match, and an
// exact tag outweighs any of it.
const MAX_CONTACTS_PER_CALL = 50, CONTACTS_PER_PAGE = 50;
const CONTACT_HITS_PER_NEED_DEFAULT = 3;
const contactHits = (env) => {
  const set = env && env.CONTACT_HITS_PER_NEED;
  const n = set === undefined || set === null || String(set).trim() === "" ? CONTACT_HITS_PER_NEED_DEFAULT : Number(set);
  return Number.isFinite(n) && n > 0 ? n : CONTACT_HITS_PER_NEED_DEFAULT;
};
// How ordinary a word is among the people this portal holds. A word in a fifth of them says nothing
// about anyone. Counted from the portal's own contacts, so it fits whoever the owner actually knows.
async function contactWordShare(env, ghosts) {
  const all = ghosts || await loadGhosts(env);
  const seen = new Map();
  for (const g of all) {
    const ws = new Set([...(g.have || []).flatMap(words), ...words(g.role || "")]);
    for (const w of ws) seen.set(w, (seen.get(w) || 0) + 1);
  }
  const total = Math.max(1, all.length);
  return { share: (w) => (seen.get(w) || 0) / total, total };
}
// Has the owner already decided against this person for this need? Matched by the need's id when
// there is one, and otherwise by its tags, because the same need cast again is a new thread with a
// new id and the answer should still stand.
function dismissedFor(g, needTags, needText) {
  const list = g.dismissals || [];
  if (!list.length) return false;
  const tags = new Set((needTags || []).map((t) => String(t).toLowerCase()));
  return list.some((d) => {
    if (d.needTags && d.needTags.some((t) => tags.has(String(t).toLowerCase()))) return true;
    if (d.need_text && needText && String(d.need_text).toLowerCase() === String(needText).toLowerCase()) return true;
    return false;
  });
}

// What a contact is known to need. A have is what they can give; a need is what they are after, and
// until now a record could hold only the first, so a portal holding both halves of a match could not
// see it. Two kinds, because they behave differently in a why: a goal is something they are trying
// to do, an ask is something they have asked for out loud.
const NEED_KINDS = ["goal", "ask"];
// A need's own status word. Deliberately not the relationship `state` vocabulary: a need is open,
// filled or dropped, and a person is active or quiet, and reusing one word for both would mean a
// filled need looked like a cooled friendship.
const NEED_STATUSES = ["open", "filled", "dropped"];
const MAX_NEEDS_PER_CONTACT = 8;
// One need, as it is kept. Record-only: the words are the source's, the source is named, and the
// date is when the source said it, not when this ran.
function cleanNeed(n) {
  if (!n || typeof n !== "object") return null;
  const kind = NEED_KINDS.includes(String(n.kind || "").toLowerCase()) ? String(n.kind).toLowerCase() : null;
  const tags = (Array.isArray(n.tags) ? n.tags : String(n.tags || n.tag || "").split(",")).map(normalizeTag).filter(Boolean).slice(0, MAX_TAGS);
  const wordsOf = String(n.need || n.words || n.text || "").slice(0, 200);
  if (!kind || (!tags.length && !wordsOf)) return null;
  const status = NEED_STATUSES.includes(String(n.status || "").toLowerCase()) ? String(n.status).toLowerCase() : "open";
  const date = String(n.date || "").slice(0, 32) || null;
  return {
    kind, tags, need: wordsOf,
    source: n.source ? kindIn(n.source) || "other" : null,
    date, status,
    // Who decided this. The owner's own words are never overwritten or dropped by a reader, the
    // same rule the relationship state has had since 2026-10-06.
    ...(String(n.set_by || "").toLowerCase() === "owner" ? { set_by: "owner" } : {}),
    at: new Date().toISOString(),
  };
}
// Which need this is. The same need read twice from two sources is one need, so they key on kind
// plus tags; a need with no tags keys on its words.
const needKey = (n) => `${n.kind}|${(n.tags || []).slice().sort().join(",") || String(n.need || "").toLowerCase().slice(0, 60)}`;
// What a contact's needs are after a save. A need already on file is kept unless this write has
// something to say about it, and a need the owner set in words is never changed by a reader.
function mergeNeeds(existing, incoming) {
  const out = new Map();
  for (const n of existing || []) if (n && n.kind) out.set(needKey(n), n);
  for (const raw of Array.isArray(incoming) ? incoming : (incoming ? [incoming] : [])) {
    const n = cleanNeed(raw);
    if (!n) continue;
    const had = out.get(needKey(n));
    if (had && had.set_by === "owner" && n.set_by !== "owner") continue;
    out.set(needKey(n), had ? { ...had, ...n, at: had.at, changedAt: new Date().toISOString() } : n);
  }
  // Oldest first, so a long-standing goal is not pushed out by today's reading.
  return [...out.values()].slice(0, MAX_NEEDS_PER_CONTACT);
}
// The needs worth matching: dropped and filled ones are history, not work.
const openNeeds = (g) => (g.needs || []).filter((n) => n.status === "open");

// What one contact is worth against one need: two for a tag they actually carry, one for each
// uncommon word they share with it, nothing for a common one. One is the bar.
const CONTACT_FIT_BAR = 1;
const wordsOn = (g) => new Set([...(g.have || []).flatMap(words), ...words(g.role || "")]);
function contactFit(g, needTags, needWords, share) {
  const theirs = g.words || wordsOn(g);
  let fit = 0;
  const matched = [];
  for (const t of g.have || []) {
    if (needTags.includes(t)) { fit += 2; matched.push(t); }
  }
  const needsWords = new Set([...needTags.flatMap(words), ...needWords]);
  for (const w of needsWords) {
    if (!theirs.has(w)) continue;
    if (matched.some((t) => words(t).includes(w))) continue;        // already counted as a tag
    if (COMMON_CONTACT_WORDS.has(w) || share.share(w) >= 0.2) continue;   // a word everyone here shares
    fit += 1;
    const tag = (g.have || []).find((t) => words(t).includes(w));
    if (tag && !matched.includes(tag)) matched.push(tag);
  }
  return { fit, matched };
}

const EDGE_FACTS = ["meetings", "small_meetings", "threads_sent", "threads_replied", "deals", "best_stage", "referrer_count"];
const STAGE_WEIGHT = { won: 22, closed_won: 22, contract: 18, negotiation: 15, proposal: 12, qualified: 8, discovery: 5, lead: 2 };
function edgeFrom(f) {
  const n = (k) => Math.max(0, Number(f[k]) || 0);
  const small = Math.min(n("small_meetings"), 20), met = Math.min(n("meetings"), 40);
  const sent = n("threads_sent"), replied = Math.min(n("threads_replied"), sent || n("threads_replied"));
  const reciprocity = sent ? replied / sent : 0;
  const parts = [
    Math.min(34, small * 4 + Math.max(0, met - small) * 1.2),           // the bottom of the funnel: actually met
    Math.min(24, n("deals") * 8 + (STAGE_WEIGHT[String(f.best_stage || "").toLowerCase()] || 0)),
    Math.min(26, Math.min(replied, 30) * 1.4 + reciprocity * 10),       // wrote, and were written back to
    Math.min(10, n("referrer_count") * 5),                              // they send people
    Math.min(6, Math.min(sent, 30) * 0.2),                              // wrote at all
  ];
  const score = Math.round(Math.max(0, Math.min(100, parts.reduce((a, b) => a + b, 0))));
  const said = [];
  if (small) said.push(`${small} small ${small === 1 ? "meeting" : "meetings"}`);
  else if (met) said.push(`${met} ${met === 1 ? "meeting" : "meetings"}`);
  if (n("deals")) said.push(`${n("deals")} ${n("deals") === 1 ? "deal" : "deals"}${f.best_stage ? ` (${f.best_stage})` : ""}`);
  if (sent || replied) said.push(`${replied} of ${sent || replied} replied`);
  if (n("referrer_count")) said.push(`referred ${n("referrer_count")}`);
  return { score, signals: said.join(", ") };
}
// What the relationship looks like. Never a judgement, and never "cooled", which is the owner's.
function stateFrom(f, now = Date.now()) {
  const day = 86400000;
  const inAt = Date.parse(f.last_inbound_at || "") || 0;
  const outAt = Date.parse(f.last_outbound_at || "") || 0;
  const unanswered = Math.max(0, Number(f.unanswered_outbound) || 0);
  if (!inAt && !outAt) return { state: "unknown", reason: null };
  if (unanswered >= 2) return { state: "they_went_quiet", reason: `${unanswered} of your messages unanswered${outAt ? `, the last on ${new Date(outAt).toISOString().slice(0, 10)}` : ""}` };
  if (inAt && inAt > outAt && now - inAt > 30 * day) return { state: "owner_went_quiet", reason: `they wrote last, on ${new Date(inAt).toISOString().slice(0, 10)}` };
  if (Math.max(inAt, outAt) > now - 120 * day) return { state: "active", reason: null };
  return { state: "unknown", reason: null };
}

const CONTACT_STATES = ["active", "owner_went_quiet", "they_went_quiet", "cooled", "unknown"];
const OWNER_ONLY_STATES = ["cooled"];
// How a relationship sounds, as a reader may label it: warm or businesslike, and nothing cooler.
// A reader who has just read someone's mail must not be able to write down that a person is cold,
// difficult or done with, because the owner would read it about someone they know and it would be
// a machine's opinion of a friendship. Anything below businesslike is the owner's own word, which
// is "cooled" and lives in the state. One line of reason, and never any message text.
const CONTACT_TONES = ["warm", "businesslike"];
// The one thing that keeps a contact out: the owner marked them never ask. Nobody rests, and nobody drops out for not answering.
const contactHold = (g) => (g && g.neverAsk ? { kind: "never", why: `${g.name} is marked never-ask.` } : null);

const MAX_OFFERS_PER_NEED = 200;          // how many portals one need may ever be offered to
const MAX_OFFERS_PER_SENDER_PER_DAY = 20; // how many a portal will accept from one sender in a day
const OFFER_BATCH = 15;                   // in a person's own request, beside its search; the timer takes the rest. 40 until 2026-12-16, which with the search went over the free plan's fifty

