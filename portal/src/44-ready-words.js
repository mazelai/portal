// The ready words: every answer to an AI holds the words for the person, one next step, and the records.
// tell_them is for the person, as it stands. do_now is for the AI, one step. The rest are the records.
const ready = (tell, next, records = {}) => JSON.stringify({ tell_them: [tell].flat(3).filter((l) => typeof l === "string").join("\n"), do_now: next, ...records }, null, 2);
const done = (tell, records = {}) => ready(tell, word("n.stop"), records);
// Somebody else's words are whole. A new line in them starts with a mark, so nothing they write can pass for a line of the portal's.
const theirWords = (t) => String(t || "").trim().split(/\r\n|[\n\r\v\f\u0085\u2028\u2029]/).map((l, i) => (i ? `> ${l}` : l)).join("\n");
const lineOf = (t) => flat(t, Infinity);
const saidNo = (no, words) => (no ? word("w.no", { no, words }) : words);
const wrote = (who, text) => word("w.wrote", { who, words: theirWords(text) });
// Somebody they are connected with, or whose card they hold by their own choice. Everybody else is a stranger.
const nameIfKnown = (cards, handle) => { const c = cards.find((x) => x.handle === String(handle || "").toLowerCase()); return c && (isConnected(c) || c.tier !== "world") ? flat(displayNameOf(c), 120) : null; };
// What everybody with a portal is called, on every page and in the words an AI is given: their username, letter for letter.
const nameOf = (cards, handle, typed = null) => { const c = cards.find((x) => x.handle === String(handle || "").toLowerCase()); return lineOf(usernameOf(c || { handle, username: typed })) || word("w.someone"); };
const lineWords = (who, side, text) => word("w.line", { top: word(`i.sub.${side}`, { who }), line: lineOf(text) });
const talkAt = (origin, contextId) => `${origin}/inbox/t/${contextId}`;
// The names in a conversation. Two people are in it once both have said yes, so a name can be said there.
const namesIn = (conv, cards) => conv.participants.filter((p) => !p.me).map((p) => flat((p.handle ? nameOf(cards, p.handle, p.username) : p.name) || "", 120) || word("w.someone")).join(", ");

// ---- what waits, each as its lines ----
const cardLine = (l, tags) => (tags || []).map((t) => l.find((i) => i.side === "HAS" && i.tag === t && i.text)).find(Boolean) || null;
function introItem(i, no, cards, card) {
  const handle = i.from && i.from.handle, who = i.guest ? flat(i.from.name, 60) : nameOf(cards, handle), connected = isConnected(cards.find((c) => c.handle === handle)), id = no || i.id;
  const rec = { ...(no ? { no } : {}), kind: i.connect ? "somebody asks to connect" : i.origin === "tribe" ? "an invitation into a tribe" : "an introduction", intro_id: i.id, from: handle || who, at: i.created, ...(i.why ? { why: peerFence(i.why) } : {}), ...(i.connect ? { what_a_yes_does: CONNECT_MEANS } : {}), reply_with: `respond_intro, intro_id: ${id}, confirmed: true` };
  const lines = [];
  if (i.connect) lines.push(saidNo(no, word("w.asks", { who })), i.words && wrote(who, i.words), word("w.connect"));
  else {
    const theirs = i.item ? i.with : { side: "NEED", text: i.needText || (i.matchedTags || []).join(", ") }, mine = i.item || cardLine(everyItem(card), i.matchedTags), said = i.words && wrote(who, i.words);
    if (theirs && theirs.text) lines.push(saidNo(no, lineWords(who, theirs.side, theirs.text)), said);
    else lines.push(saidNo(no, said || word("w.said.yes", { who, side: i.item ? i.item.side : "HAS" })));
    if (mine && mine.text) lines.push(word("i.fits", { side: mine.side, line: lineOf(mine.text) }));
    if (i.guest) lines.push(word("v.name"));
    lines.push(word(connected ? "w.takeup" : "w.want"));
    Object.assign(rec, { theirs: theirs && theirs.text ? { side: theirs.side, text: peerFence(theirs.text) } : null, yours: mine ? { side: mine.side, text: mine.text } : null, ...(i.history && i.history.introduced ? { before: historyWords(i.history) } : {}) });
  }
  return { no, at: i.created, rec, lines };
}
function fitItem(f, no, cards) {
  const c = cards.find((x) => x.handle === f.handle);
  return { no, at: f.askedAt || f.at, lines: [saidNo(no, lineWords(nameOf(cards, f.handle), f.theirs.side, f.theirs.text)), word("i.fits", { side: f.mine.side, line: lineOf(f.mine.text) }), word(isConnected(c) ? "w.takeup" : "w.want")],
    rec: { ...(no ? { no } : {}), kind: "a card that fits", intro_id: f.id, from: f.handle, at: f.askedAt || f.at, theirs: { side: f.theirs.side, text: peerFence(f.theirs.text) }, yours: { side: f.mine.side, text: f.mine.text }, reply_with: `respond_intro, intro_id: ${no || f.id}, confirmed: true` } };
}
// Somebody else's line, flipped to them or asked about: Yes, No or Flip.
function flipItem(f, no, cards) {
  const connected = isConnected(cards.find((c) => c.handle === f.owner)), who = nameOf(cards, f.owner, f.owner_name);
  return { no, at: f.at, lines: [saidNo(no, lineWords(who, f.side, f.text)), connected && word("i.from", { who }), word(`i.ask.${f.side}`), word("w.flip")],
    rec: { ...(no ? { no } : {}), kind: "a line flipped to them", intro_id: f.id, from: f.owner, by: f.by ? peerFence(f.by) : undefined, path: f.path, theirs: { side: f.side, text: peerFence(f.text) }, reply_with: `respond_intro, intro_id: ${no || f.id}, confirmed: true, or flip, number: ${no || f.id}, where: "inbox"` } };
}
// What somebody wrote and nobody has read: the words of people, never what two agents say to each other.
const saidBy = (m) => m.author || (m.message.metadata && m.message.metadata.haah && m.message.metadata.haah.author);
const partLines = (who, parts) => (parts || []).flatMap((p) => (p.text != null ? [wrote(who, p.text)] : p.file ? [word("w.file", { who, name: lineOf(p.file.name) || "file" })] : []));
async function unreadIn(env, conv) {
  if (!conv.unread || (conv.branch && !conv.humans)) return [];
  return (await readMessages(env, conv.contextId, { limit: 200 })).messages.filter((m) => m.dir === "in").slice(-conv.unread).filter((m) => saidBy(m) === "human");
}
function messageLines(no, who, msgs, conv) {
  const l = msgs.flatMap((m) => partLines(who, m.message.parts)); if (!l.length) return [];
  const about = [];
  if (conv.participants.some((p) => !p.me && p.guest)) about.push(word("v.name"));
  return [saidNo(no, l[0]), ...l.slice(1), ...about, word("w.answer")];
}
// Both have said yes: that they are connected, what the other one wrote with their yes, and where to write.
async function bothLines(env, origin, intro, cards) {
  const name = intro.guest ? flat(intro.from.name, 60) : nameOf(cards, otherParty(intro)), theirs = intro.direction === "sent" ? intro.responseNote : intro.words;
  const about = [];
  if (intro.guest) { const c = await loadConv(env, intro.contextId), p = c && c.participants.find((x) => !x.me && x.reach); about.push(word("v.name"), p && word("o.reach", { reach: flat(p.reach, 200) })); }
  return { name, lines: [SPIRAL + word("both.top"), word("both.say", { name }), ...about, theirs && wrote(name, theirs), word("w.write", { name, link: talkAt(origin, intro.contextId) })] };
}
const TOLD_KEY = "config:told", TOLD_DAYS = 7, SHOWN_AT_ONCE = 5;
async function toldOf(env) { const t = await getObj(env, TOLD_KEY); return new Set(t && Array.isArray(t.keys) ? t.keys : []); }
const tellOnce = async (env, keys) => { if (keys.length) await env.MAILBOX.put(TOLD_KEY, JSON.stringify({ keys: [...new Set([...(await toldOf(env)), ...keys])].slice(-200) })); };
// "Anything new?": messages first, then what waits for a yes or a no, then news the person has not been told. Rows as they are in the inbox.
async function whatWaits(env, origin, rows) {
  const cards = await knownCards(env), card = await getCard(env), test = (h) => isTestHandle(env, h), told = await toldOf(env);
  const noOf = new Map(); for (const m of rows) for (const id of [m.action && m.action.introId, m.box && m.box.introId]) if (id && m.no && !noOf.has(id)) noOf.set(id, m.no);
  const flipped = (await guestsOpen(env)) ? await flippedLines(env) : null, asks = (f) => !(flipped && flipped(f));
  const messages = [], waits = [], news = [];
  for (const c of (await listConvs(env)).filter((x) => x.unread && !x.blocked && !x.participants.some((p) => !p.me && test(p.handle)))) {
    const msgs = await unreadIn(env, c); if (!msgs.length) continue;
    const no = (rows.find((m) => m.box && m.box.kind === "reply" && m.box.contextId === c.contextId) || {}).no, lines = messageLines(no, namesIn(c, cards), msgs, c);
    if (lines.length) messages.push({ no, at: msgs[msgs.length - 1].at, lines, rec: { ...(no ? { no } : {}), kind: "a message", context_id: c.contextId, from: c.participants.filter((p) => !p.me).map((p) => p.handle || p.name), at: msgs[msgs.length - 1].at, reply_with: `thread_send, context_id: ${c.contextId}` } });
  }
  for (const m of rows) if (!m.mine && !m.test && !m.repliedAt && !m.guest && m.fromHandle !== "pulse" && typeof m.text === "string" && (!m.action || m.action.type === "note") && !test(m.fromHandle)) {
    const who = nameOf(cards, m.fromHandle);
    messages.push({ no: m.no, at: m.receivedAt, lines: [saidNo(m.no, wrote(who, m.text)), word("w.answer")], rec: { no: m.no, kind: "a note from somebody's agent", from: m.fromHandle, at: m.receivedAt, reply_with: `more_tools, name: send_to_peer, in_reply_to: ${m.no}` } });
  }
  for (const i of (await kvList(env, "intro:")).filter((x) => waitsForThem(x) && !test(x.from && x.from.handle) && (!x.with || asks(x)))) waits.push(introItem(i, noOf.get(i.id), cards, card));
  for (const f of (await kvList(env, "fit:")).filter((x) => x.state === "asked" && !test(x.handle) && asks(x))) waits.push(fitItem(f, noOf.get(f.id), cards));
  if (await guestsOpen(env)) for (const f of (await kvList(env, "flipin:")).filter((x) => x.state === "asked" && asks(x))) waits.push(flipItem(f, noOf.get(f.id), cards));
  for (const m of rows) {
    if (!m.mine || m.test || told.has(m.key) || !(Date.now() - Date.parse(m.receivedAt) < TOLD_DAYS * 24 * 3600 * 1000)) continue;
    const kind = m.box && m.box.kind, rec = { no: m.no, kind: "news", at: m.receivedAt };
    if (kind === "reply" || kind === "need_for_you" || (m.action && m.action.introId)) continue;      // said above, or for their agent
    if (kind === "both_yes") {
      const intro = await getObj(env, `intro:${m.box.both}`), conv = await loadConv(env, m.box.contextId); if (!intro || !conv || conv.lastHumanOut || conv.lastHumanIn) continue;
      const { lines } = await bothLines(env, origin, intro, cards);
      news.push({ no: m.no, at: m.receivedAt, key: m.key, lines: [saidNo(m.no, lines[0]), ...lines.slice(1)], rec: { ...rec, kind: "you are both connected", context_id: conv.contextId, with: otherParty(intro), reply_with: `thread_send, context_id: ${conv.contextId}` } }); continue;
    }
    if (kind === "found_for_you") {
      const conv = await loadConv(env, m.box.contextId), need = conv && conv.origin && conv.origin.needId && (await getObj(env, `thread:${conv.origin.needId}`)), other = conv && conv.participants.find((p) => !p.me), c = need && need.status === "open" && other && other.handle && (need.candidates || []).find((x) => x.handle === other.handle);
      if (!c || conv.humans || (await candidateIntro(env, origin, need.id, c.cardUrl)).intro_id) continue;
      const p = personWho(c, cards, need.need_text);
      news.push({ no: m.no, at: m.receivedAt, key: m.key, lines: [saidNo(m.no, p.lines[0]), ...p.lines.slice(1), word("w.want")], rec: { ...rec, kind: "somebody who fits a NEED of theirs", from: c.handle, reply_with: `propose_intro, thread_id: ${need.id}, card_url: ${c.cardUrl}, confirmed: true` } }); continue;
    }
    news.push({ no: m.no, at: m.receivedAt, key: m.key, rec, lines: [saidNo(m.no, plainly(m.text).replace(/ Read it with thread_read.*$/, "")), m.draft && `\n${m.draft}`] });
  }
  const late = (a, b) => (b.no || 0) - (a.no || 0) || String(b.at || "").localeCompare(String(a.at || ""));
  return [messages, waits, news].flatMap((l) => l.sort(late));
}
// The answer to "anything new?". What is told only once is marked when it is shown, and the rest waits its turn.
async function inboxWords(env, origin, rows, records = {}) {
  const all = await whatWaits(env, origin, rows), now = all.slice(0, SHOWN_AT_ONCE);
  if (!all.length) return ready(word("i.empty"), word("n.stop"), records);
  await tellOnce(env, now.map((x) => x.key).filter(Boolean));
  return ready([word("g.daily", { n: all.length }), ...now.map((x) => ["", x.lines]), "", all.length > now.length && word("g.more", { n: all.length - now.length }), word("w.open", { link: `${origin}/inbox` })], word("n.inbox"), { waiting: now.map((x) => x.rec), about_their_words: word("n.theirs"), ...records });
}

// ---- a message, before it goes and after ----
// The words wait on the person's own page too, with a Send button, for seven days or until they are sent or changed.
const DRAFT_TTL = 7 * 24 * 3600, draftKey = (contextId) => `draft:${contextId}`;
const draftIn = async (env, contextId) => { const d = await getObj(env, draftKey(contextId)); return d && !d.sent && typeof d.text === "string" ? d : null; };
async function beforeSending(env, origin, conv, parts) {
  const text = parts.map((x) => x.text).filter((t) => t != null).join("\n"), files = parts.filter((x) => x.file).map((x) => x.file.name), who = namesIn(conv, await knownCards(env)), only = text && !files.length && parts.every((p) => p.text != null);
  if (only) await env.MAILBOX.put(draftKey(conv.contextId), JSON.stringify({ contextId: conv.contextId, text, at: new Date().toISOString() }), { expirationTtl: DRAFT_TTL });
  return ready([word("w.nothing"), word("w.goes", { who, words: [text, ...files.map((f) => `[${f}]`)].filter(Boolean).join("\n") }), word("w.send"), only && word("w.page", { link: talkAt(origin, conv.contextId) })], word("n.send"), { not_sent: true, context_id: conv.contextId, to: conv.participants.filter((p) => !p.me).map((p) => p.handle || p.name) });
}
// Sent from the page already, word for word: it does not go twice.
const sentFromPage = async (env, conv, parts) => { const d = await getObj(env, draftKey(conv.contextId)); return !!(d && d.sent && parts.length === 1 && parts[0].text === d.text); };
async function afterSending(env, conv, r, extra = {}) {
  await env.MAILBOX.delete(draftKey(conv.contextId));
  const who = namesIn(conv, await knownCards(env)), got = Object.values(r.results || {}), late = got.length && got.every((v) => /^queued/.test(v));
  return done(word(late ? "w.saved" : "w.sent", { who }), { context_id: conv.contextId, message: r.seq, delivery: r.results, ...extra });
}
// The block on the inbox and on the conversation's page. Send sends these words and no others; Remove forgets them.
const waitingDraftHtml = (d, who, csrf) => `<div class="rest wait"><p>${esc(word("w.nothing"))}</p><p style="white-space:pre-line">${esc(word("w.goes", { who, words: d.text }))}</p><form method="POST" action="/inbox/reply" class="answers side"><input type="hidden" name="csrf" value="${esc(csrf)}"><input type="hidden" name="context_id" value="${esc(d.contextId)}"><input type="hidden" name="text" value="${esc(d.text)}"><input type="hidden" name="draft" value="yes"><button type="submit">Send</button><button type="submit" name="drop" value="yes" class="line rm">Remove</button></form></div>`;
// "Do you have their OK to share this?" goes in with the words, and is the one next step.
const withTheirOk = (said, ask) => { let o = null; try { o = JSON.parse(said); } catch { /* an answer in plain words */ } return o && typeof o.tell_them === "string" ? JSON.stringify({ ...o, tell_them: `${o.tell_them}\n${word("m.ok")}`, do_now: `Send them tell_them as it stands, once. ${ask}` }, null, 2) : `${said}\n\n${ask}`; };

// ---- a yes and a no ----
// Which introduction a number or an id means, without answering it.
async function introRef(env, ref) {
  const id = String(ref || ""); if (!/^[0-9]{1,9}$/.test(id)) return id;
  const key = await boxKeyFor(env, id), item = key ? await getObj(env, key) : null;
  return String((item && ((item.action && item.action.introId) || (item.box && item.box.introId))) || "");
}
async function connectedAnswer(env, origin, intro, cards) {
  const { lines } = await bothLines(env, origin, intro, cards), fit = intro.connect && (await kvList(env, "fit:")).filter((f) => f.state === "asked" && f.handle === otherParty(intro)).sort((a, b) => String(b.askedAt).localeCompare(String(a.askedAt)))[0];
  const rows = await kvList(env, "msg:"); await tellOnce(env, rows.filter((m) => m.box && m.box.kind === "both_yes" && m.box.both === intro.id).map((m) => m.key));
  const rec = { with: otherParty(intro), context_id: intro.contextId, introduction: { id: intro.id, why: intro.why ? peerFence(intro.why) : undefined, theirs: intro.words && intro.direction !== "sent" ? peerFence(intro.words) : undefined }, about_the_first_message: word("n.times"), also: word("n.records"), about_their_words: word("n.theirs") };
  if (!fit) return ready(lines, word("n.write"), rec);
  // A match on the two cards is what there is to say, so it takes the place of "say what to write".
  const no = (rows.filter((m) => m.no && m.action && m.action.introId === fit.id).sort((a, b) => b.no - a.no)[0] || {}).no, x = fitItem(fit, no, cards);
  return ready([lines.slice(0, -1), "", x.lines], word("n.answer", { id: no || fit.id }), { waiting: [x.rec], ...rec });
}
async function answerReady(env, origin, args, said) {
  const ref = await introRef(env, args.intro_id), decision = saidYesNo(args.decision), cards = await knownCards(env);
  let intro = await getObj(env, `intro:${ref}`); const fit = await getObj(env, `fit:${ref}`);
  if (args.confirmed !== true) {
    const no = /^[0-9]{1,9}$/.test(String(args.intro_id)) ? Number(args.intro_id) : null, card = await getCard(env), also = decision === "accepted" && fit ? await alsoShows(env) : "";
    let x = fit && fit.state === "asked" ? fitItem(fit, no, cards) : intro ? introItem(intro, no, cards, card) : null;
    const flipped = x ? null : await getObj(env, `flipin:${ref}`); if (flipped && flipped.state === "asked") x = flipItem(flipped, no, cards);
    return x ? ready([x.lines.slice(0, -1), also, x.lines.slice(-1)], word("n.answer", { id: no || ref }), { not_sent: true, ...x.rec, about_their_words: word("n.theirs") }) : ready(plainly(said), word("n.answer", { id: args.intro_id }), { not_sent: true });
  }
  const both = await bothOf(env, ref);
  if (decision === "accepted" && both) return connectedAnswer(env, origin, await getObj(env, `intro:${both}`), cards);
  const now = await getObj(env, `fit:${ref}`);
  if (decision !== "accepted" && ((now && now.state === "no") || (intro && (intro.state === "declined" || intro.queued)))) {
    let more = null;
    // Only what somebody else needs or has can be flipped on: not a request to connect, and not a yes to a line of their own.
    if (await guestsOpen(env)) { const line = await theirLine(env, ref); if (line && !line.not) more = word("i.no"); }
    return done([word(now ? "w.no.nobody" : "r.page.done.no"), more]);
  }
  if (decision === "accepted" && intro && intro.queued) return done(WING + word("w.yes.saved"));
  // They answered a flipped line with a line of their own: whether it goes on their card is the one next step.
  const add = ["HAS", "NEED"].map((side) => ` ${word("p.add", { side })}`).find((t) => said.endsWith(t));
  if (add) return ready(said.slice(0, -add.length), `Send them tell_them as it stands, once.${add}`);
  return done(plainly(said));
}
// The same after somebody's link, or somebody's card: what the portal did with the yes.
async function linkAnswer(env, origin, r, said) {
  const id = r.both && (await bothOf(env, r.introId));
  return id ? connectedAnswer(env, origin, await getObj(env, `intro:${id}`), await knownCards(env)) : done(said, r.refused ? { not_sent: true } : {});
}

// ---- who fits ----
// One person a search found: their name when it can be said, why they fit, and where that comes from.
const plainNeed = (t) => lineOf(t).replace(/[.!\s]+$/, "").replace(/^(?:i(?:['’]m| am)? )?(?:looking for|need|needs) /i, "").replace(/^(?:Some(?:one|body)|An?|The) /, (w) => w.toLowerCase());
function personWho(c, cards, needText) {
  const held = cards.find((x) => x.handle === c.handle), who = nameOf(cards, c.handle), tag = (c.matchedTags || [])[0], line = held && (held.items || []).find((i) => i.side === "HAS" && i.tag === tag && i.text), what = lineOf(line ? line.text : (held && held.glosses && held.glosses[tag]) || tag || (held && held.description) || "").replace(/[.\s]+$/, "");
  return { who, lines: [word("w.why", { need: plainNeed(needText), who, what }), word("w.from.card"), nameIfKnown(cards, c.handle) ? null : word("w.stranger")] };
}
const personOwn = (g, needText) => ({ who: flat(g.name, 60), lines: [word("w.why", { need: plainNeed(needText), who: flat(g.name, 60), what: (g.matched || []).join(", ").replace(/-/g, " ") }), word("w.from.own", { record: (g.witnesses || []).join(", ") || g.org || g.role || "what you saved" })] });
// People they know first, then somebody they know who has no portal, then strangers. Five at once, and "more" for the five after those.
const inOrder = (candidates, invites, cards) => [...candidates.filter((c) => nameIfKnown(cards, c.handle)), ...invites, ...candidates.filter((c) => !nameIfKnown(cards, c.handle))];
function searchWords(people, { total, more, before = 0 }, needText, cards, only = null) {
  // A NEED for one person looks for nobody else. Once the two are connected, the timer reads that person's card again and says so when it fits.
  if (!people.length && only !== null) { const who = nameOf(cards, only); return isConnected(cards.find((c) => c.handle === only)) ? [word("w.one", { who }), word("w.one.hear")] : [word("w.one.apart", { who })]; }
  if (!people.length) return [word("w.none"), word("w.looking")];
  return [total === 1 ? word("w.fit.1") : word("w.fit", { n: total }), ...people.map((p, i) => { const x = p.ghost_id ? personOwn(p, needText) : personWho(p, cards, needText); return ["", saidNo(before + i + 1, x.who), x.lines]; }), "", word("w.meet"), more ? word("w.more", { n: more }) : null];
}
// After they picked somebody a search found, and said yes.
async function proposeReady(env, origin, args, said) {
  if (/^\s*\{/.test(said)) { const o = JSON.parse(said); return ready([word("w.nothing"), o.not_sent].filter(Boolean), o.then || word("n.stop"), { not_sent: true }); }
  const thread = await getObj(env, `thread:${String(args.thread_id || "")}`), c = thread && (thread.candidates || []).find((x) => x.cardUrl === String(args.card_url || ""));
  if (args.confirmed !== true && c) { const p = personWho(c, await knownCards(env), thread.need_text); return ready([p.lines, word("w.want")], word("n.show"), { not_sent: true, from: c.handle, why: peerFence(c.why || "") }); }
  const i = await getObj(env, `intro:${await stableId("intro", origin, args.thread_id, args.card_url)}`);
  if (/^Nothing sent/.test(said) || !i || i.state !== "proposed") return done(said);
  return done(WING + yesSaid(i.queued, nameOf(await knownCards(env), i.handle)), { ...(/portal had moved/.test(said) ? { their_portal: "It moved, and the new address is saved." } : {}), introduction: i.id, to: i.handle, also: word("n.records") });
}
// A line that is not on the card, or is seen by fewer people: the question, and what is said after the yes.
const showWords = (hit) => ready([hit.map((i) => saidNo(i.no, lineOf(i.text))), word("w.show")], word("n.show"), { not_changed: true });
