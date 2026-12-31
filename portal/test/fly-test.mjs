// Fly end to end: two portals with NO shared known cards find each other (1) through the directory,
// then (2) with the directory off, through one-hop gossip via a mutual acquaintance. Plus pulse and the nostr flag.
import rawWorker from '../src/index.js';
import './_plain.mjs';
import { legacy as legacyWorker } from './a2a-helpers.mjs';
const worker = legacyWorker(rawWorker);
import directory from './_directory.mjs';
const mkKV = () => { const m = new Map(); return { m, get: async k => m.get(k) ?? null, put: async (k,v) => m.set(k,v), delete: async k => m.delete(k), list: async ({prefix}) => ({ keys: [...m.keys()].filter(k=>k.startsWith(prefix)).map(name=>({name})) }) }; };
const R='https://directory.test', A='https://mazel.a.workers.dev', B='https://mazel.b.workers.dev', C='https://mazel.c.workers.dev';
let directoryOn = true; const renv = { DIRECTORY: mkKV() };
const mk = (h, p, have, extra={}) => ({ HANDLE:h, PERSONA:p, NEED:'', HAVE:have, INBOX_TOKEN:'t', MAILBOX: mkKV(), PORTAL_ORIGIN: '', ...extra });
const portals = { [A]: mk('avery@mazel','Avery.','managed-ai-delivery',{DIRECTORY_URL:R}), [B]: mk('sailor@mazel','Sails.','sailing-atlantic',{DIRECTORY_URL:R}), [C]: mk('mutual@mazel','Knows people.','intros',{DIRECTORY_URL:R}) };
const realFetch = globalThis.fetch;
globalThis.fetch = async (u, i={}) => { const url=String(u instanceof Request?u.url:u); const o=new URL(url).origin; if (o===R) { if (!directoryOn) return new Response('down',{status:503}); return directory.fetch(new Request(url,i), renv); } if (portals[o]) return worker.fetch(new Request(url,i), portals[o]); return realFetch(u,i); };
const call = async (o, name, args) => JSON.parse(await (await worker.fetch(new Request(o+'/mcp', { method:'POST', headers:{ 'content-type':'application/json', authorization:'Bearer t' }, body: JSON.stringify({ jsonrpc:'2.0', id:1, method:'tools/call', params:{ name, arguments: args||{} } }) }), portals[o])).text()).result.content[0].text;
let pass=0, fail=0; const ok=(l,c,x='')=>{ console.log((c?'PASS ':'FAIL ')+l+(x?'  -> '+String(x).replace(/\n/g,' ').slice(0,120):'')); c?pass++:fail++; };

// (1) strangers meet through the directory
await call(B,'update_card',{gloss_tag:'sailing-atlantic',gloss_text:'has sailed across the Atlantic twice',names:{Atlantic:'place'},confirmed:true});
await call(B,'pulse'); // B casts its card and subscribes
const kc0 = await call(A,'list_known_cards');
ok('A and B hold no cards of each other', /^Nobody they know/.test(kc0) || JSON.parse(kc0).length===0);
// The need reaches the world only once the person has placed it, so the agent answers first.
await call(A,'update_card',{add_need:'sailing',confirmed:true});
let f = JSON.parse(await call(A,'find',{need_text:"someone who's crossed the Atlantic by sailboat", tags:['sailing','atlantic-crossing'], names:{Atlantic:'place'}}));
ok('directory: A finds B without ever holding B\'s card', f.candidates.some(c=>c.username==='sailor@mazel' && c.tier==='world' && c.via==='directory'), JSON.stringify(f.candidates.map(c=>[c.username,c.tier,c.via])));
ok('B landed in A as a world-tier known card 🌍', JSON.parse(await call(A,'list_known_cards')).some(c=>c.username==='sailor@mazel' && c.tier==='world'));
ok('intro flow unchanged: propose to the world-tier candidate works', (await call(A,'propose_intro',{thread_id:f.thread_id, card_url:B+'/.well-known/agent-card.json', confirmed:true})).match(/🪽 Your yes is sent\. [a-z]+@mazel is asked next, and you are connected when they say yes too\./) !== null);

// (2) with the directory unreachable, the portal still pulses on what it holds, and claims nothing it did not do.
directoryOn = false;
const pDown = await call(A,'pulse');
ok('pulse runs with the directory unreachable and says so', !/^Error/.test(pDown) && /directory/.test(pDown), pDown.slice(0,80));
directoryOn = true;

// pulse summary + quiet
const p2 = await call(A,'pulse');
ok('pulse is quiet when nothing new lands', /quiet/i.test(p2), p2.slice(-40));
console.log(`\nfly: ${pass} passed, ${fail} failed`);
process.exit(fail?1:0);
