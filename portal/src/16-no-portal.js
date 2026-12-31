// Replying to a line with no portal: the reply, the page to come back to, and know-how, which is not released.
// ---- answering one item with no portal (spec 14.12 item 2) ----
// Somebody's agent opened a link, the person wants the introduction, and they have nothing installed.
// They may answer that one item. They can say one line and a first name; they learn nothing about the
// owner, who is asked next; and everything they can cost is capped before anything is written.
//
// On since 2026-12-27. GUESTS=0 turns it off for a whole portal, and its owner turns it off with the
// setting answers_without_portal. While it is off these addresses answer like any address that does
// not exist, and no page or step mentions them.
const GUEST_NAME_MAX = 40;
const GUEST_REACH_MAX = 120;
const GUEST_BODY_MAX = 32 * 1024;      // room for the longest answer in any alphabet

const GUEST_PER_ADDRESS_PER_DAY = 5;
const GUEST_PER_ITEM_PER_DAY = 20;
const GUEST_PER_DAY = 40;
const GUEST_WAITING_MAX = 30;            // answers nobody has looked at yet; past it, no more are taken
const GUEST_WAIT_MS = 14 * 24 * 60 * 60 * 1000;
// A flip (spec 14.15): one line handed to one friend. The line's own portal keeps it, so the link, the
// answer and the news about it need nobody else. The number in the link is random and says nothing.
const FLIP_MS = 30 * 24 * 60 * 60 * 1000;
const FLIPS_OF_ONE = 5;                  // by one person, of one line
const FLIP_DEEP = 3;
const FLIPS_PER_ITEM_PER_DAY = 20;       // by people with no portal
const mailsOpen = async () => false;
const guestsOpen = async (env) => String(env.GUESTS ?? "") !== "0" && (await settingsOf(env)).answers_without_portal !== "off";
const oneLine = (v, max) => String(v == null ? "" : v).replace(/[\u0000-\u001f\u007f\u200b-\u200f\u2028-\u202e\u2060-\u2069\ufeff]+/g, " ").replace(/\s+/g, " ").trim().slice(0, max);
// A name somebody gave has no @ in it, so nobody can pass for a username. Another portal's word for a person can be one.
const nameSaid = (v) => { const n = oneLine(v, 200); return /^[a-z0-9][a-z0-9._-]{0,63}@[a-z0-9][a-z0-9.-]*$/i.test(n) ? n : firstName(n); };
const firstName = (v) => oneLine(v, GUEST_NAME_MAX).replace(/[@<>{}]/g, "").replace(/(?:https?:)?\/\/\S*/gi, "").trim();
// A flip hands on one line: from its owner or anybody it reached, to one friend, or as a link to share.
//   by, path   who handed it on, by first name, from the start
//   handle     the portal that asked for it, when it came from one
//   own        its owner flipped it. To one friend that is their yes; a link to share is nobody's yes
//   share      anyone with the link can answer, and each yes waits for the owner
//   priv       the line is not public, and its owner said yes to this one flip
const putFlip = (env, f) => env.MAILBOX.put(`flip:${f.id}`, JSON.stringify(f), { expirationTtl: Math.floor(2 * FLIP_MS / 1000) });
async function flipOf(env, id, item = null) {
  const f = /^[a-z2-7]{16}$/.test(String(id || "")) ? await getObj(env, `flip:${id}`) : null;
  return f && (!item || f.item === item) ? f : null;
}
const flipWorks = (f) => !!f && Date.now() < f.exp;
const flipUsed = (f) => !!f && !f.share && !!f.answer && f.answer.say === "yes";
const flipLink = (origin, f) => `${origin}/i/${f.item}?f=${f.id}`;
const flipPage = async (env, origin, f) => `${origin}/f/${f.id}?s=${await linkMac(env, `flip.${f.id}`)}`;
const ended = (t) => (/[.!?]$/.test(t) ? t : `${t}.`);
const flipMessage = (link, own, side, line) => word(own ? `x.msg.own.${side}` : "x.msg", { line: ended(line), link });
// The line a flip is about: a public one, or a private one its owner let out for this flip and no other.
// Hiding a line ends every link its owner let out before that, also when the line was shown to everybody in between.
async function endLinks(env, ids) {
  if (ids.length) for (const { key, ...f } of await kvList(env, "flip:")) if (f.priv && !f.over && ids.includes(f.item)) await putFlip(env, { ...f, over: true });
}
async function flipLine(env, origin, id, flip = null) {
  const card = await getCard(env), pub = itemsOf(card, origin).find((i) => i.id === id);
  if (pub || !flip || !flip.priv || flip.over || flip.item !== id) return pub || null;
  // Their yes was to the words the line had then. Once it is hidden, or says something else, the link shows nothing.
  const r = everyItem(card).find((i) => itemId(i.side, i.tag) === id && i.waits !== RAN_OUT && (i.tier !== "private" || flip.tier === "private")), row = r && itemRow(card, origin)(r.side, r.tag);
  return row && row.text === flip.text ? row : null;
}
const signedLine = async (env, origin, row) => signPayload(env, { ...itemBody(row, await getCard(env), origin), signedAt: new Date().toISOString() });
// Plain totals, with nothing about who (point 19).
async function tally(env, what) { const t = (await getObj(env, "config:totals")) || {}; t[what] = (t[what] || 0) + 1; await env.MAILBOX.put("config:totals", JSON.stringify(t)); }

async function makeFlip(env, item, { by, to = "", parent = null, own = false, address = null, share = false, priv = false, handle = null, who = null }) {
  const no = (k) => ({ ok: false, status: 429, why: word(`${k}.top`), more: word(k) });
  const path = [...(parent ? parent.path : []), by];
  if (path.length > FLIP_DEEP) return no("s.deep");
  // One link to share for each person and line: asked for again, it is the same one.
  const mine = own ? item.id : handle ? `${item.id}:${handle}` : null, kept = share && mine ? await flipOf(env, await env.MAILBOX.get(`shared:${mine}`), item.id) : null;
  if (flipWorks(kept) && !kept.over) return { ok: true, f: kept };
  let count = null;
  if (mine && !share) { count = (await getObj(env, `flips:${mine}`)) || { n: 0 }; if (count.n >= FLIPS_OF_ONE) return no("s.five"); }
  if (!own) {
    if (!handle && parent && !parent.share && (parent.flips || 0) >= FLIPS_OF_ONE) return no("s.five");
    if (!handle && (!parent || parent.share) && !(await underCap(env, `flip:a:${await addressKey(env, address)}:${item.id}`, FLIPS_OF_ONE))) return no("s.five");
    if (!(await underCap(env, `flip:i:${item.id}`, FLIPS_PER_ITEM_PER_DAY))) return no("s.day");
  }
  const id = [...crypto.getRandomValues(new Uint8Array(16))].map((b) => ITEM_ALPHABET[b & 31]).join(""), at = new Date().toISOString();
  const f = { id, item: item.id, side: item.side, by, path, own, at, exp: Date.now() + FLIP_MS, ...(to ? { to } : {}), ...(parent ? { from: parent.id } : {}), ...(own || (parent && parent.home) ? { home: true } : {}), ...(share ? { share: true, yes: 0, made: 0 } : {}), ...(priv ? { priv: true, text: item.text, tier: tierOfItem(await getCard(env), item.side, item.tag) } : {}), ...(handle ? { handle } : {}), ...(who ? { who } : {}) };
  await putFlip(env, f);
  if (share && mine) await env.MAILBOX.put(`shared:${mine}`, id, { expirationTtl: Math.floor(FLIP_MS / 1000) });
  if (count) await putObj(env, `flips:${mine}`, { n: count.n + 1 });
  else if (parent && !share) { const p = await flipOf(env, parent.id); if (p) await putFlip(env, { ...p, flips: (p.flips || 0) + 1 }); }
  await tally(env, "flips");
  return { ok: true, f };
}
// What came of a flip, told to everybody it passed through. A portal is told by this one. Somebody with no
// portal reads it on the page they kept. The owner reads it in their own inbox.
async function flipNews(env, origin, id, state, name = "", said = "") {
  let f = id ? await flipOf(env, id) : null;
  if (f && f.who && ["worked", "no"].includes(state)) await heardFrom(env, f.who);
  if (f && state === "worked") await tally(env, "connected");
  for (let n = 0; f && n < FLIP_DEEP; n++, f = f.from ? await flipOf(env, f.from) : null) {
    if (f.own || (f.share && state !== "worked")) continue;
    const now = state === "no" ? "not" : state;
    if (f.result === "worked" || (n && now !== "worked")) continue;
    await putFlip(env, { ...f, result: now });
    if (!f.handle) continue;
    const action = await signedCast(env, origin, { type: "flip.news", to: f.handle, flip: f.id, state: now, ...(name && !f.share && now === "worked" ? { name } : {}), ...(said && !n && !f.share && now === "worked" ? { words: said } : {}) }), text = "News of a flip.";
    const r = await deliver(env, origin, f.handle, text, action, null);
    if (!r.ok && looksMoved(r)) await queueOutboxAction(env, { to: f.handle, text, action, introId: null, kind: "flip.news" });
  }
}
const heardFrom = async (env, who) => { const g = (await loadGhosts(env)).find((x) => x.id === who); if (g) await saveGhostRaw(env, { ...g, heard: Number(g.heard || 0) + 1, lastHeardAt: new Date().toISOString() }); };

async function takeGuestAnswer(env, origin, { item, flip = null, words: said, name, reach, address }) {
  const no = (status, why, more = "") => ({ ok: false, status, why, more });
  const line = oneLine(said, Infinity);
  if (line.length > GUEST_WORDS_MAX) return no(400, word("s.long", { n: line.length, max: GUEST_WORDS_MAX }));
  if (line.length < 3) return no(400, word("y.empty"));
  const full = () => no(429, word("s.day.top"), word("s.day")), one = flip && !flip.share, sure = !!(one && flip.own);
  // Ceilings first, cheapest first, and a refused answer writes nothing. A link for one friend takes one
  // answer, so whoever has one is not counted by the address they share with everybody else who uses their
  // AI. A friend the owner sent it to is never turned away by a crowd: there are five of those at most. A
  // link to share can be answered by anybody, so it is counted like a line nobody flipped.
  if (!one && !(await underCap(env, `guest:a:${await addressKey(env, address)}`, GUEST_PER_ADDRESS_PER_DAY))) return full();
  if (!sure) {
    if (!(await underCap(env, `guest:i:${item.id}`, GUEST_PER_ITEM_PER_DAY))) return full();
    if (!(await underCap(env, "guest:all", GUEST_PER_DAY))) return full();
  }
  // Full is not shut: the place that sent the most has its oldest one set aside. Set aside is not lost:
  // it stays in the list of introductions and can still be answered (N4).
  const by = flip ? `flip ${flip.id}` : await addressKey(env, address);
  const waiting = sure ? [] : (await entriesOf(env.MAILBOX, "gwait:")).map(([k, v]) => ({ id: k.slice(6), ...JSON.parse(v) })).sort((a, b) => String(a.at).localeCompare(String(b.at)));
  if (waiting.length >= GUEST_WAITING_MAX) {
    const from = new Map(); for (const w of waiting) from.set(w.by, (from.get(w.by) || 0) + 1);
    const most = [...from].sort((a, b) => b[1] - a[1])[0];
    if ((from.get(by) || 0) >= most[1]) return full();
    const old = waiting.find((w) => w.by === most[0]).id, was = await getObj(env, `intro:${old}`);
    await env.MAILBOX.delete(`gwait:${old}`);
    if (was && was.state === "proposed") await env.MAILBOX.put(`intro:${old}`, JSON.stringify({ ...was, setAside: true }), { expirationTtl: Math.floor(GUEST_WAIT_MS / 1000) });
    await dropGuestMail(env, old);
    // Never without a word: one line in the inbox says how many, and list_intros has every one.
    const aside = (await kvList(env, "intro:")).filter((i) => i.setAside && i.state === "proposed").length;
    for (const m of (await env.MAILBOX.list({ prefix: "msg:" })).keys) if (m.name.endsWith(":guest-aside")) await env.MAILBOX.delete(m.name);
    await keepMsg(env, `msg:${Date.now()}:guest-aside`, { id: "guest-aside", mine: true, from: "your own portal", receivedAt: new Date().toISOString(), action: { type: "note", v: 1 },
      text: `More replies came than there is room for. ${aside} ${aside === 1 ? "is" : "are"} set aside, from the places that sent the most. You can still say yes to ${aside === 1 ? "it: it is" : "any of them: they are"} in the list of introductions for a month.` }, { expirationTtl: 30 * 24 * 3600 });
  }
  const id = randomHex(), at = new Date().toISOString(), called = firstName(name) || "someone with no portal", way = oneLine(reach, GUEST_REACH_MAX);
  const s = await linkMac(env, `guest.${id}`);
  // Two that arrive together: read again with nothing in between, and the first one has it.
  if (flip) { const now = await flipOf(env, flip.id); if (!flipWorks(now) || flipUsed(now)) return no(409, usedSaid(flip), ""); await putFlip(env, flip.share ? { ...now, yes: (now.yes || 0) + 1 } : { ...now, answer: { say: "yes", at, intro: id } }); }
  const intro = { id, direction: "received", guest: true, from: { handle: null, name: called }, verified: false, why: `${item.side}: ${item.text}`, words: line,
    item: { id: item.id, side: item.side, link: item.link, text: item.text }, needText: item.side === "NEED" ? item.text : "", needTags: item.side === "NEED" ? [item.tag] : [], matchedTags: item.side === "HAS" ? [item.tag] : [],
    path: [], state: "proposed", created: at, carrier: "link", ask: { kind: "other", size: "" }, ...flipOn(flip) };
  await putObj(env, `intro:${id}`, intro);
  await tally(env, "answered");
  // Apart from the introduction, so nothing that lists introductions can show it before both yeses.
  if (way) await env.MAILBOX.put(`reach:${id}`, way, { expirationTtl: Math.floor(GUEST_WAIT_MS / 1000) + 24 * 3600 });
  if (sure) await answerGuest(env, origin, intro, "accepted");
  else {
    await env.MAILBOX.put(`gwait:${id}`, JSON.stringify({ at, by }), { expirationTtl: Math.floor(GUEST_WAIT_MS / 1000) + 2 * 24 * 3600 });
    await keepMsg(env, `msg:${Date.now()}:guest-${id.slice(0, 8)}`, { id: `guest-${id}`, fromHandle: "unverified", receivedAt: at, guest: true,
      action: { type: "note", v: 1, introId: id }, text: word("o.yes", { name: called, side: item.side, line: ended(item.text), path: pathWords(intro, "o.path"), words: line }) }, { expirationTtl: 30 * 24 * 3600 });
    await ringYes(env, item);
  }
  return { ok: true, id, on: sure, link: `${origin}/g/${id}?s=${s}`, check: `${origin}/g/${id}.json?s=${s}` };
}
// What an introduction remembers of the flip it came by. The owner's own name is not part of how it came.
const flipOn = (flip) => (flip ? { flip: flip.id, through: flip.home ? flip.path.slice(1) : flip.path, ...(flip.own ? { own: true, ...(flip.share ? { shared: true } : { to: flip.to || "" }) } : {}) } : {});
const pathWords = (i, k) => (!i.flip ? "" : (i.through || []).length ? word(k, { path: joinWords(i.through) }) : i.shared ? word(`${k}.link`) : "");
const dropGuestMail = async (env, id) => { for (const m of (await env.MAILBOX.list({ prefix: "msg:" })).keys) if (m.name.endsWith(`:guest-${id.slice(0, 8)}`)) await env.MAILBOX.delete(m.name); };
const ownNews = (env, flip, text) => keepMsg(env, `msg:${Date.now()}:flip-${flip.id.slice(0, 8)}`, { id: `flip-${flip.id}`, mine: true, from: "your own portal", receivedAt: new Date().toISOString(), action: { type: "note", v: 1 }, text }, { expirationTtl: 30 * 24 * 3600 });
// One of the three answers to one line, from a page or from an agent.
async function guestSays(env, origin, a, address) {
  const no = (status, why, more = "") => ({ ok: false, status, why, more });
  if (!(await guestsOpen(env))) return no(404, "not found");
  const flip = a.flip ? await flipOf(env, a.flip, String(a.item || "")) : null, item = await flipLine(env, origin, String(a.item || ""), flip);
  if (!item || (a.flip && !flipWorks(flip))) return no(404, word("s.gone"));
  const said = a.say === undefined || a.say === null || a.say === "" ? "yes" : String(a.say).toLowerCase();
  if (said === "flip") {
    // A private line went to one friend with its owner's yes, and that yes covers nobody after them.
    if (flip && flip.priv) return no(403, word("s.deep.top"), word("l.private"));
    const m = await makeFlip(env, item, { by: firstName(a.name) || "A friend", parent: flip, address, share: a.share === true });
    if (!m.ok) return m;
    const page = await flipPage(env, origin, m.f), link = flipLink(origin, m.f);
    return { ok: true, page, text: word(m.f.share ? "b.said.share" : "b.said.flip", { link, page }), data: { answer: "flip", link, ...(m.f.share ? {} : { message: flipMessage(link, false, item.side, item.text) }), page } };
  }
  if (flipUsed(flip)) return no(409, usedSaid(flip), "");
  if (said === "no") {
    if (flip && !flip.share && !flip.answer) {
      await putFlip(env, { ...flip, answer: { say: "no", at: new Date().toISOString() } });
      await tally(env, "answered");
      if (flip.own) await ownNews(env, flip, word("o.own.no", { to: flip.to || "a friend" }));
      await flipNews(env, origin, flip.id, "no");
    }
    return { ok: true, text: word("b.said.no"), data: { answer: "no" } };
  }
  if (said !== "yes") return no(400, word("r.need"));
  const r = await takeGuestAnswer(env, origin, { item, flip, words: a.words, name: a.name, reach: a.reach, address });
  if (!r.ok) return r;
  const owner = r.on ? displayNameOf(await getCard(env)) : "";
  return { ok: true, id: r.id, page: r.link, text: word(r.on ? "b.said.on" : "b.said.yes", { owner, page: r.link }), data: { answer: r.on ? "yes" : "waiting", link: r.link, check: r.check } };
}

// A link for one friend that was used already: one sentence, in body text.
const usedSaid = (flip) => word("s.used", { who: flip.by });
const usedPage = (flip) => flowHtml(usedSaid(flip), `<p>${esc(usedSaid(flip))}</p>${docsLink("last")}`, { status: 409 });
const askPage = (title, line, status) => flowHtml(title, `<h1>${esc(title)}</h1>${line ? `<p>${esc(line)}</p>` : ""}${docsLink("last")}`, { status });
// The offer, only after they answered. What they wrote goes along after a #, which a browser never sends
// to anybody, so the new card starts with it and nobody in between reads it. from is the page they keep: the new portal
// tells this one, once, that it was made.
const makePortal = (env, i = null, here = "") => `<section class="end"><h2 class="small">${esc(word("k.offer"))}</h2><p style="margin:10px 0 0"><a class="go line" style="width:100%" href="${esc(startLink(env, i, here))}">${esc(word("k.make"))}</a></p>${docsLink()}</section>`;
const startLink = (env, i, here) => `${String(env.START_URL || JOIN_URL)}/${i ? `#first=${i.item.side === "HAS" ? "need" : "has"}:${encodeURIComponent(i.words)}&from=${encodeURIComponent(here)}` : ""}`;
const friendSteps = (item, flip, link) => (flip && (flip.priv || flip.path.length >= FLIP_DEEP) ? ["b.1", "b.2.deep", "b.3", "b.4", "b.5", "b.7", "b.8"] : ["b.1", "b.2", "b.3", "b.4", "b.5", "b.6", "b.7", "b.8"]).map((k) => word(k, { link, item: item.id, flip: flip ? `,"flip":"${flip.id}"` : "", yes: `${item.link}/yes?${flip ? `f=${flip.id}&` : ""}`, join: JOIN_URL })).concat(NAME_YOURSELF());
const canFlipOn = (flip) => !flip || (!flip.priv && flip.path.length < FLIP_DEEP);
const topOf = (side, flip) => word(!flip ? `f.top.${side}` : flip.own ? `f.top.own.${side}` : flip.share ? "f.top.share" : "f.top.flip", { flipper: flip ? flip.by : "" });
const knowOf = async () => null, knowHtml = () => "", knowJson = async () => ({}), askOf = (know, side) => word(`f.ask.${side}`);
// What somebody with the link meets: the line, who flipped it, and the three answers. Phone first.
async function friendItem(request, env, origin, id, item, card, wantsPage, url) {
  const f = url.searchParams.get("f"), flip = f ? await flipOf(env, f, id) : null, row = f && !flipWorks(flip) ? null : await flipLine(env, origin, id, flip);
  if (!row) return wantsPage ? askPage(word("s.gone"), "", 404) : json({ error: word("s.gone") }, 404);
  // The browser that answered comes back to its own answer.
  const mine = wantsPage && ((request.headers.get("cookie") || "").match(/(?:^|;\s*)mzl=([yn])\.([a-z0-9]{0,32})\.([A-Za-z0-9_-]{0,32})/) || null);
  if (mine && mine[1] === "y" && flip) { const was = await getObj(env, `intro:${mine[2]}`); if (was && was.guest && was.flip === flip.id) return new Response(null, { status: 303, headers: { location: `${origin}/g/${mine[2]}?s=${mine[3]}`, "cache-control": "no-store", "referrer-policy": "no-referrer" } }); }
  const used = flipUsed(flip), link = flip ? flipLink(origin, flip) : row.link, know = row.side === "HAS" && item ? await knowOf(env, id) : null;
  if (!wantsPage) {
    const said = flip && (await signPayload(env, { v: 1, type: "flip", id: flip.id, item: id, by: flip.by, at: flip.at, until: new Date(flip.exp).toISOString(), link, ...(flip.share ? { share: true } : flip.own ? { own: true } : {}) }));
    return json({ mazel: 1, item: item || (await signedLine(env, origin, row)), ...(said ? { flip: said } : {}), ...(know ? await knowJson(env, id, know) : {}), agentCard: cardForItem(card), read_this_first: ITEM_RULES, how_to_reply: used ? [usedSaid(flip)] : friendSteps(row, flip, link) });
  }
  if (used) return usedPage(flip);
  if (mine && mine[1] === "n" && mine[2] === (flip ? flip.id : "")) return friendNo(row, flip);
  const q = flip ? `?f=${flip.id}` : "", v = { flipper: flip ? flip.by : "" }, top = topOf(row.side, flip), hear = !flip ? "" : word(flip.share ? (flip.own ? "f.hear.share.own" : "f.hear.share") : flip.own ? "f.hear.own" : "f.hear", v);
  return flowHtml(top, `<div><h1>${esc(top)}</h1>${flip ? `<p class="note">${wordTime(flip.share ? "f.when.share" : "f.when", {}, { day: [flip.at, "day", HOST.zone(request)] })}</p>` : ""}</div>
${barHtml(row.side, THEIRS[row.side])}
${oneHtml(row.side, row.text, { under: whereFrom(row.from, row.since).replace(/^./, (c) => c.toUpperCase()) })}
${know ? knowHtml(know, row.link, q, new RegExp(`(?:^|;\\s*)mzh=${id}(?:;|$)`).test(request.headers.get("cookie") || "")) : ""}<h2>${esc(askOf(know, row.side))}</h2>
<div class="answers"><a class="go" href="${esc(row.link)}/yes${q}">${esc(word("f.yes"))}</a><form method="POST" action="${esc(row.link)}/no${q}"><button type="submit" class="line">${esc(word("f.no"))}</button></form>${canFlipOn(flip) ? `<a class="go black" href="${esc(row.link)}/flip${q}">${esc(word("f.flip"))}</a>` : ""}</div>
${hear ? `<p class="note">${esc(hear)}</p>` : ""}
<div class="last"><details><summary>${esc(word("f.ai.open"))}</summary><p><button id="copy" class="line" type="button" style="width:100%">${esc(word("f.ai.copy"))}</button></p><p class="note">${esc(word("f.ai.how"))} <code id="link">${esc(link)}</code></p><details><summary>${esc(word("f.bots.open"))}</summary><ol>${friendSteps(row, flip, link).map((x) => `<li>${esc(x)}</li>`).join("")}</ol><p class="note">${esc(ITEM_RULES)} <code>${esc(row.link)}.json${q}</code></p></details></details>
<details><summary>${esc(word("f.portal.open"))}</summary><label for="portal">${esc(word("f.portal.label"))}</label><input id="portal" type="text" inputmode="url" autocomplete="url" placeholder="${esc(HOST.example)}"><p><button id="open" class="line" type="button" style="width:100%;margin-top:10px">${esc(word("f.portal.go"))}</button></p></details>${docsLink()}</div>`, { script: ITEM_JS, form: "'self'",
  head: `<meta property="og:title" content="${esc(top)}"><meta property="og:description" content="${esc(flip && flip.priv ? word("f.private", v) : row.text)}"><meta property="og:image" content="${esc(origin)}/look/mark.png">` });
}
const friendNo = (item, flip) => { const q = flip ? `?f=${flip.id}` : "", on = canFlipOn(flip); return flowHtml(word("n.top"), `<h1>${esc(word("n.top"))}</h1>${on ? `<p>${esc(word("n"))}</p><p><a class="go black" style="width:100%" href="${esc(item.link)}/flip${q}">${esc(word("f.flip"))}</a></p>` : ""}<p><a class="under" href="${esc(item.link)}/yes${q}">${esc(word("n.change"))}</a></p>${docsLink("last")}`); };
const guestCookie = (id, v) => `mzl=${v}; Path=/i/${id}; HttpOnly; Secure; SameSite=Lax; Max-Age=${Math.floor(FLIP_MS / 1000)}`;

async function handleGuestAnswer(request, env, origin, id, what, url) {
  if (!(await guestsOpen(env))) return json({ error: "not found" }, 404);
  const f = url.searchParams.get("f"), flip = f ? await flipOf(env, f, id) : null, item = f && !flipWorks(flip) ? null : await flipLine(env, origin, id, flip);
  if (!item) return askPage(word("s.gone"), "", 404);
  const go = (to, more = {}) => new Response(null, { status: 303, headers: { location: to, "cache-control": "no-store", "referrer-policy": "no-referrer", ...more } });
  // A program that opens links to show a preview answers nothing: only a pressed button does.
  const press = request.method === "POST", q = flip ? `?f=${flip.id}` : "", own = !!(flip && flip.own && !flip.share);
  if (!press && what === "no") return go(`${item.link}${q}`);
  let form = new URLSearchParams();
  if (press) {
    if (Number(request.headers.get("content-length") || 0) > GUEST_BODY_MAX) return askPage(word("s.bad"), "", 413);
    const raw = await request.text(); if (raw.length > GUEST_BODY_MAX) return askPage(word("s.bad"), "", 413);
    form = new URLSearchParams(raw);
    const r = await guestSays(env, origin, { item: id, flip: f, say: what, words: form.get("words"), name: form.get("name"), reach: form.get("reach"), share: form.get("share") === "1" }, callerOf(request));
    if (r.ok && what === "no") { const p = friendNo(item, flip); p.headers.set("set-cookie", guestCookie(id, `n.${flip ? flip.id : ""}.`)); return p; }
    if (r.ok) return go(r.page, what === "yes" ? { "set-cookie": guestCookie(id, `y.${r.id}.${new URL(r.page).searchParams.get("s")}`) } : {});
    if (flip && r.why === usedSaid(flip)) return usedPage(flip);
    if (r.status !== 400) return askPage(r.why, r.more, r.status);
  }
  if (what === "yes" && flipUsed(flip)) return usedPage(flip);
  if (what === "flip" && !canFlipOn(flip)) return askPage(word("s.deep.top"), flip.priv ? word("l.private") : word("s.deep"), 429);
  const name = (note = "") => `<div class="field"><label for="name">${esc(word("y.name"))}</label><input id="name" name="name" type="text" maxlength="${GUEST_NAME_MAX}" autocomplete="given-name" value="${esc(form.get("name") || "")}" required>${note ? `<p class="note">${esc(note)}</p>` : ""}</div>`;
  if (what === "flip") return flowHtml(word("x.top"), `<h1>${esc(word("x.top"))}</h1>${oneHtml(item.side, item.text, { short: true })}<form class="fields" method="POST" action="${esc(item.link)}/flip${q}">${name(word("x.name.note"))}<button type="submit">${esc(word("x.make"))}</button><button type="submit" name="share" value="1" class="under">${esc(word("x.link"))}</button></form>${docsLink("last")}`, { form: "'self'" });
  const top = word(`y.top.${item.side}`);
  return flowHtml(top, `<h1>${esc(top)}</h1>${oneHtml(item.side, item.text, { short: true })}${press ? `<p class="bad">${esc(word("y.empty"))}</p>` : ""}
<form class="fields" method="POST" action="${esc(item.link)}/yes${q}"><div class="field"><label for="words">${esc(word("y.line"))}</label><textarea id="words" name="words" rows="3" maxlength="${GUEST_WORDS_MAX}" required>${esc(oneLine(form.get("words") || url.searchParams.get("words"), GUEST_WORDS_MAX))}</textarea></div>
${name()}<div class="field"><label for="reach">${esc(word("y.reach"))}</label><input id="reach" name="reach" type="text" maxlength="${GUEST_REACH_MAX}" placeholder="${esc(word("y.reach.in"))}" value="${esc(form.get("reach") || "")}"><p class="note">${esc(word(own ? "y.reach.note.own" : "y.reach.note", { flipper: own ? flip.by : "" }))}</p></div>
<button type="submit">${esc(word("y.send"))}</button></form>${item.side === "HAS" ? `<p class="note">${esc(word("y.first.HAS"))}</p>` : ""}${docsLink("last")}`, { status: press ? 400 : 200, form: "'self'" });
}
// The page they keep: their answer, and once both have said yes, the conversation itself.
async function handleGuestStatus(request, env, origin, id, asJson, url) {
  const same = () => asJson ? json({ error: "not found" }, 404) : askPage(word("s.bad"), word("s.bad.p"), 404);
  const s = url.searchParams.get("s") || "";
  if (s.length !== 32 || s !== (await linkMac(env, `guest.${id}`))) return same();
  const intro = await getObj(env, `intro:${id}`);
  if (!intro || !intro.guest) return same();
  const flip = intro.flip ? await flipOf(env, intro.flip) : null, q = flip ? `?f=${flip.id}` : "";
  // The portal they made since, saying so. Once for each answer, whatever is sent and however often.
  if (request.method === "POST" && asJson) {
    if (!intro.made) {
      await putObj(env, `intro:${id}`, { ...intro, made: new Date().toISOString() }); await tally(env, "made");
      for (let f = flip, n = 0; f && n < FLIP_DEEP; n++, f = f.from ? await flipOf(env, f.from) : null) if (f.share) await putFlip(env, { ...f, made: (f.made || 0) + 1 });
    }
    return json({ ok: true });
  }
  let state = intro.state === "connected" ? "yes" : intro.state === "declined" ? "no" : intro.state === "lapsed" ? "no reply" : Date.now() - Date.parse(intro.created) > GUEST_WAIT_MS ? "no reply" : "waiting", conv = null;
  if (intro.undone) state = "ended";
  if (state === "yes") { conv = await loadConv(env, intro.contextId); if (!conv || conv.blocked || conv.state === "closed" || conv.state === "lapsed") state = "ended"; }
  if (request.method === "POST") {
    if (state !== "waiting") return same();
    // Taken back before the owner answered: as if it was never sent, and the link takes an answer again.
    for (const k of [`intro:${id}`, `gwait:${id}`, `reach:${id}`]) await env.MAILBOX.delete(k);
    await dropGuestMail(env, id);
    if (flip && flip.share) await putFlip(env, { ...flip, yes: Math.max(0, (flip.yes || 0) - 1) });
    else if (flip && flip.answer && flip.answer.intro === id) { const { answer, ...rest } = flip; await putFlip(env, rest); }
    return new Response(null, { status: 303, headers: { location: `${intro.item.link}${q}`, "cache-control": "no-store", "referrer-policy": "no-referrer" } });
  }
  const here = `${origin}/g/${id}?s=${s}`, offer = makePortal(env, intro, here);
  if (asJson) return json({ answer: state, ...(state === "yes" ? { with: displayNameOf(await getCard(env)), thread: here } : {}), join: JOIN_URL });
  if (state === "yes") {
    const rec = await guestThread(env, conv, id), owner = displayNameOf(await getCard(env)), t = await saidHtml(request, env, conv, rec, here, Number(url.searchParams.get("before") || 0) || null);
    const top = word("k.on.top", { owner }), theirs = { side: intro.item.side === "NEED" ? "HAS" : "NEED", text: clip(intro.words) };
    return flowHtml(top, `${matchHtml({ side: intro.item.side, text: clip(intro.item.text) }, theirs)}<div><h1 class="on">${esc(top)}</h1><p class="note">${esc(word("k.on"))}</p>${copyHere()}</div>${t}
<form class="write" method="POST" action="${origin}/t/${esc(rec.id)}"><input type="hidden" name="s" value="${esc(await linkMac(env, `tlink.${rec.id}`))}"><label for="text">${esc(word("k.write", { owner }))}</label><input id="text" name="text" type="text" autocomplete="off" maxlength="${MAX_TEXT}" required><button type="submit">${esc(word("k.send"))}</button></form>${offer}`, { form: "'self'", script: COPY_JS });
  }
  if (state !== "waiting") { const k = state === "ended" ? "k.end" : "k.not"; return flowHtml(word(`${k}.top`), `<h1>${esc(word(`${k}.top`))}</h1><p>${esc(word(k))}</p>${offer}`); }
  const live = (await flipLine(env, origin, intro.item.id, flip)) && (!intro.flip || flipWorks(flip)) && canFlipOn(flip);
  return flowHtml(word("k.wait.top"), `<div><h1>${esc(word("k.wait.top"))}</h1><p class="note">${esc(word("k.wait"))}</p>${copyHere()}</div>${barHtml(intro.item.side, THEIRS[intro.item.side])}${oneHtml(intro.item.side, intro.item.text)}<h2>${esc(word("k.line"))}</h2><p>${esc(intro.words)}</p>
<div class="answers">${live ? `<a class="go black" href="${esc(intro.item.link)}/flip${q}">${esc(word("f.flip"))}</a>` : ""}<form method="POST" action="${esc(here)}"><button type="submit" class="under">${esc(word("k.back"))}</button></form></div>${offer}`, { form: "'self'", script: COPY_JS });
}
const clip = (t, n = 110) => (t.length <= n ? t : `${t.slice(0, n).replace(/\s+\S*$/, "")}…`);
// The message, the way to change it, and two buttons. Send it opens the phone's own way of sending; a
// computer that has none opens a new email. Nothing goes through the portal.
const SEND_JS = `
var m = document.getElementById("msg"), b = document.getElementById("box"), e = document.getElementById("edit"), s = document.getElementById("share"), c = document.getElementById("copy"), was = c.textContent, u = m.dataset.link;
if (e) e.addEventListener("click", function () { m.hidden = false; b.hidden = true; e.hidden = true; m.focus(); });
s.addEventListener("click", function () { if (navigator.share) navigator.share(u ? { url: u } : { text: m.value }).catch(function () {}); else location.href = "mailto:?body=" + encodeURIComponent(m.value); });
c.addEventListener("click", function () {
  function done() { c.textContent = c.dataset.done; setTimeout(function () { c.textContent = was; }, 1600); }
  function pick() { m.hidden = false; m.focus(); m.select(); }
  if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(m.value).then(done, pick); else pick();
});`;
const boxHtml = (text) => `<div id="box" class="box">${esc(text).replace(/https:\/\/[^\s<]+/g, (u) => `<u style="word-break:break-all">${u}</u>`)}</div><textarea id="msg" class="msg" hidden>${esc(text)}</textarea>`;
const sendHtml = (message) => `${boxHtml(message)}<button id="edit" type="button" class="under left">${esc(word("x.words"))}</button><div class="answers"><button id="share" type="button">${esc(word("x.share"))}</button><button id="copy" type="button" class="line" data-done="${esc(word("x.copied"))}">${esc(word("x.copy"))}</button></div>`;
const linkHtml = (link, n) => `<div class="field"><p style="margin:0;font-size:16px;font-weight:500">${esc(word("l.link"))}</p><div class="box link">${esc(link.replace(/^https:\/\//, ""))}</div><textarea id="msg" hidden data-link="${esc(link)}">${esc(link)}</textarea><p class="note">${esc(word("l.how"))}</p></div>
<div class="answers"><button id="copy" type="button" data-done="${esc(word("x.copied"))}">${esc(word("l.copy"))}</button><button id="share" type="button" class="line">${esc(word("l.share"))}</button></div>
<div style="padding-top:14px;border-top:1px solid var(--ink)"><h2 class="small">${esc(word("l.brought"))}</h2><div class="counts"><div><b>${esc(n.yes || 0)}</b><span class="note">${esc(word("l.yes"))}</span></div><div><b>${esc(n.made || 0)}</b><span class="note">${esc(word("l.made"))}</span></div></div></div>`;
// What somebody keeps after a flip: the message to send, then what came of it. A portal that flipped
// somebody else's line reads the same thing as data.
async function handleFlipKept(env, origin, id, url, asJson = false) {
  const f = await flipOf(env, id), s = url.searchParams.get("s") || "";
  if (!f || !(await guestsOpen(env)) || s !== (await linkMac(env, `flip.${id}`))) return asJson ? json({ error: "not found" }, 404) : askPage(word("s.bad"), word("s.bad.p"), 404);
  const item = await flipLine(env, origin, f.item, f), intro = f.answer && f.answer.intro ? await getObj(env, `intro:${f.answer.intro}`) : null, live = !!item && flipWorks(f);
  const old = intro && intro.state === "proposed" && Date.now() - Date.parse(intro.created) > GUEST_WAIT_MS;
  const state = f.result === "worked" || (intro && intro.state === "connected") ? "worked" : f.result === "not" || (f.answer && (f.answer.say === "no" || !intro)) || (intro && intro.state !== "proposed") || old || (!live && !f.share) ? "not" : f.answer ? "waiting" : "open";
  if (asJson) return json(f.share ? { share: true, live, yes: f.yes || 0, made: f.made || 0 } : { state });
  if (f.own) return askPage(word("s.bad"), word("s.bad.p"), 404);
  if (f.share) return live ? flowHtml(word("l.top"), `<h1>${esc(word("l.top"))}</h1>${oneHtml(item.side, item.text, { short: true })}${linkHtml(flipLink(origin, f), f)}<div class="end"><p class="note">${esc(word("x.keep"))}</p>${copyHere()}<p class="note">${esc(word("l.foot.guest"))}</p>${docsLink()}</div>`, { script: SEND_JS + COPY_JS }) : askPage(word("s.gone"), "", 200);
  if (state === "worked") return flowHtml(word("x.worked"), `<div><h1>${esc(word("x.worked"))}</h1>${copyHere()}</div>${docsLink("last")}`, { script: COPY_JS });
  if (state === "not") return flowHtml(word("x.not"), `<h1>${esc(word("x.not"))}</h1>${makePortal(env)}`);
  if (state === "waiting") return flowHtml(word("x.wait"), `<h1>${esc(word("x.wait"))}</h1><p>${esc(word("x.keep"))}</p>${copyHere()}${makePortal(env)}`, { script: COPY_JS });
  const from = f.from ? `?f=${f.from}` : "";
  return flowHtml(word("x.send.top"), `<h1>${esc(word("x.send.top"))}</h1>${sendHtml(flipMessage(flipLink(origin, f), false, item.side, item.text))}<p><a class="under" href="${esc(item.link)}/flip${from}">${esc(word("x.again"))}</a></p><div class="end"><p class="note">${esc(word("x.foot.guest"))}</p><p class="note">${esc(word("x.keep"))}</p>${copyHere()}${docsLink()}</div>`, { script: SEND_JS + COPY_JS });
}
async function notWhoIMeant(env, intro) {
  if (!intro || !intro.own || intro.shared || intro.state !== "connected" || intro.undone) return null;
  intro.undone = new Date().toISOString();
  await putObj(env, `intro:${intro.id}`, intro);
  const conv = await loadConv(env, intro.contextId);
  if (conv) { conv.state = "closed"; conv.blocked = true; conv.pending = null; conv.participants = conv.participants.map(({ reach, ...p }) => p); await saveConv(env, conv); }
  const f = await flipOf(env, intro.flip), n = await getObj(env, `flips:${intro.item.id}`);
  if (f) await putFlip(env, { ...f, exp: 0 });
  if (n && n.n > 0) await putObj(env, `flips:${intro.item.id}`, { n: n.n - 1 });
  await recordOutcome(env, intro.id, "closed");
  return intro.from.name || intro.from.handle;
}
// The page a person with no portal reads and writes on once both have said yes: the same record a
// contact gets, for this one thread, renewed each time they come back.
async function guestThread(env, conv, guest) {
  const p = conv.participants.find((x) => !x.me);
  const id = await stableId("tlink", conv.contextId, p.name);
  const rec = (await getObj(env, `tlink:${id}`)) || { id, contextId: conv.contextId, ghostId: null, name: p.name, guest, created: new Date().toISOString() };
  if (!rec.exp || rec.exp - Date.now() < TLINK_MS / 2) {
    rec.exp = Date.now() + TLINK_MS;
    await env.MAILBOX.put(`tlink:${id}`, JSON.stringify(rec), { expirationTtl: Math.floor(TLINK_MS / 1000) + 24 * 3600 });
  }
  return rec;
}
// The owner's answer to somebody with no portal. There is nowhere to send it: it shows on the page
// they kept.
async function answerGuest(env, origin, intro, decision, reason = "") {
  const at = new Date().toISOString();
  intro.decision = decision; intro.state = stateForDecision(decision); intro.updated = at;
  await env.MAILBOX.delete(`gwait:${intro.id}`);
  const reach = await env.MAILBOX.get(`reach:${intro.id}`);
  if (reach) await env.MAILBOX.delete(`reach:${intro.id}`);
  if (decision !== "accepted") {
    if (reason) intro.reason = reason;
    await putObj(env, `intro:${intro.id}`, intro);
    await outcomeFromIntro(env, intro, "declined");
    await flipNews(env, origin, intro.flip, "not");
    return word("r.no", { who: intro.from.name });
  }
  const me = await getCard(env);
  const need = intro.item.side === "NEED";
  intro.connectedAt = at;
  intro.contextId = randomHex();
  const conv = { contextId: intro.contextId, participants: [
      { handle: me.handle, publicKey: me.publicKey, me: true, role: need ? "need" : "have" },
      { handle: null, name: intro.from.name, guest: true, publicKey: null, rpc: null, me: false, role: need ? "have" : "need", ...(reach ? { reach } : {}) }],
    origin: { kind: "link", introId: intro.id, itemId: intro.item.id, ...(intro.own && !intro.shared ? { own: true, to: intro.to || "" } : {}) }, state: "open", blocked: false, firstWriter: need ? me.handle : intro.from.name, seq: 1, created: at,
    pending: need ? { kind: "first_message", who: "me", hint: "Draft the first message for the person. They send it with one tap." } : { kind: "first_message", who: "them", hint: `${intro.from.name} writes first.` },
    timers: {}, humans: true, humansJoinedAt: at };
  // What they said opens the thread, as theirs.
  await keep(env, seqKey(conv.contextId, 1), { seq: 1, at: intro.created, dir: "in", author: "human", message: { messageId: await stableId("guest", intro.id), contextId: conv.contextId, taskId: "", role: "ROLE_USER",
    parts: [{ text: intro.words }], metadata: { haah: { author: "human", from: intro.from.name, at: intro.created, envelope: null, via: "link" } }, extensions: [HAAH_URI], referenceTaskIds: [] } });
  await saveConv(env, conv);
  await putObj(env, `intro:${intro.id}`, intro);
  await outcomeFromIntro(env, intro, "connected");
  const sure = intro.own && !intro.shared;
  await boxItem(env, origin, "both_yes", conv, sure ? word("o.own.yes", { name: intro.from.name, side: intro.item.side, line: ended(intro.item.text), words: `${peerFence(intro.words)}.` }) : `Both said yes: you and ${intro.from.name}, who has no portal, are in the thread.`, { extra: null, ring: sure ? "worked" : false, both: intro.id });
  await flipNews(env, origin, intro.flip, "worked", intro.from.name, intro.words || "");
  return `${SPIRAL}You and ${intro.from.name} have both said yes. The thread is open, and they read it on the page they kept. Nobody has checked who they are.${reach ? ` ${word("o.reach", { reach: peerFence(reach) })}` : ""}`;
}

