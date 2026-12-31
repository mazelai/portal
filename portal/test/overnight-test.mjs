// v0.5.11-overnight: a contact can hold a need, the pulse matches everything it holds against
// everything it holds in code, a need nobody local can fill is routed on once, the box gets a
// weekly line, and a handle survives losing its key.
//
// Every person in here is invented. No name, handle, company or tag comes from anyone's real
// portal, contacts or conversations.
import rawWorker from '../src/index.js';
import { legacy as legacyWorker } from './a2a-helpers.mjs';
const worker = legacyWorker(rawWorker);
import directory, { rowsWritten } from './_directory.mjs';

const mkKV = () => { const m = new Map(); const puts = {}; return { m, puts,
  get: async k => m.get(k) ?? null,
  put: async (k, v) => { const p = String(k).split(':')[0]; puts[p] = (puts[p] || 0) + 1; m.set(k, v); },
  delete: async k => m.delete(k),
  list: async ({ prefix }) => ({ keys: [...m.keys()].filter(k => k.startsWith(prefix)).map(name => ({ name })), list_complete: true }),
  reset() { for (const k of Object.keys(puts)) delete puts[k]; },
  writes() { return Object.values(puts).reduce((a, b) => a + b, 0); } }; };

const R = 'https://directory.on.gh';
const renv = { DIRECTORY: mkKV() };   // the same stub, so what a guesser costs the cache can be counted
const portals = {};
const addPortal = (origin, handle, extra = {}) => { portals[origin] = { HANDLE: handle, PERSONA: `${handle.split('@')[0]} keeps a portal.`, NEED: '', HAVE: '', INBOX_TOKEN: 't-' + handle.split('@')[0], MAILBOX: mkKV(), DIRECTORY_URL: R, PORTAL_ORIGIN: origin, ...extra }; };
const wire = [];
globalThis.fetch = async (u, i = {}) => { const url = String(u instanceof Request ? u.url : u); const o = new URL(url).origin;
  wire.push({ url, body: String(i.body || '') });
  if (o === R) return directory.fetch(new Request(url, i), renv);
  if (portals[o]) return worker.fetch(new Request(url, i), portals[o]);
  return new Response('no', { status: 503 }); };
const call = async (o, name, args) => JSON.parse(await (await worker.fetch(new Request(o + '/mcp', { method: 'POST', headers: { 'content-type': 'application/json', authorization: 'Bearer ' + portals[o].INBOX_TOKEN }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: args || {} } }) }), portals[o])).text()).result.content[0].text;
const box = async (o) => { const t = await call(o, 'check_mailbox'); return t.startsWith('{') ? JSON.parse(t).messages || [] : []; };
const people = async (o) => JSON.parse(await call(o, 'list_ghosts')).people || [];
let pass = 0, fail = 0;
const ok = (l, c, x = '') => { console.log((c ? 'PASS ' : 'FAIL ') + l + (x ? '  -> ' + String(x).replace(/\n/g, ' ').slice(0, 130) : '')); c ? pass++ : fail++; };

// ---------------------------------------------------------------------------
// (a) A contact record carries a need
// ---------------------------------------------------------------------------
{
  const P = 'https://mazel.needs.gh';
  addPortal(P, 'nadia@mazel', { HAVE: 'kiln-repair' });
  await call(P, 'pulse');
  await call(P, 'contacts', { action: 'note', people: [
    { name: 'Ines Garcia', org: 'ovenworks.example', have: ['kiln-repair'], role: 'Repairs kilns', witnesses: ['hubspot'], small_meetings: 9, threads_sent: 24, threads_replied: 21, deals: 3, best_stage: 'closed-won',
      needs: [{ kind: 'ask', tags: ['glaze-chemistry'], need: 'someone who can formulate a matte white glaze', source: 'hubspot', date: '2026-10-28' }] },
    { name: 'Omar Haddad', org: 'glazeworks.example', have: ['glaze-chemistry'], role: 'Formulates glazes', witnesses: ['gmail'], small_meetings: 8, threads_sent: 20, threads_replied: 18, deals: 2, best_stage: 'closed-won' },
  ] });
  const ines = (await people(P)).find(p => p.name === 'Ines Garcia');
  ok('NEED: a contact record carries a need', Array.isArray(ines.needs) && ines.needs.length === 1, JSON.stringify(ines.needs));
  const n = ines.needs[0];
  ok('NEED: with its kind', n.kind === 'ask', n.kind);
  ok('NEED: its own status word, not the relationship state', n.status === 'open' && !['active', 'cooled', 'unknown'].includes(n.status), n.status);
  ok('NEED: its source', n.source === 'crm', n.source);
  ok('NEED: the date the source said it', n.date === '2026-10-28', n.date);
  ok('NEED: and the words, as the source had them', /matte white glaze/.test(n.need), n.need);
  ok('NEED: the relationship state is untouched by it', ines.state && ines.state !== n.status, ines.state);

  // A kind nobody recognises is not a need.
  await call(P, 'contacts', { action: 'note', people: [{ name: 'Ines Garcia', org: 'ovenworks.example', needs: [{ kind: 'vibe', tags: ['anything'], need: 'x' }] }] });
  ok('NEED: a kind that is not goal or ask is refused', ((await people(P)).find(p => p.name === 'Ines Garcia').needs || []).length === 1);

  // A second pass over another source keeps what the first one said.
  await call(P, 'contacts', { action: 'note', people: [{ name: 'Ines Garcia', org: 'ovenworks.example', small_meetings: 6 }] });
  ok('NEED: a pass that says nothing about needs keeps them', ((await people(P)).find(p => p.name === 'Ines Garcia').needs || []).length === 1);

  // The owner's own words outrank a reader's.
  await call(P, 'contacts', { action: 'note', people: [{ name: 'Ines Garcia', org: 'ovenworks.example',
    needs: [{ kind: 'ask', tags: ['glaze-chemistry'], need: 'a matte white that fires at cone 6', source: 'the owner', date: '2026-11-01', set_by: 'owner' }] }] });
  let after = (await people(P)).find(p => p.name === 'Ines Garcia').needs[0];
  ok('NEED: the owner can set it in words', /cone 6/.test(after.need) && after.set_by === 'owner', after.need);
  await call(P, 'contacts', { action: 'note', people: [{ name: 'Ines Garcia', org: 'ovenworks.example',
    needs: [{ kind: 'ask', tags: ['glaze-chemistry'], need: 'something about glaze, read from a signature', source: 'gmail' }] }] });
  after = (await people(P)).find(p => p.name === 'Ines Garcia').needs[0];
  ok('NEED: and a reader never overwrites what the owner said', /cone 6/.test(after.need), after.need);
  // The owner can close it.
  await call(P, 'contacts', { action: 'note', people: [{ name: 'Ines Garcia', org: 'ovenworks.example',
    needs: [{ kind: 'ask', tags: ['glaze-chemistry'], need: 'a matte white that fires at cone 6', status: 'filled', set_by: 'owner' }] }] });
  ok('NEED: and close it', (await people(P)).find(p => p.name === 'Ines Garcia').needs[0].status === 'filled');

  // ---------------------------------------------------------------------------
  // (b, c, e) The pulse matches a contact's need against a contact's have
  // ---------------------------------------------------------------------------
  await call(P, 'contacts', { action: 'note', people: [{ name: 'Ines Garcia', org: 'ovenworks.example',
    needs: [{ kind: 'ask', tags: ['glaze-chemistry'], need: 'someone who can formulate a matte white glaze', source: 'hubspot', date: '2026-10-28', status: 'open', set_by: 'owner' }] }] });
  const kv = portals[P].MAILBOX;
  kv.reset();
  await call(P, 'pulse');
  const items = await box(P);
  const pairs = items.filter(m => (m.box || {}).kind === 'pair_for_you');
  ok('XMATCH: a contact who needs what another contact has produces exactly one box item', pairs.length === 1, `${pairs.length} items`);
  ok('XMATCH: and it says so in the owner\'s own terms', /Someone you know needs what someone you know has/.test(pairs[0].text || ''), (pairs[0] || {}).text);
  ok('XMATCH: the why is record-only: the source and the date it was said', /from your customer records/.test(pairs[0].text) && /2026-10-28/.test(pairs[0].text), pairs[0].text);
  ok('XMATCH: it names both people and what matched', /Ines Garcia/.test(pairs[0].text) && /Omar Haddad/.test(pairs[0].text) && /glaze-chemistry/.test(pairs[0].text));
  ok('XMATCH: nothing was sent and neither of them knows', /nothing has been sent/i.test(pairs[0].text) && /neither of them knows/i.test(pairs[0].text));
  ok('XMATCH: the owner sends it by hand, with invite_text', /invite_text/.test(pairs[0].text));
  // What this feature itself costs: the marker that stops the same pair
  // being raised every half hour for ever. Everything else - the box row, its number, the two
  // doorbell records, the doorbell's own cap - is what any agent-found box item has cost since
  // the box existed, and the pulse's own summary row is one per pulse however much it found.
  ok('LOCK 13: the cross-match itself costs one write per raised pair', (kv.puts.xmatch || 0) === 1 && !(kv.puts.cap > 1), JSON.stringify(kv.puts));
  // Ten on the pulse that also wrote the week's line, which is one write a week however busy it is.
  // 10 -> 11 on 2026-12-17: one line a day says the contacts were compared, so the other 47 runs do
  // not compare them again. For 2,000 contacts that comparison was nine tenths of a run's computing.
  ok(`LOCK 13: a raised pair costs ${kv.writes()} writes all in, box row, doorbell and the week's line`, kv.writes() <= 11, JSON.stringify(kv.puts));

  // Said once.
  kv.reset();
  await call(P, 'pulse');
  ok('XMATCH: the same pair is never raised twice', (await box(P)).filter(m => (m.box || {}).kind === 'pair_for_you').length === 1);
  ok('LOCK 13: and a pulse that matches nothing new writes nothing about matching', !Object.keys(kv.puts).some(k => k === 'xmatch' || k === 'cap'), JSON.stringify(kv.puts));

  // Nothing left the portal.
  const seen = JSON.stringify(await Promise.all(Object.keys(portals).map(o => call(o, 'list_known_cards'))));
  ok('XMATCH: no contact name reached any card or any portal', !/Ines Garcia|Omar Haddad/.test(seen));
}

// ---- the owner is the match, and a card this portal holds is the match --------------------
{
  const P = 'https://mazel.ownhave.gh';
  addPortal(P, 'oren@mazel', { HAVE: 'sail-repair' });
  await call(P, 'pulse');
  await call(P, 'contacts', { action: 'note', people: [{ name: 'Priya Raman', org: 'harbour.example', have: ['dock-management'], role: 'Runs a marina',
    witnesses: ['calendar'], small_meetings: 9, threads_sent: 22, threads_replied: 20, deals: 3, best_stage: 'closed-won',
    needs: [{ kind: 'goal', tags: ['sail-repair'], need: 'getting the club\'s sails repaired before spring', source: 'a call', date: '2026-10-30' }] }] });
  await call(P, 'pulse');
  const mine = (await box(P)).filter(m => (m.box || {}).kind === 'pair_for_you');
  ok('XMATCH: a contact needing what the owner\'s own card has is raised', mine.length === 1, `${mine.length}`);
  ok('XMATCH: and it says the owner is the match', /needs what you have/i.test(mine[0].text) && /your own card says you do/i.test(mine[0].text), mine[0].text);
}

// ---- the bar and the cap ------------------------------------------------------------------
{
  const P = 'https://mazel.capped.gh';
  addPortal(P, 'cam@mazel');
  await call(P, 'pulse');
  // Ten people who each need what the next one has: thirty-odd pairs, all above the bar.
  const batch = [];
  for (let i = 0; i < 10; i++) batch.push({ name: `Person ${i}`, org: `co${i}.example`, have: [`craft-${i}`], role: `Does craft ${i}`,
    witnesses: ['hubspot'], small_meetings: 9, threads_sent: 24, threads_replied: 21, deals: 3, best_stage: 'closed-won',
    needs: [{ kind: 'ask', tags: [`craft-${(i + 1) % 10}`], need: `someone who does craft ${(i + 1) % 10}`, source: 'hubspot', date: '2026-10-20' }] });
  await call(P, 'contacts', { action: 'note', people: batch });
  const kv = portals[P].MAILBOX; kv.reset();
  await call(P, 'pulse');
  const atCap = kv.writes();
  const raised = (await box(P)).filter(m => (m.box || {}).kind === 'pair_for_you');
  ok('CAP: however many pairs fit, three a day escalate', raised.length === 3, `${raised.length} raised`);
  await call(P, 'pulse');
  ok('CAP: and the same day stays at three', (await box(P)).filter(m => (m.box || {}).kind === 'pair_for_you').length === 3);
  // The whole day's cost of cross-matching, measured rather than added up: this is the pulse that
  // spent the cap, so every later pulse today writes nothing for it.
  ok(`LOCK 13: the pulse that spends the day's cap writes ${atCap}, and every later pulse today writes nothing for it`, atCap <= 30, JSON.stringify(kv.puts));
  kv.reset();
  await call(P, 'pulse');
  ok('LOCK 13: a pulse after the cap is spent writes nothing at all', kv.writes() === 0, JSON.stringify(kv.puts));
  // Two contacts the owner barely deals with, and one has what the other asked for. They used to be left out.
  const Q = 'https://mazel.barred.gh';
  addPortal(Q, 'bar@mazel');
  await call(Q, 'pulse');
  await call(Q, 'contacts', { action: 'note', people: [
    { name: 'Faint One', org: 'faint.example', have: ['welding'], role: 'Welds', witnesses: ['linkedin'],
      needs: [{ kind: 'ask', tags: ['anodising'], need: 'anodising for a small run', source: 'linkedin', date: '2026-09-01' }] },
    { name: 'Faint Two', org: 'faint2.example', have: ['anodising'], role: 'Anodises', witnesses: ['linkedin'] },
  ] });
  await call(Q, 'pulse');
  ok('two people the owner barely knows are suggested like anybody else', (await box(Q)).filter(m => (m.box || {}).kind === 'pair_for_you').length === 1);
}


// ---------------------------------------------------------------------------
// (d) A need this portal cannot fill is routed on once, carrying nothing about anyone here
// ---------------------------------------------------------------------------
{
  const A = 'https://mazel.router.gh', B = 'https://mazel.carrier.gh';
  addPortal(A, 'ada@mazel', { HAVE: 'bookbinding' });
  addPortal(B, 'bo@mazel', { HAVE: 'letterpress' });
  for (const o of [A, B]) await call(o, 'pulse');
  await call(A, 'add_known_card', { url: B + '/card' });
  await call(B, 'add_known_card', { url: A + '/card' });
  // Someone the owner knows well, who can answer one of the two needs.
  await call(A, 'contacts', { action: 'note', people: [{ name: 'Tomas Berg', org: 'foundry.example', have: ['type-casting'], role: 'Casts metal type',
    witnesses: ['calendar'], small_meetings: 9, threads_sent: 22, threads_replied: 20, deals: 3, best_stage: 'closed-won' }] });
  // B holds a contact who can answer the other one, so the receiving side has something to find.
  await call(B, 'contacts', { action: 'note', people: [{ name: 'Lena Fischer', org: 'marbling.example', have: ['paper-marbling'], role: 'Marbles paper',
    witnesses: ['hubspot'], small_meetings: 9, threads_sent: 21, threads_replied: 19, deals: 3, best_stage: 'closed-won' }] });

  // 1. A need the owner's own circle answers.
  await call(A, 'update_card', { add_need: 'type-casting', confirmed: true });
  let mark = wire.length;
  await call(A, 'find', { need_text: 'somebody who can cast metal type', tags: ['type-casting'] });
  await call(A, 'pulse');
  let offers = wire.slice(mark).filter(w => /need\.offer/.test(w.body));
  ok('ROUTE: a need the portal can fill itself is not routed on', offers.length === 0, `${offers.length} offers sent`);

  // 2. A need nothing here fits.
  await call(A, 'update_card', { remove_need: 'type-casting', confirmed: true });
  await call(A, 'update_card', { add_need: 'paper-marbling', confirmed: true });
  mark = wire.length;
  await call(A, 'find', { need_text: 'somebody who marbles paper', tags: ['paper-marbling'] });
  offers = wire.slice(mark).filter(w => /need\.offer/.test(w.body));
  ok('ROUTE: a need nothing here fits is routed on to the cards this portal holds', offers.length === 1, `${offers.length} offers`);
  const sent = JSON.parse(offers[0].body);
  const body = JSON.stringify(sent);
  ok('ROUTE: and it carries nothing about the owner\'s contacts', !/Tomas Berg|foundry|type-casting/.test(body), body.slice(0, 160));
  ok('ROUTE: nothing about the owner either, beyond the handle that signed it', !/bookbinding|ada@mazel.*persona|PERSONA/i.test(body) && /paper-marbling/.test(body));
  ok('ROUTE: addressed to one portal by name, inside the signature', /"to":"bo@mazel"/.test(body));

  // 3. Once.
  mark = wire.length;
  await call(A, 'pulse');
  await call(A, 'pulse');
  ok('ROUTE: and it is routed on once, not again on every pulse', wire.slice(mark).filter(w => /need\.offer/.test(w.body)).length === 0);

  // 4. The receiving portal scores it against its own contacts and asks its own owner.
  const asked = (await box(B)).filter(m => (m.box || {}).kind === 'need_for_you');
  ok('ROUTE: the receiving portal asks its own owner about its own contact', asked.length === 1, `${asked.length} items`);
  ok('ROUTE: naming its contact to its owner and to nobody else', /Lena Fischer/.test(asked[0].text) && !/Lena Fischer/.test(JSON.stringify(wire.map(w => w.body))));
  ok('ROUTE: and the yes rules are untouched: nothing is sent until the owner says yes', /say no and this never happened/i.test(asked[0].text));

  // 5. A stranger the directory turned up is not an answer this portal holds. Every directory hit is pinned
  // as a card from outside, and counting those ended a need's travels at its first hit.
  const S = 'https://mazel.outsider.gh';
  addPortal(S, 'sol@mazel', { HAVE: 'gilding' });
  await call(S, 'pulse');
  await call(A, 'update_card', { remove_need: 'paper-marbling', confirmed: true });
  await call(A, 'update_card', { add_need: 'gilding', confirmed: true });
  mark = wire.length;
  await call(A, 'find', { need_text: 'somebody who does gilding', tags: ['gilding'] });
  await call(A, 'pulse');
  const outside = JSON.parse(await call(A, 'list_known_cards'));
  const sol = (Array.isArray(outside) ? outside : outside.cards || []).find(c => c.username === 'sol@mazel');
  ok('ROUTE: precondition - the directory turned up a stranger who fits', !!sol && sol.tier === 'world', JSON.stringify(sol || null).slice(0, 90));
  ok('ROUTE: and the need still goes to the people this portal holds', wire.slice(mark).filter(w => /need\.offer/.test(w.body) && /gilding/.test(w.body)).length >= 1);
}

// ---------------------------------------------------------------------------
// (f) A weekly line in the box, every count a signed object
// ---------------------------------------------------------------------------
{
  const A = 'https://mazel.weekly.gh', B = 'https://mazel.weekpeer.gh';
  addPortal(A, 'wren@mazel', { HAVE: 'bellfounding' });
  addPortal(B, 'wes@mazel', { HAVE: 'rope-making' });
  for (const o of [A, B]) await call(o, 'pulse');
  await call(A, 'add_known_card', { url: B + '/card' });
  await call(B, 'add_known_card', { url: A + '/card' });
  // Two contacts who fit each other, so the week has a pair in it, and a need routed on to B.
  await call(A, 'contacts', { action: 'note', people: [
    { name: 'Ravi Menon', org: 'tower.example', have: ['clock-repair'], role: 'Repairs tower clocks', witnesses: ['calendar'], small_meetings: 9, threads_sent: 22, threads_replied: 20, deals: 3, best_stage: 'closed-won',
      needs: [{ kind: 'goal', tags: ['chime-tuning'], need: 'tuning a ring of eight before Easter', source: 'a call', date: '2026-10-29' }] },
    { name: 'Sofia Duarte', org: 'chimes.example', have: ['chime-tuning'], role: 'Tunes chimes', witnesses: ['hubspot'], small_meetings: 8, threads_sent: 20, threads_replied: 18, deals: 2, best_stage: 'closed-won' },
  ] });
  await call(A, 'update_card', { add_need: 'rope-making', confirmed: true });
  await call(A, 'find', { need_text: 'somebody who makes rope', tags: ['rope-making'] });
  await call(A, 'pulse');
  const items = await box(A);
  const line = items.find(m => /This week:/.test(m.text || ''));
  ok('WEEK: the box carries one line for the week', !!line, (line || {}).text);
  ok('WEEK: it counts the agents spoken to', /\d+ agents? spoken to/.test(line.text), line.text);
  ok('WEEK: the fits', /\d+ fits?/.test(line.text));
  ok('WEEK: and the yeses', /\d+ yes(es)?/.test(line.text));
  ok('WEEK: it says every number is a count of records this portal holds', /count of records this portal holds/.test(line.text));
  // The stored week is a signed object, with what each number was counted from.
  const stored = JSON.parse([...portals[A].MAILBOX.m].find(([k]) => k.startsWith('weekly:'))[1]);
  ok('WEEK: the week is stored as a signed object', !!stored.sig && !!stored.kid, JSON.stringify({ sig: !!stored.sig, kid: stored.kid }));
  ok('WEEK: and it names the objects each number came from', !!stored.from && /ghostask/.test(JSON.stringify(stored.from)), JSON.stringify(stored.from));
  ok('WEEK: the counts are there to check', Number.isInteger(stored.agents) && Number.isInteger(stored.fits) && Number.isInteger(stored.yeses), JSON.stringify({ a: stored.agents, f: stored.fits, y: stored.yeses }));
  ok('WEEK: the pair the pulse raised is counted as a fit', stored.fits >= 1, `${stored.fits}`);
  ok('WEEK: the portal it routed the need on to is counted as an agent spoken to', stored.agents >= 1, `${stored.agents}`);
  // Once a week, not once a pulse.
  const kv = portals[A].MAILBOX; kv.reset();
  await call(A, 'pulse');
  ok('WEEK: and it is written once a week, not once a pulse', !kv.puts.weekly, JSON.stringify(kv.puts));
  ok('WEEK: the box has one weekly line, not two', (await box(A)).filter(m => /This week:/.test(m.text || '')).length === 1);
  // A portal where nothing has happened says nothing.
  const Q = 'https://mazel.quietweek.gh';
  addPortal(Q, 'quin@mazel');
  await call(Q, 'pulse');
  ok('WEEK: a week with nothing in it produces no line', !(await box(Q)).some(m => /This week:/.test(m.text || '')));
}

// ---------------------------------------------------------------------------
// (g) A wiped portal takes its handle back with the recovery code, and nobody lifts a finger
// ---------------------------------------------------------------------------
{
  const P = 'https://mazel.lost.gh', F = 'https://mazel.friend.gh';
  // An unclaimed portal is what a person actually opens: no name on it yet.
  addPortal(P, 'you@mazel');
  addPortal(F, 'fin@mazel', { HAVE: 'thatching' });
  await call(F, 'pulse');            // the peer is set up; P is claimed below, the way a person does it
  // The code is shown once, on the page that opens the portal, and never again. Claimed the way a
  // person claims it: the agent drafts a link, the person's own browser presses the button.
  const claimAs = async (o, handle = 'lior@mazel') => {
    const linkOut = await call(o, 'claim_link', { handle, persona: 'Lior cuts stone.', names: { Lior: 'own' }, have: ['stonemasonry'] });
    const claimUrl = JSON.parse(linkOut).link;
    const u = new URL(claimUrl);
    const form = ['d', 'e', 's'].map(k => `${k}=${encodeURIComponent(u.searchParams.get(k))}`).join('&');
    const page = await (await worker.fetch(new Request(o + '/claim', { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: form }), portals[o])).text();
    return { page, claimUrl, code: (page.match(/([A-Z0-9]{5}-[A-Z0-9]{5}-[A-Z0-9]{5}-[A-Z0-9]{5})/) || [])[1] };
  };
  const first = await claimAs(P);
  const code = first.code;
  ok('RECOVER: the setup page shows a recovery code, once', !!code, code || first.page.slice(0, 160));
  ok('RECOVER: and says what it is for', /recovery code/i.test(first.page) && /proves/i.test(first.page));
  {
    const again = await (await worker.fetch(new Request(first.claimUrl), portals[P])).text();
    ok('RECOVER: the portal cannot show it a second time', !!code && !again.includes(code), again.slice(0, 110));
    const stored = JSON.parse(await portals[P].MAILBOX.get('config:recovery'));
    ok('RECOVER: only a hash of it is kept', !!stored.hash && !JSON.stringify(stored).includes(code.replace(/-/g, '')), JSON.stringify(stored).slice(0, 110));
  }
  await call(P, 'pulse');
  const published = JSON.parse(await (await fetch(R + '/.well-known/mazel/lior.json')).text());
  ok('RECOVER: the directory record carries the hash, signed, and never the code', !!published.recoveryHash && !JSON.stringify(published).includes(code.replace(/-/g, '')), published.recoveryHash);
  const oldKey = published.publicKey;

  // The portal is wiped: new deploy, empty mailbox, new key. The person opens it again and picks
  // the same handle, which is exactly what anyone reinstalling does.
  portals[P].MAILBOX = mkKV();
  const second = await claimAs(P);
  ok('RECOVER: a reinstall is shown a code of its own', !!second.code && second.code !== code);
  await call(P, 'pulse');
  const stillOld = JSON.parse(await (await fetch(R + '/.well-known/mazel/lior.json')).text());
  ok('RECOVER: the directory still holds the dead key, as it must', stillOld.publicKey === oldKey);
  const fresh = JSON.parse(await call(P, 'my_identity')).publicKey;
  ok('RECOVER: and the new portal has a key of its own', fresh !== oldKey, `${String(fresh).slice(0, 10)} vs ${String(oldKey).slice(0, 10)}`);

  // A peer refuses it, which is the stall the code exists to end.
  const refused = await call(P, 'send_to_peer', { rpc: F + '/a2a', text: 'hello from the new portal' });
  ok('RECOVER: before the code, a peer refuses the new portal', /not delivered/i.test(refused), refused.slice(0, 110));

  // A wrong code changes nothing.
  const wrong = await call(P, 'recover_handle', { code: 'AAAAA-BBBBB-CCCCC-DDDDD' });
  ok('RECOVER: a wrong code recovers nothing', /not recovered/i.test(wrong), wrong.slice(0, 120));
  ok('RECOVER: a refusal leaves this portal exactly as it was, its own code included', !!(await portals[P].MAILBOX.get('config:recovery')));
  ok('RECOVER: and the name is still held by the old key', JSON.parse(await (await fetch(R + '/.well-known/mazel/lior.json')).text()).publicKey === oldKey);

  // The real code, typed by the person, and nothing else.
  const said = await call(P, 'recover_handle', { code });
  ok('RECOVER: the right code takes the handle back', /is this portal's username again/.test(said), said.slice(0, 120));
  const now = JSON.parse(await (await fetch(R + '/.well-known/mazel/lior.json')).text());
  ok('RECOVER: the directory now names the new key', now.publicKey === fresh && now.publicKey !== oldKey);
  ok('RECOVER: the reply carries no code of any kind', !/([A-Z0-9]{5}-[A-Z0-9]{5}-[A-Z0-9]{5}-[A-Z0-9]{5})/.test(said), said.slice(0, 140));
  ok('RECOVER: it hands over a link to the portal\'s own page instead', /https:\/\/\S+\/recovery\?/.test(said));
  ok('RECOVER: the used code is dead on the portal', !(await portals[P].MAILBOX.get('config:recovery')));
  ok('RECOVER: and dead in the directory, which now holds no hash at all',
    !JSON.parse(await (await fetch(R + '/.well-known/mazel/lior.json')).text()).recoveryHash);
  // Asking again when nothing is wrong must not quietly burn the code the person wrote down.
  const noop = await call(P, 'recover_handle', { code });
  ok('RECOVER: with the name already in hand it does nothing and spends nothing', /Nothing to recover/.test(noop) && /untouched/.test(noop), noop.slice(0, 110));
  // And a code that has been used cannot move the name to somebody else's portal, which is the
  // whole risk of a code that travels: it is worth one move, once.
  const T = 'https://mazel.thief.gh';
  addPortal(T, 'you@mazel');
  {
    const linkOut = await call(T, 'claim_link', { handle: 'lior@mazel', persona: 'Not Lior.', have: ['stonemasonry'] });
    const u = new URL(JSON.parse(linkOut).link);
    const form = ['d', 'e', 's'].map(k => `${k}=${encodeURIComponent(u.searchParams.get(k))}`).join('&');
    await worker.fetch(new Request(T + '/claim', { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: form }), portals[T]);
  }
  const stolen = await call(T, 'recover_handle', { code });
  ok('RECOVER: a spent code cannot move the name to another portal', /not recovered/i.test(stolen), stolen.slice(0, 120));
  // Wrong codes cost whoever sent them, never the name. A stranger guessing all day must not be
  // able to keep the owner from coming back with the right code, which a per-name cap would do for
  // them. Running out reads exactly like a wrong code, so nothing says whether a guess was close.
  const tries = [];
  for (let i = 0; i < 12; i++) tries.push(await call(T, 'recover_handle', { code: `ZZZZZ-ZZZZZ-ZZZZZ-ZZZ${String(i).padStart(2, '0')}` }));
  ok('RECOVER: wrong codes are refused, and counted against the sender', tries.every(t => /not recovered/i.test(t)), tries[11].slice(0, 90));
  ok('RECOVER: running out of tries reads exactly like a wrong code', tries[11].replace(/[0-9]/g, '') === tries[0].replace(/[0-9]/g, ''), `${tries[0].slice(0, 55)} | ${tries[11].slice(0, 55)}`);
  ok('RECOVER: and the guessing never moved the name', JSON.parse(await (await fetch(R + '/.well-known/mazel/lior.json')).text()).publicKey === fresh);
  // LOCK 13, on the directory: what a guesser costs the cache. Two counter writes per wrong code until
  // its budget is gone, and nothing at all after that - a spent sender is refused before the code
  // is even hashed. Ten wrong codes per signing key, thirty per address: 20 and 60 writes a day,
  // against the free plan's thousand, and then zero however long the loop runs.
  const rowsBefore = await rowsWritten(renv.DIRECTORY), after = [];
  for (let i = 0; i < 6; i++) after.push(await call(T, 'recover_handle', { code: `YYYYY-YYYYY-YYYYY-YYY${String(i).padStart(2, '0')}` }));
  ok('LOCK 13: a sender past its budget costs the directory nothing per try', rowsBefore > 0 && (await rowsWritten(renv.DIRECTORY)) === rowsBefore, `${(await rowsWritten(renv.DIRECTORY)) - rowsBefore} rows`);
  ok('and it is still refused', after.every(t => /not recovered/i.test(t)));

  // The owner, wiped a second time, holding the code their own portal printed when it recovered.
  // Twelve wrong tries have just been spent against this very name by somebody else.
  // The owner sets the next code the only way there is: in their own browser, on their own portal.
  const nextLink = (said.match(/https:\/\/\S+\/recovery\?\S+/) || [])[0];
  const u2 = new URL(nextLink);
  const form2 = ['d', 'e', 's'].map(k => `${k}=${encodeURIComponent(u2.searchParams.get(k))}`).concat(`mine=${encodeURIComponent(portals[P].OWNER_CODE = 'own-code-of-this-one')}`).join('&');
  const page2 = await (await worker.fetch(new Request(P + '/recovery', { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: form2 }), portals[P])).text();
  const newCode = (page2.match(/([A-Z0-9]{5}-[A-Z0-9]{5}-[A-Z0-9]{5}-[A-Z0-9]{5})/) || [])[1];
  ok('RECOVER: the owner sets the next code on their own page, not in chat', !!newCode && newCode !== code, newCode);
  await call(P, 'pulse');
  ok('RECOVER: and its hash is published, so the name can be recovered again',
    !!JSON.parse(await (await fetch(R + '/.well-known/mazel/lior.json')).text()).recoveryHash);
  portals[P].MAILBOX = mkKV();
  // Typed another way this time: the directory reads lior@mazel and lior@mazel.ai as one name, so
  // the right code must not be called wrong over it.
  await claimAs(P, 'li-or@mazel.ai');
  await call(P, 'pulse');
  const back = await call(P, 'recover_handle', { code: newCode });
  ok('RECOVER: a name cannot be locked by a stranger: the owner comes back with the right code', /is this portal's username again/.test(back), back.slice(0, 110));
  const third = JSON.parse(await call(P, 'my_identity')).publicKey;
  ok('RECOVER: and the directory names the portal that proved it', JSON.parse(await (await fetch(R + '/.well-known/mazel/lior.json')).text()).publicKey === third);

  // And the peer accepts it, with no step taken on the peer's side.
  const delivered = await call(P, 'send_to_peer', { rpc: F + '/a2a', text: 'hello from the new portal' });
  ok('RECOVER: the peer accepts it now, with no manual step on either side', /^Delivered/.test(delivered), delivered.slice(0, 110));
  ok('RECOVER: and it is in the peer\'s box', (await box(F)).some(m => /hello from the new portal/.test(m.text || '')));
}

// ---------------------------------------------------------------------------
// (g2) A portal claimed before any of this gets its first code, and the code never goes to the agent
// ---------------------------------------------------------------------------
{
  const P = 'https://mazel.nocode.gh';
  addPortal(P, 'nora@mazel', { HAVE: 'bellfounding' });    // claimed the old way: a handle set at deploy
  const tokenOf = (o) => portals[o].INBOX_TOKEN, codeOf = (o) => (portals[o].OWNER_CODE = 'own-code-of-this-one'); codeOf(P);
  const open = async (url, write = false) => {
    const u = new URL(url);
    const body = ['d', 'e', 's'].map(k => `${k}=${encodeURIComponent(u.searchParams.get(k))}`).concat(`mine=${encodeURIComponent(codeOf(P))}`).join('&');
    return (await worker.fetch(write
      ? new Request(P + '/recovery', { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body })
      : new Request(url), portals[P])).text();
  };
  // The pulse says so, once, and sends them to their agent rather than carrying a link that expires.
  const said = await call(P, 'pulse');       // the first pulse of its life is the one that says it
  ok('CODE: a portal with no recovery code is told so on the pulse', /no recovery code/i.test(said), said.slice(0, 150));
  ok('CODE: and the line carries no link, because the box is read hours later', !/https:\/\/[^\s]*\/recovery/.test(said));
  ok('CODE: it is said once a day, not every pulse', !/no recovery code/i.test(await call(P, 'pulse')));

  const kv = portals[P].MAILBOX; kv.reset();
  const handed = await call(P, 'recovery_code');
  const link = (handed.match(/https:\/\/\S+\/recovery\?\S+/) || [])[0];
  ok('CODE: the tool hands over a link to a page on the portal', !!link, handed.slice(0, 120));
  ok('CODE: and no code of any kind is in what the agent sees', !/([A-Z0-9]{5}-[A-Z0-9]{5}-[A-Z0-9]{5}-[A-Z0-9]{5})/.test(handed), handed.slice(0, 160));
  ok('CODE: the agent is told to say the link and nothing else', /SAY THE LINK AND NOTHING ELSE|never comes to you/i.test(handed));
  ok('CODE: minting the link writes nothing, so a read-only host can do it', kv.writes() === 0, JSON.stringify(kv.puts));

  const looked = await open(link);
  ok('CODE: opening it explains what the code is for and shows no code yet', /recovery code/i.test(looked) && !/([A-Z0-9]{5}-[A-Z0-9]{5}-[A-Z0-9]{5}-[A-Z0-9]{5})/.test(looked));
  ok('CODE: looking is not minting', !(await portals[P].MAILBOX.get('config:recovery')));
  {
    // The link is in a transcript. Whoever reads it there gets a page and nothing else.
    const u = new URL(link);
    const bare = ['d', 'e', 's'].map(k => `${k}=${encodeURIComponent(u.searchParams.get(k))}`).join('&');
    const post = async (body) => (await worker.fetch(new Request(P + '/recovery', { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body }), portals[P])).text();
    for (const [what, body] of [['the link alone', bare], ['the link and a wrong code', bare + '&mine=' + 'x'.repeat(20)], ['the link and the private link, which their AI has', bare + '&key=' + tokenOf(P) + '&mine=' + tokenOf(P)], ['the link asking to replace', bare + '&replace=1']]) {
      const page = await post(body);
      ok(`CODE: ${what} makes no code`, !/([A-Z0-9]{5}-[A-Z0-9]{5}-[A-Z0-9]{5}-[A-Z0-9]{5})/.test(page) && !(await portals[P].MAILBOX.get('config:recovery')), page.slice(0, 80));
    }
  }
  const shown = await open(link, true);
  const code = (shown.match(/([A-Z0-9]{5}-[A-Z0-9]{5}-[A-Z0-9]{5}-[A-Z0-9]{5})/) || [])[1];
  ok('CODE: pressing the button shows the code, once, in the browser', !!code, (shown.match(/<pre[^>]*>([^<]*)</) || [])[1]);
  const stored = JSON.parse(await portals[P].MAILBOX.get('config:recovery'));
  ok('CODE: the portal keeps only a hash', !!stored.hash && !JSON.stringify(stored).includes(code.replace(/-/g, '')));
  ok('CODE: and it cannot show it again', !(await open(link)).includes(code), (await open(link)).slice(0, 110));
  const again = await call(P, 'recovery_code');
  ok('CODE: the agent is told one is set, and still never sees it', /already has a recovery code/.test(again) && !again.includes(code));

  // It reaches the directory as a hash, on the next pulse, inside the signed record.
  await call(P, 'pulse');
  const rec = JSON.parse(await (await fetch(R + '/.well-known/mazel/nora.json')).text());
  ok('CODE: the hash reaches the directory inside the signed record', rec.recoveryHash === stored.hash && !!rec.sig, rec.recoveryHash);
  ok('CODE: and the code itself is nowhere in the directory', !JSON.stringify(rec).includes(code.replace(/-/g, '')));
  ok('CODE: the pulse stops saying it once a code is set', !/no recovery code/i.test(await call(P, 'pulse')));
  // Replacing it: the owner's own button, on the owner's own page.
  const openWith = async (url, fields = null) => {
    const u = new URL(url);
    const body = ['d', 'e', 's'].map(k => `${k}=${encodeURIComponent(u.searchParams.get(k))}`)
      .concat(Object.entries({ mine: codeOf(P), ...(fields || {}) }).map(([k, v]) => `${k}=${encodeURIComponent(v)}`)).join('&');
    return (await worker.fetch(new Request(P + '/recovery', { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body }), portals[P])).text();
  };
  const held1 = JSON.parse(await portals[P].MAILBOX.get('config:recovery')).hash;
  ok('CODE: the page offers to replace it, and says what that costs', /Replace my code/.test(await open(link)) && /asks for the old code/.test(await open(link)));
  const plain = await openWith(link);
  ok('CODE: a reload or a double submit never replaces it', /already have a recovery code/.test(plain) && JSON.parse(await portals[P].MAILBOX.get('config:recovery')).hash === held1);
  ok('CODE: replacing needs the owner\'s code too, so a transcript cannot throw the code away', /Nothing was changed/.test(await openWith(link, { replace: '1', mine: '' })) && JSON.parse(await portals[P].MAILBOX.get('config:recovery')).hash === held1);
  const refused = await openWith(link, { replace: '1' });
  ok('CODE: nor without the old code: whoever has only the key cannot set one of their own', /Not replaced/.test(refused) && !/([A-Z0-9]{5}-){3}/.test(refused) && JSON.parse(await portals[P].MAILBOX.get('config:recovery')).hash === held1);
  const replaced = await openWith(link, { replace: '1', old: code });
  const code2 = (replaced.match(/([A-Z0-9]{5}-[A-Z0-9]{5}-[A-Z0-9]{5}-[A-Z0-9]{5})/) || [])[1];
  ok('CODE: pressing replace shows a new code, once', !!code2 && code2 !== code, code2);
  ok('CODE: and says the old one is dead', /The code you had no longer works/.test(replaced));
  const held2 = JSON.parse(await portals[P].MAILBOX.get('config:recovery')).hash;
  ok('CODE: the portal now holds only the new hash', held2 !== held1 && !JSON.stringify(await portals[P].MAILBOX.get('config:recovery')).includes(code2.replace(/-/g, '')));
  await call(P, 'pulse');
  const rec2 = JSON.parse(await (await fetch(R + '/.well-known/mazel/nora.json')).text());
  ok('CODE: the next pulse publishes the new hash, which is what kills the old code', rec2.recoveryHash === held2 && rec2.recoveryHash !== held1, rec2.recoveryHash);
  ok('CODE: and the replaced code is nowhere in the directory', !JSON.stringify(rec2).includes(code.replace(/-/g, '')) && !JSON.stringify(rec2).includes(code2.replace(/-/g, '')));
  ok('CODE: the tool is unchanged: it still only ever hands over a link', !/([A-Z0-9]{5}-[A-Z0-9]{5}-[A-Z0-9]{5}-[A-Z0-9]{5})/.test(await call(P, 'recovery_code')));

}

console.log(`\novernight: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
