// Who is connected with whom, and what is known about where they work.
// ---------------------------------------------------------------------------
// Entities and edges. What a portal knows about the world around its person: the organizations
// people work at, the skills they have, and the tribes they belong to. Like saved contacts, they
// live here and nowhere else: an entity is never cast, never published, never sent to the directory.
// The graph is the sum of everyone's local tables, not a table anybody holds.
const EDGE_TYPES = ["works_at", "knows", "has_skill", "sold_to", "met_at", "based_in", "member_of"];
const ENTITY_TTL = 60 * 60 * 24 * 365 * 2;
const getEntity = async (env, id) => JSON.parse((await env.MAILBOX.get(`entity:${id}`)) || "null");

async function saveEdge(env, e) {
  if (!EDGE_TYPES.includes(e.type)) throw new Error(`type must be one of ${EDGE_TYPES.join(", ")}`);
  const id = await stableId("edge", e.from, e.type, e.to);
  const existing = JSON.parse((await env.MAILBOX.get(`edge:${id}`)) || "null");
  const edge = {
    id, from: String(e.from), type: e.type, to: String(e.to),
    witnesses: [...new Set([...(existing?.witnesses || []), ...toList(e.witnesses)])].slice(0, 8),
    tier: FIELD_TIERS.includes(e.tier) ? e.tier : existing?.tier || "tribe",
    since: existing?.since || new Date().toISOString(),
    // An edge that ended keeps its row. What happened, happened; tiers recompute around it.
    until: e.until !== undefined ? e.until : existing?.until || null,
  };
  await env.MAILBOX.put(`edge:${id}`, JSON.stringify(edge), { expirationTtl: ENTITY_TTL });
  return edge;
}

const loadEdges = async (env) => (await kvList(env, "edge:")).map(({ key, ...e }) => e);
const liveEdges = async (env, filter = {}) => (await loadEdges(env)).filter((e) => !e.until
  && (!filter.type || e.type === filter.type) && (!filter.from || e.from === filter.from) && (!filter.to || e.to === filter.to));
const toList = (v) => (Array.isArray(v) ? v : String(v == null ? "" : v).split(",")).map((x) => String(x).trim().toLowerCase()).filter(Boolean);

// ---------------------------------------------------------------------------
// The second yes to connecting. Each portal marks the card it holds of the other, and that mark is what
// everything for connected contacts asks for. Only this sets it: never a group, never an agent.
const isConnected = (c) => !!(c && c.mutualAt && c.publicKey);
const connectedWith = async (env, handle) => isConnected((await knownCards(env)).find((c) => c.handle === String(handle || "").toLowerCase()));
// They stay until the owner removes them. Their lines are a copy of their card, and a copy is shown for 90 days after
// this portal last read the card. The timer reads it again from day 60 on (readAgain, 19-agents-answer.js).
const COPY_DAYS = 90, CHECK_DAYS = 60;
const readDaysAgo = (c) => (Date.now() - (Date.parse(c.fetchedAt || c.addedAt || "") || 0)) / 864e5;
const linesTooOld = (c) => isConnected(c) && readDaysAgo(c) >= COPY_DAYS;
const withoutLines = (c) => ({ ...c, items: [], need: [], have: [], glosses: {}, description: "" });
async function markConnected(env, intro) {
  const h = otherParty(intro), find = async () => (await knownCards(env)).find((c) => c.handle === h);
  let c = await find();
  if (!c) { await refreshDoor(env, h, true); c = await find(); }
  if (!c || (intro.from && intro.from.publicKey && intro.from.publicKey !== c.publicKey)) return false;
  const { key, ...card } = c;
  await putPerson(env, `known:${c.id}`, { ...card, mutualAt: intro.connectedAt || new Date().toISOString(), tier: c.tier === "world" ? "tribe" : c.tier, tierByHand: c.tierByHand === "world" ? null : c.tierByHand });
  dropCardCache(env);
  return true;
}
