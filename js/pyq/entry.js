/*
 * Direct entry from the PYQ hub: /pyq/<slug>#exam opens the exam, #practice opens
 * practice. Runs after app.js (both deferred, in order), so the buttons are ready.
 */
(function () {
  'use strict';
  var want = { '#exam': 'exam', '#practice': 'practice' }[location.hash];
  if (!want) return;
  try { history.replaceState(history.state, '', location.pathname + location.search); } catch (e) { /* keep the hash */ }
  var b = document.querySelector('[data-pyq-start="' + want + '"]');
  if (!b || b.disabled) return;
  // app.js already reopens an exam left half way; do not start it twice.
  var slug = (document.getElementById('pyq-app') || {}).getAttribute ? document.getElementById('pyq-app').getAttribute('data-slug') : '';
  if (want === 'exam' && slug) {
    try {
      var r = JSON.parse(localStorage.getItem('aceiiit.pyq.v1.run.' + slug) || 'null');
      if (r && r.open) return;
    } catch (e) { /* storage blocked: start normally */ }
  }
  b.click();
})();
