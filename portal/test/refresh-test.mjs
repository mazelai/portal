// Release one, item 8, the two corrections of 2026-12-17: no stale NEEDS, and the card refresh on the
// portal's timer. The clock is moved by hand. Everybody in here is invented.
import worker from '../src/index.js';
import { withWords } from './their-words.mjs';
import directory from './_directory.mjs';
import { createHost, sayNews } from '../anywhere/mazel.mjs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import fs from 'node:fs';
import { press } from './press.mjs';

const RealDate = Date; let shift = 0;
globalThis.Date = class extends RealDate { constructor(...x) { super(...(x.length ? x : [RealDate.now() + shift])); } static now() { return RealDate.now() + shift; } };
// The tests start at noon, so a check never falls on two days.
shift = RealDate.UTC(2026, 11, 17, 12) - RealDate.now(); const start = shift, at = (days) => { shift = start + days * 864e5 - 0; };
const day = (n) => new Date(Date.UTC(2026, 11, 17 + n)).toISOString().slice(0, 10);

const mkKV = () => { const m = new Map(); let writes = 0; return { m, get writes() { return writes; }, get: async k => m.get(k) ?? null, put: async (k, v) => { writes++; m.set(k, v); }, delete: async k => { m.delete(k); }, list: async ({ prefix, limit = 1000 }) => ({ keys: [...m.keys()].filter(k => k.startsWith(prefix)).slice(0, limit).map(name => ({ name })), list_complete: true }) }; };
const R = 'https://directory.refresh.example', renv = { DIRECTORY: mkKV() }, portals = {}; const realFetch = globalThis.fetch;
globalThis.fetch = async (u, i = {}) => { const url = String(u instanceof Request ? u.url : u), o = new URL(url).origin; if (o === R) return directory.fetch(new Request(url, i), renv); if (portals[o]) return worker.fetch(new Request(url, i), portals[o]); return new Response('no', { status: 503 }); };
const fresh = (name, over = {}) => { const o = `https://mazel.${name}.example`; renv.DIRECTORY = mkKV(); portals[o] = { MAILBOX: mkKV(), DIRECTORY_URL: R, PORTAL_ORIGIN: o, INBOX_TOKEN: 't', ...over }; return o; };
const raw = async (o, name, args = {}) => (await (await worker.fetch(new Request(o + '/mcp', { method: 'POST', headers: { 'content-type': 'application/json', authorization: 'Bearer t' }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: withWords(name, args) } }) }), portals[o])).json()).result;
const call = async (o, name, args) => (await raw(o, name, args)).content[0].text;
const write = async (o, args) => { const t = await call(o, 'write_card', args); try { return JSON.parse(t); } catch { return { text: t }; } };
const get = (url, headers = {}) => worker.fetch(new Request(url, { headers }), portals[new URL(url).origin]);
const timer = async (o) => { let p; await worker.scheduled({}, portals[o], { waitUntil: (x) => { p = x; } }); return p; };
const open = async (o) => (await (await get(o + '/card', { accept: 'text/html' })).text()) + (await (await get(o + '/card')).text()) + (await (await get(o + '/items.json')).text());
const msgs = (o) => [...portals[o].MAILBOX.m].filter(([k]) => k.startsWith('msg:')).map(([, v]) => JSON.parse(v)).filter((m) => m.notice === 'card');
const file = (o) => portals[o].MAILBOX.m.get('memory:card.md');
const num = async (o, re) => (JSON.parse(await call(o, 'my_card')).numbered.find((i) => re.test(i.text)) || {}).no;
let pass = 0, fail = 0; const ok = (l, c, x = '') => { console.log((c ? 'PASS ' : 'FAIL ') + l + (x !== '' ? '  -> ' + String(x).replace(/\s+/g, ' ').slice(0, 400) : '')); c ? pass++ : fail++; };

const has = (text, more = {}) => ({ side: 'HAS', text, from: 'files', seen: '2026-11', where: 'workshop notes', about: 'work', ...more });
const need = (text, asked, more = {}) => ({ side: 'NEED', text, from: 'mail', seen: day(0), where: 'email to the guild', asked, closing: 'none', about: 'work', ...more });
const HAS = ['Can carve a 40 cm ladle from green birch in an hour, with 300 made so far.', 'Can sharpen hook knives for left-handed carvers, with 25 done this year.', 'Can lend a workshop with 6 benches on weekdays from eight to four.', 'Can date a wooden spoon by its grain, with 40 dated for one museum.', 'Can teach 8 people at once to carve a first spoon in a day.'].map((t) => has(t));
const LOGS = need('Looking for 20 birch logs under 30 cm wide this winter.', 'who has birch logs under 30 cm?'), SMITH = need('Wants a smith who forges hook knives with a 25 mm curve.', 'I need a smith for hook knives');
const setup = async (name, over) => { const o = fresh(name, over); await write(o, { handle: `${name}@mazel`, persona: 'Carves spoons.', items: [...HAS, LOGS, SMITH], read_everything: true }); return o; };

// ==== A. A NEED is there because somebody is still looking ====
// The case it comes from: a NEED on an old card, and a new email on the same subject that says they
// passed on the bid and already have the partner.
const BID = 'Looking for a partner with a records team for a city bid of 40 pages.', MAIL = 'I passed on the bid. We already have the partner.', email = { from: 'mail', seen: day(0), where: 'email about a city bid' };
{ const O = fresh('birger', { HANDLE: 'birger@mazel', PERSONA: 'Runs a records office.', NEED: 'city-bid-partner', HAVE: 'records' }), say = async (more) => { const n = fresh(`b${Math.random().toString(36).slice(2, 8)}`); const w = await write(n, { handle: 'b@mazel', items: [HAS[0], { side: 'NEED', text: BID, about: 'work', ...email, ...more }] }); return { w, n, up: (await open(n)).includes('city bid of 40') }; };
  let r = await say({ closing: MAIL, asked: 'we need a partner for the city bid' }); ok('THE CASE: the agent read the email to its end and said what it found, and the NEED does not go on', !r.up && /it is settled/.test(JSON.stringify(r.w.not_written)), JSON.stringify(r.w.not_written));
  r = await say({ closing: 'none' }); ok('the portal judges no words: with nothing said to settle it, it goes on', r.up && !r.w.kept_back && !r.w.not_written, JSON.stringify(r.w));
  // It is on the card already, from before. The card refresh is what finds it.
  await timer(O); ok('(it is on the old card)', /city-bid-partner|city bid partner/.test(await open(O)));
  const n = JSON.parse(await call(O, 'my_card')).numbered.find((i) => i.side === 'NEED').no, kept = await write(O, { items: [{ side: 'NEED', text: BID, about: 'work', ...email, closing: MAIL, asked: 'we need a partner', no: n }], card_refresh: true });
  ok('THE CASE: at the card refresh it can not be written again, and the agent is told where it goes', /send number \d+ in settled/.test(JSON.stringify(kept.not_written)) && kept.card_refresh === 'not finished', JSON.stringify(kept.not_written));
  const done = await write(O, { items: [], settled: [{ no: n, sign: 'passed on the bid and has the partner, Dec 17' }], card_refresh: true });
  ok('THE CASE: settled, it comes off, and the owner reads why', !/city.bid/.test(await open(O)) && /Removed from your card\. Nobody sees these:\n\d+\. NEED: [^\n]*\(it is settled: passed on the bid and has the partner, Dec 17\)/.test(done.tell_them) && /^done/.test(done.card_refresh), done.tell_them);
  r = await write(O, { items: [{ side: 'NEED', text: BID, about: 'work', ...email, seen: day(-20), closing: 'none', asked: 'we need a partner', no: n }] }); ok('an older record does not bring it back', !/40 pages/.test(await open(O)), JSON.stringify(r.not_written || r.kept_back)); }

{ const O = fresh('asta'), one = async (i) => write(O, { handle: 'asta@mazel', items: [i] }), no = async (label, i, re) => { const w = await one(i); ok(label, !(w.on_the_card || []).length && re.test(JSON.stringify(w.not_written)), JSON.stringify(w.not_written)); };
  for (const [l, i] of [['a NEED from two months ago', { ...LOGS, seen: day(-60) }], ['one with only a month', { ...SMITH, seen: '2026-12' }], ['one the agent remembers', { ...need('Looking for a pole lathe under 2 metres long.', ''), from: 'memory' }], ['one without its record', { ...HAS[0], where: undefined }]]) { const w = await one(i); ok(`it goes on: ${l}`, w.on_the_card.length === 1 && !w.not_written, JSON.stringify(w.not_written)); }
  for (const t of ['the one we hired left, we need another', 'we passed the audit and now need birch logs', 'is there someone who already has birch logs?', 'I lost my supplier, who has birch logs?']) { const V = fresh(`v${Math.random().toString(36).slice(2, 8)}`), w = await write(V, { handle: 'v@mazel', items: [HAS[0], { ...LOGS, asked: t }] }); ok(`words that are still asking are not taken for an end: ${t}`, w.on_the_card.length === 2, JSON.stringify(w.not_written || w.kept_back || '')); }
  const looking = await one({ ...LOGS, asked: 'the sawmill fell through, does anyone have birch logs?', where: 'a Dec 16 email about birch logs' });
  ok('somebody still looking goes on, and the owner sees the record with its day', looking.on_the_card.length === 1 && looking.on_the_card[0].from === 'email about birch logs, Dec 17', looking.on_the_card && looking.on_the_card[0].from);
  ok('a stranger sees neither the record nor their words', !/email about birch|sawmill fell/.test(await open(O)) && /From their mail, December 2026/.test(await open(O)));
  for (const t of ['Built 40 birch ladles for a ship museum in one winter.', 'Has restored 12 benches for a school in Bergen by hand.', 'I carved 300 ladles from green birch in two years.']) { const w = await write(O, { items: [has(t)], names: { Bergen: 'place' } }); ok(`a HAS that opens with what they did goes up as sent: "${t.split(' ').slice(0, 2).join(' ')}"`, w.on_the_card.length === 1 && !w.on_the_card[0].better && !w.not_written, JSON.stringify(w).slice(0, 300)); }
  ok('and the proof comes after it', (await write(O, { items: [HAS[0]] })).on_the_card.length === 1); }

// ==== B. The card refresh, driven by the portal's timer ====
{ const O = await setup('ingrid'), due = async (o = O) => (await raw(o, 'check_mailbox')).content.map((c) => c.text).slice(1).filter((t) => !t.startsWith('READ WHAT IS NEW')).join(' ');
  const page = await (await get(O + '/card', { accept: 'text/html' })).text(), params = (await (await get(O + '/card')).json()).capabilities.extensions[0].params;
  ok('the card says when it was last refreshed, and so does every item', /Card refreshed Dec 17, 2026/.test(page) && params.refreshed === day(0) && (page.match(/\. Refreshed Dec 17, 2026</g) || []).length === params.items.length && params.items.length === 7, params.refreshed);
  ok('in what is signed too', (await (await get(params.items[0].link, { accept: 'application/json' })).json()).item.refreshed === day(0));
  const told = await call(O, 'card_items', { action: 'list' }); ok('each item in the owner\'s list has its record and its day, and a NEED the day it comes off', /Looking for 20 birch logs.*\(email to the guild, Dec 17; on your card until Jan 16 2027\)/.test(told), told.match(/.*birch logs.*/)[0]);
  await timer(O); await timer(O); at(5); await timer(O); const w0 = portals[O].MAILBOX.writes; await timer(O); ok('LOCK 13: a run with nothing due writes nothing', portals[O].MAILBOX.writes === w0);
  { const daily = async () => (await raw(O, 'check_mailbox')).content.map((c) => c.text).filter((t) => t.startsWith('READ WHAT IS NEW')); at(3); const one = await daily(), two = await daily(), w = portals[O].MAILBOX.writes, three = await daily(); const same = portals[O].MAILBOX.writes === w; at(4); const next = await daily(); await timer(O); at(5); const p = (await raw(O, 'pulse')).content.length;
    ok('between two card refreshes an AI is asked to read what is new once a day, with the first reply of that day', one.length === 1 && /since Dec(ember)? 1\d, 2026/.test(one[0]) && !two.length && !three.length && next.length === 1, one[0]); ok('LOCK 13: the replies after it write nothing for it, and a timer run asked for by an agent does not carry it', same && p === 1, String(p)); }
  at(6); ok('nothing on day 6', (await due()) === '');
  at(7); ok('and on day 7 every reply asks for it', /^CARD REFRESH IS DUE/.test(await due())); at(14); const ask = await due(); ok('and goes on asking until it is done', /^CARD REFRESH IS DUE\. Their Mazel card was last refreshed on Dec 17, 2026, and the portal's timer asks for one every 7 days/.test(ask), ask);
  const list = await raw(O, 'my_card'), err = await raw(O, 'card_items', { action: 'sideways' }); ok('the answer itself is untouched, and an error carries the ask as well', !!JSON.parse(list.content[0].text).numbered && /CARD REFRESH IS DUE/.test(list.content[1].text) && err.isError && /CARD REFRESH IS DUE/.test(err.content[1].text));
  const logs = await num(O, /birch logs/), smith = await num(O, /smith/), steps = await call(O, 'card_items', { action: 'refresh' });
  ok('the steps name each NEED by number with its last record', /^CARD REFRESH IS DUE\./.test(steps) && steps.includes(`${logs}. Looking for 20 birch logs`) && /no_sign/.test(steps), steps.slice(0, 160));
  let r = await write(O, { items: [], card_refresh: true }); ok('saying it is done without looking at the NEEDS does not finish it', r.card_refresh === 'not finished' && r.do_now.includes(`NEED ${Math.min(logs, smith)} and ${Math.max(logs, smith)}`) && !r.tell_them && /IS DUE/.test(await due()), r.do_now);
  r = await write(O, { items: [{ ...LOGS, no: logs, seen: day(12), where: 'email about birch logs', asked: 'still looking for birch logs, anyone?' }], no_sign: [smith], card_refresh: true });
  ok('done, it says when the next one is, and the ask stops', /^done\. The next one is due on Jan 7, 2027/.test(r.card_refresh) && (await due()) === '', r.card_refresh);
  ok('the owner hears what changed, with its new record', /NEEDS, what you are looking for:\n(?:[^\n]*\n)*?\d+\. Looking for 20 birch logs[^\n]*\(email about birch logs, Dec 29; on your card until [^\n)]*\)/.test(r.tell_them), r.tell_them);
  ok('the page has the new date', /Card refreshed Dec 31, 2026/.test(await open(O)));
  const f = file(O); ok('the renewed NEED has thirty days from the day of its new record, and the one with nothing newer keeps its day', new RegExp(`birch logs.*\\(until: ${day(42)}\\)`).test(f) && new RegExp(`smith.*\\(until: ${day(30)}\\)`).test(f), f.match(/.*smith.*/)[0]);
  // ---- day 30: the NEED nobody renewed ----
  const link = JSON.parse(await call(O, 'my_card')).links.find((l) => /smith/.test(l.text)).link;
  at(29); await timer(O); ok('on day 29 it is still there', /forges hook knives/.test(await open(O)) && !msgs(O).length);
  at(30); await timer(O); const m = msgs(O); ok('on day 30 it comes off everywhere', !/forges hook knives/.test(await open(O)) && (await get(link, { accept: 'application/json' })).status === 404 && ![...renv.DIRECTORY.m].some(([k, v]) => k.startsWith('cast:') && /ingrid@mazel/.test(v) && /forges hook/.test(v)));
  ok('the owner is told once, by the portal, with a link and what to say', m.length === 1 && /was removed from your Mazel card today, because nothing in 30 days showed you still looking/.test(m[0].text) && m[0].text.includes(`"renew ${smith}"`) && m[0].text.includes(`${O}/inbox`), m[0] && m[0].text);
  await timer(O); await timer(O); ok('and not again', msgs(O).length === 1); const w1 = portals[O].MAILBOX.writes; await timer(O); ok('LOCK 13: the runs after it write nothing', portals[O].MAILBOX.writes === w1);
  ok('the agent reads it in the inbox too', /removed from your Mazel card/.test(await call(O, 'check_mailbox')));
  r = await write(O, { items: [{ ...SMITH, no: smith, seen: day(0) }] }); ok('the same old record does not put it back', !/forges hook/.test(await open(O)) && /only with a record newer|30 days/.test(JSON.stringify(r.not_written)), JSON.stringify(r.not_written));
  ok('renewing takes the owner\'s own word', /Not yet/.test(await call(O, 'card_items', { action: 'renew', numbers: [smith] })) && !/forges hook/.test(await open(O)));
  const back = await call(O, 'card_items', { action: 'renew', numbers: [smith], confirmed: true }); ok('with it, it is back for another thirty days', /forges hook/.test(await open(O)) && new RegExp(`smith.*\\(until: ${day(60)}\\)`).test(file(O)), back);
  ok('a HAS has no day to renew', /Only a NEED is renewed/.test(await call(O, 'card_items', { action: 'renew', numbers: [await num(O, /ladle/)], confirmed: true }))); at(0); }

// ---- no card refresh at all ----
{ at(0); const O = await setup('joar'); for (const d of [7, 14, 20, 21, 22, 25, 28]) { at(d); await timer(O); } ok('the notice after 21 days is gone', !msgs(O).length);
  // Their own page, with no AI in the room.
  const l = (await call(O, 'inbox_link')).match(/https:\/\/\S+\/inbox\/open\?\S+/)[0], ck = (await press(worker, portals[O], l)).headers.get('set-cookie').split(';')[0], box = await (await get(O + '/inbox', { cookie: ck })).text(), csrf = (box.match(/name="csrf" value="([^"]+)"/) || [])[1];
  ok('their page shows the note, the date, and the NEEDS that are near their day with two buttons', /Time to refresh your Mazel card\./.test(box) && /Refreshed Dec 17, 2026/.test(box) && (box.match(/>Still looking</g) || []).length === 2 && /removed on Jan 16, 2027/.test(box));
  const no = async (re) => num(O, re), post = async (body) => (await worker.fetch(new Request(O + '/inbox/need', { method: 'POST', headers: { cookie: ck, 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams(body).toString() }), portals[O])).text();
  const a = await no(/birch logs/), b = await no(/smith/); ok('a press from anywhere else does nothing', /did not send/.test(await post({ csrf: 'x', no: a, say: 'remove' })) && /birch logs/.test(await open(O)));
  await post({ csrf, no: a, say: 'renew' }); await post({ csrf, no: b, say: 'remove' }); ok('one press keeps one and one takes the other off', new RegExp(`birch logs.*\\(until: ${day(58)}\\)`).test(file(O)) && !/forges hook/.test(await open(O)));
  at(0); }

// ---- it asks the person nothing ----
// Found on the test peer: an old question about a NEED came along at the end of the steps. Since 0.6.22
// there is no such question at all: a NEED said out loud goes on the card, and the card refresh sees it.
{ at(0); const O = await setup('sefa'); const f = JSON.parse(await call(O, 'find', { need_text: 'Looking for someone who can weave 12 birch bark baskets by spring.', tags: ['birch-bark'] })); at(14);
  const other = (await raw(O, 'my_card')).content.map((c) => c.text).join(' '), s = await raw(O, 'card_items', { action: 'refresh' }), w = await raw(O, 'write_card', { items: [], card_refresh: true });
  ok('a NEED they said is in the card refresh like any other, and no question comes with any of it', !!f.on_their_card && !/or keep it private|still_to_settle/.test(other + s.content[0].text + w.content[0].text) && s.content.length === 1 && new RegExp(`${f.on_their_card.no}\\. Looking for someone who can weave`).test(s.content[0].text) && w.content.length === 1 && !!JSON.parse(w.content[0].text).do_now, s.content[0].text.slice(-160)); at(0); }

// ---- re-check 3, D and E ----
{ at(0); const O = await setup('tove'), f = () => file(O).match(/.*birch logs.*/)[0], n = await num(O, /birch logs/);
  ok('RC3-D: thirty days count from the day of the record, not the day it was written', new RegExp(`\\(until: ${day(30)}\\)`).test(f()), f());
  at(20); await write(O, { items: [{ ...LOGS, no: n, seen: day(1), asked: 'still after birch logs, who has some?' }] });
  ok('RC3-D: written again on day 20 with a record one day newer, its day moves by one and not by twenty', new RegExp(`\\(until: ${day(31)}\\)`).test(f()), f());
  await call(O, 'card_items', { action: 'renew', numbers: [n], confirmed: true }); await write(O, { items: [{ ...LOGS, no: n, seen: day(5), asked: 'birch logs, anyone?' }] });
  ok('RC3-D: the owner\'s own word counts from today, and a record after it does not shorten that', new RegExp(`\\(until: ${day(50)}\\)`).test(f()), f());
  const P = fresh('pia'), one = async (more) => write(P, { handle: 'pia@mazel', items: [{ ...LOGS, ...more }] });
  let w = await one({ seen: day(20 - 40) }); ok('RC3-D: a record older than thirty days goes on too, for thirty days from today', (w.on_the_card || []).length === 1 && new RegExp(`\\(until: ${day(50)}\\)`).test(file(P)), JSON.stringify(w.not_written || ''));
  w = await one({ seen: day(20 - 29), text: 'Looking for a drying shed of 12 square metres.' }); ok('RC3-D: one of twenty-nine days goes on, for the one day it has left', (w.on_the_card || []).length === 1 && new RegExp(`\\(until: ${day(21)}\\)`).test(file(P)), JSON.stringify(w.not_written || ''));
  for (const t of ['who do we know that has been through an audit?', 'do you know anyone with birch logs?', 'is there a sawmill that sells birch?', 'any leads on birch logs?']) { const V = fresh(`a${Math.random().toString(36).slice(2, 8)}`); w = await write(V, { handle: 'v@mazel', items: [{ ...LOGS, seen: day(20), asked: t }] }); ok(`RC3-E: words that ask are read as asking: ${t}`, (w.on_the_card || []).length === 1, JSON.stringify(w.kept_back || w.not_written || '')); }
  // The example the portal gives the agent has to pass the portal.
  const steps = await call(fresh('eks'), 'my_card'), ex = JSON.parse(steps.match(/\{"username":[^\n]*\}\]\}/)[0]), X = fresh('eksempel'); w = await write(X, ex);
  ok('RC3-E: the example in the setup steps passes its own check', !w.not_written && !(w.kept_back || []).length && w.on_the_card.length === ex.items.length, JSON.stringify(w.not_written || w.kept_back || w.text || '')); at(0); }

// ---- who it was for stays ----
{ at(0); const O = await setup('runar'), n = await num(O, /smith/); await call(O, 'card_items', { action: 'for', numbers: [n], who: 'connected' }); at(30); await timer(O);
  ok('a NEED for connected people runs out as well', /\[private\].*smith.*\(was: tribe\)/.test(file(O)), file(O).match(/.*smith.*/)[0]);
  await write(O, { items: [{ ...SMITH, no: n, seen: day(29), asked: 'I still need a smith for hook knives' }] }); ok('something newer puts it back for the same people, and for nobody else', /\[tribe\].*smith/.test(file(O)) && !/forges hook/.test(await open(O)), file(O).match(/.*smith.*/)[0]); at(0); }

// ---- a card from before it had dates ----
{ at(0); const O = fresh('olof', { HANDLE: 'olof@mazel', PERSONA: 'p', HAVE: 'kiln-building', NEED: 'clay-supplier' }); await call(O, 'my_card'); portals[O].MAILBOX.m.set('memory:card.md', file(O).replace(/\(until: [^)]*\)/g, '').replace(/^Card refreshed.*$/m, '')); portals[O].MAILBOX.m.set('config:claimed', '1');
  await timer(O); ok('an undated card gets its days once', new RegExp(`\\(until: ${day(30)}\\)`).test(file(O)) && /never, counted from 2026-12-17/.test(file(O)), file(O).match(/^Card.*$/m)); for (let i = 0; i < 3; i++) await timer(O); const w = portals[O].MAILBOX.writes; await timer(O); ok('and then nothing is written', portals[O].MAILBOX.writes === w);
  ok('and a card refresh is due from the first day', /has never been refreshed/.test((await raw(O, 'check_mailbox')).content[1].text)); at(0); }

// ---- an agent that is always on ----
{ at(0); const dir = fs.mkdtempSync(join(tmpdir(), 'mazel-refresh-')), O = 'https://mazel.always.example', h = await createHost({ worker, dir, origin: O, directory: R }); portals[O] = { MAILBOX: h.store, INBOX_TOKEN: h.token, PORTAL_ORIGIN: O, DIRECTORY_URL: R, OWN_DOOR: '1', OWN_CALL: '1' };
  await new Promise((r) => h.ownDoor.listen(0, '127.0.0.1', r)); const port = h.ownDoor.address().port, own = async (path, body) => (await (await realFetch(`http://127.0.0.1:${port}${path}`, { method: body ? 'POST' : 'GET', headers: { 'content-type': 'application/json', authorization: `Bearer ${h.token}` }, ...(body ? { body: JSON.stringify(body) } : {}) })).json());
  const tool = async (name, args) => (await own('/mcp', { jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: withWords(name, args) } })).result.content[0].text, check = async () => sayNews(await own('/check')).join('\n');
  ok('a portal nobody has set up asks for none', (await check()) === ''); await tool('write_card', { handle: 'alva@mazel', persona: 'Carves spoons.', items: [...HAS, LOGS, SMITH], read_everything: true });
  at(6); ok('always on: nothing on day 6', (await check()) === ''); at(7); const c = await check(); ok('on day 7 the next check asks, with the command for the steps', /^DO THIS NOW, and ask your person nothing: a card refresh is due/.test(c) && c.includes(`call card_items '{"action":"refresh"}'`), c);
  ok('once a day, not every half hour', (await check()) === ''); at(8); ok('and again the next day, because it was not done', /card refresh is due/.test(await check()));
  const nos = JSON.parse(await tool('my_card')).numbered.filter((i) => i.side === 'NEED').map((i) => i.no); await tool('write_card', { items: [], no_sign: nos, card_refresh: true }); at(9); ok('done, it is quiet', (await check()) === '');
  at(30); await h.tick(); const n = await check(); ok('and a NEED that ran out reaches their person through the agent', /TELL YOUR PERSON, from their portal: 2 NEEDS were removed from your Mazel card today/.test(n), n); await new Promise((r) => h.ownDoor.close(r)); fs.rmSync(dir, { recursive: true, force: true }); }

console.log(`refresh: ${pass} passed, ${fail} failed`); process.exit(fail ? 1 : 0);
