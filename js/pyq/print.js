/* PDF booklet (/pyq/<slug>/print): QR codes, the "Save as PDF / Print" button with steps for
   this device, a copy-link fallback inside in-app browsers, and the automatic print dialog
   when the page is opened from the paper's "Download PDF" button (?print=1). Printing waits
   for the web fonts (KaTeX maths) and every image. No inline script on the page (CSP
   script-src 'self'). */
(function () {
  'use strict';

  var ua = navigator.userAgent || '';
  var ios = /iPad|iPhone|iPod/.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1);
  var android = /Android/i.test(ua);
  // In-app browsers (Instagram, Facebook, WhatsApp, Telegram...) cannot print: Android
  // WebViews mark themselves "; wv)", iOS WebViews leave out "Safari/".
  var inApp = /Instagram|FBAN|FBAV|FB_IAB|FBIOS|WhatsApp|Telegram|Snapchat|LinkedInApp|Line\//i.test(ua) ||
    (android && /; wv\)/.test(ua)) ||
    (ios && !/Safari\//.test(ua)) ||
    typeof window.print !== 'function';

  function steps() {
    if (ios) return 'Tap Save as PDF / Print. On the print screen, tap Share, then Save to Files.';
    if (android) return 'Tap Save as PDF / Print. At the top, choose Save as PDF as the printer, then tap the PDF button.';
    if (/Firefox\//.test(ua)) return 'In the print window, choose Save to PDF as the printer.';
    if (/Safari\//.test(ua) && !/Chrome|Chromium|Edg\//.test(ua)) return 'In the print window, open the PDF menu at the bottom and choose Save as PDF.';
    return 'In the print window, choose Save as PDF as the destination. Under More settings, turn off Headers and footers.';
  }

  function drawQr() {
    if (typeof window.qrcode !== 'function') return;
    Array.prototype.forEach.call(document.querySelectorAll('[data-qr]'), function (el) {
      var q = window.qrcode(0, 'M');
      q.addData(el.getAttribute('data-qr'));
      q.make();
      el.innerHTML = q.createSvgTag({ cellSize: 3, margin: 0 });
    });
  }

  /** Shrinks each display formula that is wider than its A4 column. html.pb-measure lays the
      booklet out at print size for the measurement; sizes are set in em, so they hold on paper. */
  function fitMath() {
    var list = Array.prototype.slice.call(document.querySelectorAll('.pyq-print .katex-display > .katex'));
    if (!list.length) return;
    var root = document.documentElement;
    root.classList.add('pb-measure');
    list.forEach(function (k) { k.style.fontSize = ''; k.style.display = 'inline-block'; });
    var sizes = list.map(function (k) {
      var own = parseFloat(window.getComputedStyle(k).fontSize) || 16;
      var parent = parseFloat(window.getComputedStyle(k.parentNode).fontSize) || own;
      return { natural: k.getBoundingClientRect().width, limit: k.parentNode.clientWidth, em: own / parent };
    });
    list.forEach(function (k, i) {
      var s = sizes[i];
      k.style.display = '';
      if (s.natural > s.limit && s.limit > 0) k.style.fontSize = (s.em * Math.max(0.5, (s.limit - 4) / s.natural)).toFixed(3) + 'em';
    });
    root.classList.remove('pb-measure');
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
    return Promise.all([fonts].concat(images)).then(fitMath);
  }

  function printNow() {
    whenReady().then(function () {
      window.requestAnimationFrame(function () { window.print(); });
    });
  }

  function copyLink(button, input) {
    var done = function () { button.textContent = 'Copied'; };
    var fallback = function () {
      input.focus();
      input.select();
      input.setSelectionRange(0, input.value.length);
      try { if (document.execCommand('copy')) done(); } catch (e) { /* the link stays selected to copy by hand */ }
    };
    if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(input.value).then(done, fallback);
    else fallback();
  }

  drawQr();
  var button = document.querySelector('[data-pyq-print]');
  var help = document.querySelector('[data-pyq-print-help]');
  var box = document.querySelector('[data-pyq-inapp]');
  var input = document.querySelector('[data-pyq-link]');
  var copy = document.querySelector('[data-pyq-copy]');
  if (input) input.value = window.location.origin + window.location.pathname;
  if (inApp) {
    if (button) button.hidden = true;
    if (help) help.hidden = true;
    if (box) box.hidden = false;
    if (copy && input) copy.addEventListener('click', function () { copyLink(copy, input); });
  } else {
    if (help) help.textContent = steps();
    if (button) button.addEventListener('click', printNow);
  }
  window.addEventListener('beforeprint', fitMath);

  // Auto-print only where a script may open the print dialog by itself: not in in-app
  // browsers, and not on iPhone or iPad, where the button (a tap) opens it reliably.
  var auto = /(?:^|[?&])print=1(?:&|$)/.test(window.location.search) && !inApp && !ios;
  function onLoad() {
    if (auto) printNow();
    else whenReady();
  }
  if (document.readyState === 'complete') onLoad();
  else window.addEventListener('load', onLoad, { once: true });
})();
