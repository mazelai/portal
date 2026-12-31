// The page for a yes from both: the NEED and the HAS that met, and one button to write to the other person.
// Whose line is whose. Theirs is what this portal was sent or holds, never a guess: a line that is not here any more
// leaves the name alone. Two people who only connect have no lines, so there is nothing to put side by side.
async function bothSides(env, intro) {
  if (intro.connect) return null;
  const sent = intro.direction === "sent", one = (side, mine, text) => ({ side, mine, text: String(text || "") });
  if (intro.item) {
    // Somebody answered a line: with a line of their own, in their own words, or with a yes and no more.
    const line = one(intro.item.side, !sent, intro.item.text), other = one(line.side === "NEED" ? "HAS" : "NEED", sent, intro.with ? intro.with.text : intro.words);
    return line.side === "NEED" ? { need: line, has: other } : { need: other, has: line };
  }
  // A NEED somebody sent out, to a person whose HAS fits it.
  const tags = intro.matchedTags || [], fits = (l) => tags.map((t) => l.find((i) => i.side === "HAS" && i.tag === t && i.text)).find(Boolean) || {};
  const card = sent ? (await knownCards(env)).find((c) => c.handle === otherParty(intro)) : null;
  const has = fits(sent ? (card && card.items) || [] : everyItem(await getCard(env)).filter((i) => i.tier !== "private"));
  return { need: one("NEED", sent, intro.needText || (sent ? "" : await needInThread(env, intro.contextId))), has: one("HAS", !sent, has.text) };
}
// A NEED that is shown only after a yes comes as a message, once both have said it.
async function needInThread(env, contextId) {
  if (!/^[a-f0-9]{32}$/.test(String(contextId || ""))) return "";
  for (const m of (await readMessages(env, contextId, { limit: 200 })).messages) for (const p of m.message.parts || []) if (m.dir === "in" && p.data && p.data.need && p.data.need.text) return p.data.need.text;
  return "";
}
// The name on this page is the username, whole and as the person typed it. Somebody with no portal has only the name they gave.
const usernameFor = async (env, handle) => { const h = String(handle || "").toLowerCase(), me = await getCard(env); return h ? usernameOf(h === me.handle ? me : (await knownCards(env)).find((c) => c.handle === h) || { handle }) : word("w.someone"); };
const bothName = async (env, intro) => (intro.guest ? intro.from.name : usernameFor(env, otherParty(intro)));
// The introduction a page's question was about, when both have said yes to it. A yes to a match or to a flip made one under its own id.
async function bothOf(env, ref) {
  if (!/^[a-f0-9]{32}$/.test(String(ref || ""))) return null;
  for (const p of ["intro:", "fit:", "flipin:"]) {
    const r = await getObj(env, p + ref), i = r && (p === "intro:" ? r : r.introId ? await getObj(env, `intro:${r.introId}`) : null);
    if (i && i.state === "connected" && !(i.origin === "tribe")) return i.id;
  }
  return null;
}
const bothAt = (id) => `/inbox/both/${id}`;
const goBoth = (id, sess) => new Response(null, { status: 303, headers: { location: bothAt(id), "cache-control": "no-store", ...(sess.setCookie ? { "set-cookie": sess.setCookie } : {}) } });
// A name is on one line everywhere here, in a size that depends on the screen and never on the name.
const nameHtml = (n) => `<span class="name">${esc(n)}</span>`;
const withNames = (key, names) => Object.entries(names).reduce((h, [k, n], i) => h.replace(`~${i}~`, () => nameHtml(n)), esc(word(key, Object.fromEntries(Object.keys(names).map((k, i) => [k, `~${i}~`])))));
function bothPage(sess, { top, sides, say, go = "", first, words = null }) {
  const half = (s) => `<div class="${s.side === "HAS" ? "has" : "need"}"><h3>${s.side}</h3><p>${nameHtml(s.name)}</p>${s.text ? `<p class="said">${esc(s.text)}</p>` : ""}</div>`;
  return html(`${INBOX_HEAD("Mazel")}<body class="both"><main><div class="top"><p class="spiral" aria-hidden="true">${SPIRAL.trim()}</p><h1>${esc(top)}</h1></div>
${sides ? `<div class="halves${first ? " play" : ""}">${half(sides.need)}${half(sides.has)}<span class="seam" aria-hidden="true"></span></div>` : ""}${words ? `\n<div class="theirs"><p>${nameHtml(words.name)}</p><p>“${esc(words.text)}”</p></div>` : ""}
<p class="say">${say}</p>${go}</main></body></html>`, 200, sess.setCookie ? { "set-cookie": sess.setCookie } : {});
}
async function inboxBothPage(env, sess, id) {
  const flip = await flipLook(env, id); if (flip) return flipLookPage(env, sess, flip);
  const intro = (await bothOf(env, id)) === id ? await getObj(env, `intro:${id}`) : null;
  if (!intro) return goTo("/inbox");
  const name = await bothName(env, intro), sides = await bothSides(env, intro), talk = intro.contextId && (await loadConv(env, intro.contextId)) ? `/inbox/t/${intro.contextId}` : "/inbox";
  // It moves once, the first time it is opened.
  const first = !(await env.MAILBOX.get(`both:${id}`)); if (first) await env.MAILBOX.put(`both:${id}`, new Date().toISOString(), { expirationTtl: 400 * 24 * 3600 });
  const named = (s) => ({ ...s, name: s.mine ? word("both.you") : name });
  return bothPage(sess, { top: word("both.top"), sides: sides && { need: named(sides.need), has: named(sides.has) }, first,
    say: withNames("both.say", { name }), go: `<a class="go" href="${esc(talk)}"><span>${withNames("both.write", { name })}</span></a>` });
}
// Somebody who flipped another person's line to a friend is on bcc: one notice, and a page that opens again from its inbox
// row whenever they want it. The halves hold the two names and nothing else. What the friend wrote with their yes is whole,
// under them. There is no way into the conversation from here, and nothing said in it comes here.
const FLIP_LOOK_TTL = 400 * 24 * 3600;
async function flipLook(env, id) {
  const r = /^[a-z2-7]{16}$/.test(String(id || "")) ? await getObj(env, `flipout:${id}`) : null;
  return r && r.state === "worked" && !r.share ? r : null;
}
async function flipLookPage(env, sess, r) {
  if (!r.looked) await env.MAILBOX.put(`flipout:${r.id}`, JSON.stringify({ ...r, looked: new Date().toISOString() }), { expirationTtl: FLIP_LOOK_TTL });
  const owner = await usernameFor(env, r.owner), name = r.handle ? await usernameFor(env, r.handle) : r.name || r.to, line = { side: r.side, name: owner }, friend = { side: r.side === "NEED" ? "HAS" : "NEED", name };
  return bothPage(sess, { top: word("g.worked"), sides: r.side === "NEED" ? { need: line, has: friend } : { need: friend, has: line }, first: !r.looked, words: r.words ? { name, text: r.words } : null, say: withNames("both.flip", { name, owner }) });
}
