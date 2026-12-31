// update_card writes nothing that more people can see without the person's yes. The review of v0.6.23
// (2026-12-20) found three ways round it, once the yes had been taken out. Each is here as the reviewer
// ran it, through the tool and over the portal's own address. Everybody here is invented.
import worker from '../src/index.js';
import { withWords } from './their-words.mjs';

const mkKV = () => { const m = new Map(); return { m, get: async k => m.get(k) ?? null, put: async (k, v) => { m.set(k, v); }, delete: async k => { m.delete(k); }, list: async ({ prefix, limit = 1000 }) => ({ keys: [...m.keys()].filter(k => k.startsWith(prefix)).slice(0, limit).map(name => ({ name })), list_complete: true }) }; };
globalThis.fetch = async () => new Response('no', { status: 503 });
const O = 'https://mazel.odile.example', env = { MAILBOX: mkKV(), PORTAL_ORIGIN: O, INBOX_TOKEN: 't' };
const get = async (path, accept = 'application/json') => (await worker.fetch(new Request(O + path, { headers: { accept } }), env)).text();
const call = async (name, args = {}) => { const r = await (await worker.fetch(new Request(O + '/mcp', { method: 'POST', headers: { 'content-type': 'application/json', authorization: 'Bearer t' }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: withWords(name, args) } }) }), env)).json(); return r.result ? r.result.content[0].text : `Error: ${r.error.message}`; };
const post = async (body) => { const r = await worker.fetch(new Request(O + '/card', { method: 'POST', headers: { 'content-type': 'application/json', authorization: 'Bearer t' }, body: JSON.stringify(body) }), env); return { status: r.status, text: await r.text() }; };
const open = async () => (await get('/card', 'text/html')) + (await get('/card')) + (await get('/items.json')) + (await get('/.well-known/agent-card.json'));
const file = () => env.MAILBOX.m.get('memory:card.md') || '', line = (re) => file().split('\n').find((l) => re.test(l)) || '';
const numbered = async () => JSON.parse(await call('my_card')).numbered, num = async (re) => ((await numbered()).find((i) => re.test(i.text)) || {}).no;
let pass = 0, fail = 0; const ok = (l, c, x = '') => { console.log((c ? 'PASS ' : 'FAIL ') + l + (x !== '' ? '  -> ' + String(x).replace(/\s+/g, ' ').slice(0, 260) : '')); c ? pass++ : fail++; };

const today = new Date().toISOString().slice(0, 10), has = (text) => ({ side: 'HAS', text, from: 'notes', seen: today.slice(0, 7), where: 'dairy notes', about: 'work' }), need = (text, asked) => ({ side: 'NEED', text, from: 'mail', seen: today, where: 'email to the dairy board', asked, closing: 'none', about: 'work' });
const made = JSON.parse(await call('write_card', { handle: 'odile@mazel', persona: 'Makes cheese.', read_everything: true, their_words: { 'cold-chain': 14, 'raw-milk': 12, affinage: 11, 'night shift': 9, 'washed rind': 8, cave: 7 },
  names: { 'Northwind Traders': 'client', 'Priya Raman': 'person' },
  items: [...['Can run a cold-chain for 400 wheels from the cave to three cities.', 'Can teach affinage of a washed rind cheese to 6 people in two days.', 'Can lend a cave with room for 900 wheels through the winter.', 'Can set up a night shift for a raw-milk dairy of 60 goats.', 'Can test raw-milk from 12 farms in a morning, with 300 tests a year.'].map(has),
    need('Looking for a used 500 litre copper vat for raw-milk cheese.', 'who has a copper vat of 500 litres?'), need('Wants a second pair of hands for the night shift in March.', 'I need somebody for the night shift')] }));
ok('(a card of seven items to try it on)', made.setup === 'finished', JSON.stringify(made).slice(0, 200));

// Tries one change with no yes, by the tool and over the portal's own address: refused both times, and the file is the same to the letter.
const refused = async (label, args) => {
  const before = file(), t = await call('update_card', args), same = file() === before;
  ok(`${label}: refused with no yes, and nothing is written`, /^Not written/.test(t) && same, t);
  const p = await post(args); ok(`${label}: the same over the portal's own address`, [400, 409].includes(p.status) && file() === before, `${p.status} ${p.text}`);
  const s = await call('update_card', { ...args, confirmed: 'true' }); ok(`${label}: and a yes that is only the word "true" is not a yes`, /^Not written/.test(s) && file() === before, s.slice(0, 80)); };

// ---- 1. a hidden or kept back item put up for everybody -----------------------------------------
const YOGA = 'Can run goat yoga classes for 20 people on the farm.', BUYER = 'Looking for a buyer for the whole dairy by spring.';
await call('update_card', { add_have: 'goat-yoga-classes', witnesses: ['gmail'], gloss_tag: 'goat-yoga-classes', gloss_text: YOGA, confirmed: true });
await call('update_card', { add_need: 'buyer-for-the-dairy', gloss_tag: 'buyer-for-the-dairy', gloss_text: BUYER, confirmed: true });
await call('card_items', { action: 'hide', numbers: [await num(/goat yoga/), await num(/buyer for the whole/)] });
ok('1: (both are hidden by the owner)', /^- \[private\]/.test(line(/goat yoga/)) && /^- \[private\]/.test(line(/buyer for the whole/)) && !/goat yoga|buyer for the whole/.test(await open()));
await refused('1: a hidden HAS, taken off and added in one call', { remove_have: 'goat-yoga-classes', add_have: 'goat-yoga-classes', witnesses: ['gmail'], gloss_tag: 'goat-yoga-classes', gloss_text: YOGA });
await refused('1: a hidden NEED, taken off and added in one call', { remove_need: 'buyer-for-the-dairy', add_need: 'buyer-for-the-dairy', gloss_tag: 'buyer-for-the-dairy', gloss_text: BUYER });
await refused('1: a hidden HAS, added again', { add_have: 'goat-yoga-classes', have_visibility: 'public' });
await refused('1: its words under a new name', { add_have: 'yoga-with-goats', witnesses: ['gmail'], gloss_tag: 'yoga-with-goats', gloss_text: YOGA });
// In two calls: taking it off shows it to nobody, so that goes through. Putting it back is what waits.
await call('update_card', { remove_need: 'buyer-for-the-dairy', confirmed: true });
await refused('1: a hidden NEED, taken off in one call and added in the next', { add_need: 'buyer-for-the-dairy', gloss_tag: 'buyer-for-the-dairy', gloss_text: BUYER });
// One an earlier version of the portal kept back.
const back = await call('write_card', { items: [need('Looking for a divorce lawyer near the cave who has done 40 cases.', '')] });
{ const m = env.MAILBOX.m; m.set('memory:card.md', file().replace(/^- \[public\] (\S*divorce[^\n]*)$/m, '- [private] $1 (waits: kept back earlier)')); }
const kept = (line(/divorce lawyer/).match(/^- \[private\] (\S+)/) || [])[1];
ok('1: (the portal kept one back)', !!kept && !/divorce/.test(await open()), line(/divorce/) || back);
await refused('1: a NEED kept back, taken off and added in one call', { remove_need: kept, add_need: kept, gloss_tag: kept, gloss_text: 'Looking for a divorce lawyer near the cave who has done 40 cases.' });
// Who it is for.
await call('update_card', { add_need: 'cheese-press-loan', need_visibility: 'directed', need_to: 'sam@mazel', confirmed: true });
await refused('1: a NEED for one person, taken off and added for another', { remove_need: 'cheese-press-loan', add_need: 'cheese-press-loan', need_visibility: 'directed', need_to: 'mal@mal.example' });
ok('1: it is still for the one they named', /\(for: sam@mazel\)/.test(line(/cheese-press-loan/)), line(/cheese-press-loan/));
ok('1: nobody can read any of them', !/goat yoga|buyer for the whole|divorce|cheese press/i.test(await open()));

// ---- 2. words nobody said yes to --------------------------------------------------------------
const tag = (line(/400 wheels/).match(/^- \[public\] (\S+)/) || [])[1];
await refused('2: words written onto an item that is already up', { gloss_tag: tag, gloss_text: 'Need a lawyer for my divorce and custody case.' });
await refused('2: words in the line about them', { persona: 'Is going through a divorce, is pregnant, and is in debt.' });
await refused('2: a new NEED about health', { add_need: 'cancer-clinic-recommendation' });
ok('2: nobody can read any of it', !/divorce|custody|pregnant|cancer/i.test(await open()));

// ---- 3. names on items that are not for everyone ------------------------------------------------
await refused('3: a client\'s name on a HAS for people they are connected with', { add_have: 'northwind-traders-cold-chain', have_visibility: 'tribe', witnesses: ['gmail'] });
await refused('3: a person\'s name on a NEED for one other person', { add_need: 'intro-to-priya-raman', need_visibility: 'directed', need_to: 'sam@mazel' });
ok('3: neither name is anywhere on the card', !/northwind|priya/i.test(file()));

// ---- and with the yes ---------------------------------------------------------------------------
const y = await call('update_card', { add_need: 'copper-vat-repair', confirmed: true });
ok('with their yes it is written', /^🌀 Written: need \+ copper-vat-repair/.test(y) && /copper-vat-repair/.test(await open()), y.slice(0, 120));
const tool = (await (await worker.fetch(new Request(O + '/mcp', { method: 'POST', headers: { 'content-type': 'application/json', authorization: 'Bearer t' }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/list' }) }), env)).json()).result.tools.find((t) => t.name === 'update_card');
ok('the tool says to show it to the person and get the yes first', /CONFIRM BEFORE PUBLIC/.test(tool.description) && /rejected and nothing is written/.test(tool.description) && !/no question first/.test(tool.description));

console.log(`\nupdate-card: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
