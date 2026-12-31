// Nothing that points at a directory goes out before that directory answers. The publish script and npm both ask this first.
//   node portal/bin/directory-live.mjs
import { readFileSync } from 'node:fs';
const src = readFileSync(new URL('../src/04-private-card.js', import.meta.url), 'utf8'), at = process.env.DIRECTORY_TO_CHECK || src.match(/const DEFAULT_DIRECTORY = "([^"]+)"/)[1], was = src.match(/const DIRECTORY_BEFORE = "([^"]+)"/)[1];
const ask = (u) => fetch(u, { headers: { 'user-agent': 'Mazel-publish/1.0 (+https://mazel.ai)' }, signal: AbortSignal.timeout(15000) });
// The one before may still be on the version that knew only the old address of its key.
const of = async (u) => { let r = await ask(`${u}/.well-known/directory.json`); if (r.status === 404) r = await ask(`${u}/.well-known/relay.json`); if (!r.ok) throw new Error(`HTTP ${r.status}`); return r.json(); };
try {
  const now = await of(at); if (!now.publicKey) throw new Error('it is not a Mazel directory');
  const before = process.env.DIRECTORY_TO_CHECK ? now : await of(was); if (before.publicKey !== now.publicKey) throw new Error(`${was} is another directory, and portals out there still ask that one`);
  console.log(`${at} answers (directory ${now.version}).`);
} catch (e) { console.error(`Nothing was published. New portals would ask ${at}, and it does not answer as the directory yet (${e.cause ? e.cause.code || e.message : e.message}).`); process.exit(1); }
