"use strict";
(function () {
  var THEMES = ['light', 'dark', 'wood', 'sage', 'sakura', 'christmas', 'doomsday'];
  var BASE = ['light', 'dark', 'wood', 'sage', 'sakura'];
  function read(key) { try { return localStorage.getItem(key); } catch (e) { return null; } }
  function write(key, value) { try { localStorage.setItem(key, value); } catch (e) {} }
  function manilaDate(now) {
    try {
      var parts = new Intl.DateTimeFormat('en-US', { timeZone: 'Asia/Manila', year: 'numeric', month: 'numeric', day: 'numeric' }).formatToParts(now);
      var values = {}; parts.forEach(function (part) { values[part.type] = Number(part.value); });
      return values;
    } catch (e) {
      // Manila is UTC+8, with no daylight-saving changes in the supported period.
      var local = new Date(now.getTime() + 8 * 60 * 60 * 1000);
      return { year: local.getUTCFullYear(), month: local.getUTCMonth() + 1, day: local.getUTCDate() };
    }
  }
  function automaticTheme(now) {
    var date = manilaDate(now || new Date());
    if (date.year === 2026 && date.month === 12 && date.day <= 24) return 'doomsday';
    if (date.month === 12) return 'christmas';
    var previous = read('smc-theme');
    return BASE.indexOf(previous) >= 0 ? previous : 'light';
  }
  function mode() { return read('smc-theme-mode') === 'manual' ? 'manual' : 'auto'; }
  function refresh() {
    var selection = read('smc-theme');
    var theme = mode() === 'manual' && THEMES.indexOf(selection) >= 0 ? selection : automaticTheme(new Date());
    var doc = document.documentElement;
    var changed = doc.getAttribute('data-theme') !== theme || doc.getAttribute('data-theme-mode') !== mode();
    doc.setAttribute('data-theme', theme);
    doc.setAttribute('data-theme-mode', mode());
    var label = theme === 'doomsday' ? 'Avengers: Doomsday · Seasonal edition' : theme === 'christmas' ? 'Christmas · Seasonal edition' : '';
    document.querySelectorAll('[data-season-label]').forEach(function (el) { el.textContent = label; el.hidden = !label; });
    if (changed && typeof CustomEvent === 'function') document.dispatchEvent(new CustomEvent('smc-theme-change'));
    return theme;
  }
  function select(value) {
    if (value === 'auto') write('smc-theme-mode', 'auto');
    else if (THEMES.indexOf(value) >= 0) { write('smc-theme', value); write('smc-theme-mode', 'manual'); }
    return refresh();
  }
  window.SMCTheme = { refresh: refresh, select: select, mode: mode, automaticTheme: automaticTheme };
  document.documentElement.setAttribute('data-animations', read('smc-theme-animations') === 'off' ? 'off' : 'on');
  refresh();
  document.addEventListener('DOMContentLoaded', function () {
    refresh(); var y = document.getElementById('sfYear'); if (y) y.textContent = new Date().getFullYear();
  });
  document.addEventListener('visibilitychange', function () { if (!document.hidden) refresh(); });
  window.addEventListener('storage', function (e) { if (e.key === 'smc-theme' || e.key === 'smc-theme-mode') refresh(); });
  window.setInterval(refresh, 60000);
})();
