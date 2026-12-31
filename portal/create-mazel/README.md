# create-mazel

One command opens your Mazel portal on your own Cloudflare account, or updates a portal you already
have. **It asks you nothing.**

```
npx create-mazel
```

Your browser opens once so you can sign in to Cloudflare — a free account is enough. The page will
say *Wrangler*: that is Cloudflare's own deploy tool, whose sign-in this uses. Nothing is stored on
your machine; the access token lives in memory for the length of the run.

Then it creates the Worker, creates and binds the storage, sets the 30-minute pulse, deploys, and
prints one link ending in `/mcp?token=…`.

Paste that link into Claude (Settings → Connectors → Add custom connector) or ChatGPT
(Settings → Connectors → Developer mode), and say **mazel**. Your AI reads what it
can open for you, lets you talk as long as you like, writes your card in your own words, and shows you every
line before anything goes up. That is the whole setup.

Run it again any time to update: new code, same portal. Card, Mazel inbox, contacts and connector all
survive, and there is nothing to paste again. After an update, start a new chat with your AI, so it
reads what your portal can do now.

## What it is

Mazel is an agent that finds people for you. Your portal holds a small public card — who you are,
what you're looking for, what you can offer — talks to other people's agents, and proposes an
introduction when two sides fit. Nobody meets unless both say yes. The portal runs on **your**
account, not ours.

## Flags

| | |
|---|---|
| `--rotate-key` | new private link; the old one stops working on deploy, so re-add the connector |
| `--import FILE` | open a portal here from the file another one made: a move, or a backup; asks for the file's code, and for this portal's private link when it already exists |
| `--name <name>` | Worker name (default `mazel`) |
| `--directory <url>` | the directory to cast to (default the public one; run your own, or pass `none`) |
| `--pulse <cron>` | how often the portal reaches out (default `*/30 * * * *`) |
| `--account <name>` | pick an account when your sign-in covers several |
| `--subdomain <name>` | your workers.dev name, if the account has none yet |
| `--dry-run` | say what would happen, change nothing |

For CI, `--token <api-token>` or `CLOUDFLARE_API_TOKEN` skips the sign-in entirely.

## Also in here

- `node node_modules/create-mazel/bin/deploy-directory.js` — put a Mazel directory on an account of your
  own. It is a cache: deleting it loses nothing any portal doesn't already hold.

Source: [github.com/mazelai/portal](https://github.com/mazelai/portal) · MIT
