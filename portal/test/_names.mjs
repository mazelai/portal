// What a directory says a username is, for the portals of a test that never signed up to one: the portal's own signed record.
// A card is added only when that record names its key, so a test that adds cards needs somebody to ask.
export const namesOf = (portals, worker) => async (url, said = null) => {
  if (said && said.status !== 404) return said;
  const m = /^\/\.well-known\/mazel\/([a-z0-9._-]+)\.json$/.exec(new URL(url).pathname), who = m && /* the one added last, when a test uses a name again */ Object.entries(portals).reverse().find(([, p]) => { const h = String((p.env || p).HANDLE || '').toLowerCase(); return h === m[1] || h === `${m[1]}@mazel`; });
  return who ? worker.fetch(new Request(`https://${new URL(who[0]).host}${new URL(url).pathname}`), who[1].env || who[1]) : said;
};
// Two people who are connected already, as far as this portal's own store says.
export const connect = (portal, handle) => { const m = (portal.env || portal).MAILBOX.m; for (const [k, v] of m) { const raw = typeof v === 'string' ? v : v.v, c = k.startsWith('known:') ? JSON.parse(raw) : {}; if (c.handle === handle) { const next = JSON.stringify({ ...c, mutualAt: new Date().toISOString() }); m.set(k, typeof v === 'string' ? next : { ...v, v: next }); } } };
