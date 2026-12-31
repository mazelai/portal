// Is this release signed with the key the owner of Mazel holds? The key is made by ssh-keygen, which is part of macOS, and
// so is the signature. This reads that signature with nothing but what every JavaScript runtime has.
//   ssh-keygen -Y sign -f KEY -n mazel-release release.json        writes release.json.sig
export const SIGNED_FOR = "mazel-release";
// The public half of that key, and where releases are. Empty until the first signed release. It is not a secret.
export const RELEASE_KEY = "ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAIAf+zz3eHsHmHTn70SAl7EMalMrmdOGlHr7JCwk7nzwQ", RELEASES = "https://raw.githubusercontent.com/mazelai/portal";
const enc = new TextEncoder(), dec = new TextDecoder();
const bytes = (b64) => Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
const glue = (...l) => { const out = new Uint8Array(l.reduce((n, x) => n + x.length, 0)); let at = 0; for (const x of l) { out.set(x, at); at += x.length; } return out; };
const long = (b) => { const n = new Uint8Array(4); new DataView(n.buffer).setUint32(0, b.length); return glue(n, b); };
const reader = (b) => { let at = 0; const v = new DataView(b.buffer, b.byteOffset, b.length); return { u32: () => { const n = v.getUint32(at); at += 4; return n; }, skip: (n) => { at += n; }, next() { const n = this.u32(); if (at + n > b.length) throw new Error("short"); at += n; return b.subarray(at - n, at); }, over: () => at === b.length }; };
// "ssh-ed25519 AAAA... name", as ssh-keygen writes it. The last 32 bytes are the key itself.
const keyOf = (line) => { const r = reader(bytes(String(line).trim().split(/\s+/)[1] || "")); if (dec.decode(r.next()) !== "ssh-ed25519") throw new Error("not an ed25519 key"); const k = r.next(); if (k.length !== 32 || !r.over()) throw new Error("not an ed25519 key"); return k; };
export const sha256 = async (data) => [...new Uint8Array(await crypto.subtle.digest("SHA-256", typeof data === "string" ? enc.encode(data) : data))].map((b) => b.toString(16).padStart(2, "0")).join("");
export async function isSigned(file, sig, publicKey) {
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
export function releaseOf(file) {
  let r; try { r = JSON.parse(file); } catch { return null; }
  const ok = r && r.v === 1 && /^\d+\.\d+\.\d+$/.test(r.version) && /^\d{4}-\d{2}-\d{2}$/.test(r.date) && [r.sha256, r.mazel_mjs].every((x) => /^[0-9a-f]{64}$/.test(x)) && Array.isArray(r.new) && r.new.length <= 20 && r.new.every((x) => typeof x === "string" && x.trim() && x.length <= 300);
  return ok ? { version: r.version, date: r.date, sha256: r.sha256, mazel_mjs: r.mazel_mjs, new: r.new } : null;
}
export const newer = (a, b) => { const n = (v) => String(v || "0").split(".").map((x) => parseInt(x, 10) || 0), x = n(a), y = n(b); for (let i = 0; i < 3; i++) if ((x[i] || 0) !== (y[i] || 0)) return (x[i] || 0) > (y[i] || 0); return false; };
