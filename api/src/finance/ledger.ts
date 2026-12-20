/**
 * Company money ledger (admin "Finance" tab). Pure functions only: no database, no Express.
 *
 * Ported from the team's standalone sheet (github.com/apj21-s/aceiiit-company-money-datasheet,
 * data.js + app.js compute(), "calculation update 6.3"). The maths is kept exactly:
 *   stream gross         = price x qty
 *   person gross share   = sum over streams of gross x share% / 100
 *   equal expense share  = total expenses / number of people
 *   person share         = gross share - equal expense share
 *   person net           = share - withdrawn
 * Added on top: stream links to real products (sales sync), checks, a payout plan, and a
 * field-level diff so the server (not the browser) writes the edit history.
 *
 * Money is rupees with up to 2 decimals (the old sheet has values like 116.82). Every sum
 * is done in integer paise and converted back, so totals never drift (0.1 + 0.2).
 */

export const LEDGER_VERSION = 4;
export const MAX_YEARS = 20;
export const MAX_ROWS = 500;
export const MAX_PEOPLE = 12;
export const MAX_HISTORY = 300;
const MAX_TEXT = 200;
const MAX_NOTES = 1000;
const MAX_MONEY = 1e9;

export interface Person { id: string; name: string }
export interface Stream { id: string; name: string; price: number; qty: number; shares: Record<string, number>; productCode: string; auto: boolean }
export interface Discount { id: string; item: string; list: number; discount: number }
/** paidFrom "pool" = paid from company money (the old sheet's only case). "personal" = a partner paid out of
 * pocket: still split equally, and the payer is credited the full amount (reimbursement). */
export interface Expense { id: string; name: string; amount: number; by: string; done: boolean; notes: string; date: string; category: string; paidFrom: 'pool' | 'personal' }
export interface Withdrawal { id: string; date: string; amount: number; by: string; note: string }
export interface HistoryEntry {
  at: string; by: string; email: string; year: string; section: string; field: string;
  rowId: string; actionType: 'add' | 'edit' | 'delete' | 'restore' | 'import' | 'sync'; previousValue: string; newValue: string; details: string;
}
export interface Sheet {
  people: Person[]; streams: Stream[]; discounts: Discount[]; expenses: Expense[]; withdrawals: Withdrawal[];
  budget: { monthlyBurn: number; reserve: number };
}
/** From this IST date on, newly verified payments belong to this workspace (until the next activation). */
export interface Activation { year: string; from: string }

export interface Ledger {
  schema: number;
  currentYear: string;
  /** Activation log, oldest first. Empty = every payment counts in its own calendar year. */
  active: Activation[];
  years: Record<string, Sheet>;
  history: HistoryEntry[];
}

const ID_RE = /^[A-Za-z0-9_-]{1,40}$/;
const YEAR_RE = /^\d{4}$/;
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const CODE_RE = /^[A-Z0-9_]{1,40}$/;

const isObj = (v: unknown): v is Record<string, any> => !!v && typeof v === 'object' && !Array.isArray(v);
const text = (v: unknown, max = MAX_TEXT) => String(v ?? '').replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, '').slice(0, max);
const bool = (v: unknown) => v === true || v === 'true' || v === 1;

/** Rupees, rounded to paise, clamped to a sane range. NaN and junk become 0. */
export function money(v: unknown): number {
  const n = typeof v === 'number' ? v : Number(String(v ?? '').replace(/[,\s₹]/g, ''));
  if (!Number.isFinite(n)) return 0;
  return Math.round(Math.max(-MAX_MONEY, Math.min(MAX_MONEY, n)) * 100) / 100;
}
const count = (v: unknown) => { const n = Math.round(Number(v)); return Number.isFinite(n) ? Math.max(0, Math.min(1e7, n)) : 0; };
const pct = (v: unknown) => { const n = Number(v); return Number.isFinite(n) ? Math.round(Math.max(0, Math.min(100, n)) * 100) / 100 : 0; };
const paise = (r: number) => Math.round(r * 100);
const rupees = (p: number) => (Math.round(p) / 100) || 0; // never -0

let seq = 0;
function newId(prefix: string): string {
  seq = (seq + 1) % 1e6;
  return prefix + '_' + Date.now().toString(36) + seq.toString(36) + Math.random().toString(36).slice(2, 6);
}
function cleanId(v: unknown, prefix: string, seen: Set<string>): string {
  let id = typeof v === 'string' && ID_RE.test(v) ? v : newId(prefix);
  while (seen.has(id)) id = newId(prefix);
  seen.add(id);
  return id;
}

export function blankSheet(people?: Person[]): Sheet {
  return {
    people: people ? people.map(p => ({ ...p })) : [],
    streams: [], discounts: [], expenses: [], withdrawals: [],
    budget: { monthlyBurn: 0, reserve: 0 },
  };
}

/**
 * Accepts the new shape, the old sheet's `{ currentYear, years }` document, or a single old
 * year (with the even older `ps/us/as` share columns and name-based `by` fields).
 */
export function normalizeSheet(raw: unknown): Sheet {
  const r = isObj(raw) ? raw : {};
  const seen = new Set<string>();
  const sheet = blankSheet();

  const people = Array.isArray(r.people) ? r.people.slice(0, MAX_PEOPLE) : [];
  sheet.people = people.map((p: any, i: number) => ({ id: cleanId(p?.id, 'p', seen), name: text(p?.name, 60) || 'Person ' + (i + 1) }));
  const ids = sheet.people.map(p => p.id);
  const byName = new Map(sheet.people.map(p => [p.name, p.id]));
  const personRef = (v: unknown) => {
    const s = String(v ?? '');
    if (ids.includes(s)) return s;
    return byName.get(s) || ids[0] || '';
  };

  const rows = (k: string) => (Array.isArray(r[k]) ? r[k].slice(0, MAX_ROWS) : []);

  sheet.streams = rows('streams').map((s: any) => {
    const shares: Record<string, number> = {};
    if (isObj(s?.shares)) ids.forEach(id => { shares[id] = pct(s.shares[id]); });
    else {
      // Oldest sheet: fixed columns ps / us / as for the first three people.
      (['ps', 'us', 'as'] as const).forEach((k, i) => { if (ids[i]) shares[ids[i]] = pct(s?.[k]); });
      ids.forEach(id => { if (!(id in shares)) shares[id] = 0; });
    }
    const code = text(s?.productCode, 40).toUpperCase();
    return {
      id: cleanId(s?.id, 's', seen), name: text(s?.name), price: money(s?.price), qty: count(s?.qty), shares,
      productCode: CODE_RE.test(code) ? code : '', auto: bool(s?.auto) && CODE_RE.test(code),
    };
  });
  sheet.discounts = rows('discounts').map((d: any) => ({ id: cleanId(d?.id, 'd', seen), item: text(d?.item), list: money(d?.list), discount: money(d?.discount) }));
  sheet.expenses = rows('expenses').map((e: any) => ({
    id: cleanId(e?.id, 'e', seen), name: text(e?.name), amount: money(e?.amount), by: personRef(e?.by), done: bool(e?.done),
    notes: text(e?.notes, MAX_NOTES), date: DATE_RE.test(String(e?.date)) ? String(e.date) : '', category: text(e?.category, 40),
    paidFrom: e?.paidFrom === 'personal' ? 'personal' : 'pool',
  }));
  sheet.withdrawals = rows('withdrawals').map((w: any) => ({
    id: cleanId(w?.id, 'w', seen), date: DATE_RE.test(String(w?.date)) ? String(w.date) : '', amount: money(w?.amount), by: personRef(w?.by), note: text(w?.note),
  }));
  const b = isObj(r.budget) ? r.budget : {};
  sheet.budget = { monthlyBurn: Math.max(0, money(b.monthlyBurn)), reserve: Math.max(0, money(b.reserve)) };
  return sheet;
}

function normalizeHistory(list: unknown): HistoryEntry[] {
  if (!Array.isArray(list)) return [];
  const actions = ['add', 'edit', 'delete', 'restore', 'import', 'sync'];
  return list.slice(0, MAX_HISTORY).filter(isObj).map(h => ({
    at: text(h.at, 40), by: text(h.by, 80), email: text(h.email, 120), year: text(h.year, 4), section: text(h.section, 40),
    field: text(h.field, 40), rowId: text(h.rowId, 40),
    actionType: (actions.includes(h.actionType) ? h.actionType : 'edit') as HistoryEntry['actionType'],
    previousValue: text(h.previousValue), newValue: text(h.newValue), details: text(h.details, 300),
  }));
}

export function normalizeLedger(raw: unknown): Ledger {
  const r = isObj(raw) ? raw : {};
  const years: Record<string, Sheet> = {};
  const legacyHistory: unknown[] = [];
  if (isObj(r.years)) {
    Object.keys(r.years).filter(y => YEAR_RE.test(y)).sort().slice(-MAX_YEARS).forEach(y => {
      years[y] = normalizeSheet(r.years[y]);
      // The old sheet kept history per year in meta.editHistory.
      const old = r.years[y]?.meta?.editHistory;
      if (Array.isArray(old)) old.forEach((h: any) => legacyHistory.push({ ...h, year: h?.year || y }));
    });
  } else if (Array.isArray(r.people) || Array.isArray(r.streams)) {
    const y = String(new Date().getFullYear());
    years[y] = normalizeSheet(r);
    if (Array.isArray(r.meta?.editHistory)) legacyHistory.push(...r.meta.editHistory);
  }
  if (!Object.keys(years).length) years[String(new Date().getFullYear())] = blankSheet();
  const keys = Object.keys(years);
  const currentYear = YEAR_RE.test(String(r.currentYear)) && years[String(r.currentYear)] ? String(r.currentYear) : keys[keys.length - 1];
  const history = normalizeHistory(Array.isArray(r.history) ? r.history : legacyHistory.sort((a: any, b: any) => String(b?.at).localeCompare(String(a?.at))));
  return { schema: LEDGER_VERSION, currentYear, years, active: normalizeActive(r.active, years), history };
}

/** Valid activations only, sorted, one per day, without repeats of the same workspace. */
export function normalizeActive(raw: unknown, years?: Record<string, Sheet>): Activation[] {
  if (!Array.isArray(raw)) return [];
  const byDay = new Map<string, string>();
  raw.forEach((a: any) => { if (isObj(a) && (years ? !!years[String(a.year)] : YEAR_RE.test(String(a.year))) && DATE_RE.test(String(a.from))) byDay.set(String(a.from), String(a.year)); });
  const out: Activation[] = [];
  [...byDay.keys()].sort().forEach(from => { const year = byDay.get(from)!; if (!out.length || out[out.length - 1].year !== year) out.push({ year, from }); });
  return out.slice(-50);
}

// ── Calculation ─────────────────────────────────────────────────────────────

export interface PersonSummary {
  id: string; name: string; grossShare: number; equalExpenseShare: number; share: number;
  expensePaid: number; reimbursable: number; withdrawn: number; net: number;
}
export interface SheetSummary {
  gross: number; expenses: number; personalExpenses: number; distributable: number; withdrawals: number; equalExpenseShare: number;
  discountGiven: number; listValue: number; cashInPool: number; allocated: number; unallocated: number;
  people: PersonSummary[];
  streams: { id: string; name: string; gross: number; shareTotal: number }[];
}

export function computeSheet(sheet: Sheet): SheetSummary {
  const people = sheet.people;
  const gs: Record<string, number> = {}; const exp: Record<string, number> = {}; const wd: Record<string, number> = {};
  people.forEach(p => { gs[p.id] = 0; exp[p.id] = 0; wd[p.id] = 0; });

  let gross = 0; let allocated = 0;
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

  let expenses = 0; let personal = 0; const reimb: Record<string, number> = {};
  people.forEach(p => { reimb[p.id] = 0; });
  sheet.expenses.forEach(e => {
    const a = paise(e.amount); expenses += a;
    if (e.by in exp) exp[e.by] += a;
    if (e.paidFrom === 'personal') { personal += a; if (e.by in reimb) reimb[e.by] += a; }
  });
  let withdrawals = 0;
  sheet.withdrawals.forEach(w => { const a = paise(w.amount); withdrawals += a; if (w.by in wd) wd[w.by] += a; });
  const equal = people.length ? expenses / people.length : 0;

  let listValue = 0; let discountGiven = 0;
  sheet.discounts.forEach(d => { listValue += paise(d.list); discountGiven += paise(d.discount); });

  return {
    gross: rupees(gross), expenses: rupees(expenses), personalExpenses: rupees(personal), distributable: rupees(gross - expenses), withdrawals: rupees(withdrawals),
    equalExpenseShare: rupees(equal), discountGiven: rupees(discountGiven), listValue: rupees(listValue),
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

// ── Payout plan ─────────────────────────────────────────────────────────────

export interface Payout { personId: string; name: string; amount: number; kind: 'pay' | 'return' }

/**
 * Who should receive money from the pool, and who has taken more than their share and should
 * put some back. When the pool cannot cover every positive balance, payouts are scaled down
 * in proportion so the pool never goes negative (amounts in paise, remainder to the largest).
 */
export function payoutPlan(summary: SheetSummary): { payouts: Payout[]; pool: number; covered: boolean } {
  const returns = summary.people.filter(p => p.net < 0).map(p => ({ personId: p.id, name: p.name, amount: -p.net, kind: 'return' as const }));
  const owed = summary.people.filter(p => p.net > 0);
  const poolP = paise(summary.cashInPool) + returns.reduce((a, r) => a + paise(r.amount), 0);
  const owedP = owed.reduce((a, p) => a + paise(p.net), 0);
  // Each balance is rounded to the paisa on its own, so allow one paisa of drift per partner.
  const covered = owedP <= poolP + summary.people.length;
  let payouts: Payout[];
  if (covered) {
    payouts = owed.map(p => ({ personId: p.id, name: p.name, amount: p.net, kind: 'pay' as const }));
  } else {
    const avail = Math.max(0, poolP);
    const parts = owed.map(p => Math.floor((paise(p.net) * avail) / owedP));
    const rest = avail - parts.reduce((a, b) => a + b, 0);
    if (parts.length) { const big = parts.indexOf(Math.max(...parts)); parts[big] += rest; }
    payouts = owed.map((p, i) => ({ personId: p.id, name: p.name, amount: rupees(parts[i]), kind: 'pay' as const }));
  }
  return { payouts: [...payouts.filter(p => p.amount > 0), ...returns], pool: summary.cashInPool, covered };
}

// ── Checks ──────────────────────────────────────────────────────────────────

export interface Check { level: 'error' | 'warn' | 'info'; section: string; rowId?: string; message: string }

export function checkSheet(sheet: Sheet, summary: SheetSummary): Check[] {
  const out: Check[] = [];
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
  const names = new Map<string, number>();
  sheet.streams.forEach(s => { const k = s.name.trim().toLowerCase(); if (k) names.set(k, (names.get(k) || 0) + 1); });
  names.forEach((n, k) => { if (n > 1) out.push({ level: 'warn', section: 'streams', message: `Stream "${k}" appears ${n} times.` }); });
  const dupKey = new Map<string, number>();
  sheet.withdrawals.forEach(w => { if (w.amount > 0) { const k = `${w.by}|${w.date}|${w.amount}`; dupKey.set(k, (dupKey.get(k) || 0) + 1); } });
  dupKey.forEach((n, k) => { if (n > 1) { const [by, date, amt] = k.split('|'); const who = (sheet.people.find(p => p.id === by) || { name: 'Someone' }).name; out.push({ level: 'warn', section: 'withdrawals', message: `${who} has ${n} withdrawals of Rs ${amt} on ${date || 'no date'}. Entered twice?` }); } });
  const dupExp = new Map<string, number>();
  sheet.expenses.forEach(e => { if (e.amount > 0) { const k = `${e.name.trim().toLowerCase()}|${e.amount}|${e.date}`; dupExp.set(k, (dupExp.get(k) || 0) + 1); } });
  dupExp.forEach((n, k) => { if (n > 1) out.push({ level: 'warn', section: 'expenses', message: `Expense "${k.split('|')[0] || 'unnamed'}" of Rs ${k.split('|')[1]} appears ${n} times.` }); });
  return out;
}

// ── Diff (server-side edit history) ─────────────────────────────────────────

const SECTIONS = ['people', 'streams', 'discounts', 'expenses', 'withdrawals'] as const;
const fmtVal = (v: unknown) => (isObj(v) ? Object.entries(v).map(([k, x]) => `${k}:${x}`).join(', ') : String(v ?? ''));

/** Field-level changes between two ledgers, newest first. Attribution is filled in by the caller. */
export function diffLedgers(before: Ledger, after: Ledger): Omit<HistoryEntry, 'at' | 'by' | 'email'>[] {
  const out: Omit<HistoryEntry, 'at' | 'by' | 'email'>[] = [];
  const years = new Set([...Object.keys(before.years), ...Object.keys(after.years)]);
  const key = (a: Activation) => a.year + '@' + a.from;
  const was = new Set((before.active || []).map(key));
  const now = new Set((after.active || []).map(key));
  (after.active || []).filter(a => !was.has(key(a))).forEach(a => out.push({ year: a.year, section: 'years', field: 'active', rowId: '', actionType: 'edit', previousValue: '', newValue: a.from, details: `Made ${a.year} the active workspace from ${a.from}` }));
  (before.active || []).filter(a => !now.has(key(a))).forEach(a => out.push({ year: a.year, section: 'years', field: 'active', rowId: '', actionType: 'edit', previousValue: a.from, newValue: '', details: `Removed ${a.year} being active from ${a.from}` }));
  years.forEach(year => {
    const a = before.years[year]; const b = after.years[year];
    if (!a) { out.push({ year, section: 'years', field: 'year', rowId: '', actionType: 'add', previousValue: '', newValue: year, details: `Added workspace ${year}` }); }
    if (!b) { out.push({ year, section: 'years', field: 'year', rowId: '', actionType: 'delete', previousValue: year, newValue: '', details: `Deleted workspace ${year}` }); return; }
    const sa = a || blankSheet();
    const names = new Map([...sa.people, ...b.people].map(p => [p.id, p.name]));
    SECTIONS.forEach(section => {
      const oldRows = new Map((sa[section] as any[]).map(r => [r.id, r]));
      const newRows = new Map((b[section] as any[]).map(r => [r.id, r]));
      const label = (r: any) => r.name || r.item || (r.amount != null ? `Rs ${r.amount}` : r.id);
      newRows.forEach((row, id) => {
        const old = oldRows.get(id);
        if (!old) { out.push({ year, section, field: '', rowId: id, actionType: 'add', previousValue: '', newValue: label(row), details: `Added ${label(row)}` }); return; }
        Object.keys(row).forEach(field => {
          if (field === 'id') return;
          let pv = old[field]; let nv = row[field];
          if (field === 'by') { pv = names.get(pv) || pv; nv = names.get(nv) || nv; }
          if (field === 'shares') { pv = Object.fromEntries(Object.entries(pv || {}).map(([k, x]) => [names.get(k) || k, x])); nv = Object.fromEntries(Object.entries(nv || {}).map(([k, x]) => [names.get(k) || k, x])); }
          if (JSON.stringify(pv) === JSON.stringify(nv)) return;
          out.push({ year, section, field, rowId: id, actionType: 'edit', previousValue: fmtVal(pv), newValue: fmtVal(nv), details: `${label(row)}: ${field}` });
        });
      });
      oldRows.forEach((row, id) => {
        if (!newRows.has(id)) out.push({ year, section, field: '', rowId: id, actionType: 'delete', previousValue: label(row), newValue: '', details: `Deleted ${label(row)}` });
      });
    });
    if (JSON.stringify(sa.budget) !== JSON.stringify(b.budget))
      out.push({ year, section: 'budget', field: 'budget', rowId: '', actionType: 'edit', previousValue: fmtVal(sa.budget), newValue: fmtVal(b.budget), details: 'Budget settings' });
  });
  return out;
}

// ── Real sales (verified payments) ──────────────────────────────────────────

export interface SaleLine { orderId: string; productCode: string; productName: string; unitPrice: number; quantity: number; orderSubtotal: number; orderDiscount: number; paidAmount: number; verifiedAt: Date }
export interface ProductSales { productCode: string; productName: string; qty: number; listValue: number; discount: number; collected: number; orders: number; avgPrice: number }
const dayBefore = (d: string) => { const t = new Date(d + 'T00:00:00Z'); t.setUTCDate(t.getUTCDate() - 1); return t.toISOString().slice(0, 10); };

/** Which workspace a payment verified on this IST day belongs to. */
export function ownerOf(day: string, active: Activation[]): string {
  let owner = day.slice(0, 4);
  for (const a of active) { if (a.from <= day) owner = a.year; else break; }
  return owner;
}

/** The workspace active today, or null when no workspace was ever marked active. */
export function activeYear(active: Activation[], today: string): string | null {
  return active.length && active[0].from <= today ? ownerOf(today, active) : null;
}

/** The IST date ranges whose payments belong to a workspace. An empty `to` means it is still active. */
export function ownedRanges(year: string, active: Activation[]): { from: string; to: string }[] {
  const out: { from: string; to: string }[] = [];
  const first = active.length ? active[0].from : '';
  const cal = { from: `${year}-01-01`, to: `${year}-12-31` };
  if (!first) out.push(cal);
  else if (cal.from < first) out.push({ from: cal.from, to: cal.to < first ? cal.to : dayBefore(first) });
  active.forEach((a, i) => { if (a.year === year) out.push({ from: a.from, to: active[i + 1] ? dayBefore(active[i + 1].from) : '' }); });
  return out;
}

/** One span covering a workspace's ranges, for charts. An open range runs to today or 12 months, whichever is later. */
export function displayRange(year: string, ranges: { from: string; to: string }[], today: string): { from: string; to: string } {
  if (!ranges.length) return { from: `${year}-01-01`, to: `${year}-12-31` };
  const from = ranges[0].from;
  const ends = ranges.map(r => {
    if (r.to) return r.to;
    const [y, m] = r.from.split('-').map(Number); const e = new Date(Date.UTC(y, m - 1 + 12, 0)).toISOString().slice(0, 10);
    return e > today ? e : today;
  });
  return { from, to: ends.sort()[ends.length - 1] };
}

export interface SalesReport {
  year: string; period: { from: string; to: string }; products: ProductSales[]; months: { month: string; collected: number; qty: number }[];
  totals: { qty: number; listValue: number; discount: number; collected: number; orders: number };
}

/**
 * Groups verified sales by product and month. An order's coupon discount is split across its
 * lines in proportion to each line's list value, so per-product revenue adds up to what was paid.
 */
export function aggregateSales(lines: SaleLine[], year: string, period?: { from: string; to: string }, owns?: (day: string) => boolean, timeZone = 'Asia/Kolkata'): SalesReport {
  const range = period && period.from ? period : { from: `${year}-01-01`, to: `${year}-12-31` };
  const dayOf = (d: Date) => new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(d);
  const prod = new Map<string, ProductSales & { orderSet: Set<string> }>();
  const months = new Map<string, { collected: number; qty: number }>();
  const allOrders = new Set<string>();
  for (let [y, m] = range.from.slice(0, 7).split('-').map(Number); `${y}-${String(m).padStart(2, '0')}` <= range.to.slice(0, 7); m === 12 ? (y++, m = 1) : m++)
    months.set(`${y}-${String(m).padStart(2, '0')}`, { collected: 0, qty: 0 });
  lines.forEach((l, i) => {
    const day = dayOf(l.verifiedAt);
    if (day < range.from || day > range.to || (owns && !owns(day))) return;
    const month = day.slice(0, 7);
    const list = paise(l.unitPrice) * l.quantity;
    const disc = l.orderSubtotal > 0 ? Math.round((paise(l.orderDiscount) * list) / paise(l.orderSubtotal)) : 0;
    const key = l.productCode || l.productName;
    const p = prod.get(key) || { productCode: l.productCode, productName: l.productName, qty: 0, listValue: 0, discount: 0, collected: 0, orders: 0, avgPrice: 0, orderSet: new Set<string>() };
    p.qty += l.quantity; p.listValue += list; p.discount += disc; p.collected += list - disc; p.orderSet.add(l.orderId || String(i));
    prod.set(key, p);
    allOrders.add(l.orderId || String(i));
    const mm = months.get(month)!; mm.collected += list - disc; mm.qty += l.quantity;
  });
  const products = [...prod.values()].map(p => ({
    productCode: p.productCode, productName: p.productName, qty: p.qty, listValue: rupees(p.listValue), discount: rupees(p.discount),
    collected: rupees(p.collected), orders: p.orderSet.size, avgPrice: p.qty ? rupees(p.collected / p.qty) : 0,
  })).sort((a, b) => b.collected - a.collected);
  const totals = products.reduce((t, p) => ({ qty: t.qty + p.qty, listValue: t.listValue + p.listValue, discount: t.discount + p.discount, collected: t.collected + p.collected, orders: t.orders + p.orders }), { qty: 0, listValue: 0, discount: 0, collected: 0, orders: 0 });
  totals.orders = allOrders.size;
  totals.listValue = money(totals.listValue); totals.discount = money(totals.discount); totals.collected = money(totals.collected);
  return { year, period: { ...range }, products, months: [...months.entries()].map(([month, v]) => ({ month, collected: rupees(v.collected), qty: v.qty })), totals };
}

// ── Planning: runway and GST turnover ───────────────────────────────────────

export const GST_THRESHOLD = 2000000; // Rs 20 lakh, services, most states. Planning aid only.

/**
 * Runway in months = cash in pool / average monthly spend over the last 3 full months that have
 * dated expenses. Falls back to the manual "monthly burn" figure when there is no dated history.
 */
export function runway(sheet: Sheet, summary: SheetSummary, today = new Date()) {
  const months: number[] = [];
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

export function gstMeter(collected: number) {
  const used = collected / GST_THRESHOLD;
  return { threshold: GST_THRESHOLD, collected, used: Math.round(used * 1000) / 10, alert: used >= 0.8 };
}
