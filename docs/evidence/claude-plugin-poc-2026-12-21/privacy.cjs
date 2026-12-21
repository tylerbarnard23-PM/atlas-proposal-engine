// The proof of concept's privacy check: what the test client received must carry none of the fictional household's
// names or account numbers. Responses are JSON-RPC, and a tool's text is itself JSON, so each text is decoded down to
// its plain strings first: in raw JSON a name after a newline reads "\nOkafor", which word boundaries would miss.
// Names match as words and account numbers as written ("4417", "XXXX-4417"), not inside masked ids such as
// h_8d4e754542914417.
const PRIVATE = /\b(?:Okafor|Daniel|Priya)\b|(?<![0-9A-Za-z])(?:4417|8823|5530)(?![0-9A-Za-z])|XXXX-/;

/** Every plain string in a text: itself, or, when it is JSON, every key and string value, decoded again if JSON. */
function plainStrings(text, depth = 0) {
  if (depth < 8 && /^\s*[[{"]/.test(text)) {
    try {
      const out = [];
      const walk = (v) => {
        if (typeof v === "string") out.push(...plainStrings(v, depth + 1));
        else if (Array.isArray(v)) v.forEach(walk);
        else if (v && typeof v === "object") for (const [k, x] of Object.entries(v)) (out.push(k), walk(x));
        else if (v != null) out.push(String(v));
      };
      walk(JSON.parse(text));
      return out;
    } catch {
      // not JSON: check it as written
    }
  }
  return [text];
}

/** The private-looking matches in the received texts, or [] when there are none. */
function privateHits(texts) {
  return texts.flatMap((t) => plainStrings(t)).map((s) => s.match(PRIVATE)?.[0]).filter(Boolean);
}

module.exports = { PRIVATE, privateHits };
