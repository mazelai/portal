// The private link opens everything in a portal, so no page ever writes it out. A button copies it, or carries it to an AI
// that takes it. This opens every page an owner can reach, follows every link and presses every button that makes a link,
// and fails where the link, or the key inside it, can be read on the screen. The person in here is invented.
import worker from '../src/index.js';
import { mkKV } from './_harness.mjs';
let pass = 0, fail = 0; const ok = (l, c, x = '') => { console.log((c ? 'PASS ' : 'FAIL ') + l + (x !== '' && !c ? '  -> ' + String(x).slice(0, 900) : '')); c ? pass++ : fail++; };
globalThis.fetch = async () => new Response('no', { status: 404 });
const KEY = 'ab12'.repeat(16), CODE = 'a1b2c3d4e5f6a7b8', keys = new Set([KEY]), opened = {}, leaks = [];
// What can be read on a page: its words, and the few places in a tag that are shown or read aloud. A box shows its value.
const onScreen = (h) => h.replace(/<(style|script)\b[\s\S]*?<\/\1>/g, ' ').replace(/<[^<>]*>/g, (t) => ` ${[...t.matchAll(/ (placeholder|aria-label|alt|title|value|content)="([^"]*)"/g)].filter((m) => !/^<input[^>]*type="hidden"/.test(t)).map((m) => m[2]).join(' ')} `);
const portal = (n, more = {}) => ({ o: `https://mazel.${n}.example`, env: { MAILBOX: mkKV(), DIRECTORY_URL: 'none', PORTAL_ORIGIN: `https://mazel.${n}.example`, INBOX_TOKEN: KEY, OWNER_CODE: CODE, RING_OFFER: '1', ...more }, jar: {} });
const ask = async (p, path, form = null) => {
  const cookie = Object.entries(p.jar).map(([k, v]) => `${k}=${v}`).join('; '), url = new URL(path, p.o);
  const r = await worker.fetch(new Request(url, { method: form ? 'POST' : 'GET', headers: { accept: 'text/html', origin: p.o, 'sec-fetch-site': 'same-origin', ...(cookie ? { cookie } : {}), ...(form ? { 'content-type': 'application/x-www-form-urlencoded' } : {}) }, ...(form ? { body: new URLSearchParams(form) } : {}) }), p.env);
  for (const c of r.headers.getSetCookie()) { const [k, v] = c.split(';')[0].split(/=(.*)/s); if (/max-age=0/i.test(c)) delete p.jar[k]; else p.jar[k] = v; }
  const text = await r.text(); for (const m of text.matchAll(/mcp\?token=([a-f0-9]{64})/g)) keys.add(m[1]);
  const seen = onScreen(text), key = `${p.o.split('.')[1]} ${form ? 'POST ' : ''}${url.pathname}`; opened[key] = text;
  for (const k of keys) if (seen.includes(k)) leaks.push(`${key}: the key`); if (/token(=|%3D)/i.test(seen)) leaks.push(`${key}: ${seen.match(/.{0,60}token(=|%3D).{0,20}/i)[0]}`);
  return { r, text };
};
const rpc = async (p, name, args = {}) => (await (await worker.fetch(new Request(`${p.o}/mcp`, { method: 'POST', headers: { 'content-type': 'application/json', authorization: `Bearer ${KEY}` }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: name === 'initialize' ? name : 'tools/call', params: name === 'initialize' ? {} : { name, arguments: args } }) }), p.env)).json()).result;
const fields = (h) => Object.fromEntries([...h.matchAll(/<input type="hidden" name="(\w+)" value="([^"]*)"/g)].map((m) => [m[1], m[2].replace(/&amp;/g, '&')]));
// Every page there is a link to, from the one it starts on.
const walk = async (p) => { const been = new Set(), todo = ['/', '/own', '/inbox', '/own/link', '/own/backup', '/own/open', '/recovery', '/inbox/t/welcome', '/inbox/card']; while (todo.length && been.size < 80) { const at = todo.shift(); if (been.has(at)) continue; been.add(at); const { text, r } = await ask(p, at), to = [r.headers.get('location'), ...[...text.matchAll(/href="([^"]+)"/g)].map((m) => m[1].replace(/&amp;/g, '&'))].filter(Boolean); for (const t of to) { const u = new URL(t, p.o); if (u.origin === p.o && !/\/(out|look|mcp)\b/.test(u.pathname)) todo.push(u.pathname + u.search); } } return been.size; };

// A portal nobody has claimed yet, and the link that claims it.
const N = portal('new'); delete N.env.INBOX_TOKEN; { const { text } = await ask(N, '/'); ok('a portal nobody has claimed has the link for its button', /data-copy="https:\/\/mazel\.new\.example\/mcp\?token=[a-f0-9]{64}"/.test(text)); }
N.env.INBOX_TOKEN = KEY; { const m = (await rpc(N, 'claim_link', { handle: 'ines@mazel', persona: 'Ines mends clocks.', have: ['clock-repair'] })).content[0].text.match(/https:\/\/[^\s"')]+\/claim\?[^\s"')\\]+/)[0], a = await ask(N, m), b = await ask(N, '/claim', Object.fromEntries(new URL(m).searchParams)); ok('the page after a card is saved from a link has the buttons', /data-copy="/.test(b.text), b.text.replace(/<style[\s\S]*?<\/style>/, '').slice(0, 700)); }
// Its owner, before and after an AI connects.
const A = portal('one'); await rpc(A, 'update_card', { handle: 'lea@mazel', persona: 'Lea mends boats.', add_have: 'boat-repair', confirmed: true });
await ask(A, '/own', { code: CODE }); let n = await walk(A); ok('every page of an owner whose AI is not connected was opened', n > 9, n);
await rpc(A, 'initialize'); n = await walk(A); ok('every page of an owner whose AI is connected was opened', n > 9, n);
await ask(A, '/own/inbox', { k: ((await ask(A, '/')).text.match(/name="k" value="([^"]+)"/) || [])[1], to: 'welcome' }); n = await walk(A); ok('and every page of the Mazel inbox', n > 9 && /Welcome to Mazel/.test(opened['one /inbox/t/welcome']) && !!opened['one /inbox/card'], n);
{ const { text } = await ask(A, '/own/link'), { text: t } = await ask(A, '/own/link', { k: (text.match(/name="k" value="([^"]+)"/) || [])[1] }); ok('a new private link: the page has it for its buttons', /data-copy="[^"]*mcp\?token=[a-f0-9]{64}"/.test(t) && keys.size > 2, t.slice(-500)); ok('and asks which AI, with a way back to the question on each', /Which AI do you use\?/.test(t) && (t.match(/Use another AI/g) || []).length === 3); } await walk(A);
// On a person's own machine.
const H = portal('home', { OWN_DOOR: '1', OWN_CALL: '1' }); await rpc(H, 'update_card', { handle: 'nora@mazel', persona: 'Nora binds books.', confirmed: true }); await ask(H, '/own', { code: CODE }); { const { text } = await ask(H, '/own/link'), { text: t } = await ask(H, '/own/link', { k: (text.match(/name="k" value="([^"]+)"/) || [])[1] }); ok('on their own machine too', /data-copy="[^"]*mcp\?token=[a-f0-9]{64}"/.test(t) && keys.size > 3); } await walk(H);
ok(`the private link is written out on none of ${Object.keys(opened).length} pages`, !leaks.length && Object.keys(opened).length > 25, `${Object.keys(opened).length} pages\n${[...new Set(leaks)].join('\n')}`);
// And this test would see it.
ok('a page that wrote it out would be seen', onScreen(`<p>https://x.example/mcp?token=${KEY}</p>`).includes(KEY) && onScreen(`<input value="${KEY}">`).includes(KEY) && !onScreen(`<button data-copy="${KEY}">Copy</button>`).includes(KEY));
console.log(`private-link: ${pass} passed, ${fail} failed`); process.exit(fail ? 1 : 0);
