// What a line on the card may hold: its size, the owner's own words, its sources and dates, and which lines come first.
// ---------------------------------------------------------------------------
// Cards worth reading (release one, piece 1). The agent writes sentences; this portal decides what
// goes up. Every rule below is code, so it holds whoever wrote the item and whatever AI they use.
const MAX_CARD_ITEMS = 300;              // kept on one card, public and private together
const MAX_ITEMS_A_WRITE = 40;
const ITEM_TEXT = 2000;                  // the one limit on a line, and it is a technical one
// The directory keeps 200 characters of a line and 300 of a NEED. It gets the start of a longer one, cut between two words.
const forDirectory = (t, max) => (String(t || "").length <= max ? String(t || "") : `${String(t).slice(0, max - 1).replace(/\s+\S*$/, "")}…`);
const CARD_BAR = { HAS: 5, NEED: 2 };
const ONE_QUESTION = "What are you working on this week?";
// What write_card takes, said in full wherever an agent may have to send it without seeing the tool's
// own description: in the setup steps, and whenever a call comes in with fields it does not have.
const CARD_FIELDS = ["handle", "persona", "items", "names", "their_words", "sayings", "reached", "read_everything", "people", "card_refresh", "full_read", "brain_dump", "settled", "no_sign"];
const ITEM_FIELDS = ["side", "text", "from", "seen", "where", "asked", "closing", "tag", "no", "sayings"];
// Fields that are gone. An AI that read older instructions still sends them: nothing reads them, and the card is not refused for them.
const GONE_FIELDS = ["about", "who"];
const CARD_SHAPE = `{"username":"lea${AT_MAZEL}","persona":"Two or three plain sentences.","names":{"Postgres":"tool"},"their_words":{"Postgres":31,"little downtime":12,"runbook":9,"security audit":7,"team of two":5},"sayings":{"boring on purpose":6},"reached":{"mail":true,"calendar":true,"calls":true,"files":true,"team_chat":false},"items":[` +
  `{"side":"HAS","text":"Can move a large Postgres database to new hardware with little downtime, boring on purpose: moved 2 TB in nine minutes.","from":["code","mail"],"seen":"2026-11","where":"runbook for the database move","sayings":[{"saying":"boring on purpose","means":"every step is rehearsed and written down first, so nothing on the night is a surprise","where":"call about the database move","when":"2026-11-18"}]},` +
  `{"side":"NEED","text":"Looking for someone who has run a team of two through a security audit in a month.","from":"mail","seen":"${dayNow()}","where":"email about the security audit","asked":"who do we know that has been through an audit?","closing":"none"}]}`;
// The card is written in the person's own words (spec 14.12 item 8, c). Their AI counts the words and
// phrases they use most and sends them. They are kept here for the owner alone, and nothing is checked against them.
const OWN_WORDS_MIN = 5, OWN_WORDS_KEPT = 60, OWN_WORDS = "config:their-words";
function ownWords(v, knows = null) {
  const rows = Array.isArray(v) ? v.map((x) => (x && typeof x === "object" ? [x.word ?? x.phrase ?? x.text, x.count ?? x.n ?? 1] : [x, 1])) : v && typeof v === "object" ? Object.entries(v) : [];
  const seen = new Map();
  for (const [k, n] of rows.slice(0, 400)) {
    const w = memSafe(k, 60).replace(/[()"]/g, "").replace(/\s+/g, " ").trim(), count = Math.max(1, Math.min(1e6, Math.floor(Number(n)) || 1));
    // "the" and "and" are nobody's own, and neither is an address or a number.
    if (w.length < 3 || w.split(" ").length > 5 || !/\p{L}{3}/u.test(w) || (!w.includes(" ") && !fitWords({ text: w }).size)) continue;
    // Somebody else's name is not a word for a card, however often it is said.
    if (knows && guardText(w, knows).out.length) continue;
    const key = w.toLowerCase();
    if (!seen.has(key) || seen.get(key).n < count) seen.set(key, { w, n: count });
  }
  return [...seen.values()].sort((a, b) => b.n - a.n || a.w.localeCompare(b.w)).slice(0, OWN_WORDS_KEPT);
}
// Their word with an s on it is still their word.
const hasWord = (w, text) => new RegExp(`(?<![\\p{L}\\p{N}])${reEsc(w)}(?:e?s|'s)?(?![\\p{L}\\p{N}])`, "iu").test(String(text || ""));
const wordsIn = (list, text) => (list || []).filter((w) => hasWord(w, text));
const quoted = (l) => joinWords(l.map((w) => `"${w}"`));
// Where their words come from, and their sayings (spec 14.12 item 8, g). At setup and at every card
// refresh their AI reads three things when it can reach them, and says which it reached. From those it
// counts the sayings they repeat. What they mean by one, when their AI sends it, goes out with the item,
// so a stranger's AI can act on it without knowing the saying. An item is taken without it too.
const SOURCES = { mail: "email", calendar: "calendar", calls: "the note taker or transcription tool that writes up their calls, and in those their own turns only", crm: "customer records", notes: "notes", files: "documents, files and code, first of all the documents and decks they send most often to customers and partners", team_chat: "team chat", tasks: "task or project tool", past_chats: "past chats with you and what you remember of them, first of all the work they do most often with you", other: "anything else you are connected to" };
// How the person reads each one, in the line that says what was read.
const READ_WORDS = { mail: "mail", calendar: "calendar", calls: "calls", crm: "customer records", notes: "notes", files: "documents and files", team_chat: "team chat", tasks: "task list", past_chats: "past chats with your AI", other: "other tools" };
const OLD_SOURCES = { transcripts: "calls", documents: "files", ai_work: "past_chats", memory: "past_chats" };
const READ_ALL = `Read everything you can open for them: ${Object.values(SOURCES).join("; ")}. Skip what you can not open. Never ask them to connect anything.`;
const SAYINGS = "config:sayings", SAYINGS_KEPT = 40, SAYING_HEARD = 3, SHOWN_TEXT = 2400;
const NONE_REACHED = "Your AI could open none of your mail, calls, notes or files for this, so it is written from what you said.";
const readLine = (r) => { const l = Object.keys(SOURCES).filter((k) => r && r[k]).map((k) => READ_WORDS[k]); return l.length ? `Read for this: your ${joinWords(l)}.` : ""; };
function reachedOf(v) {
  const yes = (x) => x === true || /^(yes|true)$/i.test(String(x)), name = (k) => { const n = String(k).trim().toLowerCase().replace(/[\s-]+/g, "_"); return OLD_SOURCES[n] || (n in SOURCES ? n : null); };
  const said = Array.isArray(v) ? v.map((k) => [k, true]) : v && typeof v === "object" ? Object.entries(v) : [];
  const known = said.map(([k, x]) => [name(k), yes(x)]).filter(([k]) => k);
  if (!known.length && !Array.isArray(v)) return null;
  return Object.fromEntries(Object.keys(SOURCES).map((k) => [k, known.some(([n, x]) => n === k && x)]));
}
const sayingWords = (s) => String(s || "").toLowerCase().split(/[^\p{L}\p{N}']+/u).filter(Boolean);
const sayingKey = (s) => sayingWords(s).join(" ");
// "crawl, walk, run" is the same saying as "crawl walk run".
const sayingRe = (s, flags = "iu") => new RegExp(`(?<![\\p{L}\\p{N}])${sayingWords(s).map(reEsc).join("[^\\p{L}\\p{N}]+")}(?![\\p{L}\\p{N}])`, flags);
const sayingsIn = (list, text) => (list || []).filter((s) => sayingWords(s).length && sayingRe(s).test(String(text || "")));
function sayingsOf(v, knows = null) {
  const rows = Array.isArray(v) ? v.map((x) => (x && typeof x === "object" ? [x.saying ?? x.phrase ?? x.text, x.heard ?? x.count ?? x.n ?? 0] : [x, 0])) : v && typeof v === "object" ? Object.entries(v) : [];
  const seen = new Map();
  for (const [k, n] of rows.slice(0, 200)) {
    const s = memSafe(k, 80).replace(/[()"|=@]/g, "").replace(/\s+/g, " ").trim(), heard = Math.max(0, Math.min(1e6, Math.floor(Number(n)) || 0)), w = sayingWords(s);
    // A saying is two to six words, heard on three or more calls or in three or more documents.
    if (w.length < 2 || w.length > 6 || heard < SAYING_HEARD) continue;
    // Somebody else's name is not a saying for a card.
    if (knows && guardText(s, knows).out.length) continue;
    const key = sayingKey(s);
    if (!seen.has(key) || seen.get(key).n < heard) seen.set(key, { s, n: heard });
  }
  return [...seen.values()].sort((a, b) => b.n - a.n || a.s.localeCompare(b.s)).slice(0, SAYINGS_KEPT);
}
async function sayingsBook(env) {
  const b = (await getObj(env, SAYINGS)) || {}, map = (v) => (v && typeof v === "object" && !Array.isArray(v) ? v : {});
  return { list: (Array.isArray(b.list) ? b.list : []).filter((x) => x && typeof x.s === "string"), means: map(b.means), asked: map(b.asked), reached: b.reached || null, none: !!b.none, told: b.told || null };
}
const sayingsKnown = (book) => ({ list: book.list.map((x) => x.s), means: book.means, asked: book.asked });
// What they mean by one saying, as their AI sent it with the item. Guard one holds for it, because it goes out with the item.
function meansOf(saying, e, knows) {
  const clean = (v, max) => memSafe(v, max).replace(/[()|]/g, " ").replace(/\s[=@]\s/g, " ").replace(/\s+/g, " ").trim();
  const g = guardText(clean(e.means, 500), knows), when = String(e.when || "").trim(), why = whoseIsIt(g);
  return why ? { bad: `sayings, "${saying}": ${why}` } : { ok: g.text ? { says: saying, means: g.text, where: clean(e.where, 80), when: /^\d{4}-\d{2}(-\d{2})?$/.test(when) ? when : "" } : null };
}
// update_card and the page that takes a NEED write an item without write_card. What a saying in it means goes along when it is on file.
function sayingsHold(before, after, book) {
  if (!book || !book.list.length) return after;
  const old = new Map(everyItem(before).map((i) => [i.side + i.tag, i.text])), card = { ...after, extra: { ...(after.extra || {}) } };
  for (const i of everyItem(after)) {
    if (old.get(i.side + i.tag) === i.text) continue;                       // this change did not touch it
    const { means, ...x } = card.extra[i.tag] || {}, held = sayingsIn(book.list, i.text).filter((s) => book.means[sayingKey(s)]);
    if (held.length || means) card.extra[i.tag] = { ...x, ...(held.length ? { means: held.map((s) => ({ says: s, ...book.means[sayingKey(s)] })) } : {}) };
  }
  return card;
}
function shapeProblem(args) {
  const extra = (o, ok) => Object.keys(o || {}).filter((k) => !ok.includes(k) && k !== "confirmed").map((k) => String(k).slice(0, 40));
  const top = extra(args, CARD_FIELDS), list = args.items === undefined ? [] : args.items;
  const wrong = [];
  if (top.length) wrong.push(`there is no field called ${joinWords(top)}`);
  if (!Array.isArray(list)) wrong.push("items is a list");
  else {
    if (list.some((i) => !i || typeof i !== "object" || Array.isArray(i))) wrong.push("each item is an object");
    const inner = [...new Set(list.flatMap((i) => (i && typeof i === "object" ? extra(i, [...ITEM_FIELDS, ...GONE_FIELDS]) : [])))];
    if (inner.length) wrong.push(`an item has no field called ${joinWords(inner.slice(0, 12))}`);
  }
  return wrong.length ? `Not written, and nothing was changed: ${wrong.join("; ")}. Send exactly this shape: ${CARD_SHAPE} from is any of ${FROM_LIST.join(", ")}. names says what each capitalised name is, and whose each phone number, email and street address is: ${[...NAME_OK, "person"].join(", ")}. their_words is the words and phrases they use most, each with how many times you saw it. sayings is the phrases of two to six words they repeat, each with how many calls or documents you heard it in; an item that holds one can carry what they mean by it, in its own sayings. reached says what you could open and read: ${Object.keys(SOURCES).join(", ")}. where is a few words on the record you read, with no date in it. asked and closing are for a NEED: the words they asked for it in, and what came after that settles it, or "none".` : null;
}
// A NEED is there because somebody is still looking (Avery, 2026-12-17, from a test on real records: one
// went up off an old card, when a new email about it said they had passed on it and had found someone).
const RAN_OUT = `nothing in ${NEED_DAYS} days showed you still looking`, SETTLED = "it is settled", HID = "you hid it", HELD_BEFORE = "kept back earlier, so it is yours to say";
const NO_SIGN = /^(?:none|no|nothing|no signs?|n\/a)(?: (?:found|after|since|newer|later|seen|that|settles|it|so|far|yet|of|one|in|the|records?|mail|then))*\.?$/i;
// Their own name for the record, as the owner reads it: "from your Dec 17 email about a city bid".
// What they see beside an item: one clean phrase for the record and one date (spec 14.12 item 8, f).
// A date written into the record's own words comes out of the phrase, and one date is said after it.
const MON3 = "jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec", MON_NAME = "jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?";
const DATE_WORDS = new RegExp(`(?<![\\p{L}\\p{N}])(?:(\\d{4})-(\\d{2})(?:-(\\d{2}))?(?!\\d)|(${MON_NAME})\\.?\\s+(\\d{1,2})(?:st|nd|rd|th)?(?![\\d:])(?:,?\\s+(\\d{4})(?!\\d))?|(\\d{1,2})(?:st|nd|rd|th)?\\s+(?:of\\s+)?(${MON_NAME})\\.?(?![\\p{L}])(?:,?\\s+(\\d{4})(?!\\d))?|(${MON_NAME})\\.?,?\\s+(\\d{4})(?!\\d))`, "giu");
const monthNo = (m) => String(MON3.split("|").indexOf(String(m).toLowerCase().slice(0, 3)) + 1).padStart(2, "0");
// With no year said, it is the newest such day that is not in the future.
const yearFor = (mm, dd) => { const now = dayNow(), y = Number(now.slice(0, 4)); return `${y}-${mm}-${dd}` > now ? y - 1 : y; };
function recordParts(where) {
  let day = "";
  const take = (d) => { if (d.length > day.length) day = d; };
  let what = String(where || "").split(/(?:^|;\s*)said:/)[0].replace(DATE_WORDS, (m, y1, m1, d1, mo2, d2, y2, d3, mo3, y3, mo4, y4) => {
    if (y1) { if (Number(m1) < 1 || Number(m1) > 12) return m; take(`${y1}-${m1}${d1 ? `-${d1}` : ""}`); }
    else if (mo2) { const mm = monthNo(mo2), dd = String(d2).padStart(2, "0"); if (Number(d2) < 1 || Number(d2) > 31) return m; take(`${y2 || yearFor(mm, dd)}-${mm}-${dd}`); }
    else if (mo3) { const mm = monthNo(mo3), dd = String(d3).padStart(2, "0"); if (Number(d3) < 1 || Number(d3) > 31) return m; take(`${y3 || yearFor(mm, dd)}-${mm}-${dd}`); }
    else take(`${y4}-${monthNo(mo4)}`);
    return "\u0001";
  });
  // A date at the end takes the words that led up to it ("on", "from", "the week of"). One in the middle takes only those that mean nothing without it.
  const bare = (t) => t.replace(/[,;:.–-]/g, ""), LEAD = /^(?:on|dated|since|sent|around|at|in|from)$/i, TAIL = /^(?:on|of|from|dated|in|since|sent|around|about|at|for|by|until|through|to|and|&|or|the|week|weeks|month|day)$/i, LINK = /^(?:and|&|or|to|through)?$/i;
  const toks = what.split(/\s+/).filter(Boolean), out = [];
  for (let k = 0; k < toks.length; k++) {
    if (!toks[k].includes("\u0001")) { out.push(toks[k]); continue; }
    const atEnd = toks.slice(k + 1).every((t) => t.includes("\u0001") || LINK.test(bare(t)));
    while (out.length && (atEnd ? TAIL : LEAD).test(bare(out[out.length - 1]))) out.pop();
    if (atEnd) break;
  }
  what = out.join(" ").replace(/\s+([,;:.])/g, "$1").replace(/^[\s,;:.–-]+|[\s,;:.–-]+$/g, "").replace(/^(?:from|in|on|of)\s+/i, "").replace(/^(?:an?|the|your|their|his|her|my|our)\s+/i, "");
  return { what, day };
}
function evidence(i) {
  const r = recordParts(i.where), since = String(i.since || ""), said = i.from.length === 1 && i.from[0] === "owner";
  // One date. The day the item was last seen, when it has one; with only a month, a day in the record's own words that falls in it.
  const day = isDay(since) ? since : r.day.length === 10 && (!since || r.day.startsWith(since.slice(0, 7))) ? r.day : since || r.day;
  const what = r.what && !said ? r.what : said ? "what you said" : joinWords(i.from.map((k) => FROM_WORDS[k]).filter(Boolean)).replace(/their own/g, "your own").replace(/\btheir\b/g, "your");
  return [what, sayDay(day)].filter(Boolean).join(", ");
}
const staysTill = (i) => (i.side === "NEED" && i.stays ? "stays open until you remove it" : i.side === "NEED" && i.until ? `on your card until ${sayDay(i.until)}` : "");
const HANDLE_CHANGE_MS = 24 * 3600 * 1000;
// Where an item came from, as a stranger may read it. The detail stays in the owner's own file.
const FROM_WORDS = { owner: "their own words", code: "their code", files: "their files", notes: "their notes", mail: "their mail", calendar: "their calendar", calls: "their calls", team_chat: "their team chat", tasks: "their task list", crm: "their customer records", contacts: "their contacts", memory: "what their AI knows of their work", web: "the web", other: "another tool of theirs" };
const FROM_LIST = Object.keys(FROM_WORDS).map((k) => (k === "owner" ? "said" : k));
const FROM_KINDS = { owner: "owner", said: "owner", person: "owner", "the owner": "owner", code: "code", git: "code", repo: "code", files: "files", file: "files", docs: "files", documents: "files", document: "files", decks: "files", notes: "notes", note: "notes", mail: "mail", email: "mail", emails: "mail", signature: "mail", calendar: "calendar", meetings: "calendar", calls: "calls", call: "calls", "a call": "calls", transcripts: "calls", transcript: "calls", "call transcripts": "calls", team_chat: "team_chat", "team chat": "team_chat", "team-chat": "team_chat", tasks: "tasks", task: "tasks", projects: "tasks", "task list": "tasks", crm: "crm", "customer records": "crm", contacts: "contacts", "address book": "contacts", memory: "memory", chat: "memory", chats: "memory", past_chats: "memory", "past chats": "memory", conversation: "memory", conversations: "memory", web: "web", website: "web", other: "other" };
// Nothing in here asks for a product by name. Lines written before 0.6.26 kept the name of the product
// they were read in, so those names are still understood, and what is written from now on is the kind.
const OLD_NAMES = { github: "code", gitlab: "code", drive: "files", notion: "files", obsidian: "notes", gmail: "mail", outlook: "mail", "google-calendar": "calendar", hubspot: "crm", salesforce: "crm", linkedin: "contacts" };
const kindIn = (w) => { const k = String(w || "").trim().toLowerCase(); return Object.hasOwn(FROM_KINDS, k) ? FROM_KINDS[k] : Object.hasOwn(OLD_NAMES, k) ? OLD_NAMES[k] : null; };
const kindsStored = (v) => [...new Set((Array.isArray(v) ? v : String(v || "").split(",")).map((w) => String(w || "").trim()).filter(Boolean).map((w) => kindIn(w) || "other"))].slice(0, 8);
const fromKinds = (witnesses) => [...new Set((witnesses || []).map(kindIn).filter(Boolean))].sort();
const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const monthOf = (d) => { const m = /^(\d{4})-(\d{2})/.exec(String(d || "")); return m && MONTHS[m[2] - 1] ? `${MONTHS[m[2] - 1]} ${m[1]}` : ""; };
const joinWords = (l) => (l.length < 2 ? l.join("") : `${l.slice(0, -1).join(", ")} and ${l[l.length - 1]}`);
const whereFrom = (from, since, whose = "their") => {
  const w = joinWords((from || []).map((k) => FROM_WORDS[k]).filter(Boolean)).replace(/\btheir\b/g, whose).replace(/their own/g, whose === "your" ? "your own" : "their own");
  return [w && `from ${w}`, monthOf(since)].filter(Boolean).join(", ");
};

// How the strongest is worked out. More places it was seen, more that is specific in the sentence, and
// newer: three months newer counts as much as one more specific pair of words. Nothing in it reads the
// clock, so the order changes only when the card does.
function itemRank(card) {
  const month = (t) => { const m = /^(\d{4})-(\d{2})/.exec(String((card.seenAt || {})[t] || "")); return m ? m[1] * 12 + Number(m[2]) : 0; };
  const dated = [...(card.have || []), ...(card.need || []).map((n) => n.tag)].map(month).filter(Boolean);
  const oldest = dated.length ? Math.min(...dated) : 0;
  const score = new Map();
  const of = (t) => { if (!score.has(t)) score.set(t, 2 * Math.min(3, witnessesOf(card, t).length) + Math.min(6, fitWords({ text: (card.glosses || {})[t] || "" }).size) / 2 + (month(t) || oldest) / 3); return score.get(t); };
  const seen = (t) => Date.parse((card.seenAt || {})[t] || "") || 0;
  return (a, b) => of(b) - of(a) || seen(b) - seen(a) || a.localeCompare(b);
}

