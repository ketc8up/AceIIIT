/**
 * Load a year workspace (and its edit history) into the admin Finance ledger.
 *
 *   npm run finance:seed -- ~/aceiiit-finance/ledger-2026.json            (dry run: shows what would change)
 *   npm run finance:seed -- ~/aceiiit-finance/ledger-2026.json --apply    (writes)
 *   add --replace to overwrite a year that already exists in the ledger
 *
 * The file is the old sheet's document shape: { currentYear, years: { "2026": {...} }, history?: [...] }.
 * Keep it OUT of this repository: the repo is public and the ledger is private partner money.
 *
 * Writes to the database configured by DATABASE_URL in api/.env, with the same
 * compare-and-swap as the admin page, and keeps the previous ledger as a restorable version.
 */
import dotenv from 'dotenv';
import fs from 'fs';
import { PrismaClient } from '@prisma/client';
import { normalizeLedger, computeSheet, MAX_HISTORY, Ledger } from '../src/finance/ledger';
import { LEDGER_KEY, SNAPSHOT_KEY, MAX_SNAPSHOTS } from '../src/finance/constants';

dotenv.config({ quiet: true });

async function main() {
  const args = process.argv.slice(2);
  const file = args.find(a => !a.startsWith('--'));
  const apply = args.includes('--apply');
  const replace = args.includes('--replace');
  if (!file) { console.error('Usage: npm run finance:seed -- <ledger.json> [--apply] [--replace]'); process.exit(1); }

  const raw = JSON.parse(fs.readFileSync(file, 'utf8'));
  const incoming = normalizeLedger(raw);
  const prisma = new PrismaClient();
  try {
    const row = await prisma.setting.findUnique({ where: { key: LEDGER_KEY } });
    const stored = row ? JSON.parse(row.value) : null;
    const current: Ledger = normalizeLedger(stored ? stored.ledger : null);
    const rev = stored ? Number(stored.rev) || 0 : 0;
    const fresh = !stored;

    const next: Ledger = fresh ? { ...incoming, years: {} } : JSON.parse(JSON.stringify(current));
    const added: string[] = []; const skipped: string[] = [];
    Object.entries(incoming.years).forEach(([y, sheet]) => {
      if (!fresh && current.years[y] && !replace) { skipped.push(y); return; }
      next.years[y] = sheet; added.push(y);
    });
    if (!added.length) { console.log(`Nothing to do: ${skipped.join(', ')} already in the ledger (use --replace to overwrite).`); return; }
    // A brand-new ledger has only the seeded years; drop the empty default year normalizeLedger adds.
    if (fresh) Object.keys(next.years).forEach(y => { if (!added.includes(y)) delete next.years[y]; });
    next.currentYear = added.includes(incoming.currentYear) ? incoming.currentYear : added[added.length - 1];

    const now = new Date().toISOString();
    const yearsHistory = incoming.history.filter(h => added.includes(h.year));
    const note = { at: now, by: 'Import from old sheet', email: '', year: next.currentYear, section: 'ledger', field: '', rowId: '', actionType: 'import' as const,
      previousValue: '', newValue: added.join(', '), details: `Loaded ${added.join(', ')} from the old datasheet` };
    next.history = [note, ...yearsHistory, ...(fresh ? [] : current.history)]
      .sort((a, b) => String(b.at).localeCompare(String(a.at))).slice(0, MAX_HISTORY);

    added.forEach(y => {
      const s = computeSheet(next.years[y]);
      console.log(`${y}: ${next.years[y].people.length} partners, ${next.years[y].streams.length} streams, ${next.years[y].expenses.length} expenses, ${next.years[y].withdrawals.length} withdrawals`);
      console.log(`      revenue ${s.gross}, expenses ${s.expenses}, withdrawn ${s.withdrawals}, pool ${s.cashInPool}`);
      s.people.forEach(p => console.log(`      ${p.name}: balance ${p.net}`));
    });
    console.log(`History: ${yearsHistory.length} entries from the file, ${next.history.length} after merge.`);
    if (skipped.length) console.log(`Skipped (already present): ${skipped.join(', ')}`);
    if (!apply) { console.log('\nDry run. Add --apply to write.'); return; }

    const value = JSON.stringify({ rev: rev + 1, updatedAt: now, updatedBy: 'Import from old sheet', ledger: next });
    // One atomic compare-and-swap on the ledger row (fails cleanly if an admin saved meanwhile)...
    if (fresh) await prisma.setting.create({ data: { key: LEDGER_KEY, value, updatedBy: 'finance:seed' } });
    else {
      const res = await prisma.setting.updateMany({ where: { key: LEDGER_KEY, value: row!.value }, data: { value, updatedBy: 'finance:seed' } });
      if (res.count !== 1) throw new Error('An admin saved the ledger while seeding. Nothing was written: run it again.');
      // ...then keep the previous ledger as a restorable version (years only, like the API does).
      try {
        const snapRow = await prisma.setting.findUnique({ where: { key: SNAPSHOT_KEY } });
        let snaps: any[] = [];
        try { snaps = snapRow ? JSON.parse(snapRow.value) : []; } catch { snaps = []; }
        if (!Array.isArray(snaps)) snaps = [];
        snaps = snaps.map(x => ({ ...x, ledger: { ...x.ledger, history: [] } }));
        snaps.unshift({ rev, at: stored.updatedAt, by: stored.updatedBy, reason: 'before seed', ledger: { ...current, history: [] } });
        const snapValue = JSON.stringify(snaps.slice(0, MAX_SNAPSHOTS));
        await prisma.setting.upsert({ where: { key: SNAPSHOT_KEY }, create: { key: SNAPSHOT_KEY, value: snapValue, updatedBy: 'finance:seed' }, update: { value: snapValue, updatedBy: 'finance:seed' } });
      } catch (e: any) { console.warn('Seeded, but could not add the previous version to Versions: ' + (e.message || e)); }
    }
    console.log(`\nWritten. Ledger is now version ${rev + 1}.`);
  } finally {
    await prisma.$disconnect();
  }
}

main().catch(e => { console.error(e.message || e); process.exit(1); });
