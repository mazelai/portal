// Spec 14.12 item 8, points (c) to (f): what the first card refresh on a real portal showed.
// (c) the card is written in the person's own words; (d) somebody looking is told from somebody
// complaining; (e) nothing from the old ask-first flow is left; (f) the message to the owner lists
// every item, says "setup" only at setup, asks the one question only at setup, and gives each item's
// record as one clean phrase with one date.
import worker from '../src/index.js';
import directory from './_directory.mjs';

const RealDate = Date; let shift = 0;
globalThis.Date = class extends RealDate { constructor(...x) { super(...(x.length ? x : [RealDate.now() + shift])); } static now() { return RealDate.now() + shift; } };
shift = RealDate.UTC(2026, 11, 17, 12) - RealDate.now(); const start = shift, at = (days) => { shift = start + days * 864e5; };
const day = (n) => new Date(Date.UTC(2026, 11, 17 + n)).toISOString().slice(0, 10);

const mkKV = () => { const m = new Map(); return { m, get: async k => m.get(k) ?? null, put: async (k, v) => { m.set(k, v); }, delete: async k => { m.delete(k); }, list: async ({ prefix, limit = 1000 }) => ({ keys: [...m.keys()].filter(k => k.startsWith(prefix)).slice(0, limit).map(name => ({ name })), list_complete: true }) }; };
const R = 'https://directory.words.example', renv = { DIRECTORY: mkKV() }, portals = {};
globalThis.fetch = async (u, i = {}) => { const url = String(u instanceof Request ? u.url : u), o = new URL(url).origin; if (o === R) return directory.fetch(new Request(url, i), renv); if (portals[o]) return worker.fetch(new Request(url, i), portals[o]); return new Response('no', { status: 503 }); };
const fresh = (name, over = {}) => { const o = `https://mazel.${name}.example`; renv.DIRECTORY = mkKV(); portals[o] = { MAILBOX: mkKV(), DIRECTORY_URL: R, PORTAL_ORIGIN: o, INBOX_TOKEN: 't', ...over }; return o; };
const rpc = async (o, method, params) => (await (await worker.fetch(new Request(o + '/mcp', { method: 'POST', headers: { 'content-type': 'application/json', authorization: 'Bearer t' }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }) }), portals[o])).json()).result;
const all = async (o, name, args = {}) => (await rpc(o, 'tools/call', { name, arguments: args })).content.map((c) => c.text).join('\n\n');
const call = async (o, name, args = {}) => (await rpc(o, 'tools/call', { name, arguments: args })).content[0].text;
// Which of the three places the AI could read is asked for since item 8 (g); here it reached them all.
const write = async (o, args) => { const t = await call(o, 'write_card', Array.isArray(args.items) && args.items.length && args.reached === undefined ? { ...args, reached: { transcripts: true, documents: true, ai_work: true } } : args); try { return JSON.parse(t); } catch { return { text: t }; } };
const get = (url, headers = {}) => worker.fetch(new Request(url, { headers }), portals[new URL(url).origin]);
const open = async (o) => (await (await get(o + '/card', { accept: 'text/html' })).text()) + (await (await get(o + '/card')).text()) + (await (await get(o + '/items.json')).text()) + (await (await get(o + '/.well-known/agent-card.json')).text());
const mine = async (o) => JSON.parse(await call(o, 'my_card'));
const num = async (o, re) => ((await mine(o)).numbered.find((i) => re.test(i.text)) || {}).no;
let pass = 0, fail = 0; const ok = (l, c, x = '') => { console.log((c ? 'PASS ' : 'FAIL ') + l + (x !== '' ? '  -> ' + String(x).replace(/\s+/g, ' ').slice(0, 420) : '')); c ? pass++ : fail++; };

// A cheesemaker. These are the words she uses, counted by her AI.
const WORDS = { 'cold-chain': 14, 'raw-milk': 12, 'affinage': 11, 'night shift': 9, 'washed rind': 8, 'cave': 7, 'wheels': 6, 'goat': 5, 'quenching': 4 };
const has = (text, more = {}) => ({ side: 'HAS', text, from: 'notes', seen: '2026-11', where: 'dairy notes', about: 'work', ...more });
const need = (text, asked, more = {}) => ({ side: 'NEED', text, from: 'mail', seen: day(0), where: 'email to the dairy board', asked, closing: 'none', about: 'work', ...more });
const HAS = ['Can run a cold-chain for 400 wheels from the cave to three cities.', 'Can teach affinage of a washed rind cheese to 6 people in two days.', 'Can lend a cave with room for 900 wheels through the winter.', 'Can set up a night shift for a raw-milk dairy of 60 goats.', 'Can test raw-milk from 12 farms in a morning, with 300 tests a year.'].map((t) => has(t));
const VAT = need('Looking for a used 500 litre copper vat for raw-milk cheese.', 'who has a copper vat of 500 litres?'), HAND = need('Wants a second pair of hands for the night shift in March.', 'I need somebody for the night shift');
const setup = async (name, over = {}) => { const o = fresh(name); const w = await write(o, { handle: `${name}@mazel`, persona: 'Makes cheese.', items: [...HAS, VAT, HAND], their_words: WORDS, read_everything: true, ...over }); return { o, w }; };

// ==== C. The card is written in the person's own words ====
// Nothing is refused for its words (2026-12-24): their words are advice to the AI, and kept for it.
{ const O = fresh('none');
  let r = await write(O, { handle: 'none@mazel', persona: 'Makes cheese. An expert, passionate and world class.', items: [...HAS, VAT, HAND, has('Cheese.'), has('World class expert in cheese.')] });
  ok('C: a card sent with no words of theirs is written, whatever words it is in', r.setup === 'finished' && r.on_the_card.length === 9 && !r.not_written && !r.kept_back && /World class expert in cheese/.test(await open(O)), JSON.stringify(r.not_written || r.kept_back || r.text || '')); }

{ const { o: O, w } = await setup('odile');
  ok('C: with their words, the card is written', w.setup === 'finished' && w.on_the_card.length === 7, JSON.stringify(w.not_written || w.text || ''));
  ok('C: the owner is told which of their words it is written in', /\n\nWritten in your words: cold-chain, raw-milk, affinage, night shift, washed rind, cave, wheels, goat\.\n\n/.test(w.tell_them), (w.tell_them.match(/Written in your words[^\n]*/) || [''])[0]);
  ok('C: their words are kept in the portal', JSON.parse(portals[O].MAILBOX.m.get('config:their-words')).words[0].w === 'cold-chain');
  ok('C: and nowhere a stranger can read', !/quenching/.test(await open(O)));
  let r = await write(O, { items: [has('Can move chilled dairy goods between three regional depots in a day.')] });
  ok('C: a sentence with none of their words goes on like any other', r.on_the_card.length === 1 && !r.kept_back && !r.not_written && /chilled dairy goods/.test(await open(O)), JSON.stringify(r));
  r = await write(O, { items: [has('Can move goat cheese between three regional depots in a day.')] });
  ok('C: with one of their words it goes on', r.on_the_card.length === 1 && /goat cheese between three/.test(await open(O)), JSON.stringify(r.not_written || ''));
  r = await write(O, { items: [has('Can smoke 40 kilos of scamorza over beech in a weekend.')], their_words: { scamorza: 6 } });
  ok('C: a new word of theirs, sent with the sentence, is added to the ones kept', r.on_the_card.length === 1 && JSON.parse(portals[O].MAILBOX.m.get('config:their-words')).words.some((x) => x.w === 'scamorza') && JSON.parse(portals[O].MAILBOX.m.get('config:their-words')).words.some((x) => x.w === 'cold-chain'), JSON.stringify(r.not_written || ''));
  // Never trade a specific word for a vaguer one.
  const no = await num(O, /cold-chain for 400 wheels/);
  r = await write(O, { items: [has('Can run logistics for 400 cheeses from the cave to three cities.', { no })] });
  ok('C: a sentence written again in other words is taken as sent', !r.not_written && /logistics for 400 cheeses/.test(await open(O)), JSON.stringify(r.not_written || ''));
  r = await write(O, { items: [has('Can run a cold-chain for 600 wheels from the cave to five cities.', { no })] });
  ok('C: written again with their words kept, it goes on', !r.not_written && /600 wheels/.test(await open(O)), JSON.stringify(r.not_written || ''));
  // The card refresh counts again.
  at(8); const needs = (await mine(O)).numbered.filter((i) => i.side === 'NEED').map((i) => i.no);
  r = await write(O, { items: [has('Can age 200 wheels of washed rind cheese in a cave for a year.', { seen: '2026-12' })] });
  ok('C: a card refresh with no words of theirs is taken', !/^Not written/.test(r.text || ''), r.text || '');
  r = await write(O, { card_refresh: true, no_sign: needs, items: [has('Can age 200 wheels of washed rind cheese in a cave for a year.', { seen: '2026-12' })], their_words: { ...WORDS, brine: 10 } });
  ok('C: and with them it is done', /^done/.test(r.card_refresh || ''), JSON.stringify(r.not_written || r.text || ''));
  at(16); r = await write(O, { card_refresh: true, no_sign: needs, items: [] });
  ok('C: a card refresh with nothing to write needs none', /^done/.test(r.card_refresh || ''), r.text || '');
  // What they say themselves is in their own words already.
  const f = JSON.parse(await call(O, 'find', { need_text: 'Looking for a welder who can mend a stainless steel press this month.' }));
  ok('C: a NEED they said out loud is theirs as said', !!f.on_their_card && /welder/.test(await open(O)), JSON.stringify(f).slice(0, 200)); at(0); }

{ const O = fresh('nadia'); const w = await write(O, { handle: 'nadia@mazel', persona: 'Makes cheese.', items: [...HAS, VAT, HAND], names: { Orchard: 'person' }, their_words: { ...WORDS, Orchard: 50, 'Orchard Dairy': 40 } });
  const kept = portals[O].MAILBOX.m.get('config:their-words') || '';
  ok('C: another person\'s name is nobody\'s word for a card, however often it is said', w.setup === 'finished' && !/Orchard/i.test(kept) && !/Orchard/.test(JSON.stringify(w)), kept.slice(0, 120)); }

{ const O = fresh('steps'); const tools = (await rpc(O, 'tools/list', {})).tools, wc = tools.find((t) => t.name === 'write_card'), steps = await call(O, 'my_card');
  ok('C: the write_card instructions say it', /count the words and phrases they use most across their mail, calls, notes and chats/.test(wc.description) && /use those exact words/.test(wc.description) && /Never trade a word of theirs for a vaguer one/.test(wc.description));
  ok('C: and the tool takes their words', !!wc.inputSchema.properties.their_words && /Use them in the sentences/.test(wc.inputSchema.properties.their_words.description));
  ok('C: the setup steps say it', /Count the words and phrases they use most across their mail, calls,/.test(steps) && /Never trade a word of theirs for a vaguer one/.test(steps) && /their_words/.test(steps), steps.slice(0, 80));
  const { o: P } = await setup('paz'); const rs = await call(P, 'card_items', { action: 'refresh' });
  ok('C: the card refresh steps say it', /Count again the words and phrases they use most across their mail, calls, notes and chats/.test(rs) && /their_words/.test(rs) && /Never trade a word of theirs for a vaguer one/.test(rs)); }

// ==== D. A NEED goes up as it was sent: no phrase shows them looking or complaining ====
{ const SUBJECT = 'Looking for goat dairies of 60 goats that want a cold-chain into three cities.';
  const say = async (asked) => { const n = fresh(`d${Math.random().toString(36).slice(2, 8)}`); const w = await write(n, { handle: 'd@mazel', their_words: WORDS, items: [HAS[0], need(SUBJECT, asked)] }); const i = (await mine(n)).numbered.find((x) => x.side === 'NEED'); return { w, up: (await open(n)).includes('goat dairies of 60'), waits: i && i.waits }; };
  for (const asked of ['I am reaching out to the following target companies', 'Who do we know that runs a goat dairy?', 'I am sick of dairies that never answer the phone', 'Our courier is terrible and always late', 'The dairies on the north road have sixty goats each', '']) {
    const r = await say(asked); ok(`D: nothing is kept back for how they said it: ${asked || '(no words)'}`, r.up && !r.waits && !r.w.kept_back && !r.w.not_written, r.waits || JSON.stringify(r.w.not_written || '')); } }

// ==== E. Nothing is left of the old ask-first flow ====
{ const { o: O } = await setup('elke'); const OLD = /public or private|keep it private|still_to_settle|Still to settle|where_it_lives|ask_the_person|Say in one line/;
  // Three questions left on the portal from before, as on the portal this came from.
  portals[O].MAILBOX.m.delete('config:data');
  await portals[O].MAILBOX.put('config:pending-needs', JSON.stringify([{ id: 'q1', needText: 'an ERP delivery partner' }, { id: 'q2', needText: 'legacy code help' }, { id: 'q3', needText: 'a records migration' }]));
  const replies = [];
  for (const [name, args] of [['my_card', {}], ['check_mailbox', {}], ['list_intros', {}], ['card_items', { action: 'list' }], ['card_items', { action: 'refresh' }], ['thread_list', {}], ['contacts', { action: 'list' }], ['settings', {}]]) replies.push(await all(O, name, args).catch((e) => String(e)));
  const f = await all(O, 'find', { need_text: 'Looking for a courier with a chilled van for two cities a week.' }); replies.push(f);
  const u = await all(O, 'update_card', { add_need: 'copper-vat-repair' }); replies.push(u);
  ok('E: the three questions from before ride on no reply', !replies.some((t) => /ERP delivery partner|legacy code help|a records migration/.test(t)) && !portals[O].MAILBOX.m.has('config:pending-needs'));
  ok('E: no reply asks anything the old way', !replies.some((t) => OLD.test(t)), (replies.find((t) => OLD.test(t)) || '').match(OLD) || '');
  const tools = (await rpc(O, 'tools/list', {})).tools, more = await call(O, 'more_tools');
  ok('E: and no tool says to', !OLD.test(JSON.stringify(tools)) && !OLD.test(more), (JSON.stringify(tools) + more).match(OLD) || '');
  // The yes before update_card writes is not part of that old flow. It is a lock, and update-card-test holds it.
  ok('E: update_card asks for the yes before it writes', /^Not written\. This changes the public card \(need \+ copper-vat-repair/.test(u) && !(await open(O)).includes('copper-vat-repair'), u.slice(0, 160)); }

// ==== F. The message to the owner ====
{ const { o: O, w: first } = await setup('frida'); const dates = (t) => (t.match(/\b(?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)[a-z]* \d{1,4}\b|\b\d{4}-\d{2}/g) || []);
  ok('F: at setup the message says the card is up, with every item', /^🌀 Your Mazel card is up: /.test(first.tell_them) && first.on_the_card.every((i) => first.tell_them.includes(`${i.no}. ${i.text}`)));
  // Make one of every kind: for connected people, hidden by them, kept back for want of their words, off the card, and an old one shown only to a match.
  const n = async (re) => num(O, re);
  await call(O, 'card_items', { action: 'for', who: 'connected', numbers: [await n(/lend a cave/)], confirmed: true });
  await call(O, 'card_items', { action: 'hide', numbers: [await n(/teach affinage/)] });
  await write(O, { items: [need('Looking for a new job running a raw-milk dairy near the coast.', '')] });
  { const m = portals[O].MAILBOX.m; m.set('memory:card.md', m.get('memory:card.md').replace(/^- \[public\] ([^\n]*Looking for a new job[^\n]*)$/m, '- [private] $1 (waits: nobody has said you asked for this)')); }   // as an earlier version left it
  await call(O, 'update_card', { add_need: 'quiet-buyer', need_visibility: 'matched-only' });
  at(8); const vat = await n(/copper vat/), hand = await n(/night shift in March/);
  const r = await write(O, { card_refresh: true, their_words: WORDS, settled: [{ no: vat, sign: 'bought the vat from a dairy, Dec 22' }], no_sign: [hand, await n(/quiet buyer/)].filter(Boolean),
    items: [need('Looking for a cave hand who has turned 900 wheels a week.', 'who knows a cave hand?', { seen: day(8), where: 'email to the cheese guild' })] });
  ok('F: (the card refresh is done)', /^done/.test(r.card_refresh || ''), JSON.stringify(r.not_written || r.do_now || r.text || ''));
  if (process.env.SHOW) console.log(`----\n${r.tell_them}\n----`);
  const card = await mine(O), msg = r.tell_them || '', count = (no) => (msg.match(new RegExp(`^${no}\\. `, 'gm')) || []).length;
  ok('F: there is one of every kind on this card', ['tribe', 'private', 'matched-only'].every((h) => card.numbered.some((i) => i.held === h)) && card.numbered.some((i) => /kept back earlier/.test(i.waits || '')) && card.numbered.some((i) => /settled/.test(i.waits || '')), JSON.stringify(card.numbered.map((i) => [i.no, i.held, i.waits])));
  ok('F: after a card refresh the message lists every item, the private ones included, each once', card.numbered.length >= 9 && card.numbered.every((i) => count(i.no) === 1), card.numbered.filter((i) => count(i.no) !== 1).map((i) => `${i.no}:${count(i.no)}`).join(' ') + ' | ' + msg);
  ok('F: each kind under its own words', /\n\nNot for everyone:\n\d+\. HAS: Can lend a cave[^\n]*\(for people you are connected with; /.test(msg) && /\d+\. NEED: quiet buyer \(not on your card, and shown only to a match/.test(msg) && /\n\nKept back earlier\. Nobody sees these:\n\d+\. NEED: Looking for a new job[^\n]*\(/.test(msg) && /\n\nHidden by you\. Nobody sees these:\n\d+\. HAS: Can teach affinage/.test(msg) && /\n\nRemoved from your card\. Nobody sees these:\n\d+\. NEED: Looking for a used 500 litre copper vat[^\n]*\(it is settled: bought the vat from a dairy, Dec 22\)/.test(msg), msg);
  ok('F: what is new in it is marked', /\d+\. Looking for a cave hand[^\n]*\(new; email to the cheese guild, Dec 25; on your card until /.test(msg), (msg.match(/.*cave hand.*/) || [''])[0]);
  ok('F: it starts as a card that is there, and not as one that is up for the first time', /^🌀 Your Mazel card: [^\n]*\n\nCard refreshed Dec 25, 2026\./.test(msg) && !/About you:/.test(msg), msg.slice(0, 90));
  ok('F: the numbered list they can ask for has every item too', await (async () => { const l = await call(O, 'card_items', { action: 'list' }); return card.numbered.every((i) => (l.match(new RegExp(`^${i.no}\\. `, 'gm')) || []).length === 1); })());
  // "setup" and the one question belong to setup.
  const later = [JSON.stringify(r), await all(O, 'card_items', { action: 'list' }), await all(O, 'card_items', { action: 'refresh' }), JSON.stringify(await write(O, { items: [has('Can brine 80 wheels of goat cheese in a morning.')] })), JSON.stringify(await write(O, { items: [], read_everything: true })), await all(O, 'check_mailbox'), await all(O, 'update_card', { add_have: 'brine-making', witnesses: 'notes' })].join('\n');
  ok('F: after setup no reply says "setup"', !/\bsetup\b/i.test(later.replace(/"private_link[^\n]*/g, '')), (later.match(/[^\n]{0,60}\bsetup\b[^\n]{0,40}/i) || [''])[0]);
  ok('F: and none asks what they are working on this week', !/working on this week/i.test(later));
  ok('F: one date beside each item, in one clean phrase', msg.split('\n').filter((l) => /^\d+\. /.test(l) && /\(/.test(l)).every((l) => { const e = l.slice(l.lastIndexOf('(')).split(';').filter((p) => !/on your card until|it is settled/.test(p)).join(';'); return dates(e).length <= 1 && !/from your|\bfrom\b.*\bfrom\b/.test(e); }), msg); at(0); }

// A portal from before there was a setup, with a thin card: nothing is asked and nothing is called setup.
{ const O = fresh('gerd', { HANDLE: 'gerd@mazel', PERSONA: 'Keeps bees.', NEED: 'queen-breeder', HAVE: 'honey' });
  const r = await write(O, { items: [has('Can supply 200 jars of heather honey from 30 hives each August.', { where: 'bee notes' })], their_words: { heather: 9, hives: 8, 'honey': 7, jars: 6, queen: 5 }, read_everything: true });
  ok('F: on a card that is thin long after setup, the one question is not asked', !/working on this week/i.test(JSON.stringify(r)) && !/\bsetup\b/i.test(JSON.stringify(r)) && r.card_is === 'thin', JSON.stringify(r).slice(0, 300)); }

// At setup, with too little to read, it is asked, once.
{ const O = fresh('hale');
  let r = await write(O, { handle: 'hale@mazel', items: [], read_everything: true });
  ok('F: at setup, with nothing to read, the one question is asked', r.tell_them === 'What are you working on this week?' && r.setup === 'not started', JSON.stringify(r).slice(0, 200));
  r = await write(O, { handle: 'hale@mazel', persona: 'Keeps bees.', their_words: { heather: 9, hives: 8, honey: 7, jars: 6, queen: 5 }, items: [has('Can supply 200 jars of heather honey from 30 hives each August.', { from: 'said', where: 'what they said' })], read_everything: true });
  ok('F: at setup, with a card still thin, the message ends in it', /\n\nWhat are you working on this week\?$/.test(r.tell_them || '') && r.setup === 'not finished', (r.tell_them || JSON.stringify(r)).slice(-120));
  r = await write(O, { their_words: { heather: 9, hives: 8, honey: 7, jars: 6, queen: 5 }, items: [has('Can split 30 hives in a week each May, with queens raised here.', { from: 'said', where: 'what they said' })], read_everything: true });
  ok('F: and it is asked once', !/working on this week/i.test(JSON.stringify(r)), JSON.stringify(r).slice(0, 200)); }

// The record beside an item: one clean phrase, one date.
{ const O = fresh('ilse'); const rows = [
    ['calls with a healthcare client, Dec 14', '2026-12', 'calls with a healthcare client, Dec 14'],
    ['Dec 8 email about cyber partners', '2026-12-08', 'email about cyber partners, Dec 8'],
    ['what was said to the AI on Dec 15', '2026-12', 'what was said to the AI, Dec 15'],
    ['2026-12-04 governance deal record', '2026-12', 'governance deal record, Dec 4'],
    ['podcast episode 9 send, Nov 25', '2026-11', 'podcast episode 9 send, Nov 25'],
    ['proposal review call on December 16th', '2026-12', 'proposal review call, Dec 16'],
    ['market 12 stall notes', '2026-11', 'market 12 stall notes, Nov 2026'],
    ['notes from Oct 3 and Oct 9', '2026-12', 'notes, Dec 2026'],
    ['diligence readout, 14 Dec 2026', '2026-12-14', 'diligence readout, Dec 14'],
    ['Dec 2026 won deal through a partner', '2026-12', 'won deal through a partner, Dec 2026'],
    ['the review of May 2026 plans', '2026-12-10', 'review of plans, Dec 10']];
  const items = rows.map(([where, seen], k) => has(`Can run a cold-chain for ${100 + k} wheels from the cave to ${k + 2} cities.`, { where, seen }));
  const w = await write(O, { handle: 'ilse@mazel', persona: 'Makes cheese.', their_words: WORDS, items: [...items, VAT, HAND] });
  rows.forEach(([where, , want], k) => { const i = w.on_the_card.find((x) => x.text.includes(`for ${100 + k} wheels`)); ok(`F: "${where}" reads "${want}"`, !!i && i.from === want, i && i.from); });
  const said = JSON.parse(await call(O, 'find', { need_text: 'Looking for a welder who can mend a stainless steel press this month.' }));
  ok('F: what they said themselves reads "what you said", with the day', /\(what you said, Dec 17; on your card until Jan 16 2027\)/.test(said.tell_them || ''), said.tell_them); }

console.log(`words: ${pass} passed, ${fail} failed`); process.exit(fail ? 1 : 0);
