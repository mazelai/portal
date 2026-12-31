// The owner's side: the private link, the first hour, keeping the portal, the front page and the recovery page.
// The setup key. It is NOT the mailbox key: it is a separate credential that exists only while the
// portal is unclaimed, and it dies the moment someone claims the portal. The welcome page shows
// this one, so a passer-by who reads that page during the window cannot still be inside the mailbox
// a year later. The cost is one re-paste after setup, which the claim tells the agent to ask for.
// A portal that was given its own private link has no setup key: whoever opened it was handed that link already, so
// one on the page would only be for a stranger.
const givenLink = (env) => !!(env.INBOX_TOKEN && String(env.INBOX_TOKEN).trim());
async function setupToken(env) {
  if (givenLink(env)) return null;
  if ((await isClaimed(env)) || (await env.MAILBOX.get(FOR_BACKUP))) return null;
  if (Date.now() > (await firstSeen(env)) + CLAIM_WINDOW_MIN * 60000) return null;
  let key = await env.MAILBOX.get("config:setup-key");
  if (!key) {
    key = [...crypto.getRandomValues(new Uint8Array(32))].map((b) => b.toString(16).padStart(2, "0")).join("");
    await env.MAILBOX.put("config:setup-key", key);
  }
  return key;
}

async function hostToken(env) {
  if (env.INBOX_TOKEN && String(env.INBOX_TOKEN).trim()) return String(env.INBOX_TOKEN).trim();
  // A one-click deploy cannot set a secret, so a portal without INBOX_TOKEN derives its key from
  // its own signing key, which is minted once on first boot. Deriving rather than minting a second
  // random value means there is only ever one secret to race on, and SHA-256 keeps it one-way.
  const s = await getSigning(env);
  const bytes = await crypto.subtle.digest("SHA-256", new TextEncoder().encode("mazel/inbox-key/v1:" + s.priv.d));
  return [...new Uint8Array(bytes)].map((b) => b.toString(16).padStart(2, "0")).join("");
}
// The private link the owner got from their own page stands in place of the one the host gave. Only a fingerprint of it
// is kept, so it can not be read out of here later. It holds for as long as the host's own stays the same: a new one set
// from Terminal comes later, and wins.
const NEW_LINK = "config:new-link";
const hostMark = async (env) => (env.INBOX_TOKEN && String(env.INBOX_TOKEN).trim() ? sha256(`mazel/host/v1:${await hostToken(env)}`) : "own");
async function newLinkOf(env) { const l = await getObj(env, NEW_LINK); return l && l.hash && l.host === (await hostMark(env)) ? l : null; }
// What stands for the private link: the link's own fingerprint, whichever of the two it is.
const linkPrint = (token) => sha256(`mazel/private-link/v1:${token}`);
const printNow = async (env) => { const l = await newLinkOf(env); return l ? l.hash : linkPrint(await hostToken(env)); };
// On a person's own machine the AI there goes on using that machine's own key. A private link made for another AI stands beside it.
const isPrivateLink = async (env, offered) => { if (!offered) return false; const p = await linkPrint(String(offered)); return sameText(p, await printNow(env)) || (!!env.OWN_DOOR && sameText(p, await linkPrint(await hostToken(env)))); };
const sameText = (a, b) => { if (a.length !== b.length) return false; let d = 0; for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i); return d === 0; };

// The claim. A portal belongs to nobody until someone tells it who they are, which is the first
// update_card. Until then GET / hands out the setup link, so a one-click deploy can be picked up
// with no other visit; after it, / is the public card page and the link is never shown again.
const CLAIM_WINDOW_MIN = 60;
const UNCLAIMED_HANDLES = new Set(["", ...["unnamed", "you", "someone"].map((n) => n + AT_MAZEL)]);

async function isClaimed(env) {
  if (await env.MAILBOX.get("config:claimed")) return true;
  // A portal whose handle was set at deploy time, or one that predates the claim, is already
  // someone's: never show a setup link for it.
  const h = String(env.HANDLE || "").trim().toLowerCase();
  if (h && !UNCLAIMED_HANDLES.has(h)) return true;
  const md = await env.MAILBOX.get(MEMORY_KEY);
  if (md) {
    const ch = (parseMemory(md).handle || "").trim().toLowerCase();
    if (ch && !UNCLAIMED_HANDLES.has(ch)) return true;
  }
  return false;
}

// Claiming retires the setup key in the same breath as recording the owner, and with it whatever somebody may have opened
// with that key while nobody owned the portal: every sign-in, every inbox link and every phone.
async function claimPortal(env) {
  await env.MAILBOX.put("config:claimed", new Date().toISOString());
  await env.MAILBOX.delete("config:setup-key");
  for (const prefix of ["session:", "ilink:", "push:"]) for (const { name } of await listAll(env.MAILBOX, prefix)) await env.MAILBOX.delete(name);
}

async function firstSeen(env) {
  const raw = await env.MAILBOX.get("config:opened");
  if (raw) return Date.parse(raw);
  const now = new Date().toISOString();
  await env.MAILBOX.put("config:opened", now);
  return Date.parse(now);
}

async function authorized(request, url, env) {
  const header = request.headers.get("authorization") || "";
  const bearer = header.startsWith("Bearer ") ? header.slice(7) : null;
  const qs = url.searchParams.get("token");
  const offered = bearer || qs;
  if (!offered) return false;
  // From outside, a portal on a person's own machine opens to the private link its owner made, and to nothing else.
  if (env.OWN_DOOR && !env.OWN_CALL) { const l = await newLinkOf(env); return !!l && sameText(await linkPrint(String(offered)), l.hash); }
  if (await isPrivateLink(env, offered)) return true;
  // The setup key works too, but only while the portal is unclaimed and inside the window.
  const setup = await setupToken(env);
  return !!setup && offered === setup;
}

// Public homepage. For a claimed portal: the card and the talk address, never the token, never a
// connector URL. For one nobody has claimed yet: the setup link, for CLAIM_WINDOW_MIN minutes.
// A peer proves who they are the same way everything else here does: they sign, and the signature
// is checked against the key on the card this portal already holds for them. No new credential,
// nothing stored, and a peer can never talk themselves up a tier they were not put at.
const PULL_MAX_MS = 10 * 60 * 1000;
// Asking another portal what it holds for us, signed as ourselves. The same mechanism as the
// tiered pull, used in the other direction.
async function tierForPull(env, handle, params, origin) {
  const exp = Number(params.get("e") || 0);
  const sig = params.get("sig") || "";
  if (!exp || !sig) return null;
  // Bounded, and bound to this portal. Signing only {as, e} made one signature a bearer credential
  // that worked at every portal holding that card, for as long as the signer chose.
  if (Date.now() > exp || exp - Date.now() > PULL_MAX_MS) return null;
  const card = (await knownCards(env)).find((c) => c.handle === String(handle).toLowerCase());
  // Connected, or with the yes to it already given and on its way to them.
  // Only while that request is open: a yes to somebody who was removed since is not a yes today (review 2, 1).
  const yesSent = async () => (await kvList(env, "intro:")).some((i) => i.connect && i.direction === "received" && i.state === "proposed" && i.yesAt && i.from && i.from.handle === card.handle && i.from.publicKey === card.publicKey);
  if (!card || !card.publicKey) return null;
  // Blocked is refused here like everywhere else, by the key and by the handle (review 2, 2).
  if ((await blockedKey(env, card.publicKey)) || (await blockedHandle(env, card.handle))) return null;
  if (!(isConnected(card) || (await yesSent()))) return null;
  const ok = await verifyPayload({ as: String(handle).toLowerCase(), e: exp, at: origin, alg: params.get("alg"), sig }, card.publicKey);
  return ok ? "tribe" : null;
}
// The other side of that: a contact's card as it is for this portal's owner. Anybody else's card is the
// one everybody sees.
async function cardOf(env, person) {
  const u = new URL(person.url || person.cardUrl);
  if (isConnected(person)) {
    const as = String((await getCard(env)).handle).toLowerCase(), e = Date.now() + PULL_MAX_MS / 2;
    const { alg, sig } = await signPayload(env, { as, e, at: u.origin });
    const mine = await readCard(env, `${u.origin}/card?${new URLSearchParams({ as, e: String(e), alg, sig })}`);
    if (mine) return mine;
  }
  return readCard(env, u.href);
}

async function handleRoot(env, origin, request = null) {
  if (await ownerBrowser(env, request)) await wokenUp(env, origin);
  const shut = await movingOf(env);
  if (shut && shut.to) return shut.backup && (await ownerBrowser(env, request)) ? closedPage(env, shut) : new Response(null, { status: 308, headers: { location: `${shut.to}/`, "cache-control": "no-store" } });
  const theirs = await HOST.front(env, origin, request); if (theirs) return theirs;
  const claimed = await isClaimed(env);
  // An empty portal that waits for a backup, and any empty one on a person's own machine: only its owner gets further.
  if (!claimed && ((await env.MAILBOX.get(FOR_BACKUP)) || (env.OWN_DOOR && ownerCode(env)))) return String((request && request.headers.get("accept")) || "").includes("text/html")
    ? goTo((await ownerBrowser(env, request)) ? "/own/open" : "/own") : new Response("Nothing here yet.\n", { headers: { "content-type": "text/plain; charset=utf-8", "cache-control": "no-store" } });
  if (!claimed) {
    const token = await setupToken(env);
    const wantsHtml = token && String((request && request.headers.get("accept")) || "").includes("text/html");
    if (wantsHtml) {
      return new Response(WELCOME_PAGE(`${origin}/mcp?token=${token}`), { headers: { "content-type": "text/html; charset=utf-8", "cache-control": "no-store" } });
    }
  }
  if (claimed && String((request && request.headers.get("accept")) || "").includes("text/html")) return frontPage(env, origin, request);
  const body = claimed
    ? `${usernameOf(await getCard(env)) || "someone"} has a Mazel portal here.\nCard: ${origin}/card\nTalk: POST ${origin}/a2a (JSON-RPC message/send)\n`
    : await welcomePage(env, origin);
  return new Response(body, { headers: { "content-type": "text/plain; charset=utf-8", "cache-control": "no-store" } });
}

// ---- whose browser this is ----
// A mark in the owner's browser. It is signed by this portal, says nothing about anybody, and lasts 30 days.
const OWN = "mz_own", OWN_MS = 30 * 24 * 3600 * 1000, SHOWN = "config:link-shown", AI_ON = "config:ai-connected", FOR_BACKUP = "config:for-backup";
// The mark is tied to the private link too, so a new link signs every other browser out.
const ownMark = async (env, e) => linkMac(env, `own.${e}.${await printNow(env)}`);
const ownCookie = async (env, e = Date.now() + OWN_MS) => `${OWN}=${e}.${await ownMark(env, e)}; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=${OWN_MS / 1000}`;
const NO_OWN_MARK = `${OWN}=; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=0`;
const goTo = (location, headers = {}) => new Response(null, { status: 303, headers: { location, "cache-control": "no-store", "referrer-policy": "no-referrer", ...headers } });
async function ownerBrowser(env, request) {
  const m = String((request && request.headers.get("cookie")) || "").match(/(?:^|;\s*)mz_own=(\d{13})\.([\w-]{32})(?:;|$)/);
  return m && Number(m[1]) > Date.now() && m[2] === (await ownMark(env, m[1])) ? Number(m[1]) - OWN_MS : null;
}
// Is an AI connected? It is written down the first time one says hello. A portal from before that was written down was
// set up by an AI, and so was one on a person's own machine.
const aiOn = async (env) => !!(await env.MAILBOX.get(AI_ON)) || (!HOST.fromSetupPage(env) && !(await newLinkOf(env)) && (await isClaimed(env)));
// Whose portal this is, in any browser: a code that only its owner can read, where
// the portal runs. It works for as long as the portal does. The tries are counted for each network
// address, so a stranger who guesses never locks the owner out. The code is 24 random characters, so nobody guesses it.
const CODE_TRIES = 10;
const ownerCode = (env) => (String(env.OWNER_CODE || "").trim().length >= 12 ? String(env.OWNER_CODE).trim() : null);
const isOwnerCode = async (env, typed) => !!ownerCode(env) && (await linkMac(env, `code.${String(typed || "").trim()}`)) === (await linkMac(env, `code.${ownerCode(env)}`));
const codeTry = async (env, request) => underCap(env, `own-code:${await addressKey(env, callerOf(request))}`, CODE_TRIES);
const codeBox = (name = "code") => `<label>${esc(word("own.code"))}<br><input name="${name}" type="password" autocomplete="off" required style="font:inherit;width:100%;box-sizing:border-box;padding:12px;border:1px solid"></label>`;
const codeWhere = (env) => esc(word(env.OWN_DOOR ? "own.code.where.here" : "own.code.where"));
async function handleMine(env, origin, request) {
  if (await ownerBrowser(env, request)) return goTo("/");
  if (!ownerCode(env)) return linkPage("Nothing to do here", `<p><a class="go" href="/card">See the card</a></p>`, null, null);
  let bad = "";
  if (request.method === "POST") {
    const typed = new URLSearchParams((await request.text()).slice(0, 2000)).get("code");
    // Counted before it is looked at, so guessing is slow whoever does it.
    if (!(await codeTry(env, request))) bad = word("own.code.many");
    else if (await isOwnerCode(env, typed)) return goTo("/", { "set-cookie": await ownCookie(env) });
    else bad = word("own.code.no");
  }
  return itemHtml("Go to my portal", `<h1>${esc(word("own.code.top"))}</h1><p>${esc(word(env.OWN_DOOR ? "own.code.p.here" : "own.code.p"))}</p>
<form method="post" action="/own"><p>${codeBox()}</p>${bad ? `<p role="alert">${esc(bad)}</p>` : ""}<p><button class="go" type="submit">${esc(word("own.code.go"))}</button></p></form>
<p class="note">${codeWhere(env)}</p>`, null, bad ? 403 : 200, "'self'");
}
// The pages behind the owner's page. Each asks for the mark first, and everything that changes something is a press.
const formKey = (env) => printNow(env).then((p) => linkMac(env, `own-form.${dayNow()}.${p}`));
const pressTo = async (env, action, label, { cls = "line", more = "" } = {}) => `<form method="post" action="${action}">${more}<input type="hidden" name="k" value="${await formKey(env)}"><button class="${cls}" type="submit">${esc(label)}</button></form>`;
async function handleOwn(env, origin, request, url) {
  if (url.pathname === "/own") return handleMine(env, origin, request);
  if (url.pathname === "/own/check" && request.method === "POST") return selfCheck(env, origin, request);
  if (!(await ownerBrowser(env, request))) return goTo("/own");
  const press = request.method === "POST", type = String(request.headers.get("content-type") || "");
  const form = !press ? null : /^multipart\/form-data/.test(type) ? await smallForm(request) : new URLSearchParams((await request.text()).slice(0, 4000));
  if (press && (!form || form.get("k") !== (await formKey(env)))) return itemHtml("Mazel", `<h1>That did not send</h1><p>The page was stale. Go back and try again.</p>`, null, 403);
  // The page with the private link waits for this. On an empty portal it stays, with what to say to the AI, until the card is there.
  if (url.pathname === "/own/connected") return json({ on: (await isClaimed(env)) && (await aiOn(env)) });
  if (url.pathname === "/own/inbox" && press) return goTo(isWelcome(form.get("to")) ? `/inbox/t/${WELCOME}` : "/inbox", { "set-cookie": setCookie(await newSession(env)) });
  if (url.pathname === "/own/link" && !(await movingOf(env))) return newLinkPage(env, origin, press);
  if (url.pathname === "/own/backup" && !(await movingOf(env)) && (await isClaimed(env))) return backupPage(env, origin, form, url);
  if (url.pathname === "/own/open") return openBackupPage(env, origin, form);
  if (url.pathname === "/own/here") return useThisOne(env, origin, press);
  return goTo("/");
}
// "Claude is connected." where the AI said its name when it connected, and "Your AI" where it did not. On a person's own machine
// the AI there needs no link, so before one has said hello only the portal is spoken of.
async function aiSaid(env, alone = false) {
  if (alone && !(await env.MAILBOX.get(AI_ON))) return esc(word("own.live"));
  const ai = await env.MAILBOX.get(THEIR_AI); return esc(ai && ai !== "other" ? word("own.on.is", { ai: word(`fresh.${ai}`) }) : word("own.on"));
}
async function frontPage(env, origin, request) {
  const handle = usernameOf(await getCard(env)) || "someone", since = await ownerBrowser(env, request), on = await aiOn(env), at = `${origin}/card`, alone = !!env.OWN_DOOR && !(await newLinkOf(env));
  if (!since) {
    const ask = await HOST.isItYours(env, origin, on);
    return itemHtml(`${handle} on Mazel`, `<h1>${esc(handle)}</h1><p><a class="go" href="/card">${esc(word("own.see"))}</a></p>${ask ? ask.html : ""}${ownerCode(env) ? (ask && ask.script ? '<p class="note">Yours, in another browser? <a href="/own">Use your code</a></p>' : `<p class="note">${esc(word("own.yours"))} <a href="/own">${esc(word("own.use"))}</a></p>`) : ""}`,
      ask ? ask.script : null, 200, "'none'", ask ? ask.may : "");
  }
  const w = (k) => esc(word(k)), top = await HOST.top(env, origin);
  // One thing at a time, until the welcome message has been opened: the step of setup that is left, then their AI, then the message.
  if (!(await welcomeOpened(env))) {
    if (top && !on) return itemHtml("Your Mazel portal", top, null);
    if (!on) return itemHtml("Your Mazel portal", `<h1>${w("own.live")}</h1><p><a class="go" id="connect" href="${env.OWN_DOOR ? "/own/link" : esc(await signedLink(env, origin, "/link", { v: 1 }))}">${w("own.connect")}</a></p>`, null);
    return itemHtml("Your Mazel portal", `<h1>${await aiSaid(env, alone)}</h1><p>${w("own.message")}</p>${await pressTo(env, "/own/inbox", word("own.message.go"), { cls: "go", more: `<input type="hidden" name="to" value="${WELCOME}">` })}`, null, 200, "'self'");
  }
  const inbox = await pressTo(env, "/own/inbox", word("own.inbox"), { cls: on ? "go" : "line" });
  return itemHtml("Your Mazel portal", `${top}<h1>${w("own.top")}</h1>${top ? "" : await newVersionHtml(env, origin)}
<div class="panel" style="margin-bottom:24px"><small>${w("own.card")}</small><br><a href="/card">${esc(at.replace("https://", ""))}</a></div>
${alone ? `<p>${w("own.here")}</p><p><a class="go line" href="/own/link">${w("own.connect")}</a></p>` : on ? `<p>${await aiSaid(env)}</p>` : env.OWN_DOOR ? "" : `<p><a class="go" id="connect" href="${esc(await signedLink(env, origin, "/link", { v: 1 }))}">${w("own.connect")}</a></p><p>${w("own.then")}</p>`}${inbox}
<h2>${w("own.reach")}</h2>
<p><button id="copy" class="line" type="button">${w("own.copy")}</button></p><code id="link" hidden>${esc(at)}</code>
<hr style="border:0;border-top:1px solid var(--ink);margin:40px 0 0"><p class="note" style="margin:12px 0 0">${w("own.more")}</p>
${alone ? "" : `<h2>${w("own.link")}</h2><p>${w("own.link.p")}</p><p><a class="go line" href="/own/link">${w("own.link.new")}</a></p>`}
<h2>${w("own.backup")}</h2><p>${w("own.backup.p")}</p><p><a class="go line" href="/own/backup">${w("own.backup.go")}</a></p>
<p class="note" style="margin-top:40px">${esc(word("own.version", { v: PORTAL_VERSION }))}</p>`, `var b = document.getElementById("copy"), t = document.getElementById("link");
b.addEventListener("click", function () { function pick() { t.hidden = false; var r = document.createRange(); r.selectNodeContents(t); var s = getSelection(); s.removeAllRanges(); s.addRange(r); b.textContent = "Press copy"; }
  if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(t.textContent).then(function () { b.textContent = "Copied"; setTimeout(function () { b.textContent = "Copy my card's link"; }, 1600); }, pick); else pick(); });`, 200, "'self'");
}
// A new private link, made here and shown once. The AI that had the old one is out until it is given this one, and every
// other browser is signed out. The name, the card and the links given to other people stay: they do not hang on this link.
const claudeAdds = (link) => `https://claude.ai/customize/connectors?modal=add-custom-connector&connectorName=Mazel&connectorUrl=${encodeURIComponent(link)}`;
// The page "Connect your AI": which one, and then what to press for that one. The private link is never written out on it, or
// on any page: a button copies it, and Claude's own window gets it filled in. It stands in the page for as long as it is open.
const connectHtml = (link, ai = "", lead = "") => {
  const w = (k) => esc(word(k)), at = ["claude", "chatgpt"].includes(ai) ? ai : ai ? "other" : "ask";
  const part = (id, inside) => `<section data-ai="${id}"${id === at ? "" : " hidden"}>${inside}</section>`, one = (id, top, steps) => part(id, `<h1>${w(top)}</h1>${lead ? `<p>${esc(lead)}</p>` : ""}<ol class="steps">${steps.map((s) => `<li><div>${s}</div></li>`).join("")}</ol><p><a class="under" href="#" data-to="ask">${w("connect.other")}</a></p>`);
  const copy = `${w("connect.copy.1")}${copyButton(link)}`;
  return `<style>[data-ai] .go{display:flex;width:100%;max-width:420px;box-sizing:border-box;margin:14px 0 6px}[data-ai] .steps{margin-top:20px}</style><noscript><style>[data-ai]{display:block!important}</style></noscript>
${part("ask", `<h1>${w("connect.which")}</h1>${[["claude", "connect.is.claude"], ["chatgpt", "connect.is.chatgpt"], ["other", "connect.is.other"]].map(([to, say]) => `<button class="go" type="button" data-to="${to}">${w(say)}</button>`).join("")}`)}
${one("claude", "connect.claude", [`${w("connect.claude.1")}<a class="go" href="${esc(claudeAdds(link))}" target="_blank" rel="noreferrer">${w("link.claude")}</a>`, w("connect.say")])}
${one("chatgpt", "connect.chatgpt", [copy, w("connect.chatgpt.2"), w("connect.say")])}
${one("other", "connect.top", [copy, w("connect.other.2"), w("connect.say")])}`;
};
const copyButton = (link) => `<button class="go" type="button" data-copy="${esc(link)}">${esc(word("connect.copy"))}</button>`;
// A press copies what the button holds, and the button says so. Where a browser has no clipboard it is done the old way.
const COPIES_JS = `document.addEventListener("click", function (e) {
  var b = e.target.closest("[data-copy]"); if (!b) return;
  var said = function () { b.textContent = "Copied"; }, old = function () { var t = document.createElement("textarea"); t.value = b.dataset.copy; t.setAttribute("readonly", ""); t.style.position = "fixed"; t.style.opacity = "0"; document.body.appendChild(t); t.select(); t.setSelectionRange(0, t.value.length); var ok = false; try { ok = document.execCommand("copy"); } catch (x) {} t.remove(); if (ok) said(); };
  if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(b.dataset.copy).then(said, old); else old();
});`;
// Once their AI says hello this page goes on by itself, in the browser of the portal's owner.
const CONNECT_JS = (mine) => `(function () {
  var all = [].slice.call(document.querySelectorAll("[data-ai]"));
  document.addEventListener("click", function (e) {
    var to = e.target.closest("[data-to]");
    if (to) { e.preventDefault(); all.forEach(function (s) { s.hidden = s.dataset.ai !== to.dataset.to; }); scrollTo(0, 0); }
  });
  ${mine ? `var n = 0, look = function () { if (document.visibilityState === "visible") window.fetch("/own/connected", { credentials: "same-origin", cache: "no-store" }).then(function (r) { return r.ok ? r.json() : {}; }).then(function (o) { if (o.on) location.replace("/"); }, function () {}); };
  var t = setInterval(function () { if (++n > 240) clearInterval(t); else look(); }, 5000); document.addEventListener("visibilitychange", look);` : ""}
})();${COPIES_JS}`;
const connectPage = async (env, link, { mine = true, lead = "", under = "" } = {}) => itemHtml(word("connect.top"), `${connectHtml(link, (await env.MAILBOX.get(THEIR_AI)) || "", lead)}${under}`, CONNECT_JS(mine), 200, "'none'", mine ? "'self'" : "");
async function newLinkPage(env, origin, press) {
  const w = (k) => esc(word(k)), first = !!env.OWN_DOOR && !(await newLinkOf(env)), moves = env.ADDRESS_MOVES ? `<p class="note">${w("link.moves")}</p>` : "";
  if (!press && first) return itemHtml(word("own.connect"), `<h1>${w("own.connect")}</h1><p>${w("connect.first")}</p><p>${w("link.2")}</p>${moves}
${await pressTo(env, "/own/link", word("own.connect"), { cls: "go" })}<p><a class="under" href="/">${w("link.no")}</a></p>`, null, 200, "'self'");
  if (!press) return itemHtml(word("link.ask"), `<h1>${w("link.ask")}</h1><p>${w("link.two")}</p><ol class="steps"><li><div>${w("link.1")}</div></li><li><div>${w("link.2")}</div></li></ol><p>${w("link.stay")}</p>
${await pressTo(env, "/own/link", word("link.go"), { cls: "go" })}<p><a class="under" href="/">${w("link.no")}</a></p>`, null, 200, "'self'");
  const token = [...crypto.getRandomValues(new Uint8Array(32))].map((b) => b.toString(16).padStart(2, "0")).join(""), link = `${origin}/mcp?token=${token}`;
  await env.MAILBOX.put(NEW_LINK, JSON.stringify({ hash: await linkPrint(token), host: await hostMark(env), at: new Date().toISOString() }));
  await env.MAILBOX.put(SHOWN, new Date().toISOString()); await env.MAILBOX.delete(AI_ON);
  const page = await connectPage(env, link, { lead: first ? "" : word("link.new.p"), under: moves });
  page.headers.append("set-cookie", await ownCookie(env));
  return page;
}

async function handleClaimLink(env, origin, draft, params, write) {
  if (await isClaimed(env)) {
    return linkPage("Already set up", `<p>This portal already belongs to ${esc(usernameOf(await getCard(env)))}. To change the card, tell your AI what changed.</p>`, null, null);
  }
  // The page shows each sentence and its button is their own yes, so nothing waits after it.
  let card = await getCard(env);
  const sentences = (draft.items || []).length ? planCard(card, { items: draft.items, persona: draft.persona }, { ...(await guardKnows(env, draft.names)), sayings: sayingsKnown(await sayingsBook(env)) }, [], true) : null;
  if (!write) return linkPage("Your Mazel card", draftHtml(draft, sentences && sentences.card), "Save it and open a portal", params);

  if (sentences) { card = { ...sentences.card, refreshed: dayNow() }; await keep(env, "config:setup", { at: new Date().toISOString(), handleByAgent: true, done: cardBar(card).met }); }
  card = applyCardChange(card, { handle: usernameOf(draft), ...(sentences ? {} : { persona: draft.persona }), ...((draft.have || []).length ? { add_have: draft.have, witnesses: draft.witnesses || [] } : {}), confirmed: true }).card;
  for (const n of draft.need || []) {
    card = applyCardChange(card, { add_need: n.tag, need_visibility: n.visibility, confirmed: true }).card;
  }
  await saveCard(env, card, origin);
  const connector = `${origin}/mcp?token=${await hostToken(env)}`;
  // Shown here and nowhere else, ever. This portal keeps a hash of it and cannot show it again.
  const recovery = await mintRecovery(env, card.handle);
  await claimPortal(env);
  return itemHtml("Your portal is open", `<h1>Your portal is open</h1><p>This portal is <strong>${esc(usernameOf(card))}</strong> from now on. Your card is live at <a href="${esc(origin)}/card">${esc(origin)}/card</a>, and your NEEDS go out now.</p><p>The setup link you pasted has stopped working. This one takes its place in your AI's connector settings.</p>${copyButton(connector)}
<h2>Your recovery code</h2><p>Write this down somewhere that is not this machine. If you ever lose this portal and open a new one, this code is what proves <strong>${esc(usernameOf(card))}</strong> is yours, so you keep your username and everyone you have met keeps reaching you. It is shown once and this portal cannot show it again.</p><pre>${esc(recovery)}</pre>`, COPIES_JS);
}

// The code is minted and shown HERE and nowhere else. Not in a tool result, not in the box, not in
// a pulse line: a chat transcript is copied, synced and summarised by things nobody chose, and this
// is the one secret a person has to keep off their machine. So the agent can only hand over a link
// to this page, the person opens it in their own browser, and the page shows the code once.
//
// The link alone is not enough. It sits in a chat transcript for half an hour, and whoever opened it
// first would have walked away with the one thing that moves the name (finding 1, 2026-11-02). So the
// button also asks for the owner's code. Not for the private link: their AI has that one, and no AI
// may make this code (2026-12-25).
const recoveryAsk = (env) => `<p>${esc(word("own.code.ask"))}<br>${codeBox("mine")}</p><p class="note">${codeWhere(env)}</p>`;
// The directory keeps the code it has unless the old one comes with the new one: whoever steals the
// key could otherwise set a code of their own (review of 2026-12-17, H4).
const OLD_CODE_ASK = `<label>${esc(word("recovery.old"))}
<input type="text" name="old" autocomplete="off"></label>`;
async function replaceRecovery(env, origin, card, held, typed) {
  const old = String(typed || "").trim();
  // When the directory kept another code than this portal's, this portal cannot tell a right one from a
  // wrong one, and the directory can (N5).
  if (old && !held.kept && (await recoveryHashOf(old, held.handle || card.handle)) !== held.hash) return { no: "That is not the code this portal has on file. Nothing was changed." };
  const code = await mintRecovery(env, card.handle);
  // Until the portal has its username the directory holds no code for it. The new one goes there with the username.
  if (!directoryUrl(env) || !mazelName(card.handle) || !(await HOST.settled(env))) return { code };
  const back = async (no) => { await env.MAILBOX.put("config:recovery", JSON.stringify(held)); return { no }; };
  const record = await handleRecord(env, origin, card);
  const r = await directoryPost(env, "/publish", old ? { record, recoveryCode: old } : record);
  if (!r.ok) return back("The directory could not be reached just now, so nothing was changed. The code you have still works. Try again in a few minutes.");
  if (r.body && r.body.recovery === "kept") return back(old ? "That is not the code the directory has for this username. Nothing was changed." : "The directory keeps the code it has, because the old one did not come with the new one. Nothing was changed. Anybody holding this portal's key could ask for the same thing, so it needs the code you have now.");
  return { code };
}
// The private link opens everything here, for good, so it is never said in a chat: it is shown once,
// on this page, to whoever presses the button (M2). A chat that is read later has an address in it
// that shows nothing any more.
async function handlePrivateLink(env, origin, params, write, request) {
  // In the browser they set this up in, it can be opened again until an AI is connected: there is no
  // Terminal to get a new one from. Anywhere else it is shown once, after a press.
  const owner = await ownerBrowser(env, request), on = await aiOn(env), again = await newLinkOf(env);
  if (owner && on) return linkPage("Your AI is connected", `<p>There is nothing more to do here.</p><p><a class="go" href="${esc(origin)}/card">See my card</a></p>`, null, null);
  // One made on the owner's page is not kept here, only its fingerprint, so it can not be shown again to anybody.
  if (owner && again) return itemHtml("Already shown", `<p>${esc(word("link.shown"))}</p><p><a class="go line" href="/own/link">${esc(word("own.link.new"))}</a></p>`, null);
  if (!owner && (again || (await env.MAILBOX.get(SHOWN)))) return linkPage("Already shown", `<p>${esc(word("link.once"))}</p>${HOST.fromSetupPage(env) && !on ? `<p>If you lost it, open <a href="${esc(origin)}/">your portal</a> in the browser you set it up in.</p>` : `<p>${esc(word("link.lost"))}</p><p><a class="go line" href="/">${esc(word("own.out.go"))}</a></p>`}`, null, null);
  if (!write && !owner) return linkPage(word("connect.top"), `<p>${esc(word("connect.once"))}</p>`, word("own.connect"), params);
  await env.MAILBOX.put(SHOWN, new Date().toISOString());
  const link = `${origin}/mcp?token=${await hostToken(env)}`;
  return connectPage(env, link, { mine: !!owner });
}
async function handleRecoveryLink(env, origin, params, write, request) {
  if (!ownerCode(env)) return linkPage("Your recovery code", `<p>${esc(word("recovery.none"))}</p><p>${esc(word("recovery.nothing"))}</p>`, null, null);
  const card = await getCard(env);
  const held = await recoveryOf(env);
  const replacing = String(params.get("replace") || "") === "1";
  if (write && (!(held && held.hash) || replacing)) {
    if (!(await codeTry(env, request))) return linkPage("Your recovery code", `<p>${esc(word("own.code.many"))}</p><p>${esc(word("recovery.nothing"))}</p>`, null, null);
    if (!(await isOwnerCode(env, params.get("mine")))) return linkPage("Your recovery code", `<p><strong>${esc(word("own.code.no"))}</strong></p><p>${esc(word("recovery.nothing"))}</p>`,
      replacing ? "Replace my code" : "Show me my code", params, replacing ? { replace: "1" } : null, (replacing ? OLD_CODE_ASK : "") + recoveryAsk(env));
  }
  if (held && held.hash && !(write && replacing)) {
    // Shown rather than replaced. A code is replaced only by pressing the button that says so, so a
    // reloaded page, a double submit or a form left open overnight cannot quietly throw away the
    // code on the person's piece of paper.
    return linkPage("You already have a recovery code",
      `<p>This portal set a recovery code for <strong>${esc(usernameOf(card))}</strong> on ${timeHtml(held.at, "full")}. It keeps only a hash of it, so it cannot show you the code again.</p>`
      + `<p>Think somebody else has seen it? Replace it. You get a new code, shown once, here, and the old one is worthless from then on. The directory asks for the old code before it takes a new one.</p>`
      + `<p class="note">Nothing else changes: not your key, not your card, not a single thread. Replacing it is only about the piece of paper.</p>`,
      "Replace my code", params, { replace: "1" }, OLD_CODE_ASK + recoveryAsk(env));
  }
  if (!write) {
    return linkPage("Make a recovery code",
      `<p>Your username lives in the directory, tied to the key only this portal holds. If you lose this portal, that key is gone, and nothing can prove the username was yours - it sits on a dead key and people's agents go on refusing your messages.</p>`
      + `<p>A recovery code is the one thing that proves it. It is shown on the next screen, once. This portal keeps only a hash of it and can never show it again.</p>`
      + `<p class="note">Write it down somewhere that is not this machine.</p>`,
      "Show me my code", params, null, recoveryAsk(env));
  }
  const made = replacing && held && held.hash ? await replaceRecovery(env, origin, card, held, params.get("old")) : { code: await mintRecovery(env, card.handle) };
  if (made.no) return linkPage("Not replaced", `<p>${esc(made.no)}</p>`, "Replace my code", params, { replace: "1" }, OLD_CODE_ASK + recoveryAsk(env));
  const code = made.code;
  return linkPage(replacing ? "Your new recovery code" : "Your recovery code",
    (replacing ? `<p>Replaced. The code you had no longer works, and whoever has it can do nothing with it.</p>` : "")
    + `<p>For <strong>${esc(usernameOf(card))}</strong>. Shown once - this portal keeps only a hash of it from here on.</p>`
    + `<pre>${esc(code)}</pre>`
    + `<p>Write it down somewhere that is not this machine. If you ever lose this portal, open a new one, pick the same username, and give this code to your agent: the username comes back to you with no step on anybody else's side.</p>`
    + `<p class="note">The Mazel directory gets a fingerprint of it within half an hour. The code itself never leaves this page.</p>`,
    null, null);
}

async function handleIntroLink(env, origin, payload, params, write) {
  const raw = await env.MAILBOX.get(`intro:${payload.introId}`);
  if (!raw) return linkError(`That introduction is no longer in this Mazel inbox.`);
  const intro = JSON.parse(raw);
  const who = await usernameFor(env, intro.from && intro.from.handle);
  if (intro.state !== "proposed") {
    if (intro.state === "lapsed") return linkError(`That introduction is no longer in this Mazel inbox.`);
    return linkPage("You already said yes or no", `<p>Nothing more to do.</p>`, null, null);
  }
  if (!write) {
    return linkPage(word(payload.decision === "accepted" ? "r.page.yes" : "r.page.no"),
      `<dl><dt>From</dt><dd>${esc(who)}</dd><dt>Why</dt><dd>${esc(intro.why || "")}</dd>${(intro.path || []).length ? `<dt>Path</dt><dd>${esc((intro.path || []).map((h) => usernameOf({ handle: h })).join(" → "))}</dd>` : ""}${payload.note ? `<dt>Your note back</dt><dd>${esc(payload.note)}</dd>` : ""}</dl><p class="note">Nothing is sent until you press the button. ${payload.decision === "accepted" ? "You are connected only if they said yes too." : "A no closes it cleanly, and they are told nothing more than that."}</p>`,
      word(payload.decision === "accepted" ? "r.button.yes" : "r.button.no"), params);
  }
  const said = await respondIntro(env, origin, { intro_id: payload.introId, decision: payload.decision, note: payload.note, confirmed: true });
  return linkPage(word("r.page.sent", { said: yesNo(payload.decision) }), `<p>${esc(noWing(said).split("\n")[0])}</p><p class="note">Go back to your AI and carry on there.</p>`, null, null);
}

async function welcomePage(env, origin) {
  if (givenLink(env)) { const how = HOST.newKey(origin); return [word("open.given"), ...(how.length ? ["", word("open.new"), "", ...how] : [""])].join("\n"); }
  const msLeft = (await firstSeen(env)) + CLAIM_WINDOW_MIN * 60000 - Date.now();
  const minutes = Math.ceil(msLeft / 60000);
  if (minutes <= 0) {
    return [
      "🌀 This Mazel portal is open, but nobody has claimed it.",
      "",
      `The setup link is only shown for the first ${CLAIM_WINDOW_MIN} minutes after a portal opens, so`,
      "that nobody else can take it. To get a fresh one:",
      "",
      ...HOST.newKey(origin),
    ].join("\n");
  }
  const link = `${origin}/mcp?token=${await setupToken(env)}`;
  return [
    "🌀 Your Mazel portal is open.",
    "",
    "1. Copy this link.",
    "",
    `   ${link}`,
    "",
    "2. Paste it into your AI as a connector.",
    "   Claude: Customize, Connectors, Add custom connector, paste, then Always allow when asked.",
    "   ChatGPT: Settings, Apps, Advanced settings, Developer mode on, add a connector, paste.",
    "",
    '3. Say "mazel." It reads what it can open, lets you talk, and writes your card with you.',
    "",
    "Do this within 60 minutes. The link stops working once your card is written; your AI gives you",
    "the permanent one.",
    "",
  ].join("\n");
}

// The same three steps for a browser: big, numbered, and the link in a box with a button that
// copies it, because the one thing a person must not fumble is the link.
const WELCOME_PAGE = (link) => `<!doctype html><html lang="en"><meta charset="utf-8">
<title>🌀 Your Mazel portal is open</title><meta name="viewport" content="width=device-width,initial-scale=1">
${LOOK()}
<main>
  <h1>Your Mazel portal is open.</h1>
  <ol class="steps">
    <li><div>Copy your private link.<br>${copyButton(link)}</div></li>
    <li><div>Paste it into your AI as a connector.<br><b>Claude:</b> Customize, Connectors, Add custom connector, paste, then Always allow when asked.<br><b>ChatGPT:</b> Settings, Apps, Advanced settings, Developer mode on, add a connector, paste.</div></li>
    <li><div>Say &#8220;mazel.&#8221; It reads what it can open, lets you talk, and writes your card with you.</div></li>
  </ol>
  <p>Do this within 60 minutes. The link stops working once your card is written; your AI gives you the permanent one.</p>
</main>
<script>
  ${COPIES_JS}
</script>
</html>`;

function json(obj, status = 200) {
  return new Response(JSON.stringify(obj, null, 2), {
    status,
    headers: {
      "content-type": "application/json",
      "access-control-allow-origin": "*",
    },
  });
}

function rpcError(id, code, message) {
  return json({ jsonrpc: "2.0", id, error: { code, message } });
}

