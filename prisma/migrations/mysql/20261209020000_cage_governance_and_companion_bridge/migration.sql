-- Additive migration (MySQL/MariaDB): Phase 1 CAGE-Style Cryptographic Governance & Phase 4 Companion Bridge

CREATE TABLE `GovernanceSigningKey` (
    `id` VARCHAR(191) NOT NULL,
    `agentIdentityId` VARCHAR(191) NOT NULL,
    `keyId` VARCHAR(191) NOT NULL,
    `algorithm` VARCHAR(64) NOT NULL DEFAULT 'Ed25519',
    `publicKeyPem` TEXT NOT NULL,
    `privateKeyEncrypted` LONGTEXT NOT NULL,
    `status` VARCHAR(32) NOT NULL DEFAULT 'active',
    `rotatedAt` DATETIME(3) NULL,
    `revokedAt` DATETIME(3) NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updatedAt` DATETIME(3) NOT NULL,

    UNIQUE INDEX `GovernanceSigningKey_keyId_key`(`keyId`),
    INDEX `GovernanceSigningKey_status_createdAt_idx`(`status`, `createdAt`),
    INDEX `GovernanceSigningKey_agentIdentityId_idx`(`agentIdentityId`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

CREATE TABLE `GovernanceBudgetBarrier` (
    `id` VARCHAR(191) NOT NULL,
    `scopeKey` VARCHAR(191) NOT NULL,
    `agentIdentityId` VARCHAR(191) NOT NULL,
    `maxSteps` INTEGER NOT NULL DEFAULT 25,
    `usedSteps` INTEGER NOT NULL DEFAULT 0,
    `maxTokens` INTEGER NOT NULL DEFAULT 32000,
    `usedTokens` INTEGER NOT NULL DEFAULT 0,
    `maxCostMicroUsd` INTEGER NOT NULL DEFAULT 0,
    `usedCostMicroUsd` INTEGER NOT NULL DEFAULT 0,
    `windowEndsAt` DATETIME(3) NOT NULL,
    `updatedAt` DATETIME(3) NOT NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    UNIQUE INDEX `GovernanceBudgetBarrier_scopeKey_key`(`scopeKey`),
    INDEX `GovernanceBudgetBarrier_windowEndsAt_idx`(`windowEndsAt`),
    INDEX `GovernanceBudgetBarrier_agentIdentityId_idx`(`agentIdentityId`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

CREATE TABLE `GovernanceActionSeal` (
    `id` VARCHAR(191) NOT NULL,
    `nonce` VARCHAR(191) NOT NULL,
    `agentIdentityId` VARCHAR(191) NOT NULL,
    `keyId` VARCHAR(191) NOT NULL,
    `specialistId` VARCHAR(128) NOT NULL,
    `toolName` VARCHAR(128) NOT NULL,
    `trustBoundary` VARCHAR(64) NOT NULL,
    `argsDigest` VARCHAR(128) NOT NULL,
    `budgetScopeKey` VARCHAR(191) NOT NULL,
    `receiptId` VARCHAR(191) NOT NULL,
    `signatureBase64` TEXT NOT NULL,
    `status` VARCHAR(32) NOT NULL DEFAULT 'issued',
    `issuedAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `expiresAt` DATETIME(3) NOT NULL,
    `consumedAt` DATETIME(3) NULL,

    UNIQUE INDEX `GovernanceActionSeal_nonce_key`(`nonce`),
    UNIQUE INDEX `GovernanceActionSeal_receiptId_key`(`receiptId`),
    INDEX `GovernanceActionSeal_status_expiresAt_idx`(`status`, `expiresAt`),
    INDEX `GovernanceActionSeal_keyId_idx`(`keyId`),
    INDEX `GovernanceActionSeal_agentIdentityId_idx`(`agentIdentityId`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

CREATE TABLE `GovernanceReceiptRecord` (
    `id` VARCHAR(191) NOT NULL,
    `sequence` INTEGER NOT NULL,
    `agentIdentityId` VARCHAR(191) NOT NULL,
    `userId` VARCHAR(191) NULL,
    `specialistId` VARCHAR(128) NOT NULL,
    `toolName` VARCHAR(128) NOT NULL,
    `trustBoundary` VARCHAR(64) NOT NULL,
    `argsDigest` VARCHAR(128) NOT NULL,
    `decision` VARCHAR(32) NOT NULL,
    `policyCode` VARCHAR(128) NOT NULL,
    `rationale` TEXT NOT NULL,
    `budgetSnapshotJson` TEXT NOT NULL,
    `prevReceiptHash` VARCHAR(128) NOT NULL,
    `receiptHash` VARCHAR(128) NOT NULL,
    `keyId` VARCHAR(191) NOT NULL,
    `publicKeyPem` TEXT NOT NULL,
    `signatureBase64` TEXT NOT NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    UNIQUE INDEX `GovernanceReceiptRecord_sequence_key`(`sequence`),
    UNIQUE INDEX `GovernanceReceiptRecord_receiptHash_key`(`receiptHash`),
    INDEX `GovernanceReceiptRecord_decision_createdAt_idx`(`decision`, `createdAt`),
    INDEX `GovernanceReceiptRecord_userId_createdAt_idx`(`userId`, `createdAt`),
    INDEX `GovernanceReceiptRecord_agentIdentityId_idx`(`agentIdentityId`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

CREATE TABLE `CompanionDeviceCredential` (
    `id` VARCHAR(191) NOT NULL,
    `userId` VARCHAR(191) NOT NULL,
    `agentIdentityId` VARCHAR(191) NOT NULL,
    `deviceName` VARCHAR(191) NOT NULL,
    `platform` VARCHAR(64) NOT NULL DEFAULT 'macos_arm64',
    `pairingCodeDigest` VARCHAR(191) NULL,
    `pairingExpiresAt` DATETIME(3) NULL,
    `deviceTokenPrefix` VARCHAR(64) NULL,
    `deviceTokenHashed` VARCHAR(191) NULL,
    `devicePublicKeyPem` TEXT NULL,
    `allowedOperations` TEXT NOT NULL,
    `status` VARCHAR(64) NOT NULL DEFAULT 'pending_pairing',
    `lastHeartbeatAt` DATETIME(3) NULL,
    `revokedAt` DATETIME(3) NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updatedAt` DATETIME(3) NOT NULL,

    UNIQUE INDEX `CompanionDeviceCredential_pairingCodeDigest_key`(`pairingCodeDigest`),
    UNIQUE INDEX `CompanionDeviceCredential_deviceTokenHashed_key`(`deviceTokenHashed`),
    INDEX `CompanionDeviceCredential_userId_status_idx`(`userId`, `status`),
    INDEX `CompanionDeviceCredential_agentIdentityId_idx`(`agentIdentityId`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

ALTER TABLE `GovernanceSigningKey` ADD CONSTRAINT `GovernanceSigningKey_agentIdentityId_fkey` FOREIGN KEY (`agentIdentityId`) REFERENCES `AgentIdentity`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE `GovernanceBudgetBarrier` ADD CONSTRAINT `GovernanceBudgetBarrier_agentIdentityId_fkey` FOREIGN KEY (`agentIdentityId`) REFERENCES `AgentIdentity`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE `GovernanceActionSeal` ADD CONSTRAINT `GovernanceActionSeal_agentIdentityId_fkey` FOREIGN KEY (`agentIdentityId`) REFERENCES `AgentIdentity`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE `GovernanceReceiptRecord` ADD CONSTRAINT `GovernanceReceiptRecord_agentIdentityId_fkey` FOREIGN KEY (`agentIdentityId`) REFERENCES `AgentIdentity`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE `GovernanceReceiptRecord` ADD CONSTRAINT `GovernanceReceiptRecord_userId_fkey` FOREIGN KEY (`userId`) REFERENCES `User`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE `CompanionDeviceCredential` ADD CONSTRAINT `CompanionDeviceCredential_userId_fkey` FOREIGN KEY (`userId`) REFERENCES `User`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE `CompanionDeviceCredential` ADD CONSTRAINT `CompanionDeviceCredential_agentIdentityId_fkey` FOREIGN KEY (`agentIdentityId`) REFERENCES `AgentIdentity`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;
