import { describe, expect, it } from "vitest";
import { EXPERTISE_MODULES, MY_WORK_HIGHLIGHTS } from "@/lib/site-data";

/**
 * A homepage heading must earn its place.
 *
 * The page once carried 21 <h2>s and 77 <h3>s, and the same sentences were
 * doing duty in more than one section: four expertise modules reappeared
 * verbatim as "My Work" cards, an article appeared in both #insights and
 * #updates, and the footer reused the contact section's headline word for
 * word. Each section looked fine in isolation; the page read as a stutter.
 *
 * These are the two duplications expressible in static data. (The footer
 * headline and the duplicate article feed were fixed in the components.)
 */
describe("homepage headings are not duplicated across sections", () => {
  it("My Work delivery titles do not repeat the expertise module names", () => {
    const modules = new Set(EXPERTISE_MODULES.map((m) => m.title.trim().toLowerCase()));
    const repeated = MY_WORK_HIGHLIGHTS.filter((w) =>
      modules.has(w.title.trim().toLowerCase()),
    ).map((w) => w.title);

    expect(
      repeated,
      "these My Work titles repeat an expertise module verbatim — describe the delivery instead",
    ).toEqual([]);
  });

  it("every My Work title is distinct from the others", () => {
    const titles = MY_WORK_HIGHLIGHTS.map((w) => w.title.trim().toLowerCase());
    expect(new Set(titles).size, "duplicate My Work title").toBe(titles.length);
  });

  it("every expertise module name is distinct", () => {
    const titles = EXPERTISE_MODULES.map((m) => m.title.trim().toLowerCase());
    expect(new Set(titles).size, "duplicate expertise module").toBe(titles.length);
  });
});
