/**
 * Admin "Finance" tab API: /api/admin/finance (mounted in app.ts).
 *
 * The ledger is one JSON document kept in the existing Setting table, so this feature needs
 * no schema change (`npm run db` is not required to ship it):
 *   finance.ledger     { rev, updatedAt, updatedBy, ledger }
 *   finance.snapshots  [{ rev, at, by, reason, ledger }]   the 30 versions before each save
 *
 * Saves are compare-and-swap on `rev`: two admins editing at once never silently overwrite
 * each other (the old sheet was "latest save wins"). The edit history is written here from
 * a diff, with the signed-in admin's name, so the browser cannot forge or skip it.
 */
import { Router, Response } from 'express';
import { authenticateToken, requireAdmin, AuthRequest } from '../middleware/auth.middleware';
import { prisma } from '../db';
import { MAX_HISTORY } from './ledger';
import {
  Ledger, normalizeLedger, diffLedgers, computeSheet, checkSheet, payoutPlan, aggregateSales, SaleLine, runway, gstMeter, ownerOf, ownedRanges, displayRange, activeYear, normalizeActive,
} from './ledger';

import { LEDGER_KEY, SNAPSHOT_KEY, MAX_SNAPSHOTS } from './constants';
export { LEDGER_KEY, SNAPSHOT_KEY, MAX_SNAPSHOTS };
const YEAR_RE = /^\d{4}$/;

interface Stored { rev: number; updatedAt: string; updatedBy: string; ledger: Ledger }
interface Snapshot { rev: number; at: string; by: string; reason: string; ledger: Ledger }

class Conflict extends Error {}

export const financeAdminRouter = Router();
financeAdminRouter.use(authenticateToken, requireAdmin);

function actor(req: AuthRequest) {
  const u = req.user || {};
  const name = [u.firstName, u.lastName].filter(Boolean).join(' ').trim() || 'Admin';
  return { name, email: String(u.email || '') };
}

async function readStored(): Promise<{ raw: string | null; stored: Stored }> {
  const row = await prisma.setting.findUnique({ where: { key: LEDGER_KEY } });
  if (!row) return { raw: null, stored: { rev: 0, updatedAt: '', updatedBy: '', ledger: normalizeLedger(null) } };
  let parsed: any = {};
  try { parsed = JSON.parse(row.value); } catch { /* corrupt row: start clean, the old value stays in snapshots */ }
  return {
    raw: row.value,
    stored: { rev: Number(parsed.rev) || 0, updatedAt: String(parsed.updatedAt || row.updatedAt.toISOString()), updatedBy: String(parsed.updatedBy || ''), ledger: normalizeLedger(parsed.ledger) },
  };
}

function view(stored: Stored) {
  const years: Record<string, unknown> = {};
  Object.entries(stored.ledger.years).forEach(([y, sheet]) => {
    const summary = computeSheet(sheet);
    years[y] = { summary, checks: checkSheet(sheet, summary), payouts: payoutPlan(summary), runway: runway(sheet, summary) };
  });
  return { rev: stored.rev, updatedAt: stored.updatedAt, updatedBy: stored.updatedBy, ledger: stored.ledger, computed: years, activeYear: activeYear(stored.ledger.active, istToday()) };
}

/** Writes a new version if nobody else saved since `baseRev`. Throws Conflict otherwise. */
async function commit(req: AuthRequest, baseRev: number, next: Ledger, reason: string, action?: 'restore' | 'import' | 'sync') {
  const who = actor(req);
  const { raw, stored } = await readStored();
  if (stored.rev !== baseRev) throw new Conflict();

  const now = new Date().toISOString();
  const changes = diffLedgers(stored.ledger, next);
  if (!changes.length && stored.rev > 0) return { stored, changed: 0 };
  const entries = changes.slice(0, 100).map(c => ({ ...c, actionType: action && c.actionType === 'edit' ? action : c.actionType, at: now, by: who.name, email: who.email }));
  if (action && changes.length > 100) entries.push({ year: next.currentYear, section: 'ledger', field: '', rowId: '', actionType: action, previousValue: '', newValue: '', details: `${changes.length - 100} more changes (${reason})`, at: now, by: who.name, email: who.email });
  next.history = [...entries, ...stored.ledger.history].slice(0, MAX_HISTORY);

  const fresh: Stored = { rev: stored.rev + 1, updatedAt: now, updatedBy: who.name, ledger: next };
  const value = JSON.stringify(fresh);

  await prisma.$transaction(async tx => {
    if (raw === null) {
      // First save ever: create fails if another admin created it a moment ago.
      try { await tx.setting.create({ data: { key: LEDGER_KEY, value, updatedBy: who.email } }); }
      catch { throw new Conflict(); }
    } else {
      const res = await tx.setting.updateMany({ where: { key: LEDGER_KEY, value: raw }, data: { value, updatedBy: who.email } });
      if (res.count !== 1) throw new Conflict();
      const snapRow = await tx.setting.findUnique({ where: { key: SNAPSHOT_KEY } });
      let snaps: Snapshot[] = [];
      try { snaps = snapRow ? JSON.parse(snapRow.value) : []; } catch { snaps = []; }
      if (!Array.isArray(snaps)) snaps = [];
      // Versions keep the years only: restore always keeps the live history, so copies of it here were dead weight.
      snaps = snaps.map(x => ({ ...x, ledger: { ...x.ledger, history: [] } }));
      snaps.unshift({ rev: stored.rev, at: stored.updatedAt, by: stored.updatedBy, reason, ledger: { ...stored.ledger, history: [] } });
      const snapValue = JSON.stringify(snaps.slice(0, MAX_SNAPSHOTS));
      await tx.setting.upsert({ where: { key: SNAPSHOT_KEY }, create: { key: SNAPSHOT_KEY, value: snapValue, updatedBy: who.email }, update: { value: snapValue, updatedBy: who.email } });
    }
  }, { maxWait: 10000, timeout: 20000 }); // pooled Supabase: the 5 s default is too short for ~0.5 MB of snapshots
  return { stored: fresh, changed: changes.length };
}

async function conflictBody() {
  const { stored } = await readStored();
  return { error: `${stored.updatedBy || 'Another admin'} saved a newer version. Your edits were kept in this tab: review them against the latest copy.`, conflict: true, latest: view(stored) };
}

const fail = (res: Response, error: unknown, label: string) => {
  console.error(`Finance ${label} failed:`, error);
  res.status(500).json({ error: 'Could not reach the ledger. Try again.' });
};

financeAdminRouter.get('/', async (_req, res) => {
  try { res.json(view((await readStored()).stored)); }
  catch (e) { fail(res, e, 'load'); }
});

financeAdminRouter.put('/', async (req: AuthRequest, res) => {
  const baseRev = Number(req.body?.baseRev);
  if (!Number.isInteger(baseRev) || baseRev < 0 || !req.body?.ledger) { res.status(400).json({ error: 'baseRev and ledger are required' }); return; }
  const reason = String(req.body?.reason || 'edit').slice(0, 60);
  const action = ['import', 'sync'].includes(req.body?.action) ? req.body.action : undefined;
  try {
    const { stored, changed } = await commit(req, baseRev, normalizeLedger(req.body.ledger), reason, action);
    res.json({ ...view(stored), changed });
  } catch (e) {
    if (e instanceof Conflict) { res.status(409).json(await conflictBody()); return; }
    fail(res, e, 'save');
  }
});

financeAdminRouter.get('/snapshots', async (_req, res) => {
  try {
    const row = await prisma.setting.findUnique({ where: { key: SNAPSHOT_KEY } });
    let snaps: Snapshot[] = [];
    try { snaps = row ? JSON.parse(row.value) : []; } catch { snaps = []; }
    res.json((Array.isArray(snaps) ? snaps : []).map(s => {
      const ledger = normalizeLedger(s.ledger);
      const y = ledger.years[ledger.currentYear];
      const sum = computeSheet(y);
      return { rev: s.rev, at: s.at, by: s.by, reason: s.reason, year: ledger.currentYear, gross: sum.gross, expenses: sum.expenses, withdrawals: sum.withdrawals, rows: y.streams.length + y.expenses.length + y.withdrawals.length };
    }));
  } catch (e) { fail(res, e, 'snapshots'); }
});

financeAdminRouter.post('/snapshots/:rev/restore', async (req: AuthRequest, res) => {
  const rev = Number(req.params.rev); const baseRev = Number(req.body?.baseRev);
  if (!Number.isInteger(rev) || !Number.isInteger(baseRev)) { res.status(400).json({ error: 'Invalid version' }); return; }
  try {
    const row = await prisma.setting.findUnique({ where: { key: SNAPSHOT_KEY } });
    let snaps: Snapshot[] = [];
    try { snaps = row ? JSON.parse(row.value) : []; } catch { snaps = []; }
    const snap = Array.isArray(snaps) ? snaps.find(s => s.rev === rev) : undefined;
    if (!snap) { res.status(404).json({ error: 'That version is no longer kept' }); return; }
    const { stored } = await commit(req, baseRev, normalizeLedger(snap.ledger), `restore v${rev}`, 'restore');
    res.json(view(stored));
  } catch (e) {
    if (e instanceof Conflict) { res.status(409).json(await conflictBody()); return; }
    fail(res, e, 'restore');
  }
});

const istToday = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
/** An inclusive IST date range as UTC instants. */
function periodBounds(p: { from: string; to: string }) {
  const end = new Date(`${p.to}T00:00:00+05:30`); end.setUTCDate(end.getUTCDate() + 1);
  return { gte: new Date(`${p.from}T00:00:00+05:30`), lt: end };
}

/** Current Indian financial year (1 April to 31 March, IST), which GST turnover is counted on. */
function fyStart(now = new Date()) {
  const ist = new Date(now.getTime() + 5.5 * 3600 * 1000);
  return ist.getUTCMonth() >= 3 ? ist.getUTCFullYear() : ist.getUTCFullYear() - 1;
}
function fyRange() { const y = fyStart(); return { gte: new Date(`${y}-04-01T00:00:00+05:30`), lt: new Date(`${y + 1}-04-01T00:00:00+05:30`) }; }
function fyLabel() { const y = fyStart(); return `FY ${y}-${String(y + 1).slice(2)}`; }

/**
 * Real sales for a year: verified payments only, one per order, grouped by product and month.
 * Also returns the product catalogue so streams can be linked to a product code.
 */
financeAdminRouter.get('/sales', async (req, res) => {
  const year = String(req.query.year || new Date().getFullYear());
  if (!YEAR_RE.test(year)) { res.status(400).json({ error: 'Invalid year' }); return; }
  try {
    // A payment belongs to the workspace that was active on the IST day it was verified.
    // The page sends its own (possibly not yet saved) activation list; otherwise use the saved one.
    let active = (await readStored()).stored.ledger.active;
    if (typeof req.query.active === 'string' && req.query.active.length <= 4000) {
      try { active = normalizeActive(JSON.parse(req.query.active)); } catch { res.status(400).json({ error: 'Invalid active list' }); return; }
    }
    const ledger = { active };
    const today = istToday();
    const ranges = ownedRanges(year, ledger.active);
    const period = displayRange(year, ranges, today);
    const range = periodBounds(period);
    const [payments, products, pending, fy] = await Promise.all([
      prisma.payment.findMany({
        where: { status: 'VERIFIED', OR: [{ verifiedAt: range }, { verifiedAt: null, createdAt: range }] },
        select: { id: true, orderId: true, amount: true, verifiedAt: true, createdAt: true, order: { select: { subtotal: true, discount: true, status: true, items: { select: { productId: true, productName: true, unitPrice: true, quantity: true } } } } },
        orderBy: { createdAt: 'asc' },
      }),
      prisma.product.findMany({ select: { id: true, code: true, name: true, price: true, status: true }, orderBy: { name: 'asc' } }),
      prisma.payment.aggregate({ where: { status: 'PENDING_VERIFICATION' }, _sum: { amount: true }, _count: true }),
      prisma.payment.aggregate({ where: { status: 'VERIFIED', OR: [{ verifiedAt: fyRange() }, { verifiedAt: null, createdAt: fyRange() }] }, _sum: { amount: true } }),
    ]);
    const codeOf = new Map(products.map(p => [p.id, p.code]));
    const seen = new Set<string>();
    const lines: SaleLine[] = [];
    payments.forEach(p => {
      if (seen.has(p.orderId)) return;
      seen.add(p.orderId);
      p.order.items.forEach(it => lines.push({
        orderId: p.orderId, productCode: codeOf.get(it.productId) || '', productName: it.productName, unitPrice: it.unitPrice, quantity: it.quantity,
        orderSubtotal: p.order.subtotal, orderDiscount: p.order.discount, paidAmount: p.amount, verifiedAt: p.verifiedAt || p.createdAt,
      }));
    });
    const report = aggregateSales(lines, year, period, day => ownerOf(day, ledger.active) === year);
    res.json({
      ...report,
      ranges, activeYear: activeYear(ledger.active, today),
      gst: { ...gstMeter(fy._sum.amount ?? 0), period: fyLabel() },
      catalogue: products.map(p => ({ code: p.code, name: p.name, price: p.price, active: p.status === 'ACTIVE' })),
      pending: { count: pending._count, amount: pending._sum.amount ?? 0 },
      generatedAt: new Date().toISOString(),
    });
  } catch (e) { fail(res, e, 'sales'); }
});
