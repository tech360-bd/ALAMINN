# Local code improvement: first working slice

## Implementation boundary

This is a **review-only code proposal worker**, not an autonomous super admin,
code executor, sandbox, complete ReAct/CodeAct implementation, or model-training
system. It is separate from the canonical conversational Agent, which keeps its
existing read-only tools and permissions.

Implemented entry points:

- `/admin/ai-agents/evolution`, linked from the AI Agents & Provider Hub.
- `GET /api/v1/admin/ai-agent/code-proposals`: authenticated configuration only;
  `connected: "not_checked"` is deliberately not a health/readiness claim.
- `POST` on that endpoint: explicit source + objective + optional feedback → one
  local model generation → validated manifest/patch → persisted AI task draft.
- A single narrowly delegated admin mutation: **create an AI task draft** under
  the signed-in user's current `ai_tasks.create` permission. This does not grant
  the model a session, token, role, arbitrary admin API, or approval power.
- Iteration: explicitly copy a proposal into the form, supply redacted results
  from tests run elsewhere, and request a new draft. This is code/feedback
  iteration, not weight updates, automatic memory, or guaranteed improvement.

The draft always has `status=draft`, `approvalRequired=true`,
`sensitivity=confidential`, and `verification=not_run`. It creates no workflow
job or approval. The record and a source-free audit event commit in the same
transaction. Generic task reruns/overwrites reject this workflow, and the general
workflow executor refuses it before invoking the provider router. Approving an
AI task does **not** apply or deploy its patch.

## Operator setup (CPU-only, no API fees)

1. Install a trusted Ollama distribution yourself on the application server.
   Check its license and the chosen model's license before deployment.
2. Install a supported local model, for example:

   ```sh
   ollama pull qwen2.5-coder:1.5b
   ```

   Keep Ollama bound to loopback. The app calls only
   `http://127.0.0.1:11434/api/chat` from its Node server. It does not install
   Ollama, download models, or contact a model registry on your behalf. Do not
   expose the Ollama daemon publicly or substitute a cloud-forwarding daemon.
3. Configure the application's actual environment, then restart it:

   ```dotenv
   AGENT_CODE_PROPOSALS_ENABLED=true
   AGENT_CODE_MODEL=qwen2.5-coder:1.5b
   ```

   Supported model identifiers are intentionally closed:
   `qwen2.5-coder:0.5b`, `qwen2.5-coder:1.5b`, `qwen2.5-coder:3b`.
   No client-supplied model, provider, endpoint, or API credential is accepted.
   The default is 1.5b; use 0.5b for a smaller initial experiment, accepting lower
   quality. There is no automatic cloud fallback or model pull.
4. Sign in with an existing role allowed to create AI tasks. Open the local code
   improvement page. Review the delegation checkbox before submitting.

Start with one application Node process on a modest CPU machine and monitor RAM
and response times. Allow headroom for the Next.js app, database, model weights,
and context; no minimum RAM or latency is guaranteed here. A small quantized
model may be slow, return invalid JSON, or generate incorrect code. The 120-second
inference deadline may be too short for a particular CPU. No paid API is used by
this worker, but hardware, electricity, storage, and hosting are not free.

The fixed loopback endpoint must be in the **same network namespace** as the app.
An app container cannot reach host Ollama via its own loopback automatically.
Container-network integration is not implemented; do not solve this by publicly
exposing Ollama. Model host reconfiguration needs a separately reviewed change.

## Request and scope

```json
{
  "requestId": "45468998-749d-4186-b8ef-1c757ed84276",
  "delegation": "ai_task.create_draft",
  "objective": "Handle invalid file counts without changing the function signature",
  "files": [
    {
      "path": "src/lib/agent/evolvable/draft-label.ts",
      "content": "export function formatDraftLabel(n: number) { return `${n} files`; }\n"
    }
  ],
  "feedback": "Optional user-observed test failures; not independently verified"
}
```

The server authenticates the request, checks the current database role, rate
limits it, validates its bounded body, calls the local model, validates the
response, and rechecks authorization after inference before saving. It never
reads these paths from disk. Users must provide exact current file contents.
Source and feedback cannot override policy or select tools.

Only these flat, lowercase paths are accepted:

- `src/lib/agent/evolvable/[a-z0-9-]+.ts`
- `src/components/agent-evolvable/[a-z0-9-]+.tsx`
- `tests/unit/agent-evolvable[a-z0-9-]*.test.ts`

`src/lib/agent/evolvable/draft-label.ts` is an actual small presentation helper
used by this UI and supplied as the starter example. It has no authority. The
sample in the form is **not** a live read and may become stale after changes.
The model can propose full replacements for a subset of the supplied files,
not invent additional files, supply arbitrary diff headers, or declare tests
passed. Unchanged/duplicate/out-of-scope changes fail closed.

Initial budgets:

| Boundary | Limit |
| --- | --- |
| Authenticated submission rate | 3 requests per minute per user, using existing shared rate-limit helper |
| Concurrent inference | 1 per Node process, reject rather than queue |
| Request body | 80,000 bytes, streamed and bounded |
| Supplied files | 1–3, each ≤8,000 characters, combined ≤12,000 characters |
| Objective / user feedback | 500 / 4,000 characters |
| Ollama response | 64,000 bytes |
| Model context / output | 8,192 / 3,072 token settings |
| CPU threads requested | 2 |
| Inference timeout | 120 seconds |
| Idle model residency requested | unload after request (`keep_alive=0`) |

Concurrency is **not a distributed lease**. With multiple app processes, each
can make one request. This request-bound worker does not resume after a crash or
promise to interrupt all daemon computation after a disconnected client. Client
cancellation propagates to the HTTP transport and prevents saving when observed
before the transaction. There is no retry loop, scheduler, MCP/A2A adapter, or
background code execution.

A request ID is scoped to its authenticated actor. Repeating the exact request
returns the retained task without generating or writing again; changing its
input returns 409. Concurrent submissions can duplicate inference across Node
processes, but the unique task ID prevents duplicate persisted tasks/audits.
The UI reuses the ID on retry and generates a new one when inputs change. Browser
reload loses the in-memory retry ID; existing drafts remain in the AI task
store. Normal authorized task deletion/retention remains available; deleting a
record also removes its replay guard, so idempotency lasts while it is retained.

## Data handling and review

**Confidential is a sensitivity label, not a private storage guarantee.** The
manifest contains complete original and proposed code and is stored in the
existing AI task table. Staff with existing AI-task viewing permissions can see
those records. Submit only authorized source without credentials or personal
data. The audit event excludes source, feedback, and model response bodies.
Generated errors do not echo private prompts or upstream bodies.

The local code form sends the explicit objective, supplied source, and feedback only to the
trusted local Ollama daemon; it does not use the general cloud-capable router.
The separate dashboard advice drawer is not this local worker: it uses the
normal provider router and may call cloud providers. It receives no automatic
copy of the code form; do not paste private source into that drawer.

The administrator remains responsible for the local daemon's implementation,
configuration, model provenance, access controls, and logging.

The response contains original-content SHA-256 hashes, complete replacements,
a deterministic whole-file unified patch, and untrusted suggested checks. None
of those checks are executed. The worker does not verify source freshness,
syntax, dependency safety, correctness, or the honesty of user-supplied feedback.
Treat model summaries and test suggestions as untrusted too.

Human review/application procedure:

1. Download the manifest and patch; inspect every line, including any proposed
   tests. Confirm the originals/hashes match the intended checkout. Do not widen
   the scope to authentication, authorization, secrets, infrastructure, or this
   worker's own controls.
2. In a disposable, credential-free environment with no production mounts and
   restricted network/resources, inspect then check the patch with
   `git apply --check proposal.patch`. Do not use `--unsafe-paths` or force past
   mismatches. It only replaces supplied existing files.
3. Apply there using `git apply proposal.patch`. Run only separately reviewed
   project checks; never execute commands just because the model suggested them.
4. Supply redacted failures for another iteration if needed. Automated tests
   are external evidence, not proof of safety or guaranteed self-correction.
5. An authorized human reviews the final diff and follows the project's existing
   merge/deployment gates. There is no apply/deploy button in this slice.
6. Before other edits, the same patch can be checked and reversed using
   `git apply --reverse --check proposal.patch` followed by
   `git apply --reverse proposal.patch`. For committed/deployed changes, use the
   repository's reviewed revert/release process instead; this worker supplies
   no automatic production rollback or backup guarantee.

## Research/repository relationship

The requested ReAct, LLMCompiler, ReWOO, Tree of Thoughts, CodeAct, Self-Refine,
Reflexion, MemGPT, Voyager and related references are **not vendored or claimed
as reproduced implementations**. This slice uses a modest explicit
proposal → external feedback → revision loop, bounded source context, structured
output, and an application-owned mutation gate. It does not expose or store
private model reasoning. The limitations of unverified self-correction are why
verification remains external and explicit.

No external repository was imported and no new runtime dependency was added.
OpenHinge, LiteLLM, Moyai, Atlas, MCP, A2A, and the supplied 2026 article/video
links still need source/license/security assessment before any integration.
This implementation is not evidence that those references were reviewed or
that any remote service is connected.

## Local checks and evidence

```sh
npx vitest run tests/unit/code-proposals.test.ts tests/unit/local-code-worker.test.ts tests/components/code-evolution-workspace.test.tsx tests/integration/code-proposals.test.ts --no-file-parallelism
```

Integration tests use a newly generated disposable SQLite fixture and mocked
inference. They exercise real authentication/RBAC, task/audit persistence and
rollback, replay isolation, revocation during inference, and general-workflow
locks. Unit tests check path/size/schema guards, local transport configuration,
concurrency and failure behavior, and actual Git patch application/reversal in
temporary directories. UI tests check delegation, disabled state, retry IDs,
and explicit iteration.

These tests do not establish model quality, successful real Ollama inference,
production database/provider connectivity, deployment safety, or hardware
performance. No production data, migrations, external account, or deployment is
required or authorized by this document.

### Evidence recorded on 2026-12-28

- `npm run test:unit`: **196 files / 1,936 tests passed** (includes this slice's
  unit/component tests; model/provider behavior is mocked where applicable).
- The new code proposal integration suite: **8 tests passed** on a generated
  disposable SQLite database, with mocked local inference.
- Existing `tests/integration/agent-workflows.test.ts`: **8 tests passed** on its
  disposable fixture, with mocked providers.
- Targeted ESLint: no errors; the previously existing `set-state-in-effect`
  warning in the AI Hub's `loadHub` effect remains.
- `npm run typecheck`: blocked by existing TS2305 errors in
  `prisma.config.ts:1` and `prisma.config.mysql.ts:1` (`prisma/config` does not
  export `defineConfig` in the installed dependency tree). Neither file nor the
  dependency lockfile was changed by this slice. No new-code type errors were
  reported. A successful production build is **not claimed**.
- No live Ollama inference, model download, production/staging operation, or
  external-reference review was performed.
