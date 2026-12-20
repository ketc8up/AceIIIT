/**
 * Finance ledger (admin "Finance" tab): pure maths, legacy import, diff and sales grouping.
 * Expected figures are worked by hand from the old sheet's default data (data.js DEFAULT_SHEET).
 */
import {
  normalizeLedger, computeSheet, payoutPlan, checkSheet, diffLedgers, aggregateSales, runway, gstMeter, money, ownerOf, ownedRanges, displayRange, activeYear,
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

  it('sends payments to the workspace that was active on the day they were verified', () => {
    const l = normalizeLedger({ years: { '2026': { people: [] }, '2027': { people: [] } },
      active: [{ year: '2027', from: '2026-12-21' }, { year: 'nope', from: '2026-01-01' }, { year: '2027', from: 'bad' }] });
    expect(l.active).toEqual([{ year: '2027', from: '2026-12-21' }]);
    expect(ownerOf('2026-12-20', l.active)).toBe('2026');
    expect(ownerOf('2026-12-21', l.active)).toBe('2027');
    expect(ownerOf('2028-03-01', l.active)).toBe('2027'); // stays until another workspace is made active
    expect(activeYear(l.active, '2026-12-20')).toBeNull();
    expect(activeYear(l.active, '2026-12-21')).toBe('2027');
    expect(ownedRanges('2026', l.active)).toEqual([{ from: '2026-01-01', to: '2026-12-20' }]);
    expect(ownedRanges('2027', l.active)).toEqual([{ from: '2026-12-21', to: '' }]);
    expect(displayRange('2027', ownedRanges('2027', l.active), '2026-12-21')).toEqual({ from: '2026-12-21', to: '2027-11-30' });

    const line = (id: string, iso: string) => ({ orderId: id, productCode: 'MOCK_SERIES', productName: 'Paid Mock Series', unitPrice: 599, quantity: 1, orderSubtotal: 599, orderDiscount: 0, paidAmount: 599, verifiedAt: new Date(iso) });
    const lines = [line('a', '2026-12-20T18:29:00Z'), line('b', '2026-12-20T18:31:00Z'), line('c', '2027-02-01T10:00:00Z')]; // 23:59 IST 20 Dec, 00:01 IST 21 Dec
    const owns = (y: string) => (d: string) => ownerOf(d, l.active) === y;
    const r27 = aggregateSales(lines, '2027', displayRange('2027', ownedRanges('2027', l.active), '2026-12-21'), owns('2027'));
    const r26 = aggregateSales(lines, '2026', displayRange('2026', ownedRanges('2026', l.active), '2026-12-21'), owns('2026'));
    expect([r26.totals.orders, r27.totals.orders]).toEqual([1, 2]);
    expect(r27.months[0].month).toBe('2026-12');
  });

  it('keeps one activation per day, merges repeats and logs the switch', () => {
    const base = normalizeLedger({ years: { '2026': { people: [] }, '2027': { people: [] } } });
    const next = normalizeLedger({ ...base, active: [{ year: '2027', from: '2026-12-21' }, { year: '2027', from: '2027-01-05' }, { year: '2026', from: '2027-02-01' }, { year: '2027', from: '2027-02-01' }] });
    expect(next.active).toEqual([{ year: '2027', from: '2026-12-21' }]);
    expect(diffLedgers(base, next)).toEqual([expect.objectContaining({ field: 'active', details: 'Made 2027 the active workspace from 2026-12-21' })]);
    const deleted = normalizeLedger({ years: { '2026': { people: [] } }, active: next.active });
    expect(deleted.active).toEqual([]);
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
