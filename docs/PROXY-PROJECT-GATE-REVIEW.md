# Proxy `projectGate()` performance and authorization review

Date: 2026-12-25
Scope: analysis only. No proxy, route, database, or authorization behavior was changed.

## Current request flow

```text
GET or HEAD /projects/<slug>[?preview=1]
  |
  v
proxy.ts: CSRF check -> adminGate -> staffGate
  |                         (these gates return immediately for an ordinary
  |                          public project path)
  v
request ID / security headers / request-scoped nonce
  |
  v
projectGate()
  |-- non-GET/HEAD, non-matching path, or dotted asset request
  |   -> pass through
  |
  |-- decode slug; malformed encoding -> rewrite /_project-not-found (404)
  |
  |-- db.project.findUnique({ where: { slug }, select: {
  |     visibility, confidentiality
  |   } })
  |       |
  |       +-- public and not private -> NextResponse.next()
  |       |
  |       +-- existing but not public + preview=1
  |           -> getSessionFromRequest() (JWT + current DB session/user)
  |           -> sessionMayPreviewProjects() (projects.view permission)
  |           -> allowed: NextResponse.next()
  |           -> denied: rewrite /_project-not-found (404)
  |
  +-- missing, unpublished, private, or denied preview
      -> rewrite /_project-not-found (404), X-Robots-Tag: noindex, nofollow
```

The rewrite is intentional: the dynamic project page can render a not-found
component with a streamed 200, while the proxy supplies the required real HTTP
404. A public project does not require a session. `preview=1` only matters for
an existing non-public project.

## Database query impact

- The proxy issues **one** `Project` lookup per matching GET/HEAD request. It
  selects only `visibility` and `confidentiality`; the unique `slug` index
  bounds the lookup to at most one row.
- The dynamic `src/app/projects/[slug]/page.tsx` then performs a separate full
  `Project` lookup in `generateMetadata` and the page. React `cache()` shares
  that page-level lookup within the page render, but it does **not** share the
  proxy query. Thus a public project request can result in two database reads
  (one narrow, one full).
- A non-public preview request additionally validates the admin JWT and reads
  the current `AdminSession` with its related `User`. That is necessary for
  revocation, role, account-status, session-version, and password-change
  checks; it is not a cheap signature-only check.
- The query is made for public and private project addresses alike. This is
  the cost of preserving the indistinguishable 404 contract for missing and
  hidden records.

## Preview authorization analysis

`sessionMayPreviewProjects()` requires a non-null session and the
`projects.view` permission. `getSessionFromRequest()` verifies the signed JWT
and then reads the current database session and user. It rejects missing,
expired, inactive, superseded, or password-invalid sessions and normalizes the
current role before the permission check. Consequently, a role change or
revocation takes effect on the next request rather than remaining valid until
a cached token expires.

A missing project remains a 404 even when the caller has preview permission.
An unauthenticated or unauthorized preview request receives the same 404 as a
missing project. Public visibility is evaluated as `visibility === "public"`
**and** `confidentiality !== "private"`; visibility alone is not sufficient.

## Failure modes

| Condition | Existing behavior | Assessment |
|---|---|---|
| Project database unavailable during the visibility lookup | The lookup is not caught; the request surfaces a server error rather than being mislabeled as public | Fail-closed with respect to content exposure; operational 500 is intentional |
| Session store unavailable for a preview request | Session resolution returns null; preview is denied and the request receives the not-found rewrite | Fail-closed authorization, but the response is indistinguishable from a missing project |
| Malformed percent-encoding in the slug | Rewrite to the not-found address | Safe 404 behavior |
| Non-public project without `preview=1` | Rewrite to the not-found address | Required 404 semantics |
| Public project with an invalid session cookie | No session lookup is needed; public content is served | Correct: public content does not depend on authentication |
| Dotted project asset path without an HTML accept header | Gate passes through for static-file handling | Avoids treating project images as page slugs |

## Cache strategy proposal

**Recommended now: no cross-request cache in `projectGate()`.** A TTL cache of
`slug -> visibility/confidentiality`, or of `session -> preview permission`,
can become stale when an editor unpublishes a project, changes confidentiality,
changes a role, disables an account, revokes a session, or changes a password.
Even a short TTL can temporarily expose a newly private project or authorize
a revoked editor, violating the requirement for immediate authorization
semantics.

Safe reuse is limited to the current request/response lifecycle:

1. Memoize session resolution within a single proxy invocation if multiple
   gates need it; discard the memoized value when the response completes.
2. Keep the existing React `cache()` for the page's full project lookup; it is
   request-scoped and does not persist authorization state.
3. Retain the narrow proxy `select` and unique-slug lookup. Do not cache a
   negative result and do not cache a preview decision across requests.

If a future performance proposal wants a shared cache, it must be a separate
security review with a database-backed visibility/session revision, atomic
invalidation on every project create/update/delete and every session/role/account
change, and fail-closed revalidation on cache misses or revision changes. A
simple TTL or process-local invalidation is not sufficient for multiple
replicas. No such shared cache is implemented here.

## Conclusion

The current gate preserves the required 404 and preview semantics. The
reasonable optimization is to reduce duplicate work within a request, not to
introduce stale authorization state. Any performance change beyond that must
be accompanied by tests for public, missing, unpublished, private, authorized
preview, revoked session, role-change, and database-failure cases.
