"use strict";
window.SMC = window.SMC || {};
SMC.featureTour = (function () {
    var user = null, step = 0, timer = null, retries = [], origin = 'dashboard', priorFocus = null, wasSidebarOpen = false, wasPickerOpen = false, required = false;
    var steps = [
        { title: 'A quick look around', text: 'Let’s visit the new features together. Use Next and Back to move around the website.', target: '#navDash', view: 'dashboard', nav: true },
        { title: 'Teachers Evaluation', text: 'This tab brings your online workbooks and paper evaluations together.', target: '#navEval', view: 'dashboard', nav: true },
        { title: 'Choose an evaluation set', text: 'Here you can create, rename, or remove a set and connect its Google Drive folder.', target: '#etpTitle', view: 'evaluations' },
        { title: 'Your account menu', text: 'Open My Profile here to personalize your account and see other users.', target: '#pmProfile', view: 'dashboard', nav: true, menu: true },
        { title: 'Make your profile yours', text: 'Choose an animated animal, or upload your own profile picture and cover photo. Save when you’re ready.', target: '.profile-choices', fallback: '#profileView', view: 'profile', profile: 'mine' },
        { title: 'Meet the community', text: 'Other users shows the profiles of signed-in account holders. Your personal notes stay private.', target: '#peopleTab', fallback: '#profileView', view: 'profile', profile: 'people' },
        { title: 'Seasonal themes', text: 'Settings lets you choose a theme or follow the automatic seasonal schedule in Philippine time.', target: '[data-theme-choice="auto"]', view: 'dashboard', settings: true },
        { title: 'A glimpse of Doomsday', text: 'Watch the site transform with Doom’s green energy. This is only a preview; your theme choice is not changed.', target: '[data-theme-choice="doomsday"]', view: 'dashboard', settings: true, doom: true },
        { title: 'You’re all set', text: 'Your previous theme is back. You can replay this walkthrough anytime from Settings.', target: '#navDash', view: 'dashboard', nav: true }
    ];
    function el(id) { return document.getElementById(id); }
    function key() { return 'smc-feature-tour-guided-2026-v2:' + String(user && user.username || '').trim().toLowerCase(); }
    function seen() { try { return localStorage.getItem(key()) === '1'; } catch (e) { return false; } }
    function markSeen() { if (user) try { localStorage.setItem(key(), '1'); } catch (e) {} }
    function clearRetries() { retries.forEach(clearTimeout); retries = []; }
    function closePicker() { var x = el('evalTermPickerOverlay'); if (x) x.remove(); }
    function menu(open) { var wrap = el('profileMenu'), btn = el('profileBtn'); if (wrap) wrap.classList.toggle('open', open); if (btn) btn.setAttribute('aria-expanded', open ? 'true' : 'false'); }
    function sidebar(open) { if (SMC.app && SMC.app.tourSidebar) SMC.app.tourSidebar(open); }
    function locate() {
        var overlay = el('featureWalkthrough'); if (!overlay || overlay.hidden) return;
        var s = steps[step], selector = s.doom && window.SMCTheme && !SMCTheme.available('doomsday') ? '[data-theme-choice="auto"]' : s.target, target = document.querySelector(selector);
        if (!target || !target.getClientRects().length) target = s.fallback && document.querySelector(s.fallback);
        var hole = el('featureWalkHole'), card = el('featureWalkCard'), margin = 12, gap = 18;
        if (target && target.getClientRects().length) {
            var r = target.getBoundingClientRect();
            var left = Math.max(0, r.left - 7), top = Math.max(0, r.top - 7), right = Math.min(innerWidth, r.right + 7), bottom = Math.min(innerHeight, r.bottom + 7);
            if (right <= left || bottom <= top) target = null;
            else { hole.style.left = left + 'px'; hole.style.top = top + 'px'; hole.style.width = (right-left) + 'px'; hole.style.height = (bottom-top) + 'px'; }
        }
        if (!target) { hole.style.left = '50%'; hole.style.top = '50%'; hole.style.width = '0'; hole.style.height = '0'; }
        card.style.left = margin + 'px'; card.style.top = margin + 'px';
        var cw = card.offsetWidth, ch = card.offsetHeight, x, y;
        if (!target) { x = (innerWidth-cw)/2; y = (innerHeight-ch)/2; }
        else {
            var h = hole.getBoundingClientRect();
            if (h.right + gap + cw <= innerWidth - margin) { x = h.right + gap; y = h.top; }
            else if (h.left - gap - cw >= margin) { x = h.left - gap - cw; y = h.top; }
            else if (h.bottom + gap + ch <= innerHeight - margin) { x = (innerWidth-cw)/2; y = h.bottom + gap; }
            else if (h.top - gap - ch >= margin) { x = (innerWidth-cw)/2; y = h.top - gap - ch; }
            else { x = (innerWidth-cw)/2; y = h.top > innerHeight/2 ? margin : innerHeight-ch-margin; }
        }
        card.style.left = Math.max(margin, Math.min(x, innerWidth-cw-margin)) + 'px';
        card.style.top = Math.max(margin, Math.min(y, innerHeight-ch-margin)) + 'px';
    }
    function paint() {
        clearRetries();
        if (window.SMCTheme) SMCTheme.endPreview();
        el('featureWalkDoom').classList.remove('on');
        if (SMC.settings) SMC.settings.close();
        closePicker(); menu(false); sidebar(false);
        var s = steps[step];
        if (SMC.app && SMC.app.go) SMC.app.go(s.view);
        if (s.nav) sidebar(true);
        if (s.menu) menu(true);
        if (s.profile) {
            var tab = el(s.profile === 'mine' ? 'myProfileTab' : 'peopleTab');
            if (tab && tab.getAttribute('aria-pressed') !== 'true') tab.click();
        }
        if (s.settings && SMC.settings) SMC.settings.open(user);
        var canDoom = s.doom && window.SMCTheme && SMCTheme.available('doomsday');
        if (canDoom && SMCTheme.startPreview('doomsday')) el('featureWalkDoom').classList.add('on');
        el('featureTourCount').textContent = (required ? 'REQUIRED TOUR  ·  ' : 'GUIDED TOUR  ·  ') + (step + 1) + ' / ' + steps.length;
        el('featureTourProgress').style.width = ((step + 1) / steps.length * 100) + '%';
        el('featureTourTitle').textContent = s.title;
        el('featureTourText').textContent = s.doom && !canDoom ? 'The limited-time Doomsday theme ended on December 24, 2026. Your theme remains unchanged.' : (required && step === 0 ? 'Please complete this first walkthrough. Use Next and Back to explore the website.' : s.text);
        el('featureTourBack').disabled = step === 0;
        el('featureTourNext').innerHTML = step === steps.length - 1 ? 'Finish <span aria-hidden="true">✓</span>' : 'Next <span aria-hidden="true">→</span>';
        var target = document.querySelector(canDoom ? s.target : (s.doom ? '[data-theme-choice="auto"]' : s.target));
        if (s.doom && !canDoom) s = Object.assign({}, s, { target: '[data-theme-choice="auto"]' });
        if (target && (s.settings || s.profile)) target.scrollIntoView({ block: 'nearest', behavior: 'auto' });
        locate();
        [120, 500, 1200].forEach(function (delay) { retries.push(setTimeout(function () {
            if (el('featureWalkthrough').hidden) return;
            if (s.profile) { var tab = el(s.profile === 'mine' ? 'myProfileTab' : 'peopleTab'); if (tab && tab.getAttribute('aria-pressed') !== 'true') tab.click(); }
            locate();
        }, delay)); });
    }
    function open() {
        var overlay = el('featureWalkthrough'); if (!user || !overlay || !overlay.hidden) return;
        clearTimeout(timer); priorFocus = document.activeElement; origin = SMC.app && SMC.app.getCurrentView ? SMC.app.getCurrentView() : 'dashboard';
        wasSidebarOpen = !!(el('sidebar') && el('sidebar').classList.contains('expanded')); wasPickerOpen = !!el('evalTermPickerOverlay');
        required = !seen();
        el('featureTourClose').hidden = required; el('featureTourSkip').hidden = required;
        step = 0; overlay.hidden = false; paint(); el('featureTourNext').focus();
    }
    function close(mark, loggingOut, completed) {
        if (required && !loggingOut && !completed) return;
        clearTimeout(timer); clearRetries(); var overlay = el('featureWalkthrough');
        if (!overlay || overlay.hidden) return;
        if (mark) markSeen();
        overlay.hidden = true; el('featureWalkDoom').classList.remove('on');
        if (window.SMCTheme) SMCTheme.endPreview();
        if (SMC.settings) SMC.settings.close(); closePicker(); menu(false); sidebar(false);
        if (!loggingOut && SMC.app && SMC.app.go) {
            if (SMC.app.getCurrentView() !== origin) SMC.app.go(origin);
            if (origin === 'evaluations' && !wasPickerOpen) closePicker();
            if (origin === 'evaluations' && wasPickerOpen && !el('evalTermPickerOverlay') && SMC.evalhub) SMC.evalhub.openTermPicker();
            if (wasSidebarOpen) sidebar(true);
        }
        if (!loggingOut && priorFocus && priorFocus.isConnected && priorFocus.offsetParent !== null) priorFocus.focus();
    }
    function schedule() {
        if (!user || seen()) return;
        timer = setTimeout(function check() {
            if (!user || seen()) return;
            var boot = el('boot'), app = el('appScreen');
            if ((boot && !boot.classList.contains('gone')) || !app || !app.classList.contains('active')) { timer = setTimeout(check, 400); return; }
            open();
        }, 900);
    }
    function bind() {
        el('featureTourBack').onclick = function (e) { e.stopPropagation(); if (step > 0) { step--; paint(); } };
        el('featureTourNext').onclick = function (e) { e.stopPropagation(); if (step < steps.length - 1) { step++; paint(); } else close(true, false, true); };
        el('featureTourClose').onclick = el('featureTourSkip').onclick = function (e) { e.stopPropagation(); close(true, false); };
        document.addEventListener('keydown', function (e) {
            if (el('featureWalkthrough').hidden) return;
            if (e.key === 'Escape') { e.preventDefault(); e.stopImmediatePropagation(); close(true, false); }
            if (e.key === 'Tab') {
                var buttons = Array.from(el('featureWalkCard').querySelectorAll('button:not(:disabled):not([hidden])'));
                var first = buttons[0], last = buttons[buttons.length - 1];
                if (e.shiftKey && (document.activeElement === first || !el('featureWalkCard').contains(document.activeElement))) { e.preventDefault(); last.focus(); }
                else if (!e.shiftKey && (document.activeElement === last || !el('featureWalkCard').contains(document.activeElement))) { e.preventDefault(); first.focus(); }
            }
        }, true);
        window.addEventListener('resize', locate); window.addEventListener('scroll', locate, true);
        document.addEventListener('smc-theme-change', function () {
            if (!el('featureWalkthrough').hidden && steps[step].doom && window.SMCTheme && !SMCTheme.available('doomsday')) { el('featureWalkDoom').classList.remove('on'); el('featureTourText').textContent = 'The limited-time Doomsday theme ended on December 24, 2026. Your theme remains unchanged.'; locate(); }
        });
    }
    document.addEventListener('DOMContentLoaded', bind);
    return { setUser: function (u) { clearTimeout(timer); close(false, true); user = u || null; if (user) schedule(); }, open: open };
})();
