/**
 * The checkout builds the PDF receipt in the browser (html2pdf) and sends it with the
 * payment as base64, and it is attached to the "pending verification" email. That input
 * is untrusted, so only a real PDF of sane size is attached; anything else is dropped
 * (the payment and the email still go through, just without the attachment).
 *
 * Measured receipts are 170-345 KB as a data URI (~130-260 KB of PDF), so 1 MB leaves
 * about 4x headroom.
 */
export const RECEIPT_PDF_MAX_BYTES = 1024 * 1024;

const BASE64_RE = /^[A-Za-z0-9+/]+={0,2}$/;

export function parseReceiptPdf(value: unknown): Buffer | null {
  if (typeof value !== 'string' || value.length === 0) return null;
  let b64 = value;
  if (value.startsWith('data:')) {
    const comma = value.indexOf(',');
    const header = comma === -1 ? '' : value.slice(0, comma);
    if (!/^data:application\/pdf[;,]/i.test(header + ',') || !/;base64$/i.test(header)) return null;
    b64 = value.slice(comma + 1);
  }
  if (b64.length > Math.ceil(RECEIPT_PDF_MAX_BYTES / 3) * 4 || b64.length % 4 !== 0 || !BASE64_RE.test(b64)) return null;
  const pdf = Buffer.from(b64, 'base64');
  if (pdf.length > RECEIPT_PDF_MAX_BYTES || pdf.subarray(0, 5).toString('latin1') !== '%PDF-') return null;
  return pdf;
}
