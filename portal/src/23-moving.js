// Moving a portal to another host: one locked file out, and the same portal in.
// ---- moving a portal to another host -----------------------------------------------------------
// The portal is the key, the card, the contacts, the threads and what both sides signed. All of it
// goes into one file, signed by the key and locked with a code, and comes out on any other host with
// one command. Two copies of one portal must never both answer, so making the file closes this one:
// it goes on showing the card, takes no messages (the senders' portals keep them and try again), and
// when the directory names the new address, everything asked here is sent on to it.
const MOVING = "config:moving";
const MOVE_MAGIC = "MAZEL-MOVE-1";
const MAX_MOVE_BYTES = 20 * 1024 * 1024;
// What belongs to the host and not to the person: browser sessions, the host's own address, first-hour
// setup, the marks that say "already told the directory from here", and what an update put aside.
const STAYS_BEHIND = /^(session:|aside:|ilink:|update:|config:(origin|newest|newest-day|updated|update-off|update-failed|update-rang|update-pressed|moving|setup-key|card-cast|contacts-compared|run-error|new-link|link-shown|ai-connected|for-backup)$)/;
const movingOf = async (env) => { try { return JSON.parse(await env.MAILBOX.get(MOVING)) || null; } catch { return null; } };

async function dumpOf(store) {
  if (store.dump) return store.dump();
  const left = new Map((await listAll(store, "")).map((k) => [k.name, k.expiration ? k.expiration * 1000 : null]));
  return (await entriesOf(store, "")).filter(([, v]) => v != null).map(([k, v]) => [k, v, left.get(k) || null]);
}
async function replaceAll(store, rows) {
  if (store.replace) return store.replace(rows);
  // The older storage has no single step for it, so half a move could be left behind (L9).
  throw new Error("This portal is on Cloudflare's older storage, which cannot take a portal in one step. Nothing was changed. Open a new portal and move into that one.");
}

// The code has a hundred bits of chance in it, so it is stretched once and not slowly: there is
// nothing to guess, and a host that allows ten milliseconds could not do the slow kind anyway.
const moveCode = (c) => String(c || "").toUpperCase().replace(/[^A-Z0-9]/g, "");
async function moveKey(code, salt) {
  const raw = await crypto.subtle.importKey("raw", new TextEncoder().encode(moveCode(code)), "HKDF", false, ["deriveKey"]);
  return crypto.subtle.deriveKey({ name: "HKDF", hash: "SHA-256", salt, info: new TextEncoder().encode("mazel/move/v1") }, raw, { name: "AES-GCM", length: 256 }, false, ["encrypt", "decrypt"]);
}
const sha256 = async (text) => b64u(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text)));

async function makeMoveFile(env, origin, code, at) {
  const rows = (await dumpOf(env.MAILBOX)).filter(([k]) => !STAYS_BEHIND.test(k));
  const salt = crypto.getRandomValues(new Uint8Array(16));
  return lockedFile(env, origin, { magic: MOVE_MAGIC, type: "move", rows, key: await moveKey(code, salt), salt, at });
}
// One layout for both files a portal makes: the one that moves it, and the backup.
async function lockedFile(env, origin, { magic, type, rows, key, salt, at }) {
  const records = JSON.stringify(rows), s = await getSigning(env), card = await getCard(env);
  const head = await signPayload(env, { v: 1, type, handle: card.handle, publicKey: s.pub, from: origin, madeAt: at, count: rows.length, records: await sha256(records) });
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const top = `${magic}\n${JSON.stringify({ salt: b64u(salt), iv: b64u(iv), madeAt: at })}\n`, topBytes = new TextEncoder().encode(top);
  const locked = new Uint8Array(await crypto.subtle.encrypt({ name: "AES-GCM", iv, additionalData: topBytes }, key, new TextEncoder().encode(`${JSON.stringify(head)}\n${records}`)));
  const file = new Uint8Array(topBytes.length + locked.length); file.set(topBytes); file.set(locked, topBytes.length);
  return file;
}

// Opens a file and believes nothing about it until the signature, the count and the key itself agree.
async function readMoveFile(bytes, code) {
  const nl = bytes.indexOf(10), nl2 = nl > 0 ? bytes.indexOf(10, nl + 1) : -1;
  const type = nl2 < 0 || nl2 > 1000 ? null : { [MOVE_MAGIC]: "move", [BACKUP_MAGIC]: "backup" }[new TextDecoder().decode(bytes.subarray(0, nl))];
  if (!type) throw new Error("This is not a file a Mazel portal made for moving.");
  let text;
  try {
    const top = JSON.parse(new TextDecoder().decode(bytes.subarray(nl + 1, nl2)));
    const key = await moveKey(code, unb64u(top.salt));
    text = new TextDecoder().decode(await crypto.subtle.decrypt({ name: "AES-GCM", iv: unb64u(top.iv), additionalData: bytes.subarray(0, nl2 + 1) }, key, bytes.subarray(nl2 + 1)));
  } catch { throw Object.assign(new Error("The code does not open this file. Check the code; if it is right, the file was damaged on the way. Nothing was changed."), { wrongCode: true }); }
  const cut = text.indexOf("\n"), head = JSON.parse(text.slice(0, cut)), records = text.slice(cut + 1);
  if (head.type !== type || head.v !== 1 || !(await verifyPayload(head, head.publicKey)) || head.records !== (await sha256(records))) throw new Error("What is in this file is not signed by the key it carries. Nothing was changed.");
  const rows = JSON.parse(records), held = rows.find(([k]) => k === "config:signing");
  if (rows.length !== head.count || !held) throw new Error("This file is missing part of the portal. Nothing was changed.");
  const signing = JSON.parse(held[1]);
  // The private half has to be the half of this public key, or the portal would come back mute.
  const probe = new TextEncoder().encode(head.records);
  const sig = await crypto.subtle.sign({ name: "Ed25519" }, await crypto.subtle.importKey("jwk", signing.priv, { name: "Ed25519" }, false, ["sign"]), probe);
  const pub = await crypto.subtle.importKey("raw", unb64u(head.publicKey), { name: "Ed25519" }, false, ["verify"]);
  if (signing.pub !== head.publicKey || !(await crypto.subtle.verify({ name: "Ed25519" }, pub, sig, probe))) throw new Error("The key in this file does not match itself. Nothing was changed.");
  return { head, signing, rows: rows.filter(([k, , x]) => !STAYS_BEHIND.test(k) && !(x && x <= Date.now())) };
}

// One key must answer in one place. Before a file is opened here, the portal it came from is asked
// whether it is still closed, and the directory whether the file was already opened somewhere else.
// An address that does not answer at all is no reason to refuse: losing the old host is what a file
// is for.
// The directory's word on a handle: the record, or none, or that it could not be asked. A portal with
// no directory has nothing to ask about an @mazel name.
async function directorySays(env, handle) {
  let url; try { ({ url } = directoryUrlFor(handle, env)); } catch { return { rec: null, unread: false }; }
  try {
    const r = await callOut(env, url, { headers: { accept: "application/json" }, signal: AbortSignal.timeout(8000), maxBytes: MAX_CARD_BYTES });
    if (r.status === 404) return { rec: null, unread: false };
    const rec = r.ok ? await r.json() : null;
    return rec && rec.publicKey && (await verifyPayload(rec, rec.publicKey)) ? { rec, unread: false } : { rec: null, unread: true };
  } catch { return { rec: null, unread: true }; }
}
async function answersElsewhere(env, origin, head, rotations = []) {
  const from = publicHttps(head.from);
  if (from && from.origin !== origin) {
    let r = null;
    try { r = await callOut(env, `${from.origin}/a2a`, { method: "POST", redirect: "manual", signal: AbortSignal.timeout(8000), headers: { "content-type": "application/json", "A2A-Version": "1.0" }, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "MazelMoveCheck", params: {} }) }); } catch { r = null; }
    const said = r && r.status === 200 ? await r.json().catch(() => null) : null;
    if (said && said.jsonrpc === "2.0") return `The portal this file came from is open again at ${from.origin}. Make a new file there.`;
  }
  // Where the directory says this person is, and under which key, whatever the dates say (M6).
  const { rec, unread } = await directorySays(env, head.handle);
  if (unread) return "The directory could not be read just now, so whether this portal is already open somewhere else is not known.";
  if (!rec) return null;
  if (rec.publicKey !== head.publicKey && !(await chainLinks(rec.publicKey, head.publicKey, rotations))) return "The directory names another key for this username. This file holds an old one, or the username is somebody else's now.";
  const at = publicHttps(rec.rpc);
  return at && at.origin !== origin && !(from && at.origin === from.origin) ? `This portal is already at ${at.origin}. Make a new file there.` : null;
}

async function handleMoveIn(request, env, origin) {
  try {
    if (Number(request.headers.get("content-length") || 0) > MAX_MOVE_BYTES) throw new Error("That file is larger than a portal makes.");
    const bytes = new Uint8Array(await request.arrayBuffer());
    if (bytes.length > MAX_MOVE_BYTES) throw new Error("That file is larger than a portal makes.");
    // A backup opens by its own rules, the same as on the page: the portal opened last has the name.
    if (new TextDecoder().decode(bytes.subarray(0, BACKUP_MAGIC.length)) === BACKUP_MAGIC) {
      const r = await openBackup(env, origin, bytes, request.headers.get("x-mazel-code"), request.headers.get("x-mazel-anyway") === "yes");
      if (r.no) throw new Error(word(r.no));
      if (r.ask) throw new Error(`${r.ask === "answers" ? `${word("opens.answers", { address: siteName(r.address) })} ${word("opens.answers.p", { date: fullDay(r.date.slice(0, 10)) })}` : word("opens.unread")} Nothing was changed. To go on, add --anyway.`);
      return json({ ok: true, handle: r.head.handle, username: usernameOf(await getCard(env)), from: r.head.from, records: r.records, threads: r.talks, contacts: r.contacts, people_held: r.people, needs: r.needs, signed_outcomes: r.signed, directory_told: r.told });
    }
    const { head, signing, rows } = await readMoveFile(bytes, request.headers.get("x-mazel-code"));
    // Moving in replaces everything here. So it happens only where there is nothing yet, or where this
    // same portal was closed for a move and nothing can have been written since.
    const raw = await env.MAILBOX.get("config:signing"), here = raw ? JSON.parse(raw) : null, closed = await movingOf(env);
    if (here && (await isClaimed(env))) {
      if (!(await chainLinks(here.pub, head.publicKey, signing.rotations || []))) throw new Error("Somebody else's portal lives here. Nothing was changed. Move into a new one.");
      if (!closed) throw new Error("This portal is open and may hold things the file does not. Nothing was changed.");
      // The very file this portal made when it closed is too old as well: the portal it opened elsewhere
      // has been written to since. Going back to what is already here is move_portal with stay: true.
      if (!(Date.parse(head.madeAt) > Date.parse(closed.at))) throw new Error("This file is older than this portal's own move, so anything said since would be lost. Nothing was changed. Make a new file where the portal is now, and bring that.");
    }
    const elsewhere = request.headers.get("x-mazel-anyway") === "yes" ? null : await answersElsewhere(env, origin, head, signing.rotations || []);
    if (elsewhere) throw new Error(`${elsewhere} Nothing was changed. If you are sure no other one is open, add --anyway.`);
    await replaceAll(env.MAILBOX, rows);
    forget(env); dropCardCache(env);
    await bringUpToDate(env);          // the portal this came from may be older than this one
    if (inObject(env) && env.kv) { try { await env.kv.delete(PUBLISHED); } catch { /* it is checked against this address before it is served */ } }
    if (!env.PORTAL_ORIGIN) await env.MAILBOX.put("config:origin", origin);
    const n = (p) => rows.filter(([k]) => k.startsWith(p)).length;
    let told = false;
    if (!mazelName(head.handle)) told = null;
    else { try { told = (await publishRecord(env, origin)).ok; } catch { told = false; } }
    return json({ ok: true, handle: head.handle, username: usernameOf(await getCard(env)), from: head.from, records: rows.length, threads: n("conv:"), contacts: n("ghost:"), people_held: n("known:"), needs: n("thread:"), signed_outcomes: n("outcome:"), directory_told: told });
  } catch (e) { return json({ error: e.message }, 409); }
}

const MOVE_WORDS = `<p>Everything in this portal goes into one file: your key, your card, your contacts, your threads and what both sides signed. The file is locked with a code.</p>`;
async function handleMoveOut(env, origin, params, write, request) {
  const card = await getCard(env), typed = moveCode(params.get("code"));
  const ask = (code, wrong = "") => linkPage("Move this portal",
    `${wrong}${MOVE_WORDS}<p>The file's code. Write it down now, away from this machine. It is shown once, and without it the file is useless, to you as well.</p>`
    + `<pre>${esc(code)}</pre>`
    + `<p>When you press the button the file downloads and <strong>this portal closes</strong>. Nothing is lost: other people's portals keep what they have for you and try again. Change your mind and your AI opens it here again.</p>`
    + `<p class="note">Whoever has the file and the code is you, as far as Mazel can tell. Keep them apart, and delete the file once the new portal is on.</p>`,
    "Download the file and close this portal", params, { code }, `<p>${esc(word("own.code.ask"))}<br>${codeBox("mine")}</p><p class="note">${codeWhere(env)}</p>`);
  // A portal that has moved holds an old key and old threads. Its file would be a second, stale one (M6).
  const no = await staysClosed(env, origin);
  if (no) return linkPage("Not from here", `<p>${esc(no)}</p><p>Nothing was changed, and no file was made.</p>`, null, null);
  // The owner's code and not the private link: their AI has that link, and no AI may make this file.
  if (!ownerCode(env)) return linkPage("Move this portal", `<p>${esc(word("own.code.none"))}</p><p>Nothing was changed, and no file was made.</p>`, null, null);
  if (!write) return ask(newRecoveryCode());
  if (!(await codeTry(env, request))) return ask(newRecoveryCode(), `<p><strong>${esc(word("own.code.many"))}</strong></p>`);
  if (!(await isOwnerCode(env, params.get("mine"))) || typed.length !== 20) return ask(newRecoveryCode(), `<p><strong>${esc(word("own.code.no"))}</strong> Nothing was changed. This is a new code; the one before is not used.</p>`);
  // Closed first and read second: whatever arrives in between is refused and kept by its sender.
  const at = new Date().toISOString(), before = await movingOf(env);
  await env.MAILBOX.put(MOVING, JSON.stringify({ ...before, at }));
  if (inObject(env) && env.kv) { try { await env.kv.delete(PUBLISHED); } catch { /* the copy goes on showing the card, which is still right */ } }
  let file;
  try { file = await makeMoveFile(env, origin, typed, at); }
  catch (e) { if (before) await env.MAILBOX.put(MOVING, JSON.stringify(before)); else await env.MAILBOX.delete(MOVING); throw e; }
  return new Response(file, { headers: { "content-type": "application/octet-stream", "content-disposition": `attachment; filename="${String(card.handle).split("@")[0].replace(/[^a-z0-9]/g, "")}-portal.mazel"`, "cache-control": "no-store" } });
}

// The directory's record, signed by this portal's own key or one it handed over to, dated after this
// portal closed, at an address that is not this one. Nobody else can make one.
async function newAddress(env, origin, closed, rec) {
  const mine = await getSigning(env);
  if (!rec || !(await verifyPayload(rec, rec.publicKey)) || !(await chainLinks(mine.pub, rec.publicKey, rec.rotations || []))) return null;
  if (!(Date.parse(rec.timestamp) > Date.parse(closed.at))) return null;
  let to; try { const u = new URL(rec.rpc); to = u.protocol === "https:" ? u.origin : null; } catch { to = null; }
  return to && to !== origin ? to : null;
}
async function lookForNewAddress(env, origin, at = "") {
  const closed = await movingOf(env);
  if (closed.to) return `This portal moved to ${closed.to}.`;
  let rec = null;
  try {
    const card = await getCard(env);
    if (at) { const r = await callOut(env, `${new URL(at).origin}/.well-known/mazel/${String(card.handle).split("@")[0]}.json`, { headers: { accept: "application/json" } }); rec = r.ok ? await r.json() : null; }
    else rec = await resolveHandle(env, card.handle);
  } catch { rec = null; }
  const to = await newAddress(env, origin, closed, rec);
  if (!to) return "This portal is closed for a move, and the new one is not on yet.";
  await env.MAILBOX.put(MOVING, JSON.stringify({ ...closed, to }));
  return `This portal moved to ${to}. Old links lead there from now on.`;
}

// What a closed portal still does: show the card and the items, or send people on. Everything that
// would write is refused in a way that makes the other side keep it and try again.
let lookedForMove = 0;
async function closedHere(env, origin, request, url) {
  const shows = request.method === "GET" && (url.pathname === "/" || url.pathname === "/card" || url.pathname.startsWith("/.well-known/") || url.pathname.startsWith("/i/"));
  // The published copy is taken down when a portal closes, so where there is one it is open, and a
  // stranger reading a card still costs the storage object nothing.
  if (shows && (await published(env, origin))) return null;
  let closed = await movingOf(env);
  if (!closed) return null;
  if (closed.backup) return closedForBackup(env, origin, request, url, closed);
  // Somebody who comes by an old link does not wait for the timer: the directory is asked then, at most every five seconds.
  if (!closed.to && url.pathname !== "/mcp" && url.pathname !== "/move" && Date.now() - lookedForMove > 5000) { lookedForMove = Date.now(); await lookForNewAddress(env, origin); closed = await movingOf(env); }
  if (closed.to && (shows || url.pathname === "/a2a" || url.pathname === "/inbox" || ["/t/", "/g/", "/f/"].some((p) => url.pathname.startsWith(p)))) return new Response(null, { status: 308, headers: { location: `${closed.to}${url.pathname}${url.search}`, "cache-control": "no-store" } });
  if (shows) return null;
  if (url.pathname === "/mcp" || url.pathname === "/move") return null;
  return new Response(JSON.stringify({ error: "This portal is closed while it moves. Keep this and try again in half an hour." }), { status: 503, headers: { "content-type": "application/json", "retry-after": "1800" } });
}

// Why a closed portal may neither make another file nor open again: it has moved, the directory names
// another key, or the directory cannot be asked. Null when it may.
async function staysClosed(env, origin) {
  if (!(await movingOf(env))) return null;
  const said = await lookForNewAddress(env, origin);
  if ((await movingOf(env)).to) return `${said} Make the file there.`;
  const { rec, unread } = await directorySays(env, (await getCard(env)).handle);
  if (unread) return "The directory could not be read just now, so whether this portal is open somewhere else is not known. Try again in a few minutes.";
  if (rec && rec.publicKey !== (await getSigning(env)).pub && !(await chainLinks(rec.publicKey, (await getSigning(env)).pub, (await getSigning(env)).rotations || []))) return "The directory names another key for this username, so this portal is an old one.";
  return null;
}
async function movePortalTool(env, origin, args) {
  const closed = await movingOf(env);
  if (closed && closed.backup) return closedWords(closed);
  if (args.stay === true) {
    if (!closed) return "This portal is open. There is nothing to undo.";
    const no = args.gone === true ? null : await staysClosed(env, origin);
    if (no) return `Not opened. ${no} Two portals with one key would each miss what the other is told. To come back here, move back: make a file there and bring it here. Only if the person says the new one is gone for good, call again with gone: true; what was said there is lost.`;
    await env.MAILBOX.delete(MOVING);
    return "Open again here, with everything as it was. The file you downloaded is now out of date: delete it.";
  }
  if (closed && args.to) return lookForNewAddress(env, origin, String(args.to));
  const stays = closed ? await staysClosed(env, origin) : null;
  if (stays) return stays;
  if (closed) return `${await lookForNewAddress(env, origin)} If the file was lost, make another here: ${await signedLink(env, origin, "/move", { v: 1 })}\nTo open it here again instead, call more_tools with name "move_portal" and arguments {"stay": true}.`;
  return `This opens a page in their own browser: ${await signedLink(env, origin, "/move", { v: 1 })}\n\nSAY THE LINK AND NOTHING ELSE. The file and the code never come to you. Do not ask for either, and if they paste the code, do not repeat it.\n`
    + `Then, on the new machine:  node mazel.mjs import THE-FILE${HOST.moveHere}\n`
    + `This closes the portal here. If they want a copy to keep, and no move: ${word("backup.ai", { address: origin })}`;
}

