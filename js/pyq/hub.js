/*
 * PYQ hub: under each paper, one line with this browser's progress (attempts, best
 * score, questions practised, an exam left half way). Shown only when there is progress;
 * a first visit sees no empty counters. Reads localStorage only (keys from
 * docs/pyq/CONTRACT.md) and never writes. No innerHTML: values go in with textContent.
 */
(function () {
  'use strict';
  var P = 'aceiiit.pyq.v1.';

  function get(k) {
    try {
      var v = localStorage.getItem(P + k);
      return v == null ? null : JSON.parse(v);
    } catch (e) { return null; }
  }
  function marks(n) { return String(Math.round((Number(n) || 0) * 100) / 100); }
  function el(tag, cls, text) {
    var x = document.createElement(tag);
    if (cls) x.className = cls;
    if (text != null) x.textContent = text;
    return x;
  }
  function link(href, text) {
    var a = el('a', null, text);
    a.href = href;
    return a;
  }

  function init() {
    var raw = get('attempts');
    var attempts = (Array.isArray(raw) ? raw : []).filter(function (a) {
      return a && a.slug && a.finishedAt && Number(a.max) > 0;
    });

    Array.prototype.forEach.call(document.querySelectorAll('[data-pyqh-paper]'), function (card) {
      var slug = card.getAttribute('data-pyqh-paper');
      var total = Number(card.getAttribute('data-total')) || 0;
      var box = card.querySelector('[data-pyqh-mine]');
      if (!box) return;
      var base = '/pyq/' + encodeURIComponent(slug);

      var mine = attempts.filter(function (a) { return a.slug === slug; })
        .sort(function (a, b) { return Date.parse(b.finishedAt) - Date.parse(a.finishedAt); });
      var pr = get('practice.' + slug);
      var done = pr && pr.done && typeof pr.done === 'object' ? Math.min(Object.keys(pr.done).length, total) : 0;
      var run = get('run.' + slug);
      var open = !!(run && run.open);
      if (!mine.length && !done && !open) return;

      var parts = [];
      if (open) parts.push('exam in progress');
      if (mine.length) {
        var best = mine.reduce(function (b, a) { return Number(a.score) > Number(b.score) ? a : b; });
        parts.push((mine.length === 1 ? '1 attempt' : mine.length + ' attempts') + ', best ' + marks(best.score) + ' / ' + marks(best.max));
      }
      if (done) parts.push('practised ' + done + ' of ' + total);
      box.appendChild(document.createTextNode(parts.join(' \u00b7 ')));
      if (open) box.appendChild(link(base, 'Resume \u2192'));
      else if (mine.length) box.appendChild(link(base + '#pyq-result-' + Date.parse(mine[0].finishedAt), 'Last result \u2192'));
      box.hidden = false;
    });
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();
