/**
 * Filesystem failures of the case-study draft script (`scripts/case-studies`).
 *
 * A failure that cannot be produced on demand (a full disk, a rename that is
 * refused) is simulated by replacing one `node:fs/promises` call. The files
 * themselves are real, so the tests can check what is left on disk.
 */
import {
  existsSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { FileHandle } from "node:fs/promises";

vi.mock("node:fs/promises", async (importOriginal) => {
  const actual = await importOriginal<typeof import("node:fs/promises")>();
  return { ...actual, open: vi.fn(actual.open), rename: vi.fn(actual.rename) };
});

import { open, rename } from "node:fs/promises";
import { replaceFile, writeNewFile } from "../../scripts/case-studies/draft-file";

const actual = await vi.importActual<typeof import("node:fs/promises")>(
  "node:fs/promises",
);

const errno = (code: string): NodeJS.ErrnoException =>
  Object.assign(new Error(`${code}: simulated`), { code });

// `open` and `rename` are overloaded in the type definitions; these narrow
// mocks keep the tests readable.
type OpenMock = {
  mockImplementationOnce(
    implementation: (path: string, flags: string, mode?: number) => Promise<FileHandle>,
  ): void;
  mockRejectedValueOnce(value: unknown): void;
};
type RenameMock = { mockRejectedValueOnce(value: unknown): void };

const openMock = vi.mocked(open) as unknown as OpenMock;
const renameMock = vi.mocked(rename) as unknown as RenameMock;

/** Open the real file, write the first four characters, then fail. */
function failHalfWay(code: string): void {
  openMock.mockImplementationOnce(async (path, flags, mode) => {
    const real = await actual.open(path, flags, mode);
    return {
      writeFile: async (data: string) => {
        await real.writeFile(data.slice(0, 4));
        throw errno(code);
      },
      sync: async () => undefined,
      close: () => real.close(),
    } as unknown as FileHandle;
  });
}

let dir: string;
let file: string;

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "alaminn-draft-failure-"));
  file = join(dir, "tech360.json");
});

afterEach(() => {
  vi.clearAllMocks();
  rmSync(dir, { recursive: true, force: true });
});

describe("writeNewFile", () => {
  it("removes the partial file it created when the write fails", async () => {
    failHalfWay("ENOSPC");

    await expect(writeNewFile(file, "0123456789")).rejects.toMatchObject({
      code: "ENOSPC",
    });

    expect(existsSync(file)).toBe(false);
    expect(readdirSync(dir)).toEqual([]);
  });

  it("passes a permission error through unchanged and creates nothing", async () => {
    openMock.mockRejectedValueOnce(errno("EACCES"));

    await expect(writeNewFile(file, "x")).rejects.toMatchObject({
      code: "EACCES",
    });

    expect(readdirSync(dir)).toEqual([]);
  });

  it("passes an unexpected filesystem error through unchanged", async () => {
    openMock.mockRejectedValueOnce(errno("EIO"));

    await expect(writeNewFile(file, "x")).rejects.toMatchObject({ code: "EIO" });

    expect(readdirSync(dir)).toEqual([]);
  });
});

describe("replaceFile", () => {
  it("keeps the existing file when the temporary write fails", async () => {
    writeFileSync(file, "old content");
    openMock.mockRejectedValueOnce(errno("ENOSPC"));

    await expect(replaceFile(file, "new content")).rejects.toMatchObject({
      code: "ENOSPC",
    });

    expect(readFileSync(file, "utf8")).toBe("old content");
    expect(readdirSync(dir)).toEqual(["tech360.json"]);
  });

  it("keeps the existing file and removes the temporary file when the rename fails", async () => {
    writeFileSync(file, "old content");
    renameMock.mockRejectedValueOnce(errno("EPERM"));

    await expect(replaceFile(file, "new content")).rejects.toMatchObject({
      code: "EPERM",
    });

    expect(readFileSync(file, "utf8")).toBe("old content");
    expect(readdirSync(dir)).toEqual(["tech360.json"]);
  });

  it("removes the temporary file when its write fails half way", async () => {
    writeFileSync(file, "old content");
    failHalfWay("ENOSPC");

    await expect(replaceFile(file, "new content")).rejects.toMatchObject({
      code: "ENOSPC",
    });

    expect(readFileSync(file, "utf8")).toBe("old content");
    expect(readdirSync(dir)).toEqual(["tech360.json"]);
  });
});
