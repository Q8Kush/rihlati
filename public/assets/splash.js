// شاشة الافتتاح المتحركة: تظهر عند فتح التطبيق، وتختفي وحدها (أقصر لو اتفتحت قبل شوية في نفس الجلسة)
(function () {
  var root = document.documentElement;
  var seen = false;
  try { seen = sessionStorage.getItem('rh_splash' + location.pathname) === '1'; sessionStorage.setItem('rh_splash' + location.pathname, '1'); } catch (e) { /* التخزين مقفول */ }
  var reduce = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  if (seen) { root.classList.add('no-splash'); return; }
  var wait = reduce ? 500 : 2100;
  var start = Date.now();
  function hide() {
    var el = document.getElementById('splash');
    if (!el) return;
    el.classList.add('out');
    setTimeout(function () { if (el.parentNode) el.parentNode.removeChild(el); }, 600);
  }
  function arm() {
    var el = document.getElementById('splash');
    if (el) el.addEventListener('click', hide);
    setTimeout(hide, Math.max(0, wait - (Date.now() - start)));
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', arm); else arm();
})();
