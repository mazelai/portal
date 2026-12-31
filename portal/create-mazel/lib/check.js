// The portal's own checks, run on a card before any account is made, so the person sees which lines
// would be left out and why while they can still edit them. It is the real portal code, in memory,
// with no directory: nothing leaves this computer. Whether a name is taken is asked of the directory.
import { NAME, READ } from "./open.js";
import { mazelName } from "./names.js";

export function makeCheck(mod, env) {
  const { default: portal, Portal } = mod;
  return async function check(card) { try { return await looked(card); } finally { portal.forget?.(); } };
  async function looked(card) {
    const rows = new Map(), sql = { exec(q, ...a) { const s = q.replace(/\s+/g, " ").trim(); if (s.startsWith("CREATE")) return []; if (s.startsWith("INSERT")) { rows.set(a[0], { v: a[1], exp: a[2] }); return []; } if (s.startsWith("DELETE")) { rows.delete(a[0]); return []; }
      if (/WHERE k = \?/.test(s)) { const r = rows.get(a[0]); return r ? [{ v: r.v, exp: r.exp }] : []; } return [...rows].filter(([k]) => k >= a[0] && k < a[1]).map(([k, r]) => ({ k, v: r.v, exp: r.exp })); } };
    const object = new Portal({ storage: { sql } }, {}), token = "c".repeat(64), origin = "https://check.invalid";
    const penv = { STORE: "do", DIRECTORY_URL: "none", INBOX_TOKEN: token, PORTAL_ORIGIN: origin, PORTAL: { idFromName: () => 1, get: () => ({ fetch: (u, i) => object.fetch(new Request(u, i)) }) }, MAILBOX: { get: async () => null, put: async () => {}, delete: async () => {}, list: async () => ({ keys: [] }) } };
    const r = await portal.fetch(new Request(`${origin}/mcp`, { method: "POST", headers: { "content-type": "application/json", authorization: `Bearer ${token}` }, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name: "write_card", arguments: { reached: READ, ...card, read_everything: true } } }) }), penv);
    const said = (await r.json()).result.content[0].text;
    let out; try { out = JSON.parse(said); } catch { return { refused: said.slice(0, 400) }; }
    // The number each line will have on the portal, which is the one a person says to their AI: "remove 3".
    let nos = new Map(); try { const m = await portal.fetch(new Request(`${origin}/mcp`, { method: "POST", headers: { "content-type": "application/json", authorization: `Bearer ${token}` }, body: JSON.stringify({ jsonrpc: "2.0", id: 2, method: "tools/call", params: { name: "my_card", arguments: {} } }) }), penv); nos = new Map(JSON.parse((await m.json()).result.content[0].text).numbered.map((x) => [`${x.side} ${x.text}`, x.no])); } catch { /* the lines are shown in the order they came */ }
    const items = card.items.map((it) => {
      const off = (out.not_written || []).find((x) => x.text === it.text);
      const no = nos.get(`${String(it.side).toUpperCase().startsWith("NEED") ? "NEED" : "HAS"} ${it.text}`), n = no ? { no } : {};
      return off ? { state: "off", why: off.why } : { state: "on", ...n };
    });
    return { items, handle_taken: await taken(card.handle) };
  }
  async function taken(handle) {
    const directory = String(env.DIRECTORY_URL || "").trim(), name = mazelName(handle);
    if (!name || !/^[a-z0-9._-]+$/.test(name) || !directory || /^(none|off|no|false)$/i.test(directory)) return false;
    try { const r = await fetch(`${directory}/.well-known/mazel/${name}.json`, { headers: { ...NAME, accept: "application/json" } }); return r.status === 200; } catch { return false; }
  }
}
