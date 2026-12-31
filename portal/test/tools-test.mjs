// The list of tools an AI is given, against what the portal tells it to call.
// Found on the first real use of 0.6.20: every reply said to call card_items, and the AI had no such
// tool. Its app held the list it had read before the portal was updated. So this connects the way an AI
// app does, reads the list, and fails when an instruction names a tool that is not on it. It also plays
// the AI whose list is old. Everybody in here is invented.
import worker from '../src/index.js';
import { withWords } from './their-words.mjs';
import directory from './_directory.mjs';
import fs from 'node:fs';

const mkKV = () => { const m = new Map(); let writes = 0; return { m, get writes() { return writes; }, get: async k => m.get(k) ?? null, put: async (k, v) => { writes++; m.set(k, v); }, delete: async k => { m.delete(k); }, list: async ({ prefix, limit = 1000 }) => ({ keys: [...m.keys()].filter(k => k.startsWith(prefix)).slice(0, limit).map(name => ({ name })), list_complete: true }) }; };
const R = 'https://directory.tools.example', renv = { DIRECTORY: mkKV() }, portals = {};
globalThis.fetch = async (u, i = {}) => { const url = String(u instanceof Request ? u.url : u), o = new URL(url).origin; if (o === R) return directory.fetch(new Request(url, i), renv); if (portals[o]) return worker.fetch(new Request(url, i), portals[o]); return new Response('no', { status: 503 }); };
const fresh = (name, over = {}) => { const o = `https://mazel.${name}.example`; portals[o] = { MAILBOX: mkKV(), DIRECTORY_URL: R, PORTAL_ORIGIN: o, INBOX_TOKEN: 't', ...over }; return o; };
let pass = 0, fail = 0; const ok = (l, c, x = '') => { console.log((c ? 'PASS ' : 'FAIL ') + l + (x !== '' ? '  -> ' + String(x).replace(/\s+/g, ' ').slice(0, 500) : '')); c ? pass++ : fail++; };

// An AI app, as it talks to a portal: it says hello, reads the list once, and from then on can call
// only what was on the list it read. It never reads the list again by itself.
const rpc = async (o, method, params) => { if (method === 'tools/call' && params) params = { ...params, arguments: withWords(params.name, params.arguments) }; const r = await worker.fetch(new Request(o + '/mcp', { method: 'POST', headers: { 'content-type': 'application/json', accept: 'application/json, text/event-stream', authorization: 'Bearer t' }, body: JSON.stringify({ jsonrpc: '2.0', ...(method.startsWith('notifications/') ? {} : { id: 1 }), method, ...(params ? { params } : {}) }) }), portals[o]); return r.status === 202 ? null : r.json(); };
const connect = async (o) => {
  const hello = await rpc(o, 'initialize', { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'an AI app', version: '1' } }); await rpc(o, 'notifications/initialized');
  const tools = (await rpc(o, 'tools/list')).result.tools, has = new Set(tools.map((t) => t.name));
  // A tool that is not on the list it holds can not be called at all: the app has nothing to call.
  const call = async (name, args = {}) => { if (!has.has(name)) return { missing: name, content: [], text: '' }; const r = (await rpc(o, 'tools/call', { name, arguments: args })).result; return { ...r, text: r.content[0].text, all: r.content.map((c) => c.text).join('\n\n') }; };
  return { hello: hello.result, tools, has, call, forget: (...names) => names.forEach((n) => has.delete(n)) };
};

const src = fs.readFileSync(new URL('../src/index.js', import.meta.url), 'utf8'), VERSION = /const PORTAL_VERSION = "([^"]+)"/.exec(src)[1];
// Every tool the portal has, on the list or not, read from where they are written down.
const defined = new Set([...src.matchAll(/^\s*name: "([a-z_]+)",?\s*$/gm), ...src.matchAll(/mergedTool\("([a-z_]+)"/g), ...src.matchAll(/^\s+name: "([a-z_]+)",\n\s+description/gm)].map((m) => m[1]));
[...src.matchAll(/\{\s*name: "([a-z_]+)",\s*(?:gated: true,\s*)?description/g)].forEach((m) => defined.add(m[1]));

const has = (text, more = {}) => ({ side: 'HAS', text, from: 'files', seen: '2026-11', where: 'workshop notes', about: 'work', ...more });
const need = (text, asked, more = {}) => ({ side: 'NEED', text, from: 'mail', seen: new Date().toISOString().slice(0, 10), where: 'email to the guild', asked, closing: 'none', about: 'work', ...more });
const HAS = ['Can carve a 40 cm ladle from green birch in an hour, with 300 made so far.', 'Can sharpen hook knives for left-handed carvers, with 25 done this year.', 'Can lend a workshop with 6 benches on weekdays from eight to four.', 'Can date a wooden spoon by its grain, with 40 dated for one museum.', 'Can teach 8 people at a time to carve a spoon in 3 hours.'].map((t) => has(t));
const NEEDS = [need('Looking for 20 birch logs under 30 cm wide this winter.', 'who has birch logs under 30 cm?'), need('Wants a smith who forges hook knives with a 25 mm curve.', 'I need a smith for hook knives')];

// ==== 1. The list, read the way an AI app reads it ====
const O = fresh('tove'), ai = await connect(O), listed = ai.has, off = [...defined].filter((n) => !listed.has(n));
ok('an AI app can say hello and read the list', ai.hello.serverInfo.version === VERSION && ai.tools.length > 15 && ai.tools.every((t) => t.name && t.description && t.inputSchema && t.inputSchema.type === 'object'), `${ai.tools.length} tools at ${ai.hello.serverInfo.version}`);
ok('(the test knows every tool the portal has, on the list or not)', defined.size > listed.size + 20 && [...listed].every((n) => defined.has(n)), `${defined.size} written down, ${listed.size} on the list`);
ok('the tool for the portal\'s timer is called timer, and an AI with the old list still reaches it by the old name', defined.has('timer') && !defined.has('pulse'));
ok('the tools the card is written and kept with are on the list', ['write_card', 'card_items', 'connect', 'find', 'my_card', 'more_tools'].every((n) => listed.has(n)));
ok('the list is not cut short and is small enough to be read whole', ai.tools.length <= 40 && JSON.stringify(ai.tools).length < 120000, `${ai.tools.length} tools, ${JSON.stringify(ai.tools).length} characters`);

// ==== 2. Every instruction the portal gives, against that list ====
// What counts as naming a tool: its name as a word. Three ways of naming one that is off the list are
// right: through more_tools, which calls any tool by name; as the action of a tool that is on the list;
// and inside the words of a tool that is itself off the list, which an AI reads only from more_tools.
const actionsOf = (t) => { const p = (t.inputSchema.properties || {}).action; return p ? new Set([...(p.enum || []), ...String(p.description || '').split(' || ').map((x) => x.split(':')[0].trim())]) : new Set(); };
const allActions = new Set(ai.tools.flatMap((t) => [...actionsOf(t)]));
const wrongIn = (text, where) => { const out = []; for (const n of off) { if (n === 'timer') continue; const re = new RegExp(`(?<![\\w-])${n}(?![\\w-])`, 'g'); let m; while ((m = re.exec(text))) { const before = text.slice(Math.max(0, m.index - 80), m.index);
  if (/more_tools[^.]{0,70}$/.test(before)) continue; if (allActions.has(n) && /(?:action[^.]{0,120}|\|\|? ?)$/.test(before)) continue; out.push(`${where}: ${text.slice(Math.max(0, m.index - 60), m.index + n.length + 20).replace(/\s+/g, ' ')}`); } } return out; };
// "timer" is also an ordinary word, so it is looked for only as something to call, and so is the name it had before.
const pulseIn = (text, where) => [...text.matchAll(/(?:call|run|use|name) (?:pulse|timer)\b|pulse\(\)|the (?:pulse|timer) tool/g)].filter((m) => !/more_tools[^.]{0,70}$/.test(text.slice(Math.max(0, m.index - 80), m.index))).map((m) => `${where}: ${text.slice(Math.max(0, m.index - 40), m.index + 30)}`);
// And an action it names has to be one the tool takes.
const actionsIn = (text, where) => { const out = []; for (const m of text.matchAll(/\b([a-z_]{4,}) with action "?([a-z_]+)"?|\b([a-z_]{4,}),? \(?action "?([a-z_]+)"?\)?/g)) { const tool = m[1] || m[3], act = m[2] || m[4], t = ai.tools.find((x) => x.name === tool); if (t && actionsOf(t).size && !actionsOf(t).has(act)) out.push(`${where}: ${tool} has no action ${act}`); } return out; };
const check = (text, where) => [...wrongIn(text, where), ...pulseIn(text, where), ...actionsIn(text, where)];

// a. The words in the code: everything the portal can ever say is written there.
{ const lines = src.split('\n'), found = []; let inDef = null;
  lines.forEach((l, n) => { const d = /^\s*(?:\{\s*)?name: "([a-z_]+)"/.exec(l); if (d) inDef = d[1]; if (/^\];?\s*$/.test(l)) inDef = null; if (/^\s*\/\//.test(l)) return; if (inDef && !listed.has(inDef)) return;
    // A name that stands alone between quotes is the code naming its own parts, not an instruction.
    const words = l.replace(/(===|!==|\(|\[|,|:|\{|=)\s*"[a-z_]+"(?=\s*[,)\]};:?&|]|\s*$)/g, '$1""').replace(/^\s*"[a-z_]+",/, '').replace(/\b[a-z_]+:\s*""/g, '');
    found.push(...check(words, `line ${n + 1}`)); });
  ok('in the code, no instruction names a tool that is not on the list', found.length === 0, found.slice(0, 4).join(' | ') || 'none'); }
// b. What an AI is handed on the list itself, and what more_tools says.
{ const found = ai.tools.flatMap((t) => check(t.description + ' ' + JSON.stringify(t.inputSchema), `the words of ${t.name}`));
  ok('on the list itself, no tool sends the AI to one that is not on it', found.length === 0, found.slice(0, 4).join(' | ') || 'none');
  const more = JSON.parse((await ai.call('more_tools')).text);
  ok('more_tools says how to call what it lists, and names every tool on the list', /call more_tools again with name and arguments/.test(more.note) && JSON.stringify(more.on_the_list) === JSON.stringify(ai.tools.map((t) => t.name)) && /your list is from before this portal was updated/.test(more.if_one_is_missing) && !/exactly like the listed/.test(JSON.stringify(more)), more.note); }
// c. What it says along the way: every reply of a setup, a NEED said out loud, a card refresh that is due.
{ const said = [], tell = async (name, args) => { const r = await ai.call(name, args); said.push([name, r.all]); return r; };
  await tell('my_card'); const w = JSON.parse((await tell('write_card', { handle: 'tove@mazel', persona: 'Carves spoons.', items: [...HAS, ...NEEDS], read_everything: true })).text);
  ok('(setup finished through the tools on the list)', w.setup === 'finished', JSON.stringify(w).slice(0, 200));
  for (const [n, a] of [['my_card'], ['check_mailbox'], ['list_intros'], ['thread_list'], ['settings'], ['find', { need_text: 'Looking for a turner who can make 12 bowls from one ash log.', tags: ['bowl-turner'] }], ['cards', { action: 'list' }], ['contacts', { action: 'list' }], ['card_items', { action: 'refresh' }], ['card_items', { action: 'hide', numbers: [1] }], ['inbox_link'], ['connect', {}], ['more_tools']]) await tell(n, a);
  // Two weeks on a card refresh is due, and the ask for it comes with every reply.
  const RealDate = Date; globalThis.Date = class extends RealDate { constructor(...x) { super(...(x.length ? x : [RealDate.now() + 15 * 864e5])); } static now() { return RealDate.now() + 15 * 864e5; } };
  const due = await tell('my_card'); await tell('card_items', { action: 'refresh' }); await tell('write_card', { items: [], card_refresh: true }); globalThis.Date = RealDate;
  ok('(the ask for a card refresh came with the reply)', /CARD REFRESH IS DUE/.test(due.all) && /card_items with action "refresh"/.test(due.all));
  const lessList = (t) => t.replace(/"tools": \[[\s\S]*?\n  \]/, ''), found = said.flatMap(([n, t]) => check(lessList(t), `the reply of ${n}`)), named = new Set(said.flatMap(([, t]) => [...lessList(t).matchAll(/\b[a-z]+_[a-z_]+\b/g)].map((m) => m[0]).filter((x) => defined.has(x))));
  ok('in every reply along the way, each tool it names is on the list', found.length === 0 && named.size > 5 && [...named].filter((n) => !listed.has(n) && !allActions.has(n)).every((n) => said.some(([, t]) => new RegExp(`more_tools[^.]{0,70}${n}`).test(t))), found.slice(0, 4).join(' | ') || `${named.size} tools named: ${[...named].join(' ')}`); }
// d. And the test itself catches what it is for.
ok('(the check fails on an instruction that names a tool off the list)', check('Add one with add_known_card(url).', 'x').length === 1 && check('call invite_text(ghost_id)', 'x').length === 1 && check('call card_items with action "refresh"', 'x').length === 0 && check('call card_items with action "polish"', 'x').length === 1 && check('call more_tools with name "rotate_key"', 'x').length === 0 && check('then run pulse', 'x').length === 1);

// ==== 3. An AI whose list is old ====
// The case: connected before the update, so its list has no card_items, write_card or connect, and its
// more_tools takes nothing, as far as it knows. The portal has been updated since.
{ const P = fresh('ulla'), first = await connect(P);
  await first.call('write_card', { handle: 'ulla@mazel', persona: 'Carves spoons.', items: [...HAS, ...NEEDS], read_everything: true });
  const kv = portals[P].MAILBOX; kv.m.delete('config:tools-listed');           // as on a portal whose list was last read before 0.6.22
  const old = await connect(P); kv.m.delete('config:tools-listed'); old.forget('card_items', 'write_card', 'connect');
  const RealDate = Date; globalThis.Date = class extends RealDate { constructor(...x) { super(...(x.length ? x : [RealDate.now() + 15 * 864e5])); } static now() { return RealDate.now() + 15 * 864e5; } };
  const r = await old.call('my_card'), ask = r.content.map((c) => c.text).find((t) => /CARD REFRESH IS DUE/.test(t)) || '';
  ok('THE CASE: the reply asks for a card refresh, and the AI has no card_items to call', /call card_items with action "refresh"/.test(ask) && (await old.call('card_items', { action: 'refresh' })).missing === 'card_items');
  ok('THE CASE: the same reply says what to do without it', /If you have no tool called card_items[^.]*: call more_tools with name "card_items" and arguments \{"action": "refresh"\}/.test(ask), ask);
  const steps = await old.call('more_tools', { name: 'card_items', arguments: { action: 'refresh' } });
  ok('THE CASE: through more_tools it gets the steps of the card refresh', /^CARD REFRESH IS DUE\./.test(steps.text) && /2\. For each NEED below/.test(steps.text) && !steps.isError, steps.text.slice(0, 120));
  const note = steps.content.map((c) => c.text).find((t) => /YOUR LIST OF THIS PORTAL'S TOOLS IS OLD/.test(t)) || '';
  ok('THE CASE: and is told that its list is old, how to go on, and what to tell them, once', /call any tool you lack through more_tools/.test(note) && /Tell them once, in these words: "Your Mazel portal was updated, and your AI app still holds the old list/.test(note) && /start a new chat/.test(note), note);
  const numbers = JSON.parse((await old.call('my_card')).text).numbered.filter((i) => i.side === 'NEED').map((i) => i.no);
  const done = await old.call('more_tools', { name: 'write_card', arguments: { items: [], no_sign: numbers, card_refresh: true } }), d = JSON.parse(done.text);
  ok('THE CASE: the card refresh is finished through more_tools, with an AI that never got the new list', /^done/.test(d.card_refresh) && !/CARD REFRESH IS DUE/.test((await old.call('my_card')).all), done.text.slice(0, 200));
  globalThis.Date = RealDate;
  const str = await old.call('more_tools', { name: 'card_items', arguments: '{"action":"list"}' });
  ok('arguments sent as text are read too', !str.isError && !/needs action/.test(str.text), str.text.slice(0, 100));
  const hid = await old.call('more_tools', { name: 'my_memory' }); ok('a tool that is off the list is called the same way, and that says nothing about an old list', /NEED|HAS|need|have/.test(hid.text) && hid.content.length === 1 && !hid.isError, hid.text.slice(0, 80));
  const inner = await old.call('more_tools', { name: 'note_ghost', arguments: { people: [] } }); ok('a part of a merged tool is still reached only through that tool', inner.isError && /it is contacts with action = note/.test(inner.text), inner.text);
  const none = await old.call('more_tools', { name: 'no_such_tool' }); ok('a name that is no tool is an error', none.isError === true, none.text.slice(0, 80));
  const plain = JSON.parse((await old.call('more_tools')).text); ok('more_tools with nothing still lists, as it did', plain.count === plain.tools.length && plain.tools.some((t) => t.name === 'rotate_key'));
  // Does the door let anything past that the tool itself would stop?
  const moved = await old.call('more_tools', { name: 'card_items', arguments: { action: 'show', numbers: [1] } }); ok('what a tool refuses it refuses through more_tools too', JSON.parse(moved.text).not_changed === true, moved.text.slice(0, 100)); }

// ==== 4. After an update, until the list is read again ====
{ const Q = fresh('vera'), a = await connect(Q), kv = portals[Q].MAILBOX;
  await a.call('write_card', { handle: 'vera@mazel', persona: 'Carves spoons.', items: [...HAS, ...NEEDS], read_everything: true });
  ok('reading the list is written down once, with its version', kv.m.get('config:tools-listed') === VERSION && (await a.call('my_card')).content.length === 1);
  const before = kv.writes; await rpc(Q, 'tools/list'); await rpc(Q, 'tools/list'); ok('and reading it again writes nothing', kv.writes === before, `${kv.writes - before} writes`);
  kv.m.set('config:tools-listed', '0.0.1');                                   // the portal was updated since
  const r = await a.call('my_card'), note = r.content.map((c) => c.text).find((t) => /YOUR LIST/.test(t)) || '';
  ok('after an update every reply says the list is old, first block untouched', r.content.length === 2 && r.text.trim().startsWith('{') && new RegExp(`This portal is on version ${VERSION.replace(/\./g, '\\.')}, and the last list read from it was that of 0\\.0\\.1`).test(note), note);
  const b = await connect(Q); ok('until an AI app reads the list again', (await b.call('my_card')).content.length === 1 && (await a.call('my_card')).content.length === 1);
  const Z = fresh('zed', { HANDLE: 'zed@mazel', PERSONA: 'Turns bowls.', NEED: '', HAVE: 'bowl-turning' }), raw = (await rpc(Z, 'tools/call', { name: 'my_card', arguments: {} })).result;
  ok('a program that calls tools by name and never reads the list is told nothing', !raw.content.some((c) => /YOUR LIST/.test(c.text)) && !portals[Z].MAILBOX.m.has('config:tools-listed')); }

console.log(`\ntools: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
