// Matching a NEED with a HAS: the words, the score, and the search among people the owner knows.
// ---- SHARED FP BEGIN (pure; lifted verbatim into the directory at build) ----
// A fingerprint for a need the person does not want to say out loud. Each word becomes a short
// prefix of its hash, so many words land in the same bucket and a bucket names none of them.
//
// What this protects: bulk harvesting, and a casual reader of the cache learning what someone is
// looking for. What it does NOT protect: a targeted attacker with a dictionary and patience. The
// prefix is short on purpose, so every bucket has company, but overlap across a whole set still
// narrows things for someone who cares. It is obfuscation with a known cost, not secrecy. Real
// private set intersection replaces it later; until then a matched-only need is safer than text
// and not safe from someone hunting you specifically.
const FP_PREFIX = 3;          // hex characters: 4096 buckets
const FP_MATCH_MIN = 2;       // buckets that must line up before anyone is told anything

async function fingerprint(words) {
  const out = new Set();
  for (const w of words) {
    const h = await crypto.subtle.digest("SHA-256", new TextEncoder().encode("mazel/fp/v1:" + w));
    out.add([...new Uint8Array(h)].map((b) => b.toString(16).padStart(2, "0")).join("").slice(0, FP_PREFIX));
  }
  return [...out].sort();
}

const fpOverlap = (a, b) => {
  const set = new Set(a || []);
  return (b || []).filter((x) => set.has(x)).length;
};
// ---- SHARED FP END ----

// ---- SHARED MATCH BEGIN (pure functions; lifted verbatim into the directory at build; a test asserts equality) ----
// Function words never count as a match. Two of these in common is not a fit.
const STOPWORDS = new Set(("a an the and or of in on at to for with by from is are be me my i you your who that this it as we our find need want looking someone somebody person people help " +
  "has have had having was were been being will would could should can may might must shall do does did done doing " +
  "not no nor own real more most some any all each every both few than then there here when where which what how why also just only very " +
  "into onto over under about after before again ever never now new old one two three get got give gave like make made take took come came go went " +
  "its his her their them they she he him hers ours yours out off per via yes too able much many such same other another whether while still").split(/\s+/));

function normalizeTag(t) {
  return String(t || "")
    .trim()
    .toLowerCase()
    .replace(/[\s_]+/g, "-")
    .replace(/[^a-z0-9-]/g, "")
    .replace(/-+/g, "-")
    .replace(/^-|-$/g, "");
}

// Kept for the short texts everything is compared by, because the same few hundred are asked for
// tens of thousands of times when contacts are compared with each other.
const WORDS = new Map();
function words(text) {
  const t = String(text || "");
  let w = WORDS.get(t);
  if (!w) { w = Object.freeze(wordsOf(t)); if (t.length < 300) { if (WORDS.size > 20000) WORDS.clear(); WORDS.set(t, w); } }
  return w;
}
function wordsOf(text) {
  return String(text || "").toLowerCase().replace(/[^a-z0-9\s-]/g, " ").split(/[\s-]+/).filter((w) => w.length > 2 && !STOPWORDS.has(w));
}

// The short names on a card are written in the singular, and an AI may send a tag in the plural. Both are compared in this form.
const oneForm = (w) => (w.length > 3 && w.endsWith("s") && !w.endsWith("ss") ? w.slice(0, -1) : w);

// Deterministic match of need tags against one known card's haves.
function scoreCard(card, needTags, needWords) {
  const matched = [];
  let score = 0;
  const haveGloss = (t) => (card.glosses && card.glosses[t]) || "";
  for (const h of card.have) {
    const hw = new Set([...words(h), ...words(haveGloss(h))]);
    if (needTags.includes(h)) {
      score += 3;
      matched.push(h);
      continue;
    }
    let overlap = 0;
    const inOneForm = new Set([...hw].map(oneForm));
    for (const t of needTags) for (const w of words(t)) if (inOneForm.has(oneForm(w))) overlap++;
    if (overlap) {
      score += 2 * overlap;
      matched.push(h);
      continue;
    }
    let gl = 0;
    for (const w of needWords) if (hw.has(w)) gl++;
    if (gl) {
      score += gl;
      matched.push(h);
    }
  }
  const dw = new Set(words(card.description));
  let desc = 0;
  for (const w of needWords) if (dw.has(w)) desc++;
  score += desc;
  return { score, matched, descHits: desc };
}

function whyLine(card, m, needText) {
  const tag = m.matched[0];
  const gloss = tag && card.glosses && card.glosses[tag] ? ` ("${card.glosses[tag]}")` : "";
  if (tag) return `You need ${needText}; ${usernameOf(card)} has ${tag}${gloss}.`;
  return `You need ${needText}; ${usernameOf(card)}'s card mentions it (${m.descHits} matching words in their description).`;
}

// Score one card against a thread's need. Shared by find and by add_known_card,
// so an open thread keeps collecting candidates as new cards arrive.
function candidateFor(card, needTags, needWords, needText) {
  const m = scoreCard(card, needTags, needWords);
  if (m.score < 2 || !m.matched.length) return null;
  return { cardUrl: card.url, handle: card.handle, tier: card.tier, score: m.score, matchedTags: m.matched, why: whyLine(card, m, needText), addedAt: new Date().toISOString() };
}

function needWordsFor(needText, needTags) {
  return [...new Set([...words(needText), ...needTags.flatMap(words)])];
}
// ---- SHARED MATCH END ----

async function loadThreads(env) {
  const threads = await kvList(env, "thread:");
  const now = Date.now();
  let card = null;
  for (const t of threads) {
    if (t.status === "open" && new Date(t.expires).getTime() < now) {
      // The search lasts as long as its NEED is on the card, whether it stays open or was renewed. Past its days it gets
      // thirty more, and room for more people.
      const up = needUp((card ||= await getCard(env)), t);
      if (up && up.visibility !== "private") { t.expires = new Date(now + THREAD_TTL_MS).toISOString(); t.cap = (t.cap || MAX_CANDIDATES) + MAX_CANDIDATES; } else t.status = "expired";
      const { key, ...obj } = t;
      await putObj(env, key, obj);
    }
  }
  return threads;
}

// A new card is offered to every open thread it fits, so a need cast yesterday
// picks up someone met today without being recast.
async function growThreadsWithCard(env, card) {
  const grown = [], mine = await getCard(env);
  for (const t of await loadThreads(env)) {
    if (t.status !== "open") continue;
    const cap = t.cap || MAX_CANDIDATES;
    if (t.candidates.length >= cap) continue;
    if (t.candidates.some((c) => c.handle === card.handle) || ![null, card.handle].includes(onlyFor(mine, t))) continue;
    const cand = candidateFor(card, t.tags || [], needWordsFor(t.need_text, t.tags || []), t.need_text);
    if (!cand) continue;
    const { key, ...thread } = t;
    thread.candidates = [...thread.candidates, cand].sort((a, b) => b.score - a.score).slice(0, cap);
    await putObj(env, `thread:${thread.id}`, thread);
    if (thread.candidates.some((c) => c.handle === card.handle)) grown.push({ id: thread.id, need: thread.need_text, why: cand.why });
  }
  return grown;
}

// Ghosts scored against a need, exactly like cards, but they can never become candidates.
// Someone who answers more of the need comes first, and closeness breaks the tie. The other way
// round buried the one person who fit both halves of the ask under three who fit one.
async function ghostFits(env, needTags, needWords, needText, { arriving = false } = {}) {
  const rarity = await tagRarity(env);
  const everyone = await loadGhosts(env);
  // A need that arrived from somebody else is held to the tighter bar: the owner's own search can
  // afford a loose match because they asked for it, but an arriving need must not turn half of a
  // person's address book into questions.
  const share = arriving ? await contactWordShare(env, everyone) : null;
  const out = [];
  for (const g of everyone) {
    if (g.resolvedTo) continue;                 // they have a card now; the card path handles them
    if (contactHold(g)) continue;               // never-ask is out of matching entirely
    if (dismissedFor(g, needTags, needText)) continue;   // the owner already said no to this one for this need
    let m;
    if (arriving) {
      const cf = contactFit(g, needTags, needWords, share);
      if (cf.fit < CONTACT_FIT_BAR || !cf.matched.length) continue;
      m = { score: cf.fit, matched: cf.matched, descHits: 0 };
    } else {
      m = scoreCard({ handle: g.name, description: g.role || "", have: g.have || [], glosses: {}, tier: "tribe" }, needTags, needWords);
      if (m.score < 2 || !m.matched.length) continue;
    }
    const answers = m.matched.filter((t) => needTags.includes(t));
    out.push({ ghost_id: g.id, name: g.name, org: g.org, role: g.role, matched: m.matched, fit: matchWeight(rarity, m.matched),
      edge: g.edge.score, edge_signals: g.edge.signals, witnesses: g.witnesses,
      why: `You know ${g.name}${g.org ? ` at ${g.org}` : ""}; they do ${m.matched.join(", ")}${answers.length > 1 ? ` — ${answers.length} of what you asked for` : ""}. Edge ${g.edge.score}${g.edge.signals ? `: ${g.edge.signals}` : ""}.` });
  }
  out.sort((a, b) => b.fit - a.fit || (b.edge || 0) - (a.edge || 0) || a.name.localeCompare(b.name));
  return out;
}

// What two people share beyond words. A tribe in common says more than a matching tag, and two
// tribes in common say more than one; an organization or a skill this portal has actually recorded
// counts for something the text alone would miss. Lives here rather than in the shared scorer
// because the directory must never hold the code that reads entities, let alone the entities.
// How much a matched tag is worth on this portal. A tag half the person's contacts share says
// almost nothing; a tag one person has says a lot. Inverse document frequency over the owner's own
// cards and contacts, normalised to (RARITY_FLOOR, 1]. Deliberately local: the directory has no
// contacts to count, so this never travels and never leaks what the person's people are made of.
const RARITY_FLOOR = 0.3;
async function tagRarity(env) {
  const docs = [];
  for (const c of await knownCards(env)) docs.push(new Set(c.have || []));
  for (const g of await loadGhosts(env)) docs.push(new Set(g.have || []));
  const n = docs.length;
  const cache = new Map();
  return (tag) => {
    if (n < 3) return 1;                      // too few to say anything about rarity
    if (cache.has(tag)) return cache.get(tag);
    const df = docs.reduce((k, d) => k + (d.has(tag) ? 1 : 0), 0);
    const w = Math.max(RARITY_FLOOR, Math.log((n + 1) / (df + 1)) / Math.log(n + 1));
    cache.set(tag, w);
    return w;
  };
}
// What a set of matched tags is worth together. Two rare tags beat one, and one rare tag beats
// three everybody-has-it ones: this is what makes "matched more of what I asked for" mean something.
const matchWeight = (rarity, matched) => (matched || []).reduce((sum, t) => sum + rarity(t), 0);

async function entityBonus(env, card, needTags, needWords) {
  let bonus = 0;
  const why = [];
  const want = new Set([...needTags, ...needWords]);
  for (const e of await liveEdges(env, { from: card.handle })) {
    if (e.type !== "works_at" && e.type !== "has_skill" && e.type !== "based_in") continue;
    const ent = await getEntity(env, e.to);
    if (!ent) continue;
    if (want.has(ent.key) || words(ent.name).some((w) => want.has(w))) {
      bonus += 1;
      why.push(e.type === "works_at" ? `they are at ${ent.name}` : e.type === "based_in" ? `they are in ${ent.name}` : `they do ${ent.name}`);
    }
  }
  return { bonus, why };
}

// ---------------------------------------------------------------------------
// A NEED they said out loud goes on their card as they said it, at once (14.3). It used to wait for an
// answer to "for everyone, or private?", asked again with every reply until it came. Nothing is asked
// now. Guard one holds for it, as for every line: with somebody else's name, number or address in it, it is not on the card and its words do not leave.
const suggestTag = (needWords) => (needWords || []).slice(0, 3).join("-").slice(0, 40);
const needUp = (card, thread) => (card.need || []).find((n) => (thread.tags || []).includes(n.tag)) || null;
async function needTheySaid(env, origin, { text, tag }, knows) {
  if (!(await isClaimed(env))) return { why: "their card is not written yet. Write it first with write_card." };
  const card = await getCard(env), off = (await getObj(env, "config:card-off")) || [];
  const plan = planCard(card, { items: [{ side: "NEED", text, tag, from: "said", seen: dayNow(), asked: text }] }, { ...knows, sayings: sayingsKnown(await sayingsBook(env)) }, off, "said");
  if (plan.wrong.length || !plan.changed.length) return { why: String((plan.wrong[0] || {}).why || "it could not be written.").replace(/^text: /, "") };
  const how = plan.changed[0].how;
  if (how !== "same") await saveCard(env, plan.card, origin);
  return { how, item: everyItem(await getCard(env)).find((i) => i.side === "NEED" && i.tag === plan.changed[0].tag) || null };
}
async function findInKnownCards(env, origin, args) {
  const needText = String(args.need_text || "").trim();
  if (!needText) throw new Error("need_text is required");
  const needTags = [...new Set((Array.isArray(args.tags) ? args.tags : []).map(normalizeTag).filter(Boolean))];
  const needWords = needWordsFor(needText, needTags);
  if (!needTags.length && !needWords.length) throw new Error("need_text is too short to match on");

  const cards = await knownCards(env);
  const scored = cards.map((c) => ({ card: c, m: scoreCard(c, needTags, needWords) })).sort((a, b) => b.m.score - a.m.score || a.card.handle.localeCompare(b.card.handle));
  // Fit bar: an exact tag, a tag-word overlap, or at least two matching words anywhere.
  // A card the owner never chose - it drifted in from the directory, or pinned itself at the door with a
  // note - is held to the stranger's bar: a have that answers the need, not a gloss that shares a
  // couple of its words (30g M3; the same bar searchDirectory applies).
  let fits = scored.filter((x) => x.m.score >= 2 && x.m.matched.length > 0 && (x.card.tier !== "world" || x.card.tierByHand || strongFit(x.m, needTags)));
  let closest = scored.find((x) => x.m.score > 0 && !fits.includes(x));

  // Thread: one per need signature, keyed deterministically so a repeat cast never duplicates
  // (A list from the older storage is eventually consistent; a direct get of the key is not fooled by that).
  // Casting a closed or expired need again reopens its thread.
  const sig = await stableId("thread", needTags.length ? [...needTags].sort().join(",") : needText.toLowerCase());
  // A need's id is random; the same need asked again is found by what was asked, through an index,
  // so nobody outside can compute the id and answer a need they were never sent (28c H4).
  await loadThreads(env);
  const now = new Date();
  let threadId = await env.MAILBOX.get(`needsig:${sig}`);
  if (!threadId && (await env.MAILBOX.get(`thread:${sig.slice(0, 8)}`))) threadId = sig.slice(0, 8);   // a need from before ids were random
  if (!threadId) { threadId = [...crypto.getRandomValues(new Uint8Array(16))].map((b) => b.toString(16).padStart(2, "0")).join(""); await env.MAILBOX.put(`needsig:${sig}`, threadId); }
  const existingRaw = await env.MAILBOX.get(`thread:${threadId}`);
  let thread = existingRaw ? JSON.parse(existingRaw) : null;
  let reopened = false;
  if (thread && thread.status !== "open") {
    thread.status = "open";
    thread.expires = new Date(now.getTime() + THREAD_TTL_MS).toISOString();
    thread.cap = (thread.cap || MAX_CANDIDATES) + MAX_CANDIDATES;
    reopened = true;
  }
  if (!thread) {
    await noteEvidence(env, "need", threadId, { source: "typed" });
    thread = { id: threadId, sig, need_text: needText, tags: needTags, created: now.toISOString(), expires: new Date(now.getTime() + THREAD_TTL_MS).toISOString(), status: "open", cap: MAX_CANDIDATES, candidates: [] };
  }
  // Where this need lives. A need already on the card, at any tier, is settled and nothing is
  // asked; anything else is the person's to decide, and the asking does not stop until they have.
  // Once, after the first thing this person ever looked for: one question about whether any of this
  // made sense. Skipped is skipped; the flag is written either way so it cannot come back.
  let firstFind = false;
  if (!(await env.MAILBOX.get("config:asked-confusing"))) {
    await env.MAILBOX.put("config:asked-confusing", new Date().toISOString());
    firstFind = true;
  }
  // Its words are checked before anything is sent. Asked again in better words, the better words stand.
  const knows = await guardKnows(env, args.names); await keepNames(env, knows);
  if (env.CALLS) env.CALLS.knows = null;
  if (thread.need_text !== needText && (await unsayable(env, thread)) && !(await unsayable(env, { need_text: needText, tags: needTags }, args.names))) { thread.need_text = needText; for (const c of thread.candidates) delete c.why; }       // the reason quoted the old words
  const held = await unsayable(env, thread, args.names), cardNow = await getCard(env);
  // On the card already, at any tier, or it goes on now. Kept back, or not written, its words stay here.
  const tagsOf = () => [...new Set([...needTags, ...(thread.tags || [])])];
  // One that is kept back on the card stays kept back, however often it is looked for.
  const onNow = (cardNow.need || []).find((n) => tagsOf().includes(n.tag)) || null;
  let settled = !!onNow && onNow.visibility !== "private", said = null;
  if (!onNow && !held) {
    said = await needTheySaid(env, origin, { text: needText, tag: needTags[0] || suggestTag(needWords) }, knows);
    if (said.item) { if (!(thread.tags || []).includes(said.item.tag)) thread.tags = [...(thread.tags || []), said.item.tag]; settled = said.item.tier !== "private"; }
  }
  // A NEED for one person is matched to that person and nobody else.
  const only = onlyFor(await getCard(env), thread);
  if (only !== null) { fits = fits.filter((x) => x.card.handle === only); closest = closest && closest.card.handle === only ? closest : undefined; }
  // "more": the five after the ones they were shown.
  const seen = new Set(args.who_else === true ? thread.shown || [] : []);
  if (args.who_else === true && fits.length > (thread.cap || MAX_CANDIDATES)) thread.cap = (thread.cap || MAX_CANDIDATES) + MAX_CANDIDATES;
  const cap = thread.cap || MAX_CANDIDATES;
  const candidates = fits.slice(0, cap).map((x) => ({
    cardUrl: x.card.url, handle: x.card.handle, tier: x.card.tier, score: x.m.score, matchedTags: x.m.matched, why: whyLine(x.card, x.m, needText),
    ...(thread.candidates.find((c) => c.cardUrl === x.card.url) || {}),
  }));
  thread.candidates = candidates;
  // A branch carries the NEED's words to another portal, so it opens only for a NEED that is on the
  // card. The candidates are still worked out and still shown to the person.
  //
  // A need the person is holding back never gets a branch from this side at all: it would carry the
  // need's own tag beside the fingerprint, which is more identifying than the fingerprint alone.
  // Someone whose buckets match answers with a hit and the branch opens from their side.
  const heldBack = needTierOf(await getCard(env), thread).tier === "matched-only";
  if (settled && !heldBack) for (const c of candidates) if (!c.contextId) { try { c.contextId = await openBranch(env, origin, thread, c, { via: "known" }); } catch { /* see addCandidates */ } }
  // Public needs also ask the world: cast to the directory and fold search results in as world-tier candidates.
  const heldTags = (await getCard(env)).need.filter((n) => n.visibility !== "public").map((n) => n.tag);
  const isPublicNeed = !tagsOf().some((t) => heldTags.includes(t));
  // A NEED that is not on the card sends nothing in words: not to the directory, not to a card this
  // portal holds, not as a thread with somebody. The matching here is local and they see it at once.
  let waitTurn = 0;
  if (settled && isPublicNeed && directoryUrl(env)) {
    await castNeed(env, origin, thread);
    const found = await searchDirectory(env, origin, thread); await addCandidates(env, thread, found, origin);
    // Found and not shown now: they are counted, and "more" shows them.
    waitTurn = found.filter((c) => ![...thread.candidates, ...fits.map((x) => x.card)].some((x) => x.handle === c.handle)).length;
  }
  // Offered to the cards this portal holds, so somebody who is not the answer can still know one -
  // but only when nobody here is the answer (§13.7 v0.5.11 item d).
  if (settled && !(await fillableHere(env, thread))) await offerNeed(env, origin, thread);
  // People the person knows who have no card yet. These are not candidates: nothing can be
  // proposed to them, because there is no portal on the other side. They are invitations, and the
  // person sends them by hand. Five at a time, best fit first. "Who else?" gets the five after those. What is kept is who was
  // shown, not how many, so somebody saved later who fits is still shown. After the last of them the answer is one sentence.
  const everybody = only !== null ? [] : await ghostFits(env, needTags, needWords, needText), held5 = await knownCards(env);
  const left = everybody.filter((g) => !seen.has(g.ghost_id)), fresh = thread.candidates.filter((c) => !seen.has(c.cardUrl)), knownFit = fresh.filter((c) => nameIfKnown(held5, c.handle)).length;
  const invites = left.slice(0, Math.max(0, INVITES_AT_ONCE - knownFit)), beyond = Math.max(0, fits.length - cap) + waitTurn, more = Math.max(0, fresh.length + left.length - INVITES_AT_ONCE) + beyond, fitting = seen.size + fresh.length + left.length + beyond;
  if (seen.size && !left.length && !fresh.length) { await putObj(env, `thread:${thread.id}`, thread); return JSON.stringify({ thread_id: thread.id, need_text: needText, tell_them: "That is everyone you know who fits.", do_now: word("n.all") }, null, 2); }
  if (invites.length) delete thread.invited;
  thread.lastSearched = now.toISOString();
  await putObj(env, `thread:${thread.id}`, thread);
  for (const g of invites) { try { g.contextId = await openBranch(env, origin, thread, { handle: null, matchedTags: g.matched, why: g.why }, { contact: { id: g.ghost_id, name: g.name }, via: "contact" }); } catch { /* see addCandidates */ } }

  // The words for the person come first in every answer, then the one next step, then the records.
  const spoken = async () => {
    const people = inOrder(thread.candidates.filter((c) => !seen.has(c.cardUrl)), invites, held5).slice(0, INVITES_AT_ONCE);
    thread.shown = [...seen, ...people.map((p) => p.ghost_id || p.cardUrl)]; await putObj(env, `thread:${thread.id}`, thread);
    const new_ = said && said.item && said.item.tier !== "private" && said.how !== "same" ? [`${SPIRAL}${said.how === "new" ? "New on your Mazel card" : "Written again on your Mazel card"}:\n${withEvidence(said.item)}\nTo change it, say "hide ${said.item.no}" or "remove ${said.item.no}".`, ""] : [];
    // The words of this NEED can not go out as they are: the AI says it again first, and the person is told nothing yet.
    const again = held && isPublicNeed ? NOT_SENT(held) : said && said.why ? `NOTHING WAS SENT TO ANYBODY YET. This NEED is not on their card: ${said.why} Put that right and call find again.` : null, stuck = onNow && onNow.visibility === "private";
    if (again) return { do_now: again };
    return { tell_them: [...new_, ...searchWords(people, { total: fitting, more, before: seen.size }, needText, held5, only)].flat(3).filter((l) => typeof l === "string").join("\n"), do_now: word(!people.length ? "n.stop" : stuck ? "n.pick.held" : "n.pick"),
      ...(people.length ? { people: people.map((p, i) => ({ number: seen.size + i + 1, ...(p.ghost_id ? { name: p.name } : { handle: p.handle }), call: p.ghost_id ? `contacts, action: invite_text, ghost_id: ${p.ghost_id}, thread_id: ${thread.id}` : `propose_intro, thread_id: ${thread.id}, card_url: ${p.cardUrl}, confirmed: true` })) } : {}) };
  };
  const base = { ...(held && isPublicNeed ? { not_sent: NOT_SENT(held) } : {}), thread_id: thread.id, need_text: needText, tags: needTags, status: thread.status, reopened, expires: thread.expires,
    ...(onNow && onNow.visibility === "private" ? { kept_back: "NOTHING WAS SENT TO ANYBODY. This NEED is kept back on their card. When they say to show it, call card_items with action show and its number, and then find again." } : {}),
    ...(said && said.why ? { not_on_their_card: `NOTHING WAS SENT TO ANYBODY YET. This NEED is not on their card: ${said.why} Put that right and call find again.` } : {}),
    ...(said && said.item && said.item.tier !== "private" && said.how !== "same" ? { on_their_card: { no: said.item.no, text: said.item.text } } : {}),
    ...(firstFind ? { ask_once: {
      ask: "Anything confusing so far? I can send it to Mazel.",
      how: "Ask it once, in your own turn, after you have shown them this result. If they say anything, send it with tell (words exactly as they say them). If they skip it or say no, drop it: this never comes back, and it is never put in their mazel.",
    } } : {}),
    record_only: RECORD_ONLY_RULE,
    ...(invites.length ? { invites, invites_note: "People you already know who have no Mazel card. Nothing has been sent and their details have not left this portal." } : {}),
    ...(thread.castPending ? { world: "waiting", world_note: "The directory has not been asked yet: it takes a set number of NEEDS from one portal a day and this one is over it. The NEED is fine and nothing is lost: the portal's timer sends it when the next day starts. Say it as waiting, never as an error." } : {}),
    ...(more ? { also_known: `${more} more ${more === 1 ? "person you know fits" : "people you know fit"}.` } : {}) };
  const lag = " (a card added in the last minute may not be searchable yet; try again shortly)";
  // Someone who fits is the answer, whether or not they have a portal yet. Leading with "nothing
  // fits" when two people the person knows do is not a smaller answer, it is the wrong one.
  if (!thread.candidates.length && invites.length) {
    return JSON.stringify({ ...(await spoken()), ...base,
      headline: `${invites.length === 1 ? "One person you already know fits" : invites.length + " people you already know fit"} "${needText}"${invites.length === 1 ? "; they are" : "; they are"} not on Mazel yet, so this is a message you send yourself.`,
      candidates: [] }, null, 2);
  }
  if (only !== null && !thread.candidates.length) {
    const now = await spoken();
    return JSON.stringify({ ...now, ...base, headline: now.tell_them ? now.tell_them.split("\n").slice(-2).join(" ") : `This NEED is only for ${nameOf(held5, only)}.`, candidates: [] }, null, 2);
  }
  if (!cards.length && !thread.candidates.length) {
    return JSON.stringify({ ...(await spoken()), ...base, headline: `Nothing in your cards fits "${needText}": you hold no cards yet${lag}. Add one with cards, action add, and its url.`, candidates: [], note: `Thread ${thread.id} is open and will match cards as you add them.` }, null, 2);
  }
  if (!fits.length && !thread.candidates.length) {
    const partial = closest
      ? { handle: closest.card.handle, card_url: closest.card.url, matched: closest.m.matched, have: closest.card.have }
      : null;
    const partialText = closest
      ? ` Closest partial: ${usernameOf(closest.card)} (matched ${closest.m.matched.join(", ") || "only words in their description"}; their HAS: ${closest.card.have.join(", ") || "none"}).`
      : ` No card you hold shares even a word with it.`;
    return JSON.stringify({ ...(await spoken()), ...base,
      headline: `Nothing in your cards fits "${needText}" (searched ${cards.length} card${cards.length === 1 ? "" : "s"} of people you know${lag}).${partialText}`,
      candidates: [], closest_partial: partial,
      note: `This need stays open${reopened ? " (reopened)" : ""}; it will match new cards you add, with no need to ask again.` }, null, 2);
  }
  // Rare tags carry the answer. A candidate whose whole match is a tag every card here shares is
  // worth a fraction of one who matched something only they have; entities are applied after, so a
  // shared tribe is never diluted by it.
  const rarity = await tagRarity(env);
  for (const c of thread.candidates) {
    const tags = (c.matchedTags || []).filter(Boolean);
    if (!tags.length) continue;
    const avg = matchWeight(rarity, tags) / tags.length;
    c.score = Math.round(c.score * avg * 100) / 100;
    if (avg <= RARITY_FLOOR + 0.01) c.why = `${c.why} (${tags.length === 1 ? "That tag is" : "Those tags are"} something nearly everyone you hold shares, so it says little on its own.)`;
  }
  thread.candidates.sort((a, b) => b.score - a.score);
  // Entities are applied after the text scorer, and re-rank what it found.
  for (const c of thread.candidates) {
    const b = await entityBonus(env, { handle: c.handle }, needTags, needWords);
    if (!b.bonus) continue;
    c.score += b.bonus;
    c.sharedWith = b.why;
    c.why = `${c.why} And ${b.why.join(", and ")}.`;
  }
  thread.candidates.sort((a, b) => b.score - a.score);
  await putObj(env, `thread:${thread.id}`, thread);

  const total = thread.candidates.length;
  return JSON.stringify({ ...(await spoken()), ...base,
    headline: `${total === 1 ? "One person fits" : total + " people fit"} this${thread.candidates.some((c) => c.tier === "world") ? ", some you do not know yet" : ""}${invites.length ? `, and ${invites.length} you already know ${invites.length === 1 ? "is" : "are"} not on Mazel yet` : ""}.`,
    candidates: await Promise.all(thread.candidates.map(async (c, i) => ({ rank: i + 1, handle: c.handle, card_url: c.cardUrl, rpc: c.rpc, tier: c.tier || "tribe", via: c.via || "known", matched: c.matchedTags, score: c.score, why: c.why, ...(await candidateIntro(env, origin, thread.id, c.cardUrl)) }))),
  }, null, 2);
}

