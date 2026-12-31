// Everything into the card (2026-12-23): it reads all it can open and names kinds of tool, never a
// product; there is no cap; no line is treated differently for its subject;
// what they say today needs no record; and the first AI that connects does the full read.
// Everybody here is invented.
import worker from '../src/index.js';
import directory from './_directory.mjs';
let pass = 0, fail = 0; const ok = (l, c, x = '') => { console.log((c ? 'PASS ' : 'FAIL ') + l + (!c && x !== '' ? '  -> ' + String(x).replace(/\s+/g, ' ').slice(0, 700) : '')); c ? pass++ : fail++; };
const mkKV = () => { const m = new Map(); return { m, get: async k => m.get(k) ?? null, put: async (k, v) => { m.set(k, String(v)); }, delete: async k => { m.delete(k); }, list: async ({ prefix = '', limit = 1000 } = {}) => ({ keys: [...m.keys()].filter(k => k.startsWith(prefix)).sort().slice(0, limit).map(name => ({ name })), list_complete: true }) }; };
const R = 'https://directory.brain.example', renv = { DIRECTORY: mkKV() }, portals = {}, wire = [];
globalThis.fetch = async (u, i = {}) => { const url = String(u instanceof Request ? u.url : u), o = new URL(url).origin, init = { ...i, signal: undefined }; if (i.body) wire.push({ to: o, body: String(i.body) }); if (o === R) return directory.fetch(new Request(url, init), renv); if (portals[o]) return worker.fetch(new Request(url, init), portals[o]); return new Response('{}', { status: 404 }); };
const fresh = (name, over = {}) => { const o = `https://mazel.${name}.example`; portals[o] = { MAILBOX: mkKV(), DIRECTORY_URL: R, PORTAL_ORIGIN: o, INBOX_TOKEN: 't', ...over }; return o; };
const rpc = async (o, method, params) => (await (await worker.fetch(new Request(o + '/mcp', { method: 'POST', headers: { 'content-type': 'application/json', authorization: 'Bearer t' }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }) }), portals[o])).json()).result;
const parts = async (o, name, args = {}) => (await rpc(o, 'tools/call', { name, arguments: args })).content.map((c) => c.text), call = async (o, name, args) => (await parts(o, name, args))[0];
const write = async (o, args) => { const t = await call(o, 'write_card', args); try { return JSON.parse(t); } catch { return { text: t }; } };
const timer = async (o) => { let p; await worker.scheduled({}, portals[o], { waitUntil: (x) => { p = x; } }); return p; };
const page = async (o, path = '/card', init = {}) => worker.fetch(new Request(o + path, { redirect: 'manual', ...init, headers: { accept: 'text/html', ...(init.headers || {}) } }), portals[o]);
const file = (o) => portals[o].MAILBOX.m.get('memory:card.md');
const today = new Date().toISOString().slice(0, 10), month = today.slice(0, 7);
const WORDS = { compressor: 9, 'cold rooms': 12, 'night shift': 5, bakery: 4, refrigeration: 11 };
const has = (text, over = {}) => ({ side: 'HAS', text, from: 'calls', seen: month, where: 'call about the cold rooms', about: 'work', ...over });
const need = (text, over = {}) => ({ side: 'NEED', text, from: 'mail', seen: today, where: 'email about the cold rooms', asked: 'who do we know that can do this?', closing: 'none', about: 'work', ...over });
const HAS5 = ['Can find a refrigeration leak in 20 minutes with a nitrogen test on site.', 'Can swap a seized compressor on a 40 ton rack in one night shift.', 'Can teach a bakery crew to log cold rooms by hand in 1 hour.', 'Can read a refrigeration rack drawing and price 12 parts from it.', 'Can lend a nitrogen rig for cold rooms to a shop within 30 miles.'].map((t) => has(t));
const NEED2 = ['Looking for a second hand 15 ton compressor with papers for cold rooms.', 'Looking for a bakery that wants its cold rooms checked 2 times a year.'].map((t) => need(t));
const base = (handle, over = {}) => ({ handle, persona: 'Keeps cold rooms running for food shops.', their_words: WORDS, reached: { mail: true, calls: true }, items: [...HAS5, ...NEED2], ...over });
const BRANDS = /gmail|outlook|hubspot|salesforce|linkedin|github|gitlab|notion|obsidian|google drive|google calendar|slack|otter|granola|fathom|fireflies|zoom/i;

// ---- A1: everything it can open, by kind ---------------------------------------------------------
{
  const O = fresh('kinds'), list = JSON.stringify((await rpc(O, 'tools/list', {})).tools), steps = await call(O, 'my_card');
  ok('A1: no tool description names a product', !BRANDS.test(list), (list.match(new RegExp(`.{60}(?:${BRANDS.source}).{40}`, 'i')) || [])[0]);
  ok('A1: and neither do the setup steps', !BRANDS.test(steps));
  const all = ['email', 'calendar', 'note taker or transcription tool', 'customer records', 'notes', 'documents, files and code', 'team chat', 'task or project tool', 'past chats with you', 'anything else you are connected to'];
  ok('A1: the setup steps and write_card name every kind there is to read', all.every((k) => steps.includes(k)) && all.every((k) => list.includes(k)), all.filter((k) => !steps.includes(k) || !list.includes(k)));
  ok('A1: it never asks them to connect something', /Never ask them to connect anything/.test(steps) && /never ask them to connect anything/i.test(list));
  let r = await write(O, base('kinds@mazel', { items: [...HAS5.slice(0, 4), has('Can lend a nitrogen rig for cold rooms to a shop within 30 miles.', { from: ['gmail', 'hubspot', 'zebratool'] }), ...NEED2] }));
  ok('A1: a line from a product nobody here knows is refused with the list of kinds, or stored as a kind', !BRANDS.test(file(O)) && !/zebratool/.test(file(O)), file(O).match(/.*nitrogen rig.*/));
  ok('A1: the message ends the reading in one line that says what was read', /Read for this: your mail and calls\./.test(r.tell_them), r.tell_them);
  await call(O, 'update_card', { add_have: 'van-hire', gloss_tag: 'van-hire', gloss_text: 'Can lend a cooled van to a bakery for 2 days.', witnesses: ['hubspot', 'some-new-app'], confirmed: true });
  await call(O, 'contacts', { action: 'note', name: 'Imke Vos', org: 'vos.example', have: ['bread'], witnesses: ['gmail', 'linkedin'], needs: [{ kind: 'ask', tags: ['ovens'], need: 'a deck oven', source: 'hubspot', date: today }] });
  const kept = [...portals[O].MAILBOX.m.values()].join('\n');
  ok('A1: no product is stored as a source anywhere in the portal', !BRANDS.test(kept) && !/some-new-app/.test(kept), (kept.match(new RegExp(`.{40}(?:${BRANDS.source}).{40}`, 'i')) || [])[0]);
  ok('A1: an unknown tool is kept as "other", so the line stays on the card', /van-hire[^\n]*witnesses: [^)]*crm[^)]*other/.test(file(O)) || /van-hire[^\n]*witnesses: [^)]*other[^)]*/.test(file(O)), file(O).match(/.*van-hire.*/));
  // A line from before, with the products' names in it.
  portals[O].MAILBOX.m.set('memory:card.md', file(O).replace(/(\[public\] [a-z0-9-]*[^\n]*nitrogen test[^\n]*witnesses: )[^)]*/, '$1hubspot, gmail'));
  const doc = await (await worker.fetch(new Request(O + '/items.json'), portals[O])).json(), old = doc.items.find((i) => /nitrogen test/.test(i.text));
  ok('A1: a line written before still works, and is read as kinds', /witnesses: hubspot, gmail/.test(file(O)) && !!old && old.from.join() === 'crm,mail', JSON.stringify(old));
  r = await write(fresh('none'), base('none@mazel', { reached: { mail: false } }));
  ok('A1: when it could open nothing, it says so and asks for nothing', /could open none of your mail, calls, notes or files/.test(r.tell_them) && !/connect the/i.test(r.tell_them));
}
// ---- A2: no cap ----------------------------------------------------------------------------------
{
  const O = fresh('many'), many = Array.from({ length: 60 }, (_, k) => has(`Can rebuild refrigeration rack model ${String.fromCharCode(97 + (k % 26))}${k}x${k * 7} with ${k + 3} valves in ${k + 2} hours.`, { tag: `rack-${k}` }));
  await write(O, base('many@mazel')); const a = await write(O, { items: many.slice(0, 40) }), b = await write(O, { items: many.slice(40) });
  const up = JSON.parse(await call(O, 'my_card')).links.length;
  ok('A2: sixty more HAS all go on, in two calls', a.on_the_card.length === 40 && b.on_the_card.length === 20 && up === 67, `${(a.on_the_card || []).length} ${(b.on_the_card || []).length} ${up} ${JSON.stringify(a.not_written || b.not_written || '').slice(0, 200)}`);
  ok('A2: five HAS and two NEEDS is said to be the least', /is the least, never the target/.test(JSON.stringify((await rpc(O, 'tools/list', {})).tools)));
}
// ---- no topic guards of any kind (2026-12-24, spec 0) ----------------------------------------
{
  const O = fresh('sorts'); await write(O, base('sorts@mazel')); let r;
  const lines = ['Looking for a full-time refrigeration job within 30 miles of the coast.', 'Looking for a company that is hiring a night shift compressor tech with 9 years done.', 'Looking for a divorce lawyer near the cold rooms who has done 40 cases.', 'Looking for a surgeon for my knee within 30 miles of the bakery.', 'Looking for help with a debt of 9,000 to two bakery suppliers.', 'Looking for a school near the cold rooms for my 3 children.', 'Looking to hire a compressor tech for the night shift, 4 nights a week.', 'Looking for a buyer for my 12 bitcoin and a bakery share.'];
  for (const t of lines) { r = await write(O, { items: [need(t)] }); ok(`FREE: on the card like any other line: ${t.slice(0, 48)}`, (r.on_the_card || []).length === 1 && !r.kept_back && !r.not_written && !/personal|private/.test(r.tell_them || ''), JSON.stringify(r)); }
  r = await write(O, { items: [need('Looking for a dentist who sees bakery staff on the night shift.', { about: 'personal', who: 'matched' })] }); ok('FREE: the two fields that are gone change nothing, and nothing is refused for them', (r.on_the_card || []).length === 1 && !r.kept_back, JSON.stringify(r));
  const tools = JSON.stringify((await rpc(O, 'tools/list', {})).tools), steps = (await call(O, 'card_items', { action: 'brain_dump' })) + (await call(O, 'card_items', { action: 'full_read' })) + (await call(O, 'card_items', { action: 'refresh' })) + (await call(fresh('new1'), 'my_card'));
  ok('FREE: no instruction an AI reads names a subject to leave out, keep back or ask about', !/legal matters|\bhealth\b|personal\b|who sees that|both say yes\?|"matched"/i.test(tools.replace(/personas?/gi, '') + steps.replace(/personas?/gi, '')), (tools + steps).match(/.{60}(legal matters|\bhealth\b|personal\b|who sees that|"matched").{40}/i)?.[0]);
  // A line an earlier version kept back stays where its owner left it, with one tap to put it up.
  const f = portals[O].MAILBOX.m.get('memory:card.md'), no = JSON.parse(await call(O, 'my_card')).numbered.find((i) => /divorce lawyer/.test(i.text)).no; await call(O, 'card_items', { action: 'hide', numbers: [no] });
  portals[O].MAILBOX.m.set('memory:card.md', portals[O].MAILBOX.m.get('memory:card.md').replace('you hid it', 'it is personal, so it is yours to say')); const old = JSON.parse(await call(O, 'my_card')).numbered.find((i) => i.no === no);
  ok('FREE: one kept back by an earlier version stays back, and no subject is named', !!f && old.held === 'private' && old.waits === 'kept back earlier, so it is yours to say', JSON.stringify(old));
  await call(O, 'card_items', { action: 'show', numbers: [no], confirmed: true }); ok('FREE: and their word puts it up', !JSON.parse(await call(O, 'my_card')).numbered.find((i) => i.no === no).held);
}
// ---- A7: the brain dump --------------------------------------------------------------------------
{
  const O = fresh('dump'), ASK = 'Tell me more. What do you NEED? What do you HAVE or can do? Ramble all you like.';
  ok('A7: the setup steps say it word for word, after the reading', (await call(O, 'my_card')).includes(ASK));
  const said = (side, text, over = {}) => ({ side, text, from: 'said', ...over });
  let r = await write(O, { handle: 'dump@mazel', persona: 'Keeps cold rooms running.', brain_dump: true, items: [said('HAS', 'Can find a leak in a walk-in in 20 minutes flat.'), said('HAS', 'Can sharpen 40 bread knives before the shop opens.'), said('HAS', 'Can drive a 7 ton truck at night, licence and all.'), said('HAS', 'Can fix a dough mixer older than 30 years.'), said('HAS', 'Can cook for 60 people out of one van.')] });
  ok('A7: at setup, what they say goes up with no record, no date, no list of words', r.on_the_card && r.on_the_card.length === 5 && !(r.not_written || []).length, JSON.stringify(r));
  ok('A7: only one side: the other is asked for once', /And what do you NEED\?/.test(r.ask_once || ''), JSON.stringify(r).slice(0, 300));
  r = await write(O, { brain_dump: true, items: [said('HAS', 'Can lend 3 bread racks at weekends.')] });
  ok('A8: a brain dump shows every line first, and nothing goes up without their yes', r.brain_dump === 'nothing is on the card yet' && /1\. HAS: Can lend 3 bread racks at weekends\./.test(r.tell_them) && !/bread racks/.test(file(O)), JSON.stringify(r));
  r = await write(O, { brain_dump: true, confirmed: true, items: [said('NEED', 'My van is awful, I need a 3 ton van with a cooler that works.', { asked: 'my van is awful and always broken' }), said('NEED', 'Looking for a used dough divider under 80 kilos.')] });
  ok('A7: a NEED said today goes up, also when it sounds like a complaint', r.on_the_card && r.on_the_card.length === 2, JSON.stringify(r).slice(0, 500));
  ok('A7: and the other side is not asked for twice in a day', !r.ask_once);
  r = await write(O, { brain_dump: true, confirmed: true, items: [said('NEED', 'Looking for a lawyer for my divorce before the hearing on day 30.', {}), said('NEED', 'Looking for a night job near the harbour, 4 nights.')] });
  ok('A7: every line they said yes to goes up, whatever it is about', (r.on_the_card || []).length === 2 && !(r.kept_back || []).length, JSON.stringify(r));
  r = await write(O, { brain_dump: true, items: [said('NEED', 'Looking for the 2 ovens that Berta Quill sold to the hotel.')] });
  ok('A7: a name nobody explained is still refused', /Berta Quill/.test((r.not_written || [{}])[0].why || ''), JSON.stringify(r));
  r = await write(O, { their_words: WORDS, reached: { mail: true }, items: [{ side: 'NEED', text: 'Looking for a used dough mixer with a 60 litre bowl.', from: 'mail' }] });
  ok('A7: a line read in a tool goes up with no record beside it too', (r.on_the_card || []).length === 1 && !r.not_written, JSON.stringify(r));
  const steps = await call(O, 'card_items', { action: 'brain_dump' });
  ok('A7: "mazel, brain dump" is in the list of things they can say, and gives the steps', JSON.parse(await call(O, 'my_card')).you_can_say.lines.includes('"mazel, brain dump"') && steps.includes(ASK) && /brain_dump: true/.test(steps));
}
// ---- A9: the full read ---------------------------------------------------------------------------
{
  const O = fresh('full', { TIMER: 'object', OWNER_CODE: 'c0de-c0de-c0de' }), ASK = /THE FULL READ IS NOT DONE/;
  let r = await write(O, base('full@mazel', { read_everything: true }));
  ok('A9: nothing is asked while no AI is connected', !(await parts(O, 'my_card')).some((t) => ASK.test(t)));
  // ---- B1: the way in when the setup page is gone, before an AI is connected
  let p = await page(O, '/'), t = await p.text(); ok('B1: the portal\'s own page has a way in that needs no setup page', /<a href="\/own">Use your code<\/a>/.test(t) && !/start\.mazel\.ai/.test(t), t.slice(-600));
  const send = (code) => page(O, '/own', { method: 'POST', body: `code=${encodeURIComponent(code)}`, headers: { 'content-type': 'application/x-www-form-urlencoded' } });
  p = await page(O, '/own'); t = await p.text(); ok('B1: it asks for the code and says where that is', p.status === 200 && /Your code is in your Cloudflare account/.test(t) && !t.includes('c0de'));
  p = await send('wrong'); ok('B1: a wrong code opens nothing', p.status === 403 && !p.headers.get('set-cookie'));
  p = await send('c0de-c0de-c0de'); const cookie = String(p.headers.get('set-cookie')).split(';')[0]; ok('B1: the right one goes to the page with Connect on it', p.status === 303 && /Connect my AI/.test(await (await page(O, '/', { headers: { cookie } })).text()));
  for (let k = 0; k < 12; k++) p = await send(`guess${k}`); ok('B1: guessing stops for the day, for the right code too', p.status === 403 && /Too many tries/.test(await p.text()) && (await send('c0de-c0de-c0de')).status === 403);
  await rpc(O, 'initialize', {});
  p = await page(O, '/own'); ok('B1: once an AI is connected, the code still works: it opens the page in any browser', /name="code"/.test(await p.text()) && /Is it yours\? <a href="\/own">Use your code<\/a>/.test(await (await page(O, '/')).text()));
  const plain = fresh('nocode', { TIMER: 'object' }); await write(plain, base('nocode@mazel')); ok('B1: a portal with no code has no such page', !/name="code"/.test(await (await page(plain, '/own')).text()) && !/\/own/.test(await (await page(plain, '/')).text()));
  // ---- the read itself
  ok('A9: from the moment an AI connects, every reply asks for it', (await parts(O, 'my_card', { show: true })).some((x) => ASK.test(x)) && (await parts(O, 'check_mailbox')).some((x) => ASK.test(x)));
  { const l = await parts(O, 'my_card'); ok('MAZEL: until the full read is done, "mazel" gives that and nothing else', l.length === 1 && /^They said "mazel", and that starts the full read\. It is the one thing to do now/.test(l[0]) && /THE FULL READ\./.test(l[0]) && /full_read: true/.test(l[0]) && !/you_can_say|Then stop|show my mazel card/.test(l[0]), l.join('\n====\n').slice(0, 900));
    ok('MAZEL: and says it again until it is done', (await parts(O, 'my_card'))[0] === l[0]); ok('MAZEL: "show my mazel card" still shows the card', /"links"/.test(await call(O, 'my_card', { show: true }))); }
  const steps = await call(O, 'card_items', { action: 'full_read' });
  ok('A9: the steps list what is on the card already, and ask the person nothing', /seized compressor/.test(steps) && /Ask them nothing/.test(steps) && /anything else you are connected to/.test(steps));
  r = await write(O, { full_read: true, reached: { mail: true, calendar: true, calls: true }, their_words: WORDS, items: [has('Can weld a cracked refrigeration pipe in place at 3 bar.'), has('Can plan a night shift for 6 cold rooms on one page.'), need('Looking for a bakery with 2 spare cold rooms to rent by the week.')] });
  ok('A9: what it finds goes on the card at once', r.full_read === 'not finished' && r.on_the_card.length === 3 && !r.kept_back && /cracked refrigeration pipe/.test(await (await page(O)).text()), JSON.stringify(r));
  const seenNo = JSON.parse(await call(O, 'my_card', { show: true })).numbered.find((i) => /seized compressor/.test(i.text)).no; await write(O, { full_read: true, reached: { mail: true }, their_words: WORDS, items: [has('Can swap a seized compressor on a 40 ton rack in one night shift, and haul it off.', { no: seenNo })] });
  ok('A9: a line that is on the card already stays as it is', !/haul it off/.test(file(O)) && /seized compressor/.test(file(O)));
  r = await write(O, { full_read: true, reached: { mail: true, calendar: true, calls: true }, items: [] });
  ok('A9: then one line says what was read and what was added, and the next where their message is', r.full_read === 'done' && /^🌀 I read your mail, calendar and calls, and added 3 lines to your Mazel card: \d+ to \d+\. Say "show my new lines" to see them\.\n\nYou have a message in your Mazel inbox\. \[Open my message\]\(https:\S+to=welcome\)$/.test(r.tell_them), JSON.stringify(r));
  ok('A9: and it is not asked for again', !(await parts(O, 'my_card')).some((x) => ASK.test(x)) && !/read everything/.test(await call(O, 'my_card').then((t) => JSON.stringify(JSON.parse(t).you_can_say))));
  const fresh3 = await call(O, 'card_items', { action: 'new' }), nos = [...fresh3.matchAll(/^(\d+)\. /gm)].map((m) => Number(m[1]));
  ok('A9: "show my new lines" shows them all', nos.length === 3 && /cracked refrigeration pipe/.test(fresh3));
  await call(O, 'card_items', { action: 'remove', numbers: nos }); ok('A9: and "remove 9" removes one, like any other', !/cracked refrigeration pipe/.test(await (await page(O)).text()) && /added nothing that is still on the card/.test(await call(O, 'card_items', { action: 'new' })));
  const N = fresh('npx'); await write(N, base('npx@mazel')); await rpc(N, 'initialize', {}); ok('A9: a portal whose first card was written by a connected AI is not asked for it', !(await parts(N, 'my_card')).some((x) => ASK.test(x)));
}
console.log(`\nbrain: ${pass} passed, ${fail} failed`); process.exit(fail ? 1 : 0);
