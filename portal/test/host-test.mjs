// The portal itself knows no host. What is true of one host only lives in the portal's part for that host, or on its setup page.
// This says no when a word or a habit of Cloudflare is anywhere else: in the portal's code, its comments, or its words.
import { readFileSync, existsSync } from 'node:fs';
import { parts } from '../bin/join.mjs';
import { ok, done } from './_harness.mjs';
const SAYS = /cloudflare|workers?\.dev|(?<!service.)\bWorkers?\b|wrangler|durable object|\bcron\b|\bCF-|\bcf-|\.cf\b|\bKV\b|env\.kv\b|kv\.(?:get|put|delete)|inObject\(|env\.(?:PORTAL|STORE|TIMER|TIMER_MINUTES|SETUP_PAGE|UNTIL_SAVED|UPDATE_PERMISSION)\b|npx create-mazel|dashboard|\bstep \d of \d\b|temporary account|API permissions toggle|\b1042\b|setAlarm|start\.mazel\.ai\/(?:update|allowed|mine|up)\b/i;
// What waits for a decision, or stays with a reason. Every line of the portal itself that says a host is one of these. The number is
// how many lines there are now. One more is a no. One less is a no too, so that this list only gets shorter.
const WAITING = {
  '01-storage.js': 'the storage object, its timer and the older storage: the move is not small, and waits',
  '02-calls-out.js': 'the copy of the card in the older storage: waits with the storage',
  '04-private-card.js': 'the address the Mazel directory had before',
  '12-tools-list.js': 'the tool that moves a portal out of the older storage: waits with the storage',
  '13-tools-run.js': 'the same tool',
  '19-agents-answer.js': 'one question to the storage: waits with the storage',
  '23-moving.js': 'the copy of the card, and one sentence about the older storage: waits with the storage',
  '41-backup.js': 'the copy of the card: waits with the storage',
};
const counts = JSON.parse(readFileSync(new URL('./host-waiting.json', import.meta.url), 'utf8'));
const isHost = (name) => /^\d\d-cloudflare/.test(name), all = parts(), itself = all.filter((p) => !isHost(p.name)), host = all.filter((p) => isHost(p.name));
const linesOf = (p) => (p.text ?? readFileSync(new URL(`../src/${p.name}`, import.meta.url), 'utf8')).split('\n');
ok('there is a part for Cloudflare', host.length > 0, host.map((p) => p.name).join(' '));
for (const p of itself) { const hits = linesOf(p).map((l, i) => [i + 1, (l.match(SAYS) || [])[0]]).filter(([, w]) => w), may = counts[p.name] || 0;
  if (hits.length || may) ok(`${p.name}: ${may ? `${may} lines wait (${WAITING[p.name]})` : 'no word of a host'}`, hits.length === may && (!may || !!WAITING[p.name]), hits.length === may ? '' : hits.map(([n, w]) => `${n}: ${w}`).join(', ')); }
ok('nothing waits that has no reason here', Object.keys(counts).every((k) => WAITING[k]));
// The words. The public copy has them only in 11-words.js, which is looked at above.
const list = new URL('../words/words.json', import.meta.url), words = existsSync(list) ? JSON.parse(readFileSync(list, 'utf8')) : [], text = (w) => JSON.stringify({ ...w, key: 0, where: 0, note: 0, host: 0 });
{ const bad = words.filter((w) => !w.host && SAYS.test(text(w))).map((w) => w.key); ok('no word of the portal itself says a host', !bad.length, bad.join(' ')); }
// What the part for Cloudflare declares is used in no other file. The portal itself asks HOST.
{ const names = new Set(host.flatMap((p) => linesOf(p).flatMap((l) => { const f = l.match(/^(?:async )?(?:function|class) (\w+)/); if (f) return [f[1]]; const c = l.match(/^const (\w+) = /); return c ? [c[1], ...[...l.replace(/\([^()]*\)|\{[^{}]*\}/g, '').matchAll(/, ([A-Za-z_]\w*) = /g)].map((m) => m[1])] : []; })));
  const ALARM = new Set(['firstLook', 'saveAlarm', 'updateAlarm', 'updateOp']);   // the storage object is Cloudflare's, and waits
  const used = itself.flatMap((p) => { const s = linesOf(p).join('\n'); return [...names].filter((n) => new RegExp(`(?<![\\w.$"'])${n}(?=\\()`).test(s) && !(p.name === '01-storage.js' && ALARM.has(n))).map((n) => `${p.name} ${n}`); });
  ok('the portal itself uses nothing out of the part for Cloudflare', names.size > 20 && !used.length, used.join(', ')); }
// Whatever the portal itself asks of its host has an answer when the host says nothing.
{ const defaults = linesOf(all.find((p) => p.name === '45-host.js')).join('\n'), asked = new Set(itself.flatMap((p) => [...linesOf(p).join('\n').matchAll(/\bHOST\.(\w+)/g)].map((m) => m[1]))), none = [...asked].filter((k) => !new RegExp(`^  ${k}:`, 'm').test(defaults));
  ok('everything it asks of its host has an answer of its own', asked.size > 10 && !none.length, none.join(' ')); }
// The program for a person's own machine.
{ const at = new URL('../anywhere/mazel.mjs', import.meta.url); if (existsSync(at)) { const s = readFileSync(at, 'utf8'); ok('the program for an own machine is joined without the part for Cloudflare', s.includes('const HOST = {') && !/UNTIL_SAVED|UPDATE_PERMISSION|api\.cloudflare\.com|savedPreview|Step \d of 3/.test(s)); } }
// The working instructions for whoever builds Mazel, an AI or a person, are in two files, because each AI reads its own. They say the same.
{ const said = ['CLAUDE.md', 'AGENTS.md'].map((f) => new URL(`../../${f}`, import.meta.url)).map((f) => (existsSync(f) ? readFileSync(f, 'utf8') : null)); if (said.some((x) => x !== null)) ok('AGENTS.md and CLAUDE.md say the same', said[0] === said[1] && said[0].trim().length > 20, said.map((x) => (x === null ? 'missing' : x.length)).join(' and '));
  // They are for any engineer: no model by its name, and no file that only one person has.
  const own = (said[0] || '').match(/\b(?:opus|sonnet|haiku|fable|claude [\d(]|gpt-?\d|gemini|grok|llama|mistral)\b.{0,20}|~\/[\w-]+|\/Users\/\S+/i); if (said[0] !== null) ok('they name no AI model and point at no file only one person has', !own, own && own[0]); }
done();
