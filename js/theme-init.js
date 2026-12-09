"use strict";
(function () {
  var THEMES = ['light', 'dark', 'wood', 'sage', 'sakura', 'christmas', 'doomsday'];
  var preview = null;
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
  function available(theme, now) {
    var d = manilaDate(now || new Date());
    if (theme === 'doomsday') return d.year < 2026 || (d.year === 2026 && (d.month < 12 || (d.month === 12 && d.day <= 24)));
    if (theme === 'christmas') return d.month === 12 && d.day <= 25;
    return true;
  }
  function automaticTheme(now) {
    var d = manilaDate(now || new Date());
    if (d.year === 2026 && d.month === 12 && d.day >= 16 && d.day <= 24) return 'doomsday';
    if (d.month === 12 && d.day <= 25) return 'christmas';
    var previous = read('smc-base-theme');
    if (BASE.indexOf(previous) < 0) previous = read('smc-theme');
    return BASE.indexOf(previous) >= 0 ? previous : 'light';
  }
  function mode() {
    var manual = read('smc-theme-mode') === 'manual', selected = read('smc-theme');
    return manual && THEMES.indexOf(selected) >= 0 && available(selected) ? 'manual' : 'auto';
  }
  function refresh() {
    var selection = read('smc-theme'), currentMode = mode();
    if (read('smc-theme-mode') === 'manual' && currentMode === 'auto') write('smc-theme-mode', 'auto');
    if (preview && !available(preview)) preview = null;
    var theme = preview || (currentMode === 'manual' && THEMES.indexOf(selection) >= 0 ? selection : automaticTheme(new Date()));
    if (preview) document.documentElement.setAttribute('data-theme-preview', preview);
    else document.documentElement.removeAttribute('data-theme-preview');
    var doc = document.documentElement, doom = available('doomsday') ? 'yes' : 'no', christmas = available('christmas') ? 'yes' : 'no';
    var changed = doc.getAttribute('data-theme') !== theme || doc.getAttribute('data-theme-mode') !== currentMode || doc.getAttribute('data-doom-available') !== doom || doc.getAttribute('data-christmas-available') !== christmas;
    doc.setAttribute('data-theme', theme); doc.setAttribute('data-theme-mode', currentMode);
    doc.setAttribute('data-doom-available', doom); doc.setAttribute('data-christmas-available', christmas);
    var label = theme === 'doomsday' ? 'Avengers: Doomsday · Seasonal edition' : theme === 'christmas' ? 'Christmas · Seasonal edition' : '';
    document.querySelectorAll('[data-season-label]').forEach(function (el) { el.textContent = label; el.hidden = !label; });
    if (changed && typeof CustomEvent === 'function') document.dispatchEvent(new CustomEvent('smc-theme-change'));
    return theme;
  }
  function select(value) {
    if (value === 'auto') write('smc-theme-mode', 'auto');
    else if (THEMES.indexOf(value) >= 0 && available(value)) { if (BASE.indexOf(value) >= 0) write('smc-base-theme', value); write('smc-theme', value); write('smc-theme-mode', 'manual'); }
    return refresh();
  }
  window.SMCTheme = { refresh: refresh, select: select, mode: mode, automaticTheme: automaticTheme, available: available, startPreview: function (theme) { if (THEMES.indexOf(theme) < 0 || !available(theme)) return false; preview = theme; refresh(); return true; }, endPreview: function () { preview = null; return refresh(); } };
  document.documentElement.setAttribute('data-animations', read('smc-theme-animations') === 'off' ? 'off' : 'on');
  refresh();
  document.addEventListener('DOMContentLoaded', function () {
    refresh(); var y = document.getElementById('sfYear'); if (y) y.textContent = new Date().getFullYear();
  });
  document.addEventListener('visibilitychange', function () { if (!document.hidden) refresh(); });
  window.addEventListener('storage', function (e) { if (e.key === 'smc-theme' || e.key === 'smc-theme-mode' || e.key === 'smc-base-theme') refresh(); });
  window.setInterval(refresh, 60000);
})();
