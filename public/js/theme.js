// Runs before the page draws (classic script in <head>) so there's no flash of the wrong theme.
// Saved choice: 'light' | 'dark' | 'system' (default). Also restores "larger text".
(function () {
  var root = document.documentElement;
  var media = window.matchMedia ? window.matchMedia('(prefers-color-scheme: dark)') : null;
  function saved(key) { try { return localStorage.getItem(key); } catch (e) { return null; } }
  function apply() {
    var choice = saved('kindred-theme') || 'system';
    var dark = choice === 'dark' || (choice === 'system' && media && media.matches);
    root.setAttribute('data-theme', dark ? 'dark' : 'light');
    var meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.setAttribute('content', dark ? '#000000' : '#FFFFFF');
  }
  apply();
  if (saved('kindred-large-text') === '1') root.classList.add('large-text');
  if (media && media.addEventListener) media.addEventListener('change', apply);
  window.kindredApplyTheme = apply;
  // Page-to-page transitions are a nice-to-have: if the browser skips one (e.g. during a quick redirect), ignore it.
  function quiet(e) {
    var vt = e.viewTransition;
    if (!vt) return;
    ['ready', 'finished', 'updateCallbackDone'].forEach(function (k) { if (vt[k] && vt[k].catch) vt[k].catch(function () {}); });
  }
  window.addEventListener('pagereveal', quiet);
  // A page that redirects straight away (signed in → dashboard) shouldn't animate at all.
  window.addEventListener('pageswap', function (e) {
    quiet(e);
    if (e.viewTransition && performance.now() < 1500 && e.viewTransition.skipTransition) e.viewTransition.skipTransition();
  });
})();
