/**
 * JSON body size limits (100 KB everywhere, 2 MB only for the payment submit) and the
 * checks on the browser-made PDF receipt that is attached to the pending-payment email.
 */
jest.mock('@prisma/client', () => {
  const { fakePrisma } = require('./helpers/fake-prisma');
  return { PrismaClient: jest.fn(() => fakePrisma) };
});

// The real EmailService runs; only the Resend client is replaced, so no email is sent
// and the attachments it would send can be inspected.
const mockSend = jest.fn(async (_msg: any) => ({ data: { id: 'test' }, error: null }));
jest.mock('resend', () => ({ Resend: jest.fn(() => ({ emails: { send: mockSend } })) }));

import crypto from 'crypto';
import request from 'supertest';
import app from '../src/app';
import { signAccessToken } from '../src/middleware/auth.middleware';
import { parseReceiptPdf, RECEIPT_PDF_MAX_BYTES } from '../src/services/receipt-pdf';
import { db, resetDb, addUser, addOrder } from './helpers/fake-prisma';

// A PDF the size of the largest receipt measured from the real checkout code
// (html2pdf, 3 courses, maximum-length name and email): 344,303 data-URI characters.
const pdfBytes = (size: number) => Buffer.concat([Buffer.from('%PDF-1.3\n'), crypto.randomBytes(size - 9)]);
const asDataUri = (buf: Buffer) => `data:application/pdf;filename=generated.pdf;base64,${buf.toString('base64')}`;
const LARGEST_MEASURED = asDataUri(pdfBytes(258_200));

let warn: jest.SpyInstance;
beforeEach(() => {
  resetDb();
  mockSend.mockClear();
  warn = jest.spyOn(console, 'warn').mockImplementation(() => {});
});
afterEach(() => warn.mockRestore());

function payer() {
  const user = addUser({ email: 'payer@example.com', firstName: 'Asha' });
  const order = addOrder(user.id, 599);
  return { token: signAccessToken(user.id, 'guest'), order };
}

const utr = () => String(crypto.randomInt(100_000_000_000, 999_999_999_999));

describe('JSON body limits', () => {
  it('the largest real receipt payload is far below the payment limit and is accepted', async () => {
    expect(LARGEST_MEASURED.length).toBeGreaterThan(344_000);
    const { token, order } = payer();
    const res = await request(app)
      .post('/api/payments')
      .set('Authorization', `Bearer ${token}`)
      .send({ orderId: order.id, utr: utr(), idempotencyKey: crypto.randomUUID(), receiptPdfBase64: LARGEST_MEASURED });
    expect(res.status).toBe(201);
    expect(db.payments).toHaveLength(1);
  });

  it('payment submit: a 1.8 MB body is parsed (reaches auth), a 2.5 MB body is 413', async () => {
    const ok = await request(app).post('/api/payments').send({ receiptPdfBase64: 'A'.repeat(1_800_000) });
    expect(ok.status).toBe(401);
    const big = await request(app).post('/api/payments').send({ receiptPdfBase64: 'A'.repeat(2_500_000) });
    expect(big.status).toBe(413);
    expect(big.body).toEqual({ error: 'Request body too large' });
  });

  it('every other route: over 100 KB is 413, normal bodies are fine', async () => {
    const big = await request(app).post('/api/auth/send-otp').send({ email: 'a@example.com', pad: 'x'.repeat(110_000) });
    expect(big.status).toBe(413);
    expect(big.body).toEqual({ error: 'Request body too large' });
    const admin = await request(app).post('/api/auth/admin').send({ email: 'a@example.com', password: 'x'.repeat(150_000) });
    expect(admin.status).toBe(413);
    const orders = await request(app).post('/api/orders').send({ items: [], pad: 'x'.repeat(200_000) });
    expect(orders.status).toBe(413);
    const small = await request(app).post('/api/auth/admin').send({ email: 'a@example.com', password: 'guess' });
    expect(small.status).toBe(401);
  });

  it('the payment limit does not leak to admin payment routes', async () => {
    const res = await request(app).post('/api/admin/payments/x/reject').send({ reason: 'x'.repeat(200_000) });
    expect(res.status).toBe(413);
  });
});

describe('Receipt PDF attached to the pending-payment email', () => {
  async function pay(receiptPdfBase64: unknown) {
    const { token, order } = payer();
    const res = await request(app)
      .post('/api/payments')
      .set('Authorization', `Bearer ${token}`)
      .send({ orderId: order.id, utr: utr(), idempotencyKey: crypto.randomUUID(), receiptPdfBase64 });
    expect(res.status).toBe(201);
    expect(mockSend).toHaveBeenCalledTimes(1);
    return { msg: mockSend.mock.calls[0][0] as any, order };
  }

  it('a real PDF is attached with the server-chosen file name', async () => {
    const pdf = pdfBytes(200_000);
    const { msg, order } = await pay(asDataUri(pdf));
    expect(msg.to).toBe('payer@example.com');
    expect(msg.attachments).toHaveLength(1);
    expect(msg.attachments[0].filename).toBe(`AceIIIT_Receipt_${order.orderNumber}.pdf`);
    expect(Buffer.compare(msg.attachments[0].content, pdf)).toBe(0);
  });

  it('no PDF (generation failed in the browser): email still sent, no attachment', async () => {
    const { msg } = await pay(null);
    expect(msg.attachments).toBeUndefined();
  });

  it.each([
    ['not a PDF', asDataUri(Buffer.from('<html>not a pdf</html>'))],
    ['an HTML data URI', `data:text/html;base64,${Buffer.from('%PDF-1.3 x').toString('base64')}`],
    ['invalid base64', 'data:application/pdf;base64,%%%PDF%%%'],
    ['too large', asDataUri(pdfBytes(RECEIPT_PDF_MAX_BYTES + 3))],
    ['an object', { evil: true }],
  ])('%s: payment and email go through without the attachment', async (_label, value) => {
    const { msg } = await pay(value);
    expect(msg.attachments).toBeUndefined();
  });
});

describe('parseReceiptPdf', () => {
  const pdf = pdfBytes(1000);
  it('accepts a PDF as a data URI or as plain base64', () => {
    expect(parseReceiptPdf(asDataUri(pdf))?.equals(pdf)).toBe(true);
    expect(parseReceiptPdf(pdf.toString('base64'))?.equals(pdf)).toBe(true);
  });
  it('accepts exactly the size cap and rejects one byte more', () => {
    expect(parseReceiptPdf(pdfBytes(RECEIPT_PDF_MAX_BYTES).toString('base64'))).not.toBeNull();
    expect(parseReceiptPdf(pdfBytes(RECEIPT_PDF_MAX_BYTES + 1).toString('base64'))).toBeNull();
  });
  it('rejects non-PDF content, other types and malformed input', () => {
    expect(parseReceiptPdf(Buffer.from('GIF89a....').toString('base64'))).toBeNull();
    expect(parseReceiptPdf('data:application/pdf,%PDF-1.3')).toBeNull(); // not base64
    expect(parseReceiptPdf('data:image/png;base64,' + pdf.toString('base64'))).toBeNull();
    expect(parseReceiptPdf(pdf.toString('base64').slice(1))).toBeNull();
    expect(parseReceiptPdf('')).toBeNull();
    expect(parseReceiptPdf(undefined)).toBeNull();
    expect(parseReceiptPdf(12345)).toBeNull();
  });
});
