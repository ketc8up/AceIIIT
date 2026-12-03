/**
 * Admin portal hardening: TOTP second factor, session revocation, the payment UPI
 * setting (step-up auth, audit, alert), and the admin page's security headers.
 * Runs on the in-memory fake Prisma; no database or email is touched.
 */
jest.mock('@prisma/client', () => {
  const { fakePrisma } = require('./helpers/fake-prisma');
  return { PrismaClient: jest.fn(() => fakePrisma) };
});

jest.mock('../src/services/email.service', () => ({
  EmailService: {
    sendOrderPendingEmail: jest.fn(async () => {}),
    sendPaymentVerifiedEmail: jest.fn(async () => {}),
    sendPaymentRejectedEmail: jest.fn(async () => {}),
    sendOtpEmail: jest.fn(async () => {}),
    sendAdminSecurityAlert: jest.fn(async () => {}),
  },
}));

import { generateTotpSecret, totpAt, currentStep, verifyTotp, base32Encode } from '../src/totp';

// Must be set before the app (and its config) is loaded.
const TOTP_SECRET = generateTotpSecret();
process.env.ADMIN_TOTP_SECRET = TOTP_SECRET;

import request from 'supertest';
import bcrypt from 'bcrypt';
import { db, resetDb, addUser } from './helpers/fake-prisma';

const app = require('../src/app').default;
const { EmailService } = require('../src/services/email.service');
const { parseConfig } = require('../src/config');

const PASSWORD = 'correct-horse-battery-staple';

// Each code is accepted once and only codes newer than the last one used count, so the
// tests run on a controlled clock and move it to a new 30-second step for every code.
let clock = Date.now();
jest.spyOn(Date, 'now').mockImplementation(() => clock);
const freshCode = () => {
  clock += 31_000;
  return totpAt(TOTP_SECRET, currentStep(clock));
};

beforeEach(() => {
  resetDb();
  jest.clearAllMocks();
  addUser({ email: 'ops@example.com', role: 'ADMIN', password: bcrypt.hashSync(PASSWORD, 4) });
});

const loginWith = (totp?: string, password = PASSWORD) =>
  request(app).post('/api/auth/admin').send({ email: 'ops@example.com', password, totp });

describe('TOTP implementation', () => {
  it('matches the RFC 6238 SHA-1 test vector', () => {
    const secret = base32Encode(Buffer.from('12345678901234567890'));
    // T = 59s -> step 1 -> 94287082 (8 digits); 6-digit code is the last six.
    expect(totpAt(secret, 1)).toBe('287082');
  });

  it('accepts the current code once and refuses a replay', () => {
    const secret = generateTotpSecret();
    const now = Date.now();
    const code = totpAt(secret, currentStep(now));
    expect(verifyTotp(secret, code, now)).toBe(true);
    expect(verifyTotp(secret, code, now)).toBe(false);
  });

  it('refuses malformed codes', () => {
    expect(verifyTotp(TOTP_SECRET, '12345')).toBe(false);
    expect(verifyTotp(TOTP_SECRET, 'abcdef')).toBe(false);
    expect(verifyTotp(TOTP_SECRET, undefined)).toBe(false);
  });
});

describe('Admin login with 2FA', () => {
  it('password alone is not enough', async () => {
    const res = await loginWith(undefined);
    expect(res.status).toBe(401);
  });

  it('a wrong code gets the same answer as a wrong password', async () => {
    const wrongCode = await loginWith('000000');
    const wrongPassword = await loginWith(freshCode(), 'not-the-password');
    expect(wrongCode.status).toBe(401);
    expect(wrongPassword.status).toBe(401);
    expect(wrongCode.body.error).toBe(wrongPassword.body.error);
  });

  it('password + valid code signs in, is audit-logged and emails the admins', async () => {
    const res = await loginWith(freshCode());
    expect(res.status).toBe(200);
    expect(typeof res.body.token).toBe('string');
    expect(res.headers['cache-control']).toBe('no-store');
    expect(db.auditLogs.some((l) => l.action === 'ADMIN_LOGIN')).toBe(true);
    await new Promise((r) => setImmediate(r));
    expect(EmailService.sendAdminSecurityAlert).toHaveBeenCalledWith(expect.any(Array), 'New admin sign-in', expect.any(Array));
  });

  it('failed attempts on an admin account are audit-logged', async () => {
    await loginWith('000000');
    expect(db.auditLogs.some((l) => l.action === 'ADMIN_LOGIN_FAILED')).toBe(true);
  });

  it('resetting the admin password signs out existing sessions', async () => {
    const token = (await loginWith(freshCode())).body.token;
    const before = await request(app).get('/api/admin/users').set('Authorization', `Bearer ${token}`);
    expect(before.status).toBe(200);

    db.users[0].password = bcrypt.hashSync('a-brand-new-password', 4);
    const after = await request(app).get('/api/admin/users').set('Authorization', `Bearer ${token}`);
    expect(after.status).toBe(401);
  });

  it('production without ADMIN_TOTP_SECRET refuses admin login (fail closed)', async () => {
    const prev = { NODE_ENV: process.env.NODE_ENV, ADMIN_TOTP_SECRET: process.env.ADMIN_TOTP_SECRET };
    process.env.NODE_ENV = 'production';
    delete process.env.ADMIN_TOTP_SECRET;
    try {
      let prodApp: any;
      jest.isolateModules(() => {
        prodApp = require('../src/app').default;
        // The isolated registry has its own fake database: seed the admin there.
        require('./helpers/fake-prisma').addUser({ email: 'ops@example.com', role: 'ADMIN', password: bcrypt.hashSync(PASSWORD, 4) });
      });
      const res = await request(prodApp).post('/api/auth/admin').send({ email: 'ops@example.com', password: PASSWORD });
      expect(res.status).toBe(503);
      expect(res.body.token).toBeUndefined();
    } finally {
      process.env.NODE_ENV = prev.NODE_ENV;
      process.env.ADMIN_TOTP_SECRET = prev.ADMIN_TOTP_SECRET;
    }
  });
});

describe('Payment UPI setting', () => {
  let token: string;
  beforeEach(async () => {
    token = (await loginWith(freshCode())).body.token;
  });

  const save = (body: object) =>
    request(app).post('/api/admin/settings/payment').set('Authorization', `Bearer ${token}`).send(body);

  it('checkout gets the built-in default until an admin sets one', async () => {
    const res = await request(app).get('/api/payment-settings');
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ upiId: 'aceiiit@upi', payeeName: 'AceIIIT' });
    expect(res.headers['cache-control']).toBe('no-store');
  });

  it('a valid admin session alone cannot change the UPI ID', async () => {
    const noPassword = await save({ upiId: 'thief@ybl', payeeName: 'Thief' });
    expect(noPassword.status).toBe(400);
    const wrongPassword = await save({ upiId: 'thief@ybl', payeeName: 'Thief', password: 'guess', totp: freshCode() });
    expect(wrongPassword.status).toBe(401);
    const noCode = await save({ upiId: 'thief@ybl', payeeName: 'Thief', password: PASSWORD });
    expect(noCode.status).toBe(401);
    expect((await request(app).get('/api/payment-settings')).body.upiId).toBe('aceiiit@upi');
    expect(db.auditLogs.some((l) => l.action === 'PAYMENT_SETTINGS_CHANGE_DENIED')).toBe(true);
  });

  it('rejects malformed UPI IDs and payee names', async () => {
    for (const upiId of ['no-at-sign', 'a@b', 'x@1bank', '<script>@ybl', 'name@ok axis']) {
      const res = await save({ upiId, payeeName: 'AceIIIT', password: PASSWORD, totp: freshCode() });
      expect(res.status).toBe(400);
    }
    const badName = await save({ upiId: 'good@ybl', payeeName: '<img onerror=x>', password: PASSWORD, totp: freshCode() });
    expect(badName.status).toBe(400);
  });

  it('password + 2FA changes it: checkout sees it at once, audit + alert recorded', async () => {
    const res = await save({ upiId: 'aceiiit.pay@okaxis', payeeName: 'AceIIIT Pvt', password: PASSWORD, totp: freshCode() });
    expect(res.status).toBe(200);

    const pub = await request(app).get('/api/payment-settings');
    expect(pub.body).toEqual({ upiId: 'aceiiit.pay@okaxis', payeeName: 'AceIIIT Pvt' });

    const log = db.auditLogs.find((l) => l.action === 'CHANGE_PAYMENT_UPI');
    expect(log).toBeDefined();
    expect(log!.previousState).toContain('aceiiit@upi');
    expect(log!.newState).toContain('aceiiit.pay@okaxis');

    await new Promise((r) => setImmediate(r));
    expect(EmailService.sendAdminSecurityAlert).toHaveBeenCalledWith(expect.any(Array), 'Checkout UPI ID changed', expect.any(Array));
  });

  it('guest tokens cannot read or change payment settings', async () => {
    const { signAccessToken } = require('../src/middleware/auth.middleware');
    const student = addUser({ email: 'kid@example.com' });
    const guest = signAccessToken(student.id, 'guest');
    const read = await request(app).get('/api/admin/settings/payment').set('Authorization', `Bearer ${guest}`);
    const write = await request(app).post('/api/admin/settings/payment').set('Authorization', `Bearer ${guest}`)
      .send({ upiId: 'thief@ybl', payeeName: 'Thief', password: 'x' });
    expect(read.status).toBe(403);
    expect(write.status).toBe(403);
  });
});

describe('Admin page headers', () => {
  it('the admin page is served with a strict CSP and anti-framing headers', async () => {
    const res = await request(app).get(`/${parseConfig(process.env).ADMIN_PORTAL_PATH}`);
    // sendFile refuses paths under dot-directories (e.g. a checkout inside a hidden folder);
    // headers are set before that, so check them either way.
    expect(res.headers['content-security-policy']).toContain("script-src 'self'");
    expect(res.headers['content-security-policy']).toContain("frame-ancestors 'none'");
    expect(res.headers['x-frame-options']).toBe('DENY');
    expect(res.headers['cache-control']).toBe('no-store');
  });

  it('admin.html has no inline script or inline event handlers', () => {
    const fs = require('fs');
    const path = require('path');
    const html: string = fs.readFileSync(path.resolve(__dirname, '../../admin.html'), 'utf8');
    expect(html).not.toMatch(/<script(?![^>]*\bsrc=)[^>]*>/i);
    expect(html).not.toMatch(/\son[a-z]+\s*=/i);
  });

  it('vercel.json applies the same CSP to /admin in production', () => {
    const vercel = require('../../vercel.json');
    const { ADMIN_PAGE_HEADERS } = require('../src/static');
    const rule = vercel.headers.find((h: any) => h.source === '/admin');
    const csp = rule.headers.find((h: any) => h.key === 'Content-Security-Policy').value;
    expect(csp).toBe(ADMIN_PAGE_HEADERS['Content-Security-Policy']);
  });

  it('vercel.json gives /admin/ (trailing slash) the same security headers as /admin', () => {
    const vercel = require('../../vercel.json');
    const admin = vercel.headers.find((h: any) => h.source === '/admin');
    const slash = vercel.headers.find((h: any) => h.source === '/admin/');
    expect(slash).toBeDefined();
    expect(slash.headers).toEqual(admin.headers);
  });

  it('vercel.json runs the API in Tokyo (hnd1), next to the Supabase database', () => {
    expect(require('../../vercel.json').regions).toEqual(['hnd1']);
  });
});

describe('Cross-instance 2FA replay', () => {
  it('a code used on one server instance is refused on another', async () => {
    const code = freshCode();
    expect((await loginWith(code)).status).toBe(200);
    expect(db.settings.some((s) => s.key === 'security.adminTotpLastStep')).toBe(true);

    // A second instance has its own memory but shares the database
    // (db.ts keeps one Prisma client on globalThis outside production).
    let otherApp: any;
    jest.isolateModules(() => {
      otherApp = require('../src/app').default;
    });
    const replay = await request(otherApp).post('/api/auth/admin').send({ email: 'ops@example.com', password: PASSWORD, totp: code });
    expect(replay.status).toBe(401);
  });
});

describe('Admin dashboard endpoint', () => {
  it('returns every list, server-side totals and payment settings in one response', async () => {
    const token = (await loginWith(freshCode())).body.token;
    const student = addUser({ email: 'payer@example.com' });
    db.orders.push({ id: 'o1', userId: student.id, orderNumber: 'ACE-1' });
    db.payments.push(
      { id: 'p1', orderId: 'o1', status: 'PENDING_VERIFICATION', amount: 699 },
      { id: 'p2', orderId: 'o1', status: 'VERIFIED', amount: 1000 },
      { id: 'p3', orderId: 'o1', status: 'VERIFIED', amount: 500 },
    );
    const res = await request(app).get('/api/admin/dashboard').set('Authorization', `Bearer ${token}`);
    expect(res.status).toBe(200);
    expect(res.headers['cache-control']).toBe('no-store');
    expect(res.body.payments).toHaveLength(3);
    expect(Array.isArray(res.body.users)).toBe(true);
    expect(Array.isArray(res.body.coupons)).toBe(true);
    expect(Array.isArray(res.body.auditLogs)).toBe(true);
    expect(Array.isArray(res.body.products)).toBe(true);
    expect(res.body.stats).toEqual({ pending: 1, totalPayments: 3, verifiedRevenue: 1500, students: 1 });
    expect(res.body.paymentSettings.upiId).toBe('aceiiit@upi');
    expect(res.text).not.toContain('$2b$');
  });

  it('is admin-only', async () => {
    const { signAccessToken } = require('../src/middleware/auth.middleware');
    const student = addUser({ email: 'kid2@example.com' });
    const res = await request(app).get('/api/admin/dashboard').set('Authorization', `Bearer ${signAccessToken(student.id, 'guest')}`);
    expect(res.status).toBe(403);
    expect((await request(app).get('/api/admin/dashboard')).status).toBe(401);
  });
});

describe('Checkout OTP guessing', () => {
  it('allows at most 5 guesses per emailed code, then requires a new code', async () => {
    const { addOtp } = require('./helpers/fake-prisma');
    addOtp('guess@example.com', '424242');
    const guess = (otp: string) => request(app).post('/api/auth/guest').send({ email: 'guess@example.com', otp });
    for (let i = 0; i < 5; i++) expect((await guess(String(100000 + i))).status).toBe(400);
    const blocked = await guess('424242'); // the right code, but too late
    expect(blocked.status).toBe(429);
    expect(db.otps.some((o) => o.email === 'guess@example.com')).toBe(false);
  });

  it('the right code within the limit still works', async () => {
    const { addOtp } = require('./helpers/fake-prisma');
    addOtp('ok@example.com', '515151');
    await request(app).post('/api/auth/guest').send({ email: 'ok@example.com', otp: '000000' });
    const res = await request(app).post('/api/auth/guest').send({ email: 'ok@example.com', otp: '515151' });
    expect(res.status).toBe(200);
    expect(typeof res.body.token).toBe('string');
  });
});
