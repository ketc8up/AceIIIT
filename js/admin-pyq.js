// PYQ Builder tab of the admin panel (docs/pyq/CONTRACT.md, section 4).
// Loaded after js/admin.js and uses its page-level `token`, `logout` and
// `fmtDateTime`. Everything from the server is rendered with DOM APIs and
// textContent, never innerHTML, so the page stays safe under the strict CSP.
'use strict';

(function () {
  const API = '/api/admin/pyq';
  const SECTION_KEYS = ['SUPR', 'REAP'];
  const SECTION_DEFAULTS = {
    SUPR: { name: 'SUPR', minutes: 60, order: 0, marks: 1, negativeMarks: -0.25 },
    REAP: { name: 'REAP', minutes: 120, order: 1, marks: 2, negativeMarks: -0.5 }
  };
  const DIFFICULTIES = [['easy', 'Easy'], ['medium', 'Medium'], ['hard', 'Hard']];
  const RECALLS = [['full', 'Full recall'], ['partial', 'Partial recall']];
  const LETTERS = 'ABCDEF';
  const SLUG_RE = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
  // Same rule as the server (api/src/pyq/schema.ts assetUrl): uploaded files or site assets only.
  const ASSET_RE = /^\/pyq\/assets\/[A-Za-z0-9._-]+$|^\/assets\/[A-Za-z0-9/._-]+$/;
  const MAX_QUESTIONS = 200;
  const MAX_IMAGES = 6;
  const MAX_UPLOAD_BYTES = 5 * 1024 * 1024;
  const IMAGE_EXT = ['png', 'jpg', 'jpeg', 'webp', 'svg'];
  const TEXT_FIELDS = ['hint', 'approach', 'explanation', 'trap', 'fasterMethod'];
  const TEMPLATE_COLUMNS = ['section', 'topic', 'difficulty', 'question', 'passage',
    'option_a', 'option_b', 'option_c', 'option_d', 'option_e', 'option_f',
    'answer', 'marks', 'negative_marks', 'explanation',
    'hint', 'approach', 'trap', 'faster_method', 'recall', 'image_url'];

  const root = document.getElementById('pyq-root');
  const toastEl = document.getElementById('pyq-toast');
  const navItem = document.querySelector('.nav-item[data-tab="pyq"]');
  const viewEl = document.getElementById('view-pyq');
  if (!root || !navItem || !viewEl) return;

  // Screen reader announcements for reordering and similar silent changes.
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
      newOpen: false,
      paper: null,           // PaperFull as last returned by the server
      meta: null,            // editable copy of the paper details
      questions: [],         // editable questions, each with a local _key
      open: new Set(),       // _keys of expanded questions
      savedMeta: '',
      savedQuestions: '',
      changeNote: '',
      showAll: false,        // show every validation error (after a save attempt)
      serverErrors: [],
      dirty: false,
      saving: false,
      importOpen: false,
      importBusy: false,
      importResult: null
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
        else if (k === 'value' || k === 'checked' || k === 'disabled' || k === 'hidden') el[k] = v;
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

  const ICONS = {
    grip: 'M9 5h.01M9 12h.01M9 19h.01M15 5h.01M15 12h.01M15 19h.01',
    up: 'M12 19V5M5 12l7-7 7 7',
    down: 'M12 5v14M19 12l-7 7-7-7'
  };
  function icon(name) {
    const ns = 'http://www.w3.org/2000/svg';
    const svg = document.createElementNS(ns, 'svg');
    svg.setAttribute('width', '16');
    svg.setAttribute('height', '16');
    svg.setAttribute('viewBox', '0 0 24 24');
    svg.setAttribute('fill', 'none');
    svg.setAttribute('stroke', 'currentColor');
    svg.setAttribute('stroke-width', name === 'grip' ? '3' : '2');
    svg.setAttribute('stroke-linecap', 'round');
    svg.setAttribute('aria-hidden', 'true');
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

  // One JSON (or multipart) request to the PYQ admin API. 401 or 403 ends the
  // session the same way the rest of the admin panel does.
  async function api(method, path, body) {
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
      if (typeof logout === 'function') logout('Your session has ended. Please sign in again.');
      throw new SessionEnded('Session ended');
    }
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      const err = new Error(data.error || `Request failed (${res.status})`);
      err.details = Array.isArray(data.details) ? data.details : [];
      throw err;
    }
    return data;
  }

  function report(err) {
    if (err instanceof SessionEnded) return;
    const extra = (err.details || []).slice(0, 3).map(detailText);
    toast([err.message].concat(extra).join(' '), true);
  }

  // Keeps keyboard focus on the same control (by id) across a re-render.
  function keepFocus(fn) {
    const id = document.activeElement && document.activeElement.id;
    fn();
    if (id && byId(id)) byId(id).focus();
  }

  function busy(btn, label) {
    const original = btn.textContent;
    btn.disabled = true;
    btn.textContent = label;
    return () => { btn.disabled = false; btn.textContent = original; };
  }

  // HTML5 drag and drop on a handle. The up/down buttons are the keyboard and
  // touch alternative.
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

  // A labelled form field with optional help text and an error line.
  function field(opts) {
    const { id, label, control, help, required } = opts;
    control.id = id;
    const describedBy = [];
    const wrap = h('div', { class: 'pyq-field' + (opts.wide ? ' pyq-wide' : '') + (opts.half ? ' pyq-half' : '') });
    wrap.appendChild(h('label', { for: id }, label, required ? h('span', { class: 'pyq-help', text: ' (required)' }) : null));
    wrap.appendChild(control);
    if (opts.extra) append(wrap, opts.extra);
    if (help) {
      wrap.appendChild(h('p', { class: 'pyq-help', id: id + '-help' }, help));
      describedBy.push(id + '-help');
    }
    wrap.appendChild(h('p', { class: 'pyq-err', id: id + '-err', hidden: true }));
    describedBy.push(id + '-err');
    control.setAttribute('aria-describedby', describedBy.join(' '));
    if (required) control.setAttribute('aria-required', 'true');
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
  function textArea(value, attrs) {
    const ta = h('textarea', attrs || {});
    ta.value = value == null ? '' : String(value);
    return ta;
  }
  function select(options, value) {
    const sel = h('select');
    options.forEach(([v, label]) => sel.appendChild(h('option', { value: v, text: label })));
    sel.value = value;
    return sel;
  }

  // ── Sections (shared by the new paper form and the editor) ─────────────

  function defaultSectionModel() {
    const m = {};
    SECTION_KEYS.forEach(k => {
      const d = SECTION_DEFAULTS[k];
      m[k] = { on: true, name: d.name, minutes: String(d.minutes), order: String(d.order) };
    });
    return m;
  }

  function sectionModelFrom(sections) {
    if (!Array.isArray(sections) || !sections.length) return defaultSectionModel();
    const m = {};
    SECTION_KEYS.forEach(k => {
      const s = sections.find(x => x && x.key === k);
      const d = SECTION_DEFAULTS[k];
      m[k] = {
        on: !!s,
        name: s && s.name ? s.name : d.name,
        minutes: String(s && s.minutes != null ? s.minutes : d.minutes),
        order: String(s && s.order != null ? s.order : d.order)
      };
    });
    return m;
  }

  function sectionsFromModel(m) {
    return SECTION_KEYS.filter(k => m[k].on)
      .map(k => ({ key: k, name: m[k].name.trim(), minutes: Number(m[k].minutes), order: Number(m[k].order) }))
      .sort((a, b) => a.order - b.order);
  }

  function validateSections(m, prefix) {
    const errors = [];
    const on = SECTION_KEYS.filter(k => m[k].on);
    if (!on.length) errors.push({ id: `${prefix}-SUPR-on`, message: 'Include at least one section.' });
    const orders = {};
    on.forEach(k => {
      const s = m[k];
      if (!s.name.trim()) errors.push({ id: `${prefix}-${k}-name`, message: `Enter a display name for ${k}.` });
      const min = Number(s.minutes);
      if (s.minutes.trim() === '' || !Number.isInteger(min) || min < 1 || min > 600) {
        errors.push({ id: `${prefix}-${k}-minutes`, message: `${k} minutes must be a whole number from 1 to 600.` });
      }
      const ord = Number(s.order);
      if (s.order.trim() === '' || !Number.isInteger(ord) || ord < 0 || ord > 9) {
        errors.push({ id: `${prefix}-${k}-order`, message: `${k} order must be a whole number from 0 to 9.` });
      } else if (orders[ord]) {
        errors.push({ id: `${prefix}-${k}-order`, message: `${k} and ${orders[ord]} have the same order. Give each section its own number.` });
      } else {
        orders[ord] = k;
      }
    });
    return errors;
  }

  function sectionFieldIds(prefix) {
    const ids = [];
    SECTION_KEYS.forEach(k => ['on', 'name', 'minutes', 'order'].forEach(f => ids.push(`${prefix}-${k}-${f}`)));
    return ids;
  }

  function renderSectionsEditor(model, prefix, onChange) {
    const wrap = h('div', { class: 'pyq-sections' });
    SECTION_KEYS.forEach(k => {
      const s = model[k];
      const on = h('input', { type: 'checkbox', checked: s.on, id: `${prefix}-${k}-on` });
      on.addEventListener('change', () => { s.on = on.checked; onChange('on'); });
      const name = textInput(s.name, { maxlength: 40 });
      name.addEventListener('input', () => { s.name = name.value; onChange('name'); });
      const minutes = h('input', { type: 'number', min: 1, max: 600, step: 1, inputmode: 'numeric', value: s.minutes });
      minutes.addEventListener('input', () => { s.minutes = minutes.value; onChange('minutes'); });
      const order = h('input', { type: 'number', min: 0, max: 9, step: 1, inputmode: 'numeric', value: s.order });
      order.addEventListener('input', () => { s.order = order.value; onChange('order'); });
      const onBox = h('div', { class: 'pyq-field' },
        h('span', { class: 'pyq-label', text: 'Section' }),
        h('label', { class: 'pyq-check', for: on.id }, on, 'Include ' + k),
        h('p', { class: 'pyq-err', id: on.id + '-err', hidden: true }));
      wrap.appendChild(h('div', { class: 'pyq-section-row' },
        onBox,
        field({ id: `${prefix}-${k}-name`, label: `${k} display name`, control: name }),
        field({ id: `${prefix}-${k}-minutes`, label: 'Minutes', control: minutes }),
        field({ id: `${prefix}-${k}-order`, label: 'Order', control: order })
      ));
    });
    wrap.appendChild(h('p', { class: 'pyq-help', text: 'Order 0 runs first. Each section has its own timer in the exam.' }));
    return wrap;
  }

  // ── Paper list ────────────────────────────────────────────────────────

  async function loadPapers() {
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
    if (state.view === 'list') keepFocus(renderList);
  }

  function renderList() {
    state.view = 'list';
    root.textContent = '';
    if (state.newOpen) root.appendChild(renderNewForm());

    const card = h('div', { class: 'table-card' });
    card.appendChild(h('div', { class: 'table-header' },
      h('div', null,
        h('h2', { class: 'table-title', text: 'PYQ Builder' }),
        h('p', { class: 'table-desc', text: 'Memory-based previous year papers for www.aceiiit.in/pyq. Drafts are hidden from students; use Preview to check one. Drag a row by its handle, or use the arrows, to set the order on the hub.' })),
      h('div', { class: 'pyq-btn-row' },
        state.newOpen ? null : h('button', { type: 'button', class: 'btn', id: 'pyq-new-btn', onclick: openNewForm, text: 'New paper' }))));

    const tbody = h('tbody');
    const table = h('table', { class: 'pyq-table' },
      h('thead', null, h('tr', null,
        h('th', { text: 'Order' }), h('th', { text: 'Paper' }), h('th', { text: 'Year' }), h('th', { text: 'Status' }),
        h('th', { text: 'Listed', title: 'Shown on the /pyq hub when published' }),
        h('th', { text: 'Featured', title: 'Highlighted on the /pyq hub' }),
        h('th', { text: 'Questions' }), h('th', { text: 'Updated' }), h('th', { text: 'Actions' }))),
      tbody);

    if (!state.listLoaded && !state.listError) {
      tbody.appendChild(h('tr', null, h('td', { colspan: 9, class: 'table-loading', text: 'Loading papers...' })));
    } else if (state.listError) {
      tbody.appendChild(h('tr', null, h('td', { colspan: 9, class: 'pyq-empty' },
        h('p', { text: 'Could not load papers: ' + state.listError }),
        h('button', { type: 'button', class: 'btn-sm btn-view', onclick: loadPapers, text: 'Try again' }))));
    } else if (!state.papers.length) {
      tbody.appendChild(h('tr', null, h('td', { colspan: 9, class: 'pyq-empty', text: 'No papers yet. Create the first one with New paper.' })));
    } else {
      state.papers.forEach((p, i) => tbody.appendChild(renderPaperRow(p, i, state.papers.length)));
      makeSortable(tbody, 'tr[data-id]', (from, to) => movePaper(from, to));
    }
    card.appendChild(h('div', { class: 'table-container pyq-list-wrap' }, table));
    root.appendChild(card);
  }

  function renderPaperRow(p, i, n) {
    const published = p.status === 'published';
    const flag = (key, label) => {
      const id = `pyq-${key}-${p.id}`;
      const input = h('input', { type: 'checkbox', id, checked: !!p[key] });
      input.addEventListener('change', () => toggleFlag(p, key, input));
      return h('label', { class: 'pyq-check', for: id }, input,
        h('span', { class: 'pyq-sr', text: `${label}: ${p.title}` }), h('span', { 'aria-hidden': 'true', text: p[key] ? 'Yes' : 'No' }));
    };
    const actions = h('div', { class: 'action-group' },
      h('button', { type: 'button', class: 'btn-sm btn-view', id: `pyq-edit-${p.id}`, onclick: () => openEditor(p.id), text: 'Edit', 'aria-label': `Edit ${p.title}` }),
      h('button', { type: 'button', class: 'btn-sm btn-view', id: `pyq-prev-${p.id}`, onclick: e => previewPaper(p, e.currentTarget), text: 'Preview', 'aria-label': `Preview ${p.title} as a student` }),
      published
        ? h('button', { type: 'button', class: 'btn-sm btn-muted', id: `pyq-status-${p.id}`, onclick: e => changeStatus(p, 'draft', e.currentTarget), text: 'Unpublish', 'aria-label': `Unpublish ${p.title}` })
        : h('button', { type: 'button', class: 'btn-sm btn-approve', id: `pyq-status-${p.id}`, onclick: e => changeStatus(p, 'published', e.currentTarget), text: 'Publish', 'aria-label': `Publish ${p.title}` }),
      h('button', { type: 'button', class: 'btn-sm btn-reject', id: `pyq-del-${p.id}`, onclick: e => deletePaper(p, e.currentTarget), text: 'Delete', 'aria-label': `Delete ${p.title}` }));

    return h('tr', { 'data-id': p.id },
      h('td', { 'data-label': 'Order' }, h('div', { class: 'pyq-order' },
        h('span', { class: 'pyq-handle', 'data-drag-handle': '', title: 'Drag to reorder', 'aria-hidden': 'true' }, icon('grip')),
        h('button', { type: 'button', class: 'pyq-icon-btn', id: `pyq-up-${p.id}`, disabled: i === 0, 'aria-label': `Move ${p.title} up`, title: 'Move up', onclick: () => movePaper(i, i - 1) }, icon('up')),
        h('button', { type: 'button', class: 'pyq-icon-btn', id: `pyq-down-${p.id}`, disabled: i === n - 1, 'aria-label': `Move ${p.title} down`, title: 'Move down', onclick: () => movePaper(i, i + 1) }, icon('down')))),
      h('td', { class: 'pyq-title-cell' }, h('strong', { text: p.title || 'Untitled paper' }), h('span', { class: 'pyq-slug', text: '/pyq/' + (p.slug || '') })),
      h('td', { 'data-label': 'Year', text: p.year == null ? '-' : String(p.year) }),
      h('td', { 'data-label': 'Status' }, h('span', { class: 'badge ' + (published ? 'badge-published' : 'badge-draft'), text: published ? 'Published' : 'Draft' })),
      h('td', { 'data-label': 'Listed' }, flag('listed', 'Listed on the hub')),
      h('td', { 'data-label': 'Featured' }, flag('featured', 'Featured on the hub')),
      h('td', { 'data-label': 'Questions', text: String(p.questionCount == null ? 0 : p.questionCount) }),
      h('td', { 'data-label': 'Updated', style: 'color:var(--text-muted);', text: fmtDate(p.updatedAt) }),
      h('td', { class: 'actions-cell' }, actions));
  }

  const SUMMARY_KEYS = ['id', 'slug', 'title', 'year', 'status', 'listed', 'featured', 'sortOrder', 'questionCount', 'updatedAt', 'publishedAt'];
  function mergeSummary(target, paper) {
    SUMMARY_KEYS.forEach(k => { if (paper && paper[k] !== undefined) target[k] = paper[k]; });
    if (paper && Array.isArray(paper.questions) && paper.questionCount === undefined) target.questionCount = paper.questions.length;
  }

  async function toggleFlag(p, key, input) {
    const value = input.checked;
    input.disabled = true;
    try {
      const data = await api('PUT', `/papers/${encodeURIComponent(p.id)}`, { [key]: value });
      mergeSummary(p, data.paper);
      p[key] = data.paper && typeof data.paper[key] === 'boolean' ? data.paper[key] : value;
      toast(`${p.title}: ${key === 'listed' ? (p.listed ? 'listed on the hub' : 'hidden from the hub list') : (p.featured ? 'featured' : 'no longer featured')}.`);
      keepFocus(renderList);
    } catch (err) {
      input.checked = !value;
      input.disabled = false;
      report(err);
    }
  }

  // Reorder requests are sent one after another so a slow request can never
  // overwrite a newer order.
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
        toast('Paper order saved.');
      } catch (err) {
        report(err);
        if (!(err instanceof SessionEnded)) loadPapers();
      }
    });
  }

  async function previewPaper(p, btn) {
    // The tab is opened inside the click so pop-up blockers allow it; it is
    // pointed at the preview link once the server returns one.
    let win = null;
    try { win = window.open('', '_blank'); } catch (e) { win = null; }
    if (win) {
      try { win.document.title = 'Loading preview'; win.document.body.textContent = 'Loading preview...'; } catch (e) { /* ignore */ }
    }
    const done = btn ? busy(btn, 'Opening...') : () => {};
    try {
      const data = await api('POST', `/papers/${encodeURIComponent(p.id)}/preview`);
      const url = safeUrl(data.url);
      if (!url) throw new Error('The server did not return a preview link.');
      if (win && !win.closed) {
        try { win.opener = null; } catch (e) { /* ignore */ }
        win.location.href = url;
        toast('Preview opened in a new tab. The link works for 30 minutes.');
      } else {
        toast(h('span', null, 'Preview ready. ',
          h('a', { href: url, target: '_blank', rel: 'noopener', style: 'color:#fff;text-decoration:underline;', text: 'Open the preview' }),
          ' (works for 30 minutes).'));
      }
    } catch (err) {
      if (win && !win.closed) win.close();
      report(err);
    } finally {
      done();
    }
  }

  async function changeStatus(p, next, btn) {
    const where = '/pyq/' + p.slug;
    const message = next === 'published'
      ? `Publish "${p.title}"?\n\nStudents will be able to open it at ${where}` +
        (p.listed ? ' and find it on the PYQ hub.' : '. It is not listed, so it will not appear on the PYQ hub.')
      : `Unpublish "${p.title}"?\n\n${where} will return "not found" until you publish it again.`;
    if (!confirm(message)) return null;
    const done = busy(btn, next === 'published' ? 'Publishing...' : 'Unpublishing...');
    try {
      const data = await api('POST', `/papers/${encodeURIComponent(p.id)}/status`, { status: next });
      mergeSummary(p, data.paper);
      if (!data.paper || !data.paper.status) p.status = next;
      toast(next === 'published' ? `Published. Live at ${where}.` : 'Unpublished. The paper is a draft again.');
      if (state.view === 'list') keepFocus(renderList);
      return data.paper || null;
    } catch (err) {
      report(err);
      done();
      return null;
    }
  }

  async function deletePaper(p, btn) {
    const typed = prompt(`Delete "${p.title}"?\n\nThe public page will show that the paper was removed. To confirm, type its slug:\n\n${p.slug}`);
    if (typed === null) return;
    if (typed.trim() !== p.slug) {
      toast('The slug you typed did not match, so nothing was deleted.', true);
      return;
    }
    const done = busy(btn, 'Deleting...');
    try {
      await api('DELETE', `/papers/${encodeURIComponent(p.id)}`);
      state.papers = state.papers.filter(x => x.id !== p.id);
      toast(`Deleted "${p.title}".`);
      renderList();
      const next = byId('pyq-new-btn');
      if (next) next.focus();
    } catch (err) {
      report(err);
      done();
    }
  }

  // ── New paper form ────────────────────────────────────────────────────

  let newForm = null;
  function openNewForm() {
    state.newOpen = true;
    newForm = { title: '', slug: '', slugTouched: false, year: String(new Date().getFullYear()), sections: defaultSectionModel(), tried: false };
    renderList();
    byId('pyq-new-title').focus();
  }

  function closeNewForm() {
    state.newOpen = false;
    newForm = null;
    renderList();
    const b = byId('pyq-new-btn');
    if (b) b.focus();
  }

  function validateNewForm() {
    const f = newForm;
    const errors = [];
    if (f.title.trim().length < 3) errors.push({ id: 'pyq-new-title', message: 'Enter a title of at least 3 characters.' });
    if (f.slug.trim() && (!SLUG_RE.test(f.slug.trim()) || f.slug.trim().length < 3)) errors.push({ id: 'pyq-new-slug', message: 'Use lowercase letters, numbers and single hyphens, like ugee-2026-memory-based.' });
    const yearErr = yearError(f.year);
    if (yearErr) errors.push({ id: 'pyq-new-year', message: yearErr });
    return errors.concat(validateSections(f.sections, 'pyq-new-sec'));
  }

  function showNewFormErrors() {
    if (!newForm) return [];
    const errors = validateNewForm();
    const ids = ['pyq-new-title', 'pyq-new-slug', 'pyq-new-year'].concat(sectionFieldIds('pyq-new-sec'));
    ids.forEach(id => {
      const e = errors.find(x => x.id === id);
      const touched = newForm.tried || (id === 'pyq-new-slug' && newForm.slug) || (id === 'pyq-new-year');
      setFieldError(id, e && touched ? e.message : '');
    });
    return errors;
  }

  function renderNewForm() {
    const f = newForm;
    const title = textInput(f.title, { maxlength: 140, placeholder: 'UGEE 2026 (memory-based)' });
    const slug = textInput(f.slug, { maxlength: 80, spellcheck: 'false', autocapitalize: 'off', placeholder: 'ugee-2026-memory-based' });
    const year = h('input', { type: 'number', min: 2000, max: 2100, step: 1, inputmode: 'numeric', value: f.year });
    title.addEventListener('input', () => {
      f.title = title.value;
      if (!f.slugTouched) { f.slug = slugify(title.value); slug.value = f.slug; }
      showNewFormErrors();
    });
    slug.addEventListener('input', () => {
      f.slug = slug.value;
      f.slugTouched = slug.value !== '';
      showNewFormErrors();
    });
    year.addEventListener('input', () => { f.year = year.value; showNewFormErrors(); });

    const submit = h('button', { type: 'submit', class: 'btn', id: 'pyq-new-submit', text: 'Create paper' });
    const form = h('form', { class: 'pyq-card', id: 'pyq-new-form', novalidate: true, 'aria-labelledby': 'pyq-new-heading' },
      h('h2', { id: 'pyq-new-heading', text: 'New paper' }),
      h('p', { class: 'table-desc', style: 'margin-bottom:1rem;', text: 'Creates a draft. You add questions in the editor and publish when it is ready.' }),
      h('div', { class: 'pyq-grid' },
        field({ id: 'pyq-new-title', label: 'Title', control: title, required: true, wide: true }),
        field({ id: 'pyq-new-slug', label: 'Slug', control: slug, help: 'Suggested from the title. Lowercase letters, numbers and hyphens. The page will be www.aceiiit.in/pyq/<slug>.' }),
        field({ id: 'pyq-new-year', label: 'Year', control: year, half: true }),
        h('div', { class: 'pyq-field pyq-wide' },
          h('span', { class: 'pyq-label', text: 'Sections and timing' }),
          renderSectionsEditor(f.sections, 'pyq-new-sec', showNewFormErrors))),
      h('div', { class: 'pyq-btn-row', style: 'margin-top:1.25rem;' },
        submit,
        h('button', { type: 'button', class: 'btn-sm pyq-btn-light', onclick: closeNewForm, text: 'Cancel' })));

    form.addEventListener('submit', async e => {
      e.preventDefault();
      f.tried = true;
      const errors = showNewFormErrors();
      if (errors.length) { const el = byId(errors[0].id); if (el) el.focus(); return; }
      const done = busy(submit, 'Creating...');
      try {
        const body = {
          title: f.title.trim(),
          year: f.year.trim() === '' ? null : Number(f.year),
          sections: sectionsFromModel(f.sections)
        };
        if (f.slug.trim()) body.slug = f.slug.trim();
        const data = await api('POST', '/papers', body);
        state.newOpen = false;
        newForm = null;
        toast(`Created "${data.paper.title}" as a draft.`);
        startEditor(data.paper);
      } catch (err) {
        report(err);
        done();
      }
    });
    setTimeout(showNewFormErrors, 0);
    return form;
  }

  function yearError(value) {
    const v = String(value == null ? '' : value).trim();
    if (v === '') return '';
    const n = Number(v);
    return Number.isInteger(n) && n >= 2000 && n <= 2100 ? '' : 'Enter a year like 2026, or leave it empty.';
  }

  // ── Editor: state ─────────────────────────────────────────────────────

  function metaFromPaper(p) {
    return {
      title: p.title || '',
      slug: p.slug || '',
      year: p.year == null ? '' : String(p.year),
      intro: p.intro || '',
      memoryNote: p.memoryNote || '',
      seoTitle: p.seoTitle || '',
      seoDescription: p.seoDescription || '',
      listed: !!p.listed,
      featured: !!p.featured,
      pdfQuestionsUrl: p.pdfQuestionsUrl || '',
      pdfSolutionsUrl: p.pdfSolutionsUrl || '',
      sections: sectionModelFrom(p.sections)
    };
  }

  function metaPayload() {
    const m = state.meta;
    return {
      title: m.title.trim(),
      slug: m.slug.trim(),
      year: m.year.trim() === '' ? null : Number(m.year),
      intro: m.intro.trim(),
      memoryNote: m.memoryNote.trim(),
      seoTitle: m.seoTitle.trim(),
      seoDescription: m.seoDescription.trim(),
      sections: sectionsFromModel(m.sections),
      listed: m.listed,
      featured: m.featured,
      pdfQuestionsUrl: m.pdfQuestionsUrl.trim() || null,
      pdfSolutionsUrl: m.pdfSolutionsUrl.trim() || null
    };
  }

  function sectionDefaults(key) {
    return SECTION_DEFAULTS[key] || SECTION_DEFAULTS.SUPR;
  }

  function firstSectionKey() {
    const secs = sectionsFromModel(state.meta.sections);
    return secs.length ? secs[0].key : 'SUPR';
  }

  function toEditable(q, touched) {
    const section = q && SECTION_KEYS.includes(q.section) ? q.section : (q && q.section) || firstSectionKey();
    const d = sectionDefaults(section);
    const options = Array.isArray(q && q.options) ? q.options.map(o => String(o == null ? '' : o)) : ['', '', '', ''];
    const out = {
      _key: newKey(),
      _id: (q && typeof q.id === 'string' && q.id) || '', // server id, kept across saves
      _touched: !!touched,
      section,
      topic: (q && q.topic) || '',
      difficulty: (q && q.difficulty) || 'medium',
      recall: (q && q.recall) || 'full',
      passage: (q && q.passage) || '',
      prompt: (q && q.prompt) || '',
      imageUrls: Array.isArray(q && q.imageUrls) ? q.imageUrls.filter(u => typeof u === 'string') : [],
      options,
      answer: q && Number.isInteger(q.answer) ? q.answer : -1,
      marks: String(q && q.marks != null ? q.marks : d.marks),
      negativeMarks: String(q && q.negativeMarks != null ? q.negativeMarks : d.negativeMarks)
    };
    TEXT_FIELDS.forEach(k => { out[k] = (q && q[k]) || ''; });
    return out;
  }

  function questionPayload(q) {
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
      negativeMarks: Number(q.negativeMarks)
    };
    TEXT_FIELDS.forEach(k => { out[k] = q[k].trim(); });
    return out;
  }

  function questionsPayload() {
    return state.questions.map(questionPayload);
  }

  function snapshotSaved() {
    state.savedMeta = JSON.stringify(metaPayload());
    state.savedQuestions = JSON.stringify(questionsPayload());
  }

  function loadEditorState(paper) {
    state.paper = paper;
    state.meta = metaFromPaper(paper);
    state.questions = (paper.questions || []).map(q => toEditable(q, true));
    state.changeNote = '';
    state.showAll = false;
    state.serverErrors = [];
    state.importOpen = false;
    state.importResult = null;
    snapshotSaved();
    state.dirty = false;
  }

  // ── Editor: validation ────────────────────────────────────────────────

  const QUESTION_FIELDS = ['section', 'topic', 'difficulty', 'recall', 'passage', 'prompt', 'marks', 'negativeMarks', 'images'];

  function validateQuestion(q) {
    const errs = [];
    const included = sectionsFromModel(state.meta.sections).map(s => s.key);
    if (!included.includes(q.section)) errs.push({ key: 'section', message: 'Choose a section this paper has.' });
    if (!q.topic.trim()) errs.push({ key: 'topic', message: 'Enter a topic.' });
    if (!DIFFICULTIES.some(d => d[0] === q.difficulty)) errs.push({ key: 'difficulty', message: 'Choose a difficulty.' });
    if (!RECALLS.some(d => d[0] === q.recall)) errs.push({ key: 'recall', message: 'Choose full or partial recall.' });
    if (!q.prompt.trim()) errs.push({ key: 'prompt', message: 'Enter the question text.' });
    if (q.options.length < 2) errs.push({ key: 'answer', message: 'Add at least 2 options.' });
    if (q.options.length > 6) errs.push({ key: 'answer', message: 'Use at most 6 options.' });
    q.options.forEach((o, j) => {
      if (!o.trim()) errs.push({ key: 'opt' + j, message: `Option ${LETTERS[j] || j + 1} is empty.` });
    });
    if (!Number.isInteger(q.answer) || q.answer < 0 || q.answer >= q.options.length) {
      errs.push({ key: 'answer', message: 'Choose the correct answer.' });
    }
    const marks = Number(q.marks);
    if (String(q.marks).trim() === '' || !Number.isFinite(marks) || marks <= 0) {
      errs.push({ key: 'marks', message: 'Marks must be a number above 0.' });
    } else if (marks > 20) {
      errs.push({ key: 'marks', message: 'Marks can be at most 20.' });
    }
    const neg = Number(q.negativeMarks);
    if (String(q.negativeMarks).trim() === '' || !Number.isFinite(neg) || neg > 0) {
      errs.push({ key: 'negativeMarks', message: 'Negative marks must be 0 or less, like -0.25.' });
    } else if (neg < -20) {
      errs.push({ key: 'negativeMarks', message: 'Negative marks cannot be below -20.' });
    }
    if (q.imageUrls.some(u => !ASSET_RE.test(u))) errs.push({ key: 'images', message: 'Images must be uploaded here (links start with /pyq/assets/). Remove the other link and upload the image.' });
    if (q.imageUrls.length > MAX_IMAGES) errs.push({ key: 'images', message: `Use at most ${MAX_IMAGES} images.` });
    return errs;
  }

  function validateMeta() {
    const m = state.meta;
    const errs = [];
    if (m.title.trim().length < 3) errs.push({ id: 'pyq-m-title', message: 'Enter a title of at least 3 characters.' });
    if (!SLUG_RE.test(m.slug.trim()) || m.slug.trim().length < 3) errs.push({ id: 'pyq-m-slug', message: 'Use lowercase letters, numbers and single hyphens, like ugee-2026-memory-based.' });
    const yErr = yearError(m.year);
    if (yErr) errs.push({ id: 'pyq-m-year', message: yErr });
    [['pdfQuestionsUrl', 'pyq-m-pdfq'], ['pdfSolutionsUrl', 'pyq-m-pdfs']].forEach(([k, id]) => {
      if (m[k].trim() && !ASSET_RE.test(m[k].trim())) errs.push({ id, message: 'Upload the PDF here, or paste a link that starts with /pyq/assets/ or /assets/.' });
    });
    return errs.concat(validateSections(m.sections, 'pyq-m-sec'));
  }

  const META_FIELD_IDS = ['pyq-m-title', 'pyq-m-slug', 'pyq-m-year', 'pyq-m-pdfq', 'pyq-m-pdfs'];

  function refreshMetaErrors() {
    const errs = validateMeta();
    META_FIELD_IDS.concat(sectionFieldIds('pyq-m-sec')).forEach(id => {
      const e = errs.find(x => x.id === id);
      setFieldError(id, e ? e.message : '');
    });
    return errs;
  }

  function qBase(q) { return 'pyq-q-' + q._key; }

  function refreshQuestionStatus(q) {
    const base = qBase(q);
    const errs = validateQuestion(q);
    const show = state.showAll || q._touched;
    const byKey = {};
    errs.forEach(e => { (byKey[e.key] = byKey[e.key] || []).push(e.message); });
    QUESTION_FIELDS.forEach(k => setFieldError(`${base}-${k}`, show && byKey[k] ? byKey[k].join(' ') : ''));
    const optMessages = [];
    q.options.forEach((o, j) => {
      const el = byId(`${base}-opt${j}`);
      const bad = show && byKey['opt' + j];
      if (el) { if (bad) el.setAttribute('aria-invalid', 'true'); else el.removeAttribute('aria-invalid'); }
      if (bad) optMessages.push(byKey['opt' + j][0]);
    });
    const answerMsg = show ? optMessages.concat(byKey.answer || []).join(' ') : '';
    setFieldError(`${base}-answer`, answerMsg);
    const badge = byId(`${base}-badge`);
    if (badge) {
      badge.hidden = !(show && errs.length);
      badge.textContent = errs.length === 1 ? '1 problem' : `${errs.length} problems`;
    }
    const li = byId(base);
    if (li) li.classList.toggle('has-error', !!(show && errs.length));
    return errs;
  }

  // Every problem in the paper, with the control to focus for each one.
  function allProblems() {
    const out = validateMeta().map(e => ({ id: e.id, label: 'Paper details: ' + e.message }));
    state.questions.forEach((q, i) => {
      const base = qBase(q);
      validateQuestion(q).forEach(e => {
        let id = `${base}-${e.key}`;
        if (e.key.startsWith('opt')) id = `${base}-${e.key}`;
        else if (e.key === 'answer') id = q.options.length ? `${base}-ans0` : `${base}-addopt`;
        else if (e.key === 'images') id = `${base}-imgbtn`;
        out.push({ id, key: q._key, label: `Question ${i + 1}: ${e.message}` });
      });
    });
    return out;
  }

  function refreshSaveState() {
    if (state.view !== 'editor' || !state.meta) return;
    state.dirty = JSON.stringify(metaPayload()) !== state.savedMeta ||
      JSON.stringify(questionsPayload()) !== state.savedQuestions;
    const saveBtn = byId('pyq-save');
    const status = byId('pyq-savestate');
    if (!saveBtn || !status) return;
    const problems = state.showAll ? allProblems().length : 0;
    saveBtn.disabled = state.saving || !state.dirty;
    if (!state.saving) saveBtn.textContent = 'Save';
    status.className = 'pyq-savestate';
    if (state.saving) status.textContent = 'Saving...';
    else if (problems) { status.textContent = problems === 1 ? '1 problem to fix' : `${problems} problems to fix`; status.classList.add('is-error'); }
    else if (state.dirty) { status.textContent = 'Unsaved changes'; status.classList.add('is-dirty'); }
    else status.textContent = 'All changes saved';
    if (state.showAll) renderProblemSummary();
  }

  function renderProblemSummary() {
    const box = byId('pyq-problems');
    if (!box) return;
    box.textContent = '';
    const problems = state.showAll ? allProblems() : [];
    const server = state.serverErrors || [];
    if (!problems.length && !server.length) { box.hidden = true; return; }
    box.hidden = false;
    if (problems.length) {
      box.appendChild(h('strong', { text: problems.length === 1 ? 'Fix 1 problem before saving:' : `Fix ${problems.length} problems before saving:` }));
      const ul = h('ul');
      problems.slice(0, 12).forEach(p => ul.appendChild(h('li', null,
        h('button', { type: 'button', text: p.label, onclick: () => focusProblem(p) }))));
      if (problems.length > 12) ul.appendChild(h('li', { text: `and ${problems.length - 12} more.` }));
      box.appendChild(ul);
    }
    if (server.length) {
      box.appendChild(h('strong', { text: 'The server did not accept the save:' }));
      const ul = h('ul');
      server.slice(0, 12).forEach(t => ul.appendChild(h('li', { text: t })));
      box.appendChild(ul);
    }
  }

  function focusProblem(p) {
    if (p.key && !state.open.has(p.key)) {
      state.open.add(p.key);
      const q = state.questions.find(x => x._key === p.key);
      if (q) rerenderQuestion(q);
    }
    const el = byId(p.id);
    if (el) { el.scrollIntoView({ block: 'center' }); el.focus(); }
  }

  // ── Editor: rendering ─────────────────────────────────────────────────

  async function openEditor(id) {
    const btn = byId(`pyq-edit-${id}`);
    const done = btn ? busy(btn, 'Opening...') : () => {};
    try {
      const data = await api('GET', `/papers/${encodeURIComponent(id)}`);
      startEditor(data.paper);
    } catch (err) {
      report(err);
      done();
    }
  }

  function startEditor(paper) {
    loadEditorState(paper);
    state.view = 'editor';
    renderEditor();
    const main = document.querySelector('.main-content');
    if (main) main.scrollTop = 0;
    const heading = byId('pyq-ed-title');
    if (heading) heading.focus();
  }

  function leaveEditor() {
    if (state.dirty && !confirm('You have unsaved changes to this paper. Leave without saving?')) return;
    state.dirty = false;
    state.view = 'list';
    state.paper = null;
    state.meta = null;
    state.questions = [];
    state.listLoaded = false;
    renderList();
    loadPapers();
  }

  function renderEditor() {
    root.textContent = '';
    root.appendChild(h('div', { id: 'pyq-ed-head' }));
    renderEditorHead();
    root.appendChild(h('div', { class: 'pyq-summary', id: 'pyq-problems', role: 'region', 'aria-label': 'Problems to fix', tabindex: '-1', hidden: true }));
    root.appendChild(renderMetaCard());
    root.appendChild(renderSectionsCard());
    root.appendChild(renderQuestionsCard());
    if (state.paper.changes && state.paper.changes.length) root.appendChild(renderChangesCard());
    root.appendChild(renderSaveBar());
    refreshMetaErrors();
    renderQuestionList();
    refreshSaveState();
  }

  function renderEditorHead() {
    const box = byId('pyq-ed-head');
    if (!box) return;
    box.textContent = '';
    const p = state.paper;
    const published = p.status === 'published';
    box.className = 'pyq-editor-head';
    append(box, [
      h('button', { type: 'button', class: 'btn-sm pyq-btn-light', id: 'pyq-back', onclick: leaveEditor, text: 'Back to papers' }),
      h('h2', { id: 'pyq-ed-title', tabindex: '-1', text: state.meta.title.trim() || 'Untitled paper' }),
      h('span', { class: 'badge ' + (published ? 'badge-published' : 'badge-draft'), text: published ? 'Published' : 'Draft' }),
      h('div', { class: 'pyq-btn-row' },
        h('button', { type: 'button', class: 'btn-sm btn-view', id: 'pyq-ed-preview', onclick: e => editorPreview(e.currentTarget), text: 'Preview as student' }),
        published
          ? h('button', { type: 'button', class: 'btn-sm btn-muted', id: 'pyq-ed-status', onclick: e => editorStatus('draft', e.currentTarget), text: 'Unpublish' })
          : h('button', { type: 'button', class: 'btn-sm btn-approve', id: 'pyq-ed-status', onclick: e => editorStatus('published', e.currentTarget), text: 'Publish' }))
    ]);
  }

  function editorPreview(btn) {
    if (state.dirty && !confirm('The preview shows the last saved version, without your unsaved changes. Open it anyway?')) return;
    previewPaper(state.paper, btn);
  }

  async function editorStatus(next, btn) {
    if (state.dirty) {
      toast(next === 'published' ? 'Save your changes before publishing.' : 'Save your changes before unpublishing.', true);
      return;
    }
    const paper = await changeStatus(state.paper, next, btn);
    if (paper) {
      ['changes', 'updatedAt', 'publishedAt'].forEach(k => { if (paper[k] !== undefined) state.paper[k] = paper[k]; });
      renderEditorHead();
      const s = byId('pyq-ed-status');
      if (s) s.focus();
    }
  }

  function counter(id, fn) {
    const el = h('p', { class: 'pyq-count', id: id + '-count', 'aria-live': 'polite' });
    const update = value => {
      const r = fn(value.trim().length);
      el.textContent = r.text;
      el.className = 'pyq-count' + (r.cls ? ' ' + r.cls : '');
    };
    return { el, update };
  }

  function renderMetaCard() {
    const m = state.meta;
    const onMeta = () => { refreshMetaErrors(); refreshSaveState(); };
    const bindText = (control, key, after) => {
      control.addEventListener('input', () => { m[key] = control.value; if (after) after(control.value); onMeta(); });
      return control;
    };

    const title = bindText(textInput(m.title, { maxlength: 140 }), 'title', v => {
      const t = byId('pyq-ed-title');
      if (t) t.textContent = v.trim() || 'Untitled paper';
    });
    const slug = bindText(textInput(m.slug, { maxlength: 80, spellcheck: 'false', autocapitalize: 'off' }), 'slug');
    const year = bindText(h('input', { type: 'number', min: 2000, max: 2100, step: 1, inputmode: 'numeric', value: m.year }), 'year');
    const intro = bindText(textArea(m.intro, { rows: 3, maxlength: 2000 }), 'intro');
    const memo = bindText(textArea(m.memoryNote, { rows: 3, maxlength: 600 }), 'memoryNote');

    const seoTitleCount = counter('pyq-m-seot', n => n === 0
      ? { text: '0 / 60. Empty uses the paper title.' }
      : { text: `${n} / 60`, cls: n > 60 ? 'is-warn' : 'is-ok' });
    const seoTitle = bindText(textInput(m.seoTitle, { maxlength: 90 }), 'seoTitle', v => seoTitleCount.update(v));
    seoTitleCount.update(m.seoTitle);

    const seoDescCount = counter('pyq-m-seod', n => {
      if (n === 0) return { text: '0 characters. Aim for 120 to 160.' };
      if (n < 120) return { text: `${n} characters. Add ${120 - n} more to reach 120.`, cls: 'is-warn' };
      if (n > 160) return { text: `${n} characters. Remove ${n - 160} to stay within 160.`, cls: 'is-warn' };
      return { text: `${n} characters. Good length.`, cls: 'is-ok' };
    });
    const seoDesc = bindText(textArea(m.seoDescription, { rows: 3, maxlength: 200 }), 'seoDescription', v => seoDescCount.update(v));
    seoDescCount.update(m.seoDescription);

    const check = (key, label, help) => {
      const id = 'pyq-m-' + key;
      const input = h('input', { type: 'checkbox', id, checked: m[key], 'aria-describedby': id + '-help' });
      input.addEventListener('change', () => { m[key] = input.checked; onMeta(); });
      return h('div', { class: 'pyq-field pyq-half' },
        h('label', { class: 'pyq-check', for: id }, input, label),
        h('p', { class: 'pyq-help', id: id + '-help', text: help }));
    };

    const pdf = (key, id, label) => {
      const input = bindText(textInput(m[key], { inputmode: 'url', spellcheck: 'false', placeholder: '/pyq/assets/...' }), key);
      const file = h('input', { type: 'file', accept: 'application/pdf,.pdf', hidden: true, id: id + '-file', tabindex: '-1' });
      const btn = h('button', { type: 'button', class: 'btn-sm pyq-btn-light', id: id + '-upload', text: 'Upload PDF', 'aria-label': `Upload ${label}` });
      btn.addEventListener('click', () => file.click());
      file.addEventListener('change', async () => {
        const f = file.files && file.files[0];
        file.value = '';
        if (!f) return;
        const done = busy(btn, 'Uploading...');
        try {
          const url = await uploadFile(f, ['pdf']);
          m[key] = url;
          input.value = url;
          onMeta();
          toast(`${label} uploaded. Save to keep it.`);
        } catch (err) { report(err); }
        finally { done(); }
      });
      const fieldEl = field({ id, label, control: input, help: 'Optional. Upload a PDF, or paste a /pyq/assets/ link.' });
      // Put the upload button next to the input.
      const row = h('div', { class: 'pyq-inline' });
      fieldEl.insertBefore(row, input);
      input.classList.add('pyq-input');
      row.appendChild(input);
      row.appendChild(btn);
      row.appendChild(file);
      return fieldEl;
    };

    const slugHelp = state.paper.status === 'published'
      ? 'This paper is published. Changing the slug changes its public address, and old links stop working.'
      : 'The page will be www.aceiiit.in/pyq/<slug>.';

    return h('section', { class: 'pyq-card', 'aria-labelledby': 'pyq-meta-h' },
      h('h2', { id: 'pyq-meta-h', text: 'Paper details' }),
      h('p', { class: 'table-desc', style: 'margin-bottom:1rem;', text: 'Changes here are saved together with the questions when you press Save.' }),
      h('div', { class: 'pyq-grid' },
        field({ id: 'pyq-m-title', label: 'Title', control: title, required: true }),
        field({ id: 'pyq-m-slug', label: 'Slug', control: slug, required: true, help: slugHelp }),
        field({ id: 'pyq-m-year', label: 'Year', control: year, half: true }),
        h('div', { class: 'pyq-field pyq-half' },
          check('listed', 'Listed on the PYQ hub', 'When published, the paper appears on www.aceiiit.in/pyq.'),
          check('featured', 'Featured', 'Highlighted at the top of the hub.')),
        field({ id: 'pyq-m-intro', label: 'Intro', control: intro, wide: true, help: 'A short introduction shown on the paper page.' }),
        field({ id: 'pyq-m-memo', label: 'Memory note', control: memo, wide: true, help: 'Honesty note shown on the instructions and result screens, for example how the questions were collected and that this is not an official IIIT Hyderabad paper.' }),
        field({ id: 'pyq-m-seot', label: 'SEO title', control: seoTitle, wide: true, extra: seoTitleCount.el, help: 'Shown in search results and the browser tab. Keep it within 60 characters.' }),
        field({ id: 'pyq-m-seod', label: 'SEO description', control: seoDesc, wide: true, extra: seoDescCount.el, help: 'Shown under the title in search results.' }),
        pdf('pdfQuestionsUrl', 'pyq-m-pdfq', 'Question paper PDF'),
        pdf('pdfSolutionsUrl', 'pyq-m-pdfs', 'Solutions PDF')));
  }

  function renderSectionsCard() {
    return h('section', { class: 'pyq-card', 'aria-labelledby': 'pyq-sec-h' },
      h('h2', { id: 'pyq-sec-h', text: 'Sections and timing' }),
      h('p', { class: 'table-desc', style: 'margin-bottom:1rem;', text: 'Defaults follow UGEE: SUPR for 60 minutes, then REAP for 120 minutes.' }),
      renderSectionsEditor(state.meta.sections, 'pyq-m-sec', what => {
        refreshMetaErrors();
        if (what === 'on') keepFocus(renderQuestionList);
        refreshSaveState();
      }));
  }

  function renderChangesCard() {
    const list = h('ul', { class: 'pyq-changes' });
    state.paper.changes.slice().sort((a, b) => String(b.at).localeCompare(String(a.at))).forEach(c => list.appendChild(h('li', null,
      h('strong', { text: fmtDate(c.at) + ': ' }), String(c.note || ''))));
    return h('section', { class: 'pyq-card', 'aria-labelledby': 'pyq-changes-h' },
      h('h2', { id: 'pyq-changes-h', text: 'Public change log' }),
      h('p', { class: 'table-desc', style: 'margin-bottom:0.75rem;', text: 'These notes are shown to students on the paper page.' }),
      list);
  }

  function renderSaveBar() {
    const note = textInput(state.changeNote, { maxlength: 300, placeholder: 'For example: Fixed the answer to question 12' });
    note.classList.add('pyq-input');
    note.addEventListener('input', () => { state.changeNote = note.value; });
    const save = h('button', { type: 'button', class: 'btn', id: 'pyq-save', text: 'Save', onclick: saveEditor });
    return h('div', { class: 'pyq-savebar', role: 'region', 'aria-label': 'Save changes' },
      h('div', { class: 'pyq-savestate', id: 'pyq-savestate', 'aria-live': 'polite' }),
      h('div', { class: 'pyq-field' },
        h('label', { for: 'pyq-note', text: 'Change note (optional)' }),
        Object.assign(note, { id: 'pyq-note' }),
        h('p', { class: 'pyq-help', id: 'pyq-note-help', text: 'Shown publicly in the paper\'s change log. Leave it empty for small fixes you do not want listed.' })),
      save);
  }

  function renderQuestionsCard() {
    const n = state.questions.length;
    return h('section', { class: 'pyq-card', 'aria-labelledby': 'pyq-qs-h' },
      h('div', { class: 'pyq-card-head' },
        h('div', null,
          h('h2', { id: 'pyq-qs-h', text: `Questions (${n})` }),
          h('p', { class: 'table-desc', text: 'Numbered in this order on the paper. Drag by the handle or use the arrows to reorder.' })),
        h('div', { class: 'pyq-btn-row' },
          h('button', { type: 'button', class: 'btn-sm btn-view', id: 'pyq-import-open', onclick: toggleImport, 'aria-expanded': String(state.importOpen), 'aria-controls': 'pyq-import', text: 'Import from file' }),
          h('button', { type: 'button', class: 'btn-sm btn-approve', id: 'pyq-add-top', onclick: () => addQuestion(), text: 'Add question' }))),
      h('div', { id: 'pyq-import' }),
      h('datalist', { id: 'pyq-topics' }),
      h('ol', { class: 'pyq-qlist', id: 'pyq-qlist' }),
      h('div', { class: 'pyq-btn-row', style: 'margin-top:1rem;' },
        h('button', { type: 'button', class: 'btn-sm btn-approve', id: 'pyq-add-bottom', onclick: () => addQuestion(), text: 'Add question' })));
  }

  // Called after the card is in the document.
  function renderQuestionList() {
    const ol = byId('pyq-qlist');
    if (!ol) return;
    ol.textContent = '';
    const n = state.questions.length;
    const heading = byId('pyq-qs-h');
    if (heading) heading.textContent = `Questions (${n})`;
    if (!n) ol.appendChild(h('li', { class: 'pyq-empty', text: 'No questions yet. Add one or import a CSV file.' }));
    state.questions.forEach((q, i) => ol.appendChild(renderQuestion(q, i, n)));
    const dl = byId('pyq-topics');
    if (dl) {
      dl.textContent = '';
      Array.from(new Set(state.questions.map(q => q.topic.trim()).filter(Boolean))).sort()
        .forEach(t => dl.appendChild(h('option', { value: t })));
    }
    makeSortable(ol, 'li.pyq-q', (from, to) => moveQuestion(from, to));
    state.questions.forEach(refreshQuestionStatus);
    renderImportPanel();
  }

  function rerenderQuestion(q) {
    const i = state.questions.indexOf(q);
    const old = byId(qBase(q));
    if (i < 0 || !old) return;
    keepFocus(() => {
      old.replaceWith(renderQuestion(q, i, state.questions.length));
      refreshQuestionStatus(q);
    });
  }

  function excerpt(q) {
    const line = q.prompt.trim().split('\n')[0];
    return line ? line.slice(0, 140) : 'Empty question';
  }

  function renderQuestion(q, i, n) {
    const base = qBase(q);
    const open = state.open.has(q._key);
    const num = i + 1;
    const toggle = h('button', {
      type: 'button', class: 'pyq-q-excerpt' + (q.prompt.trim() ? '' : ' is-empty'), id: `${base}-toggle`,
      'aria-expanded': String(open), 'aria-controls': `${base}-body`, text: excerpt(q),
      title: open ? 'Collapse' : 'Expand to edit'
    });
    toggle.addEventListener('click', () => {
      if (state.open.has(q._key)) state.open.delete(q._key); else state.open.add(q._key);
      rerenderQuestion(q);
    });
    const li = h('li', { class: 'pyq-q', id: base, 'data-key': q._key },
      h('div', { class: 'pyq-q-head' },
        h('span', { class: 'pyq-handle', 'data-drag-handle': '', title: 'Drag to reorder', 'aria-hidden': 'true' }, icon('grip')),
        h('span', { class: 'pyq-q-num', text: 'Q' + num }),
        h('span', { class: 'pyq-tag', id: `${base}-tag`, text: q.section }),
        toggle,
        h('span', { class: 'pyq-q-errcount', id: `${base}-badge`, hidden: true }),
        h('div', { class: 'pyq-q-tools' },
          h('button', { type: 'button', class: 'pyq-icon-btn', id: `${base}-up`, disabled: i === 0, 'aria-label': `Move question ${num} up`, title: 'Move up', onclick: () => moveQuestion(i, i - 1) }, icon('up')),
          h('button', { type: 'button', class: 'pyq-icon-btn', id: `${base}-down`, disabled: i === n - 1, 'aria-label': `Move question ${num} down`, title: 'Move down', onclick: () => moveQuestion(i, i + 1) }, icon('down')),
          h('button', { type: 'button', class: 'btn-sm btn-view', id: `${base}-dup`, 'aria-label': `Duplicate question ${num}`, onclick: () => duplicateQuestion(q), text: 'Duplicate' }),
          h('button', { type: 'button', class: 'btn-sm btn-reject', id: `${base}-del`, 'aria-label': `Delete question ${num}`, onclick: () => deleteQuestion(q), text: 'Delete' }))));
    if (open) li.appendChild(renderQuestionBody(q, i));
    return li;
  }

  function renderQuestionBody(q, i) {
    const base = qBase(q);
    const num = i + 1;
    const changed = () => { q._touched = true; refreshQuestionStatus(q); refreshSaveState(); };
    const bind = (control, key, evt, after) => {
      control.addEventListener(evt || 'input', () => { q[key] = control.value; if (after) after(); changed(); });
      return control;
    };

    const included = sectionsFromModel(state.meta.sections).map(s => [s.key, s.key]);
    if (!included.some(s => s[0] === q.section)) included.push([q.section, `${q.section} (not in this paper)`]);
    const section = select(included, q.section);
    section.addEventListener('change', () => {
      const oldD = sectionDefaults(q.section);
      const newD = sectionDefaults(section.value);
      // Marks follow the section unless they were changed by hand.
      if (Number(q.marks) === oldD.marks && Number(q.negativeMarks) === oldD.negativeMarks) {
        q.marks = String(newD.marks);
        q.negativeMarks = String(newD.negativeMarks);
      }
      q.section = section.value;
      q._touched = true;
      rerenderQuestion(q);
      refreshSaveState();
    });

    const topic = bind(textInput(q.topic, { maxlength: 80, list: 'pyq-topics' }), 'topic');
    const difficulty = bind(select(DIFFICULTIES, q.difficulty), 'difficulty', 'change');
    const recall = bind(select(RECALLS, q.recall), 'recall', 'change');
    const marks = bind(h('input', { type: 'number', step: '0.25', min: 0, inputmode: 'decimal', value: q.marks }), 'marks');
    const neg = bind(h('input', { type: 'number', step: '0.25', max: 0, inputmode: 'decimal', value: q.negativeMarks }), 'negativeMarks');
    const passage = bind(textArea(q.passage, { rows: 3 }), 'passage');
    const prompt = bind(textArea(q.prompt, { rows: 4 }), 'prompt', 'input', () => {
      const t = byId(`${base}-toggle`);
      if (t) { t.textContent = excerpt(q); t.classList.toggle('is-empty', !q.prompt.trim()); }
    });

    // Options with a radio for the correct answer.
    const opts = h('fieldset', { class: 'pyq-opts', id: `${base}-answer`, 'aria-describedby': `${base}-answer-err` },
      h('legend', { text: 'Options (select the correct answer)' }));
    q.options.forEach((o, j) => {
      const L = LETTERS[j] || String(j + 1);
      const radio = h('input', { type: 'radio', name: `${base}-ans`, id: `${base}-ans${j}`, value: String(j), checked: q.answer === j });
      radio.addEventListener('change', () => {
        if (!radio.checked) return;
        q.answer = j;
        opts.querySelectorAll('.pyq-opt').forEach((row, k) => row.classList.toggle('is-correct', k === j));
        changed();
      });
      const input = textInput(o, { id: `${base}-opt${j}`, 'aria-label': `Option ${L} text`, class: 'pyq-input' });
      input.addEventListener('input', () => { q.options[j] = input.value; changed(); });
      const remove = h('button', {
        type: 'button', class: 'btn-sm pyq-btn-light', id: `${base}-optdel${j}`, disabled: q.options.length <= 2,
        'aria-label': `Remove option ${L}`, text: 'Remove'
      });
      remove.addEventListener('click', () => {
        q.options.splice(j, 1);
        if (q.answer === j) q.answer = -1;
        else if (q.answer > j) q.answer -= 1;
        q._touched = true;
        rerenderQuestion(q);
        const next = byId(`${base}-opt${Math.min(j, q.options.length - 1)}`);
        if (next) next.focus();
        refreshSaveState();
      });
      opts.appendChild(h('div', { class: 'pyq-opt' + (q.answer === j ? ' is-correct' : '') },
        h('label', { class: 'pyq-check', for: radio.id }, radio, h('span', { class: 'pyq-sr', text: `Option ${L} is correct` }), h('span', { 'aria-hidden': 'true', text: 'Correct' })),
        h('span', { class: 'pyq-opt-letter', 'aria-hidden': 'true', text: L }),
        input,
        remove));
    });
    const addOpt = h('button', { type: 'button', class: 'btn-sm btn-view', id: `${base}-addopt`, disabled: q.options.length >= 6, text: 'Add option' });
    addOpt.addEventListener('click', () => {
      if (q.options.length >= 6) return;
      q.options.push('');
      rerenderQuestion(q);
      const el = byId(`${base}-opt${q.options.length - 1}`);
      if (el) el.focus();
      refreshSaveState();
    });
    opts.appendChild(h('div', { class: 'pyq-btn-row' }, addOpt, h('span', { class: 'pyq-help', text: '2 to 6 options, labelled A to F.' })));
    opts.appendChild(h('p', { class: 'pyq-err', id: `${base}-answer-err`, hidden: true }));

    // Images.
    const imgs = h('div', { class: 'pyq-imgs' });
    q.imageUrls.forEach((u, j) => {
      const src = safeUrl(u);
      imgs.appendChild(h('div', { class: 'pyq-img' },
        src ? h('img', { src, alt: `Figure ${j + 1} for question ${num}`, loading: 'lazy' }) : null,
        h('span', { class: 'pyq-slug', text: u }),
        h('button', {
          type: 'button', class: 'btn-sm pyq-btn-light', id: `${base}-imgdel${j}`, 'aria-label': `Remove figure ${j + 1}`, text: 'Remove',
          onclick: () => {
            q.imageUrls.splice(j, 1);
            q._touched = true;
            rerenderQuestion(q);
            const b = byId(`${base}-imgbtn`);
            if (b) b.focus();
            refreshSaveState();
          }
        })));
    });
    const imgFile = h('input', { type: 'file', accept: 'image/png,image/jpeg,image/webp,image/svg+xml', hidden: true, id: `${base}-imgfile`, tabindex: '-1' });
    const imgBtn = h('button', { type: 'button', class: 'btn-sm btn-view', id: `${base}-imgbtn`, text: 'Upload image', 'aria-describedby': `${base}-images-help ${base}-images-err` });
    if (q.imageUrls.length >= MAX_IMAGES) imgBtn.disabled = true;
    imgBtn.addEventListener('click', () => imgFile.click());
    imgFile.addEventListener('change', async () => {
      const f = imgFile.files && imgFile.files[0];
      imgFile.value = '';
      if (!f) return;
      const done = busy(imgBtn, 'Uploading...');
      try {
        const url = await uploadFile(f, IMAGE_EXT);
        q.imageUrls.push(url);
        q._touched = true;
        rerenderQuestion(q);
        const b = byId(`${base}-imgbtn`);
        if (b) b.focus();
        refreshSaveState();
        toast('Image added. Save to keep it.');
      } catch (err) { report(err); done(); }
    });

    const textBox = (key, label, help) => field({ id: `${base}-${key}`, label, control: bind(textArea(q[key], { rows: key === 'explanation' ? 4 : 2 }), key), wide: true, help });

    return h('div', { class: 'pyq-q-body', id: `${base}-body` },
      h('div', { class: 'pyq-q-meta' },
        field({ id: `${base}-section`, label: 'Section', control: section, required: true }),
        field({ id: `${base}-topic`, label: 'Topic', control: topic, required: true }),
        field({ id: `${base}-difficulty`, label: 'Difficulty', control: difficulty }),
        field({ id: `${base}-recall`, label: 'Recall', control: recall }),
        field({ id: `${base}-marks`, label: 'Marks', control: marks, required: true }),
        field({ id: `${base}-negativeMarks`, label: 'Negative marks', control: neg, help: '0 or less' })),
      field({ id: `${base}-passage`, label: 'Passage (optional)', control: passage, help: 'Shared text shown above the question, for example a comprehension passage.' }),
      field({ id: `${base}-prompt`, label: 'Question', control: prompt, required: true, help: 'Plain text. Line breaks are kept.' }),
      h('div', { class: 'pyq-field' },
        h('span', { class: 'pyq-label', text: 'Images' }),
        imgs,
        h('div', { class: 'pyq-btn-row' }, imgBtn, imgFile),
        h('p', { class: 'pyq-help', id: `${base}-images-help`, text: 'PNG, JPG, WebP or SVG, up to 5 MB each, at most 6. Shown below the question.' }),
        h('p', { class: 'pyq-err', id: `${base}-images-err`, hidden: true })),
      opts,
      textBox('hint', 'Hint', 'A nudge without giving the answer away.'),
      textBox('approach', 'Approach', 'How to start thinking about it.'),
      textBox('explanation', 'Explanation', 'The full solution.'),
      textBox('trap', 'Trap', 'Why the tempting wrong option is tempting.'),
      textBox('fasterMethod', 'Faster method', 'A shortcut for the exam, if there is one.'));
  }

  // ── Editor: question list operations ──────────────────────────────────

  function afterStructureChange(focusId, message) {
    renderQuestionList();
    refreshSaveState();
    if (focusId && byId(focusId)) byId(focusId).focus();
    if (message) announce(message);
  }

  function atQuestionLimit(extra) {
    if (state.questions.length + (extra || 1) <= MAX_QUESTIONS) return false;
    toast(`A paper can have at most ${MAX_QUESTIONS} questions.`, true);
    return true;
  }

  function addQuestion() {
    if (atQuestionLimit()) return;
    const last = state.questions[state.questions.length - 1];
    const section = last ? last.section : firstSectionKey();
    const d = sectionDefaults(section);
    const q = toEditable({ section, marks: d.marks, negativeMarks: d.negativeMarks, difficulty: last ? last.difficulty : 'medium', topic: '' }, false);
    q.answer = -1;
    state.questions.push(q);
    state.open.add(q._key);
    afterStructureChange(`${qBase(q)}-prompt`, `Question ${state.questions.length} added.`);
    const li = byId(qBase(q));
    if (li) li.scrollIntoView({ block: 'start' });
  }

  function duplicateQuestion(q) {
    if (atQuestionLimit()) return;
    const i = state.questions.indexOf(q);
    const copy = toEditable(questionPayload(q), true);
    copy._id = ''; // a copy is a new question
    // Keep untrimmed text exactly as typed.
    ['topic', 'prompt', 'passage'].concat(TEXT_FIELDS).forEach(k => { copy[k] = q[k]; });
    copy.options = q.options.slice();
    copy.marks = q.marks;
    copy.negativeMarks = q.negativeMarks;
    state.questions.splice(i + 1, 0, copy);
    state.open.add(copy._key);
    afterStructureChange(`${qBase(copy)}-toggle`, `Question ${i + 1} duplicated as question ${i + 2}.`);
    toast(`Question ${i + 1} duplicated as question ${i + 2}.`);
  }

  function deleteQuestion(q) {
    const i = state.questions.indexOf(q);
    const hasContent = q.prompt.trim() || q.options.some(o => o.trim());
    if (hasContent && !confirm(`Delete question ${i + 1}?\n\n"${excerpt(q)}"\n\nIt is removed from the paper when you save.`)) return;
    state.questions.splice(i, 1);
    state.open.delete(q._key);
    const next = state.questions[Math.min(i, state.questions.length - 1)];
    afterStructureChange(next ? `${qBase(next)}-toggle` : 'pyq-add-top', `Question ${i + 1} deleted.`);
  }

  function moveQuestion(from, to) {
    const n = state.questions.length;
    if (to < 0 || to >= n || from === to) return;
    const [q] = state.questions.splice(from, 1);
    state.questions.splice(to, 0, q);
    const active = document.activeElement && document.activeElement.id;
    renderQuestionList();
    refreshSaveState();
    const again = active && byId(active);
    if (again && !again.disabled) again.focus();
    else if (again) {
      const alt = byId(`${qBase(q)}-${to === 0 ? 'down' : 'up'}`);
      if (alt) alt.focus();
    }
    announce(`Question moved from position ${from + 1} to ${to + 1} of ${n}.`);
  }

  // ── Uploads ───────────────────────────────────────────────────────────

  async function uploadFile(file, allowedExt) {
    const ext = (file.name.split('.').pop() || '').toLowerCase();
    if (!allowedExt.includes(ext)) {
      throw new Error(`That file type is not allowed. Use ${allowedExt.filter(e => e !== 'jpeg').map(e => e.toUpperCase()).join(', ')}.`);
    }
    if (file.size > MAX_UPLOAD_BYTES) throw new Error('That file is larger than 5 MB.');
    const fd = new FormData();
    fd.append('file', file, file.name);
    const data = await api('POST', '/upload', fd);
    const url = safeUrl(data.url);
    if (!url) throw new Error('The server did not return a file link.');
    return url;
  }

  // ── Import ────────────────────────────────────────────────────────────

  function csvCell(v) {
    const s = String(v);
    return /[",\n\r]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
  }

  function templateHref() {
    const rows = [
      TEMPLATE_COLUMNS,
      ['SUPR', 'Algebra', 'medium', 'If x + 1/x = 3, what is x^2 + 1/x^2?', '', '7', '9', '11', '5', '', '', 'A', '1', '-0.25',
        'Square both sides: x^2 + 2 + 1/x^2 = 9, so x^2 + 1/x^2 = 7.', 'Square the given equation.', 'Look for an identity that links the two expressions.',
        '9 is tempting if you forget to subtract the 2.', 'Use (x + 1/x)^2 - 2 directly.', 'full', ''],
      ['REAP', 'Reading comprehension', 'easy', 'Which statement does the passage support?', 'Paste the shared passage here. Repeat it on every question that uses it.',
        'First choice', 'Second choice', 'Third choice', 'Fourth choice', '', '', '2', '2', '-0.5',
        'Explain why the second choice is right.', '', '', '', '', 'partial', '']
    ];
    const csv = rows.map(r => r.map(csvCell).join(',')).join('\r\n') + '\r\n';
    return 'data:text/csv;charset=utf-8,' + encodeURIComponent(csv);
  }

  function toggleImport() {
    state.importOpen = !state.importOpen;
    if (!state.importOpen) state.importResult = null;
    renderImportPanel();
    const btn = byId('pyq-import-open');
    if (btn) btn.setAttribute('aria-expanded', String(state.importOpen));
    if (state.importOpen) { const f = byId('pyq-import-file'); if (f) f.focus(); }
    else if (btn) btn.focus();
  }

  function closeImport() {
    state.importOpen = true;
    toggleImport();
  }

  function renderImportPanel() {
    const box = byId('pyq-import');
    if (!box) return;
    box.textContent = '';
    if (!state.importOpen) { box.className = ''; return; }
    box.className = 'pyq-card';
    box.style.background = '#f8fafc';

    const file = h('input', { type: 'file', id: 'pyq-import-file', accept: '.csv,text/csv', class: 'pyq-input', 'aria-describedby': 'pyq-import-help' });
    file.addEventListener('change', () => runImport(file));

    append(box, [
      h('h3', { id: 'pyq-import-h', style: 'margin:0 0 4px;font-size:1rem;', text: 'Import questions from a CSV file' }),
      h('p', { class: 'table-desc', id: 'pyq-import-help', style: 'margin-bottom:0.75rem;' },
        'Upload a .csv file in the Studio import format. You can check the result before adding it. Nothing is saved until you press Save. ',
        h('a', { class: 'pyq-link', href: templateHref(), download: 'pyq-import-template.csv', id: 'pyq-template', text: 'Download CSV template' })),
      h('p', { class: 'pyq-help', style: 'margin:0 0 0.75rem;', text: 'From Excel or Google Sheets: File > Download / Save As > CSV (UTF-8)' }),
      h('div', { class: 'pyq-field', style: 'max-width:420px;' },
        h('label', { for: 'pyq-import-file', text: 'CSV file' }),
        file),
      h('p', { class: 'pyq-help', id: 'pyq-import-status', 'aria-live': 'polite', style: 'margin-top:0.5rem;', text: state.importBusy ? 'Checking the file...' : '' })
    ]);

    const r = state.importResult;
    if (r) box.appendChild(renderImportResult(r));
    box.appendChild(h('div', { class: 'pyq-btn-row', style: 'margin-top:0.75rem;' },
      h('button', { type: 'button', class: 'btn-sm pyq-btn-light', id: 'pyq-import-cancel', onclick: closeImport, text: r ? 'Discard import' : 'Close' })));
  }

  async function runImport(input) {
    const f = input.files && input.files[0];
    if (!f) return;
    const ext = (f.name.split('.').pop() || '').toLowerCase();
    const status = byId('pyq-import-status');
    if (ext !== 'csv') {
      if (status) status.textContent = 'Choose a .csv file. From Excel or Google Sheets: File > Download / Save As > CSV (UTF-8)';
      input.value = '';
      return;
    }
    if (f.size > 2 * 1024 * 1024) {
      if (status) status.textContent = 'That file is larger than 2 MB.';
      input.value = '';
      return;
    }
    state.importBusy = true;
    state.importResult = null;
    if (status) status.textContent = 'Checking the file...';
    input.disabled = true;
    try {
      const fd = new FormData();
      fd.append('file', f, f.name);
      const data = await api('POST', '/import', fd);
      state.importResult = {
        fileName: f.name,
        questions: Array.isArray(data.questions) ? data.questions : [],
        errors: Array.isArray(data.errors) ? data.errors : []
      };
      state.importBusy = false;
      renderImportPanel();
      const head = byId('pyq-import-summary');
      if (head) head.focus();
    } catch (err) {
      state.importBusy = false;
      if (err instanceof SessionEnded) return;
      renderImportPanel();
      const s = byId('pyq-import-status');
      if (s) s.textContent = 'Could not read the file: ' + [err.message].concat((err.details || []).slice(0, 3).map(detailText)).join(' ');
    }
  }

  function renderImportResult(r) {
    const nq = r.questions.length;
    const ne = r.errors.length;
    const wrap = h('div', { style: 'margin-top:0.75rem;' });
    const summary = `${r.fileName}: ${nq === 1 ? '1 question' : nq + ' questions'} ready to add.` +
      (ne ? ` ${ne === 1 ? '1 row has a problem' : ne + ' rows have problems'} and will be skipped.` : ' No problems found.');
    wrap.appendChild(h('p', { id: 'pyq-import-summary', tabindex: '-1', style: 'font-weight:600;margin:0 0 0.75rem;', text: summary }));

    if (ne) {
      const tb = h('tbody');
      r.errors.forEach(e => tb.appendChild(h('tr', null,
        h('td', { text: e && e.row != null ? String(e.row) : '-' }),
        h('td', { text: e && e.message ? String(e.message) : detailText(e) }))));
      wrap.appendChild(h('div', { class: 'pyq-preview-wrap pyq-errtable' },
        h('table', null,
          h('caption', { class: 'pyq-sr', text: 'Rows with problems' }),
          h('thead', null, h('tr', null, h('th', { text: 'Row' }), h('th', { text: 'Problem' }))),
          tb)));
    }

    if (nq) {
      const tb = h('tbody');
      r.questions.forEach((q, i) => {
        const ans = Number.isInteger(q.answer) && q.options && q.answer >= 0 && q.answer < q.options.length ? LETTERS[q.answer] : '-';
        tb.appendChild(h('tr', null,
          h('td', { text: String(i + 1) }),
          h('td', { text: String(q.section || '') }),
          h('td', { text: String(q.topic || '') }),
          h('td', { text: String(q.difficulty || '') }),
          h('td', { class: 'pyq-clip', text: String(q.prompt || '').slice(0, 200) }),
          h('td', { text: String(Array.isArray(q.options) ? q.options.length : 0) }),
          h('td', { text: ans }),
          h('td', { text: `${q.marks == null ? '-' : q.marks} / ${q.negativeMarks == null ? '-' : q.negativeMarks}` })));
      });
      wrap.appendChild(h('div', { class: 'pyq-preview-wrap' },
        h('table', null,
          h('caption', { class: 'pyq-sr', text: 'Questions found in the file' }),
          h('thead', null, h('tr', null,
            h('th', { text: '#' }), h('th', { text: 'Section' }), h('th', { text: 'Topic' }), h('th', { text: 'Difficulty' }),
            h('th', { text: 'Question' }), h('th', { text: 'Options' }), h('th', { text: 'Answer' }), h('th', { text: 'Marks' }))),
          tb)));
      const existing = state.questions.length;
      wrap.appendChild(h('div', { class: 'pyq-btn-row', style: 'margin-top:0.75rem;' },
        h('button', { type: 'button', class: 'btn-sm btn-approve', id: 'pyq-import-append', onclick: () => applyImport('append'), text: `Append ${nq} to the end` }),
        h('button', { type: 'button', class: 'btn-sm btn-reject', id: 'pyq-import-replace', onclick: () => applyImport('replace'), text: existing ? `Replace all ${existing} questions` : `Use these ${nq}` })));
    }
    return wrap;
  }

  function applyImport(mode) {
    const r = state.importResult;
    if (!r || !r.questions.length) return;
    const n = r.questions.length;
    if ((mode === 'replace' ? n : state.questions.length + n) > MAX_QUESTIONS) {
      toast(`A paper can have at most ${MAX_QUESTIONS} questions. This would make ${mode === 'replace' ? n : state.questions.length + n}.`, true);
      return;
    }
    if (mode === 'replace' && state.questions.length &&
        !confirm(`Replace all ${state.questions.length} questions in the editor with the ${n} from ${r.fileName}?\n\nNothing is saved until you press Save.`)) return;
    const incoming = r.questions.map(q => toEditable(q, true));
    const firstNew = mode === 'replace' ? 1 : state.questions.length + 1;
    state.questions = mode === 'replace' ? incoming : state.questions.concat(incoming);
    state.importOpen = false;
    state.importResult = null;
    const btn = byId('pyq-import-open');
    if (btn) btn.setAttribute('aria-expanded', 'false');
    renderQuestionList();
    refreshSaveState();
    const first = incoming[0] && byId(`${qBase(incoming[0])}-toggle`);
    if (first) { first.scrollIntoView({ block: 'center' }); first.focus(); }
    toast(`${mode === 'replace' ? 'Replaced the questions with' : 'Added'} ${n} imported question${n === 1 ? '' : 's'} (from question ${firstNew}). Press Save to keep them.`);
  }

  // ── Save ──────────────────────────────────────────────────────────────

  async function saveEditor() {
    if (state.saving) return;
    state.showAll = true;
    state.serverErrors = [];
    refreshMetaErrors();
    state.questions.forEach(refreshQuestionStatus);
    const problems = allProblems();
    refreshSaveState();
    if (problems.length) {
      const box = byId('pyq-problems');
      if (box) { box.scrollIntoView({ block: 'start' }); box.focus(); }
      return;
    }
    const metaBody = metaPayload();
    const questions = questionsPayload();
    const metaChanged = JSON.stringify(metaBody) !== state.savedMeta;
    const questionsChanged = JSON.stringify(questions) !== state.savedQuestions;
    if (!metaChanged && !questionsChanged) return;
    const note = state.changeNote.trim();
    state.saving = true;
    refreshSaveState();
    const id = encodeURIComponent(state.paper.id);
    let paper = null;
    try {
      if (metaChanged) {
        const savedJson = JSON.stringify(metaBody);
        // The change note goes with the questions when both change, so the
        // public log gets one entry per save.
        if (note && !questionsChanged) metaBody.changeNote = note;
        paper = (await api('PUT', `/papers/${id}`, metaBody)).paper;
        state.paper = Object.assign({}, state.paper, paper, { questions: state.paper.questions });
        state.savedMeta = savedJson;
      }
      if (questionsChanged) {
        const body = { questions };
        if (note) body.changeNote = note;
        paper = (await api('PUT', `/papers/${id}/questions`, body)).paper;
      }
      state.saving = false;
      reloadFromServer(paper);
      toast(note ? 'Saved. The change note was added to the public change log.' : 'Saved.');
    } catch (err) {
      state.saving = false;
      if (err instanceof SessionEnded) return;
      state.serverErrors = [err.message].concat((err.details || []).map(detailText));
      renderProblemSummary();
      refreshSaveState();
      const box = byId('pyq-problems');
      if (box && !box.hidden) { box.scrollIntoView({ block: 'start' }); box.focus(); }
      report(err);
    }
  }

  // Rebuild the editor from the saved paper, keeping the scroll position and
  // which questions were open.
  function reloadFromServer(paper) {
    const openIdx = state.questions.map((q, i) => state.open.has(q._key) ? i : -1).filter(i => i >= 0);
    const main = document.querySelector('.main-content');
    const scroll = main ? main.scrollTop : 0;
    loadEditorState(paper);
    state.open = new Set(openIdx.filter(i => state.questions[i]).map(i => state.questions[i]._key));
    renderEditor();
    if (main) main.scrollTop = scroll;
    const save = byId('pyq-note');
    if (save) save.focus();
  }

  // ── Wiring ────────────────────────────────────────────────────────────

  // Load the list when the tab is opened (admin.js switches the panel itself).
  navItem.addEventListener('click', () => {
    if (state.view === 'list') loadPapers();
  });

  // Leaving the page or signing out with unsaved edits asks first. Switching
  // to another admin tab keeps the editor as it is, so that is not guarded.
  window.addEventListener('beforeunload', e => {
    if (state.dirty) { e.preventDefault(); e.returnValue = ''; }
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

  // admin.js shows the login screen on logout: clear the builder then, and
  // reload it after the next sign-in if its tab is still the active one.
  const authScreen = document.getElementById('auth-screen');
  if (authScreen && 'MutationObserver' in window) {
    let wasShown = authScreen.style.display !== 'none';
    new MutationObserver(() => {
      const shown = authScreen.style.display !== 'none';
      if (shown === wasShown) return;
      wasShown = shown;
      if (shown) {
        state = freshState();
        newForm = null;
        root.textContent = '';
        toastEl.hidden = true;
      } else if (viewEl.classList.contains('active')) {
        loadPapers();
      }
    }).observe(authScreen, { attributes: true, attributeFilter: ['style'] });
  }
})();
