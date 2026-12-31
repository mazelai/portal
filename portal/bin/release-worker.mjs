// The worker a release ships: portal/src/index.js, which join.mjs makes from the named files, with every block marked not-released cut out.
// A new way in waits for its security review (lock 8). Until it passes, the code is in the repo and
// in the tests, and in no deploy: a switch can be flipped by mistake, and code that is not there
// cannot. When the review passes, the markers come out of src and the block ships.
//
//   node portal/bin/release-worker.mjs        writes portal/create-mazel/worker/index.js
//
// A marker line may carry what stands in for the block:  // <not-released name> const x = ...;
import { readFileSync, writeFileSync, realpathSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
// Is this file the command, or is another file using it. True through a linked folder and a name with a space too.
export const isCommand = (url) => !!process.argv[1] && realpathSync(process.argv[1]) === realpathSync(fileURLToPath(url));
export function released(src) {
  const out = src.replace(/^[ \t]*\/\/ <not-released (\w+)>[ \t]*(.*)\n[\s\S]*?^[ \t]*\/\/ <\/not-released \1>[ \t]*\n/gm, (_, name, standIn) => (standIn ? standIn + '\n' : ''));
  if (/<\/?not-released/.test(out)) throw new Error('a not-released marker has no partner');
  return out;
}
if (isCommand(import.meta.url)) {
  const at = (f) => new URL(f, import.meta.url);
  const src = readFileSync(at('../src/index.js'), 'utf8');
  const out = released(src);
  writeFileSync(at('../create-mazel/worker/index.js'), out);
  const held = [...new Set([...src.matchAll(/<not-released (\w+)>/g)].map((m) => m[1]))];
  console.log(`release worker written${held.length ? `, without: ${held.join(', ')}` : ''}`);
}
