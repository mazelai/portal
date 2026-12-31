// The portal's timer: everything it does on each run, the weekly line, and A2A's own notification settings.
// ---------------------------------------------------------------------------
// Cross-matching, on every pulse. Everything this portal holds, matched against everything it
// holds and everything that arrived, both directions, in code: no agent, no model, no tokens, no
// call to anything. A portal could already hold both halves of a match and never see it, because a
// need lived only on the owner's own card and a contact had only haves.
//
// The thread loop below already matches the owner's own open needs against their contacts and
// against what the world answered. This is the four pairs nothing matched before:
//   1. a contact's need  x another contact's have  -> two people the owner knows
//   2. a contact's need  x the owner's own have    -> the owner is the match
//   3. a contact's need  x a held card's have      -> someone the owner holds could help them
//   4. an arriving need  x contacts saved since    -> the existing ask path, re-run
//
// Everybody who fits, best first, and the closer of two who fit the same. A pulse
// that matches nothing writes nothing, so lock 13 is untouched.
async function crossMatch(env, origin) {
  const lines = [];
  const ghosts = await loadGhosts(env);
  const withNeeds = ghosts.filter((g) => !g.resolvedTo && openNeeds(g).length);
  const arrived = (await kvList(env, "ghostask:")).filter((d) => Array.isArray(d.asks) && d.needTags);
  if (!withNeeds.length && !arrived.length) return lines;         // nothing to compare, and nothing to write down
  await env.MAILBOX.put(COMPARED, new Date().toISOString().slice(0, 10), { expirationTtl: 3 * 24 * 3600 });
  const card = await getCard(env);
  const share = await contactWordShare(env, ghosts);
  const rarity = await tagRarity(env);
  // Somebody marked never-ask is out of this entirely, on either side of a pair.
  const free = (g) => !contactHold(g);
  const cands = [];
  // Only somebody with one of the tags, or one of the words that count, can fit, so nobody else is looked at. With 2,000
  // contacts that is a tenth of the work.
  const sorted = (list) => { const by = new Map(); for (const x of list) for (const k of [...new Set(x.have.map((t) => `#${t}`)), ...(x.words = wordsOn(x))].filter((w) => !COMMON_CONTACT_WORDS.has(w))) { const l = by.get(k); if (l) l.push(x); else by.set(k, [x]); } return by; };
  const people = sorted(ghosts.filter((g) => !g.resolvedTo && free(g)).map((g) => ({ of: g, have: g.have || [], role: g.role || "" })));
  const cards = sorted((await knownCards(env)).map((c) => ({ of: c, have: c.have || [], role: c.description || "" })));
  const could = (by, tags, nw) => new Set([...tags.map((t) => `#${t}`), ...[...tags.flatMap(words), ...nw].filter((w) => share.share(w) < 0.2)].flatMap((k) => by.get(k) || []));

  for (const a of withNeeds) {
    if (!free(a)) continue;
    for (const need of openNeeds(a)) {
      const tags = need.tags || [];
      const nw = needWordsFor(need.need || "", tags);
      if (!tags.length && !nw.length) continue;
      if (dismissedFor(a, tags, need.need)) continue;
      // 1. another contact.
      for (const x of could(people, tags, nw)) {
        const b = x.of; if (b.id === a.id) continue;
        if (dismissedFor(b, tags, need.need)) continue;
        const cf = contactFit(x, tags, nw, share);
        if (cf.fit < CONTACT_FIT_BAR || !cf.matched.length) continue;
        cands.push({ pair: "contacts", a, b, need, matched: cf.matched,
          fit: matchWeight(rarity, cf.matched), edge: (a.edge.score || 0) + (b.edge.score || 0) });
      }
      // 2. the owner themselves. Only what is on their own card counts as a have here.
      const mine = contactFit({ have: (card.have || []).filter((t) => (card.haveTier || {})[t] !== "private"), role: card.description || "" }, tags, nw, share);
      if (mine.fit >= CONTACT_FIT_BAR && mine.matched.length) {
        cands.push({ pair: "owner", a, need, matched: mine.matched,
          fit: matchWeight(rarity, mine.matched), edge: a.edge.score || 0 });
      }
      // 3. a card this portal holds. The card holder has a portal, so this one can actually be
      // sent somewhere - but not by the portal, and not without the owner.
      for (const x of could(cards, tags, nw)) {
        const c = x.of, cf = contactFit(x, tags, nw, share);
        if (cf.fit < CONTACT_FIT_BAR || !cf.matched.length) continue;
        cands.push({ pair: "card", a, card: c, need, matched: cf.matched,
          fit: matchWeight(rarity, cf.matched), edge: a.edge.score || 0 });
      }
    }
  }

  // Best first, so the three that escalate are the three strongest and not the first three read.
  cands.sort((x, y) => y.fit - x.fit || y.edge - x.edge);
  const cap = contactHits(env);
  let raised = 0;
  const saidOnce = cands.length ? new Set((await listAll(env.MAILBOX, "xmatch:")).map((k) => k.name)) : null;     // one question for all of them, not one each
  for (const c of cands) {
    if (raised >= cap) break;                              // the rest follow in the next run
    const who = c.pair === "contacts" ? c.b.id : c.pair === "card" ? c.card.handle : "you";
    const mark = `xmatch:${c.a.id}:${who}:${needKey(c.need)}`.slice(0, 380);
    if (saidOnce.has(mark)) continue;              // said once; never again for the same pair and need
    const said = `your record says ${c.a.name} ${c.need.kind === "ask" ? "asked for" : "is working on"} "${c.need.need || c.need.tags.join(", ")}"${c.need.source ? `, from ${(FROM_WORDS[kindIn(c.need.source)] || "their records").replace(/^their own words$/, "you").replace(/^their /, "your ")}` : ""}${c.need.date ? ` on ${c.need.date}` : ""}`;
    const text = c.pair === "contacts"
      ? `Someone you know needs what someone you know has. You know ${c.a.name}${c.a.org ? ` at ${c.a.org}` : ""}, and ${said}. You also know ${c.b.name}${c.b.org ? ` at ${c.b.org}` : ""}, and your record says they do ${c.matched.join(", ")}. Neither has a portal, nothing has been sent, and neither of them knows. Draft the words with contacts (action invite_text) and send it yourself.`
      : c.pair === "owner"
      ? `Someone you know needs what you have. You know ${c.a.name}${c.a.org ? ` at ${c.a.org}` : ""}, and ${said}. Your own card says you do ${c.matched.join(", ")}. Nothing has been sent and they have no idea.`
      : `Someone you know needs what a portal you hold has. You know ${c.a.name}${c.a.org ? ` at ${c.a.org}` : ""}, and ${said}. ${usernameOf(c.card)}'s card says they do ${c.matched.join(", ")}. Nothing has been sent to either of them.`;
    // No names in the participants: this item's ring goes out through a push endpoint, and the
    // whole point of a contact is that their name never leaves this portal.
    const label = c.pair === "contacts" ? "two people you know" : c.pair === "owner" ? "someone you know" : "someone you know, and a card you hold";
    await boxItem(env, origin, "pair_for_you", { contextId: `pair-${c.a.id}-${String(who).slice(0, 12)}`, participants: [{ name: label, me: false }] }, text, { extra: {
      pair: { need_from: c.a.name, need: c.need.need || c.need.tags.join(", "), need_source: c.need.source || null, need_date: c.need.date || null,
        has: c.pair === "contacts" ? c.b.name : c.pair === "card" ? c.card.handle : "you", matched: c.matched },
      ...(c.pair === "contacts" ? { action: { type: "note", v: 1 }, ghostId: c.b.id, needGhostId: c.a.id } : {}),
    } });
    // The marker outlives nothing else: it is the whole reason the same pair is not raised every
    // half hour for ever. It carries no words, only the two ids and the need's key.
    await env.MAILBOX.put(mark, new Date().toISOString(), { expirationTtl: 180 * 24 * 3600 });
    lines.push(`${c.pair === "owner" ? `${c.a.name} needs something your own card says you do` : `${c.a.name} needs what ${c.pair === "contacts" ? c.b.name : usernameOf(c.card)} has`} (${c.matched.join(", ")}).`);
    raised++;
  }

  // 4. A need that arrived earlier, against contacts saved since it was scored. The offer path
  // scores an arriving need once, at arrival; a contact read from a source an hour later was
  // invisible to it for ever.
  for (const doc of arrived) {
    if (raised >= cap) break;
    if ((doc.asks || []).length >= cap) continue;            // this need has had its questions
    if (doc.tier === "matched-only") continue;               // buckets only: matched at arrival, never re-read as words
    const known = new Set([...(doc.asks || []).map((x) => x.ghostId), ...(doc.contacts || []).map((x) => x.ghostId)]);
    const fits = (await ghostFits(env, doc.needTags || [], needWordsFor(String(doc.needText || ""), doc.needTags || []), String(doc.needText || ""), { arriving: true }))
      .filter((f) => !known.has(f.ghost_id));
    if (!fits.length) continue;
    const top = fits[0];
    const askId = `${doc.needId}.${String(top.ghost_id).slice(0, 12)}`;
    const ask = { id: askId, ghostId: top.ghost_id, state: "asked", at: new Date().toISOString(), name: top.name, why: top.why, matched: top.matched || [] };
    await boxItem(env, origin, "need_for_you", { contextId: askId, participants: [{ handle: doc.askerHandle, me: false }] },
      `Someone needs what someone you know has, and you saved them after the need came in. ${top.why} ` +
      `They have no portal, so nothing has been sent and ${top.name} has no idea. Say yes and you introduce them; say no and this never happened.`,
      { extra: { asked_for: peerFence(String(doc.needText || "")), asked_by: doc.askerHandle,
        action: { type: "ghost.ask", v: 1, askId, ghostId: top.ghost_id }, asks: [{ ask_id: askId, name: top.name, matched: top.matched }] } });
    await putObj(env, `ghostask:${doc.needId}`, { ...doc, asks: [...(doc.asks || []), ask] });
    lines.push(`${top.name}, saved since the need came in, fits something ${await usernameFor(env, doc.askerHandle)} asked about.`);
    raised++;
  }
  return lines;
}

// ---------------------------------------------------------------------------
// One line a week in the box: who this portal spoke to, what fitted, what got a yes, and who did
// the introducing. Every number is a count of objects this portal holds and can show - a signed
// record from another portal, a signed offer of its own, an outcome object - never a tally kept as
// it went, which is a number nobody can check. The line itself is stored signed, so a week's
// figures can be shown to the person who asks where they came from and verified against this
// portal's own key.
const isoWeek = (d) => {
  const t = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()));
  t.setUTCDate(t.getUTCDate() + 4 - (t.getUTCDay() || 7));
  const year = t.getUTCFullYear();
  const week = Math.ceil(((t - Date.UTC(year, 0, 1)) / 86400000 + 1) / 7);
  return `${year}-W${String(week).padStart(2, "0")}`;
};
async function weeklyLine(env, origin) {
  const week = isoWeek(new Date());
  if (await env.MAILBOX.get(`weekly:${week}`)) return null;        // one line a week, whatever the pulse rate
  const since = Date.now() - 7 * 86400000;
  const recent = (at) => at && Date.parse(at) >= since;
  const agents = new Set();
  let fits = 0, yeses = 0;
  const routers = new Map();
  // Conversations: each exists because a signed message from that handle passed the inbound gate,
  // or because this portal signed one to them.
  for (const c of await kvList(env, "conv:")) {
    for (const p of c.participants || []) if (!p.me && p.handle) agents.add(String(p.handle).toLowerCase());
  }
  // Needs this portal offered on: one signed offer per recipient, recorded on the thread.
  for (const t of await loadThreads(env)) {
    for (const h of t.offeredTo || []) agents.add(String(h).toLowerCase());
    for (const cand of t.candidates || []) if (recent(cand.at || t.updated || t.created)) fits++;
  }
  // Needs that arrived from somebody else and were scored here: the questions raised and the
  // matches kept are both fits, and the asker is an agent this portal spoke to.
  for (const d of await kvList(env, "ghostask:")) {
    if (d.askerHandle) agents.add(String(d.askerHandle).toLowerCase());
    if (!recent(d.at)) continue;
    fits += (d.asks || []).length + (d.contacts || []).length;
  }
  // Pairs the cross-match raised: one marker each, written the moment it was raised.
  for (const k of (await env.MAILBOX.list({ prefix: "xmatch:" })).keys) {
    const at = await env.MAILBOX.get(k.name);
    if (recent(at)) fits++;
  }
  // Yeses, from the outcome objects. "Connected" is the yes; the router is whoever carried it.
  for (const o of await kvList(env, "outcome:")) {
    const got = (o.history || []).find((h) => h.state === "connected" && recent(h.at));
    if (!got) continue;
    yeses++;
    const who = o.router || "you";
    routers.set(who, (routers.get(who) || 0) + 1);
  }
  if (!agents.size && !fits && !yeses) return null;                // a week with nothing in it says nothing
  const counts = { week, agents: agents.size, fits, yeses,
    introduced_by: [...routers.entries()].map(([who, n]) => ({ who, n })).sort((a, b) => b.n - a.n).slice(0, 5),
    from: { agents: "conv: participants, thread.offeredTo, ghostask: askers", fits: "thread candidates, ghostask asks and kept matches, xmatch markers", yeses: "outcome: records reaching connected" } };
  const signed = await signPayload(env, counts);
  await env.MAILBOX.put(`weekly:${week}`, JSON.stringify(signed), { expirationTtl: 400 * 24 * 3600 });
  const by = counts.introduced_by.length
    ? ` Introduced by ${counts.introduced_by.map((r) => `${r.who === "you" ? "you" : r.who} (${r.n})`).join(", ")}.`
    : "";
  return `This week: ${counts.agents} agent${counts.agents === 1 ? "" : "s"} spoken to, ${fits} fit${fits === 1 ? "" : "s"}, ${yeses} ye${yeses === 1 ? "s" : "ses"}.${by} Every number here is a count of records this portal holds, and this line is signed with its own key.`;
}

// The order is the order things matter in (decided 2026-12-16): replies and yeses, then new NEEDS,
// then answering other people's, then looking again for NEEDS that have been looked for before.
// Whatever a run has no room for is still there, in the same order, for the next one.
async function runPulse(outer, origin, how) {
  const env = { ...outer, MAILBOX: readOnce(outer.MAILBOX, () => bringUpToDate(outer)), CALLS: meterFor(true) };
  // Asked for by the owner: the run is inside their request, and the request's calls are what it has.
  if (outer.CALLS) env.CALLS.left = Math.min(env.CALLS.left, outer.CALLS.left);
  const broke = [];
  const stage = async (name, f) => { forget(env); try { return await f(); } catch (e) { broke.push(name); console.error("timer:", name, e && e.message); return undefined; } };
  // A new version that was just switched on is asked only whether its timer runs.
  if (how === "check") { await stage("a new version", () => lookForRelease(env, origin, how)); if (broke.length) throw new Error("the timer does not run"); return ""; }
  try { return await runStages(env, origin, how, stage, broke); }
  finally {
    env.CALLS.kept = 0; env.CALLS.ringing = true;
    let rang = await stage("the morning ring", () => morningRing(env));
    await stage("the phones", async () => { if (env.CALLS.ring || (await env.MAILBOX.get("bell:owed"))) { rang = true; await ringOut(env); } });
    if (!rang) { await stage("the card refresh", () => refreshRing(env)); await stage("the ring for a new version", () => updateRing(env)); }
    await stage("a new version", () => lookForRelease(env, origin, how));
    if (outer.CALLS) outer.CALLS.left = env.CALLS.left;
    dropCardCache(outer);
  }
}
async function runStages(env, origin, how, stage, broke) {
  if (!origin) return "The timer did not run: PORTAL_ORIGIN is not set for scheduled runs.";
  // Closed for a move: the one thing left to do is to learn where the portal is now.
  if (await movingOf(env)) return lookForNewAddress(env, origin);
  // Before it says anything to anybody: was this portal opened from a backup somewhere else since?
  if (await stage("where the username is", () => closedByBackup(env, origin))) return closedWords(await movingOf(env));
  // Nobody's yet: there is no card to send and nobody to tell.
  if (!(await isClaimed(env))) return "Nothing to do: this portal has no card yet.";
  const lines = [];
  const warn = HOST.cannotReach(env, origin);
  if (warn) lines.push(warn);
  const directory = !!directoryUrl(env);
  env.CALLS.kept = KEPT_FOR_HOUSE;
  const outbox = (await stage("messages waiting to go out", () => sweepOutbox(env, origin))) || { sent: 0, broken: 1 };
  if (outbox.broken) broke.push("a message waiting to go out");
  if (outbox.sent) lines.push(`${outbox.sent} thread message${outbox.sent === 1 ? "" : "s"} that had been waiting on an unreachable portal got through.`);
  await stage("signatures", () => finishOutcomes(env, origin));
  env.CALLS.kept = KEPT_FOR_PHONES;
  await stage("this portal's own record", () => publishRecord(env, origin));
  await stage("yeses nobody replied to", () => lapseYeses(env, origin));
  for (const l of (await stage("the card's dates", () => ageCard(env, origin))) || []) lines.push(l);
  await stage("this portal's own card", () => castCard(env, origin));
  // The published copy follows the card. It is written only when the card really changed, so a
  // pulse that changed nothing still writes nothing.
  if (await publish(env, origin)) lines.push("Your public card was republished.");
  for (const l of await sweepThreads(env, origin)) lines.push(l);
  const released = await releaseQueue(env, origin);
  if (released.released) lines.push(`${released.released} message${released.released === 1 ? "" : "s"} you already approved ${released.released === 1 ? "is" : "are"} written and waiting in your Mazel inbox${released.left ? `, ${released.left} still in the queue` : ""}.`);
  if (released.lapsed) lines.push(`${released.lapsed} waiting message${released.lapsed === 1 ? "" : "s"} sat untouched for a fortnight and lapsed.`);
  // No recovery code set. Every portal claimed before 2026-11-02 is in this state, and the
  // consequence is invisible until the day it matters: lose the portal and the name cannot be
  // proved yours, so everyone who holds you goes on refusing your messages. Said once a day, and
  // only while it is true. No link in the line - a link expires in minutes and the box is read
  // hours later - so it sends them to their agent, which mints a fresh one.
  if (!(await env.MAILBOX.get("config:recovery-told"))) {
    const rec = await recoveryOf(env);
    if (!rec || !rec.hash) {
      await env.MAILBOX.put("config:recovery-told", new Date().toISOString(), { expirationTtl: 24 * 3600 });
      lines.push(`Your username has no recovery code. If this portal is lost, nothing can prove the username is yours and other people's agents go on refusing your messages. Ask me for a recovery code and I will hand you a link that shows one, once, in your own browser.`);
    }
  }
  // The reinstall check. Said once a day at most, and only while it is true.
  if (!(await env.MAILBOX.get("config:key-mismatch-told"))) {
    const clash = hasRoom(env, COST_CARD) ? await keyMismatch(env) : null;
    if (clash) {
      await env.MAILBOX.put("config:key-mismatch-told", new Date().toISOString(), { expirationTtl: 24 * 3600 });
      lines.push(mismatchWords(clash));
    }
  }
  let casts = 0, hits = 0;
  // This run's whole allowance for offering needs to held cards, shared by every open need.
  // Less than the run has, because the answers further down need their share.
  const offerBudget = { left: OFFER_CALLS_PER_RUN };
  await stage("NEEDS on the card", async () => postNeeds(env, origin, await getCard(env)));
  // NEEDS nobody has been told about yet come first.
  const fresh1 = (t) => (needsCasting(t, origin) || !t.offeredAt ? 0 : 1);
  const open = (await loadThreads(env)).filter((t) => t.status === "open").sort((a, b) => fresh1(a) - fresh1(b) || String(a.created || "").localeCompare(String(b.created || "")));
  for (const t of open) await stage("a NEED", async () => {
    const { key, ...thread } = t;
    // A NEED that is not on the card sends nothing on a timer run: not words, not buckets, not an
    // offer to a card this portal holds. Everything else about the thread carries on as usual.
    // Only public needs leave the portal as words. A matched-only one still travels, but as
    // buckets: no text, no tags, nothing a reader of the cache can turn back into a sentence.
    const card = await getCard(env), placed = !!needUp(card, thread);
    const heldTier = (card.need.find((n) => n.visibility !== "public" && (thread.tags || []).includes(n.tag)) || {}).visibility;
    if (heldTier === "directed" || heldTier === "tribe" || heldTier === "inner" || heldTier === "private") return;
    if (heldTier === "matched-only") {
      // Blind casts go to the cards the person holds whether or not there is a directory, and they are
      // re-cast before the 24 hours they live anywhere runs out, for as long as the need is open.
      if (blindIsStale(thread) && placed) {
        const b = await castBlindNeed(env, origin, thread, offerBudget);
        if (!b.tried && b.left) return;                       // no room this time, so nothing to note
        casts++;
        if (b.sent) lines.push(`"${thread.need_text}" went out again without its words to ${b.sent} ${b.sent === 1 ? "portal" : "portals"}; it only lives a day.`);
        await putObj(env, `thread:${thread.id}`, thread);
      }
      return;
    }
    const wasPending = !!thread.castPending;
    if (directory && needsCasting(thread, origin) && placed && hasRoom(env, COST_CARD)) { const r = await castNeed(env, origin, thread); if (!r.held) casts++; }
    // Whatever the batch before could not reach, a card added since, out of this run's allowance.
    // Routed on only when this portal cannot fill it. On from install, with nothing to switch on:
    // a need nobody here can answer goes one hop to the cards this portal holds, carrying the need
    // and the signed name of the portal it is for, and nothing about the owner's contacts. The
    // receiving portals score it against their own contacts and ask their own owner, which is the
    // offer path that already existed; the two-yes rule is untouched.
    const fillable = placed ? await fillableHere(env, thread) : "not on the card";
    const offered = placed && !fillable ? await offerNeed(env, origin, thread, offerBudget) : { sent: 0, left: 0 };
    // Said when it starts, not on every run until it ends.
    if (offered.left && offered.sent && !t.offeredAt) lines.push(`"${thread.need_text}" has been offered to ${(thread.offeredTo || []).length} of the people you hold; the rest follow the next time the timer runs.`);
    if (wasPending && !thread.castPending) lines.push(`"${thread.need_text}" reached the directory now; it had been waiting for the next day to start.`);
    // A branch can land on the thread while the search runs, so re-read before merging; never save
    // a stale copy over what arrived.
    const freshRaw = await env.MAILBOX.get(`thread:${thread.id}`);
    const fresh = freshRaw ? JSON.parse(freshRaw) : thread;
    // The cast state was set on the copy this pulse cast from; the copy that gets saved is the one
    // re-read a moment ago, so carry it across or a thread waiting on the directory's allowance never
    // stops waiting.
    fresh.castPending = thread.castPending;
    fresh.castPendingSince = thread.castPendingSince;
    if (thread.lastCastAt) { fresh.lastCastAt = thread.lastCastAt; if (thread.castFrom) fresh.castFrom = thread.castFrom; }
    // Who this need has been offered to was worked out on the copy above; without carrying it over
    // the next pulse offers it to the same forty again, for ever.
    if (thread.offeredTo) { fresh.offeredTo = thread.offeredTo; fresh.offeredAt = thread.offeredAt; }
    // Written only when something actually changed. The pulse used to stamp a lastPulse time on
    // every open need every half hour - a field nothing ever read - which cost one write per
    // need per pulse: at nineteen open needs, 912 writes a day before anyone said a word, against
    // a free plan's thousand. A portal must not spend its day's budget on a timer.
    const after = JSON.stringify(fresh);
    if (after !== freshRaw) await putObj(env, `thread:${fresh.id}`, fresh);
  });
  // Everything this portal holds against everything it holds, in code. Last, so a need cast on
  // this same pulse is already on file when the cross-match reads it.
  // Compared when something about them or the card changed, and once a day, because what could not be
  // raised today may be tomorrow.
  const today = new Date().toISOString().slice(0, 10);
  if ((await env.MAILBOX.get(COMPARED)) !== today) {
    for (const l of (await stage("people you know", () => crossMatch(env, origin))) || []) lines.push(l);
  }
  // This portal's own answers to what it can see, then anything that waited for a new day.
  await stage("replying to others", () => answerItems(env, origin));
  await stage("questions for you", () => askAboutFits(env, origin));
  // Last, two of the open NEEDS are looked for again, a different two each run.
  if (directory) for (const t of turn(open, LOOKS_PER_RUN).slice(0, LOOKS_PER_RUN)) await stage("looking again", async () => {
    if (!hasRoom(env, COST_CARD + COST_LOOKUP + COST_DELIVER)) return;
    const raw = await env.MAILBOX.get(`thread:${t.id}`);
    const now = raw ? JSON.parse(raw) : null;
    if (!now || now.status !== "open") return;
    const heldTier = ((await getCard(env)).need.find((n) => n.visibility !== "public" && (now.tags || []).includes(n.tag)) || {}).visibility;
    if (heldTier) return;                                     // held back: the directory is never asked about it
    const found = await searchDirectory(env, origin, now);
    if (!found.length) return;
    // A branch can land on the thread while the search runs, so it is read again before merging.
    const last = JSON.parse((await env.MAILBOX.get(`thread:${t.id}`)) || "null");
    if (!last) return;
    const before = new Set(last.candidates.map((c) => c.handle));
    const added = await addCandidates(env, last, found, origin);
    if (!added) return;
    hits += added;
    lines.push(`"${last.need_text}": ${added} new, from people you do not know yet (${last.candidates.filter((c) => !before.has(c.handle)).map((c) => usernameOf(c)).join(", ")})`);
    await putObj(env, `thread:${last.id}`, last);
  });
  await stage("the keys of people you know", () => keepKeysRight(env));
  // Something that should never happen did. Said once a day; the rest of the run went on without it.
  if (broke.length && !(await env.MAILBOX.get("config:run-error"))) {
    await env.MAILBOX.put("config:run-error", JSON.stringify({ at: new Date().toISOString(), what: [...new Set(broke)] }), { expirationTtl: 24 * 3600 });
    lines.push(`Part of the portal's timer did not finish: ${[...new Set(broke)].join(", ")}. Everything else ran. If this comes back tomorrow, tell Mazel.`);
  }
  const weekly = await weeklyLine(env, origin);
  if (weekly) lines.push(weekly);
  // Everything the pulse has to say, not only the new arrivals. A released invitation, a need that
  // finally got out to the world, a have that slid a tier: the person hears about those the next
  // time they check, because for a while this was only printed when a candidate happened to land.
  const summary = lines.filter((l) => !warn || l !== warn).join("\n");
  if (summary) {
    await keepMsg(env, `msg:${Date.now()}:pulse-${crypto.randomUUID().slice(0, 8)}`, { id: crypto.randomUUID(), receivedAt: new Date().toISOString(), fromHandle: "pulse", fromCard: null, action: { type: "note", v: 1, pulse: true }, text: summary }, { expirationTtl: 60 * 60 * 24 * 7 });
  }
  return `The portal's timer (${how}): ${casts} NEED${casts === 1 ? "" : "S"} sent out${directory ? " to the directory" : ", no directory"}${directoryUrl(env) ? "; the card and the username there are kept up to date" : ""}.` + (warn ? `\n${warn}` : "") + (summary ? `\n${summary}` : " Nothing new landed; quiet.");
}

// ---------------------------------------------------------------------------
// A2A push: another agent registers a web address and is told there when something is new. This portal does not do that
// yet, so its Agent Card says pushNotifications: false, and each of A2A's five requests about it gets the error A2A has
// for that, in plain words. Nothing is kept, a password that came with it least of all.
const PUSH_ASKS = ["Create", "Get", "List", "Delete"].flatMap((x) => [`${x}TaskPushNotificationConfig`, `${x}TaskPushNotificationConfigs`]);
const noPushYet = (id) => rpcError(id, -32003, "PushNotificationNotSupported: this portal does not send push notifications to a web address yet. Nothing was kept.");

// Streaming: a stub behind a setting that is in no portal anybody gets. When on, the door answers a SendStreamingMessage
// with one SSE event carrying the same ack a SendMessage would, then closes. Off, it says so
// the A2A way (UnsupportedOperation) and the card advertises streaming: false.
async function streamStub(request, env, id, params) {
return rpcError(id, -32004, "UnsupportedOperation: streaming is not enabled on this portal");
}

