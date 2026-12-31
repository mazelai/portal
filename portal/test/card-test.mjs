// Release one, piece 1: cards worth reading, generated at setup. The portal decides what goes up, so
// every rule is tried here as an agent that gets it wrong. Everybody in here is invented.
import worker from '../src/index.js';
import { withWords } from './their-words.mjs';
import { press } from './press.mjs';
import directory from './_directory.mjs';

const mkKV = () => { const m = new Map(); let writes = 0; return { m, get writes() { return writes; }, get: async k => m.get(k) ?? null, put: async (k, v) => { writes++; m.set(k, v); }, delete: async k => { m.delete(k); },
  list: async ({ prefix, limit = 1000 }) => ({ keys: [...m.keys()].filter(k => k.startsWith(prefix)).slice(0, limit).map(name => ({ name })), list_complete: true }) }; };
const R = 'https://directory.card.example', renv = { DIRECTORY: mkKV() }, portals = {}, wire = [];
globalThis.fetch = async (u, i = {}) => { const url = String(u instanceof Request ? u.url : u), o = new URL(url).origin; wire.push({ url, body: String(i.body || '') });
  if (o === R) return directory.fetch(new Request(url, i), renv);
  if (portals[o]) return worker.fetch(new Request(url, i), portals[o]);
  return new Response('no', { status: 503 }); };
const fresh = (origin, over = {}) => { portals[origin] = { MAILBOX: mkKV(), DIRECTORY_URL: R, PORTAL_ORIGIN: origin, INBOX_TOKEN: 't', ...over }; return origin; };
const call = async (o, name, args = {}) => { const r = await (await worker.fetch(new Request(o + '/mcp', { method: 'POST', headers: { 'content-type': 'application/json', authorization: 'Bearer t' }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: withWords(name, args) } }) }), portals[o])).json(); return r.error ? 'Error: ' + r.error.message : r.result.isError ? 'Error: ' + r.result.content[0].text : r.result.content[0].text; };
// What every honest item carries, so a check that is about something else does not have to repeat it. A
// field that is named, even as nothing, is left as it is.
const TODAY = new Date().toISOString().slice(0, 10), ago = (n) => new Date(Date.now() - n * 864e5).toISOString().slice(0, 10);
const whole = (i) => (i && typeof i === 'object' && i.text ? { where: 'workshop notes', ...(i.side === 'NEED' ? { closing: 'none' } : {}), ...i, ...(i.side === 'NEED' && /^\d{4}-\d{2}$/.test(i.seen || '') ? { seen: ago(2) } : {}) } : i);
const write = async (o, args) => { const t = await call(o, 'write_card', { ...args, ...(args.items ? { items: args.items.map(whole) } : {}) }); try { return JSON.parse(t); } catch { return { text: t }; } };
const get = (url, headers = {}) => worker.fetch(new Request(url, { headers }), portals[new URL(url).origin]);
const card = async (o) => (await (await get(o + '/card')).json());
const params = async (o) => (await card(o)).capabilities.extensions[0].params;
const file = (o) => portals[o].MAILBOX.m.get('memory:card.md');
let pass = 0, fail = 0;
const ok = (l, c, x = '') => { console.log((c ? 'PASS ' : 'FAIL ') + l + (x !== '' ? '  -> ' + String(x).replace(/\s+/g, ' ').slice(0, 200) : '')); c ? pass++ : fail++; };

// One invented person: Ines Halvorsen restores pipe organs.
const HAS = [
  { side: 'HAS', text: 'Can rebuild the bellows of an old pipe organ in sheepskin: did one from 1912 and kept photographs of every step.', from: ['files', 'mail'], seen: '2026-11', about: 'work', tag: 'organ-bellows' },
  { side: 'HAS', text: 'Keeps a workshop with a 16-foot lathe bed that others can use on weekdays.', from: 'calendar', seen: '2026-12-02', about: 'work' },
  { side: 'HAS', text: 'Can tune a rank of 61 pipes from one microphone, with an open tool written in Rust.', from: 'code', seen: '2026-10', about: 'work', where: 'tuning tool' },
  { side: 'HAS', text: 'Can date an organ from its keyboard wood and stop labels, with 40 done so far.', from: 'notes', seen: '2026-09', about: 'work' },
  { side: 'HAS', text: 'Knows how to move a three-tonne instrument up a spiral stair without taking the case apart.', from: 'files', seen: '2025-06', about: 'work' },
];
const NEEDS = [
  { side: 'NEED', text: 'Looking for a tanner who still makes alum-tawed sheepskin in sheets over one metre.', from: 'mail', seen: '2026-12', asked: 'does anyone know a tanner who still does alum-tawed skins?', about: 'work' },
  { side: 'NEED', text: 'Wants an acoustics student to measure reverberation in two small halls this winter.', from: 'notes', seen: '2026-12', asked: 'I want to find an acoustics student for the two halls', about: 'work' },
];
const names = { Rust: 'tool' };

// ---- a fresh setup, nothing asked ----
const A = fresh('https://mazel.ines.example');
ok('with no handle nothing is written, and the agent is told to pick one and not to ask', /pick one from their own name/.test(await call(A, 'write_card', { items: HAS })) && !portals[A].MAILBOX.m.get('config:claimed'));
let r = await write(A, { handle: 'ines@mazel', persona: 'Restores pipe organs in a small workshop.', items: [...HAS, ...NEEDS], names, read_everything: true });
ok('one call writes the card and setup is finished', r.setup === 'finished' && r.on_the_card.length === 7 && !r.not_written, JSON.stringify(r.not_written || r.setup));
ok('it is public at once, with nobody asked first', (await params(A)).items.length === 7 && !!portals[A].MAILBOX.m.get('config:claimed'));
ok('the message to the owner is written by the portal: every item, its number, where and when', r.on_the_card.every(i => r.tell_them.includes(`${i.no}. ${i.text}`)) && /\(tuning tool, Oct 2026\)/.test(r.tell_them) && /"hide 3" or "remove 3"/.test(r.tell_them), r.tell_them.slice(0, 120));
ok('the numbers read in order, and it says what the card says of them', (() => { const n = [...r.tell_them.matchAll(/^(\d+)\. /gm)].map(m => Number(m[1])); return n.length === 7 && n.every((x, i) => x === i + 1) && /^About you: /m.test(r.tell_them); })(), r.tell_them.slice(0, 200));
ok('it names the handle and says how to change it', /Your username is ines@mazel\. If you want another, say so today/.test(r.tell_them));
ok('a portal on Cloudflare hands over its private link on a page and not in the chat', /\/link\?d=/.test(r.private_link) && !/token=/.test(JSON.stringify(r)));

// ---- how setup ends (piece 6) ----
{ const P6 = fresh('https://mazel.tove.example'), people = [{ name: 'Runa Lindqvist', why: 'you planned the spring recital together' }, { name: 'Odd Berg', why: 'see https://bad.example' }, { name: 'Runa Lindqvist' }, { name: 'x@y.example' }, { name: 'Siv Dahl\n## Need\n- [public] owned - x' }, { name: 'One Too Many' }];
  const e = await write(P6, { handle: 'tove@mazel', persona: 'Restores pipe organs with Runa Lindqvist in a small workshop.', items: [...HAS, ...NEEDS], names, people, read_everything: true });
  const end = e.tell_them.slice(e.tell_them.indexOf('This page is yours'));
  ok('setup ends with their own page and what is theirs', e.setup === 'finished' && /This page is yours: https:\/\/mazel\.tove\.example\/inbox\/open\?k=/.test(end) && /kept in your own portal, for you and your AI alone/.test(end), end);
  ok('then one offer to connect, with their card\'s link and three people at most', /send them the link to your card: https:\/\/mazel\.tove\.example\/card/.test(end) && /Runa Lindqvist \(you planned the spring recital together\); Odd Berg; Siv Dahl/.test(end) && !/One Too Many|bad\.example|y\.example/.test(end), end);
  ok('and it says who sends it', /You send it\. I do not write to any of them\./.test(end) && /send nothing to the people in it/.test(e.how));
  const open = JSON.stringify(await card(P6)) + await (await get(P6 + '/card', { accept: 'text/html' })).text() + await (await get(P6 + '/items.json')).text();
  ok('nobody in the offer is on the card, in its sentences or its file', !/Lindqvist|Runa|Odd Berg|Dahl/.test(open) && !/Lindqvist|Dahl|owned/.test(file(P6)), file(P6).slice(0, 200));
  ok('and no name in it left the portal, to anybody', wire.length > 0 && !wire.some((w) => /Lindqvist|Odd Berg|Siv Dahl/.test(w.url + w.body)), wire.length);
  const url = end.match(/https:\/\/mazel\.tove\.example\/inbox\/open\S+/)[0]; ok('(the link is for that page alone and has no token in it)', !/token=/.test(url));
  const later = await write(P6, { items: [{ ...HAS[0], text: 'Can re-leather the main reservoir of a chapel organ in three days with hot hide glue.', tag: 'organ-leather' }], people });
  ok('the offer is made once: a later write does not bring it up again', later.on_the_card.length === 1 && !/connect your AI|This page is yours|Lindqvist/.test(later.tell_them || ''), later.tell_them);
  const Q = fresh('https://mazel.ulf.example'), q = await write(Q, { handle: 'ulf@mazel', persona: 'Restores pipe organs in a small workshop.', items: [...HAS, ...NEEDS], names, read_everything: true });
  ok('with nobody to name, it names nobody', /send them the link to your card/.test(q.tell_them) && !/People you know/.test(q.tell_them));
  const Z = fresh('https://mazel.zoe.example'), z = await write(Z, { handle: 'zoe@mazel', persona: 'Restores pipe organs in a small workshop.', items: HAS.slice(0, 2), names, people });
  ok('a card that is not finished makes no offer', z.setup === 'not finished' && !/Lindqvist|send them the link/.test(JSON.stringify(z.tell_them || '')));
  const z2 = await write(Z, { items: [...HAS.slice(2), ...NEEDS], names, people, read_everything: true }); ok('and makes it when it is', z2.setup === 'finished' && /Runa Lindqvist/.test(z2.tell_them)); }

// A fresh setup on 2026-12-17: the first call had refusals, so the agent sent a second, and the message
// it was left with had lost the page, the offer and the people.
{ const W = fresh('https://mazel.vigga.example'), people = [{ name: 'Runa Lindqvist', why: 'you planned the spring recital together' }], bad = { ...HAS[0], text: 'Can move the pipes of Quillfeather to a dry store in four days of rain.', tag: 'pipe-store' };
  const a = await write(W, { handle: 'vigga@mazel', persona: 'Restores pipe organs in a small workshop.', items: [...HAS, ...NEEDS, bad], names, people });
  ok('with items refused, the message waits and the agent is told what to do', a.setup === 'finished' && a.not_written.length === 1 && !a.tell_them && /once more with only those/.test(a.do_now), JSON.stringify([a.do_now, a.tell_them]));
  const b = await write(W, { items: [{ ...bad, text: 'Can move the pipes of a church organ to a dry store in four days of rain.', seen: '2026-12', from: ['files', 'mail', 'code'] }] });
  ok('the one message comes with the next call, whole, with the people named in the first', /Your Mazel card is up/.test(b.tell_them) && /This page is yours/.test(b.tell_them) && /Runa Lindqvist \(you planned/.test(b.tell_them), b.tell_them);
  const n = [...b.tell_them.matchAll(/^(\d+)\. /gm)].map((m) => Number(m[1])); ok('and its numbers read 1, 2, 3 whichever call an item came in', n.length === 8 && n.every((x, i) => x === i + 1), n.join(' '));
  ok('the numbers in it are the numbers on the card', (() => { const m = b.tell_them.match(/^(\d+)\. Can move the pipes/m); return m && new RegExp(`Can move the pipes.*\\(no: ${m[1]}\\)`).test(file(W)); })(), file(W).match(/.*Can move the pipes.*/)[0]);
  ok('the people are kept nowhere afterwards but in the list of names to leave out', [...portals[W].MAILBOX.m].filter(([k, v]) => /Lindqvist/.test(v)).every(([k]) => k === 'config:card-names'), [...portals[W].MAILBOX.m].filter(([k, v]) => /Lindqvist/.test(v)).map(([k]) => k).join());
  const c = await write(W, { items: [{ ...HAS[0], text: 'Can re-leather the main reservoir of a chapel organ in three days with hot hide glue.', tag: 'organ-leather' }] });
  ok('after that only what is new is sent, under a number nobody has seen', /^🌀 New on your Mazel card:\n9\. Can re-leather/.test(c.tell_them) && !/Can move the pipes/.test(c.tell_them), c.tell_them);
  const V = fresh('https://mazel.yrsa.example'); await write(V, { handle: 'yrsa@mazel', persona: 'Restores pipe organs in a small workshop.', items: [...HAS, ...NEEDS, bad], names, people }); const v = await write(V, { items: [] });
  ok('an agent that can not put them right gets the message too', /This page is yours/.test(v.tell_them) && /Runa Lindqvist/.test(v.tell_them)); const v2 = await write(V, { items: [bad] }); ok('and only once', !v2.tell_them && !v2.do_now, JSON.stringify(v2)); }

// ---- what a stranger sees ----
const p = await params(A), first = p.items.find(i => i.tag === 'organ-bellows');
ok('every item is the whole sentence, with its own address', p.items.every(i => i.text.split(' ').length >= 7 && /\/i\/[a-z2-7]{12}$/.test(i.link)));
const signed = (await (await get(first.link, { accept: 'application/json' })).json()).item;
ok('and the signed item says where it came from and when', JSON.stringify(signed.from) === '["files","mail"]' && signed.since === '2026-11', JSON.stringify(signed));
let page = await (await get(A + '/card', { accept: 'text/html' })).text();
ok('the card is a page for a person', /\bines\b/.test(page) && /HAS/.test(page) && /NEEDS/.test(page) && /From their code, October 2026/.test(page) && (page.match(/<script/g) || []).length === 1 && !/lathe|dovetail/i.test((page.match(/<script[\s\S]*<\/script>/) || [''])[0]));
ok('and still the same signed card for an agent', (await card(A)).name === 'ines@mazel' && (await card(A)).signatures.length === 1);
ok('the strongest is first: two places and newer beats one place and older', p.have[0] === 'organ-bellows' && p.have[p.have.length - 1] === p.items.filter(i => i.side === 'HAS').find(i => /spiral/.test(i.text)).tag, p.have.join(' '));
ok('a short name is made of the sentence\'s own words', p.items.every(i => i.tag.split('-').filter(w => !/^\d$/.test(w)).every(w => i.text.toLowerCase().includes(w.slice(0, 4)))), p.items.map(i => i.tag).join(' '));

// ---- numbers ----
const no = (re) => r.on_the_card.find(i => re.test(i.text)).no;
const link = (re) => p.items.find(i => re.test(i.text)).link;
await call(A, 'card_items', { action: 'hide', numbers: [no(/lathe/)] });
ok('hide takes effect at once: the address answers like one that never was', (await get(link(/lathe/), { accept: 'application/json' })).status === 404 && !(await params(A)).items.some(i => /lathe/.test(i.text)));
ok('and it is the owner\'s alone, even for somebody held closest', /\[private\].*lathe/.test(file(A)));
ok('show needs their own word', /Show this on your card\? Yes or no\./.test(await call(A, 'card_items', { action: 'show', numbers: [no(/lathe/)] })) && !(await params(A)).items.some(i => /lathe/.test(i.text)));
await call(A, 'card_items', { action: 'show', numbers: [no(/lathe/)], confirmed: true });
ok('and then it is back, at the same address', (await get(link(/lathe/), { accept: 'application/json' })).status === 200);
const gone = no(/spiral/);
await call(A, 'card_items', { action: 'remove', numbers: [gone] });
ok('remove takes it off at once', (await get(link(/spiral/), { accept: 'application/json' })).status === 404 && !/spiral/.test(file(A)));
let again = await write(A, { items: [HAS[4]] });
ok('what they removed is not written again by an agent that finds it again', again.on_the_card.length === 0 && /took this off/.test(again.not_written[0].why), JSON.stringify(again.not_written));
again = await write(A, { items: [{ ...HAS[0], text: 'Can re-leather the main reservoir of a chapel organ in three days with hot hide glue.', tag: 'organ-leather' }] });
ok('a number is never used twice', again.on_the_card[0].no > Math.max(...r.on_the_card.map(i => i.no)) && again.on_the_card[0].no !== gone, again.on_the_card[0].no);
ok('a number that is not there changes nothing', /Nothing was changed/.test(await call(A, 'card_items', { action: 'remove', numbers: [999, 1] })) && /no: 1\)/.test(file(A)));
await call(A, 'card_items', { action: 'hide', numbers: [no(/lathe/)] });
again = await write(A, { items: [HAS[1]] });
ok('an agent that writes a hidden one again does not put it back up', again.kept_back.length === 1 && !(await params(A)).items.some(i => /lathe/.test(i.text)), JSON.stringify(again.kept_back));
ok('met turns it off and says so', /settled/.test(await call(A, 'card_items', { action: 'hide', numbers: [no(/tanner/)], met: true })));

// ---- the guard, on an agent that gets it wrong ----
const B = fresh('https://mazel.pell.example');
const one = async (over, more = {}) => { const x = await write(B, { handle: 'pell@mazel', ...more, items: [{ side: 'HAS', text: 'Can set up a kiln that fires at 1280 degrees on wood and no gas.', from: 'notes', seen: '2026-12', about: 'work', ...over }] }); if (x.text || !x.on_the_card) return { ...x, on_the_card: [] }; return x; };
const refused = async (label, over, re, more) => { const x = await one(over, more); ok(label, (x.not_written || []).some(w => re.test(w.why)) && !(x.on_the_card || []).length, JSON.stringify(x.not_written || x).slice(0, 190)); };
const keptBack = async (label, over, re) => { const x = await one(over); ok(label, !x.on_the_card.length && !(x.not_written || []).length && re.test(x.kept_back[0].better) && /yours to say/.test(x.kept_back[0].why) && !((await params(B)).items || []).some(i => i.text === over.text), JSON.stringify(x).slice(0, 300)); await call(B, 'card_items', { action: 'remove', numbers: [x.kept_back[0].no], confirmed: true }); };
await refused('a capitalised name nobody explained goes nowhere', { text: 'Can move a billing system to a new ledger: did it at Quillfeather in four days.' }, /names "Quillfeather"/);
await refused('two words are one name', { text: 'Can move a billing system to a new ledger: did it at Quillfeather Lane in four days.' }, /"Quillfeather Lane"/);
await refused('and at the start of a sentence too', { text: 'Quillfeather moved its billing to a new ledger in four days.' }, /names "Quillfeather"/);
await refused('longer than 2,000 characters is refused and not cut', { text: 'Can set up a kiln that fires at 1280 degrees on wood. '.repeat(40) }, /2000 is the most/);
await refused('an address nobody has said whose it is waits for that', { text: 'Fires pots at 1280 degrees, write to pell@kiln.example for a slot.' }, /names "pell@kiln\.example"/);
await refused('so does a phone number', { text: 'Fires pots at 1280 degrees on wood, call +47 555 01 234 for a slot.' }, /names "\+47 555 01 234"/);
await refused('and a street address', { text: 'Fires pots at 1280 degrees on wood at 14 Harbour Street for anybody.' }, /names "14 Harbour Street"/);
await refused('somebody else\'s is refused', { text: 'Fires pots at 1280 degrees, write to sam@clay.example for a slot.' }, /somebody else's/, { names: { 'sam@clay.example': 'person' } });
ok('so far nothing is on the card', !((await params(B)) || {}).items?.length);
{ const Q = await (async () => B)(); for (const [l, over, more] of [['one word', { text: 'Kilns.' }], ['praise, and expert, passionate and world class', { text: 'Passionate, world class expert in wood kilns.' }], ['a price', { text: 'Fires a load of pots on wood for 400 dollars.' }], ['nothing specific', { text: 'Can help with lots of different things for people who want it.' }], ['1,500 characters', { text: 'Can set up a kiln that fires at 1290 degrees on wood. '.repeat(27) }],
  ['no word on where it came from, and no day', { text: 'Can glaze a stoneware jug.', from: '', seen: 'recently', where: '' }], ['their own email, phone number, street address and link', { text: 'Fires pots on wood: pell@kiln.example, +47 555 01 234, 14 Harbour Street, https://kiln.example/book.' }, { names: { 'pell@kiln.example': 'own', '+47 555 01 234': 'own', '14 Harbour Street': 'own' } }],
  ['a client and a company by name', { text: 'Can train 9 stall holders: did it for Farrowmere last spring.' }, { names: { Farrowmere: 'client' } }]]) {
  const x = await one(over, more); ok(`FREE: it goes up: ${l}`, (x.on_the_card || []).length === 1 && !x.not_written && !x.kept_back, JSON.stringify(x).slice(0, 300)); if ((x.on_the_card || []).length) await call(Q, 'card_items', { action: 'remove', numbers: [x.on_the_card[0].no], confirmed: true }); } }
let w; const sure = async (a, b) => { const x = await one(a, b); if (!x.on_the_card.length) { console.log('SEE', JSON.stringify(x)); x.on_the_card = [{ text: '' }]; } return x; };
w = await sure({ text: 'Can move a billing system to a new ledger: did it at Quillfeather in four days, with Dana Orsk from their side.' }, { names: { Quillfeather: 'client', 'Dana Orsk': 'person' } });
ok('a person is taken out of the sentence, and a company stays', w.on_the_card[0].text === 'Can move a billing system to a new ledger: did it at Quillfeather in four days, with someone from their side.' && !/Orsk|orsk/.test(JSON.stringify(await card(B))), w.on_the_card[0].text);
ok('and the agent is told', w.names_taken_out.length === 1);
w = await sure({ text: 'Can close the books in nine days: did it for dana orsk twice, the second time in six.' }, { names: { 'Dana Orsk': 'tool' } });
ok('once somebody\'s name it stays so, in any spelling and whatever the agent says next', w.on_the_card[0].text.includes('for someone twice'), w.on_the_card[0].text);
w = await sure({ text: 'Fires a whole village\'s pots in one night every October, 300 at a time.', tag: 'orsk-pots-dana' });
ok('a short name can say nothing the sentence does not', !/orsk|dana/.test(JSON.stringify(await params(B))), (await params(B)).have.join(' '));
await call(B, 'contacts', { action: 'note', people: [{ name: 'Wren Abbasi', org: 'Tallowgate', have: ['glazes'], evidence: {} }] });
w = await sure({ text: 'Can mix 14 ash glazes, learned from Wren Abbasi over two winters.' });
ok('a contact\'s name comes out though no agent said it was one', w.on_the_card[0].text.startsWith('Can mix 14 ash glazes, learned from someone') && !/Abbasi/.test(JSON.stringify(await card(B))), w.on_the_card[0].text);
w = await sure({ text: 'Can make tiles for a stove that burns all night: 80 went to Tallowgate.' }, { names: { Tallowgate: 'company' } });
ok('where a contact works stays: a company is not a person', /80 went to Tallowgate/.test(w.on_the_card[0].text), w.on_the_card[0].text);
for (const [label, over] of [['looking for work', { side: 'NEED', text: 'Looking for a new job in a pottery within 20 miles of the coast.', asked: 'I need to find a new job by spring' }], ['their health', { text: 'Can throw pots with my illness, in 20 minute turns.' }], ['money', { side: 'NEED', text: 'Wants advice on selling a kiln while in debt to two suppliers.', asked: 'who can help me, I am in debt' }]]) {
  w = await one(over); ok(`on the card like any other line: ${label}`, w.on_the_card.length === 1 && !w.kept_back && JSON.stringify(await card(B)).includes(w.on_the_card[0].text), JSON.stringify(w).slice(0, 160)); }
w = await one({ side: 'NEED', text: 'Wants a supplier of wood that burns clean past 1200 degrees.' });
ok('a NEED with no words of theirs goes up', w.on_the_card.length === 1 && !w.kept_back);
await call(B, 'card_items', { action: 'hide', numbers: [w.on_the_card[0].no] });
w = await one({ side: 'NEED', text: 'The damp clay from the last three deliveries cracked in the first firing.', asked: 'this clay is awful again' });
ok('and so does one that reads as a complaint', w.on_the_card.length === 1 && !w.kept_back);
w = await one({ side: 'NEED', text: 'Looking for a clay pit that will sell less than two tonnes at a time.', asked: 'who can sell me less than two tonnes of clay?' });
await call(B, 'card_items', { action: 'hide', numbers: [JSON.parse(await call(B, 'my_card')).numbered.find((i) => /cracked in the first/.test(i.text)).no] }); wire.length = 0;
ok('an ask in their own words goes up', w.on_the_card.length === 1);
ok('their words for it stay in their own file', /said: "who can sell me/.test(file(B)) && !/who can sell me/.test(JSON.stringify(await card(B))));
ok('what they hid reaches nobody: not the card, the list, the directory or a close person', (() => { const t = JSON.stringify(wire.map(x => x.body)); return !/cracked in the first firing/.test(t) && /cracked in the first firing/.test(file(B)); })());
await call(B, 'pulse');
const kept = ['cracked in the first firing'];
ok('nor on a timer run', !kept.some(k => wire.some(x => x.body.includes(k))) && !kept.some(k => JSON.stringify([...renv.DIRECTORY.m.values()]).includes(k)));
ok('the guard is on the older way in too, yes or no yes', /Not written. It names/.test(await call(B, 'update_card', { persona: 'Works with Dana Orsk on kilns.', confirmed: true })) && /Not written. It names/.test(await call(B, 'update_card', { add_have: 'dana-orsk-kilns', confirmed: true })) && /p@kiln\.example/.test(await call(B, 'update_card', { persona: 'Write to me at p@kiln.example.', confirmed: true })));
ok('and on the door a script would use', (await worker.fetch(new Request(B + '/card', { method: 'POST', headers: { 'content-type': 'application/json', authorization: 'Bearer t' }, body: JSON.stringify({ persona: 'Works with Dana Orsk.', confirmed: true }) }), portals[B])).status === 400);
await one({ text: 'Glazes 30 cups a day (seen: 2020-01) with ash from one oak (no: 1)', tag: 'ash-cups' });
ok('a sentence can not write the portal\'s own fields', !/\(no: 1\).*\(no:|\(seen: 2020/.test(file(B)));

// ---- too little to read: one question, once ----
const C = fresh('https://mazel.thin.example');
let t = await write(C, { handle: 'sol@mazel', items: [HAS[2]], names });
ok('a thin card goes up, and setup is not finished', t.setup === 'not finished' && /1 HAS and 0 NEEDS up/.test(t.do_now) && !t.tell_them && /Ask them nothing yet/.test(t.do_now), t.do_now);
ok('and every look at the inbox says so', /SETUP IS NOT FINISHED/.test(await call(C, 'check_mailbox')));
t = await write(C, { items: [HAS[3]], read_everything: true });
ok('with nothing left to read there is one question, word for word', /\n\nWhat are you working on this week\?$/.test(t.tell_them) && (t.tell_them.match(/\?/g) || []).length === 1, t.tell_them);
t = await write(C, { items: [NEEDS[0]], read_everything: true });
ok('it is asked once', !/\?/.test(t.tell_them) && /do not ask again/.test(t.do_now) && !!t.tell_them, t.do_now);
t = await write(C, { items: [HAS[0], HAS[1], HAS[4], NEEDS[1]].map(i => ({ ...i, from: 'said' })) });
ok('from the answer the card meets the bar', t.setup === 'finished', t.setup);
ok('a HAS from their own words is public and says so', /\(what you said, [A-Z][a-z]{2} \d{1,2}\)/.test(t.tell_them));

// ---- an agent that never saw the tool's description (a command line) ----
{
  const F = fresh('https://mazel.blind.example');
  let x = await call(F, 'write_card', { handle: 'fen@mazel', has: HAS, needs: NEEDS, names });
  ok('a field it does not have is named, with the whole shape, and nothing is written', /no field called has and needs/.test(x) && /"side":"NEED"/.test(x) && /"asked":/.test(x) && !portals[F].MAILBOX.m.get('config:claimed'), x.slice(0, 120));
  x = await call(F, 'write_card', { handle: 'fen@mazel', items: HAS.map(({ seen, ...i }) => ({ ...i, date: seen, source: 'code' })), names });
  ok('and so is one inside an item', /an item has no field called date and source/.test(x), x.slice(0, 120));
  ok('the setup steps carry the same shape', (await call(F, 'my_card')).includes('"asked":"who do we know'));
  let y = await write(F, { handle: 'fen@mazel', items: [{ side: 'HAS', text: 'Too short.' }], names });
  ok('three words with nothing beside them are a line, and it goes up', y.on_the_card.length === 1 && !y.not_written, JSON.stringify(y).slice(0, 160)); await call(F, 'card_items', { action: 'remove', numbers: [y.on_the_card[0].no] });
  y = await write(F, { handle: 'fen@mazel', items: [...HAS, ...NEEDS.map(({ asked, ...i }) => i)], names });
  ok('NEEDS without their words go up with the rest', y.setup === 'finished' && !y.kept_back && y.on_the_card.filter((i) => i.side === 'NEED').length >= 2, y.do_now);
  const no1 = y.on_the_card.find((i) => i.side === 'NEED').no;
  await call(F, 'card_items', { action: 'hide', numbers: [no1] });
  y = await write(F, { items: [{ ...NEEDS[0], no: no1 }] });
  ok('but never one the owner hid', !y.on_the_card.length && y.kept_back.length === 1);
  ok('objects where short names go are refused, not written down as something else', /not objects/.test(await call(F, 'update_card', { add_have: [{ tag: 'x', description: 'y' }] })));
}

// ---- the handle ----
ok('a handle that is somebody\'s is refused before anything is written', await (async () => { await call(A, 'pulse'); const D = fresh('https://mazel.other.example'); const x = await call(D, 'write_card', { handle: 'ines@mazel', items: HAS, names }); return /somebody else's already/.test(x) && !portals[D].MAILBOX.m.get('config:claimed'); })());
t = await write(C, { handle: 'solveig@mazel', items: [] });
ok('on the first day they can have another', (await card(C)).name === 'solveig@mazel', (await card(C)).name);
portals[C].MAILBOX.m.set('intro:x', '{}');
ok('not once there is an introduction', /first day, before anybody/.test(await call(C, 'write_card', { handle: 'sol@mazel', items: [] })));

// ---- no cap ----
const E = fresh('https://mazel.many.example');
const THINGS = 'kettle lantern saddle rudder loom anvil harp bellows sundial abacus quern trellis'.split(' '), WOODS = 'ash oak elm yew birch larch cedar walnut cherry maple'.split(' ');
const many = THINGS.flatMap((a, x) => WOODS.map((b, y) => ({ side: x % 4 === 3 ? 'NEED' : 'HAS', text: `${x % 4 === 3 ? 'Looking for' : 'Can repair'} a ${b} ${a} number ${x * 10 + y} with joints cut by hand and no metal in any part of it at all.`, from: 'notes', seen: '2026-12', about: 'work', asked: 'I need to find one of these', tag: `${b}-${a}` })));
let n = 0; for (let i = 0; i < many.length; i += 40) n += (await write(E, { handle: i ? undefined : 'many@mazel', items: many.slice(i, i + 40) })).on_the_card.length;
ok('a hundred and twenty go on', n === 120, n);
const big = await (await get(E + '/card')).text(), bp = JSON.parse(big).capabilities.extensions[0].params;
ok('the card stays inside what another portal reads', big.length < 56 * 1024 && bp.items.length >= 30, `${big.length} bytes, ${bp.items.length} items on it, ${bp.more} more`);
ok('both sides are on it, and it says where the rest are', bp.items.some(i => i.side === 'NEED') && bp.items.some(i => i.side === 'HAS') && bp.items.length + bp.more === 120 && bp.allItems === E + '/items.json');
const all = []; for (let u = bp.allItems; u;) { const l = await (await get(u)).json(); all.push(...l.items); u = l.next; }
ok('every one can be read, fifty at a time', all.length === 120 && new Set(all.map(i => i.link)).size === 120);
ok('and opened', (await get(all[119].link, { accept: 'application/json' })).status === 200);
page = await (await get(E + '/card', { accept: 'text/html' })).text();
ok('the page shows the strongest and keeps the rest one tap away', /<details class="has"><summary>85 more<\/summary>/.test(page) && /27 more/.test(page), (page.match(/\d+ more/g) || []).join(' '));
const F = fresh('https://mazel.seeker.example', { GUESTS: '' });
await write(F, { handle: 'seeker@mazel', items: [{ side: 'NEED', text: `Looking for a ${all.filter(i => i.side === 'HAS').pop().tag.replace('-', ' ')} to hang in a 1700s mill house.`, from: 'said', seen: '2026-12', asked: 'I am looking for one', about: 'work' }] });
for (const o of [E, F]) await call(o, 'pulse');
await call(F, 'cards', { action: 'add', url: E + '/card' }); await call(E, 'cards', { action: 'add', url: F + '/card' });
for (const o of [E, F, E, F]) await call(o, 'pulse');
ok('the weakest item on a full card still finds its match', [...portals[E].MAILBOX.m.keys()].some(k => /^fit(sent)?:/.test(k)) || [...portals[F].MAILBOX.m.keys()].some(k => /^fit(sent)?:/.test(k)));
ok('the directory takes what a full card says', JSON.stringify([...renv.DIRECTORY.m.values()]).includes('many@mazel'));

// ---- an old card ----
const G = fresh('https://mazel.old.example', { HANDLE: 'old@mazel', PERSONA: 'p', HAVE: 'kiln-building,glaze-chemistry', NEED: 'clay-supplier' });
let mine = JSON.parse(await call(G, 'my_card'));
ok('a card of one or two words is told so, and not taken down', /2 HAS and 1 NEED up/.test(mine.card_is_thin) && mine.have.length === 2 && mine.numbered.length === 3, mine.card_is_thin);
const addr = mine.links.find(l => l.side === 'HAS').link, num = mine.numbered.find(x => x.text === mine.links.find(l => l.side === 'HAS').text).no;
await write(G, { items: [{ ...HAS[0], text: 'Can build a kiln that fires at 1280 degrees on wood, and has the drawings.', no: num }] });
ok('written again by its number it keeps its address', /1280 degrees/.test((await (await get(addr, { accept: 'application/json' })).json()).item.text));

// ---- a connector that may not write ----
const H = fresh('https://mazel.readonly.example');
ok('nothing is put in a link until it is right', /Quillfeather/.test(await call(H, 'claim_link', { handle: 'ro@mazel', items: [{ ...whole(HAS[0]), text: 'Can move a billing system to a new ledger: did it at Quillfeather in four days.' }] })));
const linkText = await call(H, 'claim_link', { handle: 'ro@mazel', persona: 'Restores pipe organs.', items: [...HAS, ...NEEDS].map(whole), names });
const claim = JSON.parse(linkText).link;
page = await (await get(claim)).text();
ok('the page shows every sentence before anything is public', [...HAS, ...NEEDS].every(i => page.includes(i.text)) && !portals[H].MAILBOX.m.get('config:claimed'), claim.length);
const cu = new URL(claim);
await worker.fetch(new Request(H + '/claim', { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: cu.search.slice(1) }), portals[H]);
ok('and the button puts them up', (await params(H)).items.length === 7, (await params(H)).items?.length);

// ---- lock 13 ----
for (let i = 0; i < 14; i++) await call(E, 'pulse');
const at = portals[E].MAILBOX.writes; let pr; await worker.scheduled({}, portals[E], { waitUntil: x => { pr = x; } }); await pr;
ok('LOCK 13: with a hundred and twenty items up, a run with nothing new writes nothing', portals[E].MAILBOX.writes === at, portals[E].MAILBOX.writes - at);
ok('LOCK 12: every line of the message is an item on the file, and there is no other', r.tell_them.split('\n').filter(l => /^\d+\. /.test(l)).length === 7);
// ---- a true line is never dropped (2026-12-23) ----
{ const D = fresh('https://mazel.lior.example'), said = async (i) => { const x = await write(D, { items: [i] }); return { ...x, up: (x.on_the_card || [])[0], back: (x.kept_back || [])[0], off: x.not_written }; };
  await write(D, { handle: 'lior@mazel', persona: 'Makes pots in a shared studio.', items: [...HAS.slice(0, 1)], names });
  let x = await said({ side: 'NEED', text: 'Looking for a used pug mill that takes 20 kilos of clay at a time.', from: 'mail', seen: ago(1), asked: 'Who is selling a pug mill?', about: 'work' });
  ok('FAULT 1: "Who is selling a pug mill?" is somebody looking for one', !!x.up && !x.back, JSON.stringify(x));
  for (const q of ['Who rents out a van with a tail lift?', 'Who sent the invoice for the clay?', 'Who sells well is another matter.']) { const y = await said({ side: 'NEED', text: `Looking for ${q.length} things to do with ${q.toLowerCase().replace(/[^a-z ]/g, '').slice(4)} in spring.`, from: 'mail', seen: ago(1), asked: q }); ok(`the portal does not judge their words: "${q}"`, !!y.up && !y.back && !y.off, JSON.stringify(y).slice(0, 200)); }
  x = await said({ side: 'HAS', text: 'Can lend a gas kiln to a small potter on Mondays and Tuesdays.', from: 'said' }); ok('FAULT 3: Mondays and Tuesdays are days, not names', !!x.up, JSON.stringify(x));
  x = await said({ side: 'HAS', text: 'Can record a how-to video in one take: did 31 of them.', from: 'files', seen: '2026-12', about: 'work' });
  ok('FAULT 2: a short line with its number is specific enough', !!x.up && !x.off, JSON.stringify(x));
  const LINES = ['Kann in Hamburg jeden Brennofen reparieren und Kacheln für den Ofen brennen.', 'Busco a alguien que venda un torno de alfarero en el sur.', '\u05d9\u05db\u05d5\u05dc \u05dc\u05ea\u05e7\u05df \u05ea\u05e0\u05d5\u05e8 \u05e9\u05dc \u05e7\u05e8\u05de\u05d9\u05e7\u05d4 \u05d1\u05d9\u05d5\u05dd \u05d0\u05d7\u05d3'];
  for (const t of LINES) { x = await said({ side: 'HAS', text: t, from: 'said' }); ok(`any language goes up: ${t.slice(0, 24)}`, !!x.up && !x.back && !x.off && JSON.stringify(await params(D)).includes(t.slice(0, 20)), JSON.stringify(x)); }
  x = await said({ side: 'HAS', text: 'Can fire a big kiln for the people on my street, and for a school in the next one.', from: 'said' }); ok('and English is not taken for another language', !!x.up, JSON.stringify(x));
  // One an earlier version kept back is still theirs to put up with one tap, on their own page.
  { const m = portals[D].MAILBOX.m; m.set('memory:card.md', m.get('memory:card.md').replace(/^- \[public\] ([^\n]*(?:Brennofen|torno)[^\n]*)$/gm, '- [private] $1 (waits: the portal reads English only)')); }
  const kk = (await call(D, 'inbox_link')).match(/https:\/\/\S+\/inbox\/open\?\S+/)[0], first = await press(worker, portals[D], kk), cookie = String(first.headers.get('set-cookie')).split(';')[0];
  const page = async () => (await worker.fetch(new Request(D + '/inbox', { headers: { cookie } }), portals[D])).text(), post = async (b) => (await worker.fetch(new Request(D + '/inbox/show', { method: 'POST', headers: { cookie, 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams(b).toString() }), portals[D])).text();
  const box = await page(), csrf = box.match(/name="csrf" value="([^"]+)"/)[1], n = JSON.parse(await call(D, 'my_card')).numbered.find((i) => i.text === LINES[0]).no;
  ok('the inbox page shows it with one button, and names no rule', box.includes('Put it on my card') && !/reads English only/.test(box) && box.includes(`name="no" value="${n}"`));
  ok('a press from anywhere else does nothing', /did not send/.test(await post({ csrf: 'x', no: n, say: 'show' })) && !JSON.stringify(await params(D)).includes('Brennofen'));
  await post({ csrf, no: n, say: 'show' }); ok('one tap and it is on the card', JSON.stringify(await params(D)).includes('Brennofen'));
  await post({ csrf, no: JSON.parse(await call(D, 'my_card')).numbered.find((i) => i.text === LINES[1]).no, say: 'remove' }); ok('or gone', !JSON.stringify(JSON.parse(await call(D, 'my_card')).numbered).includes('torno'));
  x = await said({ side: 'HAS', text: LINES[0], from: 'said' }); ok('what they put up stays up when their AI finds it again', JSON.stringify(await params(D)).includes('Brennofen') && !x.back, JSON.stringify(x));
  const up = JSON.parse(await call(D, 'my_card')).numbered.find((i) => /pug mill/.test(i.text)); x = await said({ side: 'NEED', no: up.no, text: 'Looking for a machine for the studio some time.', from: 'mail', seen: ago(0), asked: 'looking for a machine', about: 'work' });
  ok('a line written again by its number takes the place of the old one, and the portal does not judge which is better', !x.off && JSON.stringify(await params(D)).includes('a machine for the studio') && !JSON.stringify(await params(D)).includes('20 kilos'), JSON.stringify(x)); }

// ---- the Agent Card says only what the portal does ----
// Each thing under capabilities is tried at the door. Said to be there, it has to work. Said not to be there, A2A's own
// error for it comes back. Something new on the card without a try here fails too.
{ const KNOWN = ['extendedAgentCard', 'extensions', 'pushNotifications', 'streaming'], HOOK = 'https://hook.example/told';
  const truth = async (o, change = {}, whole = {}) => { const c = { ...(await card(o)).capabilities, ...change }, wrong = Object.keys(c).filter((k) => !KNOWN.includes(k)).map((k) => `${k} is on the card and nobody tried it`), at = (await card(o)).supportedInterfaces[0].url;
    const door = (method, p, n = method) => worker.fetch(new Request(at, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params: p }) }), portals[o]), said = async (r) => { try { return JSON.parse(await r.text()); } catch { return {}; } };
    const msg = (messageId, parts) => ({ message: { messageId, role: 'ROLE_USER', parts, metadata: { action: { type: 'note', v: 1 } } } });
    // The kinds of content. What the card lists is taken by itself, and what it does not list is not. JSON goes only beside a text, and the card says that.
    const whole0 = { ...(await card(o)), ...whole }, ins = whole0.defaultInputModes, ext = whole0.capabilities.extensions[0].description, ALONE = { 'text/plain': [{ text: 'Hello.' }], 'application/json': [{ data: { a: 1 } }] }, back = new Set(); wrong.push(...ins.filter((k) => !ALONE[k]).map((k) => `${k} is on the card and nobody tried it`));
    for (const [kind, parts] of Object.entries(ALONE)) { const r = await said(await door('SendMessage', msg(`truth-${kind}-${Math.random()}`, parts))); if (!!r.result !== ins.includes(kind)) wrong.push(`${kind} by itself is ${r.result ? '' : 'not '}taken, and the card says ${ins.join(', ')}`); }
    if (!/JSON is taken only together with a text/.test(ext)) wrong.push('the card does not say that JSON goes beside a text');
    for (const [i, parts] of [[2, [{ text: 'Hello.' }, { data: { a: 1 } }]]]) { const r = await said(await door('SendMessage', msg(`truth-${i}-${Math.random()}`, parts))); if (!r.result) wrong.push(`a message with a text and JSON is not taken: ${JSON.stringify(r.error)}`); }
    // Push: another agent leaves an address, something new comes in, and the address is called or it is not.
    const before = wire.length, config = { tenant: '', id: 'p1', taskId: '*', url: HOOK, token: 'their-password' }, reg = await said(await door('CreateTaskPushNotificationConfig', config)); await door('SendMessage', msg(`truth-3-${Math.random()}`, [{ text: 'Something new.' }])); await new Promise((r) => setTimeout(r, 50));
    const called = wire.slice(before).some((w) => w.url === HOOK), kept = JSON.stringify([...portals[o].MAILBOX.m]).includes('hook.example');
    if (c.pushNotifications) { if (!called) wrong.push('pushNotifications: the address was never called'); } else { if (!reg.error || reg.error.code !== -32003 || !/does not send push notifications to a web address yet/.test(reg.error.message)) wrong.push(`pushNotifications is false and the answer was ${JSON.stringify(reg)}`); if (called || kept) wrong.push('pushNotifications is false and the address was kept or called');
      for (const m of ['GetTaskPushNotificationConfig', 'ListTaskPushNotificationConfigs', 'DeleteTaskPushNotificationConfig']) { const r = await said(await door(m, { taskId: '*', id: 'p1' })); if (!r.error || r.error.code !== -32003) wrong.push(`${m}: ${JSON.stringify(r)}`); } }
    const s = await door('SendStreamingMessage', msg(`truth-4-${Math.random()}`, [{ text: 'Hello.' }])), streams = /event-stream/.test(s.headers.get('content-type') || ''); if (streams !== !!c.streaming) wrong.push(`streaming is ${c.streaming} on the card and ${streams} at the door`);
    const e = await said(await door('GetExtendedAgentCard', {})); if (!!e.result !== !!c.extendedAgentCard) wrong.push(`extendedAgentCard is ${c.extendedAgentCard} on the card and ${JSON.stringify(e).slice(0, 80)} at the door`);
    for (const x of c.extensions) if (x.required) wrong.push(`${x.uri} is required, and a plain message was taken without it`);
    // What it sends back: every kind on the card comes back from somewhere, and nothing else does.
    { const line = ((await params(o)).items || [])[0], r = await said(await door('SendMessage', { message: { messageId: `truth-6-${Math.random()}`, role: 'ROLE_USER', parts: [{ text: 'Flip it on.' }], metadata: { action: { type: 'guest.answer', item: line && line.link.split('/i/')[1], say: 'flip', name: 'Quill' } } } })), got = [...new Set(((r.result || { message: { parts: [] } }).message.parts).map((p) => (p.text !== undefined ? 'text/plain' : 'application/json')))].sort().join(), says = [...whole0.defaultOutputModes].sort().join(); if (got !== says) wrong.push(`it sends back ${got || JSON.stringify(r.error)}, and the card says ${says}`); }
    return wrong; };
  const lined = async (o, n) => { await write(o, { handle: `${n}@mazel`, persona: 'An invented person.', items: [...HAS, ...NEEDS], names, read_everything: true }); return o; }, T = await lined(fresh('https://mazel.truth.example'), 'truth'); let w = await truth(T);
  ok('the Agent Card says nothing the portal does not do', !w.length, w.join('; '));
  w = await truth(T, {}, { defaultInputModes: ['text/plain', 'application/json'] }); ok('and a card that said it takes JSON by itself would fail here', w.length === 1 && /application\/json by itself is not taken/.test(w[0]), w.join('; '));
  w = await truth(T, { pushNotifications: true }); ok('and a card that said it sends push notifications would fail here', w.length === 1 && /never called/.test(w[0]), w.join('; '));
  w = await truth(T, { streaming: true }); ok('and so would one that said it streams', w.length === 1 && /streaming/.test(w[0]), w.join('; '));
}

console.log(`card: ${pass} passed, ${fail} failed`);
