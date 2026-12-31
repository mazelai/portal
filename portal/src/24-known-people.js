// People the owner knows on Mazel: adding, updating and removing their cards. Also getting a lost username back.
async function recoveryCodeTool(env, origin, args) {
  const card = await getCard(env);
  const held = await recoveryOf(env);
  const link = await signedLink(env, origin, "/recovery", { v: 1, handle: card.handle });
  if (held && held.hash && held.kept) return `The directory keeps an earlier recovery code for ${usernameOf(card)}, not the one this portal last made. SAY THIS TO THEM: the code that works is the first one they wrote down. If they never made one, somebody else may have used this portal's key, and they should change the key and write to Mazel. With the first one in hand they can set a new one here: ${link}\n\nNever ask them to paste a code to you, and never repeat it if they do.`;
  if (held && held.hash) {
    return `${usernameOf(card)} already has a recovery code, set on ${String(held.at).slice(0, 10)}. This portal keeps only a hash of it and cannot show it again. `
      + `If they have lost it, they can replace it here (the old one stops working as soon as the new one is published): ${link}\n\n`
      + `SAY THE LINK AND NOTHING ELSE. Never ask them to paste the code to you, and never repeat it if they do.`;
  }
  return `${usernameOf(card)} has no recovery code yet, so if this portal is lost the username cannot be proved theirs and their messages go on being refused by everyone who holds them. `
    + `This link shows one, once, in their own browser - this portal keeps only a hash: ${link}\n\n`
    + `SAY: "Open this and write the code down somewhere that is not this machine." The code never comes to you. Do not ask them to paste it, and if they do, do not repeat it back.`;
}

async function recoverHandleTool(env, origin, args) {
  const code = String(args.code || "").trim();
  if (!code) return "Not recovered. This needs the recovery code the old portal showed you when it was set up, word for word.";
  const card = await getCard(env);
  if (!directoryUrl(env)) return "Not recovered: this portal has no directory, so there is nowhere to take the username back.";
  // Nothing to take back? Then nothing is spent. Minting a new code here would quietly invalidate
  // the one the person has written down, in exchange for doing nothing at all.
  // Three different answers used to read as one. "The directory did not answer" and "the directory
  // has no record" are not "the name is already yours", and saying so sent people away (finding 8).
  let onFile = null;
  try { onFile = await resolveHandle(env, card.handle, { allowKeyChange: true }); } catch (e) {
    if (/HTTP 404/.test(e.message)) {
      return `Nothing to recover: the directory has no record for ${usernameOf(card)}, so nobody else holds it. This portal publishes its own on the next timer run, within half an hour. The recovery code was not used and still works.`;
    }
    return `Not recovered: the directory could not be read just now (${e.message}). Nothing was used up. Try again in a few minutes.`;
  }
  if (onFile.publicKey === (await getSigning(env)).pub) {
    return `Nothing to recover: the directory already names this portal's own key for ${usernameOf(card)}, so messages are being accepted. ` +
      `Your recovery code is untouched - keep it for a portal you actually lose.`;
  }
  // The code being used is spent the moment it works, and nothing replaces it here: a code can only
  // be shown on the portal's own page, never in a tool result, so the record that goes up carries no
  // hash at all and the person is handed a link to set the next one. That also kills the old code
  // the instant this lands - the directory holds no hash, so nobody can present it again.
  const rec = await handleRecord(env, origin, card, null, { withoutCode: true });
  const r = await directoryPost(env, "/publish", { record: rec, recoveryCode: code });
  if (!r.ok) {
    return `Not recovered. The directory said: ${ended(String((r.body && r.body.error) || r.status))} ` +
      `Nothing changed here. If the code is right and this keeps happening, the username may have been published without a recovery code, in which case only clearing the old record moves it.`;
  }
  // Only once the directory has taken it: a refusal has to leave this portal exactly as it was, or
  // "nothing changed here" is a lie (finding 5).
  await env.MAILBOX.delete("config:recovery");
  const link = await signedLink(env, origin, "/recovery", { v: 1, handle: card.handle });
  return `🌀 ${usernameOf(card)} is this portal's username again, with this portal's own key. Other people's agents follow the directory, so messages that were being refused start arriving within the hour, with no step on their side.\n\n` +
    `The code they just used is spent, and this portal has none until they set the next one. Give them this link: ${link}\n\n` +
    `SAY THE LINK AND NOTHING ELSE about the code. It is shown once, in their own browser, and never comes to you.`;
}

// Known cards: cards this person has been given. Tier is a field for later routing; default tribe; never asked.
async function addKnownCard(env, args) {
  if (!args.url && args.handle) return resolveHandleTool(env, args);
  const r = await pinCard(env, args);
  if (r.refused) return r.refused;
  const { known, prev, moved, parsed, grown } = r;
  return `${prev ? "Refreshed" : "Added"} ${usernameOf(known)} (${known.url}), somebody they know on Mazel; it may take about a minute before a search finds them.` +
    (moved ? ` Their portal moved from ${moved}; the old address is forgotten.` : "") +
    ` HAS: ${known.have.join(", ") || "none"}; NEEDS: ${known.need.join(", ") || "none"}; rpc: ${known.rpc || "none"}.` +
    (grown.length ? ` They also fit ${grown.length} NEED${grown.length === 1 ? "" : "S"} already sent out: ` + grown.map((g) => `"${g.need}" — ${g.why}`).join("; ") : "");
}

// The one writer of known: - every path that binds a handle to a key, a door or a card goes through
// here, with continuity. Three ways in:
//   by hand (the owner pasted a url): the card at that url, the owner's own TOFU; a handle already
//     held changes key only through a signed rotation chain (resolveHandle), and a card with no key
//     never replaces one that has one;
//   by identity (the gate, resolve_handle, a moved door): cardIdentity already resolved the handle
//     through the directory and read the card at the record's address; the key must be the record's,
//     the door is the record's, and a card held by hand keeps its tier and its by-hand mark;
//   by roster or pull (by_hand: false, a url): the directory step here - the record for that handle
//     must name the card's key, content comes from the card the record names, the door is the
//     record's, a card held by hand is never overwritten, and a tier is never lowered.
const TIER_RANK = { world: 0, tribe: 1, inner: 2 };
async function pinCard(env, args) {
  const tier = TIERS.includes(args.tier) ? args.tier : "tribe";
  let parsed, url;
  if (args.identity && args.card) {
    parsed = args.card; url = args.identity.cardUrl;
  } else {
    url = String(args.url || "").trim();
    if (!/^https:\/\//.test(url)) throw new Error("url must be https");
    const res = await callOut(env, url, { headers: { accept: "application/json" }, maxBytes: MAX_CARD_BYTES });
    if (!res.ok) throw new Error(`card fetch failed: HTTP ${res.status}`);
    let card;
    try { card = await res.json(); } catch { throw new Error("card is not JSON"); }
    if (!(await cardSignatureHolds(card))) throw new Error(Array.isArray(card.signatures) && card.signatures.length ? "the signature on that card is not good, so it was changed on the way; not stored" : "that card is not signed, so nobody can tell whose it is; not stored");
    parsed = parseAgentCard(card, url, res.url);
  }
  // A card is identified by its handle, not its url: a person who moves their portal
  // updates in place instead of appearing twice.
  const id = await stableId("known", parsed.handle);
  const existingRaw = await env.MAILBOX.get(`known:${id}`);
  const prev = existingRaw ? JSON.parse(existingRaw) : null;
  let door = { rpc: parsed.rpc, url };
  if (args.identity) {
    if (parsed.publicKey !== args.identity.publicKey) throw new Error(`the card at ${url} carries a key the directory does not name for ${usernameOf(parsed)}; not stored`);
    // A held key changes only along a signed rotation chain from the key held to the key the record
    // names: old key signs the move, new key countersigns. With one, the key moves - this is how a
    // rotated peer keeps talking to everyone who holds them (30g M2). Without one, nothing changes.
    if (prev && prev.publicKey && prev.publicKey !== args.identity.publicKey && !(await chainLinks(prev.publicKey, args.identity.publicKey, args.identity.rotations || []))
        && !args.directoryMoved) {
      return { refused: `Not stored. The directory names a different key for ${usernameOf(parsed)} than the one this portal holds, and no signed rotation chain leads from the old key to it; the card you already hold stays as it was.` };
    }
    door = { rpc: args.identity.rpc || parsed.rpc, url: args.identity.cardUrl || url };
  } else if (args.by_hand === false) {
    if (prev && prev.tierByHand) return { refused: `${usernameOf(prev)} is held here by hand already; nothing about them changes on somebody else's say-so.` };
    const rec = await resolveHandle(env, parsed.handle);   // throws on a key change with no rotation chain
    if (rec.publicKey !== parsed.publicKey) throw new Error(`the card at ${url} carries a key the directory does not name for ${usernameOf(parsed)}; not stored`);
    // What the person has is what the card at the address their record names says - not what a
    // copy at the organizer's address says, however right its key (29e H2).
    if (rec.cardUrl && rec.cardUrl !== url) {
      const own = await readCard(env, rec.cardUrl);
      if (!own || own.publicKey !== rec.publicKey || String(own.handle || "").toLowerCase() !== parsed.handle) throw new Error(`the card the directory names for ${usernameOf(parsed)} could not be read; not stored`);
      parsed = own;
    }
    door = { rpc: rec.rpc || parsed.rpc, url: rec.cardUrl || url };
  } else if (prev && prev.publicKey && prev.publicKey !== parsed.publicKey) {
    // A different key for a handle already held is a different person until a signed rotation
    // chain says otherwise. The card this portal holds stays exactly as it was; nothing throws,
    // because the person did nothing wrong by pasting a link. A missing key is a different key: a
    // card with no key never replaces one that has one (29f L2).
    if (!parsed.publicKey) return { refused: `Not stored. The card at ${url} says it is ${usernameOf(parsed)} but carries no Mazel key, and the card this portal holds for them does. A card without a key never replaces one with a key; the card you already hold stays as it was.` };
    let why;
    try { const rec = await resolveHandle(env, parsed.handle); if (rec.publicKey !== parsed.publicKey) why = "the directory names a different key for them"; }
    catch (e) { why = String(e.message || e).replace(/^\w+@\S+ /, ""); }
    if (why) return { refused: `Not stored. The card at ${url} says it is ${usernameOf(parsed)} but carries a different key from the one this portal holds for them, and no signed rotation chain leads from the old key to it (${why}). Until one does, this is a different person under the same username; the card you already hold stays as it was.` };
  }
  const byHand = args.by_hand !== false && !args.identity;
  if (!HANDLE_SHAPE.test(String(parsed.handle || "").toLowerCase())) throw new Error("the username on that card is not one a person can have, so it is not stored");
  // A card says any username it likes. Whose it is, its username's own record says, the same as when somebody connects.
  if (byHand && directoryUrl(env) && !(prev && prev.publicKey && prev.publicKey === parsed.publicKey)) { const who = await whoseCard(env, parsed); let same = false; try { same = new URL(who.cardUrl).origin === new URL(url).origin; } catch { /* the record names no page */ } door = { rpc: who.rpc || parsed.rpc, url: same ? url : who.cardUrl || url }; }
  if (!prev && tier === "world" && !(await roomForStranger(env, args.wanted === true))) return { refused: "This portal holds as many people it does not know as it can." };
  const known = {
    id, url: door.url, handle: parsed.handle, ...(parsed.username ? { username: parsed.username } : {}), displayName: parsed.displayName || null, description: parsed.description, rpc: door.rpc,
    need: parsed.need, have: parsed.have, glosses: parsed.glosses, items: parsed.items || [], publicKey: parsed.publicKey || (prev && prev.publicKey) || null,
    tier, tierByHand: byHand ? tier : null,   // what the person chose; a tribe may raise it, nothing lowers it below this
    addedAt: new Date().toISOString(), fetchedAt: new Date().toISOString(),
  };
  let moved = null, parted = null;
  if (prev) {
    known.addedAt = prev.addedAt;
    // The yes was given to a key. It goes with a key change that the old key signed, and with no other.
    const sameKey = !prev.publicKey || prev.publicKey === known.publicKey || (args.identity && (await chainLinks(prev.publicKey, known.publicKey, args.identity.rotations || [])));
    if (prev.mutualAt && sameKey) known.mutualAt = prev.mutualAt;
    if (prev.mutualAt && !sameKey) parted = prev.handle;
    // The card everybody sees says nothing about what is only for this portal's owner, so it takes none of it away.
    if (known.mutualAt) known.items = [...(prev.items || []).filter((i) => i.for && !known.items.some((x) => x.link === i.link)), ...known.items];
    if (prev.tierFromTribe) known.tierFromTribe = prev.tierFromTribe;
    if (byHand) {
      // Keep whatever tier the person chose before, but a card that only drifted in from the world
      // becomes theirs when they add it deliberately: adding it by hand is the stronger signal.
      known.tier = TIERS.includes(args.tier) ? args.tier : prev.tier === "world" ? tier : prev.tier;
      known.tierByHand = TIERS.includes(args.tier) ? args.tier : prev.tierByHand || known.tier;
    } else {
      // Not by hand: never lower a tier, never touch the by-hand mark.
      known.tier = (TIER_RANK[prev.tier] || 0) >= (TIER_RANK[tier] || 0) ? prev.tier : tier;
      known.tierByHand = prev.tierByHand || null;
    }
    if (parted && !known.tierByHand && !known.tierFromTribe && known.tier !== "inner") known.tier = "world";
    if (prev.url !== known.url) moved = prev.url;
  }
  await putPerson(env, `known:${id}`, known);
  dropCardCache(env);
  // The key they had opens nothing here any more, their threads included.
  if (prev && prev.publicKey && known.publicKey !== prev.publicKey) for (const c of await kvList(env, "conv:")) {
    const p = (c.participants || []).find((x) => !x.me && String(x.handle || "").toLowerCase() === known.handle);
    if (p && p.publicKey === prev.publicKey) { const { key, ...conv } = c; p.publicKey = known.publicKey; await saveConv(env, conv); }
  }
  if (parted) await keepMsg(env, `msg:${Date.now()}:parted-${id.slice(0, 8)}`, { id: `parted-${id}-${Date.now()}`, mine: true, from: "your own portal", receivedAt: new Date().toISOString(),
    text: `${parted} has set up again, so you are no longer connected with them. If it is them, connect again: ${known.url.replace("/.well-known/agent-card.json", "/card")}` });
  const grown = byHand ? await growThreadsWithCard(env, known) : [];
  return { known, prev, moved, parsed, grown };
}

// Strangers a portal holds because they wrote to it: two hundred at most. Past that the one held
// longest makes room: first one with nothing open, then one whose question nobody here has answered.
// Anybody this person said yes to, wrote to or talks with stays. A thread counts only when people are
// in it: agents open one without anybody's yes, so two hundred of those could fill every place (N3).
// And whoever the owner is saying yes to is always let in.
const MAX_STRANGERS = 200;
async function roomForStranger(env, always = false) {
  const strangers = (await knownCards(env)).filter((c) => c.tier === "world" && !c.tierByHand);
  if (strangers.length < MAX_STRANGERS) return true;
  const busy = new Set(), asking = new Set();
  for (const i of await kvList(env, "intro:")) { if (i.state === "connected" || (i.direction === "sent" && i.state === "proposed")) busy.add(otherParty(i)); else if (i.state === "proposed") asking.add(otherParty(i)); }
  for (const c of await kvList(env, "conv:")) if (c.humans) for (const p of c.participants || []) busy.add(String(p.handle || "").toLowerCase());
  const rank = (c) => (asking.has(String(c.handle).toLowerCase()) ? 1 : 0);
  const go = strangers.filter((c) => !busy.has(String(c.handle).toLowerCase())).sort((a, b) => rank(a) - rank(b) || String(a.addedAt || "").localeCompare(String(b.addedAt || "")))[0];
  if (!go) return always;
  await env.MAILBOX.delete(`known:${go.id}`);
  dropCardCache(env);
  return true;
}

// One card per handle, newest fetch wins. Protects finds from legacy duplicate entries.
// One read of the card list per request. Twenty-five call sites asked for it, and every ask was a
// A list from the older storage plus a get per card: an inbound message cost five lists before it was even read. The
// cache lives for one request - cleared as each request and each pulse begins, and whenever a card
// is written - so nothing inside a request can read a card it has just changed.
const CARD_CACHE = new WeakMap();
// Contacts are read the same way: once per request, and again only after one is written. Every open
// need on every timer run used to list them twice, which at 137 contacts was over a free account's
// daily list allowance on its own (review of 2026-11-02, finding 2). The text is cached and parsed
// on each ask, so a caller that changes a contact it was handed changes nobody else's copy.
const GHOST_CACHE = new WeakMap();
const dropGhostCache = (env) => { GHOST_CACHE.delete(env); };
const dropCardCache = (env) => { CARD_CACHE.delete(env); dropGhostCache(env); };
async function knownCards(env) {
  const hit = CARD_CACHE.get(env);
  if (hit) return hit;
  const byHandle = new Map();
  for (const c of await kvList(env, "known:")) {
    const prev = byHandle.get(c.handle);
    if (!prev || (c.fetchedAt || "") > (prev.fetchedAt || "")) byHandle.set(c.handle, c);
  }
  const cards = [...byHandle.values()].map((c) => (linesTooOld(c) ? withoutLines(c) : c));
  CARD_CACHE.set(env, cards);
  return cards;
}

// A username is held in small letters. Wherever somebody reads one, a person on a page or an AI in an answer, it has the
// capitals its owner typed. One place does it for all of them. A link, a tag and a script are left as they are.
const USERNAME_IN = /(?<![\w.\/=%+&@-])[a-z0-9][a-z0-9._-]*@[a-z0-9](?:[a-z0-9.-]*[a-z0-9])?/gi;
async function asOwnersType(env, text) {
  const there = new Set((String(text).match(USERNAME_IN) || []).filter((h) => h === h.toLowerCase()));
  if (!there.size) return text;
  const me = await getCard(env), same = (h) => mazelName(h) || h, how = new Map(), typed = (c) => { const u = frontOf(usernameOf(c)); if (u !== frontOf(c.handle)) how.set(same(c.handle), u); };
  if (me.username) typed(me);
  if ([...there].some((h) => same(h) !== same(me.handle))) for (const c of await knownCards(env)) if (c.username) typed(c);
  return how.size ? String(text).replace(USERNAME_IN, (h) => (there.has(h) && how.has(same(h)) ? how.get(same(h)) + h.slice(h.indexOf("@")) : h)) : text;
}
// On a page a username stays on one line. Where it can not, the line breaks before the @, and nothing is cut: a tag of its
// own holds it, and one inside holds the part before the @. The look says the rest.
// A username of more letters than this is smaller in a heading on a phone, so that only the @ starts a new line.
const LONG_ON_A_PAGE = 18;
// A full stop, a comma or a closing mark right after it stays with it, and so does "'s": none of them starts a line alone.
const USERNAME_ON_A_PAGE = new RegExp(`${USERNAME_IN.source}(?:(?:'|’|&#39;)s\\b)?(?:[.,:;!?)”’]|&quot;(?!\\w)|"(?!\\w))*`, "gi");
const onOneLine = (text) => text.replace(USERNAME_ON_A_PAGE, (h) => { const at = h.indexOf("@"), f = at > LONG_ON_A_PAGE ? "u-l" : "u-f"; return `<u-n><${f}>${h.slice(0, at)}</${f}>${h.slice(at)}</u-n>`; });
async function pageAsOwnersType(env, page) {
  if (!/@/.test(page)) return page;
  const parts = page.split(/(<(?:script|style|textarea|title|option)\b[\s\S]*?<\/(?:script|style|textarea|title|option)>|<[^>]*>)/);
  for (let i = 0; i < parts.length; i++) if (parts[i].includes("@")) { if (i % 2 === 0) parts[i] = onOneLine(await asOwnersType(env, parts[i])); else if (/^<title/.test(parts[i])) parts[i] = await asOwnersType(env, parts[i]); }
  return parts.join("");
}
// What an AI is given has one field for a person, username, and it holds the whole username. The code calls it handle,
// and so do the records two portals send each other; no reply does. A signed message that is given back whole is left as
// it came: with one word changed, its signature would not hold.
const isWhole = (v) => typeof v === "string" && /^[^\s@]+@[^\s@]+$/.test(v);
async function namedReply(env, text) {
  // A sentence with records under it: the records are said the same way.
  if (!/^\s*[[{]/.test(text)) { const m = String(text).match(/(^|\n)(\{\n[\s\S]*?\n\})(?=\n|$)/); return m ? text.replace(m[2], await namedReply(env, m[2]).then((t) => () => t)) : text; }
  let doc; if (!/@|"handle"/.test(text)) return text;
  try { doc = JSON.parse(text); } catch { return text; }
  // Where a record says how somebody typed their username, all of the reply says it so.
  const typed = new Map(), learn = (x) => { if (isWhole(x)) { if (x !== x.toLowerCase()) typed.set(x.toLowerCase(), x); } else if (x && typeof x === "object") { if (isWhole(x.handle) && x.username) typed.set(x.handle.toLowerCase(), usernameOf(x)); Object.values(x).forEach(learn); } };
  learn(doc);
  const full = (v) => (typeof v === "string" && typed.get(v.toLowerCase())) || v;
  const walk = (x) => {
    if (typeof x === "string") return full(x);
    if (Array.isArray(x)) return x.map(walk); if (!x || typeof x !== "object") return x;
    const out = {};
    for (const [k, v] of Object.entries(x)) {
      if ((k === "username" && x.handle) || (k === "from" && x.fromHandle)) continue;
      const to = k === "handle" ? "username" : /[a-z]Handle$/.test(k) ? k.slice(0, -6) : full(k);
      if (to !== k && !v && /handle$/i.test(k)) continue;
      out[to] = k === "message" && v && v.metadata ? v : walk(v);
    }
    return out;
  };
  return JSON.stringify(walk(doc), null, 2);
}
// An AI sends username and username_or_url. The code calls them handle and handle_or_url, which an older AI still sends.
const byOldNames = (args) => { const { username, username_or_url, ...rest } = args || {}; return { ...rest, ...(username !== undefined && rest.handle === undefined ? { handle: username } : {}), ...(username_or_url !== undefined && rest.handle_or_url === undefined ? { handle_or_url: username_or_url } : {}) }; };
// And the other way: a username in what an AI sends is looked up in small letters. The tools that set one get it as typed.
const SETS_USERNAME = new Set(["write_card", "update_card", "claim_link"]);
// The part before the @ alone is enough: it is the person by that name whom the owner added or is connected with. Anybody
// else has to be named in full, because a stranger can pick any name at an address of their own. So a name alone is at the directory.
const NAMES_SOMEBODY = new Set(["handle", "handle_or_url", "need_to", "who"]);
async function lookedUp(env, name, args) {
  const out = {};
  for (const [k, v] of Object.entries(args)) {
    const said = typeof v === "string" ? v.trim() : "", sets = k === "handle" && SETS_USERNAME.has(name);
    if (/^[a-z0-9][a-z0-9._-]*@[a-z0-9][a-z0-9.-]*$/i.test(said) && !sets) { out[k] = said.toLowerCase(); continue; }
    if (!NAMES_SOMEBODY.has(k) && !(k === "to" && name === "tell") || (k === "who" && /^(everyone|connected)$/i.test(said)) || !/^[a-z0-9][a-z0-9._-]*$/i.test(said)) { out[k] = v; continue; }
    if (sets) { out[k] = said + AT_MAZEL; continue; }
    const same = (await knownCards(env)).filter((c) => (isConnected(c) || c.tierByHand) && frontOf(c.handle).toLowerCase() === said.toLowerCase());
    if (same.length > 1) throw new Error(`That could be ${same.length} people this portal knows. Say which: ${same.map(usernameOf).join(" or ")}.`);
    out[k] = same.length ? same[0].handle : NAMES_SOMEBODY.has(k) ? said.toLowerCase() + AT_MAZEL : v;
  }
  return out;
}

async function removeKnownCard(env, args) {
  const who = String(args.handle_or_url || "").trim();
  if (!who) throw new Error("username_or_url is required");
  const hits = (await kvList(env, "known:")).filter((c) => c.handle === who || c.url === who);
  if (!hits.length) throw new Error(`this portal holds no card for ${who}`);
  for (const h of hits) await env.MAILBOX.delete(h.key);
  // Their username stays as they typed it in the conversations that stay.
  for (const { key, ...c } of await kvList(env, "conv:")) { let put = false; for (const p of c.participants || []) { const h = hits.find((x) => x.username && x.handle === p.handle); if (h && p.username !== usernameOf(h)) { p.username = usernameOf(h); put = true; } } if (put) await putObj(env, key, c); }
  // A yes that was still on its way to them goes with the card.
  // So does a request to connect that this person sent them themselves: a yes to it that comes later
  // connects nobody (re-check 3, A). Asking again afterwards is a new request.
  for (const { key, ...i } of await kvList(env, "intro:")) {
    if (!i.connect || i.state !== "proposed" || !hits.some((h) => h.handle === otherParty(i))) continue;
    if (i.direction === "sent") { i.state = "declined"; i.withdrawn = new Date().toISOString(); i.responseNote = "you removed their card before they said yes or no"; await putObj(env, key, i); }
    else if (i.yesAt) { delete i.yesAt; await putObj(env, key, i); }
  }
  dropCardCache(env);
  return `Removed the card this portal held for ${usernameOf(hits[0])}. Their portal is untouched; you simply no longer hold their card.`;
}

async function listKnownCards(env) {
  const away = await notReached(env), cards = await knownCards(env);
  if (!cards.length) return "Nobody they know on Mazel yet. Add one with cards, action add, and its url.";
  return JSON.stringify(cards.map((c) => ({ handle: c.handle, test: isTestHandle(env, c.handle) || undefined, url: c.url, rpc: c.rpc, ...(linesTooOld(c) ? {} : { have: c.have, need: c.need }), tier: c.tier, addedAt: c.addedAt, ...(isConnected(c) ? { connected_since: c.mutualAt } : {}), ...(away[c.handle] ? { when_asked: away[c.handle] } : {}) })), null, 2);
}


