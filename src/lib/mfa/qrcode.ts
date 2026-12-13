// Small typed wrapper around the vendored qrcode-generator (MIT, Kazuhiko Arase).
// Vendored to avoid leaking MFA secrets to third-party QR services.

export type QrCode = {
  addData(data: string, mode?: "Numeric" | "Alphanumeric" | "Byte" | "Kanji"): void;
  make(): void;
  getModuleCount(): number;
  isDark(row: number, col: number): boolean;
  createSvgTag(opts?: { cellSize?: number; margin?: number; scalable?: boolean }): string;
};

export type QrCodeFactory = (typeNumber: 0, errorCorrectionLevel: "L" | "M" | "Q" | "H") => QrCode;

const qrcodeFactory: QrCodeFactory = require("./qrcode-generator.js");

export default qrcodeFactory;
