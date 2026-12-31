# The portal's source

| File | What it does |
| --- | --- |
| [`01-storage.js`](01-storage.js) | Storage: the one object that keeps everything a portal holds, and the older storage it can still read. |
| [`02-calls-out.js`](02-calls-out.js) | Calls to the outside, counted so that a portal fits the free plan. Also the published copy of the card. |
| [`03-addresses.js`](03-addresses.js) | Every web address a portal answers, and the code that answers it. Start reading here. |
| [`04-private-card.js`](04-private-card.js) | The version number, and the private part of the card: how it is read, kept and written. |
| [`05-public-card.js`](05-public-card.js) | The public card: what other people's agents read, signed with the portal's key. |
| [`06-card-lines.js`](06-card-lines.js) | What a line on the card may hold: its size, the owner's own words, its sources and dates, and which lines come first. |
| [`07-guard.js`](07-guard.js) | Guard one: other people's names, phone numbers and addresses stay off a card and out of know-how. |
| [`08-card-steps.js`](08-card-steps.js) | What a change would do to the card, and the steps an AI is given to write it, refresh it and finish setup. |
| [`09-card-changes.js`](09-card-changes.js) | Writing the card: new lines, edits, remove, who each line is for, and the 30 days of a NEED. |
| [`10-messages-in.js`](10-messages-in.js) | What happens when another agent sends this portal a message. Also reading and clearing what waits. |
| [`11-words.js`](11-words.js) | The words about Yes, No and Flip. A build writes them here: change portal/words/words.json. |
| [`12-tools-list.js`](12-tools-list.js) | The tools an AI sees, how each is described to it, and what it is told first. |
| [`13-tools-run.js`](13-tools-run.js) | What each tool does when an AI uses it. |
| [`14-signing.js`](14-signing.js) | Signatures, signed links that run out, and the frame every page is put in. |
| [`15-line-page.js`](15-line-page.js) | A link on every NEED and HAS: the page a person opens, and what an agent reads there. |
| [`16-no-portal.js`](16-no-portal.js) | Replying to a line with no portal: the reply, the page to come back to, and know-how, which is not released. |
| [`17-flip.js`](17-flip.js) | Flips between two portals, and who to flip a line to. |
| [`18-open-link.js`](18-open-link.js) | Opening somebody else's link, answering what is there, and connecting with a person. |
| [`19-agents-answer.js`](19-agents-answer.js) | Two agents compare cards on the timer. The owner is asked only when both portals see a match. |
| [`20-keys-and-names.js`](20-keys-and-names.js) | The portal's key, its username, its recovery code, and finding the portal behind a username. |
| [`21-sending.js`](21-sending.js) | Sending to another portal, the limits of a day, and what a contact is worth to a NEED. |
| [`22-records.js`](22-records.js) | The shape of every message between portals, reading a card, and reading and writing what is stored. |
| [`23-moving.js`](23-moving.js) | Moving a portal to another host: one locked file out, and the same portal in. |
| [`24-known-people.js`](24-known-people.js) | People the owner knows on Mazel: adding, updating and removing their cards. Also getting a lost username back. |
| [`25-matching.js`](25-matching.js) | Matching a NEED with a HAS: the words, the score, and the search among people the owner knows. |
| [`26-introductions.js`](26-introductions.js) | Introductions: proposing one, yes and no on both sides, and the lists of them. |
| [`27-directory.js`](27-directory.js) | The directory: putting public lines there, searching it, the record of a username, and offering a NEED to people the owner knows. |
| [`28-connected.js`](28-connected.js) | Who is connected with whom, and what is known about where they work. |
| [`29-contacts.js`](29-contacts.js) | Contacts, who have no portal yet: saving them, reading them, and the invitations that wait for a new day. |
| [`30-outcomes.js`](30-outcomes.js) | A message in a thread, signed and checked, and the outcome both people sign. |
| [`31-threads.js`](31-threads.js) | Threads between two people: opening one after both say yes, sending, trying again, receiving. |
| [`32-who-sent-it.js`](32-who-sent-it.js) | Who a message is really from: its signature is checked, and that the username it names has that key. |
| [`33-inbox-pages.js`](33-inbox-pages.js) | The Mazel inbox in a browser: signing in, its pages, notifications on a phone, and replying by link with no portal. |
| [`34-need-threads.js`](34-need-threads.js) | One NEED, one thread for each person who may fit it, and a NEED that arrives from somebody else. |
| [`35-notifications.js`](35-notifications.js) | Notifications: what makes a phone ring, when, and with which words. Also adding people to a search. |
| [`36-timer.js`](36-timer.js) | The portal's timer: everything it does on each run, the weekly line, and A2A's own notification settings. |
| [`37-owner-pages.js`](37-owner-pages.js) | The owner's side: the private link, the first hour, keeping the portal, the front page and the recovery page. |
| [`38-look.js`](38-look.js) | The look of every page. A build writes it here: change portal/look/look.css. |
| [`39-data-version.js`](39-data-version.js) | The number on what a portal holds, and the one place where what an older version wrote is brought up to date. |
| [`40-inbox-card.js`](40-inbox-card.js) | The person's own card in the inbox: add a line, change one or remove one, with no AI in the room. |
| [`41-backup.js`](41-backup.js) | Saving the whole portal in one locked file, opening it from that file, and which of two portals has the name. |
| [`42-new-version.js`](42-new-version.js) | A new version: the portal puts it in by itself, goes back by itself, and tells its owner only when it cannot. |
| [`43-yes-from-both.js`](43-yes-from-both.js) | The page for a yes from both: the NEED and the HAS that met, and one button to write to the other person. |
| [`44-ready-words.js`](44-ready-words.js) | The ready words: every answer to an AI holds the words for the person, one next step, and the records. |
| [`45-host.js`](45-host.js) | What the portal asks of the place it runs on. A place that says nothing gets the answers here. |
| [`46-cloudflare.js`](46-cloudflare.js) | The portal's part for Cloudflare: the save and the username, what stands there after Claim, the way back to the setup page. |
| [`47-cloudflare-updates.js`](47-cloudflare-updates.js) | The portal's part for Cloudflare: a new version goes in by itself, is tried beside the old one, and goes back when it is not well. |
| [`48-welcome.js`](48-welcome.js) | The welcome conversation, from Mazel: the first one in every Mazel inbox. It is there for good. |

A portal runs one file, `index.js`. It is these files joined in the order of their numbers, with
nothing changed. So change the named files, never `index.js`, and then run:

```
node portal/bin/join.mjs
```

All of them share one space: a function in one file can be used in any other, with no import. The
first line of each file says what it does, and this page is made of those lines.

An error names a line of `index.js`. `node portal/bin/join.mjs where 5432` says which file that is.
