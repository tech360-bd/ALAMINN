#!/usr/bin/env node
/**
 * Standalone Offline Governance Receipt Verifier (`scripts/verify-governance-receipts.mjs`)
 * =========================================================================================
 * Verifies an exported ALAMINN CAGE receipt bundle JSON file completely offline:
 *   - Zero database connection, zero network calls, zero Prisma client dependency.
 *   - Uses only Node.js built-in `node:crypto` + `node:fs/promises`.
 *   - Validates contiguous sequence numbers, SHA-256 `prevReceiptHash -> receiptHash` chain,
 *     pinned public keys, key revocation timestamps, and Ed25519 detached signatures.
 *
 * Usage:
 *   node scripts/verify-governance-receipts.mjs <path-to-receipt-bundle.json>
 */

import { createHash, createPublicKey, verify as cryptoVerify } from "node:crypto";
import { readFile } from "node:fs/promises";

function computeChainedReceiptHash(r) {
  const canonicalPayload = JSON.stringify([
    "alaminn.cage.receipt.v1",
    r.sequence,
    r.prevReceiptHash,
    r.agentIdentityId,
    r.specialistId,
    r.toolName,
    r.trustBoundary,
    r.argsDigest,
    r.decision,
    r.policyCode,
    r.rationale,
    r.budgetSnapshotJson,
    r.keyId,
    r.createdAt,
  ]);
  return createHash("sha256").update(canonicalPayload, "utf8").digest("hex");
}

function verifyEd25519(payload, signatureBase64, publicKeyPem) {
  try {
    const pubKey = createPublicKey(publicKeyPem);
    return cryptoVerify(
      null,
      Buffer.from(payload, "utf8"),
      pubKey,
      Buffer.from(signatureBase64, "base64")
    );
  } catch {
    return false;
  }
}

export function verifyBundleObject(bundle) {
  const receipts = Array.isArray(bundle?.receipts) ? bundle.receipts : [];
  const trustedKeys = Array.isArray(bundle?.publicKeys) ? bundle.publicKeys : [];
  const keyMap = new Map(trustedKeys.map((k) => [k.keyId, k]));

  if (receipts.length === 0) {
    return { valid: true, totalReceipts: 0, firstBrokenSequence: null, failureCode: null, failureDetail: null };
  }

  let expectedPrevHash = receipts[0].sequence === 1 ? "GENESIS" : receipts[0].prevReceiptHash;
  let expectedSequence = receipts[0].sequence;

  for (const r of receipts) {
    if (r.sequence !== expectedSequence) {
      return {
        valid: false,
        totalReceipts: receipts.length,
        firstBrokenSequence: r.sequence,
        failureCode: "NON_CONTIGUOUS_SEQUENCE",
        failureDetail: `Expected sequence ${expectedSequence} but found ${r.sequence}.`,
      };
    }

    if (r.prevReceiptHash !== expectedPrevHash) {
      return {
        valid: false,
        totalReceipts: receipts.length,
        firstBrokenSequence: r.sequence,
        failureCode: "BROKEN_PREV_HASH_LINK",
        failureDetail: `Receipt #${r.sequence} prevReceiptHash mismatch.`,
      };
    }

    const recomputed = computeChainedReceiptHash(r);
    if (recomputed !== r.receiptHash) {
      return {
        valid: false,
        totalReceipts: receipts.length,
        firstBrokenSequence: r.sequence,
        failureCode: "TAMPERED_RECEIPT_HASH",
        failureDetail: `Receipt #${r.sequence} SHA-256 hash mismatch.`,
      };
    }

    const pinned = keyMap.get(r.keyId);
    if (trustedKeys.length > 0 && !pinned) {
      return {
        valid: false,
        totalReceipts: receipts.length,
        firstBrokenSequence: r.sequence,
        failureCode: "INVALID_ED25519_SIGNATURE",
        failureDetail: `Receipt #${r.sequence} signed by unknown key '${r.keyId}'.`,
      };
    }

    if (
      pinned?.status === "revoked" &&
      pinned.revokedAt &&
      new Date(r.createdAt).getTime() > new Date(pinned.revokedAt).getTime()
    ) {
      return {
        valid: false,
        totalReceipts: receipts.length,
        firstBrokenSequence: r.sequence,
        failureCode: "REVOKED_SIGNING_KEY",
        failureDetail: `Receipt #${r.sequence} signed after key revocation.`,
      };
    }

    const pubPem = pinned ? pinned.publicKeyPem : r.publicKeyPem;
    if (!verifyEd25519(r.receiptHash, r.signatureBase64, pubPem)) {
      return {
        valid: false,
        totalReceipts: receipts.length,
        firstBrokenSequence: r.sequence,
        failureCode: "INVALID_ED25519_SIGNATURE",
        failureDetail: `Receipt #${r.sequence} Ed25519 signature invalid.`,
      };
    }

    expectedPrevHash = r.receiptHash;
    expectedSequence += 1;
  }

  return {
    valid: true,
    totalReceipts: receipts.length,
    firstBrokenSequence: null,
    failureCode: null,
    failureDetail: null,
  };
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const filePath = process.argv[2];
  if (!filePath) {
    console.error("Usage: node scripts/verify-governance-receipts.mjs <receipt-bundle.json>");
    process.exit(2);
  }
  const raw = await readFile(filePath, "utf8");
  const parsed = JSON.parse(raw);
  const res = verifyBundleObject(parsed);
  console.log(JSON.stringify(res, null, 2));
  process.exit(res.valid ? 0 : 1);
}
