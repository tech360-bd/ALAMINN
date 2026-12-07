/**
 * JSON-LD coverage of the public site.
 * -------------------------------------------------------------------
 * How many public page templates (src/app/**\/page.tsx outside /admin)
 * emit schema.org JSON-LD. This is a fact about the code, not a live
 * measurement, so it is kept honest by a test: tests/unit/aeo-ecosystem
 * .test.ts rescans the source on every run and fails when the number
 * drifts. Update it in the same commit that adds or removes a template.
 */
export const JSON_LD_PAGE_TEMPLATES = 38;
