// The portal's source is the named files in portal/src. A portal runs one file, so this joins them, in the
// order of their numbers, into portal/src/index.js. It rewrites nothing: the joined file is the named files
// one after the other, each without its first line. That first line says what the file does, and the index in
// portal/src/README.md and in the README at the top is made of those lines.
//
//   node portal/bin/join.mjs               joins the files, and writes the index and create-mazel/lib/names.js
//   node portal/bin/join.mjs check         says no when the joined file or the index is behind the named files
//   node portal/bin/join.mjs where 5432    which named file, and which line in it, is line 5432 of index.js
//   node portal/bin/join.mjs public DIR    writes the same named files, without what is not released, into the new folder DIR
import { readFileSync, writeFileSync, readdirSync, existsSync, chmodSync, mkdirSync } from "node:fs";
import { pathToFileURL } from "node:url";
import { released, isCommand } from "./release-worker.mjs";
const at = (p) => new URL(p, import.meta.url);
export const SRC = at("../src/");
export function parts(dir = SRC) {
  const names = readdirSync(dir).filter((f) => /^\d\d-[a-z-]+\.js$/.test(f)).sort();
  const stray = readdirSync(dir).filter((f) => f.endsWith(".js") && f !== "index.js" && !names.includes(f));
  if (stray.length) throw new Error(`portal/src/${stray[0]} has no place in the order. Name it like 07-guard.js`);
  if (new Set(names.map((f) => f.slice(0, 2))).size !== names.length) throw new Error("two files in portal/src have the same number");
  return names.map((name) => {
    const all = readFileSync(new URL(name, dir), "utf8"), cut = all.indexOf("\n") + 1, first = all.slice(0, cut).trim();
    if (!/^\/\/ \S/.test(first) || !all.endsWith("\n")) throw new Error(`portal/src/${name} has to start with one comment line that says what it does, and end with a new line`);
    return { name, does: first.slice(3), body: all.slice(cut) };
  });
}
export const join = (list) => list.map((p) => p.body).join("");
// The check of who signed a release is one file, used by the update page and the program for a person's own machine. A portal
// that updates itself has it too: this writes it into the named file that asks for it.
const SIGNED_A = "// <signed> written by portal/bin/join.mjs from portal/create-mazel/lib/signed.js\n", SIGNED_Z = "// </signed>\n";
function signedPart() {
  const lib = at("../create-mazel/lib/signed.js"), file = existsSync(lib) && parts().find((p) => p.body.includes(SIGNED_A)); if (!file) return null;
  const url = new URL(file.name, SRC), was = readFileSync(url, "utf8"), i = was.indexOf(SIGNED_A) + SIGNED_A.length, j = was.indexOf(SIGNED_Z);
  return [url, `${was.slice(0, i)}const SIGNED = (() => {\n${readFileSync(lib, "utf8").replace(/^export /gm, "")}return { isSigned, releaseOf, sha256, RELEASE_KEY, RELEASES };\n})();\n${was.slice(j)}`];
}
// The named file that holds a piece of text, for the two builds that write into the source.
export function fileWith(text) {
  const hit = parts().filter((p) => p.body.includes(text));
  if (hit.length !== 1) throw new Error(`${hit.length ? "more than one file" : "no file"} in portal/src has ${text.trim()}`);
  return new URL(hit[0].name, SRC);
}
// What is not released can start in one file and end in another, so it is cut out of the whole and the whole
// is divided again. A file with nothing left in it is not there.
export function releasedParts(list) {
  const mark = (n) => `// <<${n}>>\n`, text = released(list.map((p) => mark(p.name) + p.body).join("")), out = [];
  const heads = list.map((p) => ({ p, i: text.indexOf(mark(p.name)) })).filter((h) => h.i >= 0);
  heads.forEach(({ p, i }, k) => { const body = text.slice(i + mark(p.name).length, k + 1 < heads.length ? heads[k + 1].i : undefined); if (body.trim()) out.push({ ...p, body }); });
  if (join(out) !== released(join(list))) throw new Error("the released files do not join into the released portal");
  return out;
}
export function index(list, folder = "") {
  const left = new Map(releasedParts(list).map((p) => [p.name, p.body.trim().split("\n").length]));
  return `| File | What it does |\n| --- | --- |\n${list.map((p) => `| [\`${p.name}\`](${folder}${p.name}) | ${p.does}${(left.get(p.name) || 0) < 2 ? " Not released yet." : ""} |`).join("\n")}\n`;
}
const page = (list) => `# The portal's source

${index(list)}
A portal runs one file, \`index.js\`. It is these files joined in the order of their numbers, with
nothing changed. So change the named files, never \`index.js\`, and then run:

\`\`\`
node portal/bin/join.mjs
\`\`\`

All of them share one space: a function in one file can be used in any other, with no import. The
first line of each file says what it does, and this page is made of those lines.

An error names a line of \`index.js\`. \`node portal/bin/join.mjs where 5432\` says which file that is.
`;
const A = "<!-- index: written by portal/bin/join.mjs -->\n", Z = "<!-- /index -->\n";
function outputs(list) {
  const out = [[new URL("index.js", SRC), join(list)], [new URL("README.md", SRC), page(list)]], top = at("../../README.md");
  const was = existsSync(top) ? readFileSync(top, "utf8") : "", i = was.indexOf(A), j = was.indexOf(Z);
  if (i >= 0 && j > i) out.push([top, was.slice(0, i) + A + index(list, "portal/src/") + was.slice(j)]);
  // The endings of a handle, for the installer and the setup page. The portal has the one place they are written.
  const lib = at("../create-mazel/lib/"), names = join(list).match(/\/\/ ---- SHARED NAMES BEGIN.*\n([\s\S]*?)\/\/ ---- SHARED NAMES END/);
  if (existsSync(lib) && names) out.push([new URL("names.js", lib), `// Written by portal/bin/join.mjs. Change portal/src/04-private-card.js instead.\n${names[1].replace(/^const /gm, "export const ")}`]);
  return out;
}
const put = (file, text) => { if (existsSync(file)) chmodSync(file, 0o644); writeFileSync(file, text); };
if (isCommand(import.meta.url)) {
  const [cmd, arg] = process.argv.slice(2), signed = signedPart(); if (!cmd && signed) writeFileSync(...signed);
  const list = parts();
  if (cmd === "check") {
    const behind = [...outputs(list), ...(signed ? [signed] : [])].filter(([f, t]) => !existsSync(f) || readFileSync(f, "utf8") !== t).map(([f]) => f.pathname.split("/").slice(-3).join("/"));
    console.log(behind.length ? `!! not the named files joined: ${behind.join(", ")}. Change the named files in portal/src, then run: node portal/bin/join.mjs` : `source: index.js is the ${list.length} named files joined`);
    process.exit(behind.length ? 1 : 0);
  } else if (cmd === "where") {
    let n = Number(arg); const p = list.find((x) => { const l = x.body.split("\n").length - 1; if (n >= 1 && n <= l) return true; n -= l; return false; });
    if (!p) { console.log(`index.js has no line ${arg}`); process.exit(1); }
    console.log(`portal/src/${p.name}:${n + 1}`);
  } else if (cmd === "public") {
    if (!arg) throw new Error("say where: node portal/bin/join.mjs public DIR");
    const dir = pathToFileURL(arg.replace(/\/*$/, "/")), out = releasedParts(list);
    if (existsSync(dir)) throw new Error(`${arg} is there already, and nothing is written over it`);
    mkdirSync(dir, { recursive: true });
    for (const p of out) writeFileSync(new URL(p.name, dir), `// ${p.does}\n${p.body}`);
    writeFileSync(new URL("index.js", dir), join(out)); writeFileSync(new URL("README.md", dir), page(out));
    console.log(`${out.length} of ${list.length} named files written, without what is not released`);
  } else {
    for (const [f, t] of outputs(list)) put(f, t);
    chmodSync(new URL("index.js", SRC), 0o444);   // so an editor says so before somebody changes the joined file by hand
    console.log(`index.js joined from ${list.length} named files`);
  }
}
