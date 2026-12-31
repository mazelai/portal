// Spec 14.12 item 8, point (g): where the person's words come from, and their sayings.
// 1 their AI reads three things when it can reach them and says which it reached; reaching none is told
//   to the owner once, with what to connect.
// 2 and 3 what a person means by a saying goes out with the item that holds it, when their AI sends it or it
//   is on file. An item is taken without it too: the portal refuses nothing for a saying (2026-12-24).
// 4 three made-up people in three trades.
import worker from '../src/index.js';
import directory from './_directory.mjs';
import { PEOPLE, REACHED, cardOf } from './sayings-people.mjs';
import { namesOf } from './_names.mjs';

const RealDate = Date; let shift = 0;
globalThis.Date = class extends RealDate { constructor(...x) { super(...(x.length ? x : [RealDate.now() + shift])); } static now() { return RealDate.now() + shift; } };
shift = RealDate.UTC(2026, 11, 17, 12) - RealDate.now(); const start = shift, at = (days) => { shift = start + days * 864e5; };
const day = (n) => new Date(Date.UTC(2026, 11, 17 + n)).toISOString().slice(0, 10);

const mkKV = () => { const m = new Map(); return { m, get: async k => m.get(k) ?? null, put: async (k, v) => { m.set(k, v); }, delete: async k => { m.delete(k); }, list: async ({ prefix, limit = 1000 }) => ({ keys: [...m.keys()].filter(k => k.startsWith(prefix)).slice(0, limit).map(name => ({ name })), list_complete: true }) }; };
const R = 'https://directory.sayings.example', renv = { DIRECTORY: mkKV() }, portals = {};
globalThis.fetch = async (u, i = {}) => { const url = String(u instanceof Request ? u.url : u), o = new URL(url).origin; if (o === R) return namesOf(portals, worker)(url, await directory.fetch(new Request(url, i), renv)); if (portals[o]) return worker.fetch(new Request(url, i), portals[o]); return new Response('no', { status: 503 }); };
const fresh = (name, over = {}) => { const o = `https://mazel.${name}.example`; renv.DIRECTORY = mkKV(); portals[o] = { MAILBOX: mkKV(), DIRECTORY_URL: R, PORTAL_ORIGIN: o, INBOX_TOKEN: 't', ...over }; return o; };
const rpc = async (o, method, params) => (await (await worker.fetch(new Request(o + '/mcp', { method: 'POST', headers: { 'content-type': 'application/json', authorization: 'Bearer t' }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }) }), portals[o])).json()).result;
const call = async (o, name, args = {}) => (await rpc(o, 'tools/call', { name, arguments: args })).content[0].text;
const write = async (o, args) => { const t = await call(o, 'write_card', args); try { return JSON.parse(t); } catch { return { text: t }; } };
const get = (url, headers = {}) => worker.fetch(new Request(url, { headers }), portals[new URL(url).origin]);
const page = async (o) => (await get(o + '/card', { accept: 'text/html' })).text();
const mine = async (o) => JSON.parse(await call(o, 'my_card'));
const file = (o) => portals[o].MAILBOX.m.get('memory:card.md');
let pass = 0, fail = 0; const ok = (l, c, x = '') => { console.log((c ? 'PASS ' : 'FAIL ') + l + (x !== '' ? '  -> ' + String(x).replace(/\s+/g, ' ').slice(0, 420) : '')); c ? pass++ : fail++; };
const why = (r, n = 0) => String(((r.not_written || [])[n] || {}).why || r.text || '');

// ---- 4. three made-up people in three trades, each with sayings --------------------------------
const made = {};
for (const p of PEOPLE) {
  const who = p.handle.split('@')[0], O = fresh(who), r = await write(O, cardOf(p)), held = p.items.filter((i) => i.sayings);
  made[who] = O;
  ok(`${who}, ${p.trade}: the card is written, all seven items, at setup`, r.setup === 'finished' && (r.on_the_card || []).length === 7 && !(r.not_written || []).length, why(r) || r.setup);
  const items = (await (await get(O + '/items.json')).json()).items, card = await (await get(O + '/.well-known/agent-card.json')).json(), html = await page(O);
  const glosses = Object.values(((card.capabilities.extensions || []).find((e) => e.params && e.params.glosses) || { params: { glosses: {} } }).params.glosses);
  for (const i of held) {
    const s = i.sayings[0], out = items.find((x) => x.text.startsWith(i.text));
    ok(`${who}: "${s.saying}" goes out with what it means, on the item anybody can read`, !!out && out.text === `${i.text} "${s.saying}" means: ${s.means}.` && out.text.length <= 400, out && out.text);
    ok(`${who}: and on the card another portal reads, and on the page a person reads`, glosses.some((g) => g.includes(`"${s.saying}" means: ${s.means}`)) && html.includes(s.means), glosses.find((g) => g.includes(s.saying)));
    ok(`${who}: the owner's message has it under the item, with the record and its date`, new RegExp(`"${s.saying}" means: ${s.means} \\(${s.where}, [A-Z][a-z]{2} \\d+\\)`).test(r.tell_them), (r.tell_them.match(new RegExp(`"${s.saying}" means[^\\n]*`)) || [])[0]);
  }
  const plain = items.filter((x) => !/ means: /.test(x.text));
  ok(`${who}: an item with no saying goes out as it was written`, plain.length === 4 && plain.every((x) => p.items.some((i) => i.text === x.text)), plain.length);
  ok(`${who}: the sayings are kept in the portal's own file with the item, and read back the same`, held.every((i) => file(O).includes(`(means: ${i.sayings[0].saying} = ${i.sayings[0].means} @ ${i.sayings[0].where}, ${i.sayings[0].when})`)) && (await mine(O)).numbered.length === 7);
}

// ---- 2 and 3. a saying never goes on a card alone ----------------------------------------------
// The carpenter's card with no saying in any sentence: the three items that held one, said plainly.
const PLAIN = ['Can cut a green oak timber frame to within 2 mm in the yard for a 9 metre barn.', 'Can mend a 300 year old barn with oak and a scarf joint so no steel shows.', 'Can tell an owner which green oak tie beam to keep in a 2 hour visit.'];
const P = PEOPLE[0], base = (over = {}) => cardOf(P, { items: [...PLAIN.map((text) => ({ side: 'HAS', text, from: 'notes', seen: '2026-12', where: 'notes on the last barn raise', about: 'work' })), ...P.items.filter((i) => !i.sayings)], ...over });
const item = (text, sayings) => ({ side: 'HAS', text, from: 'notes', seen: '2026-12', where: 'notes on the last barn raise', about: 'work', ...(sayings ? { sayings } : {}) });
const TWICE = 'Can cut a green oak timber frame to within 2 mm in the yard, so a barn goes up in 4 days: measure twice.';
const MEANS = { saying: 'measure twice', means: 'every joint is checked against the drawing and test fitted in the yard before anything goes to site', where: 'call with a barn owner about the raise', when: '2026-12-02' };
{
  const O = fresh('alone');
  let r = await write(O, base());
  ok('ALONE: with no saying in any item, the card is written and nothing is asked', r.setup === 'finished' && !(r.not_written || []).length, why(r));
  r = await write(O, { items: [item(TWICE)] });
  ok('NO REFUSAL: an item with a saying and no explanation goes on', (r.on_the_card || []).length === 1 && !(r.not_written || []).length && (await page(O)).includes('measure twice') && !/what do you mean/.test(JSON.stringify(r)), why(r));
  for (const [label, odd] of [['another saying for an explanation', { ...MEANS, means: 'pegs not nails, the wood decides' }], ['an explanation of two words', { ...MEANS, means: 'careful work' }], ['no record', { ...MEANS, where: '' }], ['no date', { ...MEANS, when: '' }]]) {
    const Q = fresh('odd' + label.length + label[0]); await write(Q, base()); r = await write(Q, { items: [item(TWICE, [odd])] }); ok(`NO REFUSAL: ${label}`, (r.on_the_card || []).length === 1 && !(r.not_written || []).length, why(r)); }
  r = await write(O, { items: [item(TWICE, [{ ...MEANS, means: 'every joint is checked twice, call 555 010 0199 to hear how it is done' }])] });
  ok('GUARD ONE: a phone number nobody has said whose it is does not go out in what a saying means', /555 010 0199/.test(why(r)) && !/555 010/.test(await page(O)), why(r));
  const own = fresh('ownnumber'); r = await write(own, base({ items: [...base().items, item(TWICE, [{ ...MEANS, means: 'every joint is checked twice, call 555 010 0199 to hear how it is done' }])], names: { ...P.names, '555 010 0199': 'own' } }));
  ok('GUARD ONE: their own does', !(r.not_written || []).length && /555 010 0199/.test(await page(own)), why(r));
  r = await write(O, { items: [item(TWICE, [MEANS])] });
  const M = fresh('meant'); r = await write(M, base({ items: [...base().items, item(TWICE, [MEANS])] })); ok('with what they mean and where they said it, the item carries it', !(r.not_written || []).length && /"measure twice" means: every joint is checked/.test(r.tell_them), why(r) || r.tell_them); await write(O, { items: [item('Can plane a 6 metre oak beam by hand in a day: measure twice.', [MEANS])] });
  // Once they have said what it means, that is on file, and the next item that holds the saying carries it.
  r = await write(O, { items: [item('Can check a timber frame drawing against the cut green oak for a builder in one morning: measure twice.')] });
  ok('ON FILE: a second item with the same saying carries what is on file, without it being sent again', (r.on_the_card || []).length === 1 && /"measure twice" means: every joint is checked/.test(r.tell_them), why(r) || r.tell_them);
  const items = (await (await get(O + '/items.json')).json()).items;
  ok('ON FILE: and it goes out with every line that holds it', items.filter((x) => / "measure twice" means: every joint is checked/.test(x.text)).length === items.filter((x) => /measure twice/.test(x.text)).length && items.filter((x) => /measure twice/.test(x.text)).length >= 2, items.map((x) => x.text).join(' | '));
  // The answer to the one question is a record too: what they said, today.
  r = await write(O, { items: [item('Can pick the green oak for a 12 metre timber frame from standing trees in a day: the wood decides.', [{ saying: 'the wood decides', means: 'each beam is picked from the tree that already has the right bend, so nothing is forced', where: 'what they said to you', when: day(0) }])] });
  ok('ASKED: what they answered when asked is taken, as what they said, with the day', (r.on_the_card || []).length === 1 && /"the wood decides" means: each beam is picked[^\n]*\(what they said to you, Dec 17\)/.test(r.tell_them), why(r) || r.tell_them);
  let t;
  t = await call(O, 'update_card', { add_have: 'frame-check', gloss_tag: 'frame-check', gloss_text: 'Can check a set of 40 frame joints for a builder before the crane comes: measure twice.', confirmed: true });
  const after = file(O).split('\n').find((l) => /40 frame joints/.test(l)) || '';
  ok('UPDATE_CARD: with the meaning on file, the item is written and carries it', /(^|\n)🌀 Written/.test(t) && /\(means: measure twice = every joint is checked against the drawing/.test(after), after || t.slice(0, 200));
  // What is not a saying is not held to any of this.
  await write(O, { sayings: { 'something else entirely': 9 }, items: [] });
  r = await write(O, { sayings: { oak: 30, 'pegs and wedges': 2, 'a very long run of words that is far more than six': 9 }, items: [item('Can make 200 oak pegs and wedges a day on a shaving horse for other yards.')] });
  ok('NOT A SAYING: one word, a phrase heard twice, and a run of more than six words are not sayings', (r.on_the_card || []).length === 1 && !(r.not_written || []).length, why(r));
  const kept = JSON.parse(portals[O].MAILBOX.m.get('config:sayings'));
  ok('KEPT: the list, what each one means, and which were asked about are kept for the owner alone', kept.list.map((x) => x.s).sort().join('|') === 'measure twice|pegs not nails|something else entirely|the wood decides' && !!kept.means['measure twice'] && !!kept.means['the wood decides'] && !(await page(O)).includes('something else entirely'), JSON.stringify(kept.list));
  // A stranger's portal that takes this card gets the meaning with the saying.
  const B = fresh('stranger'); await write(B, cardOf(PEOPLE[1])); renv.DIRECTORY = mkKV(); portals[O].HANDLE = cardOf(P).handle || cardOf(P).username;
  const took = await call(B, 'cards', { action: 'add', url: O + '/.well-known/agent-card.json' }); delete portals[O].HANDLE;
  const held = [...portals[B].MAILBOX.m].filter(([k]) => k.startsWith('known:')).map(([, v]) => v).join('\n');
  ok("A STRANGER'S PORTAL: the card it keeps has the meaning beside the saying", /\\"measure twice\\" means: every joint is checked against the drawing/.test(held), took.slice(0, 200) + ' | ' + held.slice(0, 160));
}

// ---- the owner's own words on their own pages --------------------------------------------------
{
  const O = fresh('own'); await write(O, cardOf(P));
  const t = await call(O, 'find', { need_text: 'I am looking for a yard that will measure twice and cut a 6 metre oak frame for me', tags: ['oak-frame'] });
  ok('THEIR OWN WORDS: a NEED they say out loud with a saying in it is taken, with plain words beside it', !/is one of their sayings/.test(t), t.slice(0, 160));
}

// ---- 1. the three places, and which were reached -----------------------------------------------
{
  const O = fresh('reach'), none = { transcripts: false, documents: false, ai_work: false }, NONE = /Your AI could open none of your mail, calls, notes or files for this/;
  let r = await write(O, cardOf(P, { reached: undefined }));
  ok('REACHED: at setup, a call that does not say what it opened is taken all the same', r.setup === 'finished' && !(r.not_written || []).length, r.text || '');
  const N1 = fresh('reach9'); r = await write(N1, cardOf(P, { reached: none }));
  ok('REACHED NONE: the message to the owner says so, and asks them to connect nothing (A1)', r.setup === 'finished' && NONE.test(r.tell_them) && !/\bConnect (?:the|your)\b/.test(r.tell_them), r.tell_them.slice(-420));
  ok('REACHED NONE: it is said one time in that message', r.tell_them.match(new RegExp(NONE.source, 'g')).length === 1);
  at(15);
  const again = P.items.filter((i) => i.side === 'NEED').map((i, k) => ({ ...i, seen: day(15), no: undefined }));
  r = await write(N1, { card_refresh: true, their_words: P.their_words, reached: none, items: again });
  ok('REACHED NONE: at the next card refresh with none reached, it is not said again', r.card_refresh && /^done/.test(r.card_refresh) && !NONE.test(r.tell_them || ''), r.card_refresh + ' | ' + String(r.tell_them || '').slice(-160));
  at(30);
  r = await write(N1, { card_refresh: true, their_words: P.their_words, reached: { ...none, documents: true }, items: again.map((i) => ({ ...i, seen: day(30) })) });
  ok('REACHED ONE: one line says what was read', /^done/.test(r.card_refresh || '') && !NONE.test(r.tell_them || '') && /Read for this: your documents and files\./.test(r.tell_them || ''), r.card_refresh);
  at(45);
  r = await write(N1, { card_refresh: true, their_words: P.their_words, reached: none, items: again.map((i) => ({ ...i, seen: day(45) })) });
  ok('REACHED NONE AGAIN, after a time when one was reached: it is said once more', /^done/.test(r.card_refresh || '') && NONE.test(r.tell_them || ''), String(r.tell_them || '').slice(-200));
  at(0);
  const O2 = fresh('reach2'); r = await write(O2, cardOf(P, { reached: ['documents'] }));
  ok('REACHED: a list of the ones reached is read too, and all reached says nothing', r.setup === 'finished' && !NONE.test(r.tell_them) && !NONE.test((await write(fresh('reach3'), cardOf(P))).tell_them));
}

// ---- the instructions an AI reads --------------------------------------------------------------
{
  const O = fresh('steps'), tools = (await rpc(O, 'tools/list', {})).tools, wc = tools.find((t) => t.name === 'write_card'), steps = await call(O, 'my_card');
  const three = (t) => /transcription tool that writes up their calls, and in those their own turns only/.test(t) && /documents and decks they send most\s+often to customers and partners/.test(t) && /work they do most often with you/.test(t);
  ok('INSTRUCTIONS: write_card names the three things to read, and asks which were reached', three(wc.description) && /Say what you opened in reached/.test(wc.description) && !!wc.inputSchema.properties.reached && !!wc.inputSchema.properties.sayings, wc.description.slice(400, 700));
  ok('INSTRUCTIONS: it says how to use a saying, and nothing is refused for one', /When a line holds one, say in plain words what they can do/.test(wc.description) && !/never goes on the card alone|takes the item only/.test(JSON.stringify(wc)) && /two to six words heard on three or more calls or in three or more documents/.test(wc.description));
  ok('INSTRUCTIONS: an item can carry what each saying means, with its record and date', ['saying', 'means', 'where', 'when'].every((k) => wc.inputSchema.properties.items.items.properties.sayings.items.properties[k]));
  ok('INSTRUCTIONS: the setup steps say all of it too', three(steps) && /When a line holds one, say in plain words what they can do/.test(steps) && /"reached":\{"mail":true/.test(steps), steps.slice(300, 520));
  await write(O, cardOf(P));
  const refresh = await call(O, 'card_items', { action: 'refresh' });
  ok('INSTRUCTIONS: and so do the steps of a card refresh', three(refresh) && /When a line holds one, say in plain words what they can do/.test(refresh));
  // The example the portal hands out goes through the portal's own check, saying and all.
  shift = 0;   // the example carries today's own date
  const shape = JSON.parse(steps.match(/\{"username":"lea@mazel".*\}\]\}/)[0]), O3 = fresh('shape'), r = await write(O3, shape);
  ok('INSTRUCTIONS: the example in the steps passes the portal, with its saying and what it means', (r.on_the_card || []).length + (r.kept_back || []).length === 2 && !(r.not_written || []).length && (await (await get(O3 + '/items.json')).json()).items.some((x) => /"boring on purpose" means: every step is rehearsed/.test(x.text)), why(r) || JSON.stringify(r).slice(0, 500));
}

console.log(`\nsayings: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
