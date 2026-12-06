# Project case-study review workflow

Five of the six projects — ALO Education, ALO Labs Agent Hub, English AI,
ICLA Global Academy and TECH360 — have no case-study text beyond the short
descriptions the database already holds. This is how the owner fills them in
without anything being invented.

The Alaminn.info draft (`alaminn-info.json`) follows the same rules and is
waiting for the owner's approval.

---

## The rules

1. **Write only what can be supported.** An empty part is shown on the page as
   "Not published yet". That is the correct state for anything that has not
   been written or approved.
2. **Do not invent** architecture, modules, workflows, outcomes, metrics or a
   roadmap. If it is not built, say so with a `[planned]` tag or leave it out.
3. **Tag the stage of each line** with what the evidence supports:
   `[implemented]`, `[tested]`, `[in-testing]`, `[planned]`,
   `[experimental]`.
4. **Local test results are not production usage.** A number needs its source
   and the date it was checked.
5. **Pictures of real products are real screenshots.** An AI-generated picture
   may be used only as a concept illustration, and its description must say
   so. Never generate a picture of a real person.

---

## The parts of a case study

| # | Part on the page | Field(s) | What belongs there |
| --- | --- | --- | --- |
| 01 | Overview | `fullDescription` | What the project is, in a paragraph or two. |
| 02 | Problem, objectives and solution | `businessProblem`, `objectives`, `solution` | The problem it addresses, what it set out to do, and how it does it. |
| 03 | Architecture and system design | `architecture` | How it is built: components, data stores, integrations. Only what exists. |
| 04 | Technology stack | `technologies` | Comma-separated list. |
| 05 | Modules and features | `modules` | One item per line. |
| 06 | AI integrations and workflows | `workflows` | One item per line. |
| 07 | Role and contribution | `approvedRole`, `responsibilities` | The owner's role, and what the owner is responsible for. |
| 08 | Screenshots and demos | `galleryItems`, cover and hero pictures | See "Pictures" below. |
| 09 | Challenges and solutions | `challenges` | One item per line: the challenge and what was done about it. |
| 10 | Outcomes and current status | `outputs`, `outcomes` | What it produces, and what has been measured — with the source and the date. |
| 11 | Roadmap | `roadmap` | One item per line, usually `[planned]`. |

### Line format

List fields (`modules`, `workflows`, `responsibilities`, `challenges`,
`outputs`, `roadmap`) take one item per line:

```
[implemented] Public site — homepage, projects, case studies
[tested] Media privacy — public and private upload folders
[planned] ALO Labs connection — approved workflows on request
```

- The tag is optional. Use the one the evidence supports.
- A short title before ` — ` (or `: `) becomes the item's title.
- Paragraph fields (`fullDescription`, `objectives`, `businessProblem`,
  `solution`, `architecture`, `outcomes`) take ordinary paragraphs separated
  by a blank line.

---

## Pictures

| Field | Purpose |
| --- | --- |
| `coverMedia` | The picture on cards and lists. |
| `heroImage` | The picture at the top of the project page. Empty means the cover is used. |
| `heroMobileImage` | Optional phone version of the hero, used under 640px when a crop would cut the subject. |
| `galleryItems` | Up to 24 pictures for the page. |

Each picture has:

| Key | Meaning |
| --- | --- |
| `url` | A path on this site (for example `/projects/tech360/cover.jpg`) or an `https://` address. |
| `alt` | What the picture shows. Required for meaning; an AI-generated concept picture must say so. |
| `focus` | The point that must stay in frame, as `50% 20%`. |
| `caption` | Optional line under the picture. |
| `credit` | Optional credit. |
| `mobileUrl` | Optional phone version. |
| `placement` | `demo`, `overview` or `architecture` — the part of the page it belongs to. |

Cover and hero pictures also take `…Alt`, `…Focus`, `…Caption` and
`…Ratio` (`16:10`, `4:3`, `1:1`, `3:4`, `9:16` or `21:9`).

The five projects currently show concept covers because their own cover is
empty. A real screenshot can replace a concept cover; its description must
then describe the screenshot.

---

## Two ways to edit

### A. In the projects console

1. Open **Projects** in the admin console.
2. Edit the project and press **Save**.
3. Press the eye button to read the page as an editor
   (`/projects/<slug>?preview=1`).

This is the quickest way to make a small change.

### B. With a draft file

Each project has a draft in this folder. A draft holds the content of one
project and nothing else.

```bash
# What is written and what is empty, for every project
npx tsx scripts/case-studies/draft.ts status

# Start again from what the console holds (refuses to replace a file without --force)
npx tsx scripts/case-studies/draft.ts export tech360 --force

# See what a draft would change — nothing is written
npx tsx scripts/case-studies/draft.ts apply docs/case-studies/tech360.json

# Write it to the local review database
npx tsx scripts/case-studies/draft.ts apply docs/case-studies/tech360.json --confirm
```

`apply` prints every field it would write, marks the ones that change, and
writes only with `--confirm`. It uses the same validation as the console and
refuses a database that is not on the machine unless `--allow-remote` is
given.

**Export again before you edit.** A draft is a snapshot; applying it writes
every field it contains, so a stale draft would put back what it was exported
with.

---

## Publishing

A draft never changes the name, slug, category, status, visibility, featured
flag, evidence status, confidentiality, dates or approved address. Those stay
in the console, so a draft cannot publish a project.

When the content is approved:

1. In the console, set **Status** to what the project really is.
2. Set **Evidence status** to what the evidence supports. Leave it
   **Unverified** if no evidence has been reviewed.
3. Set **Visibility** to **Public**.

Until visibility is public, the project answers 404 to visitors; the preview
address keeps working for signed-in editors.

---

## State on 6 December 2026

| Project | Written | Empty |
| --- | --- | --- |
| ALO Education | overview, problem, solution, technologies, role | objectives, architecture, modules, workflows, responsibilities, challenges, outputs, outcomes, roadmap |
| ALO Labs Agent Hub | overview, problem, solution, technologies, role | objectives, architecture, modules, workflows, responsibilities, challenges, outputs, outcomes, roadmap |
| English AI | overview, problem, solution, technologies, role | objectives, architecture, modules, workflows, responsibilities, challenges, outputs, outcomes, roadmap |
| ICLA Global Academy | overview, problem, solution, technologies, role | objectives, architecture, modules, workflows, responsibilities, challenges, outputs, outcomes, roadmap |
| TECH360 | overview, problem, solution, technologies, role | objectives, architecture, modules, workflows, responsibilities, challenges, outputs, outcomes, roadmap |

The drafts contain exactly these database values and empty strings for the
rest. No cover, hero or gallery picture is stored for the five projects.
