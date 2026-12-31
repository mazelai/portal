// The welcome conversation, from Mazel: the first one in every Mazel inbox. It is there for good.
// It is kept in the program and not in the storage, so there is nothing to delete, close, block or let run out, and a backup,
// a move and an update can not lose it. The storage has two things about it: when its owner first opened it, and what
// they wrote back.
const WELCOME = "welcome", OPENED = "config:welcome", WROTE = "welcome:";
const isWelcome = (id) => String(id || "").trim().toLowerCase() === WELCOME;
const welcomeOpened = async (env) => !!(await env.MAILBOX.get(OPENED));
const welcomeSince = async (env) => (await env.MAILBOX.get("config:claimed")) || (await env.MAILBOX.get("config:opened")) || "";
const SAY_THESE = ["show my mazel card", "mazel, I need ...", "check my mazel", "mazel, brain dump"];
const forLater = (env) => [...(ringOffer(env) ? [["i.ring", "/inbox#ring"]] : []), ["own.copy", "/#copy"], ["own.backup.go", "/own/backup"], ["own.link.new", "/own/link"], ["hello.docs", DOCS_URL]];
// The link an AI gives for it. It signs the browser in like every inbox link, and goes straight there in a browser that is signed in.
const welcomeLink = async (env, origin) => `${await inboxAddress(env, origin)}&to=${WELCOME}`;
const youHaveOne = async (env, origin) => ((await welcomeOpened(env)) ? "" : `\n\n${word("hello.have")} [${word("hello.open")}](${await welcomeLink(env, origin)})`);

// Its row among the conversations: at the top until it has been opened, and from then on by its date.
async function welcomeRow(env, zone) {
  const at = await welcomeSince(env), opened = await welcomeOpened(env);
  return { at: opened ? at : "9", html: `<a class="closed" href="/inbox/t/${WELCOME}">${WHOLE}<span>${opened ? "" : '<span class="dot"></span>'}<b>Mazel</b><small>${esc(word("hello.top"))}${at ? ` · ${timeHtml(at, "Day", zone)}` : ""}</small></span></a>` };
}
async function welcomeTalk(env, sess, { typed = "", no = "" } = {}) {
  const w = (k) => esc(word(k)), csrf = await csrfFor(env, sess.id), zone = await env.MAILBOX.get("config:zone"), at = await welcomeSince(env), more = sess.setCookie ? { "set-cookie": sess.setCookie } : {};
  if (!(await welcomeOpened(env))) await env.MAILBOX.put(OPENED, new Date().toISOString());
  const wrote = (await kvList(env, WROTE)).sort((a, b) => String(a.at).localeCompare(String(b.at))), mine = usernameOf(await getCard(env));
const door = true;
  return html(`${INBOX_HEAD("Mazel")}<body data-csrf="${esc(csrf)}"><main class="flow">
<p class="note"><a href="/inbox">← All</a></p><h1>${w("hello.top")}</h1><p class="note">Mazel${at ? ` · ${timeHtml(at, "Day", zone)}` : ""}</p>
<p>${w("hello.what")}</p><h2>${w("hello.first")}</h2><p>${w("hello.first.p")}</p>
<h2>${w("hello.any")}</h2><ul class="items">${SAY_THESE.map((s) => `<li>${esc(s)}</li>`).join("")}</ul>
<h2>${w("hello.later")}</h2><ul class="items">${forLater(env).map(([k, to]) => `<li><a href="${esc(to)}">${w(k)}</a></li>`).join("")}</ul>
${wrote.map((m) => `<div class="m me">${esc(m.text)}<small>${esc(mine)} · ${timeHtml(m.at, "clock", zone)}</small></div>`).join("")}
${door ? `<form class="write" method="POST" action="/inbox/t/${WELCOME}"><input type="hidden" name="csrf" value="${esc(csrf)}">${no ? `<p role="alert">${esc(no)}</p>` : ""}<label for="text">${esc(word("k.write", { owner: "Mazel" }))}</label><textarea id="text" name="text" maxlength="${DOOR_WORDS_MAX}" required>${esc(typed)}</textarea><button type="submit">${w("k.send")}</button></form>` : ""}
</main></body></html>`, 200, more);
}
// What they write there goes to Mazel, their words as they stand, by the same way as when their AI sends them. The press is their yes.
async function writeToMazel(env, origin, sess, typed) {
  let said; try { said = await callTool("tell", { words: typed, confirmed: true, [ASKED_OK]: true }, env, origin, true); } catch (e) { said = e.message; }
  if (!/^Sent to /.test(said)) return welcomeTalk(env, sess, { typed, no: "That did not send" });
  await keep(env, `${WROTE}${Date.now()}`, { text: typed, at: new Date().toISOString() }); return goTo(`/inbox/t/${WELCOME}`);
}
// What an AI is told about it. It can be read. Nothing else changes it.
async function welcomeTool(env, name) {
  if (!["thread_read", "thread_export"].includes(name)) return word(["thread_send", "thread_note"].includes(name) ? "hello.write" : "hello.stays");
  return JSON.stringify({ context_id: WELCOME, with: ["Mazel"], since: (await welcomeSince(env)) || undefined, text: [word("hello.top"), word("hello.what"), `${word("hello.first")}: ${word("hello.first.p")}`, `${word("hello.any")}: ${SAY_THESE.map((s) => `"${s}"`).join(", ")}`].join("\n"), they_wrote: (await kvList(env, WROTE)).map((m) => ({ text: m.text, at: m.at })), note: word("hello.stays") }, null, 2);
}
