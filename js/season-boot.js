"use strict";
(function () {
  var start = performance.now();
  var finished = false;
  window.SMCSeasonBoot = {
    finish: function (screen) {
      if (finished) return;
      finished = true;
      var root = document.documentElement;
      var reduced = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
      var showTeaser = window.SMCTheme && SMCTheme.available('doomsday') && root.getAttribute('data-theme') === 'christmas' && root.getAttribute('data-animations') !== 'off' && !reduced;
      var remaining = showTeaser ? Math.max(0, 3500 - (performance.now() - start)) : 0;
      window.setTimeout(function () { screen.classList.add('gone'); }, remaining);
    }
  };
})();
