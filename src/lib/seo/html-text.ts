/**
 * Visible text of an HTML document.
 * -------------------------------------------------------------------
 * The keyword check reads the text a search engine would read, so this
 * module turns markup into text with a small tokenizer that follows the
 * parts of the HTML parsing rules that matter for text:
 *
 *   - A tag ends at the first ">" that is not inside a quoted attribute
 *     value, so `<a title="a > b">` is one tag.
 *   - Comments, doctypes and processing instructions are not text.
 *   - The content of `script`, `style`, `noscript`, `title` and `textarea`
 *     is raw text: it ends at the first closing tag, whatever case,
 *     whitespace or attributes that tag uses (`</script >` closes it), and
 *     an element that is never closed runs to the end of the input.
 *   - Entities are decoded exactly once, in one pass: `&amp;lt;` stays
 *     `&lt;`, and encoded markup such as `&lt;script&gt;` becomes the text
 *     `<script>` and nothing more.
 *
 * The result is plain text for counting words. It is never parsed as HTML
 * again and must not be rendered as markup.
 *
 * Known limits: only the six entities every page uses are decoded (a named
 * entity such as `&mdash;` is left as written), and the tokenizer does not
 * implement the "script data double escaped" state, so a script whose text
 * starts with `<!--` and contains `<script` is closed at its first
 * `</script>`.
 */

/** Elements whose content is raw text rather than markup. */
const RAW_TEXT = new Set(["script", "style", "noscript", "title", "textarea"]);

/** Raw-text elements that are never visible page text. */
const HIDDEN = new Set(["script", "style", "noscript", "title"]);

/** The named entities this module decodes. */
const NAMED_ENTITIES: Record<string, string> = {
  amp: "&",
  lt: "<",
  gt: ">",
  quot: '"',
  apos: "'",
  nbsp: " ",
};

/** `&name;`, `&#123;` or `&#x1F;` — one entity, matched once. */
const ENTITY = /&(#[0-9]+|#[xX][0-9a-fA-F]+|[a-zA-Z][a-zA-Z0-9]*);/g;

type Token =
  | { type: "text"; value: string }
  | { type: "raw"; name: string; value: string }
  | { type: "tag"; name: string; closing: boolean };

function isSpace(ch: string | undefined): boolean {
  return ch === " " || ch === "\t" || ch === "\n" || ch === "\r" || ch === "\f";
}

function isNameStart(ch: string | undefined): boolean {
  return (
    ch !== undefined &&
    ((ch >= "a" && ch <= "z") || (ch >= "A" && ch <= "Z"))
  );
}

function isNameChar(ch: string): boolean {
  return (
    isNameStart(ch) ||
    (ch >= "0" && ch <= "9") ||
    ch === "-" ||
    ch === ":" ||
    ch === "_"
  );
}

function collapse(value: string): string {
  return value.replace(/\s+/g, " ").trim();
}

/**
 * Decode HTML entities in one pass. A sequence that is not one of the
 * supported entities, or a number that is not a Unicode scalar value, is
 * left exactly as written.
 */
export function decodeEntities(value: string): string {
  return value.replace(ENTITY, (match, body: string) => {
    if (body[0] === "#") {
      const hex = body[1] === "x" || body[1] === "X";
      const code = Number.parseInt(hex ? body.slice(2) : body.slice(1), hex ? 16 : 10);
      const scalar =
        Number.isInteger(code) &&
        code > 0 &&
        code <= 0x10ffff &&
        (code < 0xd800 || code > 0xdfff);
      return scalar ? String.fromCodePoint(code) : match;
    }
    return NAMED_ENTITIES[body.toLowerCase()] ?? match;
  });
}

/**
 * The tag that starts at `start`, or null when the characters do not form
 * a complete tag. An unfinished tag is text, as a browser shows it.
 */
function readTag(
  html: string,
  start: number,
): { name: string; closing: boolean; end: number } | null {
  let index = start + 1;
  const closing = html[index] === "/";
  if (closing) index++;
  const nameStart = index;
  while (index < html.length && isNameChar(html[index])) index++;
  if (index === nameStart) return null;
  const name = html.slice(nameStart, index).toLowerCase();

  let afterEquals = false;
  while (index < html.length) {
    const ch = html[index];
    if (ch === ">") return { name, closing, end: index + 1 };
    if (ch === "=") {
      afterEquals = true;
      index++;
      continue;
    }
    if (isSpace(ch)) {
      index++;
      continue;
    }
    if (afterEquals && (ch === '"' || ch === "'")) {
      const close = html.indexOf(ch, index + 1);
      if (close === -1) return null;
      index = close + 1;
      afterEquals = false;
      continue;
    }
    afterEquals = false;
    index++;
  }
  return null;
}

/** Where the raw text of `name` ends and where the input continues after its closing tag. */
function findRawTextEnd(
  html: string,
  from: number,
  name: string,
): { start: number; end: number } {
  const needle = `</${name}`;
  for (let at = html.indexOf("<", from); at !== -1; at = html.indexOf("<", at + 1)) {
    if (html.slice(at, at + needle.length).toLowerCase() !== needle) continue;
    const after = html[at + needle.length];
    if (after === undefined) break;
    if (after !== ">" && after !== "/" && !isSpace(after)) continue;
    const tag = readTag(html, at);
    return { start: at, end: tag ? tag.end : html.length };
  }
  return { start: html.length, end: html.length };
}

/** Walk the document once, in order, calling `visit` for text, raw text and tags. */
function tokenize(html: string, visit: (token: Token) => void): void {
  let index = 0;
  while (index < html.length) {
    const lt = html.indexOf("<", index);
    if (lt === -1) {
      visit({ type: "text", value: html.slice(index) });
      return;
    }
    if (lt > index) visit({ type: "text", value: html.slice(index, lt) });

    // Comments, including the two abruptly closed forms.
    if (html.startsWith("<!-->", lt)) {
      index = lt + 5;
      continue;
    }
    if (html.startsWith("<!--->", lt)) {
      index = lt + 6;
      continue;
    }
    if (html.startsWith("<!--", lt)) {
      const end = html.indexOf("-->", lt + 4);
      index = end === -1 ? html.length : end + 3;
      continue;
    }
    // Doctype, CDATA section (a bogus comment in HTML) and processing instruction.
    const next = html[lt + 1];
    if (next === "!" || next === "?") {
      const end = html.indexOf(">", lt + 2);
      index = end === -1 ? html.length : end + 1;
      continue;
    }

    const tag = next === "/" || isNameStart(next) ? readTag(html, lt) : null;
    if (!tag) {
      visit({ type: "text", value: "<" });
      index = lt + 1;
      continue;
    }
    visit({ type: "tag", name: tag.name, closing: tag.closing });
    index = tag.end;
    if (!tag.closing && RAW_TEXT.has(tag.name)) {
      const close = findRawTextEnd(html, index, tag.name);
      visit({ type: "raw", name: tag.name, value: html.slice(index, close.start) });
      index = close.end;
    }
  }
}

/** The text a reader sees: no tags, no comments, no script, style or metadata, entities decoded once. */
export function visibleText(html: string): string {
  const parts: string[] = [];
  tokenize(html, (token) => {
    if (token.type === "text") parts.push(token.value);
    else if (token.type === "raw" && !HIDDEN.has(token.name)) parts.push(token.value);
    else parts.push(" ");
  });
  return collapse(decodeEntities(parts.join("")));
}

/** The text of the first `title` element, or "" when the document has none. */
export function titleText(html: string): string {
  let found = false;
  let text = "";
  tokenize(html, (token) => {
    if (found || token.type !== "raw" || token.name !== "title") return;
    found = true;
    text = token.value;
  });
  return collapse(decodeEntities(text));
}

/**
 * The visible text of every element whose tag name is in `names`, in
 * document order. A new element of the set closes the one before it, as a
 * browser shows headings; an element that is never closed runs to the end
 * of the input.
 */
export function elementTexts(html: string, names: readonly string[]): string[] {
  const wanted = new Set(names.map((name) => name.toLowerCase()));
  const texts: string[] = [];
  let open: { name: string; parts: string[] } | null = null;

  const close = () => {
    if (!open) return;
    texts.push(collapse(decodeEntities(open.parts.join(""))));
    open = null;
  };

  tokenize(html, (token) => {
    if (token.type === "tag") {
      if (wanted.has(token.name)) {
        if (token.closing) {
          if (open?.name === token.name) close();
        } else {
          close();
          open = { name: token.name, parts: [] };
        }
      }
      if (open) open.parts.push(" ");
      return;
    }
    if (!open) return;
    if (token.type === "text" || (token.type === "raw" && !HIDDEN.has(token.name))) {
      open.parts.push(token.value);
    } else {
      open.parts.push(" ");
    }
  });
  close();
  return texts;
}
