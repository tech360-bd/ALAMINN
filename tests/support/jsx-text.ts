/**
 * The text a browser renders from a JSX fragment.
 * ----------------------------------------------
 * JSX source is not HTML, but the two agree on the one thing that matters
 * here: the reader sees the text between the tags. This helper reads a
 * fragment the way the renderer does — whitespace-only lines between
 * elements disappear, an explicit `{" "}` stays, and every tag is removed —
 * so a test can compare what a component says with what it is supposed to
 * say.
 *
 * A tag is removed only when it is a complete tag (`<name …>`, `</name>` or
 * a fragment `<>` / `</>`), read with its attributes: a quoted string or a
 * `{…}` expression may contain `<` and `>` without ending the tag, as in
 * `onClick={() => open("a > b")}`. The removal repeats until a pass finds
 * no tag left, so a fragment such as `<<b>script>` leaves no `<script>`
 * behind. A `<` that does not open a complete tag is ordinary text and is
 * kept: `2 < 3` survives, and a broken tag makes the comparison fail instead
 * of being silently swallowed.
 */

function isLetter(ch: string | undefined): boolean {
  return ch !== undefined && ((ch >= "a" && ch <= "z") || (ch >= "A" && ch <= "Z"));
}

function isNameChar(ch: string): boolean {
  return (
    isLetter(ch) ||
    (ch >= "0" && ch <= "9") ||
    ch === "." ||
    ch === ":" ||
    ch === "-" ||
    ch === "_"
  );
}

/** Where the quoted string or brace expression at `index` ends (inclusive), or -1. */
function expressionEnd(source: string, index: number): number {
  const opener = source[index];
  if (opener !== "{") {
    const close = source.indexOf(opener, index + 1);
    return close === -1 ? -1 : close;
  }
  let depth = 0;
  for (let at = index; at < source.length; at++) {
    const ch = source[at];
    if (ch === '"' || ch === "'" || ch === "`") {
      const close = source.indexOf(ch, at + 1);
      if (close === -1) return -1;
      at = close;
      continue;
    }
    if (ch === "{") depth++;
    else if (ch === "}" && --depth === 0) return at;
  }
  return -1;
}

/** Where the tag that starts at `start` ends (exclusive), or -1 when it is not a complete tag. */
function tagEnd(source: string, start: number): number {
  let index = start + 1;
  if (source[index] === "/") index++;
  if (source[index] === ">") return index + 1;
  if (!isLetter(source[index])) return -1;
  while (index < source.length && isNameChar(source[index])) index++;
  while (index < source.length) {
    const ch = source[index];
    if (ch === ">") return index + 1;
    if (ch === "<") return -1;
    if (ch === '"' || ch === "'" || ch === "`" || ch === "{") {
      const end = expressionEnd(source, index);
      if (end === -1) return -1;
      index = end + 1;
      continue;
    }
    index++;
  }
  return -1;
}

/** One pass: every complete tag removed, everything else kept. */
function removeTagsOnce(source: string): string {
  let out = "";
  let index = 0;
  while (index < source.length) {
    const lt = source.indexOf("<", index);
    if (lt === -1) {
      out += source.slice(index);
      break;
    }
    out += source.slice(index, lt);
    const end = tagEnd(source, lt);
    if (end === -1) {
      out += "<";
      index = lt + 1;
    } else {
      index = end;
    }
  }
  return out;
}

/**
 * Remove every complete tag. Removing one tag can complete another
 * (`<<b>script>`), so passes repeat until nothing changes.
 */
export function stripTags(source: string): string {
  let text = source;
  let previous: string;
  do {
    previous = text;
    text = removeTagsOnce(text);
  } while (text !== previous);
  return text;
}

/** The text a reader sees: tags removed, JSX spacing applied, whitespace collapsed. */
export function renderedText(jsx: string): string {
  return stripTags(
    jsx
      .replace(/>\s+</g, "><")
      .replace(/\{"\s*"\}/g, " "),
  )
    .replace(/\s+/g, " ")
    .trim();
}
