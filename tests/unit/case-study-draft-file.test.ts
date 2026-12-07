/**
 * Filesystem rules of the case-study draft script (`scripts/case-studies`).
 *
 *   - A new draft never replaces a file that is already there, even when it
 *     appears while the script is running.
 *   - A forced replacement swaps the content in one step and leaves no
 *     temporary file behind.
 *
 * These run against a real temporary directory: no mocks.
 */
import {
  chmodSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  FileExistsError,
  isMissingFileError,
  readTextFile,
  replaceFile,
  writeNewFile,
} from "../../scripts/case-studies/draft-file";

let dir: string;
let file: string;

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "alaminn-draft-file-"));
  file = join(dir, "tech360.json");
});

afterEach(() => {
  rmSync(dir, { recursive: true, force: true });
});

describe("writeNewFile", () => {
  it("creates the file when the destination does not exist", async () => {
    await writeNewFile(file, '{"slug":"tech360"}\n');

    expect(readFileSync(file, "utf8")).toBe('{"slug":"tech360"}\n');
    expect(readdirSync(dir)).toEqual(["tech360.json"]);
  });

  it("refuses an existing destination and leaves it exactly as it was", async () => {
    writeFileSync(file, "the owner's edits");

    const failure = await writeNewFile(file, "exported content").catch(
      (error: unknown) => error,
    );

    expect(failure).toBeInstanceOf(FileExistsError);
    expect((failure as FileExistsError).file).toBe(file);
    expect(readFileSync(file, "utf8")).toBe("the owner's edits");
    expect(readdirSync(dir)).toEqual(["tech360.json"]);
  });

  it("lets exactly one of many simultaneous creations win", async () => {
    const attempts = Array.from({ length: 24 }, (_, index) =>
      writeNewFile(file, `writer ${index}`),
    );

    const results = await Promise.allSettled(attempts);

    const created = results.filter((result) => result.status === "fulfilled");
    const refused = results.filter((result) => result.status === "rejected");
    expect(created).toHaveLength(1);
    expect(refused).toHaveLength(23);
    for (const result of refused) {
      expect((result as PromiseRejectedResult).reason).toBeInstanceOf(
        FileExistsError,
      );
    }
    // The file holds the winner's content, whole, and there is no other file.
    expect(readFileSync(file, "utf8")).toBe(
      `writer ${results.indexOf(created[0])}`,
    );
    expect(readdirSync(dir)).toEqual(["tech360.json"]);
  });

  it("reports a missing directory instead of creating one", async () => {
    const inMissingDir = join(dir, "no-such-dir", "tech360.json");

    await expect(writeNewFile(inMissingDir, "x")).rejects.toMatchObject({
      code: "ENOENT",
    });
    expect(readdirSync(dir)).toEqual([]);
  });
});

describe("replaceFile", () => {
  it("creates the file when the destination does not exist", async () => {
    await replaceFile(file, "first content");

    expect(readFileSync(file, "utf8")).toBe("first content");
    expect(readdirSync(dir)).toEqual(["tech360.json"]);
  });

  it("swaps the content of an existing file and leaves no temporary file", async () => {
    writeFileSync(file, "old content");

    await replaceFile(file, "new content");

    expect(readFileSync(file, "utf8")).toBe("new content");
    expect(readdirSync(dir)).toEqual(["tech360.json"]);
  });
});

describe("permission errors", () => {
  // A root user can write into any directory, so the real check is skipped
  // there; the simulated failures in the sibling file cover the same paths.
  const isRoot = typeof process.getuid === "function" && process.getuid() === 0;

  it.skipIf(isRoot)(
    "refuses to write into a directory the user cannot write to",
    async () => {
      writeFileSync(file, "the owner's edits");
      chmodSync(dir, 0o555);
      try {
        // A file that is already there is refused before the directory is
        // even consulted; a new file cannot be created in the directory.
        await expect(writeNewFile(file, "x")).rejects.toBeInstanceOf(
          FileExistsError,
        );
        await expect(
          writeNewFile(join(dir, "other.json"), "x"),
        ).rejects.toMatchObject({ code: "EACCES" });
        await expect(replaceFile(file, "x")).rejects.toMatchObject({
          code: "EACCES",
        });

        expect(readFileSync(file, "utf8")).toBe("the owner's edits");
        expect(readdirSync(dir)).toEqual(["tech360.json"]);
      } finally {
        chmodSync(dir, 0o755);
      }
    },
  );
});

describe("readTextFile", () => {
  it("reads the file as UTF-8 text", async () => {
    writeFileSync(file, "héllo — draft\n");

    expect(await readTextFile(file)).toBe("héllo — draft\n");
  });

  it("rejects with ENOENT for a file that is not there", async () => {
    const failure = await readTextFile(file).catch((error: unknown) => error);

    expect(failure).toMatchObject({ code: "ENOENT" });
    expect(isMissingFileError(failure)).toBe(true);
  });

  it("does not call a permission failure or an unknown error a missing file", () => {
    expect(
      isMissingFileError(Object.assign(new Error("x"), { code: "EACCES" })),
    ).toBe(false);
    expect(
      isMissingFileError(Object.assign(new Error("x"), { code: "EEXIST" })),
    ).toBe(false);
    expect(isMissingFileError(new Error("x"))).toBe(false);
    expect(isMissingFileError("x")).toBe(false);
    expect(isMissingFileError(null)).toBe(false);
    // A path whose parent is a file is as missing as one whose parent is absent.
    expect(
      isMissingFileError(Object.assign(new Error("x"), { code: "ENOTDIR" })),
    ).toBe(true);
  });
});
