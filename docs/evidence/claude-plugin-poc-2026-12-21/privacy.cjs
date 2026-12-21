// The proof of concept's privacy check: what the test client received must carry none of the fictional household's
// names or account numbers. Responses are JSON-RPC, and a tool's text is itself JSON. Each text is checked as written
// and every JSON string literal in it is decoded and checked again, recursively: in raw JSON a name after a newline
// reads "\nOkafor", which word boundaries would miss. Literals are taken from the text itself rather than from
// JSON.parse, which keeps only the last of duplicated keys although every value reached the client. Every number with
// a fraction or exponent whose value is a whole number is also checked in its plain form, since 4.417e3 is 4417 to
// whoever reads it; a value that is not a whole number (.4417e0) is never an account number.
// Names match as words and account numbers as written ("4417", "XXXX-4417"), not inside masked ids such as
// h_8d4e754542914417.
const PRIVATE = /\b(?:Okafor|Daniel|Priya)\b|(?<![0-9A-Za-z])(?:4417|8823|5530)(?![0-9A-Za-z])|XXXX-/;

const LITERAL = /"(?:[^"\\\u0000-\u001f]|\\(?:["\\/bfnrt]|u[0-9a-fA-F]{4}))*"/g;
// Number tokens, read left to right so each is taken whole, a leading point included (".4417e0" is 0.4417). A token
// that touches a letter, digit or underscore is part of a word such as h_8d4e754542914417 and is not a number.
const NUMBER = /-?(?:\d+(?:\.\d+)?|\.\d+)(?:[eE][+-]?\d+)?/g;
const numbers = (text) =>
  [...text.matchAll(NUMBER)].filter((m) => !/\w/.test(text[m.index - 1] ?? "") && !/\w/.test(text[m.index + m[0].length] ?? "")).map((m) => m[0]);

/** A text as written, every number in it in plain form, then every JSON string literal in it (keys and values),
 * decoded and searched again. */
function plainStrings(text, depth = 0) {
  const out = [text];
  for (const n of numbers(text)) if (/[.eE]/.test(n) && Number.isInteger(Number(n))) out.push(String(Number(n)));
  if (depth >= 8) return out;
  for (const [literal] of text.matchAll(LITERAL)) out.push(...plainStrings(JSON.parse(literal), depth + 1));
  return out;
}

/** The private-looking matches in the received texts, or [] when there are none. */
function privateHits(texts) {
  return texts.flatMap((t) => plainStrings(t)).map((s) => s.match(PRIVATE)?.[0]).filter(Boolean);
}

module.exports = { PRIVATE, privateHits };
