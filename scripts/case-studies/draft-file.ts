/**
 * File operations for the case-study draft script.
 * -----------------------------------------------
 * Two rules the script depends on:
 *
 *   - A new draft must never replace a file that is already there. The file
 *     is created exclusively (O_EXCL), so the decision and the creation are
 *     one step: a file that appears between "does it exist?" and "write it"
 *     cannot be overwritten.
 *   - A forced replacement must never leave a half-written draft behind.
 *     The new content is written to a temporary file in the same directory
 *     and renamed over the destination, so a reader sees the old file or the
 *     new one and nothing in between.
 *
 * A failed write removes only the file this module created; a file that was
 * already there is left exactly as it was.
 */
import { randomBytes } from "node:crypto";
import { open, readFile, rename, rm } from "node:fs/promises";

/** The destination already exists, so nothing was written. */
export class FileExistsError extends Error {
  readonly file: string;

  constructor(file: string) {
    super(`${file} already exists.`);
    this.name = "FileExistsError";
    this.file = file;
  }
}

function codeOf(error: unknown): string | undefined {
  return typeof error === "object" && error !== null && "code" in error
    ? (error as { code?: unknown }).code as string | undefined
    : undefined;
}

/** True for "no such file or directory" (ENOENT) and for a path that is not a directory. */
export function isMissingFileError(error: unknown): boolean {
  const code = codeOf(error);
  return code === "ENOENT" || code === "ENOTDIR";
}

/** Write `data` and flush it to disk; remove the file again if the write fails. */
async function writeAndSync(file: string, data: string): Promise<void> {
  // "wx": create exclusively, fail with EEXIST rather than truncate.
  const handle = await open(file, "wx", 0o666);
  let complete = false;
  try {
    await handle.writeFile(data, "utf8");
    await handle.sync();
    complete = true;
  } finally {
    await handle.close().catch(() => {});
    // The handle was opened exclusively, so this file is ours to remove.
    if (!complete) await rm(file, { force: true }).catch(() => {});
  }
}

/**
 * Create `file` with `data`. Rejects with `FileExistsError` and writes
 * nothing when the destination already exists, whatever created it.
 */
export async function writeNewFile(file: string, data: string): Promise<void> {
  try {
    await writeAndSync(file, data);
  } catch (error) {
    if (codeOf(error) === "EEXIST") throw new FileExistsError(file);
    throw error;
  }
}

/**
 * Replace `file` with `data` in one step. The destination keeps its name;
 * only its content changes, and it changes atomically.
 */
export async function replaceFile(file: string, data: string): Promise<void> {
  const temporary = `${file}.${process.pid}.${randomBytes(6).toString("hex")}.tmp`;
  await writeAndSync(temporary, data);
  try {
    await rename(temporary, file);
  } catch (error) {
    await rm(temporary, { force: true }).catch(() => {});
    throw error;
  }
}

/** The text of `file`; rejects with the filesystem's own error when it cannot be read. */
export async function readTextFile(file: string): Promise<string> {
  return readFile(file, "utf8");
}
