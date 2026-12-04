/**
 * GET /api/coupons/:code is public, so it is rate limited per IP to stop code guessing.
 * Uses a low limit so the test is fast; production defaults to 30 per minute per IP.
 */
jest.mock('@prisma/client', () => {
  const { fakePrisma } = require('./helpers/fake-prisma');
  return { PrismaClient: jest.fn(() => fakePrisma) };
});

process.env.COUPON_LOOKUP_LIMIT_PER_MIN = '3';

import request from 'supertest';

describe('Coupon lookup rate limiting', () => {
  it('answers normally up to the limit, then 429 with the usual error shape', async () => {
    const app = require('../src/app').default;
    const { db } = require('./helpers/fake-prisma');
    db.coupons.push({ id: 'c1', code: 'SAVE10', discountType: 'PERCENTAGE', discountValue: 10, status: 'ACTIVE', productRestriction: null });

    const ok = await request(app).get('/api/coupons/save10');
    expect(ok.status).toBe(200);
    expect(ok.body).toEqual({ code: 'SAVE10', type: 'PERCENTAGE', value: 10, productRestriction: null });
    expect((await request(app).get('/api/coupons/WRONG1')).status).toBe(404);
    expect((await request(app).get('/api/coupons/WRONG2')).status).toBe(404);

    const blocked = await request(app).get('/api/coupons/SAVE10');
    expect(blocked.status).toBe(429);
    expect(blocked.body).toEqual({ error: 'Too many requests, please try again later' });

    // Other routes are not affected by this limiter.
    expect((await request(app).get('/api/payment-settings')).status).toBe(200);
  }, 30000); // the app is compiled inside the test on a cold cache
});
