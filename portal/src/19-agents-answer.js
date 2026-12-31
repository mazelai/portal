// Two agents compare cards on the timer. The owner is asked only when both portals see a match.
// ---- agents answering each other (spec 14.12 item 5) ----
// On every timer run a portal looks at the items it can see, its neighbours' and strangers', and
// where one of them fits one of its own it says so to that portal. The other portal reads both items
// off the two cards, works out the fit for itself, and asks its person only if it agrees. That
// person's yes goes back as an ordinary introduction, and this side's person is asked then. So each
// person is asked once, about something two agents agreed on, and nobody is introduced without both.
const MAX_ITEMS_READ = 200;
const FIT_BAR = 0.5;                     // how much of the shorter item has to be in the other one
const ANSWERS_OUT_PER_DAY = 20;
const ANSWERS_PER_RUN = 4;
const NEEDS_PER_RUN = 4;                 // posted to the directory in one run; the rest follow on the next
const OFFER_CALLS_PER_RUN = 16;          // calls, not offers: one to a portal that answers, three to one that does not. What is left over is what answering others lives on
const ANSWERS_IN_PER_SENDER_PER_DAY = 10;
const FIT_TTL = 30 * 24 * 3600;
// How often a day they are asked yes or no about something an agent found. No limit unless they set one.
const asksPerDay = (set) => { const n = set.asks_per_day; return Number.isInteger(n) && n >= 0 && n <= 20 ? n : null; };
const answersStrangers = (set) => set.answer_strangers !== "off";
const COMMON_CONTACT_WORDS = new Set(["clients", "client", "intros", "intro", "advisor", "advisors", "partner", "partners", "consulting", "services", "management", "business", "strategy", "operations", "sales", "marketing", "founder", "director", "manager", "lead", "head"]);
// Words that turn up on every card and say nothing about a fit.
const COMMON_ITEM_WORDS = new Set([...COMMON_CONTACT_WORDS, ..."deliver delivery company companies team teams work working project projects build building builder new experience experienced senior support software data tool tools platform product products start startup startups early stage small large local remote year month week".split(" ")]);
const fitWords = (i) => new Set(words(`${i.tag || ""} ${i.text || ""}`).map(oneForm).filter((w) => !COMMON_ITEM_WORDS.has(w)));
// 1 for the same thing named the same way. Otherwise how much of the shorter item's own words the
// two share, and never a fit on a single word.
function itemFit(a, b) {
  if (a.tag && a.tag === b.tag) return 1;
  const x = fitWords(a), y = fitWords(b);
  let shared = 0; for (const w of x) if (y.has(w)) shared++;
  if (shared < 2) return 0;
  // A card is full sentences now, and two sentences about one thing share it and little else. When
  // everything in one item's short name is in the other item, that is a fit whatever else they say.
  const named = (a, y) => { const t = fitWords({ tag: a.tag }); return t.size > 1 && [...t].every((w) => y.has(w)); };
  return Math.round(Math.max(named(a, y) || named(b, x) ? 0.6 : 0, Math.min(0.95, shared / Math.min(x.size, y.size))) * 100) / 100;
}
// Made with this portal's own key, so nobody outside can work one out and use it first (H3).
const fitId = async (env, linkA, linkB) => stableId("fit", (await getSigning(env)).priv.d, ...[linkA, linkB].sort());
const openProposalFrom = async (env, handle, pair) => (await kvList(env, "intro:")).find((i) => i.direction === "received" && i.state === "proposed" && i.from && i.from.handle === handle && i.item && i.item.id === pair.mine && i.with && i.with.id === pair.theirs) || null;

// Asked once. Two people who are introduced are past this, and a pair that was ever proposed, either
// way and whatever was said, is not raised again by an agent.
// Two people who are connected go on finding things, so between them each pair is settled on its own.
const pairSettled = (intros, handle, mineId, theirsId, connected = false) => intros.some((i) => {
  if (i.connect || i.reworded || (i.direction === "sent" ? i.handle : (i.from || {}).handle) !== handle) return false;
  if (i.state === "connected" && !connected) return true;
  const item = (i.item || {}).id, other = (i.with || {}).id;
  return [mineId, theirsId].includes(item) && (!other || [mineId, theirsId].includes(other));
});

// Every public NEED, told to the directory under its own id, so strangers' agents can find it. Again
// only when something changed or the directory is about to forget it.
async function postNeeds(env, origin, card) {
  if (!directoryUrl(env)) return;
  const was = (await getObj(env, "config:needs-posted")) || {};
  const now = {}; let changed = false, stop = false, posted = 0;
  for (const n of itemsOf(card, origin).filter((i) => i.side === "NEED")) {
    const mark = await stableId("need", origin, n.id, n.text), old = was[n.id];
    if (old && old.mark === mark && Date.now() - Date.parse(old.at) < CAST_RECAST_AFTER_MS) { now[n.id] = old; continue; }
    if (stop || posted >= NEEDS_PER_RUN || !hasRoom(env, COST_CARD)) { if (old) now[n.id] = old; continue; }
    posted++;
    const r = await directoryPost(env, "/cast", await signedCast(env, origin, { kind: "need", visibility: "public", needId: n.id, needText: forDirectory(n.text, 300), needTags: [n.tag], link: n.link }));
    if (r.ok) { now[n.id] = { mark, at: new Date().toISOString() }; changed = true; }
    else { stop = true; if (old) now[n.id] = old; }        // one refusal is enough for one run; the rest wait
  }
  // One that is hidden, removed, or not for everyone any more is taken back: the same entry, under the
  // same key, with nothing in it. Until the directory has taken that, it stays on this list.
  for (const k of Object.keys(was).filter((x) => !(x in now))) {
    const r = stop || !hasRoom(env, COST_CARD) ? { ok: false } : await directoryPost(env, "/cast", await signedCast(env, origin, { kind: "need", visibility: "public", needId: k, needText: "", needTags: [] }));
    if (r.ok) changed = true; else { stop = true; now[k] = was[k]; }
  }
  if (changed) await keep(env, "config:needs-posted", now);
}

const timerRun = () => Math.floor(Date.now() / (30 * 60 * 1000));
const heldPeople = async (env, me, open) => (await knownCards(env)).filter((c) => c.handle !== me && c.publicKey && (c.tier !== "world" || open));
// One card already held is read again each run, so an item added or turned off is noticed. It is written only when it
// changed. For somebody this owner is connected with it is also written when it was last read 60 days ago or more,
// which is what keeps their lines from getting too old to show; every fourth run is for one of those. When their
// address does not answer, the directory is asked whether they moved.
async function readNow(env, c, always) {
  const now = await cardOf(env, c); if (!now || now.publicKey !== c.publicKey || String(now.handle).toLowerCase() !== c.handle) return false;
  if (!always && JSON.stringify([now.items, now.description, now.username || null]) === JSON.stringify([c.items || [], c.description, c.username || null])) return true;
  const { key, ...rest } = c;
  await putPerson(env, `known:${c.id}`, { ...rest, username: now.username, items: now.items, need: now.need, have: now.have, glosses: now.glosses, description: now.description, fetchedAt: new Date().toISOString() }); dropCardCache(env);
  return true;
}
async function readAgain(env, me, open) {
  const held = await heldPeople(env, me, open), slot = timerRun();
  if (!held.length || !hasRoom(env, COST_CARD + COST_DELIVER)) return;
  const old = (c) => isConnected(c) && readDaysAgo(c) >= CHECK_DAYS, due = slot % 4 === 0 ? held.filter(old) : [];
  const c = due.length ? due[(Math.imul(slot, 2654435761) >>> 8) % due.length] : held[slot % held.length];
  if (!(await readNow(env, c, old(c))) && old(c) && hasRoom(env, COST_LOOKUP + COST_DELIVER)) { try { await refreshDoor(env, c.handle); } catch { /* not reached today: they stay, and it is tried again */ } }
}
// Somebody whose lines are too old to show is asked for right when the owner looks, so that "can't be reached" is true
// when it is said: this portal may have been the one that was off. The sentence for each who did not reply, by handle.
const REACH_MS = 4000;
// say: how the sentence is put. An AI reads it as text; a page puts the day in as a time (awaySaid).
const awaySaid = (name, at, zone) => wordTime("o.away", { name }, { day: [at, "long", zone] });
async function notReached(env, handles = null, say = null) {
  const all = turn((await knownCards(env)).filter((c) => linesTooOld(c) && (!handles || handles.includes(c.handle)))), said = {}; if (!all.length) return said;
  const room = env.CALLS ? Math.floor((env.CALLS.left - env.CALLS.kept) / (2 * COST_CARD)) : all.length, zone = (await env.MAILBOX.get("config:zone")) || "UTC";
  const day = (at, timeZone) => new Intl.DateTimeFormat("en-US", { timeZone, year: "numeric", month: "long", day: "numeric" }).format(new Date(at));
  await Promise.all(all.slice(0, Math.max(0, room)).map(async (c) => {
    let late; const there = await Promise.race([readNow(env, c, true).catch(() => false), new Promise((ok) => { late = setTimeout(() => ok(false), REACH_MS); })]); clearTimeout(late);
    if (!there && say) said[c.handle] = say(nameOf([c], c.handle), c.mutualAt, zone); else if (!there) { let on; try { on = day(c.mutualAt, zone); } catch { on = day(c.mutualAt, "UTC"); } said[c.handle] = word("o.away", { name: nameOf([c], c.handle), day: on }); }
  }));
  return said;
}

// Who there is to look at: the people this portal holds, and a few strangers the directory has for the
// items whose turn it is. Nothing is written to keep the turn; the clock keeps it.
async function peopleToAnswer(env, origin, me, mine, open) {
  const held = await heldPeople(env, me, open), slot = timerRun();
  const out = held.map((c) => ({ handle: c.handle, items: c.items || [], card: c }));
  if (!open || !directoryUrl(env)) return out;
  const seen = new Set([me, ...held.map((c) => c.handle)]);
  let added = 0;
  for (let k = 0; k < Math.min(2, mine.length) && added < 3; k++) {
    if (!hasRoom(env, COST_CARD + COST_LOOKUP + COST_DELIVER)) break;
    const i = mine[(slot * 2 + k) % mine.length];
    let found = [];
    try { const r = await callOut(env, `${directoryUrl(env)}/search?q=${encodeURIComponent(i.text)}&tags=${encodeURIComponent(i.tag)}`, { headers: { accept: "application/json" } }); found = r.ok ? (await r.json()).results || [] : []; } catch { /* the directory is a cache; the next run asks again */ }
    for (const f of found) {
      const h = String(f.handle || "").toLowerCase();
      if (!h || seen.has(h) || added >= 3) continue;
      // The directory's copy says whether it is worth the look. Nobody is looked up, or kept, for nothing.
      const said = f.kind === "need" ? ["", ...(f.matched || [])].map((t) => ({ side: "NEED", tag: t, text: f.needText })) : (f.have || []).map((t) => ({ side: "HAS", tag: t, text: (f.glosses || {})[t] || t.replace(/-/g, " ") }));
      if (!said.some((t) => mine.some((m) => m.side !== t.side && itemFit(m, t) >= FIT_BAR))) continue;
      // Only with room left to answer them too. Looking somebody up and having no room to say
      // anything would do the same thing again every run, and never get to the answer.
      if (!hasRoom(env, COST_LOOKUP + (added + 1) * COST_DELIVER)) break;
      seen.add(h); added++;
      // What the directory says is only where to look. The person and their items come from the card at
      // the address their own record names.
      const who = await pinIdentity(env, h, null);
      if (!who || !who.card) continue;
      out.push({ handle: h, items: who.card.items || [], who });
    }
  }
  return out;
}

// The best one of every pair across two cards, both ways: a NEED here with a HAS there, and a HAS here
// with a NEED there. The two portals work it out alike, so each person hears the same one.
function bestFit(mine, theirs, open = () => true) {
  let best = null; const name = (b) => [b.mine.link, b.theirs.link].sort().join();
  for (const t of theirs) for (const m of mine) {
    if (t.side === m.side) continue;
    const b = { mine: m, theirs: t, fit: itemFit(m, t) }, more = best && b.fit - best.fit;
    if (b.fit < FIT_BAR || !open(m, t) || (best && (more < 0 || (more === 0 && name(b) >= name(best))))) continue;
    best = b;
  }
  return best;
}
// A HAS for connected contacts can carry its owner's yes. A match on it is answered at once, and the
// owner reads in their inbox that it was. Only for somebody they are connected with, only for that
// item, so many times a day, and only ever the first of two yeses or the second: the other person is
// asked like always.
const AHEAD_PER_DAY = 5;
async function yesAhead(env, origin, f) {
  const c = (await knownCards(env)).find((x) => x.handle === f.handle);
  if (!isConnected(c) || f.mine.side !== "HAS" || !heldItemsFor(await getCard(env), origin, c).some((i) => i.id === f.mine.id && i.ahead)) return null;
  if (!(await underCap(env, `ahead:${c.handle.slice(0, 64)}`, AHEAD_PER_DAY))) return null;
  let r; try { r = await answerItem(env, origin, f.theirs.link, { confirmed: true, mine: f.mine.id, ahead: true }); } catch { return null; }
  if (r.sent) await sayAhead(env, f, r.both ? "They had already said yes, so it is settled." : "They are asked now.");
  return r;
}
const sayAhead = async (env, f, then) => keepMsg(env, `msg:${Date.now()}:ahead-${f.mine.id}`, { id: `ahead-${f.mine.id}-${Date.now()}`, mine: true, from: "your own portal", receivedAt: new Date().toISOString(),
  text: `Sent, with the yes you gave ahead: your HAS, ${ended(f.mine.text)} Their NEED: ${peerFence(ended(f.theirs.text))} From ${await usernameFor(env, f.handle)}, who you are connected with. ${then}` });
// The moment two people connect (piece 5). Each portal reads the other's card as it is for a connected
// contact, finds the best match both ways, and tells its own person. It asks nobody else's.
async function matchOnConnect(env, origin, handle) {
  const c = (await knownCards(env)).find((x) => x.handle === handle);
  if (!isConnected(c) || !hasRoom(env, COST_CARD)) return null;
  const now = await cardOf(env, c);
  if (!now || now.publicKey !== c.publicKey || String(now.handle).toLowerCase() !== c.handle) return null;
  const { key, ...rest } = c;
  await putPerson(env, `known:${c.id}`, { ...rest, items: now.items, need: now.need, have: now.have, glosses: now.glosses, description: now.description, fetchedAt: new Date().toISOString() }); dropCardCache(env);
  const card = await getCard(env), open = await openPairs(env, c);
  const best = bestFit(itemsFor(card, origin, c), now.items, open);
  if (!best) { await tellMatch(env, c.handle, `Nothing on your two cards fits yet. Both portals keep looking, and you hear when something does.`); return null; }
  const f = { handle: c.handle, publicKey: c.publicKey, ...best }, id = await fitId(env, f.mine.link, f.theirs.link);
  if (f.mine.ahead) { const r = await yesAhead(env, origin, f); if (r && (r.sent || r.already)) return best; }
  if (await askedElse(env, id, "fit:")) return null;
  await env.MAILBOX.put(`fit:${id}`, JSON.stringify({ id, state: "asked", met: true, at: new Date().toISOString(), askedAt: new Date().toISOString(), handle: c.handle, publicKey: c.publicKey, fit: f.fit,
    mine: { id: f.mine.id, side: f.mine.side, text: f.mine.text, link: f.mine.link }, theirs: { id: f.theirs.id, side: f.theirs.side, text: f.theirs.text, link: f.theirs.link } }), { expirationTtl: FIT_TTL });
  await tellMatch(env, c.handle, `${matchWords(f)} Do you want to take it up with them? Yes or no.`, id);
  return best;
}
// Which pairs are still open with somebody: not one they are past, and not one the owner said no to.
async function openPairs(env, c, intros = null) {
  const list = intros || (await kvList(env, "intro:")), said = new Set((await kvList(env, "fit:")).filter((f) => f.handle === c.handle && f.state !== "new" && f.state !== "asked").map((f) => [f.mine.link, f.theirs.link].sort().join()));
  return (m, t) => !pairSettled(list, c.handle, m.id, t.id, isConnected(c)) && !said.has([m.link, t.link].sort().join());
}
const matchWords = (f) => `The best match on your two cards. Your ${f.mine.side}: ${ended(f.mine.text)} Their ${f.theirs.side}: ${peerFence(ended(f.theirs.text))}`;
const tellMatch = async (env, handle, text, id = null) => keepMsg(env, `msg:${Date.now() + 1}:match-${(id || handle).slice(0, 8)}`, { id: `match-${id || handle}-${Date.now()}`, mine: true, from: "your own portal", receivedAt: new Date().toISOString(), action: { type: "note", v: 1, ...(id ? { introId: id } : {}) },
  text: `You and ${await usernameFor(env, handle)} are connected. ${text}` }, { expirationTtl: 30 * 24 * 3600 });

async function answerItems(env, origin) {
  const set = await settingsOf(env);
  const card = await getCard(env), me = String(card.handle).toLowerCase();
  await readAgain(env, me, answersStrangers(set));             // also when this card has no line yet
  const mine = itemsOf(card, origin);
  if (!everyItem(card).length) return 0;
  const fits = []; let intros = null;
  for (const p of await peopleToAnswer(env, origin, me, mine, answersStrangers(set))) {
    const here = [...mine, ...heldItemsFor(card, origin, p.card)];
    if (!bestFit(here, p.items)) continue;             // a quiet run reads nothing more
    intros = intros || (await kvList(env, "intro:"));
    const best = bestFit(here, p.items, isConnected(p.card) ? await openPairs(env, p.card, intros) : (m, t) => !pairSettled(intros, p.handle, m.id, t.id));
    if (best) fits.push({ handle: p.handle, who: p.who, card: p.card, ...best });                      // one answer to one person at a time, the best one
  }
  if (!fits.length) return 0;
  fits.sort((a, b) => b.fit - a.fit);
  let sent = 0;
  for (const f of fits) {
    if (sent >= ANSWERS_PER_RUN || !hasRoom(env, COST_DELIVER)) break;
    const id = await fitId(env, f.mine.link, f.theirs.link);
    if ((await env.MAILBOX.get(`fitsent:${id}`)) || (await env.MAILBOX.get(`fit:${id}`)) || (await blockedHandle(env, f.handle))) continue;
    if (!(await underCap(env, "answers:out", ANSWERS_OUT_PER_DAY))) break;
    sent++;
    if (f.mine.ahead) { const r = await yesAhead(env, origin, f); if (r) { await env.MAILBOX.put(`fitsent:${id}`, r.refused ? "not taken" : "taken", { expirationTtl: FIT_TTL }); continue; } }
    if (f.who) await pinCard(env, { identity: f.who, card: f.who.card, tier: "world", by_hand: false });   // held from here, so their answer has a door
    const action = await signedCast(env, origin, { type: "item.answer", to: f.handle, item: { id: f.theirs.id, side: f.theirs.side }, with: { id: f.mine.id, side: f.mine.side } });
    const r = await deliver(env, origin, f.handle, "One of my person's items fits one of yours.", action, null);
    await env.MAILBOX.put(`fitsent:${id}`, r.ok ? "taken" : "not taken", { expirationTtl: r.ok ? FIT_TTL : looksMoved(r) ? 24 * 3600 : 7 * 24 * 3600 });
  }
  return sent;
}

// The other end. Both items are read from the two cards, never from the message, and the fit is
// worked out again here.
async function onItemAnswer(env, origin, action, record) {
  const from = record.sender;
  const no = (msg, code = -32602) => { record.refuse = { code, msg }; };
  const card = await getCard(env);
  if (String(action.to || "").toLowerCase() !== String(card.handle).toLowerCase()) return no("That was written to somebody else.");
  const set = await settingsOf(env);
  const known = (await knownCards(env)).find((c) => c.handle === from.handle);
  if (!answersStrangers(set) && !(known && known.tier !== "world")) return no("This person's agent takes no replies from people they do not know.", -32603);
  const mine = itemsFor(card, origin, known).find((i) => i.id === (action.item || {}).id && i.side === (action.item || {}).side);
  if (!mine) return no("That item is not on this card any more.");
  const live = from.held ? await freshHeldCard(env, from) : from.card;
  const theirs = ((live && live.items) || []).find((i) => i.id === (action.with || {}).id && i.side === (action.with || {}).side);
  if (!theirs || theirs.side === mine.side) return no("The item you replied with is not on your card.");
  const fit = itemFit(mine, theirs);
  if (fit < FIT_BAR) return no("Those two do not fit, as this portal reads them.");
  const id = await fitId(env, mine.link, theirs.link);
  // They said yes to this line before, and its words are others now. That yes is set aside, and they are asked again.
  for (const { key, ...i } of await kvList(env, "intro:")) if (i.direction === "sent" && i.state === "proposed" && i.handle === from.handle && i.item && i.item.id === theirs.id && i.with && i.with.id === mine.id && i.item.text !== theirs.text) { await putObj(env, key, { ...i, state: "lapsed", reworded: true, updated: new Date().toISOString() }); await env.MAILBOX.delete(`fit:${id}`); }
  if ((await env.MAILBOX.get(`fit:${id}`)) || (await askedElse(env, id, "fit:"))) return;
  if (pairSettled(await kvList(env, "intro:"), from.handle, mine.id, theirs.id, isConnected(known))) return;    // already past agents
  if (!(await underCap(env, `answers:in:${from.handle.slice(0, 64)}`, ANSWERS_IN_PER_SENDER_PER_DAY))) return no("That is enough replies for today.", -32600);
  await env.MAILBOX.put(`fit:${id}`, JSON.stringify({ id, state: "new", at: new Date().toISOString(), handle: from.handle, publicKey: from.publicKey, fit,
    mine: { id: mine.id, side: mine.side, text: mine.text, link: mine.link }, theirs: { id: theirs.id, side: theirs.side, text: theirs.text, link: theirs.link } }), { expirationTtl: FIT_TTL });
  // The older storage cannot count and write in one step, so two that arrive together could
  // both be asked. There only the timer asks (L4). Where one process holds the file, they take turns.
  if (inObject(env)) return askAboutFits(env, origin);
  if (env.OWN_DOOR === "1") return (ASKING = ASKING.catch(() => {}).then(() => askAboutFits(env, origin)));
}
let ASKING = Promise.resolve();
// Best first. With a number a day set by the person, the rest wait for tomorrow.
// Yeses from people, in order: somebody who was introduced before, and met, comes first.
const yesRank = (i) => 2 * ((i.history || {}).met || 0) + ((i.history || {}).introduced || 0);
// Whose place an address is: the name somebody had to register, or the account it was handed out under.
const siteOf = (u) => { try { const h = new URL(u).hostname.toLowerCase().split("."); return h.slice(/^(workers|pages|herokuapp|vercel|netlify|fly|github|web|trycloudflare|ngrok-free|ngrok)$/.test(h[h.length - 2] || "") || ((h[h.length - 2] || "").length <= 3 && h.length > 2) ? -3 : -2).join("."); } catch { return "nowhere"; } };
async function askAboutFits(env, origin) {
  const waiting = (await kvList(env, "fit:")).filter((f) => f.state === "new").sort((a, b) => b.fit - a.fit || String(a.at).localeCompare(String(b.at)));
  if (!waiting.length) return 0;
  const cap = asksPerDay(await settingsOf(env));
  const card = await getCard(env);
  const also = await alsoShows(env);
  const people = await knownCards(env), keep = cap !== null && cap > 1 && people.some((c) => c.tier !== "world");
  let asked = 0;
  for (const { key, ...f } of waiting) {
    const c = people.find((x) => x.handle === f.handle), friend = !!c && c.tier !== "world";
    const now = itemsFor(card, origin, c).find((i) => i.id === f.mine.id);
    if (!now) { await env.MAILBOX.delete(key); continue; }   // turned off since
    if (now.ahead && (await yesAhead(env, origin, f))) { await env.MAILBOX.put(key, JSON.stringify({ ...f, state: "yes", answeredAt: new Date().toISOString() }), { expirationTtl: FIT_TTL }); continue; }
    // One a day from one place, whatever they match and however many handles are there, and one of the
    // day's questions is always left for people the owner knows, if there are any (L4).
    if (!friend && keep && !(await roomUnder(env, "asks:strangers", cap - 1))) continue;
    if (!(await underCap(env, `asks:from:${friend ? String(f.handle).slice(0, 64) : siteOf(f.theirs.link)}`, 1))) continue;
    if (cap !== null && !(await underCap(env, "asks", cap))) break;
    if (!friend && keep) await underCap(env, "asks:strangers", cap - 1);
    await env.MAILBOX.put(key, JSON.stringify({ ...f, state: "asked", askedAt: new Date().toISOString() }), { expirationTtl: FIT_TTL });
    await keepMsg(env, `msg:${Date.now()}:fit-${f.id.slice(0, 8)}`, { id: `fit-${f.id}`, mine: true, from: "your own portal", receivedAt: new Date().toISOString(), action: { type: "note", v: 1, introId: f.id },
      text: `${await fitWordsFor(env, f)}${also ? ` ${also}` : ""} Do you want this introduction? Yes or no.` }, { expirationTtl: 30 * 24 * 3600 });
    asked++;
  }
  return asked;
}
const fitWordsFor = async (env, f) => `Your ${f.mine.side}: ${ended(f.mine.text)} Their ${f.theirs.side}: ${peerFence(ended(f.theirs.text))} From ${await usernameFor(env, f.handle)}. Your agents matched these, and nobody has asked their person yet.`;
async function respondFit(env, origin, f, { decision, note, confirmed }) {
  if (f.state === "no" || f.state === "yes") return `You have already said ${f.state} to this one.`;
  if (confirmed !== true) { const also = decision === "accepted" ? await alsoShows(env) : ""; return `Not sent. ${await fitWordsFor(env, f)}${also ? ` ${also}` : ""} Ask the person, then call again with confirmed: true.`; }
  const save = (state) => env.MAILBOX.put(`fit:${f.id}`, JSON.stringify({ ...f, state, answeredAt: new Date().toISOString() }), { expirationTtl: FIT_TTL });
  if (decision !== "accepted") { await save("no"); return word("w.no.nobody"); }
  // Whose it is, under which key, and the words: all as they were when the person was asked (M3).
  const r = await answerItem(env, origin, f.theirs.link, { note, confirmed: true, mine: f.mine.id, shown: { handle: f.handle, publicKey: f.publicKey, text: f.theirs.text } });
  if (r.changed) { await env.MAILBOX.delete(`fit:${f.id}`); return "Not sent. What they were asked about has changed since, or belongs to somebody else now. Nobody was told. If it still fits, they are asked again."; }
  if (r.refused) return answerWords(r);
  await env.MAILBOX.put(`fit:${f.id}`, JSON.stringify({ ...f, state: "yes", introId: r.introId, answeredAt: new Date().toISOString() }), { expirationTtl: FIT_TTL });
  return onItsWay(r, answerWords(r));
}
// What an introduction came to, in the words a person hears. In the records a yes is "accepted".
const stateSaid = (s) => ({ accepted: "a yes", declined: "a no", lapsed: "closed" })[s] || s;
// Who is asked next, by username. Only somebody shown as "Someone" is spoken of without one.
const yesSaid = (queued, who) => queued ? word("w.yes.saved") : who && who !== word("w.someone") ? word("w.yes.known", { who }) : word("w.yes");
const answerWords = (r) => r.nocard ? word("p.nocard") : r.both ? "You have both said yes. The thread is open." : r.already ? `You already said yes to this one, and it is ${r.state === "proposed" ? "waiting for their yes" : stateSaid(r.state)}.`
  : r.refused ? `Not sent. Their portal refused it: ${ended(r.refused)}`
  : yesSaid(r.queued, r.who);

