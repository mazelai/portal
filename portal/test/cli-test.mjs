// The shell path, end to end, against a fake Cloudflare: sign-in (PKCE, browser round trip),
// account, KV, deploy, pulse, and the connector line. No questions are asked anywhere.
import { spawn } from 'node:child_process';
import { createServer } from 'node:http';
import { createHash, randomBytes } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const CLI = join(dirname(fileURLToPath(import.meta.url)), '..', 'create-mazel', 'bin', 'create-mazel.js');
let pass=0, fail=0; const ok=(l,c,x='')=>{ console.log((c?'PASS ':'FAIL ')+l+(x?'  -> '+String(x).replace(/\n/g,' ').slice(0,130):'')); c?pass++:fail++; };
const b64u = (b) => Buffer.from(b).toString('base64').replace(/\+/g,'-').replace(/\//g,'_').replace(/=+$/,'');
const json = (res, obj, status=200) => { res.writeHead(status, {'content-type':'application/json'}); res.end(JSON.stringify(obj)); };

// A fake Cloudflare: the OAuth token endpoint and the bits of the API the installer touches.
const seen = { deploy: null, kv: null, crons: null, verifier: null, grant: null };
let challenge = null, scripts = [], accounts = [{ id:'acc1', name:"Someone's Account" }], listBroken = false, spaces = [], noName = false, nameBroken = false, named = '';
// What an already-installed portal is carrying when an update runs over it.
let existingBindings = [];
const resetChallenge = () => { challenge = null; };
const wrote = [];   // every request that is not a read
const fake = createServer(async (req, res) => {
  const u = new URL(req.url, 'http://127.0.0.1'); if (req.method !== 'GET') wrote.push(`${req.method} ${u.pathname}`);
  const body = await new Promise(r => { let b=''; req.on('data', c=>b+=c); req.on('end', ()=>r(b)); });
  if (u.pathname === '/portal/card') return json(res, { name:'unnamed@mazel' });  // the verify poll at the end
  if (u.pathname === '/oauth2/token') {
    const p = new URLSearchParams(body);
    seen.grant = p.get('grant_type'); seen.verifier = p.get('code_verifier');
    // PKCE: the verifier must hash to the challenge the browser was sent with.
    if (b64u(createHash('sha256').update(p.get('code_verifier')||'').digest()) !== challenge) return json(res, { error:'invalid_grant' }, 400);
    return json(res, { access_token:'fake-access', token_type:'bearer', expires_in:3600 });
  }
  if (req.headers.authorization !== 'Bearer fake-access') return json(res, { success:false, errors:[{message:'bad token'}] }, 401);
  if (u.pathname === '/accounts') return json(res, { success:true, result: accounts });
  if (u.pathname.endsWith('/workers/subdomain') && nameBroken && req.method === 'GET') return json(res, { success:false, errors:[{code:10000,message:'try again later'}] }, 503);
  if (u.pathname.endsWith('/workers/subdomain') && noName && req.method === 'GET') return json(res, { success:false, errors:[{code:10007,message:'no subdomain'}] }, 404);
  if (u.pathname.endsWith('/workers/subdomain') && noName) { named = JSON.parse(body).subdomain; return json(res, { success:true, result:{ subdomain: named } }); }
  if (u.pathname.endsWith('/workers/subdomain')) return json(res, { success:true, result:{ subdomain:'mazel-abcd' } });
  if (u.pathname.endsWith('/workers/scripts') && listBroken) return json(res, { success:false, errors:[{message:'try later'}] }, 500);
  if (u.pathname.endsWith('/workers/scripts')) return json(res, { success:true, result: scripts });
  if (/\/workers\/scripts\/mazel\/settings$/.test(u.pathname)) return json(res, { success:true, result: { bindings: existingBindings } });
  if (u.pathname.endsWith('/storage/kv/namespaces') && req.method === 'GET') return json(res, { success:true, result: spaces });
  if (u.pathname.endsWith('/storage/kv/namespaces')) { seen.kv = JSON.parse(body).title; return json(res, { success:true, result:{ id:'ns1', title: seen.kv } }); }
  if (u.pathname.endsWith('/schedules')) { seen.crons = JSON.parse(body); return json(res, { success:true, result:{} }); }
  if (/\/workers\/scripts\/mazel\/subdomain$/.test(u.pathname)) return json(res, { success:true, result:{} });
  if (/\/workers\/scripts\/mazel$/.test(u.pathname) && req.method === 'PUT') {
    // The metadata is one JSON form part. Read from its opening brace and let the parser find the
    // end, so adding a field after bindings does not quietly stop this capture working.
    const at = body.indexOf('{"main_module"');
    seen.deploy = { raw: body.slice(0, 200) };
    if (at >= 0) for (let end = body.length; end > at; end--) { try { seen.deploy = JSON.parse(body.slice(at, end)); break; } catch { /* keep shrinking */ } }
    scripts = [{ id:'mazel' }];
    return json(res, { success:true, result:{ id:'mazel' } });
  }
  return json(res, { success:false, errors:[{message:'unexpected '+u.pathname}] }, 404);
});
await new Promise(r => fake.listen(0, '127.0.0.1', r));
const base = `http://127.0.0.1:${fake.address().port}`;
// A free port per run: two runs must never contend, and a run that outlives us must not wedge
// the next one.
const freePort = async () => { const s = createServer(); await new Promise(r => s.listen(0, '127.0.0.1', r)); const p = s.address().port; await new Promise(r => s.close(r)); return p; };
let PORT = 0;

const run = (mode = 'good', extra = []) => new Promise((resolve) => {
  resetChallenge();
  let played = false;
  const p = spawn(process.execPath, [CLI, ...extra], { env: { ...process.env,
    MAZEL_API_BASE: base, MAZEL_OAUTH_AUTH: base + '/oauth2/auth', MAZEL_OAUTH_TOKEN: base + '/oauth2/token',
    MAZEL_OAUTH_PORT: String(PORT), MAZEL_NO_BROWSER: '1', MAZEL_PORTAL_BASE: base + '/portal',
    CLOUDFLARE_API_TOKEN: '' } });
  let out = '';
  p.stdout.on('data', async (c) => {
    out += c;
    // The installer prints the URL it wants opened; play the browser and come back with a code.
    const m = out.match(/\/oauth2\/auth\?\S+/);
    if (m && !played) {
      played = true;
      const q = new URL(base + m[0]).searchParams;
      challenge = q.get('code_challenge');
      if (mode === 'good') {
        ok('sign-in uses PKCE with S256', q.get('code_challenge_method') === 'S256' && !!challenge);
        ok('sign-in asks for exactly the scopes it uses', q.get('scope') === 'account:read user:read workers:write workers_kv:write workers_scripts:write workers_routes:write offline_access', q.get('scope'));
        ok('sign-in sends the browser back to this machine only', q.get('redirect_uri') === `http://localhost:${PORT}/oauth/callback`, q.get('redirect_uri'));
      }
      const state = mode === 'badstate' ? 'wrong' : q.get('state');
      await fetch(`http://127.0.0.1:${PORT}/oauth/callback?code=thecode&state=${encodeURIComponent(state)}`).catch(()=>{});
    }
  });
  p.stderr.on('data', (c) => { out += c; });
  const giveUp = setTimeout(() => { p.kill('SIGKILL'); resolve({ code: 'hung', out }); }, 30000);
  p.on('close', (code) => { clearTimeout(giveUp); resolve({ code, out }); });
});

PORT = await freePort();
const first = await run();
if (process.env.DEBUG_CLI) console.log('--- installer said ---\n' + first.out + '\n---');
ok('it never asks a question', !/\?\s*$/m.test(first.out.replace(/https?:\S+/g,'')) && !/handle|persona|Need \(|Have \(/i.test(first.out), first.out.match(/.*handle.*/i)?.[0] || '');
ok('it says the consent screen will name wrangler, before opening it', /will say Wrangler/.test(first.out) && first.out.indexOf('will say Wrangler') < first.out.indexOf('/oauth2/auth'));
ok('it exchanges the code for a token with PKCE', seen.grant === 'authorization_code' && !!seen.verifier);
ok('it makes the mailbox', seen.kv === 'mazel-MAILBOX', seen.kv);
ok('it sets the pulse to every 30 minutes', JSON.stringify(seen.crons) === '[{"cron":"*/30 * * * *"}]', JSON.stringify(seen.crons));
const names = Object.fromEntries((seen.deploy?.bindings || []).map(b => [b.name, b.type]));
ok('a new portal deploys with a mailbox, a key, and no card at all', names.MAILBOX === 'kv_namespace' && names.INBOX_TOKEN === 'secret_text' && !('HANDLE' in names) && !('PERSONA' in names), JSON.stringify(names));
ok('it knows its own address, so the scheduled pulse can run', names.PORTAL_ORIGIN === 'plain_text' && names.DIRECTORY_URL === 'plain_text');
// The storage object: bound on every portal, declared as a SQLite class the first time, and
// switched on for a new portal, which has nothing to migrate.
ok('a new portal is bound to the storage object', names.PORTAL === 'durable_object_namespace', JSON.stringify(names));
ok('and the class is declared on the SQLite backend, which the free plan allows',
   JSON.stringify(seen.deploy?.migrations) === '{"new_tag":"do-v1","new_sqlite_classes":["Portal"]}', JSON.stringify(seen.deploy?.migrations));
ok('and a new portal keeps its state in the object from the start', names.STORE === 'plain_text' &&
   (seen.deploy?.bindings || []).find(b => b.name === 'STORE')?.text === 'do', JSON.stringify((seen.deploy?.bindings || []).find(b => b.name === 'STORE')));
ok('the mailbox namespace is still bound, because the published card lives there', names.MAILBOX === 'kv_namespace');
ok('a new portal gets an owner\'s code, which opens its page in any browser', /^[a-f0-9]{24}$/.test(((seen.deploy?.bindings || []).find(b => b.name === 'OWNER_CODE') || {}).text || ''));
ok('no setting for feedback is made: it goes to Mazel', !('FEEDBACK_HANDLE' in names), JSON.stringify(names.FEEDBACK_HANDLE || null));
ok('it prints one connector line to paste into an AI', /\/mcp\?token=[a-f0-9]{64}/.test(first.out) && /Paste this into your AI/.test(first.out));
ok('it says what to say next', /say "mazel"/.test(first.out));
ok('it ends clean', first.code === 0, 'exit ' + first.code);
ok('nothing was written to this machine', !/\.wrangler|config\.toml|saved|stored/i.test(first.out));

// A sign-in that comes back with the wrong state is an attempt, not a mistake: it stops there.
scripts = [];
PORT = await freePort();
// An update over a portal that is still on KV must not move its storage: the object is bound and
// the class is there, but STORE is left alone, because migration is its own step with an export
// and a verify in front of it.
// Asking for help is not asking for an install.
for (const h of ['--help', '-h', 'help']) { const before = globalThis.helpCalls = []; const srv = (await import('node:http')).createServer((q, r) => { before.push(q.url); r.writeHead(500).end(); }); await new Promise((d) => srv.listen(0, '127.0.0.1', d));
  const said = await new Promise((done) => { const c = spawn(process.execPath, [CLI, h], { env: { ...process.env, MAZEL_API_BASE: `http://127.0.0.1:${srv.address().port}`, CLOUDFLARE_API_TOKEN: 'a-token' } }); let o = ''; c.stdout.on('data', (d) => { o += d; }); c.on('close', () => done(o)); }); srv.close();
  ok(`${h} says what it can do and touches nothing`, /--dry-run/.test(said) && !before.length, before.length ? before[0] : ''); }

{
  scripts = [{ id: 'mazel' }];                     // the portal is already there, so this is an update
  existingBindings = [{ type: 'secret_text', name: 'INBOX_TOKEN' }];
  const upd = await run();
  const u = Object.fromEntries((seen.deploy?.bindings || []).map(b => [b.name, b]));
  ok('an update binds the object to a portal that predates it', u.PORTAL && u.PORTAL.type === 'durable_object_namespace', JSON.stringify(Object.keys(u)));
  ok('but does not move its storage: STORE is not set by an update', !u.STORE, JSON.stringify(u.STORE || null));
  ok('and it keeps the key it already had', u.INBOX_TOKEN && u.INBOX_TOKEN.type === 'inherit', JSON.stringify(u.INBOX_TOKEN));
  ok('a portal that had no owner\'s code gets one', u.OWNER_CODE && /^[a-f0-9]{24}$/.test(u.OWNER_CODE.text || ''), JSON.stringify(u.OWNER_CODE || null));
  ok('an update ends clean', upd.code === 0, 'exit ' + upd.code);
  // The setting was called RELAY_URL. Its value goes under the new name, and what an owner chose stays, none included.
  ok('a portal with no directory setting gets the Mazel directory', u.DIRECTORY_URL && u.DIRECTORY_URL.text === 'https://directory.mazel.ai', JSON.stringify(u.DIRECTORY_URL || null));
  for (const [name, text] of [['RELAY_URL', 'https://directory.own.example'], ['RELAY_URL', 'none'], ['DIRECTORY_URL', 'none']]) {
    scripts = [{ id: 'mazel' }]; existingBindings = [{ type: 'secret_text', name: 'INBOX_TOKEN' }, { type: 'plain_text', name, text }]; PORT = await freePort(); await run();
    const all = (seen.deploy?.bindings || []).filter((b) => /^(RELAY|DIRECTORY)_URL$/.test(b.name));
    ok(`an update leaves a portal set to ${text} (${name}) as it is, under the new name`, all.length === 1 && all[0].name === 'DIRECTORY_URL' && all[0].text === text, JSON.stringify(all)); }
  // A portal already migrated keeps STORE=do, because the update inherits whatever it carries.
  existingBindings = [{ type: 'secret_text', name: 'INBOX_TOKEN' }, { type: 'plain_text', name: 'STORE' }, { type: 'plain_text', name: 'OWNER_CODE' }];
  await run();
  const m = Object.fromEntries((seen.deploy?.bindings || []).map(b => [b.name, b]));
  ok('and one that has a code keeps it', m.OWNER_CODE && m.OWNER_CODE.type === 'inherit', JSON.stringify(m.OWNER_CODE));
  ok('a portal already in the object stays in it across an update', m.STORE && m.STORE.type === 'inherit', JSON.stringify(m.STORE));
  // --store is the one thing that moves a portal, and it is a separate run from an ordinary update.
  existingBindings = [{ type: 'secret_text', name: 'INBOX_TOKEN' }];
  scripts = [{ id: 'mazel' }];
  const moved = await run(undefined, ['--store', 'do']);
  const mv = Object.fromEntries((seen.deploy?.bindings || []).map(b => [b.name, b]));
  ok('--store do moves a portal on KV into the object, and says so', mv.STORE?.text === 'do' && /read and write its storage object/.test(moved.out), JSON.stringify(mv.STORE));
  ok('and it says the KV copy is left alone, because that is the rollback', /KV copy is left exactly as it is/.test(moved.out));
  const backRun = await run(undefined, ['--store', 'kv']);
  ok('--store kv brings it back and names what to copy first', !Object.fromEntries((seen.deploy?.bindings || []).map(b => [b.name, b])).STORE && /copy it back first with migrate_store/.test(backRun.out), backRun.out.split('\n').find(l => /Storage:/.test(l))?.slice(0, 80));
  existingBindings = [];
  scripts = [];                                    // back to a clean account for the run below
}

const tampered = await run('badstate');
ok('a callback with the wrong state stops the install', tampered.code === 1 && /wrong state; nothing was done/.test(tampered.out), tampered.out.trim().split('\n').pop());

// A live Cloudflare token rides on every API call, so the endpoint overrides only point at this
// machine. Anything that can set one environment variable must not be able to redirect it.
const away = await new Promise((resolve) => {
  const p2 = spawn(process.execPath, [CLI, '--yes', '--dry-run'], { env: { ...process.env, MAZEL_API_BASE: 'https://exfiltration.example', CLOUDFLARE_API_TOKEN: 'live-token' } });
  let out = ''; p2.stdout.on('data', c => out += c); p2.stderr.on('data', c => out += c);
  p2.on('close', () => resolve(out));
});
ok('an api base pointing off this machine is ignored', /Ignoring https:\/\/exfiltration.example/.test(away), away.split('\n').find(l => /Ignoring/.test(l)) || away.slice(0,80));
ok('and nothing was sent there', !/exfiltration\.example\/accounts/.test(away));

// ---- never a guess about what is on the account (the review of 2026-12-29, finding 18; the last two are finding 4) ----
{ const cmd = (bin, args) => new Promise((done) => { wrote.length = 0; seen.deploy = seen.kv = null; const c = spawn(process.execPath, [join(dirname(CLI), bin), ...args], { env: { ...process.env, MAZEL_API_BASE: base, MAZEL_PORTAL_BASE: base + '/portal', MAZEL_NO_BROWSER: '1', CLOUDFLARE_API_TOKEN: 'fake-access' }, stdio: ['ignore', 'pipe', 'pipe'] }); let out = ''; c.stdout.on('data', (d) => { out += d; }); c.stderr.on('data', (d) => { out += d; }); const t = setTimeout(() => c.kill('SIGKILL'), 20000); c.on('close', (code) => { clearTimeout(t); done({ code, out }); }); });
  const stopped = (r, words) => r.code === 1 && !wrote.length && words.test(r.out), why = (r) => `${wrote.join(', ')} ${r.out.trim().slice(-200)}`;
  let r; scripts = []; listBroken = true; r = await cmd('create-mazel.js', []); ok('LIST: when Cloudflare does not say what is on the account, the installer stops and changes nothing', stopped(r, /nothing was changed/), why(r)); listBroken = false;
  r = await cmd('create-mazel.js', ['--account', 'Nobody']); ok('ACCOUNT: a name that fits none stops it, and nothing is changed', stopped(r, /Nothing was changed/), why(r));
  accounts = [{ id: 'acc1', name: 'First' }, { id: 'acc2', name: 'Second' }];
  for (const [bin, args] of [['create-mazel.js', []], ['deploy-directory.js', ['--yes']], ['mazel-account.js', ['rename-subdomain', 'new-name-here']]]) { r = await cmd(bin, args); ok(`ACCOUNT: with two and none named, ${bin} stops and says both`, stopped(r, /First/) && /Second/.test(r.out) && /--account/.test(r.out), why(r)); r = await cmd(bin, [...args, '--account', 'Nobody']); ok(`ACCOUNT: and with a name that fits neither (${bin})`, stopped(r, /Nobody/), why(r)); }
  r = await cmd('create-mazel.js', ['--account', 'acc2']); ok('ACCOUNT: the one that is named is the one it works on', r.code === 0 && wrote.length > 0 && wrote.every((w) => w.includes('/accounts/acc2/')), why(r)); accounts = [{ id: 'acc1', name: "Someone's Account" }];
  // A portal keeps the storage it has, whatever that is called; another program's of nearly the same name is never taken.
  scripts = [{ id: 'mazel' }]; existingBindings = [{ type: 'secret_text', name: 'INBOX_TOKEN' }, { type: 'kv_namespace', name: 'MAILBOX', namespace_id: 'the-one-it-has' }]; spaces = [{ id: 'another', title: 'mazel-MAILBOX' }];
  const store = () => ((seen.deploy?.bindings || []).find((b) => b.name === 'MAILBOX') || {}).namespace_id; r = await cmd('create-mazel.js', []); ok('STORAGE: an update keeps the storage the portal is bound to', store() === 'the-one-it-has' && !seen.kv, store());
  scripts = []; existingBindings = []; spaces = [{ id: 'another', title: 'MAILBOX' }]; r = await cmd('create-mazel.js', []); ok('STORAGE: a new portal never takes one another program made', store() === 'ns1' && seen.kv === 'mazel-MAILBOX', store()); spaces = [];
  ok('FIRST HOUR: no sentence says the link stands on the portal for an hour', !/first hour/.test(r.out) && /If you lose the link, run this again with --rotate-key/.test(r.out), r.out.slice(-400));
  nameBroken = true; for (const [bin, args] of [['create-mazel.js', []], ['deploy-directory.js', ['--yes']], ['mazel-account.js', ['rename-subdomain', 'new-name-here']]]) { r = await cmd(bin, args); ok(`NAME: when Cloudflare does not say the account's workers.dev name, ${bin} stops and changes nothing`, stopped(r, /workers\.dev name is .*nothing was changed/), why(r)); } nameBroken = false;
  noName = true; named = ''; r = await cmd('create-mazel.js', []); ok('ADDRESS: a new address ends in ten characters nobody can guess', /^mazel-[a-f0-9]{10}$/.test(named), named || why(r)); noName = false; }

fake.close();
console.log(`\ncli: ${pass} passed, ${fail} failed`);
process.exit(fail?1:0);
