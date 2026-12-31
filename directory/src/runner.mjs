// The part of directory.mjs that is not the directory: a table on a disk, a front door and three commands.
// build.mjs puts this file and the directory together into one file.

import { createServer } from 'node:http';
import { lookup } from 'node:dns/promises';
import { isIP } from 'node:net';
import { homedir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import fs from 'node:fs';

// ---- the table ----
// SQLite, which is part of Node, in the four calls the directory uses. Every call waits until it is on the disk.
export async function openTable(path) {
  const warn = process.emitWarning; process.emitWarning = (w, ...more) => (/SQLite/.test(String(w)) ? undefined : warn.call(process, w, ...more));
  let sqlite; try { sqlite = await import('node:sqlite'); } catch { throw new Error('this needs Node 22.13 or later'); } finally { process.emitWarning = warn; }
  if (path !== ':memory:' && !fs.existsSync(path)) fs.closeSync(fs.openSync(path, 'a', 0o600));          // it holds the directory's key: for this user only
  const db = new sqlite.DatabaseSync(path), made = new Map();
  if (path !== ':memory:') db.exec('PRAGMA journal_mode = WAL; PRAGMA synchronous = FULL; PRAGMA busy_timeout = 5000');
  const run = (text, x) => { let s = made.get(text); if (!s) made.set(text, s = db.prepare(text)); return { results: s.all(...x) }; };
  const prepare = (text, x = []) => ({ text, x, bind: (...y) => prepare(text, y), all: async () => run(text, x) });
  return { prepare, sqlite: db, close: () => db.close(), async batch(list) { db.exec('BEGIN IMMEDIATE'); try { const out = list.map((s) => run(s.text, s.x)); db.exec('COMMIT'); return out; } catch (e) { db.exec('ROLLBACK'); throw e; } } };
}

// @@CALLING-OUT@@

// ---- the front door ----
const MOST = 64 * 1024;          // the directory takes 16 KB; anything far over that is not read to its end
export const frontDoor = (directory, DB, origin) => createServer(async (req, res) => {
  try {
    const chunks = []; let size = 0;
    for await (const c of req) { size += c.length; if (size > MOST) { res.writeHead(413, { connection: 'close' }).end(); return; } chunks.push(c); }
    const headers = new Headers(); for (const k of ['content-type', 'accept']) if (req.headers[k]) headers.set(k, req.headers[k]);
    const r = await directory.fetch(new Request(origin + (req.url.startsWith('/') ? req.url : '/'), { method: req.method, headers, ...(chunks.length && !['GET', 'HEAD'].includes(req.method) ? { body: Buffer.concat(chunks) } : {}) }), { DB });
    res.writeHead(r.status, Object.fromEntries(r.headers)); res.end(Buffer.from(await r.arrayBuffer()));
  } catch (e) { console.error(new Date().toISOString(), e.message); if (!res.headersSent) res.writeHead(500, { 'content-type': 'application/json' }); res.end('{"error":"this directory could not answer"}'); }
});

const HELP = `node directory.mjs start --url https://directory.example.com    run the directory
  --port 8788         the port it answers on
  --host 127.0.0.1    the address it answers on. Put a web server with a certificate in front of it
  --dir ~/.mazel-directory   where it keeps its table
node directory.mjs load FILE     put a copy of another directory in, before the first start
node directory.mjs copy FILE     make such a copy. It holds the directory's private key`;
export async function main(directory, argv = process.argv.slice(2)) {
  const opt = (n, d) => { const i = argv.indexOf(`--${n}`); return i > -1 && argv[i + 1] ? argv[i + 1] : d; }, [what, file] = argv;
  if (!['start', 'load', 'copy'].includes(what) || (what !== 'start' && (!file || file.startsWith('--')))) { console.log(HELP); return what ? 1 : 0; }
  const dir = resolve(opt('dir', join(homedir(), '.mazel-directory'))); fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
  let DB; try { DB = await openTable(join(dir, 'directory.db')); } catch (e) { console.error(e.message); return 1; }
  try {
    if (what === 'load') { const n = await directory.copyIn({ DB }, fs.readFileSync(file, 'utf8')); console.log(`Put in: ${n.names} usernames and ${n.lines} lines.`); return 0; }
    if (what === 'copy') { fs.writeFileSync(file, await directory.copyOut({ DB }), { mode: 0o600, flag: 'wx' }); console.log(`Written: ${file}. It holds this directory's private key.`); return 0; }
  } catch (e) { console.error(e.message); return 1; } finally { if (what !== 'start') DB.close(); }
  const port = Number(opt('port', 8788)), host = opt('host', '127.0.0.1'), origin = opt('url', `http://localhost:${port}`).replace(/\/+$/, '');
  globalThis.fetch = guardedFetch(globalThis.fetch);          // it calls addresses strangers give it, and never one on the network it stands in
  const door = frontDoor(directory, DB, origin);
  await new Promise((up, not) => { door.once('error', not); door.listen(port, host, up); }).catch((e) => { console.error(e.message); process.exit(1); });
  console.log(`The directory answers at ${origin} (${host}:${port}).`);
  for (const s of ['SIGINT', 'SIGTERM']) process.on(s, () => { door.close(() => { DB.close(); process.exit(0); }); door.closeIdleConnections(); setTimeout(() => process.exit(0), 3000).unref(); });
  return null;
}
