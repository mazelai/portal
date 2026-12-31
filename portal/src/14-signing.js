// Signatures, signed links that run out, and the frame every page is put in.
// ---------------------------------------------------------------------------
// Identity. The key is the identity; the handle is a label. Ed25519 via WebCrypto.
// The private key lives in the storage (config:signing), generated on first use if absent, like the card.
// The public key rides in the HAAH params and in the signed handle record any domain can serve.
// ---- SHARED SIGNING BEGIN (pure helpers; lifted verbatim into the directory at build) ----
const b64uLong = (bytes) => { let t = ""; for (let i = 0; i < bytes.length; i += 8192) t += String.fromCharCode(...bytes.subarray(i, i + 8192)); return btoa(t).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, ""); };
const b64u = (buf) => btoa(String.fromCharCode(...new Uint8Array(buf))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
const unb64u = (s) => Uint8Array.from(atob(String(s).replace(/-/g, "+").replace(/_/g, "/") + "=".repeat((4 - (s.length % 4)) % 4)), (c) => c.charCodeAt(0));

// Canonical JSON: sorted keys, no whitespace, so both sides sign the same bytes.
function canonical(v) {
  if (v === null || typeof v !== "object") return JSON.stringify(v);
  if (Array.isArray(v)) return "[" + v.map(canonical).join(",") + "]";
  return "{" + Object.keys(v).sort().map((k) => JSON.stringify(k) + ":" + canonical(v[k])).join(",") + "}";
}

async function keyId(publicKeyB64u) {
  const h = await crypto.subtle.digest("SHA-256", unb64u(publicKeyB64u));
  return b64u(h).slice(0, 16);
}

// Every signature says which method made it, in alg beside it, and alg is inside the signed bytes. One
// method is known here and anything else is refused. sigs is where a second signature would go: it is
// left out of the signed bytes from this version on, so a portal that does not know the second method
// still checks the first.
const ALG = "Ed25519";
// The same key can be spelled more than one way, and comparing spellings would let one key pass as
// two (L3). Only the one spelling a portal writes is a key here.
const canonicalKey = (k) => { try { return b64u(unb64u(String(k))); } catch { return null; } };
async function verifyPayload(signed, pubB64u) {
  try {
    if (canonicalKey(pubB64u) !== pubB64u || signed.alg !== ALG) return false;
    const { sig, kid, sigs, ...payload } = signed;
    const key = await crypto.subtle.importKey("raw", unb64u(pubB64u), { name: "Ed25519" }, false, ["verify"]);
    return await crypto.subtle.verify({ name: "Ed25519" }, key, unb64u(sig), new TextEncoder().encode(canonical(payload)));
  } catch {
    return false;
  }
}
// ---- SHARED SIGNING END ----

// ---------------------------------------------------------------------------
// Signed links. Some AI hosts give a connector read access only: ChatGPT disables write-shaped
// tools for individual plans. So the agent drafts, and hands the person a link to their OWN portal
// that carries the draft; their browser does the write. Same rule as always, the person says yes.
//
// The link is authenticated by a MAC derived from this portal's signing key, so only something
// holding the mailbox key could have asked for it, and it expires. Nothing is stored to make one:
// minting a link is a pure read, which is exactly why a read-only connector can do it.
const LINK_MINUTES = 30;

async function linkMac(env, payload) {
  const sign = await getSigning(env);
  const key = await crypto.subtle.importKey(
    "raw", new TextEncoder().encode("mazel/link/v1:" + sign.priv.d),
    { name: "HMAC", hash: "SHA-256" }, false, ["sign"],
  );
  return b64u(await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(payload))).slice(0, 32);
}

async function signedLink(env, origin, path, obj, minutes = LINK_MINUTES) {
  const exp = Date.now() + minutes * 60000;
  const d = b64u(new TextEncoder().encode(JSON.stringify(obj)));
  return `${origin}${path}?d=${d}&e=${exp}&s=${await linkMac(env, `${path}.${d}.${exp}`)}`;
}

async function openLink(env, path, params) {
  const d = params.get("d") || "", e = Number(params.get("e") || 0), sig = params.get("s") || "";
  if (!d || !e || !sig) throw new Error("This link is incomplete. Ask your AI for a fresh one.");
  if (Date.now() > e) throw new Error(`This link expired after ${LINK_MINUTES} minutes. Ask your AI for a fresh one.`);
  if ((await linkMac(env, `${path}.${d}.${e}`)) !== sig) throw new Error("This link was not made by this portal.");
  return JSON.parse(new TextDecoder().decode(unb64u(d)));
}

const esc = (v) => String(v == null ? "" : v).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

// One page, two states: here is what your agent wrote, and one button. Never a form to fill.
function linkPage(title, bodyHtml, buttonLabel, params, extra = null, askHtml = "") {
  // A page with two different buttons needs to say which was pressed, so one extra hidden field is
  // allowed. It is part of the form, not of the signed link: the link proves who may be here, and
  // this says what they asked for once they are.
  const extraFields = extra ? Object.entries(extra).map(([k, v]) => `<input type="hidden" name="${esc(k)}" value="${esc(v)}">`).join("") : "";
  const hidden = buttonLabel
    ? `<form method="POST"><input type="hidden" name="d" value="${esc(params.get("d"))}"><input type="hidden" name="e" value="${esc(params.get("e"))}"><input type="hidden" name="s" value="${esc(params.get("s"))}">${extraFields}${askHtml}<button type="submit">${esc(buttonLabel)}</button></form>`
    : "";
  return new Response(`<!doctype html><html lang="en"><meta charset="utf-8"><title>🌀 ${esc(title)}</title>
<meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex">
${LOOK()}<main><h1>${esc(title)}</h1>${tinted(bodyHtml)}${hidden}</main></html>`,
    { status: 200, headers: { "content-type": "text/html; charset=utf-8", "cache-control": "no-store", "referrer-policy": "no-referrer" } });
}

// What every page has in its head, and the two bars a person's eye lands on: HAS first, then NEEDS. Every item
// is a half: a HAS is black with its flat side left, a NEED is yellow with its flat side right. A match is the
// two halves closed into one circle, and that circle is the sign for a match everywhere.
const LOOK = () => `<link rel="icon" type="image/png" href="/look/mark.png"><style>${LOOK_CSS}</style>`;
// The words HAS, NEED and NEEDS carry their color wherever a sentence has them. Tags, scripts and what
// somebody types in a box are left as they are.
const tinted = (h) => String(h).split(/(<h([23])>(?:HAS|NEEDS?)<\/h\2>|<(?:script|style|textarea|title|code|pre)\b[\s\S]*?<\/(?:script|style|textarea|title|code|pre)>|<[^>]*>)/).map((t, i) => (i % 3 === 2 ? "" : i % 3 ? t : t.replace(/\b(HAS|NEEDS?)\b/g, (w) => `<b class="${w === "HAS" ? "has" : "need"}">${w}</b>`))).join("");
const groupHtml = (side, sub, rows) => (rows ? `<section class="group ${side === "HAS" ? "has" : "need"}"><div class="band"><h2>${side === "HAS" ? "HAS" : "NEEDS"}</h2><p>${esc(sub)}</p></div><ul class="items">${rows}</ul></section>` : "");
const itemHas = (body, under = "", no = "", first = "") => `<li><span class="half">${esc(no)}</span><div class="what"><p>${body}</p>${under || first ? `<p class="note">${first}${first && under ? " " : ""}${esc(under)}</p>` : ""}</div></li>`;
const WHOLE = '<span class="whole" role="img" aria-label="A match"></span>';
// The NEED at the left, the HAS at the right, and the circle across the seam.
const matchHtml = (a, b) => { const half = (i, side) => `<div class="${side === "HAS" ? "has" : "need"}"><h3>${side}</h3>${i.who ? `<p class="who">${esc(i.who)}</p>` : ""}<p>${esc(i.text)}</p></div>`, need = a.side === "NEED" ? a : b; return `<div class="match">${half(need, "NEED")}${half(need === a ? b : a, "HAS")}${WHOLE}</div>`; };
const isPair = (a, b) => !!(a && b && a.text && b.text) && [a.side, b.side].sort().join() === "HAS,NEED";
const MINE = { HAS: "What you have or can do", NEED: "What you need" }, THEIRS = { HAS: "What they have or can do", NEED: "What they need" };
function lookFile(path) {
  const name = path === "/favicon.ico" ? "mark.png" : path.slice(6), f = Object.hasOwn(LOOK_FILES, name) && LOOK_FILES[name];
  return f ? new Response(Uint8Array.from(atob(f[1]), (c) => c.charCodeAt(0)), { headers: { "content-type": f[0], "cache-control": "public, max-age=31536000, immutable", "x-content-type-options": "nosniff" } }) : new Response("Not here.", { status: 404 });
}

const linkError = (message) => linkPage("This link did not work", `<p>${esc(message)}</p>`, null, null);

function draftHtml(d, sentences = null) {
  if (sentences) {
    const list = (side) => everyItem(sentences).filter((i) => i.side === side).map((i) => itemHas(esc(i.text), evidence(i), i.no)).join("");
    return `<p class="note">Your AI wrote this. Nothing is public until you press the button.</p><dl><dt>Username</dt><dd>${esc(usernameOf(d))}</dd><dt>About you</dt><dd>${esc(sentences.description)}</dd></dl>
${groupHtml("HAS", MINE.HAS, list("HAS"))}${groupHtml("NEED", MINE.NEED, list("NEED"))}<p></p>`;
  }
  const tags = (list, held) => (list || []).map((t) => `<span class="pill">${esc(t)}</span>`).join(" ") || `<span class="note">none</span>`;
  const pub = (d.need || []).filter((n) => n.visibility === "public").map((n) => n.tag);
  const heldNeeds = (d.need || []).filter((n) => n.visibility !== "public");
  return `<p class="note">Your AI wrote this. Nothing is public until you press the button.</p>
<dl>
 <dt>Username</dt><dd>${esc(usernameOf(d))}</dd>
 <dt>Persona</dt><dd>${esc(d.persona)}</dd>
 <dt>What you can offer</dt><dd>${tags(d.have)}</dd>
 <dt>What you are looking for</dt><dd>${tags(pub)}</dd>
 ${heldNeeds.length ? `<dt>Held back, never on the public card</dt><dd>${heldNeeds.map((n) => `<span class="pill">${esc(n.tag)} &middot; ${esc(n.visibility)}</span>`).join(" ")}</dd>` : ""}
</dl>`;
}

