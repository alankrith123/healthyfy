import "server-only";
import { PDFDocument, StandardFonts, rgb, type PDFFont, type PDFPage, type RGB } from "pdf-lib";

// Draws an A4 invoice PDF with pdf-lib: header, who it's for, the fee, and (if the doctor
// wrote one) the prescription. Text wraps and continues on a new page when it runs out of room.

export interface InvoicePdfData {
  number: string;
  issuedAt: Date;
  status: "unpaid" | "paid";
  paidAt?: Date;
  paymentId?: string; // the payment provider's reference, shown on paid invoices
  patient: { name: string; email: string };
  doctor: { name: string; specialization?: string };
  appointment: { dateTime: Date; reason?: string };
  consultationFee: number; // whole rupees
  prescription?: {
    diagnosis?: string;
    advice?: string;
    items: { medicine: string; dosage: string; frequency: string; durationDays: number; instructions?: string }[];
  };
}

const BRAND = "HealthMatch Direct";
const PAGE = { width: 595.28, height: 841.89, margin: 50 }; // A4 in points
const CONTENT_WIDTH = PAGE.width - PAGE.margin * 2;
const COLOR = {
  text: rgb(0.13, 0.15, 0.18),
  muted: rgb(0.42, 0.45, 0.5),
  brand: rgb(0.05, 0.45, 0.55),
  line: rgb(0.85, 0.87, 0.9),
  band: rgb(0.95, 0.97, 0.98),
  paid: rgb(0.09, 0.55, 0.27),
  unpaid: rgb(0.75, 0.45, 0.05),
};

const dateTimeIST = new Intl.DateTimeFormat("en-IN", { timeZone: "Asia/Kolkata", dateStyle: "medium", timeStyle: "short" });
const dateIST = new Intl.DateTimeFormat("en-IN", { timeZone: "Asia/Kolkata", dateStyle: "medium" });
const money = (rupees: number) => `INR ${rupees.toLocaleString("en-IN")}.00`;

export async function buildInvoicePdf(data: InvoicePdfData): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  doc.setTitle(`Invoice ${data.number}`);
  doc.setAuthor(BRAND);
  doc.setCreationDate(data.issuedAt);

  const regular = await doc.embedFont(StandardFonts.Helvetica);
  const bold = await doc.embedFont(StandardFonts.HelveticaBold);

  // The built-in PDF fonts only cover Western characters. Anything else (other scripts,
  // emoji, the rupee sign) would make pdf-lib throw, so it is replaced before drawing.
  const supported = new Set(regular.getCharacterSet());
  const clean = (value: string | undefined | null): string =>
    Array.from((value ?? "").replace(/₹/g, "Rs. ").replace(/\s+/g, " ").trim())
      .map((char) => (supported.has(char.codePointAt(0)!) ? char : "?"))
      .join("");

  /** Splits text into lines no wider than maxWidth, breaking over-long words if needed. */
  const wrap = (value: string | undefined, font: PDFFont, size: number, maxWidth: number): string[] => {
    const lines: string[] = [];
    let line = "";
    for (let word of clean(value).split(" ")) {
      while (font.widthOfTextAtSize(word, size) > maxWidth) {
        let cut = word.length - 1;
        while (cut > 1 && font.widthOfTextAtSize(word.slice(0, cut), size) > maxWidth) cut--;
        if (line) lines.push(line);
        lines.push(word.slice(0, cut));
        line = "";
        word = word.slice(cut);
      }
      const candidate = line ? `${line} ${word}` : word;
      if (font.widthOfTextAtSize(candidate, size) > maxWidth) {
        lines.push(line);
        line = word;
      } else {
        line = candidate;
      }
    }
    if (line) lines.push(line);
    return lines.length ? lines : [""];
  };

  let page: PDFPage = doc.addPage([PAGE.width, PAGE.height]);
  let y = PAGE.height - PAGE.margin;

  /** Starts a new page when fewer than `height` points are left above the footer. */
  const need = (height: number) => {
    if (y - height < PAGE.margin + 30) {
      page = doc.addPage([PAGE.width, PAGE.height]);
      y = PAGE.height - PAGE.margin;
    }
  };

  const draw = (text: string, x: number, options: { size?: number; font?: PDFFont; color?: RGB; rightAlignTo?: number } = {}) => {
    const { size = 10, font = regular, color = COLOR.text, rightAlignTo } = options;
    const value = clean(text);
    page.drawText(value, { x: rightAlignTo !== undefined ? rightAlignTo - font.widthOfTextAtSize(value, size) : x, y, size, font, color });
  };

  const rule = () => {
    page.drawLine({ start: { x: PAGE.margin, y }, end: { x: PAGE.width - PAGE.margin, y }, thickness: 0.7, color: COLOR.line });
  };

  const paragraph = (text: string | undefined, options: { size?: number; font?: PDFFont; color?: RGB; x?: number; width?: number } = {}) => {
    const { size = 10, font = regular, color = COLOR.text, x = PAGE.margin, width = CONTENT_WIDTH } = options;
    for (const line of wrap(text, font, size, width)) {
      need(size + 4);
      draw(line, x, { size, font, color });
      y -= size + 4;
    }
  };

  /** A table row whose cells wrap; the row is as tall as its tallest cell. */
  const row = (cells: string[], widths: number[], options: { font?: PDFFont; color?: RGB; size?: number; rightAlignLast?: boolean } = {}) => {
    const { font = regular, color = COLOR.text, size = 9.5, rightAlignLast = false } = options;
    const wrapped = cells.map((cell, i) => wrap(cell, font, size, widths[i] - 8));
    const height = Math.max(...wrapped.map((lines) => lines.length)) * (size + 3) + 8;
    need(height);
    const top = y;
    let x = PAGE.margin;
    wrapped.forEach((lines, i) => {
      y = top - size - 3;
      const isLast = i === cells.length - 1;
      for (const line of lines) {
        draw(line, x + 4, { size, font, color, rightAlignTo: rightAlignLast && isLast ? x + widths[i] - 4 : undefined });
        y -= size + 3;
      }
      x += widths[i];
    });
    y = top - height;
    rule();
  };

  const sectionTitle = (title: string) => {
    need(50);
    y -= 26;
    draw(title.toUpperCase(), PAGE.margin, { size: 9, font: bold, color: COLOR.muted });
    y -= 14;
  };

  // ----- header -----
  draw(BRAND, PAGE.margin, { size: 20, font: bold, color: COLOR.brand });
  draw("INVOICE", 0, { size: 20, font: bold, color: COLOR.muted, rightAlignTo: PAGE.width - PAGE.margin });
  y -= 18;
  draw("Online consultations and specialist matching", PAGE.margin, { size: 9, color: COLOR.muted });
  draw(data.number, 0, { size: 11, font: bold, rightAlignTo: PAGE.width - PAGE.margin });
  y -= 14;
  draw(`Issued ${dateIST.format(data.issuedAt)}`, 0, { size: 9, color: COLOR.muted, rightAlignTo: PAGE.width - PAGE.margin });
  y -= 14;
  draw(data.status === "paid" ? "PAID" : "PAYMENT DUE", 0, {
    size: 10,
    font: bold,
    color: data.status === "paid" ? COLOR.paid : COLOR.unpaid,
    rightAlignTo: PAGE.width - PAGE.margin,
  });
  if (data.status === "paid" && data.paidAt) {
    y -= 13;
    draw(`Paid ${dateIST.format(data.paidAt)}${data.paymentId ? ` - Ref ${data.paymentId}` : ""}`, 0, { size: 8, color: COLOR.muted, rightAlignTo: PAGE.width - PAGE.margin });
  }
  y -= 12;
  rule();

  // ----- who and when (two columns) -----
  const half = CONTENT_WIDTH / 2;
  const columnsTop = y - 20;
  y = columnsTop;
  draw("BILLED TO", PAGE.margin, { size: 9, font: bold, color: COLOR.muted });
  y -= 15;
  paragraph(data.patient.name, { font: bold, size: 11, width: half - 20 });
  paragraph(data.patient.email, { color: COLOR.muted, width: half - 20 });
  const leftBottom = y;

  y = columnsTop;
  const rightX = PAGE.margin + half;
  draw("CONSULTATION", rightX, { size: 9, font: bold, color: COLOR.muted });
  y -= 15;
  paragraph(data.doctor.name, { font: bold, size: 11, x: rightX, width: half });
  if (data.doctor.specialization) paragraph(data.doctor.specialization, { color: COLOR.muted, x: rightX, width: half });
  paragraph(`${dateTimeIST.format(data.appointment.dateTime)} IST`, { color: COLOR.muted, x: rightX, width: half });
  y = Math.min(y, leftBottom);

  // ----- charges -----
  sectionTitle("Charges");
  const chargeWidths = [CONTENT_WIDTH - 130, 130];
  page.drawRectangle({ x: PAGE.margin, y: y - 20, width: CONTENT_WIDTH, height: 20, color: COLOR.band });
  row(["Description", "Amount"], chargeWidths, { font: bold, rightAlignLast: true });
  const description = `Consultation with ${data.doctor.name}${data.doctor.specialization ? ` (${data.doctor.specialization})` : ""}${
    data.appointment.reason ? ` - ${data.appointment.reason}` : ""
  }`;
  row([description, money(data.consultationFee)], chargeWidths, { rightAlignLast: true });
  row(["Total", money(data.consultationFee)], chargeWidths, { font: bold, size: 11, rightAlignLast: true });

  // ----- prescription -----
  if (data.prescription) {
    const { diagnosis, advice, items } = data.prescription;
    sectionTitle("Prescription");
    if (diagnosis) {
      paragraph(`Diagnosis: ${diagnosis}`, { font: bold });
      y -= 4;
    }
    if (items.length > 0) {
      const widths = [130, 70, 95, 60, CONTENT_WIDTH - 355];
      need(60);
      page.drawRectangle({ x: PAGE.margin, y: y - 20, width: CONTENT_WIDTH, height: 20, color: COLOR.band });
      row(["Medicine", "Dosage", "Frequency", "Duration", "Instructions"], widths, { font: bold });
      for (const item of items) {
        row(
          [item.medicine, item.dosage, item.frequency, `${item.durationDays} day${item.durationDays === 1 ? "" : "s"}`, item.instructions || "-"],
          widths,
        );
      }
    }
    if (advice) {
      y -= 20;
      paragraph("Advice", { font: bold });
      paragraph(advice, { color: COLOR.text });
    }
  }

  // ----- footer on every page -----
  const pages = doc.getPages();
  pages.forEach((p, index) => {
    page = p;
    y = PAGE.margin - 10;
    draw(`${BRAND} - computer-generated invoice, no signature required`, PAGE.margin, { size: 8, color: COLOR.muted });
    draw(`Page ${index + 1} of ${pages.length}`, 0, { size: 8, color: COLOR.muted, rightAlignTo: PAGE.width - PAGE.margin });
  });

  // Classic PDF layout (no compressed object streams): a few KB larger, but older PDF
  // readers that can't open the compact format still can open this.
  return doc.save({ useObjectStreams: false });
}
