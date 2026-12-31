// The number on what a portal holds, and the one place where what an older version wrote is brought up to date.
// ---- the version of the data -------------------------------------------------------------------
// Code and data are updated apart: an update changes the code in a second, and the data is whatever the versions
// before wrote. So what is held carries a number, and every change to its shape is one step in the list below. The
// first thing a request or a timer run reads makes sure the steps have been taken, so nothing else in the portal
// has to know an older shape.
//
// Four rules, and a test for each:
//  1. A step only adds. It never takes away or renames what the version before reads, because a host can go on
//     running that version for some seconds after an update, on the same data, and a person may go back to it.
//  2. A step can be taken twice and change nothing the second time. The version before may still write in its own
//     way after the steps were taken, so they are all taken once more, on the first run ten minutes later.
//  3. What a step is about to change is put aside first. If any step fails, everything is as it was, and the steps
//     are tried again at the next request. What was put aside stays a month.
//  4. No number means the data is from before there was one. A number from a newer version is left alone.
const DATA = "config:data", ASIDE = "aside:", ASIDE_TTL = 30 * 24 * 3600, OLD_CODE_MS = 10 * 60 * 1000;
const DATA_STEPS = [
  // 1. The card kept as lines in one file; searches that had gone quiet open again; questions asked before a NEED
  //    went on the card at once are closed.
  async (env) => { await readMemory(env); await wakeQuiet(env); await dropOldQuestions(env); },
  // 2. A conversation, a person this owner is connected with and a contact marked "never ask" lose the end date an older
  //    version gave them.
  async (env) => noEndDate(env),
];
const newerCode = (a, b) => { const n = (v) => String(v || "0").split(".").map((x) => parseInt(x, 10) || 0), x = n(a), y = n(b); for (let i = 0; i < 3; i++) if ((x[i] || 0) !== (y[i] || 0)) return (x[i] || 0) > (y[i] || 0); return false; };

// The older storage keeps its methods where a plain copy does not find them, so they are named.
const reading = (store) => Object.fromEntries(["entries", "list", "get"].filter((k) => typeof store[k] === "function").map((k) => [k, (...a) => store[k](...a)]));
async function bringUpToDate(outer) {
  const store = outer.MAILBOX, held = await getObj({ MAILBOX: store }, DATA), now = Date.now(), newest = DATA_STEPS.length;
  const again = !!(held && held.again && Date.parse(held.again) <= now);
  if (held && held.v >= newest && !again && !newerCode(PORTAL_VERSION, held.by)) return;
  if (held && (held.v > newest || newerCode(held.by, PORTAL_VERSION))) return;
  // Closed for a move: nothing is written here. The number goes with the data, and the steps are taken where it opens.
  if (await store.get(MOVING)) return;
  // Nothing here yet, so there is nothing to bring up to date and nothing to write.
  if (!held && !(await store.get("config:card")) && !(await store.get(MEMORY_KEY))) return;
  const from = held && !again && !newerCode(PORTAL_VERSION, held.by) ? held.v : 0, touched = new Map();
  const before = async (k, next = null) => {
    if (touched.has(k)) return;
    const v = await store.get(k); if (v === next) return;       // only its end date changes, so there is nothing to put aside
    touched.set(k, v);
    if (v != null && !(await store.get(ASIDE + k))) await store.put(ASIDE + k, v, { expirationTtl: ASIDE_TTL });
  };
  const env = { ...outer, MAILBOX: { ...reading(store), async put(k, v, o) { await before(k, String(v)); await store.put(k, v, o); }, async delete(k) { await before(k); await store.delete(k); } } };
  try {
    let more = false; for (const step of DATA_STEPS.slice(from)) more = (await step(env)) === true || more;
    const next = more ? 24 * 3600 * 1000 : again ? 0 : OLD_CODE_MS;
    await store.put(DATA, JSON.stringify({ v: newest, by: PORTAL_VERSION, at: new Date(now).toISOString(), ...(next ? { again: new Date(now + next).toISOString() } : {}) }));
  } catch (e) {
    // The storage may be the thing that failed: a free account has its writes for the day. The portal goes on answering.
    for (const [k, v] of touched) { try { if (v == null) await store.delete(k); else await store.put(k, v, ttlFor(k, v)); } catch { /* the next request takes the steps from the start, and what is aside is whole */ } }
    console.error("the data was left as it was:", e && e.message);
  }
}

// What the steps do.
// A copy to another storage, and a step that was undone, gave 90 days to a conversation (until 2026-12-29). Connected
// people had 90 days from the start, and so had "never ask". The storage says what has an end date. An object that
// still runs the version before does not say it, so then everything that stays is written again; the second pass, ten
// minutes later, asks again. The older storage has 1,000 writes a day, so there it is 500 a day until none is left.
const END_DATES_A_DAY = 500;
async function noEndDate(env) {
  const store = env.MAILBOX, says = !store.entries || (await store.list({ prefix: DATA })).ends === true; let room = store.entries ? Infinity : END_DATES_A_DAY;
  for (const prefix of ["conv:", "convm:", "known:", "ghost:"]) {
    const ends = says ? new Set((await listAll(store, prefix)).filter((k) => k.expiration).map((k) => k.name)) : null;
    if (ends && !ends.size) continue;
    for (const [k, v] of await entriesOf(store, prefix)) {
      if (v == null || (ends && !ends.has(k)) || !staysForGood(k, v)) continue;
      if (room-- <= 0) return true;
      await store.put(k, v);
    }
  }
  return false;
}
// Before 2026-12-25 a search went quiet after three no's in a row, or after 60 days with nothing happening. Neither
// happens any more (2026-12-24), and one that did is open again, unless its NEED has ended: its 30 days are over
// and it is not on the card any more.
async function wake(env, t) {
  const up = needUp(await getCard(env), t), ended = Date.parse(t.expires) < Date.now();
  t.status = ended && !(up && up.visibility !== "private") ? "expired" : "open";
  if (ended && t.status === "open") t.expires = new Date(Date.now() + THREAD_TTL_MS).toISOString();
  for (const k of ["quietAt", "quietBecause", "askedOnQuiet", "passes", "lastSignal"]) delete t[k];
  const { key, ...obj } = t; await putObj(env, `thread:${t.id}`, obj);
}
const wakeQuiet = async (env) => { for (const t of await kvList(env, "thread:")) if (t.status === "quiet") await wake(env, t); };
// The questions left from before, and the NEEDS they were about. Those were never placed, so they
// are closed and not sent: an ask from months ago is not a NEED of today.
const OLD_QUESTIONS = "config:pending-needs";
async function dropOldQuestions(env) {
  const raw = await env.MAILBOX.get(OLD_QUESTIONS);
  if (!raw) return 0;
  let all = {}; try { all = JSON.parse(raw) || {}; } catch { /* nothing to read in it */ }
  const card = await getCard(env);
  for (const id of Object.keys(all)) {
    const t = await getObj(env, `thread:${id}`);
    if (t && t.status === "open" && !needUp(card, t)) await putObj(env, `thread:${id}`, { ...t, status: "closed", closedWhy: "never put on the card" });
  }
  await env.MAILBOX.delete(OLD_QUESTIONS);
  return Object.keys(all).length;
}
