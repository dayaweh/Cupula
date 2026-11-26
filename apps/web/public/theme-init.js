(function () {
  var root = document.documentElement;
  var theme = 'system';
  var density = 'comfortable';
  try {
    theme = window.localStorage.getItem('cupula.theme') || theme;
    density = window.localStorage.getItem('cupula.density') || density;
  } catch {}
  var systemDark =
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(prefers-color-scheme: dark)').matches;
  var dark = theme === 'dark' || (theme !== 'light' && systemDark);
  root.setAttribute('data-theme', dark ? 'dark' : 'light');
  root.setAttribute('data-density', density === 'compact' ? 'compact' : 'comfortable');
})();
