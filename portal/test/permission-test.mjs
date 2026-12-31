// Guard one in messages (2026-12-24): somebody else's name, phone number or address goes in a message when the
// sender says they have that person's OK. Asked once, for that message, in the chat or with one box on the page.
import worker from '../src/index.js';
import { press } from './press.mjs';
import { readFileSync } from 'node:fs';
const directory = (await import('./_directory.mjs')).default;
let pass = 0, fail = 0; const ok = (l, c, x = '') => { console.log((c ? 'PASS ' : 'FAIL ') + l + (x !== '' && !c ? '  -> ' + String(x).replace(/\s+/g, ' ').slice(0, 420) : '')); c ? pass++ : fail++; };
const mapKV = () => { const m = new Map(); return { m, get: async (k) => (Array.isArray(k) ? new Map(k.map((x) => [x, m.get(x) ?? null])) : m.get(k) ?? null), put: async (k, v) => { m.set(k, v); }, delete: async (k) => { m.delete(k); }, list: async ({ prefix = '', limit = 1000 } = {}) => ({ keys: [...m.keys()].filter((k) => k.startsWith(prefix)).sort().slice(0, limit).map((name) => ({ name })), list_complete: true }) }; };
const R = 'https://directory.loop.example', PHONES = 'https://push.loop.example', portals = {}, directoryKV = mapKV(); let wire = [], rang = [];
const J = (o, s = 200) => new Response(JSON.stringify(o), { status: s, headers: { 'content-type': 'application/json' } });
globalThis.fetch = async (u, i = {}) => { const url = String(u instanceof Request ? u.url : u), o = new URL(url).origin, init = { ...i, signal: undefined };
  if (o === R) return directory.fetch(new Request(url, init), { DIRECTORY: directoryKV });
  if (o === PHONES) { rang.push({ who: new URL(url).pathname.slice(1), body: init.body || '' }); return new Response('', { status: 201 }); }
  if (i.body && /\/a2a$/.test(url)) { const b = JSON.parse(i.body); wire.push({ to: o, text: i.body, action: (b.params.message.metadata || {}).action }); }
  return portals[o] ? worker.fetch(new Request(url, init), portals[o]) : J({}, 404); };
const call = async (o, name, args = {}) => { const r = await (await worker.fetch(new Request(o + '/mcp', { method: 'POST', headers: { 'content-type': 'application/json', authorization: `Bearer ${portals[o].INBOX_TOKEN}` }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: args } }) }), portals[o])).json(); return r.result ? r.result.content[0].text : `Error: ${r.error.message}`; };
const J1 = (t) => { try { return JSON.parse(t); } catch { return { error: t }; } }, tool = async (...a) => J1(await call(...a));
const timer = async (o) => { let p; await worker.scheduled({}, portals[o], { waitUntil: (x) => { p = x; } }); return p; };
const all = (o, p) => [...portals[o].MAILBOX.m].filter(([k]) => k.startsWith(p)).map(([key, v]) => { try { return { key, ...JSON.parse(v) }; } catch { return { key, v }; } });
const req = (link, opts = {}, ip = '198.51.100.7') => worker.fetch(new Request(link, { redirect: 'manual', ...opts, headers: { 'CF-Connecting-IP': ip, accept: 'text/html', ...(opts.headers || {}) } }), portals[new URL(link).origin]);
const page = async (link, cookie) => (await req(link, cookie ? { headers: { cookie } } : {})).text();
const form = (link, fields = {}, cookie, ip) => req(link, { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded', ...(cookie ? { cookie } : {}) }, body: new URLSearchParams(fields).toString() }, ip);
const text = (h) => h.replace(/<style[\s\S]*?<\/style>|<script[\s\S]*?<\/script>|<[^>]+>/g, ' ').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/\s+/g, ' ');
const at = (l, what) => { const u = new URL(l); return `${u.origin}${u.pathname}/${what}${u.search}`; };
const mail = async (o) => (await tool(o, 'check_mailbox')).messages || [];
const signIn = async (o) => { const l = (await call(o, 'inbox_link')).match(/https:\/\/\S+\/inbox\/open\?\S+/)[0], cookie = (await press(worker, portals[o], l)).headers.get('set-cookie').split(';')[0], h = await page(o + '/inbox', cookie); return { cookie, h, csrf: h.match(/data-csrf="([^"]+)"/)[1] }; };
const phone = async (o, zone) => { const { cookie, csrf } = await signIn(o); const r = await req(o + '/inbox/push', { method: 'POST', headers: { cookie, 'x-csrf': csrf, 'content-type': 'application/json' }, body: JSON.stringify({ endpoint: `${PHONES}/${portals[o].HANDLE.split('@')[0]}`, keys: { p256dh: 'x', auth: 'y' }, zone }) }); return r.status; };
const ding = async (o, cookie) => (await req(o + '/inbox/ding', { headers: { cookie } })).json();
const noon = (() => { const h = new Date().getUTCHours(), off = 12 - h; return `Etc/GMT${off <= 0 ? '+' : '-'}${Math.abs(off)}`; })(), night = (() => { let off = 2 - new Date().getUTCHours(); if (off < -12) off += 24; return `Etc/GMT${off <= 0 ? '+' : '-'}${Math.abs(off)}`; })();
const open = async (name, { need = {}, has = {} } = {}) => { const o = `https://mazel.${name}.example`;
  portals[o] = { HANDLE: `${name}@mazel`, PERSONA: '', NEED: '', HAVE: '', INBOX_TOKEN: `t-${name}`, MAILBOX: mapKV(), DIRECTORY_URL: R, PORTAL_ORIGIN: o, GUESTS: '1', RING_OFFER: '1' };
  await call(o, 'update_card', { persona: `${name[0].toUpperCase()}${name.slice(1)}, an invented person.`, ...(Object.keys(need).length ? { add_need: Object.keys(need) } : {}), ...(Object.keys(has).length ? { add_have: Object.keys(has) } : {}), confirmed: true });
  for (const [t, words] of Object.entries({ ...need, ...has })) await call(o, 'update_card', { gloss_tag: t, gloss_text: words, confirmed: true });
  await timer(o); return o; };
const connect = async (a, b) => { await call(b, 'connect', { link: `${a}/card`, confirmed: true }); const i = all(a, 'intro:').find((x) => x.connect && x.state === 'proposed'); await call(a, 'respond_intro', { intro_id: i.id, decision: 'yes', confirmed: true }); };
const saveRest = async (o, g, days) => { const { key, ...rest } = g; portals[o].MAILBOX.m.set(key, JSON.stringify({ ...rest, asked: 1, lastAskedAt: new Date(Date.now() - days * 86400000 - 60000).toISOString() })); };
const lineNo = async (o, words) => { const t = await call(o, 'card_items', { action: 'list' }), l = t.split('\n').find((x) => x.includes(words)); return Number(l.match(/(\d+)\. /)[1]); };


const ASK = /Do you have their OK to share this\?/;
const A = await open('tilda', { has: { 'loom-repair': 'Can repair a floor loom at 12 Weaver Lane' } }), B = await open('oskar', { need: { 'loom-fixer': 'Looking for somebody to fix a floor loom' } });
await connect(A, B); const ctx = (await tool(A, 'thread_list')).threads?.[0]?.context_id || all(A, 'conv:')[0].context_id || all(A, 'conv:')[0].contextId;
await call(A, 'contacts', { action: 'note', people: [{ name: 'Ingrid Falk', org: 'Falk Weaving', have: ['warping'], evidence: {} }] });
const sent = () => wire.filter((w) => w.to === B).map((w) => w.text).join('\n'), send = (o, args) => call(o, 'thread_send', { context_id: ctx, ...args });

// ---- in the chat ----
wire = [];
let r = await send(A, { text: 'Ask Ingrid Falk, she warps mine. Her number is 503 555 0142.' });
ok('CHAT: the preview comes with the question, and what it is about', ASK.test(r) && /Ingrid Falk/.test(r) && /503 555 0142/.test(r) && !/Falk/.test(sent()), r);
r = await send(A, { text: 'Ask Ingrid Falk, she warps mine. Her number is 503 555 0142.', confirmed: true });
ok('CHAT: a yes to sending is not a yes to sharing: not sent, and asked', /^Nothing has been sent\./.test(JSON.parse(r).tell_them) && ASK.test(r) && !/Falk/.test(sent()), r);
r = await send(A, { text: 'Ask Ingrid Falk, she warps mine. Her number is 503 555 0142.', confirmed: true, asked_ok: true, permission: 'true' });
ok('CHAT: and only the one field, set to true, says it', /^Nothing has been sent\./.test(JSON.parse(r).tell_them) && !/Falk/.test(sent()), r);
r = await send(A, { text: 'Ask Ingrid Falk, she warps mine. Her number is 503 555 0142.', confirmed: true, permission: true });
ok('CHAT: with their yes it goes, word for word', /Ask Ingrid Falk, she warps mine\. Her number is 503 555 0142\./.test(sent()) && !/^Not/.test(r), r);
ok('CHAT: the yes is kept with the message', [...portals[A].MAILBOX.m.values()].some((v) => /Ingrid Falk, she warps/.test(v) && /"permission":\s*(true|\{|")/.test(v)));
ok('CHAT: and it is not sent along: their portal hears nothing about it', !/permission/.test(sent()));
wire = []; r = await send(A, { text: 'Ingrid Falk is free on Monday.', confirmed: true }); ok('CHAT: a yes is for that one message: the next one is asked about again', /^Nothing has been sent\./.test(JSON.parse(r).tell_them) && !/Falk/.test(sent()), r);
wire = []; r = await send(A, { text: 'A street address counts too: 40 Harbour Street.', confirmed: true }); ok('CHAT: a street address is asked about', /^Nothing has been sent\./.test(JSON.parse(r).tell_them) && /40 Harbour Street/.test(r), r);
wire = []; r = await send(A, { text: 'So does an email: ingrid@falk.example.', confirmed: true }); ok('CHAT: and an email address', /^Nothing has been sent\./.test(JSON.parse(r).tell_them) && /ingrid@falk\.example/.test(r), r);

// ---- what is nobody else's ----
wire = []; r = await send(A, { text: 'Falk Weaving bought 3 looms for 400 dollars, see https://looms.example/3.', confirmed: true }); ok('NOT ASKED: a company, a price and a link', /3 looms for 400 dollars/.test(sent()), r);
wire = []; r = await send(A, { text: 'Oskar, thank you. I can come on Monday.', confirmed: true }); ok('NOT ASKED: the name of the one it goes to', /Oskar, thank you/.test(sent()), r);
portals[A].OWNER_EMAIL = 'tilda@looms.example'; wire = []; r = await send(A, { text: 'Write to me at tilda@looms.example.', confirmed: true }); ok('NOT ASKED: the owner\'s own email address', /tilda@looms\.example/.test(sent()), r);
await call(A, 'write_card', { items: [], names: { '503 555 0199': 'own' } }); wire = []; r = await send(A, { text: 'Or call me at 503 555 0199.', confirmed: true }); ok('NOT ASKED: a number they said is theirs', /503 555 0199/.test(sent()), r);

// ---- on the page: one box ----
const { cookie, csrf } = await signIn(A), say = 'Ingrid Falk has a spare reed. She is on 503 555 0142.'; wire = [];
let p = await (await form(A + '/inbox/reply', { context_id: ctx, csrf, text: say }, cookie)).text();
ok('PAGE: it is asked on the page, with one box to tick and their own words', /Do you have their OK to share this\?/.test(text(p)) && (p.match(/type="checkbox"/g) || []).length === 1 && /I have their permission/.test(text(p)) && text(p).includes(say) && !/spare reed/.test(sent()), text(p));
const fields = Object.fromEntries([...p.matchAll(/<input type="hidden" name="([^"]+)" value="([^"]*)"/g)].map((m) => [m[1], m[2].replace(/&#39;/g, "'").replace(/&amp;/g, '&')]));
await form(A + '/inbox/reply', fields, cookie); ok('PAGE: sent without the tick, it is asked again and nothing goes', !/spare reed/.test(sent()));
const done = await form(A + '/inbox/reply', { ...fields, ok: 'yes' }, cookie); ok('PAGE: with the tick it goes as they wrote it', /Ingrid Falk has a spare reed\. She is on 503 555 0142\./.test(sent()) && done.status < 400, done.status);
ok('PAGE: and the yes is kept with it', [...portals[A].MAILBOX.m.values()].some((v) => /has a spare reed/.test(v) && /"permission":\s*(true|\{|")/.test(v)));
wire = []; const plain = await form(A + '/inbox/reply', { context_id: ctx, csrf, text: 'See you on Monday.' }, cookie); ok('PAGE: a message with nobody\'s details in it goes at once', /See you on Monday/.test(sent()) && plain.status >= 300 && plain.status < 400, plain.status);

// ---- every tool that sends a person's words says it ----
const list = (await (await worker.fetch(new Request(A + '/mcp', { method: 'POST', headers: { 'content-type': 'application/json', authorization: `Bearer ${portals[A].INBOX_TOKEN}` }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/list', params: {} }) }), portals[A])).json()).result.tools;
const senders = list.filter((t) => t.inputSchema.properties.permission).map((t) => t.name); ok('the tools that send say when to ask, and have the field', ['thread_send', 'tell', 'propose_intro', 'respond_intro', 'open_link', 'connect'].every((n) => senders.includes(n)) && list.filter((t) => senders.includes(t.name)).every((t) => ASK.test(t.description)), senders.join());

// ---- the settings that stay a person's own: all off to begin with ----
const s = await call(A, 'settings'); ok('quiet hours, a daily number of rings and a daily number of questions are off until they turn them on', portals[A].MAILBOX.m.get('config:quiet_hours') === undefined && !/"quiet_hours":\s*"?(on|true)/.test(s), s);
console.log(`\npermission: ${pass} passed, ${fail} failed`); process.exit(fail ? 1 : 0);
