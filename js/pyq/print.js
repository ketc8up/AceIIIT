/* Print view (/pyq/<slug>/print): QR code, the "Save as PDF / Print" button, and the
   automatic print dialog when the page is opened from the paper's "Download PDF" button
   (?print=1). Printing waits for the web fonts (KaTeX maths) and every image. No inline
   script on the page (CSP script-src 'self'). */
(function () {
  'use strict';

  // A4 text column: 210mm - 2 x 14mm margins = 182mm, about 688 CSS px.
  var PRINT_WIDTH = 680;

  function drawQr() {
    var el = document.querySelector('[data-qr]');
    if (!el || typeof window.qrcode !== 'function') return;
    var q = window.qrcode(0, 'M');
    q.addData(el.getAttribute('data-qr'));
    q.make();
    el.innerHTML = q.createSvgTag({ cellSize: 3, margin: 0 });
  }

  /** Shrinks a display formula that is wider than the A4 text column (or the screen column). */
  function fitMath() {
    var blocks = document.querySelectorAll('.pyq-print .katex-display > .katex');
    Array.prototype.forEach.call(blocks, function (k) {
      k.style.fontSize = '';
      var box = k.parentNode;
      var limit = Math.min(box.clientWidth || PRINT_WIDTH, PRINT_WIDTH);
      // KaTeX makes a display formula a block as wide as the column: measure it shrink-wrapped.
      k.style.display = 'inline-block';
      var natural = k.getBoundingClientRect().width;
      k.style.display = '';
      if (natural > limit && natural > 0) {
        var size = parseFloat(window.getComputedStyle(k).fontSize) || 16;
        k.style.fontSize = (size * Math.max(0.5, (limit - 4) / natural)).toFixed(2) + 'px';
      }
    });
  }

  function whenReady() {
    var fonts = document.fonts && document.fonts.ready ? document.fonts.ready : Promise.resolve();
    var images = Array.prototype.map.call(document.images, function (img) {
      if (img.complete) return Promise.resolve();
      return new Promise(function (done) {
        img.addEventListener('load', done, { once: true });
        img.addEventListener('error', done, { once: true });
      });
    });
    return Promise.all([fonts].concat(images)).then(function () {
      fitMath();
    });
  }

  function printNow() {
    whenReady().then(function () {
      window.requestAnimationFrame(function () {
        window.print();
      });
    });
  }

  drawQr();
  var button = document.querySelector('[data-pyq-print]');
  if (button) button.addEventListener('click', printNow);
  window.addEventListener('beforeprint', fitMath);

  var auto = /(?:^|[?&])print=1(?:&|$)/.test(window.location.search);
  function onLoad() {
    whenReady();
    if (auto) printNow();
  }
  if (document.readyState === 'complete') onLoad();
  else window.addEventListener('load', onLoad, { once: true });
})();
