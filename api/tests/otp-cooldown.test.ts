/**
 * OTP send abuse limits: a per-address cooldown and a 24-hour cap. A refused send must
 * never replace the code already emailed, and the normal checkout flows (send, verify,
 * Back and continue again, Resend after the wait) must keep working.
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

import request from 'supertest';
import app from '../src/app';
import { EmailService } from '../src/services/email.service';
import { db, resetDb, fakePrisma } from './helpers/fake-prisma';

const sendOtpEmail = EmailService.sendOtpEmail as jest.Mock;
const EMAIL = 'student@example.com';
const send = (email = EMAIL) => request(app).post('/api/auth/send-otp').send({ email });
const verify = (otp: string) =>
  request(app).post('/api/auth/guest').send({ email: EMAIL, firstName: 'Asha', lastName: 'Rao', phone: '9876543210', otp });
const otpRow = () => db.otps.find((o) => o.email === EMAIL)!;
// Pretend the current code was emailed `ms` earlier than it was.
const ageCode = (ms: number) => {
  otpRow().expiresAt = new Date(otpRow().expiresAt.getTime() - ms);
};

beforeEach(() => {
  resetDb();
  sendOtpEmail.mockClear();
});

describe('OTP send cooldown', () => {
  it('sends a code and lets the user verify it', async () => {
    const res = await send();
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ success: true });
    expect(sendOtpEmail).toHaveBeenCalledTimes(1);
    const code = sendOtpEmail.mock.calls[0][1];
    expect((await verify(code)).status).toBe(200);
  });

  it('a second request inside the cooldown succeeds without a new email and keeps the code', async () => {
    await send();
    const code = otpRow().code;
    const again = await send();
    expect(again.status).toBe(200);
    expect(again.body).toEqual({ success: true });
    expect(sendOtpEmail).toHaveBeenCalledTimes(1);
    expect(otpRow().code).toBe(code);
    // The emailed code still works (e.g. user went Back and pressed Continue again).
    expect((await verify(code)).status).toBe(200);
  });

  it('Resend after the 30-second wait sends a new code', async () => {
    await send();
    const first = otpRow().code;
    ageCode(31 * 1000);
    const res = await send();
    expect(res.status).toBe(200);
    expect(sendOtpEmail).toHaveBeenCalledTimes(2);
    const second = sendOtpEmail.mock.calls[1][1];
    expect(otpRow().code).toBe(second);
    if (second !== first) expect((await verify(first)).status).toBe(400);
    expect((await verify(second)).status).toBe(200);
  });

  it('after "Too many wrong codes" a new code can be requested at once', async () => {
    await send();
    const wrong = otpRow().code === '000000' ? '111111' : '000000';
    for (let i = 0; i < 5; i++) expect((await verify(wrong)).status).toBe(400);
    const locked = await verify(wrong);
    expect(locked.status).toBe(429);
    const res = await send();
    expect(res.status).toBe(200);
    expect(sendOtpEmail).toHaveBeenCalledTimes(2);
    expect((await verify(sendOtpEmail.mock.calls[1][1])).status).toBe(200);
  });

  it('treats the address case-insensitively', async () => {
    await send('Student@Example.com');
    await send('student@example.com');
    expect(sendOtpEmail).toHaveBeenCalledTimes(1);
  });

  it('rejects a non-string email with 400', async () => {
    const res = await request(app).post('/api/auth/send-otp').send({ email: ['a@b.co'] });
    expect(res.status).toBe(400);
  });
});

describe('OTP daily cap', () => {
  async function sendTenSpaced() {
    for (let i = 0; i < 10; i++) {
      if (db.otps.length) ageCode(31 * 1000);
      expect((await send()).status).toBe(200);
    }
    expect(sendOtpEmail).toHaveBeenCalledTimes(10);
  }

  it('over the cap with a usable code: success, no email, code unchanged', async () => {
    await sendTenSpaced();
    ageCode(31 * 1000);
    const code = otpRow().code;
    const res = await send();
    expect(res.status).toBe(200);
    expect(sendOtpEmail).toHaveBeenCalledTimes(10);
    expect(otpRow().code).toBe(code);
    expect((await verify(code)).status).toBe(200);
  });

  it('over the cap with no usable code: 429 with an error message, nothing replaced', async () => {
    await sendTenSpaced();
    ageCode(11 * 60 * 1000); // the last code has expired
    const before = { ...otpRow() };
    const res = await send();
    expect(res.status).toBe(429);
    expect(typeof res.body.error).toBe('string');
    expect(res.body.error).toMatch(/today/);
    expect(sendOtpEmail).toHaveBeenCalledTimes(10);
    expect(otpRow()).toEqual(before);
  });

  it('the cap is per address', async () => {
    await sendTenSpaced();
    db.otps = [];
    expect((await send('other@example.com')).status).toBe(200);
    expect(sendOtpEmail).toHaveBeenCalledTimes(11);
  });

  it('the cap resets after 24 hours', async () => {
    await sendTenSpaced();
    db.otps = [];
    db.otpSendLogs[0].windowStart = new Date(Date.now() - 24 * 60 * 60 * 1000 - 1000);
    expect((await send()).status).toBe(200);
    expect(sendOtpEmail).toHaveBeenCalledTimes(11);
    expect(db.otpSendLogs[0].count).toBe(1);
  });

  it('if the counter table is missing, sends still work (fail open)', async () => {
    const original = fakePrisma.otpSendLog;
    const missing = async () => { throw Object.assign(new Error('table does not exist'), { code: 'P2021' }); };
    fakePrisma.otpSendLog = { findUnique: missing, updateMany: missing, create: missing };
    const spy = jest.spyOn(console, 'error').mockImplementation(() => {});
    try {
      expect((await send()).status).toBe(200);
      expect(sendOtpEmail).toHaveBeenCalledTimes(1);
    } finally {
      fakePrisma.otpSendLog = original;
      spy.mockRestore();
    }
  });
});
