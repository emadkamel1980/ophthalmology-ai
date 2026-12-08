// Runs before first paint: applies saved language/theme so nothing flashes.
(function () {
  try {
    var LANGS = ['en', 'ar', 'fr'];
    var THEMES = ['dark', 'light', 'system'];
    var params = new URLSearchParams(window.location.search);
    // /ar and /fr are the Arabic and French addresses of the survey; on / the saved choice applies.
    var fromPath = /^\/(ar|fr)\/?$/.exec(window.location.pathname);
    var lang = (fromPath && fromPath[1]) || params.get('lang') || localStorage.getItem('oai.lang') || 'en';
    if (LANGS.indexOf(lang) < 0) lang = 'en';
    var pref = localStorage.getItem('oai.theme') || 'dark';
    if (THEMES.indexOf(pref) < 0) pref = 'dark';
    var resolved =
      pref === 'system' ? (window.matchMedia('(prefers-color-scheme: light)').matches ? 'light' : 'dark') : pref;
    var root = document.documentElement;
    root.lang = lang;
    root.dir = lang === 'ar' ? 'rtl' : 'ltr';
    root.setAttribute('data-theme', resolved);
    root.setAttribute('data-theme-pref', pref);
  } catch (e) {
    /* storage may be unavailable; defaults stay */
  }
})();
