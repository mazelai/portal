// The card is written in the person's own words (spec 14.12 item 8, c), so write_card wants their words
// at setup and at every card refresh. A suite that is about something else sends them as a real AI
// would: counted from the sentences it is about to write. refresh-test checks the rule itself.
const SMALL = new Set('about above after again against along among around because before behind being below between could doing during every first found from have having here into itself just like looking makes might more most never other over same should since some someone such than that their them then there these they this those through under until very were what when where which while will with without would your yours'.split(' '));
// Five words no sentence here uses, so a call whose sentences are too thin to count still says what is wrong with them.
const PAD = { zither: 1, quoin: 1, tessera: 1, withy: 1, sorrel: 1 };
export const wordsOf = (items) => { const out = { ...PAD }; for (const i of items || []) for (const w of String((i && i.text) || '').toLowerCase().match(/[a-z][a-z-]{3,}/g) || []) if (!SMALL.has(w)) out[w] = (out[w] || 0) + 1; return out; };
// Since item 8 (g) it also says which of the three places it could read: here, all of them.
export const REACHED = { transcripts: true, documents: true, ai_work: true };
const one = (args) => (args && Array.isArray(args.items) && args.items.length ? { ...args, ...(args.their_words === undefined ? { their_words: wordsOf(args.items) } : {}), ...(args.reached === undefined ? { reached: REACHED } : {}) } : args);
export const withWords = (name, args) => (name === 'write_card' ? one(args) : name === 'more_tools' && args && args.name === 'write_card' && args.arguments && typeof args.arguments === 'object' ? { ...args, arguments: one(args.arguments) } : args);
