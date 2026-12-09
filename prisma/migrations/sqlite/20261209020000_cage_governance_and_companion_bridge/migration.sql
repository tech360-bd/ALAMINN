-- Additive migration: Phase 1 CAGE-Style Cryptographic Governance & Phase 4 Companion Bridge

CREATE TABLE IF NOT EXISTS "GovernanceSigningKey" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "agentIdentityId" TEXT NOT NULL,
    "keyId" TEXT NOT NULL,
    "algorithm" TEXT NOT NULL DEFAULT 'Ed25519',
    "publicKeyPem" TEXT NOT NULL,
    "privateKeyEncrypted" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'active',
    "rotatedAt" DATETIME,
    "revokedAt" DATETIME,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "GovernanceSigningKey_agentIdentityId_fkey" FOREIGN KEY ("agentIdentityId") REFERENCES "AgentIdentity" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE UNIQUE INDEX IF NOT EXISTS "GovernanceSigningKey_keyId_key" ON "GovernanceSigningKey"("keyId");
CREATE INDEX IF NOT EXISTS "GovernanceSigningKey_status_createdAt_idx" ON "GovernanceSigningKey"("status", "createdAt");
CREATE INDEX IF NOT EXISTS "GovernanceSigningKey_agentIdentityId_idx" ON "GovernanceSigningKey"("agentIdentityId");

CREATE TABLE IF NOT EXISTS "GovernanceBudgetBarrier" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "scopeKey" TEXT NOT NULL,
    "agentIdentityId" TEXT NOT NULL,
    "maxSteps" INTEGER NOT NULL DEFAULT 25,
    "usedSteps" INTEGER NOT NULL DEFAULT 0,
    "maxTokens" INTEGER NOT NULL DEFAULT 32000,
    "usedTokens" INTEGER NOT NULL DEFAULT 0,
    "maxCostMicroUsd" INTEGER NOT NULL DEFAULT 0,
    "usedCostMicroUsd" INTEGER NOT NULL DEFAULT 0,
    "windowEndsAt" DATETIME NOT NULL,
    "updatedAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "GovernanceBudgetBarrier_agentIdentityId_fkey" FOREIGN KEY ("agentIdentityId") REFERENCES "AgentIdentity" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE UNIQUE INDEX IF NOT EXISTS "GovernanceBudgetBarrier_scopeKey_key" ON "GovernanceBudgetBarrier"("scopeKey");
CREATE INDEX IF NOT EXISTS "GovernanceBudgetBarrier_windowEndsAt_idx" ON "GovernanceBudgetBarrier"("windowEndsAt");
CREATE INDEX IF NOT EXISTS "GovernanceBudgetBarrier_agentIdentityId_idx" ON "GovernanceBudgetBarrier"("agentIdentityId");

CREATE TABLE IF NOT EXISTS "GovernanceActionSeal" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "nonce" TEXT NOT NULL,
    "agentIdentityId" TEXT NOT NULL,
    "keyId" TEXT NOT NULL,
    "specialistId" TEXT NOT NULL,
    "toolName" TEXT NOT NULL,
    "trustBoundary" TEXT NOT NULL,
    "argsDigest" TEXT NOT NULL,
    "budgetScopeKey" TEXT NOT NULL,
    "receiptId" TEXT NOT NULL,
    "signatureBase64" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'issued',
    "issuedAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "expiresAt" DATETIME NOT NULL,
    "consumedAt" DATETIME,
    CONSTRAINT "GovernanceActionSeal_agentIdentityId_fkey" FOREIGN KEY ("agentIdentityId") REFERENCES "AgentIdentity" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE UNIQUE INDEX IF NOT EXISTS "GovernanceActionSeal_nonce_key" ON "GovernanceActionSeal"("nonce");
CREATE UNIQUE INDEX IF NOT EXISTS "GovernanceActionSeal_receiptId_key" ON "GovernanceActionSeal"("receiptId");
CREATE INDEX IF NOT EXISTS "GovernanceActionSeal_status_expiresAt_idx" ON "GovernanceActionSeal"("status", "expiresAt");
CREATE INDEX IF NOT EXISTS "GovernanceActionSeal_keyId_idx" ON "GovernanceActionSeal"("keyId");
CREATE INDEX IF NOT EXISTS "GovernanceActionSeal_agentIdentityId_idx" ON "GovernanceActionSeal"("agentIdentityId");

CREATE TABLE IF NOT EXISTS "GovernanceReceiptRecord" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "sequence" INTEGER NOT NULL,
    "agentIdentityId" TEXT NOT NULL,
    "userId" TEXT,
    "specialistId" TEXT NOT NULL,
    "toolName" TEXT NOT NULL,
    "trustBoundary" TEXT NOT NULL,
    "argsDigest" TEXT NOT NULL,
    "decision" TEXT NOT NULL,
    "policyCode" TEXT NOT NULL,
    "rationale" TEXT NOT NULL,
    "budgetSnapshotJson" TEXT NOT NULL DEFAULT '{}',
    "prevReceiptHash" TEXT NOT NULL,
    "receiptHash" TEXT NOT NULL,
    "keyId" TEXT NOT NULL,
    "publicKeyPem" TEXT NOT NULL,
    "signatureBase64" TEXT NOT NULL,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "GovernanceReceiptRecord_agentIdentityId_fkey" FOREIGN KEY ("agentIdentityId") REFERENCES "AgentIdentity" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "GovernanceReceiptRecord_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User" ("id") ON DELETE SET NULL ON UPDATE CASCADE
);

CREATE UNIQUE INDEX IF NOT EXISTS "GovernanceReceiptRecord_sequence_key" ON "GovernanceReceiptRecord"("sequence");
CREATE UNIQUE INDEX IF NOT EXISTS "GovernanceReceiptRecord_receiptHash_key" ON "GovernanceReceiptRecord"("receiptHash");
CREATE INDEX IF NOT EXISTS "GovernanceReceiptRecord_decision_createdAt_idx" ON "GovernanceReceiptRecord"("decision", "createdAt");
CREATE INDEX IF NOT EXISTS "GovernanceReceiptRecord_userId_createdAt_idx" ON "GovernanceReceiptRecord"("userId", "createdAt");
CREATE INDEX IF NOT EXISTS "GovernanceReceiptRecord_agentIdentityId_idx" ON "GovernanceReceiptRecord"("agentIdentityId");

CREATE TABLE IF NOT EXISTS "CompanionDeviceCredential" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "userId" TEXT NOT NULL,
    "agentIdentityId" TEXT NOT NULL,
    "deviceName" TEXT NOT NULL,
    "platform" TEXT NOT NULL DEFAULT 'macos_arm64',
    "pairingCodeDigest" TEXT,
    "pairingExpiresAt" DATETIME,
    "deviceTokenPrefix" TEXT,
    "deviceTokenHashed" TEXT,
    "devicePublicKeyPem" TEXT,
    "allowedOperations" TEXT NOT NULL DEFAULT '["health_ping","mlx_tts_speak","mlx_stt_transcribe"]',
    "status" TEXT NOT NULL DEFAULT 'pending_pairing',
    "lastHeartbeatAt" DATETIME,
    "revokedAt" DATETIME,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "CompanionDeviceCredential_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "CompanionDeviceCredential_agentIdentityId_fkey" FOREIGN KEY ("agentIdentityId") REFERENCES "AgentIdentity" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE UNIQUE INDEX IF NOT EXISTS "CompanionDeviceCredential_pairingCodeDigest_key" ON "CompanionDeviceCredential"("pairingCodeDigest");
CREATE UNIQUE INDEX IF NOT EXISTS "CompanionDeviceCredential_deviceTokenHashed_key" ON "CompanionDeviceCredential"("deviceTokenHashed");
CREATE INDEX IF NOT EXISTS "CompanionDeviceCredential_userId_status_idx" ON "CompanionDeviceCredential"("userId", "status");
CREATE INDEX IF NOT EXISTS "CompanionDeviceCredential_agentIdentityId_idx" ON "CompanionDeviceCredential"("agentIdentityId");
