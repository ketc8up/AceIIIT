// Finance tab of the admin panel: the partners' company money ledger.
// API: /api/admin/finance (api/src/finance/routes.ts). Maths: js/finance-core.js, which mirrors
// api/src/finance/ledger.ts (a test keeps them identical).
//
// Replaces the standalone sheet (github.com/apj21-s/aceiiit-company-money-datasheet). Same
// sections and the same calculation, plus: autosave with conflict detection, undo/redo, an
// edit history written by the server, restorable versions, real sales from verified orders
// (coupon discounts split per product automatically), a payout plan, checks, runway and a
// GST turnover meter.
//
// Loaded after js/admin.js and uses its page-level `token` and `logout`. Everything is built
// with DOM APIs and textContent (never innerHTML) so the page stays safe under the strict CSP.
// Nothing from the ledger is written to localStorage or sessionStorage.
'use strict';

(function () {
  const API = '/api/admin/finance';
  const core = window.AceFinanceCore;
  const viewEl = document.getElementById('view-finance');
  const rootEl = document.getElementById('finance-root');
  if (!viewEl || !rootEl || !core) return;

  const TABS = [
    ['overview', 'Overview'], ['streams', 'Revenue'], ['expenses', 'Expenses'], ['withdrawals', 'Withdrawals'],
    ['discounts', 'Discounts'], ['sales', 'Sales sync'], ['history', 'History'],
  ];
  const SECTION_LABEL = { people: 'Partners', streams: 'Revenue', discounts: 'Discounts', expenses: 'Expenses', withdrawals: 'Withdrawals', years: 'Workspace', budget: 'Budget', ledger: 'Ledger' };
  const FIELD_LABEL = { name: 'name', price: 'price', qty: 'quantity', shares: 'split', item: 'item', list: 'list price', discount: 'discount', amount: 'amount', by: 'person', done: 'status', notes: 'notes', date: 'date', note: 'note', category: 'category', paidFrom: 'paid from', productCode: 'product link', auto: 'auto sync' };
  const AUTOSAVE_MS = 1200;
  const MAX_UNDO = 100;

  const S = {
    loaded: false, loading: false, rev: 0, ledger: null, updatedBy: '', updatedAt: '',
    year: '', tab: 'overview', dirty: false, saving: false, saveError: '', conflict: null,
    undo: [], redo: [], lastEditKey: '', lastEditAt: 0, timer: null, editsSinceSend: 0,
    sales: {}, salesLoading: false, salesError: '', snapshots: null,
    historyFilter: { q: '', section: '', who: '' },
  };
  let updaters = [];

  // ── Helpers ──────────────────────────────────────────────────────────────
  const inr = new Intl.NumberFormat('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const inr0 = new Intl.NumberFormat('en-IN', { maximumFractionDigits: 0 });
  const fmt = n => '₹' + inr.format(Number(n) || 0);
  const fmtShort = n => '₹' + inr0.format(Number(n) || 0);
  const sheet = () => S.ledger.years[S.year];
  const person = id => sheet().people.find(p => p.id === id);
  const newId = p => p + '_' + Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
  const today = () => { const d = new Date(Date.now() + 5.5 * 3600e3); return d.toISOString().slice(0, 10); };

  function h(tag, attrs, ...kids) {
    const el = document.createElement(tag);
    if (attrs) Object.entries(attrs).forEach(([k, v]) => {
      if (v == null || v === false) return;
      if (k === 'class') el.className = v;
      else if (k === 'text') el.textContent = v;
      else if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
      else if (k === 'value') el.value = v;
      else if (k === 'checked') el.checked = !!v;
      else el.setAttribute(k, v === true ? '' : v);
    });
    kids.flat().forEach(k => { if (k == null || k === false) return; el.append(k instanceof Node ? k : document.createTextNode(String(k))); });
    return el;
  }
  // replaceChildren would print null/false as text: drop them first.
  function fill(el, ...kids) { el.replaceChildren(...kids.flat().filter(k => k != null && k !== false)); }
  const svg = (tag, attrs) => { const el = document.createElementNS('http://www.w3.org/2000/svg', tag); Object.entries(attrs || {}).forEach(([k, v]) => el.setAttribute(k, v)); return el; };
  const ago = iso => {
    if (!iso) return '';
    const s = Math.round((Date.now() - new Date(iso).getTime()) / 1000);
    if (s < 45) return 'just now';
    if (s < 3600) return Math.round(s / 60) + ' min ago';
    if (s < 86400) return Math.round(s / 3600) + ' h ago';
    return new Date(iso).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' });
  };
  const when = iso => iso ? new Date(iso).toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) : '';

  let toastTimer = null;
  function toast(msg, isError) {
    let el = document.getElementById('fin-toast');
    if (!el) { el = h('div', { id: 'fin-toast', class: 'fin-toast', role: 'status', 'aria-live': 'polite' }); document.body.append(el); }
    el.textContent = msg; el.classList.toggle('is-error', !!isError); el.hidden = false;
    clearTimeout(toastTimer); toastTimer = setTimeout(() => { el.hidden = true; }, 3200);
  }

  async function api(path, opts) {
    const res = await fetch(API + path, {
      method: (opts && opts.method) || 'GET',
      headers: { Authorization: 'Bearer ' + token, ...(opts && opts.body ? { 'Content-Type': 'application/json' } : {}) },
      body: opts && opts.body ? JSON.stringify(opts.body) : undefined,
    });
    if (res.status === 401) { logout('Session expired. Sign in again.'); throw new Error('Signed out'); }
    const data = await res.json().catch(() => ({}));
    if (!res.ok) { const err = new Error(data.error || 'Request failed'); err.status = res.status; err.data = data; throw err; }
    return data;
  }

  // ── Load / save ──────────────────────────────────────────────────────────
  function adopt(data) {
    S.rev = data.rev; S.ledger = data.ledger; S.updatedBy = data.updatedBy; S.updatedAt = data.updatedAt;
    if (!S.ledger.years[S.year]) S.year = S.ledger.currentYear;
  }

  async function load() {
    if (S.loading || !token) return;
    S.loading = true; render();
    try { adopt(await api('/')); S.loaded = true; S.dirty = false; S.undo = []; S.redo = []; loadSales(true); }
    catch (e) { S.saveError = e.message; }
    S.loading = false; render();
  }

  function scheduleSave() {
    clearTimeout(S.timer);
    S.timer = setTimeout(save, AUTOSAVE_MS);
  }

  async function save(extra) {
    clearTimeout(S.timer);
    if (S.saving) { S.pendingSave = true; return; }
    if (!S.dirty && !(extra && extra.force)) return;
    if (S.conflict) return;
    S.saving = true; S.saveError = ''; S.editsSinceSend = 0; paintStatus();
    S.ledger.currentYear = S.year;
    try {
      const action = (extra && extra.action) || S.pendingAction; S.pendingAction = '';
      const data = await api('/', { method: 'PUT', body: { baseRev: S.rev, ledger: S.ledger, reason: (extra && extra.reason) || action || 'edit', action } });
      S.rev = data.rev; S.updatedBy = data.updatedBy; S.updatedAt = data.updatedAt;
      // Keep the working copy (inputs are bound to its row objects); take the server's history.
      S.ledger.history = data.ledger.history;
      if (S.editsSinceSend === 0) S.dirty = false;
      if (S.tab === 'history' && !(document.activeElement && rootEl.contains(document.activeElement))) render();
      S.snapshots = null;
    } catch (e) {
      if (e.status === 409 && e.data && e.data.latest) { S.conflict = e.data; render(); }
      else S.saveError = e.message;
    }
    S.saving = false; paintStatus();
    if (S.pendingSave || (S.dirty && S.editsSinceSend > 0)) { S.pendingSave = false; scheduleSave(); }
  }

  // ── Editing, undo/redo ───────────────────────────────────────────────────
  function snapshot() { return JSON.stringify({ year: S.year, ledger: S.ledger }); }
  function pushUndo(key) {
    const now = Date.now();
    // Typing in one field is one undo step; a new field or a 1.5 s pause starts another.
    if (key && key === S.lastEditKey && now - S.lastEditAt < 1500) { S.lastEditAt = now; return; }
    S.undo.push(snapshot()); if (S.undo.length > MAX_UNDO) S.undo.shift();
    S.redo = []; S.lastEditKey = key || ''; S.lastEditAt = now;
  }
  function changed(structural) {
    S.dirty = true; S.editsSinceSend++;
    if (structural) render(); else refresh();
    scheduleSave();
  }
  function mutate(fn, key, structural) { pushUndo(key); fn(); changed(structural !== false); }
  function undoRedo(from, to) {
    if (!from.length) return;
    to.push(snapshot());
    const st = JSON.parse(from.pop());
    S.ledger = st.ledger; S.year = st.year; S.lastEditKey = '';
    changed(true);
  }

  // ── Rendering ────────────────────────────────────────────────────────────
  function refresh() {
    const sh = sheet(); const sum = core.computeSheet(sh);
    const ctx = { sh, sum, checks: core.checkSheet(sh, sum), plan: core.payoutPlan(sum), run: core.runway(sh, sum) };
    updaters.forEach(fn => fn(ctx));
    paintStatus();
  }
  function live(el, fn) { updaters.push(ctx => fn(el, ctx)); return el; }

  function render() {
    updaters = [];
    const kids = [];
    if (!S.loaded) {
      kids.push(h('div', { class: 'fin-empty' }, S.loading ? 'Loading the ledger…' : (S.saveError ? 'Could not load: ' + S.saveError : '')),
        S.saveError ? h('button', { class: 'fin-btn', onclick: load }, 'Try again') : null);
      fill(rootEl, ...kids); return;
    }
    kids.push(header());
    if (S.conflict) kids.push(conflictBanner());
    kids.push(tabBar());
    if (['overview', 'streams', 'expenses', 'withdrawals'].includes(S.tab)) kids.push(quickAdd());
    const panel = { overview, streams, expenses, withdrawals, discounts, sales: salesPanel, history }[S.tab]();
    kids.push(h('div', { class: 'fin-panel', id: 'fin-panel', role: 'tabpanel', 'aria-labelledby': 'fin-tab-' + S.tab }, panel));
    fill(rootEl, ...kids);
    refresh();
  }

  function header() {
    const years = Object.keys(S.ledger.years).sort((a, b) => b - a);
    const yearSel = h('select', { class: 'fin-year', 'aria-label': 'Year', onchange: e => { S.year = e.target.value; S.ledger.currentYear = S.year; render(); } },
      years.map(y => h('option', { value: y, selected: y === S.year }, y)));
    const status = h('span', { class: 'fin-status', id: 'fin-status', 'aria-live': 'polite' });
    const more = h('details', { class: 'fin-more' },
      h('summary', { class: 'fin-btn' }, 'More'),
      h('div', { class: 'fin-menu' },
        h('button', { onclick: newYearDialog }, 'New year workspace'),
        h('button', { onclick: importDialog }, 'Import from old sheet'),
        h('button', { onclick: exportCsv }, 'Export year as CSV'),
        h('button', { onclick: exportJson }, 'Download full backup (JSON)'),
        h('button', { onclick: printStatements }, 'Print partner statements'),
        h('button', { onclick: () => { S.tab = 'history'; render(); loadSnapshots(); } }, 'Versions and restore'),
        h('button', { class: 'danger', onclick: deleteYear, disabled: years.length < 2 }, `Delete ${S.year} workspace`)));
    return h('div', { class: 'fin-head' },
      h('div', { class: 'fin-title' }, h('h2', null, 'Company money'), yearSel),
      h('div', { class: 'fin-actions' },
        status,
        h('button', { class: 'fin-btn ghost', title: 'Undo (Ctrl+Z)', onclick: () => undoRedo(S.undo, S.redo), disabled: !S.undo.length, id: 'fin-undo' }, 'Undo'),
        h('button', { class: 'fin-btn ghost', title: 'Redo (Ctrl+Shift+Z)', onclick: () => undoRedo(S.redo, S.undo), disabled: !S.redo.length, id: 'fin-redo' }, 'Redo'),
        more));
  }

  function paintStatus() {
    const el = document.getElementById('fin-status');
    if (!el) return;
    let txt = ''; let cls = '';
    if (S.conflict) { txt = 'Not saved: newer version exists'; cls = 'bad'; }
    else if (S.saving) txt = 'Saving…';
    else if (S.saveError) { txt = 'Not saved: ' + S.saveError; cls = 'bad'; }
    else if (S.dirty) { txt = 'Unsaved changes'; cls = 'warn'; }
    else if (S.updatedAt) txt = `Saved ${ago(S.updatedAt)}${S.updatedBy ? ' by ' + S.updatedBy : ''}`;
    el.textContent = txt; el.className = 'fin-status ' + cls;
    const u = document.getElementById('fin-undo'); if (u) u.disabled = !S.undo.length;
    const r = document.getElementById('fin-redo'); if (r) r.disabled = !S.redo.length;
  }

  function conflictBanner() {
    const latest = S.conflict.latest;
    return h('div', { class: 'fin-banner bad', role: 'alert' },
      h('p', null, S.conflict.error),
      h('div', { class: 'fin-row' },
        h('button', { class: 'fin-btn', onclick: () => { adopt(latest); S.conflict = null; S.dirty = false; S.undo = []; S.redo = []; render(); toast('Loaded the latest version'); } }, 'Use the latest version'),
        h('button', { class: 'fin-btn ghost', onclick: () => { S.rev = latest.rev; S.conflict = null; save({ force: true, reason: 'overwrite after conflict' }); } }, 'Keep my version (overwrite)')));
  }

  function tabBar() {
    const checksCount = ctx => ctx.checks.filter(c => c.level !== 'info').length;
    return h('div', { class: 'fin-tabs', role: 'tablist', 'aria-label': 'Finance sections' }, TABS.map(([id, label]) => {
      const b = h('button', { role: 'tab', id: 'fin-tab-' + id, 'aria-selected': String(S.tab === id), class: S.tab === id ? 'active' : '', onclick: () => { S.tab = id; render(); if (id === 'sales') loadSales(); if (id === 'history' && !S.snapshots) loadSnapshots(); } }, label);
      if (id === 'overview') b.append(live(h('span', { class: 'fin-count' }), (el, ctx) => { const n = checksCount(ctx); el.textContent = n ? String(n) : ''; el.hidden = !n; el.title = n + ' things to check'; }));
      return b;
    }));
  }

  // ── Overview ─────────────────────────────────────────────────────────────
  function overview() {
    const sh = sheet();
    const hero = h('div', { class: 'fin-hero' },
      h('div', null,
        h('div', { class: 'fin-hero-label' }, 'Cash in the pool'),
        live(h('div', { class: 'fin-hero-num' }), (el, c) => { el.textContent = fmt(c.sum.cashInPool); el.classList.toggle('neg', c.sum.cashInPool < 0); }),
        live(h('div', { class: 'fin-hero-sub' }), (el, c) => {
          const r = c.run;
          el.textContent = r.months == null ? 'Add dated expenses or a monthly burn to see runway.' : `${r.months} months of runway at ${fmt(r.monthlyBurn)} a month (${r.source}).`;
        })),
      h('dl', { class: 'fin-stats' },
        stat('Revenue', c => fmt(c.sum.gross)),
        stat('Expenses', c => fmt(c.sum.expenses)),
        stat('Withdrawn', c => fmt(c.sum.withdrawals)),
        stat('Discounts given', c => fmt(c.sum.discountGiven))));

    const checks = live(h('div', { class: 'fin-checks' }), (el, c) => {
      const list = c.checks.filter(x => x.level !== 'info');
      const pending = c.checks.filter(x => x.level === 'info').length;
      el.classList.toggle('ok', !list.length);
      fill(el,
        list.length ? h('h3', null, `${list.length} thing${list.length > 1 ? 's' : ''} to check`) : h('p', null, h('span', { class: 'fin-dot ok', 'aria-hidden': 'true' }), 'Books balance: every stream splits to 100%, nobody is overdrawn, the pool is not negative.',
          pending ? ` ${pending} expense${pending > 1 ? 's' : ''} still pending.` : ''),
        list.length ? h('ul', null, list.map(x => h('li', { class: x.level }, h('span', { class: 'fin-dot', 'aria-hidden': 'true' }), x.message, ' ',
          h('button', { class: 'fin-link', onclick: () => { S.tab = x.section === 'people' ? 'overview' : x.section; render(); } }, 'Open')))) : null,
        list.length && pending ? h('p', { class: 'muted' }, `${pending} expense${pending > 1 ? 's' : ''} still pending.`) : null,
        driftNote());
    });

    // Partners
    const people = h('section', { class: 'fin-section' },
      h('div', { class: 'fin-section-head' }, h('h3', null, 'Partners'),
        h('button', { class: 'fin-btn ghost', onclick: addPerson, disabled: sh.people.length >= 12 }, 'Add partner')),
      live(h('div', { class: 'fin-splitbar', role: 'img' }), splitBar),
      h('div', { class: 'fin-table-wrap' }, h('table', { class: 'fin-table' },
        h('thead', null, h('tr', null, ['Partner', 'Share of revenue', 'Expense share', 'Out of pocket', 'Withdrawn', 'Balance', ''].map((t, i) => h('th', { class: i && i < 6 ? 'num' : '' }, t)))),
        h('tbody', null, sh.people.map((p, i) => h('tr', null,
          h('td', { 'data-label': 'Partner' }, h('span', { class: 'fin-swatch s' + (i % 8) }), textInput(p, 'name', 'people', 'Name')),
          calcCell('Share of revenue', c => fmt(pp(c, p.id).grossShare)),
          calcCell('Expense share', c => '− ' + fmt(pp(c, p.id).equalExpenseShare)),
          calcCell('Out of pocket', c => { const v = pp(c, p.id).reimbursable; return v ? '+ ' + fmt(v) : '–'; }),
          calcCell('Withdrawn', c => { const v = pp(c, p.id).withdrawn; return v ? '− ' + fmt(v) : '–'; }),
          live(h('td', { class: 'num strong', 'data-label': 'Balance' }), (el, c) => { const v = pp(c, p.id).net; el.textContent = fmt(v); el.classList.toggle('neg', v < 0); }),
          h('td', { class: 'row-actions' }, h('button', { class: 'fin-x', 'aria-label': 'Remove ' + p.name, onclick: () => removePerson(p), disabled: sh.people.length <= 1 }, 'Remove')))))))
    );

    const payouts = h('section', { class: 'fin-section' },
      h('div', { class: 'fin-section-head' }, h('h3', null, 'Payout plan'),
        h('p', { class: 'muted' }, 'What each partner can take out now so every balance reaches zero.')),
      live(h('div'), (el, c) => {
        const rows = c.plan.payouts;
        if (!rows.length) { fill(el, h('p', { class: 'muted' }, 'Everyone is settled. Nothing to pay out.')); return; }
        fill(el, 
          c.plan.covered ? null : h('p', { class: 'fin-banner warn' }, 'The pool cannot cover every balance yet, so payouts are scaled down in proportion.'),
          h('ul', { class: 'fin-payouts' }, rows.map(r => h('li', null,
            h('span', null, r.kind === 'pay' ? `Pay ${r.name}` : `${r.name} returns to pool`),
            h('strong', { class: 'num' }, fmt(r.amount)),
            r.kind === 'pay' ? h('button', { class: 'fin-link', onclick: () => recordPayout(r) }, 'Record as withdrawal') : null))));
      }));

    const budget = h('section', { class: 'fin-section' },
      h('div', { class: 'fin-section-head' }, h('h3', null, 'Runway settings')),
      h('div', { class: 'fin-inline-fields' },
        h('label', null, 'Keep in reserve (₹)', numInput(sh.budget, 'reserve', 'budget')),
        h('label', null, 'Monthly burn if no dated expenses (₹)', numInput(sh.budget, 'monthlyBurn', 'budget'))));

    if (!curSales() && !S.salesLoading) loadSales(true);
    return [hero, checks, people, flowChart(), h('div', { class: 'fin-grid' }, payouts, budget)];
  }
  const pp = (c, id) => c.sum.people.find(x => x.id === id) || {};
  function stat(label, fn) { return h('div', null, h('dt', null, label), live(h('dd', { class: 'num' }), (el, c) => { el.textContent = fn(c); })); }
  function calcCell(label, fn) { return live(h('td', { class: 'num', 'data-label': label }), (el, c) => { el.textContent = fn(c); }); }

  function splitBar(el, c) {
    const total = c.sum.people.reduce((a, p) => a + Math.max(0, p.grossShare), 0);
    el.setAttribute('aria-label', 'Share of revenue: ' + c.sum.people.map(p => `${p.name} ${fmt(p.grossShare)}`).join(', '));
    if (total <= 0) { fill(el, ); return; }
    fill(el, 
      h('div', { class: 'fin-bar' }, c.sum.people.map((p, i) => {
        const w = (Math.max(0, p.grossShare) / total) * 100;
        return w > 0 ? h('span', { class: 's' + (i % 8), style: `flex-basis:${w}%`, title: `${p.name}: ${fmt(p.grossShare)} (${w.toFixed(1)}%)` }) : null;
      })),
      h('div', { class: 'fin-bar-labels' }, c.sum.people.map((p, i) => h('span', null, h('span', { class: 'fin-swatch s' + (i % 8) }), `${p.name} ${(Math.max(0, p.grossShare) / total * 100).toFixed(1)}%`))));
  }

  // ── Generic inputs ───────────────────────────────────────────────────────
  function textInput(row, field, section, label, structural) {
    return h('input', { type: 'text', value: row[field] || '', 'aria-label': label, maxlength: field === 'notes' ? 1000 : 200, class: 'fin-in',
      oninput: e => { pushUndo(section + row.id + field); row[field] = e.target.value; changed(false); },
      onchange: structural ? () => render() : null });
  }
  function numInput(row, field, section, opts) {
    return h('input', { type: 'number', inputmode: 'decimal', step: (opts && opts.step) || '0.01', min: '0', value: row[field] ?? 0, class: 'fin-in num', 'aria-label': (opts && opts.label) || field,
      oninput: e => {
        pushUndo(section + (row.id || '') + field);
        let v = e.target.value === '' ? 0 : Number(e.target.value);
        if (!Number.isFinite(v)) v = 0;
        row[field] = field === 'qty' ? Math.max(0, Math.round(v)) : Math.round(v * 100) / 100;
        changed(false);
      } });
  }
  function personSelect(row, field, label) {
    return h('select', { class: 'fin-in', 'aria-label': label, onchange: e => mutate(() => { row[field] = e.target.value; }, '', false) },
      sheet().people.map(p => h('option', { value: p.id, selected: p.id === row[field] }, p.name)));
  }
  function delBtn(list, row, label) {
    return h('button', { class: 'fin-x', 'aria-label': 'Delete ' + label, onclick: () => {
      mutate(() => { const i = list.indexOf(row); if (i >= 0) list.splice(i, 1); });
      toast('Deleted. Undo with Ctrl+Z.');
    } }, 'Delete');
  }
  function sectionHead(title, desc, addLabel, onAdd, extra) {
    return h('div', { class: 'fin-section-head' }, h('div', null, h('h3', null, title), desc ? h('p', { class: 'muted' }, desc) : null),
      h('div', { class: 'fin-row' }, extra || null, addLabel ? h('button', { class: 'fin-btn', onclick: onAdd }, addLabel) : null));
  }

  // ── Revenue ──────────────────────────────────────────────────────────────
  function streams() {
    const sh = sheet();
    const cat = (curSales() && curSales().catalogue) || [];
    if (!curSales() && !S.salesLoading) loadSales(true);
    const rows = sh.streams.map(s => h('tr', { id: 'row-' + s.id },
      h('td', { 'data-label': 'Stream' }, textInput(s, 'name', 'streams', 'Stream name'),
        h('select', { class: 'fin-in fin-link-sel', 'aria-label': 'Linked product', title: 'Link to a product to compare with real sales', onchange: e => mutate(() => { s.productCode = e.target.value; if (!s.productCode) s.auto = false; }, '', true) },
          h('option', { value: '' }, 'Not linked to a product'),
          cat.map(p => h('option', { value: p.code, selected: p.code === s.productCode }, `${p.name} (${p.code})`)),
          s.productCode && !cat.some(p => p.code === s.productCode) ? h('option', { value: s.productCode, selected: true }, s.productCode) : null),
        s.productCode ? (() => {
          const shared = sh.streams.filter(x => x.productCode === s.productCode).length > 1;
          return h('label', { class: 'fin-sync', title: shared ? 'Another stream is linked to the same product (a combo split). Auto sync works with one stream per product.' : 'Quantity and average price follow verified sales every time this page loads.' },
            h('input', { type: 'checkbox', checked: s.auto && !shared, disabled: shared, onchange: e => { mutate(() => { s.auto = e.target.checked; }, '', true); if (e.target.checked) autoSync(); } }),
            shared ? ' Shared with another stream' : ' Keep in sync with sales');
        })() : null),
      h('td', { 'data-label': 'Price (₹)' }, numInput(s, 'price', 'streams', { label: 'Price' })),
      h('td', { 'data-label': 'Qty' }, numInput(s, 'qty', 'streams', { step: '1', label: 'Quantity' })),
      calcCell('Gross', c => fmt((c.sum.streams.find(x => x.id === s.id) || {}).gross)),
      sh.people.map(p => h('td', { 'data-label': p.name + ' %' }, (() => {
        const inp = h('input', { type: 'number', inputmode: 'decimal', step: '0.01', min: '0', max: '100', value: s.shares[p.id] ?? 0, class: 'fin-in num pct', 'aria-label': `${p.name} share of ${s.name}`,
          oninput: e => { pushUndo('streams' + s.id + 'shares' + p.id); s.shares[p.id] = Math.max(0, Math.min(100, Math.round((Number(e.target.value) || 0) * 100) / 100)); changed(false); } });
        return inp;
      })())),
      live(h('td', { class: 'num', 'data-label': 'Split' }), (el, c) => {
        const t = (c.sum.streams.find(x => x.id === s.id) || {}).shareTotal;
        el.textContent = t + '%'; el.classList.toggle('neg', Math.abs(t - 100) > 0.01 && s.price * s.qty > 0);
      }),
      h('td', { class: 'row-actions' },
        live(h('button', { class: 'fin-x', title: 'Make the split add up to 100% by adjusting the last partner', onclick: () => mutate(() => balanceSplit(s)) }, 'Fix %'), (el, c) => { const t = (c.sum.streams.find(x => x.id === s.id) || {}).shareTotal; el.hidden = Math.abs(t - 100) <= 0.01; }),
        delBtn(sh.streams, s, s.name || 'stream'))));
    const foot = h('tr', null, h('td', null, 'Total'), h('td'), calcCell('Qty', c => String(sh.streams.reduce((a, s) => a + s.qty, 0))), calcCell('Gross', c => fmt(c.sum.gross)),
      sh.people.map(p => calcCell(p.name, c => fmt(pp(c, p.id).grossShare))), h('td'), h('td'));
    return [
      sectionHead('Revenue streams', 'Price × quantity, split between partners by percentage. Link a stream to a product to check it against verified orders.', 'Add stream', addStream,
        h('button', { class: 'fin-btn ghost', onclick: () => { S.tab = 'sales'; render(); loadSales(); } }, 'Sync from sales')),
      h('div', { class: 'fin-table-wrap' }, h('table', { class: 'fin-table wide' },
        h('thead', null, h('tr', null, h('th', null, 'Stream'), h('th', { class: 'num' }, 'Price (₹)'), h('th', { class: 'num' }, 'Qty'), h('th', { class: 'num' }, 'Gross'),
          sh.people.map(p => h('th', { class: 'num' }, p.name + ' %')), h('th', { class: 'num' }, 'Split'), h('th'))),
        h('tbody', null, rows.length ? rows : emptyRow(5 + sh.people.length, 'No revenue yet. Add a stream or sync from sales.')),
        h('tfoot', null, foot))),
    ];
  }
  function emptyRow(cols, msg) { return h('tr', null, h('td', { colspan: cols, class: 'fin-empty-cell' }, msg)); }
  function defaultShares() {
    const sh = sheet(); const last = sh.streams[sh.streams.length - 1];
    const shares = {};
    sh.people.forEach((p, i) => { shares[p.id] = last ? (last.shares[p.id] || 0) : (i === sh.people.length - 1 ? Math.round((100 - Math.floor(100 / sh.people.length) * (sh.people.length - 1)) * 100) / 100 : Math.floor(100 / sh.people.length)); });
    return shares;
  }
  function addStream() { mutate(() => sheet().streams.push({ id: newId('s'), name: '', price: 0, qty: 0, shares: defaultShares(), productCode: '', auto: false })); focusLast(); }
  function balanceSplit(s) {
    const ids = sheet().people.map(p => p.id); if (!ids.length) return;
    const others = ids.slice(0, -1).reduce((a, id) => a + (s.shares[id] || 0), 0);
    s.shares[ids[ids.length - 1]] = Math.max(0, Math.round((100 - others) * 100) / 100);
  }
  function focusLast() { requestAnimationFrame(() => { const rows = rootEl.querySelectorAll('tbody tr'); const last = rows[rows.length - 1]; const inp = last && last.querySelector('input'); if (inp) inp.focus(); }); }

  // ── Expenses ─────────────────────────────────────────────────────────────
  function expenses() {
    const sh = sheet();
    const rows = sh.expenses.map(e => h('tr', { id: 'row-' + e.id, class: e.done ? '' : 'pending' },
      h('td', { 'data-label': 'Expense' }, textInput(e, 'name', 'expenses', 'Expense')),
      h('td', { 'data-label': 'Date' }, dateInput(e, 'expenses')),
      h('td', { 'data-label': 'Category' }, h('input', { type: 'text', class: 'fin-in', list: 'fin-cats', value: e.category, 'aria-label': 'Category', maxlength: 40, oninput: ev => { pushUndo('expenses' + e.id + 'category'); e.category = ev.target.value; changed(false); } })),
      h('td', { 'data-label': 'Amount (₹)' }, numInput(e, 'amount', 'expenses', { label: 'Amount' })),
      h('td', { 'data-label': 'Paid by' }, personSelect(e, 'by', 'Paid by')),
      h('td', { 'data-label': 'Paid from' }, h('select', { class: 'fin-in', 'aria-label': 'Paid from', onchange: ev => mutate(() => { e.paidFrom = ev.target.value; }, '', false) },
        h('option', { value: 'pool', selected: e.paidFrom !== 'personal' }, 'Company pool'), h('option', { value: 'personal', selected: e.paidFrom === 'personal' }, 'Own pocket (reimburse)'))),
      h('td', { 'data-label': 'Status' }, h('select', { class: 'fin-in', 'aria-label': 'Status', onchange: ev => mutate(() => { e.done = ev.target.value === 'true'; }, '', true) },
        h('option', { value: 'true', selected: e.done }, 'Done'), h('option', { value: 'false', selected: !e.done }, 'Pending'))),
      h('td', { 'data-label': 'Notes' }, textInput(e, 'notes', 'expenses', 'Notes')),
      h('td', { class: 'row-actions' }, delBtn(sh.expenses, e, e.name || 'expense'))));
    const cats = [...new Set(Object.values(S.ledger.years).flatMap(y => y.expenses.map(e => e.category)).filter(Boolean))];
    const byCat = live(h('p', { class: 'muted' }), (el, c) => {
      const m = {}; c.sh.expenses.forEach(e => { const k = e.category || 'Uncategorised'; m[k] = (m[k] || 0) + e.amount; });
      const parts = Object.entries(m).sort((a, b) => b[1] - a[1]).map(([k, v]) => `${k} ${fmtShort(v)}`);
      el.textContent = parts.length ? 'By category: ' + parts.join(' · ') : '';
    });
    return [
      sectionHead('Investments and expenses', 'Split equally between all partners. Choose "Own pocket" when a partner paid personally: they are credited the full amount.', 'Add expense',
        () => { mutate(() => sh.expenses.push({ id: newId('e'), name: '', amount: 0, by: sh.people[0] ? sh.people[0].id : '', done: true, notes: '', date: today(), category: '', paidFrom: 'pool' })); focusLast(); }),
      byCat,
      h('datalist', { id: 'fin-cats' }, ['Marketing', 'Hosting and domain', 'Tools', 'Team', 'Content'].concat(cats).filter((v, i, a) => a.indexOf(v) === i).map(v => h('option', { value: v }))),
      h('div', { class: 'fin-table-wrap' }, h('table', { class: 'fin-table wide' },
        h('thead', null, h('tr', null, ['Expense', 'Date', 'Category', 'Amount (₹)', 'Paid by', 'Paid from', 'Status', 'Notes', ''].map((t, i) => h('th', { class: i === 3 ? 'num' : '' }, t)))),
        h('tbody', null, rows.length ? rows : emptyRow(9, 'No expenses recorded for this year.')),
        h('tfoot', null, h('tr', null, h('td', null, 'Total'), h('td'), h('td'), calcCell('Total', c => fmt(c.sum.expenses)), live(h('td', { colspan: 5, class: 'muted' }), (el, c) => { el.textContent = `${fmt(c.sum.equalExpenseShare)} per partner`; }))))),
    ];
  }
  function dateInput(row, section) {
    return h('input', { type: 'date', class: 'fin-in', value: row.date || '', 'aria-label': 'Date', onchange: e => mutate(() => { row.date = e.target.value; }, section + row.id + 'date', false) });
  }

  // ── Withdrawals ──────────────────────────────────────────────────────────
  function withdrawals() {
    const sh = sheet();
    const sorted = sh.withdrawals.slice().sort((a, b) => (b.date || '9').localeCompare(a.date || '9'));
    const rows = sorted.map(w => h('tr', { id: 'row-' + w.id },
      h('td', { 'data-label': 'Date' }, dateInput(w, 'withdrawals')),
      h('td', { 'data-label': 'Partner' }, personSelect(w, 'by', 'Partner')),
      h('td', { 'data-label': 'Amount (₹)' }, numInput(w, 'amount', 'withdrawals', { label: 'Amount' })),
      h('td', { 'data-label': 'Note' }, textInput(w, 'note', 'withdrawals', 'Note')),
      h('td', { class: 'row-actions' }, delBtn(sh.withdrawals, w, 'withdrawal'))));
    const avail = live(h('ul', { class: 'fin-avail' }), (el, c) => {
      fill(el, ...c.sum.people.map((p, i) => h('li', null, h('span', { class: 'fin-swatch s' + (i % 8) }), p.name,
        h('span', { class: 'num' + (p.net < 0 ? ' neg' : '') }, p.net < 0 ? `overdrawn ${fmt(-p.net)}` : `${fmt(p.net)} available`),
        h('span', { class: 'muted num' }, `${fmt(p.withdrawn)} taken`))));
    });
    return [
      sectionHead('Withdrawals', 'Money a partner took out of the pool. Newest first.', 'Add withdrawal',
        () => { mutate(() => sh.withdrawals.push({ id: newId('w'), date: today(), amount: 0, by: sh.people[0] ? sh.people[0].id : '', note: '' })); requestAnimationFrame(() => { const i = rootEl.querySelector('tbody tr input[type=number]'); if (i) i.focus(); }); }),
      avail,
      h('div', { class: 'fin-table-wrap' }, h('table', { class: 'fin-table' },
        h('thead', null, h('tr', null, ['Date', 'Partner', 'Amount (₹)', 'Note', ''].map((t, i) => h('th', { class: i === 2 ? 'num' : '' }, t)))),
        h('tbody', null, rows.length ? rows : emptyRow(5, 'No withdrawals yet.')),
        h('tfoot', null, h('tr', null, h('td', null, 'Total'), h('td'), calcCell('Total', c => fmt(c.sum.withdrawals)), h('td'), h('td'))))),
    ];
  }

  function recordPayout(r) {
    mutate(() => sheet().withdrawals.push({ id: newId('w'), date: today(), amount: r.amount, by: r.personId, note: 'Payout plan' }));
    toast(`Recorded ${fmt(r.amount)} for ${r.name}. Undo with Ctrl+Z.`);
  }

  // ── Discounts ────────────────────────────────────────────────────────────
  function discounts() {
    const sh = sheet();
    const rows = sh.discounts.map(d => h('tr', { id: 'row-' + d.id },
      h('td', { 'data-label': 'Item' }, textInput(d, 'item', 'discounts', 'Item')),
      h('td', { 'data-label': 'List price (₹)' }, numInput(d, 'list', 'discounts', { label: 'List price' })),
      h('td', { 'data-label': 'Discount (₹)' }, numInput(d, 'discount', 'discounts', { label: 'Discount' })),
      calcCell('Net', () => fmt(d.list - d.discount)),
      calcCell('Off', () => d.list ? (d.discount / d.list * 100).toFixed(1) + '%' : '–'),
      h('td', { class: 'row-actions' }, delBtn(sh.discounts, d, d.item || 'discount'))));
    return [
      sectionHead('Discount reference', 'Reference only: not part of the split. Sales sync fills real coupon discounts per product.', 'Add row',
        () => { mutate(() => sh.discounts.push({ id: newId('d'), item: '', list: 0, discount: 0 })); focusLast(); }),
      h('div', { class: 'fin-table-wrap' }, h('table', { class: 'fin-table' },
        h('thead', null, h('tr', null, ['Item', 'List price (₹)', 'Discount (₹)', 'Net', 'Off', ''].map((t, i) => h('th', { class: i && i < 5 ? 'num' : '' }, t)))),
        h('tbody', null, rows.length ? rows : emptyRow(6, 'No discount rows.')),
        h('tfoot', null, h('tr', null, h('td', null, 'Total'), calcCell('List', c => fmt(c.sum.listValue)), calcCell('Discount', c => fmt(c.sum.discountGiven)), calcCell('Net', c => fmt(c.sum.listValue - c.sum.discountGiven)),
          calcCell('Off', c => c.sum.listValue ? (c.sum.discountGiven / c.sum.listValue * 100).toFixed(1) + '%' : '–'), h('td'))))),
    ];
  }

  // ── Smart helpers: links, auto sync, drift ───────────────────────────────
  const STOP = new Set(['the', 'and', 'paid', 'series', 'pack', 'plus', 'only', 'test', 'tests', 'course']);
  const tokens = t => new Set(String(t || '').toLowerCase().split(/[^a-z0-9]+/).filter(w => w.length > 1 && !STOP.has(w)));
  /** Best unlinked stream for a product by shared words in the name or code (e.g. "Mock Test" for MOCK_SERIES). */
  function suggestStream(p) {
    const pt = new Set([...tokens(p.productName), ...tokens(p.productCode)]);
    let best = null; let bestScore = 0;
    sheet().streams.filter(s => !s.productCode).forEach(s => {
      const st = tokens(s.name); if (!st.size) return;
      const shared = [...st].filter(w => pt.has(w)).length;
      const score = shared / new Set([...st, ...pt]).size;
      if (shared && score > bestScore) { best = s; bestScore = score; }
    });
    return bestScore >= 0.25 ? best : null;
  }
  function linkStream(s, p) { mutate(() => { s.productCode = p.productCode; }); toast(`Linked "${s.name}" to ${p.productName}.`); }

  /** Streams marked "keep in sync" follow verified sales (one stream per product only). */
  function autoSync() {
    const rep0 = curSales(); if (!rep0 || S.conflict) return;
    const sh = sheet(); const changes = [];
    sh.streams.filter(s => s.auto && s.productCode).forEach(s => {
      if (sh.streams.filter(x => x.productCode === s.productCode).length !== 1) return;
      const p = rep0.products.find(x => x.productCode === s.productCode);
      const qty = p ? p.qty : 0; const price = p && p.qty ? Math.round(p.collected / p.qty * 100) / 100 : s.price;
      if (s.qty !== qty || Math.abs(s.price - price) >= 0.01) changes.push([s, qty, price]);
    });
    if (!changes.length) return;
    mutate(() => changes.forEach(([s, qty, price]) => { s.qty = qty; s.price = price; }));
    S.pendingAction = 'sync';
    toast(`Synced ${changes.map(c => c[0].name || 'stream').join(', ')} from verified sales.`);
  }

  /** Linked products whose ledger revenue differs from what was actually collected. */
  function drift() {
    const rep0 = curSales(); if (!rep0) return [];
    const sh = sheet();
    return rep0.products.map(p => {
      const ls = sh.streams.filter(s => s.productCode && s.productCode === p.productCode);
      if (!ls.length) return null;
      const d = Math.round((p.collected - ls.reduce((a, s) => a + s.price * s.qty, 0)) * 100) / 100;
      return Math.abs(d) >= 0.01 ? { p, d } : null;
    }).filter(Boolean);
  }
  function driftNote() {
    const list = drift();
    const rep0 = curSales();
    const unlinked = rep0 ? rep0.products.filter(p => !sheet().streams.some(s => s.productCode === p.productCode)).length : 0;
    if (!list.length && !unlinked) return null;
    return h('p', { class: 'fin-drift' },
      list.length ? `${list.map(x => `${x.p.productName} ${x.d > 0 ? 'has ' + fmt(x.d) + ' more in verified sales than' : 'is ' + fmt(-x.d) + ' higher in the ledger than in'} ${x.d > 0 ? 'the ledger' : 'sales'}`).join('; ')}. ` : '',
      unlinked ? `${unlinked} product${unlinked > 1 ? 's are' : ' is'} not linked to a stream yet. ` : '',
      h('button', { class: 'fin-link', onclick: () => { S.tab = 'sales'; render(); } }, 'Review in Sales sync'));
  }

  // ── Money in vs out per month ────────────────────────────────────────────
  function flowChart() {
    return live(h('section', { class: 'fin-section' }), (el, c) => {
      const rep0 = curSales();
      const months = periodMonths(S.year);
      const inM = months.map(m => (rep0 ? (rep0.months.find(x => x.month === m) || {}).collected || 0 : 0));
      const outM = months.map(m => c.sh.expenses.filter(e => e.date.startsWith(m) && e.paidFrom !== 'personal').reduce((a, e) => a + e.amount, 0)
        + c.sh.withdrawals.filter(w => w.date.startsWith(m)).reduce((a, w) => a + w.amount, 0));
      const undated = c.sh.withdrawals.filter(w => !w.date).length + c.sh.expenses.filter(e => !e.date).length;
      if (!inM.some(Boolean) && !outM.some(Boolean)) { fill(el); return; }
      const max = Math.max(1, ...inM, ...outM);
      const W = 720, H = 190, pl = 8, pr = 8, pt = 24, pb = 26, bw = (W - pl - pr) / months.length;
      const g = svg('svg', { viewBox: `0 0 ${W} ${H}`, class: 'fin-chart', role: 'img', 'aria-label': `Money in and out per month, ${periodText(S.year)}` });
      g.append(svg('line', { x1: pl, x2: W - pr, y1: H - pb, y2: H - pb, class: 'axis' }));
      const tip = h('div', { class: 'fin-tip', hidden: true });
      const nowKey = new Date().toISOString().slice(0, 7);
      const bar = (x0, x1, v, cls) => {
        const bh = (v / max) * (H - pt - pb); if (bh <= 0) return;
        const r = Math.min(4, bh), yb = H - pb, yt = yb - bh;
        g.append(svg('path', { d: `M${x0},${yb} V${yt + r} Q${x0},${yt} ${x0 + r},${yt} H${x1 - r} Q${x1},${yt} ${x1},${yt + r} V${yb} Z`, class: cls }));
      };
      const peak = inM.indexOf(Math.max(...inM));
      months.forEach((m, i) => {
        const x = pl + i * bw, mid = x + bw / 2;
        bar(x + bw * 0.14, mid - 1, inM[i], 'bar' + (m === nowKey ? ' current' : ''));
        bar(mid + 1, x + bw * 0.86, outM[i], 'bar out' + (m === nowKey ? ' current' : ''));
        if (i === peak && inM[i] > 0) { const t = svg('text', { x: x + bw * 0.32, y: H - pb - (inM[i] / max) * (H - pt - pb) - 8, class: 'val', 'text-anchor': 'middle' }); t.textContent = fmtShort(inM[i]); g.append(t); }
        const label = monthLabel(m, months);
        const lt = svg('text', { x: mid, y: H - 8, class: 'lbl' + (m === nowKey ? ' now' : ''), 'text-anchor': 'middle' }); lt.textContent = label; g.append(lt);
        const hit = svg('rect', { x, y: 0, width: bw, height: H, class: 'hit', tabindex: '0', 'aria-label': `${label}: in ${fmt(inM[i])}, out ${fmt(outM[i])}` });
        const show = () => { tip.textContent = `${label}: in ${fmt(inM[i])} · out ${fmt(outM[i])} · net ${fmt(inM[i] - outM[i])}`; tip.hidden = false; tip.style.left = (mid / W * 100) + '%'; };
        hit.addEventListener('mouseenter', show); hit.addEventListener('focus', show);
        hit.addEventListener('mouseleave', () => { tip.hidden = true; }); hit.addEventListener('blur', () => { tip.hidden = true; });
        g.append(hit);
      });
      const totIn = inM.reduce((a, b) => a + b, 0), totOut = outM.reduce((a, b) => a + b, 0);
      fill(el,
        h('div', { class: 'fin-section-head' }, h('h3', null, 'Money in and out per month'),
          h('div', { class: 'fin-legend' }, h('span', null, h('span', { class: 'fin-swatch s0' }), `In: verified sales ${fmtShort(totIn)}`), h('span', null, h('span', { class: 'fin-swatch s1' }), `Out: pool expenses and withdrawals ${fmtShort(totOut)}`))),
        h('div', { class: 'fin-chart-wrap' }, g, tip),
        rep0 ? null : h('p', { class: 'muted small' }, 'Sales are loading, so money in is not shown yet.'),
        undated ? h('p', { class: 'muted small' }, `${undated} undated row${undated > 1 ? 's are' : ' is'} not in the chart.`) : null);
    });
  }

  // ── Quick add ────────────────────────────────────────────────────────────
  /**
   * Parses one line like "Arco paid 499 domain personally", "Priyanshu withdrew 2k yesterday" or
   * "sold 3 mock test". Returns a preview and an apply function, or null when it can't tell.
   */
  function parseQuick(text) {
    const sh = sheet(); let t = ' ' + text.trim().toLowerCase() + ' ';
    if (!t.trim()) return null;
    let date = today();
    const iso = t.match(/\b(\d{4}-\d{2}-\d{2})\b/);
    if (iso) { date = iso[1]; t = t.replace(iso[0], ' '); }
    else if (/\byesterday\b/.test(t)) { date = new Date(Date.now() + 5.5 * 3600e3 - 86400e3).toISOString().slice(0, 10); t = t.replace(/\byesterday\b/, ' '); }
    else {
      const dm = t.match(/\b(?:on\s+)?(\d{1,2})\s*(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\b/);
      if (dm) { const mi = 'janfebmaraprmayjunjulaugsepoctnovdec'.indexOf(dm[2]) / 3 + 1; date = `${S.year}-${String(mi).padStart(2, '0')}-${String(dm[1]).padStart(2, '0')}`; t = t.replace(dm[0], ' '); }
      t = t.replace(/\btoday\b/, ' ');
    }
    const who = sh.people.find(p => new RegExp('\\b' + p.name.toLowerCase().replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '\\b').test(t));
    if (who) t = t.replace(new RegExp('\\b' + who.name.toLowerCase().replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '\\b'), ' ');
    const sold = t.match(/\b(?:sold|sale|sales)\s+(\d+)\s+(.+?)\s*$/);
    if (sold) {
      const want = tokens(sold[2]);
      const st = sh.streams.map(s => [s, [...tokens(s.name)].filter(w => want.has(w)).length]).sort((a, b) => b[1] - a[1])[0];
      if (!st || !st[1]) return { error: `No stream matches "${sold[2].trim()}".` };
      const n = Number(sold[1]);
      return { label: `Revenue: ${st[0].name} quantity ${st[0].qty} → ${st[0].qty + n}`, apply: () => { st[0].qty += n; } };
    }
    const am = t.match(/(?:₹|rs\.?\s*)?(\d+(?:[.,]\d+)?)\s*(k|thousand|l|lakh)?\b/);
    if (!am) return { error: 'Add an amount, for example 499 or 2k.' };
    let amount = Number(am[1].replace(',', '.')) * (am[2] ? (/^l/.test(am[2]) ? 100000 : 1000) : 1);
    amount = Math.round(amount * 100) / 100;
    t = t.replace(am[0], ' ');
    const isW = /\b(withdrew|withdraw|withdrawal|took|take|payout|cashed|cash out)\b/.test(t);
    const personal = /\b(personally|own pocket|from pocket|my pocket|himself|herself|themselves)\b/.test(t);
    t = t.replace(/\b(withdrew|withdraw|withdrawal|took|take|payout|cashed|cash out|paid|pay|spent|spend|bought|buy|expense|for|on|personally|own pocket|from pocket|my pocket|himself|herself|themselves|from|pool|rs|inr)\b/g, ' ').replace(/[₹]/g, ' ').replace(/\s+/g, ' ').trim();
    const name = t ? t.charAt(0).toUpperCase() + t.slice(1) : '';
    const by = who || sh.people[0];
    if (!by) return { error: 'Add a partner first.' };
    if (isW) return { label: `Withdrawal: ${by.name} took ${fmt(amount)} on ${date}${name ? ' (' + name + ')' : ''}`, apply: () => sh.withdrawals.push({ id: newId('w'), date, amount, by: by.id, note: name }) };
    if (!name) return { error: 'Say what the expense was for, for example "Arco paid 499 domain".' };
    return { label: `Expense: ${name} ${fmt(amount)}, paid by ${by.name} from ${personal ? 'own pocket (credited back)' : 'the company pool'}, ${date}`,
      apply: () => sh.expenses.push({ id: newId('e'), name, amount, by: by.id, done: true, notes: '', date, category: guessCategory(name), paidFrom: personal ? 'personal' : 'pool' }) };
  }
  function guessCategory(name) {
    const n = name.toLowerCase();
    const known = Object.values(S.ledger.years).flatMap(y => y.expenses).find(e => e.category && e.name.toLowerCase() === n);
    if (known) return known.category;
    if (/domain|hosting|vercel|server|supabase|email/.test(n)) return 'Hosting and domain';
    if (/reel|boost|ads?|promo|instagram|marketing/.test(n)) return 'Marketing';
    if (/party|biryani|food|treat|dinner|lunch/.test(n)) return 'Team';
    return '';
  }
  function quickAdd() {
    const preview = h('span', { class: 'fin-quick-preview muted small', 'aria-live': 'polite' }, 'Try: Arco paid 499 domain personally · Priyanshu withdrew 2k yesterday · sold 3 mock test');
    let parsed = null;
    const input = h('input', { type: 'text', class: 'fin-in', placeholder: 'Quick add an expense, withdrawal or sale', 'aria-label': 'Quick add', autocomplete: 'off', maxlength: 200,
      oninput: e => { parsed = parseQuick(e.target.value); preview.textContent = !e.target.value.trim() ? '' : parsed ? (parsed.error || parsed.label + '. Press Enter to add.') : ''; preview.classList.toggle('neg', !!(parsed && parsed.error)); },
      onkeydown: e => {
        if (e.key !== 'Enter') return;
        e.preventDefault();
        if (!parsed || parsed.error) return;
        const label = parsed.label;
        mutate(parsed.apply);
        toast('Added. ' + label + '. Undo with Ctrl+Z.');
        requestAnimationFrame(() => { const i = rootEl.querySelector('.fin-quick input'); if (i) i.focus(); });
      } });
    return h('div', { class: 'fin-quick' }, input, preview);
  }

  // ── Partner statements (print) ───────────────────────────────────────────
  function printStatements() {
    const sh = sheet(); const sum = core.computeSheet(sh);
    const box = h('div', { id: 'fin-print' });
    sum.people.forEach(p => {
      const streamsRows = sh.streams.filter(s => (s.shares[p.id] || 0) > 0).map(s => h('tr', null, h('td', null, s.name), h('td', { class: 'num' }, `${s.qty} × ${fmt(s.price)}`), h('td', { class: 'num' }, `${s.shares[p.id]}%`), h('td', { class: 'num' }, fmt(s.price * s.qty * s.shares[p.id] / 100))));
      const wd = sh.withdrawals.filter(w => w.by === p.id).sort((a, b) => a.date.localeCompare(b.date));
      box.append(h('section', { class: 'fin-statement' },
        h('h1', null, `${p.name}: statement for ${S.year}`),
        h('p', null, `AceIIIT company money. Printed ${new Date().toLocaleDateString('en-IN', { day: 'numeric', month: 'long', year: 'numeric' })}, ledger version ${S.rev}.`),
        h('table', null, h('tbody', null,
          h('tr', null, h('td', null, 'Share of revenue'), h('td', { class: 'num' }, fmt(p.grossShare))),
          h('tr', null, h('td', null, `Equal share of expenses (${fmt(sum.expenses)} / ${sum.people.length})`), h('td', { class: 'num' }, '− ' + fmt(p.equalExpenseShare))),
          p.reimbursable ? h('tr', null, h('td', null, 'Paid from own pocket, credited back'), h('td', { class: 'num' }, '+ ' + fmt(p.reimbursable))) : null,
          h('tr', null, h('td', null, 'Withdrawn'), h('td', { class: 'num' }, '− ' + fmt(p.withdrawn))),
          h('tr', { class: 'total' }, h('td', null, p.net < 0 ? 'Owes the pool' : 'Balance still due'), h('td', { class: 'num' }, fmt(Math.abs(p.net)))))),
        h('h2', null, 'Revenue share by stream'),
        h('table', null, h('thead', null, h('tr', null, h('th', null, 'Stream'), h('th', { class: 'num' }, 'Sold'), h('th', { class: 'num' }, 'Share'), h('th', { class: 'num' }, 'Amount'))), h('tbody', null, streamsRows)),
        h('h2', null, 'Withdrawals'),
        wd.length ? h('table', null, h('tbody', null, wd.map(w => h('tr', null, h('td', null, w.date || 'no date'), h('td', null, w.note || ''), h('td', { class: 'num' }, fmt(w.amount)))))) : h('p', null, 'None.')));
    });
    document.body.append(box);
    const done = () => { box.remove(); window.removeEventListener('afterprint', done); };
    window.addEventListener('afterprint', done);
    window.print();
  }

  // ── Sales period ─────────────────────────────────────────────────────────
  // Each workspace collects the verified payments whose verification date (IST) falls in its period.
  // No period set = the calendar year, so a batch that sells from July can say 1 Jul to 30 Jun instead.
  function istDay(d) { return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata', year: 'numeric', month: '2-digit', day: '2-digit' }).format(d || new Date()); }
  function periodOf(y) { const p = (S.ledger.years[y] || {}).period; return p && p.from ? p : { from: `${y}-01-01`, to: `${y}-12-31` }; }
  function isCustom(y) { const p = (S.ledger.years[y] || {}).period; return !!(p && p.from); }
  function dayText(d) { return new Date(d + 'T00:00:00').toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' }); }
  function periodText(y) { const p = periodOf(y); return isCustom(y) ? `${dayText(p.from)} to ${dayText(p.to)}` : `calendar ${y}`; }
  function shiftYear(d) { const [y, m, dd] = d.split('-'); const n = `${Number(y) + 1}-${m}-${m === '02' && dd === '29' ? '28' : dd}`; return n; }
  function periodMonths(y) {
    const p = periodOf(y); const out = [];
    let [yy, mm] = p.from.slice(0, 7).split('-').map(Number);
    while (`${yy}-${String(mm).padStart(2, '0')}` <= p.to.slice(0, 7)) { out.push(`${yy}-${String(mm).padStart(2, '0')}`); if (mm === 12) { yy++; mm = 1; } else mm++; }
    return out;
  }
  function monthLabel(m, all) {
    const short = new Date(m + '-01T00:00:00').toLocaleDateString('en-IN', { month: 'short' });
    const spans = all.length && all[0].slice(0, 4) !== all[all.length - 1].slice(0, 4);
    return spans && (m === all[0] || m.endsWith('-01')) ? `${short} ${m.slice(2, 4)}` : short;
  }
  function curSales() {
    const r = S.sales[S.year]; const p = periodOf(S.year);
    return r && r.period && r.period.from === p.from && r.period.to === p.to ? r : null;
  }
  function overlapsWith(y) {
    const a = periodOf(y);
    return Object.keys(S.ledger.years).filter(o => o !== y).filter(o => { const b = periodOf(o); return a.from <= b.to && b.from <= a.to; });
  }
  function periodEditor() {
    const p = periodOf(S.year);
    const from = h('input', { type: 'date', class: 'fin-in', value: p.from, 'aria-label': 'Sales from' });
    const to = h('input', { type: 'date', class: 'fin-in', value: p.to, 'aria-label': 'Sales to' });
    const msg = h('span', { class: 'muted small', role: 'status' });
    const apply = () => {
      if (!from.value || !to.value || from.value > to.value) { msg.textContent = 'The start date must be on or before the end date.'; return; }
      if ((Date.parse(to.value) - Date.parse(from.value)) / 864e5 > 800) { msg.textContent = 'Keep a period under about two years.'; return; }
      const calendar = from.value === `${S.year}-01-01` && to.value === `${S.year}-12-31`;
      mutate(() => { sheet().period = calendar ? { from: '', to: '' } : { from: from.value, to: to.value }; });
      loadSales(true);
    };
    from.addEventListener('change', apply); to.addEventListener('change', apply);
    const clash = overlapsWith(S.year);
    return h('section', { class: 'fin-section fin-period' },
      h('div', { class: 'fin-row' },
        h('label', null, 'Sales from', from), h('label', null, 'to', to),
        isCustom(S.year) ? h('button', { class: 'fin-link', onclick: () => { mutate(() => { sheet().period = { from: '', to: '' }; }); loadSales(true); } }, `Use calendar ${S.year}`) : null),
      h('p', { class: 'muted small' }, `A payment counts in ${S.year} when it is verified inside these dates. Pending, rejected and cancelled payments never count.`),
      clash.length ? h('p', { class: 'fin-warn', role: 'alert' }, `This period overlaps ${clash.join(', ')}. A payment verified in both ranges would count in both workspaces. Move the dates so they do not overlap.`) : null,
      msg);
  }

  // ── Sales sync ───────────────────────────────────────────────────────────
  async function loadSales(quiet) {
    const year = S.year;
    if (S.salesLoading) return;
    S.salesLoading = true; S.salesError = '';
    if (!quiet && S.tab === 'sales') render();
    const pr = (S.ledger.years[year] || {}).period;
    const q = pr && pr.from ? `&from=${encodeURIComponent(pr.from)}&to=${encodeURIComponent(pr.to)}` : '';
    try { S.sales[year] = await api('/sales?year=' + encodeURIComponent(year) + q); }
    catch (e) { S.salesError = e.message; }
    S.salesLoading = false;
    // The period (or workspace) changed while this request was out: fetch again for the current one.
    const now = (S.ledger.years[S.year] || {}).period;
    if (!S.salesError && (year !== S.year || JSON.stringify(now || {}) !== JSON.stringify(pr || {}))) { loadSales(true); return; }
    if (curSales() && year === S.year) autoSync();
    const typing = document.activeElement && rootEl.contains(document.activeElement) && document.activeElement.matches('input, textarea, select');
    if (S.tab === 'sales' || (!typing && ['streams', 'overview'].includes(S.tab))) render();
  }

  function salesPanel() {
    const rep = curSales();
    const sugg = rep0 => rep0 ? rep0.products.map(p => [p, suggestStream(p)]).filter(([p, st]) => st && !sheet().streams.some(x => x.productCode === p.productCode)) : [];
    const pairs = sugg(rep);
    const head = sectionHead('Sales sync', `Verified payments from ${periodText(S.year)}, by the date each payment was verified, one per order. Coupon discounts are split across the products in an order by list price.`, null, null,
      [pairs.length ? h('button', { class: 'fin-btn', onclick: () => { mutate(() => pairs.forEach(([p, st]) => { if (!st.productCode) st.productCode = p.productCode; })); toast(`Linked ${pairs.length} stream${pairs.length > 1 ? 's' : ''} by name. Check them on the Revenue tab.`); } }, `Link ${pairs.length} suggested`) : null,
       h('button', { class: 'fin-btn ghost', onclick: () => loadSales(), disabled: S.salesLoading }, S.salesLoading ? 'Loading…' : 'Refresh')]);
    if (!rep) return [head, periodEditor(), h('p', { class: 'muted' }, S.salesError ? 'Could not load sales: ' + S.salesError : 'Loading sales…')];
    const sh = sheet();
    const linked = code => sh.streams.filter(s => s.productCode && s.productCode === code);

    const rows = rep.products.map(p => {
      const ls = p.productCode ? linked(p.productCode) : [];
      const ledgerQty = ls.reduce((a, s) => a + s.qty, 0);
      const ledgerGross = ls.reduce((a, s) => a + s.price * s.qty, 0);
      const diff = Math.round((p.collected - ledgerGross) * 100) / 100;
      return h('tr', null,
        h('td', { 'data-label': 'Product' }, p.productName, h('div', { class: 'muted small' }, p.productCode || 'no code')),
        h('td', { class: 'num', 'data-label': 'Sold' }, String(p.qty)),
        h('td', { class: 'num', 'data-label': 'List value' }, fmt(p.listValue)),
        h('td', { class: 'num', 'data-label': 'Coupons' }, p.discount ? '− ' + fmt(p.discount) : '–'),
        h('td', { class: 'num strong', 'data-label': 'Collected' }, fmt(p.collected)),
        h('td', { class: 'num', 'data-label': 'In ledger' }, ls.length ? `${ledgerQty} · ${fmt(ledgerGross)}` : h('span', { class: 'muted' }, 'not linked')),
        h('td', { class: 'num' + (ls.length && Math.abs(diff) >= 0.01 ? ' neg' : ''), 'data-label': 'Difference' }, ls.length ? (Math.abs(diff) < 0.01 ? 'matches' : (diff > 0 ? '+' : '') + fmt(diff)) : '–'),
        h('td', { class: 'row-actions' }, ls.length
          ? (Math.abs(diff) < 0.01 ? h('span', { class: 'muted small' }, ls.some(x => x.auto) ? 'auto sync on' : '') : h('button', { class: 'fin-link', onclick: () => applySale(p, ls) }, ls.length > 1 ? 'Edit by hand' : 'Update ledger'))
          : (() => { const sug = suggestStream(p); return h('span', { class: 'fin-row end-inline' },
              sug ? h('button', { class: 'fin-link', onclick: () => linkStream(sug, p) }, `Link to "${sug.name}"`) : null,
              h('button', { class: 'fin-link', onclick: () => addFromSale(p) }, 'Add as stream')); })()));
    });

    const gst = rep.gst;
    const gstBlock = h('section', { class: 'fin-section' },
      h('h3', null, 'GST turnover'),
      h('div', { class: 'fin-meter', role: 'meter', 'aria-valuemin': '0', 'aria-valuemax': String(gst.threshold), 'aria-valuenow': String(gst.collected), 'aria-label': 'GST turnover' },
        h('span', { style: `width:${Math.min(100, gst.used)}%`, class: gst.alert ? 'alert' : '' })),
      h('p', null, h('strong', null, fmt(gst.collected)), ` collected in ${gst.period}, ${gst.used}% of the ₹20 lakh registration limit for services.`),
      h('p', { class: 'muted small' }, 'Planning aid, not tax advice: the limit counts all taxable turnover under one PAN, and is ₹10 lakh in some special-category states. Check with a CA before crossing 80%.'));

    return [
      head,
      periodEditor(),
      h('div', { class: 'fin-hero slim' },
        h('div', null, h('div', { class: 'fin-hero-label' }, isCustom(S.year) ? `Collected for ${S.year}` : `Collected in ${S.year}`), h('div', { class: 'fin-hero-num' }, fmt(rep.totals.collected)),
          h('div', { class: 'fin-hero-sub' }, `${rep.totals.orders} orders · ${rep.totals.qty} items · ${fmt(rep.totals.discount)} in coupons` + (rep.pending.count ? ` · ${rep.pending.count} payment${rep.pending.count > 1 ? 's' : ''} (${fmt(rep.pending.amount)}) waiting for verification` : ''))),
        projection(rep)),
      monthChart(rep),
      h('div', { class: 'fin-table-wrap' }, h('table', { class: 'fin-table wide' },
        h('thead', null, h('tr', null, ['Product', 'Sold', 'List value', 'Coupons', 'Collected', 'In ledger', 'Difference', ''].map((t, i) => h('th', { class: i && i < 7 ? 'num' : '' }, t)))),
        h('tbody', null, rows.length ? rows : emptyRow(8, `No verified sales in ${S.year} yet.`)))),
      h('p', { class: 'muted small' }, 'Update ledger sets the linked stream to the sold quantity at the average price actually paid, so the ledger matches the money received. Streams with more than one link are not changed: edit those by hand.'),
      gstBlock,
    ];
  }

  function projection(rep) {
    const pr = periodOf(S.year); const today = istDay();
    if (today < pr.from || today > pr.to || !rep.totals.collected) return null;
    const days = d => Date.parse(d + 'T00:00:00Z') / 864e5;
    const done = days(today) - days(pr.from) + 1, total = days(pr.to) - days(pr.from) + 1;
    const est = rep.totals.collected / done * total;
    return h('div', { class: 'fin-proj' }, h('div', { class: 'fin-hero-label' }, 'Estimate for the period'), h('div', { class: 'num' }, fmt(est)),
      h('div', { class: 'muted small' }, 'Straight-line from the pace so far. An estimate, not a forecast.'));
  }

  function monthChart(rep) {
    const data = rep.months; const max = Math.max(1, ...data.map(m => m.collected));
    const W = 720, H = 200, pad = { l: 8, r: 8, t: 26, b: 26 };
    const bw = (W - pad.l - pad.r) / data.length;
    const s = svg('svg', { viewBox: `0 0 ${W} ${H}`, class: 'fin-chart', role: 'img', 'aria-label': `Money collected per month, ${periodText(S.year)}` });
    s.append(svg('line', { x1: pad.l, x2: W - pad.r, y1: H - pad.b, y2: H - pad.b, class: 'axis' }));
    const nowKey = new Date().toISOString().slice(0, 7);
    const tip = h('div', { class: 'fin-tip', hidden: true });
    const peak = data.reduce((a, m, i) => (m.collected > data[a].collected ? i : a), 0);
    data.forEach((m, i) => {
      const x = pad.l + i * bw; const bh = (m.collected / max) * (H - pad.t - pad.b);
      const label = monthLabel(m.month, data.map(d => d.month));
      if (bh > 0) {
        const r = Math.min(4, bh);
        const x0 = x + bw * 0.18, x1 = x + bw * 0.82, yb = H - pad.b, yt = yb - bh;
        s.append(svg('path', { d: `M${x0},${yb} V${yt + r} Q${x0},${yt} ${x0 + r},${yt} H${x1 - r} Q${x1},${yt} ${x1},${yt + r} V${yb} Z`, class: 'bar' + (m.month === nowKey ? ' current' : '') }));
      }
      if (i === peak && m.collected > 0) { const t = svg('text', { x: x + bw / 2, y: H - pad.b - bh - 8, class: 'val', 'text-anchor': 'middle' }); t.textContent = fmtShort(m.collected); s.append(t); }
      const lt = svg('text', { x: x + bw / 2, y: H - 8, class: 'lbl' + (m.month === nowKey ? ' now' : ''), 'text-anchor': 'middle' }); lt.textContent = label; s.append(lt);
      const hit = svg('rect', { x, y: 0, width: bw, height: H, class: 'hit', tabindex: '0', 'aria-label': `${label}: ${fmt(m.collected)}, ${m.qty} items` });
      const show = () => { tip.textContent = `${label} ${S.year}: ${fmt(m.collected)} · ${m.qty} item${m.qty === 1 ? '' : 's'}`; tip.hidden = false; tip.style.left = ((x + bw / 2) / W * 100) + '%'; };
      hit.addEventListener('mouseenter', show); hit.addEventListener('focus', show);
      hit.addEventListener('mouseleave', () => { tip.hidden = true; }); hit.addEventListener('blur', () => { tip.hidden = true; });
      s.append(hit);
    });
    const table = h('details', { class: 'fin-chart-table' }, h('summary', null, 'Show as table'),
      h('table', { class: 'fin-table' }, h('thead', null, h('tr', null, h('th', null, 'Month'), h('th', { class: 'num' }, 'Items'), h('th', { class: 'num' }, 'Collected'))),
        h('tbody', null, data.map(m => h('tr', null, h('td', null, m.month), h('td', { class: 'num' }, String(m.qty)), h('td', { class: 'num' }, fmt(m.collected)))))));
    return h('section', { class: 'fin-section' }, h('h3', null, 'Collected per month'), h('div', { class: 'fin-chart-wrap' }, s, tip), table);
  }

  function applySale(p, ls) {
    if (ls.length !== 1) { toast('More than one stream is linked to this product. Edit them by hand.', true); return; }
    const s = ls[0];
    mutate(() => { s.qty = p.qty; s.price = Math.round(p.collected / Math.max(1, p.qty) * 100) / 100; });
    S.pendingAction = 'sync';
    toast(`${s.name || p.productName}: ${p.qty} sold at ${fmt(s.price)} average.`);
  }
  function addFromSale(p) {
    mutate(() => sheet().streams.push({ id: newId('s'), name: p.productName, price: Math.round(p.collected / Math.max(1, p.qty) * 100) / 100, qty: p.qty, shares: defaultShares(), productCode: p.productCode, auto: false }));
    toast(`Added "${p.productName}". Check the split on the Revenue tab.`);
  }

  // ── History and versions ─────────────────────────────────────────────────
  async function loadSnapshots() {
    try { S.snapshots = await api('/snapshots'); } catch (e) { S.snapshots = []; toast('Could not load versions: ' + e.message, true); }
    if (S.tab === 'history') render();
  }
  function history() {
    const f = S.historyFilter;
    const all = S.ledger.history;
    const whoList = [...new Set(all.map(e => e.by).filter(Boolean))];
    const q = f.q.trim().toLowerCase();
    const list = all.filter(e => (!f.section || e.section === f.section) && (!f.who || e.by === f.who) &&
      (!q || [e.details, e.previousValue, e.newValue, e.field, e.by].join(' ').toLowerCase().includes(q)));
    const filters = h('div', { class: 'fin-row fin-filters' },
      h('input', { type: 'search', class: 'fin-in', placeholder: 'Search changes', value: f.q, 'aria-label': 'Search changes', oninput: e => { f.q = e.target.value; rerenderHistoryList(); } }),
      h('select', { class: 'fin-in', 'aria-label': 'Section', onchange: e => { f.section = e.target.value; rerenderHistoryList(); } },
        h('option', { value: '' }, 'All sections'), Object.entries(SECTION_LABEL).map(([k, v]) => h('option', { value: k, selected: f.section === k }, v))),
      h('select', { class: 'fin-in', 'aria-label': 'Person', onchange: e => { f.who = e.target.value; rerenderHistoryList(); } },
        h('option', { value: '' }, 'Everyone'), whoList.map(w => h('option', { value: w, selected: f.who === w }, w))));
    const ul = h('ol', { class: 'fin-history', id: 'fin-history' }, list.slice(0, 300).map(entryEl));
    if (!list.length) ul.append(h('li', { class: 'muted' }, all.length ? 'No change matches these filters.' : 'No changes recorded yet. Every save from now on is listed here with who made it.'));

    const snaps = S.snapshots;
    const versions = h('section', { class: 'fin-section' },
      h('div', { class: 'fin-section-head' }, h('div', null, h('h3', null, 'Versions'), h('p', { class: 'muted' }, 'The ledger as it was before each of the last 30 saves. Restoring is itself a save, so it can be undone the same way.'))),
      !snaps ? h('p', { class: 'muted' }, 'Loading…') : !snaps.length ? h('p', { class: 'muted' }, 'No earlier versions yet.') :
        h('ul', { class: 'fin-versions' }, snaps.map(v => h('li', null,
          h('div', null, h('strong', null, `v${v.rev}`), ` ${when(v.at)}${v.by ? ' · ' + v.by : ''}`, h('div', { class: 'muted small' }, `${v.year}: revenue ${fmtShort(v.gross)}, expenses ${fmtShort(v.expenses)}, withdrawn ${fmtShort(v.withdrawals)} · then: ${v.reason}`)),
          h('button', { class: 'fin-btn ghost', onclick: () => restore(v) }, 'Restore')))));
    return [h('div', { class: 'fin-grid' }, h('section', { class: 'fin-section' }, h('h3', null, 'Edit history'), filters, ul), versions)];
  }
  function rerenderHistoryList() {
    const pos = document.activeElement && document.activeElement.getAttribute('aria-label');
    render();
    if (pos) { const el = rootEl.querySelector(`[aria-label="${pos}"]`); if (el) { el.focus(); if (el.setSelectionRange && el.type === 'search') el.setSelectionRange(el.value.length, el.value.length); } }
  }
  function entryEl(e) {
    const what = e.actionType === 'add' ? 'added' : e.actionType === 'delete' ? 'deleted' : e.actionType === 'restore' ? 'restored' : e.actionType === 'import' ? 'imported' : e.actionType === 'sync' ? 'synced' : 'changed';
    const field = FIELD_LABEL[e.field] || e.field;
    return h('li', null,
      h('div', { class: 'fin-h-top' }, h('strong', null, e.by || 'Someone'), ` ${what} `, h('span', null, e.details || field), h('span', { class: 'muted small' }, ` · ${SECTION_LABEL[e.section] || e.section} ${e.year}`)),
      e.actionType === 'edit' || e.actionType === 'sync' || e.actionType === 'restore' ? h('div', { class: 'fin-h-diff' }, h('del', null, e.previousValue || 'empty'), ' → ', h('ins', null, e.newValue || 'empty')) : null,
      h('time', { class: 'muted small', datetime: e.at, title: e.email || '' }, when(e.at)));
  }
  async function restore(v) {
    if (S.dirty) await save();
    if (!confirm(`Restore version ${v.rev} from ${when(v.at)}? The current ledger is kept as a version too.`)) return;
    try { adopt(await api(`/snapshots/${v.rev}/restore`, { method: 'POST', body: { baseRev: S.rev } })); S.dirty = false; S.undo = []; S.redo = []; S.snapshots = null; toast(`Restored v${v.rev}`); loadSnapshots(); render(); }
    catch (e) { if (e.status === 409) { S.conflict = e.data; render(); } else toast(e.message, true); }
  }

  // ── Partners, years ──────────────────────────────────────────────────────
  function addPerson() {
    mutate(() => { const sh = sheet(); const id = newId('p'); sh.people.push({ id, name: 'Partner ' + (sh.people.length + 1) }); sh.streams.forEach(s => { s.shares[id] = 0; }); });
  }
  function removePerson(p) {
    const sh = sheet();
    const used = sh.expenses.some(e => e.by === p.id) || sh.withdrawals.some(w => w.by === p.id) || sh.streams.some(s => (s.shares[p.id] || 0) > 0);
    if (used && !confirm(`${p.name} has expenses, withdrawals or revenue shares in ${S.year}. Remove anyway? Their rows move to ${sh.people.find(x => x.id !== p.id).name}.`)) return;
    mutate(() => {
      const to = sh.people.find(x => x.id !== p.id).id;
      sh.people = sh.people.filter(x => x.id !== p.id);
      sh.streams.forEach(s => { delete s.shares[p.id]; });
      sh.expenses.forEach(e => { if (e.by === p.id) e.by = to; });
      sh.withdrawals.forEach(w => { if (w.by === p.id) w.by = to; });
    });
  }
  function dialog(title, body, okLabel, onOk) {
    const d = h('dialog', { class: 'fin-dialog', 'aria-label': title });
    const err = h('p', { class: 'fin-err', hidden: true });
    d.append(h('form', { method: 'dialog', onsubmit: async e => {
      e.preventDefault(); err.hidden = true;
      try { const ok = await onOk(); if (ok !== false) { d.close(); d.remove(); } } catch (x) { err.textContent = x.message; err.hidden = false; }
    } }, h('h3', null, title), body, err, h('div', { class: 'fin-row end' },
      h('button', { type: 'button', class: 'fin-btn ghost', onclick: () => { d.close(); d.remove(); } }, 'Cancel'), h('button', { type: 'submit', class: 'fin-btn' }, okLabel))));
    d.addEventListener('close', () => d.remove());
    document.body.append(d); d.showModal();
    const first = d.querySelector('input, textarea, select'); if (first) first.focus();
  }
  function newYearDialog() {
    const next = String(Math.max(...Object.keys(S.ledger.years).map(Number)) + 1);
    const yi = h('input', { type: 'number', class: 'fin-in', value: next, min: '2000', max: '2100', 'aria-label': 'Year', required: true });
    const carry = h('input', { type: 'checkbox', checked: true });
    dialog('New year workspace', [h('label', null, 'Year', yi), h('label', { class: 'fin-check' }, carry, ' Copy partners and revenue streams (quantities start at 0)')], 'Create', () => {
      const y = String(yi.value);
      if (!/^\d{4}$/.test(y)) throw new Error('Enter a 4-digit year.');
      if (S.ledger.years[y]) throw new Error(`${y} already exists.`);
      const src = sheet();
      mutate(() => {
        S.ledger.years[y] = {
          people: src.people.map(p => ({ ...p })),
          streams: carry.checked ? src.streams.map(s => ({ ...s, id: newId('s'), qty: 0, shares: { ...s.shares } })) : [],
          discounts: [], expenses: [], withdrawals: [], budget: { ...src.budget },
          period: src.period && src.period.from ? { from: shiftYear(src.period.from), to: shiftYear(src.period.to) } : { from: '', to: '' },
        };
        if (!carry.checked) S.ledger.years[y].people = src.people.map(p => ({ ...p }));
        S.year = y; S.ledger.currentYear = y;
      });
      toast(`Created ${y}`);
    });
  }
  function deleteYear() {
    const y = S.year;
    const sh = sheet();
    const rows = sh.streams.length + sh.expenses.length + sh.withdrawals.length;
    dialog(`Delete ${y}?`, [h('p', null, `This removes the ${y} workspace (${rows} rows). It stays in Versions, so it can be restored for the next 30 saves.`)], `Delete ${y}`, () => {
      mutate(() => { delete S.ledger.years[y]; S.year = Object.keys(S.ledger.years).sort().pop(); S.ledger.currentYear = S.year; });
      toast(`Deleted ${y}`);
    });
  }

  // ── Import / export ──────────────────────────────────────────────────────
  function importDialog() {
    const ta = h('textarea', { class: 'fin-in', rows: '8', placeholder: '{"currentYear":"2026","years":{...}}', 'aria-label': 'Ledger JSON' });
    const file = h('input', { type: 'file', accept: '.json,application/json', onchange: async e => { const f = e.target.files[0]; if (f) ta.value = await f.text(); } });
    const mode = h('select', { class: 'fin-in', 'aria-label': 'Import mode' }, h('option', { value: 'merge' }, 'Add or replace only the years in the file'), h('option', { value: 'replace' }, 'Replace the whole ledger'));
    dialog('Import from the old sheet', [
      h('p', { class: 'muted' }, 'Paste the old sheet\'s document. In its Supabase project run: select payload from company_datasheet where id = \'main\'; and copy the payload. A backup JSON from this page works too.'),
      ta, h('label', null, 'Or choose a file ', file), h('label', null, 'Mode', mode)], 'Import', async () => {
      let raw; try { raw = JSON.parse(ta.value); } catch { throw new Error('That is not valid JSON.'); }
      if (raw && raw.ledger && raw.ledger.years) raw = raw.ledger;
      const years = raw && raw.years && typeof raw.years === 'object' ? raw.years : null;
      if (!years && !(raw && (raw.people || raw.streams))) throw new Error('No years, people or streams found in it.');
      if (S.dirty) await save();
      const next = JSON.parse(JSON.stringify(S.ledger));
      if (mode.value === 'replace') { next.years = {}; }
      if (years) Object.entries(years).forEach(([y, v]) => { if (/^\d{4}$/.test(y)) next.years[y] = v; });
      else next.years[S.year] = raw;
      next.currentYear = raw.currentYear && next.years[raw.currentYear] ? String(raw.currentYear) : S.year;
      if (raw.years) { const legacy = Object.entries(raw.years).flatMap(([y, v]) => ((v && v.meta && v.meta.editHistory) || []).map(e2 => ({ ...e2, year: e2.year || y }))); if (legacy.length) next.history = legacy.concat(next.history || []); }
      try {
        const data = await api('/', { method: 'PUT', body: { baseRev: S.rev, ledger: next, reason: 'import', action: 'import' } });
        adopt(data); S.year = data.ledger.currentYear; S.dirty = false; S.undo = []; S.redo = []; render();
        toast(`Imported. ${data.changed} change${data.changed === 1 ? '' : 's'} recorded in History.`);
      } catch (e) { if (e.status === 409) { S.conflict = e.data; render(); return; } throw e; }
    });
  }
  function download(name, type, text) {
    const url = URL.createObjectURL(new Blob([text], { type }));
    const a = h('a', { href: url, download: name }); document.body.append(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
  function exportJson() { download(`aceiiit-ledger-${new Date().toISOString().slice(0, 10)}.json`, 'application/json', JSON.stringify({ exportedAt: new Date().toISOString(), rev: S.rev, ledger: S.ledger }, null, 2)); }
  function exportCsv() {
    const sh = sheet(); const sum = core.computeSheet(sh);
    // A leading = + - @ would run as a formula in Excel or Sheets: prefix it.
    const q = v => { let s = String(v ?? ''); if (/^[=+\-@\t\r]/.test(s) && !/^-?\d/.test(s)) s = "'" + s; return /[",\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s; };
    const name = id => (sh.people.find(p => p.id === id) || {}).name || '';
    const rows = [['AceIIIT company money', S.year], [],
      ['Partners'], ['Partner', 'Share of revenue', 'Expense share', 'Out of pocket', 'Withdrawn', 'Balance'], ...sum.people.map(p => [p.name, p.grossShare, p.equalExpenseShare, p.reimbursable, p.withdrawn, p.net]), [],
      ['Revenue streams'], ['Stream', 'Product', 'Price', 'Qty', 'Gross', ...sh.people.map(p => p.name + ' %')], ...sh.streams.map(s => [s.name, s.productCode, s.price, s.qty, Math.round(s.price * s.qty * 100) / 100, ...sh.people.map(p => s.shares[p.id] || 0)]), [],
      ['Expenses'], ['Expense', 'Date', 'Category', 'Amount', 'Paid by', 'Paid from', 'Status', 'Notes'], ...sh.expenses.map(e => [e.name, e.date, e.category, e.amount, name(e.by), e.paidFrom, e.done ? 'Done' : 'Pending', e.notes]), [],
      ['Withdrawals'], ['Date', 'Partner', 'Amount', 'Note'], ...sh.withdrawals.map(w => [w.date, name(w.by), w.amount, w.note]), [],
      ['Discounts'], ['Item', 'List', 'Discount', 'Net'], ...sh.discounts.map(d => [d.item, d.list, d.discount, Math.round((d.list - d.discount) * 100) / 100]), [],
      ['Totals'], ['Revenue', sum.gross], ['Expenses', sum.expenses], ['Withdrawn', sum.withdrawals], ['Cash in pool', sum.cashInPool]];
    download(`aceiiit-money-${S.year}.csv`, 'text/csv', '\ufeff' + rows.map(r => r.map(q).join(',')).join('\r\n'));
  }

  // ── Wiring ───────────────────────────────────────────────────────────────
  document.addEventListener('keydown', e => {
    if (!viewEl.classList.contains('active') || !S.loaded) return;
    const mod = e.ctrlKey || e.metaKey;
    if (mod && e.key.toLowerCase() === 's') { e.preventDefault(); save({ force: S.dirty }); }
    else if (mod && e.key.toLowerCase() === 'z' && !e.shiftKey) { e.preventDefault(); undoRedo(S.undo, S.redo); }
    else if (mod && (e.key.toLowerCase() === 'y' || (e.key.toLowerCase() === 'z' && e.shiftKey))) { e.preventDefault(); undoRedo(S.redo, S.undo); }
  });
  window.addEventListener('beforeunload', e => { if (S.dirty || S.saving) { e.preventDefault(); e.returnValue = ''; } });
  setInterval(() => { if (viewEl.classList.contains('active') && !S.dirty) paintStatus(); }, 30000);

  // Load the first time the tab opens (not on every admin page load).
  new MutationObserver(() => { if (viewEl.classList.contains('active') && !S.loaded && !S.loading) load(); })
    .observe(viewEl, { attributes: true, attributeFilter: ['class'] });

  // Sign-out (manual or idle) shows the login screen: drop everything from memory and the page.
  const authScreen = document.getElementById('auth-screen');
  if (authScreen) new MutationObserver(() => {
    if (authScreen.style.display !== 'none') {
      clearTimeout(S.timer);
      Object.assign(S, { loaded: false, ledger: null, rev: 0, dirty: false, conflict: null, undo: [], redo: [], sales: {}, snapshots: null });
      fill(rootEl, );
    }
  }).observe(authScreen, { attributes: true, attributeFilter: ['style'] });
})();
