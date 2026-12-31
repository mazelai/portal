// The portal's part for Cloudflare: the save and the username, what stands there after Claim, the way back to the setup page.
// ---- the portal's part for Cloudflare -----------------------------------------------------------------
// The words of it. Change portal/words/words.json.
// <words-cloudflare> written by portal/words/build.mjs
Object.assign(SAY, {
  "own.saved": "🌀 Your portal is yours.",
  "own.saved.2": "🌀 Your portal is yours. Step 2 of 3 is done.",
  "own.saved.at": "Its address is above, for later.",
  "own.saved.go": "Step 3 of 3: Enable portal updates (do this now)",
  "own.code.p": "Your code is in your Cloudflare account.",
  "own.code.where": "There: Workers, mazel, Settings, OWNER_CODE.",
  "own.code.none": "This portal has no owner's code yet, and it does not move without one. Update your portal at start.mazel.ai/update, and it gets one.",
  "recovery.none": "This portal has no owner's code yet, and it makes no recovery code without one. Update your portal at start.mazel.ai/update, and it gets one.",
});
// </words-cloudflare>

// ---- the save ----
// A portal the setup page made is in a temporary account at first. Its owner has an hour to save it with Claim, and Cloudflare
// deletes it when they do not. So it takes its username in the directory only once it is saved. The setup page leaves it the
// temporary permission it was made with, as a secret: account, when it was made, when the hour is over, and the permission. Cloudflare stops taking that
// permission the moment the account has an owner, so that is how the portal learns of it. A portal without one was made in its
// owner's own account.
const SAVED_IN = "config:settled", SAVE_LOOK_MS = 40000, A_MINUTE = 60000;
const untilSaved = (env) => { const m = String(env.UNTIL_SAVED || "").match(/^([^/]+)\/(\d{13})\/(\d{13})\/(.+)$/); return m ? { account: m[1], made: Number(m[2]), ends: Number(m[3]), token: m[4] } : null; };
// The hour also ends the permission. So a refusal in its last minute or after it says nothing, and only a portal that is still
// there a day later was saved. A portal that was given the permission to update itself was saved before that.
async function isSaved(env, p) {
  const now = Date.now(); if (permissionIn(env) || now > p.ends + 24 * 60 * A_MINUTE) return true;
  // In its first half minute the permission can be refused because it is new.
  if (now > p.ends - A_MINUTE || now < p.made + 30000) return false;
  const refused = async () => { try { return [401, 403].includes((await callOut(env, `https://api.cloudflare.com/client/v4/accounts/${p.account}/workers/subdomain`, { headers: { authorization: `Bearer ${p.token}` }, signal: AbortSignal.timeout(8000) })).status); } catch { return false; } };
  if (!(await refused())) return false; await nap(2000); return refused();
}
// Which account it was saved in is kept beside it, so a backup opened in another portal does not say it for that one.
async function settledHere(env) {
  const p = untilSaved(env); if (!p || (await env.MAILBOX.get(SAVED_IN)) === p.account) return true;
  if (!(await isSaved(env, p))) return false;
  await env.MAILBOX.put(SAVED_IN, p.account); return true;
}
// Until then the storage object looks every forty seconds. The run of the timer right after it takes the username and sends the card
// out. True: not saved yet, and nothing else to do.
const firstLook = (env) => (untilSaved(env) ? SAVE_LOOK_MS : timerEvery(env));
async function saveAlarm(o, env) {
  const p = untilSaved(env); if (!p) return false;
  // Storage that does not answer for a moment must not stop the timer: the next look is set before anything can go wrong.
  try { if ((await env.MAILBOX.get(SAVED_IN)) === p.account) return false; } catch { /* the look below sets the next one */ }
  await o.state.storage.setAlarm(Date.now() + SAVE_LOOK_MS);
  try { return !(await settledHere(env)); } catch (e) { console.error("save:", e && e.message); return true; }
}

// Cloudflare's page after Claim shows the portal's address inside itself. That page, and no other, gets a picture, two lines
// and a button there, and it says nothing about whose portal it is. Cloudflare lets nothing in there open a page, and lays a
// link of its own over all of it (read in its page and tried, 2026-12-27): wherever somebody presses, the portal's address
// opens in a new tab, the same as from the address above it. So the front page below is what takes them on to the last step.
// On a phone that part is about 150 high, and Cloudflare's own bar takes 48 of it, so everything gets smaller and stays inside.
const CLAIM_PAGE = "https://dash.cloudflare.com", SETUP_MS = 2 * 3600 * 1000;
// The setup page this portal was made on, for the two hours that page remembers it, and until the last step is behind them:
// the portal holds its permission, or the setup page says they were asked and are done.
async function setupOpen(env) {
  if (!/^https?:\/\/[a-z0-9.:-]+$/.test(env.SETUP_PAGE || "") || !HOST.fromSetupPage(env) || permissionIn(env)) return null;
  const s = (await setupOf(env)) || {}; return !s.finished && Date.now() - Date.parse(s.at || 0) < SETUP_MS ? env.SETUP_PAGE : null;
}
const lastStep = (setup, origin) => `${setup}/done#${origin}`;
async function savedPreview(env, origin) {
  const setup = await setupOpen(env);
  const r = itemHtml("Your Mazel portal", `<img src="/look/mark.png" alt="" width="100" height="100"><h1>${esc(word(setup ? "own.saved.2" : "own.saved"))}</h1><p>${esc(word("own.saved.at"))}</p>${setup ? `<a class="go" href="${esc(lastStep(setup, origin))}" target="_blank" rel="noopener noreferrer">${esc(word("own.saved.go"))}</a>` : ""}`, null, 200, "'none'", "", `<style>body{box-sizing:border-box;min-height:calc(100vh - 50px);margin:0;padding:0!important;display:grid;place-items:center}body main{min-height:0;margin:0;padding:16px;text-align:center}main img{display:block;margin:0 auto 20px}main h1::before{content:none!important}main h1{margin:0;font-size:clamp(20px,2.6vw,28px);line-height:1.2;text-wrap:balance}main p{margin:10px 0 0}main .go{margin-top:20px}
@media(max-height:400px){body main{padding:4px 16px}main img{width:56px;height:56px;margin-bottom:10px}main .go{margin-top:12px}}@media(max-height:300px){body main{box-sizing:border-box;width:100%;padding:0 6px;display:grid;grid-template-columns:auto 1fr;gap:0 8px;align-items:center;text-align:left}main img{grid-row:1/3;width:auto;height:46px;margin:0}main h1{font-size:14px;line-height:16px}main p{margin:0;font-size:13px;line-height:15px}main .go{grid-column:1/3;box-sizing:border-box;width:100%;min-height:0;height:48px;margin:5px 0 0;padding:0 8px;display:grid;place-items:center;text-align:center;text-wrap:balance;font-size:15px;line-height:19px}}
@media(max-height:145px){main .go{height:42px;margin-top:4px;line-height:18px;font-size:14px}main img{height:42px}main h1{font-size:13px;line-height:15px}main p{font-size:12px;line-height:14px}}@media(max-height:130px){main img{height:38px}main h1{font-size:12px;line-height:14px}main p{line-height:13px}main .go{height:32px;margin-top:2px;line-height:14px;font-size:13px}}</style>`);
  r.headers.set("content-security-policy", r.headers.get("content-security-policy").replace("frame-ancestors 'none'", `frame-ancestors ${CLAIM_PAGE}`));
  return r;
}
// ---- whose browser this is, after the setup page (spec 14.14, A4) ----
// After the claim a person may come to this portal's front page by any road, and nobody has to find a tab.
// The page asks the setup page, in the same browser, whether this portal is the one that was made there. If it
// is, and Cloudflare says it was kept, the setup page sends the browser to /keep here, which leaves a mark in
// it. The mark is signed by this portal, says nothing about anybody, and lasts 30 days. Only a portal the
// setup page made has this, and only until its private link has been shown.
// Nothing goes through a portal on the way to Cloudflare: for its first minutes a new address does not answer
// everywhere yet (Cloudflare's error 1042, about one request in thirteen, measured 2026-12-23).
async function handleKeep(env, origin, params) {
  let mine = false, known = false; if (HOST.fromSetupPage(env)) try { await openLink(env, "/link", params); known = true; mine = !(await env.MAILBOX.get(SHOWN)); } catch { /* it still opens the front page, and leaves no mark */ }
  // The AI whose chat they came from, as long as none has said its name here.
  if (mine && ["claude", "chatgpt"].includes(params.get("ai")) && !(await env.MAILBOX.get(THEIR_AI))) await env.MAILBOX.put(THEIR_AI, params.get("ai"));
  // done: the last step is behind them, so nothing here points to it any more. next: it is not, and this only left the mark.
  let to = "/"; if (known) { if (params.get("done")) { const s = await setupOf(env); if (s && !s.finished) await keep(env, "config:setup", { ...s, finished: new Date().toISOString() }); } else if (params.get("next")) { const setup = await setupOpen(env); if (setup) to = lastStep(setup, origin); } }
  return goTo(to, mine ? { "set-cookie": await ownCookie(env) } : {});
}
// Asked once in a visit, only while no AI is connected, and only in the two hours the setup page remembers.
// The setup page is not told which portal asks: the address is after the #, which no browser sends.
async function isItYours(env, origin, on) {
  if (!HOST.fromSetupPage(env) || on) return null;
  const setup = /^https?:\/\/[a-z0-9.:-]+$/.test(env.SETUP_PAGE || "") ? env.SETUP_PAGE : null, made = setup && ((await setupOf(env)) || {}).at;
  if (!setup || Date.now() - Date.parse(made || 0) >= SETUP_MS) return ownerCode(env) ? null : { html: '<p class="note">Yours? Use the browser you made it in.</p>', script: null, may: "" };
  return { html: `<p>Is it yours? <a href="${esc(setup)}/mine#${esc(origin)}">🌀 Go to my portal</a></p>`, may: setup,
    script: `try { if (!sessionStorage.getItem("asked")) { sessionStorage.setItem("asked", "1"); window.fetch("${setup}/up", { mode: "no-cors", signal: AbortSignal.timeout(3000) }).then(function () { location.replace("${setup}/mine#" + location.origin); }, function () {}); } } catch (e) {}` };
}
async function stepOnTop(env, origin) {
  const setup = await setupOpen(env);
  return setup ? `<div class="panel" style="margin-bottom:24px"><p style="margin:0 0 12px;font-weight:700">${esc(word("own.saved.2"))}</p><a class="go" href="${esc(lastStep(setup, origin))}">${esc(word("own.saved.go"))}</a></div>` : "";
}
async function answerHere(env, origin, request, url) {
  if (url.pathname === "/keep" && request.method === "GET") return handleKeep(env, origin, url.searchParams);
  if (request.method !== "POST" || !["/own/empty", "/own/switch"].includes(url.pathname) || (await movingOf(env))) return null;
  if (url.pathname === "/own/switch") return env.later && (await isMine(env, request)) ? switchOver(env, origin, env.later, url.searchParams.get("look") === "2") : json({ error: "no" }, 403);
  // The setup page made an empty portal for somebody with a backup. It holds the private link for these seconds, and
  // gets the address that opens the portal in the browser it was made in, as it does for every new portal.
  if (!(await authorized(request, url, env)) || (await isClaimed(env))) return json({ error: "no" }, 403);
  await env.MAILBOX.put(FOR_BACKUP, new Date().toISOString());
  return json({ keep: await signedLink(env, origin, "/link", { v: 1 }) });
}

// ---- who is calling ----
// Every portal on Cloudflare calls from one and the same address (measured 2026-12-17), so counting
// by it would make everybody there one caller. For that address Cloudflare's own word for whose portal
// is calling counts instead. A caller cannot write that header: Cloudflare sets it, over anything sent.
const CF_SHARED = /^2a06:98c0:3600:/i;
function callerHere(request) {
  const ip = String(request.headers.get("CF-Connecting-IP") || "unknown").trim();
  return CF_SHARED.test(ip) ? `portal ${String(request.headers.get("cf-worker") || "unknown").trim().toLowerCase().slice(0, 120)}` : ip;
}

// A Worker cannot fetch another Worker on its own account over workers.dev (Cloudflare error 1042).
// So a directory must never share an account with a portal it serves. Detect the shared-subdomain case and say so.
function directoryUnreachableReason(env, origin) {
  try {
    const mine = new URL(origin).host.split(".").slice(1).join(".");
    if (!directoryUrl(env)) return null;
    const theirs = new URL(directoryUrl(env)).host.split(".").slice(1).join(".");
    if (mine.endsWith("workers.dev") && mine === theirs) return `The directory ${directoryUrl(env)} is on this portal's own Cloudflare account (${mine}); Workers cannot reach each other there (error 1042). Point DIRECTORY_URL at a directory on another account.`;
  } catch {}
  return null;
}

Object.assign(HOST, {
  // Workers Free lets one run make fifty calls, redirects included, and fails every one after that.
  callsPerRun: 40,
  settled: settledHere,
  caller: callerHere,
  zone: (request) => (request.cf && request.cf.timezone) || undefined,
  answer: answerHere,
  front: async (env, origin, request) => (request && request.headers.get("sec-fetch-dest") === "iframe" ? savedPreview(env, origin) : null),
  top: stepOnTop,
  isItYours,
  // Its storage object wakes itself, because a temporary account may have no other timer.
  fromSetupPage: (env) => env.TIMER === "object",
  setupPage: (env) => env.SETUP_PAGE || JOIN_URL,
  nextRun: async (env) => (env.TIMER === "object" && env.MAILBOX.timer ? env.MAILBOX.timer() : null),
  cannotReach: directoryUnreachableReason,
  newKey: (origin) => [
    "  With a terminal:  npx create-mazel --rotate-key",
    "",
    "  Without one:      Cloudflare dashboard, Workers & Pages, this Worker, Settings,",
    "                    Variables and Secrets, add a secret named INBOX_TOKEN with any",
    `                    long random value. Your link is then ${origin}/mcp?token=THAT-VALUE`,
    "",
  ],
  // Nobody who has a portal there can turn that off.
  turnsAway: "Cloudflare turns away some programs that use their language's default name, Python's for one.",
  moveHere: "      or, onto a Cloudflare account:  npx create-mazel --import THE-FILE",
  example: "mazel.example.workers.dev",
});
