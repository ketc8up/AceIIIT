// Admin panel. Loaded as an external file so the page can run under a strict
// Content-Security-Policy (script-src 'self'): no inline script or handler runs.
'use strict';

    let token = '';
    let allPayments = [];
    let allUsers = [];
    let allLogs = [];
    let allCoupons = [];

    // The session token lives in sessionStorage (per tab, gone when the tab closes),
    // never localStorage. Older builds kept it in localStorage: remove that copy.
    const TOKEN_KEY = 'adminToken';
    localStorage.removeItem(TOKEN_KEY);

    // Sign out after 15 minutes without any interaction.
    const IDLE_LIMIT_MS = 15 * 60 * 1000;
    let idleTimer = null;
    function resetIdleTimer() {
      if (!token) return;
      clearTimeout(idleTimer);
      idleTimer = setTimeout(() => logout('Signed out after 15 minutes of inactivity.'), IDLE_LIMIT_MS);
    }
    ['click', 'keydown', 'scroll', 'touchstart'].forEach(evt =>
      document.addEventListener(evt, resetIdleTimer, { passive: true }));

    let dashboardAbort = null;


    function showLoginError(message) {
      const el = document.getElementById('login-error');
      el.textContent = message || '';
      el.hidden = !message;
    }

    async function login() {
      const btn = document.querySelector('#auth-screen .btn');
      const originalText = btn.innerText;
      btn.innerText = "Signing In...";
      btn.disabled = true;
      showLoginError('');

      try {
        const res = await fetch('/api/auth/admin', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            email: document.getElementById('admin-email').value,
            password: document.getElementById('admin-password').value,
            totp: document.getElementById('admin-totp').value.trim()
          })
        });

        if (!res.ok) {
          const err = await res.json().catch(() => ({}));
          throw new Error(err.error || "Login failed");
        }

        const data = await res.json();
        token = data.token;
        sessionStorage.setItem(TOKEN_KEY, token);
        document.getElementById('admin-password').value = '';
        document.getElementById('admin-totp').value = '';
        document.getElementById('auth-screen').style.display = 'none';
        resetIdleTimer();

        // Fetch all data, and go back to the tab in the address (if any)
        loadDashboardData();
        restoreTab();
      } catch(e) {
        showLoginError(e.message);
      } finally {
        btn.innerText = originalText;
        btn.disabled = false;
      }
    }

    function logout(message) {
      token = '';
      clearTimeout(idleTimer);
      sessionStorage.removeItem(TOKEN_KEY);
      allPayments = []; allUsers = []; allLogs = []; allCoupons = [];
      // Clear rendered student data so nothing stays visible behind the login screen.
      ['payments-tbody', 'users-tbody', 'coupons-tbody', 'activity-tbody'].forEach(id => {
        const el = document.getElementById(id);
        if (el) el.textContent = '';
      });
      document.getElementById('auth-screen').style.display = 'flex';
      document.getElementById('admin-password').value = '';
      document.getElementById('admin-totp').value = '';
      showLoginError(typeof message === 'string' ? message : '');
    }

    function toggleMobileNav() {
      const open = document.getElementById('sidebar-nav').classList.toggle('nav-open');
      document.querySelector('.mobile-menu-btn').setAttribute('aria-expanded', String(open));
    }

    // Static page controls (were inline on*= attributes, which the CSP forbids).
    document.getElementById('login-form').addEventListener('submit', e => { e.preventDefault(); login(); });
    document.getElementById('mobile-menu-btn').addEventListener('click', toggleMobileNav);
    document.getElementById('logout-btn').addEventListener('click', () => logout());
    document.getElementById('payment-filter').addEventListener('change', () => renderPayments());
    document.getElementById('user-filter').addEventListener('change', () => renderUsers());
    document.getElementById('create-coupon-form').addEventListener('submit', e => createCoupon(e));
    document.getElementById('drawer-close').addEventListener('click', () => closeReceiptDrawer());
    document.querySelectorAll('.nav-item[data-tab]').forEach(el =>
      el.addEventListener('click', () => switchTab(el.dataset.tab, el)));

    function switchTab(tabId, el) {
      document.querySelectorAll('.nav-item').forEach(n => n.classList.remove('active'));
      el.classList.add('active');
      document.querySelectorAll('.view-section').forEach(s => s.classList.remove('active'));
      document.getElementById('view-' + tabId).classList.add('active');
      document.getElementById('sidebar-nav').classList.remove('nav-open');
      document.querySelector('.mobile-menu-btn').setAttribute('aria-expanded', 'false');
      // The open tab is kept in the address (#users, #pyq/...) so a refresh comes back to it.
      // A tab may add more after a "/" (the PYQ Builder keeps the paper and question there).
      if (location.hash.slice(1).split('/')[0] !== tabId) history.replaceState(null, '', '#' + tabId);
    }

    // Reopen the tab named in the address. A click, so other scripts that hook the
    // same tab (the PYQ Builder) restore their own place too.
    function restoreTab() {
      const tabId = location.hash.slice(1).split('/')[0];
      if (!tabId) return;
      const el = Array.from(document.querySelectorAll('.nav-item[data-tab]')).find(n => n.dataset.tab === tabId);
      if (el) el.click();
    }

    // One request loads the whole dashboard (/api/admin/dashboard). A newer load aborts an
    // older one still in flight, so quick successive actions never render stale data.
    let dashboardLoaded = false;

    function setLoading(on) {
      document.body.classList.toggle('is-loading', on);
      if (on && !dashboardLoaded) {
        ['stat-pending', 'stat-total', 'stat-revenue', 'stat-users'].forEach(id => {
          document.getElementById(id).textContent = '…';
        });
        document.getElementById('payments-tbody').innerHTML =
          '<tr><td colspan="7" class="table-loading">Loading payments…</td></tr>';
      }
    }

    async function loadDashboardData() {
      if (dashboardAbort) dashboardAbort.abort();
      const controller = new AbortController();
      dashboardAbort = controller;
      setLoading(true);
      try {
        const res = await fetch('/api/admin/dashboard', {
          headers: { 'Authorization': `Bearer ${token}` },
          signal: controller.signal
        });
        // Expired or invalid session: return to the login screen
        if (res.status === 401 || res.status === 403) { logout('Your session has ended. Please sign in again.'); return; }
        if (!res.ok) throw new Error(`Dashboard failed to load (${res.status})`);
        const data = await res.json();
        if (controller !== dashboardAbort) return;

        allPayments = data.payments || [];
        allUsers = data.users || [];
        allCoupons = data.coupons || [];
        allLogs = data.auditLogs || [];

        const restrictionSelect = document.getElementById('coupon-restriction');
        const keep = restrictionSelect.value;
        restrictionSelect.innerHTML = '<option value="">No Course Restriction (Applies to all)</option>';
        (data.products || []).forEach(p => {
          const option = document.createElement('option');
          option.value = p.id;
          option.textContent = p.name + ' (' + p.id + ')';
          restrictionSelect.appendChild(option);
        });
        restrictionSelect.value = keep;

        dashboardLoaded = true;
        updateStats(data.stats || {});
        renderPayments();
        renderUsers();
        renderLogs();
        renderCoupons();
        if (data.paymentSettings) renderPaymentSettings(data.paymentSettings);
      } catch (e) {
        if (e.name === 'AbortError') return;
        console.error(e);
        if (!dashboardLoaded) {
          document.getElementById('payments-tbody').innerHTML =
            '<tr><td colspan="7" class="table-loading">Could not load the dashboard. Check your connection and refresh.</td></tr>';
        }
      } finally {
        if (controller === dashboardAbort) {
          dashboardAbort = null;
          setLoading(false);
        }
      }
    }

    // Totals come from the server (database counts), so they stay right even when the
    // lists below are capped to the newest rows.
    function updateStats(stats) {
      document.getElementById('stat-total').innerText = stats.totalPayments ?? allPayments.length;
      document.getElementById('stat-pending').innerText = stats.pending ?? 0;
      document.getElementById('stat-revenue').innerText = '₹' + Number(stats.verifiedRevenue ?? 0).toLocaleString('en-IN');
      document.getElementById('stat-users').innerText = stats.students ?? 0;
    }

    // Every value from the API is untrusted (student names, UTRs, receipt paths), so
    // it is escaped before going into innerHTML, and row actions read their ids from
    // data-* attributes instead of inline onclick strings.
    function esc(value) {
      return String(value ?? '').replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[ch]);
    }

    function fmtDateTime(value) {
      return new Date(value).toLocaleString('en-IN', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' });
    }

    const STATUS_BADGE = {
      PENDING_VERIFICATION: 'badge-pending',
      VERIFIED: 'badge-verified',
      REJECTED: 'badge-rejected',
      CANCELLED: 'badge-cancelled'
    };

    function renderPayments() {
      const filter = document.getElementById('payment-filter').value;
      const tbody = document.getElementById('payments-tbody');

      // Students with more than one payment awaiting review (usually a retried checkout).
      const pendingByUser = {};
      allPayments.forEach(p => {
        if (p.status === 'PENDING_VERIFICATION' && p.order) {
          pendingByUser[p.order.userId] = (pendingByUser[p.order.userId] || 0) + 1;
        }
      });

      const filtered = filter === 'ALL' ? allPayments : allPayments.filter(p => p.status === filter);
      tbody.innerHTML = filtered.map(p => {
        const user = p.order && p.order.user;
        const studentName = user ? `${user.firstName} ${user.lastName}` : 'Unknown';
        const pendingCount = p.status === 'PENDING_VERIFICATION' && p.order ? pendingByUser[p.order.userId] : 0;
        const dupBadge = pendingCount > 1
          ? `<span class="badge badge-pending dup-badge" title="This student has ${pendingCount} payments awaiting review">×${pendingCount} pending</span>`
          : '';
        const orderNo = p.order && p.order.orderNumber ? p.order.orderNumber : `${p.orderId.substring(0, 8)}…`;

        const actions = [];
        if (p.receiptReference) {
          actions.push(`<button class="btn-sm btn-view" data-action="receipt" data-ref="${esc(p.receiptReference)}">Receipt</button>`);
        }
        if (p.status === 'PENDING_VERIFICATION' || p.status === 'REJECTED') {
          actions.push(`<button class="btn-sm btn-approve" data-action="approve" data-id="${esc(p.id)}">${p.status === 'REJECTED' ? 'Re-verify' : 'Approve'}</button>`);
        }
        if (p.status === 'PENDING_VERIFICATION' || p.status === 'VERIFIED') {
          actions.push(`<button class="btn-sm btn-reject" data-action="reject" data-id="${esc(p.id)}">${p.status === 'VERIFIED' ? 'Revoke' : 'Reject'}</button>`);
        }
        if (p.status === 'PENDING_VERIFICATION') {
          actions.push(`<button class="btn-sm btn-muted" data-action="cancel" data-id="${esc(p.id)}">Delete</button>`);
        }
        if (p.status === 'CANCELLED') {
          actions.push(`<button class="btn-sm btn-restore" data-action="restore" data-id="${esc(p.id)}">Restore</button>`);
        }

        return `<tr>
          <td class="mono" title="${esc(p.orderId)}">${esc(orderNo)}</td>
          <td>${esc(studentName)}${dupBadge}</td>
          <td style="font-weight:600;">₹${esc(p.amount)}</td>
          <td class="mono">${esc(p.utr || '-')}</td>
          <td><span class="badge ${STATUS_BADGE[p.status] || 'badge-cancelled'}">${esc(p.status.replace(/_/g, ' '))}</span></td>
          <td style="color:var(--text-muted);">${esc(fmtDateTime(p.createdAt))}</td>
          <td class="actions-cell"><div class="action-group">${actions.join('')}</div></td>
        </tr>`;
      }).join('');
    }

    // The Users tab (status per student, filters, follow-ups, CSV) is drawn by
    // js/admin-users-followup.js from /api/admin/users/status. This plain list from the
    // dashboard data is only the fallback if that script did not load.
    function renderUsers() {
      if (window.AdminUsersFollowUp) { window.AdminUsersFollowUp.reload(); return; }
      const filter = document.getElementById('user-filter').value;
      const tbody = document.getElementById('users-tbody');
      const filtered = allUsers.filter(u =>
        filter === 'deleted' ? u.deletedAt :
        filter === 'admin' ? u.role === 'ADMIN' :
        filter === 'all' ? true : u.role === 'STUDENT');
      tbody.innerHTML = filtered.map(u => {
        const actions = [];
        if (!u.deletedAt && u.role !== 'ADMIN') {
          actions.push(`<button class="btn-sm btn-reject" data-action="delete-user" data-id="${esc(u.id)}">Delete</button>`);
        }
        if (u.deletedAt) {
          actions.push(`<button class="btn-sm btn-restore" data-action="restore-user" data-id="${esc(u.id)}">Restore</button>`);
        }
        return `<tr${u.deletedAt ? ' style="opacity:0.5;"' : ''}>
          <td style="font-weight:600;">${esc(u.firstName)} ${esc(u.lastName)}</td>
          <td>${esc(u.email)}</td>
          <td>${esc(u.phone || '-')}</td>
          <td>
            <span class="badge ${u.role === 'ADMIN' ? 'badge-verified' : 'badge-pending'}">${esc(u.role)}</span>
            ${u.deletedAt ? '<span class="badge badge-rejected" style="margin-left:5px;">DELETED</span>' : ''}
          </td>
          <td>-</td>
          <td style="color:var(--text-muted);">${esc(new Date(u.createdAt).toLocaleDateString('en-IN'))}</td>
          <td class="actions-cell"><div class="action-group">${actions.join('')}</div></td>
        </tr>`;
      }).join('');
    }

    // "3 / 10 used · 1 per student · until 31/12/2026", or "2 used" when unlimited.
    function couponLimitsText(c) {
      const used = c._count && typeof c._count.redemptions === 'number' ? c._count.redemptions : null;
      const parts = [];
      if (c.usageLimit != null) parts.push(`${used == null ? '?' : used} / ${c.usageLimit} used`);
      else if (used != null) parts.push(`${used} used`);
      if (c.perUserLimit != null) parts.push(`${c.perUserLimit} per student`);
      if (c.endDate) parts.push(`until ${new Date(c.endDate).toLocaleDateString('en-IN', { timeZone: 'Asia/Kolkata' })}`);
      return parts.join(' · ') || 'None';
    }

    function renderCoupons() {
      const tbody = document.getElementById('coupons-tbody');
      tbody.innerHTML = allCoupons.map(c => {
        const discountText = c.discountType === 'PERCENTAGE' ? `${c.discountValue}%` : `₹${c.discountValue}`;
        const active = c.status === 'ACTIVE';
        return `<tr${active ? '' : ' style="opacity:0.6;"'}>
          <td style="font-weight:700;">${esc(c.code)}</td>
          <td>${esc(discountText)}</td>
          <td class="mono">${esc(c.productRestriction || 'None')}</td>
          <td>${esc(couponLimitsText(c))}</td>
          <td><span class="badge ${active ? 'badge-verified' : 'badge-cancelled'}">${esc(c.status)}</span></td>
          <td style="color:var(--text-muted);">${esc(new Date(c.createdAt).toLocaleDateString('en-IN'))}</td>
          <td class="actions-cell"><div class="action-group">${active ? `<button class="btn-sm btn-reject" data-action="delete-coupon" data-id="${esc(c.id)}">Delete</button>` : ''}</div></td>
        </tr>`;
      }).join('');
    }

    async function createCoupon(e) {
      e.preventDefault();
      const btn = document.getElementById('create-coupon-btn');
      btn.innerText = "Creating...";
      btn.disabled = true;

      try {
        const payload = {
          code: document.getElementById('coupon-code').value,
          discountType: document.getElementById('coupon-type').value,
          discountValue: document.getElementById('coupon-value').value,
          productRestriction: document.getElementById('coupon-restriction').value,
          // Optional; empty means no limit / no end date.
          usageLimit: document.getElementById('coupon-usage-limit').value,
          perUserLimit: document.getElementById('coupon-per-user-limit').value,
          endDate: document.getElementById('coupon-end-date').value
        };

        const res = await fetch('/api/admin/coupons', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${token}` },
          body: JSON.stringify(payload)
        });

        if (!res.ok) {
          const err = await res.json().catch(() => ({}));
          throw new Error(err.error || "Failed to create coupon");
        }

        document.getElementById('create-coupon-form').reset();
        await loadDashboardData();
      } catch (err) {
        alert(err.message);
      } finally {
        btn.innerText = "Create Coupon";
        btn.disabled = false;
      }
    }

    function renderLogs() {
      const tbody = document.getElementById('activity-tbody');
      tbody.innerHTML = allLogs.map(l => {
        const actor = l.actor ? l.actor.firstName : 'System';
        return `<div class="activity-item">
          <div class="avatar" style="width:36px; height:36px;">${esc(String(actor).substring(0, 2).toUpperCase())}</div>
          <div>
            <div class="activity-text"><span>${esc(actor)}</span> performed action: <b>${esc(l.action)}</b>${l.rejectionReason ? ` — ${esc(l.rejectionReason)}` : ''}</div>
            <div class="activity-time">${esc(fmtDateTime(l.createdAt))} | Order/Payment ID: ${esc(l.orderId || l.paymentId || 'N/A')}</div>
          </div>
        </div>`;
      }).join('');
    }

    // Runs one admin POST, showing the server's own error message on failure
    // (e.g. "Only pending or rejected payments can be approved").
    async function adminAction(btn, busyLabel, url, body) {
      const originalText = btn.innerText;
      btn.innerText = busyLabel;
      btn.disabled = true;
      try {
        const res = await fetch(url, {
          method: 'POST',
          headers: body
            ? { 'Authorization': `Bearer ${token}`, 'Content-Type': 'application/json' }
            : { 'Authorization': `Bearer ${token}` },
          body: body ? JSON.stringify(body) : undefined
        });
        if (res.status === 401) { logout(); return null; }
        const data = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(data.error || `Request failed (${res.status})`);
        await loadDashboardData();
        return data;
      } catch (err) {
        alert(err.message);
        btn.innerText = originalText;
        btn.disabled = false;
        return null;
      }
    }

    function approvePayment(id, btn) {
      if (!confirm("Approve payment? This will grant the student access.")) return;
      adminAction(btn, 'Verifying...', `/api/admin/payments/${encodeURIComponent(id)}/verify`);
    }

    function rejectPayment(id, btn) {
      const reason = (prompt("Enter rejection reason (sent to the student):") || '').trim();
      if (!reason) return;
      adminAction(btn, 'Rejecting...', `/api/admin/payments/${encodeURIComponent(id)}/reject`, { reason });
    }

    function cancelPayment(id, btn) {
      if (!confirm("Delete this payment registration? It can be restored later.")) return;
      adminAction(btn, 'Deleting...', `/api/admin/payments/${encodeURIComponent(id)}/cancel`);
    }

    function restorePayment(id, btn) {
      adminAction(btn, 'Restoring...', `/api/admin/payments/${encodeURIComponent(id)}/restore`);
    }

    function deleteUser(id, btn) {
      if (!confirm("Delete this user? Their email is freed for a new registration; the account can be restored later.")) return;
      adminAction(btn, 'Deleting...', `/api/admin/users/${encodeURIComponent(id)}/delete`);
    }

    function restoreUser(id, btn) {
      adminAction(btn, 'Restoring...', `/api/admin/users/${encodeURIComponent(id)}/restore`);
    }

    async function deleteCoupon(id, btn) {
      if (!confirm("Delete this coupon?")) return;
      const result = await adminAction(btn, 'Deleting...', `/api/admin/coupons/${encodeURIComponent(id)}/delete`);
      if (result && result.deactivated) {
        alert("This coupon has already been used, so it was deactivated instead of deleted. It no longer works at checkout.");
      }
    }

    const ROW_ACTIONS = {
      'receipt': btn => viewReceipt(btn.dataset.ref, btn),
      'approve': btn => approvePayment(btn.dataset.id, btn),
      'reject': btn => rejectPayment(btn.dataset.id, btn),
      'cancel': btn => cancelPayment(btn.dataset.id, btn),
      'restore': btn => restorePayment(btn.dataset.id, btn),
      'delete-user': btn => deleteUser(btn.dataset.id, btn),
      'restore-user': btn => restoreUser(btn.dataset.id, btn),
      'delete-coupon': btn => deleteCoupon(btn.dataset.id, btn)
    };

    document.addEventListener('click', function (e) {
      const btn = e.target.closest('button[data-action]');
      if (btn && !btn.disabled && ROW_ACTIONS[btn.dataset.action]) ROW_ACTIONS[btn.dataset.action](btn);
    });

    let currentBlobUrl = null;

    async function viewReceipt(ref, btn) {
      const originalText = btn.innerText;
      btn.innerText = "Loading...";
      btn.disabled = true;

      try {
        const res = await fetch(`/api/admin/receipts/view?ref=${encodeURIComponent(ref)}`, {
          headers: { 'Authorization': `Bearer ${token}` }
        });
        if (!res.ok) throw new Error("Failed to load receipt");
        
        const blob = await res.blob();
        if (currentBlobUrl) URL.revokeObjectURL(currentBlobUrl);
        currentBlobUrl = URL.createObjectURL(blob);
        
        document.getElementById('receipt-img').src = currentBlobUrl;
        document.getElementById('receipt-drawer').classList.add('open');
      } catch (e) {
        alert("Error loading receipt securely.");
      } finally {
        btn.innerText = originalText;
        btn.disabled = false;
      }
    }

    function closeReceiptDrawer() {
      document.getElementById('receipt-drawer').classList.remove('open');
      setTimeout(() => {
        if (currentBlobUrl) {
          URL.revokeObjectURL(currentBlobUrl);
          currentBlobUrl = null;
          document.getElementById('receipt-img').src = '';
        }
      }, 300);
    }

    // ── PAYMENT UPI SETTINGS ───────────────────────────────────────────────
    // Same rules as the server (routes.ts paymentSettingsSchema).
    const UPI_ID_RE = /^[a-zA-Z0-9][a-zA-Z0-9._-]{1,99}@[a-zA-Z][a-zA-Z0-9]{1,63}$/;
    const PAYEE_RE = /^[A-Za-z0-9][A-Za-z0-9 .&'-]{1,49}$/;

    // QR drawn in the browser (js/vendor/qrcode.js): the UPI ID is never sent to a
    // third-party QR service.
    function renderUpiQr(el, upiId, payeeName) {
      el.textContent = '';
      if (!UPI_ID_RE.test(upiId) || !PAYEE_RE.test(payeeName)) return;
      const qr = qrcode(0, 'M');
      qr.addData(`upi://pay?pa=${encodeURIComponent(upiId).replace(/%40/g, '@')}&pn=${encodeURIComponent(payeeName)}&cu=INR`);
      qr.make();
      const img = document.createElement('img');
      img.src = qr.createDataURL(4, 2);
      img.alt = `UPI QR for ${upiId}`;
      el.appendChild(img);
    }

    function showUpiError(message) {
      const el = document.getElementById('upi-error');
      el.textContent = message || '';
      el.hidden = !message;
    }

    function renderPaymentSettings(s) {
      document.getElementById('upi-current-id').textContent = s.upiId;
      document.getElementById('upi-current-meta').textContent =
        `Payee name: ${s.payeeName}` + (s.updatedAt ? ` · last changed ${fmtDateTime(s.updatedAt)}` : ' · built-in default');
      renderUpiQr(document.getElementById('upi-current-qr'), s.upiId, s.payeeName);
      const payeeInput = document.getElementById('upi-payee');
      if (!payeeInput.value) payeeInput.value = s.payeeName;
    }

    function updateUpiPreview() {
      renderUpiQr(
        document.getElementById('upi-new-qr'),
        document.getElementById('upi-id').value.trim(),
        document.getElementById('upi-payee').value.trim()
      );
    }
    document.getElementById('upi-id').addEventListener('input', updateUpiPreview);
    document.getElementById('upi-payee').addEventListener('input', updateUpiPreview);

    document.getElementById('upi-form').addEventListener('submit', async e => {
      e.preventDefault();
      showUpiError('');
      const upiId = document.getElementById('upi-id').value.trim();
      const payeeName = document.getElementById('upi-payee').value.trim();
      if (!UPI_ID_RE.test(upiId)) { showUpiError('Enter a valid UPI ID, like name@okaxis'); return; }
      if (!PAYEE_RE.test(payeeName)) { showUpiError("Payee name: 2-50 letters, numbers, spaces or . & ' -"); return; }
      const current = document.getElementById('upi-current-id').textContent;
      if (!confirm(`Change the checkout UPI ID from ${current} to ${upiId}?\n\nAll new payments will go to ${upiId}.`)) return;

      const btn = document.getElementById('upi-save-btn');
      btn.disabled = true;
      btn.innerText = 'Saving...';
      try {
        const res = await fetch('/api/admin/settings/payment', {
          method: 'POST',
          headers: { 'Authorization': `Bearer ${token}`, 'Content-Type': 'application/json' },
          body: JSON.stringify({
            upiId,
            payeeName,
            password: document.getElementById('upi-password').value,
            totp: document.getElementById('upi-totp').value.trim()
          })
        });
        const data = await res.json().catch(() => ({}));
        // 401 here means the password or 2FA code was wrong (the session itself is
        // checked first and would fail on the next load), so stay on the page.
        if (!res.ok) throw new Error(data.error || `Save failed (${res.status})`);
        document.getElementById('upi-form').reset();
        document.getElementById('upi-new-qr').textContent = '';
        await loadDashboardData();
        alert(`Saved. Checkout now pays to ${data.upiId}.`);
      } catch (err) {
        showUpiError(err.message);
      } finally {
        document.getElementById('upi-password').value = '';
        document.getElementById('upi-totp').value = '';
        btn.disabled = false;
        btn.innerText = 'Save UPI ID';
      }
    });

    // Auto-login on refresh (same tab only). This must stay at the very end of the file:
    // loadDashboardData() reads `let` variables declared above (dashboardAbort,
    // dashboardLoaded, ...), and reading a `let` before its line has run throws, which
    // used to send every refresh to logout().
    const storedToken = sessionStorage.getItem(TOKEN_KEY);
    if (storedToken) {
      token = storedToken;
      document.getElementById('auth-screen').style.display = 'none';
      resetIdleTimer();
      loadDashboardData().catch(() => logout());
      // After every admin script has run, so their tab handlers are in place.
      if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', restoreTab);
      else restoreTab();
    }
