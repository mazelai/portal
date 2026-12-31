// Which Cloudflare account a command works on. Never a guess: a name that fits nothing, or several accounts and none
// named, ends the command before it touches anything.
export function pickAccount(accounts, wanted = "") {
  const list = Array.isArray(accounts) ? accounts : [], names = () => list.map((a) => `    ${a.name}   ${a.id}`).join("\n");
  if (!list.length) return { why: "That sign-in sees no accounts." };
  if (!wanted) return list.length === 1 ? { account: list[0] } : { why: `You have ${list.length} Cloudflare accounts, so say which one. Nothing was changed.\n${names()}\n  Run this again with --account and the number of the one you mean.` };
  const hits = list.filter((a) => a.id === wanted || a.name === wanted);
  return hits.length === 1 ? { account: hits[0] } : { why: `${hits.length ? "More than one of your Cloudflare accounts is" : "None of your Cloudflare accounts is"} called "${wanted}". Nothing was changed.\n${names()}\n  Run this again with --account and the number of the one you mean.` };
}
// The account's workers.dev name, or null when it has none yet. Cloudflare's own number for "none yet" is 10007. Any other
// refusal says nothing about the name, so it ends the command: taking it for "none" would try to give the account a new one.
export const NO_NAME_YET = 10007;
export async function workersName(read) {
  let r; try { r = await read(); } catch (e) { if ((e.codes || []).includes(NO_NAME_YET)) return { name: null }; return { why: `Cloudflare did not say what this account's workers.dev name is (${e.message}), so nothing was changed. Run this again in a minute.` }; }
  return r && typeof r === "object" ? { name: r.subdomain || null } : { why: "Cloudflare did not say what this account's workers.dev name is, so nothing was changed. Run this again in a minute." };
}
