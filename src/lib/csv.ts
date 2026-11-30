/**
 * Canonical CSV serialization, formula-injection neutralization, and
 * cursor-paginated streaming export helpers.
 * --------------------------------------------------------------------------
 * OWASP CSV / Spreadsheet Formula Injection protection:
 *   Neutralizes string cells starting with `=`, `+`, `-`, `@`, `\t`, or `\r`
 *   (including when preceded by leading whitespace or ASCII control characters)
 *   by prefixing a single quote `'`.
 */

import { NextResponse } from "next/server";

export type CsvColumn<T> = {
  header: string;
  key?: keyof T;
  get?: (row: T) => string | number | boolean | null | undefined;
};

const DANGEROUS_FORMULA_PREFIX_RE = /^[\u0000-\u0020]*[=+\-@]/;

export function neutralizeCsvFormula(raw: string): string {
  if (!raw) return raw;
  if (raw.startsWith("\t") || raw.startsWith("\r") || DANGEROUS_FORMULA_PREFIX_RE.test(raw)) {
    return `'${raw}`;
  }
  return raw;
}

/**
 * Escape a single CSV cell per RFC 4180 + OWASP formula neutralization.
 */
export function csvCell(value: unknown): string {
  if (value === null || value === undefined) return "";
  if (typeof value === "number") {
    return Number.isFinite(value) ? String(value) : "";
  }
  if (typeof value === "boolean") {
    return value ? "true" : "false";
  }
  const safe = neutralizeCsvFormula(typeof value === "string" ? value : String(value));
  if (/[",\r\n\t]/.test(safe)) {
    return `"${safe.replace(/"/g, '""')}"`;
  }
  return safe;
}

export function csvRow<T>(row: T, columns: CsvColumn<T>[]): string {
  return columns
    .map((c) => {
      const v = c.get ? c.get(row) : (row as Record<string, unknown>)[c.key as string];
      return csvCell(v);
    })
    .join(",");
}

export function toCsv<T>(rows: T[], columns: CsvColumn<T>[]): string {
  const header = columns.map((c) => csvCell(c.header)).join(",");
  if (rows.length === 0) return `${header}\n`;
  const body = rows.map((row) => csvRow(row, columns)).join("\n");
  return `${header}\n${body}\n`;
}

export function yyyymmdd(d: Date = new Date()): string {
  const y = d.getUTCFullYear();
  const m = String(d.getUTCMonth() + 1).padStart(2, "0");
  const day = String(d.getUTCDate()).padStart(2, "0");
  return `${y}${m}${day}`;
}

export interface CursorCsvExportOptions<TRaw extends { id: string }, TRow> {
  filename: string;
  columns: CsvColumn<TRow>[];
  batchSize?: number;
  maxRows?: number;
  fetchBatch: (args: { take: number; cursor?: string }) => Promise<TRaw[]>;
  mapRow: (raw: TRaw) => TRow;
  onComplete?: (stats: { exportedRows: number; truncated: boolean }) => Promise<void> | void;
}

/**
 * Streams a CSV export in bounded cursor-paginated batches (`batchSize = 500`,
 * `maxRows = 25_000` default) so large tables never exhaust Node heap memory.
 */
export async function streamCursorCsvResponse<TRaw extends { id: string }, TRow>(
  options: CursorCsvExportOptions<TRaw, TRow>,
): Promise<NextResponse> {
  const batchSize = Math.min(Math.max(options.batchSize ?? 500, 10), 1000);
  const maxRows = Math.min(Math.max(options.maxRows ?? 25_000, 1), 100_000);
  const encoder = new TextEncoder();

  // Fetch first batch eagerly so DB errors return a clean 500 JSON before headers commit
  const firstBatch = await options.fetchBatch({ take: Math.min(batchSize, maxRows) });

  let exportedRows = 0;
  let truncated = false;

  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      try {
        const headerLine = options.columns.map((c) => csvCell(c.header)).join(",") + "\n";
        controller.enqueue(encoder.encode(headerLine));

        let batch = firstBatch;
        let lastCursor: string | undefined;

        while (batch.length > 0 && exportedRows < maxRows) {
          const remaining = maxRows - exportedRows;
          const slice = batch.slice(0, remaining);
          const chunkText =
            slice.map((item) => csvRow(options.mapRow(item), options.columns)).join("\n") + "\n";
          controller.enqueue(encoder.encode(chunkText));
          exportedRows += slice.length;

          const nextCursor = slice[slice.length - 1]?.id;
          if (!nextCursor || nextCursor === lastCursor || batch.length < Math.min(batchSize, remaining + 1) && batch.length < batchSize) {
            break;
          }
          if (exportedRows >= maxRows) {
            truncated = true;
            break;
          }
          lastCursor = nextCursor;
          batch = await options.fetchBatch({
            take: Math.min(batchSize, maxRows - exportedRows + 1),
            cursor: lastCursor,
          });
          if (batch.length > maxRows - exportedRows) {
            truncated = true;
          }
        }

        if (options.onComplete) {
          await options.onComplete({ exportedRows, truncated });
        }
        controller.close();
      } catch (err) {
        controller.error(err);
      }
    },
  });

  return new NextResponse(stream, {
    status: 200,
    headers: {
      "content-type": "text/csv; charset=utf-8",
      "content-disposition": `attachment; filename="${options.filename}"`,
      "cache-control": "no-store",
      "x-content-type-options": "nosniff",
    },
  });
}
