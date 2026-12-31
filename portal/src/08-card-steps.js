// What a change would do to the card, and the steps an AI is given to write it, refresh it and finish setup.
const itemSide = (v) => { const s = String(v || "").toUpperCase(); return s === "NEED" || s === "NEEDS" ? "NEED" : s === "HAS" || s === "HAVE" ? "HAS" : null; };
const tierOfItem = (card, side, tag) => (side === "HAS" ? (card.haveTier || {})[tag] || "public" : ((card.need || []).find((n) => n.tag === tag) || {}).visibility || "public");
const everyItem = (card) => [...(card.have || []).map((tag) => ({ side: "HAS", tag })), ...(card.need || []).map((n) => ({ side: "NEED", tag: n.tag }))]
  .map((i) => ({ ...i, no: ((card.extra || {})[i.tag] || {})[i.side === "HAS" ? "no" : "needNo"] || ((card.extra || {})[i.tag] || {}).no, tier: tierOfItem(card, i.side, i.tag), text: itemText(card, i.tag), since: (card.seenAt || {})[i.tag] || null, from: fromKinds(witnessesOf(card, i.tag)), ...Object.fromEntries(["waits", "where", "refreshed", "until", "stays", "was", "added", "means"].filter((k) => k !== "stays" || i.side === "NEED").map((k) => [k, k === "waits" ? heldFor(((card.extra || {})[i.tag] || {}).waits) : ((card.extra || {})[i.tag] || {})[k] || null])) }));
// Nothing is kept back any more. A line an earlier version kept back stays where its owner last saw it until they say so.
const heldFor = (w) => (!w || [HID, RAN_OUT].includes(w) || String(w).startsWith(SETTLED) ? w || null : HELD_BEFORE);
const goodItem = (i) => i.tier === "public" && !!i.text;
function cardBar(card) {
  const good = everyItem(card).filter(goodItem), has = good.filter((i) => i.side === "HAS").length, needs = good.length - has;
  return { has, needs, met: has >= CARD_BAR.HAS && needs >= CARD_BAR.NEED };
}
const barWords = (b) => `the card has ${b.has} HAS and ${b.needs} NEED${b.needs === 1 ? "" : "S"} up, and it is worth reading at ${CARD_BAR.HAS} HAS and ${CARD_BAR.NEED} NEEDS`;

// A short name for matching, made only of words the sentence itself says, so it can say nothing more.
function tagFor(card, text, wish) {
  const said = String(text).toLowerCase().split(/[^a-z0-9]+/).filter(Boolean);
  const ok = (p) => said.some((w) => w === p || (p.length > 3 && w.startsWith(p)) || (w.length > 3 && p.startsWith(w)));
  const taken = (t) => (card.have || []).includes(t) || (card.need || []).some((n) => n.tag === t);
  const own = [...fitWords({ text })].filter((w, at, l) => !OPENERS.has(w) || l.every((x) => OPENERS.has(x)));
  let parts = normalizeTag(wish).split("-").filter((p) => p && ok(p)).slice(0, 4);
  if (!parts.length) parts = own.slice(0, 3);
  const cut = (l) => normalizeTag(l.join("-").slice(0, 48));
  let tag = cut(parts);
  for (const w of own) { if (tag && !taken(tag)) break; if (!parts.includes(w)) { parts.push(w); tag = cut(parts); } }
  for (let n = 2; !tag || taken(tag); n++) tag = `${cut(parts).slice(0, 44) || "item"}-${n}`;
  return tag;
}

// What a write would do, worked out without writing. The page for a connector that may not write shows
// the same answer.
function planCard(card, args, knows, off = [], owner = false) {
  const next = { ...card, have: [...(card.have || [])], need: (card.need || []).map((n) => ({ ...n })), haveTier: { ...(card.haveTier || {}) }, witnesses: { ...(card.witnesses || {}) }, seenAt: { ...(card.seenAt || {}) }, glosses: { ...(card.glosses || {}) }, extra: { ...(card.extra || {}) } };
  const wrong = [], changed = [], learned = {};
  const list = Array.isArray(args.items) ? args.items : [];
  if (args.persona !== undefined) {
    const g = guardText(memSafe(args.persona, ITEM_TEXT), knows);
    if (whoseIsIt(g)) wrong.push({ item: "persona", why: whoseIsIt(g) });
    else next.description = g.text;
  }
  list.slice(0, MAX_ITEMS_A_WRITE).forEach((raw, at) => {
    const i = raw && typeof raw === "object" ? raw : {}, side = itemSide(i.side);
    const no = (why) => wrong.push({ item: at + 1, text: String(i.text || "").slice(0, ITEM_TEXT), why });
    const said = memSafe(i.text, ITEM_TEXT + 200).replace(/\s+/g, " "), kinds = fromKinds(Array.isArray(i.from) ? i.from : String(i.from || "").split(","));
    // What they say today needs no record behind it (2026-12-23): it is taken in their own words.
    const spoken = kinds.length === 1 && kinds[0] === "owner" && !i.asked && !i.closing;
    const bad = [], g = guardText(said, knows), why = whoseIsIt(notEnglish(said) ? { ...g, unknown: detailsIn(g.text).found.map((d) => d.raw).filter((d) => g.unknown.includes(d)) } : g);
    if (!side) bad.push('side is "HAS" or "NEED".');
    if (!said) bad.push("text: there is no sentence in it.");
    else if (said.length > ITEM_TEXT) bad.push(`text: it is ${said.length} characters and ${ITEM_TEXT} is the most.`);
    else if (why) bad.push(`text: ${why}`);
    // What they mean by a saying goes out with the item: what was sent with it, or what is on file.
    const book = knows && knows.sayings && knows.sayings.list.length ? knows.sayings : null, meant = [];
    if (book && said) for (const s of sayingsIn(book.list, g.text)) {
      const e = (Array.isArray(i.sayings) ? i.sayings : []).find((x) => x && typeof x === "object" && sayingKey(x.saying) === sayingKey(s)), onFile = book.means[sayingKey(s)];
      if (e) { const m = meansOf(s, e, knows); if (m.bad) bad.push(m.bad); else if (m.ok) meant.push({ ...m.ok, sent: true }); }
      else if (onFile && onFile.means) meant.push({ says: s, means: onFile.means, where: onFile.where, when: onFile.when });
    }
    // The day it was last true, as far as it was said. Nothing is stopped for a date that is missing or odd.
    const day1 = String(i.seen || "").trim(), when = /^\d{4}-\d{2}(-\d{2})?$/.test(day1) ? Date.parse(day1.length === 7 ? `${day1}-01` : day1) : NaN, seen = Number.isFinite(when) && when <= Date.now() + 24 * 3600 * 1000 ? day1 : dayNow();
    const record = memSafe(i.where || (spoken ? "what they said" : ""), 200).replace(/[()]/g, "").replace(/\s+/g, " "), closing = memSafe(i.closing, 200);
    // A NEED is something they are still looking for. When their own AI says what settled it, it is not one.
    if (side === "NEED" && !owner && closing && !NO_SIGN.test(closing)) bad.push(`closing: it is settled ("${closing.slice(0, 80)}"), so it is not a NEED. Leave it out${i.no != null ? `, and send number ${i.no} in settled` : ""}.`);
    if (bad.length) return no(bad.join(" "));
    const asked = typeof i.asked === "string" ? memSafe(i.asked, 200) : "";
    const items = everyItem(next), w1 = fitWords({ text: g.text });
    const like = (t) => t.side === side && (t.text.toLowerCase() === g.text.toLowerCase() || itemFit({ text: t.text }, { text: g.text }) >= 0.8);
    // The same thing said again is written over the old one. Two things that are only alike are two items.
    const same = (t) => { if (!like(t)) return false; const w2 = fitWords({ text: t.text }); return [...w1].filter((w) => w2.has(w)).length / Math.max(w1.size, w2.size, 1) >= 0.9; };
    const at2 = i.no != null ? items.find((x) => x.no === Number(i.no)) : items.find(same);
    if (i.no != null && (!at2 || at2.side !== side)) return no(`there is no ${side} number ${i.no} on this card.`);
    if (!at2 && off.some(like)) return no("they took this off their card. It goes back only when they ask, with card_items.");
    // Nearly the same as a line that not everybody may see: it is that line in other words, and only they say who sees it.
    // A line that ran out or was settled is not one of those.
    const hidden = !at2 && !owner && items.find((t) => t.tier !== "public" && t.waits !== RAN_OUT && !String(t.waits || "").startsWith(SETTLED) && like(t));
    if (hidden) return no(`number ${hidden.no} says nearly this, and not everybody may see it. Leave this out, or send it with no: ${hidden.no}.`);
    if (!at2 && items.length >= MAX_CARD_ITEMS) return no(`this card holds ${MAX_CARD_ITEMS} and is full. Remove one first.`);
    const settledOn = at2 && String(at2.waits || "").startsWith(SETTLED) && at2.refreshed, last = settledOn && settledOn > String(at2.since || "") ? settledOn : (at2 && at2.since) || "";
    const newer = !at2 || !last || seen > String(last).padEnd(10, "-");
    if (at2 && side === "NEED" && (at2.waits === RAN_OUT || String(at2.waits || "").startsWith(SETTLED)) && !newer && !owner) return no(`number ${at2.no} came off their card. It goes back only with a record newer than ${sayDay(last)}, or when they say so.`);
    // The full read adds. A line that says this already stays as it is.
    if (args.full_read === true && at2 && at2.text !== g.text) return;
    const tag = at2 ? at2.tag : tagFor(next, g.text, i.tag);
    // What they hid stays hidden until they say otherwise. The exceptions: they say it themselves now,
    const found = at2 && at2.waits === HELD_BEFORE && (owner || spoken);
    // or it ran out or was settled and something newer shows them looking again.
    const back = at2 && side === "NEED" && (at2.waits === RAN_OUT || String(at2.waits || "").startsWith(SETTLED));
    const tier = back ? at2.was || "public" : at2 && at2.tier !== "public" && !found ? at2.tier : "public";
    if (!at2) { if (side === "HAS") next.have.push(tag); else next.need.push({ tag, visibility: tier }); }
    else if (side === "NEED") next.need.find((n) => n.tag === tag).visibility = tier;
    if (side === "HAS") next.haveTier[tag] = tier;
    next.glosses[tag] = g.text; next.seenAt[tag] = seen;
    next.witnesses[tag] = [...new Set([...(owner ? [OWNER_WITNESS] : []), ...(kinds.length || owner ? kinds : ["other"])])];
    const was = next.extra[tag] || {};
    const where = [record.slice(0, 80), asked && `said: "${asked}"`].filter(Boolean).join("; ").replace(/[()]/g, "");
    const { until, was: before, means: meantBefore, ...kept } = was, fresh = side !== "NEED" || newer || found;
    for (const m of meant) if (m.sent) learned[sayingKey(m.says)] = { means: m.means, where: m.where, when: m.when };
    next.extra[tag] = { ...kept, ...(where ? { where } : {}), ...(fresh ? { refreshed: dayNow() } : {}), ...(side === "NEED" && tier !== "private" && !was.stays ? { until: fresh || !until ? [addDays(owner || !isDay(seen) || daysSince(seen) >= NEED_DAYS ? dayNow() : seen, NEED_DAYS), fresh && !back && until ? until : ""].sort().pop() : until } : {}), ...(before && tier === "private" ? { was: before } : {}),
      waits: tier === "private" ? was.waits || null : null, ...(meant.length ? { means: meant.map(({ sent, ...m }) => m) } : {}) };
    if (!at2 || back || found) next.extra[tag].added = dayNow();
    changed.push({ side, tag, how: !at2 || back || found ? "new" : at2.text !== g.text ? "written" : fresh ? "newer" : "same", fresh, ...(g.out.length ? { took_out: g.out } : {}) });
  });
  if (list.length > MAX_ITEMS_A_WRITE) wrong.push({ item: MAX_ITEMS_A_WRITE + 1, why: `${MAX_ITEMS_A_WRITE} is the most in one call. Send the rest in the next.` });
  return { card: next, wrong, changed, learned };
}
// The NEEDS their records show are settled. Each comes off, kept for them with the words that settled it.
function settleNeeds(card, list, wrong) {
  let next = card; const hit = [];
  for (const one of Array.isArray(list) ? list.slice(0, MAX_ITEMS_A_WRITE) : []) {
    const i = everyItem(next).find((x) => x.no === Number(one && one.no) && x.side === "NEED"), sign = memSafe(one && one.sign, 100).replace(/[()]/g, "").replace(/\s+/g, " ");
    if (!i) { wrong.push({ settled: one && one.no, why: "there is no NEED with that number." }); continue; }
    if (sign.split(" ").filter(Boolean).length < 2) { wrong.push({ settled: i.no, why: "sign: the few words in the record that say it is settled, with the day." }); continue; }
    if (i.stays) { wrong.push({ settled: i.no, why: `NEED ${i.no} stays open until they remove it. Leave it, and tell them what the record says.` }); continue; }
    if (i.tier !== "private") { next = offCard(next, i, `${SETTLED}: ${sign}`); hit.push({ ...i, sign }); }
  }
  return { card: next, hit };
}
// Off the card and kept for the owner, who can put it back where it was.
function offCard(card, i, waits) {
  const { until, stays, ...x } = (card.extra || {})[i.tag] || {};
  return { ...card, need: card.need.map((n) => { if (n.tag !== i.tag) return n; const { open, ...m } = n; return { ...m, visibility: "private" }; }), extra: { ...card.extra, [i.tag]: { ...x, waits, was: i.tier, ...(waits === RAN_OUT ? {} : { refreshed: dayNow() }) } } };
}
// The card refresh: when one is due, and how one is done.
const refreshNext = (card) => (card.refreshed ? addDays(card.refreshed, REFRESH_EVERY) : dayNow());
const refreshDue = (card) => refreshNext(card) <= dayNow();
async function refreshAsk(env, daily = true) {
  // This goes with every reply, also one that only looks, so it writes nothing: a card that is not a
  // file yet is made into one by whatever needs it first.
  if (!(await env.MAILBOX.get("memory:card.md")) || !(await isClaimed(env)) || (await movingOf(env))) return null;
  const card = await getCard(env);
  const had = (await setupOf(env)) || {};
  if (had.fullRead === "wanted" && (await env.MAILBOX.get(AI_ON))) {
    return FULL_READ_ASK;
  }
  if (!refreshDue(card)) {
    if (!daily) return null;
    // Between two card refreshes: once a day at most, with the first reply of that day (2026-12-23). An always-on
    // agent hears it every day and a chat AI when a chat with Mazel opens. One small write on a day somebody is there.
    const last = String((await env.MAILBOX.get("config:read-asked")) || "") > String(card.refreshed || "") ? await env.MAILBOX.get("config:read-asked") : String(card.refreshed || "");
    if (last >= dayNow()) return null;
    await env.MAILBOX.put("config:read-asked", dayNow());
    return word("a.daily", { since: fullDay(last) }) + (await picksAsk(env, card));
  }
  return `CARD REFRESH IS DUE. ${card.refreshed ? `Their Mazel card was last refreshed on ${fullDay(card.refreshed)}` : "Their Mazel card has never been refreshed"}, and the portal's timer asks for one every ${REFRESH_EVERY} days. When you have done what they asked, call card_items with action "refresh" for the steps, and do them in this session. If you have no tool called card_items, your list is from before this portal was updated: call more_tools with name "card_items" and arguments {"action": "refresh"}. Ask them nothing. This line comes with every reply until it is done.`;
}
const knowOld = async () => "";
// The AI judges who fits and the portal keeps it (spec 14.15, 31): asked for whenever it has just read for them.
const picksAsk = async (env, card) => ((await guestsOpen(env)) && everyItem(card).some((i) => i.waits !== RAN_OUT) ? `\n\n${word("a.picks")}` : "");
function refreshSteps(env, card) {
  const all = everyItem(card), since = card.refreshed, line = (i) => `${i.no}. ${i.text} (${[evidence(i) || "no record kept", i.stays ? "stays open until they remove it" : i.until && `on the card until ${sayDay(i.until)}`].filter(Boolean).join("; ")})`, needs = all.filter((i) => i.side === "NEED" && i.tier !== "private"), has = all.filter((i) => i.side === "HAS" && i.tier !== "private");
  return [`${refreshDue(card) ? "CARD REFRESH IS DUE." : `NOT DUE until ${fullDay(refreshNext(card))}. Do it now only if they asked for it.`} Last card refresh: ${fullDay(since) || "never"}.`,
    `1. Read what is new. ${READ_ALL} Say what you opened in reached, like {"mail": true, "calls": true, "team_chat": false}. Ask them nothing. ${FOUR_FIRST.replace(/\n   If you can not tell[\s\S]*$/, "")}`,
    `2. For each NEED below, find the newest record about it, and do one of three things.
   Still looking: send it in items with its number in no, seen (the day of that record), where, asked (their words in it) and closing: "none".
   Settled (they passed, found someone, dealt with it, lost it): send {"no": 3, "sign": "passed on the bid, Dec 17"} in settled.
   Nothing newer: put its number in no_sign. It stays until its day and then comes off.
   One that stays open until they remove it is left as it is, unless you have a newer record that they are still looking.`,
    `3. Add what is new: a HAS that opens with what they can do for somebody, with the proof after it, and a NEED they are still looking for. ${word("a.only")}`,
    'Count again the words and phrases they use most across their mail, calls, notes and chats, and send them in their_words, like {"cold-chain": 14, "night shift": 9}. Write every sentence with those exact words. Never trade a word of theirs for a vaguer one.',
    'Count their sayings again too, a phrase of two to six words heard on three or more calls or in three or more documents, and send them in sayings, like {"measure twice": 5}. When a line holds one, say in plain words what they can do, the way they explain it themselves, and then the saying, and send with that item what they mean by it.',
    '4. Call write_card once, with card_refresh: true and all of that. With nothing new, send items: []. Then send them tell_them, if there is one.',
    `NEEDS on the card:\n${needs.map(line).join("\n") || "none"}`, `HAS on the card:\n${has.map(line).join("\n") || "none"}`].join("\n\n");
}
// The brain dump (2026-12-23). At setup, and any day after: they talk, their AI splits it into lines.
const TELL_ME_MORE = "Tell me more. What do you NEED? What do you HAVE or can do? Ramble all you like.";
const DUMP = "config:brain-dump";
const FOUR_FIRST = [
  "Look for four things before anything else:",
  "   hiring, which is a NEED; wanting to be hired, which is a NEED, with a HAS for each thing they can do;",
  "   offering a product or a service, which is a HAS; and looking for one, which is a NEED.",
  "   Each of those lines says what exactly, for whom, where or remote, and by when, as far as you know it.",
  "   If you can not tell, ask once: \"Are you hiring, looking for work, selling something, or shopping for something?\"",
].join("\n");
const brainDumpSteps = (env, card) => [
  `Say this to them, word for word: "${TELL_ME_MORE}"`,
  "Then let them talk. If they already have, use what they said. They can skip it.",
  "1. Split what they said into separate lines, one thing in each, and lose none of them. A NEED is what they are looking for from somebody else. A HAS is what somebody else could reach them for: start it with \"Can\", with the proof after it if they gave one.",
  `2. ${word("a.only")} Keep their words. Take out the ums, the repeats and other people's names, phone numbers and addresses, and nothing else. Each line is a full sentence that names the exact thing.`,
  `3. ${FOUR_FIRST}`,
  '4. Call write_card with brain_dump: true and items, each with side, text and from: "said". Nothing goes up yet: it gives you every line to show them. When they say yes, send it again with confirmed: true. It needs no record, no date and no words of theirs beside it, because they said it today.',
  "5. If they talked about only one side, the portal gives you one question about the other. Ask it once.",
  `On the card already, so do not write these again:\n${everyItem(card).map((i) => `${i.no}. ${i.side}: ${i.text}`).join("\n") || "nothing"}`,
].join("\n\n");
// The full read (2026-12-23). A card that came in a link holds what fits in a link. The first AI that
// connects is asked, with every reply until it is done, to read everything and send what did not fit.
const FULL_READ_ASK = `THE FULL READ IS NOT DONE. Their card came in a link, and a link holds only about a dozen lines. Do it now, in this session, by yourself: call card_items with action "full_read" for the steps. If you have no tool called card_items, call more_tools with name "card_items" and arguments {"action": "full_read"}. What it finds goes on their card. Then show them the one line it gives you. This line comes with every reply until it is done.`;
const readIsWanted = async (env) => ((await setupOf(env)) || {}).fullRead === "wanted";
const fullReadSteps = (card, said = false) => [
  said ? word("a.mazel") : "",
  `THE FULL READ. ${READ_ALL} Ask them nothing while you read.`,
  FOUR_FIRST.replace(/\n   If you can not tell[\s\S]*$/, ""),
  `NEEDS are the weak side, so look hardest there: what they asked for, searched for or said they lack in the last ${NEED_DAYS} days. Read what came after each one, and leave out what is settled.`,
  word("a.only"),
  "Send every true HAS and NEED that is not on the card yet, the strongest first. There is no cap. Use the words they use most, and the things they say over and over in calls and documents, each with their own explanation.",
  "Leave out other people's names, phone numbers and addresses. Their own go where they want them.",
  `Call write_card with full_read: true, reached, their_words, sayings, names and items. ${MAX_ITEMS_A_WRITE} is the most in one call, so send more calls the same way if there are more. They go on the card as you send them. When everything is sent, call it once more with full_read: true, reached and items: []. Then send them tell_them, which is one line.`,
  `On the card already, so do not send these again:\n${everyItem(card).map((i) => `${i.no}. ${i.side}: ${i.text}`).join("\n") || "nothing"}`,
].filter(Boolean).join("\n\n");
// "4 to 9 and 12"
function numberRuns(l) {
  const out = []; for (const n of [...l].sort((a, b) => a - b)) { const r = out[out.length - 1]; if (r && n === r[1] + 1) r[1] = n; else out.push([n, n]); }
  return joinWords(out.map(([a, b]) => (a === b ? `${a}` : `${a} to ${b}`)));
}
// The lines the last full read added, by number, for the one line at its end and for "show my new lines".
const fromFullRead = (card, setup) => everyItem(card).filter((i) => ((setup && setup.readAdded) || []).includes(i.no));
function fullReadDone(card, reached, setup) {
  const l = fromFullRead(card, setup), read = !reached ? "I read what I can open for you" : readLine(reached).replace(/^Read for this: your /, "I read your ").replace(/\.$/, "") || "I could open none of your tools";
  return l.length ? `${SPIRAL}${read}, and added ${l.length} ${l.length === 1 ? "line" : "lines"} to your Mazel card: ${numberRuns(l.map((i) => i.no))}. Say "show my new lines" to see ${l.length === 1 ? "it" : "them"}.` : `${read}, and found nothing to add to your Mazel card.`;
}
const sayWhat = (l) => `it names ${joinWords(l.map((x) => `"${x}"`))} and you have not said what ${l.length === 1 ? "that is" : "those are"}. Add ${l.length === 1 ? "it" : "them"} to names: ${NAME_OK.join(", ")}, or person for somebody else's name, phone number or address. Somebody else's comes out.`;

const setupOf = async (env) => (await getObj(env, "config:setup")) || null;
// What each saying in an item means, on its own line under it, with the record it came from.
const meansLines = (i) => (i.means || []).map((e) => `\n   "${e.says}" means: ${e.means} (${[e.where, sayDay(e.when)].filter(Boolean).join(", ")})`).join("");
const withEvidence = (i, ...more) => { const e = [...more, evidence(i), staysTill(i)].filter(Boolean).join("; "); return `${i.no}. ${i.text}${e ? ` (${e})` : ""}${meansLines(i)}`; };
// The one message to the owner, written here so that it says what is on the card and nothing else.
// The message to the owner lists every item on the card, the private ones too, each one once (14.12 item 8, f).
function cardSections(card) {
  const all = everyItem(card), rank = itemRank(card), sort = (l) => [...l].sort((a, b) => rank(a.tag, b.tag));
  const off = (i) => i.tier === "private" && (i.waits === RAN_OUT || String(i.waits || "").startsWith(SETTLED));
  return { all, up: sort(all.filter((i) => i.tier === "public")), some: all.filter((i) => i.tier !== "public" && i.tier !== "private"),
    back: all.filter((i) => i.tier === "private" && i.waits && i.waits !== HID && !off(i)), gone: all.filter(off), hid: all.filter((i) => i.tier === "private" && (!i.waits || i.waits === HID)) };
}
function cardMessage(card, origin, { first = false, handleOpen = false, refreshed = false, words = [], cards = [] } = {}) {
  const { up, some, back, gone, hid } = cardSections(card);
  const isNew = (i) => refreshed && i.added && i.added === card.refreshed;
  const line = (i, ...more) => { const e = [isNew(i) && "new", ...more, evidence(i), i.tier !== "private" && staysTill(i).replace(/^on your card until/, i.tier === "matched-only" ? "until" : "on your card until")].filter(Boolean).join("; "); return `${i.no}. ${i.text}${e ? ` (${e})` : ""}${meansLines(i)}`; };
  const side = (s) => up.filter((i) => i.side === s).map((i) => line(i)), sided = (i, ...more) => line({ ...i, text: `${i.side}: ${i.text}` }, ...more);
  const shown = back[0] || hid[0];
  return [`${first ? "Your Mazel card is up" : "Your Mazel card"}: ${origin}/card`,
    !first && card.refreshed && `Card refreshed ${fullDay(card.refreshed)}.`,
    first && card.description && `About you: ${card.description}`,
    side("HAS").length && `HAS, what people would be glad to reach you for:\n${side("HAS").join("\n")}`,
    side("NEED").length && `NEEDS, what you are looking for:\n${side("NEED").join("\n")}`,
    some.length && `Not for everyone:\n${some.map((i) => sided(i, whomWords(card, i, cards))).join("\n")}`,
    back.length && `Kept back earlier. Nobody sees these:\n${back.map((i) => sided(i)).join("\n")}`,
    hid.length && `Hidden by you. Nobody sees these:\n${hid.map((i) => sided(i)).join("\n")}`,
    gone.length && `Removed from your card. Nobody sees these:\n${gone.map((i) => `${i.no}. ${i.side}: ${i.text} (${i.waits})`).join("\n")}`,
    words.length && `Written in your words: ${words.join(", ")}.`,
    `To change it, say the number: "hide 3" or "remove 3"${shown ? `, or "show ${shown.no}" for one nobody sees` : ""}${gone.length ? `, or "renew ${gone[0].no}" if you are still looking` : ""}. It takes effect at once.`,
    handleOpen && `Your username is ${usernameOf(card)}. If you want another, say so today. After that it stays.`,
  ].filter(Boolean).join("\n\n");
}
const whomWords = (card, i, cards = []) => { const w = forWhom(card, i.side, i.tag); return `${w === "connected" ? "for people you are connected with" : w ? `for ${nameOf(cards, w)} only` : i.tier === "matched-only" ? "not on your card, and shown only to a match" : "not on your card"}${i.side === "HAS" && ((card.extra || {})[i.tag] || {}).ahead ? ", with your yes already on it" : ""}`; };
// The end of setup (spec 14.12, piece 6): their own page, with what is theirs, and one offer to connect,
// made once. Up to three people are named, for the owner's eyes. The person sends the link; this portal
// writes to nobody.
const PEOPLE_OFFERED = 3;
function peopleNamed(list) {
  const plain = (v, max) => memSafe(v, max).replace(/\s+/g, " ").replace(/<<\/?peer>>/g, "").trim();
  const out = [];
  for (const p of (Array.isArray(list) ? list : []).slice(0, 10)) {
    const name = plain(p && p.name, 60), why = plain(p && p.why, 120).replace(/[.;\s]+$/, "");
    const reach = (v) => /https?:|www\.|@|(?:\+|\b)\d[\d\s().-]{6,}\d\b|(?<![\w@.])[a-z0-9-]+(?:\.[a-z0-9-]+)*\.(?:com|net|org|io|ai|app|dev|co|me|xyz|info|example|[a-z]{2})(?:\/\S*)?(?![\w.])/i.test(v) || detailsIn(v).found.length > 0;
    if (!name || !/\p{L}/u.test(name) || reach(name) || out.some((x) => x.name.toLowerCase() === name.toLowerCase())) continue;
    out.push({ name, why: reach(why) ? "" : why });
  }
  return out.slice(0, PEOPLE_OFFERED);
}
// With nobody sent along, the people already saved here: first whoever has what the owner needs.
async function peopleSaved(env, card) {
  const needs = new Set((card.need || []).map((n) => n.tag)), fits = (g) => ((g.have || []).some((t) => needs.has(t)) ? 1 : 0);
  return (await loadGhosts(env)).filter((g) => g.name && !g.neverAsk && !g.resolvedTo).sort((a, b) => fits(b) - fits(a) || String(b.updated || "").localeCompare(String(a.updated || ""))).slice(0, PEOPLE_OFFERED).map((g) => ({ name: g.name, why: "" }));
}
async function endOfSetup(env, origin, card, people) {
  const who = people.length ? people : peopleNamed(await peopleSaved(env, card));
  return [`This page is yours: ${await inboxAddress(env, origin)}\nYour card, your contacts and your messages are kept in your own portal, for you and your AI alone. Open the link in the next hour and press the button. It works once. Ask me for a new one whenever you want it.`,
    `If you want to connect your AI with somebody else's, send them the link to your card: ${origin}/card${who.length ? `\nPeople you know and could start with: ${who.map((p) => `${p.name}${p.why ? ` (${p.why})` : ""}`).join("; ")}.` : ""}\nYou send it. I do not write to any of them.`].join("\n\n");
}
async function handleStillOpen(env, setup) {
  if (!setup || !setup.handleByAgent || Date.now() - Date.parse(setup.at) > HANDLE_CHANGE_MS) return false;
  for (const prefix of ["intro:", "conv:", "thread:"]) if ((await env.MAILBOX.list({ prefix, limit: 1 })).keys.length) return false;
  return true;
}
// The first choice for a handle may be somebody's already. Better heard now than after the card is up.
async function handleTaken(env, handle) {
  if (!directoryUrl(env) || !mazelName(handle)) return false;
  try { const r = await resolveHandle(env, handle); return !!(r && r.publicKey && r.publicKey !== (await getSigning(env)).pub); } catch { return false; }
}
