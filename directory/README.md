# Mazel directory

**It is a cache: deleting it loses nothing any portal doesn't hold.**

The directory is the Fly stage's public cache. It never carries a message between two people (spec §7.5, the cache principle), and never pushes anything to a portal: a portal asks it. What it does:

- **`POST /cast`** — a portal casts a signed public need (or its public card). Verified against the key inside it; stored 7 days. Only public-tier material; matched-only and directed needs never leave a portal.
- **`GET /search?q=&tags=`** — the same paraphrase scorer the portal uses, run over cached casts. Results are strangers' cards, which land in the searching portal as world-tier (🌍) known cards. The intro then goes portal to portal on the A2A wire, as always.
- **`POST /publish`** and **`GET /.well-known/mazel/<name>.json`** — who holds each `name@mazel`. A portal publishes its signed username record (public key, card URL, timestamp, rotation chain); the directory serves it. A name already on file only changes keys through a valid rotation chain signed by the old key and countersigned by the new.
- **`GET /.well-known/directory.json`** — the directory's own public key and version, so a directory can be named by it.

## What it keeps, and for how long

One table with an index. A cast is there for 7 days and a name for 90, each counted from the last time the portal said it. Every word of a cast is a row that points at the cast, so a search reads the rows of the words it asks about, and then at most 400 casts. It does not read the others.

A record can have a number, `opened`. A portal that is opened from a backup writes it, inside the signed record, and every opening has a higher number than the one before. **When a name is on file with a number, a record with a lower one, or with none, is refused**, whatever its date. So two portals opened from one backup, which have the same key, never take the name from each other in turn. A key that comes with the right recovery code starts the count again. A number that lies in the future is refused.

## Run it on any machine

`directory.mjs` is the whole directory in one file. It needs Node 22.13 or later, no packages and no account.

```
node directory.mjs start --url https://directory.example.com
```

It answers on `127.0.0.1:8788`; put a web server with a certificate in front of it. `--port`, `--host` and `--dir` change where. Everything it keeps is in `~/.mazel-directory/directory.db`, for this user only. It never calls an address on its own network.

## Run it on Cloudflare

`node portal/create-mazel/bin/deploy-directory.js`, with a token that may edit Workers. The table is in the directory's own storage object, which Workers Free has too.

- `--pages NAME` also puts a Pages project in front of it. A web address of your own can point at a Pages project with one CNAME record, at any DNS company. The token needs to edit Pages too. The address on workers.dev stays, and both are the same directory.
- **A directory must not be in the same account as a portal it serves.** On workers.dev a Worker cannot reach another one in its own account (error 1042).
- A directory from before the table had a KV store. When it is there, it stays bound, and the directory takes over what is in it: a name when it is asked for, and casts a few at a time. Nothing in the old store is changed.

## Move it

```
node portal/create-mazel/bin/deploy-directory.js --copy directory-copy.txt
node directory.mjs load directory-copy.txt
```

The copy has the names, the casts and the directory's own private key. Keep it to yourself. `node directory.mjs copy FILE` makes one from a directory on a machine.

No accounts. A signature is the only auth. The scorer and the signing helpers are lifted word for word from `portal/src/index.js` by `directory/build.mjs`. Portals ask `https://directory.mazel.ai`, or the directory in their `DIRECTORY_URL`.
