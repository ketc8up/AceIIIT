// Finance tab maths for the browser, so totals update on every keystroke without a request.
// Mirrors api/src/finance/ledger.ts (computeSheet, payoutPlan, checkSheet, runway) exactly;
// api/tests/finance.test.ts runs both on the same data and fails if they ever disagree.
// The server stays the source of truth: it recomputes and re-normalizes on every save.
'use strict';

(function (root) {
  const paise = r => Math.round(r * 100);
  const rupees = p => (Math.round(p) / 100) || 0; // never -0

  function computeSheet(sheet) {
    const people = sheet.people;
    const gs = {}, exp = {}, wd = {}, reimb = {};
    people.forEach(p => { gs[p.id] = 0; exp[p.id] = 0; wd[p.id] = 0; reimb[p.id] = 0; });

    let gross = 0, allocated = 0;
    const streams = sheet.streams.map(s => {
      const g = paise(s.price) * s.qty;
      gross += g;
      let shareTotal = 0;
      people.forEach(p => {
        const pc = Number(s.shares[p.id]) || 0;
        shareTotal += pc;
        const part = (g * pc) / 100;
        gs[p.id] += part;
        allocated += part;
      });
      return { id: s.id, name: s.name, gross: rupees(g), shareTotal: Math.round(shareTotal * 100) / 100 };
    });

    let expenses = 0, personal = 0;
    sheet.expenses.forEach(e => {
      const a = paise(e.amount); expenses += a;
      if (e.by in exp) exp[e.by] += a;
      if (e.paidFrom === 'personal') { personal += a; if (e.by in reimb) reimb[e.by] += a; }
    });
    let withdrawals = 0;
    sheet.withdrawals.forEach(w => { const a = paise(w.amount); withdrawals += a; if (w.by in wd) wd[w.by] += a; });
    const equal = people.length ? expenses / people.length : 0;
    let listValue = 0, discountGiven = 0;
    sheet.discounts.forEach(d => { listValue += paise(d.list); discountGiven += paise(d.discount); });

    return {
      gross: rupees(gross), expenses: rupees(expenses), personalExpenses: rupees(personal), distributable: rupees(gross - expenses),
      withdrawals: rupees(withdrawals), equalExpenseShare: rupees(equal), discountGiven: rupees(discountGiven), listValue: rupees(listValue),
      cashInPool: rupees(gross - (expenses - personal) - withdrawals), allocated: rupees(allocated), unallocated: rupees(gross - allocated),
      streams,
      people: people.map(p => {
        const share = gs[p.id] - equal;
        return {
          id: p.id, name: p.name, grossShare: rupees(gs[p.id]), equalExpenseShare: rupees(equal), share: rupees(share),
          expensePaid: rupees(exp[p.id]), reimbursable: rupees(reimb[p.id]), withdrawn: rupees(wd[p.id]), net: rupees(share + reimb[p.id] - wd[p.id]),
        };
      }),
    };
  }

  function payoutPlan(summary) {
    const returns = summary.people.filter(p => p.net < 0).map(p => ({ personId: p.id, name: p.name, amount: -p.net, kind: 'return' }));
    const owed = summary.people.filter(p => p.net > 0);
    const poolP = paise(summary.cashInPool) + returns.reduce((a, r) => a + paise(r.amount), 0);
    const owedP = owed.reduce((a, p) => a + paise(p.net), 0);
    const covered = owedP <= poolP + summary.people.length;
    let payouts;
    if (covered) {
      payouts = owed.map(p => ({ personId: p.id, name: p.name, amount: p.net, kind: 'pay' }));
    } else {
      const avail = Math.max(0, poolP);
      const parts = owed.map(p => Math.floor((paise(p.net) * avail) / owedP));
      const rest = avail - parts.reduce((a, b) => a + b, 0);
      if (parts.length) { const big = parts.indexOf(Math.max(...parts)); parts[big] += rest; }
      payouts = owed.map((p, i) => ({ personId: p.id, name: p.name, amount: rupees(parts[i]), kind: 'pay' }));
    }
    return { payouts: payouts.filter(p => p.amount > 0).concat(returns), pool: summary.cashInPool, covered };
  }

  function checkSheet(sheet, summary) {
    const out = [];
    if (!sheet.people.length) out.push({ level: 'error', section: 'people', message: 'No partners yet. Add at least one person before splitting revenue.' });
    summary.streams.forEach(s => {
      if (s.gross > 0 && Math.abs(s.shareTotal - 100) > 0.01)
        out.push({ level: 'error', section: 'streams', rowId: s.id, message: `"${s.name || 'Unnamed stream'}" splits ${s.shareTotal}% instead of 100%.` });
    });
    if (Math.abs(summary.unallocated) >= 0.01)
      out.push({ level: 'warn', section: 'streams', message: `Rs ${summary.unallocated.toFixed(2)} of revenue is not assigned to anyone.` });
    summary.people.filter(p => p.net < 0).forEach(p =>
      out.push({ level: 'warn', section: 'withdrawals', rowId: p.id, message: `${p.name} has withdrawn Rs ${(-p.net).toFixed(2)} more than their share.` }));
    if (summary.cashInPool < 0) out.push({ level: 'error', section: 'withdrawals', message: `Withdrawals and expenses exceed revenue by Rs ${(-summary.cashInPool).toFixed(2)}.` });
    sheet.expenses.filter(e => !e.done).forEach(e =>
      out.push({ level: 'info', section: 'expenses', rowId: e.id, message: `"${e.name || 'Unnamed expense'}" is still pending.` }));
    sheet.expenses.filter(e => e.amount <= 0).forEach(e => out.push({ level: 'warn', section: 'expenses', rowId: e.id, message: `"${e.name || 'Unnamed expense'}" has no amount.` }));
    sheet.withdrawals.filter(w => !w.date).forEach(w => out.push({ level: 'warn', section: 'withdrawals', rowId: w.id, message: 'A withdrawal has no date.' }));
    const names = new Map();
    sheet.streams.forEach(s => { const k = s.name.trim().toLowerCase(); if (k) names.set(k, (names.get(k) || 0) + 1); });
    names.forEach((n, k) => { if (n > 1) out.push({ level: 'warn', section: 'streams', message: `Stream "${k}" appears ${n} times.` }); });
    const dupKey = new Map();
    sheet.withdrawals.forEach(w => { if (w.amount > 0) { const k = `${w.by}|${w.date}|${w.amount}`; dupKey.set(k, (dupKey.get(k) || 0) + 1); } });
    dupKey.forEach((n, k) => { if (n > 1) { const [by, date, amt] = k.split('|'); const who = (sheet.people.find(p => p.id === by) || { name: 'Someone' }).name; out.push({ level: 'warn', section: 'withdrawals', message: `${who} has ${n} withdrawals of Rs ${amt} on ${date || 'no date'}. Entered twice?` }); } });
    const dupExp = new Map();
    sheet.expenses.forEach(e => { if (e.amount > 0) { const k = `${e.name.trim().toLowerCase()}|${e.amount}|${e.date}`; dupExp.set(k, (dupExp.get(k) || 0) + 1); } });
    dupExp.forEach((n, k) => { if (n > 1) out.push({ level: 'warn', section: 'expenses', message: `Expense "${k.split('|')[0] || 'unnamed'}" of Rs ${k.split('|')[1]} appears ${n} times.` }); });
    return out;
  }

  function runway(sheet, summary, today) {
    today = today || new Date();
    const months = [];
    for (let i = 1; i <= 3; i++) {
      const d = new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth() - i, 1));
      const key = d.toISOString().slice(0, 7);
      months.push(sheet.expenses.filter(e => e.date.startsWith(key)).reduce((a, e) => a + paise(e.amount), 0));
    }
    const dated = sheet.expenses.some(e => e.date);
    const avg = dated ? months.reduce((a, b) => a + b, 0) / 3 : paise(sheet.budget.monthlyBurn);
    const usable = paise(summary.cashInPool) - paise(sheet.budget.reserve);
    return {
      monthlyBurn: rupees(avg), source: dated ? 'last 3 months of dated expenses' : 'manual monthly burn',
      months: avg > 0 ? Math.max(0, Math.round((usable / avg) * 10) / 10) : null,
    };
  }

  root.AceFinanceCore = { computeSheet, payoutPlan, checkSheet, runway, paise, rupees };
})(typeof window !== 'undefined' ? window : globalThis);
