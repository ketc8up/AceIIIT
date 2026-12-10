/* AceIIIT PYQ Practice (www.aceiiit.in/pyq): exam, result, practice and "My attempts".
   Runs entirely in the browser from the page's #pyq-data JSON (docs/pyq/CONTRACT.md).
   Exam and result screens are a port of the AceIIIT mock portal's (see js/pyq/SOURCE.md).
   Paper text is rendered with textContent only. Nothing is sent anywhere. */
(function () {
  'use strict';

  var P = 'aceiiit.pyq.v1.';
  var MAX_ATTEMPTS = 50;
  var QUIET_MS = 7 * 864e5;
  var LETTERS = 'ABCDEF';
  var STATES = ['answered', 'not-answered', 'not-visited', 'marked', 'answered-marked'];
  var STATE_LABEL = {
    'answered': 'Answered',
    'not-answered': 'Not Answered',
    'not-visited': 'Not Visited',
    'marked': 'Marked for Review',
    'answered-marked': 'Answered & Marked for Review'
  };
  var PARTS = [['hint', 'Hint'], ['approach', 'Approach'], ['explanation', 'Solution'], ['trap', 'Common trap'], ['fasterMethod', 'Faster method']];
  var CONF = [['sure', 'Sure'], ['half', '50-50'], ['guess', 'Guess']];

  var paper = null, secs = [], qs = [], qById = {}, bySec = {}, preview = false;
  var app = null, ov = null, pw = null, scr = null, mode = '', pushed = false, opener = null, stack = [];
  var run = null, qStart = 0, timer = 0, busy = false, lastSave = 0, mem = {};
  var pr = null, prSel = null, prConf = '', prFrom = null, prMistakes = null;

  /* ---------- storage (localStorage only; preview pages keep everything in memory) ---------- */
  function lsGet(k) {
    try {
      var v = preview ? mem[k] : localStorage.getItem(P + k);
      return v == null ? null : JSON.parse(v);
    } catch (e) { return null; }
  }
  function lsSet(k, v) {
    var s = v == null ? null : JSON.stringify(v);
    if (preview) { mem[k] = s; return; }
    try {
      if (s == null) localStorage.removeItem(P + k); else localStorage.setItem(P + k, s);
    } catch (e) { /* storage blocked or full: the session still works in memory */ }
  }
  function attempts() {
    var a = lsGet('attempts');
    return Array.isArray(a) ? a.filter(function (x) { return x && x.slug && x.finishedAt; }) : [];
  }
  function mine() {
    return attempts().filter(function (a) { return a.slug === paper.slug; })
      .sort(function (a, b) { return Date.parse(a.finishedAt) - Date.parse(b.finishedAt); });
  }
  function idOf(a) { return String(Date.parse(a.finishedAt)); }

  /* ---------- DOM helpers (no innerHTML anywhere) ---------- */
  function h(tag, a, kids) {
    var el = document.createElement(tag);
    if (a) Object.keys(a).forEach(function (k) {
      var v = a[k];
      if (v == null || v === false) return;
      if (k === 'class') el.className = v;
      else if (k === 'lines') lines(el, v);
      else if (k === 'css') Object.keys(v).forEach(function (p) { el.style.setProperty(p, v[p]); });
      else if (k.indexOf('on') === 0) el.addEventListener(k.slice(2), v);
      else if (k === 'checked' || k === 'disabled' || k === 'hidden' || k === 'value') el[k] = v;
      else el.setAttribute(k, v === true ? '' : v);
    });
    return add(el, kids);
  }
  function add(el, kids) {
    [].concat(kids == null ? [] : kids).forEach(function (c) {
      if (Array.isArray(c)) add(el, c);
      else if (c != null && c !== false && c !== '') el.appendChild(typeof c === 'object' ? c : document.createTextNode(String(c)));
    });
    return el;
  }
  // Portal reflowHardBreaks: a line break stays only after sentence punctuation, before a list
  // marker, around aligned text or blank lines; other wrapped lines join with a space.
  var KEEP_AFTER = /(?:[.?!:;]|\\\\)\s*$/;
  var KEEP_BEFORE = /^\s*(?:\(\s*(?:[a-z]|[ivx]{1,4}|\d{1,2})\s*\)|(?:[a-z]|[ivx]{1,4}|\d{1,2})[.)](?:\s|$)|[•\-*–—=⇒→∴]|(?:statement|assertion|reason|column|list|step|case|note)\b)/i;
  var ALIGNED = /\t| {3,}\S/;
  // PYQ exception to the portal's reflow: a break next to a formula line stays, so constraints and
  // equations keep one per line. A formula line has a relation sign, or is short maths with few words.
  // A line with inline LaTeX ($…$, \(…\)) is a formula line when it is mostly maths: at most one
  // word outside the maths and no more prose than maths. "Let $f(x)=x^2$ for all real" is prose.
  var INLINE_MATH = /\\\([\s\S]*?\\\)|\$(?:\\[\s\S]|[^\\$])+\$/g;
  function formula(line) {
    var t = line.trim();
    if (!t) return false;
    var src = t.replace(/\\\$/g, '\uE001'), prose = src.replace(INLINE_MATH, '');
    if (prose !== src) {
      prose = prose.replace(/\s+/g, '');
      return (prose.match(/[A-Za-z]{3,}/g) || []).length <= 1 && prose.length * 2 <= src.replace(/\s+/g, '').length;
    }
    if (/[≥≤=<>≠≈→]/.test(t)) return true;
    return t.length <= 40 && /\d/.test(t) && /[+\-*/^×÷√()]/.test(t) && (t.match(/[A-Za-z]{3,}/g) || []).length <= 1;
  }
  function reflow(value) {
    var text = String(value || '').replace(/\r\n?/g, '\n');
    if (text.indexOf('\n') === -1) return text;
    var blocks = [];
    var masked = text.replace(/\$\$[\s\S]*?\$\$|\\\[[\s\S]*?\\\]|\\begin\{([a-zA-Z*]+)\}[\s\S]*?\\end\{\1\}/g, function (m) {
      blocks.push(m);
      return '\uE000' + (blocks.length - 1) + '\uE000';
    });
    var ls = masked.split('\n'), out = ls[0];
    for (var i = 1; i < ls.length; i++) {
      var prev = ls[i - 1], line = ls[i];
      var keep = !prev.trim() || !line.trim() || KEEP_AFTER.test(prev) || KEEP_BEFORE.test(line) ||
        ALIGNED.test(prev) || ALIGNED.test(line) || formula(prev) || formula(line) || /\uE000\s*$/.test(prev) || /^\s*\uE000/.test(line);
      out = keep ? out + '\n' + line : out.replace(/[ \t]+$/, '') + ' ' + line.replace(/^\s+/, '');
    }
    return out.replace(/\uE000(\d+)\uE000/g, function (m, n) { return blocks[Number(n)]; });
  }
  // One text node with the newlines kept, as the portal's formatRichText (.rich-text is
  // white-space: pre-wrap), so a display block typed over several lines ($$…$$, \[…\],
  // \begin{align}…) reaches KaTeX auto-render whole. Then the maths is typeset in place.
  function lines(el, s) {
    el.appendChild(document.createTextNode(reflow(s)));
    math(el);
    return el;
  }
  // Portal renderLatexInElement: KaTeX auto-render with the portal's delimiters and options.
  // Paper text only ever reaches the DOM as text nodes; auto-render swaps the maths in those
  // nodes for KaTeX's own markup (trust is off, so \href, \url and \html* stay disabled).
  // An escaped \$ is a literal dollar: it is swapped for a placeholder so it cannot open or
  // close maths, put back as \$ inside maths (KaTeX prints $) and as $ in plain text.
  // Without KaTeX (script blocked or still loading) the text stays as typed, source and all;
  // the portal's retry (every 100 ms, 20 tries) then typesets it once KaTeX arrives. No CDN.
  var MATH_OPTS = {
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
    preProcess: function (m) { return m.replace(/\uE001/g, '\\$'); }
  };
  var mathWait = [], mathTries = 0;
  function textNodes(el, fn) {
    var w = document.createTreeWalker(el, NodeFilter.SHOW_TEXT), n, all = [];
    while ((n = w.nextNode())) all.push(n);
    all.forEach(fn);
  }
  function typeset(el) {
    if (!/[$\\]/.test(el.textContent)) return;
    textNodes(el, function (n) { if (n.data.indexOf('\\$') >= 0) n.data = n.data.replace(/\\\$/g, '\uE001'); });
    try { window.renderMathInElement(el, MATH_OPTS); } catch (e) { /* keep the text as it is */ }
    textNodes(el, function (n) { if (n.data.indexOf('\uE001') >= 0) n.data = n.data.replace(/\uE001/g, '$'); });
  }
  function math(el) {
    if (window.renderMathInElement) return typeset(el);
    if (mathTries >= 20 || !/[$\\]/.test(el.textContent)) return;
    if (mathWait.push(el) > 1) return;
    (function retry() {
      mathTries++;
      if (!window.renderMathInElement) {
        if (mathTries < 20) setTimeout(retry, 100); else mathWait = [];
        return;
      }
      mathWait.splice(0).forEach(function (x) { if (x.isConnected) typeset(x); });
    })();
  }
  // cls is the full class list: "button button-primary" in the overlay (portal), "btn btn-secondary" on the page.
  function btn(label, cls, fn, a) {
    a = a || {};
    a.type = 'button';
    a.class = cls;
    a.onclick = fn;
    return h('button', a, label);
  }
  function brand() {
    return h('div', { class: 'brand-mark' }, [h('img', { src: '/assets/favicon-round.svg', alt: 'AceIIIT Logo', class: 'brand-logo' }), ' AceIIIT']);
  }
  function label(t) { return h('p', { class: 'section-label' }, t); }
  function stage(i) { return { 'animation-delay': (i * 100) + 'ms' }; }
  function signupHref(moment) {
    var s = paper && paper.links.signup;
    return s ? s + (s.indexOf('?') < 0 ? '?' : '&') + 'utm_content=' + moment : '';
  }
  function signupLink(moment, text, cls) {
    var href = signupHref(moment);
    return href ? h('a', { class: cls || '', href: href, target: '_blank', rel: 'noopener' }, text) : null;
  }
  function figs(q, cls) {
    if (!q.imageUrls.length) return null;
    return h('div', { class: cls || 'question-figure-stack' }, q.imageUrls.map(function (u, i) {
      var alt = 'Figure ' + (i + 1) + ' for question ' + q.number;
      // Shown fitted to the screen; a click opens it at full size.
      var btn = h('button', { type: 'button', class: 'question-figure-button', 'aria-label': alt + ': open full size' }, [
        h('img', { class: 'question-figure', src: u, alt: alt, loading: 'lazy' }),
        h('span', { class: 'question-figure-hint', 'aria-hidden': 'true' }, 'Enlarge')
      ]);
      btn.addEventListener('click', function () { zoomFigure(u, alt, btn); });
      return btn;
    }));
  }
  // Full-size view of one figure. Inside .pyq-portal so it shows in full screen and keeps
  // the watermark above it. Esc, the Close button or a click anywhere closes it.
  function zoomFigure(src, alt, opener) {
    var root = document.querySelector('.pyq-portal') || document.body;
    var close = h('button', { type: 'button', class: 'figure-zoom-close' }, 'Close');
    var box = h('div', { class: 'figure-zoom', role: 'dialog', 'aria-modal': 'true', 'aria-label': alt }, [
      h('img', { class: 'figure-zoom-img', src: src, alt: alt }), close
    ]);
    function done() {
      if (!box.parentNode) return;
      box.parentNode.removeChild(box);
      document.removeEventListener('keydown', onKey, true);
      if (opener && opener.isConnected) opener.focus();
    }
    function onKey(e) {
      if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); done(); }
      else if (e.key === 'Tab') { e.preventDefault(); close.focus(); }
    }
    box.addEventListener('click', done);
    document.addEventListener('keydown', onKey, true);
    root.appendChild(box);
    close.focus();
  }
  // The portal's dialog icons, drawn with createElementNS.
  var ICONS = {
    info: [['circle', { cx: 12, cy: 12, r: 9.25, fill: 'none', stroke: 'currentColor', 'stroke-width': 1.8 }], ['path', { d: 'M12 10.5v6', stroke: 'currentColor', 'stroke-width': 2, 'stroke-linecap': 'round' }], ['circle', { cx: 12, cy: 7.4, r: 1.25, fill: 'currentColor' }]],
    warning: [['path', { d: 'M12 3.6L2.9 19.4h18.2z', fill: 'none', stroke: 'currentColor', 'stroke-width': 1.8, 'stroke-linejoin': 'round' }], ['path', { d: 'M12 9.6v4.6', stroke: 'currentColor', 'stroke-width': 2, 'stroke-linecap': 'round' }], ['circle', { cx: 12, cy: 16.9, r: 1.2, fill: 'currentColor' }]]
  };
  function icon(tone) {
    var NS = 'http://www.w3.org/2000/svg', svg = document.createElementNS(NS, 'svg');
    [['viewBox', '0 0 24 24'], ['width', 22], ['height', 22], ['aria-hidden', 'true'], ['focusable', 'false']].forEach(function (p) { svg.setAttribute(p[0], p[1]); });
    ICONS[tone].forEach(function (s) {
      var el = document.createElementNS(NS, s[0]);
      Object.keys(s[1]).forEach(function (k) { el.setAttribute(k, s[1][k]); });
      svg.appendChild(el);
    });
    return svg;
  }
  /* ---------- formatting (ported from the portal's report helpers) ---------- */
  function round(v, d) { var f = Math.pow(10, d || 0); return Math.round(Number(v || 0) * f) / f; }
  function pad(n) { return (n < 10 ? '0' : '') + n; }
  function fmtTime(t) {
    t = Math.max(0, Math.floor(t));
    var hh = Math.floor(t / 3600), m = Math.floor(t % 3600 / 60);
    return (hh ? hh + ':' + pad(m) : pad(m)) + ':' + pad(t % 60);
  }
  function fmtMarks(v) { return String(round(v, 2)); }
  function fmtSigned(v) { var n = round(v, 2); return n > 0 ? '+' + n : n < 0 ? '−' + Math.abs(n) : '0'; }
  function fmtPct(v) { return round(v, 1) + '%'; }
  function fmtDur(t) {
    var s = Math.max(0, Math.round(Number(t || 0)));
    if (s < 60) return s + 's';
    var hh = Math.floor(s / 3600), m = Math.floor(s % 3600 / 60), sec = s % 60;
    if (hh) return hh + 'h' + (m ? ' ' + pad(m) + 'm' : '');
    return m + 'm' + (sec ? ' ' + sec + 's' : '');
  }
  function fmtDate(iso) {
    var d = new Date(iso), two = function (n) { return (n < 10 ? '0' : '') + n; };
    return isNaN(d) ? '' : two(d.getDate()) + '/' + two(d.getMonth() + 1) + '/' + d.getFullYear();
  }
  var MINOR = { and: 1, of: 1, the: 1, in: 1, on: 1, for: 1, to: 1, with: 1 };
  function topicName(name) {
    return String(name || 'General').trim().split(/\s+/).map(function (w, i) {
      if (/^\d+[a-z]$/i.test(w)) return w.toUpperCase();
      if (i > 0 && MINOR[w]) return w;
      return w.charAt(0).toUpperCase() + w.slice(1);
    }).join(' ');
  }
  function tone(acc) { return acc >= 70 ? 'is-strong' : acc >= 45 ? 'is-good' : acc >= 25 ? 'is-watch' : 'is-focus'; }
  function secName(k) { for (var i = 0; i < secs.length; i++) if (secs[i].key === k) return secs[i].name; return k; }
  function isLong(p) { p = String(p || '').trim(); return p.length > 600 || (p.match(/\n\s*\n/g) || []).length >= 2; }
  function paperSeconds() { return secs.reduce(function (t, s) { return t + s.minutes * 60; }, 0); }

  /* ---------- paper ---------- */
  function str(v) { return typeof v === 'string' ? v : v == null ? '' : String(v); }
  function sameOrigin(u) {
    try { return typeof u === 'string' && /^(https?:\/\/|\/(?!\/))/i.test(u) && new URL(u, location.href).origin === location.origin; } catch (e) { return false; }
  }
  function loadPaper(text) {
    var d = JSON.parse(text);
    if (!d || typeof d.slug !== 'string' || !d.slug || !Array.isArray(d.sections) || !Array.isArray(d.questions)) throw new Error('paper');
    var keys = {}, ids = {};
    var s = d.sections.filter(function (x) {
      if (!x || (x.key !== 'SUPR' && x.key !== 'REAP') || keys[x.key]) return false;
      return (keys[x.key] = true);
    }).map(function (x) {
      return { key: x.key, name: str(x.name) || x.key, minutes: Math.max(0, Number(x.minutes) || 0), order: Number(x.order) || 0 };
    }).sort(function (a, b) { return a.order - b.order; });
    var q = d.questions.filter(function (x) {
      if (!x || !x.id || ids[x.id] || !keys[x.section] || !Array.isArray(x.options)) return false;
      if (x.options.length < 2 || x.options.length > 6 || !Number.isInteger(x.answer) || x.answer < 0 || x.answer >= x.options.length) return false;
      return (ids[x.id] = true);
    }).map(function (x) {
      var o = {
        id: String(x.id), number: Number(x.number) || 0, section: x.section, topic: str(x.topic).trim() || 'General',
        difficulty: str(x.difficulty), recall: str(x.recall), prompt: str(x.prompt), passage: str(x.passage),
        imageUrls: (Array.isArray(x.imageUrls) ? x.imageUrls : []).filter(sameOrigin),
        options: x.options.map(str), answer: x.answer, marks: Number(x.marks) || 0, neg: -Math.abs(Number(x.negativeMarks) || 0)
      };
      PARTS.forEach(function (p) { o[p[0]] = str(x[p[0]]).trim(); });
      return o;
    });
    s = s.filter(function (sec) { return q.some(function (x) { return x.section === sec.key; }); });
    if (!s.length) throw new Error('empty');
    var l = d.links || {};
    paper = {
      id: str(d.id), slug: d.slug, title: str(d.title) || 'Previous year paper', version: str(d.version),
      memoryNote: str(d.memoryNote), untimed: s.some(function (x) { return !x.minutes; }),
      links: { signup: /^https?:\/\//i.test(str(l.signup)) ? str(l.signup) : '' }
    };
    preview = d.preview === true;
    secs = s;
    bySec = {};
    qById = {};
    s.forEach(function (sec) {
      bySec[sec.key] = q.filter(function (x) { return x.section === sec.key; }).sort(function (a, b) { return a.number - b.number; });
    });
    qs = [].concat.apply([], s.map(function (sec) { return bySec[sec.key]; }));
    qs.forEach(function (x) { qById[x.id] = x; });
  }
  function markingText(k) {
    var list = bySec[k], m = list[0].marks, n = list[0].neg;
    var same = list.every(function (x) { return x.marks === m && x.neg === n; });
    return same ? '+' + fmtMarks(m) + ' for a correct answer, ' + (n ? fmtMarks(n) : '0') + ' for a wrong answer, 0 if left blank'
      : 'marks vary by question; each wrong answer loses its negative marks, a blank scores 0';
  }
  function maxOf(list) { return list.reduce(function (t, x) { return t + x.marks; }, 0); }

  /* ---------- overlay, layers, focus ---------- */
  function openOv(m) {
    mode = m;
    if (ov) return;
    opener = document.activeElement;
    // .pyq-x is the scroller (the portal's html); .pyq-portal stands in for the portal's body.
    pw = h('div', { class: 'pyq-portal theme-light' });
    ov = h('div', { class: 'pyq-x', role: 'dialog', 'aria-modal': 'true', 'aria-label': paper.title }, pw);
    document.body.appendChild(ov);
    [].forEach.call(document.body.children, function (el) {
      if (el !== ov && !el.inert) { el.inert = true; el.setAttribute('data-pyq-inert', ''); }
    });
    document.documentElement.classList.add('pyq-lock');
    if (history.state && history.state.pyq) pushed = true;
    else try { history.pushState({ pyq: 1 }, ''); pushed = true; } catch (e) { pushed = false; }
  }
  function setScreen(node, focusSel, bar) {
    stack.forEach(function (l) { l.node.remove(); });
    stack = [];
    pw.textContent = '';
    pw.className = 'pyq-portal theme-light pyq-is-' + mode;
    add(pw, [bar, h('main', { class: 'page-shell' }, node)]);
    scr = node;
    if (!node.classList.contains('instructions-layout')) pw.appendChild(watermark());
    ov.scrollTop = 0;
    if (focusSel) focusIn(node, focusSel);
  }
  // Portal examIntegrity renderWatermark: 14 rotated rows over the whole screen. The portal's label
  // carries the candidate's email; a PYQ attempt has no account, so only the static brand is shown,
  // repeated more often so each row spans the screen.
  function watermark() {
    var rows = [];
    for (var i = 0; i < 14; i += 1) rows.push(h('span', null, 'AceIIIT · aceiiit.in    '.repeat(14)));
    return h('div', { class: 'integrity-watermark', 'aria-hidden': 'true' }, rows);
  }
  // Full screen for the timed exam, with the portal's examIntegrity calls. Free practice: leaving full
  // screen is not recorded or blocked; a quiet "Full screen" button in the top bar goes back in.
  function fsOn() { return !!(document.fullscreenElement || document.webkitFullscreenElement); }
  function fsSupported() {
    var el = document.documentElement;
    return !!((document.fullscreenEnabled || document.webkitFullscreenEnabled) && (el.requestFullscreen || el.webkitRequestFullscreen));
  }
  function fsEnter() {
    var el = document.documentElement, request = el.requestFullscreen || el.webkitRequestFullscreen;
    if (!request) return;
    try { Promise.resolve(request.call(el)).catch(function () { /* refused: stay in the page */ }); } catch (e) { /* no API */ }
  }
  function fsExit() {
    if (!fsOn()) return;
    var exit = document.exitFullscreen || document.webkitExitFullscreen;
    try { if (exit) Promise.resolve(exit.call(document)).catch(function () { /* already out */ }); } catch (e) { /* no API */ }
  }
  function fsSync() {
    [].forEach.call(document.querySelectorAll('[data-pyq-fs]'), function (b) { b.hidden = fsOn() || !fsSupported(); });
  }
  function focusIn(root, sel) {
    var el = root.querySelector(sel);
    if (el) try { el.focus({ preventScroll: true }); } catch (e) { el.focus(); }
  }
  function shut() {
    if (!ov) return;
    if (mode === 'exam' && run) { flush(); run.open = false; saveRun(); fsExit(); }
    stopTimer();
    stack = [];
    ov.remove();
    ov = pw = scr = null;
    mode = '';
    run = null;
    [].forEach.call(document.querySelectorAll('[data-pyq-inert]'), function (el) { el.inert = false; el.removeAttribute('data-pyq-inert'); });
    document.documentElement.classList.remove('pyq-lock');
    refreshPage();
    if (opener && document.contains(opener) && opener.focus) opener.focus();
  }
  function closeOv() {
    if (pushed && history.state && history.state.pyq) history.back(); else shut();
  }
  // Dialogs and sheets sit inside the exam section, as in the portal (its CSS expects that); the rest of the screen goes inert.
  function lhost() { return scr && scr.classList.contains('exam-layout') ? scr : pw; }
  function bg(on) {
    var host = lhost(), f = function (el) { if (!el.hasAttribute('data-pyq-layer') && !el.contains(host)) el.inert = on; };
    [].forEach.call(pw.children, f);
    if (host !== pw) [].forEach.call(host.children, f);
  }
  function layer(node, onEsc, ret, modal, host) {
    node.setAttribute('data-pyq-layer', '');
    if (modal !== false) {
      bg(true);
      stack.forEach(function (l) { l.node.inert = true; });
    }
    (host || lhost()).appendChild(node);
    var entry = { node: node, onEsc: onEsc, ret: ret || document.activeElement, modal: modal !== false };
    stack.push(entry);
    if (entry.modal) focusIn(node, '[data-autofocus], button, a[href]');
    return entry;
  }
  function unlayer(node) {
    var i = -1;
    stack.forEach(function (l, j) { if (l.node === node) i = j; });
    if (i < 0) return;
    var entry = stack.splice(i, 1)[0];
    node.remove();
    var modals = stack.filter(function (l) { return l.modal; });
    if (modals.length) modals[modals.length - 1].node.inert = false;
    else {
      bg(false);
      stack.forEach(function (l) { l.node.inert = false; });
    }
    if (entry.modal && entry.ret && document.contains(entry.ret)) entry.ret.focus();
  }
  function modalOpen() { return stack.some(function (l) { return l.modal; }); }

  // The portal's section transition dialog: Section Complete, submit confirmation.
  function dialog(o) {
    return new Promise(function (resolve) {
      var tid = 'transition-title-' + Date.now();
      var wrap = h('div', { class: 'transition-modal', role: 'dialog', 'aria-modal': 'true', 'aria-labelledby': tid }, h('div', { class: 'transition-card' }, [
        o.label && label(o.label),
        h('h3', { id: tid }, o.title),
        h('p', null, o.message),
        h('div', { class: 'button-row' }, o.buttons.map(function (b) {
          return btn(b.t, 'button ' + (b.primary ? 'button-primary' : 'button-secondary'), function () { done(b.v); });
        }))
      ]));
      function done(v) { unlayer(wrap); resolve(v); }
      layer(wrap, o.esc === undefined ? null : function () { done(o.esc); });
    });
  }
  // The portal's uiAlert / uiConfirm dialog (Leave the exam?, Time is over).
  function uiDialog(o) {
    return new Promise(function (resolve) {
      var id = 'ui-dialog-' + Date.now();
      var wrap = h('div', { class: 'ui-dialog-overlay' }, h('div', { class: 'ui-dialog is-' + o.tone, role: 'alertdialog', 'aria-modal': 'true', 'aria-labelledby': id + '-title', 'aria-describedby': id + '-message' }, [
        h('div', { class: 'ui-dialog-head' }, [h('span', { class: 'ui-dialog-icon' }, icon(o.tone)), h('h2', { class: 'ui-dialog-title', id: id + '-title' }, o.title)]),
        h('div', { class: 'ui-dialog-body' }, h('div', { class: 'ui-dialog-message', id: id + '-message' }, h('p', null, o.message))),
        h('div', { class: 'ui-dialog-actions' }, [
          o.cancel && btn(o.cancel, 'button button-secondary ui-dialog-button', function () { done(false); }),
          btn(o.confirm, 'button button-primary ui-dialog-button', function () { done(true); }, { 'data-autofocus': '' })
        ])
      ]));
      function done(v) { unlayer(wrap); resolve(v); }
      layer(wrap, function () { done(!o.cancel); }, null, true, pw);
    });
  }
  /* ---------- exam state ---------- */
  function runKey() { return 'run.' + paper.slug; }
  function saveRun() { if (run) lsSet(runKey(), run); lastSave = Date.now(); }
  function validRun(r) {
    return r && typeof r === 'object' && r.answers && r.marked && r.visited && r.cur && r.times && r.starts && r.ends && r.deadlines && secs[r.si];
  }
  function sec() { return secs[run.si]; }
  function curQ() {
    var k = sec().key, q = qById[run.cur[k]];
    return q && q.section === k ? q : bySec[k][0];
  }
  function timeLeft(k) { return Math.floor((run.deadlines[k] - Date.now()) / 1000); }
  function has(o, id) { return !!o && o[id] !== undefined && o[id] !== null; }
  function state(id) {
    var m = !!run.marked[id], a = has(run.answers, id);
    return m && a ? 'answered-marked' : m ? 'marked' : a ? 'answered' : run.visited[id] ? 'not-answered' : 'not-visited';
  }
  function counts(list) {
    var c = {};
    STATES.forEach(function (s) { c[s] = 0; });
    list.forEach(function (q) { c[state(q.id)]++; });
    return c;
  }
  function beginSection(i) {
    var s = secs[i], now = Date.now(), q = bySec[s.key][0];
    run.si = i;
    run.starts[s.key] = now;
    if (!run.untimed) run.deadlines[s.key] = now + s.minutes * 60000;
    run.cur[s.key] = q.id;
    run.visited[q.id] = true;
    qStart = now;
  }
  function endSection() {
    var k = sec().key;
    if (run.ends[k] == null) run.ends[k] = Math.min(Date.now(), run.deadlines[k] || Infinity);
  }
  // Per-question seconds, counted only while the exam is on screen.
  function flush() {
    if (!run || !qStart) return;
    var end = Math.min(Date.now(), run.deadlines[sec().key] || Infinity), q = curQ();
    run.times[q.id] = round((run.times[q.id] || 0) + Math.max(0, (end - qStart) / 1000), 1);
    qStart = Date.now();
  }
  function stopTimer() { clearInterval(timer); timer = 0; }
  function startTimer() { stopTimer(); timer = setInterval(tick, 1000); tick(); }

  function tick() {
    if (mode !== 'exam' || !run || !scr || !scr.classList.contains('exam-layout')) return;
    if (Date.now() - lastSave > 5000) { flush(); saveRun(); }
    if (run.untimed || busy) return;
    var s = sec(), t = timeLeft(s.key);
    [].forEach.call(scr.querySelectorAll('#timer-display, #timer-display-mobile'), function (el) {
      el.textContent = fmtTime(t);
      el.classList.toggle('is-warning', t <= 600 && t > 300);
      el.classList.toggle('is-danger', t <= 300);
    });
    if (t > 0) return;
    flush();
    endSection();
    saveRun();
    if (run.si < secs.length - 1) {
      busy = true;
      var next = secs[run.si + 1];
      dialog({ label: 'Section Complete', title: s.name + ' time is over', message: 'The ' + s.name + ' timer has ended. Proceed to ' + next.name + ' now.', buttons: [{ t: 'Yes, continue', v: 1, primary: true }] })
        .then(function () { busy = false; beginSection(run.si + 1); saveRun(); renderExam(QFOCUS); });
    } else {
      submit(true);
    }
  }

  function startExam() {
    var r = lsGet(runKey());
    if (r && (!validRun(r) || r.version !== paper.version)) {
      lsSet(runKey(), null);
      openOv('exam');
      return renderInstructions(r.version !== paper.version ? 'This paper was updated after you started your attempt, so that attempt cannot continue. Start again on the updated paper below.' : '');
    }
    openOv('exam');
    if (!r) return renderInstructions('');
    run = r;
    run.open = true;
    qStart = Date.now();
    saveRun();
    renderExam(QFOCUS);
    startTimer();
  }

  /* ---------- instructions screen (portal renderInstructions) ---------- */
  function avatar(large) { return h('div', { class: 'avatar' + (large ? ' avatar-large' : ''), 'aria-hidden': 'true' }, 'G'); }
  function renderInstructions(notice) {
    var total = qs.length, mins = paperSeconds() / 60;
    var ready = h('input', { type: 'checkbox', id: 'ready-check' });
    var untimed = h('input', { type: 'checkbox', id: 'pyq-untimed', checked: paper.untimed, disabled: paper.untimed });
    var begin = btn('I am ready to begin', 'button button-primary', function () {
      if (!untimed.checked) fsEnter();
      run = { version: paper.version, startedAt: new Date().toISOString(), untimed: untimed.checked, si: 0, answers: {}, marked: {}, visited: {}, cur: {}, times: {}, starts: {}, ends: {}, deadlines: {}, open: true };
      beginSection(0);
      saveRun();
      renderExam(QFOCUS);
      startTimer();
    }, { id: 'begin-test', disabled: true });
    ready.addEventListener('change', function () { begin.disabled = !ready.checked; });
    var p = function (t) { return h('p', null, t); };
    setScreen(h('section', { class: 'instructions-layout utility-layout' }, [
      h('div', { class: 'instructions-bar' }, [brand(), h('div', { class: 'button-row' }), h('div', { class: 'instructions-tabs' }, [
        h('button', { class: 'tab-button is-active', type: 'button', 'aria-current': 'page' }, 'Instructions'),
        h('button', { class: 'tab-button', type: 'button', disabled: true }, 'Question Paper')
      ])]),
      h('div', { class: 'utility-titlebar', tabindex: '-1' }, 'Other Important Instructions'),
      h('div', { class: 'instructions-utility-shell' }, [
        h('div', { class: 'instructions-mainpane' }, [
          h('div', { class: 'instructions-scrollpane' }, h('div', { class: 'instructions-copy' }, [
            notice && h('div', { class: 'exam-warning-banner', role: 'alert' }, notice),
            h('p', { class: 'instructions-centerhead' }, 'General instructions:'),
            p('This exam screen works like the computer-based UGEE test, so you can sit this paper under exam conditions.'),
            paper.memoryNote && p(paper.memoryNote),
            h('p', null, h('strong', null, 'Section wise instructions')),
            secs.map(function (s, i) {
              return p('SECTION ' + (i + 1) + ': ' + s.name + ' | Duration: ' + (paper.untimed ? 'untimed' : s.minutes + ' minutes') + ' | Maximum marks: ' + fmtMarks(maxOf(bySec[s.key])));
            }),
            secs.map(function (s) { return p(s.name + ' marking: ' + markingText(s.key) + '.'); }),
            p('Sections run in order, each with its own timer. When you submit a section or its time ends, the next section opens and you cannot go back.'),
            p('Your answer is saved as soon as you select an option. Mark & Next flags the question for review. A question that is Answered and Marked for Review is scored. A question that is only Marked for Review scores 0.'),
            p('The timer keeps running if you close or refresh this page. Open this page again in the same browser to continue. Keyboard: 1 to 6 choose an option, N is Save & Next, M is Mark & Next, P is Previous.'),
            p(preview ? 'Preview: nothing is saved, not even in this browser.' : 'Your attempt is saved in this browser only.'),
            p(paper.untimed ? 'This paper contains ' + total + ' questions and has no time limit.' : 'This test contains ' + total + ' questions and the total duration is ' + mins + ' minutes.'),
            !paper.untimed && h('label', { class: 'checkbox-row checkbox-row-utility' }, [untimed, h('span', null, 'Practise without the timer (sections still run in order).')])
          ])),
          h('label', { class: 'checkbox-row checkbox-row-utility' }, [ready, h('span', null, 'I have read and understood the instructions. I agree to follow the test rules and I am ready to begin.')]),
          h('div', { class: 'utility-bottom-actions' }, [btn('Previous', 'button button-secondary', closeOv, { id: 'back-dashboard' }), begin])
        ]),
        h('aside', { class: 'instructions-sidepane' }, [
          h('div', { class: 'instructions-profilecard' }, [avatar(true), h('strong', null, 'Guest')]),
          h('div', { class: 'instructions-sideinfo' }, [
            h('p', null, [h('strong', null, 'Test:'), ' ' + paper.title]),
            secs.map(function (s) { return h('p', null, [h('strong', null, s.name + ':'), ' ' + (paper.untimed ? 'Untimed' : s.minutes + ' minutes')]); }),
            h('p', null, [h('strong', null, 'Questions:'), ' ' + total])
          ])
        ])
      ])
    ]), notice ? '.exam-warning-banner' : '.utility-titlebar');
  }

  /* ---------- exam screen (portal renderTest) ---------- */
  var QFOCUS = '.exam-questioncard';
  var COUNT_LABEL = { 'answered': 'Answered', 'not-answered': 'Not Answered', 'not-visited': 'Not Visited', 'marked': 'Marked for Review', 'answered-marked': 'Answered & Marked' };
  function statusGrid(c) {
    return h('div', { class: 'status-grid' }, STATES.map(function (s) {
      return h('div', { class: 'status-item' }, [h('span', { class: 'status-count ' + s }, String(c[s])), h('span', null, COUNT_LABEL[s])]);
    }));
  }
  function palette(list, cur, cls) {
    return h('div', { class: cls }, list.map(function (q, i) {
      var st = state(q.id), is = q === cur;
      return h('button', {
        class: 'palette-button status-' + st + (is ? ' is-current' : ''), type: 'button', 'data-question': q.id,
        'aria-label': 'Question ' + (i + 1) + ', ' + STATE_LABEL[st] + (is ? ', Current question' : ''), 'aria-current': is ? 'true' : null,
        onclick: function () { closeSheet(); go(q.id); }
      }, String(i + 1));
    }));
  }

  function renderExam(focusSel) {
    var s = sec(), list = bySec[s.key], q = curQ(), idx = list.indexOf(q), n = idx + 1, N = list.length;
    run.cur[s.key] = q.id;
    run.visited[q.id] = true;
    var keep = scr && scr.classList.contains('exam-layout') && scr.getAttribute('data-q') === q.id;
    var oldCard = keep && scr.querySelector('.exam-questioncard'), cardTop = oldCard ? oldCard.scrollTop : 0;
    var oldPal = scr && scr.querySelector('.exam-palettecard'), palTop = oldPal ? oldPal.scrollTop : 0;
    var c = counts(list), answered = qs.filter(function (x) { return has(run.answers, x.id); }).length;
    var long = isLong(q.passage), sel = run.answers[q.id], left = run.untimed ? 0 : timeLeft(s.key);
    var saveLabel = preview ? 'Preview: not saved' : 'Saved in this browser';
    var opts = q.options.map(function (o, i) {
      var on = sel === i;
      return h('label', { class: 'option-card exam-option ' + (on ? 'is-selected' : '') }, [
        h('input', { type: 'radio', name: 'answer', value: String(i), id: 'pyq-opt-' + i, checked: on, 'aria-label': 'Option ' + LETTERS[i], onchange: function () { select(i); } }),
        h('span', { class: 'option-letter', 'aria-hidden': 'true' }, LETTERS[i]),
        h('span', { class: 'rich-text', lines: o })
      ]);
    });
    var root = h('section', { class: 'exam-layout utility-layout', 'data-q': q.id }, [
      h('div', { class: 'exam-topbar' }, [brand(), h('div', { class: 'instructions-tabs' }, [
        !run.untimed && h('button', { class: 'tab-button', type: 'button', 'data-pyq-fs': '', hidden: fsOn() || !fsSupported(), onclick: fsEnter }, 'Full screen'),
        h('button', { class: 'tab-button js-open-instructions', type: 'button', onclick: instructionsPopup }, 'Instructions'),
        h('button', { class: 'tab-button is-active', type: 'button', 'aria-current': 'page' }, 'Question Paper')
      ])]),
      h('div', { class: 'mobile-exam-topbar', id: 'mobile-exam-topbar' }, [
        h('span', { class: 'mobile-section-badge' }, s.key),
        h('span', { class: 'mobile-q-indicator' }, ['Q' + n, h('small', null, '/' + N)]),
        h('span', { class: 'mobile-timer-pill' }, [
          h('span', { class: 'mobile-save-state', id: 'autosave-chip-mobile', role: 'status', 'aria-live': 'polite', 'data-state': 'saved', title: saveLabel }, [h('i', { 'aria-hidden': 'true' }), h('span', { class: 'sr-only' }, saveLabel)]),
          run.untimed ? h('strong', { id: 'timer-display-mobile', class: 'is-untimed' }, 'Untimed')
            : h('strong', { id: 'timer-display-mobile', role: 'timer', 'aria-label': 'Time left in ' + s.name }, fmtTime(left))
        ]),
        h('button', { class: 'mobile-icon-btn js-open-instructions', type: 'button', 'aria-label': 'Exam instructions', onclick: instructionsPopup }, 'i'),
        h('button', { class: 'mobile-palette-trigger', id: 'open-mobile-palette-top', type: 'button', 'aria-label': 'Open question palette, question ' + n + ' of ' + N, onclick: openSheet },
          [h('span', { 'aria-hidden': 'true' }, '☰'), h('span', { class: 'mobile-palette-label' }, ' Palette')])
      ]),
      h('div', { class: 'exam-paperbar' }, [
        h('div', { class: 'exam-paper-tabs' }, h('button', { class: 'paper-tab is-active', type: 'button' }, paper.title)),
        h('div', { class: 'exam-timerline' }, [run.untimed ? 'Untimed practice' : [s.name + ' Time Left : ', h('strong', { id: 'timer-display' }, fmtTime(left))],
          ' ', h('span', { class: 'autosave-chip', id: 'autosave-chip', role: 'status', 'aria-live': 'polite' }, saveLabel)])
      ]),
      h('div', { class: 'exam-sectionheader' }, 'Sections'),
      h('div', { class: 'exam-sectionbar' }, [
        h('div', { class: 'exam-tabs' }, secs.map(function (x, i) {
          return h('button', { class: 'tab-button ' + (i === run.si ? 'is-active' : ''), 'data-section': x.key, disabled: i !== run.si }, x.name);
        })),
        h('div', { class: 'exam-submeta-group' }, [
          h('div', { class: 'exam-submeta' }, 'Question No. ' + n),
          h('button', { class: 'mobile-palette-trigger', id: 'open-mobile-palette', type: 'button', 'aria-label': 'Open question palette, question ' + n + ' of ' + N, onclick: openSheet },
            [h('span', { 'aria-hidden': 'true' }, '☰'), ' Palette (' + n + '/' + N + ')'])
        ])
      ]),
      h('div', { class: 'exam-grid' }, [
        h('div', { class: 'question-panel exam-mainpanel' }, [
          h('article', { class: 'question-card exam-questioncard', tabindex: '-1', 'aria-label': s.name + ', question ' + n + ' of ' + N }, [
            h('div', { class: 'question-titlebar' }, 'Question No. ' + n),
            h('div', { class: 'exam-questionbody' + (long ? ' has-passage' : '') }, [
              q.passage && h('div', { class: 'passage exam-passage rich-text' + (long ? '' : ' is-lead-in'), lines: q.passage }),
              h('div', { class: 'exam-questionmain' }, [
                h('p', { class: 'exam-questiontext rich-text', lines: q.prompt }),
                figs(q),
                h('div', { class: 'options exam-options', role: 'radiogroup', 'aria-label': 'Options' }, opts)
              ])
            ])
          ]),
          h('div', { class: 'action-row exam-actionbar' }, [
            btn('Previous', 'button button-secondary action-btn-prev', function () { move(-1); }, { id: 'prev-question', 'data-key': 'p', 'aria-keyshortcuts': 'P' }),
            btn('Mark & Next', 'button button-ghost action-btn-mark', markNext, { id: 'mark-next', 'aria-label': 'Mark for Review and Next', 'data-key': 'm', 'aria-keyshortcuts': 'M' }),
            btn('Clear', 'button button-secondary action-btn-clear', clearResp, { id: 'clear-response', 'aria-label': 'Clear Response' }),
            btn('Save & Next', 'button button-primary action-btn-save', saveNext, { id: 'save-next', 'data-key': 'n', 'aria-keyshortcuts': 'N' }),
            btn('Submit', 'button button-danger action-btn-submit', askSubmit, { id: 'actionbar-submit' })
          ])
        ]),
        h('aside', { class: 'question-sidebar exam-sidebar', 'aria-label': 'Question palette' }, [
          h('div', { class: 'exam-candidatecard' }, [avatar(true), h('strong', null, 'Guest')]),
          statusGrid(c),
          h('div', { class: 'exam-palettecard' }, [h('div', { class: 'palette-head' }, s.key), h('p', { class: 'palette-caption' }, 'Choose a Question'), palette(list, q, 'palette-grid')]),
          h('div', { class: 'legend-card submit-card exam-submitcard' }, [
            h('div', { class: 'progress-line' }, h('span', { css: { width: (answered / qs.length * 100) + '%' } })),
            h('p', { class: 'list-note' }, answered + ' of ' + qs.length + ' answered'),
            btn('Submit', 'button button-danger', askSubmit, { id: 'submit-test' })
          ])
        ])
      ])
    ]);
    setScreen(root, focusSel);
    root.appendChild(h('div', { class: 'exam-footerbar' }, 'AceIIIT PYQ Practice'));
    var card = root.querySelector('.exam-questioncard'), pal = root.querySelector('.exam-palettecard');
    if (keep) card.scrollTop = cardTop;
    pal.scrollTop = palTop;
  }

  function go(id) {
    flush();
    run.cur[sec().key] = id;
    run.visited[id] = true;
    saveRun();
    renderExam(QFOCUS);
  }
  // Portal moveToQuestion: nothing happens before the first or after the last question.
  function move(off) {
    var list = bySec[sec().key], i = list.indexOf(curQ()) + off;
    if (i >= 0 && i < list.length) go(list[i].id);
    else saveRun();
  }
  function select(i) {
    run.answers[curQ().id] = i;
    saveRun();
    renderExam('#pyq-opt-' + i);
  }
  function clearResp() {
    delete run.answers[curQ().id];
    saveRun();
    renderExam(QFOCUS);
  }
  function saveNext() { move(1); }
  function markNext() {
    var q = curQ();
    run.marked[q.id] = true;
    move(1);
    if (curQ() === q) renderExam(QFOCUS);
  }

  var sheet = null;
  function openSheet(ev) {
    var s = sec(), list = bySec[s.key], q = curQ(), n = list.indexOf(q) + 1, c = counts(list);
    sheet = h('div', { class: 'mobile-palette-overlay', id: 'mobile-palette-overlay', css: { display: 'block' } }, [
      h('div', { class: 'mobile-palette-backdrop', id: 'mobile-palette-backdrop', onclick: closeSheet }),
      h('div', { class: 'mobile-palette-sheet', id: 'mobile-palette-sheet', role: 'dialog', 'aria-modal': 'true', 'aria-labelledby': 'mobile-palette-title' }, [
        h('div', { class: 'mobile-palette-header' }, [
          h('div', null, [h('h3', { class: 'mobile-palette-title', id: 'mobile-palette-title' }, 'QUESTION PALETTE'), h('span', { class: 'mobile-palette-subtitle' }, s.key + ' Section (' + n + ' of ' + list.length + ')')]),
          h('button', { class: 'mobile-palette-close', id: 'mobile-palette-close', type: 'button', 'aria-label': 'Close question palette', onclick: closeSheet }, '✕')
        ]),
        h('div', { class: 'mobile-palette-body' }, [
          h('div', { class: 'mobile-status-strip' }, [
            h('span', { class: 'status-pill answered' }, 'Answered ' + c.answered),
            h('span', { class: 'status-pill marked' }, 'Marked ' + (c.marked + c['answered-marked'])),
            h('span', { class: 'status-pill not-visited' }, 'Unanswered ' + (c['not-visited'] + c['not-answered']))
          ]),
          palette(list, q, 'palette-grid mobile-palette-grid'),
          h('div', { class: 'mobile-palette-actions' }, [
            btn('Close Palette', 'button button-secondary', closeSheet, { id: 'mobile-close-palette-btn' }),
            btn('Submit Exam', 'button button-danger', function () { closeSheet(); askSubmit(); }, { id: 'mobile-submit-test' })
          ])
        ])
      ])
    ]);
    layer(sheet, closeSheet, ev && ev.currentTarget);
    focusIn(sheet, '.palette-button.is-current');
  }
  function closeSheet() { if (sheet) { var s = sheet; sheet = null; unlayer(s); } }

  // Portal instructions popup, plus a way out of the exam (the PYQ page has no dashboard).
  function instructionsPopup() {
    var id = 'instructions-title-' + Date.now(), node;
    function close() { unlayer(node); }
    node = h('div', { class: 'transition-modal instructions-modal-overlay', role: 'dialog', 'aria-modal': 'true', 'aria-labelledby': id }, h('div', { class: 'transition-card instructions-popup-card' }, [
      h('div', { class: 'calculator-header' }, [h('strong', { id: id }, 'Instructions'), h('button', { type: 'button', class: 'calculator-close', 'aria-label': 'Close instructions', onclick: close }, 'Close')]),
      h('div', { class: 'instructions-popup-grid' }, [
        h('div', null, [
          secs.map(function (s, i) { return h('p', null, [h('strong', null, 'Section ' + (i + 1) + ':'), ' ' + s.name + ' | ' + (run.untimed ? 'untimed' : s.minutes + ' minutes') + ' | ' + fmtMarks(maxOf(bySec[s.key])) + ' marks']); }),
          h('p', null, secs[0].name + ' locks only after you submit the section or when its time ends.'),
          secs[1] && h('p', null, secs[1].name + ' opens after ' + secs[0].name + ' is submitted and auto-submits when its own timer ends.'),
          h('p', null, 'Answered and Marked for Review is scored. Marked for Review without an answer scores 0.'),
          h('p', null, preview ? 'Preview: nothing is saved.' : 'Your attempt is saved in this browser only.'),
          h('div', { class: 'button-row' }, btn('Leave the exam', 'button button-secondary', function () { close(); exitExam(); }))
        ]),
        h('aside', { class: 'instructions-sideinfo' }, [
          h('p', null, [h('strong', null, 'Candidate:'), ' Guest']),
          h('p', null, [h('strong', null, 'Test:'), ' ' + paper.title]),
          h('p', null, [h('strong', null, 'Total Questions:'), ' ' + qs.length])
        ])
      ])
    ]));
    layer(node, close);
  }
  function exitExam() {
    uiDialog({ tone: 'warning', title: 'Leave the exam?', message: 'Your answers are saved in this browser' + (run.untimed ? '.' : ' and the timer keeps running.') + ' You can resume from this page.', confirm: 'Leave exam', cancel: 'Stay in exam' })
      .then(function (v) { if (v) { fsExit(); closeOv(); } });
  }
  function askSubmit() {
    if (busy) return;
    var s = sec(), last = run.si === secs.length - 1, next = secs[run.si + 1], si = run.si;
    dialog(last
      ? { label: 'Section Complete', title: 'Submit test', message: 'Submit the full paper now and generate the report?', esc: 0, buttons: [{ t: 'No, stay here', v: 0 }, { t: 'Yes, continue', v: 1, primary: true }] }
      : { label: 'Section Complete', title: 'Submit ' + s.name, message: 'Submit this section and move to ' + next.name + '? After this, ' + s.name + ' cannot be revisited.', esc: 0, buttons: [{ t: 'No, stay here', v: 0 }, { t: 'Yes, continue', v: 1, primary: true }] }
    ).then(function (v) {
      if (!v || !run || run.si !== si || mode !== 'exam') return;
      if (last) return submit(false);
      flush();
      endSection();
      beginSection(run.si + 1);
      saveRun();
      renderExam(QFOCUS);
    });
  }
  function submit(timeUp) {
    fsExit();
    flush();
    endSection();
    stopTimer();
    busy = false;
    var r = run, sum = function (o) { return Object.keys(o).reduce(function (t, k) { return t + (Number(o[k]) || 0); }, 0); };
    var seconds = r.untimed ? sum(r.times) : secs.reduce(function (t, s) {
      if (r.starts[s.key] == null) return t;
      return t + Math.min(s.minutes * 60, Math.max(0, ((r.ends[s.key] || Date.now()) - r.starts[s.key]) / 1000));
    }, 0);
    var rec = { slug: paper.slug, title: paper.title, version: paper.version, finishedAt: new Date().toISOString(), answers: r.answers, times: r.times, untimed: !!r.untimed };
    var a = analyse(rec);
    rec.score = a.score; rec.max = a.max; rec.correct = a.correct; rec.wrong = a.wrong; rec.blank = a.skipped; rec.seconds = Math.round(seconds);
    var list = attempts();
    list.push(rec);
    lsSet('attempts', list.slice(-MAX_ATTEMPTS));
    lsSet(runKey(), null);
    run = null;
    showResult(rec, timeUp ? 'Your saved answers were submitted automatically.' : '');
  }

  /* ---------- analysis (port of the portal's evaluation and attempt analysis) ---------- */
  function analyse(rec) {
    var ans = rec.answers || {}, times = rec.times || {};
    var r = { items: [], correct: 0, wrong: 0, skipped: 0, score: 0, max: 0 }, sb = {}, tb = {};
    secs.forEach(function (s) { sb[s.key] = { key: s.key, name: s.name, score: 0, correct: 0, wrong: 0, skipped: 0, timeSpent: 0 }; });
    qs.forEach(function (q) {
      var sel = has(ans, q.id) && q.options[ans[q.id]] !== undefined ? Number(ans[q.id]) : null;
      var st = sel === null ? 'skipped' : sel === q.answer ? 'correct' : 'wrong';
      var pts = st === 'correct' ? q.marks : st === 'wrong' ? q.neg : 0, t = Number(times[q.id]) || 0;
      var tk = q.section + '|' + q.topic.toLowerCase();
      var b = tb[tk] || (tb[tk] = { topic: q.topic, section: q.section, total: 0, correct: 0, wrong: 0, skipped: 0, score: 0, timeSpent: 0 });
      [r, sb[q.section], b].forEach(function (o) { o[st]++; o.score += pts; });
      b.total++;
      b.timeSpent += t;
      sb[q.section].timeSpent += t;
      r.max += q.marks;
      r.items.push({ q: q, sel: sel, st: st, pts: pts, t: t });
    });
    function fin(o) {
      o.attempted = o.correct + o.wrong;
      o.accuracy = o.attempted ? round(o.correct / o.attempted * 100, 2) : 0;
      o.score = round(o.score, 2);
      return o;
    }
    fin(r);
    r.max = round(r.max, 2);
    r.total = qs.length;
    r.sections = secs.map(function (s) {
      var o = fin(sb[s.key]);
      o.avgTimePerAttempted = o.attempted ? o.timeSpent / o.attempted : 0;
      return o;
    });
    // Priority = marks lost x2 + time per wrong answer / 30 - marks gained x0.5; one-question topics at half weight.
    r.topics = Object.keys(tb).map(function (k) {
      var b = fin(tb[k]), lost = Math.max(0, -b.score), gained = Math.max(0, b.score);
      var tw = b.wrong > 0 ? b.timeSpent / b.wrong : 0;
      b.priority = round((b.total <= 1 ? 0.5 : 1) * (lost * 2 + tw / 30 - gained * 0.5), 3);
      return b;
    }).sort(function (a, b) {
      return b.priority - a.priority || a.accuracy - b.accuracy || a.topic.localeCompare(b.topic);
    });
    var paperSec = paperSeconds(), secsTaken = Number(rec.seconds) || 0;
    var perAns = r.attempted ? secsTaken / r.attempted : 0, target = r.total ? (paperSec || secsTaken) / r.total : 0;
    r.time = { total: secsTaken, perAns: perAns, target: target, fast: perAns > 0 && perAns < target * 0.85 && r.accuracy < 60, slow: perAns > target * 1.15 };
    r.paperSec = paperSec;
    r.endedEarly = r.total > 0 && (r.attempted / r.total < 0.1 || (paperSec > 0 && secsTaken < paperSec * 0.1 && r.attempted / r.total < 0.5));
    return r;
  }

  // Port of buildActionPlan: up to three steps, each grounded in this attempt's numbers.
  function actionPlan(a) {
    var steps = [], total = a.total, att = a.attempted, acc = att ? a.correct / att * 100 : 0;
    if (total && att / total < 0.6) {
      var target = Math.min(total, Math.max(Math.ceil(total * 0.5), Math.ceil(att * 1.25), att + 1));
      steps.push({ key: 'coverage', lead: 'Your biggest gain is attempting more of the paper.', title: 'Attempt more of the paper',
        why: a.endedEarly ? 'You answered ' + att + ' of ' + total + ' questions. Sit the full paper and aim for at least ' + target + ' attempts.'
          : 'You left ' + a.skipped + ' of ' + total + ' questions blank, and unanswered questions cannot score. Aim for at least ' + target + ' attempts next time.' });
    }
    var weak = a.topics.filter(function (t) { return t.attempted > 0 && (t.wrong > 0 || t.score < 0); })[0];
    if (weak) {
      var tn = topicName(weak.topic);
      steps.push({ key: 'topic', section: weak.section, lead: 'Your biggest gain is ' + tn + '.', title: 'Revise ' + tn,
        why: weak.correct + ' of ' + weak.attempted + ' correct in ' + secName(weak.section) + ', ' + fmtSigned(weak.score) + ' marks. It is the first topic to fix from this paper.',
        actions: [{ label: 'Practise ' + tn, practice: { topic: weak.topic, sec: weak.section } }] });
    }
    if (!a.endedEarly && att >= 10 && acc < 55) {
      steps.push({ key: 'accuracy', lead: 'Your biggest gain is cutting wrong answers.', title: 'Cut negative marks',
        why: a.wrong + ' of ' + att + ' answers were wrong. Answer only after ruling out at least two options, and leave the rest for a second pass.' });
    }
    var measured = a.sections.filter(function (s) { return s.attempted >= 5; }).sort(function (x, y) { return x.accuracy - y.accuracy; });
    if (measured.length >= 2) {
      var ws = measured[0], ss = measured[measured.length - 1];
      if (ss.accuracy - ws.accuracy >= 15) {
        var done = steps.some(function (st) { return st.section === ws.key; });
        steps.push({ key: 'section', section: ws.key, lead: 'Your biggest gain is ' + ws.name + '.', title: 'Strengthen ' + ws.name,
          why: ws.name + ' accuracy was ' + fmtPct(ws.accuracy) + ' against ' + fmtPct(ss.accuracy) + ' in ' + ss.name + '.',
          actions: done ? [] : [{ label: 'Practise ' + ws.name, practice: { sec: ws.key } }] });
      }
    }
    if (!a.endedEarly && att >= 20) {
      var pa = Math.round(a.time.perAns), sug = Math.round(a.time.target);
      if (a.time.fast) steps.push({ key: 'pace', lead: 'Your biggest gain is slowing down to check answers.', title: 'Slow down and check',
        why: 'You spent ' + pa + 's per answer against a suggested ' + sug + 's, and ' + fmtPct(acc) + ' were correct. Use the spare time to re-check each choice.' });
      else if (a.time.slow) steps.push({ key: 'pace', lead: 'Your biggest gain is a faster first pass.', title: 'Speed up your first pass',
        why: 'You spent ' + pa + 's per answer against a suggested ' + sug + 's. Mark long questions and return to them once the quick ones are done.' });
    }
    if (!steps.length) steps.push({ key: 'steady', lead: 'Keep this approach going.', title: 'Keep this approach',
      why: 'Nothing in this attempt is holding your score back. Take another timed paper to confirm it.', actions: [{ label: 'Retake test', retake: true }] });
    steps = steps.slice(0, 3);
    if (a.wrong > 0) {
      var host = steps.filter(function (s) { return s.key === 'accuracy'; })[0] || steps.filter(function (s) { return s.key === 'topic'; })[0];
      if (host) host.actions = (host.actions || []).concat([{ label: 'Review ' + a.wrong + ' wrong answer' + (a.wrong === 1 ? '' : 's'), review: true }]);
    }
    return steps;
  }

  /* ---------- result screen ---------- */
  function showResult(rec, note) {
    openOv('result');
    renderResult(rec, note);
    if (note) uiDialog({ tone: 'info', title: 'Time is over', message: note, confirm: 'See my result' }).then(maybeSheet);
    else maybeSheet();
  }
  function stackbar(c, w, s, large) {
    var t = Math.max(1, c + w + s), seg = function (cls, v) { return h('span', { class: cls, css: { width: Math.round(v / t * 10000) / 100 + '%' } }); };
    return h('div', { class: 'rs-stackbar' + (large ? ' is-large' : ''), role: 'img', 'aria-label': c + ' correct, ' + w + ' wrong, ' + s + ' skipped' },
      [seg('is-correct', c), seg('is-wrong', w), seg('is-skipped', s)]);
  }
  function dots(c, w, s, cls) {
    return h('div', { class: cls }, [
      h('span', null, [h('i', { class: 'rs-dot is-correct' }), 'Correct ', h('b', null, String(c))]),
      h('span', null, [h('i', { class: 'rs-dot is-wrong' }), 'Wrong ', h('b', null, String(w))]),
      h('span', null, [h('i', { class: 'rs-dot is-skipped' }), 'Left blank ', h('b', null, String(s))])
    ]);
  }
  function kpi(lbl, value, small, sub, cls) {
    return h('div', { class: 'rs-kpi' + (cls ? ' ' + cls : '') }, [
      h('span', { class: 'rs-kpi-label' }, lbl),
      h('strong', { class: 'rs-kpi-value' }, [value, small && h('small', null, small)]),
      sub && h('span', { class: 'rs-kpi-sub' }, sub)
    ]);
  }
  function card(cls, i, head, body, note) {
    return h('section', { class: 'rs-card ' + cls + ' analysis-stage', css: stage(i) }, [h('div', { class: 'rs-card-head' }, [label(head), note]), body]);
  }

  function renderResult(rec, note) {
    var a = analyse(rec), list = mine(), rid = idOf(rec);
    var num = list.map(idOf).indexOf(rid) + 1 || list.length;
    var mistakes = a.wrong + a.skipped;
    var stale = rec.version !== paper.version;
    function doAction(act) {
      if (act.review) return openReview('wrong');
      if (act.retake) return retake();
      openPractice({ sec: act.practice.sec, topic: act.practice.topic, from: rec });
    }
    var plan = actionPlan(a);
    var strong = a.topics.filter(function (t) { return t.attempted >= 2 && t.accuracy >= 75; }).slice(0, 3);
    var working = strong.length ? strong.map(function (t, i) { return [i ? ', ' : '', h('b', null, topicName(t.topic)), ' (' + t.correct + ' of ' + t.attempted + ')']; }) : null;
    if (!working) {
      var best = a.sections.filter(function (s) { return s.attempted >= 5 && s.accuracy >= 70; }).sort(function (x, y) { return y.accuracy - x.accuracy; })[0];
      if (best) working = [h('b', null, best.key), ' at ' + fmtPct(best.accuracy) + ' accuracy'];
    }
    var t = a.time, paceNote = '';
    if (!a.endedEarly && a.attempted >= 20) paceNote = t.fast ? 'You moved faster than the suggested pace, and accuracy paid for it.' : t.slow ? 'You were slower than the suggested pace, which left less time for the rest of the paper.' : '';
    var stat = function (l, v, sub) { return h('div', { class: 'rs-stat' }, [h('span', null, l), h('strong', null, v), sub && h('small', null, sub)]); };
    var attempted = a.topics.filter(function (x) { return x.attempted > 0; }), untouched = a.topics.filter(function (x) { return !x.attempted; });
    var hist = list.slice(-6), prev = list[num - 2], prevA = prev && analyse(prev);

    var root = h('section', { class: 'rs-page' }, [
      h('header', { class: 'rs-hero' }, [
        h('div', { class: 'rs-hero-text' }, [
          label('Result · Attempt ' + num + ' · ' + fmtDate(rec.finishedAt)),
          h('h1', { tabindex: '-1' }, paper.title),
          h('p', { class: 'rs-hero-sub', id: 'rs-hero-sub' }, [h('strong', null, 'Guest'), ', you scored ' + fmtMarks(a.score) + ' of ' + fmtMarks(a.max) + '. ' + plan[0].lead]),
          note && h('p', { class: 'rs-hero-sub' }, note),
          stale && h('p', { class: 'rs-hero-sub' }, 'This paper was updated after this attempt. The figures below are worked out again on the current version.'),
          h('p', { class: 'rs-hero-sub pyq-honest' }, preview ? 'Preview: this attempt is not saved.' : 'Your attempt is saved in this browser only.')
        ]),
        h('div', { class: 'rs-hero-actions' }, [
          btn('Review answers', 'button button-secondary js-jump-review', function () { openReview(true); }),
          mistakes > 0 && btn('Practise mistakes', 'button button-secondary js-practise-mistakes', function () { openPractice({ mistakes: true, from: rec }); }),
          btn('Retake test', 'button button-primary', retake, { id: 'retake-test' })
        ])
      ]),
      h('div', { class: 'rs-kpis analysis-stage is-four', css: stage(0) }, [
        kpi('Score', fmtMarks(a.score), '/ ' + fmtMarks(a.max), a.max ? fmtPct(a.score / a.max * 100) + ' of total marks' : '', 'is-primary'),
        kpi('Accuracy', fmtPct(a.accuracy), '', a.correct + ' of ' + a.attempted + ' answers correct'),
        kpi('Attempted', String(a.attempted), '/ ' + a.total, a.skipped + ' left blank'),
        kpi('Time taken', fmtDur(t.total), '', rec.untimed ? 'untimed practice' : a.paperSec ? 'of ' + fmtDur(a.paperSec) + ' allowed' : '')
      ]),
      h('div', { class: 'rs-outcome analysis-stage', css: stage(0) }, [stackbar(a.correct, a.wrong, a.skipped, true), dots(a.correct, a.wrong, a.skipped, 'rs-legend')]),
      signupHref('result-coach') && h('section', { class: 'rs-card rs-coach pyq-coach-locked', 'aria-labelledby': 'rs-coach-title' }, [
        h('div', { class: 'rs-card-head' }, [h('h2', { class: 'section-label', id: 'rs-coach-title' }, 'AI coach'), h('span', { class: 'rs-ai-chip' }, 'Locked')]),
        h('h3', { class: 'rs-coach-headline' }, 'A coach’s read of your full mocks'),
        h('p', { class: 'rs-coach-summary' }, 'On the AceIIIT mock portal, the AI coach reads each full mock you sit and tells you what to fix first. It is not part of this free practice paper.'),
        h('div', { class: 'button-row' }, [signupLink('result-coach', 'Get 2 free mocks', 'button button-primary'), h('p', { class: 'rs-coach-disclosure' }, 'Get 2 full UGEE mocks free on signup, with rank, percentile and an AI coach.')])
      ]),
      a.endedEarly && h('section', { class: 'rs-card rs-notice analysis-stage', css: stage(1) }, [
        h('div', { class: 'rs-notice-text' }, [h('h2', null, 'This attempt ended early'),
          h('p', null, a.attempted + ' of ' + a.total + ' questions answered in ' + fmtDur(t.total) + '. With so few answers, the analysis below is only a rough guide. Sit the full paper under timed conditions for a reliable report.')]),
        btn('Retake test', 'button button-secondary js-retake-test', retake)
      ]),
      h('section', { class: 'rs-card rs-plan analysis-stage', css: stage(1), 'aria-labelledby': 'rs-plan-title' }, [
        h('div', { class: 'rs-card-head' }, h('h2', { class: 'section-label', id: 'rs-plan-title' }, 'Your plan for the next mock')),
        h('div', { id: 'rs-plan-body' }, [
          h('ol', { class: 'rs-plan-steps' }, plan.map(function (st, i) {
            return h('li', { class: 'rs-plan-step' }, [
              h('span', { class: 'rs-plan-num', 'aria-hidden': 'true' }, String(i + 1)),
              h('h4', null, st.title), h('p', null, st.why),
              st.actions && st.actions.length && h('div', { class: 'rs-plan-actions' }, st.actions.map(function (act) { return btn(act.label, 'button button-secondary button-compact', function () { doAction(act); }); }))
            ]);
          })),
          working && h('p', { class: 'rs-working' }, [h('span', null, 'What’s working:'), ' ', working])
        ])
      ]),
      h('div', { class: 'rs-row rs-top' }, [
        card('rs-sections', 1, 'Section breakdown', h('div', { class: 'rs-section-list' }, a.sections.map(function (s) {
          return h('div', { class: 'rs-section' }, [
            h('div', { class: 'rs-section-top' }, [h('strong', { class: 'rs-section-name' }, s.key), h('span', { class: 'rs-section-score' }, ['Score ', h('b', null, fmtMarks(s.score))]),
              h('span', { class: 'rs-pill ' + tone(s.accuracy) }, fmtPct(s.accuracy) + ' accuracy')]),
            stackbar(s.correct, s.wrong, s.skipped),
            h('div', { class: 'rs-meta' }, [
              h('span', null, [h('i', { class: 'rs-dot is-correct' }), s.correct + ' correct']),
              h('span', null, [h('i', { class: 'rs-dot is-wrong' }), s.wrong + ' wrong']),
              h('span', null, [h('i', { class: 'rs-dot is-skipped' }), s.skipped + ' left blank']),
              s.timeSpent > 0 && h('span', null, fmtDur(s.timeSpent) + ' spent'),
              s.avgTimePerAttempted > 0 && h('span', null, Math.round(s.avgTimePerAttempted) + 's per answer')
            ])
          ]);
        }))),
        h('section', { class: 'rs-card rs-time analysis-stage', css: stage(2) }, [label('Time & pace'), h('div', { class: 'rs-stat-grid' }, [
          stat('Time used', fmtDur(t.total), a.paperSec ? 'of ' + fmtDur(a.paperSec) : ''),
          stat('Per answer', Math.round(t.perAns) + 's'),
          stat('Suggested pace', Math.round(t.target) + 's', 'per question')
        ]), paceNote && h('p', { class: 'rs-time-note' }, paceNote)])
      ]),
      h('div', { class: 'rs-row rs-detail' + (list.length > 1 ? '' : ' is-solo') }, [
        card('rs-topics', 3, 'Topics', [
          attempted.length ? h('div', { class: 'rs-topic-table', role: 'table', 'aria-label': 'Topics you answered' }, [
            h('div', { class: 'rs-topic-row is-head', role: 'row' }, ['Topic', 'Answered', 'Correct / wrong', 'Accuracy', 'Net marks'].map(function (c) { return h('span', { role: 'columnheader' }, c); })),
            attempted.map(function (x, i) {
              var acc = round(x.accuracy, 1), net = round(x.score, 2);
              return h('div', { class: 'rs-topic-row' + (i >= 6 ? ' is-extra' : ''), role: 'row' }, [
                h('span', { class: 'rs-topic-name', role: 'cell' }, [h('strong', null, topicName(x.topic)), h('em', null, x.section), i === 0 && (x.wrong > 0 || net < 0) && h('b', { class: 'rs-flag' }, 'Top priority')]),
                h('span', { role: 'cell', 'data-label': 'Answered' }, x.attempted + ' of ' + x.total),
                h('span', { role: 'cell', 'data-label': 'Correct / wrong' }, x.correct + ' / ' + x.wrong),
                h('span', { class: 'rs-acc', role: 'cell', 'data-label': 'Accuracy' }, [h('i', { class: tone(acc) }, h('b', { css: { width: Math.max(3, Math.min(100, acc)) + '%' } })), fmtPct(acc)]),
                h('span', { class: 'rs-net ' + (net < 0 ? 'is-neg' : net > 0 ? 'is-pos' : ''), role: 'cell', 'data-label': 'Net marks' }, fmtSigned(net))
              ]);
            })
          ]) : h('p', { class: 'rs-muted' }, 'You did not answer any question, so there is no topic detail yet.'),
          attempted.length > 6 && btn('Show all ' + attempted.length + ' topics', 'button button-secondary button-compact rs-topic-toggle js-topic-toggle', function (e) {
            var c = e.currentTarget.closest('.rs-topics'), on = c.classList.toggle('is-expanded');
            e.currentTarget.setAttribute('aria-expanded', String(on));
            e.currentTarget.textContent = on ? 'Show fewer topics' : 'Show all ' + attempted.length + ' topics';
          }, { 'aria-expanded': 'false' }),
          untouched.length && h('p', { class: 'rs-untouched' }, [h('span', null, 'Not attempted:'), ' ' + untouched.slice(0, 8).map(function (x) { return topicName(x.topic) + ' (' + x.section + ')'; }).join(', ') + (untouched.length > 8 ? ' and ' + (untouched.length - 8) + ' more' : '')])
        ], attempted.length > 1 && h('span', { class: 'rs-head-note' }, 'Biggest impact first')),
        card('rs-history' + (list.length > 1 ? '' : ' is-first'), 4, 'Progress on this paper', list.length > 1 ? [
          trend(hist, rid),
          prev && h('p', { class: 'rs-compare' }, ['vs Attempt ' + (num - 1) + ': score ', h('b', { class: rec.score - prev.score >= 0 ? 'is-up' : 'is-down' }, fmtSigned(rec.score - prev.score)),
            ' (' + fmtMarks(prev.score) + ' → ' + fmtMarks(rec.score) + ') · accuracy ' + fmtPct(prevA.accuracy) + ' → ' + fmtPct(a.accuracy)]),
          h('ul', { class: 'rs-history-list' }, list.slice().reverse().slice(0, 6).map(function (x) {
            var cur = idOf(x) === rid, n = list.indexOf(x) + 1;
            return h('li', { class: cur ? 'is-current' : '' }, [h('span', { class: 'rs-history-label' }, 'Attempt ' + n), h('strong', null, [fmtMarks(x.score), h('small', null, '/' + fmtMarks(x.max))]),
              h('span', { class: 'rs-muted' }, fmtDate(x.finishedAt)), cur ? h('span', { class: 'meta-chip' }, 'Viewing') : btn('Open', 'button button-secondary button-compact js-open-result', function () { renderResult(x, ''); })]);
          }))
        ] : h('div', { class: 'rs-first-attempt' }, [h('p', null, 'First attempt at this paper. Retake it to track your progress.'), btn('Retake test', 'button button-secondary button-compact js-retake-test', retake)]),
        list.length > 1 && h('span', { class: 'meta-chip' }, list.length + ' attempts'))
      ]),
      h('div', { id: 'analysis-review-root' }, h('section', { class: 'report-card analysis-stage rs-review-section', id: 'question-review-section', css: stage(5) }, [
        h('div', { class: 'analysis-review-head' }, [h('div', null, [label('Question review'), h('h3', null, 'Review your answers'),
          h('p', { class: 'rs-review-sub' }, 'Each question with your answer, the correct option and the full solution.')]),
          h('div', { class: 'button-row' }, btn('Review answers', 'button button-secondary', function () { openReview(false); }, { id: 'load-question-review' }))]),
        h('div', { id: 'question-review-list', class: 'analysis-review-list' }),
        h('div', { class: 'button-row', id: 'question-review-more-row', css: { display: 'none', 'margin-top': '14px' } },
          btn('Load more questions', 'button button-secondary', function () { reviewPage(); }, { id: 'load-more-review' }))
      ])),
      signupHref('result-inline') && h('p', { class: 'helper-text pyq-inline-cta' }, ['Want a rank and percentile on full papers? ', signupLink('result-inline', 'Get 2 full UGEE mocks free on signup'), ', with rank, percentile and an AI coach.'])
    ]);
    root.analysis = a;
    setScreen(root, '.rs-hero h1', resultBar());
  }
  function trend(list, rid) {
    var max = Math.max.apply(null, list.map(function (x) { return x.score; }).concat([1])), all = mine().map(idOf), short = list.length > 4;
    var xl = list.map(function (x) { return (short ? '#' : 'Attempt ') + (all.indexOf(idOf(x)) + 1); });
    return h('div', { class: 'bar-trend has-x-labels', role: 'img', 'aria-label': 'Score per attempt on this paper: ' + list.map(function (x, i) { return xl[i] + ' ' + fmtMarks(x.score); }).join(', ') },
      list.map(function (x, i) {
        var ratio = Math.max(0, Math.min(1, x.score / max));
        return h('span', { class: 'bar-trend-col' + (idOf(x) === rid ? ' is-latest' : ''), 'aria-hidden': 'true' }, [
          h('b', { class: 'bar-trend-value' }, fmtMarks(x.score)), h('i', { class: 'bar-trend-bar', css: { height: 'max(2px, calc((100% - 18px) * ' + ratio.toFixed(3) + '))' } }), h('small', { class: 'bar-trend-x' }, xl[i])]);
      }));
  }
  // The PYQ page sits under the site header, so the overlay carries its own way back.
  function resultBar(extra) {
    return h('header', { class: 'pyq-resultbar' }, h('div', { class: 'pyq-resultbar-inner' }, [brand(), h('div', { class: 'button-row' }, [extra, btn(extra ? 'Close' : 'Back to the paper', 'button button-secondary button-compact', closeOv)])]));
  }
  function retake() { lsSet(runKey(), null); run = null; openOv('exam'); renderInstructions(''); }

  // Portal review loader: 12 questions per page, then "Load more questions".
  function openReview(jump) {
    var sec = scr && scr.querySelector('#question-review-section');
    if (!sec) return;
    if (!scr.querySelector('.analysis-review-card')) reviewPage();
    if (jump) {
      var reduce = window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches;
      sec.scrollIntoView({ behavior: reduce ? 'auto' : 'smooth', block: 'start' });
    }
    focusIn(sec, '.analysis-review-card');
  }
  function reviewPage() {
    var items = scr.analysis.items, listEl = scr.querySelector('#question-review-list'), from = listEl.children.length;
    add(listEl, items.slice(from, from + 12).map(reviewCard));
    scr.querySelector('#load-question-review').style.display = 'none';
    scr.querySelector('#question-review-more-row').style.display = listEl.children.length < items.length ? 'flex' : 'none';
  }
  function solution(q) {
    return PARTS.filter(function (p) { return q[p[0]]; }).map(function (p) {
      return h('div', { class: 'analysis-solution', 'data-part': p[0] }, [h('h5', { class: 'analysis-solution-label' }, p[1]), h('div', { class: 'rich-text analysis-solution-body', lines: q[p[0]] })]);
    });
  }
  function reviewCard(it) {
    var q = it.q, L = function (i) { return LETTERS[i]; };
    var chip = it.st === 'correct' ? ['correct', '✓', 'Correct (+' + fmtMarks(q.marks) + ')', 'Correct answer']
      : it.st === 'wrong' ? ['incorrect', '✕', 'Incorrect (' + fmtSigned(q.neg) + ')', 'Incorrect answer'] : ['neutral', '○', 'Unanswered (0)', 'Unanswered'];
    var key = it.st === 'correct' ? ['You picked ' + L(it.sel), h('span', { class: 'key-good' }, 'Correct')]
      : it.sel !== null ? [['You picked ', h('span', { class: 'key-bad' }, L(it.sel))], ['Answer ', h('strong', null, L(q.answer))]]
        : ['Not answered', ['Answer ', h('strong', null, L(q.answer))]];
    if (it.t > 0) key.push(fmtDur(it.t));
    if (it.st === 'correct') key.push('+' + fmtMarks(q.marks));
    else if (it.st === 'wrong') key.push(q.neg ? fmtSigned(q.neg) : '0');
    return h('article', { class: 'analysis-review-card', tabindex: '-1' }, [
      h('div', { class: 'analysis-review-meta' }, [
        h('div', null, [label('Question ' + q.number + ' · ' + q.section), h('h4', null, q.topic)]),
        h('div', { class: 'analysis-review-badges' }, h('span', { class: 'answer-chip ' + chip[0], 'aria-label': 'Status: ' + chip[3] }, [h('span', { 'aria-hidden': 'true' }, chip[1]), ' ' + chip[2]]))
      ]),
      q.passage && (isLong(q.passage) ? h('div', { class: 'analysis-review-passage' }, [h('strong', null, 'Passage:'), h('div', { class: 'rich-text', lines: q.passage })]) : h('div', { class: 'analysis-review-lead rich-text', lines: q.passage })),
      h('div', { class: 'analysis-review-block rich-text', lines: q.prompt }),
      figs(q, 'analysis-review-images'),
      h('ol', { class: 'analysis-option-list' }, q.options.map(function (o, i) {
        var c = i === q.answer, s = i === it.sel;
        return h('li', { class: 'analysis-option' + (c && s ? ' is-selected-correct' : c ? ' is-correct' : s ? ' is-selected-wrong' : '') }, [
          h('span', { class: 'analysis-option-index' }, L(i)), h('div', { class: 'analysis-option-content' }, h('div', { class: 'rich-text', lines: o })),
          (c || s) && h('span', { class: 'analysis-option-tag' }, c && s ? 'Your answer · correct' : c ? 'Answer' : 'Your answer')
        ]);
      })),
      h('div', { class: 'analysis-review-key' }, key.map(function (x, i) { return [i ? [' ', h('span', { class: 'key-sep', 'aria-hidden': 'true' }, '·'), ' '] : '', x]; })),
      solution(q)
    ]);
  }

  /* ---------- signup sheet: once per tab session, after a result, quiet for 7 days after "Not now" ---------- */
  function maybeSheet() {
    if (!signupHref('result-sheet')) return;
    try { if (sessionStorage.getItem(P + 'sheet') === '1') return; } catch (e) { return; }
    var d = Number(lsGet('sheetDismissedAt'));
    if (d && Date.now() - d < QUIET_MS) return;
    setTimeout(function () {
      if (mode !== 'result' || !ov || modalOpen()) return;
      try { if (sessionStorage.getItem(P + 'sheet') === '1') return; sessionStorage.setItem(P + 'sheet', '1'); } catch (e) { return; }
      var node = h('div', { class: 'pyq-sup', role: 'dialog', 'aria-modal': 'false', 'aria-labelledby': 'pyq-sup-t' }, [
        label('Full UGEE mocks'),
        h('h2', { id: 'pyq-sup-t' }, 'Want a rank and percentile?'),
        h('p', null, 'Get 2 full UGEE mocks free on signup, with rank, percentile and an AI coach.'),
        h('div', { class: 'button-row' }, [
          h('a', { class: 'button button-primary', href: signupHref('result-sheet'), target: '_blank', rel: 'noopener', onclick: function () { unlayer(node); } }, 'Get 2 free mocks'),
          btn('Not now', 'button button-secondary', notNow)
        ])
      ]);
      function notNow() { lsSet('sheetDismissedAt', Date.now()); unlayer(node); }
      layer(node, notNow, null, false);
    }, 1200);
  }

  /* ---------- practice mode ---------- */
  function prKey() { return 'practice.' + paper.slug; }
  function prSave() { lsSet(prKey(), pr); }
  function openPractice(o) {
    o = o || {};
    pr = lsGet(prKey());
    if (!pr || pr.version !== paper.version || !pr.done || !pr.f) pr = { version: paper.version, done: {}, f: { sec: '', topic: '', diff: '', mist: false }, at: '' };
    prFrom = o.from || null;
    if (o.sec || o.topic || o.mistakes) pr.f = { sec: o.sec || '', topic: o.topic || '', diff: '', mist: !!o.mistakes };
    var src = prFrom || mine().slice(-1)[0];
    prMistakes = {};
    if (src) analyse(src).items.forEach(function (it) { if (it.st !== 'correct') prMistakes[it.q.id] = true; });
    if (o.from || o.sec || o.topic || o.mistakes) pr.at = '';
    // Deep link (#practice-<n>, from the PDF): no filters, so that question is in the list.
    if (o.at && qById[o.at]) { pr.f = { sec: '', topic: '', diff: '', mist: false }; pr.at = o.at; }
    prSave();
    openOv('practice');
    renderPractice('.pr-title');
  }
  function prList() {
    var f = pr.f;
    return qs.filter(function (q) {
      if (f.sec && q.section !== f.sec) return false;
      if (f.topic && q.topic.toLowerCase() !== f.topic.toLowerCase()) return false;
      if (f.diff && q.difficulty !== f.diff) return false;
      if (f.mist && !(prMistakes[q.id] || (pr.done[q.id] && !pr.done[q.id].ok))) return false;
      return true;
    });
  }
  function select2(lbl, value, opts, onchange) {
    var id = 'pr-f-' + lbl.toLowerCase();
    return h('label', { class: 'pr-field', for: id }, [h('span', null, lbl), h('select', { id: id, onchange: onchange }, opts.map(function (o) {
      return h('option', { value: o[0], selected: o[0] === value ? 'selected' : null }, o[1]);
    }))]);
  }
  function renderPractice(focusSel) {
    var list = prList(), q = qById[pr.at], i = list.indexOf(q);
    if (i < 0) { i = 0; q = list[0]; }
    pr.at = q ? q.id : '';
    prSave();
    prSel = null;
    prConf = '';
    var topics = [];
    qs.forEach(function (x) { if ((!pr.f.sec || x.section === pr.f.sec) && topics.indexOf(x.topic) < 0) topics.push(x.topic); });
    var diffs = ['easy', 'medium', 'hard'].filter(function (d) { return qs.some(function (x) { return x.difficulty === d; }); });
    var setF = function (k) { return function (e) { pr.f[k] = e.target.type === 'checkbox' ? e.target.checked : e.target.value; if (k === 'sec') pr.f.topic = ''; pr.at = ''; renderPractice('#' + e.target.id); }; };
    var nDone = Object.keys(pr.done).filter(function (id) { return qById[id]; }).length;
    var bar = resultBar(prFrom && btn('Back to result', 'button button-secondary button-compact', function () { showResult(prFrom, ''); }));
    var root = h('section', { class: 'rs-page pr-page' }, [
      h('div', null, [
        h('div', { class: 'pr-filters', role: 'group', 'aria-label': 'Filter questions' }, [
          select2('Section', pr.f.sec, [['', 'All sections']].concat(secs.map(function (s) { return [s.key, s.name]; })), setF('sec')),
          select2('Topic', pr.f.topic, [['', 'All topics']].concat(topics.map(function (t) { return [t, topicName(t)]; })), setF('topic')),
          diffs.length > 1 && select2('Difficulty', pr.f.diff, [['', 'Any difficulty']].concat(diffs.map(function (d) { return [d, d.charAt(0).toUpperCase() + d.slice(1)]; })), setF('diff')),
          h('label', { class: 'checkbox-row pr-mist', for: 'pr-f-mist' }, [h('input', { type: 'checkbox', id: 'pr-f-mist', checked: !!pr.f.mist, onchange: setF('mist') }), h('span', null, 'Only my mistakes')]),
          h('span', { class: 'pr-count', role: 'status' }, list.length + ' question' + (list.length === 1 ? '' : 's'))
        ]),
        q ? prCard(q, i, list) : h('div', { class: 'report-card pr-card pr-empty' }, [
          h('h2', { class: 'pr-title', tabindex: '-1' }, pr.f.mist ? 'No mistakes to practise here' : 'No questions match these filters'),
          h('p', null, pr.f.mist ? (mine().length ? 'Nothing you got wrong or left blank matches these filters.' : 'Sit the paper in the exam first, or check questions here, and your mistakes will show up.') : 'Try a wider filter.'),
          btn('Clear filters', 'button button-secondary', function () { pr.f = { sec: '', topic: '', diff: '', mist: false }; renderPractice('.pr-title'); })
        ]),
        nDone > 0 && h('p', { class: 'pr-sumlink' }, [nDone + ' question' + (nDone === 1 ? '' : 's') + ' checked so far. ', btn('See your summary', 'button button-secondary button-compact', function () { renderSummary(); })])
      ])
    ]);
    setScreen(root, focusSel, bar);
  }
  function prCard(q, i, list) {
    var done = pr.done[q.id], checked = !!done;
    var check = btn('Check answer', 'button button-primary', function () {
      if (prSel === null) return;
      var ok = prSel === q.answer;
      pr.done[q.id] = { c: prSel, ok: ok, conf: prConf };
      prSave();
      renderPractice('.pr-feedback');
    }, { disabled: true });
    var hintBox = q.hint && !checked ? h('div', { class: 'analysis-solution pr-hint', hidden: true }, [h('h5', { class: 'analysis-solution-label' }, 'Hint'), h('div', { class: 'rich-text analysis-solution-body', lines: q.hint })]) : null;
    var last = i === list.length - 1;
    var meta = [q.section, topicName(q.topic), q.difficulty && q.difficulty.charAt(0).toUpperCase() + q.difficulty.slice(1), q.recall === 'partial' ? 'Partly recalled' : q.recall === 'full' ? 'Full recall' : ''];
    return h('article', { class: 'report-card pr-card', 'aria-labelledby': 'pr-title' }, [
      h('div', { class: 'pr-head' }, [
        h('h2', { class: 'pr-title', id: 'pr-title', tabindex: '-1' }, 'Question ' + (i + 1) + ' of ' + list.length),
        h('span', { class: 'meta-chip' }, 'Paper Q' + q.number)
      ]),
      h('div', { class: 'pr-meta' }, meta.filter(Boolean).map(function (m, j) { return h('span', { class: 'meta-chip' + (j ? '' : ' is-key') }, m); })),
      q.passage && (isLong(q.passage) ? h('div', { class: 'analysis-review-passage' }, [h('strong', null, 'Passage:'), h('div', { class: 'rich-text', lines: q.passage })]) : h('div', { class: 'analysis-review-lead rich-text', lines: q.passage })),
      h('div', { class: 'analysis-review-block rich-text', lines: q.prompt }),
      figs(q, 'analysis-review-images'),
      h('div', { class: 'options exam-options pr-options', role: 'radiogroup', 'aria-labelledby': 'pr-title' }, q.options.map(function (o, j) {
        var cls = checked ? (j === q.answer ? (j === done.c ? ' is-selected-correct' : ' is-correct') : j === done.c ? ' is-selected-wrong' : '') : '';
        return h('label', { class: 'option-card exam-option' + cls + (checked && j === done.c ? ' is-selected' : '') }, [
          h('input', { type: 'radio', name: 'pr-ans', value: String(j), id: 'pyq-opt-' + j, checked: checked && j === done.c, disabled: checked, 'aria-label': 'Option ' + LETTERS[j],
            onchange: function (e) {
              prSel = j;
              check.disabled = false;
              [].forEach.call(e.target.closest('.pr-options').children, function (l, k) { l.classList.toggle('is-selected', k === j); });
            } }),
          h('span', { class: 'option-letter', 'aria-hidden': 'true' }, LETTERS[j]),
          h('span', { class: 'rich-text', lines: o }),
          checked && (j === q.answer || j === done.c) && h('span', { class: 'analysis-option-tag' }, j === q.answer ? 'Answer' : 'Your answer')
        ]);
      })),
      !checked && h('div', { class: 'pr-conf', role: 'group', 'aria-label': 'How sure are you? Optional' }, [h('span', null, 'How sure are you? (optional)'), CONF.map(function (c) {
        return h('button', { type: 'button', class: 'button button-secondary button-compact', 'aria-pressed': 'false', onclick: function (e) {
          prConf = prConf === c[0] ? '' : c[0];
          [].forEach.call(e.currentTarget.parentNode.querySelectorAll('button'), function (b) { b.setAttribute('aria-pressed', String(b === e.currentTarget && !!prConf)); });
        } }, c[1]);
      })]),
      checked && h('p', { class: 'pr-feedback ' + (done.ok ? 'is-ok' : 'is-bad'), role: 'status', tabindex: '-1' }, done.ok
        ? 'Correct. In the exam this earns ' + fmtSigned(q.marks) + '.'
        : 'Not quite. The answer is ' + LETTERS[q.answer] + '. In the exam this answer would cost ' + (q.neg ? fmtMarks(-q.neg) : '0') + '.'),
      checked ? h('div', { class: 'pr-sol' }, PARTS.filter(function (p) { return q[p[0]]; }).map(function (p) {
        return h('details', { class: 'analysis-solution pr-part', open: p[0] === 'explanation' ? true : null }, [h('summary', { class: 'analysis-solution-label' }, p[1]), h('div', { class: 'rich-text analysis-solution-body', lines: q[p[0]] })]);
      })) : hintBox,
      h('div', { class: 'action-row pr-actions' }, [
        btn('Previous', 'button button-secondary', function () { pr.at = list[i - 1].id; renderPractice('.pr-title'); }, { disabled: i === 0, 'data-key': 'p', 'aria-keyshortcuts': 'P' }),
        !checked && hintBox && btn('Show hint', 'button button-secondary', function (e) { hintBox.hidden = !hintBox.hidden; e.currentTarget.textContent = hintBox.hidden ? 'Show hint' : 'Hide hint'; }),
        checked ? btn('Try again', 'button button-secondary', function () { delete pr.done[q.id]; prSave(); renderPractice('.pr-title'); }) : check,
        last ? btn('Finish', 'button button-primary', renderSummary, { 'data-key': 'n' })
          : btn('Next', checked ? 'button button-primary' : 'button button-secondary', function () { pr.at = list[i + 1].id; renderPractice('.pr-title'); }, { 'data-key': 'n', 'aria-keyshortcuts': 'N' })
      ])
    ]);
  }
  // Skip coach: which confidence tags paid off under this paper's marking.
  function renderSummary() {
    var ids = Object.keys(pr.done).filter(function (id) { return qById[id]; });
    var ok = ids.filter(function (id) { return pr.done[id].ok; }).length;
    var rows = CONF.map(function (c) {
      var g = ids.filter(function (id) { return pr.done[id].conf === c[0]; });
      var right = g.filter(function (id) { return pr.done[id].ok; }).length;
      var net = round(g.reduce(function (t, id) { var q = qById[id]; return t + (pr.done[id].ok ? q.marks : q.neg); }, 0), 2);
      var advice = !g.length ? '' : net < 0 ? 'In the exam, leave questions like these blank: they would have cost you marks.'
        : net > 0 ? 'Keep answering questions like these in the exam.' : 'These broke even. Answer only when you can rule out two options.';
      return { label: c[1], n: g.length, right: right, net: net, advice: advice };
    }).filter(function (r) { return r.n; });
    var root = h('section', { class: 'rs-page pr-page' }, [
      h('div', null, h('div', { class: 'report-card pr-card' }, [
        label('Practice summary'),
        h('h2', { class: 'pr-title', tabindex: '-1' }, ok + ' of ' + ids.length + ' correct'),
        h('p', null, 'You have checked ' + ids.length + ' of ' + qs.length + ' questions on this paper.'),
        h('h3', { class: 'pr-sub' }, 'Skip coach'),
        rows.length ? h('ul', { class: 'pr-skip' }, rows.map(function (r) {
          return h('li', null, [h('strong', null, r.label), h('span', null, r.right + ' of ' + r.n + ' correct, net ' + fmtSigned(r.net) + ' marks'), h('em', null, r.advice)]);
        })) : h('p', { class: 'rs-muted' }, 'Tag your answers Sure, 50-50 or Guess before you check them. The skip coach then shows which kind of answer is worth the risk under negative marking.'),
        h('div', { class: 'pr-actions' }, [
          btn('Keep practising', 'button button-primary', function () { renderPractice('.pr-title'); }),
          btn('Clear practice progress', 'button button-secondary', function () { pr.done = {}; pr.at = ''; prSave(); renderPractice('.pr-title'); })
        ]),
        signupHref('practice-end') && h('p', { class: 'helper-text pyq-inline-cta' }, ['Ready for a full paper with a rank? ', signupLink('practice-end', 'Get 2 full UGEE mocks free on signup'), ', with rank, percentile and an AI coach.'])
      ]))
    ]);
    setScreen(root, '.pr-title', resultBar());
  }

  /* ---------- page: buttons, history, hub ---------- */
  function historyRows(list, onPage) {
    return h('ul', { class: 'pyq-hist-list' }, list.map(function (x) {
      var id = idOf(x), base = '/pyq/' + encodeURIComponent(x.slug), miss = (x.wrong || 0) + (x.blank || 0);
      return h('li', null, [
        h('div', { class: 'pyq-hist-main' }, [
          onPage ? h('strong', null, fmtDate(x.finishedAt)) : h('a', { href: base }, x.title || x.slug),
          h('span', null, (onPage ? '' : fmtDate(x.finishedAt) + ' · ') + 'Score ' + fmtMarks(x.score) + ' / ' + fmtMarks(x.max) + ' · ' + x.correct + ' correct, ' + x.wrong + ' wrong, ' + x.blank + ' left blank')
        ]),
        h('div', { class: 'pyq-hist-actions' }, onPage ? [
          btn('View result', 'btn btn-secondary btn-compact', function () { showResult(x, ''); }),
          miss > 0 && btn('Practise mistakes', 'btn btn-secondary btn-compact', function () { openPractice({ mistakes: true, from: x }); })
        ] : [
          h('a', { class: 'btn btn-secondary btn-compact', href: base + '#pyq-result-' + id }, 'View result'),
          miss > 0 && h('a', { class: 'btn btn-secondary btn-compact', href: base + '#pyq-mistakes-' + id }, 'Retry wrong only')
        ])
      ]);
    }));
  }
  function refreshPage() {
    if (!paper) return;
    var r = lsGet(runKey()), b = document.querySelector('[data-pyq-start="exam"]');
    if (b) b.textContent = r && r.version === paper.version ? 'Resume the exam' : 'Sit this paper in the exam';
    var el = document.querySelector('[data-pyq-history]'), list = mine().reverse();
    if (!el) return;
    el.textContent = '';
    el.hidden = !list.length;
    if (list.length) add(el, [h('h2', { class: 'pyq-hist-title' }, 'Your attempts'), h('p', { class: 'pyq-hist-note' }, 'Saved in this browser only.'), historyRows(list.slice(0, 10), true)]);
  }
  function renderHub(el) {
    var list = attempts().reverse(), su = el.getAttribute('data-signup') || '';
    el.textContent = '';
    add(el, [
      h('h2', { class: 'pyq-hist-title' }, 'My attempts'),
      h('p', { class: 'pyq-hist-note' }, 'Saved in this browser only. Clearing your browser data removes them.'),
      list.length ? historyRows(list, false) : h('p', { class: 'pyq-hist-empty' }, 'No attempts in this browser yet. Open a paper and sit it in the exam screen.'),
      /^https?:\/\//i.test(su) && h('p', { class: 'pyq-inline-cta' }, ['Want a rank and percentile? ', h('a', { href: su + (su.indexOf('?') < 0 ? '?' : '&') + 'utm_content=hub', target: '_blank', rel: 'noopener' }, 'Get 2 full UGEE mocks free on signup'), ', with rank, percentile and an AI coach.'])
    ]);
    el.hidden = false;
  }

  function onKey(e) {
    if (!ov) return;
    if (e.key === 'Escape' && stack.length) {
      var top = stack[stack.length - 1];
      if (top.onEsc) { e.preventDefault(); top.onEsc(); }
      return;
    }
    if (modalOpen() || e.ctrlKey || e.metaKey || e.altKey || !scr) return;
    var t = e.target, tag = t && t.tagName;
    if (tag === 'TEXTAREA' || tag === 'SELECT' || (tag === 'INPUT' && t.type !== 'radio' && t.type !== 'checkbox')) return;
    var n = Number(e.key), k = String(e.key).toLowerCase(), el;
    if (n >= 1 && n <= 6) el = scr.querySelector('input[type="radio"][value="' + (n - 1) + '"]');
    else if (k === 'n' || k === 'm' || k === 'p') el = scr.querySelector('[data-key="' + k + '"]');
    if (el && !el.disabled) { e.preventDefault(); el.click(); }
  }
  function onHidden() {
    if (mode === 'exam' && run) { flush(); saveRun(); qStart = 0; }
  }

  function init() {
    var hub = document.querySelector('[data-pyq-hub]');
    if (hub) try { renderHub(hub); } catch (e) { /* the hub page still works without the list */ }
    var node = document.getElementById('pyq-data');
    app = document.getElementById('pyq-app');
    if (!node) return;
    try { loadPaper(node.textContent); } catch (e) {
      paper = null;
      var row = app && app.querySelector('.pyq-cta-row');
      if (row) row.parentNode.insertBefore(h('p', { class: 'pyq-note is-error', role: 'status' }, 'The exam and practice tools could not load for this paper. All questions and solutions are below.'), row.nextSibling);
      return;
    }
    [].forEach.call(document.querySelectorAll('[data-pyq-start]'), function (b) {
      b.disabled = false;
      b.addEventListener('click', function () { if (b.getAttribute('data-pyq-start') === 'practice') openPractice({}); else startExam(); });
    });
    document.addEventListener('keydown', onKey);
    document.addEventListener('fullscreenchange', fsSync);
    document.addEventListener('webkitfullscreenchange', fsSync);
    document.addEventListener('visibilitychange', function () {
      if (document.hidden) onHidden();
      else if (mode === 'exam' && run) { qStart = Date.now(); tick(); }
    });
    window.addEventListener('pagehide', onHidden);
    window.addEventListener('popstate', function () { if (ov) { pushed = false; shut(); } });
    refreshPage();
    // #practice-12 (the PDF's per-question links) opens practice at paper question 12.
    var dl = /^#practice-(\d+)$/.exec(location.hash);
    if (dl) {
      try { history.replaceState(history.state, '', location.pathname + location.search); } catch (e) { /* keep the hash */ }
      var dq = qs.filter(function (x) { return x.number === Number(dl[1]); })[0];
      return openPractice(dq ? { at: dq.id } : {});
    }
    var m = /^#pyq-(result|mistakes)-(\d+)$/.exec(location.hash), r = lsGet(runKey());
    if (m) {
      var rec = mine().filter(function (x) { return idOf(x) === m[2]; })[0];
      try { history.replaceState(history.state, '', location.pathname + location.search); } catch (e) { /* keep the hash */ }
      if (rec) return m[1] === 'result' ? showResult(rec, '') : openPractice({ mistakes: true, from: rec });
    }
    if (r && r.open) startExam();
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init); else init();
})();
