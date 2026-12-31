// The person changes their own card in the inbox, with no AI in the room: add a line, change one, remove one.
// Every person in here is invented.
import worker from '../src/index.js';
import './_plain.mjs';
import directoryNow from './_directory.mjs';
import { press } from './press.mjs';
const mkKV = () => { const m = new Map(); return { m, get: async (x) => m.get(x) ?? null, put: async (x, v) => { m.set(x, v); }, delete: async (x) => m.delete(x), list: async ({ prefix }) => ({ keys: [...m.keys()].filter((x) => x.startsWith(prefix)).map((name) => ({ name })), list_complete: true }) }; };
const R = 'https://directory.inboxcard.example', renv = { DIRECTORY: mkKV() }, portals = {};
globalThis.fetch = async (u, i = {}) => { const url = String(u instanceof Request ? u.url : u), o = new URL(url).origin; if (o === R) return directoryNow.fetch(new Request(url, i), renv); return portals[o] ? worker.fetch(new Request(url, i), portals[o]) : new Response('no', { status: 503 }); };
let pass = 0, fail = 0; const ok = (l, c, x = '') => { console.log((c ? 'PASS ' : 'FAIL ') + l + (!c && x !== '' ? '  -> ' + String(x).replace(/\s+/g, ' ').slice(0, 500) : '')); c ? pass++ : fail++; };
const call = async (o, name, args = {}) => (await (await worker.fetch(new Request(o + '/mcp', { method: 'POST', headers: { 'content-type': 'application/json', authorization: 'Bearer t' }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: args } }) }), portals[o])).json()).result.content[0].text;
const all = (o, p) => [...portals[o].MAILBOX.m].filter(([k]) => k.startsWith(p)).map(([, v]) => JSON.parse(v));
const pulse = (o) => call(o, 'pulse'), plain = (t) => t.replace(/<style>[\s\S]*?<\/style>|<script>[\s\S]*?<\/script>/g, '').replace(/<[^>]+>/g, ' ').replace(/&#39;/g, "'").replace(/&quot;/g, '"').replace(/&amp;/g, '&').replace(/\s+/g, ' ');
const add = async (name, items) => { const o = `https://mazel.${name}.example`; portals[o] = { HANDLE: '', PERSONA: '', NEED: '', HAVE: '', INBOX_TOKEN: 't', OWN_DOOR: '1', OWN_CALL: '1', MAILBOX: mkKV(), DIRECTORY_URL: R, PORTAL_ORIGIN: o };
  await call(o, 'write_card', { handle: `${name}@mazel`, persona: 'Restores old boats.', reached: { past_chats: true }, read_everything: true, names: { [name]: 'own' }, items: items.map(([side, text]) => ({ side, text, from: 'said', where: 'chat', ...(side === 'NEED' ? { closing: 'none' } : {}) })) });
  const open = (await call(o, 'inbox_link')).match(/https:\/\/\S+\/inbox\/open\?\S+/)[0]; const cookie = (await press(worker, portals[o], open)).headers.get('set-cookie').split(';')[0];
  const get = async (path) => (await worker.fetch(new Request(o + path, { headers: { cookie } }), portals[o])).text();
  const send = async (f, path = '/inbox/card') => { const csrf = ((await get('/inbox')).match(/name="csrf" value="([^"]+)"/) || (await get('/inbox/card?side=NEED')).match(/name="csrf" value="([^"]+)"/))[1]; const r = await worker.fetch(new Request(o + path, { method: 'POST', headers: { cookie, 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ csrf, ...f }).toString() }), portals[o]); return { status: r.status, text: await r.text() }; };
  const card = async () => JSON.parse(await (await worker.fetch(new Request(o + '/items.json'), portals[o])).text()).items;
  return { o, get, send, card }; };

const N = await add('nils', [['NEED', 'Someone to restitch an old gaff mainsail'], ['HAS', 'Restores wooden boats by hand']]);
{
  let t = await N.get('/inbox'); const p = plain(t);
  ok('each line has its two buttons, and each side one to add', (t.match(/>Change<\/a>/g) || []).length === 2 && (t.match(/>Remove<\/a>/g) || []).length === 2 && /Add what you need/.test(p) && /Add what you have or can do/.test(p) && p.includes('To hide a line, tell your AI "hide 3".'), p.slice(-900));
  t = plain(await N.get('/inbox/card?side=NEED')); ok('add opens one box, with Save and Cancel', /Add what you need .*Save.*Cancel/.test(t), t);
  let r = await N.send({ side: 'NEED', text: 'A dry shed for the winter' }); t = plain(r.text); ok('after Save: On your card, and the line', /On your card .*A dry shed for the winter/.test(t), t);
  const c = await N.card(), added = c.find((i) => i.text === 'A dry shed for the winter'); ok('it is on the card, as their own word of today', !!added && added.side === 'NEED' && added.refreshed === new Date().toISOString().slice(0, 10) && /A dry shed for the winter [^]{0,60}(said|own words|told)/i.test(plain(await N.get('/inbox'))), plain(await N.get('/inbox')).slice(-700));
}
{
  const before = (await N.card()).find((i) => /mainsail/.test(i.text)), no = (await N.get('/inbox')).match(/\/inbox\/card\?no=(\d+)/g).map((x) => x.match(/\d+/)[0]);
  let which = null; for (const n of no) if (/mainsail/.test(await N.get(`/inbox/card?no=${n}`))) which = n;
  ok('Change opens the box with the line in it', !!which);
  const r = await N.send({ no: which, text: 'Someone to restitch an old gaff mainsail and a jib' }), after = (await N.card()).find((i) => /and a jib/.test(i.text));
  ok('a changed line keeps its number and its link', /On your card/.test(plain(r.text)) && !!after && after.link === before.link && !(await N.card()).some((i) => i.text === before.text) && /and a jib/.test(await N.get(`/inbox/card?no=${which}`)), JSON.stringify([before, after]));
  // Somebody else's name in it: the page says so, and asks whose it is.
  let q = await N.send({ no: which, text: 'Someone to restitch a gaff mainsail for Tove Lindqvist' }), t = plain(q.text);
  ok('a name in it is asked about, with the three buttons of the setup page', /Left out: It has "[^"]+" in it\. What is [^?]+\?/.test(t) && ['my own name or company', 'not a person', 'another person'].every((x) => t.includes(x)), t);
  ok('and nothing is written meanwhile', (await N.card()).some((i) => /and a jib/.test(i.text)) && !(await N.card()).some((i) => /Tove/.test(i.text)));
  const name = q.text.match(/name="name" value="([^"]+)"/)[1]; q = await N.send({ no: which, text: 'Someone to restitch a gaff mainsail for Tove Lindqvist', name, names: '{}', whose: 'person' }); ok('another person stays off the card: the line goes up without the name, as everywhere', /On your card .*for someone.*"Tove Lindqvist" was replaced with "someone"\./.test(plain(q.text)) && !(await N.card()).some((i) => /Tove/.test(i.text)));
  q = await N.send({ no: which, text: 'Someone to restitch a gaff mainsail at Halcyon Rigging', names: '{}' }); const n2 = (q.text.match(/name="name" value="([^"]+)"/) || [])[1]; q = n2 ? await N.send({ no: which, text: 'Someone to restitch a gaff mainsail at Halcyon Rigging', name: n2, names: '{}', whose: 'own' }) : q;
  ok('their own company goes on', /On your card/.test(plain(q.text)) && (await N.card()).some((i) => /at Halcyon Rigging/.test(i.text) && i.link === before.link), plain(q.text));
  ok('a line that is not there any more changes nothing', /Nothing was changed That line is not on your card any more\./.test(plain((await N.send({ no: '999', text: 'x' })).text)));
  const r2 = await worker.fetch(new Request(N.o + '/inbox/card', { method: 'POST', body: 'side=NEED&text=hello' }), portals[N.o]); ok('a browser that is not signed in changes nothing', r2.status === 401);
}
{
  const no = [...(await N.get('/inbox')).matchAll(/\/inbox\/card\?remove=(\d+)/g)].map((m) => m[1]); let which = null, t = ''; for (const n of no) { const p = plain(await N.get(`/inbox/card?remove=${n}`)); if (/dry shed/.test(p)) { which = n; t = p; } }
  ok('Remove asks once', /Remove this line\? .*A dry shed for the winter Its link stops working\. Remove it Keep it/.test(t) && (await N.card()).some((i) => /dry shed/.test(i.text)), t);
  const r = await N.send({ remove: which }); ok('and then it is gone', /Removed Nobody sees it now\./.test(plain(r.text)) && !(await N.card()).some((i) => /dry shed/.test(i.text)));
  await N.send({ side: 'NEED', text: 'A dry shed for the winter' }); ok('written again by their own hand it is back', (await N.card()).some((i) => /dry shed/.test(i.text)));
}
// ---- a yes to the old words does not count for the new ones
{
  const A = await add('arvid', [['NEED', 'Someone to repair a traditional sail']]), B = await add('berta', [['HAS', 'Repair of a traditional sail by hand']]);
  for (let k = 0; k < 2; k++) for (const o of [B.o, A.o]) await pulse(o);
  const side = all(B.o, 'fit:').some((f) => f.state === 'asked') ? [B, A] : [A, B], [yes, own] = side, f = all(yes.o, 'fit:').find((x) => x.state === 'asked');
  ok('setting: one of the two is asked', !!f); await call(yes.o, 'respond_intro', { intro_id: f.id, decision: 'accepted', confirmed: true });
  const i = all(own.o, 'intro:')[0]; ok('setting: their yes waits at the other', !!i && i.state === 'proposed' && !!i.with);
  const no = (await own.get('/inbox')).match(/\/inbox\/card\?no=(\d+)/)[1], text = own === A ? 'Someone to repair a traditional sail before winter' : 'Repair of a traditional sail by hand, also at sea';
  const r = await own.send({ no, text }); ok('the line is changed', /On your card/.test(plain(r.text)), plain(r.text));
  ok('the yes to the old words is set aside', all(own.o, 'intro:')[0].state === 'lapsed' && !/Can you help\?|Is this for you\?/.test(plain(await own.get('/inbox'))) && !/wants|says yes/.test(plain(await own.get('/inbox'))));
  for (const k of [...portals[yes.o].MAILBOX.m.keys(), ...portals[own.o].MAILBOX.m.keys()]) if (k.startsWith('cap:')) { portals[yes.o].MAILBOX.m.delete(k); portals[own.o].MAILBOX.m.delete(k); }
  for (let k = 0; k < 3; k++) for (const o of [own.o, yes.o]) await pulse(o);
  const again = [...all(yes.o, 'fit:'), ...all(own.o, 'fit:')].filter((x) => x.state === 'asked'), says = (x) => x && [x.mine.text, x.theirs.text].includes(text);
  ok('and they are asked again, about the new words', again.length === 1 && says(again[0]), JSON.stringify([again, all(yes.o, 'intro:').map((x) => [x.state, x.reworded])]));
  const asker = all(yes.o, 'fit:').some((x) => x.state === 'asked') ? yes : own, q = all(asker.o, 'fit:').find((x) => x.state === 'asked');
  if (q) { await call(asker.o, 'respond_intro', { intro_id: q.id, decision: 'accepted', confirmed: true }); const o2 = asker === yes ? own : yes, w = all(o2.o, 'intro:').find((x) => x.state === 'proposed' && x.direction === 'received'); if (w) await call(o2.o, 'respond_intro', { intro_id: w.id, decision: 'accepted', confirmed: true }); }
  ok('two yeses to the new words introduce them', all(yes.o, 'intro:').some((x) => x.state === 'connected') && all(own.o, 'intro:').some((x) => x.state === 'connected'), JSON.stringify([all(yes.o, 'intro:').map((x) => x.state), all(own.o, 'intro:').map((x) => x.state)]));
}
console.log(`inbox-card: ${pass} passed, ${fail} failed`);
