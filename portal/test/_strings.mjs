// Every piece of text in a JavaScript file, with its line: what stands in quotes and in backticks, and no comment and no
// code. s is the text as it stands; t has § where code is put into it. A test that reads the source for a word uses it. It throws when it loses its way, so it never passes by missing text.
export function strings(src, file = '') {
  const out = [], n = src.length; let i = 0, line = 1, prev = '';
  const lost = (at) => { throw new Error(`${file}:${at}: this text does not end`); };
  const step = () => { if (src[i] === '\n') line++; return src[i++]; };
  const quoted = (q) => { const at = line; let s = ''; i++; while (src[i] !== q) { if (i >= n || src[i] === '\n') lost(at); if (src[i] === '\\') s += step(); s += step(); } i++; out.push({ line: at, s, t: s }); prev = 'S'; };
  const template = () => { const at = line; let s = '', t = ''; i++; while (src[i] !== '`') { if (i >= n) lost(at); if (src[i] === '\\') { const two = step() + step(); s += two; t += two; } else if (src[i] === '$' && src[i + 1] === '{') { i += 2; const b = i; code(true); s += '${' + src.slice(b, i) + '}'; t += '§'; i++; } else { const c = step(); s += c; t += c; } } i++; out.push({ line: at, s, t }); prev = 'S'; };
  const regex = () => { const at = line; let set = false; i++; while (src[i] !== '/' || set) { if (i >= n || src[i] === '\n') lost(at); if (src[i] === '\\') i++; else if (src[i] === '[') set = true; else if (src[i] === ']') set = false; i++; } i++; while (/[a-z]/.test(src[i] || '')) i++; prev = ')'; };
  function code(inside) {
    const from = line;
    while (i < n) { const c = src[i], d = src[i + 1];
      if (/\s/.test(c)) { step(); if (/\w$/.test(prev)) prev += ' '; continue; }
      if (c === '/' && d === '/') { while (i < n && src[i] !== '\n') i++; continue; }
      if (c === '/' && d === '*') { while (i < n && !(src[i] === '*' && src[i + 1] === '/')) step(); i += 2; continue; }
      if (c === '"' || c === "'") { quoted(c); continue; }
      if (c === '`') { template(); continue; }
      if (c === '/' && (!/[\w$)\]S]\s*$/.test(prev) || /(?:^|[^\w$.])(?:return|typeof|case|in|of|else|do)\s*$/.test(prev))) { regex(); continue; }
      if (inside && c === '{') { i++; prev = '{'; code(true); if (i >= n) lost(from); i++; prev = ')'; continue; }
      if (inside && c === '}') return;
      prev = (prev + c).slice(-24); i++; }
    if (inside) lost(from); }
  if (src.startsWith('#!')) while (src[i] !== '\n') i++;
  code(false); return out;
}
