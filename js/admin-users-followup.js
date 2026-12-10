// Users tab of the admin panel: a purchase status for every student and the ONE personal
// follow-up (email, WhatsApp or "contacted") to people who verified their email at
// checkout but never paid. See docs/admin/follow-ups.md.
// Loaded after js/admin.js and uses its page-level `token`, `logout` and `fmtDateTime`.
// Everything from the server is rendered with DOM APIs and textContent, never innerHTML,
// so the page stays safe under the strict CSP (script-src 'self', no inline handlers).
'use strict';

(function () {
  const API = '/api/admin/users';
  const tbody = document.getElementById('users-tbody');
  const filterEl = document.getElementById('user-filter');
  const exportBtn = document.getElementById('users-export-btn');
  const summaryEl = document.getElementById('users-summary');
  const toastEl = document.getElementById('pyq-toast');
  if (!tbody || !filterEl) return;

  const COLUMNS = 7;
  const FILTER_LABELS = {
    all: 'All users',
    paid: 'Paid',
    not_paid: 'Not paid (to follow up)',
    contacted: 'Contacted',
    deleted: 'Deleted',
    admin: 'Admins',
    student: 'Students'
  };
  const CHANNEL = { EMAIL: 'Email', WHATSAPP: 'WhatsApp', OTHER: 'Other' };
  const FOOTER = 'You started checkout at aceiiit.in. We will not email you about it again.';

  let loaded = false;
  let loadAbort = null;
  let menuSeq = 0;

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
        else if (k === 'value' || k === 'disabled' || k === 'hidden') el[k] = v;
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

  function currentToken() {
    try { return token; } catch (e) { return sessionStorage.getItem('adminToken') || ''; }
  }
  function when(value) {
    if (!value) return '-';
    try { if (typeof fmtDateTime === 'function') return fmtDateTime(value); } catch (e) { /* admin.js not loaded */ }
    return new Date(value).toLocaleString('en-IN');
  }
  const rupees = n => '₹' + Number(n || 0).toLocaleString('en-IN');

  let toastTimer = null;
  function toast(text, isError) {
    if (!toastEl) return;
    clearTimeout(toastTimer);
    toastEl.textContent = text;
    toastEl.classList.toggle('is-error', !!isError);
    toastEl.hidden = false;
    toastTimer = setTimeout(() => { toastEl.hidden = true; }, isError ? 9000 : 4500);
  }

  class SessionEnded extends Error {}

  // One request to the admin API. 401 or 403 ends the session like the rest of the panel.
  async function request(method, path, body, raw) {
    const headers = { 'Authorization': `Bearer ${currentToken()}` };
    if (body !== undefined) headers['Content-Type'] = 'application/json';
    let res;
    try {
      res = await fetch(path, { method, headers, body: body === undefined ? undefined : JSON.stringify(body), signal: raw && raw.signal });
    } catch (e) {
      if (e.name === 'AbortError') throw e;
      throw new Error('Could not reach the server. Check your connection and try again.');
    }
    if (res.status === 401 || res.status === 403) {
      if (typeof logout === 'function') logout('Your session has ended. Please sign in again.');
      throw new SessionEnded('Session ended');
    }
    if (raw && raw.blob && res.ok) return res;
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || `Request failed (${res.status})`);
    return data;
  }

  // ── List ──────────────────────────────────────────────────────────────

  function messageRow(text) {
    tbody.textContent = '';
    tbody.appendChild(h('tr', null, h('td', { colspan: COLUMNS, class: 'table-loading empty-cell' }, text)));
  }

  async function reload() {
    if (!currentToken()) return;
    if (loadAbort) loadAbort.abort();
    const controller = new AbortController();
    loadAbort = controller;
    const filter = filterEl.value in FILTER_LABELS ? filterEl.value : 'all';
    if (!loaded) messageRow('Loading users…');
    try {
      const data = await request('GET', `${API}/status?filter=${encodeURIComponent(filter)}`, undefined, { signal: controller.signal });
      if (controller !== loadAbort) return;
      loaded = true;
      updateFilterLabels(data.counts || {});
      render(data.users || [], filter, data);
    } catch (e) {
      if (e.name === 'AbortError' || e instanceof SessionEnded) return;
      messageRow('Could not load users. ' + e.message);
    } finally {
      if (controller === loadAbort) loadAbort = null;
    }
  }

  function updateFilterLabels(counts) {
    Array.from(filterEl.options).forEach(o => {
      if (FILTER_LABELS[o.value] && typeof counts[o.value] === 'number') {
        o.textContent = `${FILTER_LABELS[o.value]} (${counts[o.value]})`;
      }
    });
  }

  function render(users, filter, data) {
    tbody.textContent = '';
    const total = data.counts && data.counts[filter];
    if (summaryEl) {
      summaryEl.textContent = typeof total === 'number' && total > users.length
        ? `Showing the newest ${users.length} of ${total}. Export CSV has the same rows.`
        : '';
    }
    if (users.length === 0) {
      messageRow(filter === 'not_paid'
        ? 'Nobody to follow up. People who verify their email at checkout but do not pay appear here.'
        : filter === 'contacted' ? 'Nobody has been followed up yet.' : 'No users match this filter.');
      return;
    }
    users.forEach(u => tbody.appendChild(userRow(u)));
  }

  function userRow(u) {
    const s = u.followUpStatus || {};
    const name = `${u.firstName || ''} ${u.lastName || ''}`.trim() || '-';
    const sub = [u.college, u.year].filter(Boolean).join(' · ');
    const tr = h('tr', u.deletedAt ? { style: 'opacity:0.55;' } : null,
      h('td', { 'data-label': 'Name' }, h('span', { class: 'fu-name', text: name }), sub ? h('span', { class: 'fu-sub', text: sub }) : null),
      h('td', { 'data-label': 'Email' }, emailParts(u.email)),
      h('td', { 'data-label': 'Phone', text: u.phone || '-' }),
      h('td', { 'data-label': 'Role' },
        h('span', { class: 'badge ' + (u.role === 'ADMIN' ? 'badge-verified' : 'badge-pending'), text: u.role }),
        u.deletedAt ? h('span', { class: 'badge badge-rejected', style: 'margin-left:5px;', text: 'DELETED' }) : null),
      h('td', { 'data-label': 'Status', class: 'fu-status' }, h('div', { class: 'fu-status-body' }, statusCell(u, s))),
      h('td', { 'data-label': 'Joined', class: 'fu-nowrap', style: 'color:var(--text-muted);', text: new Date(u.createdAt).toLocaleDateString('en-IN') }),
      h('td', { class: 'actions-cell' }, actionsCell(u, s))
    );
    return tr;
  }

  // The address may break before the @ on narrow columns, never inside a part.
  function emailParts(email) {
    const at = String(email || '').indexOf('@');
    if (at <= 0) return h('span', { class: 'fu-nowrap', text: email || '-' });
    return [h('span', { class: 'fu-nowrap', text: email.slice(0, at) }), h('wbr'), h('span', { class: 'fu-nowrap', text: email.slice(at) })];
  }

  function line(...kids) { return h('div', { class: 'fu-line' }, kids); }

  function followUpLine(f) {
    return line(`${CHANNEL[f.channel] || f.channel} · ${when(f.sentAt)} · by ${f.actorName}`);
  }

  function statusCell(u, s) {
    if (u.role === 'ADMIN' || !s.status || s.status === 'ADMIN') return '-';
    const picked = s.products && s.products.length ? `${s.products.join(', ')} · ${rupees(s.total)}` : '';
    const out = [];
    if (s.status === 'PAID') {
      out.push(h('span', { class: 'badge badge-verified', text: 'Paid' }));
      if (picked) out.push(line(picked));
    } else if (s.status === 'PAYMENT_PENDING') {
      out.push(h('span', { class: 'badge badge-pending', text: s.label }));
      if (picked) out.push(line(picked));
      out.push(line('UPI proof waiting. Verify it in the Payment Queue.'));
    } else if (s.status === 'CONTACTED') {
      out.push(h('span', { class: 'badge badge-followed', text: 'Followed up' }));
      out.push(followUpLine(s.followUp));
      if (s.followUp.note) out.push(line(h('strong', { text: s.followUp.channel === 'EMAIL' ? 'Subject: ' : 'Note: ' }), s.followUp.note));
      out.push(line(s.stageLabel + (picked ? ': ' + picked : '')));
    } else {
      out.push(h('span', { class: 'badge badge-notpaid', text: s.stageLabel }));
      if (picked) out.push(line(h('strong', { text: 'Picked: ' }), picked));
      out.push(line('Last active ' + when(s.lastActivityAt)));
      if (s.payment && !['NO_ORDER', 'NOT_PAID'].includes(s.payment.code)) out.push(h('div', { class: 'fu-line fu-warn', text: s.payment.label }));
    }
    // Followed up earlier, then paid or sent a payment proof.
    if (s.followUp && s.status !== 'CONTACTED') out.push(line('Followed up: ' + `${CHANNEL[s.followUp.channel] || s.followUp.channel} · ${when(s.followUp.sentAt)}`));
    return out;
  }

  // Delete / Restore buttons are handled by js/admin.js (data-action).
  function accountButtons(u) {
    if (u.deletedAt) return h('button', { type: 'button', class: 'btn-sm btn-restore', 'data-action': 'restore-user', 'data-id': u.id, text: 'Restore' });
    if (u.role !== 'ADMIN') return h('button', { type: 'button', class: 'btn-sm btn-reject', 'data-action': 'delete-user', 'data-id': u.id, text: 'Delete' });
    return null;
  }

  function actionsCell(u, s) {
    const group = h('div', { class: 'action-group' });
    if (!u.deletedAt && s.status === 'NOT_PAID' && s.canFollowUp) {
      const id = 'fu-menu-' + (++menuSeq);
      const label = `Follow up with ${u.firstName || u.email}`;
      const menu = h('div', { class: 'fu-group', id, role: 'group', 'aria-label': label },
        h('button', { type: 'button', class: 'btn-sm btn-email', text: 'Email', 'aria-label': `Email ${u.email}`, onclick: e => openEmail(u, e.currentTarget) }),
        h('button', {
          type: 'button', class: 'btn-sm btn-wa', text: 'WhatsApp',
          disabled: !s.whatsapp,
          title: s.whatsapp ? null : 'No valid Indian mobile number',
          'aria-label': s.whatsapp ? `WhatsApp ${u.firstName || u.email}` : 'WhatsApp (no valid Indian mobile number)',
          onclick: e => openWhatsApp(u, e.currentTarget)
        }),
        h('button', { type: 'button', class: 'btn-sm btn-view', text: 'Mark contacted', onclick: e => openMark(u, e.currentTarget) })
      );
      // On phones the three buttons sit in a small menu (CSS shows the toggle there only).
      const toggle = h('button', {
        type: 'button', class: 'btn-sm btn-view fu-menu-btn', 'aria-expanded': 'false', 'aria-controls': id,
        onclick: () => setMenu(toggle, menu, toggle.getAttribute('aria-expanded') !== 'true')
      }, 'Follow up', h('span', { 'aria-hidden': 'true', text: '▾' }));
      menu.addEventListener('keydown', e => {
        if (e.key === 'Escape' && toggle.getAttribute('aria-expanded') === 'true') { setMenu(toggle, menu, false); toggle.focus(); }
      });
      group.appendChild(toggle);
      group.appendChild(menu);
    } else if (!u.deletedAt && s.status === 'NOT_PAID' && s.tooRecent) {
      group.appendChild(h('span', { class: 'badge badge-recent', title: 'Follow-up opens at ' + when(s.readyAt), text: 'Too recent' }));
    } else if (!u.deletedAt && s.status === 'CONTACTED' && s.followUp && s.followUp.canUndo) {
      group.appendChild(h('button', { type: 'button', class: 'btn-sm btn-view', text: 'Undo', 'aria-label': `Undo follow-up for ${u.firstName || u.email}`, onclick: e => openUndo(u, e.currentTarget) }));
    }
    append(group, accountButtons(u));
    return group;
  }

  function setMenu(toggle, menu, open) {
    toggle.setAttribute('aria-expanded', String(open));
    menu.classList.toggle('is-open', open);
    if (open) { const first = menu.querySelector('button:not([disabled])'); if (first) first.focus(); }
  }

  // ── Dialog ────────────────────────────────────────────────────────────
  // One native <dialog>: showModal() keeps focus inside, Esc closes it (cancel event),
  // and focus returns to the button that opened it.

  const dialog = h('dialog', { class: 'fu-dialog', 'aria-labelledby': 'fu-dialog-title' });
  document.body.appendChild(dialog);
  let returnFocus = null;
  dialog.addEventListener('close', () => {
    dialog.textContent = '';
    if (returnFocus && document.contains(returnFocus)) returnFocus.focus();
    else filterEl.focus();
    returnFocus = null;
  });

  /**
   * opts: { title, intro: [nodes], fields: [nodes], confirmLabel, danger, onConfirm(form) }
   * onConfirm resolves when done (the dialog closes) or throws to show the error.
   */
  function openDialog(opener, opts) {
    returnFocus = opener;
    dialog.textContent = '';
    const error = h('p', { class: 'form-error', role: 'alert', hidden: true });
    const confirmBtn = h('button', { type: 'submit', class: 'btn' + (opts.danger ? ' btn-danger' : ''), text: opts.confirmLabel });
    const form = h('form', { novalidate: true },
      h('h2', { id: 'fu-dialog-title', text: opts.title }),
      opts.intro || null,
      opts.fields || null,
      error,
      h('div', { class: 'fu-dialog-actions' },
        h('button', { type: 'button', class: 'btn-cancel', text: 'Cancel', onclick: () => dialog.close() }),
        confirmBtn)
    );
    form.addEventListener('submit', async e => {
      e.preventDefault();
      if (confirmBtn.disabled) return;
      error.hidden = true;
      const label = confirmBtn.textContent;
      confirmBtn.disabled = true;
      confirmBtn.textContent = opts.busyLabel || 'Working…';
      try {
        await opts.onConfirm(form);
        dialog.close();
      } catch (err) {
        if (err instanceof SessionEnded) { dialog.close(); return; }
        error.textContent = err.message;
        error.hidden = false;
        confirmBtn.disabled = false;
        confirmBtn.textContent = label;
      }
    });
    dialog.appendChild(form);
    dialog.showModal();
    const first = form.querySelector('input, textarea, button[type="submit"]');
    if (first) first.focus();
  }

  function textField(id, label, value, max, rows) {
    const input = rows
      ? h('textarea', { id, rows, maxlength: max, spellcheck: 'true' })
      : h('input', { id, type: 'text', maxlength: max, autocomplete: 'off' });
    input.value = value || '';
    const count = h('span', { class: 'fu-count', 'aria-hidden': 'true' });
    const update = () => { count.textContent = `${input.value.length} / ${max}`; };
    input.addEventListener('input', update);
    update();
    return h('div', { class: 'fu-field' }, h('label', { for: id }, h('span', { text: label }), count), input);
  }

  const val = (form, id) => form.querySelector('#' + id).value.trim();
  const userPath = (u, rest) => `${API}/${encodeURIComponent(u.id)}/follow-up${rest}`;
  const nameOf = u => `${u.firstName || ''} ${u.lastName || ''}`.trim() || u.email;

  function openEmail(u, opener) {
    const d = u.followUpStatus.draft || { subject: 'Your AceIIIT checkout', body: '' };
    openDialog(opener, {
      title: 'Email ' + nameOf(u),
      intro: [
        h('p', null, 'To ', h('strong', { text: u.email }), '. Sent from AceIIIT support; replies go to support. This is the only follow-up this person can get.'),
      ],
      fields: [
        textField('fu-subject', 'Subject', d.subject, 120),
        textField('fu-body', 'Message (plain text)', d.body, 2000, 11),
        h('p', { class: 'fu-footer-preview' }, 'Added at the end of the email: “' + FOOTER + '”'),
      ],
      confirmLabel: 'Send email',
      busyLabel: 'Sending…',
      onConfirm: async form => {
        const subject = val(form, 'fu-subject');
        const body = val(form, 'fu-body');
        if (!subject) throw new Error('Enter a subject.');
        if (!body) throw new Error('Write a message.');
        await request('POST', userPath(u, '/email'), { subject, body });
        toast(`Email sent to ${u.email}.`);
        reload();
      }
    });
  }

  function openWhatsApp(u, opener) {
    const s = u.followUpStatus;
    if (!s.whatsapp) return;
    openDialog(opener, {
      title: 'WhatsApp ' + nameOf(u),
      intro: [
        h('p', null, 'Opens WhatsApp in a new tab for ', h('strong', { text: `+${s.whatsapp.slice(0, 2)} ${s.whatsapp.slice(2, 7)} ${s.whatsapp.slice(7)}` }), ' with this message. You send it there.'),
        h('p', { class: 'fu-hint', text: 'This records a WhatsApp follow-up now. If you end up not sending it, use Undo.' }),
      ],
      fields: [textField('fu-wa', 'Message', s.draft ? s.draft.whatsapp : '', 1000, 6)],
      confirmLabel: 'Open WhatsApp and record',
      busyLabel: 'Recording…',
      onConfirm: async form => {
        const text = val(form, 'fu-wa');
        // Open the tab during the click (popup blockers), then point it at wa.me only
        // once the server has recorded the follow-up.
        const win = window.open('', '_blank');
        try {
          await request('POST', userPath(u, '/mark'), { channel: 'WHATSAPP' });
        } catch (err) {
          if (win) win.close();
          throw err;
        }
        const url = `https://wa.me/${s.whatsapp}?text=${encodeURIComponent(text)}`;
        if (win) { win.opener = null; win.location.href = url; } else window.open(url, '_blank', 'noopener');
        toast(`WhatsApp follow-up recorded for ${nameOf(u)}.`);
        reload();
      }
    });
  }

  function openMark(u, opener) {
    openDialog(opener, {
      title: 'Mark ' + nameOf(u) + ' as contacted',
      intro: [h('p', { text: 'For a follow-up made outside this panel, like a phone call. No message is sent. After this, no email or WhatsApp follow-up can be sent from here.' })],
      fields: [textField('fu-note', 'Note (optional)', '', 500, 3)],
      confirmLabel: 'Mark as contacted',
      busyLabel: 'Saving…',
      onConfirm: async form => {
        await request('POST', userPath(u, '/mark'), { channel: 'OTHER', note: val(form, 'fu-note') });
        toast(`${nameOf(u)} marked as contacted.`);
        reload();
      }
    });
  }

  function openUndo(u, opener) {
    const f = u.followUpStatus.followUp;
    openDialog(opener, {
      title: 'Undo follow-up?',
      intro: [h('p', { text: `This removes the ${CHANNEL[f.channel] || f.channel} follow-up recorded ${when(f.sentAt)} by ${f.actorName}. Use it only for a record made by mistake. ${nameOf(u)} becomes available for a follow-up again.` })],
      confirmLabel: 'Remove follow-up record',
      danger: true,
      busyLabel: 'Removing…',
      onConfirm: async () => {
        await request('DELETE', userPath(u, ''));
        toast('Follow-up record removed.');
        reload();
      }
    });
  }

  // ── CSV export of the current filter ─────────────────────────────────

  async function exportCsv() {
    const filter = filterEl.value in FILTER_LABELS ? filterEl.value : 'all';
    const label = exportBtn.textContent;
    exportBtn.disabled = true;
    exportBtn.textContent = 'Exporting…';
    try {
      const res = await request('GET', `${API}.csv?filter=${encodeURIComponent(filter)}`, undefined, { blob: true });
      const blob = await res.blob();
      const match = /filename="([^"]+)"/.exec(res.headers.get('Content-Disposition') || '');
      const a = h('a', { href: URL.createObjectURL(blob), download: match ? match[1] : `aceiiit-users-${filter}.csv` });
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(a.href), 1000);
    } catch (e) {
      if (!(e instanceof SessionEnded)) toast(e.message, true);
    } finally {
      exportBtn.disabled = false;
      exportBtn.textContent = label;
    }
  }

  // ── Wiring ────────────────────────────────────────────────────────────

  // The filter change is wired in js/admin.js (renderUsers), which calls reload().
  if (exportBtn) exportBtn.addEventListener('click', exportCsv);

  // admin.js clears the table on logout; forget the loaded state so the next sign-in
  // shows "Loading" again, and close any open dialog.
  const authScreen = document.getElementById('auth-screen');
  if (authScreen && 'MutationObserver' in window) {
    new MutationObserver(() => {
      if (authScreen.style.display !== 'none') {
        loaded = false;
        if (summaryEl) summaryEl.textContent = '';
        if (dialog.open) dialog.close();
      }
    }).observe(authScreen, { attributes: true, attributeFilter: ['style'] });
  }

  window.AdminUsersFollowUp = { reload };
})();
