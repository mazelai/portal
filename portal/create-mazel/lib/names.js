// Written by portal/bin/join.mjs. Change portal/src/04-private-card.js instead.
// The endings of the usernames the Mazel directory keeps. This is the one place they are written, and a test
// looks for any other. The first is the one people see; the others are the same name spelled another way. A
// handle that ends in anything else belongs to that domain, which serves its record itself.
export const NAME_ENDINGS = ["mazel", "mazel.ai"];
export const AT_MAZEL = `@${NAME_ENDINGS[0]}`;
// The part before the ending, or null when the Mazel directory does not keep this handle.
export const mazelName = (handle) => { const [name, ending, ...more] = String(handle || "").trim().toLowerCase().split("@"); return name && !more.length && NAME_ENDINGS.includes(ending) ? name : null; };
// Thirty letters at most before the @, and never trimmed: over that it is refused, with one sentence that a person and
// an AI both read. It is asked when a username is set, and nowhere a username is shown.
export const USERNAME_MAX = 30, USERNAME_LONG = "A username is 30 letters at most.", USERNAME_SIGNS = "Use only letters, numbers, dots, dashes and underscores in a username.";
export const usernameProblem = (handle) => { const f = String(handle || "").trim().split("@")[0]; return f.length > USERNAME_MAX ? USERNAME_LONG : /^[a-z0-9][a-z0-9._-]*$/i.test(f) ? null : USERNAME_SIGNS; };
// What everybody reads, a person and an AI: the whole username, with the capitals its owner typed when there are any.
export const frontOf = (handle) => String(handle || "").trim().split("@")[0];
export const usernameOf = (card) => { const h = String((card && card.handle) || "").trim(), f = frontOf(h), t = frontOf(card && card.username); return (t.toLowerCase() === f.toLowerCase() ? t : f) + h.slice(f.length); };
