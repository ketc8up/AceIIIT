// PYQ Builder tab of the admin panel: the memory-based papers on www.aceiiit.in/pyq.
// API: /api/admin/pyq (api/src/pyq/routes.ts, import.ts).
//
// Layout and behaviour follow the AceIIIT mock portal's test builder ("Studio"), from
// aceiiit-mock-portal-secure/backend/public/js/app.js (Karvon Studio licence, same product):
//   renderAdmin, Questions tab .......... paper navigator (number grid per section), the
//                                         question pane, the sticky Save / Save & next bar,
//                                         Ctrl+Enter, the "+ Add questions" menu
//   showSaveChip ........................ the Saved / Saving / Unsaved changes chip
//   question-form-v3 markup ............. details row, Passage collapse, options with the
//                                         letter as the correct-answer control
//   buildLatexPreviewHtml + inline preview wiring .... the live "Student view"
//   openQuestionImportDialog ............ import: 1. Fill the template, 2. Check your sheet,
//                                         3. Review and import (filters, problem list,
//                                         problem report, "Import N questions")
//   buildQuestionImageManagerHtml, mountQuestionImageManager .... images: add several at
//                                         once, replace, remove with Undo, move
//   bindAdminMaterials drag and drop .... dropping image files on the image list
//   bindDraftAutosave, restoreDraft ..... unsaved work is kept in this browser (not on the
//                                         server) and offered back on the next visit
//   showAdminModal, activateModalFocus .. dialogs (focus kept inside, Esc closes)
//   renderLatexInElement ................ KaTeX auto-render with the portal's delimiters
//
// Loaded after js/admin.js and uses its page-level `token`, `logout` and `fmtDateTime`.
// Everything from the server is rendered with DOM APIs and textContent, never innerHTML,
// so the page stays safe under the strict CSP. KaTeX is self-hosted at /vendor/katex/ and
// loaded only when the editor needs it.
'use strict';

(function () {
  const API = '/api/admin/pyq';
  const SITE = 'www.aceiiit.in/pyq/';
  const SECTION_KEYS = ['SUPR', 'REAP'];
  // Same defaults as api/src/pyq/schema.ts (SECTION_DEFAULTS); "full" is a full UGEE paper.
  const SECTION_DEFAULTS = {
    SUPR: { minutes: 60, marks: 1, neg: 0.25, full: 40 },
    REAP: { minutes: 120, marks: 2, neg: 0.5, full: 50 }
  };
  const DIFFICULTIES = [['easy', 'Easy'], ['medium', 'Medium'], ['hard', 'Hard']];
  const RECALLS = [['full', 'Fully remembered'], ['partial', 'Partly remembered']];
  const EXTRAS = [
    ['hint', 'Hint', 'A nudge shown before the solution. Do not give the answer away.'],
    ['approach', 'How to start', 'The first step to take.'],
    ['trap', 'Common trap', 'The mistake most people make.'],
    ['fasterMethod', 'Faster method', 'A shortcut for the exam hall, if there is one.']
  ];
  const TEXT_FIELDS = ['hint', 'approach', 'explanation', 'trap', 'fasterMethod'];
  const LETTERS = 'ABCDEF';
  const SLUG_RE = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
  // Same rule as the server (api/src/pyq/schema.ts assetUrl): uploaded files or site assets only.
  const ASSET_RE = /^\/pyq\/assets\/[A-Za-z0-9._-]+$|^\/assets\/[A-Za-z0-9/._-]+$/;
  const MAX_QUESTIONS = 200;
  const MAX_IMAGES = 6;
  const MIN_OPTIONS = 2;
  const MAX_OPTIONS = 6;
  const MAX_UPLOAD_BYTES = 5 * 1024 * 1024;
  const MAX_SHEET_BYTES = 5 * 1024 * 1024;
  const IMAGE_TYPES = { 'image/png': 'png', 'image/jpeg': 'jpg', 'image/webp': 'webp', 'image/svg+xml': 'svg' };
  const IMAGE_EXT = ['png', 'jpg', 'jpeg', 'webp', 'svg'];
  const DRAFT_PREFIX = 'aceiiit.pyq.builder.draft.v1:';

  const root = document.getElementById('pyq-root');
  const toastEl = document.getElementById('pyq-toast');
  const navItem = document.querySelector('.nav-item[data-tab="pyq"]');
  const viewEl = document.getElementById('view-pyq');
  if (!root || !navItem || !viewEl) return;

  // Screen reader announcements for changes that do not move focus.
  const live = document.createElement('div');
  live.className = 'pyq-sr';
  live.setAttribute('aria-live', 'polite');
  viewEl.insertBefore(live, root);

  let keySeq = 0;
  const newKey = () => 'k' + (++keySeq);

  function freshState() {
    return {
      view: 'list',          // 'list' | 'editor'
      papers: [],
      listLoaded: false,
      listError: '',
      paper: null,           // the paper as last returned by the server
      questions: [],         // working copy, in the order students see (section, then position)
      savedJson: '[]',       // the questions as last saved, to know what is unsaved
      currentKey: null,      // the question shown in the editor
      dirty: false,
      saving: false,
      showAll: false,        // show every problem (after a save attempt)
      serverProblems: [],
      restored: false,       // unsaved work from an earlier visit was put back
      previewOpen: true
    };
  }
  let state = freshState();

  // ── Small helpers ─────────────────────────────────────────────────────

  function h(tag, props) {
    const el = document.createElement(tag);
    if (props) {
      Object.keys(props).forEach(k => {
        const v = props[k];
        if (v == null || v === false) return;
        if (k === 'class') el.className = v;
        else if (k === 'text') el.textContent = v;
        else if (k.slice(0, 2) === 'on' && typeof v === 'function') el.addEventListener(k.slice(2), v);
        else if (k === 'value' || k === 'checked' || k === 'disabled' || k === 'hidden' || k === 'open') el[k] = v;
        else el.setAttribute(k, v === true ? '' : String(v));
      });
    }
    for (let i = 2; i < arguments.length; i++) append(el, arguments[i]);
    return el;
  }
  function append(el, kid) {
    if (kid == null || kid === false) return;
    if (Array.isArray(kid)) { kid.forEach(k => append(el, k)); return; }
    el.appendChild(typeof kid === 'string' || typeof kid === 'number' ? document.createTextNode(String(kid)) : kid);
  }
  const byId = id => document.getElementById(id);
  const plural = (n, one, many) => n + ' ' + (n === 1 ? one : (many || one + 's'));

  const ICONS = {
    grip: 'M9 5h.01M9 12h.01M9 19h.01M15 5h.01M15 12h.01M15 19h.01',
    up: 'M12 19V5M5 12l7-7 7 7',
    down: 'M12 5v14M19 12l-7 7-7-7',
    left: 'M15 18l-6-6 6-6',
    right: 'M9 18l6-6-6-6',
    back: 'M19 12H5M12 19l-7-7 7-7',
    check: 'M20 6L9 17l-5-5',
    plus: 'M12 5v14M5 12h14',
    x: 'M18 6L6 18M6 6l12 12',
    eye: 'M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12zM12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6z',
    pen: 'M12 20h9M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4z'
  };
  function icon(name, size) {
    const ns = 'http://www.w3.org/2000/svg';
    const svg = document.createElementNS(ns, 'svg');
    svg.setAttribute('width', String(size || 16));
    svg.setAttribute('height', String(size || 16));
    svg.setAttribute('viewBox', '0 0 24 24');
    svg.setAttribute('fill', 'none');
    svg.setAttribute('stroke', 'currentColor');
    svg.setAttribute('stroke-width', name === 'grip' ? '3' : '2');
    svg.setAttribute('stroke-linecap', 'round');
    svg.setAttribute('stroke-linejoin', 'round');
    svg.setAttribute('aria-hidden', 'true');
    svg.setAttribute('focusable', 'false');
    const path = document.createElementNS(ns, 'path');
    path.setAttribute('d', ICONS[name]);
    svg.appendChild(path);
    return svg;
  }

  function fmtDate(value) {
    if (!value) return '-';
    try {
      if (typeof fmtDateTime === 'function') return fmtDateTime(value);
    } catch (e) { /* admin.js not loaded */ }
    return new Date(value).toLocaleString('en-IN');
  }

  function currentToken() {
    try { return token; } catch (e) { return sessionStorage.getItem('adminToken') || ''; }
  }

  function slugify(text) {
    return String(text || '').toLowerCase()
      .normalize('NFKD').replace(/[̀-ͯ]/g, '')
      .replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 80).replace(/-+$/, '');
  }

  // Root-relative ("/pyq/assets/x") or http(s) only; anything else is refused.
  function safeUrl(url) {
    if (typeof url !== 'string' || !url.trim()) return null;
    const u = url.trim();
    if (u.startsWith('/') && !u.startsWith('//')) return u;
    try {
      const parsed = new URL(u);
      return parsed.protocol === 'https:' || parsed.protocol === 'http:' ? parsed.href : null;
    } catch (e) { return null; }
  }

  function announce(text) {
    live.textContent = '';
    setTimeout(() => { live.textContent = text; }, 30);
  }

  let toastTimer = null;
  function toast(content, isError) {
    clearTimeout(toastTimer);
    toastEl.textContent = '';
    append(toastEl, content);
    toastEl.classList.toggle('is-error', !!isError);
    toastEl.hidden = false;
    toastTimer = setTimeout(() => { toastEl.hidden = true; }, isError ? 9000 : 4500);
  }

  function detailText(d) {
    if (typeof d === 'string') return d;
    if (d && typeof d === 'object') {
      const where = Array.isArray(d.path) ? d.path.join('.') : (d.path || d.field || (d.row != null ? 'Row ' + d.row : ''));
      const msg = d.message || d.error || '';
      if (msg) return where ? where + ': ' + msg : msg;
    }
    try { return JSON.stringify(d); } catch (e) { return String(d); }
  }

  class SessionEnded extends Error {}

  // One request to the PYQ admin API. 401 or 403 ends the session the same way the rest
  // of the admin panel does.
  async function request(method, path, body) {
    const headers = { 'Authorization': `Bearer ${currentToken()}` };
    let payload;
    if (body instanceof FormData) payload = body;
    else if (body !== undefined) {
      headers['Content-Type'] = 'application/json';
      payload = JSON.stringify(body);
    }
    let res;
    try {
      res = await fetch(API + path, { method, headers, body: payload });
    } catch (e) {
      throw new Error('Could not reach the server. Check your connection and try again.');
    }
    if (res.status === 401 || res.status === 403) {
      state.dirty = false;
      closeAllDialogs();
      if (typeof logout === 'function') logout('Your session has ended. Please sign in again.');
      throw new SessionEnded('Session ended');
    }
    return res;
  }

  async function api(method, path, body) {
    const res = await request(method, path, body);
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      const err = new Error(data.error || `Request failed (${res.status})`);
      err.details = Array.isArray(data.details) ? data.details : [];
      err.status = res.status;
      throw err;
    }
    return data;
  }

  function report(err) {
    if (err instanceof SessionEnded) return;
    const extra = (err.details || []).slice(0, 3).map(detailText);
    toast([err.message].concat(extra).join(' '), true);
  }

  function busy(btn, label) {
    if (!btn) return () => {};
    const original = Array.from(btn.childNodes);
    btn.disabled = true;
    btn.textContent = label;
    return () => { btn.disabled = false; btn.textContent = ''; original.forEach(n => btn.appendChild(n)); };
  }

  function downloadBlob(blob, name) {
    const url = URL.createObjectURL(blob);
    const a = h('a', { href: url, download: name, hidden: true });
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1500);
  }

  // ── Maths (portal renderLatexInElement, same as js/pyq/app.js) ─────────

  const MATH_OPTS = {
    delimiters: [
      { left: '$$', right: '$$', display: true },
      { left: '\\[', right: '\\]', display: true },
      { left: '\\(', right: '\\)', display: false },
      { left: '$', right: '$', display: false },
      { left: '\\begin{equation}', right: '\\end{equation}', display: true },
      { left: '\\begin{align}', right: '\\end{align}', display: true },
      { left: '\\begin{alignat}', right: '\\end{alignat}', display: true },
      { left: '\\begin{gather}', right: '\\end{gather}', display: true },
      { left: '\\begin{CD}', right: '\\end{CD}', display: true },
      { left: '\\begin{matrix}', right: '\\end{matrix}', display: true },
      { left: '\\begin{pmatrix}', right: '\\end{pmatrix}', display: true },
      { left: '\\begin{bmatrix}', right: '\\end{bmatrix}', display: true },
      { left: '\\begin{cases}', right: '\\end{cases}', display: true }
    ],
    throwOnError: false,
    ignoredTags: ['script', 'noscript', 'style', 'textarea', 'pre', 'code'],
    preProcess: m => m.replace(//g, '\\$')
  };
  let katexPromise = null;
  function loadKatex() {
    if (window.renderMathInElement) return Promise.resolve(true);
    if (katexPromise) return katexPromise;
    katexPromise = new Promise(resolve => {
      if (!document.querySelector('link[data-pyq-katex]')) {
        document.head.appendChild(h('link', { rel: 'stylesheet', href: '/vendor/katex/katex.min.css', 'data-pyq-katex': '' }));
      }
      const add = (src, next) => {
        const s = document.createElement('script');
        s.src = src;
        s.async = false;
        s.onload = next;
        s.onerror = () => resolve(false);
        document.head.appendChild(s);
      };
      const auto = () => add('/vendor/katex/contrib/auto-render.min.js', () => resolve(!!window.renderMathInElement));
      if (window.katex) auto(); else add('/vendor/katex/katex.min.js', auto);
    });
    return katexPromise;
  }
  function textNodes(el, fn) {
    const w = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
    const all = [];
    let n;
    while ((n = w.nextNode())) all.push(n);
    all.forEach(fn);
  }
  // An escaped \$ is a literal dollar: swapped for a placeholder so it cannot open or close maths.
  function typeset(el) {
    if (!/[$\\]/.test(el.textContent)) return;
    if (!window.renderMathInElement) {
      loadKatex().then(ok => { if (ok && el.isConnected) typeset(el); });
      return;
    }
    textNodes(el, n => { if (n.data.indexOf('\\$') >= 0) n.data = n.data.replace(/\\\$/g, ''); });
    try { window.renderMathInElement(el, MATH_OPTS); } catch (e) { /* keep the text as typed */ }
    textNodes(el, n => { if (n.data.indexOf('') >= 0) n.data = n.data.replace(//g, '$'); });
  }
  // Text as the student sees it: line breaks kept, maths typeset.
  function rich(tag, text, cls) {
    const el = h(tag, { class: 'pyq-rich' + (cls ? ' ' + cls : '') });
    el.appendChild(document.createTextNode(String(text || '')));
    typeset(el);
    return el;
  }

  // ── Dialogs (portal showAdminModal / activateModalFocus) ──────────────

  const dialogs = [];
  let dialogSeq = 0;

  function focusables(rootEl) {
    return Array.from(rootEl.querySelectorAll('a[href], button:not([disabled]), input:not([disabled]):not([type="hidden"]), select:not([disabled]), textarea:not([disabled]), summary, [tabindex]:not([tabindex="-1"])'))
      .filter(el => el.getClientRects().length > 0 && !el.closest('[hidden]'));
  }

  function setPageInert(on) {
    document.querySelectorAll('body > .sidebar, body > .main-content').forEach(el => {
      if (on) el.setAttribute('inert', ''); else el.removeAttribute('inert');
    });
    document.body.classList.toggle('pyq-dialog-open', on);
  }

  function openDialog(opts) {
    const id = 'pyq-dlg-' + (++dialogSeq);
    const opener = document.activeElement;
    const titleEl = h('h2', { id: id + '-t', class: 'pyq-dialog-title', text: opts.title });
    const closeBtn = h('button', { type: 'button', class: 'pyq-icon-btn pyq-dialog-x', 'aria-label': 'Close', title: 'Close' }, icon('x', 18));
    const body = h('div', { class: 'pyq-dialog-body', id: id + '-b' });
    const foot = h('div', { class: 'pyq-dialog-foot' });
    const card = h('div', {
      class: 'pyq-dialog' + (opts.size ? ' is-' + opts.size : ''),
      role: opts.alert ? 'alertdialog' : 'dialog', 'aria-modal': 'true', 'aria-labelledby': titleEl.id, tabindex: '-1'
    }, h('div', { class: 'pyq-dialog-head' }, titleEl, closeBtn), body, foot);
    const overlay = h('div', { class: 'pyq-overlay' }, card);
    const dlg = { id, card, body, foot, titleEl, overlay, busy: false, onClose: opts.onClose, returnFocus: null, close };
    function close(result) {
      if (!overlay.isConnected) return;
      const i = dialogs.indexOf(dlg);
      if (i >= 0) dialogs.splice(i, 1);
      overlay.remove();
      if (dialogs.length) dialogs[dialogs.length - 1].overlay.removeAttribute('inert');
      else setPageInert(false);
      if (dlg.onClose) dlg.onClose(result);
      const back = dlg.returnFocus ? dlg.returnFocus() : opener;
      if (back && back.isConnected && typeof back.focus === 'function') back.focus();
    }
    closeBtn.addEventListener('click', () => { if (!dlg.busy) close(); });
    overlay.addEventListener('keydown', e => {
      if (e.key === 'Escape') {
        // An open menu inside the dialog closes first.
        if (e.target.closest && e.target.closest('details[open].pyq-menu')) return;
        e.preventDefault();
        e.stopPropagation();
        if (!dlg.busy) close();
        return;
      }
      if (e.key !== 'Tab') return;
      const list = focusables(card);
      if (!list.length) { e.preventDefault(); card.focus(); return; }
      const first = list[0];
      const last = list[list.length - 1];
      if (e.shiftKey && (document.activeElement === first || document.activeElement === card)) { e.preventDefault(); last.focus(); }
      else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
    });
    if (dialogs.length) dialogs[dialogs.length - 1].overlay.setAttribute('inert', '');
    dialogs.push(dlg);
    setPageInert(true);
    document.body.appendChild(overlay);
    if (opts.render) opts.render(dlg);
    const first = opts.initialFocus ? opts.initialFocus(dlg) : null;
    (first || focusables(body)[0] || card).focus();
    return dlg;
  }

  function closeAllDialogs() {
    while (dialogs.length) {
      const d = dialogs[dialogs.length - 1];
      d.returnFocus = () => null;
      d.close();
    }
  }

  // A confirm dialog that names what will happen. Resolves true only on the confirm button.
  function confirmDialog(o) {
    return new Promise(resolve => {
      let answer = false;
      openDialog({
        title: o.title,
        size: 'small',
        alert: true,
        onClose: () => resolve(answer),
        render: d => {
          const msgs = (Array.isArray(o.message) ? o.message : [o.message]).filter(Boolean)
            .map(m => typeof m === 'string' ? h('p', { text: m }) : m);
          const desc = h('div', { id: d.id + '-desc' }, msgs);
          d.body.appendChild(desc);
          d.card.setAttribute('aria-describedby', desc.id);
          append(d.foot, [
            h('button', { type: 'button', class: 'pyq-btn', 'data-role': 'cancel', text: o.cancel || 'Cancel', onclick: () => d.close() }),
            h('button', { type: 'button', class: 'pyq-btn ' + (o.danger ? 'is-danger' : 'is-primary'), 'data-role': 'confirm', text: o.confirm, onclick: () => { answer = true; d.close(); } })
          ]);
        },
        // Destructive actions start on Cancel, so Enter alone never deletes.
        initialFocus: d => d.foot.querySelector(o.danger ? '[data-role="cancel"]' : '[data-role="confirm"]')
      });
    });
  }

  // ── Forms ─────────────────────────────────────────────────────────────

  // A labelled field with optional help text and an error line.
  function field(opts) {
    const { id, label, control } = opts;
    control.id = id;
    const describedBy = [];
    const wrap = h('div', { class: 'pyq-field' + (opts.cls ? ' ' + opts.cls : '') });
    wrap.appendChild(h('label', { for: id, class: opts.srLabel ? 'pyq-sr' : null }, label, opts.optional ? h('span', { class: 'pyq-optional', text: ' (optional)' }) : null));
    wrap.appendChild(opts.wrapControl ? opts.wrapControl(control) : control);
    if (opts.extra) append(wrap, opts.extra);
    if (opts.help) {
      wrap.appendChild(h('p', { class: 'pyq-help', id: id + '-help' }, opts.help));
      describedBy.push(id + '-help');
    }
    wrap.appendChild(h('p', { class: 'pyq-err', id: id + '-err', hidden: true }));
    describedBy.push(id + '-err');
    control.setAttribute('aria-describedby', describedBy.join(' '));
    return wrap;
  }

  function setFieldError(id, message) {
    const el = byId(id);
    if (el) {
      if (message) el.setAttribute('aria-invalid', 'true');
      else el.removeAttribute('aria-invalid');
    }
    const err = byId(id + '-err');
    if (err) { err.textContent = message || ''; err.hidden = !message; }
  }

  function textInput(value, attrs) {
    return h('input', Object.assign({ type: 'text', value: value == null ? '' : String(value), autocomplete: 'off' }, attrs || {}));
  }
  function numInput(value, attrs) {
    return h('input', Object.assign({ type: 'number', inputmode: 'decimal', step: 'any', value: value == null ? '' : String(value) }, attrs || {}));
  }
  function textArea(value, attrs) {
    const ta = h('textarea', attrs || {});
    ta.value = value == null ? '' : String(value);
    return ta;
  }
  function select(options, value, attrs) {
    const sel = h('select', attrs || {});
    options.forEach(([v, label]) => sel.appendChild(h('option', { value: v, text: label })));
    sel.value = value;
    return sel;
  }

  // Status is said in words, the colour only repeats it.
  function statusChip(status) {
    const published = status === 'published';
    return h('span', { class: 'pyq-status ' + (published ? 'is-published' : 'is-draft') },
      h('span', { class: 'pyq-dot', 'aria-hidden': 'true' }), published ? 'Published' : 'Draft');
  }

  // ── Paper list ────────────────────────────────────────────────────────

  async function loadPapers(focusId) {
    state.listError = '';
    if (state.view === 'list') renderList();
    try {
      const data = await api('GET', '/papers');
      state.papers = Array.isArray(data.papers) ? data.papers : [];
      state.listLoaded = true;
    } catch (err) {
      if (err instanceof SessionEnded) return;
      state.listError = err.message;
    }
    if (state.view !== 'list') return;
    const active = focusId || (document.activeElement && root.contains(document.activeElement) ? document.activeElement.id : '');
    renderList();
    if (active && byId(active)) byId(active).focus();
  }

  function renderList() {
    state.view = 'list';
    root.textContent = '';
    const card = h('section', { class: 'pyq-card pyq-list', 'aria-labelledby': 'pyq-list-h' },
      h('div', { class: 'pyq-list-head' },
        h('div', null,
          h('h2', { id: 'pyq-list-h', class: 'pyq-h2', tabindex: '-1', text: 'PYQ papers' }),
          h('p', { class: 'pyq-help', text: 'Memory-based papers on ' + SITE.replace(/\/$/, '') + '. Drag a paper by its handle, or use the arrows, to set the order on the PYQ page.' })),
        h('button', { type: 'button', class: 'pyq-btn is-primary', id: 'pyq-new-btn', onclick: openWizard }, icon('plus'), 'New paper')));

    if (!state.listLoaded && !state.listError) {
      card.appendChild(h('p', { class: 'pyq-empty', role: 'status', text: 'Loading papers…' }));
    } else if (state.listError) {
      card.appendChild(h('div', { class: 'pyq-empty', role: 'alert' },
        h('p', { text: 'Could not load the papers: ' + state.listError }),
        h('button', { type: 'button', class: 'pyq-btn', id: 'pyq-list-retry', onclick: () => loadPapers('pyq-list-retry'), text: 'Try again' })));
    } else if (!state.papers.length) {
      card.appendChild(h('p', { class: 'pyq-empty', text: 'No papers yet. Press New paper to make the first one.' }));
    } else {
      const ol = h('ol', { class: 'pyq-papers', 'aria-labelledby': 'pyq-list-h' });
      state.papers.forEach((p, i) => ol.appendChild(renderPaperRow(p, i, state.papers.length)));
      card.appendChild(ol);
      makeSortable(ol, 'li[data-id]', (from, to) => movePaper(from, to));
    }
    root.appendChild(card);
  }

  function renderPaperRow(p, i, n) {
    const title = p.title || 'Untitled paper';
    const count = Number(p.questionCount) || 0;
    return h('li', { class: 'pyq-paper', 'data-id': p.id },
      h('div', { class: 'pyq-order' },
        h('span', { class: 'pyq-handle', 'data-drag-handle': '', title: 'Drag to reorder', 'aria-hidden': 'true' }, icon('grip')),
        h('button', { type: 'button', class: 'pyq-icon-btn', id: `pyq-up-${p.id}`, disabled: i === 0, 'aria-label': `Move ${title} up`, title: 'Move up', onclick: () => movePaper(i, i - 1) }, icon('up')),
        h('button', { type: 'button', class: 'pyq-icon-btn', id: `pyq-down-${p.id}`, disabled: i === n - 1, 'aria-label': `Move ${title} down`, title: 'Move down', onclick: () => movePaper(i, i + 1) }, icon('down'))),
      h('div', { class: 'pyq-paper-main' },
        h('strong', { class: 'pyq-paper-title', text: title }),
        h('div', { class: 'pyq-paper-meta' },
          statusChip(p.status),
          h('span', { text: plural(count, 'question') }),
          h('span', { class: 'pyq-muted', text: 'Edited ' + fmtDate(p.updatedAt) }))),
      h('div', { class: 'pyq-paper-actions' },
        h('button', { type: 'button', class: 'pyq-btn is-danger-text', id: `pyq-del-${p.id}`, 'aria-label': `Delete ${title}`, onclick: e => deleteFromList(p, e.currentTarget), text: 'Delete' }),
        h('button', { type: 'button', class: 'pyq-btn', id: `pyq-open-${p.id}`, 'aria-label': `Open ${title}`, onclick: e => openEditor(p.id, e.currentTarget), text: 'Open' })));
  }

  // Delete straight from the list (same server call and wording as the paper settings dialog).
  async function deleteFromList(p, btn) {
    const title = p.title || 'Untitled paper';
    const count = Number(p.questionCount) || 0;
    const ok = await confirmDialog({
      title: `Delete "${title}"?`,
      message: [
        `The paper and its ${plural(count, 'question')} are removed from the PYQ Builder.`,
        p.status === 'published'
          ? `It is published: students can no longer open it, and ${SITE}${p.slug} will say the paper was removed. This cannot be undone here.`
          : 'It is a draft, so students never saw it. This cannot be undone here.'
      ],
      confirm: 'Delete paper',
      danger: true
    });
    if (!ok) { btn.focus(); return; }
    const done = busy(btn, 'Deleting…');
    try {
      await api('DELETE', `/papers/${encodeURIComponent(p.id)}`);
      clearDraft(p.id);
      state.papers = state.papers.filter(x => x.id !== p.id);
      renderList();
      toast(`Deleted "${title}".`);
      const head = byId('pyq-list-h');
      if (head) head.focus();
      loadPapers('pyq-list-h');
    } catch (err) {
      done();
      report(err);
    }
  }

  // HTML5 drag and drop on a handle. The up/down buttons are the keyboard and touch alternative.
  function makeSortable(container, itemSelector, onMove) {
    let dragItem = null;
    let target = null;
    const items = () => Array.from(container.querySelectorAll(itemSelector));
    const clearMarks = () => items().forEach(el => el.classList.remove('pyq-drop-before', 'pyq-drop-after'));
    container.addEventListener('pointerdown', e => {
      const handle = e.target.closest('[data-drag-handle]');
      const item = handle && handle.closest(itemSelector);
      if (item && container.contains(item)) item.draggable = true;
    });
    container.addEventListener('pointerup', () => items().forEach(el => { el.draggable = false; }));
    container.addEventListener('dragstart', e => {
      const item = e.target.closest && e.target.closest(itemSelector);
      if (!item || !item.draggable) return;
      dragItem = item;
      item.classList.add('pyq-dragging');
      if (e.dataTransfer) {
        e.dataTransfer.effectAllowed = 'move';
        try { e.dataTransfer.setData('text/plain', ''); } catch (err) { /* ignore */ }
      }
    });
    container.addEventListener('dragover', e => {
      if (!dragItem) return;
      const item = e.target.closest && e.target.closest(itemSelector);
      if (!item) return;
      e.preventDefault();
      const rect = item.getBoundingClientRect();
      const before = e.clientY < rect.top + rect.height / 2;
      clearMarks();
      if (item !== dragItem) item.classList.add(before ? 'pyq-drop-before' : 'pyq-drop-after');
      target = { item, before };
    });
    container.addEventListener('drop', e => {
      if (!dragItem) return;
      e.preventDefault();
      const list = items();
      const from = list.indexOf(dragItem);
      let to = from;
      if (target && target.item !== dragItem) {
        to = list.indexOf(target.item) + (target.before ? 0 : 1);
        if (to > from) to -= 1;
      }
      finish();
      if (from >= 0 && to !== from) onMove(from, to);
    });
    container.addEventListener('dragend', finish);
    function finish() {
      clearMarks();
      if (dragItem) { dragItem.classList.remove('pyq-dragging'); dragItem.draggable = false; }
      dragItem = null;
      target = null;
    }
  }

  // Reorder requests go one after another, so a slow request never overwrites a newer order.
  let reorderChain = Promise.resolve();
  function movePaper(from, to) {
    const n = state.papers.length;
    if (to < 0 || to >= n || from === to) return;
    const [p] = state.papers.splice(from, 1);
    state.papers.splice(to, 0, p);
    const focusId = document.activeElement && document.activeElement.id;
    renderList();
    const again = focusId && byId(focusId);
    if (again && !again.disabled) again.focus();
    else if (again) {
      const other = byId(focusId.replace(/pyq-(up|down)-/, (m, d) => `pyq-${d === 'up' ? 'down' : 'up'}-`));
      if (other) other.focus();
    }
    announce(`Moved ${p.title} to position ${to + 1} of ${n}.`);
    const ids = state.papers.map(x => x.id);
    reorderChain = reorderChain.then(async () => {
      try {
        await api('POST', '/papers/reorder', { ids });
        toast('Order saved. The PYQ page shows the papers in this order.');
      } catch (err) {
        report(err);
        if (!(err instanceof SessionEnded)) loadPapers();
      }
    });
  }

  // ── Preview link ──────────────────────────────────────────────────────

  async function openPreview(paper, btn) {
    // The tab is opened inside the click so pop-up blockers allow it; it is pointed at the
    // preview link once the server returns one.
    let win = null;
    try { win = window.open('', '_blank'); } catch (e) { win = null; }
    if (win) {
      try { win.document.title = 'Loading preview'; win.document.body.textContent = 'Loading preview…'; } catch (e) { /* ignore */ }
    }
    const done = busy(btn, 'Opening…');
    try {
      const data = await api('POST', `/papers/${encodeURIComponent(paper.id)}/preview`);
      const url = safeUrl(data.url);
      if (!url) throw new Error('The server did not return a preview link.');
      if (win && !win.closed) {
        try { win.opener = null; } catch (e) { /* ignore */ }
        win.location.href = url;
        toast('Preview opened in a new tab. The link works for 30 minutes.');
      } else {
        toast(h('span', null, 'Preview ready. ',
          h('a', { href: url, target: '_blank', rel: 'noopener', text: 'Open the preview' }),
          ' (works for 30 minutes).'));
      }
    } catch (err) {
      if (win && !win.closed) win.close();
      report(err);
    } finally {
      done();
    }
  }

  // ── New paper in 3 steps ──────────────────────────────────────────────

  const DEFAULT_SECTIONS = SECTION_KEYS.map((k, i) => ({ key: k, name: k, minutes: SECTION_DEFAULTS[k].minutes, order: i }));

  function openWizard() {
    const w = { step: 1, title: '', year: String(new Date().getFullYear()), paper: null, goEditor: false };
    openDialog({
      title: 'New paper',
      size: 'large',
      render: d => { w.dlg = d; draw(); },
      initialFocus: () => byId('pyq-w-title'),
      onClose: () => {
        if (!w.paper) return;
        if (w.goEditor) startEditor(w.paper);
        else if (state.view === 'list') loadPapers(`pyq-open-${w.paper.id}`);
      }
    });

    function stepper() {
      const steps = ['Name it', 'Add questions', 'Check and publish'];
      return h('ol', { class: 'pyq-steps', 'aria-label': 'Steps' }, steps.map((s, i) => h('li', {
        class: 'pyq-step' + (i + 1 === w.step ? ' is-current' : '') + (i + 1 < w.step ? ' is-done' : ''),
        'aria-current': i + 1 === w.step ? 'step' : null
      }, h('span', { class: 'pyq-step-num', 'aria-hidden': 'true' }, i + 1 < w.step ? icon('check', 14) : String(i + 1)),
      h('span', { class: 'pyq-sr', text: `Step ${i + 1}${i + 1 < w.step ? ', done' : ''}: ` }), s)));
    }

    function draw() {
      const d = w.dlg;
      d.body.textContent = '';
      d.foot.textContent = '';
      d.body.appendChild(stepper());
      if (w.step === 1) drawName(d);
      else if (w.step === 2) drawImport(d);
      else drawPublish(d);
    }

    function goto(step) {
      w.step = step;
      draw();
      const head = byId('pyq-w-step');
      if (head) head.focus();
    }

    function drawName(d) {
      const title = textInput(w.title, { maxlength: 140, placeholder: 'UGEE 2026 (memory-based)', autocapitalize: 'sentences' });
      const year = numInput(w.year, { min: 2000, max: 2100, step: 1, inputmode: 'numeric' });
      const address = h('p', { class: 'pyq-help', id: 'pyq-w-address' });
      const showAddress = () => {
        address.textContent = '';
        append(address, ['Web address: ', h('span', { class: 'pyq-mono', text: SITE + (slugify(w.title) || 'your-paper') })]);
      };
      showAddress();
      title.addEventListener('input', () => { w.title = title.value; showAddress(); if (title.value.trim().length >= 3) setFieldError('pyq-w-title', ''); });
      year.addEventListener('input', () => { w.year = year.value; });
      const form = h('form', { class: 'pyq-form', id: 'pyq-w-form', novalidate: true },
        h('h3', { id: 'pyq-w-step', class: 'pyq-h3', tabindex: '-1', text: '1. Name the paper' }),
        field({ id: 'pyq-w-title', label: 'Title', control: title, extra: address }),
        field({ id: 'pyq-w-year', label: 'Year', control: year, cls: 'pyq-narrow' }),
        h('div', { class: 'pyq-note' },
          h('strong', { text: 'Sections are set up for you' }),
          h('p', { text: 'SUPR: 60 minutes, +1 for a right answer, -0.25 for a wrong one.' }),
          h('p', { text: 'REAP: 120 minutes, +2 for a right answer, -0.5 for a wrong one.' }),
          h('p', { class: 'pyq-help', text: 'You can change these later: Edit details, then More settings.' })));
      const create = h('button', { type: 'submit', class: 'pyq-btn is-primary', id: 'pyq-w-create', form: 'pyq-w-form', text: 'Create and continue' });
      form.addEventListener('submit', async e => {
        e.preventDefault();
        const t = w.title.trim();
        if (t.length < 3) { setFieldError('pyq-w-title', 'Enter a title of at least 3 characters.'); title.focus(); return; }
        const y = String(w.year).trim();
        const yn = Number(y);
        if (y && !(Number.isInteger(yn) && yn >= 2000 && yn <= 2100)) { setFieldError('pyq-w-year', 'Enter a year like 2026, or leave it empty.'); year.focus(); return; }
        setFieldError('pyq-w-year', '');
        const done = busy(create, 'Creating…');
        d.busy = true;
        try {
          const data = await api('POST', '/papers', { title: t, year: y ? yn : null, sections: DEFAULT_SECTIONS });
          w.paper = data.paper;
          d.busy = false;
          announce(`Created ${w.paper.title} as a draft.`);
          goto(2);
        } catch (err) {
          d.busy = false;
          done();
          report(err);
        }
      });
      d.body.appendChild(form);
      append(d.foot, [h('button', { type: 'button', class: 'pyq-btn', text: 'Cancel', onclick: () => d.close() }), create]);
    }

    function drawImport(d) {
      d.body.appendChild(h('h3', { id: 'pyq-w-step', class: 'pyq-h3', tabindex: '-1', text: '2. Add the questions' }));
      d.body.appendChild(h('p', { class: 'pyq-help', text: `"${w.paper.title}" is saved as a draft. Students cannot see it yet.` }));
      d.body.appendChild(importPanel({
        paperId: w.paper.id,
        existing: 0,
        title: w.paper.title,
        dialog: d,
        commit: async (rows) => {
          // Stored in the order students see: by section, then sheet order.
          const rank = k => { const i = SECTION_KEYS.indexOf(k); return i < 0 ? 99 : i; };
          const questions = rows.slice().sort((a, b) => rank(a.section) - rank(b.section));
          const data = await api('PUT', `/papers/${encodeURIComponent(w.paper.id)}/questions`, { questions });
          w.paper = data.paper;
          announce(`${plural(questions.length, 'question')} imported.`);
          goto(3);
        }
      }));
      append(d.foot, [h('button', { type: 'button', class: 'pyq-btn', id: 'pyq-w-skip', text: 'Skip, add questions later', onclick: () => goto(3) })]);
    }

    function drawPublish(d) {
      const p = w.paper;
      const qs = Array.isArray(p.questions) ? p.questions : [];
      const by = { SUPR: 0, REAP: 0 };
      qs.forEach(q => { if (by[q.section] != null) by[q.section] += 1; });
      const published = p.status === 'published';
      const msg = h('p', { class: 'pyq-wizard-status', role: 'status', id: 'pyq-w-status', tabindex: '-1' });
      d.body.appendChild(h('h3', { id: 'pyq-w-step', class: 'pyq-h3', tabindex: '-1', text: '3. Check and publish' }));
      d.body.appendChild(h('div', { class: 'pyq-note' },
        h('strong', { text: p.title }),
        h('p', { text: qs.length ? `${plural(qs.length, 'question')}: SUPR ${by.SUPR}, REAP ${by.REAP}.` : 'No questions yet. Add them in the editor before you publish.' }),
        h('p', null, 'Web address: ', h('span', { class: 'pyq-mono', text: SITE + p.slug }))));
      d.body.appendChild(h('p', { class: 'pyq-help', text: 'Open the paper as a student first. When it looks right, publish it.' }));
      const preview = h('button', { type: 'button', class: 'pyq-btn', id: 'pyq-w-preview', disabled: !qs.length, onclick: e => openPreview(w.paper, e.currentTarget) }, icon('eye'), 'Preview as student');
      const publish = h('button', { type: 'button', class: 'pyq-btn is-primary', id: 'pyq-w-publish', disabled: !qs.length || published, text: published ? 'Published' : 'Publish' });
      publish.addEventListener('click', async () => {
        const done = busy(publish, 'Publishing…');
        try {
          const data = await api('POST', `/papers/${encodeURIComponent(p.id)}/status`, { status: 'published' });
          w.paper = Object.assign({}, w.paper, data.paper);
          publish.textContent = 'Published';
          msg.textContent = `Published. Students can open it at ${SITE}${w.paper.slug}.`;
          msg.focus();
          toast(`Published. Live at ${SITE}${w.paper.slug}.`);
        } catch (err) {
          done();
          report(err);
        }
      });
      d.body.appendChild(h('div', { class: 'pyq-btn-row' }, preview, publish));
      d.body.appendChild(msg);
      append(d.foot, [
        h('button', { type: 'button', class: 'pyq-btn', id: 'pyq-w-list', text: 'Back to the list', onclick: () => d.close() }),
        h('button', { type: 'button', class: 'pyq-btn is-dark', id: 'pyq-w-open', text: 'Open the paper', onclick: () => { w.goEditor = true; d.returnFocus = () => null; d.close(); } })
      ]);
    }
  }

  // ── Import (portal openQuestionImportDialog) ──────────────────────────

  async function downloadTemplate(format, btn) {
    const done = busy(btn, 'Downloading…');
    try {
      const res = await request('GET', '/import-template?format=' + format);
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        throw new Error(data.error || `Could not download the template (${res.status}).`);
      }
      downloadBlob(await res.blob(), 'pyq-import-template.' + format);
      announce('Template downloaded.');
    } catch (err) {
      report(err);
    } finally {
      done();
    }
  }

  function sectionLine(counts) {
    return SECTION_KEYS.filter(s => counts && counts[s]).map(s => s + ' ' + counts[s]).join(', ');
  }

  // Error report for the sheet's owner: one line per problem, row numbers as in the sheet.
  function downloadProblemReport(data) {
    const lines = [['row', 'level', 'problem']];
    data.rows.forEach(r => {
      (r.errors || []).forEach(e => lines.push([r.row, 'error', e]));
      (r.warnings || []).forEach(x => lines.push([r.row, 'warning', x]));
    });
    const csv = lines.map(cols => cols.map(c => '"' + String(c).replace(/"/g, '""') + '"').join(',')).join('\r\n');
    downloadBlob(new Blob([csv], { type: 'text/csv;charset=utf-8' }), 'import-problems.csv');
  }

  // o: { paperId, existing (questions now), title, dialog, commit(questions, mode, result) }
  function importPanel(o) {
    const uid = 'pyq-imp';
    const wrap = h('div', { class: 'pyq-import' });
    let result = null;
    let fileName = '';

    wrap.appendChild(h('section', { class: 'pyq-import-step', 'aria-labelledby': uid + '-s1' },
      h('h4', { id: uid + '-s1', text: '1. Fill the template' }),
      h('p', { class: 'pyq-help' }, 'One question per row. Maths works as in the editor: ', h('code', { text: '$\\frac{1}{2}mv^2$' }),
        ' inside a line, ', h('code', { text: '$$…$$' }), ' on its own line. Leave marks blank to use the section defaults. Add images later in the editor.'),
      h('div', { class: 'pyq-btn-row' },
        h('button', { type: 'button', class: 'pyq-btn is-small', id: uid + '-tpl-xlsx', onclick: e => downloadTemplate('xlsx', e.currentTarget), text: 'Template (.xlsx)' }),
        h('button', { type: 'button', class: 'pyq-btn is-small', id: uid + '-tpl-csv', onclick: e => downloadTemplate('csv', e.currentTarget), text: 'Template (.csv)' }))));

    const file = h('input', { type: 'file', accept: '.xlsx,.csv,text/csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
    const checkBtn = h('button', { type: 'button', class: 'pyq-btn is-primary', id: uid + '-check', text: 'Check sheet' });
    const errorEl = h('p', { class: 'pyq-import-msg is-error', role: 'alert', id: uid + '-error', hidden: true });
    let modeBox = null;
    if (o.existing) {
      modeBox = h('fieldset', { class: 'pyq-choice' },
        h('legend', { text: 'The questions already in this paper' }),
        h('label', null, h('input', { type: 'radio', name: uid + '-mode', value: 'append', checked: true, id: uid + '-append' }), ` Keep the ${plural(o.existing, 'question')} and add the new ones after them`),
        h('label', null, h('input', { type: 'radio', name: uid + '-mode', value: 'replace', id: uid + '-replace' }), ` Replace all ${plural(o.existing, 'question')} with the sheet`));
    }
    const drop = h('div', { class: 'pyq-dropzone' },
      field({ id: uid + '-file', label: 'Filled sheet (.xlsx or .csv)', control: file, help: `Up to ${MAX_QUESTIONS} questions in a paper. You can also drop the file here.` }));
    wrap.appendChild(h('section', { class: 'pyq-import-step', 'aria-labelledby': uid + '-s2' },
      h('h4', { id: uid + '-s2', text: '2. Check your sheet' }),
      drop, modeBox,
      h('div', { class: 'pyq-btn-row' }, checkBtn),
      errorEl));
    const resultEl = h('div', { id: uid + '-result' });
    wrap.appendChild(resultEl);

    const mode = () => {
      const r = wrap.querySelector(`input[name="${uid}-mode"]:checked`);
      return r ? r.value : 'append';
    };
    function showError(message) {
      errorEl.textContent = message || '';
      errorEl.hidden = !message;
    }

    async function check(f) {
      showError('');
      f = f || (file.files && file.files[0]);
      if (!f) { showError('Choose the filled .xlsx or .csv file first.'); file.focus(); return; }
      const ext = (f.name.split('.').pop() || '').toLowerCase();
      if (ext !== 'xlsx' && ext !== 'csv') { showError('Choose an .xlsx or .csv file. In Excel or Google Sheets use Save As or Download, then .xlsx or CSV UTF-8.'); return; }
      if (f.size > MAX_SHEET_BYTES) { showError('The file is larger than 5 MB. Split it into smaller files.'); return; }
      fileName = f.name;
      checkBtn.disabled = true;
      checkBtn.textContent = 'Checking…';
      resultEl.textContent = '';
      result = null;
      try {
        const fd = new FormData();
        fd.append('file', f, f.name);
        if (o.paperId) fd.append('paperId', o.paperId);
        result = await api('POST', '/import', fd);
        if (!result || !Array.isArray(result.rows)) throw new Error('The server returned an unexpected answer. Please try again.');
        renderReview(result);
      } catch (err) {
        result = null;
        if (err instanceof SessionEnded) return;
        showError((err && err.message) || 'Could not read that file.');
      } finally {
        checkBtn.disabled = false;
        checkBtn.textContent = 'Check sheet';
      }
    }

    function optionList(q) {
      return h('ol', { class: 'pyq-imp-options', type: 'A' }, (q.options || []).map((opt, i) => {
        const correct = i === q.answer;
        return h('li', { class: correct ? 'is-correct' : null }, rich('span', opt), correct ? h('span', { class: 'pyq-tag is-ok', text: 'correct' }) : null);
      }));
    }

    function rowEl(row) {
      const q = row.question || {};
      const errs = row.errors || [];
      const warns = row.warnings || [];
      const status = errs.length
        ? [h('span', { class: 'pyq-tag is-bad', text: 'Fix first' }), h('ul', { class: 'pyq-imp-problems is-error' }, errs.map(e => h('li', { text: e })))]
        : [h('span', { class: 'pyq-tag is-ok', text: 'Ready' }), warns.length ? h('ul', { class: 'pyq-imp-problems is-warning' }, warns.map(x => h('li', null, h('span', { class: 'pyq-sr', text: 'Warning: ' }), x))) : null];
      return h('tr', { class: errs.length ? 'has-errors' : warns.length ? 'has-warnings' : 'is-ready', 'data-row': String(row.row) },
        h('th', { scope: 'row', text: String(row.row) }),
        h('td', { text: q.section || '-' }),
        h('td', { text: q.topic || '-' }),
        h('td', { class: 'pyq-imp-q' },
          q.passage ? rich('div', q.passage, 'pyq-imp-passage') : null,
          rich('div', q.prompt || ''),
          optionList(q)),
        h('td', { class: 'pyq-imp-status' }, status));
    }

    function renderReview(data) {
      const ready = Array.isArray(data.questions) ? data.questions : [];
      const s = data.summary || { total: data.rows.length, ready: ready.length, withErrors: 0, withWarnings: 0 };
      const parts = [s.ready + ' ready'];
      if (s.withErrors) parts.push(s.withErrors + ' with problems (skipped)');
      if (s.withWarnings) parts.push(s.withWarnings + ' with warnings');
      const problemRows = data.rows.filter(r => (r.errors || []).length);
      const table = h('table', { class: 'pyq-imp-table', 'data-show': 'all' },
        h('caption', { class: 'pyq-sr', text: 'Rows in ' + fileName }),
        h('thead', null, h('tr', null, ['Row', 'Section', 'Topic', 'Question and options', 'Status'].map(t => h('th', { scope: 'col', text: t })))),
        h('tbody', null, data.rows.map(rowEl)));
      const chip = (key, label, count, tone) => h('button', {
        type: 'button', class: 'pyq-filter' + (tone ? ' is-' + tone : ''), 'aria-pressed': String(key === 'all'),
        disabled: count === 0 && key !== 'all', 'data-filter': key,
        onclick: e => {
          table.setAttribute('data-show', key);
          e.currentTarget.parentNode.querySelectorAll('.pyq-filter').forEach(b => b.setAttribute('aria-pressed', String(b === e.currentTarget)));
        }
      }, label + ' ', h('strong', { text: String(count) }));
      const commitLabel = 'Import ' + plural(ready.length, 'question') + (s.withErrors ? ', skip ' + s.withErrors : '');
      const commitBtn = ready.length ? h('button', { type: 'button', class: 'pyq-btn is-primary', id: uid + '-commit', text: commitLabel }) : null;
      const statusEl = h('p', { class: 'pyq-import-msg', role: 'status', tabindex: '-1', id: uid + '-status' });
      const summaryEl = h('p', { class: 'pyq-imp-summary', tabindex: '-1', id: uid + '-summary', text: fileName + ': ' + parts.join(' · ') });

      resultEl.textContent = '';
      resultEl.appendChild(h('section', { class: 'pyq-import-step', 'aria-labelledby': uid + '-s3' },
        h('h4', { id: uid + '-s3', text: '3. Review and import' }),
        summaryEl,
        h('div', { class: 'pyq-filters', role: 'group', 'aria-label': 'Show rows' },
          chip('all', 'All rows', data.rows.length, ''),
          chip('errors', 'Problems', s.withErrors || 0, 'error'),
          chip('warnings', 'Warnings', s.withWarnings || 0, 'warning'),
          chip('ready', 'Ready', s.ready || 0, 'ok'),
          (s.withErrors || s.withWarnings) ? h('button', { type: 'button', class: 'pyq-btn is-small', id: uid + '-report', onclick: () => downloadProblemReport(data), text: 'Download problem list (.csv)' }) : null),
        problemRows.length ? h('div', { class: 'pyq-fixlist' },
          h('p', null, h('strong', { text: 'Problems to fix' }), ' ', h('span', { class: 'pyq-help', text: 'These rows are not imported. Fix them in the sheet and check it again, or import the ready rows now.' })),
          h('ul', null, problemRows.slice(0, 50).map(r => h('li', null,
            h('button', {
              type: 'button', class: 'pyq-linkbtn', text: 'Row ' + r.row,
              onclick: () => {
                table.setAttribute('data-show', 'all');
                const tr = table.querySelector(`tr[data-row="${r.row}"]`);
                if (tr) { tr.scrollIntoView({ block: 'center' }); tr.classList.remove('is-flash'); void tr.offsetWidth; tr.classList.add('is-flash'); }
              }
            }), ' ' + r.errors.join('; '))),
            problemRows.length > 50 ? h('li', { class: 'pyq-help', text: `and ${problemRows.length - 50} more rows. Download the problem list for all of them.` }) : null)) : null,
        Array.isArray(data.notes) && data.notes.length ? h('ul', { class: 'pyq-imp-notes' }, data.notes.map(n => h('li', { text: n }))) : null,
        h('div', { class: 'pyq-imp-wrap' }, table),
        h('div', { class: 'pyq-btn-row pyq-imp-actions' }, commitBtn),
        statusEl));
      summaryEl.focus();

      if (!commitBtn) return;
      commitBtn.addEventListener('click', async () => {
        const m = o.existing ? mode() : 'append';
        const total = (m === 'replace' ? 0 : o.existing) + ready.length;
        if (total > MAX_QUESTIONS) {
          statusEl.className = 'pyq-import-msg is-error';
          statusEl.textContent = `A paper can have at most ${MAX_QUESTIONS} questions. This would make ${total}.`;
          statusEl.focus();
          return;
        }
        if (m === 'replace' && o.existing) {
          const ok = await confirmDialog({
            title: 'Replace all the questions?',
            message: [
              `All ${plural(o.existing, 'question')} in "${o.title}" will be deleted and replaced by the ${plural(ready.length, 'question')} from ${fileName}.`,
              'Students who saved progress on the old questions lose that progress.'
            ],
            confirm: `Replace all ${o.existing}`,
            danger: true
          });
          if (!ok) return;
        }
        const done = busy(commitBtn, 'Importing…');
        statusEl.className = 'pyq-import-msg';
        statusEl.textContent = '';
        if (o.dialog) o.dialog.busy = true;
        try {
          const finished = await o.commit(ready, m, data);
          if (o.dialog) o.dialog.busy = false;
          if (finished === false) { done(); return; }
          if (commitBtn.isConnected) {
            commitBtn.remove();
            statusEl.className = 'pyq-import-msg is-success';
            statusEl.textContent = plural(ready.length, 'question') + ' imported (' + sectionLine(s.bySection) + ').';
            statusEl.focus();
          }
        } catch (err) {
          if (o.dialog) o.dialog.busy = false;
          done();
          if (err instanceof SessionEnded) return;
          statusEl.className = 'pyq-import-msg is-error';
          statusEl.textContent = 'Nothing was imported: ' + [err.message].concat((err.details || []).slice(0, 3).map(detailText)).join(' ');
          statusEl.focus();
        }
      });
    }

    checkBtn.addEventListener('click', () => check());
    file.addEventListener('change', () => {
      showError('');
      resultEl.textContent = '';
      result = null;
      if (file.files && file.files[0]) setTimeout(() => check(), 0);
    });
    // Portal: the destination changes the checks, so a reviewed sheet is checked again.
    if (modeBox) modeBox.addEventListener('change', () => { if (result) check(); });
    // Dropping the sheet on step 2 works like choosing it.
    let depth = 0;
    const hasFiles = e => e.dataTransfer && Array.prototype.indexOf.call(e.dataTransfer.types || [], 'Files') !== -1;
    drop.addEventListener('dragenter', e => { if (!hasFiles(e)) return; e.preventDefault(); depth++; drop.classList.add('is-dropping'); });
    drop.addEventListener('dragover', e => { if (hasFiles(e)) e.preventDefault(); });
    drop.addEventListener('dragleave', () => { depth = Math.max(0, depth - 1); if (!depth) drop.classList.remove('is-dropping'); });
    drop.addEventListener('drop', e => {
      if (!hasFiles(e)) return;
      e.preventDefault();
      depth = 0;
      drop.classList.remove('is-dropping');
      const f = e.dataTransfer.files && e.dataTransfer.files[0];
      if (f) check(f);
    });
    return wrap;
  }

  // Import from the editor: the rows are added to (or replace) the paper's questions and saved.
  function openImport() {
    const p = state.paper;
    const existing = state.questions.filter(q => !isBlankNew(q)).length;
    openDialog({
      title: 'Import questions from Excel / CSV',
      size: 'large',
      render: d => {
        d.body.appendChild(importPanel({
          paperId: p.id,
          existing,
          title: p.title,
          dialog: d,
          commit: async (questions, mode) => {
            dropBlankNew();
            const incoming = questions.map(q => toEditable(q));
            state.questions = mode === 'replace' ? incoming : state.questions.concat(incoming);
            sortQuestions();
            state.currentKey = incoming[0] ? incoming[0]._key : state.currentKey;
            refreshDirty();
            const ok = await save({ noteHint: mode === 'replace' ? `Replaced the questions (${questions.length} now)` : `Added ${plural(questions.length, 'question')}` });
            renderEditor();
            d.returnFocus = () => byId(ok ? 'pyq-q-h' : 'pyq-save');
            d.close();
            if (!ok) {
              toast('The questions are in the editor but not saved yet. Fix anything shown, then press Save.', true);
              return false;
            }
            toast(`${mode === 'replace' ? 'Replaced the questions with' : 'Imported'} ${plural(questions.length, 'question')}. Saved.`);
            return true;
          }
        }));
      }
    });
  }

  // ── Editor: model ─────────────────────────────────────────────────────

  function paperSections() {
    const list = Array.isArray(state.paper && state.paper.sections) && state.paper.sections.length ? state.paper.sections : DEFAULT_SECTIONS;
    return list.filter(s => s && SECTION_KEYS.includes(s.key)).slice().sort((a, b) => (a.order || 0) - (b.order || 0));
  }
  const sectionKeys = () => paperSections().map(s => s.key);
  function rank(key) {
    const i = sectionKeys().indexOf(key);
    return i < 0 ? 99 : i;
  }
  // Students see the questions by section, then position; the editor keeps the same order.
  function sortQuestions() {
    state.questions.sort((a, b) => rank(a.section) - rank(b.section));
  }

  const num = v => String(v == null ? '' : v);
  // The marks most questions of a section have (else the section defaults).
  function marksFor(section, except) {
    const count = {};
    let best = null;
    state.questions.forEach(q => {
      if (q.section !== section || q === except) return;
      const k = num(Number(q.marks)) + '|' + num(Math.abs(Number(q.neg)));
      count[k] = (count[k] || 0) + 1;
      if (!best || count[k] > count[best]) best = k;
    });
    if (best) { const [m, n] = best.split('|'); return { marks: m, neg: n }; }
    const d = SECTION_DEFAULTS[section] || SECTION_DEFAULTS.SUPR;
    return { marks: num(d.marks), neg: num(d.neg) };
  }

  function toEditable(q) {
    const keys = sectionKeys();
    const section = q && SECTION_KEYS.includes(q.section) ? q.section : (keys[0] || 'SUPR');
    const d = SECTION_DEFAULTS[section];
    const out = {
      _key: newKey(),
      _id: (q && typeof q.id === 'string' && q.id) || '', // server id: sent back so saved student progress keeps matching
      _uploads: [],
      _undo: null,
      _notice: '',
      section,
      topic: (q && q.topic) || '',
      difficulty: (q && q.difficulty) || 'medium',
      recall: (q && q.recall) || 'full',
      passage: (q && q.passage) || '',
      prompt: (q && q.prompt) || '',
      imageUrls: Array.isArray(q && q.imageUrls) ? q.imageUrls.filter(u => typeof u === 'string') : [],
      options: Array.isArray(q && q.options) ? q.options.map(o => String(o == null ? '' : o)) : ['', '', '', ''],
      answer: q && Number.isInteger(q.answer) ? q.answer : -1,
      marks: num(q && q.marks != null ? q.marks : d.marks),
      // Shown as a positive number, as in the portal ("Negative 0.25"); sent as -0.25.
      neg: num(Math.abs(Number(q && q.negativeMarks != null ? q.negativeMarks : -d.neg)))
    };
    TEXT_FIELDS.forEach(k => { out[k] = (q && q[k]) || ''; });
    return out;
  }

  function questionPayload(q) {
    const neg = Math.abs(Number(q.neg));
    const out = {
      ...(q._id ? { id: q._id } : {}),
      section: q.section,
      topic: q.topic.trim(),
      difficulty: q.difficulty,
      recall: q.recall,
      prompt: q.prompt.trim(),
      passage: q.passage.trim(),
      imageUrls: q.imageUrls.slice(),
      options: q.options.map(o => o.trim()),
      answer: q.answer,
      marks: Number(q.marks),
      negativeMarks: neg ? -neg : 0
    };
    TEXT_FIELDS.forEach(k => { out[k] = q[k].trim(); });
    return out;
  }

  // A question added in the editor and never typed into is dropped instead of being an error.
  function isBlankNew(q) {
    return !q._id && !q.prompt.trim() && !q.passage.trim() && q.options.every(o => !o.trim()) &&
      !q.imageUrls.length && !q._uploads.length && TEXT_FIELDS.every(k => !q[k].trim());
  }
  const questionsPayload = () => state.questions.filter(q => !isBlankNew(q)).map(questionPayload);

  function dropBlankNew(keep) {
    const before = state.questions.length;
    const at = state.questions.findIndex(q => q._key === state.currentKey);
    state.questions = state.questions.filter(q => q === keep || !isBlankNew(q));
    if (state.currentKey && !state.questions.some(q => q._key === state.currentKey)) {
      // Back to the question before the dropped one, where the admin was.
      const back = state.questions[Math.min(Math.max(0, at - 1), state.questions.length - 1)];
      state.currentKey = back ? back._key : null;
    }
    return before !== state.questions.length;
  }

  const current = () => state.questions.find(q => q._key === state.currentKey) || null;
  const indexOf = q => state.questions.indexOf(q);
  const pendingUploads = () => state.questions.some(q => q._uploads.length);

  function refreshDirty() {
    state.dirty = JSON.stringify(questionsPayload()) !== state.savedJson;
    refreshChip();
    scheduleDraft();
  }

  // ── Unsaved work kept in this browser (portal bindDraftAutosave / restoreDraft) ──

  let draftTimer = 0;
  const draftKey = id => DRAFT_PREFIX + id;
  function scheduleDraft() {
    clearTimeout(draftTimer);
    draftTimer = setTimeout(writeDraft, 400);
  }
  function writeDraft() {
    if (state.view !== 'editor' || !state.paper) return;
    try {
      if (!state.dirty) localStorage.removeItem(draftKey(state.paper.id));
      else localStorage.setItem(draftKey(state.paper.id), JSON.stringify({ updatedAt: state.paper.updatedAt, at: Date.now(), questions: questionsPayload() }));
    } catch (e) { /* storage full or blocked: the beforeunload guard still applies */ }
  }
  function clearDraft(id) {
    clearTimeout(draftTimer);
    try { localStorage.removeItem(draftKey(id)); } catch (e) { /* ignore */ }
  }
  // Only when the paper has not changed on the server since the draft was made.
  function readDraft(paper) {
    try {
      const d = JSON.parse(localStorage.getItem(draftKey(paper.id)) || 'null');
      if (!d || !Array.isArray(d.questions)) return null;
      if (d.updatedAt !== paper.updatedAt) { clearDraft(paper.id); return null; }
      return d;
    } catch (e) { return null; }
  }

  // ── Editor: validation ────────────────────────────────────────────────

  function validNumber(v, min, max) {
    const s = String(v == null ? '' : v).trim();
    const n = Number(s);
    return s !== '' && Number.isFinite(n) && n >= min && n <= max;
  }

  function validateQuestion(q) {
    const errs = [];
    if (!sectionKeys().includes(q.section)) errs.push({ key: 'section', message: 'Choose a section this paper has.' });
    if (!q.topic.trim()) errs.push({ key: 'topic', message: 'Enter a topic, for example Algebra.' });
    if (!q.prompt.trim()) errs.push({ key: 'prompt', message: 'Write the question.' });
    q.options.forEach((o, j) => {
      if (!o.trim()) errs.push({ key: 'opt' + j, message: `Option ${LETTERS[j]} is empty. Fill it or remove it.` });
    });
    if (q.options.length < MIN_OPTIONS) errs.push({ key: 'answer', message: 'Add at least 2 options.' });
    if (!Number.isInteger(q.answer) || q.answer < 0 || q.answer >= q.options.length) errs.push({ key: 'answer', message: 'Click the letter of the correct option.' });
    if (!validNumber(q.marks, 0, 20)) errs.push({ key: 'marks', message: 'Marks must be a number from 0 to 20.' });
    if (String(q.neg).trim() === '' || !validNumber(Math.abs(Number(q.neg)), 0, 20)) errs.push({ key: 'neg', message: 'Enter 0 or a number like 0.25.' });
    if (q.imageUrls.some(u => !ASSET_RE.test(u))) errs.push({ key: 'images', message: 'Upload every image here. Remove the image that was linked from another site.' });
    if (q.imageUrls.length > MAX_IMAGES) errs.push({ key: 'images', message: `Use at most ${MAX_IMAGES} images.` });
    return errs;
  }

  const FIELD_FOR = { section: 'pyq-f-section', topic: 'pyq-f-topic', prompt: 'pyq-f-prompt', marks: 'pyq-f-marks', neg: 'pyq-f-neg', images: 'pyq-f-img-add' };

  function allProblems() {
    const out = [];
    state.questions.forEach((q, i) => {
      if (isBlankNew(q)) return;
      validateQuestion(q).forEach(e => out.push({ q, n: i + 1, key: e.key, message: e.message }));
    });
    return out;
  }
  const problemQuestions = () => new Set(allProblems().map(p => p.q));

  // ── Address: where the admin is, so a refresh comes back there ─────────
  // #pyq (paper list) or #pyq/<paper id>/<question number>. Replaced, not pushed,
  // so the browser's Back button is not filled with every question visited.

  function setRoute() {
    if (!navItem.classList.contains('active')) return;
    let route = '#pyq';
    if (state.view === 'editor' && state.paper) {
      route += '/' + encodeURIComponent(state.paper.id);
      const i = state.questions.indexOf(current());
      if (i >= 0) route += '/' + (i + 1);
    }
    if (location.hash !== route) history.replaceState(null, '', route);
  }

  function readRoute() {
    const parts = location.hash.slice(1).split('/');
    if (parts[0] !== 'pyq' || !parts[1]) return null;
    let paperId = '';
    try { paperId = decodeURIComponent(parts[1]); } catch (e) { return null; }
    return { paperId, n: parseInt(parts[2], 10) || 1 };
  }

  let routing = false;
  async function openFromRoute(route) {
    if (routing) return;
    routing = true;
    try {
      loadPapers();
      await openEditor(route.paperId);
      const q = state.view === 'editor' && state.paper && state.paper.id === route.paperId
        ? state.questions[route.n - 1] : null;
      if (q && q._key !== state.currentKey) selectQuestion(q);
      else setRoute(); // also turns a deleted paper's address back into #pyq
    } finally {
      routing = false;
    }
  }

  // ── Editor: open and leave ────────────────────────────────────────────

  async function openEditor(id, btn) {
    const done = busy(btn, 'Opening…');
    try {
      const data = await api('GET', `/papers/${encodeURIComponent(id)}`);
      startEditor(data.paper);
    } catch (err) {
      report(err);
      done();
    }
  }

  function loadPaper(paper) {
    state.paper = paper;
    state.questions = (paper.questions || []).map(q => toEditable(q));
    sortQuestions();
    state.savedJson = JSON.stringify(questionsPayload());
    state.dirty = false;
    state.showAll = false;
    state.serverProblems = [];
    state.restored = false;
  }

  function startEditor(paper) {
    loadPaper(paper);
    const draft = readDraft(paper);
    if (draft && JSON.stringify(draft.questions) !== state.savedJson) {
      state.questions = draft.questions.map(q => toEditable(q));
      sortQuestions();
      state.dirty = true;
      state.restored = true;
    }
    state.currentKey = state.questions.length ? state.questions[0]._key : null;
    state.view = 'editor';
    renderEditor();
    setRoute();
    const main = document.querySelector('.main-content');
    if (main) main.scrollTop = 0;
    const target = byId('pyq-ed-title');
    if (target) target.focus();
  }

  async function leaveEditor() {
    dropBlankNew();
    refreshDirty();
    if (state.dirty) {
      const ok = await confirmDialog({
        title: 'Leave without saving?',
        message: 'Your unsaved changes to the questions will be lost.',
        confirm: 'Leave without saving',
        cancel: 'Stay',
        danger: true
      });
      if (!ok) return;
      clearDraft(state.paper.id);
    }
    state.dirty = false;
    state.view = 'list';
    state.paper = null;
    state.questions = [];
    state.listLoaded = false;
    renderList();
    setRoute();
    const h2 = byId('pyq-list-h');
    if (h2) h2.focus();
    loadPapers('pyq-list-h');
  }

  // ── Editor: rendering ─────────────────────────────────────────────────

  function renderEditor() {
    root.textContent = '';
    append(root, [
      h('header', { class: 'pyq-ed-head', id: 'pyq-ed-head' }),
      h('div', { class: 'pyq-toolbar', id: 'pyq-toolbar' }),
      state.restored ? h('div', { class: 'pyq-restored', id: 'pyq-restored', role: 'status' },
        h('span', { text: 'Your unsaved changes from last time are back. Press Save to keep them.' }),
        h('button', { type: 'button', class: 'pyq-btn is-small', id: 'pyq-restored-discard', onclick: discardRestored, text: 'Discard them' })) : null,
      h('div', { class: 'pyq-problems', id: 'pyq-problems', role: 'region', 'aria-label': 'Problems to fix', tabindex: '-1', hidden: true }),
      h('div', { class: 'pyq-workspace' },
        h('nav', { class: 'pyq-card pyq-nav', id: 'pyq-nav', 'aria-labelledby': 'pyq-nav-h' }),
        h('section', { class: 'pyq-card pyq-pane', id: 'pyq-pane', 'aria-labelledby': 'pyq-q-h' }))
    ]);
    renderHead();
    renderToolbar();
    renderNav();
    renderPane();
    renderProblems();
    refreshChip();
  }

  async function discardRestored() {
    const ok = await confirmDialog({
      title: 'Discard the unsaved changes?',
      message: 'The questions go back to the last saved version.',
      confirm: 'Discard changes',
      danger: true
    });
    if (!ok) return;
    clearDraft(state.paper.id);
    const paper = state.paper;
    loadPaper(paper);
    state.currentKey = state.questions.length ? state.questions[0]._key : null;
    renderEditor();
    const t = byId('pyq-ed-title');
    if (t) t.focus();
    flashChip('Changes discarded');
  }

  function renderHead() {
    const box = byId('pyq-ed-head');
    if (!box) return;
    const p = state.paper;
    const published = p.status === 'published';
    box.textContent = '';
    append(box, [
      h('button', { type: 'button', class: 'pyq-btn is-ghost', id: 'pyq-back', onclick: leaveEditor }, icon('back'), h('span', { text: 'Papers' })),
      h('div', { class: 'pyq-ed-titlebox' },
        h('h2', { id: 'pyq-ed-title', class: 'pyq-ed-title', tabindex: '-1', text: p.title || 'Untitled paper' }),
        h('div', { class: 'pyq-ed-meta' },
          p.year != null ? h('span', { text: String(p.year) }) : null,
          statusChip(p.status),
          h('span', { id: 'pyq-ed-count' }),
          h('span', { class: 'pyq-save-chip is-saved', id: 'pyq-chip', role: 'status', 'aria-live': 'polite' }))),
      h('div', { class: 'pyq-ed-actions' },
        h('button', { type: 'button', class: 'pyq-btn', id: 'pyq-details-btn', onclick: openDetails }, icon('pen'), 'Edit details'),
        h('button', { type: 'button', class: 'pyq-btn', id: 'pyq-preview-btn', onclick: e => previewFromEditor(e.currentTarget) }, icon('eye'), 'Preview as student'),
        published
          ? h('button', { type: 'button', class: 'pyq-btn', id: 'pyq-status-btn', onclick: e => changeStatus('draft', e.currentTarget), text: 'Unpublish' })
          : h('button', { type: 'button', class: 'pyq-btn is-primary', id: 'pyq-status-btn', onclick: e => changeStatus('published', e.currentTarget), text: 'Publish' }))
    ]);
    refreshChip();
  }

  // Portal showSaveChip: one chip that always says where the work stands.
  let chipTimer = null;
  let chipFlash = null;
  function refreshChip() {
    const chip = byId('pyq-chip');
    if (!chip) return;
    let stateName = 'saved';
    let text = 'Saved';
    const problems = state.showAll ? problemQuestions().size : 0;
    // A flashed message ("Saved, note added") never hides newer unsaved work.
    if (state.saving) { stateName = 'saving'; text = 'Saving…'; }
    else if (pendingUploads()) { stateName = 'saving'; text = 'Uploading…'; }
    else if (problems) { stateName = 'unsaved'; text = problems === 1 ? 'Not saved: fix 1 question' : `Not saved: fix ${problems} questions`; }
    else if (state.dirty) { stateName = 'unsaved'; text = 'Unsaved changes'; }
    else if (chipFlash) { stateName = chipFlash[1]; text = chipFlash[0]; }
    chip.className = 'pyq-save-chip is-' + stateName;
    chip.textContent = '';
    if (stateName === 'saved') chip.appendChild(icon('check', 14));
    chip.appendChild(document.createTextNode(text));
    const count = byId('pyq-ed-count');
    if (count) count.textContent = plural(state.questions.filter(q => !isBlankNew(q)).length, 'question');
  }
  function flashChip(text, stateName) {
    chipFlash = [text, stateName || 'saved'];
    refreshChip();
    clearTimeout(chipTimer);
    chipTimer = setTimeout(() => { chipFlash = null; refreshChip(); }, 2600);
  }

  function sectionCounts() {
    const by = {};
    SECTION_KEYS.forEach(k => { by[k] = 0; });
    state.questions.forEach(q => { if (!isBlankNew(q) && by[q.section] != null) by[q.section] += 1; });
    return by;
  }

  function renderToolbar() {
    const box = byId('pyq-toolbar');
    if (!box) return;
    box.textContent = '';
    const by = sectionCounts();
    const total = state.questions.filter(q => !isBlankNew(q)).length;
    const keys = sectionKeys();
    const full = keys.reduce((s, k) => s + SECTION_DEFAULTS[k].full, 0) || 90;
    const menu = h('details', { class: 'pyq-menu', id: 'pyq-add-menu' },
      h('summary', { class: 'pyq-btn is-primary', id: 'pyq-add-btn' }, icon('plus'), 'Add questions'),
      h('div', { class: 'pyq-menu-list' },
        h('button', { type: 'button', class: 'pyq-menu-item', id: 'pyq-add-write', onclick: () => { menu.open = false; addQuestion(); } },
          h('strong', { text: 'Write a question' }), h('span', { text: 'Type it in the editor' })),
        h('button', { type: 'button', class: 'pyq-menu-item', id: 'pyq-add-import', onclick: () => { menu.open = false; openImport(); } },
          h('strong', { text: 'Import Excel / CSV' }), h('span', { text: 'Check the rows before they are added' }))));
    wireMenu(menu);
    append(box, [
      h('div', { class: 'pyq-progress' },
        h('div', { class: 'pyq-progress-head' },
          h('strong', { text: `${total} / ${full} questions` }),
          keys.map(k => {
            const isFull = by[k] >= SECTION_DEFAULTS[k].full;
            return h('span', { class: 'pyq-chip' + (isFull ? ' is-full' : '') }, `${k} ${by[k]}/${SECTION_DEFAULTS[k].full}`, isFull ? h('span', { class: 'pyq-sr', text: ' (full)' }) : null);
          })),
        h('div', { class: 'pyq-bar', role: 'progressbar', 'aria-label': 'Questions in the paper', 'aria-valuemin': '0', 'aria-valuemax': String(full), 'aria-valuenow': String(Math.min(total, full)) },
          h('div', { class: 'pyq-bar-fill', style: `width:${Math.min(100, Math.round(total / full * 100))}%` }))),
      menu
    ]);
  }

  function wireMenu(menu) {
    menu.addEventListener('toggle', () => {
      if (menu.open) {
        const first = menu.querySelector('.pyq-menu-item');
        if (first) first.focus();
      }
    });
    menu.addEventListener('keydown', e => {
      if (e.key === 'Escape' && menu.open) {
        e.preventDefault();
        e.stopPropagation();
        menu.open = false;
        menu.querySelector('summary').focus();
      } else if ((e.key === 'ArrowDown' || e.key === 'ArrowUp') && menu.open) {
        const items = Array.from(menu.querySelectorAll('.pyq-menu-item'));
        const i = items.indexOf(document.activeElement);
        if (i < 0) return;
        e.preventDefault();
        items[(i + (e.key === 'ArrowDown' ? 1 : items.length - 1)) % items.length].focus();
      }
    });
  }

  // Paper navigator: a number grid per section, numbered as the student sees the paper.
  function boxLabel(q, problem, complete) {
    return `Question ${indexOf(q) + 1}` + (problem ? ', needs fixing' : complete ? '' : ', not finished') + (q._id ? '' : ', not saved yet');
  }

  function renderNav() {
    const box = byId('pyq-nav');
    if (!box) return;
    box.textContent = '';
    box.appendChild(h('div', { class: 'pyq-pane-head' },
      h('h3', { id: 'pyq-nav-h', class: 'pyq-pane-title', text: 'Paper' }),
      h('span', { class: 'pyq-help', text: 'Click a number to edit' })));
    const shown = state.questions.filter(q => !isBlankNew(q) || q._key === state.currentKey);
    if (!shown.length) {
      box.appendChild(h('p', { class: 'pyq-help', text: 'No questions yet. Use Add questions.' }));
      return;
    }
    const bad = state.showAll ? problemQuestions() : new Set();
    const by = sectionCounts();
    const keys = sectionKeys().slice();
    shown.forEach(q => { if (!keys.includes(q.section)) keys.push(q.section); });
    const grids = h('div', { class: 'pyq-nav-sections' });
    keys.forEach(k => {
      const list = shown.filter(q => q.section === k);
      const labelId = 'pyq-nav-' + k;
      grids.appendChild(h('p', { class: 'pyq-nav-label', id: labelId }, k, h('span', { text: SECTION_DEFAULTS[k] ? `${by[k] || 0}/${SECTION_DEFAULTS[k].full}` : String(list.length) })));
      const grid = h('div', { class: 'pyq-nav-grid', role: 'group', 'aria-labelledby': labelId });
      if (!list.length) grid.appendChild(h('span', { class: 'pyq-help', text: 'None yet' }));
      list.forEach(q => {
        const selected = q._key === state.currentKey;
        const problem = bad.has(q);
        const complete = !problem && !validateQuestion(q).length;
        grid.appendChild(h('button', {
          type: 'button',
          class: 'pyq-qbox' + (selected ? ' is-selected' : '') + (problem ? ' is-problem' : complete ? ' is-complete' : ' is-incomplete'),
          'data-key': q._key,
          tabindex: selected ? '0' : '-1',
          'aria-current': selected ? 'true' : null,
          'aria-label': boxLabel(q, problem, complete),
          title: (q.topic || 'No topic') + ' · ' + q.difficulty,
          onclick: () => selectQuestion(q, true)
        }, String(indexOf(q) + 1)));
      });
      grids.appendChild(grid);
    });
    box.appendChild(grids);
    box.appendChild(h('p', { class: 'pyq-nav-key pyq-help' },
      h('span', { class: 'pyq-key is-complete', 'aria-hidden': 'true' }), 'Ready ',
      h('span', { class: 'pyq-key is-incomplete', 'aria-hidden': 'true' }), 'Not finished ',
      state.showAll ? [h('span', { class: 'pyq-key is-problem', 'aria-hidden': 'true', text: '!' }), 'Needs fixing'] : null));
    if (!box.querySelector('.pyq-qbox[tabindex="0"]')) {
      const first = box.querySelector('.pyq-qbox');
      if (first) first.tabIndex = 0;
    }
  }

  // Arrow keys move between the numbers (roving focus); Enter or Space opens one.
  function navKeys(e) {
    const btn = e.target.closest && e.target.closest('.pyq-qbox');
    if (!btn) return;
    const all = Array.from(byId('pyq-nav').querySelectorAll('.pyq-qbox'));
    const i = all.indexOf(btn);
    let next = null;
    if (e.key === 'ArrowRight') next = all[i + 1];
    else if (e.key === 'ArrowLeft') next = all[i - 1];
    else if (e.key === 'Home') next = all[0];
    else if (e.key === 'End') next = all[all.length - 1];
    else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      const r = btn.getBoundingClientRect();
      const cx = r.left + r.width / 2;
      const down = e.key === 'ArrowDown';
      const rows = all.map(b => ({ b, r: b.getBoundingClientRect() }))
        .filter(x => down ? x.r.top > r.bottom - 2 : x.r.bottom < r.top + 2);
      if (rows.length) {
        const rowTop = down ? Math.min(...rows.map(x => x.r.top)) : Math.max(...rows.map(x => x.r.top));
        const row = rows.filter(x => Math.abs(x.r.top - rowTop) < 2);
        row.sort((a, b) => Math.abs(a.r.left + a.r.width / 2 - cx) - Math.abs(b.r.left + b.r.width / 2 - cx));
        next = row[0].b;
      }
    } else return;
    e.preventDefault();
    if (!next) return;
    all.forEach(b => { b.tabIndex = -1; });
    next.tabIndex = 0;
    next.focus();
  }

  function selectQuestion(q, focusPane) {
    if (!q) return;
    const prev = current();
    state.currentKey = q._key;
    if (prev && prev !== q && isBlankNew(prev)) {
      state.questions = state.questions.filter(x => x !== prev);
      refreshDirty();
    }
    renderNav();
    renderPane();
    renderToolbar();
    refreshChip();
    setRoute();
    if (focusPane) {
      const head = byId('pyq-q-h');
      if (head) head.focus();
    }
    announce(`Question ${indexOf(q) + 1} of ${state.questions.length}.`);
  }

  // The question pane: head, form, live preview and the sticky save bar.
  function renderPane() {
    const box = byId('pyq-pane');
    if (!box) return;
    box.textContent = '';
    const q = current();
    if (!q) {
      box.appendChild(h('h3', { id: 'pyq-q-h', class: 'pyq-pane-title', tabindex: '-1', text: 'Add the first questions' }));
      box.appendChild(h('div', { class: 'pyq-empty-pane' },
        h('p', { text: 'Import a filled Excel or CSV sheet, or type the questions one by one.' }),
        h('div', { class: 'pyq-btn-row' },
          h('button', { type: 'button', class: 'pyq-btn is-primary', id: 'pyq-empty-import', onclick: openImport, text: 'Import Excel / CSV' }),
          h('button', { type: 'button', class: 'pyq-btn', id: 'pyq-empty-write', onclick: () => addQuestion(), text: 'Write a question' }))));
      return;
    }
    const i = indexOf(q);
    const n = state.questions.length;
    const same = state.questions.filter(x => x.section === q.section);
    const pos = same.indexOf(q);
    box.appendChild(h('div', { class: 'pyq-pane-head' },
      h('h3', { id: 'pyq-q-h', class: 'pyq-pane-title', tabindex: '-1' }),
      h('div', { class: 'pyq-pane-tools' },
        h('button', { type: 'button', class: 'pyq-icon-btn', id: 'pyq-prev', disabled: i === 0, 'aria-label': 'Previous question', title: 'Previous question', onclick: () => selectQuestion(state.questions[i - 1], false) }, icon('left')),
        h('button', { type: 'button', class: 'pyq-icon-btn', id: 'pyq-next', disabled: i === n - 1, 'aria-label': 'Next question', title: 'Next question', onclick: () => selectQuestion(state.questions[i + 1], false) }, icon('right')),
        h('button', { type: 'button', class: 'pyq-btn is-small', id: 'pyq-move-up', disabled: pos <= 0, 'aria-label': `Move question ${i + 1} earlier`, onclick: () => moveQuestion(q, -1) }, icon('up', 14), 'Earlier'),
        h('button', { type: 'button', class: 'pyq-btn is-small', id: 'pyq-move-down', disabled: pos >= same.length - 1, 'aria-label': `Move question ${i + 1} later`, onclick: () => moveQuestion(q, 1) }, icon('down', 14), 'Later'))));
    updatePaneHead();
    box.appendChild(buildForm(q));
    refreshErrors(q);
    schedulePreview(0);
  }

  function updatePaneHead() {
    const q = current();
    const head = byId('pyq-q-h');
    if (!q || !head) return;
    const i = indexOf(q);
    head.textContent = '';
    append(head, [q._id ? `Question ${i + 1}` : `New question ${i + 1}`, h('span', { class: 'pyq-muted', text: ` of ${state.questions.length} · ${q.section}` })]);
  }

  function buildForm(q) {
    const form = h('form', { class: 'pyq-qform', id: 'pyq-qform', novalidate: true, 'aria-labelledby': 'pyq-q-h' });
    form.addEventListener('submit', e => { e.preventDefault(); save(); });
    const changed = () => { refreshDirty(); if (state.showAll) { refreshErrors(q); renderProblems(); } schedulePreview(); };
    const bind = (control, key, evt) => {
      control.addEventListener(evt || 'input', () => { q[key] = control.value; changed(); });
      return control;
    };

    // Details row (portal qf-meta): section, topic, difficulty, marks.
    const section = select(sectionKeys().map(k => [k, k]).concat(sectionKeys().includes(q.section) ? [] : [[q.section, q.section + ' (not in this paper)']]), q.section);
    section.addEventListener('change', () => changeSection(q, section.value));
    const topics = h('datalist', { id: 'pyq-topics' }, Array.from(new Set(state.questions.map(x => x.topic.trim()).filter(Boolean))).sort().map(t => h('option', { value: t })));
    const topic = bind(textInput(q.topic, { maxlength: 80, list: 'pyq-topics', placeholder: 'Algebra' }), 'topic');
    const difficulty = bind(select(DIFFICULTIES, q.difficulty), 'difficulty', 'change');
    const marks = bind(numInput(q.marks, { min: 0, max: 20 }), 'marks');
    const neg = bind(numInput(q.neg, { min: 0, max: 20 }), 'neg');
    const meta = h('div', { class: 'pyq-qmeta' },
      field({ id: 'pyq-f-section', label: 'Section', control: section }),
      field({ id: 'pyq-f-topic', label: 'Topic', control: topic, cls: 'pyq-topic', extra: topics }),
      field({ id: 'pyq-f-difficulty', label: 'Difficulty', control: difficulty }),
      field({ id: 'pyq-f-marks', label: 'Marks', control: marks }),
      field({ id: 'pyq-f-neg', label: 'Minus if wrong', control: neg }));

    const prompt = bind(textArea(q.prompt, { rows: 4, placeholder: 'Type the question' }), 'prompt');
    const passage = bind(textArea(q.passage, { rows: 3, placeholder: 'Shared passage, table or data set' }), 'passage');
    const passageBox = h('details', { class: 'pyq-collapse', open: !!q.passage.trim() },
      h('summary', null, 'Passage or context', h('span', { class: 'pyq-optional', text: ' (optional)' })),
      field({ id: 'pyq-f-passage', label: 'Passage or context', srLabel: true, control: passage, help: 'Shown above the question. For a passage used by several questions, repeat it on each one.' }));

    const explanation = bind(textArea(q.explanation, { rows: 4, placeholder: 'How to solve it' }), 'explanation');

    // Extra help for students: closed by default.
    const filled = () => EXTRAS.filter(([k]) => q[k].trim()).length + (q.recall === 'partial' ? 1 : 0);
    const extraCount = h('span', { class: 'pyq-optional' });
    const showFilled = () => { const f = filled(); extraCount.textContent = f ? ` (${f} filled)` : ' (optional)'; };
    showFilled();
    const recall = select(RECALLS, q.recall);
    recall.addEventListener('change', () => { q.recall = recall.value; showFilled(); changed(); });
    const extras = h('details', { class: 'pyq-collapse', id: 'pyq-extras' },
      h('summary', null, 'Extra help for students', extraCount),
      h('div', { class: 'pyq-extra-grid' },
        EXTRAS.map(([k, label, help]) => {
          const ta = textArea(q[k], { rows: 2 });
          ta.addEventListener('input', () => { q[k] = ta.value; showFilled(); changed(); });
          return field({ id: 'pyq-f-' + k, label, control: ta, help, optional: true });
        }),
        field({ id: 'pyq-f-recall', label: 'How well it was remembered', control: recall, help: 'Partly remembered tells students the wording may differ from the real paper.' })));

    // Live student view (portal "Student view" with Hide preview).
    const previewBody = h('div', { class: 'pyq-preview-body', id: 'pyq-preview-body', hidden: !state.previewOpen });
    const previewToggle = h('button', {
      type: 'button', class: 'pyq-btn is-small', id: 'pyq-preview-toggle', 'aria-expanded': String(state.previewOpen), 'aria-controls': 'pyq-preview-body',
      text: state.previewOpen ? 'Hide preview' : 'Show preview'
    });
    previewToggle.addEventListener('click', () => {
      state.previewOpen = !state.previewOpen;
      previewBody.hidden = !state.previewOpen;
      previewToggle.textContent = state.previewOpen ? 'Hide preview' : 'Show preview';
      previewToggle.setAttribute('aria-expanded', String(state.previewOpen));
      if (state.previewOpen) schedulePreview(0);
    });
    const preview = h('section', { class: 'pyq-preview', 'aria-labelledby': 'pyq-preview-h' },
      h('div', { class: 'pyq-preview-bar' },
        h('h4', { id: 'pyq-preview-h', class: 'pyq-pane-title', text: 'Student view' }),
        previewToggle),
      previewBody);

    // Sticky save bar (portal qf-actions).
    const actions = h('div', { class: 'pyq-actions', id: 'pyq-actions' },
      h('div', { class: 'pyq-btn-row' },
        h('button', { type: 'submit', class: 'pyq-btn is-primary', id: 'pyq-save', text: 'Save' }),
        h('button', { type: 'button', class: 'pyq-btn', id: 'pyq-save-next', onclick: () => saveAndNext() }, 'Save & next', h('kbd', { text: 'Ctrl+Enter' }))),
      h('div', { class: 'pyq-btn-row' },
        h('button', { type: 'button', class: 'pyq-btn', id: 'pyq-dup', onclick: () => duplicateQuestion(q), text: 'Duplicate' }),
        h('button', { type: 'button', class: 'pyq-btn is-danger-text', id: 'pyq-del', onclick: () => deleteQuestion(q), text: 'Delete' })));

    append(form, [
      meta,
      field({ id: 'pyq-f-prompt', label: 'Question', control: prompt, help: h('span', null, 'Maths: ', h('code', { text: '$x^2$' }), ' inside a line, ', h('code', { text: '$$...$$' }), ' on its own line.') }),
      passageBox,
      h('div', { class: 'pyq-imgs', id: 'pyq-imgs' }),
      h('fieldset', { class: 'pyq-opts', id: 'pyq-opts', 'aria-describedby': 'pyq-f-answer-err' }),
      field({ id: 'pyq-f-explanation', label: 'Solution', control: explanation, optional: true }),
      extras,
      preview,
      actions
    ]);
    renderImagesInto(form.querySelector('#pyq-imgs'), q);
    renderOptionsInto(form.querySelector('#pyq-opts'), q);

    // Ctrl+Enter: save and go to the next question (portal shortcut).
    form.addEventListener('keydown', e => {
      if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') { e.preventDefault(); saveAndNext(); }
    });
    // Pasting an image anywhere in the question adds it.
    form.addEventListener('paste', e => {
      const files = Array.from((e.clipboardData && e.clipboardData.files) || []).filter(f => IMAGE_TYPES[f.type]);
      if (!files.length) return;
      e.preventDefault();
      addImages(q, files);
    });
    return form;
  }

  function refreshErrors(q) {
    if (!q || q !== current()) return;
    const errs = state.showAll ? validateQuestion(q) : [];
    const by = {};
    errs.forEach(e => { (by[e.key] = by[e.key] || []).push(e.message); });
    ['section', 'topic', 'prompt', 'marks', 'neg'].forEach(k => setFieldError(FIELD_FOR[k], by[k] ? by[k].join(' ') : ''));
    const optMsgs = [];
    q.options.forEach((o, j) => {
      const el = byId('pyq-f-opt' + j);
      if (!el) return;
      if (by['opt' + j]) { el.setAttribute('aria-invalid', 'true'); optMsgs.push(by['opt' + j][0]); } else el.removeAttribute('aria-invalid');
    });
    const ans = byId('pyq-f-answer-err');
    if (ans) {
      const m = optMsgs.concat(by.answer || []).join(' ');
      ans.textContent = m;
      ans.hidden = !m;
    }
    const opts = byId('pyq-opts');
    if (opts) opts.classList.toggle('has-error', !!by.answer);
    const img = byId('pyq-f-img-err');
    if (img) { img.textContent = (by.images || []).join(' '); img.hidden = !by.images; }
    renderNavState();
  }

  // Update the navigator boxes without rebuilding it (keeps focus).
  function renderNavState() {
    const nav = byId('pyq-nav');
    if (!nav) return;
    const bad = state.showAll ? problemQuestions() : new Set();
    nav.querySelectorAll('.pyq-qbox').forEach(b => {
      const q = state.questions.find(x => x._key === b.getAttribute('data-key'));
      if (!q) return;
      const problem = bad.has(q);
      const complete = !problem && !validateQuestion(q).length;
      b.classList.toggle('is-problem', problem);
      b.classList.toggle('is-complete', complete);
      b.classList.toggle('is-incomplete', !problem && !complete);
      b.setAttribute('aria-label', boxLabel(q, problem, complete));
    });
  }

  // Options: the letter is the correct-answer control (portal qf-correct).
  function renderOptionsInto(fs, q) {
    fs.textContent = '';
    fs.appendChild(h('legend', null, 'Options ', h('span', { class: 'pyq-optional', text: 'click a letter to mark the correct answer' })));
    const grid = h('div', { class: 'pyq-opt-grid' });
    const after = () => { refreshDirty(); if (state.showAll) { refreshErrors(q); renderProblems(); } schedulePreview(); };
    q.options.forEach((o, j) => {
      const L = LETTERS[j];
      const correct = q.answer === j;
      const radio = h('input', { type: 'radio', name: 'pyq-answer', id: 'pyq-f-ans' + j, value: String(j), checked: correct, 'aria-label': `Option ${L} is the correct answer` });
      radio.addEventListener('change', () => {
        if (!radio.checked) return;
        q.answer = j;
        grid.querySelectorAll('.pyq-opt').forEach((row, k) => {
          row.classList.toggle('is-correct', k === j);
          const tag = row.querySelector('.pyq-correct-tag');
          if (tag) tag.hidden = k !== j;
        });
        announce(`Option ${L} marked as the correct answer.`);
        after();
      });
      const input = textInput(o, { 'aria-label': `Option ${L}`, placeholder: `Option ${L}` });
      input.id = 'pyq-f-opt' + j;
      input.setAttribute('aria-describedby', 'pyq-f-answer-err');
      input.addEventListener('input', () => { q.options[j] = input.value; after(); });
      const remove = q.options.length > MIN_OPTIONS ? h('button', {
        type: 'button', class: 'pyq-icon-btn is-plain', id: 'pyq-f-optdel' + j, 'aria-label': `Remove option ${L}`, title: `Remove option ${L}`,
        onclick: () => {
          q.options.splice(j, 1);
          if (q.answer === j) q.answer = -1;
          else if (q.answer > j) q.answer -= 1;
          renderOptionsInto(fs, q);
          after();
          const next = byId('pyq-f-opt' + Math.min(j, q.options.length - 1));
          if (next) next.focus();
          announce(`Option ${L} removed.`);
        }
      }, icon('x', 14)) : null;
      grid.appendChild(h('div', { class: 'pyq-opt' + (correct ? ' is-correct' : '') },
        h('label', { class: 'pyq-letter', title: `Mark ${L} as the correct answer` }, radio, h('span', { 'aria-hidden': 'true', text: L })),
        input,
        h('span', { class: 'pyq-correct-tag', hidden: !correct }, icon('check', 12), 'Correct'),
        remove));
    });
    fs.appendChild(grid);
    const add = h('button', { type: 'button', class: 'pyq-btn is-small', id: 'pyq-f-addopt', disabled: q.options.length >= MAX_OPTIONS }, icon('plus', 14), 'Add option');
    add.addEventListener('click', () => {
      if (q.options.length >= MAX_OPTIONS) return;
      q.options.push('');
      renderOptionsInto(fs, q);
      const el = byId('pyq-f-opt' + (q.options.length - 1));
      if (el) el.focus();
      after();
    });
    fs.appendChild(h('div', { class: 'pyq-btn-row' }, add, h('span', { class: 'pyq-help', text: '2 to 6 options, A to F.' })));
    fs.appendChild(h('p', { class: 'pyq-err', id: 'pyq-f-answer-err', hidden: true }));
    if (state.showAll) refreshErrors(q);
  }

  // ── Images (portal question image manager) ────────────────────────────

  function imageFileOk(f) {
    const ext = (String(f.name || '').split('.').pop() || '').toLowerCase();
    return !!IMAGE_TYPES[f.type] || IMAGE_EXT.includes(ext);
  }

  function renderImages(q) {
    const box = byId('pyq-imgs');
    if (box && q === current()) renderImagesInto(box, q);
  }

  function renderImagesInto(box, q) {
    const focusKey = document.activeElement && box.contains(document.activeElement) ? document.activeElement.getAttribute('data-focus') : '';
    box.textContent = '';
    const n = q.imageUrls.length + q._uploads.length;
    box.appendChild(h('div', { class: 'pyq-imgs-head' },
      h('span', { class: 'pyq-label', id: 'pyq-imgs-label', text: 'Question images' }),
      h('span', { class: 'pyq-help', id: 'pyq-imgs-help', text: `Shown under the question, in this order. Up to ${MAX_IMAGES}. PNG, JPG, WebP or SVG, 5 MB each.` })));
    if (n) {
      const ul = h('ul', { class: 'pyq-img-list', 'aria-labelledby': 'pyq-imgs-label' });
      q.imageUrls.forEach((u, j) => {
        const src = safeUrl(u);
        const replaceInput = h('input', { type: 'file', accept: 'image/png,image/jpeg,image/webp,image/svg+xml', class: 'pyq-file-hidden', 'aria-label': `Replace image ${j + 1}`, 'data-focus': 'rep' + j });
        replaceInput.addEventListener('change', () => {
          const f = replaceInput.files && replaceInput.files[0];
          replaceInput.value = '';
          if (f) replaceImage(q, j, f);
        });
        ul.appendChild(h('li', { class: 'pyq-img' },
          h('div', { class: 'pyq-img-thumb' }, src ? h('img', { src, alt: `Image ${j + 1}`, loading: 'lazy' }) : h('span', { class: 'pyq-help', text: 'No preview' })),
          h('div', { class: 'pyq-img-body' },
            h('p', { class: 'pyq-img-name', text: `Image ${j + 1}` + (ASSET_RE.test(u) ? '' : ' (linked from another site: upload it here)') }),
            h('div', { class: 'pyq-btn-row' },
              h('button', { type: 'button', class: 'pyq-icon-btn', disabled: j === 0, 'aria-label': `Move image ${j + 1} earlier`, title: 'Earlier', 'data-focus': 'l' + j, onclick: () => moveImage(q, j, -1) }, icon('left', 14)),
              h('button', { type: 'button', class: 'pyq-icon-btn', disabled: j === q.imageUrls.length - 1, 'aria-label': `Move image ${j + 1} later`, title: 'Later', 'data-focus': 'r' + j, onclick: () => moveImage(q, j, 1) }, icon('right', 14)),
              h('label', { class: 'pyq-btn is-small pyq-file-btn' }, 'Replace', replaceInput),
              h('button', { type: 'button', class: 'pyq-btn is-small is-danger-text', 'aria-label': `Remove image ${j + 1}`, 'data-focus': 'x' + j, onclick: () => removeImage(q, j) }, 'Remove')))));
      });
      q._uploads.forEach(u => ul.appendChild(h('li', { class: 'pyq-img is-busy' },
        h('div', { class: 'pyq-img-thumb' }, h('span', { class: 'pyq-help', role: 'status', text: 'Uploading…' })),
        h('div', { class: 'pyq-img-body' }, h('p', { class: 'pyq-img-name', text: u.replacing != null ? `Replacing image ${u.replacing + 1}` : u.name })))));
      box.appendChild(ul);
    } else {
      box.appendChild(h('p', { class: 'pyq-help', text: 'No images yet.' }));
    }
    const full = n >= MAX_IMAGES;
    const add = h('input', { type: 'file', id: 'pyq-f-img-add', accept: 'image/png,image/jpeg,image/webp,image/svg+xml', multiple: true, class: 'pyq-file-hidden', 'data-focus': 'add', 'aria-describedby': 'pyq-imgs-help pyq-f-img-err', disabled: full });
    add.addEventListener('change', () => {
      const files = Array.from(add.files || []);
      add.value = '';
      addImages(q, files);
    });
    box.appendChild(h('div', { class: 'pyq-img-add' },
      h('label', { class: 'pyq-btn is-small pyq-file-btn' + (full ? ' is-disabled' : '') }, icon('plus', 14), 'Add images', add),
      h('span', { class: 'pyq-help', text: full ? `${MAX_IMAGES} images is the limit.` : 'or drop image files here, or paste one.' })));
    box.appendChild(h('p', { class: 'pyq-err', id: 'pyq-f-img-err', hidden: true }));
    if (q._notice) box.appendChild(h('p', { class: 'pyq-err', role: 'alert', text: q._notice }));
    if (q._undo) {
      box.appendChild(h('p', { class: 'pyq-undo' }, 'Image removed. ',
        h('button', { type: 'button', class: 'pyq-linkbtn', 'data-focus': 'undo', onclick: () => undoImage(q), text: 'Undo' })));
    }
    if (!box.dataset.wired) wireImageDrop(box);
    if (focusKey) {
      const again = box.querySelector(`[data-focus="${focusKey}"]`);
      if (again && !again.disabled) again.focus();
    }
  }

  // Portal bindAdminMaterials: files dragged from the desktop onto the image list.
  function wireImageDrop(box) {
    box.dataset.wired = '1';
    let depth = 0;
    const hasFiles = e => e.dataTransfer && Array.prototype.indexOf.call(e.dataTransfer.types || [], 'Files') !== -1;
    box.addEventListener('dragenter', e => { if (!hasFiles(e)) return; e.preventDefault(); depth++; box.classList.add('is-dropping'); });
    box.addEventListener('dragover', e => { if (hasFiles(e)) { e.preventDefault(); e.dataTransfer.dropEffect = 'copy'; } });
    box.addEventListener('dragleave', () => { depth = Math.max(0, depth - 1); if (!depth) box.classList.remove('is-dropping'); });
    box.addEventListener('drop', e => {
      if (!hasFiles(e)) return;
      e.preventDefault();
      depth = 0;
      box.classList.remove('is-dropping');
      const q = current();
      if (q) addImages(q, Array.from(e.dataTransfer.files || []));
    });
  }

  function imagesChanged(q) {
    renderImages(q);
    refreshDirty();
    if (state.showAll) { refreshErrors(q); renderProblems(); }
    schedulePreview();
  }

  function addImages(q, files) {
    q._notice = '';
    q._undo = null;
    const ok = files.filter(imageFileOk);
    const skipped = [];
    if (ok.length < files.length) skipped.push(plural(files.length - ok.length, 'file') + ' not added: use PNG, JPG, WebP or SVG');
    const big = ok.filter(f => f.size > MAX_UPLOAD_BYTES);
    if (big.length) skipped.push(big.map(f => f.name).join(', ') + ' larger than 5 MB');
    let list = ok.filter(f => f.size <= MAX_UPLOAD_BYTES);
    const room = Math.max(0, MAX_IMAGES - q.imageUrls.length - q._uploads.length);
    if (list.length > room) {
      skipped.push(`only ${MAX_IMAGES} images fit, so ${plural(list.length - room, 'image')} not added`);
      list = list.slice(0, room);
    }
    if (skipped.length) q._notice = skipped.join('. ') + '.';
    list.forEach(f => {
      const job = { key: newKey(), name: f.name || 'pasted image' };
      q._uploads.push(job);
      uploadFile(f, IMAGE_EXT).then(url => {
        q.imageUrls.push(url);
        announce((f.name || 'Image') + ' added.');
      }).catch(err => {
        if (err instanceof SessionEnded) return;
        q._notice = `Could not upload ${f.name || 'the image'}: ${err.message}`;
      }).then(() => {
        q._uploads = q._uploads.filter(x => x !== job);
        imagesChanged(q);
      });
    });
    imagesChanged(q);
  }

  function replaceImage(q, j, f) {
    q._notice = '';
    q._undo = null;
    if (!imageFileOk(f)) { q._notice = 'Use a PNG, JPG, WebP or SVG image.'; renderImages(q); return; }
    const job = { key: newKey(), name: f.name, replacing: j };
    q._uploads.push(job);
    const old = q.imageUrls[j];
    imagesChanged(q);
    uploadFile(f, IMAGE_EXT).then(url => {
      const at = q.imageUrls.indexOf(old);
      if (at >= 0) q.imageUrls[at] = url; else q.imageUrls.push(url);
      announce(`Image ${j + 1} replaced.`);
    }).catch(err => {
      if (err instanceof SessionEnded) return;
      q._notice = `Could not replace image ${j + 1} (${err.message}). The current image is kept.`;
    }).then(() => {
      q._uploads = q._uploads.filter(x => x !== job);
      imagesChanged(q);
    });
  }

  function moveImage(q, j, dir) {
    const to = j + dir;
    if (to < 0 || to >= q.imageUrls.length) return;
    const [u] = q.imageUrls.splice(j, 1);
    q.imageUrls.splice(to, 0, u);
    q._undo = null;
    imagesChanged(q);
    const box = byId('pyq-imgs');
    const again = box && (box.querySelector(`[data-focus="${dir < 0 ? 'l' : 'r'}${to}"]:not([disabled])`) || box.querySelector(`[data-focus="${dir < 0 ? 'r' : 'l'}${to}"]`));
    if (again) again.focus();
    announce(`Image moved to position ${to + 1}.`);
  }

  function removeImage(q, j) {
    const [u] = q.imageUrls.splice(j, 1);
    q._undo = { url: u, index: j };
    q._notice = '';
    imagesChanged(q);
    const undo = byId('pyq-imgs').querySelector('[data-focus="undo"]');
    if (undo) undo.focus();
    announce(`Image ${j + 1} removed. Undo is available.`);
  }

  function undoImage(q) {
    if (!q._undo) return;
    q.imageUrls.splice(Math.min(q._undo.index, q.imageUrls.length), 0, q._undo.url);
    q._undo = null;
    imagesChanged(q);
    const add = byId('pyq-f-img-add');
    if (add && !add.disabled) add.focus();
    announce('Image restored.');
  }

  async function uploadFile(file, allowedExt) {
    const ext = (String(file.name || '').split('.').pop() || '').toLowerCase();
    const byType = IMAGE_TYPES[file.type] || (file.type === 'application/pdf' ? 'pdf' : '');
    if (!allowedExt.includes(ext) && !allowedExt.includes(byType)) {
      throw new Error(`That file type is not allowed. Use ${allowedExt.filter(e => e !== 'jpeg').map(e => e.toUpperCase()).join(', ')}.`);
    }
    if (file.size > MAX_UPLOAD_BYTES) throw new Error('That file is larger than 5 MB.');
    const fd = new FormData();
    fd.append('file', file, allowedExt.includes(ext) ? file.name : 'image.' + byType);
    const data = await api('POST', '/upload', fd);
    const url = safeUrl(data.url);
    if (!url) throw new Error('The server did not return a file link.');
    return url;
  }

  // ── Student view (portal buildLatexPreviewHtml) ───────────────────────

  let previewTimer = 0;
  function schedulePreview(ms) {
    clearTimeout(previewTimer);
    previewTimer = setTimeout(paintPreview, ms == null ? 120 : ms);
  }
  function paintPreview() {
    const q = current();
    const box = byId('pyq-preview-body');
    if (!q || !box || !state.previewOpen) return;
    box.textContent = '';
    const block = (title, content) => h('div', { class: 'pyq-pv-block' }, h('p', { class: 'pyq-pv-label', text: title }), content);
    if (q.passage.trim()) box.appendChild(block('Passage', rich('div', q.passage)));
    box.appendChild(block('Question', [
      q.prompt.trim() ? rich('div', q.prompt) : h('p', { class: 'pyq-help', text: 'The question appears here as you type.' }),
      q.imageUrls.length ? h('div', { class: 'pyq-pv-figs' }, q.imageUrls.map((u, j) => safeUrl(u) ? h('img', { src: safeUrl(u), alt: `Image ${j + 1}` }) : null)) : null
    ]));
    box.appendChild(block('Options', h('ol', { class: 'pyq-pv-options', type: 'A' }, q.options.map((o, j) => h('li', { class: j === q.answer ? 'is-correct' : null },
      rich('span', o || '(empty)'), j === q.answer ? h('span', { class: 'pyq-tag is-ok', text: 'correct' }) : null)))));
    if (q.explanation.trim()) box.appendChild(block('Solution', rich('div', q.explanation)));
    EXTRAS.forEach(([k, label]) => { if (q[k].trim()) box.appendChild(block(label, rich('div', q[k]))); });
  }

  // ── Question operations ───────────────────────────────────────────────

  function atLimit(extra) {
    if (state.questions.filter(q => !isBlankNew(q)).length + (extra || 1) <= MAX_QUESTIONS) return false;
    toast(`A paper can have at most ${MAX_QUESTIONS} questions.`, true);
    return true;
  }

  function addQuestion(sectionKey) {
    if (atLimit()) return;
    const cur = current();
    if (cur && isBlankNew(cur)) {
      const p = byId('pyq-f-prompt');
      if (p) p.focus();
      return;
    }
    const section = sectionKey || (cur ? cur.section : sectionKeys()[0] || 'SUPR');
    const m = marksFor(section);
    const q = toEditable({ section, difficulty: cur ? cur.difficulty : 'medium', topic: cur ? cur.topic : '' });
    q.marks = m.marks;
    q.neg = m.neg;
    // At the end of its section.
    let at = 0;
    for (let i = state.questions.length - 1; i >= 0; i--) {
      if (rank(state.questions[i].section) <= rank(section)) { at = i + 1; break; }
    }
    state.questions.splice(at, 0, q);
    state.currentKey = q._key;
    renderNav();
    renderPane();
    renderToolbar();
    refreshChip();
    const p = byId('pyq-f-prompt');
    if (p) { p.focus(); p.scrollIntoView({ block: 'center' }); }
    announce(`New question ${at + 1} in ${section}.`);
  }

  function duplicateQuestion(q) {
    if (atLimit()) return;
    const copy = toEditable(questionPayload(q));
    copy._id = ''; // a copy is a new question with its own id
    ['topic', 'prompt', 'passage'].concat(TEXT_FIELDS).forEach(k => { copy[k] = q[k]; });
    copy.options = q.options.slice();
    copy.marks = q.marks;
    copy.neg = q.neg;
    const i = indexOf(q);
    state.questions.splice(i + 1, 0, copy);
    state.currentKey = copy._key;
    refreshDirty();
    renderNav();
    renderPane();
    renderToolbar();
    refreshChip();
    const head = byId('pyq-q-h');
    if (head) head.focus();
    toast(`Question ${i + 1} copied as question ${i + 2}. Press Save to keep it.`);
  }

  async function deleteQuestion(q) {
    const i = indexOf(q);
    if (!isBlankNew(q)) {
      const text = q.prompt.trim();
      const line = text.split('\n')[0].slice(0, 120);
      const ok = await confirmDialog({
        title: `Delete question ${i + 1}?`,
        message: [
          line ? `"${line}${text.length > line.length ? '…' : ''}"` : 'This question has no text yet.',
          q._id
            ? 'It is removed from the paper when you press Save. Students who saved progress on it lose that progress.'
            : 'It has not been saved yet, so nothing else changes.'
        ],
        confirm: 'Delete question',
        danger: true
      });
      if (!ok) return;
    }
    state.questions.splice(i, 1);
    const next = state.questions[Math.min(i, state.questions.length - 1)] || null;
    state.currentKey = next ? next._key : null;
    refreshDirty();
    renderNav();
    renderPane();
    renderToolbar();
    renderProblems();
    const head = byId('pyq-q-h');
    if (head) head.focus();
    announce(`Question ${i + 1} deleted. Press Save to keep the change.`);
  }

  function moveQuestion(q, dir) {
    const same = state.questions.filter(x => x.section === q.section);
    const other = same[same.indexOf(q) + dir];
    if (!other) return;
    const a = indexOf(q);
    const b = indexOf(other);
    state.questions[a] = other;
    state.questions[b] = q;
    refreshDirty();
    renderNav();
    renderPane();
    const btn = byId(dir < 0 ? 'pyq-move-up' : 'pyq-move-down');
    if (btn && !btn.disabled) btn.focus();
    else { const alt = byId(dir < 0 ? 'pyq-move-down' : 'pyq-move-up'); if (alt) alt.focus(); }
    announce(`Question moved to number ${indexOf(q) + 1}.`);
  }

  function changeSection(q, key) {
    const oldMode = marksFor(q.section, q);
    const def = SECTION_DEFAULTS[q.section];
    const untouched = (Number(q.marks) === Number(oldMode.marks) && Number(q.neg) === Number(oldMode.neg)) ||
      (def && Number(q.marks) === def.marks && Number(q.neg) === def.neg);
    q.section = key;
    if (untouched) {
      const m = marksFor(key, q);
      q.marks = m.marks;
      q.neg = m.neg;
    }
    // To the end of its new section.
    state.questions = state.questions.filter(x => x !== q);
    state.questions.push(q);
    sortQuestions();
    refreshDirty();
    renderNav();
    renderPane();
    renderToolbar();
    const sel = byId('pyq-f-section');
    if (sel) sel.focus();
    announce(`Moved to ${key} as question ${indexOf(q) + 1}.` + (untouched ? ` Marks set to ${q.marks}, minus ${q.neg}.` : ''));
  }

  // ── Problems ──────────────────────────────────────────────────────────

  function renderProblems() {
    const box = byId('pyq-problems');
    if (!box) return;
    box.textContent = '';
    const problems = state.showAll ? allProblems() : [];
    const server = state.serverProblems || [];
    if (!problems.length && !server.length) { box.hidden = true; refreshChip(); return; }
    box.hidden = false;
    if (problems.length) {
      const qs = new Set(problems.map(p => p.q)).size;
      box.appendChild(h('strong', { text: `Not saved. Fix ${plural(qs, 'question')} first:` }));
      box.appendChild(h('ul', null, problems.slice(0, 8).map(p => h('li', null,
        h('button', { type: 'button', class: 'pyq-linkbtn', text: `Question ${p.n}: ${p.message}`, onclick: () => focusProblem(p) })))));
      if (problems.length > 8) box.appendChild(h('p', { class: 'pyq-help', text: `and ${problems.length - 8} more. Numbers marked with ! in the paper need fixing.` }));
    }
    if (server.length) {
      box.appendChild(h('strong', { text: 'The server did not accept the save:' }));
      box.appendChild(h('ul', null, server.slice(0, 8).map(t => h('li', { text: t }))));
    }
    refreshChip();
  }

  function focusProblem(p) {
    if (p.q !== current()) selectQuestion(p.q, false);
    let id = FIELD_FOR[p.key] || (p.key.startsWith('opt') ? 'pyq-f-' + p.key : null);
    if (p.key === 'answer') id = byId('pyq-f-ans0') ? 'pyq-f-ans0' : 'pyq-f-addopt';
    const el = id && byId(id);
    if (el) { el.scrollIntoView({ block: 'center' }); el.focus(); }
  }

  // Server details look like { path: "questions.3.options.1", message }.
  function serverProblemText(d) {
    const path = Array.isArray(d.path) ? d.path.join('.') : String(d.path || '');
    const m = /^questions\.(\d+)(?:\.(.+))?$/.exec(path);
    if (m) return `Question ${Number(m[1]) + 1}${m[2] ? ' (' + m[2].replace(/\./g, ' ') + ')' : ''}: ${d.message || ''}`;
    return detailText(d);
  }

  // ── Save ──────────────────────────────────────────────────────────────

  // The optional note for students on a published paper. Resolves to the note ('' to skip),
  // or null when the dialog is closed without saving.
  function notePrompt(hint) {
    return new Promise(resolve => {
      let answer = null;
      openDialog({
        title: 'Note for students (optional)',
        size: 'small',
        onClose: () => resolve(answer),
        render: d => {
          const input = textInput('', { maxlength: 300, placeholder: hint || 'For example: Fixed the answer to question 12' });
          const form = h('form', { class: 'pyq-form', id: 'pyq-note-form', novalidate: true },
            h('p', { class: 'pyq-help', id: 'pyq-note-desc', text: 'This paper is published. A note appears in the paper\'s list of changes. Skip it for small fixes.' }),
            field({ id: 'pyq-note', label: 'What changed', control: input }));
          form.addEventListener('submit', e => { e.preventDefault(); answer = input.value.trim(); d.close(); });
          d.card.setAttribute('aria-describedby', 'pyq-note-desc');
          d.body.appendChild(form);
          append(d.foot, [
            h('button', { type: 'button', class: 'pyq-btn', id: 'pyq-note-skip', text: 'Skip', onclick: () => { answer = ''; d.close(); } }),
            h('button', { type: 'submit', class: 'pyq-btn is-primary', id: 'pyq-note-save', form: 'pyq-note-form', text: 'Save with note' })
          ]);
        },
        initialFocus: () => byId('pyq-note')
      });
    });
  }

  async function save(opts) {
    opts = opts || {};
    if (state.saving) return false;
    if (dropBlankNew()) { renderNav(); renderPane(); renderToolbar(); }
    if (pendingUploads()) {
      flashChip('Wait for the image upload', 'saving');
      toast('An image is still uploading. Save again once it has finished.', true);
      return false;
    }
    state.showAll = true;
    state.serverProblems = [];
    const problems = allProblems();
    renderNav();
    refreshErrors(current());
    renderProblems();
    if (problems.length) {
      const box = byId('pyq-problems');
      if (box) { box.scrollIntoView({ block: 'nearest' }); box.focus(); }
      return false;
    }
    refreshDirty();
    if (!state.dirty) { state.showAll = false; renderNav(); flashChip('Saved'); return true; }
    let note = '';
    if (state.paper.status === 'published') {
      const r = await notePrompt(opts.noteHint);
      if (r === null) return false;
      note = r;
    }
    const body = { questions: questionsPayload() };
    if (note) body.changeNote = note;
    state.saving = true;
    refreshChip();
    const saveBtn = byId('pyq-save');
    if (saveBtn) saveBtn.disabled = true;
    try {
      const data = await api('PUT', `/papers/${encodeURIComponent(state.paper.id)}/questions`, body);
      state.saving = false;
      applySaved(data.paper);
      state.showAll = false;
      renderProblems();
      renderNav();
      renderHead();
      renderToolbar();
      if (!byId('pyq-qform')) renderPane(); else updatePaneHead();
      flashChip(note ? 'Saved, note added' : 'Saved');
      announce(note ? 'Saved. The note was added for students.' : 'Saved.');
      return true;
    } catch (err) {
      state.saving = false;
      if (err instanceof SessionEnded) return false;
      state.serverProblems = [err.message].concat((err.details || []).map(serverProblemText));
      renderProblems();
      report(err);
      return false;
    } finally {
      const b = byId('pyq-save');
      if (b) b.disabled = false;
      refreshChip();
    }
  }

  // Keep the editor as it is (focus and scroll stay) and take the ids the server gave
  // the new questions. If the lists do not line up, rebuild from the server.
  function applySaved(paper) {
    const savedQs = Array.isArray(paper.questions) ? paper.questions : [];
    const kept = state.questions.filter(q => !isBlankNew(q));
    const meta = Object.assign({}, paper);
    delete meta.questions;
    state.paper = Object.assign({}, state.paper, meta, { questions: savedQs });
    state.restored = false;
    const restoredBar = byId('pyq-restored');
    if (restoredBar) restoredBar.remove();
    if (savedQs.length === kept.length && savedQs.every((s, i) => s.section === kept[i].section)) {
      kept.forEach((q, i) => { if (typeof savedQs[i].id === 'string') q._id = savedQs[i].id; });
      state.questions = kept;
      state.savedJson = JSON.stringify(questionsPayload());
      state.dirty = false;
    } else {
      const at = Math.max(0, indexOf(current()));
      loadPaper(paper);
      const q = state.questions[Math.min(at, state.questions.length - 1)];
      state.currentKey = q ? q._key : null;
      renderEditor();
    }
    clearDraft(paper.id);
  }

  async function saveAndNext() {
    const q = current();
    const i = q ? indexOf(q) : -1;
    const ok = await save();
    if (!ok) return;
    const next = state.questions[i + 1];
    if (next) {
      selectQuestion(next, false);
      const p = byId('pyq-f-prompt');
      if (p) { p.focus(); p.scrollIntoView({ block: 'center' }); }
    } else addQuestion(q ? q.section : undefined);
  }

  // ── Publish, unpublish, preview ───────────────────────────────────────

  async function changeStatus(next, btn) {
    const p = state.paper;
    const where = SITE + p.slug;
    if (next === 'draft') {
      const ok = await confirmDialog({
        title: 'Unpublish this paper?',
        message: [`Students can no longer open "${p.title}". ${where} will show "not found" and the paper leaves the PYQ page.`, 'Your questions are kept. You can publish it again at any time.'],
        confirm: 'Unpublish',
        danger: true
      });
      if (!ok) return;
    } else {
      dropBlankNew();
      refreshDirty();
      if (state.dirty) {
        const saved = await save();
        if (!saved) return;
      }
      if (!state.questions.length) {
        toast('Add questions before publishing.', true);
        return;
      }
    }
    const b = byId('pyq-status-btn') || btn;
    const done = busy(b, next === 'published' ? 'Publishing…' : 'Unpublishing…');
    try {
      const data = await api('POST', `/papers/${encodeURIComponent(p.id)}/status`, { status: next });
      const meta = Object.assign({}, data.paper || {});
      delete meta.questions;
      state.paper = Object.assign({}, state.paper, meta, { status: (data.paper && data.paper.status) || next });
      renderHead();
      const s = byId('pyq-status-btn');
      if (s) s.focus();
      toast(next === 'published' ? `Published. Live at ${where}.` : 'Unpublished. The paper is a draft again.');
      announce(next === 'published' ? 'Published.' : 'Unpublished.');
    } catch (err) {
      done();
      report(err);
    }
  }

  async function previewFromEditor(btn) {
    dropBlankNew();
    refreshDirty();
    if (state.dirty) {
      const ok = await confirmDialog({
        title: 'Save before the preview?',
        message: 'The preview shows the saved paper. Your latest changes are not saved yet.',
        confirm: 'Save and preview'
      });
      if (!ok) return;
      const saved = await save();
      if (!saved) return;
    }
    openPreview(state.paper, byId('pyq-preview-btn') || btn);
  }

  // ── Edit details (title and year; More settings closed by default) ────

  function openDetails() {
    const p = state.paper;
    const published = p.status === 'published';
    const used = sectionCounts();
    const secModel = {};
    const marksBefore = {};
    SECTION_KEYS.forEach(k => {
      const s = (Array.isArray(p.sections) && p.sections.length ? p.sections : DEFAULT_SECTIONS).find(x => x && x.key === k);
      const m = marksFor(k);
      secModel[k] = { on: !!s, name: s && s.name ? s.name : k, minutes: String(s && s.minutes ? s.minutes : SECTION_DEFAULTS[k].minutes), marks: m.marks, neg: m.neg };
      marksBefore[k] = m;
    });
    const f = {
      title: p.title || '', year: p.year == null ? '' : String(p.year), slug: p.slug || '', listed: !!p.listed, featured: !!p.featured,
      intro: p.intro || '', memoryNote: p.memoryNote || '', seoTitle: p.seoTitle || '', seoDescription: p.seoDescription || '',
      pdfQuestionsUrl: p.pdfQuestionsUrl || '', pdfSolutionsUrl: p.pdfSolutionsUrl || ''
    };

    openDialog({
      title: 'Paper details',
      size: 'medium',
      initialFocus: () => byId('pyq-d-title'),
      render: d => {
        const bindT = (control, key) => { control.addEventListener('input', () => { f[key] = control.value; }); return control; };
        const title = bindT(textInput(f.title, { maxlength: 140 }), 'title');
        const year = bindT(numInput(f.year, { min: 2000, max: 2100, step: 1, inputmode: 'numeric' }), 'year');
        const slug = bindT(textInput(f.slug, { maxlength: 80, spellcheck: 'false', autocapitalize: 'off', disabled: published }), 'slug');
        const check = (key, label, help) => {
          const id = 'pyq-d-' + key;
          const input = h('input', { type: 'checkbox', id, checked: f[key], 'aria-describedby': id + '-help' });
          input.addEventListener('change', () => { f[key] = input.checked; });
          return h('div', { class: 'pyq-field' },
            h('label', { class: 'pyq-check', for: id }, input, label),
            h('p', { class: 'pyq-help', id: id + '-help', text: help }));
        };
        const counter = (id, max, emptyText) => {
          const el = h('p', { class: 'pyq-count', id: id + '-count' });
          const update = v => {
            const n = v.trim().length;
            el.textContent = n ? `${n} / ${max} characters` + (n > max ? ', a little long for search results' : '') : emptyText;
            el.classList.toggle('is-warn', n > max);
          };
          return { el, update };
        };
        const seoT = counter('pyq-d-seot', 60, 'Empty: the paper title is used.');
        const seoD = counter('pyq-d-seod', 160, 'Empty: a standard description is used.');
        const seoTitle = bindT(textInput(f.seoTitle, { maxlength: 90 }), 'seoTitle');
        seoTitle.addEventListener('input', () => seoT.update(seoTitle.value));
        seoT.update(f.seoTitle);
        const seoDesc = bindT(textArea(f.seoDescription, { rows: 3, maxlength: 200 }), 'seoDescription');
        seoDesc.addEventListener('input', () => seoD.update(seoDesc.value));
        seoD.update(f.seoDescription);

        const pdf = (key, id, label) => {
          const status = h('span', { class: 'pyq-help', id: id + '-state' });
          const remove = h('button', { type: 'button', class: 'pyq-linkbtn', id: id + '-remove', 'aria-label': 'Remove the ' + label, text: 'Remove', onclick: () => { f[key] = ''; show(); } });
          const show = () => { status.textContent = f[key] ? 'Uploaded: ' + f[key].split('/').pop() : 'None'; remove.hidden = !f[key]; };
          const input = h('input', { type: 'file', accept: 'application/pdf,.pdf', class: 'pyq-file-hidden', id, 'aria-label': 'Upload the ' + label, 'aria-describedby': id + '-state' });
          input.addEventListener('change', async () => {
            const file = input.files && input.files[0];
            input.value = '';
            if (!file) return;
            status.textContent = 'Uploading…';
            try {
              f[key] = await uploadFile(file, ['pdf']);
              announce(label + ' uploaded. Press Save details to keep it.');
            } catch (err) {
              report(err);
            }
            show();
          });
          show();
          return h('div', { class: 'pyq-field' }, h('span', { class: 'pyq-label', text: label }),
            h('div', { class: 'pyq-btn-row' }, h('label', { class: 'pyq-btn is-small pyq-file-btn' }, 'Upload PDF', input), status, remove));
        };

        const secRows = SECTION_KEYS.map(k => {
          const s = secModel[k];
          const inUse = used[k] > 0;
          const on = h('input', { type: 'checkbox', id: `pyq-d-${k}-on`, checked: s.on, disabled: inUse && s.on });
          on.addEventListener('change', () => { s.on = on.checked; });
          const minutes = numInput(s.minutes, { min: 1, max: 600, step: 1, inputmode: 'numeric' });
          minutes.addEventListener('input', () => { s.minutes = minutes.value; });
          const mk = numInput(s.marks, { min: 0, max: 20 });
          mk.addEventListener('input', () => { s.marks = mk.value; });
          const ng = numInput(s.neg, { min: 0, max: 20 });
          ng.addEventListener('input', () => { s.neg = ng.value; });
          return h('fieldset', { class: 'pyq-sec-row' },
            h('legend', { text: k }),
            h('label', { class: 'pyq-check', for: on.id }, on, `Include ${k}`),
            field({ id: `pyq-d-${k}-min`, label: 'Minutes', control: minutes }),
            field({ id: `pyq-d-${k}-marks`, label: 'Marks', control: mk }),
            field({ id: `pyq-d-${k}-neg`, label: 'Minus if wrong', control: ng }),
            h('p', { class: 'pyq-help pyq-sec-help', text: inUse ? `Used by ${plural(used[k], 'question')}. Changing the marks here sets them on every ${k} question.` : `New ${k} questions start with these marks.` }));
        });

        const more = h('details', { class: 'pyq-collapse pyq-more', id: 'pyq-d-more' },
          h('summary', null, 'More settings'),
          h('div', { class: 'pyq-more-body' },
            field({
              id: 'pyq-d-slug', label: 'Web address', control: slug,
              wrapControl: c => h('div', { class: 'pyq-prefix' }, h('span', { class: 'pyq-prefix-text', 'aria-hidden': 'true', text: SITE }), c),
              help: published ? 'This paper is published, so its web address is locked. Unpublish it to change the address.' : 'Lowercase letters, numbers and hyphens. Old links stop working when this changes.'
            }),
            check('listed', 'Show on the PYQ page', 'When published, the paper is listed on ' + SITE.replace(/\/$/, '') + '. If unticked, only people with the link can open it.'),
            check('featured', 'Featured', 'Shown first on the PYQ page.'),
            h('div', { class: 'pyq-field' }, h('span', { class: 'pyq-label', text: 'Sections, timing and marks' }), secRows),
            field({ id: 'pyq-d-intro', label: 'Intro', optional: true, control: bindT(textArea(f.intro, { rows: 3, maxlength: 2000 }), 'intro'), help: 'A short introduction on the paper page. Empty: a standard intro is shown.' }),
            field({ id: 'pyq-d-memo', label: 'Memory note', control: bindT(textArea(f.memoryNote, { rows: 3, maxlength: 600 }), 'memoryNote'), help: 'Tells students the paper was rebuilt from memory and is not an official IIIT Hyderabad paper.' }),
            field({ id: 'pyq-d-seot', label: 'Search result title', optional: true, control: seoTitle, extra: seoT.el }),
            field({ id: 'pyq-d-seod', label: 'Search result description', optional: true, control: seoDesc, extra: seoD.el }),
            pdf('pdfQuestionsUrl', 'pyq-d-pdfq', 'Question paper PDF'),
            pdf('pdfSolutionsUrl', 'pyq-d-pdfs', 'Solutions PDF'),
            h('div', { class: 'pyq-danger-zone' },
              h('p', null, h('strong', { text: 'Delete this paper' }), h('br'), h('span', { class: 'pyq-help', text: 'Students can no longer open it. Its page says the paper was removed.' })),
              h('button', { type: 'button', class: 'pyq-btn is-danger', id: 'pyq-d-delete', text: 'Delete paper', onclick: () => deletePaper(d) }))));

        const form = h('form', { class: 'pyq-form', id: 'pyq-d-form', novalidate: true },
          h('div', { class: 'pyq-row2' },
            field({ id: 'pyq-d-title', label: 'Title', control: title }),
            field({ id: 'pyq-d-year', label: 'Year', control: year, cls: 'pyq-narrow' })),
          more);
        d.body.appendChild(form);
        const saveBtn = h('button', { type: 'submit', class: 'pyq-btn is-primary', id: 'pyq-d-save', form: 'pyq-d-form', text: 'Save details' });
        append(d.foot, [h('button', { type: 'button', class: 'pyq-btn', id: 'pyq-d-cancel', text: 'Cancel', onclick: () => d.close() }), saveBtn]);

        form.addEventListener('submit', async e => {
          e.preventDefault();
          const errors = [];
          if (f.title.trim().length < 3) errors.push(['pyq-d-title', 'Enter a title of at least 3 characters.']);
          const y = f.year.trim();
          if (y && !(Number.isInteger(Number(y)) && Number(y) >= 2000 && Number(y) <= 2100)) errors.push(['pyq-d-year', 'Enter a year like 2026, or leave it empty.']);
          if (!published && (!SLUG_RE.test(f.slug.trim()) || f.slug.trim().length < 3)) errors.push(['pyq-d-slug', 'Use lowercase letters, numbers and single hyphens, like ugee-2026-memory-based.']);
          const on = SECTION_KEYS.filter(k => secModel[k].on);
          if (!on.length) errors.push(['pyq-d-SUPR-min', 'Include at least one section.']);
          on.forEach(k => {
            const s = secModel[k];
            if (!(Number.isInteger(Number(s.minutes)) && Number(s.minutes) >= 1 && Number(s.minutes) <= 600)) errors.push([`pyq-d-${k}-min`, 'Whole minutes from 1 to 600.']);
            if (!validNumber(s.marks, 0, 20)) errors.push([`pyq-d-${k}-marks`, 'A number from 0 to 20.']);
            if (String(s.neg).trim() === '' || !validNumber(Math.abs(Number(s.neg)), 0, 20)) errors.push([`pyq-d-${k}-neg`, 'Enter 0 or a number like 0.25.']);
          });
          ['pyq-d-title', 'pyq-d-year', 'pyq-d-slug'].concat(...SECTION_KEYS.map(k => [`pyq-d-${k}-min`, `pyq-d-${k}-marks`, `pyq-d-${k}-neg`]))
            .forEach(id => { const er = errors.find(x => x[0] === id); setFieldError(id, er ? er[1] : ''); });
          if (errors.length) {
            if (errors.some(x => !['pyq-d-title', 'pyq-d-year'].includes(x[0]))) more.open = true;
            const el = byId(errors[0][0]);
            if (el) el.focus();
            return;
          }
          const sections = on.map((k, i) => ({ key: k, name: secModel[k].name || k, minutes: Number(secModel[k].minutes), order: i }));
          const next = {
            title: f.title.trim(), year: y ? Number(y) : null, listed: f.listed, featured: f.featured,
            intro: f.intro.trim(), memoryNote: f.memoryNote.trim(), seoTitle: f.seoTitle.trim(), seoDescription: f.seoDescription.trim(),
            pdfQuestionsUrl: f.pdfQuestionsUrl || null, pdfSolutionsUrl: f.pdfSolutionsUrl || null, sections
          };
          if (!published) next.slug = f.slug.trim();
          const before = {
            title: p.title, year: p.year == null ? null : p.year, listed: !!p.listed, featured: !!p.featured,
            intro: p.intro || '', memoryNote: p.memoryNote || '', seoTitle: p.seoTitle || '', seoDescription: p.seoDescription || '',
            pdfQuestionsUrl: p.pdfQuestionsUrl || null, pdfSolutionsUrl: p.pdfSolutionsUrl || null, slug: p.slug,
            sections: paperSections().map((s, i) => ({ key: s.key, name: s.name || s.key, minutes: Number(s.minutes), order: i }))
          };
          const body = {};
          Object.keys(next).forEach(k => { if (JSON.stringify(next[k]) !== JSON.stringify(before[k])) body[k] = next[k]; });
          const marksChanged = on.filter(k => used[k] && (Number(secModel[k].marks) !== Number(marksBefore[k].marks) || Math.abs(Number(secModel[k].neg)) !== Math.abs(Number(marksBefore[k].neg))));
          if (!Object.keys(body).length && !marksChanged.length) { d.close(); return; }
          const done = busy(saveBtn, 'Saving…');
          d.busy = true;
          try {
            if (Object.keys(body).length) {
              const data = await api('PUT', `/papers/${encodeURIComponent(p.id)}`, body);
              const meta = Object.assign({}, data.paper || {});
              delete meta.questions;
              state.paper = Object.assign({}, state.paper, meta);
            }
            d.busy = false;
            marksChanged.forEach(k => {
              state.questions.forEach(q => {
                if (q.section !== k) return;
                q.marks = num(Number(secModel[k].marks));
                q.neg = num(Math.abs(Number(secModel[k].neg)));
              });
            });
            renderEditor();
            d.returnFocus = () => byId('pyq-details-btn');
            d.close();
            if (marksChanged.length) {
              refreshDirty();
              announce(`Marks updated on every ${marksChanged.join(' and ')} question.`);
              await save({ noteHint: 'Updated the marks' });
            } else {
              flashChip('Details saved');
              announce('Details saved.');
            }
          } catch (err) {
            d.busy = false;
            done();
            if (err instanceof SessionEnded) return;
            if (/slug|url|address/i.test(err.message)) { more.open = true; setFieldError('pyq-d-slug', err.message); }
            report(err);
          }
        });
      }
    });
  }

  async function deletePaper(dlg) {
    const p = state.paper;
    const ok = await confirmDialog({
      title: `Delete "${p.title}"?`,
      message: [
        `The paper and its ${plural(state.questions.filter(q => !isBlankNew(q)).length, 'question')} are removed from the PYQ Builder.`,
        `Students can no longer open it: ${SITE}${p.slug} will say the paper was removed. This cannot be undone here.`
      ],
      confirm: 'Delete paper',
      danger: true
    });
    if (!ok) return;
    const done = busy(byId('pyq-d-delete'), 'Deleting…');
    try {
      await api('DELETE', `/papers/${encodeURIComponent(p.id)}`);
      clearDraft(p.id);
      state.dirty = false;
      dlg.returnFocus = () => null;
      dlg.close();
      state.view = 'list';
      state.paper = null;
      state.questions = [];
      state.papers = state.papers.filter(x => x.id !== p.id);
      renderList();
      setRoute();
      toast(`Deleted "${p.title}".`);
      const head = byId('pyq-list-h');
      if (head) head.focus();
      loadPapers('pyq-list-h');
    } catch (err) {
      done();
      report(err);
    }
  }

  // ── Wiring ────────────────────────────────────────────────────────────

  root.addEventListener('keydown', e => {
    if (state.view !== 'editor') return;
    if (e.target.closest && e.target.closest('#pyq-nav')) navKeys(e);
    if ((e.ctrlKey || e.metaKey) && (e.key === 's' || e.key === 'S')) { e.preventDefault(); save(); }
  });
  // A click outside an open menu closes it.
  document.addEventListener('click', e => {
    document.querySelectorAll('details.pyq-menu[open]').forEach(m => { if (!m.contains(e.target)) m.open = false; });
  });

  // Load the list when the tab is opened (admin.js switches the panel itself).
  navItem.addEventListener('click', () => {
    const route = state.view === 'list' ? readRoute() : null;
    if (route) openFromRoute(route);
    else if (state.view === 'list') loadPapers();
    else setRoute();
  });

  // Leaving the page with unsaved edits asks first (they are also kept in this browser).
  // Switching to another admin tab keeps the editor as it is, so that is not guarded.
  window.addEventListener('beforeunload', e => {
    if (state.dirty || pendingUploads()) { writeDraft(); e.preventDefault(); e.returnValue = ''; }
  });
  const logoutBtn = document.getElementById('logout-btn');
  if (logoutBtn) {
    logoutBtn.addEventListener('click', e => {
      if (state.dirty && !confirm('You have unsaved changes in the PYQ Builder. Sign out and lose them?')) {
        e.stopImmediatePropagation();
        e.preventDefault();
      }
    }, true);
  }

  // admin.js shows the login screen on logout: clear the builder then, and reload it after
  // the next sign-in if its tab is still the active one.
  const authScreen = document.getElementById('auth-screen');
  if (authScreen && 'MutationObserver' in window) {
    let wasShown = authScreen.style.display !== 'none';
    new MutationObserver(() => {
      const shown = authScreen.style.display !== 'none';
      if (shown === wasShown) return;
      wasShown = shown;
      if (shown) {
        closeAllDialogs();
        state = freshState();
        root.textContent = '';
        toastEl.hidden = true;
      } else if (viewEl.classList.contains('active')) {
        const route = readRoute();
        if (route) openFromRoute(route); else loadPapers();
      }
    }).observe(authScreen, { attributes: true, attributeFilter: ['style'] });
  }
})();
