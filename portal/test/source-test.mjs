// The source is named files, and a portal runs one. These say that the one is the named files and nothing else.
import fs from 'node:fs'; import os from 'node:os'; import { join as path } from 'node:path';
import { execFileSync, spawnSync } from 'node:child_process'; import { fileURLToPath } from 'node:url';
import { parts, join, releasedParts, index } from '../bin/join.mjs';
import { released } from '../bin/release-worker.mjs';
let pass = 0, fail = 0; const ok = (n, c, d = '') => { c ? pass++ : fail++; console.log(`${c ? 'ok  ' : 'FAIL'} ${n}${c ? '' : ' ' + d}`); };
const ROOT = fileURLToPath(new URL('../..', import.meta.url)), read = (f) => fs.readFileSync(path(ROOT, f), 'utf8');
const list = parts(), one = read('portal/src/index.js'), page = read('portal/src/README.md');

ok('index.js is the named files joined, byte for byte', join(list) === one);
const broken = list.filter((p) => spawnSync(process.execPath, ['--check', path(ROOT, 'portal/src', p.name)]).status !== 0);
ok('no function is cut in two: every named file can be read alone', !broken.length, broken.map((p) => p.name).join(' '));
ok('the index has every named file, with what it says it does', list.every((p) => page.includes(`[\`${p.name}\`](${p.name}) | ${p.does}`)) && page.split('\n').filter((l) => l.startsWith('| [')).length === list.length);
ok('and the README at the top has the same', !read('README.md').includes('<!-- index') || read('README.md').includes(index(list, 'portal/src/')));
ok('every first line is a sentence, and no two say the same', list.every((p) => /^[A-Z].{20,}\.$/.test(p.does)) && new Set(list.map((p) => p.does)).size === list.length);

const program = (f) => read(f).split('\n').filter((l) => !/^\s*(\/\/|\*)/.test(l)).map((l) => l.replace(/\s\/\/ .*$/, '')), ending = /@\(?mazel\b|["'`|]mazel(\\?\.ai)?["'`]\s*[,\]]\s*["'`]mazel/;
const others = [...list.map((p) => `portal/src/${p.name}`), 'directory/src/directory.template.js', 'portal/create-mazel/lib/check.js', 'portal/create-mazel/lib/setup.js', 'portal/create-mazel/lib/open.js', 'portal/create-mazel/bin/create-mazel.js', 'portal/anywhere/runner.mjs', 'door/src/page.js', 'door/src/door.js'].filter((f) => fs.existsSync(path(ROOT, f))).flatMap((f) => program(f).filter((l) => ending.test(l)).map((l) => `${f}: ${l.trim().slice(0, 90)}`));
ok('the endings of a handle are written in one place', others.length === 1 && others[0].includes('const NAME_ENDINGS = '), others.join(' | '));
ok('and the directory and the installer have that same one', read('directory/src/index.js').includes('const NAME_ENDINGS = ["mazel", "mazel.ai"];') && read('portal/create-mazel/lib/names.js').includes('export const NAME_ENDINGS = ["mazel", "mazel.ai"];'));

const out = releasedParts(list), shipped = read('portal/create-mazel/worker/index.js');
ok('the released named files join into exactly the portal people get', join(out) === shipped && shipped === released(one));
// The three in guarded are asked only when flips are on. What is cut out may take a name with it that the rest still uses. That runs until somebody presses the button that needs it.
{ const names = (t) => new Set([...t.matchAll(/^(?:async )?(?:function\*?|class|const|let) ([A-Za-z_$][\w$]*)/gm)].map((m) => m[1]).concat([...t.matchAll(/^const .*$/gm)].flatMap((m) => [...m[0].matchAll(/, ([A-Za-z_$][\w$]*) = /g)].map((x) => x[1])))), have = names(shipped), code = shipped.split('\n').filter((l) => !/^\s*\/\//.test(l)).join('\n');
  const guarded = ['dayWord', 'flipOn', 'peopleFor'], lost = [...names(one)].filter((n) => !have.has(n) && !guarded.includes(n) && new RegExp(`(?<![\\w$.])${n.replace(/\$/g, '\\$')}\\(`).test(code) && !new RegExp(`(?:const|let|function|class) ${n}\\b`).test(code)); ok('and nothing in them calls something that was cut out', !lost.length, lost.join(' ')); }
ok('and nothing in them is marked as not released', !out.some((p) => /not-released/.test(p.body)));

// In a copy: what a person can get wrong.
const tmp = fs.mkdtempSync(path(os.tmpdir(), 'mazel source ')), at = (f) => path(tmp, f);
fs.mkdirSync(at('portal')); for (const d of ['src', 'bin']) fs.cpSync(path(ROOT, 'portal', d), at(`portal/${d}`), { recursive: true });
fs.copyFileSync(path(ROOT, 'README.md'), at('README.md'));
const run = (...a) => { const r = spawnSync(process.execPath, [at('portal/bin/join.mjs'), ...a], { encoding: 'utf8' }); return { code: r.status, said: r.stdout + r.stderr }; };
const put = (f, t) => { fs.chmodSync(at(f), 0o644); fs.writeFileSync(at(f), t); }, get = (f) => fs.readFileSync(at(f), 'utf8');
try {
  ok('the check passes on what is here', run('check').said.startsWith(`source: index.js is the ${list.length} named files`), run('check').said);
  put('portal/src/index.js', one + '// by hand\n');
  const hand = run('check'); ok('a change made in index.js by hand is caught, and it says where to make it', hand.code === 1 && /Change the named files/.test(hand.said));
  const some = `portal/src/${list[4].name}`; put('portal/src/index.js', one); put(some, get(some) + '// new\n');
  ok('a named file changed and not joined is caught', run('check').code === 1);
  ok('joining puts it right', run().code === 0 && run('check').code === 0 && get('portal/src/index.js').includes('// new\n'));
  ok('and index.js cannot be written by accident', (fs.statSync(at('portal/src/index.js')).mode & 0o222) === 0);
  put(some, `// Something else is said here now.\n${list[4].body}`); run();
  ok('a new first line changes the index and not the portal', get('portal/src/README.md').includes('Something else is said here now.') && get('portal/src/index.js') === one);
  fs.writeFileSync(at('portal/src/helpers.js'), '// Has no number.\n'); ok('a file with no place in the order is refused', run('check').code !== 0); fs.rmSync(at('portal/src/helpers.js'));
  put(some, list[4].body); ok('a file that does not say what it does is refused', run('check').code !== 0); put(some, `// ${list[4].does}\n${list[4].body}`); run();
  const wrong = [1, 700, 5432, one.split('\n').length - 1].filter((n) => { const m = /portal\/src\/(\S+):(\d+)/.exec(run('where', String(n)).said); return !m || get(`portal/src/${m[1]}`).split('\n')[m[2] - 1] !== one.split('\n')[n - 1]; });
  ok('where finds the line of index.js in its named file', !wrong.length && run('where', '9999999').code === 1, String(wrong));
  const pub = at('public/portal/src'); const p = run('public', pub);
  ok('the public copy is the released files, their index, and the portal people get', p.code === 0 && fs.readFileSync(path(pub, 'index.js'), 'utf8') === shipped && fs.readdirSync(pub).length === out.length + 2 && !fs.readdirSync(pub).some((f) => /not-released/.test(fs.readFileSync(path(pub, f), 'utf8'))), p.said);
  ok('and it is never written over a folder that is there', run('public', pub).code !== 0);
  fs.cpSync(at('portal/bin'), at('public/portal/bin'), { recursive: true });
  ok('and the same check passes there', /^source: /.test(spawnSync(process.execPath, [at('public/portal/bin/join.mjs'), 'check'], { encoding: 'utf8' }).stdout));
// ---- the tests that go with the public copy ----
{ const to = at('public tests'); execFileSync('node', [path(ROOT, 'portal/bin/public-tests.mjs'), to]); const has = fs.readdirSync(to), get = (f) => fs.readFileSync(path(to, f), 'utf8'), asked = get('run.sh').match(/^for t in (.*); do$/m)[1].split(' '), tests = has.filter((f) => f.endsWith('.mjs'));
  ok('the public tests: run.sh asks for exactly the ones that are there, and no held part has one', asked.every((t) => has.includes(`${t}.mjs`)) && !tests.some((f) => /^\s*\/\/ <\/?not-released/m.test(get(f))) && !has.some((f) => /^sec-review-/.test(f)), asked.filter((t) => !has.includes(`${t}.mjs`)).join(' '));
  const missing = tests.flatMap((f) => [...get(f).matchAll(/from '(\.\/[^']+)'/g)].filter((m) => !fs.existsSync(path(to, m[1]))).map((m) => `${f} ${m[1]}`)); ok('the public tests: none of them needs a file that stays here', !missing.length, missing.join(', ')); }

// ---- the public copy is made from the commit (the review of 2026-12-29, findings 20 and 34) ----
if (fs.existsSync(path(ROOT, 'portal/publish-public.sh'))) {
  const here = at('mine'), out = at('theirs'), up = at('up.git'), git = (cwd, ...a) => execFileSync('git', ['-c', 'user.name=Lea', '-c', 'user.email=1+lea@users.noreply.github.com', '-c', 'init.defaultBranch=main', ...a], { cwd, stdio: ['ignore', 'pipe', 'pipe'] }).toString();
  // This repo as it stands, in a copy with a commit of its own; and a public repo beside it that is a folder here.
  let list = null; try { list = execFileSync('git', ['ls-files', '-z'], { cwd: ROOT, stdio: ['ignore', 'pipe', 'ignore'] }).toString().split('\0').filter(Boolean); } catch { /* an export has no git */ }
  if (list && list.length) for (const f of list) { if (fs.existsSync(path(ROOT, f))) { fs.mkdirSync(path(here, f, '..'), { recursive: true }); fs.copyFileSync(path(ROOT, f), path(here, f)); fs.chmodSync(path(here, f), fs.statSync(path(ROOT, f)).mode); } }
  else for (const f of ['portal', 'directory', 'haah', 'bin', 'door', 'VERSION', 'LICENSE', 'CHANGELOG.md', 'README.md', '.gitignore']) if (fs.existsSync(path(ROOT, f))) fs.cpSync(path(ROOT, f), path(here, f), { recursive: true, filter: (x) => !/node_modules|deps|_build/.test(x) });
  git(here, 'init', '-q'); git(here, 'add', '-A'); git(here, 'commit', '-q', '-m', 'as it stands'); fs.mkdirSync(up); git(up, 'init', '-q', '--bare');
  const fresh = (email) => { fs.rmSync(out, { recursive: true, force: true }); fs.mkdirSync(out); git(out, 'init', '-q'); git(out, 'remote', 'add', 'origin', up); git(out, 'config', 'user.name', 'Lea'); git(out, 'config', 'user.email', email); };
  const send = () => { const r = spawnSync('bash', [path(here, 'portal/publish-public.sh'), '--unreleased', out, 'a rehearsal'], { encoding: 'utf8', env: { ...process.env, REHEARSAL: '1', GIT_CONFIG_GLOBAL: '/dev/null' } }); return { code: r.status, said: `${r.stdout}${r.stderr}` }; };
  const went = () => { try { return git(up, 'ls-tree', '-r', '--name-only', 'main').split('\n').filter(Boolean); } catch { return []; } };
  // Left lying in the folder and in no commit: a new file, one git ignores, and a change to a file that is there.
  const LEFT = ['portal/create-mazel/notes.txt', 'portal/test/scratch.txt', 'haah/draft.txt', 'portal/anywhere/draft.txt', 'directory/draft.txt', 'portal/bin/draft.txt']; for (const f of LEFT) fs.writeFileSync(path(here, f), 'left lying here'); fs.writeFileSync(path(here, '.git/info/exclude'), 'draft.txt\n'); fs.appendFileSync(path(here, 'portal/create-mazel/README.md'), '\nleft lying here\n');
  fresh('lea@home.example'); const r = send(), files = went(); ok('the public copy goes out from a commit', r.code === 0 && files.length > 50, r.said.slice(-400));
  ok('20 nothing that lies in the folder and is in no commit goes with it', files.length > 50 && !LEFT.some((f) => files.includes(f)), LEFT.filter((f) => files.includes(f)).join(' ')); ok('20 nor a change that is in no commit', files.length > 50 && !/left lying here/.test(git(up, 'show', 'main:portal/create-mazel/README.md')));
  ok('34 what is only for the people who build this stays here', files.length > 50 && !files.some((f) => /test-portal\.mjs|test\/people|real-names/.test(f)), files.filter((f) => /test-portal\.mjs|test\/people|real-names/.test(f)).join(' '));
  // A name from the list, in a file of the commit; then an address of a person, which this computer would put on the commit. Neither goes out.
  const WHO = ['Quenby', 'Marsh'].join(' '), names = path(here, 'bin/real-names.txt'), n0 = git(up, 'rev-parse', 'main'); fs.appendFileSync(names, `${WHO}\n`); fs.writeFileSync(path(here, 'haah/about.txt'), `Asked for by ${WHO.toLowerCase()}.\n`); git(here, 'add', 'bin', 'haah/about.txt'); git(here, 'commit', '-q', '-m', 'a name'); const w = send(); ok('34 a name on the list stops it, whatever its capitals', w.code !== 0 && /names a real person/.test(w.said) && /about\.txt/.test(w.said) && git(up, 'rev-parse', 'main') === n0, w.said.slice(-300));
  git(here, 'rm', '-q', 'haah/about.txt'); git(here, 'commit', '-q', '-m', 'gone'); git(up, 'update-ref', '-d', 'refs/heads/main'); fresh('lea@home.example'); const e = send(), who = went().length ? git(up, 'log', '--format=%an <%ae> %cn <%ce>', 'main').trim() : ''; ok('34 every commit that goes out is Mazel\'s own, whatever address this computer uses', e.code === 0 && who === 'Mazel <support@mazel.ai> Mazel <support@mazel.ai>', who || e.said.slice(-300));
}

} finally { fs.rmSync(tmp, { recursive: true, force: true }); }

if (fs.existsSync(path(ROOT, 'portal/words/build.mjs'))) for (const b of ['words', 'look']) {
  let said = ''; try { said = execFileSync(process.execPath, [path(ROOT, `portal/${b}/build.mjs`), 'check'], { encoding: 'utf8' }); } catch (e) { said = `${e.stdout}`; }
  ok(`the ${b} in the named files are their source`, /source$/m.test(said), said);
}
console.log(`\n${pass} passed, ${fail} failed`); process.exit(fail ? 1 : 0);
