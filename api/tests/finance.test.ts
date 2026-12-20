/**
 * Finance ledger (admin "Finance" tab): pure maths, legacy import, diff and sales grouping.
 * Expected figures are worked by hand from the old sheet's default data (data.js DEFAULT_SHEET).
 */
import {
  normalizeLedger, computeSheet, payoutPlan, checkSheet, diffLedgers, aggregateSales, runway, gstMeter, money, salesPeriod, periodOverlaps,
} from '../src/finance/ledger';

const legacy = {
  currentYear: '2026',
  years: {
    '2026': {
      meta: { editHistory: [{ by: 'Arco', section: 'streams', field: 'qty', at: '2026-05-01T10:00:00Z', previousValue: 17, newValue: 18 }] },
      people: [{ id: 'p1', name: 'Priyanshu' }, { id: 'p2', name: 'Uman' }, { id: 'p3', name: 'Arco' }],
      streams: [
        { id: 's1', name: 'Class + Notes', price: 1499, qty: 16, shares: { p1: 50, p2: 35, p3: 15 } },
        { id: 's2', name: 'Only Notes', price: 499, qty: 3, shares: { p1: 50, p2: 35, p3: 15 } },
        { id: 's3', name: 'Mock Test', price: 599, qty: 18, shares: { p1: 20, p2: 20, p3: 60 } },
      ],
      discounts: [{ id: 'd1', item: 'Class + Notes', list: 1499, discount: 142.18 }],
      expenses: [
        { id: 'e1', name: 'Biryani party', amount: 673, by: 'p3', done: true, notes: 'Done' },
        { id: 'e2', name: 'Domain', amount: 116.82, by: 'Arco', done: true, notes: 'Done' },
      ],
      withdrawals: [{ id: 'w1', date: '2026-03-29', amount: 2000, by: 'p1' }, { id: 'w2', date: '2026-04-30', amount: 4000, by: 'p1' }],
    },
  },
};

describe('finance ledger', () => {
  const ledger = normalizeLedger(legacy);
  const sheet = ledger.years['2026'];
  const s = computeSheet(sheet);

  it('imports the old sheet document, name-based payer and per-year history', () => {
    expect(ledger.currentYear).toBe('2026');
    expect(sheet.expenses[1].by).toBe('p3');
    expect(sheet.expenses[0].paidFrom).toBe('pool');
    expect(ledger.history[0]).toMatchObject({ by: 'Arco', year: '2026', previousValue: '17', newValue: '18' });
  });

  it('keeps the old sheet maths exactly (calculation update 6.3)', () => {
    expect(s.gross).toBe(36263);
    expect(s.expenses).toBe(789.82);
    expect(s.equalExpenseShare).toBe(263.27);
    expect(s.people.map(p => p.grossShare)).toEqual([14896.9, 11074.75, 10291.35]);
    expect(s.people.map(p => p.share)).toEqual([14633.63, 10811.48, 10028.08]);
    expect(s.people.map(p => p.net)).toEqual([8633.63, 10811.48, 10028.08]);
    expect(s.cashInPool).toBe(29473.18);
    expect(s.unallocated).toBe(0);
    // Every rupee is accounted for: partner balances add up to the pool (to the paisa).
    expect(Math.abs(s.people.reduce((a, p) => a + p.net, 0) - s.cashInPool)).toBeLessThan(0.02);
  });

  it('credits a partner who paid an expense personally and keeps the pool unchanged by it', () => {
    const l = normalizeLedger(legacy);
    l.years['2026'].expenses[1].paidFrom = 'personal';
    const t = computeSheet(l.years['2026']);
    expect(t.people[2].reimbursable).toBe(116.82);
    expect(t.people[2].net).toBe(10144.9);
    expect(t.cashInPool).toBe(29590);
    expect(Math.abs(t.people.reduce((a, p) => a + p.net, 0) - t.cashInPool)).toBeLessThan(0.02);
  });

  it('plans payouts and scales them down when the pool is short', () => {
    const plan = payoutPlan(s);
    expect(plan.covered).toBe(true);
    expect(plan.payouts.map(p => p.amount)).toEqual([8633.63, 10811.48, 10028.08]);
    const short = payoutPlan({ ...s, cashInPool: 100, people: s.people.map(p => ({ ...p, net: 100 })) });
    expect(short.covered).toBe(false);
    expect(short.payouts.reduce((a, p) => a + Math.round(p.amount * 100), 0)).toBe(10000);
  });

  it('flags splits that do not add to 100% and overdrawn partners', () => {
    const l = normalizeLedger(legacy);
    l.years['2026'].streams[0].shares.p3 = 10;
    l.years['2026'].withdrawals.push({ id: 'w3', date: '', amount: 20000, by: 'p1', note: '' });
    const sh = l.years['2026'];
    const msgs = checkSheet(sh, computeSheet(sh)).map(c => c.message).join('\n');
    expect(msgs).toMatch(/splits 95% instead of 100%/);
    expect(msgs).toMatch(/not assigned to anyone/);
    expect(msgs).toMatch(/Priyanshu has withdrawn/);
    expect(msgs).toMatch(/withdrawal has no date/);
  });

  it('flags a withdrawal or expense entered twice, but not different amounts on one day', () => {
    const l = normalizeLedger(legacy);
    const sh = l.years['2026'];
    const msgs = () => checkSheet(sh, computeSheet(sh)).map(c => c.message).join('\n');
    sh.withdrawals.push({ id: 'w9', date: '2026-04-30', amount: 1000, by: 'p1', note: '' });
    expect(msgs()).not.toMatch(/Entered twice/);
    sh.withdrawals.push({ id: 'w10', date: '2026-04-30', amount: 4000, by: 'p1', note: '' });
    expect(msgs()).toMatch(/Priyanshu has 2 withdrawals of Rs 4000 on 2026-04-30/);
    sh.expenses.push({ ...sh.expenses[1], id: 'e9' });
    expect(msgs()).toMatch(/Expense "domain" of Rs 116.82 appears 2 times/);
  });

  it('cleans junk input', () => {
    expect(money('₹1,499.005')).toBe(1499.01);
    expect(money('abc')).toBe(0);
    const l = normalizeLedger({ years: { '2026': { people: [{ id: '<x>', name: 'A' }], streams: [{ price: 'NaN', qty: -4, shares: { bad: 900 } }] }, nope: {} } });
    expect(Object.keys(l.years)).toEqual(['2026']);
    expect(l.years['2026'].people[0].id).toMatch(/^p_/);
    expect(l.years['2026'].streams[0]).toMatchObject({ price: 0, qty: 0 });
  });

  it('diffs field by field with person names, adds and deletes', () => {
    const after = normalizeLedger(legacy);
    after.years['2026'].streams[2].qty = 19;
    after.years['2026'].withdrawals.pop();
    after.years['2026'].expenses[0].by = 'p1';
    const d = diffLedgers(ledger, after);
    expect(d).toEqual(expect.arrayContaining([
      expect.objectContaining({ section: 'streams', field: 'qty', previousValue: '18', newValue: '19', actionType: 'edit' }),
      expect.objectContaining({ section: 'expenses', field: 'by', previousValue: 'Arco', newValue: 'Priyanshu' }),
      expect.objectContaining({ section: 'withdrawals', actionType: 'delete' }),
    ]));
    expect(diffLedgers(ledger, normalizeLedger(legacy))).toEqual([]);
  });

  it('groups verified sales by product and IST month, splitting coupon discounts by line value', () => {
    const r = aggregateSales([
      { orderId: 'o1', productCode: 'CLASS_NOTES', productName: 'Class + Notes', unitPrice: 1499, quantity: 1, orderSubtotal: 2098, orderDiscount: 200, paidAmount: 1898, verifiedAt: new Date('2026-03-31T20:00:00Z') },
      { orderId: 'o1', productCode: 'MOCK_SERIES', productName: 'Paid Mock Series', unitPrice: 599, quantity: 1, orderSubtotal: 2098, orderDiscount: 200, paidAmount: 1898, verifiedAt: new Date('2026-03-31T20:00:00Z') },
      { orderId: 'o2', productCode: 'MOCK_SERIES', productName: 'Paid Mock Series', unitPrice: 599, quantity: 1, orderSubtotal: 599, orderDiscount: 0, paidAmount: 599, verifiedAt: new Date('2025-12-31T10:00:00Z') },
    ], '2026');
    expect(r.totals).toEqual({ qty: 2, listValue: 2098, discount: 200, collected: 1898, orders: 1 });
    expect(r.products.find(p => p.productCode === 'CLASS_NOTES')).toMatchObject({ discount: 142.9, collected: 1356.1 });
    // 31 Mar 20:00 UTC is 1 Apr in India.
    expect(r.months.find(m => m.month === '2026-04')!.collected).toBe(1898);
  });

  it('counts sales by the workspace period, not the calendar year (UGEE 2027 batch sold from Jul 2026)', () => {
    const line = (id: string, iso: string) => ({ orderId: id, productCode: 'MOCK_SERIES', productName: 'Paid Mock Series', unitPrice: 599, quantity: 1, orderSubtotal: 599, orderDiscount: 0, paidAmount: 599, verifiedAt: new Date(iso) });
    const lines = [
      line('a', '2026-06-30T18:29:00Z'), // 30 Jun 23:59 IST: still the 2026 batch
      line('b', '2026-06-30T18:31:00Z'), // 1 Jul 00:01 IST: first day of 2027
      line('c', '2026-12-20T10:00:00Z'), // December 2026 sale
      line('d', '2027-06-30T18:31:00Z'), // 1 Jul 2027 IST: next batch
    ];
    const r = aggregateSales(lines, '2027', { from: '2026-07-01', to: '2027-06-30' });
    expect(r.totals.orders).toBe(2);
    expect(r.months.map(m => m.month)).toEqual(['2026-07', '2026-08', '2026-09', '2026-10', '2026-11', '2026-12', '2027-01', '2027-02', '2027-03', '2027-04', '2027-05', '2027-06']);
    expect(r.months.find(m => m.month === '2026-12')!.qty).toBe(1);
    expect(aggregateSales(lines, '2027').totals.orders).toBe(1); // calendar 2027 would miss b and c, and take d
  });

  it('keeps a valid period, rejects a reversed one, logs changes and finds overlaps', () => {
    const l = normalizeLedger({ years: { '2026': { people: [], period: { from: '2026-01-01', to: '2026-06-30' } }, '2027': { people: [], period: { from: '2027-06-30', to: '2026-07-01' } } } });
    expect(l.years['2026'].period).toEqual({ from: '2026-01-01', to: '2026-06-30' });
    expect(l.years['2027'].period).toEqual({ from: '', to: '' });
    expect(salesPeriod('2027', l.years['2027'])).toEqual({ from: '2027-01-01', to: '2027-12-31' });
    expect(periodOverlaps(l)).toEqual([]);
    const after = JSON.parse(JSON.stringify(l)); after.years['2027'].period = { from: '2026-06-01', to: '2027-06-30' };
    expect(periodOverlaps(normalizeLedger(after))).toEqual([['2026', '2027']]);
    expect(diffLedgers(l, normalizeLedger(after))).toEqual([expect.objectContaining({ field: 'period', previousValue: 'calendar 2027', newValue: '2026-06-01 to 2027-06-30' })]);
  });

  it('works out runway from the last 3 months and the GST meter', () => {
    const l = normalizeLedger(legacy);
    l.years['2026'].expenses = [{ id: 'x', name: 'Ads', amount: 3000, by: 'p1', done: true, notes: '', date: '2026-11-10', category: '', paidFrom: 'pool' }];
    const sh = l.years['2026'];
    const r = runway(sh, computeSheet(sh), new Date('2026-12-20T00:00:00Z'));
    expect(r.monthlyBurn).toBe(1000);
    expect(r.months).toBe(27.3);
    expect(gstMeter(1700000)).toMatchObject({ used: 85, alert: true });
  });
});

describe('browser maths (js/finance-core.js) matches the server', () => {
  // eslint-disable-next-line @typescript-eslint/no-var-requires
  const fs = require('fs'); const vm = require('vm'); const path = require('path');
  const ctx: any = {};
  vm.runInNewContext(fs.readFileSync(path.join(__dirname, '../../js/finance-core.js'), 'utf8'), { globalThis: ctx });
  const core = ctx.AceFinanceCore;

  it('gives identical results on random ledgers', () => {
    let seed = 7;
    const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
    for (let n = 0; n < 200; n++) {
      const people = Array.from({ length: 1 + Math.floor(rnd() * 4) }, (_, i) => ({ id: 'p' + i, name: 'P' + i }));
      const pick = () => people[Math.floor(rnd() * people.length)].id;
      const raw = {
        years: { '2026': {
          people,
          streams: Array.from({ length: Math.floor(rnd() * 5) }, (_, i) => ({ id: 's' + i, name: 'S' + (i % 3), price: Math.round(rnd() * 200000) / 100, qty: Math.floor(rnd() * 40), shares: Object.fromEntries(people.map(p => [p.id, Math.round(rnd() * 6000) / 100])) })),
          expenses: Array.from({ length: Math.floor(rnd() * 5) }, (_, i) => ({ id: 'e' + i, name: 'E', amount: Math.round(rnd() * 500000) / 100, by: pick(), done: rnd() > 0.3, date: rnd() > 0.5 ? '2026-1' + Math.floor(rnd() * 2) + '-05' : '', paidFrom: rnd() > 0.6 ? 'personal' : 'pool' })),
          withdrawals: Array.from({ length: Math.floor(rnd() * 5) }, (_, i) => ({ id: 'w' + i, date: rnd() > 0.2 ? '2026-04-01' : '', amount: Math.round(rnd() * 1000000) / 100, by: pick() })),
          discounts: [{ id: 'd', item: 'x', list: 1499, discount: 142.18 }],
          budget: { monthlyBurn: 1200, reserve: 500 },
        } },
      };
      const sheet = normalizeLedger(raw).years['2026'];
      const plain = JSON.parse(JSON.stringify(sheet));
      const a = computeSheet(sheet); const b = core.computeSheet(plain);
      expect(JSON.parse(JSON.stringify(b))).toEqual(a);
      expect(JSON.parse(JSON.stringify(core.payoutPlan(b)))).toEqual(payoutPlan(a));
      expect(JSON.parse(JSON.stringify(core.checkSheet(plain, b)))).toEqual(checkSheet(sheet, a));
      const today = new Date('2026-12-20T00:00:00Z');
      expect(JSON.parse(JSON.stringify(core.runway(plain, b, today)))).toEqual(runway(sheet, a, today));
    }
  });
});
