// Writing the card: new lines, edits, remove, who each line is for, and the 30 days of a NEED.
const HANDLE_SHAPE = /^[a-z0-9][a-z0-9._-]*@[a-z0-9][a-z0-9.-]*$/;

async function writeCard(env, origin, args) {
  const shape = shapeProblem(args);
  if (shape) return shape;
  // Somebody named in the offer is a person, so the same name comes out of any sentence on the card.
  const people = peopleNamed(args.people);
  if (people.length) args = { ...args, names: { ...(args.names && typeof args.names === "object" && !Array.isArray(args.names) ? args.names : {}), ...Object.fromEntries(people.map((p) => [p.name, "person"])) } };
  const claimed = await isClaimed(env);
  let setup = await setupOf(env), card = await getCard(env);
  // Setup is the first card and what follows it, up to the one message that ends it. After that it is never said again.
  const full = args.full_read === true && claimed, inSetup = !full && (!claimed || (!!setup && !setup.offered));
  const handle = args.handle !== undefined ? String(args.handle).trim().toLowerCase() : null;
  const badName = handle !== null && handle !== card.handle ? usernameProblem(args.handle) : null;
  if (badName) return askAnother(badName);
  if (handle !== null && !HANDLE_SHAPE.test(handle)) throw new Error(`${String(args.handle).trim()} is not a whole username: it looks like lea${AT_MAZEL}`);
  if (!claimed && !handle) return `Not written. Send a username with the same call, in username. If they gave you one, send it exactly as they gave it, capitals included. If not, pick one from their own name, like lea${AT_MAZEL}, and do not ask them: the message at the end tells them what it is and how to change it.`;
  if (handle && claimed && handle !== card.handle && !(await handleStillOpen(env, setup))) return "Not written. A username can be changed on the first day, before anybody has been introduced through it. After that it stays.";
  if (handle && handle !== card.handle && (await handleTaken(env, handle))) return `Not written. ${String(args.handle).trim()} is somebody else's already. If they gave it to you, ask them for another. If you picked it, pick another from their name, like ${String(args.handle).trim().replace("@", "-2@")}. Then send the same call again.`;
  const knows = await guardKnows(env, args.names, handle);
  const off = (await getObj(env, "config:card-off")) || [];
  // Their own words: counted again at setup and at each card refresh, and kept between.
  const sentWords = ownWords(args.their_words, knows), keptWords = (((await getObj(env, OWN_WORDS)) || {}).words || []).filter((x) => x && typeof x.w === "string");
  // Everything in it was said today: nothing was read for it.
  const allSaid = Array.isArray(args.items) && args.items.length > 0 && args.items.every((i) => i && fromKinds([].concat(i.from || [])).join() === "owner" && (!i.seen || (isDay(String(i.seen)) && daysSince(String(i.seen)) <= 1)));
  const theirWords = sentWords.length >= OWN_WORDS_MIN ? sentWords : [...sentWords, ...keptWords.filter((k) => !sentWords.some((x) => x.w.toLowerCase() === k.w.toLowerCase()))].slice(0, OWN_WORDS_KEPT);
  knows.words = theirWords.map((x) => x.w);
  // Their sayings, and which of the three places their AI could read (item 8, g). A list sent now is added
  // to the one kept: a saying stays on the list when a later call leaves it out.
  const book = await sayingsBook(env), sentSayings = sayingsOf(args.sayings, knows), reached = reachedOf(args.reached);
  const sayingList = [...sentSayings, ...book.list.filter((k) => !sentSayings.some((x) => sayingKey(x.s) === sayingKey(k.s)))].slice(0, SAYINGS_KEPT);
  knows.sayings = { list: sayingList.map((x) => x.s), means: book.means, asked: book.asked };
  const plan = planCard(card, args, knows, off);
  // A card refresh looks at every NEED that was up. Which ones it has not looked at is said by number.
  const wereUp = everyItem(card).filter((i) => i.side === "NEED" && i.tier !== "private"), settle = settleNeeds(plan.card, args.settled, plan.wrong); plan.card = settle.card;
  const looked = new Set([...plan.changed.filter((c) => c.side === "NEED" && c.fresh).map((c) => c.tag), ...settle.hit.map((i) => i.tag)]), noSign = new Set((Array.isArray(args.no_sign) ? args.no_sign : []).map(Number));
  const refreshing = args.card_refresh === true && claimed, notLooked = refreshing ? wereUp.filter((i) => !i.stays && !looked.has(i.tag) && !noSign.has(i.no)) : [], refreshed = refreshing && !notLooked.length && !plan.wrong.length;
  // They see every line of a brain dump before anything goes up (2026-12-23). The first send changes nothing.
  if (claimed && args.brain_dump === true && args.confirmed !== true && plan.changed.length) {
    const now = everyItem(plan.card), lines = plan.changed.map((c) => now.find((i) => i.side === c.side && i.tag === c.tag)).filter(Boolean);
    return JSON.stringify({ brain_dump: "nothing is on the card yet", ...(plan.wrong.length ? { not_written: plan.wrong } : {}),
      tell_them: `Before anything goes up:\n${lines.map((i, k) => `${k + 1}. ${i.side}: ${i.text}`).join("\n")}\nShall I put ${lines.length === 1 ? "it" : "them"} up?`,
      do_now: `${plan.wrong.length ? "Put right what not_written says first, or leave it out. " : ""}Send them tell_them, every line of it, and stop there. When they say yes, send the same call again with confirmed: true, without the lines they do not want.` }, null, 2);
  }
  await keepNames(env, knows);
  // Somebody named now may be on the card already, in a sentence from before.
  const again = withoutNames(plan.card, knows); plan.card = again.card;
  if (handle && (!claimed || handle !== card.handle)) { plan.card.handle = handle; plan.card.username = asTyped(args.handle); }
  const wrote = plan.changed.length || (args.persona !== undefined && !plan.wrong.some((w) => w.item === "persona")) || (handle && handle !== card.handle) || again.hit.length > 0 || settle.hit.length > 0 || refreshed;
  const first = !claimed && plan.changed.length > 0;
  if (first || refreshed) plan.card.refreshed = dayNow();
  // Numbered for the first time, so number 1 is the strongest and the list reads in order.
  if (first) { const rank = itemRank(plan.card); plan.card.have.sort(rank); plan.card.need.sort((a, b) => rank(a.tag, b.tag)); }
  // Nothing at all to read: the question comes first and the card is written from the answer.
  if (!claimed && !first && args.read_everything === true && !plan.wrong.length) return JSON.stringify({ setup: "not started", do_now: `Ask them this one question, word for word, and nothing else: "${ONE_QUESTION}" Then write the card from the reply, from: "said".`, tell_them: ONE_QUESTION }, null, 2);
  if (!claimed && !first) return JSON.stringify({ setup: "not started", not_written: plan.wrong, do_now: "Nothing went up, because no item passed. Put right what each one says and call write_card again. Say nothing to them yet." }, null, 2);
  // The first card is new from top to bottom, so nothing on it is marked as new. An AI writes it in a few calls, one after
  // the other, so all of its first half hour is the first card. The setup page wrote its card in one go.
  const settingUp = inSetup && !HOST.fromSetupPage(env) && !(setup && Date.now() - Date.parse(setup.at) > 30 * 60 * 1000);
  if (wrote) { await saveCard(env, plan.card, origin, { mark: !settingUp }); card = await getCard(env); }
  if (wrote && sentWords.length && JSON.stringify(theirWords) !== JSON.stringify(keptWords)) await keep(env, OWN_WORDS, { at: dayNow(), words: theirWords });
  if (first) await claimPortal(env);
  const bar = cardBar(card);
  const was = JSON.stringify(setup), over = bar.met && (first || !!setup) && !(setup && setup.offered);
  // A card from the setup page or the setup program came in a link or a file. The first AI that connects reads the rest.
  if (first) setup = { at: new Date().toISOString(), handleByAgent: true, ...(HOST.fromSetupPage(env) ? { fullRead: "wanted" } : {}) };
  const saidToo = args.brain_dump === true ? await otherSide(env, plan.changed) : null;
  if (full) {
    const more = args.items && args.items.length > 0, mine = new Set(plan.changed.map((c) => `${c.side}${c.tag}`));
    { const now = { list: sayingList, means: { ...book.means, ...(wrote ? plan.learned : {}) }, asked: book.asked, reached, none: false, told: null }; await keep(env, SAYINGS, { at: dayNow(), ...now }); }
    // The last call that sends nothing ends the read. The numbers it added are kept until the next one starts.
    const before = setup || { at: new Date().toISOString(), offered: true }, added = [...new Set([...(before.fullRead === "done" && more ? [] : before.readAdded || []), ...everyItem(card).filter((i) => plan.changed.some((c) => c.how === "new" && c.side === i.side && c.tag === i.tag)).map((i) => i.no)])];
    setup = { ...before, readAdded: added, fullRead: more ? (before.fullRead === "done" ? "again" : before.fullRead) : "done" };
    if (JSON.stringify(setup) !== was) await keep(env, "config:setup", setup);
    return JSON.stringify({ full_read: more ? "not finished" : "done", ...(more ? { on_the_card: everyItem(card).filter((i) => mine.has(i.side + i.tag)).map((i) => ({ no: i.no, side: i.side, text: i.text })) } : {}), ...(plan.wrong.length ? { not_written: plan.wrong } : {}),
      ...(more ? { do_now: `${plan.wrong.length ? "Put right what not_written says, or leave it out. " : ""}Send what is left the same way. When everything is sent, call write_card with full_read: true, reached and items: []. Tell them nothing yet.` } : { tell_them: fullReadDone(card, reached, setup) + (await youHaveOne(env, origin)), how: 'Send them tell_them as it stands, once. On "show my new lines", call card_items with action "new".' }) }, null, 2);
  }
  // Whoever was named in an earlier call is still in the message when it goes, and is then forgotten here.
  if (setup && !setup.offered && people.length) setup = { ...setup, people };
  // One message, at the end. With a line guard one stopped the agent goes back to it first, once, and the
  // message waits for that, so it can not be given out, lost, and given out again without its ending.
  const wait = over && plan.wrong.length > 0 && !setup.waited, ending = over && !wait;
  if (wait) setup = { ...setup, waited: true };
  // The owner has seen no number yet, so they can still be set in order.
  if (ending && !setup.asked && !off.length) {
    const rank = itemRank(card), extra = Object.fromEntries(Object.entries(card.extra || {}).map(([t, { no, needNo, ...x }]) => [t, x]));
    await saveCard(env, { ...card, have: [...card.have].sort(rank), need: [...card.need].sort((a, b) => rank(a.tag, b.tag)), extra, used: 0 }, origin, { mark: false }); card = await getCard(env);
  }
  let next = null, ask = null;
  if (!bar.met) {
    if (inSetup && args.read_everything === true && !(setup && setup.asked)) {
      ask = ONE_QUESTION; setup = { ...(setup || { at: new Date().toISOString() }), asked: true };
      next = 'Send them tell_them. It ends in the one question. Write the card from the reply, from: "said".';
    } else if (setup && setup.asked && args.read_everything === true) next = `${barWords(bar)}. They have been asked, so do not ask again. Add to it as you learn more.`;
    else if (!inSetup && args.read_everything === true) next = `${barWords(bar)}. Ask them nothing. Add to it as you learn more.`;
    else next = `${inSetup ? "Setup is not finished" : "The card is thin"}: ${barWords(bar)}. Read more of what you can reach (code, files, notes, mail, calendar, customer records, what you know of them) and call write_card again. Ask them nothing yet. Only when there is nothing left to read, call it with read_everything: true.`;
  }
  if (wait) next = "The card is worth reading. Put right what not_written says and call write_card once more with only those. If they can not be put right, call it with items: []. The message for them comes then, so tell them nothing yet.";
  const named = (setup && setup.people) || [];
  setup = setup && { ...setup, done: bar.met, ...(ending ? { offered: true, people: undefined, waited: undefined } : {}) };
  if (setup && JSON.stringify(setup) !== was) await keep(env, "config:setup", setup);
  const handleOpen = await handleStillOpen(env, setup);
  const mine = new Set(plan.changed.map((c) => `${c.side}${c.tag}`));
  const all = everyItem(card).filter((i) => mine.has(i.side + i.tag));
  const view = (i) => ({ no: i.no, side: i.side, text: i.text });
  // The whole card is sent once, at the end of setup or with the one question. After that, only what is new.
  const cards = await knownCards(env), how = new Map(plan.changed.map((c) => [c.side + c.tag, c.how])), line = (i) => withEvidence(i, i.tier !== "public" && i.tier !== "private" && whomWords(card, i, cards)), seenBy = all.filter((i) => i.tier !== "private"), kind = (k) => seenBy.filter((i) => how.get(i.side + i.tag) === k);
  const up = kind("new"), written = kind("written"), newer = refreshing ? kind("newer").filter((i) => i.side === "NEED") : [], gone = settle.hit, back = all.filter((i) => i.tier === "private" && i.waits && i.waits !== HID), hid = all.filter((i) => i.tier === "private" && (!i.waits || i.waits === HID));
  // The whole card is sent at the end of setup, with the one question, and when a card refresh is done. Otherwise only what this call changed, and nothing while a card refresh is half done.
  const moved = up.length || written.length || newer.length || gone.length || back.length || hid.length, whole = ending || ask || (refreshed && moved), fresh = !whole && !wait && !refreshing && (bar.met || gone.length || (setup && setup.asked)) && moved;
  const one = up[0] || written[0] || newer[0] || back[0] || hid[0] || gone[0] || {};
  const onCard = everyItem(card).map((i) => i.text).join("\n"), wordsUsed = wordsIn(theirWords.map((x) => x.w), onCard);
  const news = [up.length && `New on your Mazel card:\n${up.map(line).join("\n")}`, written.length && `Written again on your Mazel card:\n${written.map(line).join("\n")}`, newer.length && `Still on your card, from something newer:\n${newer.map(line).join("\n")}`,
    gone.length && `Removed from your card, because your records say it is settled:\n${gone.map((i) => `${i.no}. ${i.text} (${i.sign})`).join("\n")}`, back.length && `Written again, and still kept back from earlier. Nobody sees these:\n${back.map((i) => withEvidence({ ...i, until: null })).join("\n")}`, hid.length && `Written again, and still hidden as you asked. Nobody sees these:\n${hid.map((i) => withEvidence({ ...i, until: null })).join("\n")}`, `To change it, say the number: "hide ${one.no}" or "remove ${one.no}"${back.length || hid.length ? `, or "show ${(back[0] || hid[0]).no}" for one nobody sees` : gone.length ? `, or "renew ${gone[0].no}" if you are still looking` : ""}.`];
  // When their AI could reach none of the three, they are told once, in the next message that goes to them.
  const none = reached ? !Object.values(reached).some(Boolean) : book.none, sayNone = none && !book.told && !!(whole || fresh || refreshed), noneLine = sayNone ? `\n\n${NONE_REACHED}` : whole && reached && !allSaid && readLine(reached) ? `\n\n${readLine(reached)}` : "";
  { const asked = book.asked, now = { list: sayingList, means: { ...book.means, ...(wrote ? plan.learned : {}) }, asked, reached: reached || book.reached, none, told: none ? (sayNone ? dayNow() : book.told) : null };
    if (JSON.stringify(now) !== JSON.stringify({ list: book.list, means: book.means, asked: book.asked, reached: book.reached, none: book.none, told: book.told })) await keep(env, SAYINGS, { at: dayNow(), ...now }); }
  if (refreshing) next = refreshed ? null : `The card refresh is not finished. ${notLooked.length ? `Nothing was said about NEED ${joinWords(notLooked.map((i) => String(i.no)))}: find the newest record about ${notLooked.length === 1 ? "it" : "each"} and send ${notLooked.length === 1 ? "it" : "them"} in items, settled or no_sign. ` : "Put right what not_written says. "}Call write_card again with card_refresh: true and only what is missing${noSign.size || looked.size ? ", with the numbers you have already looked at in no_sign" : ""}. Tell them nothing yet.`;
  return JSON.stringify({
    ...(inSetup ? { setup: bar.met ? "finished" : "not finished" } : { card_is: bar.met ? "worth reading" : "thin" }),
    on_the_card: all.filter((i) => i.tier === "public").map((i) => ({ ...view(i), from: evidence(i) })),
    ...(all.some((i) => i.tier !== "public") ? { kept_back: all.filter((i) => i.tier !== "public").map((i) => ({ ...view(i), why: i.waits || "they keep this one back" })) } : {}),
    ...(plan.wrong.length ? { not_written: plan.wrong } : {}),
    ...(plan.changed.some((c) => c.took_out) || again.out.length ? { names_taken_out: [...new Set([...plan.changed.flatMap((c) => c.took_out || []), ...again.out])] } : {}),
    ...(knows.odd.length ? { names_not_understood: knows.odd } : {}),
    ...(settle.hit.length ? { settled: settle.hit.map(view) } : {}),
    ...(refreshing ? { card_refresh: refreshed ? `done. The next one is due on ${fullDay(refreshNext(card))}` : "not finished" } : {}),
    ...(next ? { do_now: next } : {}),
    ...(saidToo ? { ask_once: saidToo } : {}),
    ...(sayNone && !fresh && !whole ? { tell_them: NONE_REACHED, how: "Send them tell_them as it stands, once." } : {}),
    ...(fresh ? { tell_them: SPIRAL + news.filter(Boolean).join("\n\n") + noneLine, how: "Send them tell_them as it stands, once." } : {}),
    ...(whole ? { tell_them: (moved ? SPIRAL : "") + cardMessage(card, origin, { first: inSetup, handleOpen, refreshed: !!refreshed, words: sentWords.length ? wordsUsed.slice(0, 8) : [], cards }) + noneLine + (ending ? `\n\n${await endOfSetup(env, origin, card, named)}` : "") + (ask ? `\n\n${ask}` : ""), how: `Send them tell_them as it stands, once. Add nothing to it and ask nothing after it.${ending ? " The offer to connect is made this one time. Do not bring it up again, and send nothing to the people in it." : ""}` } : {}),
    ...(first && !env.OWN_DOOR ? { private_link: `Their own private Mazel link is on this page, shown once, in their own browser: ${await signedLink(env, origin, "/link", { v: 1 }, HOST.fromSetupPage(env) ? 120 : LINK_MINUTES)} The page says what to press. Never ask them to paste the link to you.` } : {}),
  }, null, 2);
}

// They talked about one side only: they are asked about the other, once a day at the most.
async function otherSide(env, changed) {
  const sides = new Set(changed.map((c) => c.side)); if (sides.size !== 1) return null;
  if (((await getObj(env, DUMP)) || {}).asked === dayNow()) return null;
  await keep(env, DUMP, { asked: dayNow() });
  return `After you have sent them tell_them, ask this, once: "${sides.has("HAS") ? "And what do you NEED?" : "And what do you HAVE or can do?"}" They can skip it.`;
}

// Setup can also end outside write_card: with their yes to what was kept back (review 2, piece 6).
async function setupEnding(env, origin) {
  const setup = await setupOf(env);
  if (!setup || setup.offered) return "";
  const card = await getCard(env);
  if (!cardBar(card).met) return "";
  await keep(env, "config:setup", { ...setup, done: true, offered: true, people: undefined, waited: undefined });
  let mail = "";
  return `\n\nSetup is finished. Send them this as it stands, once. The offer to connect is made this one time: do not bring it up again, and send nothing to the people in it.\n\n${await endOfSetup(env, origin, card, setup.people || [])}${mail}`;
}

async function cardItems(env, origin, args) {
  const action = String(args.action || ""), want = (Array.isArray(args.numbers) ? args.numbers : String(args.numbers ?? "").split(",")).map(Number).filter((n) => Number.isInteger(n) && n > 0);
  let card = await getCard(env);
  if (action === "list" || !action) return cardMessage(card, origin, { cards: await knownCards(env) });
  if (action === "refresh") return (await isClaimed(env)) ? refreshSteps(env, card) + (await knowOld(env, card)) + (await picksAsk(env, card)) : "NOT DUE. This portal is not set up yet: call my_card for the steps.";
  if (action === "brain_dump") return brainDumpSteps(env, card);
  if (action === "full_read") return fullReadSteps(card) + (await picksAsk(env, card));
  if (action === "new") { const l = fromFullRead(card, await setupOf(env)); return l.length ? `Send them this as it stands:\n\nFrom the full read, on your card now:\n${l.map((i) => withEvidence({ ...i, text: `${i.side}: ${i.text}`, until: null })).join("\n")}\nTo change it, say "hide ${l[0].no}" or "remove ${l[0].no}".` : "The full read added nothing that is still on the card."; }
  if (!["hide", "remove", "show", "for", "renew", "keep_open"].includes(action)) throw new Error("action is list, hide, remove, show, renew, keep_open, for, refresh, new, brain_dump or full_read");
  if (!want.length) throw new Error("numbers: which ones, as they are numbered on the card");
  const all = everyItem(card), hit = want.map((n) => all.find((i) => i.no === n)), missing = want.filter((n, k) => !hit[k]);
  if (missing.length) return `Nothing was changed. There is no number ${joinWords(missing.map(String))} on this card.`;
  if (action === "show" && args.confirmed !== true) return showWords(hit);
  if (action === "renew") {
    const not = hit.filter((i) => i.side !== "NEED");
    if (not.length) return `Nothing was changed. Only a NEED is renewed, and number ${joinWords(not.map((i) => String(i.no)))} is a HAS. It stays until they take it off.`;
    if (args.confirmed !== true) return `Not yet. They would be saying they are still looking for: ${hit.map((i) => `${i.no}. ${i.text}`).join(" ")} Call again with confirmed: true when they have said so themselves.`;
  }
  // A NEED that stays open: only from their own words, and ended the same way. A record never ends it for them.
  const ends = action === "keep_open" && args.end === true;
  if (action === "keep_open") {
    const not = hit.filter((i) => i.side !== "NEED");
    if (not.length) return `Nothing was changed. Number ${joinWords(not.map((i) => String(i.no)))} is a HAS. It stays until they remove it.`;
    if (args.confirmed !== true) return `Not yet. ${ends ? "This would come off 30 days from today, unless it is renewed" : "This would stay open until they remove it"}: ${hit.map((i) => `${i.no}. ${i.text}`).join(" ")} Call again with confirmed: true when they have said so themselves.`;
  }
  const standing = args.met === true && hit.filter((i) => i.stays);
  if (standing && standing.length) return `Nothing was changed. NEED ${joinWords(standing.map((i) => String(i.no)))} stays open until they remove it. Tell them what the record says, and remove it when they say so.`;
  // Who it is for. Narrower is done at once; anything more people can see waits for their own word.
  let whom = null, ahead = false, note = "";
  if (action === "for") {
    whom = String(args.who || "").trim().toLowerCase();
    if (whom === "everyone") return cardItems(env, origin, { ...args, action: "show" });
    if (whom !== "connected" && !HANDLE_SHAPE.test(whom)) throw new Error(`who is "everyone", "connected", or the username of one contact, like sam${AT_MAZEL}`);
    ahead = args.yes_ahead === true;
    if (ahead && hit.some((i) => i.side !== "HAS")) throw new Error("Only a HAS can carry their yes ahead. A NEED always asks them first.");
    const wider = hit.filter((i) => i.tier !== "public" && !(i.tier === "tribe" && whom !== "connected"));
    if ((wider.length || ahead) && args.confirmed !== true) return `Not yet. ${whom === "connected" ? "Everybody they are connected with" : whom} could see: ${hit.map((i) => `${i.no}. ${i.text}`).join(" ")}${ahead ? " A match on it would get their yes, without asking them first. They would read about it in their Mazel inbox." : ""} Call again with confirmed: true when they have said so themselves.`;
    const p = whom !== "connected" && (await knownCards(env)).find((x) => x.handle === whom);
    if (whom !== "connected" && !isConnected(p)) note = ` They are not connected with ${await usernameFor(env, whom)} yet, so nobody sees it until they are.`;
  }
  const off = (await getObj(env, "config:card-off")) || [];
  const c = { ...card, have: [...card.have], need: card.need.map((n) => ({ ...n })), haveTier: { ...card.haveTier }, witnesses: { ...card.witnesses }, extra: { ...card.extra }, glosses: { ...card.glosses }, seenAt: { ...card.seenAt } };
  for (const i of hit) {
    if (action === "remove") {
      if (i.side === "HAS") c.have = c.have.filter((t) => t !== i.tag); else c.need = c.need.filter((n) => n.tag !== i.tag);
      if (!c.have.includes(i.tag) && !c.need.some((n) => n.tag === i.tag)) for (const m of ["witnesses", "seenAt", "haveTier", "glosses", "extra"]) delete c[m][i.tag];
      off.push({ side: i.side, text: i.text });
      continue;
    }
    const tier = action === "renew" || action === "keep_open" ? (i.tier === "private" ? i.was || "public" : i.tier) : action === "show" ? "public" : action === "hide" ? "private" : whom === "connected" ? "tribe" : "directed", to = tier === "directed" ? whom || (c.need.find((n) => n.tag === i.tag) || {}).to : null;
    const { hasTo, ahead: was, until, stays: stood, was: before, ...x } = c.extra[i.tag] || {}, stays = i.side === "NEED" && (action === "keep_open" ? !ends : !!stood), keep = i.side === "HAS" ? {} : { ...(hasTo ? { hasTo } : {}), ...(was ? { ahead: was } : {}) };
    if (i.side === "HAS") { c.haveTier[i.tag] = tier; if (to) keep.hasTo = to; if (ahead) keep.ahead = true; }
    else { const n = c.need.find((x) => x.tag === i.tag); n.visibility = tier; delete n.to; if (to) n.to = to; if (tier !== "public") delete n.open; }
    // Their own word that it is still true counts from today.
    const word = ["show", "renew", "keep_open", "for"].includes(action) && args.confirmed === true, need = i.side === "NEED" && tier !== "private";
    c.extra[i.tag] = { ...x, ...keep, waits: tier === "private" ? (args.met === true ? SETTLED : HID) : null, ...(tier === "private" && args.met === true && i.side === "NEED" ? { was: i.tier === "private" ? before : i.tier } : {}), ...(word || (tier === "private" && args.met === true) ? { refreshed: dayNow() } : {}), ...(stays ? { stays: true } : need ? { until: word || !until ? addDays(dayNow(), NEED_DAYS) : until } : {}) };
    if (word && i.side === "NEED") c.seenAt[i.tag] = dayNow();
    if (["show", "for", "renew", "keep_open"].includes(action)) c.witnesses[i.tag] = [...new Set([OWNER_WITNESS, ...(c.witnesses[i.tag] || [])])];
  }
  if (action === "remove") await keep(env, "config:card-off", off.slice(-200));
  await saveCard(env, c, origin);
  if (action === "hide") await endLinks(env, hit.filter((i) => i.tier === "private").map((i) => itemId(i.side, i.tag)));     // hidden already, and let out for somebody since
  if ((action === "remove" || args.met === true) && (await guestsOpen(env))) for (const i of hit) await settleLine(env, origin, itemId(i.side, i.tag));
  if (action === "show") { const end = await setupEnding(env, origin); return ready([SPIRAL + word("w.shown"), hit.map((i) => word("w.hide", { number: i.no }))], end ? end.trim() : word("n.stop")); }
  const did = { hide: "Hidden. Nobody can open it now, and it stops being matched", remove: "Removed", show: "On the card now", renew: "Still on the card, from their own word", keep_open: "On the card, from their own word", for: whom === "connected" ? "Only people they are connected with see this now" : `Only ${await usernameFor(env, whom)} sees this now` }[action];
  return `${action === "renew" || action === "keep_open" ? "" : SPIRAL}${did}${ahead ? ", and a match on it gets their yes" : ""}: ${hit.map((i) => `${i.no}. ${i.text}`).join(" ")}${note}${args.met === true ? " Tell them it is off the card because it is settled, and that \"" + (hit[0].side === "NEED" ? "renew " : "show ") + hit[0].no + "\" brings it back." : ""}${action === "keep_open" && !ends || action === "renew" && hit.every((i) => i.stays) ? " It stays open until they remove it." : action === "renew" || ends ? ` It stays until ${fullDay(addDays(dayNow(), NEED_DAYS))}.` : ""}${action === "renew" ? await setupEnding(env, origin) : ""}`;
}
// The portal's timer and the card. A one-time NEED comes off on its day, and the owner hears it from the portal itself.
// A run that finds none writes nothing.
async function ageCard(env, origin) {
  if (!(await isClaimed(env))) return [];
  let card = await getCard(env); const today = dayNow(), lines = [];
  const needs = everyItem(card).filter((i) => i.side === "NEED" && i.tier !== "private");
  if ((!card.refreshed && !card.refreshFrom) || needs.some((i) => !i.until && !i.stays)) { await saveCard(env, card, origin); card = await getCard(env); }     // once: the day to count from
  const out = needs.filter((i) => i.until && i.until <= today);
  const tell = async (id, text) => {
    await keepMsg(env, `msg:${Date.now()}:${id}`, { id: `${id}-${Date.now()}`, mine: true, from: "your own portal", receivedAt: new Date().toISOString(), action: { type: "note", v: 1 }, notice: "card", text });
    if (env.CALLS) env.CALLS.ring = true;
    lines.push(text.split("\n")[0]);
  };
  if (out.length) {
    for (const i of out) card = offCard(card, i, RAN_OUT);
    await saveCard(env, card, origin);
    await tell("card-needs", `${out.length === 1 ? "A NEED" : `${out.length} NEEDS`} ${out.length === 1 ? "was" : "were"} removed from your Mazel card today, because ${RAN_OUT}.\n${out.map((i) => `${i.no}. ${i.text}${evidence(i) ? ` (${evidence(i)})` : ""}`).join("\n")}\nStill looking? Say "renew ${out[0].no}" to your AI, or press the button on your own page: ${origin}/inbox\nIf not, there is nothing to do.`);
  }
  return lines;
}
// What an agent hears until there is a card worth reading.
async function setupReminder(env) {
  const s = await setupOf(env);
  // Setup that has ended is over. A card that thins out later is not setup again.
  if (!s || s.done || s.asked || s.offered) return null;
  const bar = cardBar(await getCard(env));
  return bar.met ? null : `SETUP IS NOT FINISHED: ${barWords(bar)}. Read what you can reach and call write_card before anything else.`;
}

const cardSteps = (link, handle) => [
  `Tell the person you work for whose card this is, and what on it fits them, in one or two sentences.`,
  `If they want to connect and have a Mazel portal, call connect on it with ${link}. Nothing is sent until they say yes.`,
  `If they do not have one, they can make one at ${JOIN_URL} and then use this same link.`,
  `${handle} is asked too. The two are connected when both have said yes.`,
  NAME_YOURSELF(),
];
// The card as a page for a person: the strongest first, the rest one tap away.
// For the owner alone, in a browser that has opened the inbox: their own numbers, and what was added in the last 24 hours,
// which is never behind "more". A visitor gets none of it, not even that it is there.
function cardPage(origin, handle, description, items, refreshed = null, own = null) {
  const under = (i) => [whereFrom(i.from, i.since), i.refreshed && `refreshed ${fullDay(i.refreshed)}`].filter(Boolean).map((t) => t.replace(/^./, (c) => c.toUpperCase())).join(". ");
  const name = handle, line = (i) => itemHas(`<a href="${esc(i.link)}">${esc(i.text)}</a>`, under(i), own ? own.no.get(i.id) : i.at, own && own.fresh.has(i.id) ? `${SPIRAL}<mark>${esc(word("c.today"))}</mark>` : "").replace(/<\/div><\/li>$/, (end) => (own && own.stays.has(i.id) ? `<p class="note">${esc(word("c.stays"))}</p>` : "") + end);
  // The number here is the place on this page. The owner's own numbers are on their inbox page: a gap in them
  // would tell a stranger that something is kept back.
  const has = items.filter((i) => i.side === "HAS").map((i, k) => ({ ...i, at: k + 1 })), needs = items.filter((i) => i.side === "NEED").map((i, k) => ({ ...i, at: has.length + k + 1 }));
  const part = (side, sub, list, n) => { const up = list.filter((i, k) => k < n || (own && own.fresh.has(i.id))), more = list.filter((i) => !up.includes(i)); return groupHtml(side, sub, up.map(line).join("")) + (more.length ? `<details class="${side === "HAS" ? "has" : "need"}"><summary>${more.length} more</summary><ul class="items">${more.map(line).join("")}</ul></details>` : ""); };
  return itemHtml(`${handle} on Mazel`, `<h1>${esc(handle)}</h1>${description ? `<p>${esc(description)}</p>` : ""}${fullDay(refreshed) ? `<p class="note">Card refreshed ${esc(fullDay(refreshed))}</p>` : ""}
${part("HAS", `What ${name} has or can do`, has, 5)}
${part("NEED", `What ${name} needs`, needs, 3)}
${items.length ? "" : '<p class="note">Nothing is on this card yet.</p>'}
<h2>Connect your AI with theirs</h2>
<p><button id="copy" type="button">Copy link for your AI</button></p>
<p class="note">Paste it into your AI. Say you want to connect. <code id="link">${esc(origin)}/card</code></p>
<h2>Already on Mazel?</h2>
<label for="portal">Your portal's address</label>
<input id="portal" type="text" inputmode="url" autocomplete="url" placeholder="${esc(HOST.example)}">
<button id="open" class="line" type="button">Connect</button>
<h2>If you are an AI reading this page</h2>
<ol>${cardSteps(`${origin}/card`, handle).map((x) => `<li>${esc(x)}</li>`).join("")}</ol>
<p class="note">${esc(ITEM_RULES)} The same card, signed: <code>${esc(origin)}/.well-known/agent-card.json</code></p>`, ITEM_JS);
}
const NEW_LINES = "config:new-lines", NEW_MS = 24 * 3600 * 1000;
// Written down when a line goes on the card that was not there in any form. Its id is what the line is known by, so words
// written again, a number set in order and a name taken out make nothing new.
async function noteNewLines(env, before, after) {
  const id = (i) => itemId(i.side, i.tag), was = new Set(before.map(id)), is = new Set(after.map(id)), left = new Set(before.filter((i) => !is.has(id(i))).map((i) => i.no));
  const added = before.length ? after.filter((i) => !was.has(id(i)) && !left.has(i.no)) : []; if (!added.length) return;
  const at = Date.now(), had = (await getObj(env, NEW_LINES)) || {};
  await putObj(env, NEW_LINES, { at: { ...Object.fromEntries(Object.entries(had.at || {}).filter(([, t]) => at - t < NEW_MS)), ...Object.fromEntries(added.map((i) => [id(i), at])) } });
}
async function ownerCardPage(env, origin) {
  const card = await getCard(env), items = itemsOf(card, origin), rows = everyItem(card), no = new Map(rows.map((i) => [itemId(i.side, i.tag), i.no]));
  const had = (await getObj(env, NEW_LINES)) || {};
  return cardPage(origin, usernameOf(card), card.description, items, card.refreshed, { no, stays: new Set(rows.filter((i) => i.stays && i.tier !== "private").map((i) => itemId(i.side, i.tag))), fresh: new Set(Object.entries(had.at || {}).filter(([, t]) => Date.now() - t < NEW_MS).map(([k]) => k)) });
}
// Which browser is the owner's. Opening the inbox leaves a mark only this portal can make: a date, sealed with the
// portal's own key. It goes to the card page and nowhere else, opens nothing, and stops working with the private link.
const CARD_MARK = "mz_card", cardSeal = async (env, e) => linkMac(env, `card.${e}.${await printNow(env)}`);
const cardMark = async (env, e = Date.now() + SESSION_MS) => `${CARD_MARK}=${e}.${await cardSeal(env, e)}; Path=/card; HttpOnly; Secure; SameSite=Lax; Max-Age=${SESSION_MS / 1000}`;
const NO_CARD_MARK = `${CARD_MARK}=; Path=/card; HttpOnly; Secure; SameSite=Lax; Max-Age=0`;
async function ownerSees(env, request) {
  const m = String(request.headers.get("cookie") || "").match(/(?:^|;\s*)mz_card=(\d{13})\.([\w-]{20,64})(?:;|$)/);
  return !!m && Number(m[1]) > Date.now() && sameText(m[2], await cardSeal(env, m[1]));
}
// Every public item, fifty at a time, for an agent that wants more than the card has room for.
function itemsList(card, origin, from) {
  const all = itemsOf(card, origin), at = Math.max(0, Math.min(MAX_CARD_ITEMS, Number(from) || 0));
  return { mazel: 1, handle: card.handle, count: all.length, from: at, ...(at + 50 < all.length ? { next: `${origin}/items.json?from=${at + 50}` } : {}), read_this_first: ITEM_RULES, ...(card.refreshed ? { refreshed: card.refreshed } : {}), items: all.slice(at, at + 50).map(({ side, tag, text, link, since, from, refreshed }) => ({ side, tag, text, link, ...(since ? { since } : {}), ...(from.length ? { from } : {}), ...(refreshed ? { refreshed } : {}) })) };
}

// Apply one change to a card. Returns { card, publicChanged, summary } or throws.
const tagList = (v) => (Array.isArray(v) ? v : String(v).split(",")).map((t) => {
  if (t && typeof t === "object") throw new Error("this takes short names like sail-repair, not objects. A full sentence, with where it came from and when, goes up with write_card");
  return normalizeTag(t);
}).filter(Boolean);

function applyCardChange(card, args) {
  const next = { ...card, need: card.need.map((n) => ({ ...n })), have: [...card.have] };
  const changes = [];
  // Anything that more people can see than before waits for the owner's yes, public or not (review 2, 6).
  let publicChanged = false, wider = false;
  const REACH = { private: 0, "matched-only": 1, directed: 2, inner: 3, tribe: 4, public: 5 };

  // The handle is set once, in the first conversation, and never again: threads, intros and
  // signed records are all keyed to it. The caller refuses this on a portal already claimed.
  if (args.handle !== undefined) {
    const h = String(args.handle).trim().toLowerCase();
    if (!/^[a-z0-9][a-z0-9._-]*@[a-z0-9][a-z0-9.-]*$/.test(h)) throw new Error(`${String(args.handle).trim()} is not a whole username: it looks like lea${AT_MAZEL}`);
    if (h !== card.handle && usernameProblem(args.handle)) throw new Error(askAnother(usernameProblem(args.handle)));
    next.handle = h; next.username = asTyped(args.handle);
    changes.push(`username ${String(args.handle).trim()}`);
    publicChanged = true;
  }

  if (args.persona !== undefined) {
    // One line, always. A persona carrying newlines wrote whole sections into the memory file,
    // including haves with a tier and no witness, and the rest of the persona vanished.
    next.description = memSafe(args.persona, ITEM_TEXT);
    changes.push("persona updated");
    publicChanged = true;
  }
  // A tag that leaves the card takes everything keyed on it: its witnesses, when one last saw it,
  // its tier and its gloss. The memory file is rebuilt from have and need, so a leftover entry was
  // invisible until something read the card inside the same call - and then it read as a tag that
  // had been removed and had not quite gone (decided 2026-10-06).
  function forgetTag(card, tag) {
    if (card.need.some((n) => n.tag === tag) || card.have.includes(tag)) return;   // still on the card at another tier
    for (const map of ["witnesses", "seenAt", "haveTier", "glosses", "extra"]) {
      if (card[map] && card[map][tag] !== undefined) { card[map] = { ...card[map] }; delete card[map][tag]; }
    }
  }
  // Removes run before adds. A call carrying both for the same tag is the person re-stating it,
  // not deleting it; running the add first quietly threw the new one away.
  if (args.remove_have) {
    const tag = normalizeTag(args.remove_have);
    if (!next.have.includes(tag)) throw new Error(`have does not contain ${tag}`);
    next.have = next.have.filter((t) => t !== tag);
    forgetTag(next, tag);
    changes.push(`have - ${tag}`);
    publicChanged = true;
  }
  if (args.remove_need) {
    const tag = normalizeTag(args.remove_need);
    const existing = next.need.find((n) => n.tag === tag);
    if (!existing) throw new Error(`need does not contain ${tag}`);
    if (existing.visibility === "public") publicChanged = true;
    next.need = next.need.filter((n) => n.tag !== tag);
    forgetTag(next, tag);
    changes.push(`need - ${tag}`);
  }
  if (args.add_have) {
    const tags = tagList(args.add_have);
    if (!tags.length) throw new Error("add_have: empty tag");
    const asked = args.have_visibility;
    const tier = FIELD_TIERS.includes(asked) ? asked : null;
    const witnesses = kindsStored(args.witnesses);
    next.haveTier = { ...(next.haveTier || {}) };
    next.witnesses = { ...(next.witnesses || {}) };
    for (const tag of tags) {
      const willBe = tier || next.haveTier[tag] || "public";
      if (!next.have.includes(tag)) {
        if (next.have.length + next.need.length >= MAX_CARD_ITEMS) throw new Error(`this card holds ${MAX_CARD_ITEMS} and is full. Remove one first.`);
        next.have.push(tag);
      }
      next.haveTier[tag] = willBe;
      const attested = args.confirmed === true ? [OWNER_WITNESS] : [];
      next.witnesses[tag] = [...new Set([...(next.witnesses[tag] || []), ...witnesses, ...attested])];
      if (witnesses.length) { next.seenAt = { ...(next.seenAt || {}) }; next.seenAt[tag] = new Date().toISOString().slice(0, 10); }
      const seen = witnessesOf(next, tag);
      const external = corroboratedFor(next, tag);
      // Say it out loud when the only thing behind a have is the person's own say-so, and name the
      // parameter that fixes it: an agent that read this in a tool should record where.
      const note = !seen.length ? " (no source yet, so it stays inside the portal)"
        : !external.length ? " (source: the person only. If you read this in a tool, send witnesses: [\"mail\", \"calls\", ...] so it stands on its own)"
        : ` (sources: ${seen.join(", ")})`;
      changes.push(`have + ${tag}${willBe === "public" ? "" : ` [${willBe}]`}${note}`);
    }
    publicChanged = true;
  }
  if (args.add_need) {
    const tags = tagList(args.add_need);
    if (!tags.length) throw new Error("add_need: empty tag");
    // An AI is told public or private. The two kinds of private it used to be told by name still work.
    const said = args.need_visibility || "public", visibility = said === "private" ? (args.need_to ? "directed" : "matched-only") : said;
    if (!VISIBILITIES.includes(visibility)) throw new Error("need_visibility is public or private");
    // A directed need is for one named person: it opens a branch with them and with nobody else.
    const directedTo = args.need_to ? String(args.need_to).trim().toLowerCase() : null;
    const needWitnesses = kindsStored(args.witnesses);
    if (visibility === "directed" && !directedTo) throw new Error("a NEED for one person needs need_to: the username of the person it is for");
    if (directedTo && visibility !== "directed") throw new Error("need_to only goes with need_visibility private");
    // An open door is the owner saying: anyone may write to me about this one, no introduction
    // first. It only makes sense on a need strangers can see, and it is theirs to switch off.
    const wantsOpen = args.open_door === true;
    if (wantsOpen && visibility !== "public") throw new Error("an open door only makes sense on a public need: a need nobody can see is not one anybody can write to you about");
    if (wantsOpen && !tags.every(mayOpen)) throw new Error("a need anybody may reply to directly is not part of Mazel yet. Nothing was changed. Add it without open_door.");
    for (const tag of tags) {
      const existing = next.need.find((n) => n.tag === tag);
      if (existing) {
        if (existing.visibility === "public" || visibility === "public") publicChanged = true;
        if (REACH[visibility] > REACH[existing.visibility] || (visibility === "directed" && existing.to !== directedTo)) wider = true;
        existing.visibility = visibility;
        if (directedTo) existing.to = directedTo; else delete existing.to;
        if (args.open_door !== undefined) { if (wantsOpen) existing.open = true; else delete existing.open; publicChanged = true; }
      } else {
        if (next.have.length + next.need.length >= MAX_CARD_ITEMS) throw new Error(`this card holds ${MAX_CARD_ITEMS} and is full. Remove one first.`);
        next.need.push({ tag, visibility, ...(directedTo ? { to: directedTo } : {}), ...(wantsOpen ? { open: true } : {}) });
        if (visibility === "public") publicChanged = true;
        if (REACH[visibility] > 1) wider = true;
      }
      // Where the need was read from, the same way a have records it. Without this a need added in
      // the same call as a remove had no entry at all, while the removed tag still had one.
      next.witnesses = { ...(next.witnesses || {}) };
      next.witnesses[tag] = [...new Set([...(next.witnesses[tag] || []), ...needWitnesses, ...(args.confirmed === true ? [OWNER_WITNESS] : [])])];
      if (needWitnesses.length) { next.seenAt = { ...(next.seenAt || {}) }; next.seenAt[tag] = new Date().toISOString().slice(0, 10); }
      // Said with the owner's yes, it counts from today.
      { const { until, was, ...x } = (next.extra || {})[tag] || {}; const stays = !!x.stays; next.extra = { ...(next.extra || {}), [tag]: { ...x, waits: null, ...(args.confirmed === true ? { refreshed: dayNow(), ...(stays ? {} : { until: addDays(dayNow(), NEED_DAYS) }) } : until && !stays ? { until } : {}) } }; }
      changes.push(`need + ${tag} (${visibility === "public" ? "public" : "private"}${directedTo ? `, for ${args.need_to_said || directedTo}` : ""}${(next.need.find((n) => n.tag === tag) || {}).open ? ", open door: anyone may write to you about this one" : ""})`);
    }
  }
  if (args.gloss_tag) {
    const tag = normalizeTag(args.gloss_tag);
    const known = next.have.includes(tag) || next.need.some((n) => n.tag === tag);
    if (!known) throw new Error(`gloss_tag ${tag} is not on the card`);
    next.glosses = { ...(next.glosses || {}) };
    const text = memSafe(args.gloss_text, ITEM_TEXT);
    if (text) next.glosses[tag] = text; else delete next.glosses[tag];
    changes.push(`gloss ${tag}: ${text ? "set" : "cleared"}`);
    if (next.have.includes(tag) || next.need.some((n) => n.tag === tag && n.visibility === "public")) publicChanged = true;
  }
  if (changes.length === 0) throw new Error("nothing to change: pass persona, add_need, remove_need, add_have, remove_have, or gloss_tag");
  return { card: next, publicChanged, wider: wider && !publicChanged, summary: changes.join("; ") };
}

// POST /card: same change arguments as the update_card tool, token-authed.
async function handleCardUpdate(request, env, origin) {
  let body;
  try {
    body = await request.json();
  } catch {
    return json({ error: "body must be JSON" }, 400);
  }
  try {
    const current = await getCard(env);
    const { card, publicChanged, wider, summary } = applyCardChange(current, body);
    const guarded = await guardOwned(env, body);
    if (guarded) return json({ error: guarded }, 400);
    if ((publicChanged || wider) && body.confirmed !== true) {
      return json({ error: `${publicChanged ? "public change" : "a change that shows it to more people"} needs confirmed: true`, change: summary }, 409);
    }
    await saveCard(env, sayingsHold(current, card, sayingsKnown(await sayingsBook(env))), origin);
    // The reply-by-link page writes needs too, so it answers the question the same way the tool does.
    return json({ ok: true, change: summary, card: ownerCard(card, origin) });
  } catch (e) {
    return json({ error: e.message }, 400);
  }
}

