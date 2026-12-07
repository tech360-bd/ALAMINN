/**
 * Regular-expression helpers for the tests.
 * -----------------------------------------
 * A page path is data, not a pattern. `/content/a.b` must not match
 * `/content/axb`, `/higher-study/a+b` must not match `aab`, and a backslash
 * must not turn into a word boundary. `escapeRegExp` escapes every
 * character that has a meaning in a pattern, so the result can be embedded
 * in a larger pattern and still match literally.
 */

/** The characters that have a meaning in a regular expression. */
const SPECIAL = /[.*+?^${}()|[\]\\]/g;

/** `value` with every pattern character escaped. */
export function escapeRegExp(value: string): string {
  return value.replace(SPECIAL, "\\$&");
}

/**
 * `path` as a pattern anchored at the end of a URL. The path is matched
 * literally: only an address that ends with exactly these characters
 * matches.
 */
export function pathPattern(path: string): RegExp {
  return new RegExp(`${escapeRegExp(path)}$`);
}
