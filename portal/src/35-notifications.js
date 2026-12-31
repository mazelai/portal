// Notifications: what makes a phone ring, when, and with which words. Also adding people to a search.
// Every box item is a message in a thread, and every one exists as an object on this portal - a
// branch holding a signed message from another portal, or a scorer result with its matched tags.
// Each rings at once, and as often as there is something, unless the person set quiet hours or a number of rings a day.
async function boxItem(env, origin, kind, conv, text, { collapse = false, extra = null, ring = true, both = null } = {}) {
  const glyph = BOX_KINDS[kind] || "";
  const id = `box-${kind}-${conv.contextId.slice(0, 8)}-${Date.now()}`;
  const held = (await env.MAILBOX.list({ prefix: "msg:" })).keys.length;
  if (held < MAX_MAILBOX && !collapse) {
    // A question about someone the owner knows is answered where it is asked, not in a thread
    // there is no thread for, so it carries its own fields and its own closing sentence.
    await keepMsg(env, `msg:${Date.now()}:${id}`, { id, mine: true, from: "your own portal", receivedAt: new Date().toISOString(), action: { type: "note", v: 1 },
      ...(extra || {}),
      text: `${glyph ? `${glyph} ` : ""}${text}${extra ? "" : ` Read it with thread_read, or at ${origin}/inbox.`}`, box: { kind, contextId: conv.contextId, ...(both ? { both } : {}) } });
  }
  if (!ring) return;                      // the caller rings once for the whole event
  return ringBell(env, origin, conv, typeof ring === "string" ? ring : kind, both);
}
async function ringBell(env, origin, conv, kind, both = null) {
  if (await env.MAILBOX.get(`bell:${conv.contextId}`)) return;
  await env.MAILBOX.put(`bell:${conv.contextId}`, "1", { expirationTtl: Math.floor(BELL_QUIET_MS / 1000) });
  await ringNow(env, origin, { ring: kind, contextId: conv.contextId, ...(both ? { both } : {}) });
}
// What a ring says (spec 14.16.4): that something is there, and never who it is from or a word of it.
async function ringNow(env, origin, what) {
  await env.MAILBOX.put("bell:last", JSON.stringify({ ...what, waiting: what.waiting || 0, receivedAt: new Date().toISOString() }));
  try { await ringOut(env); } catch { /* best case, never the condition */ }
}
// One ring for one thing in ten minutes.
async function ringOnce(env, kind, ref, more = {}) {
  if (!(await kvList(env, "push:")).length) return;             // no phone to ring, nothing to write down
  if (await env.MAILBOX.get(`bell:${kind}:${ref}`)) return;
  await env.MAILBOX.put(`bell:${kind}:${ref}`, "1", { expirationTtl: Math.floor(BELL_QUIET_MS / 1000) });
  await ringNow(env, "", { ring: kind, ...more });
}
// Yeses to one line ring together, for ten minutes.
const ringYes = (env, item) => ringOnce(env, "yes", item.id, { side: item.side });
const ringFound = (env, ref) => ringOnce(env, "found", ref);
// Only when they turned it on: quiet from nine in the evening to eight in the morning, where the person is. Their browser says where that is
// when it turns the ring on. What would have rung then rings once, after eight.
const QUIET_FROM = 21, QUIET_TO = 8, DAILY_AT = 9;
function hourIn(zone, at = Date.now()) { try { return Number(new Intl.DateTimeFormat("en-GB", { timeZone: zone, hour: "2-digit", hourCycle: "h23" }).format(new Date(at))); } catch { return null; } }
async function quietNow(env) {
  if ((await settingsOf(env)).quiet_hours !== "on") return false;
  const zone = await env.MAILBOX.get("config:zone"), h = zone ? hourIn(zone) : null;
  return h !== null && (h >= QUIET_FROM || h < QUIET_TO);
}
async function ringOut(env) {
  // The phones ring once, at the end, however many things there are to look at.
  if (env.CALLS && !env.CALLS.ringing) { env.CALLS.ring = true; return; }
  if (!(await kvList(env, "push:")).length) return;
  if (await quietNow(env)) { if (!(await env.MAILBOX.get("bell:held"))) await env.MAILBOX.put("bell:held", "1", { expirationTtl: 36 * 3600 }); return; }
  // The number of rings a day they set, if they set one. What did not ring is in the inbox all the same.
  const most = (await settingsOf(env)).rings_a_day; if (Number.isInteger(most) && !(await underCap(env, "bell:rings", most))) return;
  await pushAll(env, "", "");
}
// On the timer: what was held overnight, and at nine one ring if something still waits from the days before.
async function morningRing(env) {
  const zone = ringOffer(env) ? await env.MAILBOX.get("config:zone") : null, h = zone ? hourIn(zone) : null;
  if (h === null) return false;                                  // no phone was ever turned on
  if ((await env.MAILBOX.get("bell:held")) && !(await quietNow(env))) { await env.MAILBOX.delete("bell:held"); await pushAll(env, "", ""); return true; }
  if (h !== DAILY_AT || !(await kvList(env, "push:")).length) return false;
  const day = dayNow(); if ((await env.MAILBOX.get("bell:daily")) === day) return false;
  const n = await waitingCount(env); if (!n) return false;
  await env.MAILBOX.put("bell:daily", day, { expirationTtl: 36 * 3600 });
  await ringNow(env, "", { ring: "daily", waiting: n }); return true;
}
// ---- the weekly card refresh (2026-12-26) ----
// The portal's timer rings once when seven days have gone by, at nine in the morning where the person is. Once it has seen
// enough of when they use Mazel, it rings at the hour and on the day they most often do. A ring they did nothing about is not
// followed by another until they have used Mazel again. An always-on agent has one day to do it before the phone rings.
const USES = "config:uses", REFRESH_RANG = "config:refresh-rang", ALWAYS_ON = "config:always-on", THEIR_AI = "config:ai";
const USES_KEPT = 60, USES_ENOUGH = 8, WEEKS_ENOUGH = 3, HOUR_MS = 3600000, CHECK_HOURS = 12;
// The person used Mazel. The hour is written down and nothing else: not what they did, and not where. One write an hour at most,
// and one more when it is the first time since the ring.
async function noteUse(env) {
  if (!(await isClaimed(env)) || (await movingOf(env))) return;
  const now = Date.now(), hour = Math.floor(now / HOUR_MS), u = (await getObj(env, USES)) || { hours: [] }, rang = await getObj(env, REFRESH_RANG);
  if (u.hours[u.hours.length - 1] === hour && !(rang && u.last <= rang.at)) return;
  await putObj(env, USES, { last: now, hours: [...new Set([...u.hours, hour])].slice(-USES_KEPT) });
}
// An agent that is always on looks in the inbox in twelve different hours of one day, which nobody does by hand. That is seen again
// each week. From then on a call counts as the person's only when it carries their own yes.
const alwaysOn = async (env) => { const a = await getObj(env, ALWAYS_ON); return !!(a && a.since && daysSince(a.since) <= REFRESH_EVERY + 1); };
async function noteCheck(env) {
  const a = (await getObj(env, ALWAYS_ON)) || {}, day = dayNow(), hour = new Date().getUTCHours(); if (a.since && daysSince(a.since) < REFRESH_EVERY) return;
  const hours = a.day === day ? a.hours : []; if (hours.includes(hour)) return;
  const all = [...hours, hour]; await putObj(env, ALWAYS_ON, { day, hours: all, ...(all.length >= CHECK_HOURS ? { since: day } : a.since ? { since: a.since } : {}) });
}
async function noteCall(env, name, args) {
  if (env.ROUTINE || !(await isClaimed(env)) || (await movingOf(env))) return;
  if (["check_mailbox", "timer"].includes(name)) await noteCheck(env);
  if ((args && args.confirmed === true) || !(await alwaysOn(env))) await noteUse(env);
}
// Which AI they have, by the name it gives when it connects, so that the button opens the right one.
const AI_NAMES = [["claude", /claude|anthropic/i], ["chatgpt", /chatgpt|openai/i], ["gemini", /gemini|google/i], ["mistral", /mistral|le.?chat/i]];
async function noteAi(env, client) {
  const said = String((client && client.name) || "").slice(0, 100), is = AI_NAMES.find(([, re]) => re.test(said));
  if (is && !(await movingOf(env)) && (await env.MAILBOX.get(THEIR_AI)) !== is[0]) await env.MAILBOX.put(THEIR_AI, is[0]);
}
function weekdayIn(zone, at = Date.now()) { try { return new Intl.DateTimeFormat("en-GB", { timeZone: zone, weekday: "short" }).format(new Date(at)); } catch { return null; } }
// The hour they most often use Mazel and, when a third of it falls on one day of the week, that day. Too little to go by: nine, any day.
async function usualTime(env, zone) {
  const hours = ((await getObj(env, USES)) || {}).hours || [], most = (l) => { const n = new Map(); for (const x of l) n.set(x, (n.get(x) || 0) + 1); return [...n].sort((a, b) => b[1] - a[1] || (a[0] > b[0] ? 1 : -1))[0]; };
  if (hours.length < USES_ENOUGH || new Set(hours.map((h) => Math.floor(h / 168))).size < WEEKS_ENOUGH) return { hour: DAILY_AT, day: null };
  const day = most(hours.map((h) => weekdayIn(zone, h * HOUR_MS)));
  return { hour: most(hours.map((h) => hourIn(zone, h * HOUR_MS)))[0], day: day[1] * 3 >= hours.length ? day[0] : null };
}
const refreshLate = (card) => { const from = card.refreshed || card.refreshFrom; return from ? daysSince(from) - REFRESH_EVERY : -1; };
async function refreshRing(env) {
  const zone = ringOffer(env) ? await env.MAILBOX.get("config:zone") : null, h = zone ? hourIn(zone) : null;
  if (h === null || !(await kvList(env, "push:")).length || (await movingOf(env)) || !(await isClaimed(env))) return;
  const card = await getCard(env), from = card.refreshed || card.refreshFrom, rang = await getObj(env, REFRESH_RANG); let late = refreshLate(card) - ((await alwaysOn(env)) ? 1 : 0);
  if (rang && from < rang.day) { const u = await getObj(env, USES); if (!u || u.last <= rang.at) return; late = Math.min(late, daysSince(rang.day) - REFRESH_EVERY); }
  if (late < 0) return;
  // Their day is waited for once, for six days at most. A run that comes late in the day still rings, but not at night.
  const usual = await usualTime(env, zone); if (h < usual.hour || (h >= QUIET_FROM && usual.hour < QUIET_FROM) || (usual.day && usual.day !== weekdayIn(zone) && late < REFRESH_EVERY - 1) || (await quietNow(env))) return;
  // The phone shows the last thing that rang. One that asks for something is not written over: this one waits for the next run.
  const last = await getObj(env, "bell:last"); if (last && Date.now() - Date.parse(last.receivedAt) < BELL_QUIET_MS) return;
  await putObj(env, REFRESH_RANG, { at: Date.now(), day: dayNow() });
  await ringNow(env, "", { ring: "refresh" });
}
// What waits for this person's yes or no.
async function waitingCount(env) {
  const asked = async (p) => (await kvList(env, p)).filter((x) => x.state === "asked"), intros = (await kvList(env, "intro:")).filter(waitsForThem), fits = await asked("fit:");
  if (!(await guestsOpen(env))) return intros.length + fits.length;
  // A line they flipped on already asks for nothing.
  const lines = [...intros.filter((i) => i.with), ...fits, ...(await asked("flipin:"))], flipped = lines.length ? await flippedLines(env) : null;
  return intros.filter((i) => !i.with).length + lines.filter((f) => !flipped(f)).length + (await asked("flipask:")).length;
}
const waitsForThem = (i) => i.direction === "received" && i.state === "proposed" && !i.setAside && !i.crossed && (i.verified || (i.guest && Date.now() - Date.parse(i.created) < GUEST_WAIT_MS)) && i.origin !== "tribe";
const RING_WORDS = { reply: "g.reply", both_yes: "g.both", refresh: "fresh.ring", update: "own.new", worked: "g.worked", news: "g.news", ask: "g.ask", daily: "g.daily" };
const ringWords = (r) => (r.ring === "yes" ? word("g.yes", { side: r.side === "HAS" ? "HAS" : "NEED" }) : word(RING_WORDS[r.ring] || "g.found", { n: r.waiting }));

// What a person reads for somebody with a portal: their username, whole, as they set it. Nobody respells it or gives it a capital.
const displayNameOf = (card) => (card && usernameOf(card)) || null;

function inviteText(me, ghost, needText, matched, tribe, asker) {
  const who = ghost.name || "someone you know";
  // Who is asking, in words a stranger can read: their name, and one plain clause on how the owner
  // knows them when the portal actually knows that. No handle, and nothing invented.
  const askedBy = asker && asker.name
    ? `${asker.name}${asker.clause ? `, ${asker.clause},` : ""}`
    : "Someone I know";
  const wants = (by) => `${by} is looking for ${needText}. I thought of you${matched.length ? `, since you do ${matched.join(", ")}` : ""}. Open to a quick introduction?`;
  let first = wants(askedBy), how = ", and it put the two of you together", last = "Nobody sees your details but me, and nothing happens unless you say yes.";
  return [
    `To ${who}${ghost.org ? ` (${ghost.org})` : ""}:`,
    "",
    first,
    `I use Mazel: my agent holds a small card for me and talks to other people's agents${how}.`,
    `Open a portal of your own at https://start.mazel.ai and send me your card link.`,
    "",
    last,
  ].join("\n");
}

async function addCandidates(env, thread, cands, origin = null) {
  const cap = thread.cap || MAX_CANDIDATES;
  let added = 0;
  for (const c of cands) {
    if (thread.candidates.some((x) => x.handle === c.handle)) continue;
    if (thread.candidates.length >= cap) break;
    thread.candidates.push(c);
    added++;
    if (origin) { try { c.contextId = await openBranch(env, origin, thread, c, { via: c.via || "known" }); } catch { /* a branch that cannot open is not a lost candidate */ } }
  }
  thread.candidates.sort((a, b) => b.score - a.score);
  return added;
}

// The answer to a need the person is holding back. Nobody has said anything yet: a portal
// somewhere lines up on enough buckets to be worth asking about. So this does not become a
// candidate and does not become a known card. It becomes one question for the person, in private,
// and their yes is what lets any words travel.
async function onBlindHit(env, origin, action, record) {
  // Buckets went only to cards the owner holds by hand or on their own yes; the count that comes
  // back is read only from one of them, verified at the door. The person's door is the held card's.
  const who = record.sender;
  if (!who || !who.held || action.blind !== true) return;
  const raw = await env.MAILBOX.get(`thread:${action.needId}`);
  if (!raw) return;
  const thread = JSON.parse(raw);
  if (thread.status !== "open") return;
  const id = await stableId("blind", action.needId, who.handle);
  if (await env.MAILBOX.get(`blind:${id}`)) return;           // asked once is enough
  await putObj(env, `blind:${id}`, { id, threadId: thread.id, needText: thread.need_text, handle: who.handle, overlap: Number(action.overlap || 0), state: "asked", at: new Date().toISOString() });
  await keepMsg(env, `msg:${Date.now()}:${id}`, {
    id, mine: true, from: "your own portal", text: `${await usernameFor(env, who.handle)}'s portal lines up on ${Number(action.overlap) || 0} signals with something you are holding back: "${thread.need_text}". Nothing has been said to them, and they were told nothing about it. Say yes and your ask goes to them in words; say no and nothing happens.`,
    action: { type: "blind.ask", v: 1, blindId: id, threadId: thread.id, overlap: Number(action.overlap || 0) },
    receivedAt: new Date().toISOString(),
  });
}

// The pulse: one cast per open public need to the directory, one search over what it holds, one
// badge line. Quiet when nothing hit. Also keeps the card and the directory record fresh.
