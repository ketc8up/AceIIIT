// Contact page: a "Copy" button beside each address. Shown only where the Clipboard API works.
(function () {
  var status = document.querySelector('.st-copied');
  if (!navigator.clipboard || !window.isSecureContext) return;
  document.querySelectorAll('[data-copy]').forEach(function (btn) {
    btn.hidden = false;
    btn.addEventListener('click', function () {
      var addr = btn.getAttribute('data-copy');
      navigator.clipboard.writeText(addr).then(function () {
        btn.textContent = 'Copied';
        if (status) status.textContent = addr + ' copied to the clipboard.';
        setTimeout(function () { btn.textContent = 'Copy'; }, 1800);
      }, function () { btn.hidden = true; });
    });
  });
})();
