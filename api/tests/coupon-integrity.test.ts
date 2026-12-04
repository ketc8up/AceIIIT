/**
 * Coupon limits: atomic total-use limit, optional per-student limit, optional end date,
 * and the admin API that sets them. Existing coupons (no limits) behave as before.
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

import bcrypt from 'bcrypt';
import crypto from 'crypto';
import request from 'supertest';
import app from '../src/app';
import { CommerceService } from '../src/services/commerce.service';
import { signAccessToken } from '../src/middleware/auth.middleware';
import { db, resetDb, addUser } from './helpers/fake-prisma';

const ITEMS = [{ productId: 'mock', quantity: 1 }];

function addCoupon(data: Record<string, any> = {}) {
  const row = {
    id: crypto.randomUUID(),
    code: 'SAVE10',
    discountType: 'PERCENTAGE',
    discountValue: 10,
    status: 'ACTIVE',
    startDate: null,
    endDate: null,
    usageLimit: null,
    perUserLimit: null,
    productRestriction: null,
    createdAt: new Date(),
    updatedAt: new Date(),
    ...data,
  };
  db.coupons.push(row);
  return row;
}

const student = (n = 1) => addUser({ email: `s${n}-${crypto.randomUUID()}@example.com` });
const order = (userId: string, code = 'SAVE10') => CommerceService.createOrder(userId, ITEMS, code);
const pay = (orderId: string, status = 'PENDING_VERIFICATION') =>
  db.payments.push({ id: crypto.randomUUID(), orderId, status, amount: 539, utr: null });

beforeEach(() => {
  resetDb();
  db.products.push({ id: 'mock', code: 'mock', name: 'Paid Mock Series', price: 599, status: 'ACTIVE' });
});

describe('Total usage limit', () => {
  it('sequential orders: same outcomes as before (limit 2: two succeed, the third is refused)', async () => {
    addCoupon({ usageLimit: 2 });
    const a = await order(student(1).id);
    expect(a.discount).toBe(60);
    expect(a.total).toBe(539);
    await order(student(2).id);
    await expect(order(student(3).id)).rejects.toThrow('Coupon usage limit reached');
    expect(db.redemptions).toHaveLength(2);
  });

  it('parallel orders cannot exceed the limit', async () => {
    addCoupon({ usageLimit: 2 });
    const results = await Promise.allSettled(Array.from({ length: 6 }, (_, i) => order(student(i).id)));
    const ok = results.filter((r) => r.status === 'fulfilled');
    const refused = results.filter((r) => r.status === 'rejected') as PromiseRejectedResult[];
    expect(ok).toHaveLength(2);
    expect(refused).toHaveLength(4);
    refused.forEach((r) => expect(r.reason.message).toBe('Coupon usage limit reached'));
    expect(db.redemptions).toHaveLength(2);
  });

  it('a coupon without limits is unaffected (many parallel orders all succeed)', async () => {
    const coupon = addCoupon();
    const before = coupon.updatedAt;
    const results = await Promise.allSettled(Array.from({ length: 5 }, (_, i) => order(student(i).id)));
    expect(results.every((r) => r.status === 'fulfilled')).toBe(true);
    expect(db.redemptions).toHaveLength(5);
    expect(db.coupons[0].updatedAt).toBe(before); // no row lock taken
  });

  it('a coupon deactivated while the order is being placed is refused', async () => {
    const coupon = addCoupon({ usageLimit: 5 });
    const userId = student().id;
    const realTx = (require('./helpers/fake-prisma').fakePrisma as any).$transaction;
    const fake = require('./helpers/fake-prisma').fakePrisma as any;
    fake.$transaction = async (fn: any) => {
      coupon.status = 'INACTIVE';
      return realTx(fn);
    };
    try {
      await expect(order(userId)).rejects.toThrow('Invalid or inactive coupon');
    } finally {
      fake.$transaction = realTx;
    }
    expect(db.redemptions).toHaveLength(0);
  });
});

describe('Per-student limit', () => {
  it('null (all existing coupons): the same student can use it repeatedly', async () => {
    addCoupon();
    const userId = student().id;
    for (let i = 0; i < 3; i++) pay((await order(userId)).id);
    expect(db.redemptions).toHaveLength(3);
  });

  it('limit 1: retrying after an order whose payment never went through still works', async () => {
    addCoupon({ perUserLimit: 1 });
    const userId = student().id;
    await order(userId); // e.g. payment submit failed
    const retry = await order(userId);
    pay(retry.id);
    await expect(order(userId)).rejects.toThrow('You have already used this coupon');
    // Another student is not affected.
    await expect(order(student(2).id)).resolves.toBeTruthy();
  });

  it('a verified payment counts; a rejected or cancelled one does not', async () => {
    addCoupon({ perUserLimit: 1 });
    const userId = student().id;
    pay((await order(userId)).id, 'REJECTED');
    pay((await order(userId)).id, 'CANCELLED');
    pay((await order(userId)).id, 'VERIFIED');
    await expect(order(userId)).rejects.toThrow('You have already used this coupon');
  });

  it('limit 2 allows two paid orders', async () => {
    addCoupon({ perUserLimit: 2 });
    const userId = student().id;
    pay((await order(userId)).id);
    pay((await order(userId)).id);
    await expect(order(userId)).rejects.toThrow('You have already used this coupon');
  });
});

describe('End date', () => {
  it('works until the end date and is refused after it', async () => {
    addCoupon({ code: 'LIVE', endDate: new Date(Date.now() + 60_000) });
    addCoupon({ code: 'OLD', endDate: new Date(Date.now() - 60_000) });
    await expect(order(student().id, 'LIVE')).resolves.toBeTruthy();
    await expect(order(student().id, 'OLD')).rejects.toThrow('Coupon has expired');
  });
});

describe('Public coupon lookup response is unchanged', () => {
  it('returns the same fields for a coupon with limits', async () => {
    addCoupon({ usageLimit: 5, perUserLimit: 1, endDate: new Date(Date.now() + 86_400_000) });
    const res = await request(app).get('/api/coupons/save10');
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ code: 'SAVE10', type: 'PERCENTAGE', value: 10, productRestriction: null });
    expect((await request(app).get('/api/coupons/NOPE')).status).toBe(404);
  });
});

describe('Admin coupon API', () => {
  let token: string;
  beforeEach(() => {
    const admin = addUser({ email: 'ops@example.com', role: 'ADMIN', password: bcrypt.hashSync('pw', 4) });
    token = signAccessToken(admin.id, 'admin', admin.password);
  });
  const create = (body: object) => request(app).post('/api/admin/coupons').set('Authorization', `Bearer ${token}`).send(body);

  it('the existing create request (no new fields) works and sets no limits', async () => {
    const res = await create({ code: 'save10', discountType: 'PERCENTAGE', discountValue: '10', productRestriction: '' });
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ code: 'SAVE10', usageLimit: null, perUserLimit: null, endDate: null, status: 'ACTIVE' });
  });

  it('the panel form with the new fields left empty sets no limits', async () => {
    const res = await create({ code: 'EMPTY', discountType: 'FLAT', discountValue: '50', productRestriction: '', usageLimit: '', perUserLimit: '', endDate: '' });
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ usageLimit: null, perUserLimit: null, endDate: null });
  });

  it('sets usage limit, per-student limit and end date (end of that day, India time)', async () => {
    const res = await create({ code: 'LIMITED', discountType: 'FLAT', discountValue: 50, usageLimit: '100', perUserLimit: '1', endDate: '2099-12-31' });
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ usageLimit: 100, perUserLimit: 1 });
    expect(new Date(res.body.endDate).toISOString()).toBe('2099-12-31T18:29:59.999Z');
  });

  it.each([
    [{ usageLimit: '0' }, 'Total uses must be at least 1'],
    [{ usageLimit: '2.5' }, 'Total uses must be a whole number'],
    [{ perUserLimit: '-1' }, 'Uses per student must be at least 1'],
    [{ perUserLimit: 'abc' }, 'Uses per student must be a number'],
    [{ endDate: '31/12/2099' }, 'End date must be a date like 2026-12-31'],
    [{ endDate: '2000-01-01' }, 'End date must be a valid date, today or later'],
  ])('rejects %j with a clear message', async (extra, message) => {
    const res = await create({ code: 'BAD', discountType: 'FLAT', discountValue: 50, ...extra });
    expect(res.status).toBe(400);
    expect(res.body.error).toBe(message);
    expect(db.coupons).toHaveLength(0);
  });

  it('the dashboard includes how many times each coupon was redeemed', async () => {
    const c = addCoupon({ usageLimit: 10 });
    db.redemptions.push({ id: 'r1', couponId: c.id, userId: 'u', orderId: 'o' });
    const res = await request(app).get('/api/admin/dashboard').set('Authorization', `Bearer ${token}`);
    expect(res.status).toBe(200);
    expect(res.body.coupons[0]).toMatchObject({ code: 'SAVE10', usageLimit: 10, _count: { redemptions: 1 } });
  });
});
