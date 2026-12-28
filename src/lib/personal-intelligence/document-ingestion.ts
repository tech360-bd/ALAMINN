/**
 * Bounded document extraction for the Knowledge Library.
 *
 * This module handles bytes only. It never treats a parser warning as a
 * successful extraction and never invents text for images or scanned PDFs.
 * The resulting plain text is passed through the existing poisoning scan,
 * chunking, deterministic embedding, persistence and permission checks.
 */

import { createHash } from "node:crypto";
import mammoth from "mammoth";
import XLSX from "@e965/xlsx";
import { looksLikePlainText, validateFileSignature } from "@/lib/upload-validation";

export const MAX_KNOWLEDGE_FILE_BYTES = 10 * 1024 * 1024;
export const MAX_EXTRACTED_KNOWLEDGE_CHARS = 80_000;
const MAX_PDF_PAGES = 100;
const MAX_SPREADSHEET_SHEETS = 20;
const MAX_SPREADSHEET_ROWS = 5_000;
const MAX_SPREADSHEET_COLUMNS = 100;
const MAX_CSV_ROWS = 5_000;
const MAX_CSV_COLUMNS = 100;

export type KnowledgeDocumentFormat =
  | "txt"
  | "markdown"
  | "html"
  | "csv"
  | "pdf"
  | "docx"
  | "xlsx"
  | "image";

export type KnowledgeDocumentMetadata = Record<string, string | number | boolean | null>;

export type KnowledgeDocumentExtractionErrorCode =
  | "UNSUPPORTED_FILE_TYPE"
  | "INVALID_FILE_SIGNATURE"
  | "INVALID_UTF8"
  | "FILE_TOO_LARGE"
  | "PDF_PASSWORD_REQUIRED"
  | "PDF_EXTRACTION_FAILED"
  | "DOCX_EXTRACTION_FAILED"
  | "XLSX_EXTRACTION_FAILED"
  | "CSV_PARSE_FAILED"
  | "OCR_UNAVAILABLE"
  | "EMPTY_EXTRACTION"
  | "EXTRACTION_LIMIT_EXCEEDED";

export class KnowledgeDocumentExtractionError extends Error {
  constructor(
    message: string,
    public readonly code: KnowledgeDocumentExtractionErrorCode,
    public readonly status: 400 | 413 | 415 | 422 | 503 = 400
  ) {
    super(message);
    this.name = "KnowledgeDocumentExtractionError";
  }
}

export interface ExtractedKnowledgeDocument {
  format: KnowledgeDocumentFormat;
  text: string;
  metadata: KnowledgeDocumentMetadata;
  /** Original HTML is retained only for the route's pre-extraction scan. */
  rawText?: string;
}

const MIME_FORMATS: Record<string, KnowledgeDocumentFormat> = {
  "text/plain": "txt",
  "text/markdown": "markdown",
  "text/x-markdown": "markdown",
  "text/html": "html",
  "text/csv": "csv",
  "application/csv": "csv",
  "application/pdf": "pdf",
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document": "docx",
  "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet": "xlsx",
  "image/jpeg": "image",
  "image/png": "image",
  "image/webp": "image",
  "image/gif": "image",
};

const EXTENSION_FORMATS: Record<string, KnowledgeDocumentFormat> = {
  ".txt": "txt",
  ".md": "markdown",
  ".markdown": "markdown",
  ".html": "html",
  ".htm": "html",
  ".csv": "csv",
  ".pdf": "pdf",
  ".docx": "docx",
  ".xlsx": "xlsx",
  ".jpg": "image",
  ".jpeg": "image",
  ".png": "image",
  ".webp": "image",
  ".gif": "image",
};

const CANONICAL_MIME: Record<KnowledgeDocumentFormat, string> = {
  txt: "text/plain",
  markdown: "text/markdown",
  html: "text/html",
  csv: "text/csv",
  pdf: "application/pdf",
  docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  image: "image/png",
};

const IMAGE_MIME_BY_EXTENSION: Record<string, string> = {
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".png": "image/png",
  ".webp": "image/webp",
  ".gif": "image/gif",
};

function normalizedMime(mimeType: string): string {
  return mimeType.trim().toLowerCase().split(";", 1)[0];
}

function boundedText(
  text: string,
  metadata?: KnowledgeDocumentMetadata
): string {
  if (text.length > MAX_EXTRACTED_KNOWLEDGE_CHARS && metadata) {
    metadata.truncated = true;
  }
  let end = Math.min(text.length, MAX_EXTRACTED_KNOWLEDGE_CHARS);
  // Do not leave an unpaired surrogate when the limit falls between a
  // code point's two UTF-16 code units.
  if (
    end < text.length &&
    end > 0 &&
    text.charCodeAt(end - 1) >= 0xd800 &&
    text.charCodeAt(end - 1) <= 0xdbff &&
    text.charCodeAt(end) >= 0xdc00 &&
    text.charCodeAt(end) <= 0xdfff
  ) {
    end--;
  }
  return text.slice(0, end).trim();
}

function extensionOf(fileName: string): string {
  const match = fileName.toLowerCase().match(/\.[a-z0-9]+$/i);
  return match?.[0] ?? "";
}

function resolveFormat(mimeType: string, fileName: string): KnowledgeDocumentFormat {
  const mime = normalizedMime(mimeType);
  const extension = extensionOf(fileName);
  const fromMime = MIME_FORMATS[mime];
  const fromExtension = EXTENSION_FORMATS[extension];

  // A missing/generic browser MIME is safe to resolve from the extension only
  // after the byte signature checks below. A contradictory specific MIME is
  // rejected instead of being silently trusted.
  if (fromMime && fromExtension && fromMime !== fromExtension) {
    const textFormats = new Set<KnowledgeDocumentFormat>(["txt", "markdown", "html", "csv"]);
    // Browsers often label CSV/HTML as text/plain. The extension is a useful
    // hint only for these printable formats; binary formats still require an
    // exact signature match below.
    if (textFormats.has(fromMime) && textFormats.has(fromExtension) && mime === "text/plain") {
      return fromExtension;
    }
    const compatibleText =
      (fromMime === "txt" && fromExtension === "markdown") ||
      (fromMime === "markdown" && fromExtension === "txt");
    if (!compatibleText) {
      throw new KnowledgeDocumentExtractionError(
        "The file extension and MIME type disagree.",
        "UNSUPPORTED_FILE_TYPE",
        415
      );
    }
  }
  const format = fromMime ?? fromExtension;
  if (!format) {
    throw new KnowledgeDocumentExtractionError(
      "Unsupported document format. Use TXT, Markdown, HTML, CSV, PDF, DOCX or XLSX.",
      "UNSUPPORTED_FILE_TYPE",
      415
    );
  }
  return format;
}

function decodeText(buffer: Buffer): string {
  if (!looksLikePlainText(buffer)) {
    throw new KnowledgeDocumentExtractionError(
      "The file is not valid printable UTF-8 text.",
      "INVALID_UTF8",
      415
    );
  }
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(buffer).replace(/^\uFEFF/, "");
  } catch {
    throw new KnowledgeDocumentExtractionError(
      "The file is not valid UTF-8 text.",
      "INVALID_UTF8",
      415
    );
  }
}

/**
 * Convert untrusted HTML to inert reference text. The original markup is kept
 * separately for the poisoning scan; executable elements and their contents
 * must never become indexed knowledge.
 */
function htmlToPlainText(rawHtml: string): string {
  return rawHtml
    .replace(/<!--[\s\S]*?-->/g, " ")
    .replace(/<script\b[^>]*>[\s\S]*?<\/script\s*>/gi, " ")
    .replace(/<script\b[^>]*>[\s\S]*$/gi, " ")
    .replace(/<style\b[^>]*>[\s\S]*?<\/style\s*>/gi, " ")
    .replace(/<style\b[^>]*>[\s\S]*$/gi, " ")
    .replace(/<\/(?:p|div|h[1-6]|li|section|article|tr|table|ul|ol|blockquote)\s*>/gi, "\n")
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<[^>]+>/g, " ")
    .replace(/\u0000/g, "")
    .replace(/\r\n?/g, "\n")
    .split("\n")
    .map((line) => line.replace(/[ \t]+/g, " ").trim())
    .filter((line, index, lines) => !(line === "" && lines[index - 1] === ""))
    .join("\n")
    .trim();
}

/** Parse RFC-style quoted CSV without evaluating formulas or executing content. */
export function parseCsvRows(input: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = "";
  let quoted = false;

  const finishField = () => {
    row.push(field);
    field = "";
  };
  const finishRow = () => {
    finishField();
    if (row.some((cell) => cell.trim().length > 0)) rows.push(row);
    if (rows.length > MAX_CSV_ROWS || row.length > MAX_CSV_COLUMNS) {
      throw new KnowledgeDocumentExtractionError(
        "CSV exceeds the configured row or column limit.",
        "EXTRACTION_LIMIT_EXCEEDED",
        422
      );
    }
    row = [];
  };

  for (let index = 0; index < input.length; index++) {
    const char = input[index];
    if (quoted) {
      if (char === '"') {
        if (input[index + 1] === '"') {
          field += '"';
          index++;
        } else {
          quoted = false;
        }
      } else {
        field += char;
      }
      if (field.length > 10_000) {
        throw new KnowledgeDocumentExtractionError(
          "CSV cell exceeds the 10,000-character limit.",
          "EXTRACTION_LIMIT_EXCEEDED",
          422
        );
      }
      continue;
    }
    if (char === '"' && field.length === 0) {
      quoted = true;
    } else if (char === ",") {
      finishField();
    } else if (char === "\n" || char === "\r") {
      if (char === "\r" && input[index + 1] === "\n") index++;
      finishRow();
    } else {
      field += char;
    }
    if (rows.length > MAX_CSV_ROWS || row.length > MAX_CSV_COLUMNS || field.length > 10_000) {
      throw new KnowledgeDocumentExtractionError(
        "CSV exceeds the configured row, column or cell limit.",
        "EXTRACTION_LIMIT_EXCEEDED",
        422
      );
    }
  }
  if (quoted) {
    throw new KnowledgeDocumentExtractionError(
      "CSV contains an unterminated quoted field.",
      "CSV_PARSE_FAILED",
      422
    );
  }
  if (field.length > 0 || row.length > 0) finishRow();
  if (rows.length > MAX_CSV_ROWS || rows.some((cells) => cells.length > MAX_CSV_COLUMNS)) {
    throw new KnowledgeDocumentExtractionError(
      "CSV exceeds the configured row or column limit.",
      "EXTRACTION_LIMIT_EXCEEDED",
      422
    );
  }
  return rows;
}

function csvToText(rows: string[][], metadata: KnowledgeDocumentMetadata): string {
  return boundedText(
    rows.map((row) => row.map((cell) => cell.trim()).join(" | ")).join("\n"),
    metadata
  );
}

function cleanCell(value: unknown): string {
  return String(value ?? "")
    .replace(/\r\n?/g, " ")
    .replace(/\|/g, "\\|")
    .trim();
}

async function extractPdf(buffer: Buffer, metadata: KnowledgeDocumentMetadata): Promise<string> {
  let pdf: {
    numPages: number;
    getPage(pageNumber: number): Promise<{
      getTextContent(): Promise<{ items: Array<{ str?: string }> }>;
    }>;
    getMetadata(): Promise<{ info?: Record<string, unknown> }>;
    destroy(): Promise<void>;
  } | null = null;
  try {
    const pdfjs = (await import("pdfjs-dist/legacy/build/pdf.mjs")) as unknown as {
      getDocument(options: Record<string, unknown>): { promise: Promise<NonNullable<typeof pdf>> };
    };
    pdf = await pdfjs.getDocument({
      data: new Uint8Array(buffer),
      useWorkerFetch: false,
      isEvalSupported: false,
      disableFontFace: true,
      useSystemFonts: true,
    }).promise;

    const info = await pdf.getMetadata().catch(() => null);
    if (info?.info && typeof info.info === "object") {
      for (const key of ["Title", "Author", "Subject", "Creator", "Producer", "CreationDate", "ModDate"]) {
        const value = info.info[key];
        if (typeof value === "string") {
          metadata[`pdf.${key}`] = value.slice(0, 300);
        } else if (typeof value === "number") {
          metadata[`pdf.${key}`] = value;
        }
      }
    }

    const pages: string[] = [];
    let length = 0;
    let pagesProcessed = 0;
    for (let pageNumber = 1; pageNumber <= Math.min(pdf.numPages, MAX_PDF_PAGES); pageNumber++) {
      pagesProcessed = pageNumber;
      const page = await pdf.getPage(pageNumber);
      const content = await page.getTextContent();
      const pageText = content.items
        .map((item) => (typeof item.str === "string" ? item.str : ""))
        .join(" ")
        .replace(/\s+/g, " ")
        .trim();
      if (pageText) pages.push(`[Page ${pageNumber}]\n${pageText}`);
      length += pageText.length;
      if (length >= MAX_EXTRACTED_KNOWLEDGE_CHARS) break;
    }
    metadata["pdf.pagesRead"] = pages.length;
    metadata["pdf.pagesProcessed"] = pagesProcessed;
    metadata["pdf.totalPages"] = pdf.numPages;
    if (pagesProcessed < pdf.numPages || length > MAX_EXTRACTED_KNOWLEDGE_CHARS) {
      metadata.truncated = true;
    }
    return boundedText(pages.join("\n\n"), metadata);
  } catch (error) {
    if (error instanceof KnowledgeDocumentExtractionError) throw error;
    const message = error instanceof Error ? error.message : "";
    if (/password|encrypted/i.test(message)) {
      throw new KnowledgeDocumentExtractionError(
        "This PDF is encrypted or requires a password.",
        "PDF_PASSWORD_REQUIRED",
        422
      );
    }
    throw new KnowledgeDocumentExtractionError(
      "PDF text extraction failed. The file may be malformed or scanned; OCR is not configured.",
      "PDF_EXTRACTION_FAILED",
      422
    );
  } finally {
    if (pdf) await pdf.destroy().catch(() => {});
  }
}

async function extractDocx(
  buffer: Buffer,
  metadata: KnowledgeDocumentMetadata
): Promise<string> {
  try {
    const result = await mammoth.extractRawText({ buffer });
    if (result.messages.some((message) => message.type === "error")) {
      throw new Error("DOCX parser reported an error");
    }
    return boundedText(result.value.replace(/\r\n?/g, "\n"), metadata);
  } catch {
    throw new KnowledgeDocumentExtractionError(
      "DOCX text extraction failed. The file may be malformed or contain no readable text.",
      "DOCX_EXTRACTION_FAILED",
      422
    );
  }
}

async function extractXlsx(buffer: Buffer, metadata: KnowledgeDocumentMetadata): Promise<string> {
  try {
    const workbook = XLSX.read(buffer, { type: "buffer", cellDates: true });
    const sheetNames = workbook.SheetNames;
    const sections: string[] = [];
    let rowCount = 0;
    let sheetsRead = 0;
    for (const sheetName of sheetNames.slice(0, MAX_SPREADSHEET_SHEETS)) {
      const sheet = workbook.Sheets[sheetName];
      if (!sheet?.["!ref"]) continue;
      // Bound the range before sheet_to_json materializes rows. A small XLSX
      // can still expand to a very large in-memory worksheet.
      const range = XLSX.utils.decode_range(sheet["!ref"]);
      range.e.r = Math.min(range.e.r, range.s.r + MAX_SPREADSHEET_ROWS - 1);
      range.e.c = Math.min(range.e.c, range.s.c + MAX_SPREADSHEET_COLUMNS - 1);
      const boundedSheet = { ...sheet, "!ref": XLSX.utils.encode_range(range) };
      const rows = XLSX.utils.sheet_to_json<unknown[]>(boundedSheet, {
        header: 1,
        raw: false,
        defval: "",
      });
      sheetsRead++;
      rowCount += rows.length;
      const lines = rows.map((row) =>
        row.slice(0, MAX_SPREADSHEET_COLUMNS).map(cleanCell).join(" | ")
      );
      if (lines.some((line) => line.length > 0)) {
        sections.push(`## ${cleanCell(sheetName)}\n${lines.join("\n")}`);
      }
      if (sections.join("\n").length >= MAX_EXTRACTED_KNOWLEDGE_CHARS) {
        metadata.truncated = true;
        break;
      }
    }
    metadata["xlsx.sheetsRead"] = sheetsRead;
    metadata["xlsx.totalSheets"] = sheetNames.length;
    metadata["xlsx.rowsRead"] = rowCount;
    return boundedText(sections.join("\n\n"), metadata);
  } catch (error) {
    if (error instanceof KnowledgeDocumentExtractionError) throw error;
    throw new KnowledgeDocumentExtractionError(
      "XLSX extraction failed. The workbook may be malformed or contain no readable cells.",
      "XLSX_EXTRACTION_FAILED",
      422
    );
  }
}

/**
 * Extract a bounded upload into plain text and non-sensitive document metadata.
 * Images deliberately fail with OCR_UNAVAILABLE until an actual OCR service is
 * configured; no image bytes are represented as extracted knowledge.
 */
export async function extractKnowledgeDocument(input: {
  buffer: Buffer;
  mimeType: string;
  fileName: string;
}): Promise<ExtractedKnowledgeDocument> {
  if (input.buffer.length === 0) {
    throw new KnowledgeDocumentExtractionError("The uploaded file is empty.", "EMPTY_EXTRACTION", 400);
  }
  if (input.buffer.length > MAX_KNOWLEDGE_FILE_BYTES) {
    throw new KnowledgeDocumentExtractionError(
      "The uploaded file exceeds the 10 MB limit.",
      "FILE_TOO_LARGE",
      413
    );
  }

  const format = resolveFormat(input.mimeType, input.fileName);
  const mime = normalizedMime(input.mimeType);
  const canonicalMime =
    format === "image"
      ? MIME_FORMATS[mime] === "image"
        ? mime
        : IMAGE_MIME_BY_EXTENSION[extensionOf(input.fileName)] || CANONICAL_MIME.image
      : CANONICAL_MIME[format];
  if (format !== "txt" && format !== "markdown" && format !== "html" && format !== "csv") {
    const signature = validateFileSignature(canonicalMime, input.buffer);
    if (!signature.ok) {
      throw new KnowledgeDocumentExtractionError(
        signature.reason || "The file signature does not match its declared format.",
        "INVALID_FILE_SIGNATURE",
        415
      );
    }
  } else {
    // Decode once here for a consistent UTF-8/signature error contract.
    decodeText(input.buffer);
  }

  const metadata: KnowledgeDocumentMetadata = {
    fileName: input.fileName.slice(0, 240),
    mimeType: mime || "application/octet-stream",
    sizeBytes: input.buffer.length,
    sha256: createHash("sha256").update(input.buffer).digest("hex"),
  };

  if (format === "image") {
    throw new KnowledgeDocumentExtractionError(
      "Image OCR is not configured. Connect and approve an OCR service before ingesting images.",
      "OCR_UNAVAILABLE",
      503
    );
  }

  const rawHtml = format === "html" ? decodeText(input.buffer) : undefined;
  let text: string;
  if (format === "pdf") text = await extractPdf(input.buffer, metadata);
  else if (format === "docx") text = await extractDocx(input.buffer, metadata);
  else if (format === "xlsx") text = await extractXlsx(input.buffer, metadata);
  else if (format === "csv") text = csvToText(parseCsvRows(decodeText(input.buffer)), metadata);
  else if (format === "html") text = boundedText(htmlToPlainText(rawHtml ?? ""), metadata);
  else text = boundedText(decodeText(input.buffer), metadata);

  if (!text) {
    if (format === "pdf") {
      throw new KnowledgeDocumentExtractionError(
        "No extractable PDF text was found. A scanned PDF requires an approved OCR service.",
        "OCR_UNAVAILABLE",
        503
      );
    }
    throw new KnowledgeDocumentExtractionError(
      "No readable text was extracted from the document.",
      "EMPTY_EXTRACTION",
      422
    );
  }
  return {
    format,
    text,
    metadata,
    ...(rawHtml !== undefined ? { rawText: rawHtml } : {}),
  };
}
