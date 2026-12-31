// The place where things wait for a person is their Mazel inbox. An inbox is their mail, and an AI that hears only "inbox"
// opens that one. This fails where the word stands without Mazel before it, in anything a person reads or an AI is given to
// say: every sentence of the source, every reply of every tool, every page, and every tool's own description.
// It takes its replies and pages from one-username-test, which calls every tool and opens every page there is.
import fs from 'node:fs';
import os from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { strings } from './_strings.mjs';
let pass = 0, fail = 0; const ok = (l, c, x = '') => { console.log((c ? 'PASS ' : 'FAIL ') + l + (x !== '' && !c ? '  -> ' + String(x).slice(0, 2500) : '')); c ? pass++ : fail++; };
const at = (p) => new URL(p, import.meta.url);
// Not the place: a tool's name or an address, the value an AI puts in a field, and another inbox than this one.
const CODE = /[\w/._-]*(?:check_mailbox|inbox_link|\/inbox)[\w/._?=&-]*|"inbox"|\\"inbox\\"|\bwhere:? inbox\b|^inbox for a line|\. ?inbox for a line|, inbox for a line|KV MAILBOX|any other inbox|ghost\.ask in the Mazel inbox|\bin the inbox field\b|\$\{inbox\}|\binbox\b(?=\s*[:=.,)(]*\s*(?:const|await|&&|\|\|))/g;
const alone = (t) => { const s = String(t).replace(/\s+/g, ' ').replace(CODE, ' '); return (s.match(/.{0,60}(?<!Mazel )\b(?:inbox(?:es)?|mailbox(?:es)?|mail box|doorbell)\b.{0,40}/i) || s.match(/.{0,60}\b(?:mazel [Ii]nbox|Mazel Inbox)\b.{0,40}/) || [''])[0]; };
{ const js = [], bad = []; let read = 0; for (const [dir, re] of [['../src/', /^\d\d-.*\.js$/], ['../create-mazel/lib/', /\.js$/], ['../create-mazel/bin/', /\.js$/], ['../anywhere/', /^(runner|build)\.mjs$/], ['../../directory/src/', /^(directory\.template|runner)\.m?js$/], ['../../door/src/', /\.js$/]]) if (fs.existsSync(at(dir))) for (const f of fs.readdirSync(at(dir))) if (re.test(f)) js.push(dir + f);
  const inTags = (s) => s.replace(/<style[\s\S]*?<\/style>/g, ' ').replace(/<[^<>]*>/g, ' ');
  for (const f of js) for (const x of strings(fs.readFileSync(at(f), 'utf8').replace(/`#!.*?`/g, '``'), f)) { if (!/[A-Za-z] |^[A-Z]/.test(x.s) || /^[A-Z_]+$/.test(x.s) || /^(?:CREATE|SELECT|INSERT|UPDATE|DELETE)\b/.test(x.s) || /^(?:Bearer|[a-z.]+)[ .]\$\{/.test(x.s)) continue; read++;
    const isScript = /\b(?:const|let|document\.|addEventListener|=>)/.test(x.t) && /[;{]/.test(x.t), parts = isScript ? [...x.t.matchAll(/'((?:[^'\\\n]|\\.)*)'|"((?:[^"\\\n]|\\.)*)"|>([^<>${}]+)</g)].map((m) => m[1] || m[2] || m[3] || '').filter((s) => /[A-Za-z] [A-Za-z]/.test(s)) : [x.t];
    for (const p of parts) { const w = alone(inTags(p)); if (w) bad.push(`${f.split('/').pop()}:${x.line}: ${w}`); } }
  for (const f of ['../create-mazel/SET-UP-MAZEL.md', '../anywhere/MAZEL-AGENT.md', '../create-mazel/README.md']) if (fs.existsSync(at(f))) fs.readFileSync(at(f), 'utf8').split('\n').forEach((l, i) => { const w = alone(l); if (w) bad.push(`${f.split('/').pop()}:${i + 1}: ${w}`); });
  ok(`every sentence in ${js.length} files was read`, js.length > 50 && read > 2500, `${js.length} files, ${read} sentences`); ok(`SOURCE: the word stands without Mazel ${bad.length} times`, !bad.length, bad.join('\n')); }
const box = fs.mkdtempSync(join(os.tmpdir(), 'mazel-inbox-')), file = join(box, 'all.json'), run = spawnSync(process.execPath, [fileURLToPath(at('./one-username-test.mjs'))], { env: { ...process.env, SAVE: file }, encoding: 'utf8' });
ok('every tool and every page is there to read', run.status === 0 && fs.existsSync(file), run.stdout.split('\n').filter((l) => /^FAIL/.test(l)).join('\n') || run.stderr.slice(-900));
if (fs.existsSync(file)) { const { replies, pages, told } = JSON.parse(fs.readFileSync(file, 'utf8')); fs.rmSync(box, { recursive: true });
  const say = (l, list) => ok(`${l}: the word stands without Mazel ${list.length} times`, !list.length, [...new Set(list)].join('\n'));
  say(`REPLIES (${replies.length})`, replies.map((r) => [`${r.tool} ${r.action || ''}`, alone(r.text)]).filter(([, w]) => w).map((x) => x.join(': ')));
  const read = (h) => h.replace(/<style[\s\S]*?<\/style>/g, ' ').replace(/<script[\s\S]*?<\/script>/g, (s) => ` ${[...s.matchAll(/'((?:[^'\\\n]|\\.)*)'|"((?:[^"\\\n]|\\.)*)"/g)].map((m) => m[1] || m[2] || '').filter((x) => /[a-z] [a-z]/i.test(x) && !/[;{}]/.test(x)).join(' | ')} `).replace(/<[^<>]*>/g, (t) => ` ${[...t.matchAll(/(?:placeholder|aria-label|alt|title|content)="([^"]*)"/g)].map((m) => m[1]).join(' ')} `);
  say(`PAGES (${Object.keys(pages).length})`, Object.entries(pages).map(([k, h]) => [k, alone(read(h))]).filter(([, w]) => w).map((x) => x.join(': ')));
  say('TOOLS', [...told.matchAll(/"(?:description|title)":"((?:[^"\\]|\\.)*)"/g)].map((m) => alone(m[1])).filter(Boolean));
  const said = JSON.stringify([replies, pages]); ok('and it is there, in replies and on pages', (said.match(/Mazel inbox/g) || []).length > 20 && said.includes('Your Mazel inbox'), (said.match(/Mazel inbox/g) || []).length); }
ok('a sentence without it would be seen', !!alone('Open your inbox to see it.') && !!alone('It is in the mailbox.') && !alone('Open your Mazel inbox.') && !alone('Call check_mailbox.'));
console.log(`mazel-inbox: ${pass} passed, ${fail} failed`); process.exit(fail ? 1 : 0);
