// Flips between two portals, and who to flip a line to.
// ---- a flip between two portals ----
// The line's own portal always makes the link and keeps the count. These are the four signed messages:
//   flip.ask   to the line's portal: a link to hand on, please
//   flip.news  back from it: you may, you may not, it worked, it did not
//   flip.send  to a friend's portal: here is a line for your person
// and their person's yes is the same intro.propose as any other, with the number of the flip in it.
const askNote = (env, id, text, more = {}) => keepMsg(env, `msg:${Date.now()}:flip-${id.slice(0, 8)}`, { id: `flip-${id}`, mine: true, from: "your own portal", receivedAt: new Date().toISOString(), action: { type: "note", v: 1, ...more }, text }, { expirationTtl: 30 * 24 * 3600 });
// One id is one question. The kinds a yes or no can be to, and whether an id already stands for one of another kind. An id
// that does is refused, so a yes to one question can never answer another.
const QUESTIONS = ["intro:", "fit:", "flipask:", "flipin:"], ANOTHER_QUESTION = "That id already belongs to another question.";
async function askedElse(env, id, kind) { for (const k of QUESTIONS) if (k !== kind && (await env.MAILBOX.get(k + id))) return true; return false; }
async function onFlip(env, origin, action, record) {
  record.quiet = true;
  const from = record.sender, refuse = (msg) => { record.refuse = { code: -32602, msg }; };
  if (!action.to || !(await answersFor(env, action.to))) return refuse("That was written to somebody else.");
  if (!(await guestsOpen(env))) return refuse("not available yet");
  const person = (await knownCards(env)).find((c) => c.handle === from.handle && c.publicKey === from.publicKey) || null, name = usernameOf({ handle: from.handle, username: action.name }) || "A friend";
  if (action.type === "flip.ask") {
    const card = await getCard(env), id = String(action.item || ""), pub = itemsOf(card, origin).find((i) => i.id === id), parent = action.parent ? await flipOf(env, action.parent, id) : null;
    const item = pub || heldItemsFor(card, origin, person).find((i) => i.id === id);
    if (!item || (action.parent && !flipWorks(parent))) return refuse(word("s.gone"));
    if (!pub || (parent && parent.priv)) {
      if (action.share === true || parent) return refuse(word("l.private"));
      // Its owner is asked, once, about this person flipping this line.
      const ask = await stableId("flipask", from.handle, id);
      if (!(await getObj(env, `flipask:${ask}`))) {
        if (await askedElse(env, ask, "flipask:")) return refuse(ANOTHER_QUESTION);
        await env.MAILBOX.put(`flipask:${ask}`, JSON.stringify({ id: ask, handle: from.handle, name, item: id, side: item.side, text: item.text, tier: tierOfItem(card, item.side, item.tag), state: "asked", at: new Date().toISOString() }), { expirationTtl: Math.floor(FLIP_MS / 1000) });
        await askNote(env, ask, `${word("p.private", { side: item.side })} ${item.side}: ${ended(item.text)}`, { introId: ask }); await ringOnce(env, "ask", ask);
      }
      record.ackMeta = { flip: { state: "asked" } }; return;
    }
    const m = await makeFlip(env, item, { by: name, handle: from.handle, parent, share: action.share === true });
    if (!m.ok) return refuse(`${m.why}. ${m.more}`);
    record.ackMeta = { flip: { state: "ok", id: m.f.id, link: flipLink(origin, m.f), page: await flipPage(env, origin, m.f) } }; return;
  }
  if (action.type === "flip.news") {
    const out = await getObj(env, `flipout:${String(action.flip || "")}`), wait = out ? null : (await kvList(env, "flipout:")).find((o) => o.owner === from.handle && o.state === "asked" && o.item === action.flip);
    const rec = out || wait;
    if (!rec || rec.owner !== from.handle) return;
    const save = (key, o) => env.MAILBOX.put(`flipout:${key}`, JSON.stringify(o), { expirationTtl: o.state === "worked" ? FLIP_LOOK_TTL : Math.floor(2 * FLIP_MS / 1000) });
    if (wait) {
      if (action.state === "refused") { await env.MAILBOX.delete(wait.key); return askNote(env, wait.item, word("p.refused", { to: wait.to })); }
      const link = publicHttps(action.link), id = link && link.searchParams.get("f"); if (action.state !== "ok" || !id || link.origin !== new URL(wait.line).origin || !link.pathname.endsWith(`/${wait.item}`)) return;
      const { key, ...rest } = wait; await env.MAILBOX.delete(key); await save(id, { ...rest, state: "open", id, link: link.href, page: publicHttps(action.page) ? action.page : null });
      return askNote(env, id, word("p.ok", { side: wait.side, line: ended(peerFence(wait.text)), to: wait.to, message: flipMessage(link.href, false, wait.side, wait.text) }));
    }
    if (!["worked", "not"].includes(action.state) || rec.state === "worked" || rec.state === action.state) return;
    await save(rec.id, { ...rec, state: action.state, ...(nameSaid(action.name) ? { name: nameSaid(action.name) } : {}), ...(action.state === "worked" && action.words ? { words: flat(action.words, GUEST_WORDS_MAX) } : {}) });
    const owner = displayNameOf(person) || usernameOf(from);
    if (rec.who && !rec.share) await heardFrom(env, rec.who);
    if (action.state === "worked") await tally(env, "connected");
    const look = action.state === "worked" && !rec.share ? { both: rec.id } : {};
    await askNote(env, rec.id, action.state === "not" ? word("p.not", { to: rec.to || "a friend" }) : rec.share ? word("p.worked.link", { owner }) : word("p.worked", { name: nameSaid(action.name) || rec.to || "Your friend", owner }), look);
    return ringOnce(env, action.state === "worked" ? "worked" : "news", rec.id, look);
  }
  // A line for this person, from somebody they are connected with. Read at its own portal and proved there.
  if (!isConnected(person)) return refuse("This portal takes a flip from people its owner is connected with.");
  let got; try { got = await readItem(env, origin, action.link); } catch (e) { return refuse(e.message); }
  if (!got.flip || got.flip.share || (await blockedHandle(env, got.who.handle))) return refuse("That is not a flip to one friend.");
  const id = await stableId("flipin", got.flip.id);
  if (await getObj(env, `flipin:${id}`)) return;
  if (await askedElse(env, id, "flipin:")) return refuse(ANOTHER_QUESTION);
  await env.MAILBOX.put(`flipin:${id}`, JSON.stringify({ id, flip: got.flip.id, by: got.flip.by, handle: from.handle, own: got.who.handle === from.handle, side: got.item.side, text: got.item.text, tags: got.item.tags, item: got.item.id, link: got.flip.link, owner: got.who.handle, owner_name: got.item.username, rpc: got.rpc, state: "asked", at: new Date().toISOString() }), { expirationTtl: Math.floor(FLIP_MS / 1000) });
  await askNote(env, id, word("p.portal", { flipper: got.flip.by, side: got.item.side, line: peerFence(ended(got.item.text)) }), { introId: id });
  await ringFound(env, id);
}
// Yes or no to a line a friend flipped to this person, or to letting a friend flip a private line of theirs.
async function answerFlip(env, origin, id, { decision, note = "", confirmed }) {
  const ask = await getObj(env, `flipask:${id}`), got = ask ? null : await getObj(env, `flipin:${id}`), yes = decision === "accepted", hold = { expirationTtl: Math.floor(FLIP_MS / 1000) };
  if (!ask && !got) return null;
  const r = ask || got;
  if (r.state !== "asked") return `You have already said ${r.state} to this one.`;
  if (ask) {
    if (confirmed !== true) return `Not sent. ${word("p.private", { side: ask.side })} ${ask.side}: ${ask.text} Ask the person, then call again with confirmed: true.`;
    const m = yes ? await (async () => { const item = await flipLine(env, origin, ask.item, { priv: true, item: ask.item, text: ask.text, tier: ask.tier }); return item ? makeFlip(env, item, { by: ask.name, handle: ask.handle, priv: true }) : { ok: false, why: word("s.gone") }; })() : null;
    if (m && !m.ok) return `Not sent. ${m.why}.`;
    await env.MAILBOX.put(`flipask:${id}`, JSON.stringify({ ...ask, state: yes ? "yes" : "no" }), hold);
    const action = await signedCast(env, origin, { type: "flip.news", to: ask.handle, flip: ask.item, state: yes ? "ok" : "refused", ...(yes ? { link: flipLink(origin, m.f), page: await flipPage(env, origin, m.f) } : {}) });
    const d = await deliver(env, origin, ask.handle, "News of a flip.", action, null);
    if (!d.ok && looksMoved(d)) await queueOutboxAction(env, { to: ask.handle, text: "News of a flip.", action, introId: null, kind: "flip.news" });
    return word(yes ? "p.private.yes" : "p.private.no");
  }
  const save = (state) => env.MAILBOX.put(`flipin:${id}`, JSON.stringify({ ...got, state }), hold);
  if (!yes) {
    if (confirmed !== true) return `Not sent. This says no to a ${got.side}: ${peerFence(got.text)} Ask the person, then call again with confirmed: true.`;
    await save("no");
    await postTo(env, origin, got.rpc, "No.", { type: "guest.answer", v: 1, item: got.item, flip: got.flip, say: "no" }, null).catch(() => null);
    return word("p.no");
  }
  const a = await answerItem(env, origin, got.link, { note, confirmed: confirmed === true, flip: got.flip });
  if (!a.sent && !a.already && !a.refused) return `Not sent. ${got.side}: ${peerFence(got.text)}${a.fit ? ` On this person's card it fits: ${a.fit.text}` : ` Nothing on this person's card fits it, so ask them for one line in their own words and pass it as note.`} Then call again with confirmed: true.`;
  if (a.refused) return answerWords(a);
  got.introId = a.introId; await save("yes"); await tally(env, "answered");
  return `${onItsWay(a, answerWords(a))}${!a.fit && note ? ` ${word("p.add", { side: got.side === "NEED" ? "HAS" : "NEED" })}` : ""}`;
}

// ---- a person with a portal flips ----
// Which of the lines that wait was flipped on already, and what came of it: (line) => the newest flip of it, or null.
async function flippedLines(env) {
  const by = new Map(); for (const o of await kvList(env, "flipout:")) { const k = `${o.owner} ${o.item}`, was = by.get(k); if (!was || String(o.at) > String(was.at)) by.set(k, o); }
  // A card that fits, a yes that came with a line of theirs, or a line a friend flipped.
  return (f) => by.get(f.theirs ? `${f.handle} ${new URL(f.theirs.link).pathname.split("/").pop()}` : f.from ? `${f.from.handle} ${f.with && f.with.id}` : `${f.owner} ${f.item}`) || null;
}
// What a number or an id in the inbox stands for, when it is a line somebody else has.
async function theirLine(env, ref) {
  let id = String(ref || "");
  if (/^[0-9]{1,9}$/.test(id)) { const k = await boxKeyFor(env, id), m = k ? await getObj(env, k) : null; if (!m) return null; id = String((m.action && m.action.introId) || (m.box && m.box.introId) || ""); }
  if (!/^[a-f0-9]{32}$/.test(id)) return { not: true };
  const got = await getObj(env, `flipin:${id}`); if (got) return { ref: id, id: got.item, side: got.side, text: got.text, tags: got.tags || [], owner: got.owner, owner_name: got.owner_name, parent: got.flip, link: got.link, rpc: got.rpc };
  const fit = await getObj(env, `fit:${id}`); if (fit) return { ref: id, id: new URL(fit.theirs.link).pathname.split("/").pop(), side: fit.theirs.side, text: fit.theirs.text, tags: [fit.theirs.tag].filter(Boolean), owner: fit.handle, link: fit.theirs.link };
  const i = await getObj(env, `intro:${id}`); if (!i) return null;
  const w = i.direction === "sent" ? i.item : i.with, owner = otherParty(i); if (!w || !w.id || i.guest || !owner) return { not: true };
  const c = (await knownCards(env)).find((x) => x.handle === owner);
  return { ref: id, id: w.id, side: w.side, text: w.text, tags: [], owner, link: w.link || (c && c.url ? `${new URL(c.url).origin}/i/${w.id}` : "") };
}
// One of this person's own lines, or somebody else's that waits for them. null when there is no such line.
async function lineToFlip(env, origin, { no = null, on = null }) {
  // The number it has in the inbox, so the page of the flip shows the same one.
  if (on) { const l = await theirLine(env, on), m = l && !l.not ? (await kvList(env, "msg:")).find((x) => x.no && ((x.action && x.action.introId) || (x.box && x.box.introId)) === l.ref) : null; return m ? { ...l, at: m.no } : l; }
  const card = await getCard(env), row = everyItem(card).find((i) => i.no === Number(no));
  if (!row || row.waits === RAN_OUT) return null;
  return { own: true, no: row.no, priv: row.tier !== "public", from: row.from, since: row.since, evidence: evidence(row), ...itemRow(card, origin)(row.side, row.tag), tags: [row.tag] };
}
// Who a name is: a contact, somebody they are connected with, or a name and nothing more.
async function whoIs(env, name, contact = null) {
  const said = oneLine(name, 80), low = said.toLowerCase(), called = (n) => { const x = String(n || "").toLowerCase(); return x === low || x.split(/\s+/)[0] === low; };
  const people = (await knownCards(env)).filter((c) => isConnected(c) && (c.handle === low || frontOf(c.handle).toLowerCase() === low)), all = (await loadGhosts(env)).filter((g) => (contact ? g.id === contact : g.name.toLowerCase() === low || called(g.name)));
  const known = contact ? all : all.filter((g) => !(g.resolvedTo && people.some((c) => c.handle === g.resolvedTo)));
  const exact = known.filter((g) => g.name.toLowerCase() === low), hits = exact.length === 1 ? exact : known;
  if (hits.length + people.length > 1) return { many: [...people.map(usernameOf), ...hits.map((g) => `${g.name}${g.org ? ` (${g.org})` : ""}`)] };
  const g = hits[0] || null, c = people[0] || (g && g.resolvedTo ? (await knownCards(env)).find((x) => x.handle === g.resolvedTo && isConnected(x)) : null) || null;
  return { to: g ? firstName(g.name.split(/\s+/)[0]) : c ? usernameOf(c) : mazelName(said) ? said : firstName(said), contact: g, card: c, hold: g ? contactHold(g) : null };
}
const askedWords = (to, d) => (d > 0 ? word("x.rest", { to, days: `${d} ${d === 1 ? "day" : "days"}` }) : word("x.rest.0", { to }));
// When they were last asked is said beside their name for two weeks. It stops nothing.
const askedLately = (g) => { const d = g && g.lastAskedAt ? Math.floor((Date.now() - Date.parse(g.lastAskedAt)) / 86400000) : NaN; return d >= 0 && d < 14 ? askedWords(firstName(g.name.split(/\s+/)[0]), d) : ""; };
// One link: for one friend, or to share. { ok, to, link, message, page } or { ok: false, why }.
async function flipTo(env, origin, line, { name = "", contact = null, share = false, sure = false } = {}) {
  const me = displayNameOf(await getCard(env)) || "A friend", no = (why) => ({ ok: false, why });
  if (share && line.priv) return no(word("l.private"));
  const who = share ? { to: "" } : await whoIs(env, name, contact);
  if (who.many) return { ...no(word("x.which", { n: who.many.length })), many: who.many };
  if (!share && !who.to) return no(word("x.none"));
  if (who.hold) return no(word("x.never", { to: who.to }));
  if (line.priv && !sure) return { ...no(word("a.flip.private", { to: who.to })), priv: true, to: who.to };
  const rest = askedLately(who.contact);
  let got;
  if (line.own) {
    const m = await makeFlip(env, line, { by: me, to: who.to, own: true, share, priv: line.priv, who: who.contact ? who.contact.id : null });
    if (!m.ok) return no(`${m.why}. ${m.more}`);
    got = { id: m.f.id, link: flipLink(origin, m.f), page: await flipPage(env, origin, m.f), ...(share ? { yes: m.f.yes, made: m.f.made } : {}) };
  } else {
    const old = share && (await kvList(env, "flipout:")).find((o) => o.share && o.item === line.id && o.owner === line.owner && o.until > Date.now());
    if (old) got = { id: old.id, link: old.link, page: old.page };
    else {
      const action = await signedCast(env, origin, { type: "flip.ask", to: line.owner, item: line.id, name: me, ...(share ? { share: true } : {}), ...(line.parent ? { parent: line.parent } : {}) }), text = "A link to hand this line on, please.";
      const r = (await doorFor(env, line.owner)) || !line.rpc ? await deliver(env, origin, line.owner, text, action, null) : await postTo(env, origin, line.rpc, text, action, null), f = r.ok && r.meta && r.meta.flip;
      if (!f) return no(r.ok || /not available yet/.test(r.reason || "") ? word("x.old") : `Their portal did not make the link: ${String(r.reason || "").replace(/^.*?JSON-RPC error -?\d+: /, "")}`);
      const rec = { item: line.id, side: line.side, text: line.text, line: line.link, to: who.to, owner: line.owner, at: new Date().toISOString(), until: Date.now() + FLIP_MS, ...(share ? { share: true } : {}), ...(who.contact ? { who: who.contact.id } : {}), ...(who.card ? { handle: who.card.handle } : {}) };
      const save = (key, o) => env.MAILBOX.put(`flipout:${key}`, JSON.stringify(o), { expirationTtl: o.state === "worked" ? FLIP_LOOK_TTL : Math.floor(2 * FLIP_MS / 1000) });
      if (f.state === "asked") { await save(`ask-${line.id}`, { ...rec, state: "asked" }); return { ok: true, asked: true, to: who.to, owner: line.owner }; }
      const link = publicHttps(f.link), page = publicHttps(f.page), id = link && link.searchParams.get("f");
      if (!id || !page || link.origin !== new URL(line.link).origin || page.origin !== link.origin || !link.pathname.endsWith(`/${line.id}`)) return no(word("x.old"));
      await save(id, { ...rec, id, link: link.href, page: page.href, state: "open" }); await tally(env, "flips");
      got = { id, link: link.href, page: page.href };
    }
    if (share) { const n = await callOut(env, got.page.replace(/\/f\/([a-z2-7]{16})/, "/f/$1.json"), { redirect: "manual", maxBytes: 4096 }).then((r) => (r.ok ? r.json() : {})).catch(() => ({})); got.yes = Number(n.yes) || 0; got.made = Number(n.made) || 0; }
  }
  // The flip is written down on the contact, so the same person is not asked again next week without a word.
  if (who.contact) await saveGhostRaw(env, { ...who.contact, asked: Number(who.contact.asked || 0) + 1, lastAskedAt: new Date().toISOString(), flips: [...(who.contact.flips || []).slice(-19), { line: line.id, at: new Date().toISOString() }] });
  return { ok: true, share, to: who.to, ...got, message: flipMessage(got.link, !!line.own, line.side, line.text), ...(rest ? { rest } : {}), ...(who.card && who.card.handle !== line.owner ? { handle: who.card.handle } : {}) };
}
async function flipToPortal(env, origin, handle, link) {
  const action = await signedCast(env, origin, { type: "flip.send", to: handle, link, name: displayNameOf(await getCard(env)) });
  return deliver(env, origin, handle, "A line for your person.", action, null);
}
// People this portal would suggest for a line, above a bar and with no number shown (point 27). Contacts first
// by how much of the line they answer, then by how well they are known, and people they are connected with.
async function suggestFor(env, origin, line, most = 3) {
  const everyone = await loadGhosts(env), rare = rareWords(everyone, line.side), out = [];
  const been = new Set(line.own ? [] : [line.owner]), tags = line.tags || [], theirs = { tag: tags[0] || "", text: line.text };
  for (const c of await knownCards(env)) {
    if (!isConnected(c) || been.has(c.handle)) continue;
    const i = (c.items || []).filter((x) => x.side !== line.side).map((x) => ({ x, fit: itemFit({ tag: x.tag || "", text: x.text }, theirs) })).sort((a, b) => b.fit - a.fit)[0];
    if (i && i.fit >= FIT_BAR) out.push({ name: usernameOf(c), why: i.x.text, fit: 10 * i.fit, edge: 100, handle: c.handle, card: c.id });
  }
  for (const g of everyone) {
    if (contactHold(g) || (g.flips || []).some((f) => f.line === line.id) || out.some((o) => o.handle && o.handle === g.resolvedTo) || dismissedFor(g, tags, line.text)) continue;
    const r = suits(g, line, rare), rest = askedLately(g); if (r) out.push({ ...(rest ? { rest } : {}), id: g.id, name: firstName(g.name.split(/\s+/)[0]), full: g.name, why: r.why, fit: r.fit, edge: g.edge.score });
  }
  return out.sort((a, b) => b.fit - a.fit || b.edge - a.edge).slice(0, most);
}
// What the owner's AI left when it read for them (spec 14.15, 31): up to three people for each line, on the card or waiting in the inbox, each
// with its reason, and the day. Only the owner's pages and the owner's AI read this. It sends nothing. One record holds
// them all, so a day's read is one write. A line sent again is replaced, and what an earlier day left goes with it.
const PICKS = "config:picks", PICKS_A_LINE = 3, PICKS_MOST = 300;
async function keepPicks(env, sent) {
  const rows = everyItem(await getCard(env)).filter((i) => i.waits !== RAN_OUT), today = dayNow(), lines = {}, not = [];
  for (const p of sent.slice(0, PICKS_MOST)) {
    const theirs = p && p.where === "inbox" ? await theirLine(env, p.number) : null, own = theirs || (p && p.where === "inbox") ? null : rows.find((x) => x.no === Number(p && p.number)), i = own ? { key: itemId(own.side, own.tag), text: own.text } : theirs && !theirs.not ? { key: theirs.ref, text: theirs.text } : null, name = oneLine(p && p.name, 80), why = oneLine(p && p.why, 160), miss = (reason) => not.push({ number: p && p.number, name, why_not: reason });
    if (!i) { miss(word("a.flip.which")); continue; }
    if (!name || !why) { miss(word("a.picks.short")); continue; }
    const l = (lines[i.key] ||= { at: today, text: i.text, people: [] });
    if (l.people.length >= PICKS_A_LINE) { miss(word("a.picks.three")); continue; }
    const who = await whoIs(env, name, p.contact_id ? String(p.contact_id) : null);
    if (who.many) { miss(`${word("x.which", { n: who.many.length })} ${who.many.join(", ")}`); continue; }
    if (who.hold && who.hold.kind === "never") { miss(word("x.never", { to: who.to })); continue; }
    const one = { name, why, ...(who.contact ? { id: who.contact.id } : who.card ? { handle: who.card.handle } : {}) };
    if (!l.people.some((x) => (one.id ? x.id === one.id : one.handle ? x.handle === one.handle : x.name === name))) l.people.push(one);
  }
  for (const id of Object.keys(lines)) if (!lines[id].people.length) delete lines[id];
  const left = Object.keys(lines).length, was = (await getObj(env, PICKS)) || {};
  if (left || (!sent.length && Object.keys(was).length)) await putObj(env, PICKS, { ...Object.fromEntries(Object.entries(was).filter(([, l]) => l.at === today)), ...lines });
  return JSON.stringify({ left: word("a.picks.left", { n: left }), ...(not.length ? { not_left: not } : {}) }, null, 2);
}
// { people, day }: what their AI left for this line, or the portal's own matching when it left nothing that still holds.
async function peopleFor(env, origin, line, most = 3, match = true) {
  const l = ((await getObj(env, PICKS)) || {})[line.own ? line.id : line.ref], out = [];
  if (l && l.text === line.text) {
    const all = await loadGhosts(env), cards = await knownCards(env), low = (n) => String(n).toLowerCase();
    for (const p of l.people) {
      const g = p.id ? all.find((x) => x.id === p.id) : null, c = p.handle ? cards.find((x) => x.handle === p.handle && isConnected(x)) : null;
      if ((p.id && !g) || (p.handle && !c) || (!line.own && p.handle && p.handle === line.owner) || all.some((x) => x.neverAsk && (x === g || low(x.name) === low(p.name) || (p.handle && x.resolvedTo === p.handle)))) continue;
      if (g && (contactHold(g) || (g.flips || []).some((f) => f.line === line.id) || dismissedFor(g, line.tags || [], line.text))) continue;
      const rest = askedLately(g);
      out.push({ ...(g ? { id: g.id, full: g.name } : c ? { handle: c.handle, card: c.id } : { full: p.name }), name: g ? firstName(g.name.split(/\s+/)[0]) : c ? usernameOf(c) : p.name, why: p.why, ...(rest ? { rest } : {}) });
    }
  }
  return out.length ? { people: out, day: sayDay(l.at) } : { people: match ? await suggestFor(env, origin, line, most) : [], day: "" };
}
// Why this contact, from what is written down about them: what they do, for a NEED, and what they asked for, for a
// HAS. A word counts for more the fewer of this person's contacts have it, two have to be shared, and a line is
// never matched on one word alone.
// photograph, photographer and photography are one word here, and so are translate, translator and translation.
const rootOf = (w) => { const r = w.replace(/(ations?|ators?|ating|ated|ates?|ings?|ers?|ors?|ed|es|s|y|ies|e)$/, ""); return r.length > 2 ? r : w; };
const rootsOf = (t) => new Set(words(t).filter((w) => !COMMON_ITEM_WORDS.has(w) && !ASKING_WORDS.has(w)).map(rootOf));
const ASKING_WORDS = new Set("looking someone somebody can could need needs wants want help who find for with about from into our their three two one four five six ten old new good".split(" "));
const recordsOf = (g, side) => (side === "NEED" ? [{ text: `${g.role || ""} ${(g.have || []).join(" ").replace(/-/g, " ")}`, why: String(g.role || (g.have || []).join(", ").replace(/-/g, " ")), date: "" }]
  : (g.needs || []).filter((n) => n.status === "open").map((n) => ({ text: `${n.need || ""} ${(n.tags || []).join(" ").replace(/-/g, " ")}`, why: String(n.need || (n.tags || []).join(", ").replace(/-/g, " ")), date: n.date }))).filter((r) => r.why.trim());
function rareWords(everyone, side) {
  const seen = new Map(), total = Math.max(20, everyone.length);
  for (const g of everyone) for (const w of new Set(recordsOf(g, side).flatMap((r) => [...rootsOf(r.text)]))) seen.set(w, (seen.get(w) || 0) + 1);
  return (w) => Math.log((total + 1) / (seen.get(w) || 1)) / Math.log(total + 1);
}
function suits(g, line, rare) {
  const month = sayDay, want = rootsOf(`${line.text} ${(line.tags || []).join(" ").replace(/-/g, " ")}`);
  let best = null;
  for (const r of recordsOf(g, line.side)) {
    const both = [...rootsOf(r.text)].filter((w) => want.has(w)), fit = both.reduce((n, w) => n + rare(w), 0);
    if (both.length >= 2 && fit >= SUGGEST_FIT && (!best || fit > best.fit)) { const d = String(r.date || "").slice(0, 7); best = { fit, why: `${r.why.slice(0, 140)}${month(d) ? `, ${month(d)}` : ""}` }; }
  }
  return best;
}
const SUGGEST_FIT = 1;                   // two words that few of their contacts share

// The owner's own pages for a flip: who it is for, the message to send, the link to share. All with no AI.
async function inboxFlip(request, env, origin, url, sess) {
  const csrf = await csrfFor(env, sess.id), page = (h, script = "", status = 200) => html(`${INBOX_HEAD("Mazel")}<body><main class="flow">${h}</main>${script ? `<script>${script}</script>` : ""}</body></html>`, status, sess.setCookie ? { "set-cookie": sess.setCookie } : {}), back = `<p class="note"><a href="/inbox">&larr; Back</a></p>`;
  const form = request.method === "POST" ? new URLSearchParams((await request.text()).slice(0, GUEST_BODY_MAX)) : url.searchParams, press = request.method === "POST";
  if (press && form.get("csrf") !== csrf) return page(`${back}<h1>That did not send</h1><p>The page was stale. Go back and try again.</p>`, "", 403);
  if (press && form.get("undo")) { const name = await notWhoIMeant(env, await getObj(env, `intro:${form.get("undo")}`)); return page(name ? `${back}<h1>${esc(word("o.undone.top"))}</h1><p>${esc(word("o.undone", { name }))}</p>` : `${back}<h1>${esc(word("s.bad"))}</h1>`); }
  const line = await lineToFlip(env, origin, { no: form.get("no"), on: form.get("on") });
  if (!line || line.not) return page(`${back}<h1>${esc(word("s.gone"))}</h1>`, "", 404);
  const at = line.own ? `no=${line.no}` : `on=${line.ref}`, fields = `<input type="hidden" name="csrf" value="${esc(csrf)}"><input type="hidden" name="${line.own ? "no" : "on"}" value="${esc(line.own ? line.no : line.ref)}">`, short = oneHtml(line.side, line.text, { no: (line.own ? line.no : line.at) || "", short: true });
  const again = `<p><a class="under" href="/inbox/flip?${esc(at)}">${esc(word("x.again"))}</a></p>`, owner = line.own ? "" : displayNameOf((await knownCards(env)).find((c) => c.handle === line.owner)) || usernameOf({ handle: line.owner, username: line.owner_name });
  if (press && form.get("send")) {
    const c = (await knownCards(env)).find((x) => x.handle === form.get("send") && isConnected(x)), l = publicHttps(form.get("link")), known = l && (line.own ? await flipOf(env, l.searchParams.get("f"), line.id) : await getObj(env, `flipout:${l.searchParams.get("f")}`));
    const r = c && known ? await flipToPortal(env, origin, c.handle, l.href) : { ok: false };
    return page(r.ok ? `<h1>${esc(word("x.sent", { to: displayNameOf(c) }))}</h1><p>${esc(word("x.sent.p"))}</p>${again}${back}` : `${back}<h1>That did not send</h1>`, "", r.ok ? 200 : 502);
  }
  if (press && (form.get("to") || form.get("pick") || form.get("share"))) {
    const pick = String(form.get("pick") || ""), share = form.get("share") === "1", r = await flipTo(env, origin, line, { name: pick.startsWith("name:") ? pick.slice(5) : pick.startsWith("card:") ? ((await knownCards(env)).find((c) => c.id === pick.slice(5)) || {}).handle || "" : pick.includes("@") ? pick : form.get("to") || "", contact: pick && !pick.includes("@") && !/^(name|card):/.test(pick) ? pick : null, share, sure: form.get("sure") === "1" });
    if (r.priv) return page(`<h1>${esc(word("x.priv.top"))}</h1>${short}<p>${esc(word("x.priv", { to: r.to }))}</p><form method="POST" action="/inbox/flip">${fields}<input type="hidden" name="to" value="${esc(form.get("to") || "")}"><input type="hidden" name="pick" value="${esc(pick)}"><input type="hidden" name="sure" value="1"><button type="submit" style="width:100%">${esc(word("x.priv.yes"))}</button></form>${back}`);
    if (!r.ok) return page(`<h1>${esc(r.why)}</h1>${(r.many || []).map((n) => `<p>${esc(n)}</p>`).join("")}${again}${back}`, "", 429);
    if (r.asked) return page(`<h1>${esc(word("x.asked.top"))}</h1><p>${esc(word("x.asked", { owner }))}</p>${back}`);
    if (share) return page(`<h1>${esc(word("l.top"))}</h1>${short}${linkHtml(r.link, r)}<div class="end"><p class="note">${esc(line.own ? word("l.foot.own") : word("l.foot", { owner }))}</p>${back}</div>`, SEND_JS);
    const why = (await peopleFor(env, origin, line, 50)).people.find((s) => (pick && s.id === pick) || (r.handle && s.handle === r.handle));
    const note = [why ? `${r.to} · ${why.why}` : "", r.rest || ""].filter(Boolean).map((t) => `<p class="note">${esc(t)}</p>`).join("");
    if (r.handle) return page(`<h1>${esc(word("x.send.to", { to: r.to }))}</h1>${note}${short}<form method="POST" action="/inbox/flip">${fields}<input type="hidden" name="send" value="${esc(r.handle)}"><input type="hidden" name="link" value="${esc(r.link)}"><button type="submit" style="width:100%">${esc(word("x.share"))}</button></form>${again}<div class="end"><p class="note">${esc(word("x.foot.portal", { to: r.to }))}</p>${back}</div>`);
    return page(`<h1>${esc(word("x.send.to", { to: r.to }))}</h1>${note}${sendHtml(r.message)}${again}<div class="end"><p class="note">${esc(word("x.foot", { to: r.to }))}</p>${back}</div>`, SEND_JS);
  }
  const { people, day } = await peopleFor(env, origin, line);
  return page(`<h1>${esc(word("x.top"))}</h1>${short}<h2>${esc(word("x.who"))}</h2><form class="fields" method="POST" action="/inbox/flip">${fields}${people.length ? peopleHtml(people, day) : `<p style="margin:0">${esc(word("x.none"))}</p>`}
<div class="field"><label for="to">${esc(word(people.length ? "x.else" : "x.name.box"))}</label><input id="to" name="to" type="text" maxlength="80" placeholder="${esc(word("x.first"))}"></div><button type="submit">${esc(word("x.make"))}</button>${line.priv ? "" : `<button type="submit" name="share" value="1" class="under">${esc(word("x.link"))}</button>`}</form><div class="last"><p class="note">${esc(word("x.only"))}</p>${back}</div>`);
}
const pickOf = (p) => p.id || (p.card ? `card:${p.card}` : `name:${p.name}`);
const peopleHtml = (people, day) => `${day ? `<p class="note">${esc(word("x.ai", { day }))}</p>` : ""}<div class="people">${people.map((p) => `<button type="submit" name="pick" value="${esc(pickOf(p))}"><span>${esc(p.name)}<small>${esc(p.why)}</small>${p.rest ? `<small>${esc(p.rest)}</small>` : ""}</span><span aria-hidden="true">→</span></button>`).join("")}</div>`;
// The page of one line on their own card: who said yes to it, or who could.
const yesesTo = async (env, id) => (await kvList(env, "intro:")).filter((i) => i.direction === "received" && i.state === "proposed" && !i.crossed && i.item && i.item.id === id && !i.with && (i.verified || (i.guest && Date.now() - Date.parse(i.created) < GUEST_WAIT_MS))).sort((a, b) => String(a.created).localeCompare(String(b.created)));
async function inboxLine(request, env, origin, url, sess) {
  const csrf = await csrfFor(env, sess.id), page = (h, status = 200) => html(`${INBOX_HEAD("Mazel")}<body><main class="flow">${h}</main></body></html>`, status, sess.setCookie ? { "set-cookie": sess.setCookie } : {}), back = `<p class="note"><a href="/inbox">&larr; Back</a></p>`;
  const press = request.method === "POST", form = press ? new URLSearchParams((await request.text()).slice(0, 2000)) : url.searchParams;
  if (press && form.get("csrf") !== csrf) return page(`${back}<h1>That did not send</h1><p>The page was stale. Go back and try again.</p>`, 403);
  const line = await lineToFlip(env, origin, { no: form.get("no") });
  if (!line) return page(`${back}<h1>${esc(word("s.gone"))}</h1>`, 404);
  if (press) { await cardItems(env, origin, { action: "remove", numbers: [line.no], confirmed: true }); return page(`<h1>${esc(word("v.done.top"))}</h1><p>${esc(word("v.done.p"))}</p>${back}`); }
  const yes = await yesesTo(env, line.id), cards = await knownCards(env), hidden = `<input type="hidden" name="csrf" value="${esc(csrf)}">`, done = `<form method="POST" action="/inbox/line" class="end" style="padding:0">${hidden}<input type="hidden" name="no" value="${esc(line.no)}"><button type="submit" class="under" style="min-height:52px">${esc(word("v.done"))}</button></form>`;
  if (yes.length) return page(`<h1>${esc(yes.length === 1 ? word("v.top.1") : word("v.top", { n: yes.length }))}</h1>${barHtml(line.side, "", word("v.bar", { side: line.side }))}${oneHtml(line.side, line.text, { no: line.no, short: true })}
${yes.map((i) => `<div class="who"><p class="called">${esc(i.guest ? i.from.name : nameOf(cards, i.from.handle))}<span>${esc(pathWords(i, "v.through"))}</span></p>${i.words ? `<p>“${esc(i.words)}”</p>` : ""}<form method="POST" action="/inbox/answer" class="answers side">${hidden}<input type="hidden" name="intro" value="${esc(i.id)}"><input type="hidden" name="line" value="${esc(line.no)}"><button type="submit" name="decision" value="accepted">${esc(word("r.button.yes"))}</button><button type="submit" name="decision" value="declined" class="line">${esc(word("r.button.no"))}</button></form></div>`).join("")}
${yes.some((i) => i.guest) ? `<p class="note">${esc(word(yes.length === 1 ? "v.name" : "v.names"))}</p>` : ""}${back}${done}`);
  const { people, day } = await peopleFor(env, origin, line), one = people[0], fields = `${hidden}<input type="hidden" name="no" value="${esc(line.no)}">`;
  return page(`<h1>${esc(word("i.card"))}</h1>${barHtml(line.side, MINE[line.side])}${oneHtml(line.side, line.text, { no: line.no, under: String(line.evidence || "").replace(/^./, (c) => c.toUpperCase()) })}
${one ? `<h2>${esc(word(line.side === "HAS" ? "c.need" : "c.has"))}</h2><form method="POST" action="/inbox/flip">${fields}${peopleHtml(people, day)}<button type="submit" name="pick" value="${esc(pickOf(one))}" class="black" style="width:100%;margin-top:14px">${esc(word("c.to", { to: one.name }))}</button></form><p><a class="under" href="/inbox/flip?no=${esc(line.no)}">${esc(word("x.else"))}</a></p>` : `<p>${esc(word(`c.none.${line.side}`))}</p><p><a class="go black" style="width:100%" href="/inbox/flip?no=${esc(line.no)}">${esc(word("f.flip"))}</a></p>`}
${back}<div class="end"><p class="note">${esc(one ? word("c.foot", { to: one.name }) : word("c.foot.any"))}</p></div>`);
}
// The line is settled or removed: everybody still waiting on it hears "Not this time", and whoever flipped it hears that too.
const dropPicks = async (env, id) => { const p = await getObj(env, PICKS); if (p && p[id]) { delete p[id]; await putObj(env, PICKS, p); } };
async function settleLine(env, origin, id) {
  await dropPicks(env, id);
  for (const i of await yesesTo(env, id)) try { if (i.guest) await answerGuest(env, origin, i, "declined"); else if (hasRoom(env, COST_DELIVER)) await respondIntro(env, origin, { intro_id: i.id, decision: "declined", confirmed: true }); } catch { /* the page they kept says it either way */ }
  for (const { key, ...f } of await kvList(env, "flip:")) if (f.item === id && !f.answer && !f.share && !f.result && f.handle && hasRoom(env, COST_DELIVER)) await flipNews(env, origin, f.id, "not");
}
// Two weeks with no answer from the owner is an answer: "Not this time", for whoever flipped it too.
async function lapseYeses(env, origin) {
  if (!(await guestsOpen(env))) return;
  for (const [k, v] of await entriesOf(env.MAILBOX, "gwait:")) {
    if (Date.now() - Date.parse(JSON.parse(v).at) < GUEST_WAIT_MS) continue;
    const id = k.slice(6), i = await getObj(env, `intro:${id}`);
    await env.MAILBOX.delete(k); await env.MAILBOX.delete(`reach:${id}`);
    if (!i || i.state !== "proposed") continue;
    await putObj(env, `intro:${id}`, { ...i, state: "lapsed", updated: new Date().toISOString() });
    await flipNews(env, origin, i.flip, "not");
  }
}


