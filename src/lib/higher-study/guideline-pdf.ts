/**
 * Destination Guidelines PDF renderer (pdf-lib).
 * --------------------------------------------------------------------
 * Produces a branded A4 guide: dark slate cover band (with the
 * destination photograph when a verified local image is available),
 * wrapped section text, page numbers and the standard disclaimer.
 * Standard PDF fonts only — nothing to download at runtime.
 */
import { PDFDocument, StandardFonts, rgb, type PDFFont, type PDFImage, type PDFPage } from "pdf-lib";
import {
  GUIDELINE_DISCLAIMER,
  formatGuidelineDate,
  type GuidelineCountryInput,
  type GuidelineSection,
} from "./guidelines";

const PAGE_WIDTH = 595.28; // A4
const PAGE_HEIGHT = 841.89;
const MARGIN = 48;
const CONTENT_WIDTH = PAGE_WIDTH - MARGIN * 2;

const INK = rgb(0.059, 0.086, 0.165); // #0F172A
const SLATE = rgb(0.373, 0.412, 0.478); // #5F697A-ish body grey
const BLUE = rgb(0.043, 0.388, 0.808); // #0B63CE
const WHITE = rgb(1, 1, 1);
const BAND = rgb(0.023, 0.086, 0.184); // deep slate-navy cover band

/** Word-wrap one line to the content width at the given font size. */
function wrapLine(text: string, font: PDFFont, size: number): string[] {
  const words = text.split(/\s+/).filter(Boolean);
  const lines: string[] = [];
  let current = "";
  for (const word of words) {
    const candidate = current ? `${current} ${word}` : word;
    if (font.widthOfTextAtSize(candidate, size) <= CONTENT_WIDTH || !current) {
      current = candidate;
    } else {
      lines.push(current);
      current = word;
    }
  }
  if (current) lines.push(current);
  return lines.length > 0 ? lines : [""];
}

export interface GuidelinePdfImage {
  bytes: Uint8Array;
  kind: "jpg" | "png";
}

export async function renderGuidelinePdf(args: {
  country: GuidelineCountryInput;
  sections: GuidelineSection[];
  image?: GuidelinePdfImage | null;
  generatedFor: string; // display date, e.g. 2026-12-25
}): Promise<Uint8Array> {
  const { country, sections, image, generatedFor } = args;
  const doc = await PDFDocument.create();
  doc.setTitle(`Study in ${country.name} — Guidelines | Alaminn.info`);
  doc.setAuthor("Alaminn.info — ALO Education pathway");
  doc.setSubject(`Destination guidelines for studying in ${country.name}`);

  const regular = await doc.embedFont(StandardFonts.Helvetica);
  const bold = await doc.embedFont(StandardFonts.HelveticaBold);

  let embedded: PDFImage | null = null;
  if (image) {
    embedded = image.kind === "jpg" ? await doc.embedJpg(image.bytes) : await doc.embedPng(image.bytes);
  }

  let page: PDFPage = doc.addPage([PAGE_WIDTH, PAGE_HEIGHT]);
  let pageNumber = 1;
  let y = PAGE_HEIGHT - MARGIN;

  const footer = () => {
    page.drawText(`Alaminn.info · ALO Education pathway — page ${pageNumber}`, {
      x: MARGIN,
      y: 28,
      size: 8,
      font: regular,
      color: SLATE,
    });
  };
  const newPage = () => {
    footer();
    pageNumber += 1;
    page = doc.addPage([PAGE_WIDTH, PAGE_HEIGHT]);
    y = PAGE_HEIGHT - MARGIN;
  };
  const ensureSpace = (needed: number) => {
    if (y - needed < MARGIN + 12) newPage();
  };

  // ── Cover band ────────────────────────────────────────────────────
  const bandHeight = embedded ? 240 : 170;
  page.drawRectangle({ x: 0, y: PAGE_HEIGHT - bandHeight, width: PAGE_WIDTH, height: bandHeight, color: BAND });
  if (embedded) {
    // Cover-fit the photograph into the right-hand part of the band.
    const imgW = embedded.width;
    const imgH = embedded.height;
    const boxW = PAGE_WIDTH * 0.46;
    const boxH = bandHeight;
    const scale = Math.max(boxW / imgW, boxH / imgH);
    const drawW = imgW * scale;
    const drawH = imgH * scale;
    page.drawImage(embedded, {
      x: PAGE_WIDTH - boxW - (drawW - boxW) / 2,
      y: PAGE_HEIGHT - (boxH + drawH) / 2,
      width: drawW,
      height: drawH,
    });
  }
  page.drawText("ALAMINN.INFO · HIGHER STUDY", { x: MARGIN, y: PAGE_HEIGHT - 52, size: 10, font: bold, color: rgb(0.459, 0.71, 1) });
  page.drawText(`Study in ${country.name}`, { x: MARGIN, y: PAGE_HEIGHT - 92, size: 30, font: bold, color: WHITE });
  page.drawText("Destination Guidelines", { x: MARGIN, y: PAGE_HEIGHT - 120, size: 16, font: regular, color: WHITE });

  const verified = formatGuidelineDate(country.lastVerifiedAt);
  const metaLines = [
    `Generated: ${generatedFor}`,
    verified ? `Destination record last verified: ${verified}` : "Destination record verification date: not yet recorded — see Official sources.",
    ...(country.region ? [`Region: ${country.region}`] : []),
  ];
  let metaY = PAGE_HEIGHT - 146;
  for (const line of metaLines) {
    page.drawText(line, { x: MARGIN, y: metaY, size: 9.5, font: regular, color: rgb(0.792, 0.855, 0.937) });
    metaY -= 15;
  }
  y = PAGE_HEIGHT - bandHeight - 36;

  // ── Sections ──────────────────────────────────────────────────────
  for (const section of sections) {
    ensureSpace(44);
    page.drawText(section.heading, { x: MARGIN, y, size: 14, font: bold, color: INK });
    y -= 8;
    page.drawRectangle({ x: MARGIN, y, width: 36, height: 2.5, color: BLUE });
    y -= 16;
    for (const rawLine of section.lines) {
      const isBullet = rawLine.startsWith("• ");
      const isUrl = /^https:\/\//.test(rawLine);
      for (const wrapped of wrapLine(rawLine, regular, 10.5)) {
        ensureSpace(16);
        page.drawText(wrapped, {
          x: MARGIN + (isBullet ? 10 : 0),
          y,
          size: 10.5,
          font: regular,
          color: isUrl ? BLUE : SLATE,
        });
        y -= 15;
      }
      y -= 4;
    }
    y -= 10;
  }

  // ── Disclaimer ────────────────────────────────────────────────────
  ensureSpace(70);
  page.drawText("Important notice", { x: MARGIN, y, size: 12, font: bold, color: INK });
  y -= 18;
  for (const wrapped of wrapLine(GUIDELINE_DISCLAIMER, regular, 9.5)) {
    ensureSpace(14);
    page.drawText(wrapped, { x: MARGIN, y, size: 9.5, font: regular, color: SLATE });
    y -= 13.5;
  }
  footer();

  return doc.save();
}
