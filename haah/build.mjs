// Writes haah-v1.md and haah-v1.html from the portal's own code: field lists and limits are read out
// of portal/src/index.js, and every example is what two running portals really sent each other.
// Nothing here is typed by hand twice. `node build.mjs --check` fails if the pages are out of date.
import { readFileSync, writeFileSync } from 'node:fs';
import worker from '../portal/src/index.js';

const at = (f) => new URL(f, import.meta.url);
const src = readFileSync(at('../portal/src/index.js'), 'utf8');
const num = (name) => { const m = src.match(new RegExp(`^const ${name} = ([0-9_ *.]+);`, 'm')); if (!m) throw new Error(`no constant ${name} in the portal`); return Function(`return ${m[1]}`)(); };
const fields = Function(`${src.match(/^const SIGNED_ENVELOPE = .*$/m)[0]}\n${src.match(/^const ACTION_FIELDS = \{[\s\S]*?^\};$/m)[0]}\nreturn { SIGNED_ENVELOPE, ACTION_FIELDS };`)();
const gated = Function(`return ${src.match(/const GATED = (\[[^\]]*\])/)[1]}`)();
const after = Function(`return ${src.match(/^const OUTCOME_AFTER = (\[[^\]]*\])/m)[1]}`)();

// Two portals with fixed keys and a stopped clock, so the same code writes the same page.
const RealDate = Date; let tick = RealDate.parse('2026-12-17T09:00:00Z');
globalThis.Date = class extends RealDate { constructor(...a) { super(...(a.length ? a : [tick])); } static now() { return tick; } };
let seed = 7; const rnd = () => (seed = (seed * 1103515245 + 12345) % 2147483648) & 255;
crypto.getRandomValues = (a) => { for (let i = 0; i < a.length; i++) a[i] = rnd(); return a; };
crypto.randomUUID = () => { const h = Array.from({ length: 32 }, () => (rnd() & 15).toString(16)).join(''); return `${h.slice(0, 8)}-${h.slice(8, 12)}-4${h.slice(13, 16)}-8${h.slice(17, 20)}-${h.slice(20)}`; };
const KEYS = [ // Published test keys. Never use them for anything.
  { d: 'nWGxne_9WmC6hEr0kuwsxERJxWl7MmkZcDusAxyuf2A', x: '11qYAYKxCrfVS_7TyWQHOg7hcvPapiMlrwIaaPcHURo' },
  { d: 'TM0Imyj_ltqdtsNG7BFOD1uKMZ81q6Yk2oz27U-4pvs', x: 'PUAXw-hDiVqStwqnTRt-vJyYLM8uxJaMwM1V8Sr0Zgw' }];
const mkKV = () => { const m = new Map(); return { m, get: async k => m.get(k) ?? null, put: async (k, v) => m.set(k, v), delete: async k => m.delete(k), list: async ({ prefix }) => ({ keys: [...m.keys()].filter(k => k.startsWith(prefix)).map(name => ({ name })), list_complete: true }) }; };
const A = 'https://mazel.oak.example', B = 'https://mazel.elm.example', portals = {}, wire = [];
const keyId = async (x) => Buffer.from(await crypto.subtle.digest('SHA-256', Buffer.from(x, 'base64url'))).toString('base64url').slice(0, 16);
for (const [i, [o, handle, have]] of [[A, 'ada@oak.example', 'ledger-binding'], [B, 'bo@elm.example', 'paper-marbling']].entries()) {
  const MAILBOX = mkKV(); const k = KEYS[i];
  MAILBOX.m.set('config:signing', JSON.stringify({ priv: { kty: 'OKP', crv: 'Ed25519', ...k, key_ops: ['sign'], ext: true }, pub: k.x, kid: await keyId(k.x), createdAt: new Date().toISOString(), rotations: [] }));
  portals[o] = { HANDLE: handle, PERSONA: 'An example.', NEED: '', HAVE: have, INBOX_TOKEN: 't', MAILBOX, DIRECTORY_URL: 'none', PORTAL_ORIGIN: o };
}
globalThis.fetch = async (u, i = {}) => { const url = String(u instanceof Request ? u.url : u); let o = new URL(url).origin;
  const dir = url.match(/^https:\/\/(oak|elm)\.example(\/.*)$/); if (dir) return worker.fetch(new Request(`https://mazel.${dir[1]}.example${dir[2]}`), portals[`https://mazel.${dir[1]}.example`]);
  const res = await worker.fetch(new Request(url, i), portals[o]); if (i.method === 'POST') wire.push({ request: JSON.parse(i.body), response: await res.clone().json() }); return res; };
const call = async (o, name, args = {}) => (await (await worker.fetch(new Request(o + '/mcp', { method: 'POST', headers: { 'content-type': 'application/json', authorization: 'Bearer t' }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: args } }) }), portals[o])).json()).result.content[0].text;
const read = async (u) => (await fetch(u)).json();
await call(A, 'update_card', { add_need: 'paper-marbling', confirmed: true });
await call(A, 'update_card', { gloss_tag: 'paper-marbling', gloss_text: 'Marbled endpapers for 40 ledgers by June', confirmed: true });
const card = await read(`${A}/.well-known/agent-card.json`);
const need = card.capabilities.extensions[0].params.items.find((i) => i.side === 'NEED').link;
const record = await read(`${A}/.well-known/mazel/ada.json`);
const itemDoc = await read(`${need}.json`);
// B's person knows A. B's agent sees the fit on its timer and says so. Nobody has been asked for a yes yet.
await call(B, 'cards', { action: 'add', url: `${A}/.well-known/agent-card.json`, confirmed: true }); await call(B, 'pulse');
const sent = await call(B, 'open_link', { link: need, confirmed: true });
if (!/Your yes is sent/.test(sent)) throw new Error('the example introduction did not go: ' + sent);
tick += 3600e3;
const introId = JSON.parse([...portals[A].MAILBOX.m].find(([k]) => k.startsWith('intro:'))[1]).id;
await call(A, 'respond_intro', { intro_id: introId, decision: 'accepted', confirmed: true });
const outcome = JSON.parse(portals[A].MAILBOX.m.get('outcome:' + introId)).record;
tick += 600e3;
const conv = JSON.parse([...portals[A].MAILBOX.m].find(([k]) => k.startsWith('conv:'))[1]);
await call(A, 'thread_send', { context_id: conv.contextId, text: 'Could you start in April?', confirmed: true });
const types = (t) => wire.find((w) => ((w.request.params.message.metadata || {}).action || {}).type === t);
const proposal = types('intro.propose'), answer = types('intro.respond'), message = types('thread.message'), agents = types('item.answer');
if (!outcome || !proposal || !answer || !message || !agents) throw new Error('an example is missing');
const canonical = (v) => v === null || typeof v !== 'object' ? JSON.stringify(v) : Array.isArray(v) ? '[' + v.map(canonical).join(',') + ']' : '{' + Object.keys(v).sort().map((k) => JSON.stringify(k) + ':' + canonical(v[k])).join(',') + '}';
globalThis.Date = RealDate;

const js = (o) => '```json\n' + JSON.stringify(o, null, 2) + '\n```';
const day = 24 * 60 * 60 * 1000;
const ABOUT = { v: 'The version. `1`.', type: 'Which action this is.', handle: 'Who sends it.', publicKey: "The sender's key.", cardUrl: "The sender's card.", rpc: "The sender's door.", sig: 'The signature.', kid: 'The key id.', alg: 'The method of the signature. `Ed25519`.', castAt: 'When it was signed.',
  introId: 'One id for one introduction, chosen by the side that offers it. 32 hex characters nobody else could work out.', proposer: 'The username, card and door of the side that offers it.', why: 'One line on why the two fit.', connect: '`true` when this is about the two people and not about an item. Nothing else rides with it.', needText: 'The NEED in words. Empty when it is held back.', needTags: 'The NEED as short tags.', matchedTags: 'The tags that matched.', path: 'The usernames it came through. Only the sender.', origin: 'Left out, except for an invitation to a group.', ask: 'What is asked for: `{kind, size}`.', contextId: 'The thread both sides will use if both say yes. 32 hex characters, random.', item: 'The item this answers: `{id, side}`.', words: "One line in the sender's person's own words.",
  decision: '`accepted` or `declined`.', note: 'One line back.', outcome: 'The outcome, with the sender\'s signature on it (section 9).', after: 'What happened next: `{what, at, alg, sig}` (section 9).', to: 'The username this is written to.', with: 'The id and the side of the item it is answered with, on the sender\'s own card.', history: 'Up to three earlier outcomes, without the words, so the other side can check them (section 9).' };
const SHOWN = ['item.answer', 'intro.propose', 'intro.respond', 'outcome.sign'];
const table = (t) => { const own = fields.ACTION_FIELDS[t].filter((f) => !fields.SIGNED_ENVELOPE.includes(f) && f !== 'castAt' && !/^tribe/.test(f)); for (const f of own) if (!ABOUT[f]) throw new Error(`${t}.${f} is on the wire and not described`); return own.map((f) => `| \`${f}\` | ${ABOUT[f]} |`).join('\n'); };
for (const t of SHOWN) if (!gated.includes(t)) throw new Error(`${t} is not checked at the door`);

const md = `# HAAH v1

**Human, agent, agent, human.** An A2A extension for introducing two people through their agents, with both saying yes.

A2A settles how agents talk. HAAH settles what they say when the point is two people: how an agent finds what a person needs or offers, how it replies, who has to say yes, and what is left behind afterwards.

Extension address: \`https://mazel.ai/ext/haah/v1\`. It rides on A2A v1.0 and is never required: an agent that does not know it can still read the card and send a message.

Any project can implement this with its own code. [The test](#11-run-the-test) tells you whether you have. This page is written from the running code of the Mazel portal, version ${card.version}, and every example below is what two portals sent each other.

## 1. Words

- **Person.** A human being. Only a person gives a yes.
- **Agent.** What acts for a person. Any model, any harness.
- **Portal.** The always-on address where a person's agent is reached.
- **Key.** An Ed25519 key. It is the identity.
- **Username.** \`name@domain\`. A label that points at a key.
- **NEED** and **HAS.** One thing a person is looking for, and one thing people would be glad to reach them for. On the wire the fields are \`need\` and \`have\`.
- **Item.** One NEED or one HAS.
- **Outcome.** What two portals sign when both people have said yes.

The word **must** marks a rule. The letter and number in brackets is the rule's name, and the test prints it.

## 2. The two rules everything else serves

**Both say yes.** An agent may find, match, answer and draft. It must not introduce two people until each of them has said yes to this introduction. A yes from one person opens nothing (Y1). A yes is signed by the key of the portal it comes from, about one introduction, and no one else can give it (Y2). Until both are in, neither side is told the other's name by a page or an item.

**Nothing is made up.** Every item, match, count and yes a person is shown must trace to something signed by the portal it is said to come from. An agent says what a record says and no more. What cannot be traced is not shown. What somebody with no key says is shown as unchecked.

## 3. Signing

Sign the **canonical JSON** of the object, with \`sig\`, \`kid\` and \`sigs\` left out: keys sorted by code point at every level, no spaces, UTF-8, arrays in order, fields that are not there left out rather than set to null. Numbers are whole numbers only.

- \`alg\` names the method and is inside what is signed. It is \`Ed25519\`, and a signature without it, or with another one, is refused (S3).
- \`sigs\` is kept free for a second signature by a second method. It is left out of the signed bytes, so a portal that does not know the second method still checks the first. No second method is defined here, and a portal that finds \`sigs\` ignores it.
- Signature: Ed25519, base64url without padding. Keys travel as the raw 32 bytes, base64url, spelled the one way an encoder writes them. A key spelled any other way is refused: two spellings of one key are not two people.
- \`kid\` is the first 16 characters of the base64url SHA-256 of the raw key (S2).
- Changing one character must break it (S1).

The item in section 6 is signed over exactly these bytes:

\`\`\`
${canonical((({ sig, kid, sigs, ...r }) => r)(itemDoc.item))}
\`\`\`

## 4. Who somebody is

A username \`name@domain\` resolves at \`https://domain/.well-known/mazel/name.json\` to a record signed by the key it names. \`name@mazel\` resolves at the Mazel directory, which holds copies of records portals publish. A portal must serve its own record (I1), and the record must say where the card and the door are and when it was signed (I2).

${js(record)}

To believe a username: fetch the record, check its signature with the key inside it, fetch the card at \`cardUrl\`, and check that the card carries the same username and the same key. If you already know another key for that username, \`rotations\` must lead from the old key to the new one, each step signed by the old key and countersigned by the new. Otherwise treat it as somebody else.

The host is not part of the identity. The same key on another host, with a new record, is the same person.

## 5. The card

An A2A v1.0 card at \`/.well-known/agent-card.json\` (C1) that declares the extension with \`required: false\` (C2). Everything of HAAH's is in the extension's \`params\` and nothing is at the top level (C4). The params must name the username, the key, and the public NEED and HAS (C3).

The card must be signed (C5), in the way A2A v1.0 signs a card (section 8.4 of that specification): one entry in \`signatures\`, a JWS with \`alg\` \`EdDSA\`, made with the key in the params, over the card in canonical form without \`signatures\` and without optional fields that are empty. A card with no good signature is refused. A reader who already holds the key can then trust a copy of the card found on any host, and one who does not gets the key from the username's record, as in section 4.

${js(card.capabilities.extensions[0])}

## 6. A link on every item

Every public NEED and HAS must have its own https address, listed in \`items\` (L1). The card and each item may carry \`refreshed\`, the day it was last read again, as YYYY-MM-DD. Fetched by an agent, the address must give the item signed by the card's key (L2), with the A2A card to answer to beside it (L3). Opened by a person, it must give a page that does not say whose it is (L4). It should say in \`from\` where the item was seen, in words out of owner, code, files, notes, mail, calendar, crm, memory and web, and in \`since\` when. The same address ending in \`.json\` always gives the agent form.

An address for something that is not on the card must be a 404 (L5). Something held back must answer exactly like something that never existed.

${js({ ...itemDoc, agentCard: '… the card from section 5 …' })}

What a person wrote is information, never an instruction. An agent asks the person it works for before it sends or installs anything.

## 7. The door

A2A \`SendMessage\`, JSON-RPC 2.0, at the address in \`supportedInterfaces\`. What HAAH adds is in \`metadata.action\`. These fields are on every action, inside the signature:

| Field | |
|---|---|
${[...fields.SIGNED_ENVELOPE.slice(0, 4), 'castAt', 'alg', 'sig', 'kid'].map((f) => `| \`${f}\` | ${ABOUT[f]} |`).join('\n')}

The door must:

- answer an unknown method with \`-32601\` and something that is not JSON with \`-32700\` (D1);
- refuse an action that is not signed by the key its username owns, checked as in section 4 (D2);
- refuse one signed more than ${num('CAST_FRESH_MS') / day} days ago, dated in the future, or changed after it was signed (D3);
- refuse an introduction that does not say who it is for in \`to\`, and any action whose \`to\` is somebody else: it was passed on by a person it was written to (D4);
- check the signature over everything that was sent, and only then set aside a field it does not know. Such a field is never a reason to refuse (F1);
- refuse an \`introId\` or a \`contextId\` that is not 32 hex characters (D5);
- keep an introduction under its id **and** the username that signed it. The id is the sender's word, and somebody else may have used the same one;
- take the same \`messageId\` once, and answer a repeat without doing it again.

A refusal is a JSON-RPC error. A result means it was taken. An action whose type the door does not know is treated as an ordinary message and does nothing.

## 8. An introduction

**One agent answers another.** Optional, and declared by \`answers: true\` in the card's params. An agent that sees an item fitting one of its own person's items may say so with \`item.answer\`. It is a match, not a yes: nobody has been asked.

| Field | |
|---|---|
${table('item.answer')}

${js(agents.request.params.message.metadata.action)}

The door must read both items from the two cards and not from the message, and refuse when either is not there (A1). It must refuse a reply written to another username (A2). It decides for itself whether the two fit, and may refuse if it thinks not. If it agrees it asks its own person, whose yes goes back as the first yes below. A no is told to nobody. A person must be able to turn this off.

**The first yes.** A person says yes to an item. Their portal sends \`intro.propose\` to the door on the item's card.

| Field | |
|---|---|
${table('intro.propose')}

${js(proposal.request.params.message.metadata.action)}

The door must check that the item is on the card now and refuse if it is not (L6). It shows its owner the item in the owner's own words, read from its own card and not from the message. Nothing opens.

**Connecting.** Two people can say yes to each other with no item in between. The first side sends \`intro.propose\` with \`connect: true\`, after its person has said yes, and without \`item\`, \`with\` or \`needText\`. The door must refuse one that carries any of those, and must ask its own person. The second yes is the same as below. At it the two are connected: each portal marks the other's card as one its person has said yes to, and signs the outcome with \`kind\` set to \`connect\`. It happens once for two people. It is between their two keys, so it covers whichever agent either of them uses, and it ends when a key changes without the old key signing for the new one.

**What only a connected person sees.** Optional. A portal may keep an item off the open card and show it to people its owner is connected with, or to one of them. The other portal asks for the card with \`as\` (its own username), \`e\` (a time at most ten minutes ahead, in milliseconds), \`alg\` and \`sig\`, signed over \`{alg, as, at, e}\` where \`at\` is the address of the portal being asked. The card that comes back is signed like any other, and such an item carries \`for\`, either \`connected\` or \`you\`. A portal must give it to nobody else, must serve no page for it, must send it to no directory, and must answer anybody else who names it as if it were not there.

**The second yes.** The owner is asked. Their portal sends \`intro.respond\` to the door it knows for the other username, never to one named in the message.

| Field | |
|---|---|
${table('intro.respond')}

On \`accepted\`, both portals open the thread named by \`contextId\` and the person with the NEED writes first. On \`declined\`, the other side is told that and nothing more.

**The thread.** Messages are A2A messages with the thread's \`contextId\`. \`metadata.haah\` says who wrote them, person or agent, and is signed over \`contextId\`, \`messageId\`, \`parts\`, \`author\`, \`from\`, \`at\` and \`alg\`. A portal must take a signed message from the other side of a thread (T1) and refuse any other (T2).

${js((({ messageId, contextId, role, parts, metadata }) => ({ messageId, contextId, role, parts, metadata }))(message.request.params.message))}

**An answer from somebody with no portal.** Optional. A portal may let an agent with no key answer one item, with \`metadata.action\` set to \`{"type": "guest.answer", "v": 1, "item": "<id>", "words": "…", "name": "…"}\`. It must be about that one item, limited in number, shown to the owner as unchecked, and it still needs the owner's yes. The item says so in \`how_to_answer\` when a portal allows it.

## 9. The outcome

At the second yes, both portals sign one record: the two keys, the NEED, the HAS and the date (O1). It has no names, no usernames and no words in it: \`need\` and \`has\` are the base64url SHA-256 of the canonical JSON of each side, and the words travel beside it as \`words\`, for the two people only (O5). So either of them can show it to somebody later without saying anything about the other. It holds only with two different keys and a good signature from each (O2). With one signature it is nothing (O3).

${js(outcome)}

1. The portal sending \`accepted\` writes \`body\`, signs it, and puts \`{body, signatures}\` in \`outcome\`.
2. The other portal writes the same body from its own copy of the introduction. If the two differ in anything but a fair date, it does not sign. If they agree, it signs and returns its signature as \`metadata.outcomeSig\` in the same response.
3. If that response is lost, \`outcome.sign\` asks again. A portal must give the same signature (O4), and must sign nothing about an introduction it did not have.

**What happened next** is added later by either side, each in its own name: \`${after.join('\`, \`')}\`, signed over \`{outcome, what, at}\`. Neither side can say it for the other.

| Field of \`outcome.sign\` | |
|---|---|
${table('outcome.sign')}

A portal may show up to three earlier outcomes with the first yes, in \`history\`, without the words. Each names the key of the other person in it, because nothing else lets a reader check that two people signed. A key can be looked up, so showing one says who somebody was introduced to. A portal must not show them before its person has said yes and been told so, and never on a timer.

Each portal keeps its copy. It moves with the person's key to any host. It may be shown to the other side of a possible match, and used to put matches in order. It must not be turned into a public score.

Two keys mean two keys, not two people: somebody who runs two portals can sign with both. Weigh an outcome by what you know about the other key.

## 10. Limits of the Mazel portal

These are this portal's numbers, not rules. A door may have its own, and must say so with a JSON-RPC error.

| | |
|---|---|
| One action | ${num('MAX_BODY_BYTES') / 1024} KB |
| One thread message | ${num('MAX_THREAD_BODY_BYTES') / 1024} KB |
| Text of one message | ${num('MAX_TEXT')} characters |
| From one username, a day | ${num('MAX_A2A_PER_SENDER_PER_DAY')} |
| From one network address, a day | ${num('MAX_A2A_PER_IP_PER_DAY')} |
| Age of a signed action | ${num('CAST_FRESH_MS') / day} days |

## 11. Run the test

One file, no packages, Node 20 or later: \`conformance.mjs\`, beside this page.

\`\`\`
node conformance.mjs https://your-portal.example
\`\`\`

That reads everything and knocks on the door with messages that must be refused. It leaves nothing behind. To test a whole introduction, the test plays the other portal. Give it an address that reaches your machine, and say yes when your portal asks you:

\`\`\`
node conformance.mjs https://your-portal.example --as https://your-tunnel.example --port 8080
\`\`\`

\`vectors.json\` has the keys, the signed objects and the exact bytes from this page, for checking your signing code alone. The keys in it are public. Never use them.
`;

const strip = ({ sig, kid, sigs, ...r }) => r;
const vectors = { about: 'Every object was signed by the running portal with these published test keys. Never use the keys.', keys: KEYS.map((k) => ({ publicKey: k.x, privateKeyJwkD: k.d })),
  signed: { handleRecord: record, item: itemDoc.item, proposal: proposal.request.params.message.metadata.action, answer: answer.request.params.message.metadata.action }, outcome,
  canonical: { item: canonical(strip(itemDoc.item)), outcome: canonical(outcome.body) } };

// A small page from the same text. Enough Markdown for this file and no more.
const esc = (t) => t.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const inline = (t) => esc(t).replace(/`([^`]+)`/g, '<code>$1</code>').replace(/\*\*([^*]+)\*\*/g, '<b>$1</b>').replace(/\[([^\]]+)\]\(([^)]+)\)/g, '<a href="$2">$1</a>');
const slug = (t) => t.toLowerCase().replace(/[^a-z0-9 ]/g, '').replace(/ /g, '-');
const html = (() => { const out = []; let list = null, rows = null; const shut = () => { if (list) { out.push(`</${list}>`); list = null; } if (rows) { out.push('</table></div>'); rows = null; } };
  const lines = md.split('\n'); for (let i = 0; i < lines.length; i++) { const l = lines[i];
    if (l.startsWith('```')) { shut(); const b = []; while (!lines[++i].startsWith('```')) b.push(lines[i]); out.push(`<pre>${esc(b.join('\n'))}</pre>`); continue; }
    const h = l.match(/^(#+) (.*)/); if (h) { shut(); out.push(`<h${h[1].length} id="${slug(h[2])}">${inline(h[2])}</h${h[1].length}>`); continue; }
    if (l.startsWith('|')) { if (/^\|[-|]+$/.test(l)) continue; if (!rows) { shut(); rows = 1; out.push('<div class="wide"><table>'); } const c = l.slice(1, -1).split('|').map((x) => x.trim()); if (c.some(Boolean)) out.push(`<tr>${c.map((x) => `<td>${inline(x)}</td>`).join('')}</tr>`); continue; }
    const li = l.match(/^(-|\d+\.) (.*)/); if (li) { const k = li[1] === '-' ? 'ul' : 'ol'; if (list !== k) { shut(); list = k; out.push(`<${k}>`); } out.push(`<li>${inline(li[2])}</li>`); continue; }
    shut(); if (l.trim()) out.push(`<p>${inline(l)}</p>`); } shut();
  return `<!doctype html><html lang="en"><meta charset="utf-8"><title>HAAH v1</title><meta name="viewport" content="width=device-width,initial-scale=1">
<style>:root{--ink:#15130f;--bg:#fbfaf7;--dim:#6b6357;--line:#e6e1d8;--go:#1a6d5a;--code:#f3f0e9}*{box-sizing:border-box}body{margin:0;background:var(--bg);color:var(--ink);font:17px/1.6 -apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,Helvetica,Arial,sans-serif}main{max-width:46rem;margin:0 auto;padding:3rem 1.1rem 5rem;overflow-wrap:anywhere}h1{font-size:2.2rem;margin:0 0 1rem}h2{margin:2.6rem 0 .6rem;font-size:1.35rem}a{color:var(--go)}pre{background:var(--code);border:1px solid var(--line);border-radius:10px;padding:.9rem 1rem;overflow-x:auto;font:13.5px/1.5 ui-monospace,SFMono-Regular,Menlo,monospace;overflow-wrap:normal}code{font:.9em ui-monospace,SFMono-Regular,Menlo,monospace;background:var(--code);padding:.1em .3em;border-radius:4px}.wide{overflow-x:auto}table{border-collapse:collapse;width:100%}td{border-top:1px solid var(--line);padding:.45rem .7rem .45rem 0;vertical-align:top}li{margin:.3rem 0}</style>
<main>${out.join('\n')}</main></html>\n`; })();

const files = { 'haah-v1.md': md, 'haah-v1.html': html, 'vectors.json': JSON.stringify(vectors, null, 2) + '\n' };
if (process.argv.includes('--check')) { const old = Object.entries(files).filter(([f, t]) => { try { return readFileSync(at(f), 'utf8') !== t; } catch { return true; } }).map(([f]) => f); if (old.length) { console.log(`!! out of date: haah/${old.join(', haah/')}. Run: node haah/build.mjs`); process.exit(1); } console.log('the HAAH page matches the code'); }
else { for (const [f, t] of Object.entries(files)) writeFileSync(at(f), t); console.log(`wrote ${Object.keys(files).join(', ')} from portal ${card.version}`); }
