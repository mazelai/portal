// The tests that go with the released portal. What is marked not-released is cut from a test the same way it is cut from
// the source, so a part that waits takes its tests with it and nothing here knows a test by its name. A test with
// nothing left is not copied, and run.sh stops asking for it. The review notes (sec-review-*) are not tests and stay here.
//
//   node portal/bin/public-tests.mjs DIR        writes portal/test into DIR, which must not exist yet
import fs from 'node:fs';
import { join, basename } from 'node:path';
import { fileURLToPath } from 'node:url';
import { execFileSync } from 'node:child_process';
import { released } from './release-worker.mjs';
const from = fileURLToPath(new URL('../test', import.meta.url)), to = process.argv[2];
if (!to || fs.existsSync(to)) { console.error('Give a folder that does not exist yet.'); process.exit(1); }
fs.mkdirSync(to, { recursive: true });
const gone = [];
// Only what git knows. A file that lies in the folder and is in no commit stays where it is. Where there is no git, as in
// the copy a release is made from, everything there came out of a commit.
let known = null; try { known = new Set(execFileSync('git', ['ls-files', '-z', '--', '.'], { cwd: from, stdio: ['ignore', 'pipe', 'ignore'] }).toString().split('\0').filter(Boolean)); if (!known.size) known = null; } catch { /* not a git folder */ }
// The review notes and the invented people the wording was tried on are for the people who build this.
const files = fs.readdirSync(from, { recursive: true }).map(String).filter((f) => !/^(sec-review-|people(\/|$)|node_modules(\/|$)|\.)/.test(f) && !fs.statSync(join(from, f)).isDirectory() && (!known || known.has(f)));
for (const f of files) {
  const at = join(from, f); fs.mkdirSync(join(to, f, '..'), { recursive: true });
  if (!f.endsWith('.mjs')) { fs.copyFileSync(at, join(to, f)); continue; }
  const src = fs.readFileSync(at, 'utf8'), left = released(src);
  if (src.trim() && !left.trim()) gone.push(basename(f, '.mjs')); else fs.writeFileSync(join(to, f), left);
}
const run = join(to, 'run.sh'); fs.writeFileSync(run, fs.readFileSync(run, 'utf8').replace(/^for t in (.*); do$/m, (_, l) => `for t in ${l.split(' ').filter((t) => !gone.includes(t)).join(' ')}; do`));
fs.chmodSync(run, 0o755);
console.log(`the tests of the released portal written, without: ${gone.join(', ')}`);
