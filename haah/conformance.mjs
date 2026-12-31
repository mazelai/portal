#!/usr/bin/env node
// Does this portal speak HAAH v1? Runs against any address, in any language behind it. Node 20 or
// later, no packages, nothing installed.
//
//   node conformance.mjs https://a-portal.example
//       Reads the card, the handle record and every item link, and knocks on the door with messages
//       that must be refused. Leaves nothing behind.
//
//   node conformance.mjs https://a-portal.example --as https://your-public-address.example --port 8080
//       Also plays the other portal. It listens on the port, which has to be reachable at the address
//       you give (a tunnel is fine), opens the first NEED, says yes, and waits for the owner of the
//       portal under test to say yes. Then it checks the signed answer, the thread and the outcome.
//
// Every check names the rule it tests. The rules are in haah-v1.md beside this file.

export const HAAH = "https://mazel.ai/ext/haah/v1";
const te = new TextEncoder();
export const b64u = (b) => btoa(String.fromCharCode(...new Uint8Array(b))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
const unb64u = (s) => Uint8Array.from(atob(String(s).replace(/-/g, "+").replace(/_/g, "/")), (c) => c.charCodeAt(0));
export const canonical = (v) => v === null || typeof v !== "object" ? JSON.stringify(v) : Array.isArray(v) ? "[" + v.map(canonical).join(",") + "]"
  : "{" + Object.keys(v).filter((k) => v[k] !== undefined).sort().map((k) => JSON.stringify(k) + ":" + canonical(v[k])).join(",") + "}";
// The method is named beside every signature, inside what is signed. One is known here.
export const ALG = "Ed25519";
export async function verify(payload, publicKey, sig) {
  if (!payload || payload.alg !== ALG) return false;
  // A key spelled another way than an encoder writes it is refused: two spellings are not two people.
  try { if (b64u(unb64u(publicKey)) !== publicKey) return false; } catch { return false; }
  try { return await crypto.subtle.verify({ name: "Ed25519" }, await crypto.subtle.importKey("raw", unb64u(publicKey), { name: "Ed25519" }, false, ["verify"]), unb64u(sig), te.encode(canonical(payload))); } catch { return false; }
}
export const signed = ({ sig, kid, sigs, ...rest }, publicKey) => verify(rest, publicKey, sig);
export const keyId = async (pub) => b64u(await crypto.subtle.digest("SHA-256", unb64u(pub))).slice(0, 16);
export async function outcomeHolds(o) {
  const k = o && o.body && o.body.keys;
  return !!k && o.body.type === "outcome" && k.length === 2 && k[0] !== k[1] && (await verify(o.body, k[0], (o.signatures || {})[k[0]])) && (await verify(o.body, k[1], (o.signatures || {})[k[1]]));
}
// The card as A2A signs it (section 8.4): canonical form, without the signatures and without what is
// optional and empty.
const cardBytes = (card, head) => {
  const empty = (v) => v === "" || (Array.isArray(v) ? !v.length : v && typeof v === "object" && !Object.keys(v).length);
  const bare = (o, keys) => { const c = { ...o }; for (const k of keys) if (empty(c[k])) delete c[k]; return c; };
  const { signatures, mutual, ...rest } = card;
  const c = bare(rest, ["securitySchemes", "securityRequirements", "documentationUrl", "iconUrl"]);
  c.supportedInterfaces = (c.supportedInterfaces || []).map((i) => bare(i, ["tenant"]));
  c.skills = (c.skills || []).map((k) => bare(k, ["examples", "inputModes", "outputModes", "securityRequirements"]));
  let b = ""; for (const x of te.encode(canonical(c))) b += String.fromCharCode(x);
  return te.encode(`${head}.${btoa(b).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "")}`);
};
export async function cardSigned(card, publicKey) {
  const s = (card.signatures || []).find((x) => { try { return JSON.parse(new TextDecoder().decode(unb64u(x.protected))).alg === "EdDSA"; } catch { return false; } });
  if (!s) return false;
  try { return await crypto.subtle.verify({ name: "Ed25519" }, await crypto.subtle.importKey("raw", unb64u(publicKey), { name: "Ed25519" }, false, ["verify"]), unb64u(s.signature), cardBytes(card, s.protected)); } catch { return false; }
}
async function newKey() {
  const p = await crypto.subtle.generateKey({ name: "Ed25519" }, true, ["sign", "verify"]);
  const pub = b64u(await crypto.subtle.exportKey("raw", p.publicKey));
  return { pub, kid: await keyId(pub), signCard: async (card) => { const head = b64u(te.encode(canonical({ alg: "EdDSA", kid: await keyId(pub), typ: "JOSE" }))); return { ...card, signatures: [{ protected: head, signature: b64u(await crypto.subtle.sign({ name: "Ed25519" }, p.privateKey, cardBytes(card, head))) }] }; },
    sign: async (payload) => b64u(await crypto.subtle.sign({ name: "Ed25519" }, p.privateKey, te.encode(canonical(payload)))) };
}
const send = (text, metadata, extra = {}) => ({ jsonrpc: "2.0", id: crypto.randomUUID(), method: "SendMessage", params: { message: { messageId: crypto.randomUUID(), contextId: "", taskId: "", role: "ROLE_USER", parts: [{ text }], metadata, extensions: [HAAH], referenceTaskIds: [], ...extra } } });

// The other portal, played by this test: a card, a handle record and a door.
export async function makePeer(origin) {
  const key = await newKey();
  const host = new URL(origin).host;
  const handle = `conformance@${host}`;
  const inbox = [], waiters = [];
  const seal = async (b) => { const body = { ...b, alg: ALG }; return { ...body, sig: await key.sign(body), kid: key.kid }; };
  const card = await key.signCard({ name: handle, description: "The HAAH conformance test.", supportedInterfaces: [{ url: `${origin}/a2a`, protocolBinding: "JSONRPC", protocolVersion: "1.0", tenant: "" }], version: "1", capabilities: { streaming: false, pushNotifications: false,
    extensions: [{ uri: HAAH, description: "HAAH v1", required: false, params: { handle, cardUrl: `${origin}/card`, need: [], have: [], glosses: {}, publicKey: key.pub, keyId: key.kid } }] }, defaultInputModes: ["text/plain"], defaultOutputModes: ["text/plain"], skills: [] });
  const peer = {
    key, handle, origin, inbox, onMessage: null,
    action: async (type, fields, at = new Date()) => seal({ v: 1, type, handle, publicKey: key.pub, cardUrl: `${origin}/.well-known/agent-card.json`, rpc: `${origin}/a2a`, castAt: at.toISOString(), ...fields }),
    async handle_(request) {
      const u = new URL(request.url), j = (o, s = 200) => new Response(JSON.stringify(o), { status: s, headers: { "content-type": "application/json" } });
      if (u.pathname === "/.well-known/agent-card.json" || u.pathname === "/card") return j(card);
      if (u.pathname === "/.well-known/mazel/conformance.json") return j(await seal({ v: 1, handle, publicKey: key.pub, cardUrl: `${origin}/.well-known/agent-card.json`, rpc: `${origin}/a2a`, timestamp: new Date().toISOString(), rotations: [] }));
      if (u.pathname === "/a2a" && request.method === "POST") {
        const body = await request.json(); const m = body.params && body.params.message; inbox.push(m);
        const meta = (peer.onMessage && (await peer.onMessage(m))) || {};
        for (const w of waiters.splice(0)) w();
        return j({ jsonrpc: "2.0", id: body.id, result: { message: { messageId: crypto.randomUUID(), contextId: (m && m.contextId) || "", taskId: "", role: "ROLE_AGENT", parts: [{ text: "Taken." }], metadata: meta, extensions: [HAAH], referenceTaskIds: [] } } });
      }
      return j({ error: "not found" }, 404);
    },
    async until(test, ms) { const end = Date.now() + ms; for (;;) { const hit = inbox.find(test); if (hit) return hit; const left = end - Date.now(); if (left <= 0) return null; await new Promise((r) => { const t = setTimeout(r, Math.min(left, 5000)); waiters.push(() => { clearTimeout(t); r(); }); }); } },
  };
  return peer;
}

export async function run({ target, fetch: get = fetch, peer = null, ownerSaysYes = null, waitMs = 10 * 60 * 1000, log = console.log }) {
  const base = String(target).replace(/\/+$/, "");
  const results = [];
  const check = (rule, what, ok, why = "") => { results.push({ rule, what, ok: !!ok }); log(`${ok ? "PASS" : "FAIL"} [${rule}] ${what}${!ok && why ? `  (${String(why).slice(0, 160)})` : ""}`); return !!ok; };
  const note = (t) => log(`     ${t}`);
  const json = async (url, headers = { accept: "application/json" }) => { try { const r = await get(url, { headers }); return { status: r.status, body: await r.json().catch(() => null), headers: r.headers }; } catch (e) { return { status: 0, body: null, error: e.message }; } };
  const post = async (url, body) => { try { const r = await get(url, { method: "POST", headers: { "content-type": "application/json", "A2A-Version": "1.0" }, body: typeof body === "string" ? body : JSON.stringify(body) }); return await r.json(); } catch (e) { return { error: { code: 0, message: e.message } }; } };

  // ---- the card ----
  const c = await json(`${base}/.well-known/agent-card.json`);
  const card = c.body || {};
  if (!check("C1", "serves an A2A v1.0 card at /.well-known/agent-card.json", c.status === 200 && Array.isArray(card.supportedInterfaces) && card.supportedInterfaces.some((i) => i.protocolBinding === "JSONRPC" && /^1\./.test(i.protocolVersion)), c.error || c.status)) return done();
  const ext = ((card.capabilities || {}).extensions || []).find((e) => e.uri === HAAH);
  if (!check("C2", "declares HAAH as an extension, and does not require it", ext && ext.required === false && ext.params)) return done();
  const p = ext.params; const door = card.supportedInterfaces.find((i) => i.protocolBinding === "JSONRPC").url;
  check("C3", "names a handle, its key, and its NEED and HAS", /^[^@\s]+@[^@\s]+$/.test(p.handle || "") && p.publicKey && Array.isArray(p.need) && Array.isArray(p.have));
  check("S2", "its key id is the one the key gives", p.keyId === (await keyId(p.publicKey || "AA").catch(() => null)));
  check("C5", "is signed by the key it names, over the card in canonical form", await cardSigned(card, p.publicKey));
  check("C4", "keeps everything of HAAH's inside the extension", !["handle", "need", "have", "publicKey"].some((k) => k in card));

  // ---- the handle record ----
  const name = String(p.handle || "").split("@")[0];
  const rec = await json(`${new URL(door).origin}/.well-known/mazel/${name}.json`);
  check("I1", "serves its own handle record, signed by the key on the card", rec.status === 200 && rec.body && rec.body.publicKey === p.publicKey && (await signed(rec.body, p.publicKey)), rec.status);
  check("I2", "the record says where the card and the door are, and when it was signed", rec.body && /^https?:/.test(rec.body.cardUrl || "") && rec.body.rpc === door && Number.isFinite(Date.parse(rec.body.timestamp)));

  // ---- the item links ----
  const items = p.items || [];
  check("L1", "gives every NEED and HAS on the card its own address", items.length === p.need.length + p.have.length && new Set(items.map((i) => i.link)).size === items.length, `${items.length} addresses for ${p.need.length + p.have.length} items`);
  if (!items.length) note("The card is empty, so the link rules are only half tested. Add a NEED and run this again.");
  for (const i of items.slice(0, 3)) {
    const a = await json(i.link); const it = a.body && a.body.item;
    check("L2", `${i.side}: an agent gets the item, signed by the card's key`, it && it.type === "item" && it.side === i.side && it.link === i.link && it.publicKey === p.publicKey && (await signed(it, p.publicKey)));
    check("S1", "and one changed word breaks the signature", it && !(await signed({ ...it, text: it.text + "." }, p.publicKey)));
    check("L3", "with the A2A card to answer to beside it", a.body && a.body.agentCard && (a.body.agentCard.supportedInterfaces || []).some((x) => x.url === door));
    let page = "", type = ""; try { const r = await get(i.link, { headers: { accept: "text/html" } }); type = r.headers.get("content-type") || ""; page = await r.text(); } catch { /* reported below */ }
    check("L4", "a person gets a page that does not say whose it is", /html/.test(type) && page.length > 0 && !page.toLowerCase().includes(String(p.handle).toLowerCase()));
  }
  const itemsAt = items[0] ? items[0].link.replace(/[^/]+$/, "") : `${base}/i/`;
  check("L5", "an item that is not there is a 404", (await json(`${itemsAt}aaaaaaaaaaaa`)).status === 404);

  // ---- the door refuses what it must ----
  check("D1", "answers a method it does not know with -32601", ((await post(door, { jsonrpc: "2.0", id: 1, method: "NoSuchMethod", params: {} })).error || {}).code === -32601);
  check("D1", "answers something that is not JSON with -32700", ((await post(door, "not json")).error || {}).code === -32700);
  const stranger = await newKey();
  const forged = { v: 1, type: "intro.propose", alg: ALG, to: p.handle, handle: p.handle, publicKey: stranger.pub, cardUrl: `${base}/card`, rpc: door, castAt: new Date().toISOString(), introId: crypto.randomUUID().replace(/-/g, ""), why: "conformance test", needText: "", needTags: [], matchedTags: [], path: [], proposer: { handle: p.handle } };
  const refused = async (action) => !!(await post(door, send("HAAH conformance test. This must be refused.", { handle: action.handle, action }))).error;
  check("D2", "refuses an introduction nobody signed", await refused(forged));
  check("D2", "refuses one signed by a key the handle does not own", await refused({ ...forged, sig: await stranger.sign(forged), kid: stranger.kid }));
  const nobody = { ...forged, handle: `nobody-${crypto.randomUUID().slice(0, 8)}@conformance.invalid`, proposer: { handle: "nobody@conformance.invalid" } };
  check("D2", "refuses one from a handle that does not resolve", await refused({ ...nobody, sig: await stranger.sign(nobody), kid: stranger.kid }));
  const answer = { v: 1, type: "intro.respond", alg: ALG, handle: p.handle, publicKey: stranger.pub, cardUrl: `${base}/card`, rpc: door, castAt: new Date().toISOString(), introId: "f".repeat(32), decision: "accepted" };
  check("Y2", "refuses a yes given in somebody else's name", await refused({ ...answer, sig: await stranger.sign(answer), kid: stranger.kid }));

  // ---- the whole introduction ----
  if (!peer) { note("Not tested: the introduction, the thread and the outcome. Run again with --as to test them."); return done(); }
  const ack = (r) => r.result && (r.result.message || r.result);
  const need = items.find((i) => i.side === "NEED") || items[0];
  if (!need) { note("Not tested: there is no item to answer."); return done(); }
  const itemNow = (await json(need.link)).body.item;
  const introId = crypto.randomUUID().replace(/-/g, ""), contextId = crypto.randomUUID().replace(/-/g, "");
  const propose = (over = {}, at) => peer.action("intro.propose", { introId, why: "HAAH conformance test", needText: itemNow.side === "NEED" ? itemNow.text : "A test", needTags: itemNow.side === "NEED" ? itemNow.tags : [], matchedTags: [], path: [peer.handle], proposer: { handle: peer.handle }, to: p.handle, contextId, item: { id: itemNow.id, side: itemNow.side }, words: "This is the HAAH conformance test.", ...over }, at);
  const say = async (action, to = {}) => post(door, send("HAAH conformance test.", { handle: peer.handle, cardUrl: `${peer.origin}/.well-known/agent-card.json`, action }, to));
  check("D3", "refuses a signed message that is three days old", !!(await say(await propose({ introId: "a".repeat(32) }, new Date(Date.now() - 3 * 864e5)))).error);
  check("D3", "refuses one that was changed after it was signed", !!(await say({ ...(await propose({ introId: "b".repeat(32) })), words: "changed" })).error);
  check("D4", "refuses one that does not say who it is for", !!(await say(await propose({ introId: "9".repeat(32), to: undefined }))).error);
  check("S3", "refuses a signature that does not name its method", !!(await say(await (async () => { const { sig, kid, alg, ...b } = await propose({ introId: "8".repeat(32) }); return { ...b, sig: await peer.key.sign(b), kid: peer.key.kid }; })())).error);
  check("F1", "takes one with a field it does not know, inside the signature", !(await say(await propose({ introId: "7".repeat(32), aFieldFromLater: "x" }))).error);
  check("D4", "refuses one that was written to somebody else and passed on", !!(await say(await propose({ introId: "d".repeat(32), to: "somebody-else@conformance.invalid" }))).error);
  check("D5", "refuses an id that is not 32 hex characters", !!(await say(await propose({ introId: "x'; not an id" }))).error);
  check("L6", "refuses an answer to an item that is not on the card", !!(await say(await propose({ introId: "c".repeat(32), item: { id: "aaaaaaaaaaaa", side: "NEED" } }))).error);
  if (p.answers) {
    const other = itemNow.side === "NEED" ? "HAS" : "NEED";
    const answerWith = (over = {}) => peer.action("item.answer", { to: p.handle, item: { id: itemNow.id, side: itemNow.side }, with: { id: "bbbbbbbbbbbb", side: other }, ...over });
    check("A1", "refuses an agent's answer with an item that is not on the sender's card", !!(await say(await answerWith())).error);
    check("A1", "refuses an agent's answer to an item that is not on its own", !!(await say(await answerWith({ item: { id: "aaaaaaaaaaaa", side: itemNow.side } }))).error);
    check("A2", "refuses an agent's answer written to somebody else", !!(await say(await answerWith({ to: "nobody@conformance.invalid" }))).error);
  } else note("This portal does not take answers from other agents, which is allowed.");
  const offered = await say(await propose());
  if (!check("Y1", "takes a signed yes to one of its items", !offered.error, offered.error && offered.error.message)) return done();
  check("Y1", "and one yes opens nothing: no thread, no answer", !(ack(offered).contextId) && !peer.inbox.some((m) => (m.metadata.action || {}).introId === introId));
  let theirs = null, mineSigned = null;
  peer.onMessage = async (m) => {
    const a = (m.metadata || {}).action || {};
    if (a.type !== "intro.respond" || a.introId !== introId || !a.outcome) return {};
    theirs = a.outcome; mineSigned = await peer.key.sign(a.outcome.body);
    return { outcomeSig: mineSigned };
  };
  note("Waiting for the owner of the portal to say yes to the introduction from " + peer.handle);
  if (ownerSaysYes) await ownerSaysYes(introId);
  const yes = await peer.until((m) => ((m.metadata || {}).action || {}).introId === introId && m.metadata.action.type === "intro.respond", waitMs);
  if (!check("Y1", "the owner's answer arrives at this side's door", !!yes, "no answer came")) return done();
  const y = yes.metadata.action;
  check("Y2", "signed by the key on the owner's card, for this introduction", y.publicKey === p.publicKey && (await signed(y, p.publicKey)) && y.introId === introId);
  if (y.decision !== "accepted") { note("The owner said no, so the thread and the outcome are not tested."); return done(); }

  // ---- the outcome ----
  check("O1", "the yes carries an outcome with the owner's signature on it", theirs && theirs.body && (await verify(theirs.body, p.publicKey, theirs.signatures[p.publicKey])));
  check("O1", "naming both keys, the NEED, the HAS and the date, and no handle", theirs && theirs.body.keys.length === 2 && theirs.body.keys.includes(peer.key.pub) && theirs.body.id === introId && theirs.body.need && theirs.body.has && Number.isFinite(Date.parse(theirs.body.at)) && !JSON.stringify(theirs).includes("@"));
  const hashOf = async (v) => b64u(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(canonical(v))));
  check("O5", "the record holds a hash of each side, and the words are beside it", theirs && theirs.words && theirs.body.need === (await hashOf(theirs.words.need)) && theirs.body.has === (await hashOf(theirs.words.has)));
  const whole = theirs && { body: theirs.body, signatures: { ...theirs.signatures, [peer.key.pub]: mineSigned } };
  check("O2", "with both signatures it holds", whole && (await outcomeHolds(whole)));
  check("O3", "with one it does not", theirs && !(await outcomeHolds(theirs)));
  const again = await say(await peer.action("outcome.sign", { introId, outcome: whole }));
  check("O4", "asked again, it gives the same signature", !again.error && ack(again).metadata.outcomeSig === (theirs && theirs.signatures[p.publicKey]), JSON.stringify(again.error));
  const other = { body: { ...theirs.body, id: "e".repeat(32) } };
  check("O3", "it signs nothing about an introduction that did not happen", !!(await say(await peer.action("outcome.sign", { introId: "e".repeat(32), outcome: { body: other.body, signatures: { [peer.key.pub]: await peer.key.sign(other.body) } } }))).error);

  // ---- the thread ----
  const threadId = y.contextId || contextId;
  const write = async (key, text) => { const at = new Date().toISOString(), messageId = crypto.randomUUID(), parts = [{ text }]; const body = { contextId: threadId, messageId, parts, author: "human", from: peer.handle, at, alg: ALG };
    return post(door, { jsonrpc: "2.0", id: 1, method: "SendMessage", params: { message: { messageId, contextId: threadId, taskId: "", role: "ROLE_USER", parts, metadata: { haah: { author: "human", from: peer.handle, at, envelope: null, sig: await key.sign(body), kid: key.kid, alg: ALG }, action: { type: "thread.message", v: 1 } }, extensions: [HAAH], referenceTaskIds: [] } } }); };
  check("T1", "takes a signed message in the thread both people opened", !(await write(peer.key, "Thank you. The HAAH conformance test is finished.")).error);
  check("T2", "refuses one in this side's name signed by another key", !!(await write(stranger, "This must be refused.")).error);
  return done();

  function done() {
    const failed = results.filter((r) => !r.ok).length;
    log(`\n${results.length - failed} of ${results.length} checks passed. ${failed ? "This portal does not conform to HAAH v1." : peer ? "This portal conforms to HAAH v1." : "Everything tested conforms to HAAH v1."}`);
    return { results, failed };
  }
}

if (typeof process !== "undefined" && process.argv[1] && import.meta.url === new URL(`file://${process.argv[1]}`).href) {
  const arg = (n) => { const i = process.argv.indexOf(`--${n}`); return i > -1 ? process.argv[i + 1] : null; };
  const target = process.argv[2];
  if (!target || !/^https?:\/\//.test(target)) { console.log("Say which portal: node conformance.mjs https://a-portal.example [--as https://your-public-address.example --port 8080]"); process.exitCode = 2; }
  else {
    let peer = null, server = null;
    if (arg("as")) {
      peer = await makePeer(arg("as").replace(/\/+$/, ""));
      const { createServer } = await import("node:http");
      server = createServer(async (q, s) => { const chunks = []; for await (const x of q) chunks.push(x); const r = await peer.handle_(new Request(peer.origin + q.url, { method: q.method, headers: { "content-type": q.headers["content-type"] || "" }, ...(chunks.length ? { body: Buffer.concat(chunks) } : {}) })); s.writeHead(r.status, Object.fromEntries(r.headers)); s.end(Buffer.from(await r.arrayBuffer())); });
      await new Promise((ok) => server.listen(Number(arg("port") || 8080), "127.0.0.1", ok));
      // A new public address can take a minute to work, and every check below would fail for that.
      let up = false;
      for (let i = 0; i < 30 && !up; i++) { try { up = (await (await fetch(`${peer.origin}/.well-known/mazel/conformance.json`)).json()).publicKey === peer.key.pub; } catch { /* not yet */ } if (!up) await new Promise((r) => setTimeout(r, 2000)); }
      if (!up) { console.log(`${peer.origin} does not reach this test on port ${arg("port") || 8080}. Check the tunnel and run this again.`); process.exit(2); }
    }
    const { failed } = await run({ target, peer });
    if (server) server.close();
    process.exitCode = failed ? 1 : 0;
  }
}
