# Family page — a public page the Owner edits himself

**Date:** 2026-12-06 (sandbox clock) · **Branch:** `arena/17805a57-alaminn` ·
**Status:** implemented and verified on a local preview; nothing is pushed.

## 1. What the Owner asked

A page for his family, or one page where he can update anything himself.
His answer to the clarifying question: a **public page, edited from the
admin console**.

## 2. What exists now

| Part | Path |
| --- | --- |
| Public page | `src/app/family/page.tsx` (`/family`) |
| Editor | `src/app/admin/family/page.tsx` (Platforms → Family → Family Page) |
| API | `src/app/api/v1/admin/family/{route,members,members/[id],posts,posts/[id]}` |
| Content rules | `src/lib/family/content.ts` |
| Permission | `family.view`, `family.update` in `src/lib/rbac.ts` |
| Tables | `FamilyPage`, `FamilyMember`, `FamilyPost` in both Prisma schemas |
| Migrations | `prisma/migrations/{sqlite,mysql}/20261206000000_family_page` |

- **The Owner writes everything.** The page has a title, subtitle,
  introduction, one picture, family members (name, relation, short note,
  picture) and updates (title, text, picture). Nothing about his family is
  seeded: the page ships with placeholder text and his own pool photograph,
  and no member or update exists until he adds one.
- **Pictures are uploaded from the editor** through the existing upload
  endpoint (`/api/v1/admin/uploads`, 10 MB maximum, JPEG/PNG/WebP), or
  pasted as an address that starts with `/` or `https://`. Any other
  address is refused.
- **Privacy by default.** The page carries `noindex, nofollow`; the switch
  "Keep out of search engines" can be turned off. "Show on the public site"
  takes the page off the site without deleting anything. The page is not
  linked from the public navigation or footer.
- **Only the Owner and a Super Admin can open or change it.** Both
  permissions are granted to no other role, and the role is re-read from
  the database on every request. An anonymous request to the API gets 401
  and the editor redirects to the admin login.
- **Pictures are shown at their own proportions** in a rounded frame:
  member pictures as a circle, update pictures at 16:10 with `object-fit:
  cover`. A member or an update without a picture is shown without one.
- **Every change is written to the audit log** (`family.page.update`,
  `family.member.*`, `family.post.*`).

## 3. What the Owner should know

- **The database migration has to be applied when this is deployed.** Until
  the `FamilyPage`, `FamilyMember` and `FamilyPost` tables exist, `/family`
  shows the placeholder text and the editor reports that the page could not
  be loaded. No existing table or row is changed by the migration.
- **Pictures of family members, and especially of children, are his
  decision.** The editor accepts any picture the upload endpoint accepts;
  it does not check consent. The dashboard agent for this page only gives
  advice and never writes family content.
- **The page is public by address.** Anyone who knows `/family` can open it
  while "Show on the public site" is on, even though it is not in the
  navigation and is kept out of search engines.

## 4. Verification

- End-to-end on the local preview with the admin account: open the editor,
  save the page text, add a member, add an update, read them back through
  the API and on `/family`, then remove the test rows. The public page
  showed the saved title, both sections and `noindex, nofollow`; a
  `javascript:` picture address was refused; anonymous API access returned
  401. The test rows were deleted afterwards.
- Picture upload through the editor was tested with a JPEG: the file was
  stored, the member's picture address was saved, and the public page
  showed it as a loaded 120 px circle. The test member was deleted
  afterwards; the uploaded test file stays in the disposable sandbox.
- `npx tsc` 0 errors; `npm run lint` 0 errors; `npm run test:unit` 136
  files, 1,393 tests passed (workspace registry, schema parity, MySQL
  compatibility, migration ordering, dashboard-agent registry).
- Not tested: the page on a phone-sized screen beyond the 390 px overflow
  check, and the MySQL migration against a real MySQL server.
