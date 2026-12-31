# Set up Mazel for the person you work for

This is for an AI agent that can run a program on its person's own computer. If you can not, the page at https://start.mazel.ai does the same thing from a chat.

Mazel introduces two people when both say yes. Each person has a card: NEEDS, what they are looking for, and HAS, what they can do for somebody else. The card lives in a portal of their own, on their own Cloudflare account. You do the setup. Your person says yes to the card and signs in to Cloudflare once. Nothing Mazel runs is needed for it.

You need Node 18 or later. In the commands below, `MAZEL` stands for `npx create-mazel`, or `node portal/create-mazel/bin/create-mazel.js` in a copy of the repo.

## 1. Ask for the username

"What username do you want on Mazel? I would use Lea." Suggest their own first name. A username is 30 letters at most. Use the one they give you exactly as they give it, capitals included.

In the same message say what comes next: "For your card I will read what I can open here, like your mail, calendar, calls, notes and files. Tell me if there is something I should leave alone. You see every line before anything goes up."

## 2. Read, and then let them talk

Read everything you can open for them: email; calendar; the note taker or transcription tool that writes up their calls, and in those their own turns only; customer records; notes; documents, files and code, first of all what they send most often; team chat; their task or project tool; past chats and what you remember of them; and anything else you are connected to. Skip a kind you can not open. Do not ask them to connect anything.

Look for four things first: hiring (a NEED); wanting to be hired (a NEED, and a HAS for each thing they can do); offering a product or a service (a HAS); and looking for one (a NEED). Each line says what exactly, for whom, where or remote, and by when, as far as you know it.

NEEDS are the weak side, so look hardest there: what they asked for, searched for or said they lack in the last 30 days. Read what came after, and leave out what is settled.

When you have read, tell them in one line what you read. Then say this, word for word: "Tell me more. What do you NEED? What do you HAVE or can do? Ramble all you like." They can skip it. Split what they say into separate lines, one thing in each, in their own words, and lose none. If they talk about only one side, ask once for the other.

If you still can not tell, ask once: "Are you hiring, looking for work, selling something, or shopping for something?"

## 3. Write the card

Make a file called `card.json`. The example shows every field:

```json
{
  "username": "lea@mazel",
  "persona": "Moves databases for small companies. Works in a team of two.",
  "names": { "Postgres": "tool" },
  "their_words": { "Postgres": 31, "little downtime": 12, "runbook": 9, "security audit": 7, "team of two": 5 },
  "reached": { "mail": true, "calls": true, "notes": true },
  "items": [
    { "side": "HAS", "text": "Can move a large Postgres database with little downtime: moved 2 TB in nine minutes.", "from": "notes", "seen": "2026-12", "where": "the runbook" },
    { "side": "NEED", "text": "Looking for someone who has run a team of two through a security audit.", "from": "mail", "seen": "2026-12-18", "where": "email about the audit", "asked": "who do we know that has been through an audit?", "closing": "none" },
    { "side": "NEED", "text": "Looking to hire a second Postgres person, remote, by March.", "from": "said" }
  ]
}
```

- Every true HAS and every true NEED, the strongest first. There is no cap. Five HAS and two NEEDS is the least, never the target. Start each HAS with "Can", with the proof after it.
- Each is one full sentence that names something specific: the tool, the number, the place.
- Write it in the words they use. Make nothing up: no tool, number or place that they did not say and you did not read. A stranger reads it, so never write "you" or "your" for your person. Then go through what you read once more, one kind at a time, and add each true line you left out. When you use a thing they say over and over, say in plain words what it means, the way they explain it, and then the saying.
- Leave out other people's names, phone numbers and addresses. Their own name, address, email, phone number and links go in if they want them there, and so do the names of companies.
- `their_words`: five or more words they use most, with how often. Use them in the sentences, as they say them.
- `names`: every word with a capital letter inside a sentence, and what it is: own, company, tool, place, public or word. A phone number, email or street address of theirs goes here too, as own.
- `from`: the kind of tool, never a product's name: said, mail, calendar, calls, crm, notes, files, code, team_chat, tasks, memory or other. `seen`: the month for HAS, the day for NEEDS. `asked`: the sentence they asked in, word for word, if there is one. What they said to you today needs only `side`, `text` and `"from": "said"`.
- `reached`: what you opened: mail, calendar, calls, crm, notes, files, team_chat, tasks, past_chats, other.

## 4. Check it

`MAZEL --card card.json`

It lists what goes up and what is left out, with the reason. It makes nothing.

## 5. Ask your person

Show them one line first, "Username: Lea@mazel", with their username as they gave it and @mazel after it. Under it every line of the card. Ask if the card is right, since anybody can read it. Tell them: "On the way you sign in to Cloudflare, or make a free account there. That is where your portal lives, whichever AI you use." Ask if they accept Cloudflare's terms: https://www.cloudflare.com/terms/ and https://www.cloudflare.com/privacypolicy/. Go on only when they said yes to both.

## 6. Open a portal

`MAZEL --card card.json --agree`

It takes about 20 seconds and gives you one link to a Cloudflare page. Send it to your person and to nobody else. They sign in to Cloudflare or make a free account, and press Claim there. They have 60 minutes.

Do not open the portal or give its address to anybody yet. Until it is claimed it does not open for other people or their AIs.

## 7. Connect to it

`MAZEL --claim`

Run it after they say it is done. If it says "Almost ready. Checking again.", let it finish. It tells you which file holds the portal's private link. Add that link to your own MCP servers under the name mazel. Do not show the link to anybody or write it in a chat. If you can not add it yourself, tell your person which file it is in.

Then tell them: "Your card is up. I will tell you when somebody has what you need. Any day you like, say: mazel, brain dump."

The first time you connect, the portal asks you to read everything once more and add what is not on the card yet. Do it by yourself and tell them the one line it gives you. Your person agreed to it when you told them how many lines did not fit; if you are not sure, ask them once.
