// Guard one: other people's names, phone numbers and addresses stay off a card and out of know-how.
// ---- the guard ----
// Guard one (2026-12-24): other people's names, phone numbers and addresses stay off a card and out of know-how. The
// person's own go anywhere they put them, and so do links and the names of companies. There is no other check on what a line says.
const NAME_OK = ["own", "company", "tool", "place", "public", "word"], NAME_NO = { person: "someone" };
const OLD_KINDS = { client: "company", deal: "company" };                   // what older instructions called them
const kindOfName = (v) => { const k = String(v || "").toLowerCase(); return Object.hasOwn(OLD_KINDS, k) ? OLD_KINDS[k] : k; };
// Words a sentence may open with. An opening word is always capitalised, so one that is not here might
// be a name, and the agent is asked. Each doing word counts in every form it takes.
const DOING = ("accept add adapt adopt advise aim answer archive arrange ask assemble attend audit automate avoid bake benchmark bind book brew bridge calibrate carve catalog chair check clean climb close coach code collect combine compare compile compose connect consult convert cook coordinate correct cover create cultivate curate cure cure date debug decode define deliver deploy describe design detect develop digitize direct document draft edit employ end engineer estimate evaluate examine explain explore export extract farm ferment film fire fit fix fold follow forge form found gather glaze grade graft guide handle harvest help hire host illustrate implement import improve index inspect install integrate interview introduce invent invite join judge juggle knit label launch learn lecture lend like list load log look machine maintain manage map mark match measure mend mentor migrate mill mix model monitor move name need note observe offer open operate orchestrate order organize own pack paint pair parse patch photograph pick pilot plan plant play plot polish port practice predict prefer prepare present preserve press print process produce profile program proofread prototype prove publish pull purchase qualify query race raise rank re-run rebuild receive record recruit recover redesign reduce refactor refinish regrind relearn release remove rent repair replace reproduce rescue research restore retire reverse review revive rewrite roast route sail sample save scale scan schedule score scrape script seal search secure seek send serve sew share sharpen shoot show simulate sketch solve sort source speak split sponsor spot stage start stitch stock stop store study supply support survey swap switch take talk teach tend test throw time trace track train transcribe translate travel treat trim tune turn tutor type update upgrade use verify visit volunteer want warm wash watch weave weld wire work wrap write drop boost break bring call care change charge check choose combine command commission complete conduct configure confirm contribute control count craft crack debate deal deliver demonstrate discover divide double drill ease eliminate enable end engrave enter equip establish expand expect extend fetch fill finish flip focus format free frame freeze gain generate grant grind group halve haul heal identify inform inherit integrate isolate issue keep lay lift limit link loan lock lower merge mock mount mow negotiate open operate orchestrate outline overhaul own park pass patrol perform persuade pin pitch place plumb plow pool pour probe process program project prune pump push quarry quilt quote reach rebind re-roof reconcile refit register rehearse renovate reopen report request reserve reset resolve respond restart restructure result retrofit return reuse review rig rip roll round rule rush salvage sand screen script sculpt separate settle shape shave shear shift ship shorten sift sign slash slice slow smoke smooth solder span spin spray squeeze stack stain standardize steer stream strip strike structure style submit summarize supervise swim tackle tailor tally tan target taste tile tie tighten till touch tour trade transfer transform trap trigger triple troubleshoot turn unblock uncover untangle upholster validate value vet view wait walk warn water wean widen win wind wipe wrangle yield zone").split(" ");
const doing = (v) => { const e = v.endsWith("e") ? v.slice(0, -1) : v, d = v + v.slice(-1), y = /[^aeiou]y$/.test(v) ? v.slice(0, -1) : null; return [v, `${v}s`, `${v}es`, `${e}ed`, `${e}ing`, `${d}ed`, `${d}ing`, ...(y ? [`${y}ies`, `${y}ied`] : [])]; };
const OPENERS = new Set([...DOING.flatMap(doing), ...("they they're they've they'd they'll she she's he he's their his her you you're your there there's here because so also then if while although though once now just only maybe perhaps please thanks yes " +
  "a an the i i'm i've i'd i'll we we're we've my our can could has have had is are was were will would should someone somebody anyone people who what when where why how which " +
  "built build builds building rebuilt wrote written made make makes making led lead leads leading ran run runs running knows know knew known taught keeps keep kept gives give given got get gets found finds find sells sell sold bought buys buy took taken set sets setting " +
  "cut cuts cutting drew draws draw drives drove drive grew grows grow holds held hold lent left leaves met meets meet paid pays pay reads read rode ride sang sing sings sent shot sought spent spoke spoken stood thought threw understands understood wove won wants worn re-leathered reachable able available ready willing happy glad free " +
  "in on at for from with to of by as and or but not no one two three four five six seven eight nine ten twenty first second third this that these those it its all any some more most new old early late after before during since until about over under between inside outside every each both daily weekly monthly " +
  "access advice hands-on deep long short small large local remote spare two-person self-taught former fluent").split(" ")]);
const SAFE_CAPS = new Set(("kb mb gb tb pb kw mw gw hz khz mhz ghz i ai api apis cli sdk ui ux url html css json pdf csv sql gpu gpus cpu cpus ram ssd os ios tv 3d 2d vr ar ml llm llms nlp etl ci cd qa it hr pr pm crm erp cms seo saas paas b2b b2c d2c kpi kpis okr okrs roi mvp poc rfp rfps sla slas sop sops " +
  "ceo cto cfo coo cmo cro cio ciso vp vps svp phd mba us usa uk eu un nda ndas llc q1 q2 q3 q4 am pm utc est pst gmt faq diy " +
  "monday tuesday wednesday thursday friday saturday sunday mondays tuesdays wednesdays thursdays fridays saturdays sundays january february march april may june july august september october november december english spanish french german portuguese italian dutch japanese chinese korean arabic hebrew hindi russian").split(" "));
const LINK = /\bhttps?:\/\/\S+|\bwww\.\S+/gi;
const EMAIL = /[^\s@<>()"',;:]+@[^\s@<>()"',;:]+\.[a-z]{2,}/gi;
const PHONE = /(?<![\w.,/-])(?:\+|\(?\d)[\d\s().-]{7,}\d(?![\w-])/g;
const STREET = /(?<![\p{L}\p{N}])\d{1,6}[a-zA-Z]?\s+(?:(?:[NSEW]\.?|\p{Lu}[\p{L}.'\u2019-]*|\d+(?:st|nd|rd|th))\s+){1,4}(?:[Ss]treet|St|[Aa]venue|Ave|[Rr]oad|Rd|[Bb]oulevard|Blvd|[Ll]ane|Ln|[Dd]rive|Dr|[Cc]ourt|Ct|[Pp]lace|Pl|[Ss]quare|Sq|[Tt]errace|[Ww]ay|[Pp]arkway|Pkwy|[Hh]ighway|Hwy)(?![\p{L}\p{N}])|(?<![\p{L}\p{N}])\p{Lu}[\p{L}-]*(?:stra(?:ß|ss)e|gasse|weg|platz|allee|laan|straat|gatan)\s+\d+[a-z]?(?![\p{L}\p{N}])/gu;
// The phone numbers and addresses in a text. { raw, key }: the same number written two ways has one key.
function detailsIn(text) {
  const out = []; let left = String(text || "").replace(LINK, (m) => " ".repeat(m.length));
  const take = (re, key) => { left = left.replace(re, (m) => { const k = key(m); if (!k) return m; out.push({ raw: m.trim(), key: k }); return " ".repeat(m.length); }); };
  take(EMAIL, (m) => m.toLowerCase());
  take(STREET, (m) => m.toLowerCase().replace(/[.\s]+/g, " ").trim());
  take(PHONE, (m) => { const d = m.replace(/\D/g, ""), plus = m.trim().startsWith("+"); return /\d{4}-\d{2}-\d{2}|(?:^|\D)(?:19|20)\d\d\s*-\s*(?:19|20)\d\d(?:\D|$)/.test(m) || d.length > 15 || d.length < (plus ? 8 : 10) ? null : d.length === 11 && d[0] === "1" ? d.slice(1) : d; });
  return { found: out, left };
}
const detailKey = (t) => { const f = detailsIn(t).found; return f.length === 1 && f[0].raw.length >= String(t).trim().length - 1 ? f[0].key : null; };
const reEsc = (s) => String(s).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const bounded = (s, flags) => new RegExp(`(?<![\\p{L}\\p{N}])${reEsc(s)}(?![\\p{L}\\p{N}])`, flags);

// Words a sentence may open with that are also what a person or a company is called. These are always
// asked about, every time: what "Mark" was in one sentence says nothing about the next.
const ALSO_NAMES = new Set("mark grant target will may april june august drew cook park rush sage chase bill rob pat sue frank jack".split(" "));
const MONTH_NAMES = new Set(["may", "april", "june", "august"]);
const MONTH_BEFORE = /(?:\b(?:in|since|until|till|during|last|next|every|each|early|late|mid|this|through|by|of|(?:january|february|march|april|may|june|july|august|september|october|november|december)(?:,| and| to| or| through)?)|\d|-)\s*$/i;
// Any other opening word is a name when what follows it is what somebody did: "Scale hired me", "Stitch and I".
const DID = new Set([...DOING.map((v) => doing(v)[3]), ...DOING.map((v) => doing(v)[5]), ..."and's is was has had told gave made built wrote led ran sold bought took wants needs said sent won paid".split(" ")]);
const actsLikeAName = (word, after) => { const next = (after.match(/^\s+([\p{L}']+)(?:\s+([\p{L}']+))?/u) || []), a = (next[1] || "").toLowerCase(), b = (next[2] || "").toLowerCase(); return DOING_BASE.has(word) && ((a === "and" && ["i", "we", "me"].includes(b)) || (DID.has(a) && ["me", "us", "my", "our", "a", "an", "the", "to", "i"].includes(b))); };
const DOING_BASE = new Set([...DOING, ...DOING.map((v) => `${v}s`)]);
// A digit and a capital is a name, like the maker of a tape, unless it is a measure.
const MEASURE = /^\d+(?:TB|GB|MB|KB|PB|K|KG|KM|KW|KWH|MW|GW|V|W|A|HP|PM|AM|D|G|X|FPS|HZ|KHZ|MHZ|GHZ|DPI|C|F|L|M2|USD|EUR|GBP)$/;
// Letters of a script that has no capitals. In a sentence that is mostly one of those, code can not tell.
const uncased = (v) => (v.match(/\p{Lo}/gu) || []).length;
// The names this portal already knows are somebody's: contacts, people whose cards are held, and every
// name an agent has said is a person. And whose the phone numbers and addresses are that somebody has said.
async function guardKnows(env, said = {}, handle = null) {
  const kept = (await getObj(env, "config:card-names")) || {};
  const names = Object.fromEntries(Object.entries(kept).map(([n, k]) => [n, kindOfName(k)]));
  const odd = [];
  for (const [k, v] of Object.entries(said && typeof said === "object" && !Array.isArray(said) ? said : {}).slice(0, 200)) {
    const n = String(k).replace(/\s+/g, " ").trim().slice(0, 80), kind = kindOfName(v);
    if (!n) continue;
    if (!NAME_OK.includes(kind) && !NAME_NO[kind]) { odd.push(n); continue; }
    if (NAME_NO[names[n]] && !NAME_NO[kind]) continue;                 // once somebody's, it stays so
    names[n] = kind;
  }
  const no = [], mine = new Set([String(env.OWNER_EMAIL || "").toLowerCase()].filter(Boolean)), others = new Set();
  for (const [n, kind] of Object.entries(names)) {
    const d = detailKey(n); if (d) { (NAME_NO[kind] ? others : mine).add(d); continue; }
    if (!NAME_NO[kind]) continue;
    no.push({ name: n, as: NAME_NO[kind], kind, flags: "giu" });
    if (kind === "person") for (const part of n.split(" ")) if (part.length > 2 && /^\p{Lu}/u.test(part)) no.push({ name: part, as: NAME_NO.person, kind, flags: "gu" });
  }
  const now = new Set(Object.keys(said && typeof said === "object" && !Array.isArray(said) ? said : {}).map((k) => String(k).replace(/\s+/g, " ").trim().toLowerCase()));
  const ok = new Set(Object.entries(names).filter(([n, kind]) => NAME_OK.includes(kind) && (now.has(n.toLowerCase()) || !ALSO_NAMES.has(n.toLowerCase()))).map(([n]) => n.toLowerCase()));
  // Their own first name is in their handle, so nobody is asked about that one.
  for (const part of String(handle || (await readMemory(env)).handle || "").toLowerCase().split("@")[0].split(/[._-]/)) if (part.length > 1 && !NAME_NO[names[part]]) ok.add(part);
  const own = new Set(Object.entries(names).filter(([, kind]) => kind === "own").map(([n]) => n.toLowerCase()));
  for (const g of await loadGhosts(env)) {
    const n = String(g.name || "").replace(/\s+/g, " ").trim();
    if (n.includes(" ") && !own.has(n.toLowerCase())) no.push({ name: n, as: NAME_NO.person, kind: "person", flags: "giu" });
  }
  for (const c of await knownCards(env)) if (c.displayName && c.displayName.includes(" ")) no.push({ name: c.displayName, as: NAME_NO.person, kind: "person", flags: "giu" });
  no.sort((a, b) => b.name.length - a.name.length);
  return { names, kept, ok, no, mine, others, odd };
}
// The names that can be in a text at all, found by plain comparison. Only those are then looked for with care. With
// 5,000 contacts, looking for every name with care took seconds after each save.
const folded = (s) => String(s || "").toLowerCase().toUpperCase().toLowerCase().replace(/\u03c2/g, "\u03c3");
const maybeIn = (no, text, as = (n) => n) => { const t = folded(text); return no.filter((n) => t.includes(folded(as(n.name)))); };
// Names out, and what is left that nobody has said is harmless. `unknown` is never put up.
function guardText(text, knows) {
  let t = String(text || "");
  const out = [];
  for (const n of maybeIn(knows.no, t)) {
    const re = new RegExp(`(?:\\b(?:the|a|an|our|my)\\s+)?${bounded(n.name, "u").source}`, n.flags);
    t = t.replace(re, () => { out.push(n.name); return n.as; });
  }
  // A link is theirs to put up. A number or an address is looked up, and never read as a name.
  const { found, left: bare } = detailsIn(t), theirs = found.filter((d) => (knows.others || new Set()).has(d.key)).map((d) => d.raw), whose = found.filter((d) => !(knows.others || new Set()).has(d.key) && !(knows.mine || new Set()).has(d.key)).map((d) => d.raw);
  let left = bare;
  for (const n of [...knows.ok].sort((a, b) => b.length - a.length)) left = left.replace(bounded(n, "giu"), (m) => " ".repeat(m.length));
  const unknown = []; let last = null;
  const letters = (left.match(/\p{L}/gu) || []).length, mixed = uncased(left) * 2 <= letters;
  for (const m of left.matchAll(/[\p{L}\p{N}][\p{L}\p{N}.+#&'\u2019-]*/gu)) {
    const raw = m[0].replace(/['’]s$/i, "").replace(/[.'’]+$/, ""), low = raw.toLowerCase().replace(/’/g, "'");
    const parts = raw.split("-").filter(Boolean);
    const before = left.slice(0, m.index), after = left.slice(m.index + m[0].length);
    const ask = (mixed && uncased(raw) > 1) || (/^\d+\p{Lu}/u.test(raw) && !MEASURE.test(raw) && !SAFE_CAPS.has(low))
      || (/^\p{Lu}/u.test(raw) && ALSO_NAMES.has(low) && !(MONTH_NAMES.has(low) && (MONTH_BEFORE.test(before) || /^\s+\d/.test(after))))
      || (/(^|[.!?:]\s+)$/.test(before) && /^\p{Lu}/u.test(raw) && (actsLikeAName(low, after) || (/['’]s$/i.test(m[0]) && DOING_BASE.has(low))));
    if (ask) { if (last && left.slice(last.end, m.index) === " ") { unknown[unknown.length - 1] += ` ${raw}`; last.end = m.index + m[0].length; } else { unknown.push(raw); last = { end: m.index + m[0].length }; } continue; }
    if (!/\p{Lu}/u.test(raw) || /^\d+\p{L}{0,3}$/u.test(raw) || parts.every((w) => !/\p{Lu}/u.test(w) || SAFE_CAPS.has(w.toLowerCase()))) { last = null; continue; }
    // The first word of a sentence has a capital anyway. It is asked about when what follows makes it a name: another
    // capitalised word, 's, or something somebody did.
    const opens = /(^|[.!?:]\s+|\n\s*)$/.test(before), next = (after.match(/^\s+([\p{L}']+)(?:\s+([\p{L}']+))?/u) || []);
    if (opens && !/['’]s$/i.test(m[0]) && !/\p{Lu}/u.test(raw.slice(1)) && !/^\p{Lu}/u.test(next[1] || "") && !DID.has((next[1] || "").toLowerCase()) && !(/^and$/i.test(next[1] || "") && /^(?:i|we|me)$/i.test(next[2] || ""))) { last = null; continue; }
    if (opens && (OPENERS.has(low) || (OPENERS.has(parts[0].toLowerCase()) && !/\p{Lu}/u.test(parts.slice(1).join(""))))) { last = null; continue; }
    if (last && left.slice(last.end, m.index) === " ") { unknown[unknown.length - 1] += ` ${raw}`; last.end = m.index + m[0].length; }
    else { unknown.push(raw); last = { end: m.index + m[0].length }; }
  }
  if (out.length) t = t.replace(/^\p{Ll}/u, (c) => c.toUpperCase());
  return { text: t, out: [...new Set(out)], unknown: [...new Set([...unknown, ...whose])], theirs: [...new Set(theirs)] };
}
// Null, or why guard one stops it: somebody else's number or address in it, or something nobody has said whose it is.
const whoseIsIt = (g) => (g.theirs.length ? `it has ${joinWords(g.theirs)} in it, and that is somebody else's. Write it without.` : g.unknown.length ? sayWhat(g.unknown) : null);
// The other half of guard one (2026-12-24): a message to somebody may hold another person's name, phone number or
// address when its writer says they have that person's OK. The portal asks once, for that message, and keeps the yes with it.
// What is looked for: people this portal knows by name, and any phone number, email or street address. Not the
// owner's own, and not those of whoever the message goes to.
async function othersIn(env, text, to = [], names = {}) {
  if (!String(text || "").trim()) return [];
  const knows = await guardKnows(env, names), low = (v) => String(v || "").toLowerCase(), at = (u) => { try { return new URL(u).origin; } catch { return ""; } };
  const ends = new Set(to.filter(Boolean).flatMap((x) => [low(x), at(x)]).filter(Boolean)), theirs = new Set();
  const add = (n) => { for (const w of [low(n), ...low(n).split(/\s+/)]) if (w) theirs.add(w); };
  for (const x of to) if (x && !/^https?:/.test(x) && !String(x).includes("@")) add(x);
  for (const c of await knownCards(env)) if (ends.has(low(c.handle)) || ends.has(at(c.cardUrl)) || ends.has(at(c.rpc))) add(c.displayName);
  for (const g of await loadGhosts(env)) if (ends.has(low(g.id)) || (g.resolvedTo && ends.has(low(g.resolvedTo)))) add(g.name);
  const out = [], { found, left } = detailsIn(text);
  for (const n of maybeIn(knows.no, left)) if (!theirs.has(low(n.name)) && bounded(n.name, n.flags.replace("g", "")).test(left) && !out.some((o) => low(o).includes(low(n.name)))) out.push(n.name);
  return [...out, ...found.filter((d) => !knows.mine.has(d.key) && !ends.has(d.key)).map((d) => d.raw)];
}
// Every tool that sends a person's or an agent's words: the words, and who they go to.
const MESSAGE_OF = Object.fromEntries([
  ["thread_send", async (env, a) => ({ text: a.text, to: ((await loadConv(env, String(a.context_id || ""))) || { participants: [] }).participants.filter((p) => !p.me).flatMap((p) => [p.handle, p.name]) })],
  ["thread_note", (env, a) => MESSAGE_OF.thread_send(env, a)],
  ["tell", async (env, a) => ({ text: `${a.words || ""}\n${a.agent_note || ""}`, to: [a.to] })],
  ["send_to_peer", async (env, a) => ({ text: a.text, to: [a.rpc] })],
  ["propose_intro", async (env, a) => ({ text: a.why, to: [a.card_url] })],
  ["respond_intro", async (env, a) => ({ text: saidYesNo(a.decision) === "accepted" ? a.note : "", to: [otherParty((await getObj(env, `intro:${a.intro_id}`)) || {})] })],
  ["open_link", async (env, a) => ({ text: a.words, to: [a.link] })],
  ["connect", async (env, a) => ({ text: a.words, to: [a.link] })],
]);
const SENDS_AT_ONCE = new Set(["thread_note", "send_to_peer"]);
const ASKED_OK = Symbol("asked");   // set by the portal once it has asked, and not something a call can send
const PERMISSIONS = "config:permissions";
const keepPermission = async (env, to, text) => { const was = (await getObj(env, PERMISSIONS)) || []; await keep(env, PERMISSIONS, [...was.slice(-99), { at: new Date().toISOString(), to: to.filter(Boolean)[0] || "", text: String(text).slice(0, 2000) }]); };
const keepNames = async (env, knows) => { if (JSON.stringify(knows.names) !== JSON.stringify(knows.kept)) await keep(env, "config:card-names", Object.fromEntries(Object.entries(knows.names).slice(-400))); };
// The card again, whenever somebody is named or a contact is saved: a name that was fine yesterday comes
// out today, of the sentences, the line about the owner and the short names. `hit` is the numbers changed.
function withoutNames(card, knows) {
  let next = card; const hit = [], out = new Set();
  const g = guardText(card.description || "", knows);
  if (g.out.length) { next = { ...next, description: g.text, personaByTier: { ...(next.personaByTier || {}), public: g.text } }; hit.push(0); g.out.forEach((n) => out.add(n)); }
  for (const i of everyItem(card)) {
    if (i.tier === "private") continue;
    const said = (card.glosses || {})[i.tag], t = guardText(said || "", knows), tag = i.tag.replace(/-/g, " ");
    const inTag = maybeIn(knows.no, tag, (n) => n.replace(/-/g, " ")).filter((n) => (n.name.includes(" ") || t.out.includes(n.name)) && bounded(n.name.replace(/-/g, " "), "iu").test(tag));
    if (!t.out.length && !inTag.length) continue;
    hit.push(i.no); [...t.out, ...inTag.map((n) => n.name)].forEach((n) => out.add(n));
    if (said) next = { ...next, glosses: { ...next.glosses, [i.tag]: t.text } };
    if (inTag.length) next = renameTag(next, i.tag, tagFor(next, said ? t.text : guardText(tag.replace(/\b\p{Ll}/gu, (c) => c.toUpperCase()), knows).text, null));
  }
  return { card: next, hit: [...new Set(hit)], out: [...out] };
}
function renameTag(card, was, now) {
  const c = { ...card, have: (card.have || []).map((t) => (t === was ? now : t)), need: (card.need || []).map((n) => (n.tag === was ? { ...n, tag: now } : n)) };
  for (const m of ["witnesses", "seenAt", "haveTier", "glosses", "extra"]) if (c[m] && c[m][was] !== undefined) { const { [was]: v, ...rest } = c[m]; c[m] = { ...rest, [now]: v }; }
  return c;
}
async function checkNamesAgain(env, origin) {
  if (!(await isClaimed(env))) return "";
  const r = withoutNames(await getCard(env), await guardKnows(env));
  if (!r.hit.length) return "";
  await saveCard(env, r.card, origin);
  return ` ${joinWords(r.out)} ${r.out.length === 1 ? "was" : "were"} named on their public card${r.hit.filter(Boolean).length ? `, in number ${joinWords(r.hit.filter(Boolean).map(String))}` : ""}, and ${r.out.length === 1 ? "that is" : "those are"} taken out now. Tell them in one line.`;
}
// A change the owner has seen and said yes to still carries nobody else's name, number or address, and a
// name nobody has explained is asked about, the same as in write_card.
async function guardOwned(env, args) {
  const pub = [];
  if (args.persona !== undefined) pub.push(String(args.persona));
  if (args.gloss_text) pub.push(String(args.gloss_text));
  const open = (v) => !v || v === "public";
  if (args.add_have && open(args.have_visibility)) pub.push(...tagList(args.add_have).map((t) => t.replace(/-/g, " ")));
  if (args.add_need && open(args.need_visibility)) pub.push(...tagList(args.add_need).map((t) => t.replace(/-/g, " ")));
  if (!pub.length) return null;
  const knows = await guardKnows(env, args.names, args.handle);
  for (const t of pub) {
    const g = guardText(t, knows);
    if (g.theirs.length || (g.unknown.length && !g.out.length)) return `Not written: ${whoseIsIt(g)}`;
    const hit = maybeIn(knows.no, t).find((n) => bounded(n.name, n.flags.replace("g", "")).test(t));
    if (hit) return `Not written. It names ${hit.name}, and nobody else's name goes on a public card. Say "${hit.as}" instead and send it again.`;
  }
  await keepNames(env, knows);
  return null;
}

// Some languages write every noun with a capital, and some have none. In a line that is not in English nobody is asked
// what each capitalised word is. The names this portal knows still come out of it.
const EN_SMALL = new Set("a an the of for to in on and or with from who that is are was can could at by my our their it as than into about someone somebody looking help need this which be have has two three any new".split(" "));
const OTHER_SMALL = new Set("der die das und ein eine einen einem einer für mit von zu im ist nicht auf den dem des ich wir suche kann le la les un une des du et est pour avec dans qui que je nous cherche peux el los las una unos y para con por en busco puedo del al que quien il lo gli di per che cerco posso sono con o os as um uma e para com em procuro posso na no het een van voor met op zoek naar ik wij kan en och att som för med på jag vi söker kan jeg og til på søger søker".split(" "));
const notEnglish = (t) => {
  const letters = (String(t).match(/\p{L}/gu) || []).length, latin = (String(t).match(/\p{Script=Latin}/gu) || []).length;
  if (letters > 5 && latin * 2 < letters) return true;
  const w = String(t).toLowerCase().match(/[\p{L}']+/gu) || [], n = (s) => w.filter((x) => s.has(x)).length;
  return w.length > 3 && n(OTHER_SMALL) >= 2 && n(OTHER_SMALL) > n(EN_SMALL);
};
