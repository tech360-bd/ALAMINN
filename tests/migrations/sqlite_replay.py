"""Replay historical and additive SQLite SQL, then check invariants on a disposable DB."""
from pathlib import Path
import re
import sqlite3
import tempfile

ROOT = Path(__file__).resolve().parents[2]
MIGRATIONS = sorted((ROOT / 'prisma/migrations/sqlite').glob('*/migration.sql'))
SCHEMA = (ROOT / 'prisma/schema.prisma').read_text()


def migrate(db, paths):
    for path in paths:
        db.executescript(path.read_text())


def check(db):
    expected = set(re.findall(r'^model (\w+) \{', SCHEMA, re.M))
    assert len(expected) >= 109
    tables = {r[0] for r in db.execute("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' AND name <> '_prisma_migrations'")}
    assert tables == expected, (expected - tables, tables - expected)
    for model, body in re.findall(r'^model (\w+) \{([\s\S]*?)^\}', SCHEMA, re.M):
        columns = {r[1] for r in db.execute(f'PRAGMA table_info("{model}")')}
        scalar = {r[0] for r in re.findall(r'^\s+(\w+)\s+(String|Int|Float|Boolean|DateTime|Json|BigInt|Bytes|Decimal)\b', body, re.M)}
        assert scalar == columns, (model, scalar - columns, columns - scalar)
    assert not db.execute('PRAGMA foreign_key_check').fetchall()
    for model, required in {'StaffAccount': 'StaffAccount_email_key', 'MessagingUser': 'MessagingUser_tenantId_externalRef_key', 'ConversationParticipant': 'ConversationParticipant_conversationId_userId_key'}.items():
        assert any(r[1] == required and r[2] == 1 for r in db.execute(f'PRAGMA index_list("{model}")')), model
    assert db.execute('PRAGMA integrity_check').fetchone() == ('ok',)


with sqlite3.connect(':memory:') as db:
    db.execute('PRAGMA foreign_keys=ON')
    migrate(db, MIGRATIONS)
    check(db)

with tempfile.TemporaryDirectory(prefix='alaminn-migration-test-') as folder:
    file = Path(folder) / 'upgrade.sqlite'
    cutoff = next(i for i, p in enumerate(MIGRATIONS) if 'uci_staff_messaging' in p.parent.name)
    with sqlite3.connect(file) as db:
        db.execute('PRAGMA foreign_keys=ON')
        migrate(db, MIGRATIONS[:cutoff])
        db.execute('INSERT INTO User (id,email,name,updatedAt) VALUES (?,?,?,CURRENT_TIMESTAMP)', ('upgrade-check', 'upgrade@example.invalid', 'Upgrade check'))
    restored = Path(folder) / 'restored.sqlite'
    with sqlite3.connect(f'file:{file}?mode=ro', uri=True) as before, sqlite3.connect(restored) as copy:
        before.backup(copy)
    with sqlite3.connect(restored) as db:
        db.execute('PRAGMA foreign_keys=ON')
        migrate(db, MIGRATIONS[cutoff:])
        check(db)
        assert db.execute('SELECT email FROM User WHERE id=?', ('upgrade-check',)).fetchone() == ('upgrade@example.invalid',)

# Synthetic legacy chat upgrade: existing IDs, ownership and message text survive;
# nullable links stay NULL and new identity/execution rows can then be added.
agent_migration = next(p for p in MIGRATIONS if 'canonical_agent_runtime' in p.parent.name)
agent_index = MIGRATIONS.index(agent_migration)
with sqlite3.connect(':memory:') as db:
    db.execute('PRAGMA foreign_keys=ON')
    migrate(db, MIGRATIONS[:agent_index])
    db.execute('INSERT INTO User (id,email,name,updatedAt) VALUES (?,?,?,CURRENT_TIMESTAMP)', ('legacy-user', 'legacy@example.invalid', 'Legacy User'))
    db.execute('INSERT INTO AiChatConversation (id,userId,title,provider,model,archived,createdAt,updatedAt) VALUES (?,?,?,?,?,?,CURRENT_TIMESTAMP,CURRENT_TIMESTAMP)', ('legacy-chat', 'legacy-user', 'Old title', 'auto', '', 0))
    db.execute('INSERT INTO AiChatMessage (id,conversationId,role,content,provider,model,error,createdAt) VALUES (?,?,?,?,?,?,?,CURRENT_TIMESTAMP)', ('legacy-message', 'legacy-chat', 'user', 'Keep this exact history', None, None, None))
    before_chat = db.execute('SELECT id,userId,title,provider,model,archived FROM AiChatConversation WHERE id=?', ('legacy-chat',)).fetchone()
    before_message = db.execute('SELECT id,conversationId,role,content,provider,model,error FROM AiChatMessage WHERE id=?', ('legacy-message',)).fetchone()
    migrate(db, [agent_migration])
    assert db.execute('SELECT id,userId,title,provider,model,archived FROM AiChatConversation WHERE id=?', ('legacy-chat',)).fetchone() == before_chat
    assert db.execute('SELECT id,conversationId,role,content,provider,model,error FROM AiChatMessage WHERE id=?', ('legacy-message',)).fetchone() == before_message
    assert db.execute('SELECT agentIdentityId,capability FROM AiChatConversation WHERE id=?', ('legacy-chat',)).fetchone() == (None, 'general')
    assert db.execute('SELECT executionId FROM AiChatMessage WHERE id=?', ('legacy-message',)).fetchone() == (None,)
    db.execute('INSERT INTO AgentIdentity (id,slug,displayName,updatedAt) VALUES (?,?,?,CURRENT_TIMESTAMP)', ('alaminn-agent', 'alaminn', 'ALAMINN Agent'))
    db.execute('INSERT INTO AgentExecution (id,userId,conversationId,agentIdentityId,capability,idempotencyKey,requestHash,status,requestedProvider,createdAt,updatedAt) VALUES (?,?,?,?,?,?,?,?,?,CURRENT_TIMESTAMP,CURRENT_TIMESTAMP)', ('execution-1', 'legacy-user', 'legacy-chat', 'alaminn-agent', 'jara', 'test-key', 'a'*64, 'accepted', 'auto'))
    db.execute('UPDATE AiChatConversation SET agentIdentityId=?,capability=? WHERE id=?', ('alaminn-agent', 'jara', 'legacy-chat'))
    db.execute('INSERT INTO AiChatMessage (id,conversationId,role,content,executionId,createdAt) VALUES (?,?,?,?,?,CURRENT_TIMESTAMP)', ('execution-message', 'legacy-chat', 'assistant', 'Test output', 'execution-1'))
    assert not db.execute('PRAGMA foreign_key_check').fetchall()

# Owner-scoped knowledge upgrade: a real document can be stored and is removed
# only through the expected parent-owner cascade in this disposable database.
knowledge_migration = next(p for p in MIGRATIONS if 'agent_knowledge' in p.parent.name)
knowledge_index = MIGRATIONS.index(knowledge_migration)
with sqlite3.connect(':memory:') as db:
    db.execute('PRAGMA foreign_keys=ON')
    migrate(db, MIGRATIONS[:knowledge_index])
    db.execute('INSERT INTO User (id,email,name,updatedAt) VALUES (?,?,?,CURRENT_TIMESTAMP)', ('knowledge-user', 'knowledge@example.invalid', 'Knowledge User'))
    db.execute('INSERT INTO AgentIdentity (id,slug,displayName,updatedAt) VALUES (?,?,?,CURRENT_TIMESTAMP)', ('alaminn-agent', 'alaminn', 'ALAMINN Agent'))
    migrate(db, [knowledge_migration])
    # One earlier historical alignment migration leaves this replay connection's
    # FK enforcement off; re-enable it explicitly for the new cascade assertion.
    db.execute('PRAGMA foreign_keys=ON')
    db.execute('INSERT INTO AgentKnowledgeDocument (id,userId,agentIdentityId,title,sourceLabel,language,content,createdAt,updatedAt) VALUES (?,?,?,?,?,?,?,?,?)', ('knowledge-1', 'knowledge-user', 'alaminn-agent', 'Guide', 'User provided', 'en', 'Synthetic test reference content.', '2026-11-27 00:00:00', '2026-11-27 00:00:00'))
    assert db.execute('SELECT userId,title,content FROM AgentKnowledgeDocument WHERE id=?', ('knowledge-1',)).fetchone() == ('knowledge-user', 'Guide', 'Synthetic test reference content.')
    assert not db.execute('PRAGMA foreign_key_check').fetchall()
    db.execute('DELETE FROM User WHERE id=?', ('knowledge-user',))
    assert db.execute('SELECT COUNT(*) FROM AgentKnowledgeDocument WHERE id=?', ('knowledge-1',)).fetchone() == (0,)

# Durable workflow-queue upgrade: the job is lease-addressable and cascades
# only with its own synthetic task when deleted in the disposable database.
queue_migration = next(p for p in MIGRATIONS if 'agent_workflow_queue' in p.parent.name)
queue_index = MIGRATIONS.index(queue_migration)
with sqlite3.connect(':memory:') as db:
    db.execute('PRAGMA foreign_keys=ON')
    migrate(db, MIGRATIONS[:queue_index])
    db.execute('INSERT INTO User (id,email,name,updatedAt) VALUES (?,?,?,CURRENT_TIMESTAMP)', ('queue-user', 'queue@example.invalid', 'Queue User'))
    db.execute('INSERT INTO AiTask (id,requesterId,workflow,objective,prompt,createdAt) VALUES (?,?,?,?,?,CURRENT_TIMESTAMP)', ('queue-task', 'queue-user', 'executive-summary', 'Queue test', 'Synthetic job'))
    migrate(db, [queue_migration])
    db.execute('PRAGMA foreign_keys=ON')
    db.execute('INSERT INTO AgentWorkflowJob (id,taskId,status,attempts,maxAttempts,requestedProvider,createdAt,updatedAt) VALUES (?,?,?,?,?,?,?,?)', ('queue-job', 'queue-task', 'queued', 0, 3, 'auto', '2026-11-27 00:00:00', '2026-11-27 00:00:00'))
    assert db.execute('SELECT taskId,status,attempts FROM AgentWorkflowJob WHERE id=?', ('queue-job',)).fetchone() == ('queue-task', 'queued', 0)
    assert not db.execute('PRAGMA foreign_key_check').fetchall()
    db.execute('DELETE FROM AiTask WHERE id=?', ('queue-task',))
    assert db.execute('SELECT COUNT(*) FROM AgentWorkflowJob WHERE id=?', ('queue-job',)).fetchone() == (0,)
print('SQLite fresh, restored-copy, legacy-chat, Agent-knowledge and workflow-queue additive-upgrade checks passed')
