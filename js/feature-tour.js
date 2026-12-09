"use strict";
window.SMC = window.SMC || {};
SMC.featureTour = (function () {
    var user = null, step = 0, timer = null;
    var steps = [
        { icon: '🐼', title: 'Make your profile yours', text: 'Open your account menu and choose My Profile. Pick an animated animal or upload a photo and cover, then save your changes.' },
        { icon: '👥', title: 'Find other users', text: 'In My Profile, choose Other users to view their names, roles, avatars and covers. Your profile details are visible to signed-in users; notes remain private in the app.' },
        { icon: '📋', title: 'Manage evaluation sets', text: 'Open Teachers Evaluation to choose or create a set, connect its Google Drive folder, and manage existing sets.' },
        { icon: '✨', title: 'Seasonal themes', text: 'In Automatic seasons, Christmas runs December 1–25, except December 16–24, 2026, when Doomsday takes its place. Choose a theme or adjust animations in Settings.' }
    ];
    function key() { return 'smc-feature-tour-profile-2026-v1:' + String(user && user.username || '').trim().toLowerCase(); }
    function seen() { try { return localStorage.getItem(key()) === '1'; } catch (e) { return false; } }
    function markSeen() { if (user) try { localStorage.setItem(key(), '1'); } catch (e) {} }
    function paint() {
        var s = steps[step];
        document.getElementById('featureTourCount').textContent = 'WHAT’S NEW · ' + (step + 1) + ' OF ' + steps.length;
        document.getElementById('featureTourIcon').textContent = s.icon;
        document.getElementById('featureTourTitle').textContent = s.title;
        document.getElementById('featureTourText').textContent = s.text;
        document.getElementById('featureTourBack').disabled = step === 0;
        document.getElementById('featureTourNext').textContent = step === steps.length - 1 ? 'Finish' : 'Next';
    }
    function open() {
        if (!user) return;
        var dialog = document.getElementById('featureTour'); if (!dialog || dialog.open) return;
        clearTimeout(timer); step = 0; paint(); dialog.showModal(); document.getElementById('featureTourNext').focus();
    }
    function close(mark) {
        if (mark) markSeen();
        var d = document.getElementById('featureTour'); if (d && d.open) d.close();
    }
    function schedule() {
        if (!user || seen()) return;
        timer = setTimeout(function check() {
            if (!user || seen()) return;
            var boot = document.getElementById('boot'), app = document.getElementById('appScreen');
            if (boot && !boot.classList.contains('gone') || !app || !app.classList.contains('active')) { timer = setTimeout(check, 400); return; }
            open();
        }, 900);
    }
    function bind() {
        document.getElementById('featureTourBack').onclick = function () { if (step > 0) { step--; paint(); } };
        document.getElementById('featureTourNext').onclick = function () { if (step < steps.length - 1) { step++; paint(); } else close(true); };
        document.getElementById('featureTourClose').onclick = document.getElementById('featureTourSkip').onclick = function () { close(true); };
        document.getElementById('featureTour').addEventListener('cancel', function () { markSeen(); });
    }
    document.addEventListener('DOMContentLoaded', bind);
    return { setUser: function (u) { clearTimeout(timer); close(false); user = u || null; if (user) schedule(); }, open: open };
})();
