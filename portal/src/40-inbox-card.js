// The person's own card in the inbox: add a line, change one or remove one, with no AI in the room.
// What they write here is their own word of today. It goes through the same guard as every line, and through no other.
const cardTools = (i) => `<p class="acts"><a class="plain" href="/inbox/card?no=${esc(i.no)}">${esc(word("mine.change"))}</a><a class="plain rm" href="/inbox/card?remove=${esc(i.no)}">${esc(word("mine.remove"))}</a></p>`;
const addWord = (side) => word(side === "HAS" ? "mine.add.HAS" : "mine.add.NEED");
const cardAdd = (side) => `<p><a class="go line" href="/inbox/card?side=${side}">${esc(addWord(side))}</a></p>`;
async function inboxCard(request, env, origin, url, sess) {
  const press = request.method === "POST", form = press ? new URLSearchParams((await request.text()).slice(0, 8000)) : url.searchParams, csrf = await csrfFor(env, sess.id), w = (k, v) => esc(word(k, v));
  const page = (h, status = 200) => html(`${INBOX_HEAD("Mazel")}<main class="flow"><p class="note"><a href="/inbox">&larr; Back</a></p>${h}</main>`, status, sess.setCookie ? { "set-cookie": sess.setCookie } : {});
  if (press && form.get("csrf") !== csrf) return page(`<h1>That did not send</h1><p>The page was stale. Go back and try again.</p>`, 403);
  const card = await getCard(env), all = everyItem(card), hidden = (o) => Object.entries({ csrf, ...o }).map(([k, v]) => `<input type="hidden" name="${esc(k)}" value="${esc(v)}">`).join("");
  const at = (n) => (/^[0-9]{1,6}$/.test(String(n || "")) ? all.find((i) => i.no === Number(n)) : null), gone = () => page(`<h1>${w("mine.not")}</h1><p>${w("mine.not.p")}</p>`, 404);
  if (form.has("remove")) {
    const i = at(form.get("remove")); if (!i) return gone();
    if (!press) return page(`<h1>${w("mine.sure")}</h1>${oneHtml(i.side, i.text, { no: i.no })}<p>${w("mine.sure.p")}</p><form method="POST" action="/inbox/card">${hidden({ remove: i.no })}<button type="submit" class="rm">${w("mine.sure.yes")}</button></form><p><a class="under" href="/inbox">${w("mine.sure.no")}</a></p>`);
    await cardItems(env, origin, { action: "remove", numbers: [i.no], confirmed: true });
    return page(`<h1>${w("mine.gone")}</h1><p>${w("mine.gone.p")}</p>`);
  }
  const was = form.get("no") ? at(form.get("no")) : null; if (form.get("no") && !was) return gone();
  const side = was ? was.side : form.get("side") === "HAS" ? "HAS" : "NEED", which = was ? { no: was.no } : { side };
  const edit = (text, under = "") => page(`<h1>${was ? w("mine.change") : esc(addWord(side))}</h1><form class="fields" method="POST" action="/inbox/card">${hidden(which)}<div class="field"><label for="text">${esc(MINE[side])}</label><textarea id="text" name="text" rows="4" maxlength="${ITEM_TEXT}" required autofocus>${esc(text)}</textarea></div>${under}<button type="submit">${w("mine.save")}</button></form><p><a class="under" href="/inbox">${w("mine.cancel")}</a></p>`);
  // What stands in the box is the sentence as it is kept. What they mean by a saying is shown beside it elsewhere.
  if (!press) return edit(was ? itemText(card, was.tag) : "");
  const text = String(form.get("text") || "").replace(/\s+/g, " ").trim(); if (!text) return edit("");
  // Whose a name is, as they said it on the page before.
  const said = form.get("name") && ["own", "word", "person"].includes(form.get("whose")) ? { [String(form.get("name")).replace(/\s+/g, " ").trim().slice(0, 80)]: form.get("whose") } : {}, before = (() => { try { const o = JSON.parse(form.get("names") || "{}"); return o && typeof o === "object" && !Array.isArray(o) ? o : {}; } catch { return {}; } })(), names = { ...before, ...said };
  const knows = await guardKnows(env, names); knows.sayings = sayingsKnown(await sayingsBook(env));
  const plan = planCard(card, { items: [{ side, text, from: "said", seen: dayNow(), asked: text, ...(was ? { no: was.no } : {}) }] }, knows, [], true);
  if (plan.wrong.length || !plan.changed.length) {
    const why = String((plan.wrong[0] || {}).why || "").replace(/^text:\s*/, ""), g = guardText(text, knows), name = g.unknown[0], detail = /@|\d{4}/.test(name || "");
    const pick = name ? `<p class="acts">${(detail ? [["own", "mine.whose.mine"], ["person", "mine.whose.else"]] : [["own", "mine.whose.own"], ["word", "mine.whose.word"], ["person", "mine.whose.person"]]).map(([k, say]) => `<button class="plain" type="submit" name="whose" value="${k}">${w(say)}</button>`).join("")}</p>` : "";
    return page(`<h1>${was ? w("mine.change") : esc(addWord(side))}</h1><p style="font-weight:700">${w("mine.left", { why: name ? `It has "${name}" in it. ${detail ? "Whose" : "What"} is ${name}?` : why.split(/(?<=\.)\s/)[0] })}</p>${pick ? `<form method="POST" action="/inbox/card">${hidden({ ...which, text, name, names: JSON.stringify(names) })}${pick}</form>` : ""}
<form class="fields" method="POST" action="/inbox/card">${hidden({ ...which, names: JSON.stringify(names) })}<div class="field"><label for="text">${esc(MINE[side])}</label><textarea id="text" name="text" rows="4" maxlength="${ITEM_TEXT}" required>${esc(text)}</textarea></div><button type="submit">${w("mine.save")}</button></form><p><a class="under" href="/inbox">${w("mine.cancel")}</a></p>`);
  }
  const c = plan.changed[0]; await keepNames(env, knows);
  // Written back by their own hand, a line they once removed is no longer one that must stay away.
  const off = (await getObj(env, "config:card-off")) || [], left = off.filter((t) => !(t.side === side && t.text.toLowerCase() === itemText(plan.card, c.tag).toLowerCase())); if (left.length !== off.length) await keep(env, "config:card-off", left);
  await saveCard(env, plan.card, origin);
  if (was && c.how === "written") await wordsChanged(env, itemId(side, c.tag), shownText(plan.card, c.tag));
  const now = everyItem(await getCard(env)).find((i) => i.side === side && i.tag === c.tag);
  const named = guardText(text, knows).out;
  return page(`<h1>${now && now.tier === "private" ? w("mine.saved.hid") : w("mine.saved")}</h1>${now ? oneHtml(side, now.text, { no: now.no }) : ""}${named.length ? `<p>${w("mine.someone", { names: joinWords(named.map((n) => `"${n}"`)), was: named.length > 1 ? "were" : "was" })}</p>` : ""}`);
}
// A yes was given to the words that stood there. When the words change it does not count for the new ones: it is set
// aside, and the agents match the two lines again, so the other person is asked again about what it says now. Somebody
// whose own card has no line that fits can not be asked by an agent. Their yes stays, with the words they said it to.
async function wordsChanged(env, id, text) {
  const people = await knownCards(env);
  for (const { key, ...i } of await kvList(env, "intro:")) {
    if (i.direction !== "received" || i.state !== "proposed" || !i.item || i.item.id !== id || !i.with || i.item.text === text) continue;
    await putObj(env, key, { ...i, state: "lapsed", reworded: true, updated: new Date().toISOString() });
    const who = people.find((c) => c.handle === (i.from || {}).handle); if (!who) continue;
    const pair = await fitId(env, i.item.link, `${new URL(who.url).origin}/i/${i.with.id}`);
    for (const k of [`fit:${pair}`, `fitsent:${pair}`]) await env.MAILBOX.delete(k);
  }
  // A question that waits for this person's own yes quotes the old words. It is found again with the new ones.
  for (const { key, ...f } of await kvList(env, "fit:")) if (f.mine && f.mine.id === id && f.mine.text !== text && ["new", "asked"].includes(f.state)) await env.MAILBOX.delete(key);
}
