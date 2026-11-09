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
})();
