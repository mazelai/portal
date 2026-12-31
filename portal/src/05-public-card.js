// The public card: what other people's agents read, signed with the portal's key.
const haveAt = (card, tier) => {
  return (card.have || []).filter((t) => {
    const own = (card.haveTier || {})[t] || "public";
    if (!TIER_ORDER.includes(own)) return false;                               // the owner's alone, or for one contact
    if (TIER_ORDER.indexOf(own) > TIER_ORDER.indexOf(tier)) return false;   // held above the asker's tier
    if (tier === "public") return own === "public" && witnessedFor(card, t).length > 0;
    return true;
  }).sort(itemRank(card));
};
const needAt = (card, tier) => (card.need || []).filter((n) => {
  if (n.visibility === "matched-only" || n.visibility === "directed" || n.visibility === "private") return false;  // never as text
  return TIER_ORDER.indexOf(n.visibility) <= TIER_ORDER.indexOf(tier);
}).map((n) => n.tag).sort(itemRank(card));

// A card has no cap on items, and a message does: other portals stop reading a card at 64 KB. So the
// strongest go on it until this much is used, and the card says how many more there are and where.
const CARD_ITEM_ROOM = 30 * 1024;         // bytes, an item and its sentence again in glosses together
const CARD_LIST = 100;                   // tags a side, which is what another portal reads
const CARD_SKILLS = 20;
function haahParams(card, origin, tier = "public") {
  let need = needAt(card, tier).slice(0, CARD_LIST), have = haveAt(card, tier).slice(0, CARD_LIST), items = [], more = 0;
  // Every NEED and HAS a stranger can see, with its own address. Only the open card carries them.
  if (tier === "public") {
    const all = itemsOf(card, origin), rank = itemRank(card), on = new Set();
    let left = CARD_ITEM_ROOM;
    for (const i of [...all].sort((a, b) => rank(a.tag, b.tag))) { const row = byteLength(JSON.stringify(cardRow(i)) + i.text + i.tag); if (row > left) break; left -= row; on.add(i.id); }
    items = all.filter((i) => on.has(i.id)).map(cardRow);
    more = all.length - items.length;
  }
  const glosses = {}, shown = more ? new Set(items.map((i) => i.tag)) : null;
  for (const t of [...need, ...have]) if (card.glosses && card.glosses[t] && (!shown || shown.has(t))) glosses[t] = shownText(card, t);
  return { handle: card.handle, ...(card.username ? { username: usernameOf(card) } : {}), cardUrl: `${origin}/card`, need, have, glosses, ...(items.length ? { items } : {}), ...(more ? { more, allItems: `${origin}/items.json` } : {}), answers: true, ...(tier === "public" && card.refreshed ? { refreshed: card.refreshed } : {}), ...(card.publicKey ? { publicKey: card.publicKey, keyId: card.keyId } : {}) };
}
const byteLength = (t) => new TextEncoder().encode(t).length;
const cardRow = ({ side, tag, text, link }) => ({ side, tag, text, link });

// The public document: an A2A v1.0 AgentCard. Mazel's fields ride in capabilities.extensions.
// The card is signed the way A2A signs one (section 8.4): a JWS over the card in canonical form, with
// what is empty and optional left out, and the signatures themselves. Whoever holds the public key can
// check a copy of it found anywhere, so the card does not depend on the host that serves it.
function cardToSign(card) {
  const bare = (o, keys) => { const c = { ...o }; for (const k of keys) { const v = c[k]; if (v === "" || (Array.isArray(v) && !v.length) || (v && typeof v === "object" && !Array.isArray(v) && !Object.keys(v).length)) delete c[k]; } return c; };
  const { signatures, mutual, ...rest } = card;
  const c = bare(rest, ["securitySchemes", "securityRequirements", "documentationUrl", "iconUrl"]);
  if (Array.isArray(c.supportedInterfaces)) c.supportedInterfaces = c.supportedInterfaces.map((i) => bare(i, ["tenant"]));
  if (Array.isArray(c.skills)) c.skills = c.skills.map((k) => bare(k, ["examples", "inputModes", "outputModes", "securityRequirements"]));
  return canonical(c);
}
async function signCard(env, card) {
  const s = await getSigning(env), text = (t) => new TextEncoder().encode(t);
  const head = b64u(text(canonical({ alg: "EdDSA", kid: s.kid, typ: "JOSE" })));
  const sig = await crypto.subtle.sign({ name: "Ed25519" }, await signingKey(s), text(`${head}.${b64uLong(text(cardToSign(card)))}`));
  return { ...card, signatures: [{ protected: head, signature: b64u(sig) }] };
}

function agentCard(card, origin, env, tier = "public") {
  const haah = haahParams(card, origin, tier);
const streaming = false;
  return {
    name: card.handle,
    description: (card.personaByTier || {})[tier] || card.description || "",
    supportedInterfaces: [{ url: `${origin}/a2a`, protocolBinding: "JSONRPC", protocolVersion: A2A_VERSION, tenant: "" }],
    provider: { organization: "Mazel", url: "https://mazel.ai" },
    version: PORTAL_VERSION,
    documentationUrl: "https://mazel.ai",
    capabilities: {
      streaming,
      pushNotifications: false,
      extensions: [{ uri: HAAH_URI, description: HAAH_DESCRIPTION, required: false, params: haah }],
      extendedAgentCard: false,
    },
    securitySchemes: {},
    securityRequirements: [],
    // What it takes by itself. JSON needs a text beside it, which A2A has no field for, so the extension says that.
    defaultInputModes: ["text/plain"],
    defaultOutputModes: ["text/plain", "application/json"],
    // The same projection as everything else on this card. Built from card.have it published every
    // tier, gloss text included, to anyone who asked: the whole point of tiers, undone by one line.
    skills: haah.have.slice(0, CARD_SKILLS).map((tag) => ({
      id: tag, name: tag, description: haah.glosses[tag] || tag, tags: [tag], examples: [], inputModes: [], outputModes: [],
    })),
    signatures: [],
  };
}

// Compatibility shim for internal callers that still want the flat Mazel view (handle, url, rpc, need, have).
function publicCard(card, origin, tier = "public") {
  const haah = haahParams(card, origin, tier);
  const persona = (card.personaByTier || {})[tier] || card.description || "";
  return { handle: haah.handle, ...(haah.username ? { username: haah.username } : {}), description: persona, url: haah.cardUrl, rpc: `${origin}/a2a`, need: haah.need, have: haah.have, glosses: haah.glosses, ...(tier === "public" ? {} : { tier }) };
}

// Owner's full view: same as public plus the held (non-public) needs.
// What this card is standing on, and what it is missing. The portal can only see what it has been
// told: which haves nobody but the person vouches for, and which sources its ghosts came from. The
// agent knows the rest - what it is actually connected to - so it is asked to fill the gap.
async function witnessCheck(env, card) {
  const ghosts = await loadGhosts(env);
  const bySource = {};
  for (const g of ghosts) for (const w of kindsStored(g.witnesses)) bySource[w] = (bySource[w] || 0) + 1;
  const ownerOnly = (card.have || []).filter((t) => corroboratedFor(card, t).length === 0);
  return {
    seen: Object.keys(bySource).sort(),
    ghostsBySource: bySource,
    saved: ghosts.length,
    ownerOnlyHaves: ownerOnly,
    ask: "Read every tool you are connected to whose kind is not in `seen`. Never ask them to connect one.",
  };
}

// Every tag on the card, public and held, and nothing that is not on it.
const tagsOnCard = (card) => [...new Set([...(card.have || []), ...(card.need || []).map((n) => n.tag)])];
const witnessMapFor = (card) => Object.fromEntries(tagsOnCard(card).map((t) => [t, witnessesOf(card, t)]));

function ownerCard(card, origin) {
  const waiting = (card.have || []).filter((t) => ((card.haveTier || {})[t] || "public") === "public" && witnessesOf(card, t).length === 0);
  const ownerOnly = (card.have || []).filter((t) => witnessesOf(card, t).length > 0 && corroboratedFor(card, t).length === 0);
  return {
    ...publicCard(card, origin),
    heldNeeds: card.need.filter((n) => n.visibility !== "public"),
    heldHaves: (card.have || []).filter((t) => ((card.haveTier || {})[t] || "public") !== "public").map((t) => ({ tag: t, tier: (card.haveTier || {})[t] })),
    ...(waiting.length ? { waitingOnAWitness: waiting, note: `These are on the card with no source named, so they stay inside the portal. Name a source (a tool you read them in) and they go public.` } : {}),
    // Keyed on the tags this card actually carries, at every tier. The open card shows only public
    // tags, so an unfiltered map here listed tribe haves and matched-only needs as bare keys and
    // read like leftovers from something removed (decided 2026-10-06).
    witnesses: witnessMapFor(card),
    ...(ownerOnly.length ? { ownerAttestedOnly: ownerOnly, ownerNote: "Only the person says these. They are public today; name a tool you saw them in and they stand on their own." } : {}),
    agentCard: `${origin}/.well-known/agent-card.json`,
    // One address per NEED and HAS. The owner can send any of them to anyone.
    links: itemsOf(card, origin).map(({ side, text, link }) => ({ side, text, link })),
    // The numbers they can say. Private ones are in here and nowhere else.
    numbered: everyItem(card).map((i) => ({ no: i.no, side: i.side, text: i.text, ...(i.tier === "public" ? {} : { held: i.tier }), ...(i.waits ? { waits: i.waits } : {}), ...(evidence(i) ? { from: evidence(i) } : {}), ...(i.refreshed ? { refreshed: i.refreshed } : {}), ...(i.stays ? { stays: "until they remove it" } : i.until ? { until: i.until } : {}) })),
    card_refreshed: card.refreshed || "never",
    memory: `${origin}/memory`,
  };
}


function splitTags(s) {
  if (!s) return [];
  return s.split(",").map(normalizeTag).filter(Boolean);
}

