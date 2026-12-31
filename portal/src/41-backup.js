// Saving the whole portal in one locked file, opening it from that file, and which of two portals has the name.
// ---- the backup ---------------------------------------------------------------------------------
// The file is the one a move makes, under another first line, and the portal stays open. It is made on the
// owner's own page and nowhere else: no tool makes one, reads one or takes one.
const BACKUP_MAGIC = "MAZEL-BACKUP-1", BACKUP = "config:backup", HOME = "config:home";
// Left out besides what belongs to the host: what was waiting to go out, and the phones, which ring for one address.
const NOT_BACKED_UP = /^(outbox:|push:|bell:|cap:)/;
// What the code opens is kept, never the code, so a later backup needs no new one. Whoever can read this
// storage has everything that is in the file already.
async function backupLock(code, salt) {
  const raw = await crypto.subtle.importKey("raw", new TextEncoder().encode(moveCode(code)), "HKDF", false, ["deriveBits"]);
  return b64u(await crypto.subtle.deriveBits({ name: "HKDF", hash: "SHA-256", salt, info: new TextEncoder().encode("mazel/move/v1") }, raw, 256));
}
async function makeBackup(env, origin, lock, at) {
  const rows = (await dumpOf(env.MAILBOX)).filter(([k]) => !STAYS_BEHIND.test(k) && !NOT_BACKED_UP.test(k)).map(([k, v, x]) => {
    if (!k.startsWith("intro:")) return [k, v, x];
    // What had not arrived when the file was saved is not sent again from it, and it says so.
    const i = JSON.parse(v); return i.queued ? [k, JSON.stringify({ ...i, queued: false, lastError: "It was still on its way when the backup was saved, and is not sent again by itself." }), x] : [k, v, x];
  });
  const key = await crypto.subtle.importKey("raw", unb64u(lock.key), { name: "AES-GCM" }, false, ["encrypt"]);
  return lockedFile(env, origin, { magic: BACKUP_MAGIC, type: "backup", rows, key, salt: unb64u(lock.salt), at });
}
const siteName = (u) => String(u).replace(/^https:\/\//, "");
async function backupPage(env, origin, form, url) {
  const w = (k, v) => esc(word(k, v)), held = await getObj(env, BACKUP), typed = form ? moveCode(form.get("code")) : "";
  if (form && (typed.length === 20 || held)) {
    const at = new Date().toISOString(), salt = typed.length === 20 ? crypto.getRandomValues(new Uint8Array(16)) : null;
    const lock = salt ? { salt: b64u(salt), key: await backupLock(typed, salt) } : { salt: held.salt, key: held.key };
    // Written first, so the file knows its own lock and a portal opened from it goes on with the same code.
    await env.MAILBOX.put(BACKUP, JSON.stringify({ ...lock, at }));
    const file = await makeBackup(env, origin, lock, at), name = String((await getCard(env)).handle).split("@")[0].replace(/[^a-z0-9]/g, "");
    return new Response(file, { headers: { "content-type": "application/octet-stream", "content-disposition": `attachment; filename="${name}-backup-${at.slice(0, 10)}.mazel"`, "cache-control": "no-store" } });
  }
  const where = `<p class="note">${env.OWN_DOOR ? w("backup.where.here") : w("backup.where", { address: `${siteName(HOST.setupPage(env))}/backup` })}</p><p><a class="under" href="/">${w("mine.cancel")}</a></p>`;
  if (held && !url.searchParams.has("new")) return itemHtml(word("backup.top"), `<h1>${w("backup.top")}</h1><p>${wordTime("backup.last", {}, { date: [held.at, "full"] })}</p>${await pressTo(env, "/own/backup", word("backup.save"), { cls: "go" })}
<p>${w("backup.lost")} <a href="/own/backup?new=1">${w("backup.new")}</a></p><p class="note">${w("backup.old")}</p>${where}`, null, 200, "'self'");
  const code = newRecoveryCode();
  return itemHtml(word("backup.top"), `<h1>${w("backup.top")}</h1><p>${w("backup.what")}</p><p>${w("backup.lock")}</p><pre>${esc(code)}</pre><p>${w("backup.is")}</p><p>${w("backup.goes")}</p>
${await pressTo(env, "/own/backup", word("backup.save"), { cls: "go", more: `<input type="hidden" name="code" value="${esc(code)}">` })}${held ? `<p class="note">${w("backup.old")}</p>` : ""}${where}`, null, 200, "'self'");
}

// ---- opening a portal from it --------------------------------------------------------------------
async function smallForm(request) {
  if (Number(request.headers.get("content-length") || 0) > MAX_MOVE_BYTES + 100000) return null;
  const bytes = await request.arrayBuffer(); if (bytes.byteLength > MAX_MOVE_BYTES + 100000) return null;
  try { return await new Response(bytes, { headers: { "content-type": request.headers.get("content-type") } }).formData(); } catch { return null; }
}
const linesOf = (n, one, many) => `${n} ${n === 1 ? one : many}`;
// The other portal is asked whether it answers. With a record it is told, too, that the name is somewhere else now.
async function askPortal(env, at, record = null) {
  let r = null;
  try { r = await callOut(env, `${at}/a2a`, { method: "POST", redirect: "manual", signal: AbortSignal.timeout(8000), headers: { "content-type": "application/json", "A2A-Version": "1.0" }, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "MazelMoveCheck", params: record ? { record } : {} }) }); } catch { return null; }
  const said = r && r.status === 200 ? await r.json().catch(() => null) : null;
  return said && said.jsonrpc === "2.0" ? said : null;
}
// Every portal that could still answer under this name, but this one.
const othersAt = (origin, ...urls) => [...new Set(urls.map((u) => publicHttps(u)).filter((u) => u && u.origin !== origin).map((u) => u.origin))];
// One place for both ways in: the page, and the command. It changes nothing until everything agrees.
async function openBackup(env, origin, bytes, code, sure) {
  if (await isClaimed(env)) return { no: "opens.no.here" };
  let file; try { file = await readMoveFile(bytes, code); } catch (e) { return { no: e.wrongCode ? "opens.no.code" : "opens.no.file" }; }
  const { head, signing, rows } = file; if (head.type !== "backup") return { no: "opens.no.file" };
  const { rec, unread } = await directorySays(env, head.handle), own = !mazelName(head.handle);
  if (rec && rec.publicKey !== head.publicKey && !(await chainLinks(rec.publicKey, head.publicKey, signing.rotations || []))) return { no: "opens.no.old" };
  const others = othersAt(origin, rec && rec.rpc, head.from); let answers = null;
  for (const o of others) if (!answers && (await askPortal(env, o))) answers = o;
  if (!sure && answers) return { ask: "answers", address: answers, date: head.madeAt };
  if (!sure && unread && !own) return { ask: "unread" };
  const was = JSON.parse((rows.find(([k]) => k === HOME) || [])[1] || "null");
  const opened = Math.max(Date.now(), Number((was || {}).opened || 0) + 1, Number((rec || {}).opened || 0) + 1);
  await replaceAll(env.MAILBOX, [...rows.filter(([k]) => k !== HOME), [HOME, JSON.stringify({ opened }), null]]);
  forget(env); dropCardCache(env);
  await bringUpToDate(env);
  if (inObject(env) && env.kv) { try { await env.kv.delete(PUBLISHED); } catch { /* it is checked against this address before it is served */ } }
  if (!env.PORTAL_ORIGIN) await env.MAILBOX.put("config:origin", origin);
  const told = await nameIsHere(env, origin, others), n = (p) => rows.filter(([k]) => k.startsWith(p)).length;
  return { done: true, head, own, told, answers, others: others.length, records: rows.length, lines: everyItem(await getCard(env)).length, contacts: n("ghost:"), people: n("known:"), talks: n("conv:"), needs: n("thread:"), signed: n("outcome:") };
}
// Says to the directory and to the other portals where the name is now. null: the name is not kept by the directory.
async function nameIsHere(env, origin, others) {
  let told = null; if (mazelName((await getCard(env)).handle)) { try { told = (await publishRecord(env, origin)).ok; } catch { told = false; } }
  const record = await handleRecord(env, origin, await getCard(env)); for (const o of others) await askPortal(env, o, record);
  return told;
}
async function openBackupPage(env, origin, form) {
  const w = (k, v) => esc(word(k, v)), js = !!form && form.get("js") === "1", k = await formKey(env);
  const page = (h, script = null, extra = {}) => (js ? new Response(JSON.stringify({ html: tinted(h), ...extra }), { headers: { "content-type": "application/json", "cache-control": "no-store" } }) : itemHtml(word("opens.top"), h, script, 200, "'self'", "'self'"));
  const boxes = (sure, say) => `<form id="open" method="post" action="/own/open" enctype="multipart/form-data"><input type="hidden" name="k" value="${k}">${sure ? '<input type="hidden" name="sure" value="yes">' : ""}<p><label>${w("opens.file")}<br><input type="file" name="file" required></label></p><p><label>${w("opens.code")}<br><input name="code" autocomplete="off" required style="font:inherit;width:100%;box-sizing:border-box;padding:12px;border:1px solid"></label></p><p><button class="go" type="submit">${esc(say)}</button></p></form>`;
  // The file is chosen once. The page keeps it while it asks about the old portal, and sends it again with the yes.
  const script = `var f = document.getElementById("open"), s = document.getElementById("say"), sure = false;
function send() { var d = new FormData(f); d.set("js", "1"); if (sure) d.set("sure", "yes"); var b = f.querySelector("button"); b.disabled = true;
  window.fetch("/own/open", { method: "POST", body: d, credentials: "same-origin" }).then(function (r) { return r.json(); }).then(function (o) { b.disabled = false;
    if (o.done) { document.querySelector("main").innerHTML = o.html; times(); return; }
    s.innerHTML = o.html; times(); f.hidden = !!o.ask; var y = document.getElementById("yes"), n = document.getElementById("no");
    if (y) y.onclick = function () { y.disabled = true; sure = true; send(); }; if (n) n.onclick = function (e) { e.preventDefault(); s.innerHTML = ""; f.hidden = false; sure = false; };
  }, function () { b.disabled = false; s.textContent = ${JSON.stringify(word("opens.no.answer"))}; }); }
f.addEventListener("submit", function (e) { e.preventDefault(); send(); });`;
  const top = (say = "", sure = false, go = word("opens.go")) => `<h1>${w("opens.top")}</h1><div id="say">${say}</div>${boxes(sure, go)}`;
  if (await isClaimed(env)) return form ? page(`<p role="alert">${w("opens.no.here")}</p>`) : goTo("/");
  // On a person's own machine this is also where a new, empty portal starts, so the way to an AI stands above the backup.
  if (!form) return page(`${env.OWN_DOOR ? `<p><a class="go line" href="/own/link">${w("own.connect")}</a></p>` : ""}${top()}`, script);
  const file = form.get("file"); if (!file || typeof file === "string") return page(js ? `<p role="alert">${w("opens.no.file")}</p>` : top(`<p role="alert">${w("opens.no.file")}</p>`));
  let r; try { r = await openBackup(env, origin, new Uint8Array(await file.arrayBuffer()), form.get("code"), form.get("sure") === "yes"); } catch (e) { r = { say: e.message }; }
  if (r.no || r.say) { const p = `<p role="alert">${r.no ? w(r.no) : esc(r.say)}</p>`; return page(js ? p : top(p), script); }
  if (r.ask) {
    const words = r.ask === "answers" ? `<h2>${w("opens.answers", { address: siteName(r.address) })}</h2><p>${wordTime("opens.answers.p", {}, { date: [r.date, "full"] })}</p>` : `<p>${w("opens.unread")}</p>`, go = word(r.ask === "answers" ? "opens.answers.go" : "opens.unread.go");
    return js ? page(`${words}<p><button id="yes" class="go" type="button">${esc(go)}</button></p><p><a id="no" class="under" href="/own/open">${w("opens.later")}</a></p>`, null, { ask: true }) : page(top(words, true, go), script);
  }
  const contacts = r.contacts + r.people, on = `<p><a class="go${env.OWN_DOOR ? " line" : ""}" href="${env.OWN_DOOR ? "/own/link" : esc(await signedLink(env, origin, "/link", { v: 1 }))}">${w("own.connect")}</a></p>`;
  const done = page(`<h1>${w("opens.done")}</h1><p>${wordTime("opens.done.p", { lines: linesOf(r.lines, "line on your card", "lines on your card"), contacts: linesOf(contacts, "contact", "contacts"), talks: linesOf(r.talks, "conversation", "conversations") }, { date: [r.head.madeAt, "full"] })}</p>
${r.others && !r.answers ? `<p>${w("opens.silent")}</p>` : ""}${r.told === false ? `<p>${w("opens.follows")}</p>` : ""}${r.own ? `<p>${w("opens.domain", { address: siteName(origin) })}</p>` : ""}${on}${await pressTo(env, "/own/inbox", word("own.inbox"), { cls: env.OWN_DOOR ? "go" : "line" })}<p class="note">${w("opens.blocked")}</p>`, null, { done: true });
  // What makes the portal theirs changed with the file, so this browser gets its mark again.
  done.headers.append("set-cookie", await ownCookie(env));
  return done;
}

// ---- two portals, one name ------------------------------------------------------------------------
// Every opening from a backup has a number, signed with the name, and always higher than the one before. The
// portal with the highest one has the name. A portal that learns of a higher one, at another address and
// under its own key, closes. Nobody else can make such a record.
async function openedElsewhere(env, origin, rec) {
  if (!rec || !(Number(rec.opened) > 0)) return null;
  const mine = await getSigning(env), card = await getCard(env), to = publicHttps(rec.rpc);
  if (!to || to.origin === origin || String(rec.handle).toLowerCase() !== String(card.handle).toLowerCase()) return null;
  if (!(Number(rec.opened) > Number(((await getObj(env, HOME)) || {}).opened || 0))) return null;
  return (await verifyPayload(rec, rec.publicKey)) && (await chainLinks(mine.pub, rec.publicKey, rec.rotations || [])) ? to.origin : null;
}
async function closeFor(env, origin, rec) {
  const to = await openedElsewhere(env, origin, rec); if (!to) return false;
  await env.MAILBOX.put(MOVING, JSON.stringify({ at: new Date().toISOString(), to, opened: Number(rec.opened), backup: true }));
  if (inObject(env) && env.kv) { try { await env.kv.delete(PUBLISHED); } catch { /* the copy goes on showing the card, which was true when it was made */ } }
  return true;
}
// A portal that ever saved a backup asks where its name is before it says anything to anybody: at every run of the
// timer, and, when it has just woken up, before it answers. It writes nothing when nothing has changed.
const HOME_ASKED = new Map(), HOME_EVERY = 30 * 60 * 1000;
async function closedByBackup(env, origin) {
  HOME_ASKED.set(origin, Date.now());
  if (!(await env.MAILBOX.get(BACKUP)) || (await movingOf(env))) return false;
  return closeFor(env, origin, (await directorySays(env, (await getCard(env)).handle)).rec);
}
async function wokenUp(env, origin) { if (Date.now() - (HOME_ASKED.get(origin) || 0) >= HOME_EVERY) try { await closedByBackup(env, origin); } catch { /* asked again at the next run of the timer */ } }
const closedWords = (closed) => word("closed.ai", { address: closed.to });
async function closedPage(env, closed) {
  const w = (k, v) => esc(word(k, v));
  return itemHtml(word("closed.top"), `<h1>${w("closed.top")}</h1><p>${wordTime("closed.p", { address: siteName(closed.to) }, { date: [closed.opened, "full"] })}</p><p><a class="go" href="${esc(closed.to)}/">${w("closed.new")}</a></p>${await pressTo(env, "/own/inbox", word("own.inbox"))}<p><a class="under" href="/own/here">${w("closed.here")}</a></p>`, null, 200, "'self'");
}
async function useThisOne(env, origin, press) {
  const closed = await movingOf(env), w = (k) => esc(word(k)); if (!closed || !closed.backup) return goTo("/");
  if (!press) return itemHtml(word("closed.sure"), `<h1>${w("closed.sure")}</h1><p>${w("closed.sure.p")}</p>${await pressTo(env, "/own/here", word("closed.sure.go"), { cls: "go" })}<p><a class="under" href="/">${w("link.no")}</a></p>`, null, 200, "'self'");
  const { rec } = await directorySays(env, (await getCard(env)).handle), mine = await getSigning(env);
  // The name was given a new key since, at the other one. This portal can not speak for it any more.
  if (rec && rec.publicKey !== mine.pub && !(await chainLinks(rec.publicKey, mine.pub, mine.rotations || []))) return itemHtml(word("closed.top"), `<h1>${w("closed.top")}</h1><p>${w("closed.old")}</p><p><a class="go" href="${esc(closed.to)}/">${w("closed.new")}</a></p>`, null);
  await env.MAILBOX.delete(MOVING);
  await env.MAILBOX.put(HOME, JSON.stringify({ opened: Math.max(Date.now(), Number(closed.opened || 0) + 1, Number((rec || {}).opened || 0) + 1) }));
  await nameIsHere(env, origin, othersAt(origin, closed.to, rec && rec.rpc));
  return goTo("/");
}
// What a portal closed this way still does. Its owner can read what is here. Everybody else is sent on.
async function closedForBackup(env, origin, request, url, closed) {
  const path = url.pathname, on = () => new Response(null, { status: 308, headers: { location: `${closed.to}${path}${url.search}`, "cache-control": "no-store" } });
  if (path === "/mcp" || path === "/own" || path.startsWith("/own/")) return null;
  if (path === "/inbox" || path.startsWith("/inbox/")) {
    if (!(await inboxSession(env, request))) return on();
    if (request.method !== "GET") return itemHtml(word("closed.top"), `<h1>${esc(word("closed.top"))}</h1><p>${wordTime("closed.p", { address: siteName(closed.to) }, { date: [closed.opened, "full"] })}</p><p><a class="go" href="/">${esc(word("own.code.go"))}</a></p>`, null, 409);
    // Reading marks a conversation as read. Here nothing is written any more, so that is left out.
    const mine = (k) => String(k).startsWith("session:"), quiet = { ...env.MAILBOX, put: async (k, ...a) => (mine(k) ? env.MAILBOX.put(k, ...a) : undefined), delete: async (k) => (mine(k) ? env.MAILBOX.delete(k) : undefined) };
    return handleInboxRoutes(request, { ...env, MAILBOX: quiet }, origin, url);
  }
  return on();
}
