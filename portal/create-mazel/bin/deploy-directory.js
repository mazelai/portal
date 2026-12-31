#!/usr/bin/env node
// deploy-directory: put the Mazel directory on a Cloudflare account in one command. Same token rules as
// create-mazel (typed hidden, stays on this machine, goes only to api.cloudflare.com).
// Creates the Worker "directory" with its table, deploys, enables workers.dev, verifies. Run again to update.
//   --name NAME     another name for the Worker
//   --account NAME  which account, when the token opens more than one
//   --pages NAME    also a Pages project of that name in front of it. A web address of your own can point at a Pages
//                   project with one DNS record at any DNS company; at a Worker it can only when Cloudflare runs the DNS.
//   --copy FILE     no deploy: writes everything the directory holds to FILE, to open it on another machine (directory.mjs load)
// A directory from before 2026-12-25 kept its things in a KV namespace. If there is one it stays bound, and the directory takes
// over what is in it. The word for all of this was "relay" until then, so that store has it in its title, and the
// Worker is updated in place with --name relay.
import { stdin, stdout, argv, env, exit } from "node:process";
import { readFileSync, writeFileSync } from "node:fs";
import { randomBytes } from "node:crypto";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { pickAccount, workersName } from "../lib/account.js";

const HERE = dirname(fileURLToPath(import.meta.url));
const CODE = join(HERE, "..", "worker", "directory.js");
const API = env.MAZEL_API_BASE || "https://api.cloudflare.com/client/v4";
const opt = (n, d) => { const i = argv.indexOf(`--${n}`); return i > -1 && argv[i + 1] ? argv[i + 1] : d; };
const NAME = opt("name", "directory"), PAGES = opt("pages", ""), COPY = opt("copy", "");
const say = (s = "") => stdout.write(s + "\n");
const die = (s) => { say("\n✗ " + s); exit(1); };

const askHidden = (q) => new Promise((resolve) => {
  stdout.write(q);
  const wasRaw = stdin.isRaw;
  if (stdin.isTTY) stdin.setRawMode(true);
  stdin.resume();
  let buf = "";
  const onData = (ch) => {
    for (const k of ch.toString("utf8")) {
      if (k === "\r" || k === "\n") { stdin.removeListener("data", onData); if (stdin.isTTY) stdin.setRawMode(!!wasRaw); stdin.pause(); stdout.write("\n"); return resolve(buf.trim()); }
      if (k === "") { stdout.write("\n"); exit(1); }
      if (k === "" || k === "\b") buf = buf.slice(0, -1); else buf += k;
    }
  };
  stdin.on("data", onData);
});

async function cf(token, path, init = {}) {
  const res = await fetch(API + path, { ...init, headers: { authorization: `Bearer ${token}`, ...(init.headers || {}) } });
  const body = await res.json().catch(() => ({ success: false, errors: [{ message: `HTTP ${res.status}` }] }));
  if (!body.success) throw Object.assign(new Error((body.errors || []).map((e) => e.message).join("; ") || `HTTP ${res.status}`), { codes: (body.errors || []).map((e) => Number(e.code)) });
  return body.result;
}

say("\n  Mazel directory. It is a cache: deleting it loses nothing any portal doesn't hold.\n");
const token = env.CLOUDFLARE_API_TOKEN || (await askHidden("  Cloudflare API token for the hosting account (hidden): "));
const { account, why } = pickAccount(await cf(token, "/accounts").catch((e) => die(`token rejected: ${e.message}`)), opt("account", ""));
if (!account) die(why);
const acc = account.id;
say(`  Account: ${account.name}`);

const { name: sub, why: noSub } = await workersName(() => cf(token, `/accounts/${acc}/workers/subdomain`)); if (noSub) die(noSub);
if (!sub) die("This account has no workers.dev name yet; run create-mazel once on it first.");

const url = `https://${NAME}.${sub}.workers.dev`, at = `/accounts/${acc}/workers/scripts/${NAME}`, asJson = (method, body) => ({ method, headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

if (COPY) {
  // A key for this one copy. It is set, used, and taken away again whatever happens in between.
  const key = randomBytes(32).toString("hex"); let text = null;
  try {
    await cf(token, `${at}/secrets`, asJson("PUT", { name: "COPY_KEY", text: key, type: "secret_text" }));
    for (let i = 0; i < 20 && text === null; i++) { const r = await fetch(`${url}/copy`, { headers: { authorization: `Bearer ${key}` } }).catch(() => null); if (r && r.ok) text = await r.text(); else await wait(1500); }
  } catch (e) { say(`  ${e.message}`); } finally { await cf(token, `${at}/secrets/COPY_KEY`, { method: "DELETE" }).catch((e) => say(`  The key for the copy could not be taken away (${e.message}). Remove COPY_KEY from the Worker "${NAME}" in Cloudflare.`)); }
  if (text === null) die("The directory gave no copy. Nothing was written.");
  writeFileSync(COPY, text, { mode: 0o600, flag: "wx" });
  say(`  Written: ${COPY}, ${text.split("\n").length - 1} lines. It holds the directory's private key: keep it to yourself.\n`); exit(0);
}

const old = (await cf(token, `/accounts/${acc}/storage/kv/namespaces?per_page=100`)).find((n) => n.title === `${NAME}-RELAY`);
if (old) say("  The store from before the table was found, and stays bound.");
const metadata = { main_module: "index.js", compatibility_date: "2026-01-01", migrations: { new_tag: "table-v1", new_sqlite_classes: ["Directory"] },
  bindings: [{ type: "durable_object_namespace", name: "TABLE", class_name: "Directory" }, ...(old ? [{ type: "kv_namespace", name: "OLD_STORE", namespace_id: old.id }] : [])] };
const upload = (meta) => {
  const form = new FormData();
  form.set("metadata", new Blob([JSON.stringify(meta)], { type: "application/json" }));
  form.set("index.js", new Blob([readFileSync(CODE, "utf8")], { type: "application/javascript+module" }), "index.js");
  return cf(token, at, { method: "PUT", body: form });
};
// The second time the table is there already, and Cloudflare refuses to be told about it again.
await upload(metadata).catch((e) => { if (!/migration/i.test(e.message)) throw e; const { migrations, ...rest } = metadata; return upload(rest); }).catch((e) => die(`deploy failed: ${e.message}`));
await cf(token, `${at}/subdomain`, asJson("POST", { enabled: true })).catch(() => {});

const answers = async (where) => {
  for (let i = 0; i < 60; i++) { try { const r = await fetch(`${where}/.well-known/directory.json`); if (r.ok) return await r.json(); } catch { /* not yet */ } await wait(1500); }
  return null;
};
say(`  Deployed: ${url}`);
const info = await answers(url);
say(info ? `  Verified: directory ${info.version}, key ${info.keyId}.` : `  Not answering yet at ${url}; new names can take a minute.`);

if (PAGES) {
  // The Pages project holds nothing. It hands every request to the Worker, so both addresses are one directory.
  const project = `/accounts/${acc}/pages/projects/${PAGES}`, config = { compatibility_date: "2026-01-01", services: { DIRECTORY: { service: NAME, environment: "production" } } };
  if (await cf(token, project).then(() => true, () => false)) await cf(token, project, asJson("PATCH", { deployment_configs: { production: config } })).catch((e) => die(`Pages: ${e.message}`));
  else await cf(token, `/accounts/${acc}/pages/projects`, asJson("POST", { name: PAGES, production_branch: "main", deployment_configs: { production: config, preview: config } })).catch((e) => die(`Pages: ${e.message}`));
  const form = new FormData();
  form.set("manifest", "{}"); form.set("branch", "main");
  form.set("_worker.js", new Blob(["export default { fetch: (request, env) => env.DIRECTORY.fetch(request) };\n"], { type: "application/javascript" }), "_worker.js");
  await cf(token, `${project}/deployments`, { method: "POST", body: form }).catch((e) => die(`Pages: ${e.message}`));
  const front = `https://${(await cf(token, project)).subdomain}`, same = await answers(front);
  say(same && info && same.publicKey === info.publicKey ? `  Verified: ${front} is the same directory.\n  For an address of your own: add it to the project in Cloudflare (Pages, ${PAGES}, Custom domains), and then a CNAME record for it to ${front.slice(8)}.` : `  ${front} is not answering as this directory yet.`);
}
say("");
