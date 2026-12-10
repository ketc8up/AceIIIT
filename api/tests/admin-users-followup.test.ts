/**
 * Users tab: computed purchase status, the one-follow-up rule, email escaping, WhatsApp and
 * manual marks, undo, CSV and audit entries. The database suite runs only with
 * TEST_DATABASE_URL (see tests/setup-env.ts). Resend is mocked: no email is ever sent.
 */
import request from 'supertest';
import { describeDb } from './db-guard';

const mockSend = jest.fn();
jest.mock('resend', () => ({
  Resend: jest.fn().mockImplementation(() => ({ emails: { send: (...args: unknown[]) => mockSend(...args) } })),
}));

import { buildLeadFollowUpEmail, LEAD_FOLLOW_UP_FOOTER } from '../src/services/email.service';
import { normaliseIndianPhone, resumeUrl, draftMessage } from '../src/followups/service';

describe('follow-up helpers', () => {
  it('normalises Indian mobile numbers for wa.me and refuses anything else', () => {
    expect(normaliseIndianPhone('9876543210')).toBe('919876543210');
    expect(normaliseIndianPhone('+91 98765 43210')).toBe('919876543210');
    expect(normaliseIndianPhone('919876543210')).toBe('919876543210');
    expect(normaliseIndianPhone('98765-43210')).toBe('919876543210');
    expect(normaliseIndianPhone('')).toBeNull();
    expect(normaliseIndianPhone('12345')).toBeNull();
    expect(normaliseIndianPhone('1234567890')).toBeNull(); // not a mobile number
    expect(normaliseIndianPhone('+44 7700 900123')).toBeNull();
    expect(normaliseIndianPhone(undefined)).toBeNull();
  });

  it('builds a resume link from the order, or the plain checkout', () => {
    expect(resumeUrl(['mock', 'class', 'mock'])).toBe('https://www.aceiiit.in/checkout?courses=mock,class');
    expect(resumeUrl([])).toBe('https://www.aceiiit.in/checkout');
    expect(resumeUrl(['../evil'])).toBe('https://www.aceiiit.in/checkout');
  });

  it('drafts a short personal message', () => {
    const d = draftMessage('Asha', ['Paid Mock Series', 'Class + Notes'], 'https://www.aceiiit.in/checkout?courses=mock');
    expect(d.subject).toBe('Your AceIIIT checkout for Paid Mock Series and Class + Notes');
    expect(d.body).toMatch(/^Hi Asha,/);
    expect(d.body).toContain('https://www.aceiiit.in/checkout?courses=mock');
    expect(d.whatsapp).toContain('AceIIIT team');
    expect(draftMessage('Guest', [], 'x').body).toMatch(/^Hi there,/);
  });

  it('escapes the admin text into HTML and links only aceiiit.in', () => {
    const { html, text } = buildLeadFollowUpEmail(
      'Hi <b>Asha</b> & co,\n<script>alert(1)</script>\n\nResume: https://www.aceiiit.in/checkout?courses=mock.\n<a href="javascript:alert(1)">x</a> https://evil.example/'
    );
    expect(html).not.toContain('<script>');
    expect(html).not.toContain('<b>');
    expect(html).not.toContain('href="javascript');
    expect(html).toContain('Hi &lt;b&gt;Asha&lt;/b&gt; &amp; co,<br>&lt;script&gt;alert(1)&lt;/script&gt;');
    expect(html).toContain('<a href="https://www.aceiiit.in/checkout?courses=mock">https://www.aceiiit.in/checkout?courses=mock</a>.');
    expect(html).not.toContain('href="https://evil.example');
    expect(html).not.toMatch(/<img/i);
    expect(html).toContain(LEAD_FOLLOW_UP_FOOTER);
    expect(html).not.toContain('automated system message');
    expect(text).toContain(LEAD_FOLLOW_UP_FOOTER);
  });
});

describeDb('Admin Users tab: status and follow-ups', () => {
  const app = () => require('../src/app').default;
  const { prisma } = require('../src/db');
  const { signAccessToken } = require('../src/middleware/auth.middleware');

  const DOMAIN = '@followup-test.invalid';
  const HOUR = 60 * 60 * 1000;
  const ago = (ms: number) => new Date(Date.now() - ms);
  let adminToken = '';
  let studentToken = '';
  let adminId = '';
  const ids: Record<string, string> = {};

  async function wipe() {
    const users = await prisma.user.findMany({ where: { email: { contains: DOMAIN } }, select: { id: true } });
    const userIds = users.map((u: any) => u.id);
    if (userIds.length === 0) return;
    await prisma.auditLog.deleteMany({ where: { actorId: { in: userIds } } });
    await prisma.entitlement.deleteMany({ where: { userId: { in: userIds } } });
    await prisma.payment.deleteMany({ where: { order: { userId: { in: userIds } } } });
    await prisma.order.deleteMany({ where: { userId: { in: userIds } } });
    await prisma.user.deleteMany({ where: { id: { in: userIds } } });
  }

  let orderSeq = 0;
  async function person(key: string, opts: { at: Date; phone?: string; firstName?: string; deleted?: boolean; role?: 'ADMIN' | 'STUDENT' }) {
    const u = await prisma.user.create({
      data: {
        email: opts.deleted ? `${key}${DOMAIN}_deleted_1` : `${key}${DOMAIN}`,
        firstName: opts.firstName ?? key,
        lastName: 'Test',
        phone: opts.phone ?? '9876543210',
        college: 'Some College',
        year: '12th',
        role: opts.role ?? 'STUDENT',
        password: 'dummy-password',
        createdAt: opts.at,
        updatedAt: opts.at,
        deletedAt: opts.deleted ? opts.at : null,
      },
    });
    ids[key] = u.id;
    return u;
  }

  async function order(userId: string, status: 'PENDING' | 'PAID' | 'CANCELLED', at: Date, payment?: string, product = ['mock', 'Paid Mock Series']) {
    orderSeq += 1;
    return prisma.order.create({
      data: {
        orderNumber: `FUTEST-${Date.now()}-${orderSeq}`,
        userId,
        subtotal: 599,
        tax: 0,
        total: 599,
        status,
        createdAt: at,
        items: { create: [{ productId: product[0], productName: product[1], unitPrice: 599, quantity: 1, taxSnapshot: 0, lineTotal: 599 }] },
        payments: payment ? { create: [{ paymentMethod: 'MANUAL_UPI', status: payment, amount: 599, createdAt: at }] } : undefined,
      },
    });
  }

  beforeAll(async () => {
    await wipe();
    const adminUser = await person('admin', { at: ago(10 * HOUR), role: 'ADMIN', firstName: 'Lead' });
    await prisma.user.update({ where: { id: adminUser.id }, data: { lastName: 'Admin' } });
    adminId = adminUser.id;
    adminToken = signAccessToken(adminUser.id, 'admin', adminUser.password);

    await person('noorder', { at: ago(2 * HOUR), phone: '+91 98765 43210' });
    const rejected = await person('rejected', { at: ago(5 * HOUR), phone: '12345' });
    await order(rejected.id, 'PENDING', ago(3 * HOUR), 'REJECTED');
    const upi = await person('upipending', { at: ago(6 * HOUR) });
    await order(upi.id, 'PENDING', ago(4 * HOUR), 'PENDING_VERIFICATION');
    const cancelled = await person('cancelled', { at: ago(7 * HOUR), firstName: '=HYPERLINK("x")' });
    await order(cancelled.id, 'CANCELLED', ago(7 * HOUR));
    const paid = await person('paid', { at: ago(5 * HOUR) });
    await order(paid.id, 'PAID', ago(5 * HOUR), 'VERIFIED', ['class', 'Class + Notes']);
    await order(paid.id, 'PENDING', ago(4 * HOUR), 'REJECTED');
    const entitled = await person('entitled', { at: ago(5 * HOUR) });
    const eo = await order(entitled.id, 'PENDING', ago(5 * HOUR));
    await prisma.entitlement.create({ data: { userId: entitled.id, orderId: eo.id, resourceCode: 'PAID_MOCK_SERIES', status: 'ACTIVE' } });
    await person('fresh', { at: ago(10 * 60 * 1000) });
    const freshOrder = await person('freshorder', { at: ago(5 * HOUR) });
    await order(freshOrder.id, 'PENDING', ago(20 * 60 * 1000));
    await person('deleted', { at: ago(5 * HOUR), deleted: true });
    await person('spare1', { at: ago(8 * HOUR) });
    await person('spare2', { at: ago(9 * HOUR) });

    studentToken = signAccessToken(ids.noorder, 'guest');
  });

  beforeEach(() => {
    mockSend.mockReset();
    mockSend.mockResolvedValue({ data: { id: 'msg_test_123' }, error: null });
  });

  afterAll(async () => {
    await wipe();
    await prisma.$disconnect();
  });

  type Method = 'get' | 'post' | 'delete';
  const as = (tok: string, method: Method, path: string) => (request(app()) as any)[method](path).set('Authorization', 'Bearer ' + tok);
  const admin = (method: Method, path: string) => as(adminToken, method, path);
  const mine = (users: any[]) => users.filter((u) => u.email.includes(DOMAIN));
  const keyOf = (u: any) => u.email.split('@')[0];
  const list = async (filter: string) => mine((await admin('get', `/api/admin/users/status?filter=${filter}`).expect(200)).body.users);
  const byKey = (users: any[]) => Object.fromEntries(users.map((u: any) => [keyOf(u), u]));
  const email = (key: string) => admin('post', `/api/admin/users/${ids[key]}/follow-up/email`);
  const mark = (key: string) => admin('post', `/api/admin/users/${ids[key]}/follow-up/mark`);
  const auditFor = async (action: string, userId: string) =>
    (await prisma.auditLog.findMany({ where: { action, actorId: adminId } })).filter((a: any) => JSON.parse(a.metadata || '{}').userId === userId);

  it('requires an admin session (401 without a token, 403 for a student)', async () => {
    const routes: Array<[Method, string]> = [
      ['get', '/api/admin/users/status'],
      ['get', '/api/admin/users.csv'],
      ['post', `/api/admin/users/${ids.noorder}/follow-up/email`],
      ['post', `/api/admin/users/${ids.noorder}/follow-up/mark`],
      ['delete', `/api/admin/users/${ids.noorder}/follow-up`],
    ];
    for (const [method, path] of routes) {
      await (request(app()) as any)[method](path).expect(401);
      await as(studentToken, method, path).expect(403);
    }
    expect(mockSend).not.toHaveBeenCalled();
  });

  it('computes a status for every user, never returning password hashes', async () => {
    const res = await admin('get', '/api/admin/users/status').expect(200);
    expect(res.headers['cache-control']).toBe('no-store');
    expect(res.headers['ratelimit-policy']).toMatch(/q=120; w=60/); // rate-limited like the other admin routes
    expect(res.body.filter).toBe('all');
    expect(JSON.stringify(res.body)).not.toMatch(/password|dummy-password/);
    const u = byKey(mine(res.body.users));
    const status = (k: string) => u[k].followUpStatus;

    expect(status('admin').status).toBe('ADMIN');
    expect(status('paid')).toMatchObject({ status: 'PAID', label: 'Paid', products: ['Class + Notes'], canFollowUp: false, draft: null });
    expect(status('entitled')).toMatchObject({ status: 'PAID', products: ['Paid Mock Series'], canFollowUp: false });
    expect(status('upipending')).toMatchObject({
      status: 'PAYMENT_PENDING',
      label: 'Payment check pending',
      payment: { code: 'PENDING_VERIFICATION', label: 'UPI proof pending verification' },
      canFollowUp: false,
    });
    expect(status('noorder')).toMatchObject({
      status: 'NOT_PAID', stage: 'VERIFIED_NO_ORDER', stageLabel: 'Verified, no order', products: [],
      whatsapp: '919876543210', resumeUrl: 'https://www.aceiiit.in/checkout', tooRecent: false, canFollowUp: true, followUp: null,
    });
    expect(status('rejected')).toMatchObject({
      status: 'NOT_PAID', stage: 'STARTED_CHECKOUT', stageLabel: 'Started checkout', products: ['Paid Mock Series'], total: 599,
      whatsapp: null, payment: { code: 'REJECTED' }, resumeUrl: 'https://www.aceiiit.in/checkout?courses=mock', canFollowUp: true,
    });
    expect(status('rejected').draft.body).toContain('https://www.aceiiit.in/checkout?courses=mock');
    expect(status('cancelled')).toMatchObject({ status: 'NOT_PAID', stage: 'STARTED_CHECKOUT', canFollowUp: true });
    // Active in the last hour (verified, or an order 20 minutes ago): too recent.
    expect(status('fresh')).toMatchObject({ status: 'NOT_PAID', tooRecent: true, canFollowUp: false });
    expect(status('freshorder')).toMatchObject({ status: 'NOT_PAID', tooRecent: true, canFollowUp: false });
    expect(u.deleted.deletedAt).toBeTruthy();
    expect(status('deleted').canFollowUp).toBe(false);
  });

  it('filters: paid, not paid (newest activity first), deleted, and counts every filter', async () => {
    expect((await list('paid')).map(keyOf).sort()).toEqual(['entitled', 'paid']);
    expect((await list('not_paid')).map(keyOf)).toEqual(['fresh', 'freshorder', 'noorder', 'rejected', 'cancelled', 'spare1', 'spare2']);
    expect((await list('deleted')).map(keyOf)).toEqual(['deleted']);
    expect((await list('admin')).map(keyOf)).toEqual(['admin']);
    const res = await admin('get', '/api/admin/users/status?filter=not_paid').expect(200);
    expect(Object.keys(res.body.counts).sort()).toEqual(['admin', 'all', 'contacted', 'deleted', 'not_paid', 'paid', 'student']);
    await admin('get', '/api/admin/users/status?filter=bogus').expect(400);
  });

  it('never follows up paid, payment-pending, too recent, deleted or admin users', async () => {
    for (const key of ['paid', 'entitled', 'upipending', 'fresh', 'freshorder']) {
      const res = await email(key).send({ subject: 'Hi', body: 'Hi' }).expect(409);
      expect(res.body.error).toBeTruthy();
      await mark(key).send({ channel: 'WHATSAPP' }).expect(409);
      await mark(key).send({ channel: 'OTHER' }).expect(409);
    }
    for (const key of ['deleted', 'admin']) {
      await email(key).send({ subject: 'Hi', body: 'Hi' }).expect(404);
      await mark(key).send({ channel: 'OTHER' }).expect(404);
    }
    await admin('post', '/api/admin/users/not-a-user/follow-up/email').send({ subject: 'Hi', body: 'Hi' }).expect(404);
    expect(mockSend).not.toHaveBeenCalled();
    expect(await prisma.leadFollowUp.count({ where: { userId: { in: Object.values(ids) } } })).toBe(0);
  });

  it('validates the email (subject 120, body 2000, one-line subject)', async () => {
    await email('spare1').send({ subject: 'x'.repeat(121), body: 'Hi' }).expect(400);
    await email('spare1').send({ subject: 'Hi', body: 'x'.repeat(2001) }).expect(400);
    await email('spare1').send({ subject: 'Line\nbreak', body: 'Hi' }).expect(400);
    await email('spare1').send({ subject: '', body: 'Hi' }).expect(400);
    await email('spare1').send({ subject: 'Hi' }).expect(400);
    expect(mockSend).not.toHaveBeenCalled();
  });

  it('sends one escaped email from support with reply-to support, then refuses a second (409)', async () => {
    const body = 'Hi <b>there</b>,\n<script>alert(1)</script>\n\nResume: https://www.aceiiit.in/checkout';
    const res = await email('noorder').send({ subject: 'Your AceIIIT checkout', body }).expect(201);
    expect(res.body.emailMessageId).toBe('msg_test_123');
    expect(mockSend).toHaveBeenCalledTimes(1);
    const sent = mockSend.mock.calls[0][0];
    expect(sent.to).toBe(`noorder${DOMAIN}`);
    expect(sent.from).toBe(sent.replyTo);
    expect(sent.subject).toBe('Your AceIIIT checkout');
    expect(sent.html).not.toContain('<script>');
    expect(sent.html).not.toContain('<b>there');
    expect(sent.html).toContain('&lt;script&gt;alert(1)&lt;/script&gt;');
    expect(sent.html).toContain('We will not email you about it again.');
    expect(sent.html).not.toMatch(/<img/i);

    expect(await prisma.leadFollowUp.findUnique({ where: { userId: ids.noorder } }))
      .toMatchObject({ channel: 'EMAIL', actorId: adminId, emailMessageId: 'msg_test_123' });
    const audit = await auditFor('LEAD_EMAIL_SENT', ids.noorder);
    expect(audit).toHaveLength(1);
    expect(JSON.parse(audit[0].metadata)).toMatchObject({ subject: 'Your AceIIIT checkout', emailMessageId: 'msg_test_123' });

    const again = await email('noorder').send({ subject: 'Again', body: 'Again' }).expect(409);
    expect(again.body.error).toMatch(/one follow-up/);
    await mark('noorder').send({ channel: 'WHATSAPP' }).expect(409);
    expect(mockSend).toHaveBeenCalledTimes(1);
    // A sent email cannot be undone: its footer promised no second email.
    await admin('delete', `/api/admin/users/${ids.noorder}/follow-up`).expect(409);

    const contacted = byKey(await list('contacted'));
    expect(contacted.noorder.followUpStatus).toMatchObject({
      status: 'CONTACTED', label: 'Followed up', canFollowUp: false,
      followUp: { channel: 'EMAIL', actorName: 'Lead Admin', canUndo: false },
    });
    expect((await list('not_paid')).map(keyOf)).not.toContain('noorder');
  });

  it('records nothing when the email provider refuses, so the admin can retry', async () => {
    mockSend.mockResolvedValueOnce({ data: null, error: { message: 'provider down' } });
    await email('spare2').send({ subject: 'Hi', body: 'Hi' }).expect(502);
    expect(await prisma.leadFollowUp.findUnique({ where: { userId: ids.spare2 } })).toBeNull();
    expect(await auditFor('LEAD_EMAIL_SENT', ids.spare2)).toHaveLength(0);
  });

  it('records a WhatsApp follow-up once, and undo removes it', async () => {
    await mark('spare1').send({ channel: 'WHATSAPP' }).expect(201);
    expect(await prisma.leadFollowUp.findUnique({ where: { userId: ids.spare1 } }))
      .toMatchObject({ channel: 'WHATSAPP', actorId: adminId, emailMessageId: null });
    expect(await auditFor('LEAD_WHATSAPP', ids.spare1)).toHaveLength(1);
    await mark('spare1').send({ channel: 'OTHER' }).expect(409);
    await email('spare1').send({ subject: 'Hi', body: 'Hi' }).expect(409);
    expect(mockSend).not.toHaveBeenCalled();
    expect(byKey(await list('contacted')).spare1.followUpStatus.followUp).toMatchObject({ channel: 'WHATSAPP', canUndo: true });

    await admin('delete', `/api/admin/users/${ids.spare1}/follow-up`).expect(200);
    expect(await prisma.leadFollowUp.findUnique({ where: { userId: ids.spare1 } })).toBeNull();
    const undo = await auditFor('LEAD_UNDO', ids.spare1);
    expect(undo).toHaveLength(1);
    expect(undo[0].previousState).toBe('WHATSAPP');
    await admin('delete', `/api/admin/users/${ids.spare1}/follow-up`).expect(404);
    expect((await list('not_paid')).map(keyOf)).toContain('spare1');
  });

  it('marks as contacted with a note, and refuses EMAIL or long notes there', async () => {
    await mark('rejected').send({ channel: 'EMAIL' }).expect(400);
    await mark('rejected').send({ channel: 'OTHER', note: 'x'.repeat(501) }).expect(400);
    await mark('rejected').send({ channel: 'OTHER', note: 'Called, will pay tomorrow' }).expect(201);
    expect(byKey(await list('contacted')).rejected.followUpStatus.followUp)
      .toMatchObject({ channel: 'OTHER', note: 'Called, will pay tomorrow', actorName: 'Lead Admin' });
    const marked = await auditFor('LEAD_MARKED', ids.rejected);
    expect(marked).toHaveLength(1);
    expect(JSON.parse(marked[0].metadata).note).toBe('Called, will pay tomorrow');
  });

  it('exports the current filter as CSV, safe to open in a spreadsheet', async () => {
    const res = await admin('get', '/api/admin/users.csv?filter=contacted').expect(200);
    expect(res.headers['content-type']).toMatch(/^text\/csv/);
    expect(res.headers['content-disposition']).toMatch(/attachment; filename="aceiiit-users-contacted-\d{4}-\d{2}-\d{2}\.csv"/);
    const lines = res.text.replace(/^﻿/, '').trim().split('\r\n');
    expect(lines[0]).toBe('Name,Email,Phone,College,Year,Role,Status,Stage,Picked,Total (INR),Payment state,Last activity (UTC),Follow-up channel,Follow-up at (UTC),Follow-up by,Note,Joined (UTC),Deleted (UTC)');
    expect(res.text).toContain(`noorder${DOMAIN}`);
    expect(res.text).toContain('Called, will pay tomorrow');
    expect(res.text).not.toContain(`paid${DOMAIN}`);
    expect(res.text).not.toMatch(/dummy-password/);

    const all = await admin('get', '/api/admin/users.csv?filter=all').expect(200);
    const row = all.text.split('\r\n').find((l: string) => l.includes(`cancelled${DOMAIN}`))!;
    // A formula-looking cell gets a leading apostrophe (and its quotes are doubled).
    expect(row.startsWith(`"'=HYPERLINK(""x"") Test"`)).toBe(true);
    const paidRow = all.text.split('\r\n').find((l: string) => l.includes(`,paid${DOMAIN}`))!;
    expect(paidRow).toContain(',Paid,');
    expect(paidRow).toContain('Class + Notes');
  });
});
