// The portal's part for Cloudflare: a new version goes in by itself, is tried beside the old one, and goes back when it is not well.
// ---- the portal changes its own code ----------------------------------------------------------------
// It happens in two places, because the switch to a new version starts the part that keeps the data anew:
//   the object (01-storage.js)   checks who signed the release, puts it in beside the old one, tries it, and hands over
//   the plain program            switches, looks for twenty seconds, and goes back when the new version is not well. Cloudflare
//                                may need all of that to start the object anew, so a version that is well so far gets a second look
// When the program is ended halfway, the object's alarm is the second one to look, in the new version, and goes back too.
// So an old version and a new one talk to each other here. What they say has to stay the same from one version to the next:
// /own/check with this portal's own mark, /own/switch (and ?look=2, asked of the new version), and the job kept under update:job.
const UPDATE_JOB = "update:job", UPDATE_AT = "https://start.mazel.ai/update", LOOK_MS = 22000, NOBODY_MS = 60000, TIMER_BROKE = "broke";
const nap = (ms) => new Promise((r) => setTimeout(r, ms));
async function toCloudflare(env, path, init = {}) {
  const p = permissionIn(env); if (!p) throw Object.assign(new Error("no permission"), { status: 401 });
  const r = await callOut(env, `https://api.cloudflare.com/client/v4/accounts/${p.account}/workers/scripts/${p.name}${path}`, { ...init, headers: { authorization: `Bearer ${p.token}`, ...(init.headers || {}) }, signal: AbortSignal.timeout(25000) });
  const j = await r.json().catch(() => ({})); if (!r.ok || j.success !== true) throw Object.assign(new Error(`Cloudflare: ${init.method || "GET"} ${path} ${r.status} ${(j.errors || []).map((x) => x.code).join()}`), { status: r.status });
  return j.result;
}
const putOn = (env, ...v) => toCloudflare(env, "/deployments", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ strategy: "percentage", versions: v.map(([version_id, percentage]) => ({ version_id, percentage })) }) });
// What this portal answers from outside. With a version's id Cloudflare answers with that version, which nobody else gets yet.
async function lookAtMe(env, origin, id = null, cardToo = true) {
  const headers = { accept: "application/json", "cache-control": "no-cache", ...(id ? { "cloudflare-workers-version-overrides": `${permissionIn(env).name}="${id}"` } : {}) };
  const ask = async (path, init) => { try { const r = await callOut(env, origin + path, { redirect: "manual", signal: AbortSignal.timeout(6000), ...init, headers: { ...headers, ...(init.headers || {}) } }); return { s: r.status, j: await r.json().catch(() => null) }; } catch { return { s: 0, j: null }; } };
  const [c, k] = await Promise.all([cardToo ? ask("/card", {}) : null, ask("/own/check", { method: "POST", headers: { "x-mazel-check": await checkMark(env) } })]), x = c && c.j && (((c.j.capabilities || {}).extensions || [])[0] || {}).params;
  return { broken: (!!c && c.s !== 200) || k.s !== 200, version: k.j && k.j.version, card: c && c.j ? c.j.version : null, who: c && c.j ? `${c.j.name} ${(x && x.publicKey) || ""}` : null, ok: !!(k.j && k.j.ok), storage: k.j && k.j.storage, timer: k.j && k.j.timer };
}
// Broken is something it said or did not answer. A new version nobody sees yet, or a storage that is not there yet, is only slow.
const isBroken = (x, v, who) => x.broken || (x.version === v && !x.ok) || (x.who !== null && x.who !== who) || x.timer === TIMER_BROKE;
const isWell = (x, v, who) => !x.broken && x.ok && x.version === v && (x.who === null || (x.card === v && x.who === who));

// ---- in the object. Its own storage is reached by hand, as the timer does.
const jobIn = (o) => { const r = [...o.sql.exec("SELECT v, exp FROM kv WHERE k = ?", UPDATE_JOB)][0]; try { return r ? JSON.parse(r.v) : null; } catch { return null; } };
const setIn = (o, k, v) => (v == null ? o.sql.exec("DELETE FROM kv WHERE k = ?", k) : o.sql.exec("INSERT INTO kv (k, v, exp) VALUES (?, ?, ?) ON CONFLICT(k) DO UPDATE SET v = excluded.v, exp = excluded.exp", k, String(v), null));
const keepJob = (o, job) => setIn(o, UPDATE_JOB, job && JSON.stringify(job));
const nextTimer = (o) => (o.env.TIMER === "object" ? o.state.storage.setAlarm(Date.now() + timerEvery(o.env)) : o.state.storage.deleteAlarm());
// worked: true, false when the version broke something and is not to be tried again, null when the reason was somewhere else or
// Cloudflare was slow. After null the portal tries it again the next day, at its own turn, for as long as there is nothing newer.
async function endJob(o, job, worked) {
  if (worked) { setIn(o, UPDATED, JSON.stringify({ at: Date.now(), version: job.version, new: job.new })); setIn(o, UPDATE_OFF, null); }
  if (worked === false) setIn(o, UPDATE_FAILED, job.version);
  keepJob(o, null); await nextTimer(o);
}
async function updateOp(o, q) {
  const job = jobIn(o), now = Date.now();
  if (q.do === "start") { if (job) return { ok: false }; keepJob(o, { state: "new", file: q.file, tries: 0 }); await o.state.storage.setAlarm(now + 1000); return { ok: true }; }
  if (!job || !job.id || (!["take", "look"].includes(q.do) && q.id !== job.id)) return { ok: false };
  if (q.do === "take") { if (job.state !== "handed") return { ok: false }; keepJob(o, { ...job, state: "switched" }); return { ok: true, job: { old: job.old, id: job.id, version: job.version, who: job.who } }; }
  if (q.do === "look") return { ok: true, job: { old: job.old, id: job.id, version: job.version, who: job.who } };
  // The new version's timer runs once now, so that a version that breaks it is found while the old one can still go back.
  if (q.do === "timer") { keepJob(o, { ...job, state: "timer" }); await o.state.storage.setAlarm(now); return { ok: true }; }
  if (q.do === "end") { await endJob(o, job, q.worked); return { ok: true }; }
  return { ok: false };
}
// The alarm rang. True when it was for an update, and then the timer does not run this time.
async function updateAlarm(o, env) {
  const job = jobIn(o); if (!job) return false;
  const origin = env.PORTAL_ORIGIN || (await env.MAILBOX.get("config:origin")) || "";
  await o.state.storage.setAlarm(Date.now() + NOBODY_MS);          // whatever ends this halfway, it is looked at again
  try {
    if (job.state === "new") await tryNew(o, env, job, origin);
    else if (job.state === "timer") { await runPulse(env, origin, "check"); if (jobIn(o)) keepJob(o, { ...job, state: "switched", ran: PORTAL_VERSION }); }
    else {
      let good = false, broken = job.ran === TIMER_BROKE; for (let i = 0; i < 4 && !good && job.ran !== TIMER_BROKE; i++) { if (i) await nap(2000); const x = await lookAtMe(env, origin); good = isWell(x, job.version, job.who) && x.storage === job.version; broken = isBroken(x, job.version, job.who); }
      if (!good) await putOn(env, [job.old, 100]);
      await endJob(o, job, good || (broken ? false : null));
    }
  } catch (e) { console.error("update:", e && e.message); const left = jobIn(o); if (left && left.state === "new") await endJob(o, left, null); else if (left && left.state === "timer") keepJob(o, { ...left, state: "switched", ran: TIMER_BROKE }); }
  return true;
}
async function tryNew(o, env, job, origin) {
  const r = SIGNED.releaseOf(job.file), stop = (why, worked = null) => { console.log("update:", why); return endJob(o, { ...job, version: r ? r.version : "" }, worked); };
  if (job.tries >= 3) return stop("tried three times"); keepJob(o, { ...job, tries: job.tries + 1 });
  if (!r || !newerCode(r.version, PORTAL_VERSION) || !permissionIn(env)) return stop("nothing to do");
  // The signature and the code come from that version's own tag, which does not change.
  const get = async (path, maxBytes) => { const a = await callOut(env, `${SIGNED.RELEASES}/v${r.version}/${path}`, { maxBytes, signal: AbortSignal.timeout(25000) }); return a.status === 200 ? a.text() : null; };
  const sig = await get("release.json.sig", MAX_CARD_BYTES); if (sig === null) return stop("no signature to read");
  if (!(await SIGNED.isSigned(job.file, sig, SIGNED.RELEASE_KEY))) return stop("not signed by Mazel, left alone");
  const code = await get("portal/create-mazel/worker/index.js", CODE_MAX); if (code === null) return stop("no code to read");
  if ((await SIGNED.sha256(code)) !== r.sha256) return stop("not the code that was signed, left alone");
  let set, on; try { set = await toCloudflare(env, "/settings"); on = ((await toCloudflare(env, "/deployments")).deployments || [])[0]; } catch (e) { if ([401, 403].includes(e.status)) setIn(o, UPDATE_OFF, await permissionMark(env)); return stop(e.message); }
  const old = on && [...on.versions].sort((a, b) => b.percentage - a.percentage)[0].version_id; if (!old) return stop("no version is on");
  // Every setting and secret is carried over by name.
  const form = new FormData(), flags = set.compatibility_flags || [];
  form.set("metadata", new Blob([JSON.stringify({ main_module: "index.js", compatibility_date: set.compatibility_date || "2026-01-01", compatibility_flags: flags.includes(OWN_ADDRESS) ? flags : [...flags, OWN_ADDRESS], bindings: (set.bindings || []).map((b) => ({ type: "inherit", name: b.name })), annotations: { "workers/message": `Mazel ${r.version}` } })], { type: "application/json" }));
  form.set("index.js", new Blob([code], { type: "application/javascript+module" }), "index.js");
  let id; try { id = (await toCloudflare(env, "/versions", { method: "POST", body: form })).id; } catch (e) { return stop(e.message, e.status === 400 ? false : null); }
  const before = await lookAtMe(env, origin); if (before.who === null || before.broken) return stop("this portal cannot see itself");
  await putOn(env, [old, 100], [id, 0]);
  // Cloudflare may need more than ten seconds before it shows the new version to anybody. Eight broken looks one after the other are enough.
  let good = false, bad = 0; for (const end = Date.now() + 2 * LOOK_MS; !good && bad < 8 && Date.now() < end;) { const x = await lookAtMe(env, origin, id); good = isWell(x, r.version, before.who); bad = isBroken(x, r.version, before.who) ? bad + 1 : 0; if (!good) await nap(1500); }
  if (!good) { await putOn(env, [old, 100]); return bad >= 8 ? stop("the new version does not work here, and nobody got it", false) : stop("Cloudflare did not show the new version in time, and nobody got it"); }
  keepJob(o, { state: "handed", old, id, version: r.version, new: r.new, who: before.who }); await o.state.storage.setAlarm(Date.now() + NOBODY_MS);
  const h = await callOut(env, `${origin}/own/switch`, { method: "POST", redirect: "manual", headers: { "x-mazel-check": await checkMark(env) }, signal: AbortSignal.timeout(8000) }).catch(() => null);
  if (!h || h.status !== 202) { const now = jobIn(o); if (now && now.state === "handed") { await putOn(env, [old, 100]); return stop("nobody was there to switch"); } }
}
const OWN_ADDRESS = "global_fetch_strictly_public";              // Cloudflare's name for: a Worker may open its own web address

// ---- in the plain program
async function switchOver(outer, origin, later, again = false) {
  const env = { ...outer, CALLS: undefined }, took = await env.MAILBOX.update({ do: again ? "look" : "take" }); if (!took.ok) return json({ error: "no" }, 409);
  later(watchSwitch(env, origin, took.job, again).catch((e) => console.error("update:", e && e.message)));
  return new Response(null, { status: 202 });
}
async function watchSwitch(env, origin, job, again) {
  const tell = async (q) => { for (let i = 0; i < 4; i++) { try { if ((await env.MAILBOX.update({ ...q, id: job.id })).ok) return true; } catch { /* the object is starting anew */ } await nap(700); } return false; };
  const back = async () => { for (let i = 0; i < 3; i++) { try { await putOn(env, [job.old, 100]); return true; } catch { await nap(700); } } return false; };
  if (!again) try { await putOn(env, [job.id, 100]); } catch { return (await back()) && tell({ do: "end", worked: null }); }
  // Two good looks one after the other, and then its timer has to run. Four bad ones, or no end to it, and the old version is back.
  const until = Date.now() + LOOK_MS; let well = 0, bad = 0, asked = 0, good = false;
  while (!good && bad < 4 && Date.now() < until) {
    await nap(1500); const x = await lookAtMe(env, origin, null, !asked), fine = isWell(x, job.version, job.who) && x.storage === job.version;
    bad = isBroken(x, job.version, job.who) ? bad + 1 : 0; well = fine ? well + 1 : 0;
    if (asked) good = fine && x.timer === job.version; else if (well >= 2) asked = (await tell({ do: "timer" })) ? Date.now() : 0;
  }
  // Four bad looks, or a timer that had its time and did not run: this version broke something. Anything else is only slow.
  const broke = bad >= 4 || (again && !good && asked > 0 && Date.now() - asked > LOOK_MS / 3);
  // Only the time ran out: the new version looks for as long again, with a time of its own. It is asked once.
  if (!good && !again && !broke) { const h = await callOut(env, `${origin}/own/switch?look=2`, { method: "POST", redirect: "manual", headers: { "x-mazel-check": await checkMark(env) }, signal: AbortSignal.timeout(4000) }).catch(() => null); if (h && h.status === 202) return true; }
  // When Cloudflare does not answer, nothing is called finished: the object looks again in a minute, and goes back then.
  if (!good && !(await back())) return false;
  return tell({ do: "end", worked: good || (broke ? false : null) });
}

// The permission to change this one portal: the account, the portal's name there, and the permission itself. It is a secret of the
// portal in its owner's own account. It is in no storage, so it is in no backup, and nothing here ever shows it.
const permissionIn = (env) => { const m = String(env.UPDATE_PERMISSION || "").match(/^([0-9a-f]{32})\/([\w-]{1,63})\/([\w.-]{20,300})$/); return m && inObject(env) ? { account: m[1], name: m[2], token: m[3] } : null; };
Object.assign(HOST, {
  mayUpdate: (env) => !!permissionIn(env),
  updateMark: async (env) => (await SIGNED.sha256(`mazel/update/v1:${env.UPDATE_PERMISSION || ""}`)).slice(0, 16),
  startUpdate: (env, file) => env.MAILBOX.update({ do: "start", file }),
  updatePage: (env, origin) => `${UPDATE_AT}#${env.PORTAL_ORIGIN || origin}`,
  timerRan: async (env) => ((await getObj(env, UPDATE_JOB)) || {}).ran || "",
});
