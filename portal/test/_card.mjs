// Signs an invented card the way A2A signs one (section 8.4), for tests that play the other portal.
const canon = (v) => v === null || typeof v !== 'object' ? JSON.stringify(v) : Array.isArray(v) ? '[' + v.map(canon).join(',') + ']' : '{' + Object.keys(v).filter((k) => v[k] !== undefined).sort().map((k) => JSON.stringify(k) + ':' + canon(v[k])).join(',') + '}';
const empty = (v) => v === '' || (Array.isArray(v) ? !v.length : v && typeof v === 'object' && !Object.keys(v).length);
const bare = (o, keys) => { const c = { ...o }; for (const k of keys) if (empty(c[k])) delete c[k]; return c; };
const b64 = (x) => Buffer.from(x).toString('base64url');
export async function signCard(priv, { signatures, ...card }) {
  if (!(priv instanceof CryptoKey)) priv = await crypto.subtle.importKey('jwk', priv.priv || priv, { name: 'Ed25519' }, false, ['sign']);
  const c = bare(card, ['securitySchemes', 'securityRequirements', 'documentationUrl', 'iconUrl']);
  if (c.supportedInterfaces) c.supportedInterfaces = c.supportedInterfaces.map((i) => bare(i, ['tenant']));
  if (c.skills) c.skills = c.skills.map((k) => bare(k, ['examples', 'inputModes', 'outputModes', 'securityRequirements']));
  const head = b64(canon({ alg: 'EdDSA', typ: 'JOSE' }));
  return { ...card, signatures: [{ protected: head, signature: b64(await crypto.subtle.sign({ name: 'Ed25519' }, priv, new TextEncoder().encode(`${head}.${b64(canon(c))}`))) }] };
}
