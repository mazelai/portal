// The whole loop of Yes, No, Flip (spec 14.15 point 27), twice around, by invented people: a line is flipped, somebody
// answers, the owner says yes, the ones who flipped it hear, the phones ring, and the friend's answer starts a new card.
import worker from '../src/index.js';
import './_plain.mjs';
import { press } from './press.mjs';
import { readFileSync } from 'node:fs';
const directory = (await import('./_directory.mjs')).default;
let pass = 0, fail = 0; const ok = (l, c, x = '') => { console.log((c ? 'PASS ' : 'FAIL ') + l + (x !== '' && !c ? '  -> ' + String(x).replace(/\s+/g, ' ').slice(0, 420) : '')); c ? pass++ : fail++; };
const mapKV = () => { const m = new Map(); return { m, get: async (k) => (Array.isArray(k) ? new Map(k.map((x) => [x, m.get(x) ?? null])) : m.get(k) ?? null), put: async (k, v) => { m.set(k, v); }, delete: async (k) => { m.delete(k); }, list: async ({ prefix = '', limit = 1000 } = {}) => ({ keys: [...m.keys()].filter((k) => k.startsWith(prefix)).sort().slice(0, limit).map((name) => ({ name })), list_complete: true }) }; };
const R = 'https://directory.loop.example', PHONES = 'https://push.loop.example', portals = {}, directoryKV = mapKV(); let wire = [], rang = [];
const J = (o, s = 200) => new Response(JSON.stringify(o), { status: s, headers: { 'content-type': 'application/json' } });
globalThis.fetch = async (u, i = {}) => { const url = String(u instanceof Request ? u.url : u), o = new URL(url).origin, init = { ...i, signal: undefined };
  if (o === R) return directory.fetch(new Request(url, init), { DIRECTORY: directoryKV });
  if (o === PHONES) { rang.push({ who: new URL(url).pathname.slice(1), body: init.body || '' }); return new Response('', { status: 201 }); }
  if (i.body && /\/a2a$/.test(url)) { const b = JSON.parse(i.body); wire.push({ to: o, text: i.body, action: (b.params.message.metadata || {}).action }); }
  return portals[o] ? worker.fetch(new Request(url, init), portals[o]) : J({}, 404); };
const call = async (o, name, args = {}) => { const r = await (await worker.fetch(new Request(o + '/mcp', { method: 'POST', headers: { 'content-type': 'application/json', authorization: `Bearer ${portals[o].INBOX_TOKEN}` }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: args } }) }), portals[o])).json(); return r.result ? r.result.content[0].text : `Error: ${r.error.message}`; };
const J1 = (t) => { try { return JSON.parse(t); } catch { return { error: t }; } }, tool = async (...a) => J1(await call(...a));
const timer = async (o) => { let p; await worker.scheduled({}, portals[o], { waitUntil: (x) => { p = x; } }); return p; };
const all = (o, p) => [...portals[o].MAILBOX.m].filter(([k]) => k.startsWith(p)).map(([key, v]) => { try { return { key, ...JSON.parse(v) }; } catch { return { key, v }; } });
const req = (link, opts = {}, ip = '198.51.100.7') => worker.fetch(new Request(link, { redirect: 'manual', ...opts, headers: { 'CF-Connecting-IP': ip, accept: 'text/html', ...(opts.headers || {}) } }), portals[new URL(link).origin]);
const page = async (link, cookie) => (await req(link, cookie ? { headers: { cookie } } : {})).text();
const form = (link, fields = {}, cookie, ip) => req(link, { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded', ...(cookie ? { cookie } : {}) }, body: new URLSearchParams(fields).toString() }, ip);
const text = (h) => h.replace(/<style[\s\S]*?<\/style>|<script[\s\S]*?<\/script>|<[^>]+>/g, ' ').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/\s+/g, ' ');
const at = (l, what) => { const u = new URL(l); return `${u.origin}${u.pathname}/${what}${u.search}`; };
const mail = async (o) => (await tool(o, 'check_mailbox')).messages || [];
const signIn = async (o) => { const l = (await call(o, 'inbox_link')).match(/https:\/\/\S+\/inbox\/open\?\S+/)[0], cookie = (await press(worker, portals[o], l)).headers.get('set-cookie').split(';')[0], h = await page(o + '/inbox', cookie); return { cookie, h, csrf: h.match(/data-csrf="([^"]+)"/)[1] }; };
const phone = async (o, zone) => { const { cookie, csrf } = await signIn(o); const r = await req(o + '/inbox/push', { method: 'POST', headers: { cookie, 'x-csrf': csrf, 'content-type': 'application/json' }, body: JSON.stringify({ endpoint: `${PHONES}/${portals[o].HANDLE.split('@')[0]}`, keys: { p256dh: 'x', auth: 'y' }, zone }) }); return r.status; };
const ding = async (o, cookie) => (await req(o + '/inbox/ding', { headers: { cookie } })).json();
const noon = (() => { const h = new Date().getUTCHours(), off = 12 - h; return `Etc/GMT${off <= 0 ? '+' : '-'}${Math.abs(off)}`; })(), night = (() => { let off = 2 - new Date().getUTCHours(); if (off < -12) off += 24; return `Etc/GMT${off <= 0 ? '+' : '-'}${Math.abs(off)}`; })();
const open = async (name, { need = {}, has = {} } = {}) => { const o = `https://mazel.${name}.example`;
  portals[o] = { HANDLE: `${name}@mazel`, PERSONA: '', NEED: '', HAVE: '', INBOX_TOKEN: `t-${name}`, MAILBOX: mapKV(), DIRECTORY_URL: R, PORTAL_ORIGIN: o, GUESTS: '1', RING_OFFER: '1' };
  await call(o, 'update_card', { persona: `${name[0].toUpperCase()}${name.slice(1)}, an invented person.`, ...(Object.keys(need).length ? { add_need: Object.keys(need) } : {}), ...(Object.keys(has).length ? { add_have: Object.keys(has) } : {}), confirmed: true });
  for (const [t, words] of Object.entries({ ...need, ...has })) await call(o, 'update_card', { gloss_tag: t, gloss_text: words, confirmed: true });
  await timer(o); return o; };
const connect = async (a, b) => { await call(b, 'connect', { link: `${a}/card`, confirmed: true }); const i = all(a, 'intro:').find((x) => x.connect && x.state === 'proposed'); await call(a, 'respond_intro', { intro_id: i.id, decision: 'yes', confirmed: true }); };
const saveRest = async (o, g, days) => { const { key, ...rest } = g; portals[o].MAILBOX.m.set(key, JSON.stringify({ ...rest, asked: 1, lastAskedAt: new Date(Date.now() - days * 86400000 - 60000).toISOString() })); };
const lineNo = async (o, words) => { const t = await call(o, 'card_items', { action: 'list' }), l = t.split('\n').find((x) => x.includes(words)); return Number(l.match(/(\d+)\. /)[1]); };

const round = async (n, P) => {
  console.log(`\n---- round ${n} ----`); wire = []; rang = [];
  const O = await open(P.owner, { need: { 'pipe-maker': P.need, 'quiet-buyer': 'Looking for a buyer for the old workshop' }, has: { 'organ-tuning': P.has } });
  const M = await open(P.flipper, { has: { 'bee-keeping': 'Can place bee hives on flat roofs' } }), S = await open(P.portalFriend, { has: { 'lead-casting': 'Can cast lead organ pipes for chapel repairs' } });
  await connect(O, M); await connect(M, S); rang = [];
  ok('a phone is put on in the Mazel inbox page', (await phone(O, noon)) === 200 && (await phone(M, noon)) === 200);
  const needNo = await lineNo(O, P.need), hasNo = await lineNo(O, P.has), privNo = await lineNo(O, 'old workshop');
  const inbox = await signIn(O); ok('before any ring is opened the page says nothing can reach them', /Nothing can reach you yet\./.test(inbox.h));

  // 1. a NEED to a friend with nothing installed
  const a = await tool(O, 'flip', { number: needNo, to: P.friend }), h = text(await page(a.link));
  ok('1 NEED: the friend reads who, the line and three answers', new RegExp(`${P.Owner}@mazel is looking for this`).test(h) && /Can you help\? Yes No Flip to a friend/.test(h) && /What is Mazel\?/.test(h), h);
  const y = await form(at(a.link, 'yes'), { words: 'My brother casts lead pipes', name: P.friend, reach: '555 0100' }), kept = y.headers.get('location'), k = text(await page(kept));
  ok('1 one yes on the page and the two are connected', new RegExp(`You and ${P.Owner}@mazel are connected`).test(k) && /Come back by the same link\./.test(k), k);
  const d = await ding(O, inbox.cookie);
  ok('1 the owner\'s phone rings at once, with no name and no word of the line', rang.length === 1 && rang[0].who === P.owner && rang[0].body === '' && d.title === 'Your flip worked.' && d.body === 'Open your Mazel inbox to see it.' && !JSON.stringify(d).toLowerCase().includes(P.friend.toLowerCase()), JSON.stringify([rang, d]));
  await page(O + d.url, inbox.cookie); if (!/\/t\//.test(d.url)) await page(O + '/inbox?ring=phone', inbox.cookie);
  ok('1 the ring counts as a way that works once it was opened', !/Nothing can reach you yet\./.test(await page(O + '/inbox', inbox.cookie)));
  const make = (await page(kept)).match(/href="(https:\/\/start\.mazel\.ai\/#[^"]+)"/)[1].replace(/&amp;/g, '&'), frag = new URLSearchParams(new URL(make).hash.slice(1));
  ok('1 the offer of a portal carries their answer as the first HAS, after the # where no server reads it', frag.get('first') === 'has:My brother casts lead pipes' && frag.get('from') === kept, make);

  // 2. a HAS to a friend, answered by the friend's AI
  const b = await tool(O, 'flip', { number: hasNo, to: P.friend2 }), hb = text(await page(b.link)), item = new URL(b.link).pathname.split('/').pop(), fid = new URL(b.link).searchParams.get('f');
  ok('2 HAS: the page and the message say it the other way round', new RegExp(`${P.Owner}@mazel can help with this`).test(hb) && /Is this for you\? Yes No Flip to a friend/.test(hb) && /I can help with this and thought of you/.test(b.message), hb + b.message);
  ok('2 the yes page asks what they need it for', /What do you need it for\?/.test(text(await page(at(b.link, 'yes')))) && /first NEED on your own card/.test(text(await page(at(b.link, 'yes')))));
  const ai = await (await req(O + '/a2a', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'SendMessage', params: { message: { messageId: crypto.randomUUID(), role: 'ROLE_USER', parts: [{ text: 'x' }], metadata: { action: { type: 'guest.answer', v: 1, item, flip: fid, say: 'yes', words: 'Our chapel organ is flat', name: P.friend2 } } } } }) })).json();
  const p2 = ai.result.message.parts[1].data; ok('2 their AI answers, and the two are connected', p2.answer === 'yes', JSON.stringify(ai));
  const make2 = (await page(p2.link)).match(/#first=(\w+):/)[1]; ok('2 a yes to a HAS starts their own card with a NEED', make2 === 'need');

  // 2b. a friend who has a portal answers on the pages: "I already have a portal", and yes in their own inbox
  const pb = await tool(O, 'flip', { number: hasNo, to: P.portalFriend }), home = await signIn(S), before = await page(`${S}/inbox/item?link=${encodeURIComponent(pb.link)}`, home.cookie), hid = before.match(/name="link" value="([^"]+)"/)[1].replace(/&amp;/g, '&');
  ok('2b PORTAL: their own page says that a yes connects them, because the owner sent it', /Say yes and you two are connected\./.test(text(before)) && !/They are asked next/.test(text(before)), text(before));
  const went = await form(`${S}/inbox/item`, { csrf: before.match(/name="csrf" value="([^"]+)"/)[1], link: hid, words: 'Our chapel organ needs tuning' }, home.cookie), pr = text(await page(S + went.headers.get('location'), home.cookie));
  ok('2b PORTAL: and one press does it, and opens the page for a yes from both', /^\/inbox\/both\/[a-f0-9]{32}$/.test(went.headers.get('location')) && /You have both said yes\./.test(pr) && /Our chapel organ needs tuning/.test(pr) && all(O, 'intro:').some((i) => i.from && i.from.handle === `${P.portalFriend}@mazel` && i.item && i.item.id === item && i.state === 'connected'), pr);

  // 3. a link to share, answered by two
  const l = await tool(O, 'flip', { number: hasNo, share: true }), again = await tool(O, 'flip', { number: hasNo, share: true });
  ok('3 SHARE: one link for one line, the same when asked again', /\?f=[a-z2-7]{16}$/.test(l.link) && l.link === again.link && !l.message, JSON.stringify(l));
  const keptBy = []; for (const [i, name] of [P.two[0], P.two[1]].entries()) { const r = await form(at(l.link, 'yes'), { words: `I need organ ${i + 1} tuned`, name }, undefined, `203.0.113.${n}${i}`); keptBy.push(r.headers.get('location')); }
  ok('3 two people answer it, and each waits for the owner, on the owner\'s own link too', all(O, 'intro:').filter((i) => i.shared && i.state === 'proposed').length === 2 && /Your yes is in/.test(await page(keptBy[0])));
  const line = await page(`${O}/inbox/line?no=${hasNo}`, inbox.cookie), lt = text(line);
  ok('3 the owner sees both in one place, by name, through the link, with a yes and a no each', /2 people said yes/.test(lt) && lt.includes(P.two[0]) && lt.includes(P.two[1]) && (line.match(/value="accepted"/g) || []).length === 2 && /through your link/.test(lt) && /Nobody has checked these names\. Neither sees the other\./.test(lt), lt);
  const shown = [...line.matchAll(/name="intro" value="([a-f0-9]{32})"/g)].map((m) => m[1]), csrf = inbox.csrf;
  // Two who answer in the same instant can be listed either way round, so each is found by name.
  const ids = P.two.slice(0, 2).map((name) => shown.find((id) => JSON.stringify(all(O, 'intro:').find((i) => i.id === id)).includes(JSON.stringify(name))));
  await form(O + '/inbox/answer', { csrf, intro: ids[0], line: hasNo, decision: 'accepted' }, inbox.cookie); const no = await form(O + '/inbox/answer', { csrf, intro: ids[1], line: hasNo, decision: 'declined' }, inbox.cookie);
  ok('3 one yes and one no: one is connected, the other hears "Not this time"', /are connected/.test(await page(keptBy[0])) && /Not this time/.test(await page(keptBy[1])) && no.status === 200);
  await req(keptBy[0].replace(/\/g\/([a-f0-9]{32})/, '/g/$1.json'), { method: 'POST' }); await req(keptBy[0].replace(/\/g\/([a-f0-9]{32})/, '/g/$1.json'), { method: 'POST' });
  const sum = await tool(O, 'flip', { number: hasNo, share: true }); ok('3 two plain totals, and a portal is counted once', JSON.stringify(sum.brought) === '{"said yes":2,"opened a portal":1}', JSON.stringify(sum.brought));

  // 4. somebody with a portal flips the owner's line to a friend with none
  const needItem = all(O, 'config:card').find((x) => x.key === 'config:card') && (await tool(O, 'my_card')).links.find((x) => x.side === 'NEED').link;
  await timer(M); await call(M, 'open_link', { link: needItem });
  const known = { id: 'e'.repeat(32), handle: portals[O].HANDLE, publicKey: 'x', mine: { id: 'aaaaaaaaaaaa', side: 'HAS', text: 'Can place bee hives on flat roofs' }, theirs: { id: new URL(needItem).pathname.split('/').pop(), side: 'NEED', text: P.need, link: needItem, tag: 'pipe-maker' }, state: 'asked', at: new Date().toISOString() };
  portals[M].MAILBOX.m.set(`fit:${known.id}`, JSON.stringify(known)); portals[M].MAILBOX.m.set('msg:9999999999999:fit-e', JSON.stringify({ no: 900, id: 'fit-e', mine: true, receivedAt: new Date().toISOString(), action: { type: 'note', v: 1, introId: known.id }, text: 'x' }));
  const mi = await signIn(M), mt = text(mi.h); ok('4 the flipper\'s inbox shows the line with the three answers', /Can you help\? Yes No Flip to a friend/.test(mt) && new RegExp(`From ${P.Owner}@mazel, who you are connected with`).test(mt), mt);
  // Their AI's picks for a line that waits in the Mazel inbox (2026-12-24, decision 21).
  const ib = (...l) => tool(M, 'flip', { picks: l.map(([name, why, number = 900]) => ({ number, where: 'inbox', name, why })) }), at0 = wire.length, left = await ib(['Orla Finch', 'Casts pipes at a foundry, Nov'], ['Bo Ward', 'Asked about metal pipe, Dec'], ['Nobody', 'x y', 4321]), pm = text((await signIn(M)).h);
  ok('4 PICKS: left for a line in the Mazel inbox, by its inbox number, and a number that is not there is said', /left for 1 lines/.test(left.left || '') && (left.not_left || []).length === 1, JSON.stringify(left));
  ok('4 PICKS: the first screen names the first one, and says their AI suggested it, with the day', /Orla\S* ?\w* could take this\. Suggested by your AI, \w+ \d+/.test(pm) && !/Bo Ward could take/.test(pm), pm);
  const fp = text(await page(`${M}/inbox/flip?on=${known.id}`, mi.cookie)); ok('4 PICKS: its flip page shows each with the reason', /Suggested by your AI/.test(fp) && /Casts pipes at a foundry, Nov/.test(fp) && /Asked about metal pipe, Dec/.test(fp), fp);
  ok('4 PICKS: asking the tool who fits gives the same people', /Orla Finch/.test(JSON.stringify((await tool(M, 'flip', { number: 900, where: 'inbox' })).people)));
  ok('4 PICKS: leaving them sends nothing, and the owner of the line never sees them', wire.length === at0 && !JSON.stringify([...portals[O].MAILBOX.m]).includes('Orla'));
  ok('4 PICKS: the same number on their own card is another line', !Object.values(all(M, 'config:picks')[0] || {}).some((x) => x && x.text && x.text !== P.need), JSON.stringify(all(M, 'config:picks')));
  const sent = await tool(M, 'flip', { number: 900, where: 'inbox', to: P.friend3 }), hc = text(await page(sent.link || O));
  ok('4 the link comes from the owner\'s portal, and carries the flipper\'s name, not the owner\'s', String(sent.link).startsWith(O) && new RegExp(`${P.Flipper}@mazel flipped this to you`).test(hc) && !new RegExp(P.owner, 'i').test(hc.replace(/https:\S+/g, '')), JSON.stringify(sent) + hc);
  ok('4 the friend\'s name never left the flipper\'s portal', !wire.some((w) => w.text.includes(P.friend3)) && !all(O, 'flip:').some((f) => JSON.stringify(f).includes(P.friend3)));
  // the friend flips it again, and the last one says yes
  const on = (await form(at(sent.link, 'flip'), { name: P.friend3 })).headers.get('location'), two = (await page(on)).match(/https:\/\/[^\s<"]+\?f=[a-z2-7]{16}/)[0];
  ok('5 SECOND FLIP: the next friend sees the last name only', new RegExp(`${P.friend3} flipped this to you`).test(text(await page(two))));
  const last = (await form(at(two, 'yes'), { words: 'I run a small foundry', name: P.friend4 }, undefined, `203.0.113.9${n}`)).headers.get('location');
  const w1 = (await mail(O)).find((m) => m.text.includes('I run a small foundry')); ok('5 the owner reads the whole way it came', new RegExp(`It came through ${P.Flipper}@mazel and ${P.friend3}\\.`).test(w1.text), w1.text);
  rang = []; await call(O, 'respond_intro', { intro_id: w1.no, decision: 'yes', confirmed: true });
  const news = (await mail(M)).find((m) => /Your flip worked/.test(m.text)), md = await ding(M, mi.cookie);
  ok('5 the owner says yes: both flippers hear, one by phone and one on the page they kept', !!news && rang.some((r) => r.who === P.flipper) && md.title === 'Your flip worked.' && /Your flip worked/.test(await page(on)) && /are connected/.test(await page(last)), JSON.stringify([news && news.text, md, rang]));

  // 6. to a friend who has a portal
  const pf = await tool(M, 'flip', { number: 900, where: 'inbox', to: P.PortalFriend }); ok('6 PORTAL TO PORTAL: it asks before it sends', /goes to their Mazel inbox/.test(pf.tell_them || '') && !pf.link, JSON.stringify(pf));
  const go = await tool(M, 'flip', { number: 900, where: 'inbox', to: P.PortalFriend, confirmed: true }), sm = (await mail(S)).find((m) => /🪽/.test(m.text));
  ok('6 it lands in the friend\'s inbox', /^🪽 Sent to the Mazel inbox/.test(go.tell_them || '') && !!sm && sm.text.includes(`🪽 ${P.Flipper}@mazel flipped this to you`), JSON.stringify(go) + JSON.stringify(sm));
  const si = text((await signIn(S)).h); ok('6 their page shows it with the three answers', /flipped this to you/.test(si) && /Can you help\? Yes No Flip to a friend/.test(si), si);
  await tool(S, 'flip', { picks: [{ number: sm.no, where: 'inbox', name: 'Orla Finch', why: 'Casts pipes, Nov' }] }); const had = /Orla Finch/.test(JSON.stringify([...portals[S].MAILBOX.m.entries()].filter(([k]) => k === 'config:picks')));
  const sy = await call(S, 'respond_intro', { intro_id: sm.no, decision: 'yes', confirmed: true }), oi = all(O, 'intro:').find((i) => i.from && i.from.handle === portals[S].HANDLE && !i.own);
  ok('6 a yes there reaches the owner, with the way it came', !!oi && oi.state === 'proposed' && oi.through.join() === `${P.Flipper}@mazel`, sy + JSON.stringify(oi));
  ok('6 PICKS: a yes ends the line, and its picks go with it', had && !/Orla/.test(portals[S].MAILBOX.m.get('config:picks') || ''));
  if (oi) { await call(O, 'respond_intro', { intro_id: oi.id, decision: 'yes', confirmed: true }); ok('6 the owner\'s yes opens one thread between the two portals', all(S, 'conv:').some((c) => all(O, 'conv:').some((x) => x.contextId === c.contextId))); }

  // 7. a private line
  await call(O, 'card_items', { action: 'for', numbers: [privNo], who: 'connected', confirmed: true }); await timer(O); await timer(M);
  const pi = await tool(O, 'flip', { number: privNo, to: P.friend }); ok('7 PRIVATE: the owner is asked before their own private line goes to anybody', /Only .* would see it/.test(pi.tell_them || '') && !pi.link, JSON.stringify(pi));
  ok('7 a private line gets no link to share', /A private line gets no link to share/.test((await tool(O, 'flip', { number: privNo, share: true })).error || ''));
  const card = (await (await import('../src/index.js')), all(M, 'known:').find((c) => c.handle === portals[O].HANDLE)), held = (card.items || []).find((i) => /old workshop/.test(i.text));
  if (held) {
    const e = { ...known, id: 'd'.repeat(32), theirs: { id: held.id, side: 'NEED', text: held.text, link: held.link, tag: held.tag } }; portals[M].MAILBOX.m.set(`fit:${e.id}`, JSON.stringify(e)); portals[M].MAILBOX.m.set('msg:9999999999998:fit-d', JSON.stringify({ no: 901, id: 'fit-d', mine: true, receivedAt: new Date().toISOString(), action: { type: 'note', v: 1, introId: e.id }, text: 'x' }));
    const asks = await tool(M, 'flip', { number: 901, where: 'inbox', to: P.friend }), q = (await mail(O)).find((m) => /Someone wants to flip your NEED/.test(m.text));
    ok('7 somebody else\'s flip of it asks the owner first, and names nobody\'s friend', /is asked if you can flip it/.test(asks.tell_them || '') && !!q && !q.text.includes(P.friend) && all(O, 'flip:').every((f) => !f.priv), JSON.stringify(asks));
    const oy = await call(O, 'respond_intro', { intro_id: q.no, decision: 'yes', confirmed: true }), okd = (await mail(M)).find((m) => /You can flip this one now/.test(m.text)), pl = okd && okd.text.match(/https:\/\/\S+\?f=[a-z2-7]{16}/)[0], ph = pl ? await page(pl) : '';
    ok('7 on the owner\'s yes there is a link for that one friend, whose preview shows no words of the line', !!pl && /old workshop/.test(text(ph)) && !/og:description" content="[^"]*workshop/.test(ph) && !/Flip to a friend/.test(text(ph)), oy + (okd && okd.text));
    ok('7 without the link the line is still nowhere', !/workshop/.test(await page(pl.split('?')[0])));
  } else ok('7 the flipper holds the private line', false, JSON.stringify(card.items));

  // 8. settled
  const waits = (await form(at(sent.link, 'yes'), { words: 'I also cast pipes', name: 'Late' }, undefined, `203.0.113.8${n}`)).headers.get('location'), share2 = (await tool(O, 'flip', { number: needNo, share: true })).link;
  const done = text(await (await form(O + '/inbox/line', { csrf, no: needNo }, inbox.cookie)).text());
  ok('8 SETTLED: every link of the line stops, and whoever waited hears "Not this time"', /Taken care of/.test(done) && /This one is taken care of/.test(await page(share2)) && /This one is taken care of/.test(await page(a.link)) && /Not this time/.test(await page(waits)), done);
  const tot = (await tool(O, 'settings')).totals; ok('9 TOTALS: plain counts for every step', tot && tot['flips sent'] >= 6 && tot.replies >= 6 && tot.connected >= 5 && tot['portals made from a flip'] === 1, JSON.stringify(tot));
  return { O, M, S, needNo, hasNo };
};
await round(1, { owner: 'wren', Owner: 'wren', flipper: 'maya', Flipper: 'maya', portalFriend: 'sol', PortalFriend: 'sol', friend: 'Dana', friend2: 'Eli', friend3: 'Omar', friend4: 'Pia', two: ['Ines', 'Kofi'], need: 'Looking for a maker of lead organ pipes for 3 chapel repairs', has: 'Can tune small church organs by ear' });
const last = await round(2, { owner: 'tove', Owner: 'tove', flipper: 'ravi', Flipper: 'ravi', portalFriend: 'lune', PortalFriend: 'lune', friend: 'Bram', friend2: 'Asta', friend3: 'Nico', friend4: 'Gwen', two: ['Hugo', 'Mina'], need: 'Looking for someone who casts lead organ pipes for a village chapel', has: 'Can tune harpsichords and small organs' });

console.log('\n---- who to flip it to ----');
{
  const { O, hasNo } = last, note = (c) => call(O, 'contacts', { action: 'note', edge: 70, meetings: 12, small_meetings: 10, threads_sent: 20, threads_replied: 18, deals: 2, ...c });
  await call(O, 'update_card', { add_need: 'book-keeper', gloss_tag: 'book-keeper', gloss_text: 'Looking for someone to keep the books for a small organ workshop', confirmed: true }); const no = await lineNo(O, 'keep the books');
  for (const c of [{ name: 'Dana Reyes', org: 'spoke.example', role: 'Kept the books for a bike shop, 2025', have: ['book-keeping'] }, { name: 'Ola Brandt', org: 'quiet.example', role: 'Keeps the books for two bakeries and a small workshop', have: ['book-keeping'] }, { name: 'Rui Costa', org: 'boats.example', role: 'Sails ferries', have: ['sailing'] }, { name: 'Dana Holt', org: 'reef.example', role: 'Teaches diving', have: ['diving'] }]) await note(c);
  const ola = all(O, 'ghost:').find((g) => g.name === 'Ola Brandt'); await call(O, 'contacts', { action: 'never_ask', ghost_id: ola.id });
  // An ordinary contact, a few mails and one answer, and one who never wrote back. The second used to be left out.
  await call(O, 'contacts', { action: 'note', name: 'Bea Lind', org: 'lath.example', role: 'Keeps books for a wood workshop', have: ['book-keeping'], threads_sent: 3, threads_replied: 1 });
  await call(O, 'contacts', { action: 'note', name: 'Cal Moss', org: 'fern.example', role: 'Keeps books for a glass workshop', have: ['book-keeping'], threads_sent: 1, threads_replied: 0 });
  { const w = (await tool(O, 'flip', { number: no })).people || []; ok('everybody whose record fits can be named to the person, and of two who fit as well the closer one comes first', w.some((p) => p.name === 'Bea Lind') && w.findIndex((p) => p.name === 'Cal Moss') > w.findIndex((p) => p.name === 'Bea Lind'), JSON.stringify(w)); }
  const s = await tool(O, 'flip', { number: no }); ok('ASKED WHO: people whose record fits, each with why, and no score', (s.people || []).some((p) => p.name === 'Dana Reyes' && /bike shop/.test(p.why)) && !s.people.some((p) => /Rui|Holt/.test(p.name)) && !/score|"fit"|edge/.test(JSON.stringify(s)) && /someone else/.test(s.tell_them), JSON.stringify(s));
  ok('NEVER ASK: not suggested, and not flipped by name', !s.people.some((p) => /Ola/.test(p.name)) && /marked never ask/.test((await tool(O, 'flip', { number: no, to: 'Ola' })).error || ''));
  const which = await tool(O, 'flip', { number: no, to: 'Dana' }); ok('TWO PEOPLE OF ONE NAME: it asks which', /That could be 2 people\. Which one\? Dana Holt \(reef\.example\), Dana Reyes/.test(which.error || ''), JSON.stringify(which));
  const f = await tool(O, 'flip', { number: no, to: 'Dana Reyes' }), g = all(O, 'ghost:').find((x) => x.name === 'Dana Reyes'); ok('the flip is written on the contact', !!f.link && g.asked === 1 && !!g.lastAskedAt, JSON.stringify(f));
  const f2 = await tool(O, 'flip', { number: hasNo, to: 'Dana Reyes' }); ok('ASKED LATELY: it says so, and leaves it to them', /You asked Dana today/.test(f2.tell_them || ''), JSON.stringify(f2));
  const many = await tool(O, 'flip', { number: no, to: ['Uma', 'Vik', 'Yan'] }); ok('SEVERAL AT ONCE: each has a link and a message', (many.friends || []).length === 3 && new Set(many.friends.map((x) => x.link)).size === 3, JSON.stringify(many));
  const { cookie, csrf } = await signIn(O), w = await page(`${O}/inbox/flip?no=${hasNo}`, cookie); ok('NO AI: the page asks who, with a box for a name and a link to share', /Who is it for\?/.test(w) && /placeholder="First name"/.test(w) && /Or get a link to share/.test(w) && /Only you see these names\. Nothing is sent yet\./.test(w));
  const sp = text(await (await form(O + '/inbox/flip', { csrf, no: hasNo, share: '1' }, cookie)).text()); ok('NO AI: the link to share, with its two totals', /Share this line/.test(sp) && /What your link brought/.test(sp) && /said yes/.test(sp) && /opened a portal/.test(sp), sp);
}
console.log('\n---- the picks their AI leaves ----');
{
  const { O, hasNo } = last, note = (c) => call(O, 'contacts', { action: 'note', threads_sent: 3, threads_replied: 2, ...c }), gh = (n) => all(O, 'ghost:').find((g) => g.name === n), store = portals[O].MAILBOX.m, body = async (r) => text(await r.text());
  await call(O, 'update_card', { add_need: 'bellows-leather', gloss_tag: 'bellows-leather', gloss_text: 'Looking for soft leather to patch 4 bellows', confirmed: true }); const no = await lineNo(O, 'patch 4 bellows');
  for (const name of ['Tilda Voss', 'Jory Pike', 'Nell Marsh', 'Abe Stone']) await note({ name, org: 'field.example', role: 'Farmer' });
  const { cookie, csrf } = await signIn(O), who = () => page(`${O}/inbox/flip?no=${no}`, cookie), one = () => page(`${O}/inbox/line?no=${no}`, cookie), pick = (...l) => tool(O, 'flip', { picks: l.map(([name, why = 'Tans hides at home, Nov', number = no]) => ({ number, name, why })) });
  store.delete('config:read-asked'); const asked = (await (await worker.fetch(new Request(O + '/mcp', { method: 'POST', headers: { 'content-type': 'application/json', authorization: `Bearer ${portals[O].INBOX_TOKEN}` }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'check_mailbox', arguments: {} } }) }), portals[O])).json()).result.content.map((c) => c.text).join(' ');
  const steps = await call(O, 'card_items', { action: 'refresh' }); ok('PICKS: asked for with a card refresh, and with the daily read when that is what is due', /LEAVE YOUR PICKS/.test(steps) && (!/READ WHAT IS NEW/.test(asked) || /LEAVE YOUR PICKS/.test(asked)), steps.slice(-300));
  ok('PICKS: with none left, the portal does its own matching and does not say an AI did', !/Suggested by your AI/.test(await who()));
  const sent = wire.length, r = await pick(['Tilda Voss', 'Tans hides at home, Nov'], ['Jory Pike', 'Mends saddles, Oct'], ['Wim', 'Told them about a tannery, Dec'], ['Nell Marsh'], ['Abe Stone', ''], ['Tilda Voss', 'x y', 9999]);
  ok('PICKS: three for a line at most, each with a reason, on a line that is there', /left for 1 lines/.test(r.left || '') && r.not_left.length === 3 && !JSON.stringify(all(O, 'config:picks')).includes('Nell'), JSON.stringify(r));
  let h = text(await who()); ok('PICKS: the Mazel inbox page shows them, marked, with the day and each reason', /Suggested by your AI, \w+ \d+/.test(h) && /Tilda\s*Tans hides at home, Nov/.test(h) && /Mends saddles, Oct/.test(h) && /Told them about a tannery/.test(h), h);
  ok('PICKS: the page of the line shows the same', /Suggested by your AI/.test(await one())); ok('PICKS: leaving them sends nothing', wire.length === sent);
  const link = (await (await req(O + '/items.json', { headers: { accept: 'application/json' } })).json()).items.find((i) => /bellows/.test(i.text)).link, out = (await page(link)) + (await (await req(link + '.json', { headers: { accept: 'application/json' } })).text()) + (await page(O + '/card')) + (await (await req(O + '/items.json')).text());
  ok('PICKS: nobody else sees a name or a reason', !/Tilda|Jory|tannery|Tans hides/.test(out)); ok('PICKS: the page is closed without the owner\'s sign-in', !/Tilda/.test(await page(`${O}/inbox/flip?no=${no}`)));
  await saveRest(O, gh('Jory Pike'), 3); h = text(await who()); ok('PICKS: it says when one was asked a few days ago, and leaves it to them', /You asked Jory 3 days ago\./.test(h), h);
  await call(O, 'contacts', { action: 'never_ask', ghost_id: gh('Jory Pike').id }); ok('PICKS: a contact marked never ask is gone from them at once', !/Jory/.test(await who()) && /Tilda/.test(await who())); ok('PICKS: and can not be left again', /never ask/.test(JSON.stringify((await pick(['Jory Pike'], ['Tilda Voss'], ['Wim'])).not_left || '')));
  h = await body(await form(O + '/inbox/flip', { csrf, no, pick: 'name:Wim' }, cookie)); ok('PICKS: somebody who is no contact can be tapped too', /Send this to Wim|to Wim/.test(h), h);
  await form(O + '/inbox/flip', { csrf, no, pick: gh('Tilda Voss').id }, cookie); ok('PICKS: whoever the line was flipped to is not suggested for it again', !/Tilda/.test(await who()));
  const other = (d) => { const p = JSON.parse(store.get('config:picks')); for (const k in p) p[k].at = d; store.set('config:picks', JSON.stringify(p)); };
  other('2026-01-02'); await pick(['Nell Marsh', 'Keeps goats, Dec', hasNo]); const kept = JSON.parse(store.get('config:picks')); ok('PICKS: the next day\'s read replaces what an earlier day left', Object.keys(kept).length === 1 && kept[Object.keys(kept)[0]].people[0].name === 'Nell Marsh', JSON.stringify(kept));
  await pick(['Abe Stone', 'Sells hides, Dec']); ok('PICKS: a second call on the same day adds to the first', Object.keys(JSON.parse(store.get('config:picks'))).length === 2);
  await call(O, 'card_items', { action: 'remove', numbers: [no], confirmed: true }); ok('PICKS: they go when the line goes', !/Abe Stone/.test(store.get('config:picks')) && /Nell Marsh/.test(store.get('config:picks')), store.get('config:picks'));
}
console.log('\n---- quiet hours, and ways to reach them ----');
{
  const { O, hasNo } = last, { cookie } = await signIn(O); const zone = (z) => portals[O].MAILBOX.m.set('config:zone', z); for (const k of [...portals[O].MAILBOX.m.keys()]) if (k.startsWith('bell:') || k.startsWith('cap:bell')) portals[O].MAILBOX.m.delete(k);
  const f = await tool(O, 'flip', { number: hasNo, to: 'Quill' }); zone(night); rang = []; const g = await tool(O, 'flip', { number: hasNo, to: 'Rook' }); await form(at(g.link, 'yes'), { words: 'I need one too', name: 'Rook' }); ok('NO QUIET unless they turn it on: it rings at night', rang.length === 1, rang.length); for (const k of [...portals[O].MAILBOX.m.keys()]) if (k.startsWith('bell:') || k.startsWith('cap:bell')) portals[O].MAILBOX.m.delete(k); await tool(O, 'settings', { quiet_hours: 'on' }); rang = []; await form(at(f.link, 'yes'), { words: 'I need one tuned', name: 'Quill' }); await timer(O); ok('QUIET: nothing rings at night', rang.length === 0);
  zone(noon); await timer(O); ok('QUIET: it rings once in the morning', rang.length === 1, rang.length); await timer(O); ok('and not again', rang.length === 1);
}
console.log('\n---- a link anybody can answer ----');
{
  const { O, hasNo } = last, l = (await tool(O, 'flip', { number: hasNo, share: true })).link; let took = 0;
  for (let i = 0; i < 100; i++) if ((await form(at(l, 'yes'), { words: `Junk ${i}`, name: 'Bot' }, undefined, `192.0.2.${i}`)).status === 303) took++;
  ok('A HUNDRED ANSWERS to one link: twenty in a day at most, and nobody is connected by any', took <= 20 && took > 5 && !all(O, 'conv:').some((c) => c.participants.some((p) => p.name === 'Bot')), took);
  let one = 0; for (let i = 0; i < 9; i++) if ((await form(at(l, 'yes'), { words: `Junk ${i}`, name: 'Bot' }, undefined, '192.0.2.250')).status === 303) one++; ok('one address can not add more', one <= 5, one);
  const forged = l.replace(/f=.*/, 'f=abcdefghijklmnop'); ok('a made-up number in the link shows nothing', (await req(forged)).status === 404);
  const act = wire.find((w) => w.action && w.action.type === 'flip.news'); const r = act && await (await globalThis.fetch(act.to + '/a2a', { method: 'POST', headers: { 'content-type': 'application/json' }, body: act.text.replace(/"state":"worked"/, '"state":"not"') })).json(); ok('news of a flip that was changed on the way is refused', !!r && !!r.error, JSON.stringify(r));
}
console.log(`\nloop: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
