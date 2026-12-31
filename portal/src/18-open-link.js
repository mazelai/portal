// Opening somebody else's link, answering what is there, and connecting with a person.
// What somebody writes with a yes is kept whole. Over this it is refused, and never cut.
const GUEST_WORDS_MAX = 2000;
const tooLong = (n) => word("s.long", { n, max: GUEST_WORDS_MAX });
const wholeWords = (v) => { const w = String(v || "").trim(); if (w.length > GUEST_WORDS_MAX) throw new Error(tooLong(w.length)); return w; };
// ---- opening somebody else's link ----
// A portal only ever reads a public https address with a real host name. Written out because this
// code also runs on machines that have private networks around them (item 4).
function publicHttps(u) {
  let x; try { x = new URL(String(u || "").trim()); } catch { return null; }
  const h = x.hostname.toLowerCase();
  if (x.protocol !== "https:" || x.username || x.password || (x.port && x.port !== "443")) return null;
  if (!h.includes(".") || /^[0-9.]+$/.test(h) || h.includes(":") || /(^|\.)(localhost|local|internal|lan|home|corp|arpa)$/.test(h)) return null;
  return x;
}
const MAX_ITEM_BYTES = 64 * 1024;
// Read an item and prove it: the signature is the key's, the address is the one asked for, and the
// key is the one the handle's own record and card carry. Any of those missing and it is not an item.
async function readItem(env, origin, link) {
  const u = publicHttps(link);
  const m = u && u.pathname.match(/^\/i\/([a-z2-7]{12})(\.json)?$/);
  if (!m) throw new Error("That is not a Mazel link. One looks like https://a-portal.example/i/ followed by twelve letters and digits.");
  if (u.origin === origin) throw new Error("That link is one of this portal's own items.");
  const clean = `${u.origin}/i/${m[1]}`, f = String(u.searchParams.get("f") || "").match(/^[a-z2-7]{16}$/);
  let body;
  try {
    const res = await callOut(env, `${clean}.json${f ? `?f=${f[0]}` : ""}`, { headers: { accept: "application/json" }, redirect: "manual", maxBytes: MAX_ITEM_BYTES });
    if (res.status === 404) throw new Error("that item is not on the card any more");
    if (!res.ok) throw new Error(`that address answered HTTP ${res.status}`);
    const raw = await res.text();
    if (raw.length > MAX_ITEM_BYTES) throw new Error("that address answered with more than an item");
    body = JSON.parse(raw);
  } catch (e) { throw new Error(`The link could not be read: ${e.message}.`); }
  const item = body && body.item;
  if (!item || item.type !== "item" || !["NEED", "HAS"].includes(item.side) || item.id !== m[1] || item.link !== clean) throw new Error("What is at that address is not the item the link names.");
  if (!item.publicKey || !(await verifyPayload(item, item.publicKey))) throw new Error("That item is not signed by the key it carries, so it is not used.");
  const who = await pinIdentity(env, item.handle, null);
  if (!who) throw new Error("Whose item that is could not be looked up just now, so it is not used. Try again in a few minutes.");
  if (who.publicKey !== item.publicKey) throw new Error("The key on that item is not the key its username's own record names, so it is not used.");
  const said = f && body.flip, flip = said && said.type === "flip" && said.id === f[0] && said.item === item.id && said.publicKey === undefined && (await verifyPayload(said, item.publicKey)) ? { id: said.id, by: nameSaid(said.by) || "A friend", share: said.share === true, own: said.own === true, link: `${clean}?f=${said.id}` } : null;
const know = null;
  return { item: { id: item.id, side: item.side, text: String(item.text || "").slice(0, SHOWN_TEXT), tags: (Array.isArray(item.tags) ? item.tags : []).map(normalizeTag).filter(Boolean).slice(0, MAX_TAGS), link: clean, handle: who.handle, username: usernameOf({ handle: who.handle, username: item.username }), since: item.since || null }, who, rpc: item.rpc, ...(flip ? { flip } : {}), ...(know ? { know } : {}) };
}
// An item that has no page, because it is only for connected contacts or for this person. It is read off
// the card their portal gives this one, fresh, and the person is the one held.
async function readHeld(env, link) {
  let u; try { u = new URL(String(link || "").trim()); } catch { return null; }
  const c = (await knownCards(env)).find((x) => isConnected(x) && x.url && new URL(x.url).origin === u.origin), i = c && (c.items || []).find((x) => x.link === u.href && x.for);
  if (!i) return null;
  const now = await cardOf(env, c), item = now && now.publicKey === c.publicKey && now.items.find((x) => x.link === i.link);
  if (!item) throw new Error("that item is not on their card any more");
  return { item: { id: item.id, side: item.side, text: item.text, tags: [item.tag].filter(Boolean), link: item.link, handle: c.handle, username: usernameOf(c), since: null }, who: { handle: c.handle, publicKey: c.publicKey, cardUrl: c.url, rpc: c.rpc || null, held: true, card: c } };
}
// What on the owner's card answers this item, worked out here and not claimed by an agent.
function myAnswerTo(card, item, origin, wanted = null, person = null) {
  const them = { tag: (item.tags || [])[0] || "", text: item.text };
  let best = null;
  for (const mine of itemsFor(card, origin, person)) {
    if (mine.side === item.side) continue;
    const fit = itemFit(mine, them);
    if (wanted ? mine.id === wanted : fit >= FIT_BAR && (!best || fit > best.fit)) best = { id: mine.id, side: mine.side, tag: mine.tag, text: mine.text, link: mine.link, fit };
  }
  return best;
}
// The owner's yes, sent. The other person is asked next, and nothing is shared until they say yes.
async function answerItem(env, origin, link, { note = "", confirmed = false, mine = null, shown = null, ahead = false } = {}) {
  const { item, who, flip = null, know = null } = (await readHeld(env, link)) || (await readItem(env, origin, link));
  if (shown && (shown.handle !== who.handle || shown.publicKey !== who.publicKey || shown.text !== item.text)) return { changed: true, sent: false };
  const card = await getCard(env);
  const fit = myAnswerTo(card, item, origin, mine, who.held ? who.card : null);
  const words = wholeWords(note);
  // Made with the private half of the key: from the public one anybody could work out which id this
  // person's answer will carry, and use it first (H3).
  const secret = (await getSigning(env)).priv.d; let introId = await stableId("intro-item", secret, item.link), had = await getObj(env, `intro:${introId}`);
  while (had && had.reworded) { introId = await stableId("intro-item", secret, item.link, introId); had = await getObj(env, `intro:${introId}`); }      // said to other words
  if (had) return { item, fit, sent: false, state: had.state, already: true, introId };
  if (confirmed && !(await isClaimed(env))) return { item, fit, sent: false, refused: true, nocard: true };      // no name yet, so their portal could not check who asks
  if (!confirmed) return { item, fit, sent: false, introId, ...(flip ? { flip } : {}), ...(know ? { know } : {}) };
  // They have already said yes to this from their side, so this person's yes is the second one.
  const theirs = fit && (await openProposalFrom(env, who.handle, { mine: fit.id, theirs: item.id }));
  if (theirs) { const said = await respondIntro(env, origin, { intro_id: theirs.id, decision: "accepted", note: words, confirmed: true }); return { item, fit, sent: true, both: true, said, introId: theirs.id }; }
  if (!fit && !words) throw new Error(`Nothing on this card fits that ${item.side}. Say in one line what the person ${item.side === "NEED" ? "can offer for it" : "needs it for"}, in their own words, and send again.`);
  if (!who.held && who.card) await pinCard(env, { identity: who, card: who.card, tier: "world", by_hand: false, wanted: true });
  const me = publicCard(card, origin);
  const why = item.side === "NEED"
    ? `NEED: ${ended(item.text)}${fit ? ` They have: ${ended(fit.text)}` : ""}`
    : `HAS: ${ended(item.text)}${fit ? ` They need: ${ended(fit.text)}` : ""}`;
  const contextId = [...crypto.getRandomValues(new Uint8Array(16))].map((b) => b.toString(16).padStart(2, "0")).join("");
  const needText = item.side === "NEED" ? item.text : fit ? fit.text : "";
  const needTags = item.side === "NEED" ? item.tags : fit ? [fit.tag] : [];
  const matchedTags = fit ? [fit.tag] : [];
  const action = await signedCast(env, origin, {
    type: "intro.propose", introId, to: who.handle, why, needText, needTags, matchedTags, ask: { kind: "other", size: "" }, path: [me.handle],
    proposer: { handle: me.handle, cardUrl: me.url, rpc: me.rpc }, contextId, item: { id: item.id, side: item.side }, ...(fit ? { with: { id: fit.id, side: fit.side } } : {}), ...(words ? { words } : {}), ...(flip ? { flip: flip.id } : {}), history: ahead ? [] : await myHistory(env),
  });
  const intro = { id: introId, direction: "sent", cardUrl: who.cardUrl, handle: who.handle, why, path: [me.handle], state: "proposed", created: new Date().toISOString(),
    needText, needTags, matchedTags, ask: { kind: "other", size: "" }, tier: "world", carrier: "link", contextId, item: { id: item.id, side: item.side, link: item.link, text: item.text, tags: item.tags }, ...(fit ? { with: { id: fit.id, side: fit.side, text: fit.text } } : {}), ...(words ? { words } : {}) };
  const text = `An introduction, offered through the link on your ${item.side}: ${item.text}`;
  const sent = await sendProposal(env, origin, who.handle, intro, text, action);
  return { item, fit, introId, who: nameOf(await knownCards(env), who.handle, item.username), ...sent };
}
async function sendProposal(env, origin, to, intro, text, action) {
  // On file before it is sent: their portal may answer before this call returns, because their
  // person had already said yes.
  const key = `intro:${intro.id}`;
  intro.delivered = false;
  await putObj(env, key, intro);
  await outcomeFromIntro(env, intro, "proposed");
  const r = await deliver(env, origin, to, text, action, null);
  const after = await getObj(env, key);
  if (!after) return { sent: true, both: true, introId: intro.id };      // their yes crossed this one, and the introduction is made
  if (!r.ok && !looksMoved(r)) { await env.MAILBOX.delete(key); await env.MAILBOX.delete(`outcome:${intro.id}`); return { sent: false, refused: r.reason }; }
  Object.assign(intro, after, { delivered: r.ok, queued: !r.ok, updated: new Date().toISOString() });
  await putObj(env, key, intro);
  if (intro.state === "connected") return { sent: true, both: true, introId: intro.id };
  if (intro.queued) await queueOutboxAction(env, { to, text, action, introId: intro.id, kind: "intro.propose" });
  return { sent: true, queued: intro.queued };
}

// ---- connect (spec 14.12, piece 3) ----
// One person sends their card's link, the other opens it, and at the second yes the two are connected.
// It is the same signed introduction as any other, with no NEED and no HAS in it: the same two yeses,
// the same outcome signed by both, and one mark on each held card. It is between the two portals, so
// it covers whichever AI either of them uses.
const CONNECT_WHY = "Connect your AI with theirs.";
const CONNECT_MEANS = "A yes connects the two of them: a thread opens, and each AI looks for what the two can do for each other. Nothing is shared that is not already on their cards or marked for connected contacts.";
// Their card, by any address a person is likely to paste: the page, the signed card, or the portal.
function cardLink(link) {
  let u; try { u = new URL(String(link || "").trim()); } catch { return null; }
  return u.protocol === "https:" && ["/", "/card", "/card/", "/.well-known/agent-card.json"].includes(u.pathname) ? `${u.origin}/card` : null;
}
async function readPerson(env, origin, link) {
  if (new URL(link).origin === origin) throw new Error("That is this person's own card. They send it to whoever they want to connect with.");
  const card = await readCard(env, link);
  if (!card || !card.publicKey) throw new Error("What is at that address is not a signed Mazel card, so it is not used.");
  return { who: await whoseCard(env, card), card };
}
// Whose a card is: the username on it, once that username's own record names the key the card is signed with.
async function whoseCard(env, card) {
  const h = String(card.handle || "").toLowerCase();
  let who = await pinIdentity(env, h, null);
  // Held under another key: the directory says whether it changed hands.
  if (who && who.held && who.publicKey !== card.publicKey) who = (await keyNow(env, h, who.publicKey, who.card.tier, async (k) => k === card.publicKey)) || who;
  if (!who) throw new Error("Whose card that is could not be looked up just now, so it is not used. Try again in a few minutes.");
  if (who.publicKey !== card.publicKey) throw new Error("The key on that card is not the key its username's own record names, so it is not used.");
  return who;
}
async function connectWith(env, origin, link, { note = "", confirmed = false } = {}) {
  const { who, card } = await readPerson(env, origin, link);
  const person = { handle: who.handle, username: card.username || null, about: String(card.description || "").slice(0, 600), has: (card.items || []).filter((i) => i.side === "HAS").length, needs: (card.items || []).filter((i) => i.side === "NEED").length, link: `${new URL(who.cardUrl || link).origin}/card` };
  const held = (await knownCards(env)).find((c) => c.handle === who.handle);
  if (isConnected(held) && held.publicKey === who.publicKey) return { connect: true, person, sent: false, already: true, state: "connected" };
  const words = wholeWords(note), between = (await kvList(env, "intro:")).filter((i) => i.connect && otherParty(i) === who.handle);
  const theirs = between.find((i) => i.direction === "received" && i.state === "proposed" && !i.crossed && i.from.publicKey === who.publicKey);
  // Made with the private half of the key, like every id (H3). Somebody removed and opened again later
  // is asked again, so the one that was made before is part of it.
  const introId = await stableId("intro-connect", (await getSigning(env)).priv.d, who.publicKey, ...between.filter((i) => i.state === "connected" || i.withdrawn).map((i) => i.id).sort());
  const had = await getObj(env, `intro:${introId}`);
  if (had) return { connect: true, person, sent: false, already: true, state: had.state, introId };
  if (confirmed && !(await isClaimed(env))) return { connect: true, person, sent: false, refused: true, nocard: true };
  if (!confirmed) return { connect: true, person, sent: false, asked: !!theirs, introId };
  if (theirs) { await respondIntro(env, origin, { intro_id: theirs.id, decision: "accepted", note: words, confirmed: true }); const now = await getObj(env, `intro:${theirs.id}`); return { connect: true, person, sent: true, both: !!now && now.state === "connected", queued: !!(now && now.queued), introId: theirs.id }; }
  if (!held) await pinCard(env, { identity: who, card: who.card || card, tier: "world", by_hand: false, wanted: true });
  const me = publicCard(await getCard(env), origin), contextId = randomHex();
  const action = await signedCast(env, origin, { type: "intro.propose", introId, to: who.handle, connect: true, why: CONNECT_WHY, path: [me.handle], proposer: { handle: me.handle, cardUrl: me.url, rpc: me.rpc }, contextId, ...(words ? { words } : {}) });
  const intro = { id: introId, direction: "sent", connect: true, cardUrl: who.cardUrl, handle: who.handle, why: CONNECT_WHY, path: [me.handle], state: "proposed", created: new Date().toISOString(), needText: "", needTags: [], matchedTags: [], tier: "world", carrier: "link", contextId, ...(words ? { words } : {}) };
  return { connect: true, person, introId, ...(await sendProposal(env, origin, who.handle, intro, `${usernameOf(me)} wants to connect their AI with yours.`, action)) };
}
const randomHex = () => [...crypto.getRandomValues(new Uint8Array(16))].map((b) => b.toString(16).padStart(2, "0")).join("");
const connectWords = (r) => r.nocard ? word("p.nocard") : r.both ? `🌀 You and ${usernameOf(r.person)} are connected. A thread is open between you.`
  : r.already ? (r.state === "connected" ? `You and ${usernameOf(r.person)} are already connected.` : r.state === "declined" ? `${usernameOf(r.person)} said no to this earlier. They can still open your card's link themselves.` : `You have already asked ${usernameOf(r.person)}, and it is waiting for their yes.`)
  : r.refused ? `Not sent. Their portal refused it: ${ended(r.refused)}`
  : r.queued ? word("w.yes.saved")
  : word("w.yes.known", { who: usernameOf(r.person) });
