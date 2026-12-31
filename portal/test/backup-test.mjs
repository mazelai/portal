// The owner's own page on every kind of portal, a new private link, and a backup: saved on Cloudflare's kind of
// host, opened on a person's own machine, and then the old portal wakes up. The directory is the real one. Every
// person in here is invented.
import rawWorker, { Portal } from '../src/index.js';
import './_plain.mjs';
import directory from './_directory.mjs';
import { createHost } from '../anywhere/runner.mjs';
import fs from 'node:fs'; import os from 'node:os'; import { join } from 'node:path';
let pass = 0, fail = 0; const ok = (l, c, x = '') => { console.log((c ? 'PASS ' : 'FAIL ') + l + (!c && x !== '' ? '  -> ' + String(x).replace(/\s+/g, ' ').slice(0, 400) : '')); c ? pass++ : fail++; };
const RealDate = Date; let shift = 0;
globalThis.Date = class extends RealDate { constructor(...a) { super(...(a.length ? a : [RealDate.now() + shift])); } static now() { return RealDate.now() + shift; } };
const later = (min) => { shift += min * 60000; };
const R = 'https://directory.backup.example', CF = 'https://mazel.old.example', HOME = 'https://home.backup.example', PEER = 'https://mazel.pia.example', NEW = 'https://mazel.new.example', NEXT = 'https://mazel.next.example';
const mapKV = () => { const m = new Map(); return { m, get: async (k) => m.get(k) ?? null, put: async (k, v) => { m.set(k, v); }, delete: async (k) => { m.delete(k); }, list: async ({ prefix = '' } = {}) => ({ keys: [...m.keys()].filter((k) => k.startsWith(prefix)).sort().map((name) => ({ name })), list_complete: true }) }; };
function object() {
  const rows = new Map();
  const sql = { exec(q, ...x) { if (q.startsWith('CREATE')) return []; if (q.startsWith('SELECT v, exp')) { const r = rows.get(x[0]); return r ? [r] : []; } if (q.startsWith('INSERT')) { rows.set(x[0], { k: x[0], v: x[1], exp: x[2] }); return []; } if (q.startsWith('DELETE')) { rows.delete(x[0]); return []; } return [...rows.values()].filter((r) => r.k >= x[0] && r.k < x[1]).sort((a, b) => (a.k < b.k ? -1 : 1)); } };
  const o = new Portal({ storage: { sql } });
  return { rows, ns: { idFromName: () => 'one', get: () => ({ fetch: (u, i) => o.fetch(new Request(u, i)) }) } };
}
const cloud = (origin, more = {}) => { const o = object(); return { HANDLE: '', PERSONA: '', NEED: '', HAVE: '', INBOX_TOKEN: `tok-${new URL(origin).host}`, OWNER_CODE: `code-${new URL(origin).host}`, MAILBOX: mapKV(), STORE: 'do', PORTAL: o.ns, rows: o.rows, DIRECTORY_URL: R, PORTAL_ORIGIN: origin, ...more }; };
const directoryKV = mapKV(), portals = { [CF]: cloud(CF, { TIMER: 'object' }), [PEER]: cloud(PEER), [NEW]: cloud(NEW, { TIMER: 'object' }), [NEXT]: cloud(NEXT) };
const dir = fs.mkdtempSync(join(os.tmpdir(), 'mazel-backup-')), home = await createHost({ worker: rawWorker, dir, origin: HOME, directory: R });
portals[HOME] = { MAILBOX: home.store, INBOX_TOKEN: home.token, OWNER_CODE: fs.readFileSync(join(dir, 'owner-code'), 'utf8').trim(), PORTAL_ORIGIN: HOME, DIRECTORY_URL: R, OWN_DOOR: '1' };
const realFetch = globalThis.fetch, dark = new Set(); let calls = [];
globalThis.fetch = async (u, i = {}) => {
  let url = String(u instanceof Request ? u.url : u);
  for (let hop = 0; hop < 4; hop++) {
    const o = new URL(url).origin, req = new Request(url, u instanceof Request ? { method: u.method, headers: u.headers, body: i.body } : { ...i, redirect: undefined }); calls.push(`${req.method} ${url}`);
    if (dark.has(o)) throw new Error('no answer');
    const r = o === R ? await directory.fetch(req, { DIRECTORY: directoryKV }) : portals[o] ? await rawWorker.fetch(req, portals[o]) : new Response('{}', { status: 404 });
    if (r.status < 300 || r.status >= 400 || i.redirect === 'manual') return r;
    url = r.headers.get('location');
  }
};
const html = { accept: 'text/html' };
const go = (o, path, { cookie = '', body = null, ip = '9.9.9.9', headers = {} } = {}) => rawWorker.fetch(new Request(o + path, { method: body ? 'POST' : 'GET', headers: { ...html, 'CF-Connecting-IP': ip, ...(cookie ? { cookie } : {}), ...headers }, ...(body ? { body } : {}) }), portals[o]);
// What a person reads on a page: no script, no style, nothing that is inside a tag.
const seenOn = (h) => h.replace(/<(style|script|title)[\s\S]*?<\/\1>/g, '').replace(/<[^>]*>/g, '|').replace(/\|[\s|]*/g, '|').replace(/&#39;/g, "'");
const cookieOf = (r) => (r.headers.getSetCookie() || []).map((c) => c.split(';')[0]).join('; ');
const rpc = async (o, method, params, token = portals[o].INBOX_TOKEN) => { const r = await rawWorker.fetch(new Request(o + '/mcp', { method: 'POST', headers: { 'content-type': 'application/json', authorization: `Bearer ${token}` }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }) }), { ...portals[o], ...(portals[o].OWN_DOOR && token === portals[o].INBOX_TOKEN ? { OWN_CALL: '1' } : {}) }); return r.status === 200 ? (await r.json()).result : { status: r.status }; };
const call = async (o, name, args = {}, token) => ((await rpc(o, 'tools/call', { name, arguments: args }, token)).content || [{}])[0].text;
const timer = async (o) => { let p; await rawWorker.scheduled({}, portals[o], { waitUntil: (x) => { p = x; } }); return p; };
const rowsOf = async (o) => new Map(o === HOME ? (await home.store.dump()).map(([k, v]) => [k, v]) : [...portals[o].rows.values()].map((r) => [r.k, r.v]));
const key = (page) => (page.match(/name="k" value="([^"]+)"/) || [])[1];
const signIn = async (o) => { const r = await go(o, '/own', { body: new URLSearchParams({ code: portals[o].OWNER_CODE }) }); return cookieOf(r); };
const press = async (o, path, cookie, from = path, more = {}) => { const k = key(await (await go(o, from, { cookie })).text()); return go(o, path, { cookie, body: new URLSearchParams({ k, ...more }) }); };
const record = async (h) => JSON.parse(directoryKV.m.get(`handle:${h}`) || directoryKV.m.get(`h:${h}`) || [...directoryKV.m.entries()].filter(([k, v]) => k.includes(h.split('@')[0]) && /cardUrl/.test(v)).map(([, v]) => v)[0] || 'null');
const nameAt = async () => { const r = await directory.fetch(new Request(`${R}/.well-known/mazel/nora.json`), { DIRECTORY: directoryKV }); return r.ok ? r.json() : null; };

// ---- a life to keep
await call(CF, 'update_card', { handle: 'nora@mazel', persona: 'Nora restores old boats.', add_have: 'boat-restoring', glosses: { 'boat-restoring': 'Wooden boats restored by hand' }, confirmed: true });
await call(CF, 'update_card', { add_need: 'copper-rivets', glosses: { 'copper-rivets': 'Copper rivets in old sizes' }, confirmed: true });
await call(PEER, 'update_card', { handle: 'pia@mazel', persona: 'Pia sails.', add_have: 'sail-making', glosses: { 'sail-making': 'Sails cut and sewn' }, confirmed: true });
await call(CF, 'contacts', { action: 'note', people: Array.from({ length: 5 }, (_, i) => ({ name: `Invented Person ${i}`, org: `firm${i}.example`, have: ['sail-making'], witnesses: ['calendar'] })) });
for (const o of [CF, PEER]) await timer(o);
ok('the directory names the old portal', (await nameAt()).rpc === `${CF}/a2a` && (await nameAt()).opened === undefined);

// ---- 1. the owner's page, on every kind of portal
{
  let t = await (await go(CF, '/')).text(); ok('OWN: the front page anybody sees has the way in', /<h1>nora@mazel<\/h1>.*See the card.*Is it yours\? <a href="\/own">Use your code<\/a>/s.test(t));
  await rpc(CF, 'initialize', {});
  t = await (await go(CF, '/')).text(); ok('OWN: and still, once an AI is connected', /Is it yours\? <a href="\/own">Use your code<\/a>/.test(t));
  for (let i = 0; i < 12; i++) await go(CF, '/own', { body: new URLSearchParams({ code: `guess${i}` }), ip: '6.6.6.6' });
  let r = await go(CF, '/own', { body: new URLSearchParams({ code: 'x' }), ip: '6.6.6.6' }); ok('OWN: a stranger who guesses is stopped', r.status === 403 && /Too many tries\. Come back tomorrow\./.test(await r.text()));
  const c = await signIn(CF); ok('OWN: and the owner is not: the tries are counted for each address', /mz_own=/.test(c));
  t = seenOn(await (await go(CF, '/', { cookie: c })).text()); ok('WELCOME: once an AI is connected the page has one line, the message and its button, and nothing else', t === '|Your AI is connected.|You have a message.|Open my message|', t);
  { const r = await press(CF, '/own/inbox', c, '/', { to: 'welcome' }), at = r.headers.get('location'), box = cookieOf(r); t = seenOn(await (await go(CF, at, { cookie: box })).text());
    ok('WELCOME: the button opens it, word for word', at === '/inbox/t/welcome' && t.replace(/ · [^|]*/, '').startsWith("|← All|Welcome to Mazel|Mazel|") && t.includes('|Your portal is yours. It holds your card and finds people who fit.|Do this first|In a new chat with your AI, say: mazel|Say these to your AI any time|show my mazel card|mazel, I need ...|check my mazel|mazel, brain dump|For later|') && t.includes("|Copy my card's link|Back up my portal|Get a new private link|Read the docs|"), t);
    ok('WELCOME: it is among the conversations', /href="\/inbox\/t\/welcome"/.test(await (await go(CF, '/inbox', { cookie: box })).text())); }
  t = await (await go(CF, '/', { cookie: c })).text();
  ok('OWN: the page, in order, once the welcome message has been opened', ['Your Mazel portal is live. It is yours.', 'Your card', 'Your AI is connected.', 'Open my Mazel inbox', 'How to reach me', 'Copy my card&#39;s link', '>More<', 'Your private link', 'It connects your AI to this portal.', 'Get a new private link', 'Your backup', 'One file with everything in it. Keep it anywhere.', 'Back up my portal'].map((x) => t.search(new RegExp(x.replace(/[.]/g, '\\.').replace('&#39;', "(?:&#39;|')")))).every((x, i, l) => x > 0 && (!i || x > l[i - 1])), t.replace(/<[^>]+>/g, '|').slice(-700));
  r = await press(CF, '/own/inbox', c, '/'); const ic = cookieOf(r); ok('OWN: Open my Mazel inbox opens it', r.status === 303 && r.headers.get('location') === '/inbox' && /Your Mazel inbox/.test(await (await go(CF, '/inbox', { cookie: ic })).text()));
  r = await go(CF, '/own/inbox', { cookie: c, body: new URLSearchParams({ k: 'wrong' }) }); ok('OWN: a press from another page does nothing', r.status === 403 && !cookieOf(r));
  t = await (await go(CF, '/inbox')).text(); ok('OWN: a browser that is not signed in is told both ways', /This browser is not signed in\..*href="\/own">Go to my portal<.*Or ask your AI for a Mazel inbox link and open it here\./s.test(t));
  ok('OWN: a Mazel inbox link opens the Mazel inbox and not the owner\'s page', (await go(CF, '/own/backup', { cookie: ic })).headers.get('location') === '/own');
  t = await (await go(HOME, '/own')).text(); ok('OWN: on a person\'s own machine the page says where the code is', /Your code is on the machine your portal runs on\..*There, in Terminal: node mazel\.mjs code/s.test(t));
  ok('OWN: an empty one on a person\'s own machine shows a stranger no way to take it', (await go(HOME, '/')).headers.get('location') === '/own' && !/token=|setup/.test(await (await go(HOME, '/', { headers: { accept: 'text/plain' } })).text()));
}

// ---- 2. a new private link
{
  const c = await signIn(CF), other = await signIn(CF), before = (await rowsOf(CF)).get('config:signing');
  let t = await (await go(CF, '/own/link', { cookie: c })).text(); ok('LINK: it says what will happen first', /Your AI is disconnected until you give it the new link\./.test(t) && /Every other browser signed in to this portal is signed out\./.test(t) && (await call(CF, 'my_card')).includes('nora@mazel'));
  const r = await press(CF, '/own/link', c); t = await r.text(); const token = (t.match(/\/mcp\?token=([a-f0-9]{64})/) || [])[1], c2 = cookieOf(r);
  ok('LINK: the page has it for a button to copy and for Claude, and never writes it out', !!token && /Add Mazel to Claude/.test(t) && t.includes(encodeURIComponent(token)) && /Your old link has stopped\. Remove the old Mazel connector from your AI\./.test(t) && !seenOn(t).includes(token) && !/chat or mail/.test(t));
  ok('LINK: the old one has stopped, the new one works', (await rpc(CF, 'tools/list', {})).status === 401 && !!(await rpc(CF, 'tools/list', {}, token)).tools);
  ok('LINK: every other browser is signed out, this one is not', !/It is yours/.test(await (await go(CF, '/', { cookie: other })).text()) && /It is yours/.test(await (await go(CF, '/', { cookie: c2 })).text()));
  ok('LINK: only a fingerprint of it is kept', ![...(await rowsOf(CF)).values()].some((v) => String(v).includes(token)));
  ok('LINK: what makes the portal theirs is not touched', (await rowsOf(CF)).get('config:signing') === before);
  t = await (await go(CF, '/', { cookie: c2 })).text(); const again = t.match(/id="connect" href="([^"]+)"/)[1].replace(/&amp;/g, '&'), a = new URL(again); t = await (await go(CF, a.pathname + a.search, { cookie: c2 })).text();
  ok('LINK: it is there once', /You could copy this link once\. If you lost it, get another one\./.test(t) && !t.includes('token='));
  t = await (await go(CF, a.pathname + a.search)).text(); ok('LINK: somebody else with that address gets nothing', /Already shown/.test(t) && !t.includes('token='));
  portals[CF].INBOX_TOKEN = 'tok-reset'; ok('LINK: a reset from Terminal comes later and wins', !!(await rpc(CF, 'tools/list', {})).tools && (await rpc(CF, 'tools/list', {}, token)).status === 401);
  portals[CF].INBOX_TOKEN = 'tok-mazel.old.example'; const n = await signIn(CF), r3 = await press(CF, '/own/link', n), t3 = (await r3.text()).match(/token=([a-f0-9]{64})/)[1]; portals[CF].was = portals[CF].INBOX_TOKEN; portals[CF].link = t3;
  ok('LINK: an AI that never had it can not press it', (await go(CF, '/own/link', { headers: { authorization: `Bearer ${t3}` } })).headers.get('location') === '/own');
}
const cfCall = (name, args) => call(CF, name, args, portals[CF].link);

// ---- 3. saving a backup
let file, code;
{
  const c = await signIn(CF); let t = await (await go(CF, '/own/backup', { cookie: c })).text(); code = (t.match(/<pre>([A-Z0-9-]+)<\/pre>/) || [])[1];
  ok('BACKUP: the first time it shows the code and says what it is', !!code && /It is shown once\. Without it nobody can open the file, not even Mazel\./.test(t) && /go to start\.mazel\.ai\/backup\./.test(t));
  portals[CF].rows.set('outbox:x', { k: 'outbox:x', v: '{"to":"pia@mazel"}', exp: null }); portals[CF].rows.set('push:x', { k: 'push:x', v: '{}', exp: null });
  portals[CF].rows.set('intro:q', { k: 'intro:q', v: JSON.stringify({ id: 'q', direction: 'sent', handle: 'pia@mazel', state: 'proposed', queued: true }), exp: null });
  const r = await go(CF, '/own/backup', { cookie: c, body: new URLSearchParams({ k: key(t), code }) }); file = new Uint8Array(await r.arrayBuffer());
  ok('BACKUP: one file, and the portal stays open', /octet-stream/.test(r.headers.get('content-type')) && /nora-backup-.*\.mazel/.test(r.headers.get('content-disposition')) && !(await rowsOf(CF)).has('config:moving') && /boat/.test(await cfCall('my_card')), r.status);
  const text = new TextDecoder().decode(file); ok('BACKUP: nothing in it can be read without the code', text.startsWith('MAZEL-BACKUP-1\n') && !/nora|boat|Invented/.test(text) && !text.includes(code));
  ok('BACKUP: the code is not kept', ![...(await rowsOf(CF)).values()].some((v) => String(v).includes(code) || String(v).includes(code.replace(/-/g, ''))));
  t = await (await go(CF, '/own/backup', { cookie: c })).text(); ok('BACKUP: the next one opens with the same code', /Your last backup was saved on .*The new file opens with the same code\./.test(t) && /Make a new code/.test(t) && !/<pre>/.test(t));
  const second = await press(CF, '/own/backup', c); ok('BACKUP: and it is made', /octet-stream/.test(second.headers.get('content-type')));
  t = await cfCall('move_portal'); ok('BACKUP: an AI that is asked for one is told who makes it', /A backup is made by them, on their own portal's page: https:\/\/mazel\.old\.example\..*You can not make it\. Never ask for the file or its code\./.test(t));
  const link = t.match(/\/move\?\S+/)[0], page = await (await go(CF, link)).text(); ok('MOVE: the page that moves a portal asks for the owner\'s code', /Your code\. It proves this is you\./.test(page) && !/Paste the private/.test(page));
  const f = new URLSearchParams(link.split('?')[1]); f.set('code', page.match(/name="code" value="([^"]+)"/)[1]); f.set('key', portals[CF].link); f.set('mine', portals[CF].link);
  const no = await go(CF, '/move', { body: f }); ok('MOVE: the private link, which the AI has, makes no file', !/octet/.test(no.headers.get('content-type')) && !(await rowsOf(CF)).has('config:moving'));
}

{ // A portal whose code was put there by hand may have no owner's code. It does not fall back on the link the AI has.
  const was = portals[CF].OWNER_CODE; delete portals[CF].OWNER_CODE; const link = (await cfCall('move_portal')).match(/\/move\?\S+/)[0], t = await (await go(CF, link)).text(), f = new URLSearchParams(link.split('?')[1]); f.set('code', code); f.set('key', portals[CF].link); f.set('mine', '');
  const r = await go(CF, '/move', { body: f }); ok('MOVE: with no code there is no file, and the page says how to get one', /This portal has no owner's code yet.*start\.mazel\.ai\/update, and it gets one\.(?! Or in Terminal)/.test(t.replace(/&#39;/g, "'")) && !/<input[^>]*name="key"/.test(t) && !/octet/.test(r.headers.get('content-type')) && !(await rowsOf(CF)).has('config:moving'));
  portals[CF].OWNER_CODE = was;
}

// ---- 3b. the page that makes a recovery code asks for the owner's code, and for nothing the AI has
{
  const link = (await cfCall('recovery_code')).match(/\/recovery\?\S+/)[0], send = async (mine, ip, more = {}) => { const f = new URLSearchParams(link.split('?')[1]); f.set('mine', mine); f.set('key', portals[CF].link); for (const [k, v] of Object.entries(more)) f.set(k, v); return plain(await (await go(CF, '/recovery', { body: f, ip })).text()); }, made = (t) => /([A-Z0-9]{5}-){3}[A-Z0-9]{5}/.test(t), was = portals[CF].OWNER_CODE;
  function plain(h) { return h.replace(/<style[\s\S]*?<\/style>/g, '').replace(/<[^>]+>/g, ' ').replace(/&#39;/g, "'").replace(/\s+/g, ' '); }
  const t = plain(await (await go(CF, link)).text()); ok('RECOVERY: the page asks for the owner\'s code and says where it is', /Your code\. It proves this is you\..*There: Workers, mazel, Settings, OWNER_CODE\./s.test(t) && !/private Mazel link/.test(t));
  const no = await send(portals[CF].link, '7.7.7.1'); ok('RECOVERY: the private link makes no code', /That is not the code\..*Nothing was changed and no recovery code was made\./s.test(no) && !made(no));
  for (let i = 0; i < 9; i++) await send(`wrong-${i}-wrong-wrong`, '7.7.7.1'); const over = await send(was, '7.7.7.1'); ok('RECOVERY: wrong codes are counted for each address', /Too many tries\. Come back tomorrow\./.test(over) && !made(over));
  delete portals[CF].OWNER_CODE; const none = await send('', '7.7.7.2'), look = plain(await (await go(CF, link)).text()); portals[CF].OWNER_CODE = was; ok('RECOVERY: a portal with no owner\'s code says how to get one, and makes nothing', /it makes no recovery code without one\. Update your portal at start\.mazel\.ai\/update, and it gets one\.(?! Or in Terminal)/s.test(look) && !made(none));
  ok('RECOVERY: from another address the owner gets it', made(await send(was, '7.7.7.3')));
}

// ---- 4. opening it on a person's own machine
const opens = async (o, cookie, bytes, codeTyped, sure = false, js = false) => { const k = key(await (await go(o, '/own/open', { cookie })).text()), f = new FormData(); f.set('k', k || ''); f.set('code', codeTyped); if (sure) f.set('sure', 'yes'); if (js) f.set('js', '1'); f.set('file', new Blob([bytes]), 'x.mazel'); return rawWorker.fetch(new Request(o + '/own/open', { method: 'POST', headers: { ...html, cookie }, body: f }), portals[o]); };
{
  later(5);
  ok('OPEN: nobody opens anything there without the code of that portal', (await go(HOME, '/own/open')).headers.get('location') === '/own');
  const c = await signIn(HOME); ok('OPEN: with it, an empty portal asks for the file', /Open a portal from a backup.*The file.*Its code/s.test(await (await go(HOME, '/own/open', { cookie: c })).text()));
  const empty = [...(await rowsOf(HOME)).keys()].filter((k) => !/^cap:|^config:(signing|origin|data)/.test(k)).length;
  let t = await (await opens(HOME, c, file, 'AAAAA-AAAAA-AAAAA-AAAAA')).text(); ok('OPEN: a wrong code opens nothing', /That code does not open this file\./.test(t));
  const hurt = file.slice(); hurt[hurt.length - 9] ^= 1; t = await (await opens(HOME, c, hurt, code)).text(); ok('OPEN: a damaged file opens nothing', /the file was damaged\. Nothing was changed\./.test(t));
  t = await (await opens(HOME, c, new TextEncoder().encode('hello there'), code)).text(); ok('OPEN: another kind of file opens nothing', /This is not a Mazel backup\. Nothing was changed\./.test(t));
  t = await (await opens(HOME, c, file, code)).text(); ok('OPEN: the old portal still answers, so it asks first', /Your old portal is still on, at mazel\.old\.example\./.test(t) && /Open it here and close the old one/.test(t), t.replace(/<[^>]+>/g, ' ').slice(-500));
  const j = await (await opens(HOME, c, file, code, false, true)).json(); ok('OPEN: the page that keeps the file asks the same', j.ask === true && /id="yes"/.test(j.html) && /Not now/.test(j.html));
  ok('OPEN: and nothing has changed until the yes', [...(await rowsOf(HOME)).keys()].filter((k) => !/^cap:|^config:(signing|origin|data)/.test(k)).length === empty && !(await rowsOf(CF)).has('config:moving') && (await nameAt()).rpc === `${CF}/a2a`);
  dark.add(CF);                               // the old one goes dark: its host is gone, or it sleeps
  const r = await opens(HOME, c, file, code); t = await r.text(); portals[HOME].cookie = cookieOf(r);
  ok('OPEN: it is back, with what it had', /Your portal is back\./.test(t) && /2 lines on your card, \d+ contacts, 0 conversations, as they were on /.test(t) && /Check the people you blocked\./.test(t), t.replace(/<[^>]+>/g, ' ').slice(-600));
  ok('OPEN: and it says what happens if the old one comes back', /Your old portal is off\. If it comes back, it closes by itself\./.test(t));
  ok('OPEN: this browser is still the owner\'s', /It is yours/.test(await (await go(HOME, '/', { cookie: portals[HOME].cookie })).text()));
  const rows = await rowsOf(HOME); ok('OPEN: what was waiting to go out, the phones and the old host\'s things did not come', ![...rows.keys()].some((k) => /^(outbox:|push:|session:|config:(new-link|link-shown|ai-connected|moving)$)/.test(k)) && JSON.parse(rows.get('intro:q')).queued === false, [...rows.keys()].join(' ').slice(0, 300));
  { const c = portals[HOME].cookie, r = await press(HOME, '/own/inbox', c, '/', { to: 'welcome' }); ok('WELCOME: it came through the backup, opened as it was', /Welcome to Mazel/.test(await (await go(HOME, r.headers.get('location'), { cookie: cookieOf(r) })).text()) && (await rowsOf(HOME)).has('config:welcome')); }
  ok('OPEN: the people, the card and the identity did', [...rows.keys()].filter((k) => k.startsWith('ghost:')).length === 5 && rows.get('config:signing') === (await rowsOf(CF)).get('config:signing') && /boat restoring/.test(await (await go(HOME, '/card')).text()));
  const n = await nameAt(); ok('OPEN: the name is there now, with its number', n.rpc === `${HOME}/a2a` && n.opened > 0, JSON.stringify(n));
  ok('OPEN: the private link of that machine works, the one of the old portal does not', /nora@mazel/.test(await call(HOME, 'my_card')) && (await rpc(HOME, 'tools/list', {}, portals[CF].link)).status === 401);
  t = await (await opens(HOME, portals[HOME].cookie, file, code)).text(); ok('OPEN: a portal with somebody in it takes no file', !/Your portal is back/.test(t) && (await nameAt()).opened === n.opened);
  t = await (await go(HOME, '/', { cookie: portals[HOME].cookie })).text(); ok('OPEN: on a person\'s own machine the page says who can use it already, and offers a link for any other AI', /An AI on the machine your portal runs on can use it already\. Any other AI needs a private link\./.test(t) && /href="\/own\/link">Connect my AI</.test(t) && !/Get a new private link/.test(t) && /Back up my portal/.test(t));
}

// ---- 4b. another AI on a portal that runs on a person's own machine
{
  const pub = await new Promise((up) => home.publicDoor.listen(0, '127.0.0.1', () => up(home.publicDoor.address().port))), ask = (token) => realFetch(`http://127.0.0.1:${pub}/mcp?token=${token}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'my_card', arguments: {} } }) });
  const c = portals[HOME].cookie, mine = portals[HOME].INBOX_TOKEN; ok('ANOTHER AI: before there is a link, the tools are not on the public address', (await ask(mine)).status === 404);
  let t = await (await go(HOME, '/own/link', { cookie: c })).text(); ok('ANOTHER AI: the page says what the link is before it makes one', /Connect my AI.*opens everything in this portal\. You can copy it on the next screen, once\..*Every other browser signed in to this portal is signed out\..*Connect my AI/s.test(t) && !/old one/.test(t) && !/changes each time/.test(t), t.slice(-700));
  portals[HOME].ADDRESS_MOVES = '1'; t = await (await go(HOME, '/own/link', { cookie: c })).text(); ok('ANOTHER AI: and that it stops when the address changes, where it does', /The address of this portal changes each time it starts again\. The link stops working then, and you get a new one on your portal's page\./.test(t.replace(/&#39;/g, "'"))); delete portals[HOME].ADDRESS_MOVES;
  let r = await press(HOME, '/own/link', c); t = await r.text(); const one = (t.match(/data-copy="https:\/\/home\.backup\.example\/mcp\?token=([a-f0-9]{64})"/) || [])[1]; let own = cookieOf(r);
  ok('ANOTHER AI: the page asks which AI, and has the link for its buttons without writing it out', !!one && /Which AI do you use\?/.test(t) && /Add Mazel to Claude/.test(t) && !seenOn(t).includes(one));
  ok('ANOTHER AI: it opens the tools from outside', /nora@mazel/.test(await (await ask(one)).text())); ok('ANOTHER AI: the key of the machine does not, and nothing else does', (await ask(mine)).status === 401 && (await ask('x'.repeat(64))).status === 401);
  ok('ANOTHER AI: the AI on the machine goes on as before', /nora@mazel/.test(await call(HOME, 'my_card')));
  await rpc(HOME, 'initialize', {}); t = await (await go(HOME, '/', { cookie: own })).text(); ok('ANOTHER AI: the page then offers a new link, and does not take the machine\'s own AI for the other one', /href="\/own\/link">Get a new private link</.test(t) && !/Your AI is connected\./.test(t));
  await rpc(HOME, 'initialize', {}, one); ok('ANOTHER AI: it says so once that AI is connected', /Your AI is connected\./.test(await (await go(HOME, '/', { cookie: own })).text()));
  r = await press(HOME, '/own/link', own); t = await r.text(); const two = t.match(/token=([a-f0-9]{64})/)[1]; portals[HOME].cookie = cookieOf(r); ok('ANOTHER AI: a new link stops the old one', /Your old link has stopped\./.test(t) && (await ask(one)).status === 401 && /nora@mazel/.test(await (await ask(two)).text()));
  home.publicDoor.close();
}

// ---- 5. the old one wakes up
{
  dark.delete(CF); later(60); calls = [];
  await timer(CF); const said = calls.filter((c) => !c.includes('/.well-known/mazel/nora.json'));
  ok('WAKE: it asks where its name is before it says anything to anybody, and says nothing', calls.length >= 1 && said.length === 0, said.join(' '));
  ok('WAKE: it is closed, and the name stayed where it was', (await rowsOf(CF)).has('config:moving') && (await nameAt()).rpc === `${HOME}/a2a`);
  let r = await go(CF, '/card'); ok('WAKE: a stranger is sent on to the new one', r.status === 308 && r.headers.get('location') === `${HOME}/card`);
  r = await go(CF, '/'); ok('WAKE: from the front page too', r.status === 308 && r.headers.get('location') === `${HOME}/`);
  ok('WAKE: the AI on it is told once where theirs is', (await cfCall('check_mailbox')) === 'Error: This portal is closed. Theirs is open at https://home.backup.example. Tell them so once. Nothing can be written here.' || /^(Error: )?This portal is closed\. Theirs is open at https:\/\/home\.backup\.example\. Tell them so once\. Nothing can be written here\.$/.test(await cfCall('check_mailbox')), await cfCall('check_mailbox'));
  ok('WAKE: and can not open it again', /This portal is closed\. Theirs is open/.test(await cfCall('more_tools', { name: 'move_portal', arguments: { stay: true, gone: true } })) && (await rowsOf(CF)).has('config:moving'));
  const c = await signIn(CF); let t = await (await go(CF, '/', { cookie: c })).text(); ok('WAKE: its owner still gets in, and reads why', /This portal is closed\..*Yours is open at home\.backup\.example since .*What was said here after your backup is still here to read\..*Open the new one.*Use this one instead/s.test(t), t.slice(-600));
  r = await press(CF, '/own/inbox', c, '/'); const ic = cookieOf(r); t = await (await go(CF, '/inbox', { cookie: ic })).text(); ok('WAKE: and can read the Mazel inbox there', /Your Mazel inbox/.test(t) && /boat restoring/.test(t));
  const mark = JSON.stringify([...(await rowsOf(CF))].filter(([k]) => !/^(session|cap):/.test(k))); r = await go(CF, '/inbox/card', { cookie: ic, body: new URLSearchParams({ remove: '1' }) }); ok('WAKE: nothing is written there', r.status === 409 && JSON.stringify([...(await rowsOf(CF))].filter(([k]) => !/^(session|cap):/.test(k))) === mark);
  // Pia still has the old address, and writes to it.
  await call(PEER, 'cards', { action: 'add', url: HOME + '/.well-known/agent-card.json' }); ok('WAKE: a friend finds the new one', /nora@mazel/.test(await call(PEER, 'cards', { action: 'list' })));
}

// ---- 6. "Use this one instead", and back
{
  later(10); const c = await signIn(CF); let t = await (await go(CF, '/own/here', { cookie: c })).text(); ok('BACK: it says what happens to the other', /Use this one instead\?.*The other one closes\. What was said there stays there\./s.test(t));
  const was = (await nameAt()).opened; const r = await press(CF, '/own/here', c); const n = await nameAt();
  ok('BACK: the name is at the old one again, with a higher number', r.status === 303 && n.rpc === `${CF}/a2a` && n.opened > was, JSON.stringify(n));
  ok('BACK: and the other one closed at once', (await rowsOf(HOME)).has('config:moving') && (await go(HOME, '/card')).status === 308);
  later(31); await timer(HOME); await timer(CF); ok('BACK: a run of both timers changes nothing', (await nameAt()).rpc === `${CF}/a2a` && !(await rowsOf(CF)).has('config:moving') && (await rowsOf(HOME)).has('config:moving'));
}

// ---- 7. from there to a new Cloudflare portal, made empty by the setup page, with the old one answering
{
  later(5); const c = await signIn(CF), r0 = await press(CF, '/own/backup', c), again = new Uint8Array(await r0.arrayBuffer()); ok('AGAIN: the same code opens a later file', /octet/.test(r0.headers.get('content-type')));
  ok('EMPTY: only the setup page, which holds the private link, can mark a portal as waiting', (await rawWorker.fetch(new Request(NEW + '/own/empty', { method: 'POST', body: '{}' }), portals[NEW])).status === 403);
  const keep = (await (await rawWorker.fetch(new Request(NEW + '/own/empty', { method: 'POST', headers: { authorization: `Bearer ${portals[NEW].INBOX_TOKEN}` }, body: '{}' }), portals[NEW])).json()).keep;
  const s = await go(NEW, '/'); ok('EMPTY: a stranger who finds it gets no setup link', s.headers.get('location') === '/own' && !/token|setup/i.test(await (await go(NEW, '/', { headers: { accept: 'text/plain' } })).text()));
  const u = new URL(keep.replace('/link?', '/keep?')), k = await go(NEW, u.pathname + u.search), kc = cookieOf(k); ok('EMPTY: the browser it was made in goes straight to the page for the file', /mz_own=/.test(kc) && (await go(NEW, '/', { cookie: kc })).headers.get('location') === '/own/open');
  const j = await (await opens(NEW, kc, again, code, true, true)).json(); ok('AGAIN: with the yes it opens', j.done === true && /Your portal is back\./.test(j.html) && /Connect my AI/.test(j.html) && !/old portal is off/.test(j.html), j.html);
  ok('AGAIN: the one that was open closed at once, told by the new one', (await rowsOf(CF)).has('config:moving') && (await nameAt()).rpc === `${NEW}/a2a`);
  // The two can not see each other: the directory is all they share, and a person opens the older file once more.
  const old = await signIn(NEXT); dark.add(NEW); const t = await (await opens(NEXT, old, file, code)).text(); ok('LAST: a file opened later always has the name, also an older one', /Your portal is back/.test(t) && (await nameAt()).rpc === `${NEXT}/a2a`, t.replace(/<[^>]+>/g, ' ').slice(-300));
  dark.delete(NEW); later(31); const w = await rpc(NEW, 'tools/call', { name: 'my_card', arguments: {} }); ok('LAST: the one before it closes when it is spoken to, also before its timer ran', /This portal is closed/.test(w.content[0].text) && (await rowsOf(NEW)).has('config:moving'), w.content[0].text.slice(0, 200));
}

// ---- 8. nobody else can do any of this
{
  const forged = { ...(await nameAt()), rpc: `${PEER}/a2a`, opened: Date.now() + 1e9 };
  const tell = (o, rec) => rawWorker.fetch(new Request(o + '/a2a', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'MazelMoveCheck', params: { record: rec } }) }), portals[o]);
  await tell(NEXT, forged); ok('GUARD: a record somebody changed closes nothing', !(await rowsOf(NEXT)).has('config:moving'));
  await tell(PEER, await nameAt()); ok('GUARD: another person\'s record closes nothing', !(await rowsOf(PEER)).has('config:moving'));
  await tell(NEXT, await nameAt()); ok('GUARD: its own record closes nothing', !(await rowsOf(NEXT)).has('config:moving'));
  calls = []; await timer(PEER); ok('QUIET: a portal that never saved a backup asks nothing new', calls[0] === `POST ${R}/publish`, calls[0]);
}
{ const { spawnSync } = await import('node:child_process'), { fileURLToPath } = await import('node:url');
  const r = spawnSync(process.execPath, [fileURLToPath(new URL('../anywhere/mazel.mjs', import.meta.url)), 'code'], { env: { ...process.env, MAZEL_DIR: dir }, encoding: 'utf8' });
  ok('MACHINE: the code is shown to a person at the screen, and to no program', r.status === 1 && /only in a Terminal window/.test(r.stdout) && !r.stdout.includes(portals[HOME].OWNER_CODE), r.stdout + r.stderr); }
// Through the real door of the program for a person's own machine, over a real connection.
{ const d2 = fs.mkdtempSync(join(os.tmpdir(), 'mazel-backup2-')), h2 = await createHost({ worker: rawWorker, dir: d2, origin: 'https://second.example', directory: 'none' }), at = await new Promise((y) => h2.publicDoor.listen(0, '127.0.0.1', () => y(`http://127.0.0.1:${h2.publicDoor.address().port}`)));
  const s1 = await realFetch(`${at}/own`, { method: 'POST', redirect: 'manual', body: new URLSearchParams({ code: fs.readFileSync(join(d2, 'owner-code'), 'utf8') }) }), c = cookieOf(s1), k = key(await (await realFetch(`${at}/own/open`, { headers: { cookie: c } })).text());
  const f = new FormData(); f.set('k', k); f.set('code', code); f.set('sure', 'yes'); f.set('file', new Blob([file]), 'x.mazel'); const t = await (await realFetch(`${at}/own/open`, { method: 'POST', headers: { cookie: c }, body: f })).text();
  ok('MACHINE: the file goes in through its public door, with the code', /Your portal is back\./.test(t) && !!(await h2.store.get('memory:card.md')), t.replace(/<[^>]+>/g, ' ').slice(-300));
  ok('MACHINE: the owner\'s tools are still not on that door', (await realFetch(`${at}/mcp`, { method: 'POST', body: '{}' })).status === 404 && (fs.statSync(join(d2, 'owner-code')).mode & 0o77) === 0);
  h2.publicDoor.close(); h2.publicDoor.closeAllConnections(); fs.rmSync(d2, { recursive: true, force: true }); }
// Somebody with an AI app and nothing else: from an empty portal on their own machine to a private link that works, by what is on the pages.
{ const d3 = fs.mkdtempSync(join(os.tmpdir(), 'mazel-empty-')), h3 = await createHost({ worker: rawWorker, dir: d3, origin: 'https://third.example', directory: 'none' }), at = await new Promise((y) => h3.publicDoor.listen(0, '127.0.0.1', () => y(`http://127.0.0.1:${h3.publicDoor.address().port}`))); let c = '';
  const look = async (p, i = {}) => { const r = await realFetch(`${at}${p}`, { redirect: 'manual', ...i, headers: { accept: 'text/html', cookie: c, ...(i.headers || {}) } }); if (r.headers.get('set-cookie')) c = cookieOf(r); return r; };
  await look('/own', { method: 'POST', body: new URLSearchParams({ code: fs.readFileSync(join(d3, 'owner-code'), 'utf8') }) }); const front = await look('/'), page = await (await look(front.headers.get('location'))).text(), go = page.indexOf('<a class="go line" href="/own/link">Connect my AI</a>');
  ok('EMPTY, ON A MACHINE: after the code, Connect my AI stands above the backup', front.headers.get('location') === '/own/open' && go > 0 && go < page.indexOf('<h1>Open a portal from a backup</h1>'), page.replace(/<script[\s\S]*?<\/script>|<style[\s\S]*?<\/style>|<[^>]+>/g, ' ').slice(-400));
  const ask = await (await look('/own/link')).text(), made = await (await look('/own/link', { method: 'POST', body: new URLSearchParams({ k: key(ask) }) })).text(), token = (made.match(/\/mcp\?token=([0-9a-f]{64})/) || [])[1];
  const say = async (method, params) => (await (await realFetch(`${at}/mcp?token=${token}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }) })).json()).result, on = async () => (await (await look('/own/connected')).json()).on;
  ok('EMPTY, ON A MACHINE: it leads to the private link, and to what to say', !!token && /In a new chat, say: mazel/.test(made)); const hi = await say('initialize', { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'claude-ai', version: '1' } }), tools = ((await say('tools/list', {})) || {}).tools || [];
  ok('EMPTY, ON A MACHINE: the link works before there is a card', !!hi && tools.some((x) => x.name === 'write_card'), tools.length); ok('EMPTY, ON A MACHINE: and that page stays while there is no card', (await on()) === false);
  const wrote = await say('tools/call', { name: 'write_card', arguments: { handle: 'gro@mazel', persona: 'Mends clocks.', reached: { transcripts: true, documents: true, ai_work: true }, items: [['HAS', 'Can mend a tower clock from 1890 with its first bell work.'], ['HAS', 'Can teach six people to splice rope in one evening.'], ['HAS', 'Can bake 40 loaves of rye bread before six in the morning.'], ['HAS', 'Can read a sea chart from 1950 and find the wreck on it.'], ['HAS', 'Can lend a hoist that lifts 300 kilos to a roof.'], ['NEED', 'Looking for a dry barn of 60 square metres for the winter.'], ['NEED', 'Looking for a set of 12 clock files in good order.']].map(([side, text]) => ({ side, text, from: 'said' })) } });
  ok('EMPTY, ON A MACHINE: the AI writes the card through it, and the page moves on', !wrote.isError && (await on()) === true, wrote);
  h3.publicDoor.close(); h3.publicDoor.closeAllConnections(); fs.rmSync(d3, { recursive: true, force: true }); }
fs.rmSync(dir, { recursive: true, force: true });
console.log(`backup: ${pass} passed, ${fail} failed`);
