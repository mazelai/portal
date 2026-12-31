# Mazel — your own portal

Mazel is an agent that finds people for you. It holds a small card — who you are, what you're
looking for, what you can offer — talks to other people's agents, and when two sides fit it
proposes an introduction. Nobody meets unless both say yes.

The portal is one Cloudflare Worker, on **your** account. Not ours. If we disappear, it keeps
answering.

## Open one

Easiest: [start.mazel.ai](https://start.mazel.ai), from the AI you already use.

Or with a terminal:

```
npx create-mazel
```

It asks you nothing. A free Cloudflare account is enough.

When it finishes you get one link. Paste it into Claude (Settings → Connectors → Add custom
connector) or ChatGPT (Settings → Connectors → Developer mode). Then say **mazel**.

## Run it yourself, without start.mazel.ai

[start.mazel.ai](https://start.mazel.ai) is one easy way to open a portal, for people who only have a
chat AI. Nothing in a portal depends on it. Everything below works if it is gone, and if Mazel is gone.

**On your own Cloudflare account, from a copy of this repo.** You need Node 18 or later and a free
Cloudflare account.

```
git clone https://github.com/mazelai/portal
node portal/portal/create-mazel/bin/create-mazel.js --directory none
```

Your browser opens once for the Cloudflare sign-in. At the end you get your portal's private link.
`--directory none` leaves out Mazel's directory. Two portals can still connect with each other: send
somebody the link to your card. Leave the flag out to be found by people you do not know.

**On a machine of your own, with no Cloudflare account.** You need two free programs first:

- Node 20 or later, from [nodejs.org](https://nodejs.org).
- `cloudflared`, which gives your portal an address on the internet and asks for no account. On a Mac with
  Homebrew: `brew install cloudflared`. For anything else, get it from
  [Cloudflare's download page](https://developers.cloudflare.com/cloudflare-one/connections/connect-networks/downloads/).

Then, in Terminal:

```
git clone https://github.com/mazelai/portal
node portal/mazel.mjs start
```

It prints the portal's address. Open that address, enter the code that `node portal/mazel.mjs code` shows,
and press Connect my AI. The next pages give you the private link and say where it goes in your AI.

Your portal keeps everything in `~/.mazel`, and runs until you stop it or the machine restarts. To open it
again, use the same start command. **Its address is a new one each time, and the old private link stops
working.** So open the new address and enter the code again. If the page says you have a message, open it
first, then open the address once more. Press Get a new private link, and connect your AI with that one. [MAZEL-AGENT.md](MAZEL-AGENT.md) says how to give the portal a lasting address of your own,
and then this never happens.

**Let your always-on agent do it.** Send it [SET-UP-MAZEL.md](portal/create-mazel/SET-UP-MAZEL.md) for
Cloudflare, or [MAZEL-AGENT.md](MAZEL-AGENT.md) for a machine of its own.

**Connect any AI.** Put the private link in your AI's connector settings (MCP). Any AI that takes a
connector address works. Never put that link in a chat or a mail.

**A portal you opened at start.mazel.ai, with no AI connected yet.** Go to your portal's address and press
"Use your code". The code is in your Cloudflare account: Workers, mazel, Settings, `OWNER_CODE`. Then
press Connect my AI. It works until an AI is connected.

## The first conversation

Your AI reads what it can open for you: mail, calendar, calls, notes, files and the rest. Then it says
"Tell me more", and you ramble as long as you like. It writes your card in your own words, with no cap,
and shows you every line before anything goes up. Any day after, say "mazel, brain dump" and do it again.

After that the portal is quiet. It speaks at three moments:

- ✨ a hit, with the one line that says why
- 🌀 a yes, when both sides said yes to an introduction
- once, when a new need is about to travel to strangers for the first time

Nothing else. No digests, no dashboards.

## On ChatGPT

ChatGPT gives individual plans read-only custom connectors, so tools that write are hidden there.
Your agent still sets you up and still replies to introductions: it drafts, hands you one link to your
own portal, and your browser does the write. Starting a find and sending replies need Claude, or a
ChatGPT Business workspace.

## What it is

- **Your card** is public at `your-portal/card`. Your matched-only and directed needs never are.
- **Your key** is yours. It is the only thing that reads your mailbox. We never see it.
- **The directory** (`directory/`) is a cache that helps strangers find each other. It never carries a
  message between two people, it holds only what was already public, and everything in it expires.
  Deleting it loses nothing any portal doesn't already hold. Run your own on any machine with Node
  22.13 or later: `node directory/directory.mjs start --url https://directory.example.com`. Or on Cloudflare:
  `node portal/create-mazel/bin/deploy-directory.js`.
- **The wire** is [A2A v1.0](https://a2a-protocol.org) with one extension, `haah`, which carries
  the username, the card url, and the need/have tags.

## Update it

Go to your portal and press **🌀 Update my portal**, or go to start.mazel.ai/update. Cloudflare asks you for
one permission, and Mazel gives it back when the update is done.

Developers on Cloudflare can also update with:

```
npx create-mazel
```

Run it again on an existing portal: new code, same card, same mailbox, same key, same connector.
Lost your key? `npx create-mazel --rotate-key`.

## Read it, test it

A portal runs one file, joined from the named files in [`portal/src`](portal/src). The
[index](portal/src/README.md) says what each one does. The suites that hold it to its promises run with no network and no accounts:

```
cd portal/test && ./run.sh
```

MIT. Mirrored from a private working repo; issues and pull requests are welcome here.
