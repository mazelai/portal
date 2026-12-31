// The first session, after the claim: "mazel" starts the full read and asks for it again until it is done, the welcome message
// waits in the Mazel inbox, and nothing a person or an AI does makes it go away. The people in here are invented.
import directory from './_directory.mjs';
import { mkKV, portals, addPortal, worker, call, stubs, pulse, ok, done } from './_harness.mjs';
const A = 'https://mazel.first.example', M = 'https://mazel.team.example', CODE = 'a1b2c3d4e5f6a7b8';
const D = 'https://directory.first.example', denv = { DIRECTORY: mkKV() }; stubs.push({ test: (u) => u.startsWith(D), reply: (u, i) => directory.fetch(new Request(u, { ...i, signal: undefined }), denv) });
addPortal(M, 'feedback@mazel', { DIRECTORY_URL: D }); await call(M, 'update_card', { handle: 'feedback@mazel', persona: 'The people who make Mazel.', confirmed: true }); await call(M, 'update_card', { add_need: 'mazel-product-feedback', open_door: true, confirmed: true }); await pulse(M);
const p = portals[A] = { MAILBOX: mkKV(), DIRECTORY_URL: D, PORTAL_ORIGIN: A, INBOX_TOKEN: 'ab12'.repeat(16), OWNER_CODE: CODE, TIMER: 'object', RING_OFFER: '1' };
const jar = {}, go = async (path, form, more = {}) => { const c = Object.entries(jar).map(([k, v]) => `${k}=${v}`).join('; '), r = await worker.fetch(new Request(A + path, { method: form ? 'POST' : 'GET', headers: { accept: 'text/html', origin: A, ...(c ? { cookie: c } : {}), ...(form ? { 'content-type': 'application/x-www-form-urlencoded' } : {}), ...more }, ...(form ? { body: new URLSearchParams(form) } : {}) }), p); for (const x of r.headers.getSetCookie()) { const [k, v] = x.split(';')[0].split(/=(.*)/s); jar[k] = v; } return { status: r.status, to: r.headers.get('location'), t: await r.text() }; };
const seen = (h) => h.replace(/<(style|script|title)[\s\S]*?<\/\1>/g, '').replace(/<[^>]*>/g, '|').replace(/\|[\s|]*/g, '|').replace(/&#39;/g, "'"), k = (h) => (h.match(/name="k" value="([^"]+)"/) || [])[1], said = async (...a) => { try { return await call(A, ...a); } catch (e) { return e.message; } };
const hello = async () => (await said('thread_read', { context_id: 'welcome' })).includes('Welcome to Mazel');
const AI = (ua) => worker.fetch(new Request(`${A}/mcp`, { method: 'POST', headers: { 'content-type': 'application/json', authorization: `Bearer ${p.INBOX_TOKEN}` }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'initialize', params: { clientInfo: { name: ua, version: '1' } } }) }), p);

// ---- from the claim to the AI
const today = new Date().toISOString().slice(0, 10), month = today.slice(0, 7);
const WORDS = { compressor: 9, 'cold rooms': 12, 'night shift': 5, bakery: 4, refrigeration: 11 };
const has = (text, over = {}) => ({ side: 'HAS', text, from: 'calls', seen: month, where: 'call about the cold rooms', about: 'work', ...over });
const need = (text, over = {}) => ({ side: 'NEED', text, from: 'mail', seen: today, where: 'email about the cold rooms', asked: 'who do we know that can do this?', closing: 'none', about: 'work', ...over });
const HAS5 = ['Can find a refrigeration leak in 20 minutes with a nitrogen test on site.', 'Can swap a seized compressor on a 40 ton rack in one night shift.', 'Can teach a bakery crew to log cold rooms by hand in 1 hour.', 'Can read a refrigeration rack drawing and price 12 parts from it.', 'Can lend a nitrogen rig for cold rooms to a shop within 30 miles.'].map((t) => has(t));
const NEED2 = ['Looking for a second hand 15 ton compressor with papers for cold rooms.', 'Looking for a bakery that wants its cold rooms checked 2 times a year.'].map((t) => need(t));
const base = (handle, over = {}) => ({ handle, persona: 'Keeps cold rooms running for food shops.', their_words: WORDS, reached: { mail: true, calls: true }, items: [...HAS5, ...NEED2], ...over });
await call(A, 'write_card', base('lea@mazel')); p.MAILBOX.m.delete('config:ai-connected'); // the setup page wrote the card, and no AI has come yet
await go('/own', { code: CODE }); let r = await go('/'); ok('PAGE: one line and one button until an AI connects', seen(r.t) === '|Your portal is live.|Connect my AI|', seen(r.t));
ok('PAGE: it has nothing to say yet about an AI', JSON.parse((await go('/own/connected')).t).on === false);
r = await go(r.t.match(/id="connect" href="[^"]*(\/link\?[^"]+)"/)[1].replace(/&amp;/g, '&')); const parts = [...r.t.matchAll(/<section data-ai="(\w+)"( hidden)?>([\s\S]*?)<\/section>/g)].map((m) => [m[1], !!m[2], seen(m[3])]);
ok('CONNECT: the question first, then a screen for each, word for word', JSON.stringify(parts) === JSON.stringify([['ask', false, '|Which AI do you use?|Claude|ChatGPT|Another AI|'], ['claude', true, '|Connect Claude|Press the button, then press Add.|Add Mazel to Claude|In a new chat, say: mazel|Use another AI|'], ['chatgpt', true, '|Connect ChatGPT|Copy your private link.|Copy my private link|In ChatGPT, open Settings, then Apps, then Create app. Paste it there.|In a new chat, say: mazel|Use another AI|'], ['other', true, '|Connect your AI|Copy your private link.|Copy my private link|Paste it where your AI adds a connector.|In a new chat, say: mazel|Use another AI|']]), JSON.stringify(parts));
ok('CONNECT: a stranger is not told whether an AI is connected', (await worker.fetch(new Request(`${A}/own/connected`), p)).status !== 200 || !/"on"/.test(await (await worker.fetch(new Request(`${A}/own/connected`), p)).text()));
await AI('claude-ai'); ok('CONNECT: the page hears that it is connected', JSON.parse((await go('/own/connected')).t).on === true);
r = await go('/'); ok('PAGE: then it says which AI, and that a message waits', seen(r.t) === '|Claude is connected.|You have a message.|Open my message|', seen(r.t));

// ---- "mazel"
let t = await said('my_card'); ok('MAZEL: the word starts the full read, and gives nothing else to do', /^They said "mazel", and that starts the full read\. It is the one thing to do now/.test(t) && !/Then stop\.|you_can_say|show my mazel card/.test(t), t.slice(0, 500));
ok('MAZEL: and again, for as long as it is not done', (await said('my_card')) === t); ok('MAZEL: their card is there when they ask for the card', /"links"/.test(await said('my_card', { show: true })));
t = await said('write_card', { full_read: true, reached: { mail: true, calendar: true, calls: true }, their_words: WORDS, items: [has('Can weld a cracked refrigeration pipe in place at 3 bar.'), has('Can plan a night shift for 6 cold rooms on one page.'), need('Looking for a bakery with 2 spare cold rooms to rent by the week.')] });
ok('MAZEL: while lines are still being sent, the word gives the read again', /starts the full read/.test(await said('my_card')));
t = await said('write_card', { full_read: true, reached: { mail: true, calendar: true, calls: true }, items: [] });
const link = (t.match(/You have a message in your Mazel inbox\. \[Open my message\]\((https:[^)\s"]+)\)/) || [])[1]; ok('MAZEL: when it is done the AI has words to send, with the link that opens the message', !!link && /&to=welcome$/.test(link), t.slice(0, 700));
t = await said('my_card'); ok('MAZEL: from then on the word gives the list, as before', !/starts the full read/.test(t) && /show my mazel card/.test(t), t.slice(0, 400));

// ---- the message
ok('INBOX: an AI is told that it is there', /context_id "welcome"/.test(await said('thread_list')));
{ const own = { ...jar }; for (const c of Object.keys(jar)) delete jar[c]; r = await go(new URL(link).pathname + new URL(link).search); ok('LINK: in a new browser it asks for one press, and opens nothing by being looked at', /Open my message/.test(r.t) && !p.MAILBOX.m.has('config:welcome'), seen(r.t));
  const f = Object.fromEntries([...r.t.matchAll(/name="(\w+)" value="([^"]*)"/g)].map((m) => [m[1], m[2]])); r = await go('/inbox/open', f); ok('LINK: the press goes straight to the message', r.to === '/inbox/t/welcome', r.to); r = await go('/inbox'); ok('INBOX: until it is opened it is on top, with a dot', /class="dot"[\s\S]*Mazel/.test(r.t)); r = await go('/inbox/t/welcome'); Object.assign(jar, own); }
ok('MESSAGE: word for word', /\|Welcome to Mazel\|Mazel( · [^|]*(\|[^|]*)?)?\|Your portal is yours\. It holds your card and finds people who fit\.\|Do this first\|In a new chat with your AI, say: mazel\|Say these to your AI any time\|show my mazel card\|mazel, I need \.\.\.\|check my mazel\|mazel, brain dump\|For later\|Ring my phone\|Copy my card's link\|Back up my portal\|Get a new private link\|Read the docs\|/.test(seen(r.t)), seen(r.t));
{ const to = [...r.t.matchAll(/<li><a href="([^"]+)"/g)].map((m) => m[1]), bad = []; for (const x of to.slice(0, 4)) { const a = await go(x.split('#')[0]); if (a.status !== 200) bad.push(`${x} ${a.status}`); } ok('MESSAGE: each link goes to that place, and the last one to the docs', to.length === 5 && !bad.length && /^https:\/\/(www\.)?mazel\.ai\/docs$/.test(to[4]), to.join(' ') + bad.join()); }
ok('PAGE: once it is opened, everything is on the page', /How to reach me/.test((await go('/')).t));
// ---- it stays
for (const action of ['delete', 'close', 'block']) for (const confirmed of [undefined, true]) { const s = await said('thread_manage', { action, context_id: 'welcome', ...(confirmed ? { confirmed } : {}) }); ok(`STAYS: ${action}${confirmed ? ', confirmed,' : ''} changes nothing and says so`, /It stays in the Mazel inbox/.test(s) && (await hello()), s.slice(0, 200)); }
{ const csrf = (r.t.match(/data-csrf="([^"]+)"/) || [])[1]; for (const what of ['delete', 'close', 'block']) await go(`/inbox/t/welcome/${what}`, { csrf }); await go('/inbox/t/welcome', { csrf, action: 'delete', delete: '1' }); ok('STAYS: and no address of a page takes it away', (await hello()) && /Welcome to Mazel/.test((await go('/inbox/t/welcome')).t)); }
{ const now = Date.now; Date.now = () => now() + 3 * 366 * 86400e3; try { await pulse(A); await pulse(A); ok('STAYS: three years later too', await hello()); } finally { Date.now = now; } }
{ const s = await said('thread_send', { context_id: 'welcome', text: 'hello', confirmed: true }); ok('STAYS: an AI can not write in it', /^Nothing was sent\./.test(s), s); }
// ---- what they write there goes to Mazel
{ const page = (await go('/inbox/t/welcome')).t, csrf = (page.match(/name="csrf" value="([^"]+)"/) || [])[1], n = [...portals[M].MAILBOX.m.values()].join(' ').includes('The first page was clear.'); r = await go('/inbox/t/welcome', { csrf, text: 'The first page was clear.' });
  ok('WRITE: their words reach Mazel, on their press', !n && r.to === '/inbox/t/welcome' && [...portals[M].MAILBOX.m.values()].join(' ').includes('The first page was clear.'), `${r.status} ${seen(r.t).slice(0, 300)}`); ok('WRITE: and stand in the conversation', /class="m me">The first page was clear\./.test((await go('/inbox/t/welcome')).t));
  r = await go('/inbox/t/welcome', { csrf: 'x', text: 'Not mine.' }); ok('WRITE: nobody else can', r.status === 403 && !JSON.stringify([...portals[M].MAILBOX.m]).includes('Not mine.')); }
done('first-session');
