// Every web address a portal answers, and the code that answers it. Start reading here.
export default {
  // The setup page runs this same code to check a card. What is worked out along the way is kept in memory
  // to be quick, and there it belongs to somebody else, so the page empties it after every check.
  forget() { WORDS.clear(); ITEM_IDS.clear(); lastRead = { md: null, json: null }; },
  // Pulse: the periodic check-in. The place it runs on starts it, every 30 minutes by default.
  async scheduled(event, rawEnv, ctx) {
    const env = storeFor(rawEnv);
    // This run has no request to read an address from. The setup sets PORTAL_ORIGIN; when it
    // could not, the portal remembers its own address the first time anyone
    // reaches it, which is always before a pulse could matter.
    dropCardCache(env);
    const origin = env.PORTAL_ORIGIN || (await env.MAILBOX.get("config:origin")) || "";
    ctx.waitUntil(runPulse(env, origin, "timer"));
  },
  async fetch(request, rawEnv, ctx) {
    const stored = storeFor(rawEnv);
    const env = { ...stored, MAILBOX: readOnce(stored.MAILBOX, () => bringUpToDate(stored)), CALLS: meterFor(false), later: ctx && ctx.waitUntil ? (p) => ctx.waitUntil(p) : null };
    let res;
    try {
      res = await answerRequest(request, env);
      if (/text\/html/.test(res.headers.get("content-type") || "") && res.body) { const page = await res.text(), shown = await pageAsOwnersType(env, page).catch(() => page); res = new Response(shown, { status: res.status, headers: res.headers }); }
    }
    finally {
      // Nobody waits for the directory, except the first time: then the next thing they do may need it.
      if (env.CALLS.card) { try { const first = !(await toldBefore(env)), told = tellDirectory(env); if (first || !ctx || !ctx.waitUntil) await told; else ctx.waitUntil(told); } catch { /* the timer */ } }
      // However many things a request raised, the phones ring once, when it is done.
      if (env.CALLS.ring) { env.CALLS.kept = 0; env.CALLS.ringing = true; try { await ringOut(env); } catch { /* a phone that cannot ring undoes nothing */ } }
      // Contacts are compared on the next timer run only when something about them or the card changed.
      if (env.MAILBOX.changedWhoIsKnown()) { try { if (await env.MAILBOX.get(COMPARED)) await env.MAILBOX.delete(COMPARED); } catch { /* compared tomorrow instead */ } }
    }
    return res;
  },
};
function ownAddress(env) { try { return env.PORTAL_ORIGIN ? new URL(env.PORTAL_ORIGIN).origin : ""; } catch { return ""; } }
const atHome = (env, request) => ownAddress(env) || new URL(request.url).origin;
async function answerRequest(request, env) {
  const url = new URL(request.url);
  // Behind a TLS-terminating proxy the request arrives as http, so build the card's
  // own urls from the forwarded scheme; peers require https.
  const fwd = (request.headers.get("x-forwarded-proto") || "").split(",")[0].trim();
  // Where the portal was told its own address, that is its address in everything it signs, writes down and links to,
  // whatever address the request says it came to.
  const origin = ownAddress(env) || (fwd === "https" || fwd === "http" ? `${fwd}://${url.host}` : url.origin);

  if (!env.PORTAL_ORIGIN && origin) {
    const known = await env.MAILBOX.get("config:origin");
    if (known !== origin) { try { await env.MAILBOX.put("config:origin", origin); } catch { /* closed for a move: it keeps the address it had */ } }
  }

  if (request.method === "GET" && (url.pathname.startsWith("/look/") || url.pathname === "/favicon.ico")) return lookFile(url.pathname);
  if (url.pathname === "/" && request.method === "GET") {
    return handleRoot(env, origin, request);
  }

  // The person's own browser doing what a read-only connector cannot. See "Signed links".
  if (url.pathname === "/move/in" && request.method === "POST") {
    if (!(await authorized(request, url, env))) return json({ error: "unauthorized" }, 401);
    return handleMoveIn(request, env, origin);
  }
  if ((request.method === "POST" && ["/mcp", "/a2a"].includes(url.pathname)) || url.pathname === "/inbox") await wokenUp(env, origin);
  const shut = await closedHere(env, origin, request, url);
  if (shut) return shut;
  const theirs = await HOST.answer(env, origin, request, url); if (theirs) return theirs;
  if ((url.pathname === "/own" || url.pathname.startsWith("/own/")) && ["GET", "POST"].includes(request.method)) return handleOwn(env, origin, request, url);
  if (url.pathname === "/claim" || url.pathname === "/intro" || url.pathname === "/recovery" || url.pathname === "/move" || url.pathname === "/link") {
    const params = request.method === "POST"
      ? new URLSearchParams(await request.text())
      : url.searchParams;
    let payload;
    try { payload = await openLink(env, url.pathname, params); } catch (e) { return linkError(e.message); }
    if (url.pathname === "/recovery") return handleRecoveryLink(env, origin, params, request.method === "POST", request);
    if (url.pathname === "/link") return handlePrivateLink(env, origin, params, request.method === "POST", request);
    if (url.pathname === "/move") return handleMoveOut(env, origin, params, request.method === "POST", request);
    return url.pathname === "/claim"
      ? handleClaimLink(env, origin, payload, params, request.method === "POST")
      : handleIntroLink(env, origin, payload, params, request.method === "POST");
  }

  if ((url.pathname === "/card" || url.pathname === "/.well-known/agent-card.json") && request.method === "GET") {
    // An open URL can only ever carry the public projection. A peer who wants the richer one
    // signs for it with the key on their own card, and gets whatever tier this portal has put
    // them at: tribe or inner, never more than the person chose.
    const as = url.searchParams.get("as");
    let tier = "public";
    if (as) {
      tier = await tierForPull(env, as, url.searchParams, origin);
      if (!tier) return json({ error: "that signature does not match the card this portal holds for you" }, 403);
    }
    // The public card is the published copy when there is one: a stranger's fetch is answered
    // from the older storage and never wakes the object. A tiered pull is a different document for one verified
    // person, so it is built from the card itself.
    if (!as) {
      const page = url.pathname === "/card" && String(request.headers.get("accept") || "").includes("text/html");
      if (page && (await ownerSees(env, request))) { await noteUse(env); return ownerCardPage(env, origin); }
      const pub = await published(env, origin);
      if (page) {
        const c = pub ? null : await getCard(env);
        return pub ? cardPage(origin, usernameOf({ handle: pub.card.name, username: ((pub.card.capabilities.extensions[0] || {}).params || {}).username }), pub.card.description, Object.values(pub.items || {}), ((pub.card.capabilities.extensions[0] || {}).params || {}).refreshed) : cardPage(origin, usernameOf(c), c.description, itemsOf(c, origin), c.refreshed);
      }
      if (pub) return json(pub.card);
    }
    const whole = await getCard(env), doc = agentCard(whole, origin, env, tier);
    if (as) {
      // For one person, under their key: what everybody sees, and what is for them beside it.
      // Their yes may have been given a second ago and be on its way, so it counts here already.
      const p = doc.capabilities.extensions[0].params, held = (await knownCards(env)).find((c) => c.handle === as.toLowerCase()), also = heldItemsFor(whole, origin, { ...held, mutualAt: held.mutualAt || "now" });
      // What is for them goes first, and the whole stays inside what another portal will read.
      let left = CARD_ITEM_ROOM; const rows = [];
      for (const i of [...also.map((x) => ({ ...cardRow(x), for: x.whom === "one" ? "you" : "connected" })), ...(haahParams(whole, origin).items || [])]) { left -= byteLength(JSON.stringify(i) + i.text + i.tag); if (left < 0 || rows.length >= MAX_ITEMS_READ) break; rows.push(i); }
      const on = new Set(rows.map((i) => i.tag)), keep = (l) => l.filter((t) => on.has(t));
      p.items = rows; p.need = keep(p.need); p.have = keep(p.have); p.glosses = Object.fromEntries(Object.entries(p.glosses).filter(([t]) => on.has(t)));
    }
    const out = await signCard(env, doc);
    // Answering "do you hold me?" is safe because only the person it is about can ask: the
    // signature is theirs. It is not a probe anyone can run about anyone else.
    if (as && tier !== "public") out.mutual = { youAreHeldAt: tier };
    return json(out);
  }

  if (url.pathname === "/items.json" && request.method === "GET") return json(itemsList(await getCard(env), origin, url.searchParams.get("from")));

  if (url.pathname === "/memory" && request.method === "GET") {
    if (!(await authorized(request, url, env))) return json({ error: "unauthorized" }, 401);
    return new Response(await env.MAILBOX.get(MEMORY_KEY), { headers: { "content-type": "text/markdown; charset=utf-8", "cache-control": "no-store" } });
  }

  // Any domain can be a directory: a portal serves its own signed handle record here.
  const rec = url.pathname.match(/^\/\.well-known\/mazel\/([a-z0-9][a-z0-9._-]*)\.json$/);
  if (rec && request.method === "GET") {
    const pub = await published(env, origin);
    // The directory folds dots and dashes out of a name and then asks for it folded, so le.a has
    // to answer to lea as well, or a handle with a dot in it can never be published at all.
    const fold = (x) => String(x || "").split("@")[0].toLowerCase().replace(/[._-]/g, "");
    if (pub && pub.record && fold(pub.record.handle) === fold(rec[1])) return json(pub.record);
    const card = await getCard(env);
    if (fold(rec[1]) === fold(card.handle)) return json(await handleRecord(env, origin, card));
    // A name this portal answers for besides its own, signed under the alias so the directory can
    // check that the portal claiming the name really serves it.
    const alias = aliasHandles(env).find((h) => h.split("@")[0].toLowerCase() === rec[1].toLowerCase());
    if (alias) return json(await handleRecord(env, origin, card, alias));
    return json({ error: "no such username here", handle: rec[1] }, 404);
  }

  if (url.pathname === "/card" && request.method === "POST") {
    if (!(await authorized(request, url, env))) return json({ error: "unauthorized" }, 401);
    return handleCardUpdate(request, env, origin);
  }

  if (url.pathname === "/a2a" && request.method === "POST") {
    return handleSend(request, env);
  }

  if (url.pathname === "/mcp" && request.method === "POST") {
    if (!(await authorized(request, url, env))) return json({ error: "unauthorized" }, 401);
    return handleMcp(request, env, origin);
  }

  if (url.pathname === "/inbox/clear" && request.method === "POST") {
    if (!(await authorized(request, url, env))) return json({ error: "unauthorized" }, 401);
    return handleClear(request, env);
  }

  // The person's conversations on their phone, and the page a contact with no portal replies on.
  if (url.pathname === "/inbox" || url.pathname.startsWith("/inbox/")) {
    const r = await handleInboxRoutes(request, env, origin, url);
    if (r) return r;
    return json({ error: "not found" }, 404);
  }
  // One NEED or one HAS, at its own address. A page for a person, signed data for an agent.
  const itemPath = url.pathname.match(/^\/i\/([a-z2-7]{12})(\.json)?$/);
  if (itemPath && request.method === "GET") return handleItem(request, env, origin, itemPath[1], !!itemPath[2], url);
  const answerPath = url.pathname.match(/^\/i\/([a-z2-7]{12})\/(yes|no|flip)$/);
  if (answerPath && (request.method === "GET" || request.method === "POST")) return handleGuestAnswer(request, env, origin, answerPath[1], answerPath[2], url);
  const guestPath = url.pathname.match(/^\/g\/([a-f0-9]{32})(\.json)?$/);
  if (guestPath && (request.method === "GET" || request.method === "POST")) return handleGuestStatus(request, env, origin, guestPath[1], !!guestPath[2], url);
  const flipPath = url.pathname.match(/^\/f\/([a-z2-7]{16})(\.json)?$/);
  if (flipPath && request.method === "GET") return handleFlipKept(env, origin, flipPath[1], url, !!flipPath[2]);
  if (url.pathname.startsWith("/t/")) {
    const r = await handleReplyLink(request, env, origin, url);
    if (r) return r;
  }

  return json({ error: "not found" }, 404);
}

// The card lives in the storage (config:card). Deploy vars only seed it on first read,
