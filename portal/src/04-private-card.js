// The version number, and the private part of the card: how it is read, kept and written.
// so the card can change any time without a redeploy.
// A username is written one way: Lea@mazel. A person types the part before the @, and the directory follows it. Two that
// differ only in capitals are one, so it is looked up in small letters, and shown with the capitals the person typed.
// Those are kept beside it, when there are any.
const asTyped = (handle) => { const f = frontOf(handle); return f === f.toLowerCase() ? null : f; };
const askAnother = (why) => `Not written. ${why} Ask them for another. Do not shorten it or spell it another way yourself.`;
// Stored shape: { handle, description, need: [{ tag, visibility }], have: [tag] }
// visibility: "public" (on /card), "matched-only" or "directed" (held by the portal, never on /card).
// THE version. Everything else is derived from this line: the directory is stamped from it at
// build, and a suite test fails if any package.json or the VERSION file disagrees.
const PORTAL_VERSION = "0.7.0";
const A2A_VERSION = "1.0";
// ---- SHARED NAMES BEGIN (lifted verbatim into the directory at build, and into create-mazel/lib/names.js) ----
// The endings of the usernames the Mazel directory keeps. This is the one place they are written, and a test
// looks for any other. The first is the one people see; the others are the same name spelled another way. A
// handle that ends in anything else belongs to that domain, which serves its record itself.
const NAME_ENDINGS = ["mazel", "mazel.ai"];
const AT_MAZEL = `@${NAME_ENDINGS[0]}`;
// The part before the ending, or null when the Mazel directory does not keep this handle.
const mazelName = (handle) => { const [name, ending, ...more] = String(handle || "").trim().toLowerCase().split("@"); return name && !more.length && NAME_ENDINGS.includes(ending) ? name : null; };
// Thirty letters at most before the @, and never trimmed: over that it is refused, with one sentence that a person and
// an AI both read. It is asked when a username is set, and nowhere a username is shown.
const USERNAME_MAX = 30, USERNAME_LONG = "A username is 30 letters at most.", USERNAME_SIGNS = "Use only letters, numbers, dots, dashes and underscores in a username.";
const usernameProblem = (handle) => { const f = String(handle || "").trim().split("@")[0]; return f.length > USERNAME_MAX ? USERNAME_LONG : /^[a-z0-9][a-z0-9._-]*$/i.test(f) ? null : USERNAME_SIGNS; };
// What everybody reads, a person and an AI: the whole username, with the capitals its owner typed when there are any.
const frontOf = (handle) => String(handle || "").trim().split("@")[0];
const usernameOf = (card) => { const h = String((card && card.handle) || "").trim(), f = frontOf(h), t = frontOf(card && card.username); return (t.toLowerCase() === f.toLowerCase() ? t : f) + h.slice(f.length); };
// ---- SHARED NAMES END ----
const HAAH_URI = "https://mazel.ai/ext/haah/v1";
const DEFAULT_DIRECTORY = "https://directory.mazel.ai";
// Its address until 2026-12-25. A portal that was set to it goes to the new one, which is the same directory.
const DIRECTORY_BEFORE = "https://relay.mazel-peer.workers.dev";
// A directory is optional. DIRECTORY_URL=none: the portal then finds people through the cards it holds, and asks no
// directory. RELAY_URL is what this setting was called until 2026-12-25. A portal that still has it keeps working.
const directoryUrl = (env) => {
  const v = String((env && (env.DIRECTORY_URL || env.RELAY_URL)) || "").trim();
  if (/^(none|off|no|false)$/i.test(v)) return null;
  return !v || v.replace(/\/+$/, "") === DIRECTORY_BEFORE ? DEFAULT_DIRECTORY : v;
};
const HAAH_DESCRIPTION = "Mazel HAAH: a username, Need and Have tags with one-line glosses, and the find / intro actions carried in message metadata. A message needs a text, and JSON is taken only together with a text. See https://mazel.ai";
const VISIBILITIES = ["public", "matched-only", "directed"];
const MAX_TAGS = 6;                      // on one ask, never on a card: a card has no cap of its own

async function getCard(env) {
  const s = await getSigning(env);
  const mem = await readMemory(env);
  return { ...cardFromMemory(mem), unparsed: mem.unparsed, publicKey: s.pub, keyId: s.kid };
}

async function saveCard(env, card, origin, { mark = true } = {}) {
  const before = mark ? everyItem(await getCard(env)) : null;
  await writeMemory(env, card);
  if (before) {
    const after = everyItem(await getCard(env)), id = (i) => itemId(i.side, i.tag), hidden = new Set(before.filter((i) => i.tier === "private").map(id));
    await noteNewLines(env, before, after); await endLinks(env, after.filter((i) => i.tier === "private" && !hidden.has(id(i))).map(id));
  }
  // The directory is told when the request is done, once, however many times the card was saved in it.
  if (origin && env.CALLS) env.CALLS.card = true;
  // Each have, once, when it first appears on the card. applyCardChange is a pure function, so
  // this is the first place that knows a have is real.
  await noteEvidence(env, "have", (card.have || []).map((tag) => [tag, { source: (card.witnesses && card.witnesses[tag] || [])[0] || null }]));
  // The published copy is a projection of what was just written, so it is rewritten with it. Called
  // without an origin - from a path that has no request to read one from - it is left for the pulse.
  if (origin) await publish(env, origin);
}

// ---------------------------------------------------------------------------
// The memory file. This is where the person lives in their portal: a markdown file they can read
// and edit, written by their agent as it learns. The card other people see is a PROJECTION of this
// file and never a source: only [public] lines go on the open card, an uncorroborated have never
// leaves at all, and a matched-only need never travels as text on any carrier.
//
// Tiers: public | tribe | inner | matched-only | directed.
const MEMORY_KEY = "memory:card.md";
// The card refresh. One is due every seven days, whatever AI the person has (2026-12-26). The portal's timer drives it:
// see the weekly card refresh in 35-notifications.js. A one-time NEED stays for thirty days after it was last shown to be true.
const REFRESH_EVERY = 7, NEED_DAYS = 30;
const isDay = (d) => /^\d{4}-\d{2}-\d{2}$/.test(String(d || "")) && Number.isFinite(Date.parse(d));
const dayNow = () => new Date().toISOString().slice(0, 10);
const addDays = (d, n) => new Date(Date.parse(d) + n * 86400000).toISOString().slice(0, 10);
const daysSince = (d) => Math.floor((Date.parse(dayNow()) - Date.parse(d)) / 86400000);
const MONTH3 = "Jan Feb Mar Apr May Jun Jul Aug Sep Oct Nov Dec".split(" ");
// "Dec 17", with the year when it is another one. fullDay always has the year.
const sayDay = (d) => { const m = /^(\d{4})-(\d{2})(?:-(\d{2}))?/.exec(String(d || "")); return !m || !MONTH3[m[2] - 1] ? "" : m[3] ? `${MONTH3[m[2] - 1]} ${Number(m[3])}${m[1] === dayNow().slice(0, 4) ? "" : ` ${m[1]}`}` : `${MONTH3[m[2] - 1]} ${m[1]}`; };
const fullDay = (d) => (isDay(d) ? `${MONTH3[d.slice(5, 7) - 1]} ${Number(d.slice(8))}, ${d.slice(0, 4)}` : "");
const TIER_ORDER = ["public", "tribe", "inner"];
const FIELD_TIERS = ["public", "tribe", "inner", "matched-only", "directed", "private"];
const MEMORY_HEADER = (handle) => `# Mazel memory - ${handle}

Your agent writes this file as it learns, and you can edit it by hand. The card other people see is
a projection of it, never the other way round: only [public] lines go on the open card, a have with
no witness never leaves this portal, and a matched-only need travels as a fingerprint, never as text.

Tiers: public, tribe, inner, matched-only, directed, private. A private line is read by nobody but you.
Format: - [tier] tag - one full sentence (witnesses: where you saw it) (seen: when) (no: its number)
(refreshed: the day it was last read again) (added: the day it first went on) and, on a need, (until: the day it is removed unless it is renewed)
or (stays: yes) when it stays until you remove it, and
(means: a saying of yours = what you mean by it @ the record that came from, and its day) goes out with the item
`;
// What stands in brackets at the end of a line, in any order. The sentence itself may not end in one.
const MEM_FIELD = /\s*\((?:(witnesses|seen|for|no|where|waits|refreshed|until|was|added|means|stays):\s*([^()]*)|(open door))\)\s*$/i;

// What a saying means, kept with the item that holds it: saying = what they mean @ record, day | the next one.
const meansLine = (l) => (l || []).map((e) => { const c = (v) => String(v || "").replace(/[()|\r\n]/g, " ").replace(/\s[=@]\s/g, " ").replace(/\s+/g, " ").trim(); return `${c(e.says)} = ${c(e.means)} @ ${c(e.where)}${e.when ? `, ${c(e.when)}` : ""}`; }).join(" | ");
const meansRead = (t) => String(t || "").split("|").map((part) => { const a = part.indexOf(" = "), b = part.lastIndexOf(" @ "); if (a < 1 || b <= a) return null; const tail = part.slice(b + 3).trim(), c = tail.lastIndexOf(", "), when = c < 0 ? "" : tail.slice(c + 2).trim(), dated = /^\d{4}-\d{2}(-\d{2})?$/.test(when); return { says: part.slice(0, a).trim(), means: part.slice(a + 3, b).trim(), where: dated ? tail.slice(0, c).trim() : tail, when: dated ? when : "" }; }).filter((e) => e && e.says && e.means).slice(0, 4);

const ITEM = /^-\s*\[([a-z-]+)\]\s*(.*)$/;
// Anything written into the file is one line and cannot start a section or an item. The file is
// markdown parsed by line, so a newline in a persona or a gloss is a way to write lines.
const memSafe = (v, max) => String(v == null ? "" : v).replace(/[\r\n]+/g, " ").replace(/^\s*(#|-\s*\[)/, "$1 ").replace(/\((?=(?:witnesses|seen|for|no|where|waits|refreshed|until|was|added|means|stays):|open door\))/gi, "[").trim().slice(0, max);

// The same text reads the same way, so the last one read is kept. A caller gets its own copy.
let lastRead = { md: null, json: null };
function parseMemory(md) {
  if (lastRead.md !== md) lastRead = { md, json: JSON.stringify(parseMemoryText(md)) };
  return JSON.parse(lastRead.json);
}
function parseMemoryText(md) {
  const mem = { handle: "", persona: {}, have: [], need: [], unparsed: [], used: 0 };
  let section = null;
  for (const line of String(md || "").split("\n")) {
    const h = line.match(/^##\s+(\w+)/);
    if (h) { section = h[1].toLowerCase(); continue; }
    const top = line.match(/^#\s+Mazel memory\s*[-\u2014]\s*(\S+)/);
    if (top) { mem.handle = top[1]; continue; }
    const typed = line.match(/^Username: (\S+)\s*$/);
    if (typed) { mem.username = frontOf(typed[1]); continue; }
    const used = line.match(/^Numbers used: (\d+)/);
    if (used) { mem.used = Number(used[1]); continue; }
    const fresh = line.match(/^Card refreshed: (never, counted from )?(\d{4}-\d{2}-\d{2})\s*$/);
    if (fresh) { mem[fresh[1] ? "refreshFrom" : "refreshed"] = fresh[2]; continue; }
    if (!line.trim().startsWith("-")) continue;
    const m = line.match(ITEM);
    if (!m || !FIELD_TIERS.includes(m[1])) { if (line.trim()) mem.unparsed.push(line); continue; }
    const tier = m[1];
    let rest = m[2].trim();
    if (section === "persona") { mem.persona[tier] = rest; continue; }
    if (section !== "have" && section !== "need") { mem.unparsed.push(line); continue; }
    // An open door: anyone whose portal clears the gate may write to the owner about this need,
    // with no introduction first. Needs are closed unless the line says otherwise.
    const f = {};
    for (let x; (x = rest.match(MEM_FIELD)); rest = rest.slice(0, x.index).trim()) {
      const k = x[3] ? "open" : x[1].toLowerCase();
      if (k in f) break;
      f[k] = x[3] ? true : x[2].trim();
    }
    const witnesses = (f.witnesses || "").split(",").map((w) => w.trim().toLowerCase()).filter(Boolean);
    const seenAt = f.seen || null, to = (f.for || "").toLowerCase() || null;
    const [tagPart, ...glossParts] = rest.split(/\s+[-\u2014]\s+/);
    const tag = normalizeTag(tagPart);
    if (!tag) { mem.unparsed.push(line); continue; }
    const openDoor = !!f.open && (section === "have" || mayOpen(tag));      // on a HAS it is their yes given ahead
    const item = { tag, tier, gloss: glossParts.join(" - ").trim(), witnesses, seenAt, ...(to ? { to } : {}), ...(openDoor ? { open: true } : {}), ...(Number(f.no) > 0 ? { no: Number(f.no) } : {}), ...(f.where ? { where: f.where } : {}), ...(f.waits ? { waits: f.waits } : {}), ...(isDay(f.refreshed) ? { refreshed: f.refreshed } : {}), ...(/^yes$/i.test(f.stays || "") && section !== "have" ? { stays: true } : isDay(f.until) ? { until: f.until } : {}), ...(FIELD_TIERS.includes(f.was) ? { was: f.was } : {}), ...(isDay(f.added) ? { added: f.added } : {}), ...(f.means && meansRead(f.means).length ? { means: meansRead(f.means) } : {}) };
    (section === "have" ? mem.have : mem.need).push(item);
  }
  return mem;
}

function serializeMemory(mem) {
  const line = (i) => `- [${i.tier}] ${i.tag}${i.gloss ? ` - ${i.gloss}` : ""}${i.witnesses && i.witnesses.length ? ` (witnesses: ${i.witnesses.join(", ")})` : ""}${i.seenAt ? ` (seen: ${i.seenAt})` : ""}${i.to ? ` (for: ${i.to})` : ""}${i.open ? " (open door)" : ""}${i.where ? ` (where: ${i.where})` : ""}${i.waits ? ` (waits: ${i.waits})` : ""}${i.was ? ` (was: ${i.was})` : ""}${i.refreshed ? ` (refreshed: ${i.refreshed})` : ""}${i.stays ? " (stays: yes)" : i.until ? ` (until: ${i.until})` : ""}${i.added ? ` (added: ${i.added})` : ""}${i.means && i.means.length ? ` (means: ${meansLine(i.means)})` : ""}${i.no ? ` (no: ${i.no})` : ""}`;
  const persona = TIER_ORDER.filter((t) => mem.persona[t]).map((t) => `- [${t}] ${mem.persona[t]}`);
  return [
    MEMORY_HEADER(mem.handle),
    ...(mem.username ? [`Username: ${usernameOf(mem)}`, ""] : []),
    ...(mem.used ? [`Numbers used: ${mem.used}`, ""] : []),
    ...(mem.refreshed ? [`Card refreshed: ${mem.refreshed}`, ""] : mem.refreshFrom ? [`Card refreshed: never, counted from ${mem.refreshFrom}`, ""] : []),
    "## Persona",
    ...(persona.length ? persona : ["- [public] "]),
    "",
    "## Have",
    ...mem.have.map(line),
    "",
    "## Need",
    ...mem.need.map(line),
    ...(mem.unparsed.length ? ["", "## Unparsed", "<!-- kept verbatim: these lines did not match the format above -->", ...mem.unparsed] : []),
    "",
  ].join("\n");
}

// The runtime card every other part of the portal already speaks, built from the file.
// Every item has a number the owner can say. A number is never used twice, so "remove 3" can not mean
// something else tomorrow.
function numbered(mem) {
  let used = Math.max(mem.used || 0, ...[...mem.have, ...mem.need].map((i) => i.no || 0));
  const seen = new Set();
  for (const i of [...mem.have, ...mem.need]) { if (!i.no || seen.has(i.no)) i.no = ++used; seen.add(i.no); }
  mem.used = used;
  return mem;
}
function cardFromMemory(mem) {
  numbered(mem);
  const glosses = {};
  for (const i of [...mem.have, ...mem.need]) if (i.gloss) glosses[i.tag] = i.gloss;
  return {
    handle: mem.handle, ...(mem.username ? { username: mem.username } : {}),
    description: mem.persona.public || "",
    personaByTier: mem.persona,
    have: mem.have.map((h) => h.tag),
    haveTier: Object.fromEntries(mem.have.map((h) => [h.tag, h.tier])),
    witnesses: Object.fromEntries([...mem.have, ...mem.need].map((i) => [i.tag, i.witnesses || []])),
    seenAt: Object.fromEntries([...mem.have, ...mem.need].filter((i) => i.seenAt).map((i) => [i.tag, i.seenAt])),
    need: mem.need.map((n) => ({ tag: n.tag, visibility: n.tier, ...(n.to ? { to: n.to } : {}), ...(n.open ? { open: true } : {}) })),
    glosses, used: mem.used, refreshed: mem.refreshed || null, refreshFrom: mem.refreshFrom || null,
    // Its number, the detail of where it was seen, and why it waits. The owner's only, never on a card.
    extra: (() => {
      const x = {}, of = (i) => Object.fromEntries(["where", "waits", "refreshed", "until", "stays", "was", "added", "means"].filter((k) => i[k]).map((k) => [k, i[k]]));
      for (const i of mem.have) x[i.tag] = { no: i.no, ...of(i), ...(i.to ? { hasTo: i.to } : {}), ...(i.open ? { ahead: true } : {}) };
      for (const i of mem.need) x[i.tag] = x[i.tag] ? { ...x[i.tag], needNo: i.no } : { no: i.no, ...of(i) };
      return x;
    })(),
  };
}

function memoryFromCard(card) {
  const x = card.extra || {}, also = new Set(card.have || []);
  const more = (tag, need) => { const e = x[tag] || {}, no = need && also.has(tag) ? e.needNo : e.no || (!need && e.needNo) || null; return { ...(no ? { no } : {}), ...Object.fromEntries(["where", "waits", "refreshed", "added", "means", ...(need ? ["until", "stays", "was"] : [])].filter((k) => e[k]).map((k) => [k, e[k]])) }; };
  return numbered({
    used: card.used || 0, refreshed: card.refreshed || null, refreshFrom: card.refreshFrom || null,
    handle: card.handle, ...(card.username ? { username: card.username } : {}),
    persona: card.personaByTier && Object.keys(card.personaByTier).length ? { ...card.personaByTier, public: card.description || "" } : { public: card.description || "" },
    // A have already on the card is one the person put there, so it carries the owner witness.
    // Whatever witnesses the card actually carries. Substituting owner here meant a have could
    // never be witness-free, so "a have nobody has vouched for stays inside the portal" was
    // unreachable: the owner witness is added when the person confirms, and only then.
    have: (card.have || []).map((tag) => ({ tag, tier: (card.haveTier || {})[tag] || "public", gloss: (card.glosses || {})[tag] || "", witnesses: (card.witnesses || {})[tag] || [], seenAt: (card.seenAt || {})[tag] || null, ...(x[tag] && x[tag].hasTo ? { to: x[tag].hasTo } : {}), ...(x[tag] && x[tag].ahead ? { open: true } : {}), ...more(tag, false) })),
    need: (card.need || []).map((n) => ({ tag: n.tag, tier: n.visibility || "public", gloss: (card.glosses || {})[n.tag] || "", witnesses: (card.witnesses || {})[n.tag] || [], seenAt: (card.seenAt || {})[n.tag] || null, ...(n.to ? { to: n.to } : {}), ...(n.open ? { open: true } : {}), ...more(n.tag, true) })),
    unparsed: card.unparsed || [],
  });
}

async function readMemory(env) {
  const md = await env.MAILBOX.get(MEMORY_KEY);
  if (md) return parseMemory(md);
  // No file yet: a new portal starts one from what it was opened with, and a portal from before there was a
  // file from the card it has. The second is step 1 of 39-data-version.js, so nothing else reads that shape.
  const raw = await env.MAILBOX.get("config:card");
  const old = raw ? JSON.parse(raw) : {
    handle: env.HANDLE || `unnamed${AT_MAZEL}`,
    description: (env.PERSONA || "").trim(),
    need: splitTags(env.NEED).map((tag) => ({ tag, visibility: "public" })),
    have: splitTags(env.HAVE),
  };
  // Migration only: a have already on a card is one the person put there, so it carries the owner
  // witness. Everything written after this has to earn one.
  const mem = memoryFromCard(dated(old));
  for (const h of mem.have) if (!h.witnesses.length) h.witnesses = [OWNER_WITNESS];
  await env.MAILBOX.put(MEMORY_KEY, serializeMemory(mem));
  await env.MAILBOX.put("config:card", JSON.stringify(cardFromMemory(mem)));
  return mem;
}

// A NEED is one of two kinds (2026-12-26). A one-time NEED has a day it comes off the card. A standing NEED stays
// until the person removes it, and is matched all the while. Everything on the card that is not standing gets its day here, and a card that was never
// refreshed has a day to count from. Both are set here, so no way of writing one can leave it out.
function dated(card) {
  const today = dayNow(), extra = { ...(card.extra || {}) };
  for (const n of card.need || []) {
    const { until, ...x } = extra[n.tag] || {};
    if (n.visibility === "private" || x.stays) { if (until) extra[n.tag] = x; } else if (!until) extra[n.tag] = { ...x, until: addDays(today, NEED_DAYS) };
  }
  return { ...card, extra, refreshFrom: card.refreshed ? null : card.refreshFrom || today };
}
async function writeMemory(env, card) {
  card = dated(card);
  const mem = memoryFromCard(card);
  await env.MAILBOX.put(MEMORY_KEY, serializeMemory(mem));
  // A derived copy, so anything still reading config:card sees the projection rather than a stale source.
  const { publicKey, keyId, personaByTier, haveTier, witnesses, unparsed, extra, used, refreshed, refreshFrom, ...persist } = card;
  await env.MAILBOX.put("config:card", JSON.stringify(persist));
}

// What HAAH adds to a plain A2A card. Lives in the extension's params, never at the top level.
// What a have is worth depends on who saw it. Every have carries its witnesses, and the person
// themselves is one of them: an OWNER witness, the weakest kind, recorded when they confirm the
// have out loud. Owner-attested haves are public and do reach the directory for now; a have with no
// witness at all, not even the person, stays inside the portal.
//
// DIRECTORY_REQUIRES_WITNESS=1 raises that bar: owner-only haves stop reaching the directory and travel no
// further than tribe and inner. Default off; it flips in v0.6.0-trust.
const OWNER_WITNESS = "owner";
const witnessesOf = (card, tag) => ((card.witnesses || {})[tag] || []).filter(Boolean);
const witnessedFor = (card, tag) => witnessesOf(card, tag);
const corroboratedFor = (card, tag) => witnessesOf(card, tag).filter((w) => w !== OWNER_WITNESS);
const directoryNeedsWitness = () => false;
