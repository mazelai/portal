// A new version: the portal puts it in by itself, goes back by itself, and tells its owner only when it cannot.
// ---- a new version --------------------------------------------------------------------------------
// Once a day the timer reads one small public file on GitHub. It sends nothing about the owner. When the owner allowed it, the
// portal then puts the new version in by itself. When it cannot, the inbox and the owner's page show the button for it.
// <signed> written by portal/bin/join.mjs from portal/create-mazel/lib/signed.js
const SIGNED = (() => {
// Is this release signed with the key the owner of Mazel holds? The key is made by ssh-keygen, which is part of macOS, and
// so is the signature. This reads that signature with nothing but what every JavaScript runtime has.
//   ssh-keygen -Y sign -f KEY -n mazel-release release.json        writes release.json.sig
const SIGNED_FOR = "mazel-release";
// The public half of that key, and where releases are. Empty until the first signed release. It is not a secret.
const RELEASE_KEY = "ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAIAf+zz3eHsHmHTn70SAl7EMalMrmdOGlHr7JCwk7nzwQ", RELEASES = "https://raw.githubusercontent.com/mazelai/portal";
const enc = new TextEncoder(), dec = new TextDecoder();
const bytes = (b64) => Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
const glue = (...l) => { const out = new Uint8Array(l.reduce((n, x) => n + x.length, 0)); let at = 0; for (const x of l) { out.set(x, at); at += x.length; } return out; };
const long = (b) => { const n = new Uint8Array(4); new DataView(n.buffer).setUint32(0, b.length); return glue(n, b); };
const reader = (b) => { let at = 0; const v = new DataView(b.buffer, b.byteOffset, b.length); return { u32: () => { const n = v.getUint32(at); at += 4; return n; }, skip: (n) => { at += n; }, next() { const n = this.u32(); if (at + n > b.length) throw new Error("short"); at += n; return b.subarray(at - n, at); }, over: () => at === b.length }; };
// "ssh-ed25519 AAAA... name", as ssh-keygen writes it. The last 32 bytes are the key itself.
const keyOf = (line) => { const r = reader(bytes(String(line).trim().split(/\s+/)[1] || "")); if (dec.decode(r.next()) !== "ssh-ed25519") throw new Error("not an ed25519 key"); const k = r.next(); if (k.length !== 32 || !r.over()) throw new Error("not an ed25519 key"); return k; };
const sha256 = async (data) => [...new Uint8Array(await crypto.subtle.digest("SHA-256", typeof data === "string" ? enc.encode(data) : data))].map((b) => b.toString(16).padStart(2, "0")).join("");
async function isSigned(file, sig, publicKey) {
  try {
    const mine = keyOf(publicKey), m = String(sig).match(/^-----BEGIN SSH SIGNATURE-----\s+([A-Za-z0-9+/=\s]+)-----END SSH SIGNATURE-----\s*$/); if (!m) return false;
    const r = reader(bytes(m[1].replace(/\s/g, ""))); r.skip(6); if (r.u32() !== 1) return false;
    const pub = reader(r.next()), what = r.next(), kept = r.next(), alg = r.next(), s = reader(r.next());
    if (dec.decode(pub.next()) !== "ssh-ed25519" || dec.decode(what) !== SIGNED_FOR || !["sha256", "sha512"].includes(dec.decode(alg)) || !r.over()) return false;
    const by = pub.next(); if (by.length !== 32 || !by.every((x, i) => x === mine[i])) return false;
    if (dec.decode(s.next()) !== "ssh-ed25519") return false;
    const hash = new Uint8Array(await crypto.subtle.digest(dec.decode(alg) === "sha512" ? "SHA-512" : "SHA-256", typeof file === "string" ? enc.encode(file) : file));
    const key = await crypto.subtle.importKey("raw", mine, { name: "Ed25519" }, false, ["verify"]);
    return await crypto.subtle.verify({ name: "Ed25519" }, key, s.next(), glue(enc.encode("SSHSIG"), long(what), long(kept), long(alg), long(hash)));
  } catch { return false; }
}
// What a release file has to be before anything believes it. sha256 is the portal's code as one file, and mazel_mjs is
// the program for a person's own machine.
function releaseOf(file) {
  let r; try { r = JSON.parse(file); } catch { return null; }
  const ok = r && r.v === 1 && /^\d+\.\d+\.\d+$/.test(r.version) && /^\d{4}-\d{2}-\d{2}$/.test(r.date) && [r.sha256, r.mazel_mjs].every((x) => /^[0-9a-f]{64}$/.test(x)) && Array.isArray(r.new) && r.new.length <= 20 && r.new.every((x) => typeof x === "string" && x.trim() && x.length <= 300);
  return ok ? { version: r.version, date: r.date, sha256: r.sha256, mazel_mjs: r.mazel_mjs, new: r.new } : null;
}
const newer = (a, b) => { const n = (v) => String(v || "0").split(".").map((x) => parseInt(x, 10) || 0), x = n(a), y = n(b); for (let i = 0; i < 3; i++) if ((x[i] || 0) !== (y[i] || 0)) return (x[i] || 0) > (y[i] || 0); return false; };
return { isSigned, releaseOf, sha256, RELEASE_KEY, RELEASES };
})();
// </signed>
const RELEASE_AT = `${SIGNED.RELEASES}/main/release.json`;
const NEWEST = "config:newest", NEWEST_DAY = "config:newest-day", UPDATED = "config:updated", UPDATE_OFF = "config:update-off", UPDATE_FAILED = "config:update-failed", UPDATE_RANG = "config:update-rang", UPDATE_PRESSED = "config:update-pressed";
// A release goes out over three days. Ten days after a portal first saw one it still does not have, somebody has to press.
const RELEASE_DAYS = 3, LATE_DAYS = 10, ROW_DAYS = 30, CODE_MAX = 8 * 1024 * 1024;
const addressSum = (origin) => [...origin].reduce((n, c) => (n * 31 + c.charCodeAt(0)) >>> 0, 7);
// Whose turn it is comes from the clock and the portal's own address, so a day with no news writes nothing.
const releaseTurn = (env, origin, now = Date.now()) => { const every = timerEvery(env), runs = Math.max(1, Math.round(86400000 / every)); return Math.floor(now / every) % runs === addressSum(origin) % runs; };
const releaseDue = (date, origin, now = Date.now()) => now >= Date.parse(date) + ((addressSum(origin) >>> 9) % RELEASE_DAYS) * 86400000;
async function lookForRelease(env, origin, how) {
  if (how === "manual" || !origin || (how !== "check" && !releaseTurn(env, origin))) return;
  if ((await movingOf(env)) || how === "check") return;
  const r = await callOut(env, RELEASE_AT, { maxBytes: MAX_CARD_BYTES }); if (r.status !== 200) return;
  const file = await r.text(), v = String(JSON.parse(file).version || ""); if (!/^\d+\.\d+\.\d+$/.test(v)) return;
  if (v !== (await env.MAILBOX.get(NEWEST))) { await env.MAILBOX.put(NEWEST, v); if (newerCode(v, PORTAL_VERSION)) await env.MAILBOX.put(NEWEST_DAY, dayNow()); }
  // On a person's own machine the program does it (portal/anywhere/runner.mjs).
  const said = SIGNED.releaseOf(file); if (env.OWN_DOOR || !said || !newerCode(v, PORTAL_VERSION) || !updatesItself(env) || !releaseDue(said.date, origin) || (await env.MAILBOX.get(UPDATE_FAILED)) === v) return;
  await HOST.startUpdate(env, file);
}
async function newVersion(env) { const v = await env.MAILBOX.get(NEWEST); return v && newerCode(v, PORTAL_VERSION) ? v : null; }
// Can this portal put a new version in by itself? A person's own machine does it with the program there. Any other place says so.
const updatesItself = (env) => !!SIGNED.RELEASE_KEY && (!!env.OWN_DOOR || HOST.mayUpdate(env));
const permissionMark = async (env) => (env.OWN_DOOR ? "here" : HOST.updateMark(env));
// The new version its owner has to put in, or null. One that did not work here is not asked for: the portal waits for the next.
async function needsHand(env) {
  const v = await newVersion(env); if (!v || (await env.MAILBOX.get(UPDATE_FAILED)) === v) return null;
  if (!updatesItself(env)) return v; const off = await env.MAILBOX.get(UPDATE_OFF); if (off && off === (await permissionMark(env))) return v;
  const since = await env.MAILBOX.get(NEWEST_DAY); return since && daysSince(since) >= LATE_DAYS ? v : null;
}
const newVersionHtml = async (env, origin) => ((await needsHand(env)) ? env.OWN_DOOR ? `<p>${esc(word("own.new"))}</p><p>${esc(word("own.new.here"))}</p>` : `<p>${esc(word("own.new"))}</p><p><a class="go" href="${esc(HOST.updatePage(env, origin))}">${esc(word("own.new.go"))}</a></p>` : "");
// The ring for it: once a week, at the hour of the card's ring and never on the same day, until its owner presses.
async function updateRing(env) {
  const v = await needsHand(env); if (!v || (await env.MAILBOX.get(UPDATE_PRESSED)) === v) return;
  const rang = await env.MAILBOX.get(UPDATE_RANG), card = await getObj(env, REFRESH_RANG); if ((rang && daysSince(rang) < 7) || (card && card.day === dayNow())) return;
  const zone = ringOffer(env) ? await env.MAILBOX.get("config:zone") : null, h = zone ? hourIn(zone) : null;
  if (h === null || !(await kvList(env, "push:")).length || (await movingOf(env)) || !(await isClaimed(env))) return;
  const usual = await usualTime(env, zone); if (h < usual.hour || (h >= QUIET_FROM && usual.hour < QUIET_FROM) || (await quietNow(env))) return;
  const last = await getObj(env, "bell:last"); if (last && Date.now() - Date.parse(last.receivedAt) < BELL_QUIET_MS) return;
  await env.MAILBOX.put(UPDATE_RANG, dayNow()); await ringNow(env, "", { ring: "update" });
}
// The page the ring opens is the update page. On a person's own machine it is the owner's page, which has the command.
async function updatePressed(env, origin) {
  const v = await newVersion(env); if (v && (await env.MAILBOX.get(UPDATE_PRESSED)) !== v) await env.MAILBOX.put(UPDATE_PRESSED, v);
  return goTo(env.OWN_DOOR ? "/" : HOST.updatePage(env, origin));
}
// One row in the inbox, from the day after an update and for a month.
async function updatedRow(env) {
  const u = await getObj(env, UPDATED); if (!u) return ""; const zone = (await env.MAILBOX.get("config:zone")) || "UTC";
  const day = (at) => { try { return new Intl.DateTimeFormat("en-CA", { timeZone: zone, year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date(at)); } catch { return new Date(at).toISOString().slice(0, 10); } };
  const on = day(u.at), today = day(Date.now()); if (on >= today || Date.parse(today) - Date.parse(on) > ROW_DAYS * 86400000) return "";
  return `<div class="row"><b>${esc(word("new.row"))}</b><small>${timeHtml(u.at, "full", zone)}</small>${(u.new || []).map((x) => `<p>${esc(x)}</p>`).join("")}</div>`;
}

// The portal's own mark on a call to itself. Nobody else can make it, and it is good for two minutes.
const checkMark = async (env, e = Date.now() + 120000) => `${e}.${await linkMac(env, `check.${e}`)}`;
const isMine = async (env, request) => { const m = String((request && request.headers.get("x-mazel-check")) || "").match(/^(\d{13})\.([\w-]{32})$/); return !!m && Number(m[1]) > Date.now() && m[2] === (await linkMac(env, `check.${m[1]}`)); };
// Anybody may ask, and it says nothing about the owner. It reads the card, writes one line, reads it back and removes it.
// After thirty in a day it only reads, so nobody can use it to spend the day's writes. The portal itself is never counted, and it
// is told too which version's timer has run since a switch.
async function selfCheck(env, origin = "", request = null) {
  try {
    const mine = await isMine(env, request), card = await getCard(env), line = crypto.randomUUID(), key = `check:${line}`;
    if (mine || (await underCap(env, "check", 30))) { await env.MAILBOX.put(key, line, { expirationTtl: 3600 }); const got = await env.MAILBOX.get(key); await env.MAILBOX.delete(key); if (got !== line) throw new Error("the line did not come back"); }
    if (mine) await runPulse(env, origin, "check");
    return json({ ok: !!card, version: PORTAL_VERSION, storage: env.MAILBOX.version ? await env.MAILBOX.version() : PORTAL_VERSION, ...(mine ? { timer: await HOST.timerRan(env) } : {}) });
  } catch (e) { console.error("check:", e && e.message); return json({ ok: false, version: PORTAL_VERSION }, 500); }
}
