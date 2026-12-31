// A page holds each username in two small tags, so that a narrow screen breaks it before the @. A test that reads the
// words of a page imports this, and reads them without those two tags. one-username-test.mjs looks at the tags themselves.
import worker from '../src/index.js';
const real = worker.fetch;
worker.fetch = async function (...a) {
  const res = await real.apply(this, a);
  if (!res.body || !/text\/html/.test(res.headers.get('content-type') || '')) return res;
  return new Response((await res.text()).replace(/<\/?u-[nfl]>/g, ''), { status: res.status, headers: res.headers });
};
