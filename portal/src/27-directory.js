// The directory: putting public lines there, searching it, the record of a username, and offering a NEED to people the owner knows.
// ---------------------------------------------------------------------------
// Fly: the cards this portal holds, and the directory (a §7.5 cache). Only PUBLIC needs ever leave the
// portal as words; a held one goes as buckets to the cards the person chose, and nowhere else.

async function signedCast(env, origin, extra) {
  const card = await getCard(env);
  const s = await getSigning(env);
  // castAt is inside the signature: without it a captured cast can be replayed forever, and a need
  // the person closed can be resurrected by anyone who kept a copy.
  return signPayload(env, { v: 1, handle: card.handle, publicKey: s.pub, cardUrl: `${origin}/.well-known/agent-card.json`, rpc: `${origin}/a2a`, castAt: new Date().toISOString(), ...extra });
}

async function directoryPost(env, path, body) {
  if (!directoryUrl(env)) return { ok: false, status: 0, body: { error: "this portal has no directory" } };
  // A portal takes its username, and says what is on its card, once it is settled where it runs.
  if (!(await HOST.settled(env))) return { ok: false, status: 0, body: { error: "this portal has not taken its username yet" } };
  try {
    const res = await callOut(env, `${directoryUrl(env)}${path}`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
    const j = await res.json().catch(() => ({}));
    return { ok: res.ok, status: res.status, body: j };
  } catch (e) {
    return { ok: false, status: 0, body: { error: e.message } };
  }
}

// The directory caps how much one key may cast in a day. That is not a failure of the need and the
// person should never see it as one: the cast stays pending on the thread and the next pulse
// after the cap resets tries it again. Everything else about the thread carries on.
const cappedByDirectory = (r) => !r.ok && /cast enough for one day/i.test(JSON.stringify(r.body || {}));

// A cast lives a week in the directory's cache, so re-casting one every half hour is 336 casts for a
// week of the same sentence: it spends the directory's daily allowance for that key, and each answer
// writes the need back to the older storage for a timestamp. A need is cast when it is new, when the directory's cap
// left it pending, or when the cached copy is close to lapsing - and otherwise not at all.
const CAST_RECAST_AFTER_MS = 6 * 24 * 60 * 60 * 1000;
const needsCasting = (thread, origin) => thread.castPending || (thread.castFrom && thread.castFrom !== origin) || !thread.lastCastAt || Date.now() - Date.parse(thread.lastCastAt) >= CAST_RECAST_AFTER_MS;
// The sentence of a NEED leaves this portal in three ways: told to the directory, put in a search of it,
// and sent to other portals. Each of them asks here first: guard one, and nothing else.
async function unsayable(env, thread, said = null) {
  const timer = env.CALLS && env.CALLS.timer;
  const knows = (timer && !said && env.CALLS.knows) || (await guardKnows(env, said || {}));
  if (timer && !said) env.CALLS.knows = knows;
  const t = String(thread.need_text || "");
  const g = guardText(t, knows), tags = (thread.tags || []).join(" ").replace(/-/g, " ");
  const named = [...new Set([...g.out, ...maybeIn(knows.no, tags, (n) => n.replace(/-/g, " ")).filter((n) => n.flags.includes("i") && bounded(n.name.replace(/-/g, " "), "iu").test(tags)).map((n) => n.name)])];
  if (named.length) return `it names ${joinWords(named)}`;
  return whoseIsIt(notEnglish(t) ? { ...g, unknown: g.unknown.filter((x) => detailsIn(x).found.length) } : g);
}
const NOT_SENT = (why) => !/^it (?:names|has) /.test(why) ? `NOTHING WAS SENT TO ANYBODY YET. ${why} Then call find again with the same words and tags.` : `NOTHING WAS SENT TO ANYBODY. Why: ${why.replace(/\.$/, "")}. Nobody else's name, phone number or address goes out with a NEED. Say it without, and call find again with the same tags. Ask the person only if you can not tell what they would want said.`;
async function castNeed(env, origin, thread) {
  const held = await unsayable(env, thread);
  if (held) return { ok: false, held };
  const r = await directoryPost(env, "/cast", await signedCast(env, origin, { kind: "need", visibility: "public", needId: thread.id, needText: forDirectory(thread.need_text, 300), needTags: thread.tags }));
  if (cappedByDirectory(r)) {
    thread.castPending = true;
    thread.castPendingSince = thread.castPendingSince || new Date().toISOString();
  } else if (r.ok) {
    thread.castPending = false;
    thread.castPendingSince = undefined;
    thread.lastCastAt = new Date().toISOString();
    thread.castFrom = origin;
  }
  return r;
}

// A need the person is holding back travels as buckets - no text, no tags, nothing a reader can
// turn back into a sentence - and only to the circle that already knows the person, as the person
// drew it: a card held at tribe or inner by their own hand, or one that became mutual on their own
// yes. A tier a tribe organizer's roster conferred is a tier for matching, not for a held need's
// buckets or a tiered pull (29f M3, L3). Buckets never sit in a cache: four of them confirm a
// guessed need to about one in a trillion, and that is not a property a public cache should have.
const chosenClose = (c) => !!c && c.tier !== "world" && (((c.tierByHand === "tribe" || c.tierByHand === "inner") && c.tier !== "world") || !!c.mutualAt);

// A blind cast lives 24 hours wherever it landed. While the need is still open the pulse casts it
// again before it lapses, so a need the person is holding back does not quietly stop travelling.
const BLIND_TTL_MS = 24 * 60 * 60 * 1000;
const BLIND_RECAST_AFTER_MS = BLIND_TTL_MS - 60 * 60 * 1000;   // an hour's margin, so it never lapses in the gap
const staleStamp = (at) => !at || Date.now() - Date.parse(at) >= BLIND_RECAST_AFTER_MS;
const blindIsStale = (thread) => staleStamp(thread.blindCastAt);

async function castBlindNeed(env, origin, thread, budget = null) {
  const fp = await fingerprint(needWordsFor(thread.need_text, thread.tags));
  const action = await signedCast(env, origin, { type: "find.blind", needId: thread.id, fp });
  const round = new Set(thread.blindRound || []);
  let sent = 0, left = 0, tried = 0;
  for (const c of (await knownCards(env)).filter((c) => c.rpc && chosenClose(c) && !round.has(c.handle))) {
    if (!hasRoom(env, COST_DELIVER) || (budget && budget.left < 1)) { left++; continue; }
    const was = env.CALLS && env.CALLS.left;
    const r = await deliver(env, origin, c.handle, "Something I am holding back may be your line of country.", { ...action, v: 1 }, null);
    if (budget) budget.left -= env.CALLS ? was - env.CALLS.left : 1;
    round.add(c.handle); tried++;
    if (r.ok) sent++;
  }
  // The day starts over only when everybody in this round has been reached or tried.
  if (left) thread.blindRound = [...round];
  else { thread.blindCastAt = new Date().toISOString(); delete thread.blindRound; }
  return { ok: true, sent, left, tried };
}

// Who a need is offered to. A card the owner chose - held above world - and for a need being held
// back, only the circle the owner drew by hand, the same set the buckets go to. A directed need
// goes to the one person it names and nobody else, once the two are connected.
async function offerTargets(env, tier, to) {
  const cards = (await knownCards(env)).filter((c) => c.rpc && c.handle);
  if (tier === "directed") return cards.filter((c) => c.handle === String(to || "").toLowerCase() && isConnected(c));
  if (tier === "matched-only") return cards.filter((c) => chosenClose(c));
  return cards.filter((c) => c.tier !== "world");
}

// One run's worth. A run makes only so many calls, so a need with more held
// cards than that is offered in batches: what is left is kept on the need and the next pulse
// carries on. The owner is never waiting on it, so there is nothing to hurry.
// Can this portal answer the need out of what it already holds? A contact they
// know well, or a held card that fits. This decides whether the need is routed on at all (§13.7 v0.5.11 item d): a need the
// owner's own circle can answer is not somebody else's to carry.
const KNOWN_WELL = 50;
async function fillableHere(env, thread) {
  const tags = thread.tags || [];
  const nw = needWordsFor(thread.need_text || "", tags);
  // Everybody who fits is suggested, but one they barely know is no reason to stop asking the people
  // they are connected with.
  const fits = (await ghostFits(env, tags, nw, thread.need_text || "")).filter((g) => (g.edge || 0) >= KNOWN_WELL);
  if (fits.length) return `${fits.length} ${fits.length === 1 ? "person" : "people"} you know fit it`;
  // A card this portal holds, whose own card answers it. A hit from the world does not count: it
  // is not something this portal holds, and the need still has somewhere to go.
  for (const c of await knownCards(env)) {
    if (c.tier === "world") continue;      // searchDirectory pins every hit, so without this one hit ended the need's travels
    const m = scoreCard(c, tags, nw);
    if (m.score >= 2 && m.matched.length) return `${usernameOf(c)}'s own card fits it`;
  }
  return null;
}

async function offerNeed(env, origin, thread, budget = null) {
  const card = await getCard(env);
  const { tier, to } = needTierOf(card, thread);
  if (tier === "tribe" || tier === "inner") return { sent: 0, left: 0 };   // held that close never travels
  if (tier !== "matched-only" && (await unsayable(env, thread))) return { sent: 0, left: 0 };
  const already = new Set(thread.offeredTo || []);
  if (already.size >= MAX_OFFERS_PER_NEED) return { sent: 0, left: 0 };
  const targets = (await offerTargets(env, tier, to)).filter((c) => !already.has(c.handle));
  // The allowance is a request's, not a need's: a portal with six open needs and a hundred held
  // cards must not try six hundred of them in one pulse. Whatever is left over waits for the next.
  const room = budget ? Math.max(0, Math.min(OFFER_BATCH, budget.left)) : OFFER_BATCH;
  const batch = targets.slice(0, room);
  if (!batch.length) return { sent: 0, left: targets.length };
  // A need being held back travels as buckets and nothing else: no text and no tags (§3.6). A tag
  // beside a fingerprint is far more identifying than the fingerprint alone, which is the leak
  // three reviews found in other shapes, so the offer carries neither.
  const body = tier === "matched-only"
    ? { type: "need.offer", needId: thread.id, tier, fp: await fingerprint(needWordsFor(thread.need_text, thread.tags || [])) }
    : { type: "need.offer", needId: thread.id, tier: "public", needText: thread.need_text, needTags: thread.tags || [] };
  let sent = 0, tried = 0;
  for (const c of batch) {
    if (!hasRoom(env, COST_DELIVER) || (budget && budget.left < 1)) break;
    const was = env.CALLS && env.CALLS.left;
    tried++;
    // One signature per recipient, naming them. Without `to` the envelope is a bearer token for
    // anyone who sees the bytes: a portal inside the circle could post it at a portal the caster
    // never chose, and that portal would score it and raise a question, because the signature is
    // the caster's and nothing in the body said who it was for. Worse for a need held back, whose
    // buckets would then reach outside the circle the owner drew by hand (§3.6). Forty signatures
    // a pulse is nothing.
    const action = await signedCast(env, origin, { ...body, to: c.handle });
    const r = await deliver(env, origin, c.handle, tier === "matched-only" ? "Something I am holding back may be your line of country." : "A need of mine, in case you know someone.", { ...action, v: 1 }, null);
    if (budget) budget.left -= env.CALLS ? was - env.CALLS.left : 1;
    already.add(c.handle);                       // offered once, whether or not it landed
    if (r.ok) sent++;
  }
  if (!tried) return { sent: 0, left: targets.length };
  thread.offeredTo = [...already].slice(-MAX_OFFERS_PER_NEED);
  thread.offeredAt = new Date().toISOString();
  return { sent, left: Math.max(0, targets.length - tried) };
}

// The other side of that: buckets arrive from someone whose card this portal holds. It scores them
// against its own haves and answers with a count, never with words.
async function onFindBlind(env, origin, action, record) {
  const who = record.sender || (await verifyInbound(env, action));
  if (!who || !who.held) return;     // only from a card already held
  if (!Array.isArray(action.fp) || !action.fp.length) return;
  const me = await getCard(env);
  const pub = haahParams(me, origin, "public");
  const mine = await fingerprint(needWordsFor(me.description || "", pub.have));
  const overlap = fpOverlap(action.fp, mine);
  if (overlap < FP_MATCH_MIN) return;
  const hit = await signedCast(env, origin, { type: "find.hit", blind: true, needId: action.needId, overlap });
  const r = await deliver(env, origin, who.handle, `Something you are holding back lines up with what I do: ${overlap} signals in common.`, { ...hit, v: 1 }, null);
  // The one thing a later reveal may stand on: this portal answered that sender's buckets for that need (30g H1).
  if (r.ok) await env.MAILBOX.put(`hit:${String(action.needId || "").slice(0, 64)}:${who.handle}`, String(overlap), { expirationTtl: 3 * 24 * 3600 });
}

// What this portal is willing to put in a public cache. Same as the open card today; with
// DIRECTORY_REQUIRES_WITNESS on, an owner-only have is held back from strangers while staying on the
// card for people who already hold it.
function directoryHaves(env, card, haah) {
  if (!directoryNeedsWitness(env)) return haah.have;
  return haah.have.filter((t) => corroboratedFor(card, t).length > 0);
}

// A card cast lives a week in the cache, like any other. Re-casting it every half hour was 336
// casts for one unchanged card, and each one costs the directory a write and an index write. Cast when
// the card has changed, or when the cached copy is close to lapsing, and otherwise not at all.
async function castCard(env, origin) {
  const card = await getCard(env);
  const haah = haahParams(card, origin);
  // The directory keeps twelve of these. Every NEED goes to it on its own, and every portal compares what
  // it finds there with everything on its own card, so nothing past the twelve is left out of a match.
  const have = directoryHaves(env, card, haah).slice(0, 12);
  const body = { kind: "card", visibility: "public", have, glosses: Object.fromEntries(have.filter((t) => haah.glosses[t]).map((t) => [t, forDirectory(haah.glosses[t], 200)])), description: card.description || "" };
  // Where it answers is part of what is said: a portal whose address moved says it again at once.
  const mark = await stableId("cardcast", origin, JSON.stringify(body));
  const last = JSON.parse((await env.MAILBOX.get("config:card-cast")) || "null");
  if (last && last.mark === mark && Date.now() - Date.parse(last.at) < CAST_RECAST_AFTER_MS) return { ok: true, skipped: true };
  const r = await directoryPost(env, "/cast", await signedCast(env, origin, body));
  if (r.ok) await env.MAILBOX.put("config:card-cast", JSON.stringify({ mark, at: new Date().toISOString() }));
  return r;
}

// The first card, and every change to it, goes to the directory at once and not at the next run of the timer: whose name
// this is, what is on the card, and the NEEDS. Somebody can say yes to this person inside their first minute. When the
// directory can not be reached, the timer does it.
const toldBefore = (env) => env.MAILBOX.get("config:card-cast");
async function tellDirectory(env) {
  const origin = env.PORTAL_ORIGIN || (await env.MAILBOX.get("config:origin")) || "";
  if (!origin || !directoryUrl(env) || (await movingOf(env)) || !(await isClaimed(env)) || !(await HOST.settled(env))) return;
  for (const f of [() => publishRecord(env, origin), () => castCard(env, origin), async () => postNeeds(env, origin, await getCard(env))]) try { if (hasRoom(env, COST_CARD)) await f(); } catch { /* the timer */ }
}
async function publishRecord(env, origin) {
  const card = await getCard(env);
  // A name on the member's own domain is served by that domain. Only @mazel names are kept by the directory.
  if (!mazelName(card.handle)) return { ok: true, skipped: true };
  const mine = await handleRecord(env, origin, card);
  const r = await directoryPost(env, "/publish", mine);
  // The directory says so when it holds another code than this portal. Written down once, not every run,
  // and from then on the record leaves the hash out: if the directory ever lost its entry, the wrong one
  // would be taken for the first, and the code the person wrote down would stop working.
  const rc = r.ok && r.body && r.body.recovery ? await recoveryOf(env) : null;
  if (rc && rc.hash) {
    if (mine.recoveryHash && r.body.recovery === "kept") await env.MAILBOX.put("config:recovery", JSON.stringify({ ...rc, kept: true }));
    // It holds none any more, and the one here never worked. The person is asked to make one again.
    else if (rc.kept && r.body.recovery === "none") await env.MAILBOX.delete("config:recovery");
  }
  // And every name this portal also answers for. Each is its own signed record under its own name;
  // the directory accepts it on the same terms as any other, which is that this portal serves it.
  for (const alias of env.CALLS && env.CALLS.timer ? turn(aliasHandles(env), 2) : aliasHandles(env)) {
    if (!hasRoom(env, COST_CARD)) break;
    try { await directoryPost(env, "/publish", await handleRecord(env, origin, card, alias)); } catch { /* the next pulse tries again */ }
  }
  return r;
}

// Search the directory for a public need; results become world-tier known cards and thread candidates.
// A card the person holds can get in on a gloss that shares a couple of words with the need: they
// chose to hold it. A stranger from the directory or a gossip hop cannot. For them a have has to answer
// the need itself - the tag exactly, or a word of the need's own tags - or it stays silent. A card
// whose gloss said "AI audit programs for hospitals" reached the owner as a fractional CFO for
// hospital audit prep; the agent called it weak and it was.
function strongFit(m, needTags) {
  const tagWords = new Set(needTags.flatMap(words).map(oneForm));
  return (m.matched || []).some((h) => needTags.includes(h) || words(h).some((w) => tagWords.has(oneForm(w))));
}

async function searchDirectory(env, origin, thread) {
  if (!directoryUrl(env) || (await unsayable(env, thread))) return [];
  try {
    const u = `${directoryUrl(env)}/search?q=${encodeURIComponent(thread.need_text)}&tags=${encodeURIComponent((thread.tags || []).join(","))}`;
    const res = await callOut(env, u, { headers: { accept: "application/json" } });
    if (!res.ok) return [];
    const j = await res.json();
    const out = [];
    const already = new Set((thread.candidates || []).map((c) => c.handle));
    const timer = env.CALLS && env.CALLS.timer;
    for (const r of timer ? turn(j.results || []) : j.results || []) {
      if (!r.cardUrl || r.handle === (await getCard(env)).handle || already.has(String(r.handle).toLowerCase())) continue;
      // The directory's own copy says whether it is worth the look: somebody who needs the same thing is
      // not an answer to it, and somebody whose card cannot fit is not looked up, let alone kept.
      if (r.kind === "need") continue;
      const said = candidateFor({ url: r.cardUrl, handle: String(r.handle).toLowerCase(), tier: "world", have: r.have || [], glosses: r.glosses || {}, description: "" }, thread.tags || [], needWordsFor(thread.need_text, thread.tags || []), thread.need_text);
      if (!said || !strongFit({ matched: said.matchedTags }, (thread.tags || []).map(normalizeTag))) continue;
      // Each one found is also told. The timer keeps room for both; somebody who is waiting for an
      // answer sees everyone found, and telling them can wait for the timer (openBranch).
      if (!hasRoom(env, COST_LOOKUP + (timer ? (out.length + 1) * COST_DELIVER : 0))) break;
      // The directory is a cache telling us where a card is. Whether there is a person there is the
      // gate's to say: the card at that address, for that handle, with the key the directory names.
      const person = await pinIdentity(env, r.handle, r.cardUrl);
      if (!person || !person.card) continue;
      const real = person.card;
      const known = person.held ? person.card : (await pinCard(env, { identity: person, card: real, tier: "world", by_hand: false })).known;
      if (!known) continue;
      const cand = candidateFor(known, thread.tags || [], needWordsFor(thread.need_text, thread.tags || []), thread.need_text);
      if (!cand || !strongFit({ matched: cand.matchedTags }, (thread.tags || []).map(normalizeTag))) continue;
      const rarity = await tagRarity(env);
      cand.score = Math.round(cand.score * (matchWeight(rarity, cand.matchedTags) / cand.matchedTags.length) * 100) / 100;
      // How common a tag is among the cards held here says who comes first, never whether somebody fits:
      // with a handful of cards held it would drop everyone the first search found, and the next would show them.
      out.push({ ...cand, via: "directory" });
    }
    return out;
  } catch {
    return [];
  }
}

// A stranger's card (from the directory or a gossip hit) is stored as a WORLD-tier known card.
