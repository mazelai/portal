// The link to a person's own page shows one button, and the button opens it. This presses it.
export const press = (worker, env, link) => { const [at, q] = link.split('?'); return worker.fetch(new Request(at, { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: q }), env); };
