import { describe, it, expect } from 'vitest'
import { createClient } from '@libsql/client'
import { readFileSync, mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { requestApproval, decideApproval, payloadDigestOf, canonicalJson, APPROVAL_MAX_TTL_MS } from '../../src/lib/agentos/approvals'
import { executeTool, TOOLS, type ToolCall } from '../../src/lib/agentos/tools'

const secret = 'a'.repeat(32)
const start = new Date('2030-01-01T00:00:00.000Z')
const plus = (ms: number) => new Date(start.getTime() + ms).toISOString()

async function fixture(fn: (db: ReturnType<typeof createClient>) => Promise<void>) {
  const dir = mkdtempSync(join(tmpdir(), 'agentos-ap-'))
  const db = createClient({ url: `file:${join(dir, 'test.db')}` })
  try {
    await db.executeMultiple(readFileSync('prisma/migrations/sqlite/20261102020000_agentos_foundation/migration.sql', 'utf8'))
    await db.executeMultiple(readFileSync('prisma/migrations/sqlite/20261130000000_agentos_approval_control/migration.sql', 'utf8'))
    await fn(db)
  } finally { db.close(); rmSync(dir, { recursive: true, force: true }) }
}

async function seedDraft(db: ReturnType<typeof createClient>, draftId = 'draft-1', taskId = 'task-1') {
  await db.execute({
    sql: `INSERT INTO AgentOsDraft (id, taskId, tool, payload, status, createdAt) VALUES (?, ?, 'message.queue_for_delivery', '{}', 'draft', ?)`,
    args: [draftId, taskId, start.toISOString()],
  })
}

async function approve(db: ReturnType<typeof createClient>, payload: unknown, approvalId = 'apr-1') {
  await requestApproval(db, secret, { id: approvalId, taskId: 'task-1', action: 'message.queue_for_delivery', payload, expiresAt: plus(60000), requestedBy: 'agent' }, start)
  return decideApproval(db, secret, { approvalId, decision: 'approved', decidedBy: 'admin' }, start)
}

const effectCall = (draftId: string, g?: { approvalId: string; approvalToken: string }): ToolCall => ({
  id: 'call-1', taskId: 'task-1', action: 'message.queue_for_delivery', input: { draftId },
  approval: g ? { approvalId: g.approvalId, approvalToken: g.approvalToken } : undefined,
})

describe('canonical payload digests', () => {
  it('is deterministic across key order and ignores undefined', () => {
    expect(canonicalJson({ b: 1, a: { d: 2, c: [3, { z: 1, y: 2 }] } })).toBe(canonicalJson({ a: { c: [3, { y: 2, z: 1 }], d: 2 }, b: 1 }))
    expect(canonicalJson({ a: 1, b: undefined })).toBe(canonicalJson({ a: 1 }))
    expect(payloadDigestOf({ x: 1 })).toMatch(/^[0-9a-f]{64}$/)
    expect(payloadDigestOf({ x: 1 })).not.toBe(payloadDigestOf({ x: 2 }))
  })
})

describe('experimental AgentOS approval control + capability-classed tools', () => {
  it('runs read tools with no approval and audits them', async () => fixture(async db => {
    const result = await executeTool(db, secret, { id: 'call-1', taskId: 'task-1', action: 'intel.status.read', input: {} }, start)
    expect(result.class).toBe('read')
    const audit = (await db.execute('SELECT event FROM AgentOsAudit')).rows.map(r => JSON.parse(String(r.event)))
    expect(audit[0]).toMatchObject({ type: 'tool.executed', class: 'read', tool: 'intel.status.read' })
  }))

  it('denies privileged effects by default — read-only default is proven, denial is audited', async () => fixture(async db => {
    await seedDraft(db)
    await expect(executeTool(db, secret, effectCall('draft-1'), start)).rejects.toThrow('requires a redeemed single-use approval')
    expect((await db.execute('SELECT status FROM AgentOsDraft')).rows[0].status).toBe('draft')
    const audit = (await db.execute('SELECT event FROM AgentOsAudit')).rows.map(r => JSON.parse(String(r.event)))
    expect(audit).toHaveLength(1)
    expect(audit[0]).toMatchObject({ type: 'tool.denied', reason: 'no approval presented' })
  }))

  it('creates drafts but never delivers, and audits the draft', async () => fixture(async db => {
    const result = await executeTool(db, secret, { id: 'call-1', taskId: 'task-1', action: 'message.draft', input: { recipient: 'registrar@alaminn.info', body: 'Placement update' } }, start)
    expect(result.class).toBe('draft')
    const drafts = (await db.execute('SELECT id, status FROM AgentOsDraft')).rows
    expect(drafts).toHaveLength(1)
    expect(drafts[0]).toMatchObject({ id: 'draft-call-1', status: 'draft' })
    const audit = (await db.execute('SELECT event FROM AgentOsAudit')).rows.map(r => JSON.parse(String(r.event)))
    expect(audit[0]).toMatchObject({ type: 'tool.executed', class: 'draft', draftId: 'draft-call-1' })
  }))

  it('executes an effect with a valid approval and marks the approval consumed', async () => fixture(async db => {
    await seedDraft(db)
    const grant = await approve(db, { draftId: 'draft-1' })
    expect(grant?.approvalToken).toMatch(/^[0-9a-f]{64}$/)
    const result = await executeTool(db, secret, effectCall('draft-1', grant!), start)
    expect(result.class).toBe('effect')
    expect((await db.execute('SELECT status FROM AgentOsDraft')).rows[0].status).toBe('queued')
    expect((await db.execute("SELECT decision FROM AgentOsApproval")).rows[0].decision).toBe('consumed')
    const audit = (await db.execute('SELECT event FROM AgentOsAudit')).rows.map(r => JSON.parse(String(r.event)))
    expect(audit.map(e => e.type)).toEqual(['approval.requested', 'approval.decided', 'approval.redeemed', 'tool.executed'])
    expect(audit[3]).toMatchObject({ class: 'effect', approvalId: 'apr-1' })
  }))

  it('rejects replay of the same approval token and leaves state unchanged', async () => fixture(async db => {
    await seedDraft(db)
    await db.execute(`INSERT INTO AgentOsDraft (id, taskId, tool, payload, status, createdAt) VALUES ('draft-2', 'task-1', 'message.queue_for_delivery', '{}', 'draft', '${start.toISOString()}')`)
    const grant = await approve(db, { draftId: 'draft-1' })
    await executeTool(db, secret, effectCall('draft-1', grant!), start)
    await expect(executeTool(db, secret, effectCall('draft-2', grant!), start)).rejects.toThrow('Approval replay')
    expect((await db.execute('SELECT id FROM AgentOsDraft WHERE status = \'queued\'')).rows).toHaveLength(1)
    expect((await db.execute('SELECT id FROM AgentOsDraft WHERE status = \'draft\'')).rows).toHaveLength(1)
  }))

  it('rejects an approval bound to a different payload (digest binding)', async () => fixture(async db => {
    await seedDraft(db, 'draft-1')
    const grant = await approve(db, { draftId: 'OTHER' })
    await expect(executeTool(db, secret, effectCall('draft-1', grant!), start)).rejects.toThrow('Approval payload mismatch')
    expect((await db.execute('SELECT decision FROM AgentOsApproval')).rows[0].decision).toBe('approved')
    expect((await db.execute('SELECT status FROM AgentOsDraft')).rows[0].status).toBe('draft')
  }))

  it('rejects expired approvals', async () => fixture(async db => {
    await seedDraft(db)
    await requestApproval(db, secret, { id: 'apr-1', taskId: 'task-1', action: 'message.queue_for_delivery', payload: { draftId: 'draft-1' }, expiresAt: plus(1000), requestedBy: 'agent' }, start)
    const grant = await decideApproval(db, secret, { approvalId: 'apr-1', decision: 'approved', decidedBy: 'admin' }, start)
    await expect(executeTool(db, secret, effectCall('draft-1', grant!), new Date(start.getTime() + 1001))).rejects.toThrow('Approval expired')
    expect((await db.execute('SELECT status FROM AgentOsDraft')).rows[0].status).toBe('draft')
  }))

  it('enforces one decision per approval and returns no token for denials', async () => fixture(async db => {
    await seedDraft(db)
    await requestApproval(db, secret, { id: 'apr-1', taskId: 'task-1', action: 'message.queue_for_delivery', payload: { draftId: 'draft-1' }, expiresAt: plus(60000), requestedBy: 'agent' }, start)
    const denied = await decideApproval(db, secret, { approvalId: 'apr-1', decision: 'denied', decidedBy: 'admin' }, start)
    expect(denied).toBeNull()
    await expect(decideApproval(db, secret, { approvalId: 'apr-1', decision: 'approved', decidedBy: 'admin' }, start)).rejects.toThrow('already decided')
    await expect(executeTool(db, secret, effectCall('draft-1'), start)).rejects.toThrow('requires a redeemed single-use approval')
    expect((await db.execute('SELECT decision FROM AgentOsApproval')).rows[0].decision).toBe('denied')
  }))

  it('rejects invalid tokens and caps the approval window', async () => fixture(async db => {
    await seedDraft(db)
    await requestApproval(db, secret, { id: 'apr-1', taskId: 'task-1', action: 'message.queue_for_delivery', payload: { draftId: 'draft-1' }, expiresAt: plus(60000), requestedBy: 'agent' }, start)
    await decideApproval(db, secret, { approvalId: 'apr-1', decision: 'approved', decidedBy: 'admin' }, start)
    await expect(executeTool(db, secret, effectCall('draft-1', { approvalId: 'apr-1', approvalToken: 'f'.repeat(64) }), start)).rejects.toThrow('Invalid approval token')
    await expect(requestApproval(db, secret, { id: 'apr-2', taskId: 'task-1', action: 'message.queue_for_delivery', payload: { draftId: 'draft-1' }, expiresAt: plus(APPROVAL_MAX_TTL_MS + 1), requestedBy: 'agent' }, start)).rejects.toThrow('outside the allowed window')
    await expect(requestApproval(db, secret, { id: 'apr-1', taskId: 'task-1', action: 'message.queue_for_delivery', payload: { draftId: 'draft-1' }, expiresAt: plus(60000), requestedBy: 'agent' }, start)).rejects.toThrow()
    expect((await db.execute('SELECT * FROM AgentOsApproval')).rows).toHaveLength(1)
  }))

  it('allows only one concurrent redemption of one approval', async () => fixture(async db => {
    await seedDraft(db)
    const grant = await approve(db, { draftId: 'draft-1' })
    const results = await Promise.allSettled([executeTool(db, secret, effectCall('draft-1', grant!), start), executeTool(db, secret, effectCall('draft-1', grant!), start)])
    const winners = results.filter(r => r.status === 'fulfilled')
    expect(winners).toHaveLength(1)
    expect((await db.execute('SELECT status FROM AgentOsDraft')).rows[0].status).toBe('queued')
  }))

  it('rolls the effect back when the audit chain is tampered', async () => fixture(async db => {
    await seedDraft(db)
    const grant = await approve(db, { draftId: 'draft-1' })
    const rows = (await db.execute('SELECT sequence FROM AgentOsAudit ORDER BY sequence')).rows
    await db.execute({ sql: 'UPDATE AgentOsAudit SET event=? WHERE sequence=?', args: ['tampered', rows[rows.length - 1].sequence] })
    await expect(executeTool(db, secret, effectCall('draft-1', grant!), start)).rejects.toThrow('Audit integrity')
    expect((await db.execute('SELECT status FROM AgentOsDraft')).rows[0].status).toBe('draft')
    expect((await db.execute('SELECT decision FROM AgentOsApproval')).rows[0].decision).toBe('approved')
  }))

  it('rejects unknown tools, malformed inputs and bad ids without writing', async () => fixture(async db => {
    for (const call of [
      { id: 'call-1', taskId: 'task-1', action: 'shell.exec', input: {} },
      { id: 'call-1', taskId: 'task-1', action: 'message.draft', input: { recipient: '../etc/passwd', body: 'x' } },
      { id: 'call-1', taskId: 'task-1', action: 'message.draft', input: { recipient: 'a@b.co', body: 'x', extra: 1 } },
      { id: 'call-1', taskId: 'task-1', action: 'message.draft', input: { recipient: 'a@b.co', body: 'x'.repeat(4001) } },
      { id: 'call-1', taskId: 'task-1', action: 'message.queue_for_delivery', input: { draftId: '../x' } },
      { id: '', taskId: 'task-1', action: 'intel.status.read', input: {} },
    ] as ToolCall[]) await expect(executeTool(db, secret, call, start)).rejects.toThrow()
    expect((await db.execute('SELECT * FROM AgentOsDraft')).rows).toHaveLength(0)
    expect((await db.execute('SELECT * FROM AgentOsAudit')).rows).toHaveLength(0)
  }))

  it('keeps the tool registry minimal, fixed and free of dangerous classes', () => {
    expect(TOOLS.map(t => t.action).sort()).toEqual(['intel.status.read', 'message.draft', 'message.queue_for_delivery'])
    expect(TOOLS.every(t => ['read', 'draft', 'effect'].includes(t.class))).toBe(true)
    const source = TOOLS.map(t => t.description).join(' ')
    expect(source).toMatch(/never performed|no external delivery/)
  })
})
