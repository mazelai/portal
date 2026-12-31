// Calls to the outside, counted so that a portal fits the free plan. Also the published copy of the card.
// ---- calls to the outside, counted (lock 13) ----
// A run of the timer makes so many calls to the outside and no more, redirects included: the place it runs on
// says how many. So a run carries a meter. Nothing is started unless the run still
// has room for the most it could cost, and what is not started stays exactly where it was: not
// tried, not failed, first in line next time. Every request carries the same meter, whoever sent it:
// the limit is the same one, and a message from outside must not be able to set off hundreds of
// calls from here. What a request has no room for, the timer does.
const COST_CARD = 2;                     // a card read, and one redirect
const COST_LOOKUP = 4;                   // a handle: its record, then its card
const COST_ADD = 6;                      // somebody's card, their record, and the card that names
const COST_DELIVER = 8;                  // the door; the handle looked up again if the door is shut; the new door
const KEPT_FOR_PHONES = 4;               // the phones ring last, and always get to
const LOOKS_PER_RUN = 2;                 // open NEEDS looked for again in one run, taking turns
const KEPT_FOR_HOUSE = 8;                // what replies may not use: this portal's own record and card, and the phones
const meterFor = (timer) => ({ left: HOST.callsPerRun, kept: timer ? 0 : KEPT_FOR_PHONES, ring: false, ringing: false, timer });
const hasRoom = (env, cost) => !env.CALLS || env.CALLS.left - env.CALLS.kept >= cost;
// Nothing from outside is read past a size (review of 2026-12-17, H2). A card, a record or an item
// is at most 64 KB; anything else, a megabyte. An answer that goes on longer is an error, and what
// came of it is thrown away.
const MAX_CARD_BYTES = 64 * 1024;
const MAX_ANSWER_BYTES = 1024 * 1024;
async function upTo(res, max) {
  if (!res.body || typeof res.body.getReader !== "function") return res;
  const reader = res.body.getReader(), parts = []; let n = 0;
  const stop = () => { reader.cancel().catch(() => {}); throw new Error("that address answered with more than this portal reads"); };
  if (Number(res.headers.get("content-length") || 0) > max) stop();
  for (;;) { const { done, value } = await reader.read(); if (done) break; n += value.length; if (n > max) stop(); parts.push(value); }
  const all = new Uint8Array(n); let at = 0; for (const c of parts) { all.set(c, at); at += c.length; }
  const headers = new Headers(res.headers); headers.delete("content-encoding"); headers.delete("content-length");
  const out = new Response([204, 205, 304].includes(res.status) ? null : all, { status: res.status, statusText: res.statusText, headers });
  Object.defineProperty(out, "url", { value: res.url });
  return out;
}
// Every call says it is Mazel. A call with no name, or with a language's default one, is turned away at some doors.
async function callOut(env, url, { maxBytes = MAX_ANSWER_BYTES, ...init } = {}) {
  init.headers = { "user-agent": `Mazel/${PORTAL_VERSION} (+https://mazel.ai)`, ...init.headers };
  const meter = env && env.CALLS;
  if (!meter) return upTo(await fetch(url, init), maxBytes);
  let to = String(url);
  for (let hop = 0; ; hop++) {
    if (meter.left < 1) throw new Error("this run has made all its calls");
    meter.left--;
    let res;
    try { res = await upTo(await fetch(to, { ...init, redirect: "manual" }), maxBytes); }
    finally { forget(env); }            // the owner may have changed the card while this was waiting
    const next = [301, 302, 303, 307, 308].includes(res.status) ? res.headers.get("location") : null;
    if (!next || init.redirect === "manual" || hop || (init.method === "POST" && res.status < 307)) return res;
    const u = new URL(next, to);
    if (u.protocol !== "https:") return res;
    // Something sent goes to the host it was meant for. One that points elsewhere has not taken it,
    // and where that person is now is for the directory to say (L5).
    if (u.host !== new URL(to).host && !["GET", "HEAD"].includes(String(init.method || "GET").toUpperCase())) return res;
    to = u.href;
  }
}
// Whose turn it is, kept by the clock and not by a write. Moves by `by` every run.
const turn = (list, by = 1) => { if (!list.length) return list; const at = (Math.floor(Date.now() / (30 * 60 * 1000)) * by) % list.length; return [...list.slice(at), ...list.slice(0, at)]; };

const COMPARED = "config:contacts-compared";
const PUBLISHED = "card:public";
async function publish(env, origin) {
  if (!inObject(env) || !env.kv || !origin) return false;
  forget(env);
  const card = await getCard(env);
  if (!card.handle) return false;
  let prev = null;
  try { prev = JSON.parse(await env.kv.get(PUBLISHED)); } catch { prev = null; }
  // An item that has not changed keeps the signature it has, so a copy somebody saved still matches
  // the one served here and an unchanged card writes nothing.
  const next = { origin, card: await signCard(env, agentCard(card, origin, env, "public")), record: await handleRecord(env, origin, card), items: await signedItems(env, card, origin, prev && prev.items) };
  // The record is signed afresh on every call, so it differs every time in its timestamp and its
  // signature and in nothing else. Comparing without those two is what keeps a pulse that changed
  // nothing from writing anything (lock 13).
  const bare = (x) => x && JSON.stringify({ ...x, record: { ...(x.record || {}), timestamp: null, sig: null } });
  if (bare(prev) === bare(next)) return false;
  await env.kv.put(PUBLISHED, JSON.stringify(next));
  return true;
}
// Read it back, but only when it is the portal this request is for: a published copy from another
// address is a copy of somebody else and is ignored rather than served.
async function published(env, origin) {
  if (!inObject(env) || !env.kv) return null;
  try {
    const raw = await env.kv.get(PUBLISHED);
    if (!raw) return null;
    const p = JSON.parse(raw);
    // A copy an older version wrote is not served: it lacks whatever the new version adds, and after
    // an update it would stand for up to half an hour. The card is built fresh until the timer writes
    // the new copy.
    return p && p.origin === origin && p.card && p.card.version === PORTAL_VERSION ? p : null;
  } catch { return null; }
}

