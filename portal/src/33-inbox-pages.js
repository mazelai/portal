// The Mazel inbox in a browser: signing in, its pages, notifications on a phone, and replying by link with no portal.
// ---------------------------------------------------------------------------
// /inbox: the person's conversations on their phone, served by their own portal.
//
// Auth. The inbox token never goes in a URL a browser keeps: inbox_link mints a link that lasts
// an hour and works once; its button sets an HttpOnly, Secure, SameSite=Lax cookie scoped to
// /inbox and redirects, so the address bar ends up holding nothing. A session lasts thirty days,
// gets a new id after seven days of use (the old one dies), and carries a hash of the inbox token,
// so rotating the token ends every session at once. Replies POST with the cookie and a CSRF field
// derived from the session. No external script, style or font: everything is inline.
const INBOX_LINK_MS = 60 * 60 * 1000;
const SESSION_MS = 30 * 24 * 60 * 60 * 1000;
const SESSION_ROTATE_MS = 7 * 24 * 60 * 60 * 1000;
const COOKIE = "mz_inbox";

async function tokenHash(env) {
  // A browser that was signed in before new links could be made stays signed in, for as long as the link is the host's.
  return (await stableId("tok", ((await newLinkOf(env)) || {}).hash || (await hostToken(env)))).slice(0, 24);
}
// An inbox link holds for as long as the private link it was made under, so a new private link ends the ones made before it.
const inboxMac = async (env, id, exp) => linkMac(env, `inbox.${id}.${exp}.${await printNow(env)}`);
async function inboxAddress(env, origin) {
  const id = crypto.randomUUID().replace(/-/g, "");
  const exp = Date.now() + INBOX_LINK_MS;
  await env.MAILBOX.put(`ilink:${id}`, JSON.stringify({ id, exp }), { expirationTtl: 70 * 60 });
  const s = await inboxMac(env, id, exp);
  return `${origin}/inbox/open?k=${id}&e=${exp}&s=${s}`;
}
async function mintInboxLink(env, origin) {
  return `Open this on the phone within an hour and press the button; it works once and then signs that browser in for a month: ${await inboxAddress(env, origin)}\n\nOn an iPhone, add the page to the Home Screen when it asks: that is what lets it ring.`;
}
async function openInboxLink(env, params, use = false) {
  const id = String(params.get("k") || ""), exp = Number(params.get("e") || 0), s = params.get("s") || "";
  if (!/^[a-f0-9]{32}$/.test(id) || !exp || !s) return { ok: false, why: "This link is incomplete. Ask your AI for a fresh one." };
  if (Date.now() > exp) return { ok: false, why: "This link expired after an hour. Ask your AI for a fresh one." };
  if ((await inboxMac(env, id, exp)) !== s) return { ok: false, why: "This link does not work any more. Ask your AI for a fresh one." };
  const raw = await env.MAILBOX.get(`ilink:${id}`);
  if (!raw) return { ok: false, why: "This link was already used. Ask your AI for a fresh one." };
  // Only the button uses it. A chat app that fetches the link to show a preview, or anything else that
  // just reads it, gets the page with the button on it and no session (review 2, piece 6).
  if (use) await env.MAILBOX.delete(`ilink:${id}`);
  return { ok: true };
}
async function newSession(env) {
  const id = crypto.randomUUID().replace(/-/g, "") + crypto.randomUUID().replace(/-/g, "");
  const now = Date.now();
  await env.MAILBOX.put(`session:${id}`, JSON.stringify({ id, tokenHash: await tokenHash(env), created: now, rotated: now }), { expirationTtl: Math.floor(SESSION_MS / 1000) });
  return id;
}
const cookieOf = (request) => ((request.headers.get("cookie") || "").match(new RegExp(`(?:^|;\\s*)${COOKIE}=([a-f0-9]{64})`)) || [])[1] || null;
const setCookie = (id, clear = false) => `${COOKIE}=${clear ? "" : id}; Path=/inbox; HttpOnly; Secure; SameSite=Lax; Max-Age=${clear ? 0 : Math.floor(SESSION_MS / 1000)}`;
// Returns the live session, rotating it when it is a week old; null when there is none.
async function inboxSession(env, request) {
  const id = cookieOf(request);
  if (!id) return null;
  const raw = await env.MAILBOX.get(`session:${id}`);
  if (!raw) return null;
  const sess = JSON.parse(raw);
  if (sess.tokenHash !== (await tokenHash(env))) { await env.MAILBOX.delete(`session:${id}`); return null; }
  if (Date.now() - sess.rotated > SESSION_ROTATE_MS) {
    await env.MAILBOX.delete(`session:${id}`);
    const fresh = await newSession(env);
    return { id: fresh, setCookie: setCookie(fresh) };
  }
  return { id };
}
const csrfFor = (env, id) => linkMac(env, `csrf.${id}`);

// ---- the pages ----
const INBOX_HEAD = (title) => `<!doctype html><html lang="en"><meta charset="utf-8"><title>🌀 ${esc(title)}</title>
<meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover"><meta name="robots" content="noindex">
<link rel="manifest" href="/inbox/manifest.json"><link rel="apple-touch-icon" href="/look/mark.png">
<meta name="apple-mobile-web-app-capable" content="yes"><meta name="apple-mobile-web-app-title" content="Mazel"><meta name="theme-color" content="#E1DFD9">
${LOOK()}`;
const html = (body, status = 200, headers = {}) => new Response(tinted(hasTimes(body) ? `${body}<script>${TIMES_JS()}</script>` : body), { status, headers: { "content-type": "text/html; charset=utf-8", "cache-control": "no-store", "referrer-policy": "no-referrer", "x-frame-options": "DENY", ...headers } });

// The iPhone guide shows once: iOS only rings a web app that lives on the Home Screen.
const INBOX_JS = `
(function(){
  var ios = /iPhone|iPad/.test(navigator.userAgent) && !window.MSStream;
  var standalone = window.navigator.standalone === true || matchMedia('(display-mode: standalone)').matches;
  var g = document.getElementById('guide');
  try { if (ios && !standalone && (location.hash === '#ring' || !localStorage.getItem('mz-guide'))) { g.style.display='block'; } } catch(e) {}
  var d = document.getElementById('guide-done'); if (d) d.onclick = function(){ try{localStorage.setItem('mz-guide','1')}catch(e){}; g.style.display='none'; };
  if ('serviceWorker' in navigator) navigator.serviceWorker.register('/inbox/sw.js', { scope: '/inbox/' }).then(function(reg){
    var b = document.getElementById('ring'); if (!b || !('PushManager' in window) || document.body.dataset.ring !== '1') return;
    // It says it is on only once this portal holds the address to ring. Until then the button stays, to press again.
    b.style.display='inline-block';
    function on(){ b.textContent='Ringing on'; b.disabled=true; }
    if (Notification.permission === 'granted') subscribe(reg, on);
    b.onclick = function(){ Notification.requestPermission().then(function(p){ if (p==='granted') subscribe(reg, on); }); };
  }).catch(function(){});
  function b64(s){ var p='='.repeat((4-s.length%4)%4); var r=(s+p).replace(/-/g,'+').replace(/_/g,'/'); var raw=atob(r); var a=new Uint8Array(raw.length); for(var i=0;i<raw.length;i++)a[i]=raw.charCodeAt(i); return a; }
  function subscribe(reg, on){ fetch('/inbox/vapid',{credentials:'same-origin'}).then(function(r){return r.json()}).then(function(v){
    return reg.pushManager.subscribe({ userVisibleOnly:true, applicationServerKey: b64(v.key) });
  }).then(function(sub){ return fetch('/inbox/push',{ method:'POST', credentials:'same-origin', headers:{'content-type':'application/json','x-csrf':document.body.dataset.csrf}, body: JSON.stringify(Object.assign(sub.toJSON(), { zone: Intl.DateTimeFormat().resolvedOptions().timeZone })) }); }).then(function(r){ if (r.ok) on(); }).catch(function(){}); }
})();`;
const SW_JS = `
self.addEventListener('install', function(){ self.skipWaiting(); });
self.addEventListener('activate', function(e){ e.waitUntil(self.clients.claim()); });
// The push itself carries nothing. What it says comes from this portal, over the session cookie.
self.addEventListener('push', function(e){
  e.waitUntil(fetch('/inbox/ding', { credentials:'same-origin' }).then(function(r){ return r.ok ? r.json() : {}; }).catch(function(){ return {}; })
    .then(function(d){ return self.registration.showNotification(d.title || 'Mazel', { body: d.body || 'Open your Mazel inbox to see it.', tag: d.tag || 'mazel-inbox', renotify: true, icon: d.match ? '/look/match.png' : '/look/mark.png', data: { url: d.url || '/inbox?ring=phone' } }); }));
});
self.addEventListener('notificationclick', function(e){ e.notification.close(); e.waitUntil(clients.openWindow(e.notification.data && e.notification.data.url || '/inbox')); });`;


const signedOut = (env) => `<h1>${esc(word("own.out"))}</h1>${ownerCode(env) ? `<p><a class="go" href="/own">${esc(word("own.out.go"))}</a></p>` : ""}<p class="note">${esc(word("own.out.or"))}</p>`;
const whoLine = (conv, cards) => conv.participants.filter((p) => !p.me).map((p) => (p.handle ? nameOf(cards, p.handle, p.username) : p.name) || "someone").join(", ");
const partText = (p) => p.text != null ? p.text : p.file ? `[file: ${p.file.name || "file"}]` : "";   // what one portal tells the other in fields is not for a person to read

async function inboxListPage(env, origin, sess, ring = "") {
  const card = await getCard(env), csrf = await csrfFor(env, sess.id), flips = await guestsOpen(env), hidden = `<input type="hidden" name="csrf" value="${esc(csrf)}">`;
  // A ring is proven the first time the person opens a link from it. Until then nothing can reach them.
  if (ring === "phone" || ring === "email") await ringOpened(env, ring);
  const reach = (await getObj(env, "config:reach")) || {}, zoneHere = await env.MAILBOX.get("config:zone");
  const phones = (await kvList(env, "push:")).length, proven = (phones && reach.phone) || reach.email;
  const inboxAll = await kvList(env, "msg:"), noOf = new Map(inboxAll.filter((m) => m.no && m.action && m.action.introId).map((m) => [m.action.introId, m.no]));
  const known = await knownCards(env), joined = (h) => isConnected(known.find((c) => c.handle === h)), named = (h, typed) => nameOf(known, h, typed);
  // The person's own card, on their own page. The number is what they say to their AI to change a line.
  const mine = everyItem(card), capital = (t) => String(t || "").replace(/^./, (c) => c.toUpperCase());
  // A line kept back for them goes up with one tap. What they hid stays hid.
  const tap = (i) => (i.tier === "private" && i.waits && ![HID, RAN_OUT].includes(i.waits) && !String(i.waits).startsWith(SETTLED) ? `<p class="note">${esc(capital(i.waits))}.</p><form method="POST" action="/inbox/show" class="answers side">${hidden}<input type="hidden" name="no" value="${esc(i.no)}"><button type="submit" name="say" value="show">${esc(word("k.back.show"))}</button><button type="submit" name="say" value="remove" class="line rm">Remove</button></form>` : "");
const helped = new Map();
  const li = (i) => itemHas(flips && i.waits !== RAN_OUT ? `<a href="/inbox/line?no=${esc(i.no)}">${esc(i.text)}</a>` : esc(i.text), [evidence(i), (i.tier === "directed" || ((card.extra || {})[i.tag] || {}).ahead) && whomWords(card, i, known), i.side === "HAS" && helped.get(itemId("HAS", i.tag)) && helpedLine(helped.get(itemId("HAS", i.tag)))].filter(Boolean).map(capital).join(". "), i.no).replace(/(<\/div>)?<\/li>$/, (end) => (tap(i) || cardTools(i)) + end);
  const fewer = [["For people you are connected with", (i) => i.tier === "tribe"], ["For one contact", (i) => i.tier === "directed"], ["Kept back, only you see these", (i) => !["public", "tribe", "directed"].includes(i.tier)]].map(([title, is]) => { const l = mine.filter(is); return l.length ? `<h3>${title}</h3>${["HAS", "NEED"].map((side) => { const r = l.filter((i) => i.side === side).map(li).join(""); return r ? `<div class="${side === "HAS" ? "has" : "need"}"><ul class="items">${r}</ul></div>` : ""; }).join("")}` : ""; }).join("");
  // Everything that waits for their yes, with the buttons that answer it. The yes is the one thing only a
  // person can give, so it must not depend on any AI being in the room.
  const answers = (id, side, on = false, more = "") => `${side ? `<h2>${esc(word(`i.ask.${side}`))}</h2>` : ""}<form method="POST" action="/inbox/answer" class="answers${on ? "" : " side"}">${hidden}<input type="hidden" name="intro" value="${esc(id)}">${more}<button type="submit" name="decision" value="accepted">${esc(word("r.button.yes"))}</button><button type="submit" name="decision" value="declined" class="line">${esc(word("r.button.no"))}</button>${on ? `<a class="go black" href="/inbox/flip?on=${esc(id)}">${esc(word("i.flip"))}</a>` : ""}</form>`;
  let looked = 0;
  // A line somebody else has: whose it is, the line, the three answers, and who else could take it.
  // One they flipped on already asks for nothing. It says when, and what came of it.
  const cameOf = (flip, id, who) => `<p class="note">${flip.state === "asked" ? esc(word("x.asked", { owner: who })) : [`${wordTime("f.when", {}, { day: [flip.at, "day", zoneHere] })}.`, flip.share ? "" : esc(word({ worked: "g.worked", not: "x.not" }[flip.state] || "x.wait"))].join(" ")}</p>${flip.state === "asked" ? "" : `<p><a class="under left" href="/inbox/flip?on=${esc(id)}">${esc(word("x.again"))}</a></p>`}`;
  const theirs = async ({ id, top = "", who, side, text, under = "", owner = "", link = "", flip = null }) => {
    const head = `<p class="note">${top ? "" : WING}${esc(top || word(joined(owner) ? "i.from" : "i.from.new", { who }))}</p>${barHtml(side, word(`i.sub.${side}`, { who }))}`;
    if (flip) return `<div class="rest wait">${head}${oneHtml(side, text, { no: noOf.get(id) || "", under })}${cameOf(flip, id, who)}</div>`;
    const who1 = flips ? await peopleFor(env, origin, { ref: id, id: link ? new URL(link).pathname.split("/").pop() : "", side, text, tags: [], owner }, 1, looked++ < 3) : null, could = who1 && who1.people[0];
    return `<div class="rest wait">${head}${oneHtml(side, text, { no: noOf.get(id) || "", under })}${answers(id, side, flips)}${could ? `<p class="note">${esc(word("i.not"))} <mark><a href="/inbox/flip?on=${esc(id)}">${esc(word("i.could", { name: could.name }))}</a></mark>${who1.day ? ` ${esc(word("x.ai", { day: who1.day }))}` : ""}</p>` : ""}</div>`;
  };
  const waiting = (await kvList(env, "intro:")).filter(waitsForThem).sort((a, b) => yesRank(b) - yesRank(a) || String(b.created || "").localeCompare(String(a.created || ""))), blocks = [];
  const flipped = flips ? await flippedLines(env) : () => null, after = [], place = (f, html, to) => (flipped(f) ? after.push(html) : blocks[to](html));
  // Yeses to their own lines, one row for each line, and the page behind it shows who.
  const yeses = new Map(); const saysNow = (i) => mine.some((r) => itemId(r.side, r.tag) === i.item.id && shownText(card, r.tag) === i.item.text); for (const i of waiting) if (flips && i.item && !i.with && saysNow(i)) yeses.set(i.item.id, [...(yeses.get(i.item.id) || []), i]);
  for (const [id, l] of yeses) { const row = mine.find((r) => itemId(r.side, r.tag) === id); if (!row) { yeses.delete(id); continue; }
    blocks.push(`<div class="rest wait"><p style="font-weight:700">${WING}${esc(l.length === 1 ? word("v.row.1", { side: row.side }) : word("v.row", { n: l.length, side: row.side }))}</p>${oneHtml(row.side, row.text, { no: row.no, short: true })}<p><a class="go" style="width:100%" href="/inbox/line?no=${esc(row.no)}">${esc(word("v.see"))}</a></p></div>`); }
  for (const i of waiting.filter((x) => !(x.item && !x.with && yeses.has(x.item.id) && saysNow(x))).slice(0, 20)) {
    const who = i.guest ? i.from.name : named(i.from && i.from.handle);
    if (i.connect) blocks.push(`<div class="rest wait"><p style="font-weight:700">${WING}${esc(who)} wants to connect</p><p>${i.words ? `In their words: ${esc(i.words)}<br>` : ""}A yes opens a thread, and your AIs look for what you can do for each other.</p>${answers(i.id)}</div>`);
    else place(i, `<div class="rest wait">${isPair(i.item, i.with) ? matchHtml({ ...i.item, who: "Yours" }, { ...i.with, who }) : i.item ? oneHtml(i.item.side, i.item.text) : ""}<p class="note">${WING}${i.guest ? `${esc(who)}, who has no portal. ${esc(word("v.name"))}` : esc(word(joined(i.from && i.from.handle) ? "i.from" : "i.from.new", { who }))}</p><p>${esc(i.why || "")}${i.words ? `<br>In their words: ${esc(i.words)}` : ""}${i.history && i.history.introduced ? `<br>${esc(historyWords(i.history))}` : ""}</p>${i.with && flipped(i) ? cameOf(flipped(i), i.id, who) : answers(i.id, "", flips && !!i.with)}</div>`, "push");
  }
  const fits = (await kvList(env, "fit:")).filter((f) => f.state === "asked").sort((a, b) => b.fit - a.fit), also = fits.length ? await alsoShows(env) : "";
  for (const f of fits) place(f, await theirs({ flip: flipped(f), id: f.id, who: named(f.handle), owner: f.handle, side: f.theirs.side, text: f.theirs.text, link: f.theirs.link, under: word("i.fits", { side: f.mine.side, line: f.mine.text }) }), "push");
  if (flips) {
    for (const f of (await kvList(env, "flipin:")).filter((x) => x.state === "asked")) place(f, await theirs({ flip: flipped(f), id: f.id, top: word("p.portal.top", { flipper: f.by }), who: named(f.owner, f.owner_name), owner: f.owner, side: f.side, text: f.text, link: f.link }), "unshift");
    for (const f of (await kvList(env, "flipask:")).filter((x) => x.state === "asked")) blocks.unshift(`<div class="rest wait"><p style="font-weight:700">${esc(word("p.private", { side: f.side }))}</p>${oneHtml(f.side, f.text)}<p class="note">${esc(word("i.from", { who: named(f.handle) }))}</p>${answers(f.id)}</div>`);
  }
  const count = await waitingCount(env);
  // A message their AI showed them, still to be sent.
  const drafts = []; for (const d of (await kvList(env, "draft:")).filter((x) => !x.sent)) { const c = await loadConv(env, d.contextId); if (c && !c.blocked && c.state !== "closed" && c.state !== "lapsed") drafts.push(waitingDraftHtml(d, namesIn(c, known), csrf)); }
  // A NEED that ran out, or will within the week, with the two buttons that settle it.
  const soon = addDays(dayNow(), 7), needRows = mine.filter((i) => i.side === "NEED" && (i.waits === RAN_OUT || (i.tier !== "private" && i.until && i.until <= soon))).map((i) => `<div class="rest wait"><p><b>Still looking?</b></p><p class="note">${i.waits === RAN_OUT ? "removed from your card" : `removed on ${esc(fullDay(i.until))}`}</p>${oneHtml("NEED", i.text, { no: i.no, under: capital(evidence(i)) })}
<form method="POST" action="/inbox/need" class="answers side">${hidden}<input type="hidden" name="no" value="${esc(i.no)}"><button type="submit" name="say" value="renew">Still looking</button><button type="submit" name="say" value="remove" class="line rm">Remove it</button></form></div>`).join("");
  const noticeRows = inboxAll.filter((m) => m.notice === "card" && m.mine).sort((a, b) => (b.no || 0) - (a.no || 0)).slice(0, 3).map((m) => `<div class="row"><b>${m.no ? `${esc(String(m.no))}. ` : ""}About your card</b><small>${timeHtml(m.receivedAt, "Day", zoneHere)}</small><p style="white-space:pre-line">${esc(m.text)}</p></div>`).join("");
  // "Your flip worked." is at the top until its page has been opened, for seven days at most. Then it is with what came earlier.
  const fresh = (m) => Date.now() - Date.parse(m.receivedAt) < TOLD_DAYS * 864e5, worked = [], onTop = new Set();
  for (const m of flips ? inboxAll.filter((x) => x.mine && x.box && x.box.kind === "both_yes" && x.box.both && plainly(x.text).includes(word("g.worked")) && fresh(x)) : []) if (!(await env.MAILBOX.get(`both:${m.box.both}`))) { onTop.add(m.key); worked.push([m, `<a class="row" href="${bothAt(esc(m.box.both))}"><b>${esc(word("g.worked"))}</b><small>${esc(plainly(m.text).slice(plainly(m.text).indexOf(word("g.worked")) + word("g.worked").length).replace(/ Read it with thread_read.*$/, "").trim())}</small></a>`]); }
  const updated = await updatedRow(env), news = [];
  for (const m of inboxAll.filter((m) => m.mine && String(m.id || "").startsWith("flip-") && !(m.action && m.action.introId)).sort((a, b) => (b.no || 0) - (a.no || 0)).slice(0, 5)) {
    const look = m.action && m.action.both && (await flipLook(env, m.action.both)), said = `<small>${timeHtml(m.receivedAt, "Day", zoneHere)}</small><p style="white-space:pre-line">${esc(plainly(m.text))}</p>`;
    const top = look && !look.looked && fresh(m), text = plainly(m.text), lead = word("g.worked");
    if (top) worked.push([m, `<a class="row" href="${bothAt(esc(m.action.both))}"><b>${esc(lead)}</b><small>${esc(text.startsWith(lead) ? text.slice(lead.length).trim() : text)}</small></a>`]);
    else news.push(look ? `<a class="row" href="${bothAt(esc(m.action.both))}">${said}</a>` : `<div class="row">${said}</div>`);
  }
  const workedRows = worked.sort(([a], [b]) => String(b.receivedAt).localeCompare(String(a.receivedAt))).map(([, h]) => h).join("");
  const boxRows = inboxAll.filter((m) => m.box && !onTop.has(m.key)).sort((a, b) => (b.no || 0) - (a.no || 0) || (b.receivedAt || "").localeCompare(a.receivedAt || "")).slice(0, 20).map((m) => `<a class="row" href="${m.box.both ? bothAt(esc(m.box.both)) : `/inbox/t/${esc(m.box.contextId)}`}"><b>${m.no ? `${esc(String(m.no))}. ` : ""}${isMatch(m.box.kind) ? WHOLE : esc(BOX_KINDS[m.box.kind] || "")} ${esc(capital(BOX_SAYS[m.box.kind] || m.box.kind.replace(/_/g, " ")))}</b><small>${esc(plainly(m.text).replace(/ Read it with thread_read.*$/, "").slice(0, 140))}</small></a>`).join("");
  const hello = await welcomeRow(env, zoneHere), talks = [...(await listConvs(env)).map((c) => ({ at: c.updated || c.created || "", html: `<a class="closed" href="/inbox/t/${esc(c.contextId)}">${c.humans ? WHOLE : ""}<span>${c.unread ? '<span class="dot"></span>' : ""}${c.humans ? esc(word("i.on", { who: c.participants.filter((p) => !p.me).map((p) => (p.handle ? named(p.handle, p.username) : p.name) || "someone").join(", ") })) : `<b>${esc(whoLine(c, known))}</b>`}<small>${c.pending && c.pending.who === "me" ? "Yours to write · " : ""}${c.state === "closed" || c.state === "lapsed" ? `${esc(c.state)} · ` : ""}${timeHtml(c.updated || c.created, "Day", zoneHere)}</small></span></a>` })), hello].sort((a, b) => b.at.localeCompare(a.at)).map((t) => t.html).join("");
  return html(`${INBOX_HEAD("Mazel")}<body data-csrf="${esc(csrf)}" data-ring="${ringOffer(env) ? "1" : "0"}"><main class="flow">
<div class="top"><h1>${esc(word("i.top"))}</h1><span class="note">${esc(word("i.waiting", { n: count }))}</span></div>${workedRows && `<div>${workedRows}</div>`}${refreshLate(card) >= 0 ? `<p><b>${esc(word("fresh.ring"))}</b> <a href="/inbox/refresh">${esc(word("fresh.press"))}</a></p>` : ""}${await newVersionHtml(env, origin)}
${ringOffer(env) && !proven ? `<p class="note">${esc(word("i.reach.none"))}</p>` : ""}${ringOffer(env) ? `<button id="ring" type="button" class="line" style="display:none">${esc(word("i.ring"))}</button>` : ""}
${also ? `<p class="note">${esc(also)}</p>` : ""}${drafts.join("")}${blocks.join("") || (drafts.length ? "" : `<p>${esc(word("i.empty"))}</p>`)}${after.join("")}${needRows}
${talks ? `<div class="rest"><h2>${esc(word("i.talks"))}</h2>${talks}</div>` : ""}
<div class="rest"><h2>${esc(word("i.card"))}</h2>${card.refreshed ? `<p class="note">Refreshed ${esc(fullDay(card.refreshed))}</p>` : ""}<p>${esc(card.description || "Nothing about you yet.")}</p>
${["HAS", "NEED"].map((side) => groupHtml(side, MINE[side], mine.filter((i) => i.side === side && i.tier === "public").map(li).join("")) + cardAdd(side)).join("")}${fewer}<p class="note">${esc(word("i.edit"))}</p></div>
${updated || noticeRows || boxRows || news.length ? `<div class="rest"><h2>${esc(word("i.earlier"))}</h2><div>${updated}${noticeRows}${news.join("")}${boxRows}</div></div>` : ""}
${ringOffer(env) ? `<div class="rest"><h2>${esc(word("i.reach"))}</h2><p class="note">${esc(word(!phones ? "i.reach.off" : reach.phone ? "i.reach.on" : "i.reach.new"))}${phones && reach.phone && (await settingsOf(env)).quiet_hours === "on" ? ` ${esc(word("i.reach.quiet"))}` : ""}</p></div>` : ""}
<p class="note">${esc(usernameOf(card))}. Only you and your AI see this. <a href="/inbox/out">Sign this browser out</a></p>
</main>
<div id="guide" class="guide" style="display:none"><h1>One thing first</h1><p>On an iPhone, Mazel works best from your Home Screen${ringOffer(env) ? ", and can only ring you from there" : ""}.</p>
<ol><li>Tap the <b>Share</b> button at the bottom of Safari.</li><li>Choose <b>Add to Home Screen</b>.</li><li>Open Mazel from there${ringOffer(env) ? ", and tap <b>Ring my phone</b>" : ""}.</li></ol>
<p class="note">This page works either way; the Home Screen just makes it a proper app.</p><button id="guide-done" type="button">Got it</button></div>
<script>${INBOX_JS}</script></body></html>`, 200, sess.setCookie ? { "set-cookie": sess.setCookie } : {});
}
// The page the weekly ring opens. The words are copied first and always, because a new chat can open with an empty box.
const AI_AT = { claude: "https://claude.ai/new?q=", chatgpt: "https://chatgpt.com/?q=", gemini: "https://gemini.google.com/app", mistral: "https://chat.mistral.ai/chat" };
async function refreshPage(env) {
  const w = (k) => esc(word(k)), say = word("fresh.say"), to = (k) => esc(AI_AT[k].endsWith("=") ? AI_AT[k] + encodeURIComponent(say) : AI_AT[k]), ai = AI_AT[await env.MAILBOX.get(THEIR_AI)] ? await env.MAILBOX.get(THEIR_AI) : "";
  return html(`${INBOX_HEAD("Mazel")}<main class="flow"><h1>${w("fresh.top")}</h1><ol class="steps"><li><div>${w("fresh.1")}</div></li><li><div>${w("fresh.2")}</div></li></ol><p>${w("fresh.keep")}</p>
<p><a class="go" id="go" data-say="${esc(say)}" href="${ai ? to(ai) : "#ais"}"${ai ? ' target="_blank" rel="noreferrer"' : ""}>${w("fresh.go")}</a></p>
<p><a class="under" id="other" href="#ais">${w("fresh.other")}</a></p><div id="ais" hidden>${Object.keys(AI_AT).map((k) => `<p><a class="go line" data-ai="${k}" href="${to(k)}" target="_blank" rel="noreferrer">${w(`fresh.${k}`)}</a></p>`).join("")}</div>
<p class="note"><a href="/inbox">&larr; Back</a></p></main><script>${REFRESH_JS}</script></body></html>`);
}
// Which AI this phone opens is kept on this phone, once they have picked another.
const REFRESH_JS = `(function(){
  var go = document.getElementById('go'), list = document.getElementById('ais'), ais = [].slice.call(list.querySelectorAll('a')), say = go.dataset.say;
  function copy(){ var t = document.createElement('textarea'); t.value = say; t.setAttribute('readonly',''); t.style.position = 'fixed'; t.style.opacity = '0'; document.body.appendChild(t); t.select(); t.setSelectionRange(0, say.length); try { document.execCommand('copy'); } catch(e) {} t.remove(); if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(say).catch(function(){}); }
  function use(a){ go.href = a.href; go.target = '_blank'; go.rel = 'noreferrer'; }
  var picked = null; try { picked = localStorage.getItem('mazel-ai'); } catch(e) {}
  ais.forEach(function(a){ if (a.dataset.ai === picked) use(a); a.addEventListener('click', function(){ copy(); use(a); try { localStorage.setItem('mazel-ai', a.dataset.ai); } catch(e) {} }); });
  function show(e){ e.preventDefault(); list.hidden = false; }
  document.getElementById('other').addEventListener('click', show);
  go.addEventListener('click', function(e){ copy(); if (go.target !== '_blank') show(e); });
})();`;
const ringOpened = async (env, way) => { const r = (await getObj(env, "config:reach")) || {}; if (!r[way]) await putObj(env, "config:reach", { ...r, [way]: new Date().toISOString() }); };
// A page shows somebody's words without the marks an AI reads them between.
const helpedLine = () => "";
const plainly = (t) => String(t || "").replace(/<<\/?peer[^>]*>>/g, "").replace(/\s+([.,])/g, "$1");

async function inboxThreadPage(env, origin, sess, contextId, before) {
  const conv = await loadConv(env, contextId);
  if (!conv) return html(`${INBOX_HEAD("Mazel")}<main><h1>No such conversation</h1><p><a href="/inbox">Back</a></p></main>`, 404);
  const page = await readMessages(env, contextId, { before: before || null });
  if (conv.unread && !before) { conv.unread = 0; await saveConv(env, conv); }
  const me = (await getCard(env)).handle, away = Object.values(await notReached(env, conv.participants.filter((p) => !p.me && p.handle).map((p) => p.handle), awaySaid)), zone = await env.MAILBOX.get("config:zone");
  const csrf = await csrfFor(env, sess.id);
  const cards = [await getCard(env), ...(await knownCards(env))], said = (from) => (String(from).includes("@") ? nameOf(cards, from) : from);
  const msgs = page.messages.map((m) => {
    const h = m.message.metadata.haah;
    const text = m.message.parts.map(partText).filter(Boolean).join("\n");
    const author = m.author || h.author;
    const cls = author === "agent" ? "m agent" : m.dir === "out" ? "m me" : "m them";
    return `<div class="${cls}">${esc(text)}<small>${esc(said(h.from))}${author === "agent" ? " (agent)" : ""} · ${timeHtml(h.at || m.at, "clock", zone)}</small></div>`;
  }).join("");
  const older = page.older_before != null ? `<p class="note"><a href="/inbox/t/${esc(contextId)}?before=${page.older_before}">Earlier messages</a></p>` : "";
  const closed = conv.state === "closed" || conv.state === "lapsed" || conv.blocked, draft = await draftIn(env, contextId);
  return html(`${INBOX_HEAD(whoLine(conv, cards))}<body data-csrf="${esc(csrf)}" data-ring="${ringOffer(env) ? "1" : "0"}"><main>
<p class="note"><a href="/inbox">← All</a></p><h1>${esc(whoLine(conv, cards))} <span class="pill">${esc(conv.state)}</span></h1>
${away.map((l) => `<p class="note">${l}</p>`).join("")}
${conv.pending && conv.pending.who === "me" ? `<p class="note">${esc(conv.pending.kind === "first_message" ? "You write first." : conv.pending.kind === "followup" ? "A follow-up is yours to send, if you want to." : conv.pending.kind === "reschedule" ? "One reschedule offer is yours to make." : "")}</p>` : ""}
${older}${msgs}
${draft && !closed ? waitingDraftHtml(draft, namesIn(conv, await knownCards(env)), csrf) : ""}
${conv.branch && !conv.humans ? `<p class="note">Your agents are talking; you join this thread when you both say yes.</p>` : ""}
${conv.participants.filter((p) => !p.me && p.reach).map((p) => `<p class="note">${esc(word("o.reach", { reach: p.reach }))}</p>`).join("")}${conv.origin && conv.origin.own && !closed ? `<form method="POST" action="/inbox/flip" class="acts"><input type="hidden" name="csrf" value="${esc(csrf)}"><input type="hidden" name="undo" value="${esc(conv.origin.introId)}"><span class="note">${esc(word("o.who", { to: conv.origin.to || "a friend" }))}</span><button type="submit" class="plain">${esc(word("o.undo"))}</button></form>` : ""}
${closed ? `<p class="note">This conversation is ${esc(conv.blocked ? "blocked" : conv.state)}.</p>` : `<form class="reply" method="POST" action="/inbox/reply"><input type="hidden" name="context_id" value="${esc(contextId)}"><input type="hidden" name="csrf" value="${esc(csrf)}"><label for="text">Write to ${esc(whoLine(conv, cards))}</label><textarea id="text" name="text" maxlength="${MAX_TEXT}" required></textarea><button type="submit">Send</button></form>`}
</main><script>${INBOX_JS}</script></body></html>`, 200, sess.setCookie ? { "set-cookie": sess.setCookie } : {});
}

async function handleInboxRoutes(request, env, origin, url) {
  const path = url.pathname;
  // Static pieces of the app: no auth, no content.
  if (path === "/inbox/manifest.json") return new Response(JSON.stringify({ name: "Mazel", short_name: "Mazel", start_url: "/inbox", scope: "/inbox/", display: "standalone", background_color: "#E1DFD9", theme_color: "#E1DFD9", icons: [{ src: "/look/mark.png", sizes: "100x100", type: "image/png" }] }), { headers: { "content-type": "application/manifest+json", "cache-control": "public, max-age=3600" } });
  if (path === "/inbox/sw.js") return new Response(SW_JS, { headers: { "content-type": "application/javascript", "cache-control": "no-store", "service-worker-allowed": "/inbox/" } });
  if (path === "/inbox/icon.svg" || path === "/inbox/icon-180.png") return lookFile("/look/mark.png");
  if (path === "/inbox/open" && ["GET", "HEAD", "POST"].includes(request.method)) {
    const press = request.method === "POST", p = press ? new URLSearchParams((await request.text()).slice(0, 2000)) : url.searchParams;
    // A link to the welcome conversation goes straight there in a browser that is signed in already, and uses nothing up.
    const to = isWelcome(p.get("to")) ? `/inbox/t/${WELCOME}` : "/inbox";
    if (!press && to !== "/inbox") { if (await inboxSession(env, request)) return goTo(to); if (await ownerBrowser(env, request)) return goTo(to, { "set-cookie": setCookie(await newSession(env)) }); }
    const r = await openInboxLink(env, p, press);
    if (!r.ok) return html(`${INBOX_HEAD("Mazel")}<main><h1>This link did not work</h1><p>${esc(r.why)}</p></main>`, 400);
    if (!press) return html(`${INBOX_HEAD("Mazel")}<main><h1>Your own page</h1><p>This link works once.</p>
<form method="POST" action="/inbox/open">${["k", "e", "s", ...(to === "/inbox" ? [] : ["to"])].map((x) => `<input type="hidden" name="${x}" value="${esc(p.get(x) || "")}">`).join("")}<button type="submit">${to === "/inbox" ? "🌀 Go to my portal" : esc(word("hello.open"))}</button></form></main>`, 200, { "referrer-policy": "no-referrer" });
    const id = await newSession(env);
    return new Response(null, { status: 302, headers: { location: to, "set-cookie": setCookie(id), "cache-control": "no-store", "referrer-policy": "no-referrer" } });
  }
  if (path === "/inbox/out") {
    const id = cookieOf(request);
    if (id) await env.MAILBOX.delete(`session:${id}`);
    const res = new Response(null, { status: 302, headers: { location: "/inbox", "set-cookie": setCookie("", true) } });
    // Everything this browser was known by, the owner's mark too: the next person at it is nobody here.
    for (const gone of [NO_CARD_MARK, NO_OWN_MARK]) res.headers.append("set-cookie", gone);
    return res;
  }
  const sess = await inboxSession(env, request);
  // JSON for the owner's own tools, over the header only; the page for a browser with a session;
  // otherwise a 401 that says how to get in, with no way to type a token here.
  // Looking at their own inbox is using Mazel. What the phone asks for by itself is not.
  if (sess && !["/inbox/ding", "/inbox/vapid", "/inbox/push"].includes(path)) await noteUse(env);
  if (path === "/inbox" && request.method === "GET") {
    if (!sess) {
      if (await authorized(request, url, env)) {
        const h = request.headers.get("authorization") || "";
        if (h.startsWith("Bearer ")) return handleInbox(env);
      }
      return html(`${INBOX_HEAD("Mazel")}<main>${signedOut(env)}</main>`, 401);
    }
    const list = await inboxListPage(env, origin, sess, url.searchParams.get("ring") || ""); list.headers.append("set-cookie", await cardMark(env)); return list;
  }
  if (!sess) return html(`${INBOX_HEAD("Mazel")}<main>${signedOut(env)}</main>`, 401);
  const by = url.searchParams.get("ring"); if (by === "phone" || by === "email") await ringOpened(env, by);
  if (path === "/inbox/flip" && (await guestsOpen(env))) return inboxFlip(request, env, origin, url, sess);
  if (path === "/inbox/line" && (await guestsOpen(env))) return inboxLine(request, env, origin, url, sess);
  // Another person's details in what they typed: the text again, with one box to tick. true when it can go.
  const okd = async (form, action, text, to) => {
    const others = form.get("ok") === "yes" ? [] : await othersIn(env, text, to);
    if (others.length) return html(`${INBOX_HEAD("Mazel")}<main class="flow"><p class="note"><a href="/inbox">&larr; Back</a></p><h1>${esc(word("m.ok"))}</h1><p>${esc(word("m.ok.has", { what: joinWords(others) }))}</p><p style="white-space:pre-line">“${esc(String(text).trim())}”</p>
<form class="fields" method="POST" action="${action}">${[...form].filter(([k]) => k !== "ok").map(([k, v]) => `<input type="hidden" name="${esc(k)}" value="${esc(v)}">`).join("")}<p><label style="display:flex;align-items:center;gap:12px"><input type="checkbox" name="ok" value="yes" required style="width:24px;height:24px;flex:none;margin:0"> ${esc(word("m.ok.tick"))}</label></p><button type="submit">${esc(word("m.ok.send"))}</button></form></main>`, 200, { "cache-control": "no-store" });
    if (form.get("ok") === "yes" && action !== "/inbox/reply" && (await othersIn(env, text, to)).length) await keepPermission(env, to, String(text).trim());
    return null;
  };
  if (path === "/inbox/answer" && request.method === "POST") {
    const form = new URLSearchParams(await request.text());
    if (form.get("csrf") !== (await csrfFor(env, sess.id))) return html(`${INBOX_HEAD("Mazel")}<main><h1>That did not send</h1><p class="note">The page was stale. Go back and try again.</p></main>`, 403);
    let said;
    const ref = String(form.get("intro") || ""), no = form.get("decision") !== "accepted", back = '<p class="note"><a href="/inbox">&larr; Back</a></p>', flips = await guestsOpen(env);
    const line = flips ? await theirLine(env, ref) : null, inn = line && !line.not ? await getObj(env, `flipin:${ref}`) : null, typed = oneLine(form.get("words"), Infinity);
    if (inn && !no && !typed && !myAnswerTo(await getCard(env), inn, origin)) return html(`${INBOX_HEAD("Mazel")}<main class="flow"><h1>${esc(word(`y.top.${inn.side}`))}</h1>${oneHtml(inn.side, inn.text, { short: true })}<form class="fields" method="POST" action="/inbox/answer"><input type="hidden" name="csrf" value="${esc(form.get("csrf"))}"><input type="hidden" name="intro" value="${esc(ref)}"><input type="hidden" name="decision" value="accepted"><div class="field"><label for="words">${esc(word("y.line"))}</label><textarea id="words" name="words" rows="3" maxlength="${GUEST_WORDS_MAX}" required></textarea></div><button type="submit">${esc(word("y.send"))}</button></form>${back}</main>`);
    if (!no) { const i = (await getObj(env, `intro:${ref}`)) || (await getObj(env, `fit:${ref}`)) || {}, ask = await okd(form, "/inbox/answer", form.get("words"), [i.handle, i.from && i.from.handle, i.from && i.from.name]); if (ask) return ask; }
    try { said = await respondIntro(env, origin, { intro_id: ref, decision: no ? "declined" : "accepted", note: no ? "" : String(form.get("words") || ""), confirmed: true }); }
    catch (e) { said = e.message; }
    // More people said yes to the same line: back to them.
    if (flips && no && /^[0-9]{1,6}$/.test(String(form.get("line") || ""))) { const l = await lineToFlip(env, origin, { no: form.get("line") }); if (l && (await yesesTo(env, l.id)).length) return new Response(null, { status: 303, headers: { location: `/inbox/line?no=${form.get("line")}`, "cache-control": "no-store" } }); }
    if (flips && no && line && !line.not) return html(`${INBOX_HEAD("Mazel")}<main class="flow"><h1>${esc(word("i.no.top"))}</h1><p>${esc(word("i.no"))}</p><p><a class="go black" style="width:100%" href="/inbox/flip?on=${esc(ref)}">${esc(word("i.flip"))}</a></p>${back}</main>`);
    const both = no ? null : await bothOf(env, ref); if (both) return goBoth(both, sess);
    const now = await getObj(env, `intro:${String(form.get("intro") || "")}`);
    const words = now && now.state === "connected" ? `You have both said yes. <a href="/inbox/t/${esc(now.contextId)}">Open the thread with ${esc(now.from && (now.from.handle ? await usernameFor(env, now.from.handle) : now.from.name))}</a>.` : now && now.state === "declined" ? esc(word("r.page.done.no")) : esc(noWing(said));
    return html(`${INBOX_HEAD("Mazel")}<main><p class="note"><a href="/inbox">&larr; Back</a></p><h1>${now && now.state === "connected" ? (now.connect ? "Connected" : "Introduced") : "Done"}</h1><p>${words}</p></main>`);
  }
  // Their own word about a NEED of theirs, with no AI in the room.
  if (path === "/inbox/need" && request.method === "POST") {
    const form = new URLSearchParams(await request.text());
    if (form.get("csrf") !== (await csrfFor(env, sess.id))) return html(`${INBOX_HEAD("Mazel")}<main><h1>That did not send</h1><p class="note">The page was stale. Go back and try again.</p></main>`, 403);
    const no = Number(form.get("no")), renew = form.get("say") === "renew", is = everyItem(await getCard(env)).some((i) => i.side === "NEED" && i.no === no);
    if (is) await cardItems(env, origin, { action: renew ? "renew" : "remove", numbers: [no], confirmed: true });
    return html(`${INBOX_HEAD("Mazel")}<main><p class="note"><a href="/inbox">&larr; Back</a></p><h1>${!is ? "Nothing was changed" : renew ? "It stays on your card" : "Removed"}</h1><p>${!is ? "That NEED is not on your card any more." : renew ? `Until ${esc(fullDay(addDays(dayNow(), NEED_DAYS)))}, unless you say otherwise.` : "Nobody sees it now."}</p></main>`);
  }
  if (path === "/inbox/card" && ["GET", "POST"].includes(request.method)) return inboxCard(request, env, origin, url, sess);
  // One tap for a line that was kept back for them.
  if (path === "/inbox/show" && request.method === "POST") {
    const form = new URLSearchParams((await request.text()).slice(0, 2000)), no = Number(form.get("no")), show = form.get("say") === "show";
    if (form.get("csrf") !== (await csrfFor(env, sess.id))) return html(`${INBOX_HEAD("Mazel")}<main><h1>That did not send</h1><p class="note">The page was stale. Go back and try again.</p></main>`, 403);
    const i = everyItem(await getCard(env)).find((x) => x.no === no && x.tier === "private" && x.waits);
    if (i) await cardItems(env, origin, { action: show ? "show" : "remove", numbers: [no], confirmed: true });
    return html(`${INBOX_HEAD("Mazel")}<main><p class="note"><a href="/inbox">&larr; Back</a></p><h1>${esc(!i ? "Nothing was changed" : show ? word("k.back.up") : "Removed")}</h1>${i && show ? `<p>${esc(i.text)}</p>` : ""}</main>`);
  }
  // A link somebody sent, opened on this person's own portal. Looking sends nothing.
  if (path === "/inbox/item") {
    const form = request.method === "POST" ? new URLSearchParams(await request.text()) : url.searchParams;
    const write = request.method === "POST";
    if (write && form.get("csrf") !== (await csrfFor(env, sess.id))) return html(`${INBOX_HEAD("Mazel")}<main><h1>That did not send</h1><p class="note">The page was stale. Go back and try again.</p></main>`, 403);
    const page = (title, body, status = 200) => html(`${INBOX_HEAD("Mazel")}<main><p class="note"><a href="/inbox">&larr; Back</a></p><h1>${esc(title)}</h1>${body}</main>`, status, sess.setCookie ? { "set-cookie": sess.setCookie } : {});
    const toCard = cardLink(form.get("link"));
    if (write) { const ask = await okd(form, "/inbox/item", form.get("words"), [form.get("link")]); if (ask) return ask; }
    if (toCard) {
      let c; try { c = await connectWith(env, origin, toCard, { note: form.get("words") || "", confirmed: write }); } catch (e) { return page("That link did not work", `<p>${esc(e.message)}</p>`, 400); }
      if (c.both) { const both = await bothOf(env, c.introId); if (both) return goBoth(both, sess); }
      if (c.sent || c.already || c.refused) return page(c.refused ? "Not sent" : c.both || c.state === "connected" ? "Connected" : "Your yes", `<p>${esc(connectWords(c))}</p>`);
      return page(`Connect with ${usernameOf(c.person)}`, `${c.person.about ? `<p>${esc(c.person.about)}</p>` : ""}<p class="note"><a href="${esc(c.person.link)}">See their card</a>: ${c.person.has} HAS, ${c.person.needs} ${c.person.needs === 1 ? "NEED" : "NEEDS"}.</p>
<form method="POST" action="/inbox/item"><input type="hidden" name="csrf" value="${esc(await csrfFor(env, sess.id))}"><input type="hidden" name="link" value="${esc(toCard)}">
<p><textarea name="words" maxlength="500" placeholder="A line from you, if you like"></textarea></p>
<button type="submit">Yes, connect us</button></form>
<p class="note">${c.asked ? "They have already said yes, so yours connects you." : "They are asked next, and you are connected when they say yes too."} Then a thread opens, and your AIs look for what you can do for each other.</p>`);
    }
    let r;
    try { r = await answerItem(env, origin, form.get("link"), { note: form.get("words") || "", confirmed: write }); }
    catch (e) { return page("That link did not work", `<p>${esc(e.message)}</p>`, 400); }
    if (r.both) { const both = await bothOf(env, r.introId); if (both) return goBoth(both, sess); }
    if (r.sent || r.already || r.refused) return page(r.refused ? "Not sent" : "Your yes", `<p>${esc(answerWords(r))}</p>`);
    return page(`${r.item.side}: ${r.item.text}`, `${r.fit ? `<p>On your card: <b>${esc(r.fit.text)}</b></p>` : `<p>${esc(word("w.nofit"))}</p>`}
${await (async () => { const also = await alsoShows(env); return also ? `<p><small>${esc(also)}</small></p>` : ""; })()}
<form method="POST" action="/inbox/item"><input type="hidden" name="csrf" value="${esc(await csrfFor(env, sess.id))}"><input type="hidden" name="link" value="${esc(r.flip ? r.flip.link : r.item.link)}">
<p><textarea name="words" maxlength="500" placeholder="${r.item.side === "NEED" ? "What you can offer, in one line" : "What you need it for, in one line"}"${r.fit ? "" : " required"}></textarea></p>
<button type="submit">Yes, I want this introduction</button></form>
<p class="note">${r.flip && r.flip.own ? esc(word("f.hear.own")) : "They are asked next. They see your username and what is above. They learn nothing else, and you are connected when they say yes too."}</p>`);
  }
  if (path.startsWith("/inbox/both/") && request.method === "GET") return inboxBothPage(env, sess, path.slice("/inbox/both/".length));
  if (path === `/inbox/t/${WELCOME}` && ["GET", "POST"].includes(request.method)) {
    if (request.method === "GET") return welcomeTalk(env, sess);
    const form = new URLSearchParams((await request.text()).slice(0, 40000)), typed = String(form.get("text") || "").trim().slice(0, DOOR_WORDS_MAX);
    if (form.get("csrf") !== (await csrfFor(env, sess.id))) return html(`${INBOX_HEAD("Mazel")}<main><h1>That did not send</h1><p class="note">The page was stale. Go back and try again.</p></main>`, 403);
    if (!typed) return goTo(path);
    return (await okd(form, path, typed, [FEEDBACK_HANDLE_DEFAULT])) || writeToMazel(env, origin, sess, typed);
  }
  if (path.startsWith("/inbox/t/") && request.method === "GET") {
    const contextId = path.slice("/inbox/t/".length);
    if (!/^[a-f0-9]{32}$/.test(contextId)) return html(`${INBOX_HEAD("Mazel")}<main><h1>No such conversation</h1></main>`, 404);
    const before = Number(url.searchParams.get("before") || 0) || null;
    return inboxThreadPage(env, origin, sess, contextId, before);
  }
  if (path === "/inbox/reply" && request.method === "POST") {
    const form = new URLSearchParams(await request.text());
    if (form.get("csrf") !== (await csrfFor(env, sess.id))) return html(`${INBOX_HEAD("Mazel")}<main><h1>That did not send</h1><p class="note">The page was stale. Go back and try again.</p></main>`, 403);
    const contextId = String(form.get("context_id") || "");
    const conv = await loadConv(env, contextId);
    if (!conv) return html(`${INBOX_HEAD("Mazel")}<main><h1>No such conversation</h1></main>`, 404);
    const text = String(form.get("text") || "").trim();
    const back = () => new Response(null, { status: 302, headers: { location: `/inbox/t/${contextId}`, "cache-control": "no-store" } });
    if (!text) return back();
    // The block with their AI's draft: Remove forgets it, and Send sends it once, only while it still waits.
    const fromDraft = form.get("draft") === "yes", waits = fromDraft ? await draftIn(env, contextId) : null;
    if (form.get("drop") === "yes") { if (waits) await env.MAILBOX.delete(draftKey(contextId)); return back(); }
    if (fromDraft && (!waits || waits.text.trim() !== text.replace(/\r\n/g, "\n"))) return back();
    const to = conv.participants.filter((p) => !p.me).flatMap((p) => [p.handle, p.name]), ask = await okd(form, "/inbox/reply", text, to); if (ask) return ask;
    try { await sendInThread(env, origin, conv, [{ text: waits ? waits.text : text.slice(0, MAX_TEXT) }], { author: "human", permission: form.get("ok") === "yes" && (await othersIn(env, text, to)).length > 0 }); }
    catch (e) { return html(`${INBOX_HEAD("Mazel")}<main><h1>That did not send</h1><p>${esc(e.message)}</p><p><a href="/inbox/t/${esc(contextId)}">Back</a></p></main>`, 400); }
    if (waits) await env.MAILBOX.put(draftKey(contextId), JSON.stringify({ ...waits, sent: true }), { expirationTtl: 24 * 3600 });
    return new Response(null, { status: 302, headers: { location: `/inbox/t/${contextId}`, ...(sess.setCookie ? { "set-cookie": sess.setCookie } : {}) } });
  }
  if (path === "/inbox/refresh" && request.method === "GET") return refreshPage(env);
  if (path === "/inbox/update" && request.method === "GET") return updatePressed(env, origin);
  if (path === "/inbox/ding" && request.method === "GET") {
    // The ring's only content: that something is there, and where. Never who, and never a word of it.
    const r = (await getObj(env, "bell:last")) || {}, at = r.ring === "refresh" ? "/inbox/refresh" : r.ring === "update" ? "/inbox/update" : r.both && ((await bothOf(env, r.both)) || (await flipLook(env, r.both))) ? bothAt(r.both) : r.contextId && r.ring !== "found" && (await loadConv(env, r.contextId)) ? `/inbox/t/${r.contextId}` : "/inbox";
    return json({ title: ringWords(r), body: r.ring === "refresh" ? word("fresh.press") : r.ring === "update" ? word("new.press") : `${word("g.open")}${r.waiting && r.ring !== "daily" ? ` ${word("g.more", { n: r.waiting })}` : ""}`, url: `${at}?ring=phone`, ...(isMatch(r.ring) || r.ring === "worked" ? { match: true } : {}), ...(r.ring === "refresh" ? { tag: "mazel-refresh" } : r.ring === "update" ? { tag: "mazel-update" } : {}) });
  }
  if (path === "/inbox/vapid" && request.method === "GET") return json({ key: (await vapidKeys(env)).pub });
  if (path === "/inbox/push" && request.method === "POST") {
    if (request.headers.get("x-csrf") !== (await csrfFor(env, sess.id))) return json({ error: "stale" }, 403);
    let sub; try { sub = await request.json(); } catch { return json({ error: "bad" }, 400); }
    if (!sub || !/^https:\/\//.test(String(sub.endpoint || "")) || !sub.keys || !sub.keys.p256dh || !sub.keys.auth) return json({ error: "not a push subscription" }, 400);
    const id = await stableId("push", sub.endpoint);
    const held = await kvList(env, "push:");
    if (held.length >= 10 && !held.some((h) => h.id === id)) return json({ error: "ten devices already ring; sign one out first" }, 400);
    if (hourIn(String(sub.zone || "")) !== null && (await env.MAILBOX.get("config:zone")) !== sub.zone) await env.MAILBOX.put("config:zone", String(sub.zone));
    await env.MAILBOX.put(`push:${id}`, JSON.stringify({ id, endpoint: sub.endpoint, keys: sub.keys, created: new Date().toISOString() }), { expirationTtl: 180 * 24 * 60 * 60 });
    return json({ ok: true });
  }
  return null;
}

// ---- web push, contentless ----
// VAPID: this portal signs a short JWT with its own P-256 key so the push service knows who is
// asking; the request body is empty, so there is nothing to encrypt and nothing to leak. The
// phone's service worker then asks this portal, over its own session cookie, who wrote.
async function vapidKeys(env) {
  const raw = await env.MAILBOX.get("config:vapid");
  if (raw) return JSON.parse(raw);
  const pair = await crypto.subtle.generateKey({ name: "ECDSA", namedCurve: "P-256" }, true, ["sign", "verify"]);
  const priv = await crypto.subtle.exportKey("jwk", pair.privateKey);
  const pubRaw = new Uint8Array(await crypto.subtle.exportKey("raw", pair.publicKey));
  const keys = { priv, pub: b64u(pubRaw) };
  await env.MAILBOX.put("config:vapid", JSON.stringify(keys));
  return keys;
}
async function vapidHeader(env, endpoint) {
  const keys = await vapidKeys(env);
  const aud = new URL(endpoint).origin;
  const enc = (o) => b64u(new TextEncoder().encode(JSON.stringify(o)));
  const unsigned = `${enc({ typ: "JWT", alg: "ES256" })}.${enc({ aud, exp: Math.floor(Date.now() / 1000) + 12 * 3600, sub: "https://mazel.ai" })}`;
  const key = await crypto.subtle.importKey("jwk", keys.priv, { name: "ECDSA", namedCurve: "P-256" }, false, ["sign"]);
  const sig = await crypto.subtle.sign({ name: "ECDSA", hash: "SHA-256" }, key, new TextEncoder().encode(unsigned));
  return `vapid t=${unsigned}.${b64u(new Uint8Array(sig))}, k=${keys.pub}`;
}
async function pushAll(env, origin, fromName) {
  // The phones ring once, at the end, however many things there are to look at.
  if (env.CALLS && !env.CALLS.ringing) { env.CALLS.ring = true; return; }
  const owed = env.CALLS ? await getObj(env, "bell:owed") : null;
  const subs = await kvList(env, "push:"), left = [];
  for (const sub of owed && Array.isArray(owed.keys) && !env.CALLS.ring ? subs.filter((x) => owed.keys.includes(x.key)) : subs) {
    if (!hasRoom(env, 1)) { left.push(sub.key); continue; }
    try {
      const res = await callOut(env, sub.endpoint, { redirect: "manual", method: "POST", headers: { authorization: await vapidHeader(env, sub.endpoint), ttl: "86400", urgency: "high", "content-length": "0" } });
      if (res.status === 404 || res.status === 410) await env.MAILBOX.delete(sub.key);   // that phone is gone
    } catch { /* a push service being down is not a delivery failure of anything */ }
  }
  if (left.length) await env.MAILBOX.put("bell:owed", JSON.stringify({ keys: left }), { expirationTtl: 36 * 3600 });
  else if (owed) await env.MAILBOX.delete("bell:owed");
}

// ---------------------------------------------------------------------------
// Reply by link: someone in a thread who has no portal. The sender's portal serves them a page
// scoped to that one thread, with a reply box; the reply lands here as their words, marked human,
// from the named contact. Fourteen days, renewed by the sender with one tap at the same address; a
// handful of replies a day; expired or ended, a plain page says so. The page closes with the way
// to have an agent of their own handle these.
const TLINK_MS = 14 * 24 * 60 * 60 * 1000;
const TLINK_REPLIES_PER_DAY = 30;

async function shareThread(env, origin, conv, contactId) {
  let p = conv.participants.find((x) => !x.me && !x.handle && (!contactId || x.ghostId === contactId));
  if (!p) {
    if (!contactId) throw new Error("everyone in this thread has a portal; pass contact_id to add someone who does not");
    const g = JSON.parse((await env.MAILBOX.get(`ghost:${contactId}`)) || "null");
    if (!g) throw new Error(`nobody saved here with id ${contactId}`);
    p = { handle: null, name: g.name, ghostId: g.id, rpc: null, publicKey: null, me: false, role: "contact" };
    conv.participants.push(p);
    await saveConv(env, conv);
  }
  const id = await stableId("tlink", conv.contextId, p.ghostId || p.name);
  const raw = await env.MAILBOX.get(`tlink:${id}`);
  const rec = raw ? JSON.parse(raw) : { id, contextId: conv.contextId, ghostId: p.ghostId || null, name: p.name, created: new Date().toISOString() };
  rec.exp = Date.now() + TLINK_MS;
  rec.renewed = raw ? new Date().toISOString() : undefined;
  await env.MAILBOX.put(`tlink:${id}`, JSON.stringify(rec), { expirationTtl: Math.floor(TLINK_MS / 1000) + 24 * 3600 });
  const s = await linkMac(env, `tlink.${id}`);
  return `${raw ? "Renewed" : "Made"}: ${p.name} can read this thread and reply at ${origin}/t/${id}?s=${s} for fourteen days${raw ? " more" : ""} (same address as before). Give it to the person to pass on however they like; nothing has been sent. Replies land here as ${p.name}'s own words.`;
}

// The messages of one thread as somebody with no portal reads them. here is the page they are on.
// Somebody who came by a link reads the owner's name, not the handle.
async function saidHtml(request, env, conv, rec, here, before) {
  const page = await readMessages(env, conv.contextId, { before }), cards = [await getCard(env), ...(await knownCards(env))], named = (who) => (String(who).includes("@") ? nameOf(cards, who) : who);
  return (page.older_before != null ? `<p class="note"><a href="${esc(here)}&before=${page.older_before}">${esc(word("k.more"))}</a></p>` : "") + `<div class="said">${page.messages.map((x) => {
    const h = x.message.metadata.haah;
    return `<div><small>${esc(named(h.from))}${(x.author || h.author) === "agent" ? ` ${esc(word("k.agent"))}` : ""} · ${timeHtml(h.at || x.at, "clock", HOST.zone(request))}</small>${esc(x.message.parts.map(partText).filter(Boolean).join("\n"))}</div>`;
  }).join("")}</div>`;
}
async function handleReplyLink(request, env, origin, url) {
  const m = url.pathname.match(/^\/t\/([a-f0-9]{32})$/);
  if (!m) return null;
  const id = m[1];
  const own = `<section class="end"><h2 class="small">${esc(word("k.own"))}</h2><p style="margin:10px 0 0"><a class="go line" style="width:100%" href="${JOIN_URL}">${esc(word("k.make"))}</a></p>${docsLink()}</section>`;
  const plain = (title, body, status = 200) => html(`${INBOX_HEAD(title)}<main class="flow"><h1>${esc(title)}</h1>${body}${own}</main>`, status);
  const s = request.method === "POST" ? new URLSearchParams(await request.clone().text()).get("s") : url.searchParams.get("s");
  // One page for a link that is forged, unknown or past its fourteen days: the page itself says
  // nothing about which, only what the person can do about it.
  const unusable = () => plain("This link is not usable", `<p>Links like this last fourteen days. If it was sent to you, the person who sent it can renew it with one tap, at the same address.</p>`, 410);
  if (!s || s !== (await linkMac(env, `tlink.${id}`))) return unusable();
  const raw = await env.MAILBOX.get(`tlink:${id}`);
  if (!raw) return unusable();
  const rec = JSON.parse(raw);
  if (Date.now() > rec.exp) return unusable();
  const conv = await loadConv(env, rec.contextId);
  if (!conv || conv.state === "closed" || conv.state === "lapsed" || conv.blocked) return plain("This conversation has ended", `<p>Nothing more can be sent here.</p>`, 410);
  const me = usernameOf(await getCard(env)), here = rec.guest ? `${origin}/g/${rec.guest}?s=${await linkMac(env, `guest.${rec.guest}`)}` : `${url.pathname}?s=${s}`;
  if (rec.guest && request.method === "GET") return new Response(null, { status: 303, headers: { location: here, "cache-control": "no-store", "referrer-policy": "no-referrer" } });
  if (request.method === "POST") {
    const form = new URLSearchParams(await request.text());
    const text = String(form.get("text") || "").trim().slice(0, MAX_TEXT);
    if (!text) return new Response(null, { status: 302, headers: { location: here } });
    const day = new Date().toISOString().slice(0, 10);
    rec.replies = rec.replies && rec.replies.day === day ? rec.replies : { day, count: 0 };
    if (rec.replies.count >= TLINK_REPLIES_PER_DAY) return plain(word("k.today"), `<p>${esc(word("k.today.p"))}</p>`, 429);
    rec.replies.count++;
    await env.MAILBOX.put(`tlink:${id}`, JSON.stringify(rec), { expirationTtl: Math.floor((rec.exp - Date.now()) / 1000) + 24 * 3600 });
    // The contact's words, as their own: author human, from the named contact, stored here as an
    // inbound message. Not signed by a portal, because there is none; the link is the proof.
    const message = { messageId: crypto.randomUUID(), contextId: conv.contextId, taskId: "", role: "ROLE_USER", parts: [{ text }],
      metadata: { haah: { author: "human", from: rec.name, at: new Date().toISOString(), envelope: null, via: "link" } }, extensions: [HAAH_URI], referenceTaskIds: [] };
    conv.seq = (conv.seq || 0) + 1;
    await keep(env, seqKey(conv.contextId, conv.seq), { seq: conv.seq, at: message.metadata.haah.at, dir: "in", message });
    conv.lastHumanIn = message.metadata.haah.at;
    if (conv.state === "sent" && conv.lastHumanOut) { conv.state = "replied"; conv.repliedAt = conv.lastHumanIn; await recordOutcome(env, conv.origin.introId || conv.contextId, "replied"); }
    else if (conv.state === "open") { conv.state = "sent"; conv.sentAt = conv.lastHumanIn; }
    if (conv.pending && conv.pending.kind === "followup") conv.pending = null;
    conv.unread = (conv.unread || 0) + 1;
    await saveConv(env, conv);
    await boxItem(env, origin, "reply", conv, `A reply from ${rec.name}.`, { collapse: conv.unread > 1 });
    return new Response(null, { status: 302, headers: { location: here } });
  }
  const msgs = await saidHtml(request, env, conv, rec, `${url.pathname}?s=${s}`, Number(url.searchParams.get("before") || 0) || null);
  return html(`${INBOX_HEAD(`With ${me}`)}<body><main class="flow"><h1 class="on">${esc(rec.name)} <span class="pill">with ${esc(me)}</span></h1>
<p class="note">This page is yours alone, for this one conversation. It works until ${timeHtml(rec.exp, "full", HOST.zone(request))}; ${esc(me)} can renew it.</p>
${msgs}
<form class="write" method="POST" action="${esc(url.pathname)}"><input type="hidden" name="s" value="${esc(s)}"><label for="text">${esc(word("k.write", { owner: me }))}</label><input id="text" name="text" type="text" autocomplete="off" maxlength="${MAX_TEXT}" required><button type="submit">${esc(word("k.send"))}</button></form>
${own}</main></body></html>`);
}

