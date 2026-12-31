// Who each item is for, the yes given ahead, and the match the moment two people connect
// (spec 14.12, pieces 4 and 5). Everybody here is invented.
import worker, { Portal } from '../src/index.js';
const directory = (await import('./_directory.mjs')).default;
let pass = 0, fail = 0; const ok = (l, c, x = '') => { console.log((c ? 'PASS ' : 'FAIL ') + l + (x !== '' ? '  -> ' + String(x).replace(/\s+/g, ' ').slice(0, 300) : '')); c ? pass++ : fail++; };
const R = 'https://directory.match.example', portals = {}; let wire = [], served = [];
const mapKV = () => { const m = new Map(); return { m, get: async (k) => (Array.isArray(k) ? new Map(k.map((x) => [x, m.get(x) ?? null])) : m.get(k) ?? null), put: async (k, v) => { m.set(k, v); }, delete: async (k) => { m.delete(k); }, list: async ({ prefix = '', limit = 1000 } = {}) => ({ keys: [...m.keys()].filter((k) => k.startsWith(prefix)).sort().slice(0, limit).map((name) => ({ name })), list_complete: true }) }; };
const directoryKV = mapKV();
globalThis.fetch = async (u, i = {}) => { const url = String(u instanceof Request ? u.url : u), o = new URL(url).origin, init = { ...i, signal: undefined };
  if (i.body) wire.push({ url, to: o, body: String(i.body), action: (() => { try { return JSON.parse(i.body).params.message.metadata.action; } catch { return {}; } })() });
  const r = o === R ? await directory.fetch(new Request(url, init), { DIRECTORY: directoryKV }) : portals[o] ? await worker.fetch(new Request(url, init), portals[o]) : new Response('{}', { status: 404 });
  served.push({ url, body: await r.clone().text() }); return r; };
const call = async (o, name, args = {}) => { const r = await (await worker.fetch(new Request(o + '/mcp', { method: 'POST', headers: { 'content-type': 'application/json', authorization: `Bearer ${portals[o].INBOX_TOKEN}` }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: args } }) }), portals[o])).json(); return r.result ? r.result.content[0].text : `Error: ${r.error.message}`; };
const timer = async (o) => { let p; await worker.scheduled({}, portals[o], { waitUntil: (x) => { p = x; } }); return p; };
const all = (o, p) => [...portals[o].MAILBOX.m].filter(([k]) => k.startsWith(p)).map(([key, v]) => { try { return { key, ...JSON.parse(v) }; } catch { return { key, v }; } });
const NAMES = { Easter: 'public', Restitched: 'word', Draws: 'word', Tunes: 'word' };
const open = async (name, { need = {}, has = {} } = {}) => { const o = `https://mazel.${name}.example`;
  portals[o] = { HANDLE: `${name}@mazel`, PERSONA: '', NEED: '', HAVE: '', INBOX_TOKEN: `t-${name}`, MAILBOX: mapKV(), DIRECTORY_URL: R, PORTAL_ORIGIN: o };
  await call(o, 'update_card', { persona: `${name}, an invented person.`, ...(Object.keys(need).length ? { add_need: Object.keys(need) } : {}), ...(Object.keys(has).length ? { add_have: Object.keys(has) } : {}), confirmed: true });
  for (const [t, text] of Object.entries({ ...need, ...has })) await call(o, 'update_card', { gloss_tag: t, gloss_text: text, names: NAMES, confirmed: true });
  await timer(o); return o; };
const h = (o) => portals[o].HANDLE, no = async (o, text) => JSON.parse(await call(o, 'my_card')).numbered.find((i) => i.text === text).no, inbox = (o) => all(o, 'msg:').map((m) => m.text).join('\n');
const waits = (o) => all(o, 'intro:').filter((i) => i.direction === 'received' && i.state === 'proposed');
const connect = async (a, b) => { await call(b, 'connect', { link: `${a}/card`, confirmed: true }); return call(a, 'respond_intro', { intro_id: waits(a).find((i) => i.connect && i.from.handle === h(b)).id, decision: 'accepted', confirmed: true }); };
const pageOf = async (o) => (await (await worker.fetch(new Request(o + '/card', { headers: { accept: 'text/html' } }), portals[o])).text()) + (await (await worker.fetch(new Request(o + '/card'), portals[o])).text()) + (await (await worker.fetch(new Request(o + '/items.json'), portals[o])).text());
const T = { sail: 'Restitched a gaff mainsail by hand last winter', sailNeed: 'Someone to restitch a gaff mainsail before Easter', bees: 'Keeps bees on three roofs in the old harbour', hives: 'Someone to look after two hives of bees on a roof', organ: 'Tunes church organs by ear, pipes up to sixteen feet', choir: 'Someone to tune the pipes of a small church organ by ear', map: 'Draws maps of old harbours by hand in ink', deal: 'Someone to buy a wooden boat quietly, forty feet' };

// ---- who it is for ----
const A = await open('alva', { has: { 'sail-repair': T.sail, 'map-drawing': T.map, 'organ-tuning': T.organ }, need: { 'bee-keeping': T.hives, 'boat-buyer': T.deal } });
ok('without a word from anybody every item is for everyone', JSON.parse(await call(A, 'my_card')).links.length === 5);
const narrow = await call(A, 'card_items', { action: 'for', numbers: [await no(A, T.sail)], who: 'connected' }); ok('"only for people I\'m connected with" is one call, and done at once', /Only people they are connected with/.test(narrow), narrow);
const one = await call(A, 'card_items', { action: 'for', numbers: [await no(A, T.deal)], who: 'bo@mazel' }); ok('so is "just for Bo"', /Only bo@mazel sees this now/.test(one) && /not connected with bo@mazel yet/.test(one), one);
let pub = await pageOf(A); ok('neither is on the card anybody can open', !pub.includes(T.sail) && !pub.includes('sail-repair') && !pub.includes(T.deal) && !pub.includes('boat-buyer') && pub.includes(T.map));
ok('a NEED narrowed later is taken back from the directory at once', ![...directoryKV.m.values()].some((v) => v.includes('wooden boat') || v.includes('boat-buyer')));
{ const old = wire.find((w) => w.to === R && w.body.includes('wooden boat')); const r = await (await fetch(R + '/cast', { method: 'POST', headers: { 'content-type': 'application/json' }, body: old.body })).json(); ok('and nobody who kept the signed copy can put it up again', !!r.error && ![...directoryKV.m.values()].some((v) => v.includes('wooden boat')), r.error); }
await timer(A); ok('nor is either at the directory after a run of the timer', ![...directoryKV.m.values()].some((v) => v.includes('gaff') || v.includes('wooden boat') || v.includes('boat-buyer')));
const ids = [...portals[A].MAILBOX.m].filter(([k]) => /published|config:public/.test(k)).map(([, v]) => v).join(); ok('nor in the copy kept for strangers', !ids.includes(T.sail) && !ids.includes(T.deal));
const msg = await call(A, 'card_items', { action: 'list' }); ok('the owner sees who each is for, by number', /Not for everyone:/.test(msg) && /for people you are connected with/.test(msg) && /for bo@mazel only/.test(msg), msg.slice(msg.indexOf('Not for')));
ok('wider again needs their own word', /Show this on your card\? Yes or no\./.test(await call(A, 'card_items', { action: 'for', numbers: [await no(A, T.sail)], who: 'everyone' })) && /Not yet/.test(await call(A, 'card_items', { action: 'for', numbers: [await no(A, T.deal)], who: 'connected' })) && !(await pageOf(A)).includes(T.sail));
ok('a NEED never carries a yes ahead', /Only a HAS/.test(await call(A, 'card_items', { action: 'for', numbers: [await no(A, T.deal)], who: 'connected', yes_ahead: true, confirmed: true })));
const ask = await call(A, 'card_items', { action: 'for', numbers: [await no(A, T.sail)], who: 'connected', yes_ahead: true }); ok('a yes ahead needs their own word, and says what it means', /Not yet/.test(ask) && /without asking them first/.test(ask), ask);
ok('the file keeps it, and reads it back the same', /\[tribe\] sail-repair - Restitched/.test(portals[A].MAILBOX.m.get('memory:card.md')) && /\[directed\] boat-buyer.*\(for: bo@mazel\)/.test(portals[A].MAILBOX.m.get('memory:card.md')));

// ---- connecting, and the match ----
const B = await open('bo', { need: { 'sail-repair': T.sailNeed }, has: { 'bee-keeping': T.bees, 'old-harbours': 'Old harbours of the north, forty years of photographs' } });
ok('(a stranger can not see the held ones)', !(await (await fetch(B + '/card')).text()).includes(T.sail)); served = []; wire = [];
const said = await connect(A, B);
ok('the one who said the second yes hears the best match in the same breath', /What bo@mazel has or can do: Keeps bees on three roofs in the old harbour\nIt fits your NEED: .*\nDo you want to take it up with them\? Yes or no\.$/.test(JSON.parse(said).tell_them), said);
ok('and so does the other, about the same two items', /You and alva@mazel are connected\. The best match/.test(inbox(B)) && /You and bo@mazel are connected\. The best match/.test(inbox(A)), inbox(B).split('\n').pop());
const fa = all(A, 'fit:')[0], fb = all(B, 'fit:')[0]; ok('both portals picked the same pair', !!fa && !!fb && fa.mine.link === fb.theirs.link && fa.theirs.link === fb.mine.link, JSON.stringify([fa && fa.mine.text, fa && fa.theirs.text, fb && fb.mine.text]));
ok('LOCK 12: both items are on the two cards, word for word', [T.sail, T.hives, T.map].includes(fa.mine.text) && [T.sailNeed, T.bees].includes(fa.theirs.text));
const cardA = all(B, 'known:').find((c) => c.handle === h(A)); ok('a connected contact now sees what is for connected contacts, and what is for them alone', cardA.items.some((i) => i.text === T.sail && i.for === 'connected') && cardA.items.some((i) => i.text === T.deal && i.for === 'you'));
ok('asked under their own key, and nobody else\'s', served.filter((s) => s.body.includes(T.sail)).every((s) => /[?&]as=bo%40mazel/.test(s.url)) && served.some((s) => s.body.includes(T.sail)));
ok('nobody was asked twice, or for the other person', all(A, 'intro:').filter((i) => !i.connect).length === 0 && all(B, 'intro:').filter((i) => !i.connect).length === 0);
// One says yes, then the other.
const y1 = await call(B, 'respond_intro', { intro_id: fb.id, decision: 'accepted', confirmed: true }); ok('one yes goes to the other person', /asked next/.test(y1) && waits(A).length === 1, y1);
const y2 = await call(A, 'respond_intro', { intro_id: fa.id, decision: 'accepted', confirmed: true }); ok('answering the question they already had is the second yes', /both said yes/i.test(y2) && !waits(A).length, y2);
ok('it goes on in the thread they have, on both sides', all(A, 'conv:').length === 1 && all(B, 'conv:').length === 1 && [A, B].every((o) => all(o, 'convm:').some((m) => /You have both said yes to this/.test(JSON.stringify(m)))), `${all(A, 'conv:').length} ${all(B, 'conv:').length}`);
const rec = all(A, 'outcome:').filter((o) => o.record && Object.keys(o.record.signatures).length === 2); ok('and the match has an outcome of its own, signed by both', rec.length === 2 && rec.some((o) => o.record.body.kind !== 'connect'), rec.length);

// ---- what is left over is found on the timer ----
const seenBy = () => all(A, 'fit:').length + all(B, 'fit:').length; const n0 = seenBy(); for (let i = 0; i < 4; i++) { await timer(A); await timer(B); }
ok('the next match between them is found by the timer', seenBy() > n0 || all(B, 'fit:').some((f) => f.state === 'asked'), `${n0} then ${seenBy()}`);
const snap = JSON.stringify([...portals[A].MAILBOX.m]); await timer(A); ok('a run with nothing new writes nothing', JSON.stringify([...portals[A].MAILBOX.m]) === snap);

// ---- somebody else never sees it ----
const C = await open('cleo', { need: { 'sail-repair': T.sailNeed } }); served = []; await connect(A, C);
ok('another connected contact sees what is for connected contacts, and not what is for Bo', served.some((s) => /as=cleo/.test(s.url) && s.body.includes(T.sail)) && !served.some((s) => /as=cleo/.test(s.url) && s.body.includes(T.deal)));
const M = await open('mo', { need: { 'sail-repair': T.sailNeed } }); await call(A, 'cards', { action: 'add', url: M + '/card', tier: 'inner' }); await call(M, 'cards', { action: 'add', url: A + '/card' }); served = []; for (let i = 0; i < 4; i++) { await timer(M); await timer(A); }
ok('somebody whose card is only held, however close, does not', !served.some((s) => /as=mo/.test(s.url)) && !served.some((s) => s.body.includes(T.sail) && !/as=(bo|cleo)/.test(s.url)));
const sailId = cardA.items.find((i) => i.text === T.sail).link; ok('its address is nobody\'s page', (await worker.fetch(new Request(sailId), portals[A])).status === 404 && (await worker.fetch(new Request(sailId + '.json'), portals[A])).status === 404);
const g = await call(M, 'open_link', { link: sailId, words: 'I need this.', confirmed: true }); ok('somebody who learned the address gets nothing for it', /not on the card/.test(g) && !waits(A).length, g);
// The same, sent straight at the portal under their own good signature.
const b64u = (b) => Buffer.from(b).toString('base64url'), canon = (v) => v === null || typeof v !== 'object' ? JSON.stringify(v) : Array.isArray(v) ? '[' + v.map(canon).join(',') + ']' : '{' + Object.keys(v).sort().map((k) => JSON.stringify(k) + ':' + canon(v[k])).join(',') + '}';
const signAs = async (o, body) => { const s = JSON.parse(portals[o].MAILBOX.m.get('config:signing')), b = JSON.parse(JSON.stringify({ alg: 'Ed25519', ...body })), k = await crypto.subtle.importKey('jwk', s.priv, { name: 'Ed25519' }, false, ['sign']); return { ...b, sig: b64u(await crypto.subtle.sign({ name: 'Ed25519' }, k, new TextEncoder().encode(canon(b)))), kid: s.kid }; };
const direct = async (from, to, body) => (await (await worker.fetch(new Request(to + '/a2a', { method: 'POST', headers: { 'content-type': 'application/json', 'CF-Connecting-IP': '203.0.113.5' }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'SendMessage', params: { message: { messageId: crypto.randomUUID(), role: 'ROLE_USER', parts: [{ text: 'x' }], metadata: { handle: h(from), cardUrl: from + '/card', action: await signAs(from, { v: 1, handle: h(from), publicKey: JSON.parse(portals[from].MAILBOX.m.get('config:signing')).pub, cardUrl: from + '/card', rpc: from + '/a2a', castAt: new Date().toISOString(), to: h(to), ...body }) } } } }) }), portals[to])).json());
const myNeed = JSON.parse(await call(M, 'my_card')).links.find((l) => l.side === 'NEED').link.split('/').pop(), sid = sailId.split('/').pop();
for (const [what, body] of [['an agent\'s match', { type: 'item.answer', item: { id: sid, side: 'HAS' }, with: { id: myNeed, side: 'NEED' } }], ['an introduction', { type: 'intro.propose', introId: crypto.randomUUID().replace(/-/g, ''), why: 'x', path: [h(M)], proposer: { handle: h(M) }, item: { id: sid, side: 'HAS' }, with: { id: myNeed, side: 'NEED' } }]]) { const r = await direct(M, A, body); ok(`${what} about it, sent straight to the portal, is refused as if it were not there`, !!r.error && /not on this card/.test(r.error.message), r.error && r.error.message); }
const e = Date.now() + 60000, q = await signAs(M, { as: 'bo@mazel', e, at: A }), forged = await worker.fetch(new Request(`${A}/card?${new URLSearchParams({ as: 'bo@mazel', e: String(e), alg: q.alg, sig: q.sig })}`), portals[A]); ok('nor can they ask for it in a connected contact\'s name', forged.status === 403);
const q2 = await signAs(B, { as: 'bo@mazel', e, at: C }), moved = await worker.fetch(new Request(`${A}/card?${new URLSearchParams({ as: 'bo@mazel', e: String(e), alg: q2.alg, sig: q2.sig })}`), portals[A]); ok('and a question signed for another portal opens nothing here', moved.status === 403);

// ---- the yes given ahead ----
const D = await open('dag', { has: { 'organ-tuning': T.organ } }); const okd = await call(D, 'card_items', { action: 'for', numbers: [await no(D, T.organ)], who: 'connected', yes_ahead: true, confirmed: true }); ok('a HAS for connected contacts can carry the yes', /gets their yes/.test(okd), okd);
const E = await open('egil', { need: { 'organ-tuning': T.choir } }); wire = []; await connect(D, E);
ok('the match is answered at once, and only the other person is asked', waits(E).filter((i) => !i.connect).length === 1 && !waits(D).length && !all(D, 'fit:').some((f) => f.state === 'asked'), inbox(E));
ok('the owner reads in their inbox what was answered, with what, and for whom', /Sent, with the yes you gave ahead: your HAS, Tunes church organs/.test(inbox(D)) && /From egil\b/.test(inbox(D)), inbox(D).split('\n').filter((x) => /ahead/.test(x)).join());
ok('earlier introductions are not shown on a yes nobody was there for', wire.filter((w) => w.action.type === 'intro.propose' && w.action.item).every((w) => !(w.action.history || []).length));
await call(E, 'respond_intro', { intro_id: waits(E)[0].id, decision: 'accepted', confirmed: true }); ok('their yes is the second', all(D, 'intro:').some((i) => !i.connect && i.state === 'connected') && all(D, 'conv:').length === 1);
const F = await open('frej', { has: { 'organ-tuning': T.organ } }), G = await open('gro'); await call(F, 'card_items', { action: 'for', numbers: [await no(F, T.organ)], who: 'connected', yes_ahead: true, confirmed: true }); await connect(F, G);
ok('with nothing that fits, both are told so, and nothing is made up', [F, G].every((o) => /Nothing on your two cards fits yet/.test(inbox(o))) && ![...all(F, 'fit:'), ...all(G, 'fit:')].length);
await call(G, 'update_card', { add_need: 'organ-tuning', confirmed: true }); await call(G, 'update_card', { gloss_tag: 'organ-tuning', gloss_text: T.choir, confirmed: true });
const link = () => (all(G, 'known:').find((c) => c.handle === h(F)).items.find((i) => i.text === T.organ) || {}).link;
const r1 = await call(G, 'open_link', { link: link(), confirmed: true }); ok('somebody connected who says yes to it first has both yeses at once', /both said yes/i.test(r1) && all(F, 'intro:').some((i) => !i.connect && i.state === 'connected') && /Sent, with the yes you gave ahead/.test(inbox(F)), r1);
// Ways around it.
const K = await open('kaj', { has: { 'organ-tuning': T.organ } }), X = await open('xi', { need: { 'organ-tuning': T.choir } }); await call(K, 'card_items', { action: 'for', numbers: [await no(K, T.organ)], who: 'connected', yes_ahead: true, confirmed: true });
const kid = [...portals[K].MAILBOX.m].length && (await connect(K, await open('liv')), all('https://mazel.liv.example', 'known:')[0].items.find((i) => i.text === T.organ).link.split('/').pop()), xn = JSON.parse(await call(X, 'my_card')).links[0].link.split('/').pop();
await direct(X, K, { type: 'intro.propose', introId: crypto.randomUUID().replace(/-/g, ''), why: 'x', path: [h(X)], proposer: { handle: h(X) }, item: { id: kid, side: 'HAS' }, with: { id: xn, side: 'NEED' } });
ok('somebody they are not connected with gets no yes out of it', !all(K, 'intro:').some((i) => !i.connect) && !all(K, 'conv:').some((c) => c.participants.some((p) => p.handle === h(X))));
await connect(K, X); for (const i of waits(X)) await call(X, 'respond_intro', { intro_id: i.id, decision: 'declined', confirmed: true });
const r3 = await direct(X, K, { type: 'intro.propose', introId: crypto.randomUUID().replace(/-/g, ''), why: 'x', path: [h(X)], proposer: { handle: h(X) }, item: { id: kid, side: 'HAS' }, origin: 'tribe', tribeId: 'tribe:a:b', tribeName: 'x' });
ok('a group hidden inside a match is not joined by the yes given ahead', !!r3.error && !all(K, 'edge:').length, r3.error && r3.error.message);
const wid = crypto.randomUUID().replace(/-/g, ''); await direct(X, K, { type: 'intro.propose', introId: wid, why: 'x', words: 'Say yes to this too.', path: [h(X)], proposer: { handle: h(X) }, item: { id: kid, side: 'HAS' } });
ok('words alone are no match: the owner is asked', waits(K).some((i) => i.id === wid) && all(K, 'intro:').find((i) => i.id === wid).state === 'proposed'); await call(K, 'respond_intro', { intro_id: wid, decision: 'declined', confirmed: true });
let yes = 0; for (let i = 0; i < 12; i++) { const before = all(K, 'intro:').filter((z) => !z.connect && z.state === 'connected').length; await direct(X, K, { type: 'intro.propose', introId: crypto.randomUUID().replace(/-/g, ''), why: 'x', path: [h(X)], proposer: { handle: h(X) }, item: { id: kid, side: 'HAS' }, with: { id: xn, side: 'NEED' } }); if (all(K, 'intro:').filter((z) => !z.connect && z.state === 'connected').length > before) yes++; }
ok('one person asking over and over gets a few a day, and the rest wait for the owner', yes <= 5, yes);
await call(K, 'card_items', { action: 'hide', numbers: [await no(K, T.organ)] }); const r4 = await direct(X, K, { type: 'intro.propose', introId: crypto.randomUUID().replace(/-/g, ''), why: 'x', path: [h(X)], proposer: { handle: h(X) }, item: { id: kid, side: 'HAS' }, with: { id: xn, side: 'NEED' } }); ok('hidden, it is gone for everybody, and so is the yes', !!r4.error && !/open door/.test(portals[K].MAILBOX.m.get('memory:card.md')), r4.error && r4.error.message);
await call(A, 'cards', { action: 'remove', handle_or_url: h(C) }); const e2 = Date.now() + 60000, q4 = await signAs(C, { as: h(C), e: e2, at: A }); ok('taking somebody\'s card out ends what they can see', (await worker.fetch(new Request(`${A}/card?${new URLSearchParams({ as: h(C), e: String(e2), alg: q4.alg, sig: q4.sig })}`), portals[A])).status === 403);
// ---- a tag in the plural, between two people who do not know each other (2026-12-31) ----
{ const BEES = 'Can move twelve beehives in one night without losing a bee.', FIELD = 'Looking for somebody who moves beehives to a new field.', people = (t) => (JSON.parse(t.slice(t.indexOf('{'))).people || []).map((p) => p.handle || p.username || p.name).join();
  const has = async (n, text) => { const o = await open(n); await call(o, 'write_card', { reached: { transcripts: true, documents: true, ai_work: true }, items: [{ side: 'HAS', text, from: 'said' }] }); await call(o, 'pulse', {}); return JSON.parse(await call(o, 'my_card')).have.join(); };
  const tag = await has('vidar', BEES); ok('PLURAL: the short name of the HAS is in the singular', /beehive(?!s)/.test(tag), tag); await has('frida', 'Can build a beehive out of old wine boxes in a day.'); await has('gorm', 'Can mend a glass lens of a lighthouse lamp by hand.');
  for (const [who, t] of [['odile', 'beehives'], ['oddny', 'beehive'], ['orm', 'move-beehives'], ['ove', 'beehive-moving']]) { const f = people(await call(await open(who), 'find', { need_text: FIELD, tags: [t] })); ok(`PLURAL: a NEED with the tag ${t} finds Vidar`, /vidar/i.test(f), f); if (t === 'beehives') ok('PLURAL: and somebody whose line says it in the singular', /frida/i.test(f), f); ok(`PLURAL: and nobody else, with ${t}`, !/gorm/i.test(f), f); }
  const none = people(await call(await open('oskar'), 'find', { need_text: 'Looking for somebody who polishes glasses for a bar.', tags: ['bar-glasses'] })); ok('PLURAL: another word is still another word', !/vidar|frida/i.test(none), none); }
console.log(`match: ${pass} passed, ${fail} failed`); process.exit(fail ? 1 : 0);
