// Three made-up people in three trades, each with sayings of their own (spec 14.12 item 8, g). Nobody
// here is real. sayings-test writes a card for each through the portal; reliability.mjs gives each
// finished item to an AI that knows nothing about them.
const has = (text, where, sayings) => ({ side: 'HAS', text, from: ['notes', 'mail'], seen: '2026-12', where, about: 'work', ...(sayings ? { sayings } : {}) });
const need = (text, asked, where) => ({ side: 'NEED', text, from: 'mail', seen: '2026-12-16', where, asked, closing: 'none', about: 'work' });
const means = (saying, what, where, when) => ({ saying, means: what, where, when });

export const PEOPLE = [
  { trade: 'a carpenter who builds timber frames', handle: 'ines@mazel', persona: 'Builds and mends timber frames in green oak. Works with a yard crew of four.',
    their_words: { 'green oak': 18, 'timber frame': 15, barn: 12, 'scarf joint': 9, pegs: 8, 'tie beam': 6, chisel: 5 },
    sayings: { 'measure twice': 6, 'the wood decides': 5, 'pegs not nails': 4 },
    items: [
      has('Can cut a green oak timber frame to within 2 mm in the yard, so a 9 metre barn goes up in 4 days: measure twice.', 'notes on the last barn raise',
        [means('measure twice', 'every joint is checked against the drawing and test fitted in the yard before anything goes to site', 'call with a barn owner about the raise', '2026-12-02')]),
      has('Can mend a 300 year old barn with oak pegs and a scarf joint so no steel shows: pegs not nails.', 'repair guide for barn owners',
        [means('pegs not nails', 'old frames are mended with oak pegs and cut joints, never with steel plates or screws', 'repair guide sent to barn owners', '2026-11-20')]),
      has('Can tell an owner which green oak tie beam to keep and which to replace in a 2 hour visit: the wood decides.', 'survey notes for a farm',
        [means('the wood decides', 'the cracks and the grain of each beam are read first, and the repair plan follows what they show', 'call about a tie beam survey', '2026-12-09')]),
      has('Can teach 6 people to cut a scarf joint with a chisel in one weekend.', 'course notes for the yard'),
      has('Can lend a barn of 200 square metres for drying green oak through the winter.', 'email about the drying barn'),
      need('Looking for 40 cubic metres of green oak from a mill within 100 km.', 'who has 40 cubic metres of green oak for me?', 'email to two mills'),
      need('Looking for a second carpenter for a timber frame raise of 5 days.', 'I need a second carpenter for the raise', 'email to the yard crew'),
    ] },
  { trade: 'a baker who runs a wholesale bakery', handle: 'odile@mazel', persona: 'Runs a wholesale bakery that bakes at night for cafes. Makes sourdough and rye.',
    their_words: { sourdough: 16, loaves: 14, 'night bake': 12, proofing: 10, 'deck oven': 9, wholesale: 8, rye: 7 },
    sayings: { 'slow dough': 6, 'bake to the bell': 4, 'flour is the cheap part': 3 },
    items: [
      has('Can move a wholesale bakery of 900 loaves a night to sourdough without adding a shift: slow dough.', 'notes on the bakery move',
        [means('slow dough', 'the dough rests cold for eighteen hours, so mixing is done by day and only baking by night', 'call with a cafe owner about supply', '2026-12-03')]),
      has('Can plan a night bake so 14 cafes get warm loaves by six in the morning: bake to the bell.', 'delivery plan for the cafes',
        [means('bake to the bell', 'each oven load is timed backwards from the minute the delivery van has to leave', 'delivery plan sent to cafes', '2026-11-21')]),
      has('Can show a small bakery where its money goes in a 2 hour visit, loaves counted: flour is the cheap part.', 'costing sheet for two bakeries',
        [means('flour is the cheap part', 'most of what a loaf costs is labour and unsold bread, so the savings are found there', 'costing sheet shared with two bakeries', '2026-12-08')]),
      has('Can teach 8 people proofing and shaping for rye loaves in one morning.', 'course notes for new bakers'),
      has('Can lend a deck oven with room for 60 loaves on two afternoons a week.', 'email about the spare oven'),
      need('Looking for a mill that can deliver 2 tonnes of rye flour a month.', 'who can deliver 2 tonnes of rye a month?', 'email to three mills'),
      need('Looking for a second baker for the night bake, 4 nights a week.', 'I need a second baker for the night bake', 'email to the bakers list'),
    ] },
  { trade: 'a freight forwarder at a port', handle: 'kofi@mazel', persona: 'Moves chilled goods through one port for importers and exporters. Runs a desk of three.',
    their_words: { customs: 17, port: 15, reefer: 13, 'bill of lading': 11, pallets: 9, demurrage: 8, consignment: 6 },
    sayings: { 'paper before boxes': 7, 'the last mile lies': 4, 'one name on the door': 3 },
    items: [
      has('Can clear customs for a reefer of 22 pallets in one day at the port: paper before boxes.', 'notes on a first shipment',
        [means('paper before boxes', 'every customs form is filed and accepted before the goods are loaded, so nothing waits on the quay', 'call with an exporter about a first shipment', '2026-12-04')]),
      has('Can price a consignment to a shop door in 6 countries, final leg included: the last mile lies.', 'pricing guide for importers',
        [means('the last mile lies', 'a quoted price stops at the depot, and delivery to the door often costs as much again', 'pricing guide sent to importers', '2026-11-27')]),
      has('Can run 30 shipments a month through customs for an importer from a single desk: one name on the door.', 'notes on the importer desk',
        [means('one name on the door', 'one person owns a shipment from pickup to delivery, and the customer calls only them', 'call with an importer', '2026-12-11')]),
      has('Can explain a bill of lading to a first-time exporter in 20 minutes.', 'guide for new exporters'),
      has('Can find reefer space for 10 pallets out of the port inside a week.', 'email about reefer space'),
      need('Looking for a customs broker who handles cut flowers at a port in the north.', 'who knows a customs broker for cut flowers?', 'email to two brokers'),
      need('Looking for cold storage for 60 pallets near the port for 3 weeks.', 'I need cold storage for 60 pallets', 'email to the port office'),
    ] },
];
export const REACHED = { transcripts: true, documents: true, ai_work: true };
export const cardOf = (p, over = {}) => ({ handle: p.handle, persona: p.persona, their_words: p.their_words, sayings: p.sayings, reached: REACHED, items: p.items, ...over });
