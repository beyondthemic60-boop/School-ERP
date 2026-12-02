/** Small PDF toolkit for receipts, certificates, report cards and payslips. */
import type { Response } from 'express';
import PDFDocument from 'pdfkit';

export interface SchoolHeader {
  name: string;
  address?: string | null;
  phone?: string | null;
  email?: string | null;
  board?: string | null;
}

// Helvetica has no ₹ glyph, so PDFs print "Rs."
export const rs = (n: number | string) =>
  `Rs. ${Number(n).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

export function startPdf(res: Response, filename: string, school: SchoolHeader, title: string) {
  const doc = new PDFDocument({ size: 'A4', margin: 50 });
  res.setHeader('content-type', 'application/pdf');
  res.setHeader('content-disposition', `inline; filename="${filename}"`);
  doc.pipe(res);
  doc.font('Helvetica-Bold').fontSize(18).text(school.name, { align: 'center' });
  doc.font('Helvetica').fontSize(9).fillColor('#555');
  const line = [school.address, school.phone, school.email].filter(Boolean).join('  ·  ');
  if (line) doc.text(line, { align: 'center' });
  if (school.board) doc.text(`Affiliated to ${school.board}`, { align: 'center' });
  doc.moveDown(0.5);
  doc.moveTo(50, doc.y).lineTo(545, doc.y).strokeColor('#ccc').stroke();
  doc.moveDown(1);
  doc.fillColor('#000').font('Helvetica-Bold').fontSize(14).text(title, { align: 'center' });
  doc.moveDown(1);
  doc.font('Helvetica').fontSize(11);
  return doc;
}

/** Key–value rows */
export function kv(doc: PDFKit.PDFDocument, rows: [string, string][]) {
  for (const [k, v] of rows) {
    const y = doc.y;
    doc.font('Helvetica').fillColor('#555').text(k, 50, y, { width: 160 });
    doc.fillColor('#000').text(v, 210, y, { width: 335 });
    doc.moveDown(0.3);
  }
  doc.moveDown(0.5);
}

/** Simple table with fixed column widths */
export function table(doc: PDFKit.PDFDocument, headers: string[], rows: string[][], widths: number[], align: ('left' | 'right')[] = []) {
  const x0 = 50;
  const draw = (cells: string[], bold: boolean) => {
    const y = doc.y;
    let x = x0;
    doc.font(bold ? 'Helvetica-Bold' : 'Helvetica').fontSize(10);
    let h = 0;
    cells.forEach((c, i) => {
      doc.text(c, x + 4, y + 4, { width: widths[i]! - 8, align: align[i] ?? 'left' });
      h = Math.max(h, doc.y - y);
      x += widths[i]!;
    });
    doc.y = y + h + 4;
    doc.moveTo(x0, doc.y).lineTo(x0 + widths.reduce((a, b) => a + b, 0), doc.y).strokeColor('#ddd').stroke();
  };
  draw(headers, true);
  for (const r of rows) {
    if (doc.y > 760) doc.addPage();
    draw(r, false);
  }
  doc.moveDown(1);
  doc.x = x0;
}

export function signature(doc: PDFKit.PDFDocument, label = 'Authorised signatory') {
  doc.moveDown(3);
  doc.font('Helvetica').fontSize(10).text('______________________', 380);
  doc.text(label, 380);
  doc.x = 50;
}
