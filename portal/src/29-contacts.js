// Contacts, who have no portal yet: saving them, reading them, and the invitations that wait for a new day.
// ---------------------------------------------------------------------------
// Ghosts. A person the agent knows about from a witness who has no card yet: read out of the
// owner's own CRM, mail, calendar or a file of contacts, on the owner's side, and held here so the
// first cast has somewhere to land.
//
// This is other people's data, and it is the one thing in the portal that is. So it is structurally
// sealed rather than filtered at the call sites: ghosts are not known cards, they are never cast,
// never forwarded, never projected onto a card at any tier, and never named to anyone but the owner.
// A ghost can only ever produce an INVITE the owner sends themselves.
const GHOST_TTL = 60 * 60 * 24 * 365;

// Any number at once: the contacts are read one time, and a few are written at a time.
async function saveGhosts(env, people) {
  const key = people.some((g) => g.email) ? await contactHmac(env) : null, everyone = await heldGhosts(env), out = [];
  const at = new Map(everyone.map((g, i) => [g.id, i])), made = new Map();
  for (const g of people) {
    const one = await ghostFrom(env, g, everyone, key, made); made.set(one.id, one); out.push(one);
    // The next one in the same batch may be the same person.
    if (at.has(one.id)) everyone[at.get(one.id)] = one; else at.set(one.id, everyone.push(one) - 1);
  }
  const each = [...made.values()];
  try { for (let i = 0; i < each.length; i += 10) await Promise.all(each.slice(i, i + 10).map((g) => putPerson(env, `ghost:${g.id}`, g))); }
  catch (e) { dropGhostCache(env); throw e; }
  return out;
}
const saveGhost = async (env, g) => (await saveGhosts(env, [g]))[0];
async function ghostFrom(env, g, everyone, key, made) {
  // Who this is, without keeping an address. The key is a hash of the address under this portal's
  // own secret, so the same person is found again on a repeat save and a second address can be
  // attached to them; the id itself is derived from name and organisation, because an unkeyed hash
  // of an address is a lookup table anyone can build.
  const ekey = await contactKey(key, g.email);
  const byKey = ekey ? everyone.find((x) => (x.ekeys || []).includes(ekey)) : null;
  const wantName = String(g.name || "").slice(0, 120);
  const wantOrg = String(g.org || "").trim().toLowerCase().replace(/^https?:\/\//, "").replace(/\/.*$/, "").slice(0, 120);
  const wantWitnesses = kindsStored(g.witnesses);
  // A name is not an identity. Two people called the same thing with no organisation between them
  // are two people, and a file of contacts with no company column would have merged them and let the
  // later save replace the earlier one's tags. So a name match needs an organisation both sides
  // agree on, or a witness they share, and otherwise this is somebody new.
  const byName = everyone.find((x) => x.name === wantName && (
    (wantOrg && (x.org || "") === wantOrg) ||
    (!wantOrg && !(x.org || "") && wantWitnesses.some((w) => kindsStored(x.witnesses).includes(w)))
  ));
  const found = byKey || byName || null;
  // The id is derived from name and organisation, so two people with the same name and no
  // organisation would land on the same key and the second save would replace the first. When this
  // is not a person already held, the id has to be free; if it is taken, this is somebody else with
  // the same name and they get their own record.
  let id = found ? found.id : await stableId("ghost", `${String(g.name || "")}|${String(g.org || "")}`);
  if (!found) {
    const taken = new Set(everyone.map((x) => x.id));
    for (let n = 1; n < 50 && taken.has(id); n++) {
      id = await stableId("ghost", `${String(g.name || "")}|${String(g.org || "")}|${n}`);
    }
  }
  // Read again just before it is written, so an answer the owner gave a moment ago is not written over.
  const existingRaw = found && !made.has(id) ? await env.MAILBOX.get(`ghost:${id}`) : null;
  const existing = existingRaw ? JSON.parse(existingRaw) : (found || null);
  const ghost = {
    id,
    name: String(g.name || "").slice(0, 120),
    org: String(g.org || "").trim().toLowerCase().replace(/^https?:\/\//, "").replace(/\/.*$/, "").slice(0, 120),
    have: (Array.isArray(g.have) ? g.have : String(g.have || "").split(",")).map(normalizeTag).filter(Boolean).slice(0, MAX_TAGS),
    role: String(g.role || "").slice(0, 200),
    // The addresses this person is known by here, as keys and never as addresses.
    ekeys: [...new Set([...((existing && existing.ekeys) || []), ...(ekey ? [ekey] : [])])],
    // What a reader counted, per source, kept so the score can be recomputed when the weights
    // change rather than re-read from anybody's mailbox.
    facts: (() => {
      const prev = (existing && existing.facts) || {};
      const next = { ...prev };
      for (const k of EDGE_FACTS) if (g[k] !== undefined && g[k] !== null && g[k] !== "") next[k] = k === "best_stage" ? String(g[k]).slice(0, 40) : Math.max(0, Number(g[k]) || 0);
      return next;
    })(),
    // Evidence in, scores out: the portal decides what the facts are worth. An agent's own number
    // is still taken for now, and marked as its own rather than the portal's.
    ...(() => {
      const prev = (existing && existing.facts) || {};
      const facts = { ...prev };
      for (const k of EDGE_FACTS) if (g[k] !== undefined && g[k] !== null && g[k] !== "") facts[k] = k === "best_stage" ? String(g[k]).slice(0, 40) : Math.max(0, Number(g[k]) || 0);
      const given = Number(g.edge_score);
      const computed = edgeFrom(facts);
      const useGiven = Number.isFinite(given) && given > 0 && !Object.keys(facts).length;
      return { edge: {
        score: useGiven ? Math.max(0, Math.min(100, given)) : computed.score,
        signals: String(g.edge_signals || "").slice(0, 400) || computed.signals,
        agent_scored: useGiven || undefined,
        computedAt: new Date().toISOString(),
      } };
    })(),
    // What they are after, beside what they can give. Merged rather than replaced: a seeding pass
    // re-saves every person in every slice, and a need read from the CRM in March must not be
    // erased by a pass over the calendar in April that had nothing to say about it.
    ...(() => {
      const needs = mergeNeeds(existing && existing.needs, g.needs);
      return needs.length ? { needs } : {};
    })(),
    witnesses: [...new Set([...(existing ? existing.witnesses : []), ...wantWitnesses].map((w) => kindIn(w) || w))].slice(0, 8),
    tier: "tribe",
    // How warm this is, written when a reader sees it and read by nothing yet (decided 2026-10-06).
    // No message text is ever stored: only when something last went each way, how many of the
    // owner's own messages are unanswered, and what that looks like. A state the owner set is
    // never overwritten by one a reader inferred.
    last_inbound_at: g.last_inbound_at || (existing && existing.last_inbound_at) || null,
    last_outbound_at: g.last_outbound_at || (existing && existing.last_outbound_at) || null,
    unanswered_outbound: Number.isFinite(Number(g.unanswered_outbound)) ? Math.max(0, Number(g.unanswered_outbound)) : (existing && existing.unanswered_outbound) || 0,
    ...(() => {
      const ownerHeld = existing && existing.state_source === "owner";
      const fromOwner = g.state_source === "owner";
      // A state only the owner may set is dropped when anything else offers it.
      const offered = CONTACT_STATES.includes(g.state) ? g.state : null;
      const incoming = offered && OWNER_ONLY_STATES.includes(offered) && !fromOwner ? null : offered;
      if (ownerHeld && !fromOwner) return { state: existing.state, state_source: "owner", state_reason: existing.state_reason || null };
      if (!incoming) {
        // Nothing offered: work it out from the heat, which is the portal's job and not a reader's.
        const worked = stateFrom({ last_inbound_at: g.last_inbound_at || (existing && existing.last_inbound_at), last_outbound_at: g.last_outbound_at || (existing && existing.last_outbound_at), unanswered_outbound: g.unanswered_outbound !== undefined ? g.unanswered_outbound : (existing && existing.unanswered_outbound) });
        if (worked.state !== "unknown") return { state: worked.state, state_source: "inferred", state_reason: worked.reason };
        return { state: (existing && existing.state) || "unknown", state_source: (existing && existing.state_source) || null, state_reason: (existing && existing.state_reason) || null };
      }
      return { state: incoming, state_source: fromOwner ? "owner" : "inferred", state_reason: String(g.state_reason || "").slice(0, 200) || null };
    })(),
    ...(() => {
      const offered = String(g.tone || "").trim().toLowerCase();
      const tone = CONTACT_TONES.includes(offered) ? offered : null;
      if (!tone) return existing && existing.tone ? { tone: existing.tone, tone_reason: existing.tone_reason || null } : {};
      return { tone, tone_reason: String(g.tone_reason || "").slice(0, 200) || null };
    })(),
    // The owner's answers about this person, which a reader must never reset. A seeding pass
    // re-saves every person in every slice (§8.3b item 4), so a field left out here is a rule the
    // agent quietly undoes: never-ask stopped being permanent, a contact asked yesterday was asked
    // again today, and a contact two asks into silence came back into matching.
    ...(existing ? {
      asked: existing.asked,
      heard: existing.heard,
      lastAskedAt: existing.lastAskedAt,
      lastHeardAt: existing.lastHeardAt,
      ...(existing.neverAsk ? { neverAsk: existing.neverAsk, neverAskAt: existing.neverAskAt } : {}),
      ...((existing.dismissals || []).length ? { dismissals: existing.dismissals } : {}),
    } : {}),
    resolvedTo: existing ? existing.resolvedTo : null,
    // What this contact cost to earn, written once and read by nothing yet. It was one record for everybody, written
    // again with every save, and at some thousands of contacts it would have grown past what one record may hold.
    evidence: existing ? existing.evidence : evidenceOf({ source: wantWitnesses[0] || null, cost: g.evidence_cost }),
    firstSeen: existing ? existing.firstSeen : new Date().toISOString(),
    updated: new Date().toISOString(),
  };
  // Undefined fields would be dropped by JSON.stringify anyway; this keeps the record honest.
  for (const k of Object.keys(ghost)) if (ghost[k] === undefined) delete ghost[k];
  return ghost;
}

// A person's key here, and nowhere else. The secret is made on this portal the first time it is
// needed and never leaves it, so the key cannot be computed by anyone who has not got it: an
// unkeyed hash of an address is a lookup table anybody can build. The address itself is never
// stored, and the key never goes on a wire. All it does is find the same person again on a repeat
// save, and let a second address be attached to someone already here.
async function contactSecret(env) {
  const held = await env.MAILBOX.get("config:contact-key");
  if (held) return held;
  const made = [...crypto.getRandomValues(new Uint8Array(32))].map((b) => b.toString(16).padStart(2, "0")).join("");
  await env.MAILBOX.put("config:contact-key", made);
  return made;
}
const contactHmac = async (env) => crypto.subtle.importKey("raw", new TextEncoder().encode(await contactSecret(env)), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
async function contactKey(key, address) {
  const a = String(address || "").trim().toLowerCase();
  if (!a || !a.includes("@")) return null;
  const mac = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(a));
  return [...new Uint8Array(mac)].map((b) => b.toString(16).padStart(2, "0")).join("").slice(0, 32);
}

// The ones held in memory for this request. Only saveGhosts may change this list.
const heldGhosts = async (env) => {
  let all = GHOST_CACHE.get(env);
  if (!all) {
    all = (await kvList(env, "ghost:")).map((g) => { const { key, ...rest } = g; return rest; });
    GHOST_CACHE.set(env, all);
  }
  return all;
};
const loadGhosts = async (env) => {
  const all = await heldGhosts(env);
  return all.map((g) => ({ ...g, ...(g.needs ? { needs: g.needs.map((n) => ({ ...n })) } : {}) }));
};
// Write a contact back as it stands. saveGhost builds one from what a reader found; this one keeps
// what is already there and changes only the fields the owner's own answers set: asked, heard,
// lastAskedAt, neverAsk.
const saveGhostRaw = async (env, g) => { await putPerson(env, `ghost:${g.id}`, g); dropGhostCache(env); };

// The one thing a ghost ever produces: words the owner sends themselves, to someone whose name
// never left this portal.
// Nothing here rations invitations: the person decides who gets one, and one yes can cover a
// batch. This is a guard against a loop, not against the owner. Fifty in a day from one portal is
// not a person working through their contacts, it is something calling this in a cycle, and the
// portal is the only place that can see it happening. Asking twice for the same person and the
// same need is one invitation: redrafting words costs nothing. The count is a read and a write
// of one key, so two calls landing in the same instant can each miss the other; that is fine for
// what this is, since an agent calls this one at a time and a loop still trips it within a few.
const INVITE_MAX_PER_DAY = 50;
const INVITE_DAY_MS = 24 * 60 * 60 * 1000;
async function spendInvite(env, who, forWhat, { bucket = "invites", limit: fallback = INVITE_MAX_PER_DAY, what = "invitations", tool = "invite_text", verb = "drafted" } = {}) {
const n = Number(env.INVITE_MAX_PER_DAY ?? fallback);
  const limit = Number.isFinite(n) && n > 0 ? n : fallback;
  const now = Date.now();
  const raw = await env.MAILBOX.get(`config:${bucket}`);
  const used = (raw ? JSON.parse(raw) : []).filter((u) => now - Date.parse(u.at) < INVITE_DAY_MS);
  const key = `${who}:${forWhat}`;
  if (used.some((u) => u.key === key)) return { ok: true, used: used.length, repeat: true };
  if (used.length >= limit) {
    const Verb = verb[0].toUpperCase() + verb.slice(1);
    return { ok: false, used: used.length, message: `Not ${verb}. This portal has ${verb} ${used.length} ${what} in the last day, which is its ceiling. ` +
      `That ceiling exists to catch a loop, not to ration anything: if the person is genuinely working through their contacts, tell them what happened and try again tomorrow. ` +
      `If they are not, something is calling ${tool} in a cycle and should be stopped.` };
  }
  used.push({ key, at: new Date(now).toISOString() });
  await env.MAILBOX.put(`config:${bucket}`, JSON.stringify(used.slice(-limit * 2)));
  return { ok: true, used: used.length };
}

// The ceiling is a speed limit, not a refusal. Past it, the rest of what the person already said
// yes to waits here and the pulse releases it as the next day's room appears, oldest first. The
// approval is the one they already gave: nothing enters this queue that the person did not ask
// for. Untouched for a fortnight, it lapses - an invitation nobody released in two weeks is not
// one anybody still wants sent.
const QUEUE_LAPSE_MS = 14 * 24 * 60 * 60 * 1000;

async function enqueue(env, item) {
  const at = new Date().toISOString();
  const id = await stableId("queue", item.kind, item.who, item.forWhat);
  const existing = await env.MAILBOX.get(`queue:${id}`);
  if (existing) return { id, already: true };
  await putObj(env, `queue:${id}`, { id, ...item, at, tries: 0 });
  return { id, already: false };
}

async function loadQueue(env, { prune = true } = {}) {
  const now = Date.now();
  const live = [];
  let lapsed = 0;
  for (const q of await kvList(env, "queue:")) {
if (q.kind === "tribe") continue;
    if (now - Date.parse(q.at) > QUEUE_LAPSE_MS) {
      lapsed++;
      if (prune) await env.MAILBOX.delete(q.key);
      continue;
    }
    const { key, ...rest } = q;
    live.push(rest);
  }
  live.sort((a, b) => a.at.localeCompare(b.at));
  return Object.assign(live, { lapsed });
}

// Called by every pulse. Takes as much as today's ceiling allows, oldest first, and leaves the
// rest where it is. A released invitation lands in the mailbox as words the person sends: the
// portal has never sent one and does not start here.
async function releaseQueue(env, origin) {
  const queued = await loadQueue(env);
  const out = { released: 0, left: 0, lapsed: queued.lapsed };
  const me = publicCard(await getCard(env), origin);
  for (const q of queued) {
    let opts = { bucket: "invites", limit: INVITE_MAX_PER_DAY, what: "invitations", tool: "invite_text", verb: "drafted" };
    const spent = await spendInvite(env, q.who, q.forWhat, opts);
    if (!spent.ok) { out.left++; continue; }
    const raw = await env.MAILBOX.get(`ghost:${q.who}`);
    if (!raw) { await env.MAILBOX.delete(`queue:${q.id}`); continue; }   // forgotten since; nothing to send
    const g = JSON.parse(raw);
    let tribe = null, needText = "", matched = [];
    if (q.kind === "invite") {
      const t = JSON.parse((await env.MAILBOX.get(`thread:${String(q.forWhat).replace(/^thread:/, "")}`)) || "null");
      if (t) { needText = t.need_text; matched = (g.have || []).filter((h) => (t.tags || []).includes(h)); }
    }
    await keepMsg(env, `msg:${Date.now()}:${q.id}`, {
      id: q.id, mine: true, from: "your own portal",
      text: `The message you already said yes to, for ${g.name}${g.org ? ` (${g.org})` : ""}, is ready. Nothing has been sent: these are words for the person to send themselves.`,
      draft: inviteText(me, g, needText, matched, tribe),
      receivedAt: new Date().toISOString(),
    });
    await env.MAILBOX.delete(`queue:${q.id}`);
    out.released++;
  }
  return out;
}

