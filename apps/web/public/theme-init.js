// Anti-flash: roda antes da primeira pintura, como script clássico da própria
// origem (a CSP do app não permite script inline). Lê as preferências salvas e
// marca o <html>. As chaves são as mesmas de THEME_STORAGE_KEY e
// DENSITY_STORAGE_KEY em @cupula/ui.
(function () {
  var root = document.documentElement;
  var theme = 'system';
  var density = 'comfortable';
  try {
    theme = window.localStorage.getItem('cupula.theme') || theme;
    density = window.localStorage.getItem('cupula.density') || density;
  } catch {
    // Sem acesso ao armazenamento: vale o padrão.
  }
  var systemDark =
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(prefers-color-scheme: dark)').matches;
  var dark = theme === 'dark' || (theme !== 'light' && systemDark);
  root.setAttribute('data-theme', dark ? 'dark' : 'light');
  root.setAttribute('data-density', density === 'compact' ? 'compact' : 'comfortable');
})();
