// The proof of concept's privacy check: what the test client received must carry none of the fictional household's
// names or account numbers. Responses are JSON-RPC, and a tool's text is itself JSON. Each text is checked as written
// and every JSON string literal in it is decoded and checked again, recursively: in raw JSON a name after a newline
// reads "\nOkafor", which word boundaries would miss. Literals are taken from the text itself rather than from
// JSON.parse, which keeps only the last of duplicated keys although every value reached the client.
// Names match as words and account numbers as written ("4417", "XXXX-4417"), not inside masked ids such as
// h_8d4e754542914417.
const PRIVATE = /\b(?:Okafor|Daniel|Priya)\b|(?<![0-9A-Za-z])(?:4417|8823|5530)(?![0-9A-Za-z])|XXXX-/;

const LITERAL = /"(?:[^"\\\u0000-\u001f]|\\(?:["\\/bfnrt]|u[0-9a-fA-F]{4}))*"/g;

/** A text as written, then every JSON string literal in it (keys and values), decoded and searched again. */
function plainStrings(text, depth = 0) {
  const out = [text];
  if (depth >= 8) return out;
  for (const [literal] of text.matchAll(LITERAL)) out.push(...plainStrings(JSON.parse(literal), depth + 1));
  return out;
}

/** The private-looking matches in the received texts, or [] when there are none. */
function privateHits(texts) {
  return texts.flatMap((t) => plainStrings(t)).map((s) => s.match(PRIVATE)?.[0]).filter(Boolean);
}

module.exports = { PRIVATE, privateHits };
