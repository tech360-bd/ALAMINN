/**
 * Experimental replay-resistant approval control for AgentOS (Phase 5 core).
 *
 * Replaces the Phase 2 "schema placeholder" approval with a real control:
 *  - every approval binds to the SHA-256 digest of the exact canonical payload it authorizes
 *  - the operator decision is single-shot (pending -> approved|denied, never re-decided)
 *  - an approved action yields one HMAC approval token, minted over (id, nonce, digest) once
 *  - redemption consumes the approval atomically inside the same write transaction as the
 *    side effect, so replay, expiry and payload substitution are all rejected and audited
 *
 * Inherits every Phase 2 gate: this is NOT an authentication boundary, NOT a sandbox, and
 * provides no caller authorization or rate limiting. It is not production-ready and has no
 * operator UI yet. Audit events never contain the approved payload itself, only its digest.
 */
import { createHash, createHmac, randomUUID, timingSafeEqual } from 'node:crypto'
import type { Client, Transaction } from '@libsql/client'
import { appendAudit, atomic } from './foundation'

export const APPROVAL_MAX_TTL_MS = 86400000 // 24h, mirrors the task-deadline cap

export type ApprovalRequest = {
  id: string
  taskId: string
  action: string
  payload: unknown
  expiresAt: string
  requestedBy: string
}

export type ApprovalDecision = {
  approvalId: string
  decision: 'approved' | 'denied'
  decidedBy: string
}

export type ApprovalGrant = { approvalId: string; approvalToken: string }

function ensureHex64(value: string, what: string): void {
  if (!/^[0-9a-f]{64}$/.test(value)) throw new Error(`Invalid ${what} digest`)
}

/** Deterministic JSON: object keys sorted recursively so the same payload always hashes identically. */
export function canonicalJson(value: unknown): string {
  if (value === null || typeof value !== 'object') return JSON.stringify(value)
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(',')}]`
  const entries = Object.entries(value as Record<string, unknown>)
    .filter(([, v]) => v !== undefined)
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
  return `{${entries.map(([k, v]) => `${JSON.stringify(k)}:${canonicalJson(v)}`).join(',')}}`
}

/** SHA-256 of the canonical payload — the exact binding between an approval and the action it covers. */
export function payloadDigestOf(payload: unknown): string {
  return createHash('sha256').update(canonicalJson(payload)).digest('hex')
}

function mintToken(secret: string, approvalId: string, nonce: string, digest: string): string {
  return createHmac('sha256', secret).update(JSON.stringify([approvalId, nonce, digest, 'grant'])).digest('hex')
}

/** Record a request for operator approval. The payload is stored only as a digest. */
export async function requestApproval(db: Client, secret: string, req: ApprovalRequest, now = new Date()): Promise<void> {
  if (!req || !/^[a-zA-Z0-9_-]{1,100}$/.test(req.id || '') ||
      !/^[a-zA-Z0-9_-]{1,100}$/.test(req.taskId || '') ||
      !/^[a-zA-Z0-9_-]{1,100}$/.test(req.requestedBy || '') ||
      typeof req.action !== 'string' || req.action.length < 1 || req.action.length > 200 ||
      typeof req.expiresAt !== 'string' || !Number.isFinite(Date.parse(req.expiresAt || ''))) {
    throw new Error('Unsupported or invalid approval request')
  }
  const expires = Date.parse(req.expiresAt)
  if (expires <= now.getTime() || expires > now.getTime() + APPROVAL_MAX_TTL_MS) {
    throw new Error('Approval expiry outside the allowed window')
  }
  let payload: string
  try { payload = canonicalJson(req.payload) } catch { throw new Error('Approval payload must be JSON-serializable') }
  if (Buffer.byteLength(payload, 'utf8') > 65536) throw new Error('Approval payload too large')
  const digest = payloadDigestOf(req.payload)
  await atomic(db, async tx => {
    await tx.execute({
      sql: `INSERT INTO AgentOsApproval (id, taskId, action, decision, payloadDigest, nonce, expiresAt, createdAt)
        VALUES (?, ?, ?, 'pending', ?, ?, ?, ?)`,
      args: [req.id, req.taskId, req.action, digest, randomUUID(), new Date(expires).toISOString(), now.toISOString()],
    })
    await appendAudit(tx, secret, JSON.stringify({
      type: 'approval.requested', approvalId: req.id, taskId: req.taskId, action: req.action,
      payloadDigest: digest, requestedBy: req.requestedBy, at: now.toISOString(),
    }))
  })
}

/** One decision per approval. Approved grants return a single-use token; denied grants return null. */
export async function decideApproval(db: Client, secret: string, d: ApprovalDecision, now = new Date()): Promise<ApprovalGrant | null> {
  if (!d || !/^[a-zA-Z0-9_-]{1,100}$/.test(d.decidedBy || '') ||
      (d.decision !== 'approved' && d.decision !== 'denied')) throw new Error('Unsupported or invalid approval decision')
  const outcome = await atomic(db, async tx => {
    const row = (await tx.execute({
      sql: `SELECT nonce, payloadDigest, expiresAt FROM AgentOsApproval WHERE id = ? AND decision = 'pending'`,
      args: [d.approvalId],
    })).rows[0]
    if (!row) throw new Error('Approval already decided or unknown')
    const expiresAtMs = Date.parse(String(row.expiresAt ?? ''))
    if (!Number.isFinite(expiresAtMs) || expiresAtMs <= now.getTime()) {
      await tx.execute({
        sql: `UPDATE AgentOsApproval SET decision = 'expired', decidedBy = ? WHERE id = ? AND decision = 'pending'`,
        args: [d.decidedBy, d.approvalId],
      })
      await appendAudit(tx, secret, JSON.stringify({
        type: 'approval.expired', approvalId: d.approvalId, attemptedBy: d.decidedBy, at: now.toISOString(),
      }))
      return { expired: true as const }
    }
    await tx.execute({
      sql: `UPDATE AgentOsApproval SET decision = ?, decidedBy = ? WHERE id = ? AND decision = 'pending'`,
      args: [d.decision, d.decidedBy, d.approvalId],
    })
    await appendAudit(tx, secret, JSON.stringify({
      type: 'approval.decided', approvalId: d.approvalId, decision: d.decision, decidedBy: d.decidedBy, at: now.toISOString(),
    }))
    if (d.decision !== 'approved') return { expired: false as const, grant: null }
    const nonce = String(row.nonce), digest = String(row.payloadDigest)
    ensureHex64(digest, 'stored payload')
    return { expired: false as const, grant: { approvalId: d.approvalId, approvalToken: mintToken(secret, d.approvalId, nonce, digest) } }
  })
  if (outcome.expired) throw new Error('Approval request has expired')
  return outcome.grant
}

/**
 * Consume an approval inside the caller's write transaction. Throws (rolling back the whole
 * caller transaction) unless the approval is approved, unexpired, unconsumed, presented with
 * the exact stored payload digest and a token that verifies against the stored row.
 */
export async function redeemApprovalInTx(
  tx: Transaction, secret: string,
  grant: { approvalId: string; approvalToken: string; payloadDigest: string },
  now = new Date(),
): Promise<void> {
  ensureHex64(grant.payloadDigest, 'presented payload')
  const row = (await tx.execute({
    sql: `SELECT decision, nonce, payloadDigest, expiresAt, consumedAt FROM AgentOsApproval WHERE id = ?`,
    args: [grant.approvalId],
  })).rows[0]
  if (!row) throw new Error('Unknown approval')
  if (row.consumedAt) throw new Error('Approval replay: already consumed')
  if (String(row.decision) !== 'approved') throw new Error('Approval not in approved state')
  const expires = Date.parse(String(row.expiresAt))
  if (!Number.isFinite(expires) || expires <= now.getTime()) throw new Error('Approval expired')
  const stored = String(row.payloadDigest)
  ensureHex64(stored, 'stored payload')
  if (stored !== grant.payloadDigest) throw new Error('Approval payload mismatch')
  const expectedToken = mintToken(secret, grant.approvalId, String(row.nonce), stored)
  const presented = Buffer.from(String(grant.approvalToken), 'hex')
  const expected = Buffer.from(expectedToken, 'hex')
  if (presented.length !== expected.length || !timingSafeEqual(presented, expected)) throw new Error('Invalid approval token')
  // Conditional consumption: only one concurrent redemption can win; the loser rolls back.
  const consumed = await tx.execute({
    sql: `UPDATE AgentOsApproval SET decision = 'consumed', consumedAt = ? WHERE id = ? AND decision = 'approved' AND consumedAt IS NULL`,
    args: [now.toISOString(), grant.approvalId],
  })
  if (consumed.rowsAffected !== 1) throw new Error('Approval replay or race')
  await appendAudit(tx, secret, JSON.stringify({
    type: 'approval.redeemed', approvalId: grant.approvalId, payloadDigest: grant.payloadDigest, at: now.toISOString(),
  }))
}
