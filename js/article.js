/**
 * article.js: reading progress bar and table-of-contents behaviour on guide pages.
 * Progressive enhancement only; the pages read fine without it.
 */
(function () {
  'use strict';

  var article = document.querySelector('.pg-article');
  if (!article) return;

  // Progress bar fills as the reader moves through the article.
  var bar = document.querySelector('.pg-progress');
  if (bar) {
    var ticking = false;
    var update = function () {
      var rect = article.getBoundingClientRect();
      var total = rect.height - window.innerHeight * 0.6;
      var read = total > 0 ? Math.min(1, Math.max(0, -rect.top / total)) : 1;
      bar.style.setProperty('--read', read.toFixed(4));
      ticking = false;
    };
    window.addEventListener('scroll', function () {
      if (!ticking) { ticking = true; window.requestAnimationFrame(update); }
    }, { passive: true });
    window.addEventListener('resize', update);
    update();
  }

  var toc = document.querySelector('.pg-toc');
  if (!toc) return;

  // Contents start open beside the article on wide screens, collapsed above it on phones.
  var wide = window.matchMedia('(min-width: 1024px)');
  var syncOpen = function () { toc.open = wide.matches; };
  syncOpen();
  if (wide.addEventListener) wide.addEventListener('change', syncOpen);

  // On phones, close the contents after a jump so the section is visible.
  toc.addEventListener('click', function (e) {
    if (e.target.closest('a') && !wide.matches) toc.open = false;
  });

  // Highlight the section being read.
  if (!('IntersectionObserver' in window)) return;
  var links = {};
  toc.querySelectorAll('a[href^="#"]').forEach(function (a) {
    links[decodeURIComponent(a.getAttribute('href').slice(1))] = a;
  });
  var current = null;
  var observer = new IntersectionObserver(function (entries) {
    entries.forEach(function (entry) {
      if (!entry.isIntersecting) return;
      var link = links[entry.target.id];
      if (!link) return;
      if (current) current.classList.remove('is-active');
      link.classList.add('is-active');
      current = link;
    });
  }, { rootMargin: '0px 0px -70% 0px' });
  article.querySelectorAll('h2[id]').forEach(function (h) { observer.observe(h); });
})();
