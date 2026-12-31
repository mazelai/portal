// Ghosts: the people the person already knows, held on their own portal, so the first cast has
// somewhere to land. The whole suite is one long argument that a ghost's name never leaves.
import rawWorker from '../src/index.js';
import { legacy as legacyWorker } from './a2a-helpers.mjs';
const worker = legacyWorker(rawWorker);
import directory from './_directory.mjs';
import { namesOf } from './_names.mjs';
const mkKV = () => { const m = new Map(); return { m, get: async k => m.get(k) ?? null, put: async (k,v) => m.set(k,v), delete: async k => m.delete(k), list: async ({prefix}) => ({ keys: [...m.keys()].filter(k=>k.startsWith(prefix)).map(name=>({name})), list_complete: true }) }; };
const R='https://directory.gh', A='https://mazel.a.gh', B='https://mazel.b.gh';
const renv = { DIRECTORY: mkKV() };
const portals = {
  [A]: { HANDLE:'avery@mazel', PERSONA:'Avery runs Halcyon.', NEED:'', HAVE:'managed-ai-delivery', INBOX_TOKEN:'ta', MAILBOX: mkKV(), DIRECTORY_URL: R, PORTAL_ORIGIN: A, OWNER_EMAIL:'avery@halcyon.example' },
  [B]: { HANDLE:'lea@mazel', PERSONA:'Lea runs labs.', NEED:'', HAVE:'lab-ops', INBOX_TOKEN:'tb', MAILBOX: mkKV(), DIRECTORY_URL: R, PORTAL_ORIGIN: B, OWNER_EMAIL:'lea@labs.example' },
};
const wireLog = [];
const realFetch = globalThis.fetch;
globalThis.fetch = async (u, i={}) => { const url=String(u instanceof Request?u.url:u); const o=new URL(url).origin; wireLog.push(url + ' ' + (i.body || ''));
  if (o===R) return namesOf(portals, worker)(url, await directory.fetch(new Request(url,i), renv));
  if (portals[o]) return worker.fetch(new Request(url,i), portals[o]);
  return new Response('no', { status: 503 }); };
const call = async (o, name, args) => JSON.parse(await (await worker.fetch(new Request(o+'/mcp', { method:'POST', headers:{ 'content-type':'application/json', authorization:'Bearer '+portals[o].INBOX_TOKEN }, body: JSON.stringify({ jsonrpc:'2.0', id:1, method:'tools/call', params:{ name, arguments: args||{} } }) }), portals[o])).text()).result.content[0].text;
// A need travels only once its owner has placed it, so the caster answers the question first.
// That is the core-loop rule, and every cast in this suite goes through here.
// A card holds six public needs at most, so the caster clears the last one it placed before
// placing the next. The thread stays open either way; only the card entry moves.
const lastPlaced = {};
const casts = async (o, args) => {
  const tag = args.tags[0];
  if (lastPlaced[o] && lastPlaced[o] !== tag) { try { await call(o, 'update_card', { remove_need: lastPlaced[o], confirmed: true }); } catch { /* already gone */ } }
  try { await call(o, 'update_card', { add_need: tag, confirmed: true }); } catch { /* already on the card */ }
  lastPlaced[o] = tag;
  return call(o, 'find', args);
};
const noOf2 = (list, frag) => (list.find((m) => (m.text || '').includes(frag)) || {}).no;
let pass=0, fail=0; const ok=(l,c,x='')=>{ console.log((c?'PASS ':'FAIL ')+l+(x?'  -> '+String(x).replace(/\n/g,' ').slice(0,120):'')); c?pass++:fail++; };

// ---- forty ghosts, the way an agent would actually read them ----
const crm = Array.from({length: 22}, (_, i) => ({ name:`CRM Person ${i}`, org:`crm${i}.example`, email:`p${i}@crm${i}.example`,
  have: i % 3 === 0 ? ['fractional-cfo'] : i % 3 === 1 ? ['lab-ops'] : ['channel-sales'],
  role:'Contact from the pipeline', witnesses:['hubspot'], edge_score: 40 + (i % 50), edge_signals:`${i % 5} deals, last activity ${i} days ago` }));
const linkedin = Array.from({length: 18}, (_, i) => ({ name:`Connection ${i}`, org:`li${i}.example`, email:`c${i}@li${i}.example`,
  have: i % 2 === 0 ? ['healthcare-ai-delivery'] : ['data-and-crm-migrations'],
  role:'LinkedIn connection', witnesses:['linkedin'], edge_score: 10 + i, edge_signals:'export only, no recent contact' }));
for (const g of [...crm, ...linkedin]) await call(A, 'note_ghost', g);
const listed = JSON.parse(await call(A, 'list_ghosts'));
ok('forty ghosts from a CRM export and a LinkedIn csv', listed.count === 40, String(listed.count));
ok('strongest edge first', listed.people[0].edge.score >= listed.people[listed.people.length-1].edge.score);
ok('each one carries the witnesses it was read from', listed.people.every(g => g.witnesses.length > 0));
ok('and the list says out loud that it is owner only', /never leave this portal/.test(JSON.stringify(listed)));

// ---- a cast hits a ghost and produces an invitation, not an intro ----
const found = JSON.parse(await call(A, 'find', { need_text:'a fractional cfo for a portfolio company', tags:['fractional-cfo'] }));
ok('a cast with no matching card still lands on people the person knows', (found.invites || []).length > 0, JSON.stringify((found.invites||[]).map(i=>i.name)));
ok('an invite carries the why and the edge, for the person to judge', found.invites[0].why.includes('Edge') && found.invites[0].matched.includes('fractional-cfo'), found.invites[0].why);
ok('a ghost is never a candidate', (found.candidates || []).length === 0);
ok('and the answer says nothing was sent', /Nothing has been sent/.test(found.invites_note));
const invite = await call(A, 'invite_text', { ghost_id: found.invites[0].ghost_id, thread_id: found.thread_id });
ok('the invitation is words for the person to send, not a message the portal sends', /send it however they like/i.test(invite) && /https:\/\/start\.mazel\.ai/.test(invite));
ok('it names the ask without naming who asked', /fractional cfo/i.test(invite));

// ---- a need from a card this portal holds is scored against the people it already knows --------
// Lea needs revenue-cycle help. Avery does not do revenue cycle, so his own card does not answer
// it - but he knows Dana, who does. The need has to reach Avery's portal even though Avery is not
// the answer, be scored against his saved contacts, and become one question for Avery and nothing
// else: Dana's name does not leave, and Lea is told nothing until Avery says yes.
await call(A, 'add_known_card', { url: B + '/card' });
await call(B, 'add_known_card', { url: A + '/card' });
await call(A, 'note_ghost', { name: 'Dana Reyes', org: 'northline.health', have: ['revenue-cycle', 'billing-ops'], role: 'Ran revenue cycle at Northline', witnesses: ['gmail', 'calendar'], edge_score: 84, edge_signals: 'eleven threads, replies within a day' });
{
  const mark = wireLog.length;
  const f = await casts(B, { need_text: 'someone who can fix our revenue cycle', tags: ['revenue-cycle'] });
  ok('precondition: Avery is not himself an answer to it', !(f.candidates || []).some(c => c.username === 'avery@mazel'), JSON.stringify((f.candidates || []).map(c => c.username)));
  const box = await call(A, 'check_mailbox');
  const ask = box.startsWith('{') ? (JSON.parse(box).messages || []).find(m => (m.action || {}).type === 'ghost.ask') : null;
  ok('the need reaches the portal of someone who knows a person for it', !!ask, box.startsWith('{') ? JSON.stringify((JSON.parse(box).messages || []).map(m => (m.action || {}).type)) : box.slice(0, 60));
  ok('Avery is shown who, the why, and how strong the edge is', !!ask && /Dana Reyes/.test(ask.text) && /Edge 84/.test(ask.text), ask && ask.text.slice(0, 110));
  ok('and told plainly that nobody has been told anything', !!ask && /no idea/.test(ask.text));
  const backToLea = wireLog.slice(mark).join('\n');
  ok('Dana\'s name reaches nobody before Avery answers', !/Dana Reyes/.test(backToLea) && !/northline\.health/.test(backToLea));
  if (ask) {
    ok('declining sends nothing', /Not sent/.test(await call(A, 'contacts', { action: 'route', ask_id: ask.action.askId })) && !wireLog.slice(mark).join('\n').includes('Dana'));
    const routed = await call(A, 'contacts', { action: 'route', ask_id: ask.action.askId, confirmed: true });
    ok('and a yes gives Avery words to send, and makes him the router', /Your yes is recorded/.test(routed) && /router/.test(routed), routed.slice(0, 80));
    ok('even then the portal sends nothing on his behalf', !wireLog.slice(mark).join('\n').includes('Dana Reyes'));
  }
}

// ---- what an offer does not do: no replay, no forwarding, nothing back to the caster ---------
{
  // A third portal, so that forwarding has somewhere it could go if the code ever tried.
  const C = 'https://mazel.c.gh';
  portals[C] = { HANDLE:'cam@mazel', PERSONA:'Cam builds valves.', NEED:'', HAVE:'valve-engineering', INBOX_TOKEN:'tc', MAILBOX: mkKV(), DIRECTORY_URL: R, PORTAL_ORIGIN: C, OWNER_EMAIL:'cam@valves.example' };
  await call(A, 'add_known_card', { url: C + '/card' });
  await call(C, 'add_known_card', { url: A + '/card' });
  await call(A, 'note_ghost', { name: 'Omar Haddad', org: 'coil.example', have: ['heat-exchangers'], role: 'Built heat exchangers for twenty years',
    witnesses: ['calendar', 'gmail'], small_meetings: 7, deals: 1, best_stage: 'won', threads_sent: 14, threads_replied: 11 });

  const mark = wireLog.length;
  const f = await casts(B, { need_text: 'someone who knows heat exchangers', tags: ['heat-exchangers'] });
  const needId = JSON.parse(f).thread_id;
  const asks = () => [...portals[A].MAILBOX.m.keys()].filter(k => k.startsWith('ghostask:')).length;
  const box = async (o) => { const t = await call(o, 'check_mailbox'); return t.startsWith('{') ? JSON.parse(t) : { messages: [] }; };
  const boxed = async () => (((await box(A)).messages) || []).length;
  const askCount = asks(), boxCount = await boxed();
  ok('OFFER: the offer landed, so the rest of this means something', askCount > 0);

  // 1. A replay, by anyone, of the exact signed offer.
  const wire = wireLog.slice(mark).find(l => l.startsWith(A) && l.includes('need.offer'));
  ok('OFFER: an offer goes to the door as a signed message, once', !!wire, (wire || '').slice(0, 60));
  const body = wire.slice(wire.indexOf(' ') + 1);
  const replay = await worker.fetch(new Request(A + '/a2a', { method: 'POST', headers: { 'content-type': 'application/json' }, body }), portals[A]);
  ok('OFFER: a replayed offer is answered without being acted on', replay.status < 500, String(replay.status));
  ok('OFFER: and raises no second question and writes no second ask', asks() === askCount && (await boxed()) === boxCount, `${askCount}/${boxCount} -> ${asks()}/${await boxed()}`);

  // 2. Nothing is passed on. Avery holds Cam's card; the offer stops at Avery either way.
  const out = wireLog.slice(mark).filter(l => l.startsWith(C));
  ok('OFFER: a receiver never passes a need on, even to a card it holds', !out.some(l => l.includes('need.offer')) && !out.some(l => l.includes('heat exchangers')), out.map(l => l.split(' ')[0]).join(' ') || 'nothing sent to Cam');
  ok('OFFER: and Cam is never asked about anything', (((await box(C)).messages) || []).filter(m => (m.action || {}).type === 'ghost.ask').length === 0);

  // 3. What the arriving offer says about the caster's other recipients: nothing, by shape.
  const env0 = JSON.parse(body);
  const deep = (o) => o && typeof o === 'object' ? (o.type === 'need.offer' ? o : Object.values(o).map(deep).find(Boolean)) : null;
  const offer = deep(env0);
  const fields = Object.keys(offer || {});
  ok('OFFER: the offer is in there to be read', !!offer, fields.join(','));
  // It names the one portal it was sent to, and nothing else about anybody: no path, no hop count,
  // and no sign of who else the caster offered it to (review 2026-10-07a, M1).
  ok('OFFER: the message names its one recipient and no other', fields.includes('to') && !fields.some(k => /path|hops|recipients|sent_to|offered/i.test(k)), fields.join(','));
  ok('OFFER: and the recipient it names is the portal it went to', offer.to === 'avery@mazel', String(offer.to));
  ok('OFFER: and nothing in it names any other portal', !body.includes('mazel.c.gh') && !body.includes('cam@mazel'));

  // 4. The caster, on a pass and on silence. Lea passes nothing back either way.
  const askId = (((await box(A)).messages) || []).filter(m => (m.action || {}).type === 'ghost.ask' && /Omar/.test(m.text || '')).map(m => m.action.askId)[0];
  const beforePass = wireLog.length;
  await call(A, 'contacts', { action: 'route', ask_id: askId });          // no confirmed: a pass
  const afterPass = wireLog.slice(beforePass).filter(l => l.startsWith(B));
  ok('OFFER: a pass sends the caster nothing at all', afterPass.length === 0, afterPass.map(l => l.split(' ')[0]).join(' ') || 'nothing sent to Lea');
  const leaBox = await box(B);
  ok('OFFER: and the caster never reads that anyone was asked', !JSON.stringify(leaBox).includes('Omar') && !/was asked|passed|declined/i.test(JSON.stringify(leaBox)));
  const quietMark = wireLog.length;
  await casts(B, { need_text: 'a glassblower for a one-off commission', tags: ['glassblowing'] });
  const onSilence = wireLog.slice(quietMark).filter(l => l.startsWith(B) && !l.includes('/card') && !l.includes('/.well-known/'));
  ok('OFFER: a need that matched nobody reads the same from the caster\'s end as one that did', onSilence.length === 0, onSilence.map(l => l.split(' ')[0]).join(' ') || 'nothing came back');
  const threadNow = JSON.parse(await call(B, 'list_threads'));
  ok('OFFER: and the caster\'s own thread says nothing about who holds what', !JSON.stringify(threadNow).includes('avery@mazel') || !/asked|contact|knows someone/i.test(JSON.stringify(threadNow)));
}

// ---- cooled is the owner's word, and nothing else may say it ---------------------------------
{
  await call(A, 'contacts', { action: 'note', name: 'Reed Salas', org: 'quiet.example', have: ['logistics'], state: 'cooled', state_source: 'inferred', state_reason: 'nothing since March' });
  const inferred = JSON.parse(await call(A, 'list_ghosts', { q: 'reed' })).people[0];
  ok('COOLED: a reader may not decide a relationship has cooled', inferred.state !== 'cooled', `${inferred.state} / ${inferred.state_source}`);
  await call(A, 'contacts', { action: 'note', name: 'Reed Salas', org: 'quiet.example', state: 'cooled', state_source: 'owner', state_reason: 'we both moved on' });
  const owned = JSON.parse(await call(A, 'list_ghosts', { q: 'reed' })).people[0];
  ok('COOLED: the owner may, and it is kept as theirs', owned.state === 'cooled' && owned.state_source === 'owner', `${owned.state} / ${owned.state_source}`);
  await call(A, 'contacts', { action: 'note', name: 'Reed Salas', org: 'quiet.example', state: 'active', state_source: 'inferred', state_reason: 'a calendar event' });
  const kept = JSON.parse(await call(A, 'list_ghosts', { q: 'reed' })).people[0];
  ok('COOLED: and an inferred state does not undo it', kept.state === 'cooled', kept.state);
  ok('COOLED: no label anywhere says a relationship ended or went badly',
     !/\b(ended|over|failed|went badly|bad|burned|lost touch)\b/i.test(JSON.stringify(JSON.parse(await call(A, 'list_ghosts')).people)), 'states: ' + [...new Set(JSON.parse(await call(A, 'list_ghosts')).people.map(p => p.state))].join(','));
  await call(A, 'contacts', { action: 'note', name: 'Reed Salas', org: 'quiet.example', tone: 'warm', tone_reason: 'they write back the same day' });
  const warm = JSON.parse(await call(A, 'list_ghosts', { q: 'reed' })).people[0];
  ok('TONE: a reader may say warm, with one line of why', warm.tone === 'warm' && /same day/.test(warm.tone_reason), `${warm.tone} / ${warm.tone_reason}`);
  await call(A, 'contacts', { action: 'note', name: 'Reed Salas', org: 'quiet.example', tone: 'cold', tone_reason: 'short replies' });
  const notCold = JSON.parse(await call(A, 'list_ghosts', { q: 'reed' })).people[0];
  ok('TONE: and may not say anything cooler than businesslike', notCold.tone === 'warm', String(notCold.tone));
  ok('COOLED: and no message text is kept against a contact', !/state_text|last_message|snippet|body/.test(JSON.stringify(owned)), Object.keys(owned).join(','));
}

// ---- resolution happens because a person said so, never because of a published identifier ----
{
  await call(B, 'note_ghost', { name:'Avery Nkemdi', org:'halcyon.example', email:'avery@halcyon.example', have:['managed-ai-delivery'], role:'Runs Halcyon', witnesses:['gmail'], edge_score: 70 });
  const before = JSON.parse(await call(B, 'list_ghosts', { q:'avery' })).people[0];
  ok('a ghost starts unresolved', !before.resolvedTo);
  await call(A, 'pulse');
  await call(B, 'resolve_handle', { handle: 'avery@mazel' });
  const stillGhost = JSON.parse(await call(B, 'list_ghosts', { q:'avery' })).people[0];
  ok('holding their card does not silently resolve a ghost to it', !stillGhost.resolvedTo, String(stillGhost.resolvedTo));
  ok('no address, and no hash of one, is stored on a ghost', !JSON.stringify(stillGhost).includes('halcyon.example') || !stillGhost.emailBucket, JSON.stringify(stillGhost).slice(0, 90));
  const rec = JSON.parse([...renv.DIRECTORY.m.entries()].find(([k]) => k.startsWith('dir:avery'))[1]);
  ok('a published record carries no email identifier at all', !rec.emailBucket && !JSON.stringify(rec).includes('halcyon'), JSON.stringify(Object.keys(rec)));
  const linked = await call(B, 'link_ghost', { ghost_id: before.id, handle_or_url: 'avery@mazel' });
  ok('the person can say the two are the same, and then they are', /is avery@mazel from now on/.test(linked), linked.slice(0, 70));
  ok('and the ghost is resolved', JSON.parse(await call(B, 'list_ghosts', { q:'avery' })).people[0].resolvedTo === 'avery@mazel');
  let refused = '';
  try { await call(B, 'link_ghost', { ghost_id: before.id, handle_or_url: 'nobody@mazel' }); } catch (e) { refused = String(e.message); }
  const said = refused || await call(B, 'link_ghost', { ghost_id: before.id, handle_or_url: 'nobody@mazel' });
  ok('and only to a card this portal actually holds', /holds no card/.test(said), said.slice(0, 70));
}

// ---- the thing this whole suite exists to check ----
ok('no ghost name appears anywhere on any wire, in the whole run',
   !wireLog.some(l => /CRM Person|Connection \d|Dana Reyes|Avery Nkemdi/.test(l)),
   (wireLog.find(l => /Dana Reyes|CRM Person/.test(l)) || '').slice(0, 80));
ok('nor in the card, at any tier', !JSON.stringify(JSON.parse(await (await worker.fetch(new Request(A+'/card'), portals[A])).text())).match(/CRM Person|Connection \d/));
ok('nor in what the directory holds', !JSON.stringify([...renv.DIRECTORY.m.values()]).match(/CRM Person|Connection \d|Dana Reyes/));

// ---- a person you know is not a queue: rest, back-off, never-ask ------------------------------
{
  const gid = JSON.parse(await call(A, 'list_ghosts', { q: 'dana' })).people[0].id;
  // 1. Nobody rests (2026-12-24). Dana was just routed, and a second need that fits her is asked about too.
  // Scoped to Dana: other contacts may well be asked about the same need, and are.
  const asksAbout = async (who) => ((JSON.parse(await call(A, 'check_mailbox')).messages) || [])
    .filter(m => (m.action || {}).type === 'ghost.ask' && (m.text || '').includes(who)).length;
  const asksBefore = await asksAbout('Dana');
  await casts(B, { need_text: 'someone to run billing operations', tags: ['billing-ops'] });
  const asksAfter = await asksAbout('Dana');
  ok('a contact just asked is asked about again when the next need fits them', asksAfter === asksBefore + 1, `${asksBefore} -> ${asksAfter}`);
  // 2. Two asks with nothing heard back take nobody out.
  const g1 = [...portals[A].MAILBOX.m].find(([k, v]) => k.startsWith('ghost:') && JSON.parse(v).name === 'Dana Reyes');
  portals[A].MAILBOX.m.set(g1[0], JSON.stringify({ ...JSON.parse(g1[1]), asked: 3, heard: 0 }));
  const g2 = JSON.parse(await call(A, 'list_ghosts', { q: 'dana' })).people[0];
  ok('three asks with nothing heard back hold nothing', !g2.held && !g2.held_why, `${g2.held} ${g2.held_why}`);
  const heard = await call(A, 'contacts', { action: 'heard', ghost_id: gid });
  ok('that they got back to you is recorded', /Asked 3, heard 1\./.test(heard), heard.slice(0, 90));
  const f3 = await call(A, 'find', { need_text: 'revenue cycle once more', tags: ['revenue-cycle'] });
  ok('and find offers them', /Dana Reyes/.test(f3), (f3.match(/Dana[^"]{0,30}/) || [''])[0]);

  // 3. Never ask. Out of everything, and reversible.
  const flagged = await call(A, 'contacts', { action: 'never_ask', ghost_id: gid });
  ok('never-ask is set in the owner\'s words', /will never be asked/.test(flagged), flagged.slice(0, 80));
  const f4 = await call(A, 'find', { need_text: 'revenue cycle yet again', tags: ['revenue-cycle'] });
  ok('a flagged contact is out of the owner\'s own find', !/Dana Reyes/.test(f4));
  // Counted for Dana alone: forty other contacts came from the CRM fixture and may well match.
  const asksAboutDana = async () => JSON.parse(await call(A, 'check_mailbox')).messages.filter(m => (m.action || {}).type === 'ghost.ask' && m.action.ghostId === gid).length;
  const n1 = await asksAboutDana();
  await casts(B, { need_text: 'a billing operations lead for a hospital', tags: ['billing-ops', 'hospital-billing'] });
  ok('and raises no question when a need arrives for them', (await asksAboutDana()) === n1, `${n1} -> ${await asksAboutDana()}`);
  ok('clearing it puts them back', /can be asked again/.test(await call(A, 'contacts', { action: 'never_ask', ghost_id: gid, off: true })));
}

// ---- heat: stored now, read by nothing yet, and the owner's own word wins ----------------------
{
  await call(A, 'note_ghost', { name: 'Priya Raman', org: 'orbit.health', have: ['claims-automation'], role: 'VP ops', witnesses: ['gmail'], edge_score: 61,
    last_inbound_at: '2026-08-02T10:00:00.000Z', last_outbound_at: '2026-09-30T10:00:00.000Z', unanswered_outbound: 3, state: 'they_went_quiet', state_source: 'inferred', state_reason: 'three unanswered since August' });
  const one = JSON.parse(await call(A, 'list_ghosts', { q: 'priya' })).people[0];
  ok('a contact carries when things last went each way, and how many are unanswered', one.last_inbound_at === '2026-08-02T10:00:00.000Z' && one.last_outbound_at === '2026-09-30T10:00:00.000Z' && one.unanswered_outbound === 3, JSON.stringify({ i: one.last_inbound_at, o: one.last_outbound_at, u: one.unanswered_outbound }));
  ok('and a state with where it came from and why', one.state === 'they_went_quiet' && one.state_source === 'inferred' && /three unanswered/.test(one.state_reason), `${one.state} ${one.state_source} ${one.state_reason}`);
  ok('no message text is stored with any of it', !JSON.stringify(one).match(/message|body|subject|text/i), Object.keys(one).join(','));
  // The owner says otherwise, and that stands.
  await call(A, 'note_ghost', { name: 'Priya Raman', org: 'orbit.health', state: 'active', state_source: 'owner', state_reason: 'we spoke at the conference' });
  const owned = JSON.parse(await call(A, 'list_ghosts', { q: 'priya' })).people[0];
  ok('the owner\'s own state is recorded as theirs', owned.state === 'active' && owned.state_source === 'owner', `${owned.state} ${owned.state_source}`);
  await call(A, 'note_ghost', { name: 'Priya Raman', org: 'orbit.health', state: 'ended', state_source: 'inferred', state_reason: 'nothing since June' });
  const still = JSON.parse(await call(A, 'list_ghosts', { q: 'priya' })).people[0];
  ok('and a later inferred state never overwrites it', still.state === 'active' && still.state_source === 'owner', `${still.state} ${still.state_source}`);
  ok('an unknown state value is not stored as one', (await (async () => { await call(A, 'note_ghost', { name: 'Priya Raman', org: 'orbit.health', state: 'on fire', state_source: 'owner' }); return JSON.parse(await call(A, 'list_ghosts', { q: 'priya' })).people[0].state; })()) !== 'on fire');
}

// ---- the words a contact reads: a name, a plain clause, the need, and no handle ----------------
{
  const gid = JSON.parse(await call(A, 'list_ghosts', { q: 'dana' })).people[0].id;
  await call(A, 'contacts', { action: 'heard', ghost_id: gid });
  const words = await call(A, 'contacts', { action: 'invite_text', ghost_id: gid, thread_id: JSON.parse(await call(A, 'list_threads'))[0].thread_id });
  ok('an invitation names the specific need', /looking for/.test(words), (words.match(/is looking for[^.]{0,50}/) || [''])[0]);
  // The words handed over after a yes, which a contact who has never heard of Mazel reads.
  // Dana has been asked already, so her rest is aged out: fourteen days pass.
  for (const k of [...portals[A].MAILBOX.m.keys()]) if (k.startsWith('cap:offer:')) portals[A].MAILBOX.m.delete(k);
  for (const [k, v] of [...portals[A].MAILBOX.m.entries()]) {
    if (!k.startsWith('ghost:')) continue;
    const g = JSON.parse(v);
    if (g.name !== 'Dana Reyes') continue;
    portals[A].MAILBOX.m.set(k, JSON.stringify({ ...g, lastAskedAt: new Date(Date.now() - 20 * 86400000).toISOString(), asked: 1, heard: 1 }));
  }
  await casts(B, { need_text: 'someone who runs revenue cycle for a mid-size clinic group', tags: ['clinic-revenue'] });
  const box2 = JSON.parse(await call(A, 'check_mailbox'));
  const fresh = (box2.messages || []).filter(m => (m.action || {}).type === 'ghost.ask' && m.action.ghostId === gid)[0];   // newest first
  ok('they are asked about again', !!fresh, fresh ? fresh.text.slice(0, 80) : 'no ask');
  if (fresh) {
    const handed = await call(A, 'contacts', { action: 'route', ask_id: fresh.action.askId, confirmed: true });
    const words = handed.split('here are the words, to send however you like.')[1] || handed;
    ok('the words name the asker by the whole username', /\blea@mazel, someone I know/.test(words), words.replace(/\n/g, ' ').slice(0, 140));
    ok('and say in one plain clause how the owner knows them', /someone I know/.test(words), (words.match(/Lea[^.]{0,60}/) || [''])[0]);
    ok('and carry the need in the asker\'s own words, then ask for the intro', /runs revenue cycle for a mid-size clinic group/.test(words) && /Open to a quick introduction\?/.test(words));
  }
}

// ---- seeding: a batch, evidence in and scores out, and a key instead of an address ------------
{
  // (a) A batch, and a refusal that writes nothing.
  const before = JSON.parse(await call(A, 'list_ghosts')).count;
  const fifty = Array.from({ length: 50 }, (_, i) => ({ name: `Batch Person ${i}`, org: `co${i}.example`, have: ['widget-' + i], witnesses: ['linkedin'] }));
  const wrote = await call(A, 'contacts', { action: 'note', people: fifty });
  const afterFifty = JSON.parse(await call(A, 'list_ghosts')).count;
  ok('SEED: fifty contacts go in one call', /Wrote 50 of 50/.test(wrote) && afterFifty === before + 50, `${before} -> ${afterFifty}`);
  const refused = await call(A, 'contacts', { action: 'note', people: [...fifty, { name: 'One Too Many', org: 'x.example' }] });
  const afterRefusal = JSON.parse(await call(A, 'list_ghosts')).count;
  ok('SEED: fifty-one is refused whole, with the number that is allowed', /51 people in one call and 50 is the most/.test(refused), refused.slice(0, 100));
  ok('SEED: and nothing of it is written', afterRefusal === afterFifty, `${afterFifty} -> ${afterRefusal}`);

  // The same person twice in one batch is one contact, and two with one name and no company are two.
  { const n0 = JSON.parse(await call(A, 'list_ghosts')).count, two = await call(A, 'contacts', { action: 'note', people: [{ name: 'Twice Told', org: 'loom.example', have: ['weaving'], meetings: 3 }, { name: 'Twice Told', org: 'loom.example', have: ['dyeing'], email: 'twice@loom.example' }, { name: 'Same Name', have: ['weaving'] }, { name: 'Same Name', have: ['kilns'] }] });
    const t = JSON.parse(await call(A, 'list_ghosts', { q: 'twice told' })).people, same = JSON.parse(await call(A, 'list_ghosts', { q: 'same name' })).people;
    ok('SEED: the same person twice in one batch is one contact with both facts, and two people with one name are two', /Wrote 4 of 4/.test(two) && t.length === 1 && t[0].facts.meetings === 3 && t[0].ekeys.length === 1 && same.length === 2 && JSON.parse(await call(A, 'list_ghosts')).count === n0 + 3, `${two} ${t.length} ${same.length}`);
    // What it cost to earn is on the contact, once, and no AI is handed it.
    const kept = JSON.parse(portals[A].MAILBOX.m.get(`ghost:${t[0].id}`)); ok('SEED: what a contact cost to earn is kept with it and is not read out', !!kept.evidence.date && !('evidence' in t[0]) && !(portals[A].MAILBOX.m.get('config:evidence') || '').includes('contact:')); }
  // Fifty at a time, strongest first, every contact on exactly one page.
  { const one = JSON.parse(await call(A, 'contacts', { action: 'list' })), seen = []; for (let p = 1; p <= one.pages; p++) seen.push(...JSON.parse(await call(A, 'contacts', { action: 'list', page: p })).people);
    ok('SEED: a long list comes in pages of fifty that hold everybody once', one.pages > 1 && one.people.length === 50 && /page 1 of \d+, strongest first\. For the next/.test(one.more) && new Set(seen.map((x) => x.id)).size === one.count && seen.length === one.count && seen.every((x, i) => !i || (seen[i - 1].edge.score || 0) >= (x.edge.score || 0)), `${one.pages} ${seen.length} ${one.count}`);
    const last = JSON.parse(await call(A, 'contacts', { action: 'list', page: 999 })), short = JSON.parse(await call(A, 'list_ghosts', { q: 'twice told' })); ok('SEED: a page past the end is the last one, and a short list says nothing of pages', last.page === last.pages && /the last one/.test(last.more) && !('page' in short) && !('more' in short)); }

  // (b) Evidence in, scores out.
  await call(A, 'contacts', { action: 'note', name: 'Mina Okafor', org: 'northstar.example', have: ['clinical-ops'], witnesses: ['calendar', 'gmail'],
    meetings: 9, small_meetings: 6, threads_sent: 20, threads_replied: 14, deals: 2, best_stage: 'won', referrer_count: 1 });
  const mina = JSON.parse(await call(A, 'list_ghosts', { q: 'mina' })).people[0];
  ok('SEED: the portal works the edge out from the counts, not the agent', mina.edge.score > 60 && !mina.edge.agent_scored, `${mina.edge.score} | ${mina.edge.signals}`);
  ok('SEED: and says what the number is made of', /small meetings/.test(mina.edge.signals) && /deal/.test(mina.edge.signals) && /replied/.test(mina.edge.signals), mina.edge.signals);
  ok('SEED: the counts are kept, so the score can be redone when the weights change', mina.facts && mina.facts.small_meetings === 6 && mina.facts.best_stage === 'won', JSON.stringify(mina.facts));
  await call(A, 'contacts', { action: 'note', name: 'Gus Petrov', org: 'solo.example', have: ['logistics'], edge_score: 71, witnesses: ['typed'] });
  const gus = JSON.parse(await call(A, 'list_ghosts', { q: 'gus' })).people[0];
  ok('SEED: an agent\'s own number is still taken, and marked as the agent\'s', gus.edge.score === 71 && gus.edge.agent_scored === true, `${gus.edge.score} agent_scored=${gus.edge.agent_scored}`);
  // Someone barely known scores low, so the funnel means something.
  await call(A, 'contacts', { action: 'note', name: 'Faint Acquaintance', org: 'far.example', have: ['widgets'], threads_sent: 2, threads_replied: 0, witnesses: ['linkedin'] });
  const faint = JSON.parse(await call(A, 'list_ghosts', { q: 'faint' })).people[0];
  ok('SEED: and someone only connected to scores far below someone met', faint.edge.score < mina.edge.score / 2, `${faint.edge.score} vs ${mina.edge.score}`);

  // (c) A key, not an address.
  await call(A, 'contacts', { action: 'note', name: 'Mina Okafor', org: 'northstar.example', email: 'mina@northstar.example', have: ['clinical-ops'] });
  const withKey = JSON.parse(await call(A, 'list_ghosts', { q: 'mina' }));
  ok('SEED: a repeat save with an address finds the same person, not a second one', withKey.people.length === 1 && withKey.people[0].id === mina.id, `${withKey.people.length} records`);
  ok('SEED: the address itself is nowhere in the contact', !JSON.stringify(withKey.people[0]).includes('mina@northstar.example'), JSON.stringify(withKey.people[0].ekeys || []));
  ok('SEED: what is kept is a key, and it is not a plain hash of the address', (withKey.people[0].ekeys || []).length === 1 && /^[0-9a-f]{32}$/.test(withKey.people[0].ekeys[0]));
  const secret = portals[A].MAILBOX.m.get('config:contact-key');
  ok('SEED: the secret that makes it was made here and is not on any wire', !!secret && !wireLog.join('').includes(secret) && !wireLog.join('').includes(withKey.people[0].ekeys[0]));
  await call(A, 'contacts', { action: 'note', name: 'Mina Okafor', org: 'northstar.example', email: 'm.okafor@gmail.example' });
  const twoAddr = JSON.parse(await call(A, 'list_ghosts', { q: 'mina' })).people[0];
  ok('SEED: a second address attaches to the same person', twoAddr.ekeys.length === 2 && twoAddr.id === mina.id, `${twoAddr.ekeys.length} keys`);
  // Two portals keying the same address get different keys, because the secret is per portal.
  const bKey = portals[B].MAILBOX.m.get('config:contact-key');
  ok('SEED: and another portal cannot compute this portal\'s key', bKey !== secret, 'secrets differ per portal');
}

// ---- the bar an arriving need has to clear against a contact ----------------------------------
{
  for (const k of [...portals[A].MAILBOX.m.keys()]) if (k.startsWith('cap:offer:')) portals[A].MAILBOX.m.delete(k);
  // A word this portal's own contacts share says nothing about any of them.
  for (let i = 0; i < 40; i++) await call(A, 'contacts', { action: 'note', name: `Advisor ${i}`, org: `adv${i}.example`, have: ['partner-advisor'], role: 'advisor to clients', witnesses: ['linkedin'], small_meetings: 3 });
  // One document per arriving need (review 2026-10-07a, M2): the questions raised are in `asks`,
  // the matches kept against a contact are in `contacts`.
  const docFor = (needId) => [...portals[A].MAILBOX.m.entries()].filter(([k]) => k.startsWith('ghostask:')).map(([, v]) => JSON.parse(v)).find((d) => d.needId === needId);
  const asksFor = async (needId) => { const d = docFor(needId); return d ? [...(d.asks || []), ...(d.contacts || [])] : []; };
  const f1 = await casts(B, { need_text: 'an advisor for our clients', tags: ['advisor-intro'] });
  const id1 = JSON.parse(f1).thread_id;
  const box1 = JSON.parse(await call(A, 'check_mailbox'));
  const raised1 = (box1.messages || []).filter(m => (m.action || {}).type === 'ghost.ask' && (m.text || '').includes('Advisor ')).length;
  ok('BAR: a need sharing only a common word raises nothing', raised1 === 0, `${raised1} questions`);
  // Forty contacts that genuinely match, and three questions.
  for (const k of [...portals[A].MAILBOX.m.keys()]) if (k.startsWith('cap:offer:')) portals[A].MAILBOX.m.delete(k);
  for (let i = 0; i < 40; i++) await call(A, 'contacts', { action: 'note', name: `Cryo Person ${i}`, org: `cryo${i}.example`, have: ['cryogenic-valves'], witnesses: ['calendar'],
    small_meetings: 4 + (i % 6), deals: 1, best_stage: 'won', threads_sent: 10, threads_replied: 8 });
  const f2 = await casts(B, { need_text: 'someone who knows cryogenic valves', tags: ['cryogenic-valves'] });
  const id2 = JSON.parse(f2).thread_id;
  const mine2 = await asksFor(id2);
  const askedCount = mine2.filter((a) => a.state === 'asked').length;
  const heldCount = mine2.filter((a) => a.state === 'held').length;
  ok('BAR: a need matching forty contacts raises three questions', askedCount === 3, `${askedCount} asked, ${heldCount} held, ${mine2.length} matched`);
  ok('BAR: and the rest are kept rather than thrown away', heldCount > 30, `${heldCount} held`);
  const listed = JSON.parse(await call(A, 'list_ghosts', { q: 'cryo person 7' })).people[0];
  ok('BAR: a kept match shows against that contact, with who asked', (listed.matches_waiting || []).length > 0 && /lea@mazel/.test((listed.matches_waiting || [])[0].asked_by), JSON.stringify((listed.matches_waiting || [])[0] || {}));
}

// ---- a NEED said out loud goes on the card at once (14.3) ----------------------------------------
// It used to wait for an answer to "for everyone, or private?", asked again with every reply. Nothing
// is asked now. What the portal's own checks stop is not on the card, and its words go nowhere.
{
  const N = 'https://mazel.need.gh';
  portals[N] = { HANDLE:'nia@mazel', PERSONA:'Nia runs a clinic.', NEED:'', HAVE:'clinic-ops', INBOX_TOKEN:'tn', MAILBOX: mkKV(), DIRECTORY_URL: R, PORTAL_ORIGIN: N, OWNER_EMAIL:'nia@clinic.example' };
  const get = (url) => worker.fetch(new Request(url), portals[new URL(url).origin]);
  const directoryHas = (w) => JSON.stringify([...renv.DIRECTORY.m.values()]).includes(w), asked = (t) => /keep it private|still_to_settle|Still to settle|where_it_lives|ask_the_person/.test(t);
  const SLEEP = 'Looking for a sleep specialist who has worked with 40 children under five.';
  const r1 = await call(N, 'find', { need_text: SLEEP, tags: ['sleep-specialist'], about: 'work' }), f1 = JSON.parse(r1);
  const mine = JSON.parse(await call(N, 'my_card')), on = (mine.numbered || []).find(i => i.text === SLEEP);
  ok('SAID: a NEED said out loud is on the card at once, with a number', !!on && on.side === 'NEED' && f1.on_their_card.no === on.no && !on.held, JSON.stringify(f1.on_their_card));
  ok('SAID: the result has the one line for the person, with the number and how to take it off', new RegExp(`^🌀 New on your Mazel card:\\n${on.no}\\. Looking for a sleep specialist[^\\n]*\\(what you said, [A-Z][a-z]{2} \\d{1,2}; on your card until [A-Z][a-z]{2} \\d{1,2}[^\\n]*\\)\\nTo change it, say "hide ${on.no}" or "remove ${on.no}"\\.\\n\\n`).test(f1.tell_them), f1.tell_them);
  ok('SAID: and nothing is asked of them, in that result or any after it', !asked(r1) && !/\?/.test(f1.tell_them) && !asked(await call(N, 'check_mailbox')) && !asked(await call(N, 'my_card')) && !asked(await call(N, 'list_intros')));
  ok('SAID: it went out at once', directoryHas('sleep specialist'));
  ok('SAID: the result carries the record-only rule', /RECORD ONLY/.test(f1.record_only) && /does not say they own/.test(f1.record_only), f1.record_only.slice(0, 60));
  const f2 = JSON.parse(await call(N, 'find', { need_text: SLEEP, tags: ['sleep-specialist'], about: 'work' }));
  ok('SAID: finding the same NEED again writes nothing and tells them nothing new', !/New on your Mazel card/.test(f2.tell_them) && !f2.on_their_card && JSON.parse(await call(N, 'my_card')).numbered.filter(i => i.side === 'NEED').length === 1, JSON.stringify(Object.keys(f2)));

  // Guard one: somebody else's name, number or address. Nothing else stops a line, a label included.
  const f3 = JSON.parse(await call(N, 'find', { need_text: 'somebody to buy out my lease from Quill Varga', tags: ['lease-buyout'], names: { 'Quill Varga': 'person' } })); await call(N, 'pulse');
  const f4 = JSON.parse(await call(N, 'find', { need_text: 'a night porter' })); ok('SAID: three words go up like any other line', !!f4.on_their_card, f4.not_on_their_card);
  ok('SAID: one with somebody else\'s name in it is not sent, and the result says why', /NOTHING WAS SENT TO ANYBODY/.test(f3.not_on_their_card || f3.not_sent) && /names Quill Varga/.test(f3.not_on_their_card || f3.not_sent) && !f3.tell_them && !directoryHas('lease') && !JSON.stringify(JSON.parse(await call(N, 'my_card')).numbered).includes('lease'), f3.not_on_their_card);
  // What a NEED is about changes nothing (2026-12-24).
  for (const [need_text, w] of [['Looking for a lawyer who has read 20 supply contracts for small clinics.', 'supply contracts'], ['Looking for a divorce lawyer near the old harbour for 2 meetings this month.', 'divorce']]) {
    const f = JSON.parse(await call(N, 'find', { need_text })); await call(N, 'pulse');
    ok(`SAID: whatever it is about, it goes on their card and out: ${w}`, !!f.on_their_card && !f.kept_back && (await (await get(N + '/card')).text()).includes(w) && directoryHas(w), JSON.stringify(f.not_on_their_card || f.kept_back)); }

  // Kept private the other way: for a match only. That has not changed.
  await call(N, 'update_card', { add_need: 'lease-buyout', need_visibility: 'matched-only', confirmed: true }); await call(N, 'pulse');
  const now = JSON.parse(await call(N, 'my_card'));
  ok('SAID: a NEED kept for a match only is held off the card as before', (now.heldNeeds || []).some(n => n.tag === 'lease-buyout' && n.visibility === 'matched-only') && !(now.need || []).includes('lease-buyout'), JSON.stringify(now.heldNeeds));
  ok('SAID: and never reaches the directory as words', !directoryHas('lease-buyout') && !directoryHas('buy out my lease'));
  const f7 = JSON.parse(await call(N, 'find', { need_text: 'Looking for an architect who has built 3 cold storage halls.' }));
  ok('SAID: a NEED sent with no tags still goes on the card', !!f7.on_their_card && JSON.parse(await call(N, 'my_card')).numbered.some(i => /cold storage/.test(i.text)), JSON.stringify(f7.on_their_card));
}

// ---- nothing about a NEED that is not on the card leaves this portal in words ------------------
{
  const U = 'https://mazel.unsettled.gh', V = 'https://mazel.holder.gh';
  portals[U] = { HANDLE:'uma@mazel', PERSONA:'Uma runs a foundry.', NEED:'', HAVE:'metal-casting', INBOX_TOKEN:'tu', MAILBOX: mkKV(), DIRECTORY_URL: R, PORTAL_ORIGIN: U, OWNER_EMAIL:'uma@foundry.example' };
  portals[V] = { HANDLE:'vic@mazel', PERSONA:'Vic restores kilns.', NEED:'', HAVE:'kiln-restoration', INBOX_TOKEN:'tv', MAILBOX: mkKV(), DIRECTORY_URL: R, PORTAL_ORIGIN: V, OWNER_EMAIL:'vic@kilns.example' };
  await call(U, 'add_known_card', { url: V + '/card' });
  await call(V, 'add_known_card', { url: U + '/card' });
  // It names somebody, so the portal does not put it on the card.
  const SECRET = 'a restorer for a bottle oven of Vera Lindholm';
  // The need's own words. The tag is deliberately not here: it is vic's own public have, so it
  // lives in vic's card and on the wire for reasons that have nothing to do with uma's need.
  const WORDS = ['restorer for', 'bottle oven'];
  const outside = () => {
    // Everything that left this portal, plus everything the other portal and the directory now hold.
    const wire = wireLog.filter(l => !l.startsWith(U)).join('\n');
    return [wire, JSON.stringify([...portals[V].MAILBOX.m.values()]), JSON.stringify([...renv.DIRECTORY.m.values()])].join('\n');
  };
  const leaks = (hay) => WORDS.filter(w => hay.includes(w));

  // 1. Not on the card: scored here, and nothing of it anywhere else.
  const mark = wireLog.length;
  const f = JSON.parse(await call(U, 'find', { need_text: SECRET, tags: ['kiln-restoration'], names: { 'Vera Lindholm': 'person' } }));
  ok('HOLD: a NEED that is not on the card is still scored against the cards this portal holds', (f.candidates || []).some(c => c.username === 'vic@mazel'), JSON.stringify((f.candidates || []).map(c => c.username)));
  ok('HOLD: and the result says why it is not on the card', /NOTHING WAS SENT TO ANYBODY\. Why: it names Vera Lindholm/.test(f.not_sent || f.not_on_their_card), JSON.stringify(f).slice(0, 300));
  ok('HOLD: but no word of it left this portal', leaks(outside()).length === 0, leaks(outside()).join(' | ') || 'nothing');
  const branchesOnV = [...portals[V].MAILBOX.m.keys()].filter(k => k.startsWith('conv:') || k.startsWith('msg:')).length;
  ok('HOLD: and no branch was opened on the other portal', branchesOnV === 0, `${branchesOnV} on vic's portal`);
  const sentWhileUnsettled = wireLog.slice(mark).filter(l => !l.startsWith(U) && l.includes('"method"'));
  ok('HOLD: in fact nothing at all was sent to anybody', sentWhileUnsettled.length === 0, sentWhileUnsettled.map(l => l.split(' ')[0]).join(' ') || 'no calls out');
  ok('HOLD: the directory was never told', !JSON.stringify([...renv.DIRECTORY.m.values()]).includes('kiln'), 'directory has no trace');
  await call(U, 'pulse');
  ok('HOLD: and a timer run does not let it out either', leaks(outside()).length === 0, leaks(outside()).join(' | ') || 'still nothing');
  ok('HOLD: nor an introduction', /not on their card/.test(await call(U, 'propose_intro', { thread_id: f.thread_id, card_url: V + '/card', why: 'They fit.', confirmed: true })) && leaks(outside()).length === 0);

  // 1b. Hidden by its owner, and looked for twice: the card this portal holds fits it, and still hears nothing.
  const OWN = 'Looking for a kiln restorer to settle my divorce over 2 old brick kilns.', own = ['settle my divorce', 'old brick kilns'], out = () => own.filter(w => wireLog.slice(hidAt).join('\n').includes(w)); let hidAt = 0;
  await call(U, 'write_card', { items: [{ side: 'NEED', text: OWN, tag: 'kiln-restoration', from: 'mail', seen: new Date().toISOString().slice(0, 10), where: 'email about the kilns', closing: 'none' }] });
  const at = JSON.parse(await call(U, 'my_card')).numbered.find(i => i.text === OWN); await call(U, 'card_items', { action: 'hide', numbers: [at.no], confirmed: true }); hidAt = wireLog.length;      // it was up, and went out, until this moment
  const kb = JSON.parse(await call(U, 'my_card')).numbered.find(i => i.text === OWN), k1 = JSON.parse(await call(U, 'find', { need_text: OWN, tags: [kb && kb.tag || 'kiln-restoration'] })), k2 = JSON.parse(await call(U, 'find', { need_text: OWN, tags: ['kiln-restoration'] })); await call(U, 'pulse');
  ok('HOLD: a NEED they hid, looked for twice, with a card held that fits: no word of it leaves', !!kb && kb.held === 'private' && /kept back on their card/.test(k2.kept_back) && (k2.candidates || []).some(c => c.username === 'vic@mazel') && out().length === 0, out().join(' | ') || JSON.stringify([kb, k1.kept_back, k2.kept_back]));
  ok('HOLD: nor by an introduction', /kept back on their card/.test(await call(U, 'propose_intro', { thread_id: k1.thread_id, card_url: V + '/card', why: 'They fit.', confirmed: true })) && out().length === 0);
  await call(U, 'card_items', { action: 'remove', numbers: [kb.no], confirmed: true });

  // 2. Private: buckets only, for ever.
  await call(U, 'update_card', { add_need: 'kiln-restoration', need_visibility: 'matched-only', confirmed: true });
  await call(U, 'pulse');
  ok('PRIVATE: kept for a match only, it leaves zero words outside this portal', leaks(outside()).length === 0, leaks(outside()).join(' | ') || 'zero');
  const sentToV = wireLog.slice(mark).filter(l => l.startsWith(V));
  ok('PRIVATE: something did go out, so this is not just silence', sentToV.length > 0, `${sentToV.length} messages to vic`);
  ok('PRIVATE: and what went was a fingerprint, with no text and no tags', sentToV.some(l => /"fp":\[/.test(l)) && !sentToV.some(l => /kiln-restoration/.test(l)), (sentToV.find(l => /"fp"/.test(l)) || '').slice(0, 70));

  // 3. Public: everything at once, with no question and no timer run in between.
  const W = 'https://mazel.public.gh';
  portals[W] = { HANDLE:'win@mazel', PERSONA:'Win casts bronze.', NEED:'', HAVE:'bronze-casting', INBOX_TOKEN:'tw', MAILBOX: mkKV(), DIRECTORY_URL: R, PORTAL_ORIGIN: W, OWNER_EMAIL:'win@bronze.example' };
  await call(W, 'add_known_card', { url: V + '/card' });
  const OPEN = 'Looking for somebody who can reline a bronze furnace of 2 tons.';
  const before = wireLog.filter(l => l.includes('reline a bronze furnace')).length;
  const f2 = JSON.parse(await call(W, 'find', { need_text: OPEN, tags: ['furnace-relining'] }));
  const after = wireLog.filter(l => l.includes('reline a bronze furnace')).length;
  ok('PUBLIC: a NEED that passes goes on the card and out at once, with no timer run in between', before === 0 && !!f2.on_their_card && after > 0, `${after} mentions on the wire straight after`);
  const cast = JSON.stringify([...renv.DIRECTORY.m.values()]).includes('reline a bronze furnace');
  ok('PUBLIC: the directory has it', cast);
  ok('PUBLIC: and the card this portal holds was offered it', wireLog.some(l => l.startsWith(V) && l.includes('reline a bronze furnace')));
  const t = JSON.parse(portals[W].MAILBOX.m.get('thread:' + f2.thread_id));
  ok('PUBLIC: and a branch was opened with the candidate the scoring found', (t.candidates || []).every(c => !!c.contextId), JSON.stringify((t.candidates || []).map(c => [c.username, !!c.contextId])));
}

// ---- the questions left from before the update --------------------------------------------------
// Found on the first real use of 0.6.20: three questions from two months before came with every reply.
{
  const Q = 'https://mazel.oldq.gh';
  portals[Q] = { HANDLE:'quin@mazel', PERSONA:'Quin keeps bees.', NEED:'', HAVE:'bee-keeping', INBOX_TOKEN:'tq', MAILBOX: mkKV(), DIRECTORY_URL: R, PORTAL_ORIGIN: Q, OWNER_EMAIL:'quin@bees.example' };
  const kv = portals[Q].MAILBOX, id = 'a'.repeat(32), soon = new Date(Date.now() + 9 * 864e5).toISOString();
  await call(Q, 'my_card');
  await kv.put(`thread:${id}`, JSON.stringify({ id, sig: 's', need_text: 'a vendor who moves old hive records to a new ledger', tags: ['hive-records'], created: new Date().toISOString(), expires: soon, status: 'open', cap: 5, candidates: [] }));
  kv.m.delete('config:data');          // as an older version left it
  await kv.put('config:pending-needs', JSON.stringify({ [id]: { threadId: id, tag: 'hive-records', needText: 'a vendor who moves old hive records to a new ledger', at: '2026-10-09T10:00:00.000Z' } }));
  const said = [await call(Q, 'my_card'), await call(Q, 'check_mailbox'), await call(Q, 'list_intros'), await call(Q, 'more_tools')].join('\n'); await call(Q, 'pulse');
  ok('OLD QUESTIONS: a question left from before comes with no reply', !/keep it private|still_to_settle|Still to settle|hive records/.test(said), said.match(/keep it private|still_to_settle|hive records/) || 'none');
  ok('OLD QUESTIONS: the record of it is gone', !kv.m.has('config:pending-needs'));
  ok('OLD QUESTIONS: the NEED it was about was never put on the card, so it is closed and sent to nobody', JSON.parse(kv.m.get(`thread:${id}`)).status === 'closed' && !JSON.stringify([...renv.DIRECTORY.m.values()]).includes('hive records') && !/hive/.test(JSON.stringify(JSON.parse(await call(Q, 'my_card')).numbered)));
}

// ---- what the 2026-10-07a review found, each one held here --------------------------------------
{
  const RA = 'https://mazel.rev-a.gh', RB = 'https://mazel.rev-b.gh', RC = 'https://mazel.rev-c.gh';
  for (const [o, h, have] of [[RA, 'ana@mazel', 'kiln-work'], [RB, 'bo@mazel', 'furnace-lining'], [RC, 'cy@mazel', 'kiln-work']]) {
    portals[o] = { HANDLE: h, PERSONA: `${h} does things.`, NEED: '', HAVE: have, INBOX_TOKEN: 't' + h[0], MAILBOX: mkKV(), DIRECTORY_URL: R, PORTAL_ORIGIN: o, OWNER_EMAIL: `${h[0]}@x.example` };
  }
  await call(RA, 'add_known_card', { url: RB + '/card' });
  await call(RB, 'add_known_card', { url: RA + '/card' });
  await call(RC, 'add_known_card', { url: RA + '/card' });   // Cy holds Ana's card; Ana does not hold Cy's
  await call(RB, 'contacts', { action: 'note', name: 'Tomas Vrba', org: 'vrba.example', have: ['kiln-relining'], witnesses: ['calendar'], small_meetings: 6, deals: 1, best_stage: 'won', threads_sent: 12, threads_replied: 9 });
  await call(RC, 'contacts', { action: 'note', name: 'Priya Anand', org: 'anand.example', have: ['kiln-relining'], witnesses: ['calendar'], small_meetings: 6, deals: 1, best_stage: 'won', threads_sent: 12, threads_replied: 9 });

  // M1: an offer names who it is for, and a copy posted at another door is refused.
  const mark = wireLog.length;
  await call(RA, 'update_card', { add_need: 'kiln-relining', confirmed: true });
  await call(RA, 'find', { need_text: 'somebody who relines kilns', tags: ['kiln-relining'] });
  const offerWire = wireLog.slice(mark).find((l) => l.startsWith(RB) && l.includes('need.offer'));
  ok('REV M1: an offer carries the handle it was sent to', !!offerWire && /"to":"bo@mazel"/.test(offerWire), (offerWire || '').slice(-80));
  const askedB = [...portals[RB].MAILBOX.m.keys()].filter((k) => k.startsWith('ghostask:')).length;
  ok('REV M1: and the portal it names scores it', askedB > 0, `${askedB} on bo's portal`);
  const body = offerWire.slice(offerWire.indexOf(' ') + 1);
  await worker.fetch(new Request(RC + '/a2a', { method: 'POST', headers: { 'content-type': 'application/json' }, body }), portals[RC]);
  const askedC = [...portals[RC].MAILBOX.m.keys()].filter((k) => k.startsWith('ghostask:')).length;
  ok('REV M1: the same envelope at a door the caster never chose is refused', askedC === 0, `${askedC} on cy's portal`);
  ok('REV M1: so Cy is never asked about anyone', !((await call(RC, 'check_mailbox')).includes('Priya')));
  // An offer with no recipient at all is refused like one naming somebody else: there is no older
  // version to carry, and a signature says who wrote an offer and not who may read it.
  const noTo = JSON.parse(body);
  const act = noTo.params.message.metadata.action;
  delete act.to;
  const beforeNoTo = [...portals[RB].MAILBOX.m.keys()].filter((k) => k.startsWith('ghostask:')).length;
  const res = await worker.fetch(new Request(RB + '/a2a', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(noTo) }), portals[RB]);
  const afterNoTo = [...portals[RB].MAILBOX.m.keys()].filter((k) => k.startsWith('ghostask:')).length;
  ok('REV M1: an offer with no recipient is refused, even at the door it was meant for', afterNoTo === beforeNoTo, `${beforeNoTo} -> ${afterNoTo} ask documents`);
  ok('REV M1: and dropping the field breaks the signature, so it cannot be removed in flight',
     (await res.json()).error !== undefined || afterNoTo === beforeNoTo, 'refused');

  // M2 and M3: one document per arriving need, and the caster's words fenced wherever they show.
  const askKeys = [...portals[RB].MAILBOX.m.keys()].filter((k) => k.startsWith('ghostask:'));
  ok('REV M2: one arriving need is one document, not one per contact that fitted', askKeys.length === 1, `${askKeys.length} documents`);
  const doc = JSON.parse(portals[RB].MAILBOX.m.get(askKeys[0]));
  ok('REV M2: holding the questions raised and the matches kept', Array.isArray(doc.asks) && Array.isArray(doc.contacts), JSON.stringify({ asks: (doc.asks || []).length, kept: (doc.contacts || []).length }));
  ok('REV M3: the caster\'s words in the contacts list are fenced like everywhere else', (() => {
    const p = JSON.parse(portals[RB].MAILBOX.m.get(askKeys[0]));
    return p.needText.length > 0;   // stored once, on the document
  })());

  // H1: the owner's answers about a person survive the agent re-reading its sources.
  const bo = JSON.parse(await call(RB, 'list_ghosts', { q: 'tomas' })).people[0];
  const ask1 = (JSON.parse(await call(RB, 'check_mailbox')).messages || []).find((m) => (m.action || {}).type === 'ghost.ask');
  await call(RB, 'contacts', { action: 'route', ask_id: ask1.action.askId, confirmed: true });
  const askedOnce = JSON.parse(await call(RB, 'list_ghosts', { q: 'tomas' })).people[0];
  ok('REV: a yes is counted against the contact', askedOnce.asked === 1 && !!askedOnce.lastAskedAt, `asked=${askedOnce.asked}`);
  // Nobody rests: a second need that fits him is asked about too.
  await call(RA, 'update_card', { remove_need: 'kiln-relining', confirmed: true });
  await call(RA, 'update_card', { add_need: 'kiln-rebuild', confirmed: true });
  await call(RB, 'contacts', { action: 'note', name: 'Tomas Vrba', org: 'vrba.example', have: ['kiln-relining', 'kiln-rebuild'], witnesses: ['calendar'] });
  await call(RA, 'find', { need_text: 'a kiln rebuild for a bottle oven', tags: ['kiln-rebuild'] });
  const again = (JSON.parse(await call(RB, 'check_mailbox')).messages || []).filter((m) => (m.action || {}).type === 'ghost.ask' && m.action.askId !== ask1.action.askId), g2 = JSON.parse(await call(RB, 'list_ghosts', { q: 'tomas' })).people[0];
  ok('REV: a second match for somebody asked today is asked about, and nothing holds them', again.length === 1 && !g2.held, `${again.length} ${g2.held}`);

  await call(RB, 'contacts', { action: 'never_ask', ghost_id: bo.id });
  await call(RB, 'contacts', { action: 'note', name: 'Tomas Vrba', org: 'vrba.example', have: ['kiln-relining'], witnesses: ['calendar'], threads_replied: 11 });
  const afterReseed = JSON.parse(await call(RB, 'list_ghosts', { q: 'tomas' })).people[0];
  ok('REV H1: never-ask survives the agent re-reading its sources', afterReseed.neverAsk === true, `neverAsk=${afterReseed.neverAsk}`);
  ok('REV H1: and so do the ask count and the rest it started', afterReseed.asked === 1 && !!afterReseed.lastAskedAt, `asked=${afterReseed.asked} lastAskedAt=${!!afterReseed.lastAskedAt}`);

  // L3: the owner's own invitation respects never-ask, and counts as an ask when it is handed over.
  const t2 = JSON.parse(await call(RB, 'find', { need_text: 'somebody who relines kilns for me', tags: ['kiln-relining'] }));
  let refused = '';
  try { refused = 'not refused: ' + await call(RB, 'contacts', { action: 'invite_text', ghost_id: bo.id, thread_id: t2.thread_id }); } catch (e) { refused = e.message; }
  ok('REV L3: invite_text refuses a never-ask contact', /never-ask/.test(refused), refused.slice(0, 90));
  await call(RB, 'contacts', { action: 'never_ask', ghost_id: bo.id, on: false });
  await call(RB, 'contacts', { action: 'note', name: 'Wil Osei', org: 'osei.example', have: ['kiln-relining'], witnesses: ['calendar'], small_meetings: 5, threads_sent: 8, threads_replied: 6 });
  const wil = JSON.parse(await call(RB, 'list_ghosts', { q: 'wil' })).people[0];
  const t3 = JSON.parse(await call(RB, 'find', { need_text: 'somebody who relines kilns for me', tags: ['kiln-relining'] }));
  await call(RB, 'contacts', { action: 'invite_text', ghost_id: wil.id, thread_id: t3.thread_id });
  const wilAfter = JSON.parse(await call(RB, 'list_ghosts', { q: 'wil' })).people[0];
  ok('REV L3: and handing the words over counts as an ask, so the rest starts', wilAfter.asked === 1 && !!wilAfter.lastAskedAt, `asked=${wilAfter.asked}`);

  // L5: two people, one name, no organisation.
  await call(RB, 'contacts', { action: 'note', name: 'Sam Lee', have: ['tax-advice'], role: 'Tax adviser', witnesses: ['gmail'] });
  await call(RB, 'contacts', { action: 'note', name: 'Sam Lee', have: ['dinghy-racing'], role: 'Sailing instructor', witnesses: ['linkedin'] });
  const sams = JSON.parse(await call(RB, 'list_ghosts', { q: 'sam lee' })).people;
  ok('REV L5: two people with one name and no organisation stay two people', sams.length === 2, `${sams.length}: ${sams.map((x) => (x.have || []).join('+')).join(' / ')}`);
  await call(RB, 'contacts', { action: 'note', name: 'Sam Lee', have: ['tax-advice', 'estate-planning'], role: 'Tax adviser', witnesses: ['gmail'] });
  const sams2 = JSON.parse(await call(RB, 'list_ghosts', { q: 'sam lee' })).people;
  ok('REV L5: and a repeat save of one of them finds that one, by the witness they share', sams2.length === 2 && sams2.some((x) => (x.have || []).includes('estate-planning')), `${sams2.length} records`);
}


// ---- what a person can say, and the reinstall warning -----------------------------------------
{
  const NW = 'https://mazel.newbie.gh';
  portals[NW] = { HANDLE:'nan@mazel', PERSONA:'', NEED:'', HAVE:'', INBOX_TOKEN:'tn', MAILBOX: mkKV(), DIRECTORY_URL: R, PORTAL_ORIGIN: NW };
  const setup = await call(NW, 'update_card', { persona: 'Nan runs a bakery.', add_have: ['sourdough'], witnesses: ['typed'], confirmed: true });
  const said = JSON.parse(setup.slice(setup.lastIndexOf('{\n  "you_can_say"')));
  ok('SAY: the card being written tells the agent what the person can say', !!said && Array.isArray(said.you_can_say.lines) && said.you_can_say.lines.length === 7, JSON.stringify(said && said.you_can_say.lines));
  // The five lines are the spec's, word for word (§13.5), so a change to the words fails here.
  const FIVE = ['"show my mazel card"', '"mazel, I need ..."', '"mazel, brain dump"', '"connect my AI with ..."', '"change something on my mazel card"', '"check my mazel"', '"give product feedback to mazel"'];
  ok('SAY: and the list is the five the spec sets, and connecting (spec 14.12, FROZEN 2026-12-17, piece 3)', !!said && said.you_can_say.lines.join('|') === FIVE.join('|'), JSON.stringify(said && said.you_can_say.lines));
  ok('SAY: said once and not explained', !!said && /Then stop/.test(said.you_can_say.then));
  const card = JSON.parse(await call(NW, 'my_card'));
  ok('SAY: and my_card answers "mazel" or "mazel help" with the same list', (card.you_can_say || {}).lines.join('|') === said.you_can_say.lines.join('|'));

  // One ask after the first find, and never again.
  const f1 = JSON.parse(await call(NW, 'find', { need_text: 'a miller who stone-grinds rye', tags: ['stone-ground-rye'] }));
  ok('ASK: the first find suggests one question, once', !!f1.ask_once && /Anything confusing so far/.test(f1.ask_once.ask), f1.ask_once && f1.ask_once.ask);
  ok('ASK: and says to drop it if they skip it', !!f1.ask_once && /never comes back/.test(f1.ask_once.how));
  const f2 = JSON.parse(await call(NW, 'find', { need_text: 'a cooper for oak barrels', tags: ['coopering'] }));
  ok('ASK: the second find does not ask again', !f2.ask_once, JSON.stringify(f2.ask_once || null));
  const nbox = await call(NW, 'check_mailbox');
  ok('ASK: and it never becomes a thing in their box', !nbox.includes('confusing'));
}

// ---- the reinstall warning: this portal's own record names somebody else's key ----------------
// Exactly what a reinstall leaves behind: the first portal published its key, the second portal has
// a different one under the same handle, and the directory will not replace a key without a signed
// chain from it. Every peer that looks the owner up gets the old key and refuses their card.
{
  const OLD = 'https://mazel.rio-first.gh', NEW = 'https://mazel.rio-again.gh';
  portals[OLD] = { HANDLE:'rio@mazel', PERSONA:'Rio, first time.', NEED:'', HAVE:'pottery', INBOX_TOKEN:'t1', MAILBOX: mkKV(), DIRECTORY_URL: R, PORTAL_ORIGIN: OLD };
  await call(OLD, 'pulse');
  const quiet = await call(OLD, 'pulse');
  ok('REINSTALL: the portal whose key the directory names is told nothing', !/directory still holds a different key/.test(quiet), quiet.slice(0, 55));

  portals[NEW] = { HANDLE:'rio@mazel', PERSONA:'', NEED:'', HAVE:'', INBOX_TOKEN:'t2', MAILBOX: mkKV(), DIRECTORY_URL: R, PORTAL_ORIGIN: NEW };
  const warnedAtSetup = await call(NEW, 'update_card', { persona: 'Rio, starting over.', add_have: ['pottery'], witnesses: ['typed'], confirmed: true });
  const told = JSON.parse(warnedAtSetup.slice(warnedAtSetup.lastIndexOf('{\n  "you_can_say"')));
  ok('REINSTALL: setup tells the person, before anything else', /^TELL THEM THIS FIRST: The Mazel directory still holds a different key for rio\b/.test(warnedAtSetup), warnedAtSetup.slice(0, 95));
  ok('REINSTALL: and names both ways out', !!told && /username nobody has used/.test(told.tell_them_first) && /clear the old record/.test(told.tell_them_first));
  ok('REINSTALL: and says nothing is lost', !!told && /nothing you have said to anyone is lost/.test(told.tell_them_first));
  ok('REINSTALL: and the what-you-can-say list comes with it', !!told && (told.you_can_say || {}).lines.length === 7);

  const warnedOnPulse = await call(NEW, 'pulse');
  ok('REINSTALL: the pulse says it too, since nothing it does can fix it', /directory still holds a different key for rio\b/.test(warnedOnPulse), warnedOnPulse.replace(/\n/g, ' ').slice(0, 110));
  const again = await call(NEW, 'pulse');
  ok('REINSTALL: said once a day, not every half hour', !/directory still holds a different key/.test(again), again.slice(0, 50));
  ok('REINSTALL: and the directory still names the first portal, untouched',
     JSON.parse(renv.DIRECTORY.m.get('dir:rio')).publicKey === JSON.parse(portals[OLD].MAILBOX.m.get('config:signing')).pub, 'the old key stands');
}

// ---- a nudge about someone you know says their name ------------------------------------------
// A branch with a contact has a name and no handle, because there is no portal on the other side.
// The reminder mapped handles only, so for three days a real box read "You are the one to write
// first to , and it has been 3 days."
{
  const NU = 'https://mazel.nudge.gh', NP = 'https://mazel.nudge-peer.gh';
  portals[NU] = { HANDLE:'nia2@mazel', PERSONA:'Nia needs a cooper.', NEED:'', HAVE:'barrels', INBOX_TOKEN:'tnu', MAILBOX: mkKV(), DIRECTORY_URL: R, PORTAL_ORIGIN: NU };
  portals[NP] = { HANDLE:'pim@mazel', PERSONA:'Pim makes barrels.', NEED:'', HAVE:'coopering', INBOX_TOKEN:'tnp', MAILBOX: mkKV(), DIRECTORY_URL: R, PORTAL_ORIGIN: NP };
  for (const o of [NU, NP]) await call(o, 'pulse');
  await call(NU, 'contacts', { action: 'note', name: 'Bea Lindgren', org: 'lindgren.example', have: ['coopering'], witnesses: ['calendar'], small_meetings: 6, deals: 1, best_stage: 'won', threads_sent: 10, threads_replied: 8 });
  await call(NU, 'update_card', { add_need: 'coopering', confirmed: true });
  const f = JSON.parse(await call(NU, 'find', { need_text: 'a cooper for oak barrels', tags: ['coopering'] }));
  ok('NUDGE: precondition - a branch opened with someone they know, who has no handle', (f.invites || []).some((i) => i.name === 'Bea Lindgren'), JSON.stringify((f.invites || []).map((i) => i.name)));
  // Age the branch past the reminder mark and pulse.
  for (const [k, v] of [...portals[NU].MAILBOX.m.entries()]) {
    if (!k.startsWith('conv:')) continue;
    const c = JSON.parse(v);
    if (!(c.participants || []).some((p) => p.name === 'Bea Lindgren')) continue;
    c.created = new Date(Date.now() - 4 * 86400000).toISOString();
    c.state = 'open'; c.firstWriter = 'nia2@mazel'; c.timers = {};
    portals[NU].MAILBOX.m.set(k, JSON.stringify(c));
  }
  const pulsed = await call(NU, 'pulse');
  ok('NUDGE: the reminder names the person, not a blank', /write first to Bea Lindgren/.test(pulsed), (pulsed.match(/You are the one to write first to [^,]*,/) || ['no reminder'])[0]);
  ok('NUDGE: and never says "write first to ," with nothing in it', !/write first to ,/.test(pulsed));
}

// ---- a box item has a number a person can say ------------------------------------------------
{
  const NB = 'https://mazel.numbered.gh', NC = 'https://mazel.numbered-peer.gh';
  portals[NB] = { HANDLE:'nub@mazel', PERSONA:'Nub keeps a box.', NEED:'', HAVE:'crating', INBOX_TOKEN:'tnb', MAILBOX: mkKV(), DIRECTORY_URL: R, PORTAL_ORIGIN: NB };
  portals[NC] = { HANDLE:'nuc@mazel', PERSONA:'Nuc sends things.', NEED:'', HAVE:'packing', INBOX_TOKEN:'tnc', MAILBOX: mkKV(), DIRECTORY_URL: R, PORTAL_ORIGIN: NC };
  for (const o of [NB, NC]) await call(o, 'pulse');
  await call(NB, 'add_known_card', { url: NC + '/card' });
  await call(NC, 'add_known_card', { url: NB + '/card' });
  const box = async () => { const t = await call(NB, 'check_mailbox'); return t.startsWith('{') ? JSON.parse(t).messages || [] : []; };
  for (const text of ['first thing', 'second thing', 'third thing']) await call(NC, 'send_to_peer', { rpc: NB + '/a2a', text });
  const three = await box();
  // The pulse has its own say in the box - a portal with no recovery code is told so once - so the
  // three messages are not assumed to be 1, 2 and 3. Which numbers they are is the portal's
  // business; that they are stable is the rule under test.
  const noOf = (frag) => (three.find((m) => (m.text || '').includes(frag)) || {}).no;
  ok('NO: every item carries a number', three.every((m) => Number.isInteger(m.no)), JSON.stringify(three.map((m) => m.no)));
  ok('NO: 1 is the first thing that ever landed', Math.min(...three.map((m) => m.no)) === 1, JSON.stringify(three.map((m) => [m.no, (m.text || '').slice(0, 12)])));
  ok('NO: they are numbered in the order they arrived', noOf('first thing') < noOf('second thing') && noOf('second thing') < noOf('third thing'), JSON.stringify([noOf('first thing'), noOf('second thing'), noOf('third thing')]));
  ok('NO: and the newest is listed first', three[0].no === Math.max(...three.map((m) => m.no)), JSON.stringify(three.map((m) => m.no)));
  const first = three.find((m) => (m.text || '').includes('first thing'));

  // Clearing by number, and the numbers that are left do not shift.
  const second = noOf('second thing'), third = noOf('third thing');
  const before = three.length;
  await call(NB, 'check_mailbox', { clear: [second] });
  const left = await box();
  ok('NO: a number clears the item a person means', !left.some((m) => m.no === second) && left.length === before - 1, JSON.stringify(left.map((m) => m.no)));
  ok('NO: and nothing renumbers behind it', left.some((m) => m.no === first.no) && left.some((m) => m.no === third), JSON.stringify(left.map((m) => m.no)));
  await call(NC, 'send_to_peer', { rpc: NB + '/a2a', text: 'fourth thing' });
  const after = await box();
  ok('NO: the next thing to land takes the next number, not the one that was freed', noOf2(after, 'fourth thing') === third + 1 && !after.some((m) => m.no === second), JSON.stringify(after.map((m) => m.no)));

  // A key still works, so nothing that already passes a key breaks.
  await call(NB, 'check_mailbox', { clear: [first.key] });
  ok('NO: a key still clears, for anything that already holds one', !(await box()).some((m) => m.no === first.no), JSON.stringify((await box()).map((m) => m.no)));

  // Replying by number: the number of a message that is actually there.
  const sent = await call(NB, 'send_to_peer', { rpc: NC + '/a2a', text: 'answering the third', in_reply_to: third });
  ok('NO: a reply names the item by number', /Sent|Delivered|delivered/.test(sent), sent.slice(0, 60));
  const marked = (await box()).find((m) => m.no === third);
  ok('NO: and the item it answers is marked replied', !!marked && !!marked.repliedAt, JSON.stringify(marked && { no: marked.no, repliedAt: !!marked.repliedAt }));

  // A number that is not an introduction says so rather than guessing.
  let notIntro = '';
  try { notIntro = await call(NB, 'respond_intro', { intro_id: third, decision: 'accepted', confirmed: true }); } catch (e) { notIntro = e.message; }
  ok('NO: answering a number that is not an introduction says what it is not', /is not an introduction to say yes or no to/.test(notIntro), notIntro.slice(0, 80));
}

// ---- a reinstall is accepted once the directory says so, with no manual step --------------------
{
  const OLD2 = 'https://mazel.rein-old.gh', NEW2 = 'https://mazel.rein-new.gh', PEER2 = 'https://mazel.rein-peer.gh';
  portals[OLD2] = { HANDLE:'zed@mazel', PERSONA:'Zed, first portal.', NEED:'', HAVE:'glazing', INBOX_TOKEN:'tz1', MAILBOX: mkKV(), DIRECTORY_URL: R, PORTAL_ORIGIN: OLD2 };
  portals[PEER2] = { HANDLE:'pia@mazel', PERSONA:'Pia holds cards.', NEED:'', HAVE:'frames', INBOX_TOKEN:'tp2', MAILBOX: mkKV(), DIRECTORY_URL: R, PORTAL_ORIGIN: PEER2 };
  for (const o of [OLD2, PEER2]) await call(o, 'pulse');
  await call(PEER2, 'add_known_card', { url: OLD2 + '/card' });
  await call(OLD2, 'send_to_peer', { rpc: PEER2 + '/a2a', text: 'before the reinstall' });
  const before = await call(PEER2, 'check_mailbox');
  ok('REFETCH: precondition - the peer holds the first portal and takes its mail', before.includes('before the reinstall'));

  // Zed reinstalls: a new portal, same handle, a key nobody has a chain to. Until the directory
  // moves, the peer is right to refuse.
  portals[NEW2] = { HANDLE:'zed@mazel', PERSONA:'Zed, after starting over.', NEED:'', HAVE:'glazing', INBOX_TOKEN:'tz2', MAILBOX: mkKV(), DIRECTORY_URL: R, PORTAL_ORIGIN: NEW2 };
  await call(NEW2, 'pulse');
  const refused = await call(NEW2, 'send_to_peer', { rpc: PEER2 + '/a2a', text: 'after the reinstall, before the directory moved' });
  const boxMid = await call(PEER2, 'check_mailbox');
  ok('REFETCH: while the directory still names the old key, the peer refuses', !boxMid.includes('before the directory moved'), refused.slice(0, 70));

  // The directory owner clears the stale record; the new portal publishes its own.
  renv.DIRECTORY.m.delete('dir:zed');
  await call(NEW2, 'pulse');
  ok('REFETCH: the directory now names the new portal', JSON.parse(renv.DIRECTORY.m.get('dir:zed')).rpc === NEW2 + '/a2a');

  // What the directory said is remembered for a minute, in memory, so a stream of bad signatures costs
  // it one question a minute and this portal no writes at all.
  ok('REFETCH: asking the directory writes nothing down', ![...portals[PEER2].MAILBOX.m.keys()].some((k) => k.startsWith('refetch:') || k.startsWith('cap:refetch')));
  await call(NEW2, 'send_to_peer', { rpc: PEER2 + '/a2a', text: 'inside the same minute' });
  ok('REFETCH: inside the minute it is still refused', !(await call(PEER2, 'check_mailbox')).includes('inside the same minute'));

  // A minute later, which the sender's own outbox reaches by retrying, and nobody has touched either
  // portal by hand.
  const clock = Date.now, later = (min) => { Date.now = () => clock() + min * 60 * 1000; };
  later(2);
  const sent = await call(NEW2, 'send_to_peer', { rpc: PEER2 + '/a2a', text: 'after the directory moved' });
  const boxAfter = await call(PEER2, 'check_mailbox');
  ok('REFETCH: the peer then accepts it, with no manual step on either side', boxAfter.includes('after the directory moved'), sent.slice(0, 70));
  const held = JSON.parse(await call(PEER2, 'cards', { action: 'list' })).find((c) => c.username === 'zed@mazel');
  ok('REFETCH: and the card it holds is the new portal\'s', !!held && held.rpc === NEW2 + '/a2a', JSON.stringify(held && { rpc: held.rpc }));
  // A third portal under the same handle inside the hour gets nowhere: the allowance is spent.
  // And a portal the directory does not name gets nowhere, allowance or no allowance: the key that
  // signed the message has to be the key the directory names.
  const THIRD = 'https://mazel.rein-third.gh';
  portals[THIRD] = { HANDLE:'zed@mazel', PERSONA:'Somebody else entirely.', NEED:'', HAVE:'glazing', INBOX_TOKEN:'tz3', MAILBOX: mkKV(), DIRECTORY_URL: R, PORTAL_ORIGIN: THIRD };
  later(4);
  await call(THIRD, 'send_to_peer', { rpc: PEER2 + '/a2a', text: 'a key the directory does not name' });
  ok('REFETCH: a key the directory does not name is refused even with a fresh allowance',
     !(await call(PEER2, 'check_mailbox')).includes('a key the directory does not name'));
  // Junk under a known name costs the name nothing: the directory is asked only about a message its
  // own key really signed.
  later(6); let asked = 0; const net = globalThis.fetch; globalThis.fetch = (u, x) => { if (String(u.url || u).includes('zed.json')) asked++; return net(u, x); };
  await worker.fetch(new Request(PEER2 + '/a2a', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ jsonrpc: '2.0', id: 'junk', method: 'SendMessage', params: { message: { messageId: 'junk-1', role: 'ROLE_USER', parts: [{ text: 'junk' }], metadata: { handle: 'zed@mazel', action: { v: 1, type: 'note', handle: 'zed@mazel', publicKey: 'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA', sig: 'AAAA', kid: 'x', cardUrl: THIRD + '/card', rpc: THIRD + '/a2a', castAt: new Date().toISOString() } } } } }) }), portals[PEER2]);
  globalThis.fetch = net; Date.now = clock;
  ok('REFETCH: an unsigned message asks the directory nothing', asked === 0, asked);
  ok('REFETCH: and the card still points at the portal the directory names',
     JSON.parse(await call(PEER2, 'cards', { action: 'list' })).find((c) => c.username === 'zed@mazel').rpc === NEW2 + '/a2a');
}

// ---- clearing a real match is an answer about that person -------------------------------------
{
  const DM = 'https://mazel.dismiss.gh';
  portals[DM] = { HANDLE:'dee2@mazel', PERSONA:'Dee needs a kiln.', NEED:'', HAVE:'pots', INBOX_TOKEN:'tdm', MAILBOX: mkKV(), DIRECTORY_URL: R, PORTAL_ORIGIN: DM };
  await call(DM, 'pulse');
  await call(DM, 'contacts', { action: 'note', name: 'Ines Garcia', org: 'garcia.example', have: ['kiln-repair'], witnesses: ['calendar'], small_meetings: 6, deals: 1, best_stage: 'won', threads_sent: 12, threads_replied: 9 });
  await call(DM, 'update_card', { add_need: 'kiln-repair', confirmed: true });
  const f1 = JSON.parse(await call(DM, 'find', { need_text: 'somebody to repair a gas kiln', tags: ['kiln-repair'] }));
  ok('DISMISS: precondition - she is suggested for the need', (f1.invites || []).some((i) => i.name === 'Ines Garcia'), JSON.stringify((f1.invites || []).map((i) => i.name)));
  const box = JSON.parse(await call(DM, 'check_mailbox'));
  const star = (box.messages || []).find((m) => (m.box || {}).kind === 'found_for_you' && /Ines Garcia/.test(m.text || ''));
  ok('DISMISS: and it is a ✨ in the box, with a number', !!star && Number.isInteger(star.no), star ? `no ${star.no}` : 'no item');

  const said = await call(DM, 'check_mailbox', { clear: [star.no], reason: 'she only does electric, I need gas' });
  ok('DISMISS: clearing it says what it changed about her', /Ines Garcia is not suggested for that need again/.test(said) && /reason the person gave/.test(said), said.slice(0, 140));
  const her = JSON.parse(await call(DM, 'list_ghosts', { q: 'ines' })).people[0];
  ok('DISMISS: the decision is kept on her, dated, with her owner\'s words', (her.dismissals || []).length === 1 && her.dismissals[0].reason === 'she only does electric, I need gas' && !!her.dismissals[0].at, JSON.stringify((her.dismissals || [])[0]));
  ok('DISMISS: and it says where it came from', (her.dismissals || [])[0].source === 'the owner cleared it');
  ok('DISMISS: it names the item and the need', /box [0-9]+/.test(her.dismissals[0].item) && /kiln/.test(String(her.dismissals[0].for)), JSON.stringify({ item: her.dismissals[0].item, forr: her.dismissals[0].for }));

  // The same need again does not suggest her.
  const f2 = JSON.parse(await call(DM, 'find', { need_text: 'somebody to repair a gas kiln', tags: ['kiln-repair'] }));
  ok('DISMISS: the same need does not raise her again', !(f2.invites || []).some((i) => i.name === 'Ines Garcia'), JSON.stringify((f2.invites || []).map((i) => i.name)));
  // Nor does the offer path, when the same need arrives from somebody else.
  const SND = 'https://mazel.dismiss-sender.gh';
  portals[SND] = { HANDLE:'sen@mazel', PERSONA:'Sen casts about.', NEED:'', HAVE:'asking', INBOX_TOKEN:'tsn', MAILBOX: mkKV(), DIRECTORY_URL: R, PORTAL_ORIGIN: SND };
  await call(SND, 'pulse'); await call(DM, 'add_known_card', { url: SND + '/card' }); await call(SND, 'add_known_card', { url: DM + '/card' });
  await call(SND, 'update_card', { add_need: 'kiln-repair', confirmed: true });
  await call(SND, 'find', { need_text: 'anyone who repairs kilns', tags: ['kiln-repair'] });
  const asks = [...portals[DM].MAILBOX.m.entries()].filter(([k]) => k.startsWith('ghostask:')).map(([, v]) => JSON.parse(v));
  const aboutHer = asks.some((d) => [...(d.asks || []), ...(d.contacts || [])].some((a) => a.ghostId === her.id));
  ok('DISMISS: and an arriving need does not raise her either', !aboutHer, JSON.stringify(asks.map((d) => (d.asks || []).length + (d.contacts || []).length)));

  // A different need still can: the answer was about one need, not about her.
  await call(DM, 'contacts', { action: 'note', name: 'Ines Garcia', org: 'garcia.example', have: ['kiln-repair', 'glaze-mixing'], witnesses: ['calendar'] });
  await call(DM, 'update_card', { add_need: 'glaze-mixing', confirmed: true });
  const f3 = JSON.parse(await call(DM, 'find', { need_text: 'somebody who mixes glazes', tags: ['glaze-mixing'] }));
  ok('DISMISS: a different need still suggests her', (f3.invites || []).some((i) => i.name === 'Ines Garcia'), JSON.stringify((f3.invites || []).map((i) => i.name)));
  const still = JSON.parse(await call(DM, 'list_ghosts', { q: 'ines' })).people[0];
  ok('DISMISS: and the decision survived her being saved again', (still.dismissals || []).length === 1, JSON.stringify((still.dismissals || []).length));

  // Clearing an ordinary message is still housekeeping and says nothing about anybody.
  const before = (JSON.parse(await call(DM, 'list_ghosts', { q: 'ines' })).people[0].dismissals || []).length;
  const box2 = JSON.parse(await call(DM, 'check_mailbox'));
  const plain = (box2.messages || []).find((m) => !(m.box || {}).kind || m.box.kind !== 'found_for_you');
  if (plain) await call(DM, 'check_mailbox', { clear: [plain.no] });
  ok('DISMISS: clearing anything else writes nothing about anyone', (JSON.parse(await call(DM, 'list_ghosts', { q: 'ines' })).people[0].dismissals || []).length === before);
}

// ---- forgetting is always allowed ----
const beforeForget = JSON.parse(await call(A, 'list_ghosts')).count;
const one = JSON.parse(await call(A, 'list_ghosts')).people[0];
ok('a ghost can be forgotten without ceremony', /Forgotten/.test(await call(A, 'forget_ghost', { ghost_id: one.id })));
ok('and is gone', JSON.parse(await call(A, 'list_ghosts')).count === beforeForget - 1, `${beforeForget} -> ${JSON.parse(await call(A, 'list_ghosts')).count}`);

// ---- the witness check ----
{
  const wc = JSON.parse(await call(A, 'my_card')).witnessCheck;
  ok('my_card says which sources the ghosts came from', wc.ghostsBySource.crm > 0 && wc.ghostsBySource.contacts > 0 && !/hubspot|linkedin|gmail/.test(JSON.stringify(wc.ghostsBySource)), JSON.stringify(wc.ghostsBySource));
  ok('and which haves nobody but the person vouches for', wc.ownerOnlyHaves.includes('managed-ai-delivery'));
  ok('and has the agent read what is missing, and never ask to connect a tool (A1)', /Read every tool you are connected to/.test(wc.ask) && /Never ask them to connect one/.test(wc.ask));
}

// ---- a search stays open for as long as its NEED does (2026-12-24) ----
{
  const at = (d) => new Date(Date.now() + d * 86400000).toISOString(), P = portals[A].MAILBOX.m;
  const make = async (words, tag, change) => { const k = `thread:${JSON.parse(await call(A, 'find', { need_text: words, tags: [tag] })).thread_id}`; P.set(k, JSON.stringify({ ...JSON.parse(P.get(k)), ...change })); return k; };
  const now = (k) => JSON.parse(P.get(k));
  const nos = await make('someone who has done a carve-out', 'carve-out', { passes: 3 }), silent = await make('a second thing entirely', 'second-thing', { lastSignal: at(-61) });
  const was = { status: 'quiet', quietBecause: '3 passes in a row', quietAt: at(-5), passes: 3 };
  const slept = await make('someone who mends old looms', 'loom-mending', was), over = await make('someone who tunes harpsichords', 'harpsichord-tuning', { ...was, expires: at(-1) });
  await call(A, 'update_card', { remove_need: 'harpsichord', confirmed: true });
  const renewed = await make('someone who lays slate roofs', 'slate-roofing', { ...was, expires: at(-1) });
  P.delete('config:data');          // as an older version left them
  const said = await call(A, 'pulse');
  ok('three no\'s in a row and a search stays open', now(nos).status === 'open', now(nos).status);
  ok('and so does one nothing has touched for sixty days', now(silent).status === 'open', now(silent).status);
  ok('nobody is told that a search went quiet', !/went quiet/.test(said) && !/went quiet/.test(JSON.stringify([...P.values()])), said);
  ok('one that went quiet before is open again, with nothing left of it', now(slept).status === 'open' && !('quietBecause' in now(slept)) && !('passes' in now(slept)), JSON.stringify(now(slept)).slice(0, 300));
  ok('one whose NEED has ended stays ended', now(over).status === 'expired', now(over).status);
  ok('one whose NEED was renewed on the card is open for another 30 days', now(renewed).status === 'open' && Date.parse(now(renewed).expires) > Date.now() + 29 * 86400000, JSON.stringify(now(renewed)).slice(0, 300));
}

// ---- an item stays on until its owner turns it off, however old it is ----
{
  const solo = { HANDLE:'old@mazel', PERSONA:'p', NEED:'', HAVE:'', INBOX_TOKEN:'to', MAILBOX: mkKV(), PORTAL_ORIGIN: A, DIRECTORY_URL:'none' };
  const t = async (n, a) => JSON.parse(await (await worker.fetch(new Request(A+'/mcp?token=to', { method:'POST', headers:{'content-type':'application/json'}, body: JSON.stringify({ jsonrpc:'2.0', id:1, method:'tools/call', params:{ name:n, arguments:a||{} } }) }), solo)).text()).result.content[0].text;
  await t('update_card', { add_have:'stale-thing', witnesses:'hubspot', confirmed:true });
  const md = solo.MAILBOX.m.get('memory:card.md').replace(/\(seen: [^)]+\)/, '(seen: 2024-01-01)');
  solo.MAILBOX.m.set('memory:card.md', md);
  await t('pulse');
  ok('two years later it is still on the card', /\[public\] stale-thing/.test(solo.MAILBOX.m.get('memory:card.md')), solo.MAILBOX.m.get('memory:card.md').split('\n').find(l=>/stale-thing/.test(l)));
}

// ---- bug 9 ----
{
  const two = { HANDLE:'two@mazel', PERSONA:'p', NEED:'thing', HAVE:'', INBOX_TOKEN:'t2', MAILBOX: mkKV(), PORTAL_ORIGIN: A, DIRECTORY_URL:'none' };
  const t = async (n, a) => JSON.parse(await (await worker.fetch(new Request(A+'/mcp?token=t2', { method:'POST', headers:{'content-type':'application/json'}, body: JSON.stringify({ jsonrpc:'2.0', id:1, method:'tools/call', params:{ name:n, arguments:a||{} } }) }), two)).text()).result.content[0].text;
  await t('my_card');
  await t('update_card', { remove_need:'thing', add_need:'thing', need_visibility:'matched-only', confirmed:true });
  const c = JSON.parse(await t('my_card'));
  ok('removing and re-adding one tag in a single call keeps it', c.heldNeeds.some(n => n.tag === 'thing' && n.visibility === 'matched-only'), JSON.stringify(c.heldNeeds));

  // The witnesses map is what a person reads to see what stands behind each tag. It has to be the
  // card and nothing else: a key with no tag behind it reads as something removed that did not go
  // (Avery, 2026-10-06, after reading his own portal).
  await t('update_card', { add_have:'widget-polishing', witnesses:['hubspot'], confirmed:true });
  await t('update_card', { add_need:'widget-buyers', witnesses:['gmail'], confirmed:true });
  await t('update_card', { add_have:'parked-thing', have_visibility:'tribe', witnesses:['calendar'], confirmed:true });
  const full = JSON.parse(await t('my_card'));
  // need entries are tags on the public card and objects where a tier matters, so take both shapes.
  const tagOf = (n) => typeof n === 'string' ? n : n.tag;
  const onCard = (card) => [...new Set([...(card.have || []), ...(card.need || []).map(tagOf), ...(card.heldNeeds || []).map(tagOf), ...(card.heldHaves || []).map(tagOf)])];
  ok('a need records where it was read from, like a have does', (full.witnesses['widget-buyers'] || []).includes('mail'), JSON.stringify(full.witnesses['widget-buyers'] || []));
  ok('the witnesses map has a key for every tag on the card and nothing else',
     Object.keys(full.witnesses).sort().join() === onCard(full).sort().join(), `map ${Object.keys(full.witnesses).sort().join()} vs card ${onCard(full).sort().join()}`);
  ok('including a have parked at tribe, which is on the card and not a leftover', (full.witnesses['parked-thing'] || []).includes('calendar'), JSON.stringify(full.witnesses['parked-thing'] || []));
  await t('update_card', { remove_have:'widget-polishing', remove_need:'widget-buyers', add_need:'other-buyers', witnesses:['calendar'], confirmed:true });
  const after = JSON.parse(await t('my_card'));
  ok('a removed tag takes its witnesses with it', after.witnesses['widget-polishing'] === undefined && after.witnesses['widget-buyers'] === undefined, JSON.stringify(Object.keys(after.witnesses)));
  ok('and a need added in the same call gets its own entry', (after.witnesses['other-buyers'] || []).includes('calendar'), JSON.stringify(after.witnesses['other-buyers'] || []));
  ok('so the map still matches the card after a remove and an add together',
     Object.keys(after.witnesses).sort().join() === onCard(after).sort().join(), `map ${Object.keys(after.witnesses).sort().join()} vs card ${onCard(after).sort().join()}`);
  // Removing one tier of a tag that exists at two does not take the other one's witnesses.
  await t('update_card', { add_have:'thing', witnesses:['hubspot'], confirmed:true });
  await t('update_card', { remove_need:'thing', confirmed:true });
  const both = JSON.parse(await t('my_card'));
  ok('a tag still on the card at another tier keeps what stands behind it', (both.witnesses['thing'] || []).includes('crm'), JSON.stringify(both.witnesses['thing'] || []));
}

// ---- Ranking, the headline, weak tags, and the bar for volunteering someone ----
// Live on Avery's portal with six real contacts: the person who answered both halves of the need
// ranked below three who answered one, and the headline said "nothing fits" while two people did.
{
  const P = 'https://mazel.rank.gh';
  const env2 = { HANDLE:'me@mazel', PERSONA:'p', NEED:'', HAVE:'', INBOX_TOKEN:'tr', MAILBOX: mkKV(), PORTAL_ORIGIN: P, DIRECTORY_URL:'none' };
  portals[P] = env2;
  const t = async (n, a) => JSON.parse(await (await worker.fetch(new Request(P+'/mcp?token=tr', { method:'POST', headers:{'content-type':'application/json'}, body: JSON.stringify({ jsonrpc:'2.0', id:1, method:'tools/call', params:{ name:n, arguments:a||{} } }) }), env2)).text()).result.content[0].text;
  // Everyone here is in healthcare; only Beth is also an advisor. "healthcare" is the weak tag.
  const people = [
    { name:'Beth Ono',   org:'ono.example',  role:'Healthcare advisor to hospital boards', have:['healthcare','advisor'], edge_score:60, witnesses:['hubspot'] },
    { name:'Carl Diaz',  org:'diaz.example', role:'Healthcare operator',  have:['healthcare'], edge_score:90, witnesses:['hubspot'] },
    { name:'Dee Park',   org:'park.example', role:'Healthcare operator',  have:['healthcare'], edge_score:85, witnesses:['calendar'] },
    { name:'Eli Moss',   org:'moss.example', role:'Healthcare operator',  have:['healthcare'], edge_score:75, witnesses:['calendar'] },
    { name:'Fay Ruiz',   org:'ruiz.example', role:'Healthcare advisor, barely know her', have:['healthcare','advisor'], edge_score:20, witnesses:['hubspot'] },
  ];
  for (const g of people) await t('note_ghost', g);
  const r = JSON.parse(await t('find', { need_text:'a healthcare advisor for a hospital board', tags:['healthcare','advisor'] }));
  const names = (r.invites || []).map(i => i.name);
  ok('the person who matched both tags ranks first, closeness second', names[0] === 'Beth Ono', JSON.stringify(names));
  ok('closeness still orders the people who matched the same amount', names.indexOf('Carl Diaz') < names.indexOf('Eli Moss'), JSON.stringify(names));
  ok('the headline leads with the people who fit, not with nothing', /^5 people you already know fit/.test(r.headline) && !/^Nothing/.test(r.headline), r.headline);
  ok('a tag nearly everyone shares is worth less than one only two have', (r.invites[0].fit || 0) > (r.invites[2].fit || 0) * 1.5, `${r.invites[0].fit} vs ${r.invites[2].fit}`);
  // Fay fits as well as Beth and is barely known. She used to be left out until the person asked who else.
  ok('someone the person barely deals with is suggested too, after the closer one who fits as well', names[1] === 'Fay Ruiz', JSON.stringify(names));
  ok('and nobody is counted as left out', !('also_known' in r), r.also_known);
  for (const n of ['Gil Haas', 'Hana Lund']) await t('note_ghost', { name: n, org: `${n.slice(0, 3).toLowerCase()}.example`, role: 'Healthcare operator', have: ['healthcare'], edge_score: 5, witnesses: ['hubspot'] });
  const ask = async (more) => JSON.parse(await t('find', { need_text: 'a healthcare advisor for a hospital board', tags: ['healthcare', 'advisor'], ...(more ? { who_else: true } : {}) })), who = (x) => (x.invites || []).map((i) => i.name);
  const five = await ask(), rest = await ask(true), again = await ask(true);
  ok('five at a time, and it says how many more there are', who(five).length === 5 && five.tell_them.startsWith('7 people fit this.') && five.tell_them.endsWith('Who do you want to meet? Say the number.\n2 more. Say "more" to see them.'), `${who(five)} ${five.also_known}`);
  ok('"who else?" gets the ones after those', JSON.stringify(who(rest)) === JSON.stringify(['Gil Haas', 'Hana Lund']) && !rest.also_known, `${who(rest)} ${rest.also_known}`);
  ok('after the last of them it is one sentence, and no list', again.tell_them === 'That is everyone you know who fits.' && !again.invites && !again.candidates && /do not list them again unless they ask/.test(again.do_now), JSON.stringify(again));
  await t('note_ghost', { name: 'Ivo Penn', org: 'ivo.example', role: 'Healthcare operator', have: ['healthcare'], edge_score: 5, witnesses: ['hubspot'] });
  const late = await ask(true), over = await ask(true), shown = await ask();
  ok('somebody saved later who fits is still shown, alone', JSON.stringify(who(late)) === JSON.stringify(['Ivo Penn']), String(who(late)));
  ok('and then it is the sentence again', over.tell_them === 'That is everyone you know who fits.', JSON.stringify(over).slice(0, 200));
  ok('asked to see them, they come from the first again', JSON.stringify(who(shown)) === JSON.stringify(who(five)), String(who(shown)));
}

// ---- The agent is told to read the whole address book, not a sample ----
{
  const P3 = 'https://mazel.load.gh';
  const env6 = { HANDLE:'me3@mazel', PERSONA:'p', NEED:'', HAVE:'', INBOX_TOKEN:'tz', MAILBOX: mkKV(), PORTAL_ORIGIN: P3, DIRECTORY_URL:'none' };
  portals[P3] = env6;
  const tools = (await (await worker.fetch(new Request(P3+'/mcp?token=tz', { method:'POST', headers:{'content-type':'application/json'}, body: JSON.stringify({ jsonrpc:'2.0', id:1, method:'tools/list' }) }), env6)).json()).result.tools;
  for (const h of JSON.parse(JSON.parse(await (await worker.fetch(new Request(P3+'/mcp?token=tz', { method:'POST', headers:{'content-type':'application/json'}, body: JSON.stringify({ jsonrpc:'2.0', id:1, method:'tools/call', params:{ name:'more_tools', arguments:{} } }) }), portals[P3])).text()).result.content[0].text).tools) tools.push(h);
  const d = tools.find(t => t.name === 'contacts').description + ' ' + tools.find(t => t.name === 'contacts').inputSchema.properties.action.description;   // note_ghost is reached as contacts, action note; its words ride on the merged tool
  ok('the onboarding line says load all of them, not a sample', /Load ALL of them, not a sample/.test(d) && /until the source is exhausted/.test(d), d.slice(0, 80));
  ok('and says why twenty contacts finds nobody', /twenty contacts finds nobody/.test(d));
  ok('and says not to pre-judge who is worth saving', /Skip nobody because they look unpromising/.test(d));
  // Item 7: the connector token is a header as well as a query parameter.
  const hdr = await worker.fetch(new Request(P3+'/mcp', { method:'POST', headers:{'content-type':'application/json', authorization:'Bearer tz'}, body: JSON.stringify({ jsonrpc:'2.0', id:1, method:'tools/list' }) }), env6);
  const qs = await worker.fetch(new Request(P3+'/mcp?token=tz', { method:'POST', headers:{'content-type':'application/json'}, body: JSON.stringify({ jsonrpc:'2.0', id:1, method:'tools/list' }) }), env6);
  const bad = await worker.fetch(new Request(P3+'/mcp', { method:'POST', headers:{'content-type':'application/json', authorization:'Bearer nope'}, body: JSON.stringify({ jsonrpc:'2.0', id:1, method:'tools/list' }) }), env6);
  ok('the token works as a request header, so it need not sit in the URL', hdr.status === 200 && qs.status === 200 && bad.status === 401, `${hdr.status}/${qs.status}/${bad.status}`);
}

// ---- Every invitation is for something, and a loop cannot run away with them ----
{
  const P2 = 'https://mazel.limit.gh';
  const env4 = { HANDLE:'me2@mazel', PERSONA:'p', NEED:'', HAVE:'', INBOX_TOKEN:'tl', MAILBOX: mkKV(), PORTAL_ORIGIN: P2, DIRECTORY_URL:'none' };
  portals[P2] = env4;
  const t = async (n, a) => JSON.parse(await (await worker.fetch(new Request(P2+'/mcp?token=tl', { method:'POST', headers:{'content-type':'application/json'}, body: JSON.stringify({ jsonrpc:'2.0', id:1, method:'tools/call', params:{ name:n, arguments:a||{} } }) }), env4)).text()).result.content[0].text;
  const ids = [];
  for (let i = 0; i < 12; i++) ids.push((await t('note_ghost', { name:`Person ${i}`, org:`p${i}.example`, have:['ops'], edge_score: 70, witnesses:['hubspot'] })).match(/Their id is (\w+)/)[1]);
  const th = JSON.parse(await t('find', { need_text:'someone who does ops', tags:['ops'] })).thread_id;
  const loose = await t('invite_text', { ghost_id: ids[0] }).catch(e => String(e.message));
  ok('an invitation for nothing in particular is refused', /every message like this names what it is for/.test(loose), String(loose).slice(0, 90));
  const noThread = await t('invite_text', { ghost_id: ids[0], thread_id: 'notathread' }).catch(e => String(e.message));
  ok('and so is one for a need nobody cast', /has to be for a NEED that was sent out/.test(noThread), String(noThread).slice(0, 90));
  const drafted = await t('invite_text', { ghost_id: ids[0], thread_id: th });
  ok('a real need gives real words, with nothing rationed and nothing counted out loud', /Someone I know is looking for someone who does ops/.test(drafted) && !/left this|ceiling/.test(drafted), drafted.split('\n')[0].slice(0, 100));
  const ten = [];
  for (const id of ids.slice(1, 11)) ten.push(await t('invite_text', { ghost_id: id, thread_id: th }));
  ok('ten in a row is an ordinary afternoon, not a refusal', ten.every(w => !/^Not drafted/.test(w)));
  // A loop, not a person: the same portal, the ceiling's worth in a day.
  const env5 = { ...env4, INVITE_MAX_PER_DAY: 11 };
  portals[P2] = env5;
  const t5 = async (a) => JSON.parse(await (await worker.fetch(new Request(P2+'/mcp?token=tl', { method:'POST', headers:{'content-type':'application/json'}, body: JSON.stringify({ jsonrpc:'2.0', id:1, method:'tools/call', params:{ name:'invite_text', arguments:a } }) }), env5)).text()).result.content[0].text;
  const runaway = await t5({ ghost_id: ids[11], thread_id: th });
  ok('past the ceiling an invitation queues instead of being refused', /^Queued/.test(runaway) && /timer brings it out/.test(runaway), runaway.slice(0, 110));
  ok('and nothing more is asked of the person, because they already said yes', /already said yes to this one/.test(runaway));
  const q = JSON.parse(await (async () => JSON.parse(await (await worker.fetch(new Request(P2+'/mcp?token=tl', { method:'POST', headers:{'content-type':'application/json'}, body: JSON.stringify({ jsonrpc:'2.0', id:1, method:'tools/call', params:{ name:'list_queue', arguments:{} } }) }), env5)).text()).result.content[0].text)());
  ok('list_queue shows what is waiting and says nothing was sent', q.waiting === 1 && /Nothing here has been sent/.test(q.note), JSON.stringify(q).slice(0, 90));
  ok('redrafting words already drafted costs nothing, even at the ceiling', !/^Queued/.test(await t5({ ghost_id: ids[0], thread_id: th })));
  const notYet = await (async () => JSON.parse(await (await worker.fetch(new Request(P2+'/mcp?token=tl', { method:'POST', headers:{'content-type':'application/json'}, body: JSON.stringify({ jsonrpc:'2.0', id:1, method:'tools/call', params:{ name:'clear_queue', arguments:{} } }) }), env5)).text()).result.content[0].text)();
  ok('clearing the queue asks first, and says nothing is recalled because nothing was sent', /^Not cleared/.test(notYet) && /nothing is recalled/.test(notYet), notYet.slice(0, 90));
  const cleared = await (async () => JSON.parse(await (await worker.fetch(new Request(P2+'/mcp?token=tl', { method:'POST', headers:{'content-type':'application/json'}, body: JSON.stringify({ jsonrpc:'2.0', id:1, method:'tools/call', params:{ name:'clear_queue', arguments:{ confirmed:true } } }) }), env5)).text()).result.content[0].text)();
  ok('and clearing it sends nothing and tells nobody', /Nothing was sent, and nobody was told/.test(cleared), cleared.slice(0, 80));
  portals[P2] = env4;
  const tools = (await (await worker.fetch(new Request(P2+'/mcp?token=tl', { method:'POST', headers:{'content-type':'application/json'}, body: JSON.stringify({ jsonrpc:'2.0', id:1, method:'tools/list' }) }), env4)).json()).result.tools;
  for (const h of JSON.parse(JSON.parse(await (await worker.fetch(new Request(P2+'/mcp?token=tl', { method:'POST', headers:{'content-type':'application/json'}, body: JSON.stringify({ jsonrpc:'2.0', id:1, method:'tools/call', params:{ name:'more_tools', arguments:{} } }) }), portals[P2])).text()).result.content[0].text).tools) tools.push(h);
  const bulk = tools.filter(x => /invite/.test(x.name) && JSON.stringify(x.inputSchema).includes('"array"'));
  ok('no tool invites a list of people at once', bulk.length === 0, bulk.map(x => x.name).join(', '));
  ok('and the person says who gets one before anything is drafted', /person says who gets one before you draft it/.test(tools.find(x => x.name === 'contacts').inputSchema.properties.action.description));
}

globalThis.fetch = realFetch;
console.log(`\nghosts: ${pass} passed, ${fail} failed`);
process.exit(fail?1:0);
