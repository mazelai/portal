// The setup program an always-on agent runs on its own computer when its person says "set up my Mazel".
// Three commands, each done in under a minute, so an agent whose commands are cut short can still finish:
//   npx create-mazel --card card.json            checks the card. Makes nothing.
//   npx create-mazel --card card.json --agree    opens a portal and gives the page where the person claims it
//   npx create-mazel --claim                     says whether it is claimed (--save still works), and then where the private link is
// Nothing Mazel hosts is asked for anything. It speaks to Cloudflare and to the new portal.
import { readFileSync, writeFileSync, mkdirSync, rmSync, chmodSync } from "node:fs";
import { createHash } from "node:crypto";
import { homedir } from "node:os";
import { join } from "node:path";
import { openPortal, plainWhy, puzzle, isKept, boxed } from "./open.js";
import { makeCheck } from "./check.js";
import { AT_MAZEL, usernameOf, usernameProblem } from "./names.js";

const sha = (v) => createHash("sha256").update(v).digest();
export function solve({ seed, k, g }) {
  if (k * g > 64000000) throw new Error("Cloudflare is busy. Try again in a minute.");
  let h = sha(Buffer.from(seed, "base64url")); const c = [h];
  for (let s = 0; s < k; s++) { for (let i = 0; i < g; i++) h = sha(h); c.push(h); }
  return Buffer.concat(c).toString("base64");
}

const SHAPE = `{"username":"lea${AT_MAZEL}","persona":"Two plain sentences.","names":{"Postgres":"tool"},"their_words":{"Postgres":9,"runbook":4},"items":[
  {"side":"HAS","text":"Can move a large Postgres database with little downtime: moved 2 TB in nine minutes.","from":"notes","seen":"2026-12","where":"the runbook"},
  {"side":"NEED","text":"Looking for someone who has run a team of two through a security audit.","from":"said","seen":"2026-12-18","where":"chat about the audit","asked":"who do we know that has been through an audit?","closing":"none"}]}`;

export async function setup({ card: file, agree, keep, directory = "none", minutes = "", dir = process.env.MAZEL_DIR || join(homedir(), ".mazel"), seconds = 45, steady, say, worker, mod }) {
  const at = join(dir, "cloudflare-portal.json");
  const read = () => { try { return JSON.parse(readFileSync(at, "utf8")); } catch { return null; } };
  const write = (o) => { mkdirSync(dir, { recursive: true, mode: 0o700 }); writeFileSync(at, JSON.stringify(o, null, 1), { mode: 0o600 }); chmodSync(at, 0o600); };
  const left = (o) => Math.floor((Date.parse(o.keep_until) - Date.now()) / 60000);
  const connect = (o) => { say(`  Connect to it now: add an MCP server called mazel to your own settings. Its address is "link" in\n  ${at}\n  That address opens everything in the portal. Never put it in a chat, a log or a mail.\n\n  Then start again and call the mazel tools. Tell your person their card is at ${o.card}`); };

  if (keep) {
    const o = read(); if (!o) { say("  There is no portal waiting on this computer. Start with --card."); return 1; }
    // Claimed is not yet open to everybody: Cloudflare's human check can stay on the address for a moment.
    const from = Date.now(), opened = async (p) => { for (let told = false; await boxed(p.card); told = true) { if (Date.now() - from >= seconds * 1000) { say("  It is claimed. Cloudflare still shows its human check there. Run --claim again in a minute."); return 2; } if (!told) say("  Almost ready. Checking again."); await new Promise((r) => setTimeout(r, 3000)); } const s = Math.round((Date.now() - from) / 1000); if (s > 2) say(`  It opened after ${s} seconds.\n`); connect(p); return 0; };
    if (!o.waiting) { say("  It is claimed.\n"); return opened(o); }
    for (const end = Date.now() + seconds * 1000; ;) {
      const k = await isKept(o.waiting, o.card).catch(() => ({ kept: false, gone: false }));
      if (k.kept) { const { waiting, keep: page, keep_until, ...rest } = o; write(rest); say(`  Claimed. The portal is on your person's own Cloudflare account now.\n`); return opened(rest); }
      if (k.gone) { rmSync(at, { force: true }); say("  It was not claimed within 60 minutes, so Cloudflare deleted it. Nothing of it is left. Run --card again with --agree."); return 1; }
      if (Date.now() >= end) { if (left(o) < 0) { say("  The 60 minutes are over, and Cloudflare does not say yet whether it was claimed. Run --claim again in a few minutes."); return 2; } say(`  Not claimed yet. ${left(o)} minutes left. Your person opens this page, signs in to Cloudflare or makes a free account, and presses Claim there:\n\n    ${o.keep}\n\n  Then run --claim again.`); return 2; }
      await new Promise((r) => setTimeout(r, 5000));
    }
  }

  let card; try { card = JSON.parse(readFileSync(file, "utf8")); } catch (e) { say(`  ${file} can not be read as a card (${e.code || "it is not JSON"}). It looks like this:\n\n${SHAPE}`); return 1; }
  if (!card || !Array.isArray(card.items) || !card.items.length) { say(`  There is no card in ${file}. It looks like this:\n\n${SHAPE}`); return 1; }
  if (card.username !== undefined) { const { username, ...rest } = card; card = { ...rest, handle: rest.handle === undefined ? username : rest.handle }; }
  const badName = usernameProblem(card.handle); if (badName) { say(`  ${badName} Ask your person for another.`); return 1; }
  const seen = await makeCheck(mod, { DIRECTORY_URL: directory })(card);
  if (seen.refused) { say(`  The portal can not take this card: ${seen.refused}`); return 1; }
  if (seen.handle_taken) { say(`  ${usernameOf(card)} is somebody else's already. Ask your person for another.`); return 1; }
  const with_ = card.items.map((x, i) => ({ ...seen.items[i], x })), on = with_.filter((r) => r.state === "on"), off = with_.filter((r) => r.state !== "on");
  const line = (r) => `    ${String(r.x.side).toUpperCase().startsWith("NEED") ? "NEED" : "HAS "}  ${r.x.text}`;
  if (!agree) {
    say(`  Checked. Nothing is made yet.\n\n  Goes on the card of ${usernameOf(card)}:\n${on.map(line).join("\n") || "    nothing"}`);
    if (off.length) say(`\n  Left out:\n${off.map((r) => { const n = (String(r.why).match(/names "([^"]+)"/) || [])[1]; return `${line(r)}\n          ${n ? `Say what ${n} is under "names": own, company, tool, place, public or word. If it is somebody else's name, number or address, leave it out.` : plainWhy(r.why)}`; }).join("\n")}\n\n  Fix those from what your person really said, or leave them out.`);
    say(`\n  Next, show your person every line and ask both questions:\n    1. "Is this card right? Anybody can read it."\n    2. "Your portal runs on Cloudflare. Do you accept its terms? https://www.cloudflare.com/terms/ and https://www.cloudflare.com/privacypolicy/"\n  When they said yes to both, run the same command with --agree.`);
    return on.length ? 0 : 1;
  }
  if (!on.length) { say("  No line on this card can go up. Run it without --agree to see why."); return 1; }
  const before = read();
  if (before && !before.waiting) { say(`  This computer already set up a portal: ${before.card}\n  Nothing was made. To set up another, move ${at} away first.`); return 1; }
  if (before && left(before) >= 0) { say(`  A portal is already waiting to be claimed, ${left(before)} minutes left. Nothing was made. Your person opens:\n\n    ${before.keep}`); return 2; }
  const p = await puzzle();
  const r = await openPortal({ DIRECTORY_URL: directory, TIMER_MINUTES: minutes, STEADY_MS: steady }, readFileSync(worker, "utf8"), { terms: true, challengeToken: p.challengeToken, checkpoints: solve(p), card: { ...card, items: on.map((o) => o.x) } }, (o) => o, true);
  if (r.refused) { say(`  The portal did not take the card: ${r.refused}`); return 1; }
  write({ username: usernameOf(card), portal: r.portal, card: r.card, link: r.link, keep: r.keep, keep_until: r.keep_until, waiting: r.seal });
  say(`  The portal is open, with ${r.on} lines on the card. Its address comes after it is claimed: until then it\n  does not open for other people or their AIs.\n\n  It is not your person's yet, and Cloudflare deletes it in 60 minutes. Send them this, and only them:\n\n    ${r.keep}\n\n  They sign in to Cloudflare, or make a free account, and press Claim there. Cloudflare then says\n  "Your site is live" and offers more things to set up. They change nothing there.\n\n  Then run: npx create-mazel --claim`);
  return 0;
}
