// Usernames (2026-12-26): 30 letters at most and never trimmed, used exactly as given, capitals included, one name however
// it is capitalised, and called a username wherever a person reads it. Every person in here is invented.
import fs from "node:fs";
import worker from '../src/index.js';
import './_plain.mjs';
import directory from './_directory.mjs';
import { press } from './press.mjs';
const mkKV = () => { const m = new Map(); return { m, get: async (k) => m.get(k) ?? null, put: async (k, v) => { m.set(k, v); }, delete: async (k) => { m.delete(k); }, list: async ({ prefix }) => ({ keys: [...m.keys()].filter((k) => k.startsWith(prefix)).sort().map((name) => ({ name })), list_complete: true }) }; };
const R = 'https://directory.name.example', portals = {}, renv = { DIRECTORY: mkKV() };
globalThis.fetch = async (u, i = {}) => { const url = String(u instanceof Request ? u.url : u), o = new URL(url).origin; if (o === R) return directory.fetch(new Request(url, i), renv); if (portals[o]) return worker.fetch(new Request(url, i), portals[o]); return new Response('no', { status: 404 }); };
const fresh = (name, over = {}) => { const o = `https://mazel.${name}.example`; portals[o] = { MAILBOX: mkKV(), DIRECTORY_URL: R, PORTAL_ORIGIN: o, INBOX_TOKEN: 't', ...over }; return o; };
const raw = async (o, name, args = {}) => { const r = await (await worker.fetch(new Request(o + '/mcp', { method: 'POST', headers: { 'content-type': 'application/json', authorization: 'Bearer t' }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: args } }) }), portals[o])).json(); return r.result ? r.result.content[0].text : JSON.stringify(r); };
const J = (t) => { try { return JSON.parse(t); } catch { return { text: t }; } };
const said = (side, text, tag) => ({ side, text, tag, from: 'said' });
const get = (o, path, cookie) => worker.fetch(new Request(o + path, { headers: { accept: 'text/html', ...(cookie ? { cookie } : {}) } }), portals[o]);
const words = (h) => h.replace(/<style[\s\S]*?<\/style>|<script[\s\S]*?<\/script>|<[^>]+>/g, ' ').replace(/&#39;/g, "'").replace(/\s+/g, ' ');
const signIn = async (o) => (await press(worker, portals[o], (await raw(o, 'inbox_link')).match(/https:\/\/\S+\/inbox\/open\?\S+/)[0])).headers.get('set-cookie').split(';')[0];
const all = (o, p) => [...portals[o].MAILBOX.m].filter(([k]) => k.startsWith(p)).map(([, v]) => JSON.parse(v));
let pass = 0, fail = 0; const ok = (l, c, x = '') => { console.log((c ? 'PASS ' : 'FAIL ') + l + (x !== '' ? '  -> ' + String(x).replace(/\s+/g, ' ').slice(0, 380) : '')); c ? pass++ : fail++; };
const REST = [said('HAS', 'Can fix a bicycle wheel with 36 spokes.', 'wheel-truing'), said('HAS', 'Can cook soup for 80 people.', 'soup'), said('HAS', 'Can read a tide table to a beginner.', 'tides'), said('HAS', 'Can sew a canvas bag that carries 20 kilos.', 'sewing'), said('NEED', 'Looking for a groundsman for 3 cricket fields.', 'groundsman'), said('NEED', 'Looking for a painter for 2 sight screens.', 'painter')];
const write = async (o, handle, more = {}) => J(await raw(o, 'write_card', { handle, persona: 'An invented person.', reached: { transcripts: true, documents: true, ai_work: true }, items: REST, ...more }));
const claimed = (o) => !!portals[o].MAILBOX.m.get('config:claimed'), LONG = 'A username is 30 letters at most.';

// ---- at most 30 letters, on every way in ----
const N31 = 'A'.repeat(31), N30 = 'B'.repeat(30);
{ const o = fresh('long'), r = await write(o, `${N31}@mazel`); ok('31 letters: refused with the sentence, and the AI is told to ask for another', r.text.includes(LONG) && /Ask them for another/.test(r.text) && !claimed(o), r.text);
  ok('31 letters: nothing is trimmed to fit', !JSON.stringify([...portals[o].MAILBOX.m]).includes('A'.repeat(30)));
  const u = await raw(o, 'update_card', { handle: `${N31}@mazel`, persona: 'x', confirmed: true }); ok('31 letters: refused by the other tool too', u.includes(LONG) && !claimed(o), u);
  const l = await raw(o, 'claim_link', { handle: `${N31}@mazel`, persona: 'x', have: ['soup'] }); ok('31 letters: and no link is made for it', l.includes(LONG) && !/https:/.test(l), l);
  const y = await write(o, `${N30}@mazel`); ok('30 letters: accepted', claimed(o) && JSON.parse(await raw(o, 'my_card')).username === `${N30}@mazel`, y.text || ''); }
{ const o = fresh('signs'), r = await write(o, 'LA Sports World@mazel'); ok('a space is refused, and not taken out', /Use only letters/.test(r.text) && !claimed(o), r.text); }
{ const o = fresh('before', { HANDLE: `${'c'.repeat(34)}@mazel` }); await write(o, undefined, { handle: undefined }); const h = words(await (await get(o, '/card')).text()); ok('a longer one from before is shown whole, and its card can still be written', h.includes('c'.repeat(34)) && JSON.parse(await raw(o, 'my_card')).numbered.length === 6);
  const again = await write(o, `${'c'.repeat(34)}@mazel`); ok('and saying the same name again changes nothing', !JSON.stringify(again).includes(LONG)); }

// ---- exactly as given ----
const S = fresh('sports'), s = await write(S, 'LASportsWorld@mazel', { read_everything: true });
ok('capitals: the end of setup names it as given', /Your username is LASportsWorld@mazel\b/.test(JSON.stringify(s)), JSON.stringify(s).slice(-500));
ok('capitals: it is kept', portals[S].MAILBOX.m.get('memory:card.md').includes('Username: LASportsWorld@mazel'));
ok('capitals: on their public card', /LASportsWorld/.test(words(await (await get(S, '/card')).text())) && !/lasportsworld/.test(words(await (await get(S, '/card')).text())));
{ const h = words(await (await get(S, '/inbox', await signIn(S))).text()); ok('capitals: on their inbox', h.includes('LASportsWorld@mazel') && !h.includes('lasportsworld'), h.slice(0, 200)); }
{ const card = await (await worker.fetch(new Request(S + '/.well-known/agent-card.json'), portals[S])).json(), p = card.capabilities.extensions[0].params; ok('capitals: two portals still agree on one spelling between them', p.handle === 'lasportsworld@mazel' && p.username === 'LASportsWorld@mazel'); }
{ const t = fresh('second'), r = await write(t, 'lasportsworld@mazel'); ok('one name: a second portal asking for it in small letters is told it is taken', /somebody else's already/.test(r.text) && !claimed(t), r.text);
  const r2 = await write(t, 'LASPORTSWORLD@mazel'); ok('one name: in other capitals too', /LASPORTSWORLD@mazel is somebody else's already/.test(r2.text) && !claimed(t)); ok('one name: the AI asks for another when the person gave it', /If they gave it to you, ask them for another/.test(r.text)); }
{ const l = await raw(fresh('link'), 'claim_link', { handle: 'McKenna.Lane@mazel', persona: 'x', have: ['soup'] }), o = 'https://mazel.link.example', at = JSON.parse(l).link; ok('capitals: a link to set up names it as given', JSON.parse(l).username === 'McKenna.Lane@mazel');
  const h = await (await get(o, at.replace(o, ''))).text(); ok('its page says Username, and shows it as given', /<dt>Username<\/dt><dd>McKenna\.Lane@mazel</.test(h) && !/handle/i.test(words(h)));
  await worker.fetch(new Request(o + '/claim', { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: new URL(at).searchParams.toString() }), portals[o]); ok('and it is saved as given', JSON.parse(await raw(o, 'my_card')).username === 'McKenna.Lane@mazel'); }

// ---- somebody else's, wherever it is read, and looked up however it is spelled ----
const G = fresh('greta'); await write(G, 'greta@mazel', { items: [said('HAS', 'Can keep 5 cricket fields through a dry summer.', 'groundsman'), ...REST.slice(0, 4), said('NEED', 'Looking for a mower.', 'mower')] });
await raw(G, 'cards', { action: 'add', url: S + '/card' });
const cards = await raw(G, 'cards', { action: 'list' }); ok('somebody else: an AI reads it with its capitals', cards.includes('LASportsWorld@mazel') && !cards.includes('lasportsworld@mazel'), cards.slice(0, 200));
await raw(G, 'open_link', { link: S + '/card', confirmed: true }); const h2 = words(await (await get(S, '/inbox', await signIn(S))).text()), i = all(S, 'intro:')[0]; await raw(S, 'respond_intro', { intro_id: i.id, decision: 'accepted', confirmed: true });
{ const h = words(await (await get(G, '/inbox', await signIn(G))).text()); ok('somebody else: a person reads it with its capitals', /LASportsWorld/.test(h) && !/lasportsworld/i.test(h.replace(/LASportsWorld/g, '')), h.slice(0, 300)); }
{ const who = await raw(G, 'thread_send', { to: 'LASportsWorld@mazel', text: 'Hello there.' }), r = await raw(G, 'cards', { action: 'remove', handle_or_url: 'LASportsWorld@mazel' }); ok('and it is found with its capitals', /Removed the card/.test(r) && !/no card/.test(who), r); }

// ---- one username, one way: whole, as set, on every page and in every sentence an AI is given ----
{ renv.DIRECTORY = mkKV(); const fs = await import('node:fs'), WHO = 'LASportsWorld', on = { GUESTS: '1', RING_OFFER: '1' }, P = fresh('world', on), L = fresh('lea', on), T = fresh('tess', on), pages = {}, sentences = {};
  const form = (link, f, cookie) => worker.fetch(new Request(link, { method: 'POST', redirect: 'manual', headers: { 'content-type': 'application/x-www-form-urlencoded', accept: 'text/html', 'CF-Connecting-IP': '198.51.100.9', ...(cookie ? { cookie } : {}) }, body: new URLSearchParams(f).toString() }), portals[new URL(link).origin]);
  const timer = async (o) => { let p; await worker.scheduled({}, portals[o], { waitUntil: (x) => { p = x; } }); return p; }, tell = (t) => J(t).tell_them || t, lines = async (o) => JSON.parse(await raw(o, 'my_card')).links, theirsIs = async (o, w) => (await lines(o)).find((x) => w.test(x.text)).link;
  const open = async (o, path, name) => { const h = await (await get(o, path, await signIn(o))).text(); if (name) pages[name] = h; return words(h); }, yes = (o, i) => raw(o, 'respond_intro', { intro_id: i, decision: 'accepted', confirmed: true });
  await write(P, `${WHO}@mazel`, { items: [said('NEED', 'Looking for a groundsman for 3 cricket fields.', 'groundsman'), said('HAS', 'Can lend 40 cricket bats for a school week.', 'cricket-bats'), said('NEED', 'Looking for a baker who makes 200 rolls by hand.', 'baker'), ...REST.slice(0, 3)] });
  await write(L, 'lea@mazel', { items: [said('HAS', 'Can keep 5 cricket fields through a dry summer.', 'groundsman'), said('NEED', 'Looking for 30 cricket bats to borrow.', 'cricket-bats'), ...REST.slice(0, 4)] });
  await write(T, 'tess@mazel', { items: [said('HAS', 'Can mow 2 cricket fields before eight.', 'groundsman'), ...REST.slice(1, 4), said('NEED', 'Looking for a net for 12 bowlers.', 'nets'), said('NEED', 'Looking for a roller of 500 kilos.', 'rollers')] });
  for (const o of [P, L, T]) await timer(o);
  const FIELD = await theirsIs(P, /3 cricket fields/);
  // what an AI is given
  sentences.search = tell(await raw(L, 'find', { need_text: 'Somebody who can lend cricket bats', tags: ['cricket-bats'], names: {} }));
  sentences.question = tell(await raw(L, 'open_link', { link: FIELD }));
  sentences.connect = tell(await raw(T, 'connect', { link: `${P}/card` })); sentences.yes = tell(await raw(T, 'connect', { link: `${P}/card`, confirmed: true }));
  ok('ONE: a search result', new RegExp(`^\\d+\\. ${WHO}@mazel$`, 'm').test(sentences.search), sentences.search);
  ok('ONE: the question about an introduction', sentences.question.startsWith(`What ${WHO}@mazel needs: `), sentences.question);
  ok('LINE: a stranger with a portal: the question ends with the new line', sentences.question.endsWith('Do you want this introduction? Yes or no.\nYou are connected when they say yes too.') && !/You learn names/.test(sentences.question), sentences.question);
  ok('ONE: the sentence for a yes', sentences.yes === `🪽 Your yes is sent. ${WHO}@mazel is asked next, and you are connected when they say yes too.`, sentences.yes);
  // an introduction from them: the inbox item, and "What ... needs"
  await raw(P, 'open_link', { link: await theirsIs(T, /mow 2 cricket/), confirmed: true });
  sentences.inbox = tell(await raw(T, 'check_mailbox')); ok('ONE: an inbox item', sentences.inbox.includes(`What ${WHO}@mazel needs: Looking for a groundsman`), sentences.inbox);
  await raw(L, 'open_link', { link: FIELD, confirmed: true }); const a = all(P, 'intro:').find((i) => i.item && i.from && i.from.handle === 'lea@mazel'); await yes(P, a.id);
  const j = all(L, 'intro:').find((i) => i.state === 'connected'), both = await open(L, `/inbox/both/${j.id}`, 'both');
  ok('ONE: the page for a yes from both', both.includes(`You and ${WHO}@mazel are connected.`) && both.includes(`Write to ${WHO}@mazel`), both);
  await raw(L, 'connect', { link: `${P}/card`, confirmed: true }); await yes(P, all(P, 'intro:').find((i) => i.connect && i.from && i.from.handle === 'lea@mazel').id);
  // they flip a line of their own to Lea, who flips it on, and that works
  await timer(P); await timer(L); const num = Number((await raw(P, 'card_items', { action: 'list' })).split('\n').find((x) => /200 rolls/.test(x)).match(/(\d+)\. /)[1]);
  await raw(P, 'flip', { number: num, to: 'lea', confirmed: true });
  const box = await open(L, '/inbox', 'inbox'); ok('ONE: "flipped this to you"', box.includes(`${WHO}@mazel flipped this to you`), box); ok('ONE: "What ... needs"', box.includes(`What ${WHO}@mazel needs`), box); ok('ONE: Conversations', box.includes(`You and ${WHO}@mazel are connected`), box);
  const m = JSON.parse(await raw(L, 'check_mailbox')).messages.find((x) => /200 rolls/.test(JSON.stringify(x))), sent = J(await raw(L, 'flip', { number: m.no, where: 'inbox', to: 'Omar' })), u = new URL(sent.link);
  pages.friend = await (await get(P, u.pathname + u.search)).text(); await form(`${u.origin}${u.pathname}/yes${u.search}`, { words: 'I bake for a school', name: 'Omar' }); const g = all(P, 'intro:').find((i) => i.guest); await yes(P, g.id);
  const f2 = await open(L, '/inbox', 'worked-inbox'), at = pages['worked-inbox'].match(/href="(\/inbox\/both\/[^"]+)"[^>]*><b>Your flip worked/), won = at ? await open(L, at[1], 'worked') : '';
  ok('ONE: the page for a flip that worked', won.includes(`${WHO}@mazel`), f2.slice(0, 300) + won);
  const last = await open(L, '/inbox', 'earlier'); ok('ONE: Earlier', last.slice(last.lastIndexOf(' Earlier ')).includes(`${WHO}@mazel`), last.slice(last.lastIndexOf(' Earlier ')));
  const own = await open(P, '/inbox', 'own'); ok('ONE: at the foot of the inbox', own.includes(`${WHO}@mazel. Only you and your AI see this.`), own.slice(-400));
  const c = all(L, 'conv:').find((x) => x.humans); pages.thread = await (await get(L, `/inbox/t/${c.contextId}`, await signIn(L))).text(); pages.card = await (await get(P, '/card')).text(); pages.front = await (await get(P, '/')).text(); portals[P].GUESTS = '0'; pages.line = await (await get(P, new URL(FIELD).pathname)).text(); portals[P].GUESTS = '1';
  await raw(L, 'thread_send', { context_id: c.contextId, text: 'Which of the fields is first?', confirmed: true }); sentences.message = tell(await raw(P, 'check_mailbox')); sentences.sent = tell(await raw(L, 'thread_send', { context_id: c.contextId, text: 'And when?' }));
  // everywhere at once: never without its directory, no other spelling
  const wrong = (t) => { const s = t.replace(/https?:\S+/g, ''); return (s.match(new RegExp(`\\S*(?:${WHO}|(?<![\\w@.])(?:lea|tess))(?!@mazel|[\\w-])\\S*`)) || s.replaceAll(WHO, '').match(/\S*lasportsworld\S*/i) || [''])[0]; };
  const badPages = Object.entries(pages).map(([k, h]) => [k, wrong(words(h))]).filter(([, w]) => w), badWords = Object.entries(sentences).map(([k, t]) => [k, wrong(String(t))]).filter(([, w]) => w);
  ok('ONE: on none of these pages is it short or spelled another way', !badPages.length, JSON.stringify(badPages)); ok('ONE: nor in any sentence for an AI', !badWords.length, JSON.stringify(badWords));
  ok('ONE: an AI can use the short name in its next call', /Removed the card/.test(await raw(T, 'cards', { action: 'remove', handle_or_url: WHO })));
  ok('LINE: with no username to show, the old line stays', /Someone is looking for this/.test(words(pages.line)) && /You learn names when you both say yes\./.test(words(pages.line)));
  const set = fresh('short'), w = await write(set, 'BoWard'); ok('ONE: a username is set without the @ too', claimed(set) && JSON.parse(await raw(set, 'my_card')).username === 'BoWard@mazel', JSON.stringify(w).slice(0, 200));
  if (process.env.SAVE) { fs.mkdirSync(process.env.SAVE, { recursive: true }); for (const [k, h] of Object.entries(pages)) fs.writeFileSync(`${process.env.SAVE}/${k}.html`, h); fs.writeFileSync(`${process.env.SAVE}/sentences.json`, JSON.stringify(sentences, null, 1)); } }

// ---- the word ----
const PAGES = ['/', '/card', '/inbox', '/inbox/card', '/inbox/moved', '/recovery', '/inbox/backup', '/inbox/closed']; let bad = [];
for (const o of [S, G]) { const c = await signIn(o); for (const p of PAGES) { const h = words(await (await get(o, p, c)).text()); if (/\bhandles?\b/i.test(h)) bad.push(p); } }
ok('no page says handle', !bad.length, bad.join(' ')); ok('and the page of a question neither', !/\bhandle/i.test(h2));
{ const list = (await (await worker.fetch(new Request(S + '/mcp', { method: 'POST', headers: { 'content-type': 'application/json', authorization: 'Bearer t' }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/list' }) }), portals[S])).json()).result.tools; const says = JSON.stringify(list.map((t) => [t.description, Object.values(t.inputSchema.properties || {}).map((x) => x.description)]));
  ok('an AI reads username too, so it says username', !/\bhandles?\b/.test(says.replace(/in handle|either handle/g, '')), (says.match(/.{40}\bhandles?\b.{30}/) || [''])[0]); }
{ // The names of the setup steps and the word Username, in everything an AI or a person can read.
  const rpc = async (method, params) => (await (await worker.fetch(new Request(S + '/mcp', { method: 'POST', headers: { 'content-type': 'application/json', authorization: 'Bearer t' }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }) }), portals[S])).json()).result, call = async (name, args) => (await rpc('tools/call', { name, arguments: args })).content.map((c) => c.text).join('\n');
  const OLD = /make my portal|save my portal|open my portal|finish setup|keep my portal up to date|allow auto updates|\bhandles?\b|handle_or_url/i, WORDS = fs.readFileSync(new URL('../src/11-words.js', import.meta.url), 'utf8');
  const every = { 'the tools, with every field': JSON.stringify((await rpc('tools/list')).tools), 'the tools off the list': await call('more_tools', {}), 'the first thing an AI is told': JSON.stringify(await rpc('initialize', { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 't', version: '1' } })), 'the portal\'s words': WORDS, 'the shape of a card': await call('write_card', { nonsense: 1 }), 'the steps for a card': await (async () => { const o = fresh('newone'); return (await (await worker.fetch(new Request(o + '/mcp', { method: 'POST', headers: { 'content-type': 'application/json', authorization: 'Bearer t' }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'my_card', arguments: {} } }) }), portals[o])).json()).result.content[0].text; })() };
  for (const [k, t] of Object.entries(every)) ok(`NAMES: ${k}: none of the old names`, t.length > 40 && !OLD.test(t), (t.match(new RegExp(`.{0,60}(${OLD.source}).{0,40}`, 'i')) || [t.slice(0, 80)])[0]);
  const n = fresh('newfield'), send = async (args) => (await (await worker.fetch(new Request(n + '/mcp', { method: 'POST', headers: { 'content-type': 'application/json', authorization: 'Bearer t' }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'write_card', arguments: args } }) }), portals[n])).json()).result.content[0].text;
  await send({ username: 'NewField', persona: 'An invented person.', reached: { files: true }, items: [{ side: 'HAS', text: 'Can mend a torn sail of 40 square metres.', from: 'said' }] }); const card = JSON.parse(portals[n].MAILBOX.m.get('config:card') || '{}'); ok('NAMES: the field is username, and an AI that still sends handle is understood', card.handle === 'newfield@mazel' && claimed(n), JSON.stringify(card).slice(0, 200)); }
console.log(`username: ${pass} passed, ${fail} failed`); process.exit(fail ? 1 : 0);
