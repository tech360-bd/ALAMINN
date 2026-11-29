/**
 * Experimental capability-classed tool layer for AgentOS (Phase 5 core).
 *
 * Three classes, enforced structurally — the caller cannot widen them:
 *  - `read`   : executes with no approval (read-only default)
 *  - `draft`  : writes a draft record only; no external delivery ever happens here
 *  - `effect` : mutates state and REQUIRES a redeemed single-use approval bound to the
 *               exact canonical input; without one the call is denied and audited
 *
 * Every execution, denial and redemption is appended to the shared HMAC audit chain inside
 * the same write transaction as the state change, so a tampered chain rolls the action back.
 *
 * Inherits every Phase 2 gate: no network, no shell, no arbitrary paths or commands, no
 * caller authentication or rate limiting. The effect tool below changes local draft status
 * only — real delivery connectors are out of scope and must themselves be approval-gated
 * when built. This is not a sandbox and not an authorization boundary.
 */
import type { Client } from '@libsql/client'
import { atomic, appendAudit } from './foundation'
import { payloadDigestOf, redeemApprovalInTx, type ApprovalGrant } from './approvals'

/** Denials are audited in their OWN transaction: the attempted action rolls back, the denial record survives. */
async function auditDenial(db: Client, secret: string, event: Record<string, unknown>): Promise<void> {
  await atomic(db, async tx => { await appendAudit(tx, secret, JSON.stringify(event)) })
}

export type ToolClass = 'read' | 'draft' | 'effect'

export type ToolInput = Record<string, unknown>

type ToolSpec = {
  action: string
  class: ToolClass
  description: string
  validate: (input: ToolInput) => void
}

export type ToolCall = {
  id: string
  taskId: string
  action: string
  input: ToolInput
  approval?: ApprovalGrant
}

export type ToolResult = { tool: string; class: ToolClass; draftId?: string; summary: string }

const ID_RE = /^[a-zA-Z0-9_-]{1,100}$/

/** Fixed contracts only: no free-form input reaches any tool. Input validation runs before any digest is bound. */
export const TOOLS: readonly ToolSpec[] = [
  {
    action: 'intel.status.read',
    class: 'read',
    description: 'Read the fixed experimental AgentOS status object (no network, no inference).',
    validate: input => {
      if (JSON.stringify(input ?? {}) !== '{}') throw new Error('intel.status.read accepts no inputs')
    },
  },
  {
    action: 'message.draft',
    class: 'draft',
    description: 'Create a message draft record. Delivery is never performed by this tool.',
    validate: input => {
      if (!input || typeof input.recipient !== 'string' || !/^[a-zA-Z0-9@._+-]{1,200}$/.test(input.recipient)) {
        throw new Error('message.draft requires recipient (1-200 chars of [a-zA-Z0-9@._+-])')
      }
      if (typeof input.body !== 'string' || input.body.length < 1 || input.body.length > 4000) {
        throw new Error('message.draft requires body (1-4000 chars)')
      }
      if (Object.keys(input).some(k => k !== 'recipient' && k !== 'body')) throw new Error('message.draft accepts only recipient and body')
    },
  },
  {
    action: 'message.queue_for_delivery',
    class: 'effect',
    description: 'Transition one draft from "draft" to "queued" — a local state change that still performs no external delivery. Requires a single-use approval bound to the exact input.',
    validate: input => {
      if (!input || typeof input.draftId !== 'string' || !ID_RE.test(input.draftId) || Object.keys(input).length !== 1) {
        throw new Error('message.queue_for_delivery requires exactly one draftId')
      }
    },
  },
]

function spec(action: string): ToolSpec {
  const tool = TOOLS.find(t => t.action === action)
  if (!tool) throw new Error(`Unknown tool: ${action}`)
  return tool
}

function requireIds(call: ToolCall): void {
  if (!call || !ID_RE.test(call.id || '') || !ID_RE.test(call.taskId || '')) throw new Error('Unsupported or invalid tool call ids')
}

/** Execute one tool call under its capability class. Denials for privileged tools are audited (own transaction), then thrown. */
export async function executeTool(db: Client, secret: string, call: ToolCall, now = new Date()): Promise<ToolResult> {
  requireIds(call)
  const tool = spec(call.action)
  tool.validate(call.input ?? {})
  // Read-only default: privileged effects without an approval are denied and audited before any transaction opens.
  if (tool.class === 'effect' && !call.approval) {
    await auditDenial(db, secret, { type: 'tool.denied', tool: tool.action, callId: call.id, taskId: call.taskId, reason: 'no approval presented', at: now.toISOString() })
    throw new Error('Privileged effect requires a redeemed single-use approval')
  }
  // TS narrowing does not survive into the atomic() closure, so bind the
  // guard-proved values before it: `approval` exists for effect tools (the
  // guard above denies and throws otherwise) and validate() proved draftId is
  // an id string for the effect tool.
  const approval = call.approval
  return atomic(db, async tx => {
    if (tool.class === 'read') {
      const summary = JSON.stringify({ agent: 'agentos-tools', status: 'experimental', network: false, shell: false })
      await appendAudit(tx, secret, JSON.stringify({ type: 'tool.executed', class: 'read', tool: tool.action, callId: call.id, taskId: call.taskId, at: now.toISOString() }))
      return { tool: tool.action, class: 'read', summary }
    }
    if (tool.class === 'draft') {
      const draftId = `draft-${call.id}`
      await tx.execute({
        sql: `INSERT INTO AgentOsDraft (id, taskId, tool, payload, status, createdAt) VALUES (?, ?, ?, ?, 'draft', ?)`,
        args: [draftId, call.taskId, tool.action, JSON.stringify({ recipient: call.input.recipient, body: call.input.body }), now.toISOString()],
      })
      await appendAudit(tx, secret, JSON.stringify({ type: 'tool.executed', class: 'draft', tool: tool.action, callId: call.id, taskId: call.taskId, draftId, at: now.toISOString() }))
      return { tool: tool.action, class: 'draft', draftId, summary: 'Draft record created; nothing was delivered' }
    }
    // class === 'effect' with an approval: redemption, state change and audit happen in this one transaction.
    if (!approval) throw new Error('Privileged effect requires a redeemed single-use approval')
    const draftId = String(call.input.draftId)
    const digest = payloadDigestOf(call.input)
    await redeemApprovalInTx(tx, secret, { approvalId: approval.approvalId, approvalToken: approval.approvalToken, payloadDigest: digest }, now)
    const updated = await tx.execute({
      sql: `UPDATE AgentOsDraft SET status = 'queued' WHERE id = ? AND taskId = ? AND tool = ? AND status = 'draft'`,
      args: [draftId, call.taskId, tool.action],
    })
    if (updated.rowsAffected !== 1) throw new Error('Draft not found, not owned by this task, or already queued')
    await appendAudit(tx, secret, JSON.stringify({ type: 'tool.executed', class: 'effect', tool: tool.action, callId: call.id, taskId: call.taskId, draftId, approvalId: approval.approvalId, at: now.toISOString() }))
    return { tool: tool.action, class: 'effect', draftId, summary: 'Draft queued locally; no external delivery was performed' }
  })
}
