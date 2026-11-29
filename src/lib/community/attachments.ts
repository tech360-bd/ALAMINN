import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { prepareInboxAttachment } from "@/lib/inbox/attachment-storage";

/** Community files are private and never served from /public or the UMC storage path. */
export const COMMUNITY_ATTACHMENT_DIR = resolve(process.cwd(), "storage", "community-attachments");

export type StoredCommunityFile = {
  storageKey: string;
  filename: string;
  mimeType: string;
  size: number;
};

export async function storeCommunityFile(file: File): Promise<StoredCommunityFile> {
  const prepared = await prepareInboxAttachment(file);
  await mkdir(COMMUNITY_ATTACHMENT_DIR, { recursive: true, mode: 0o700 });
  const absolute = resolve(COMMUNITY_ATTACHMENT_DIR, prepared.storageKey);
  if (!absolute.startsWith(COMMUNITY_ATTACHMENT_DIR + "/")) throw new Error("Invalid storage key.");
  await writeFile(absolute, prepared.buffer, { mode: 0o600, flag: "wx" });
  return {
    storageKey: prepared.storageKey,
    filename: prepared.filename,
    mimeType: prepared.mimeType,
    size: prepared.size,
  };
}

export async function readCommunityFile(storageKey: string) {
  if (!/^[0-9a-f-]{36}\.(?:jpg|png|webp|gif|pdf|txt|docx|xlsx)$/i.test(storageKey)) {
    throw new Error("Invalid storage key.");
  }
  const absolute = resolve(COMMUNITY_ATTACHMENT_DIR, storageKey);
  if (!absolute.startsWith(COMMUNITY_ATTACHMENT_DIR + "/")) throw new Error("Invalid storage key.");
  return readFile(absolute);
}

export async function removeCommunityFile(storageKey: string) {
  if (!/^[0-9a-f-]{36}\.(?:jpg|png|webp|gif|pdf|txt|docx|xlsx)$/i.test(storageKey)) return;
  const absolute = resolve(COMMUNITY_ATTACHMENT_DIR, storageKey);
  if (!absolute.startsWith(COMMUNITY_ATTACHMENT_DIR + "/")) return;
  await rm(absolute, { force: true });
}
