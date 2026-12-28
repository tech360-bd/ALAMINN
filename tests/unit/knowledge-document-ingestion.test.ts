import { describe, expect, it } from "vitest";
import JSZip from "jszip";
import XLSX from "@e965/xlsx";
import { PDFDocument, StandardFonts } from "pdf-lib";
import {
  extractKnowledgeDocument,
  MAX_KNOWLEDGE_FILE_BYTES,
  parseCsvRows,
} from "@/lib/personal-intelligence/document-ingestion";

const DOCX_MIME =
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document";
const XLSX_MIME =
  "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";

async function pdfFixture(text: string): Promise<Buffer> {
  const document = await PDFDocument.create();
  document.setTitle("Knowledge extraction fixture");
  const page = document.addPage([612, 792]);
  const font = await document.embedFont(StandardFonts.Helvetica);
  page.drawText(text, { x: 72, y: 700, size: 14, font });
  return Buffer.from(await document.save());
}

async function docxFixture(text: string): Promise<Buffer> {
  const zip = new JSZip();
  zip.file(
    "[Content_Types].xml",
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
     <Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
       <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
       <Default Extension="xml" ContentType="application/xml"/>
       <Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>
     </Types>`
  );
  zip.file(
    "_rels/.rels",
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
     <Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
       <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/>
     </Relationships>`
  );
  zip.file(
    "word/document.xml",
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
     <w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
       <w:body><w:p><w:r><w:t>${text}</w:t></w:r></w:p></w:body>
     </w:document>`
  );
  return zip.generateAsync({ type: "nodebuffer", compression: "DEFLATE" });
}

describe("knowledge document extraction", () => {
  it("extracts UTF-8 text and quoted CSV without executing cell content", async () => {
    const text = await extractKnowledgeDocument({
      buffer: Buffer.from("ALAMINN txt token — বাংলা সহায়তা", "utf8"),
      mimeType: "text/plain",
      fileName: "note.txt",
    });
    expect(text.format).toBe("txt");
    expect(text.text).toContain("ALAMINN txt token");
    expect(text.text).toContain("বাংলা সহায়তা");
    expect(text.metadata.sha256).toMatch(/^[a-f0-9]{64}$/);

    const csv = await extractKnowledgeDocument({
      buffer: Buffer.from('course,notes\n"Chevening","tuition, living costs"\n'),
      // Browsers commonly send CSV as generic text/plain.
      mimeType: "text/plain",
      fileName: "courses.csv",
    });
    expect(csv.format).toBe("csv");
    expect(csv.text).toContain("Chevening | tuition, living costs");
    expect(parseCsvRows('a,"b\nc"\n')).toEqual([["a", "b\nc"]]);
  });

  it("extracts bounded inert HTML text while retaining raw markup only for scanning", async () => {
    const result = await extractKnowledgeDocument({
      buffer: Buffer.from(
        "<html><head><style>body{display:none}</style><script>alert('not knowledge')</script></head><body><p>HTML_KNOWLEDGE_TOKEN useful guidance</p></body></html>",
        "utf8"
      ),
      mimeType: "text/html",
      fileName: "guidance.html",
    });
    expect(result.format).toBe("html");
    expect(result.text).toContain("HTML_KNOWLEDGE_TOKEN useful guidance");
    expect(result.text).not.toContain("<script");
    expect(result.text).not.toContain("not knowledge");
    expect(result.text).not.toContain("display:none");
    expect(result.rawText).toContain("<script>");
    expect(result.text.length).toBeLessThanOrEqual(80_000);
  });

  it("extracts text and safe metadata from a real PDF", async () => {
    const result = await extractKnowledgeDocument({
      buffer: await pdfFixture("PDF_KNOWLEDGE_TOKEN tuition guidance"),
      mimeType: "application/pdf",
      fileName: "guidance.pdf",
    });
    expect(result.format).toBe("pdf");
    expect(result.text).toContain("PDF_KNOWLEDGE_TOKEN tuition guidance");
    expect(result.text).toContain("[Page 1]");
    expect(result.metadata["pdf.totalPages"]).toBe(1);
    expect(result.metadata["pdf.Title"]).toBe("Knowledge extraction fixture");
  });

  it("extracts raw text from a real OOXML DOCX fixture", async () => {
    const result = await extractKnowledgeDocument({
      buffer: await docxFixture("DOCX_KNOWLEDGE_TOKEN owner handbook"),
      mimeType: DOCX_MIME,
      fileName: "handbook.docx",
    });
    expect(result.format).toBe("docx");
    expect(result.text).toContain("DOCX_KNOWLEDGE_TOKEN owner handbook");
  });

  it("extracts worksheet cells from a real XLSX fixture", async () => {
    const workbook = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(
      workbook,
      XLSX.utils.aoa_to_sheet([
        ["Course", "Coverage"],
        ["Chevening", "Tuition and living costs"],
      ]),
      "Courses"
    );
    const buffer = XLSX.write(workbook, { type: "buffer", bookType: "xlsx" }) as Buffer;
    const result = await extractKnowledgeDocument({
      buffer,
      mimeType: XLSX_MIME,
      fileName: "courses.xlsx",
    });
    expect(result.format).toBe("xlsx");
    expect(result.text).toContain("Chevening | Tuition and living costs");
    expect(result.metadata["xlsx.sheetsRead"]).toBe(1);
    expect(result.metadata["xlsx.rowsRead"]).toBe(2);
  });

  it("rejects disguised, malformed, oversized and unprocessed image inputs", async () => {
    await expect(
      extractKnowledgeDocument({
        buffer: Buffer.from("not a pdf"),
        mimeType: "application/pdf",
        fileName: "fake.pdf",
      })
    ).rejects.toMatchObject({ code: "INVALID_FILE_SIGNATURE", status: 415 });

    await expect(
      extractKnowledgeDocument({
        buffer: Buffer.from("%PDF-1.4\nnot a complete document"),
        mimeType: "application/pdf",
        fileName: "broken.pdf",
      })
    ).rejects.toMatchObject({ code: "PDF_EXTRACTION_FAILED", status: 422 });

    await expect(
      extractKnowledgeDocument({
        buffer: Buffer.alloc(MAX_KNOWLEDGE_FILE_BYTES + 1),
        mimeType: "text/plain",
        fileName: "large.txt",
      })
    ).rejects.toMatchObject({ code: "FILE_TOO_LARGE", status: 413 });

    await expect(
      extractKnowledgeDocument({
        buffer: Buffer.from(
          "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=",
          "base64"
        ),
        mimeType: "image/png",
        fileName: "scanned.png",
      })
    ).rejects.toMatchObject({ code: "OCR_UNAVAILABLE", status: 503 });
  });

  it("fails closed on malformed CSV quoting", () => {
    let caught: unknown;
    try {
      parseCsvRows('name,"unterminated');
    } catch (error) {
      caught = error;
    }
    expect(caught).toMatchObject({ code: "CSV_PARSE_FAILED", status: 422 });
  });
});
