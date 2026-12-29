/**
 * karvon-credit.js — the "Powered by KARVON.STUDIO" credit in the footer.
 * The KARVON mark's facets loop continuously (assemble, hold, scatter), but only
 * while the credit is on screen. Without this script the mark simply shows assembled.
 *
 * It also keeps the copyright line current on every page: the first year stays
 * and the present year is added after it (2026, then 2026–2027, and so on).
 */
(function () {
  'use strict';

  var year = new Date().getFullYear();
  document.querySelectorAll('.footer-bottom .copyright').forEach(function (line) {
    line.textContent = line.textContent.replace(/\b(20\d\d)\b/, function (first) {
      return year > +first ? first + '\u2013' + year : first;
    });
  });

  var credits = document.querySelectorAll('.karvon-credit');
  if (!credits.length || !('IntersectionObserver' in window)) return;
  if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;

  var io = new IntersectionObserver(function (entries) {
    entries.forEach(function (entry) {
      entry.target.classList.toggle('is-in', entry.isIntersecting);
    });
  }, { threshold: 0.2 });

  credits.forEach(function (credit) {
    credit.classList.add('is-armed');
    io.observe(credit);
  });
})();
