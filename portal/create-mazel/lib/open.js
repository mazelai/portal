// Opens a portal on a temporary Cloudflare account, before the person has an account of their own. Then the
// person keeps it: they sign in to Cloudflare, or make a free account, and it is theirs. The setup page and
// the setup program an always-on agent runs both use this file, so there is one way it is done.
//
// Temporary accounts: developers.cloudflare.com/workers/platform/claim-deployments
const API = "https://api.cloudflare.com/client/v4", TERMS = "https://www.cloudflare.com/terms/", PRIVACY = "https://www.cloudflare.com/privacypolicy/";
export const J = { "content-type": "application/json" };
// What every call to a portal says it is. A language's default name is turned away on some addresses.
export const NAME = { "user-agent": "Mazel-setup/1.0 (+https://mazel.ai)" };
// A card that does not say what was read for it was written from the chat with their AI.
export const READ = { past_chats: true };
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
// Lets a portal open its own web address, so that it can try a new version of itself.
export const OWN_ADDRESS = "global_fetch_strictly_public";
const hex = (n) => [...crypto.getRandomValues(new Uint8Array(n))].map((b) => b.toString(16).padStart(2, "0")).join("");
export class Stop extends Error { constructor(say, why) { super(why || say); this.say = say; } }

export async function cf(path, init = {}, token = null) {
  const res = await fetch(API + path, { ...init, headers: { ...(token ? { authorization: `Bearer ${token}` } : {}), ...(init.headers || {}) } });
  const body = await res.json().catch(() => ({ success: false, errors: [{ message: `HTTP ${res.status}` }] }));
  return { status: res.status, ok: body.success === true, result: body.result, why: (body.errors || []).map((e) => `${e.code || ""} ${e.message}`.trim()).join("; ") };
}

// hold: what is done with the temporary account's token (the page seals it, a program on the person's own
// computer writes it to a file only they can read). own: true gives back the portal's private link, and
// only a program running on the person's own computer asks for that.
// on: told as each thing is really done: account, up, card.
export async function openPortal(env, code, body, hold, own = false, on = () => {}) {
  const took = {}, t0 = Date.now(), mark = (k) => { took[k] = Date.now() - t0; const say = { account: "account", deploy: "up", card: "card" }[k]; if (say) on(say); };
  if (body.terms !== true) throw new Stop("Cloudflare's terms have to be accepted first.");
  const made = await cf("/provisioning/previews", { method: "POST", headers: J, body: JSON.stringify({ termsOfService: TERMS, privacyPolicy: PRIVACY, acceptTermsOfService: "yes", challengeToken: body.challengeToken, solution: { checkpoints: body.checkpoints } }) });
  if (!made.ok || !made.result || !made.result.account || !made.result.claim) throw new Stop(made.status === 429 ? "Cloudflare is making too many accounts right now. Try again in a few minutes." : "Cloudflare did not make the account. Try again.", `account: ${made.status} ${made.why}`);
  const { account, claim } = made.result, at = `/accounts/${account.id}`, tok = account.apiToken; mark("account");
  // The account and the Claim each say when they end. The first of the two is when the permission says nothing any more.
  const ends = Math.min(...[account.expiresAt, claim.expiresAt].map((x) => Date.parse(x || "")).filter(Boolean));
  // A token this new is refused for a moment by some of Cloudflare's services, so each first call is tried again.
  const until = async (what, f) => { let r; for (let i = 0; i < 12; i++) { r = await f(); if (r.ok) return r.result; if (![401, 403, 404, 429, 500, 502, 503].includes(r.status)) break; await wait(500 + i * 150); } throw new Stop("Cloudflare made the account, and then did not take the portal. Try again.", `${what}: ${r.status} ${r.why}`); };
  const [ns, sub] = await Promise.all([until("storage", () => cf(`${at}/storage/kv/namespaces`, { method: "POST", headers: J, body: JSON.stringify({ title: "mazel-MAILBOX" }) }, tok)), until("address", () => cf(`${at}/workers/subdomain`, {}, tok))]); mark("storage");
  const portal = `https://mazel.${sub.subdomain}.workers.dev`, inbox = hex(32);
  const form = new FormData();
  form.set("metadata", new Blob([JSON.stringify({ main_module: "index.js", compatibility_date: "2026-01-01", compatibility_flags: [OWN_ADDRESS], migrations: { new_tag: "do-v1", new_sqlite_classes: ["Portal"] }, bindings: [
    { type: "kv_namespace", name: "MAILBOX", namespace_id: ns.id }, { type: "durable_object_namespace", name: "PORTAL", class_name: "Portal" },
    { type: "plain_text", name: "DIRECTORY_URL", text: env.DIRECTORY_URL }, { type: "plain_text", name: "PORTAL_ORIGIN", text: portal }, { type: "plain_text", name: "STORE", text: "do" },
    // No Cron Trigger is allowed on a temporary account, so the portal's storage object wakes itself.
    { type: "plain_text", name: "TIMER", text: "object" }, ...(env.SETUP_PAGE ? [{ type: "plain_text", name: "SETUP_PAGE", text: env.SETUP_PAGE }] : []), ...(env.TIMER_MINUTES ? [{ type: "plain_text", name: "TIMER_MINUTES", text: String(env.TIMER_MINUTES) }] : []),
    // Only somebody signed in to the account can read this one. It opens the portal's own page in any browser.
    { type: "plain_text", name: "OWNER_CODE", text: hex(12) },
    // How the portal learns that it is saved: this permission ends the moment the account has an owner. Only then does it take its username.
    ...(ends < Infinity ? [{ type: "secret_text", name: "UNTIL_SAVED", text: `${account.id}/${Date.now()}/${ends}/${tok}` }] : []),
    { type: "secret_text", name: "INBOX_TOKEN", text: inbox }] })], { type: "application/json" }));
  form.set("index.js", new Blob([code], { type: "application/javascript+module" }), "index.js");
  await until("deploy", () => cf(`${at}/workers/scripts/mazel`, { method: "PUT", body: form }, tok));
  await until("address on", () => cf(`${at}/workers/scripts/mazel/subdomain`, { method: "POST", headers: J, body: JSON.stringify({ enabled: true, previews_enabled: false }) }, tok)); mark("deploy");
  // The address is new. It takes a few seconds before it answers, and for some seconds after that a call may still find nothing
  // there. Nobody is offered Claim before that is over: the first call is tried until it is taken, and then two calls every half
  // second have to come back good for ten seconds without a break. A picture or the card is asked for, and neither writes anything.
  // Cloudflare's human check, which it shows other networks before the portal is saved, is an answer too.
  const start = Date.now(), slow = env.WAIT_MS || 120000, late = () => Date.now() - start > slow, first = () => { if (took.answers == null) took.answers = Date.now() - t0; };
  const one = async (path) => { const r = await fetch(portal + path, { headers: { ...NAME, accept: "application/json", "cache-control": "no-cache" }, redirect: "manual", signal: AbortSignal.timeout(8000) }).catch(() => null); if (r && r.headers.get("cf-mitigated") === "challenge") return true; return !!r && r.status === 200 && (path !== "/card" || !!(await r.json().catch(() => ({}))).version); };
  const answers = async (path = "/card") => {
    for (let since = Date.now(); !late(); await wait(500)) {
      const good = (await Promise.all([one(path), one("/look/mark.png")])).every(Boolean);
      if (!good) { took.missed = (took.missed || 0) + 1; took.last_miss = Date.now() - t0; since = Date.now(); } else if (Date.now() - since >= (env.STEADY_MS || 10000)) return;
    }
    throw new Stop("Your portal is made and is not on yet. Try again in a minute.", "address: no answer");
  };
  // For somebody who has a backup the portal stays empty until they give it the file, on its own page and not here.
  if (body.empty === true) {
    let keep = null;
    while (!keep && !late()) {
      const r = await fetch(`${portal}/own/empty`, { method: "POST", headers: { ...J, ...NAME, authorization: `Bearer ${inbox}` }, body: "{}" }).catch(() => null);
      if (r && r.status === 200) { first(); try { keep = (await r.json()).keep; } catch { /* not the portal yet */ } }
      if (!keep) await wait(600);
    }
    if (!keep) throw new Stop("Your portal is made and is not on yet. Try again in a minute.", "empty: no answer"); await answers("/look/mark.png"); mark("card");
    return { portal, card: `${portal}/card`, keep: claim.url, keep_until: claim.expiresAt, connect: keep, on: 0, off: [], refused: null, seal: await hold({ a: account.id, t: tok, x: claim.expiresAt }), took };
  }
  // The card goes on through the portal's own door, with every check the portal makes.
  let said = null, last = "";
  while (!said && !late()) {
    const r = await fetch(`${portal}/mcp`, { method: "POST", headers: { ...J, ...NAME, accept: "application/json", authorization: `Bearer ${inbox}` }, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name: "write_card", arguments: { reached: READ, ...body.card, read_everything: true } } }) }).catch((e) => ({ status: 0, text: async () => e.message }));
    const t = await r.text(); last = `answered ${r.status}`;
    if (r.status === 200) { first(); try { said = JSON.parse(t).result.content[0].text; } catch { /* not the portal yet */ } }
    // For a moment the portal answers and its own storage is not there yet. That is not the portal saying no.
    if (said && /^(Error: )?(Worker not found|Internal error|Network connection lost|Durable Object|The script will never)/i.test(said)) { last = "its storage is not there yet"; said = null; }
    if (!said) await wait(600);
  }
  if (!said) throw new Stop("Your portal is made and is not on yet. Try again in a minute.", `card: ${last}`); await answers(); mark("card");
  let card = null; try { card = JSON.parse(said); } catch { /* a refusal is plain words */ }
  const connect = card && (String(card.private_link || "").match(/https:\/\/\S+\/link\?\S+/) || [])[0];
  return { portal, card: `${portal}/card`, keep: claim.url, keep_until: claim.expiresAt, connect: connect || null, on: card ? (card.on_the_card || []).length : 0, off: card ? (card.not_written || []).map((x) => ({ text: x.text, why: x.why })) : [], refused: card ? null : said.slice(0, 600), seal: await hold({ a: account.id, t: tok, x: claim.expiresAt }), ...(own ? { link: `${portal}/mcp?token=${inbox}` } : {}), took };
}

// What a person reads instead of what went wrong underneath. Anything not known here keeps its first sentence.
export function plainWhy(why) {
  const w = String(why || "").replace(/^text:\s*/, "");
  const name = w.match(/names "([^"]+)"/);
  if (name) return `It has "${name[1]}" in it. ${/@|\d{4}/.test(name[1]) ? "Whose" : "What"} is ${name[1]}?`;
  return w.split(/(?<=\.)\s/)[0];
}

// Cloudflare asks for a small puzzle before it makes an account. A second or two of work.
// Until a portal is saved, Cloudflare shows a human check to every network but the one that made it. It can stay a
// moment after. No program gets through it, so this only looks, and says so.
export const boxed = async (card) => { const r = await fetch(card, { headers: { ...NAME, accept: "application/json" }, redirect: "manual", signal: AbortSignal.timeout(8000) }).catch(() => null); return !!r && r.headers.get("cf-mitigated") === "challenge"; };
export async function puzzle() { const c = await cf("/provisioning/previews/challenge", { method: "POST", headers: J, body: "{}" }); if (!c.ok) throw new Stop("Cloudflare is busy. Try again in a minute.", `puzzle: ${c.status} ${c.why}`); const { challengeToken, seed, k, g } = c.result; return { challengeToken, seed, k, g }; }
// Kept: the temporary token stops working the moment the account has an owner. It also stops when the hour is over, and a
// portal nobody kept goes on answering for a while then: Cloudflare took one away 89 seconds late (2026-12-28). So from just
// before the end a refusal says nothing by itself. A card that is gone was not kept. One that still answers after ten minutes was.
const JUST_BEFORE = 15000, STILL_THERE = 10 * 60000;
export async function isKept(o, card = "") {
  const v = await cf(`/accounts/${o.a}/workers/subdomain`, {}, o.t), refused = !v.ok && [401, 403].includes(v.status), past = Date.now() - Date.parse(o.x);
  if (!refused || past < -JUST_BEFORE) return { kept: refused, gone: false, status: v.status, why: v.why };
  if (!/^https:\/\/mazel\.[a-z0-9-]+\.workers\.dev\/card$/.test(card)) return { kept: false, gone: false, status: v.status, why: v.why };
  const r = await fetch(card, { headers: { ...NAME, accept: "application/json" }, redirect: "manual" }).catch((e) => ({ status: 0, nowhere: !!e.cause && (e.cause.code === "ENOTFOUND" || /HANDSHAKE_FAILURE/.test(e.cause.code || "")) }));
  // A card behind a sign-in or a human check is still there. A deleted one has no address any more, or one no secure connection opens.
  const gone = r.status === 404 || r.nowhere === true, there = r.status > 0 && !gone && r.status < 500;
  // Status 0: not known yet, and the one who asked asks again.
  return { kept: there && past > STILL_THERE, gone, status: there && past <= STILL_THERE ? 0 : r.status, why: v.why };
}
