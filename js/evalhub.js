"use strict";
window.SMC = window.SMC || {};
SMC.evalhub = (function () {
    var active = '', selectedSetId = '', selectedSetName = '', selectedFolderUrl = '', revision = 0;
    var localKey = 'smc_eval_terms';
    function q(id) { return document.getElementById(id); }
    function esc(s) { return String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;'); }
    function validFolder(url) { return /^https:\/\/drive\.google\.com\/(?:drive\/(?:u\/\d+\/)?folders\/[a-zA-Z0-9_-]+|open\?id=[a-zA-Z0-9_-]+)(?:[?&#/].*)?$/i.test(url); }
    function localTerms() { try { var x = JSON.parse(localStorage.getItem(localKey) || '[]'); return Array.isArray(x) ? x.filter(function(t) { return t && t.id && t.name; }) : []; } catch (e) { return []; } }
    function removeMigrated(id) { try { localStorage.setItem(localKey, JSON.stringify(localTerms().filter(function(t) { return t.id !== id; }))); } catch (e) {} }
    function closePicker() { var p = q('evalTermPickerOverlay'); if (p) p.remove(); }
    function shell(title, intro) {
        closePicker();
        var overlay = document.createElement('div'); overlay.id = 'evalTermPickerOverlay'; overlay.className = 'etp-overlay';
        overlay.innerHTML = '<section class="etp-modal" role="dialog" aria-modal="true" aria-labelledby="etpTitle"><button class="etp-close" type="button" aria-label="Close">✕</button><span class="etp-eyebrow">Teachers Evaluation</span><h2 id="etpTitle">' + esc(title) + '</h2><p>' + esc(intro) + '</p><div id="etpBody"></div></section>';
        document.body.appendChild(overlay);
        overlay.querySelector('.etp-close').onclick = closePicker;
        overlay.addEventListener('keydown', function(e) { if (e.key === 'Escape') closePicker(); });
        return overlay;
    }
    function openTermPicker() {
        var overlay = shell('Select Evaluation Set', 'Choose a set or create one with its Google Drive folder.');
        var body = q('etpBody'); body.innerHTML = '<p class="etp-empty">Loading evaluation sets…</p>';
        SMC.api.listEvalSets().then(function(sets) {
            if (!overlay.isConnected) return;
            sets = Array.isArray(sets) ? sets : [];
            var locals = localTerms().map(function(t) { return { id: t.id, name: t.name, folderUrl: '', local: true }; });
            var all = sets.concat(locals);
            body.innerHTML = '<div class="etp-terms" id="etpTerms"></div><div class="etp-divider"><span>or</span></div><button class="etp-add-btn" id="etpAdd" type="button">＋ Create New Evaluation Set</button>';
            var list = q('etpTerms');
            if (!all.length) list.innerHTML = '<p class="etp-empty">No sets yet. Create your first evaluation set below.</p>';
            all.forEach(function(set) {
                var item = document.createElement('div'); item.className = 'etp-set-row';
                var ready = validFolder(set.folderUrl || '');
                item.innerHTML = '<button type="button" class="etp-term-card"><span class="etp-term-icon">▤</span><span class="etp-term-info"><strong>' + esc(set.name) + '</strong><span>' + (ready ? 'Drive folder connected' : (set.local ? 'Saved on this browser · add a Drive folder' : 'Add a Drive folder to use workbooks')) + '</span></span><span class="etp-term-arrow">→</span></button><button type="button" class="etp-edit" aria-label="Edit folder for ' + esc(set.name) + '">Folder link</button>';
                item.querySelector('.etp-term-card').onclick = function() { if (!ready) openSetForm(set); else pickSet(set); };
                item.querySelector('.etp-edit').onclick = function() { openSetForm(set); };
                list.appendChild(item);
            });
            q('etpAdd').onclick = function() { openSetForm(null); };
        }).catch(function(e) { if (overlay.isConnected) body.innerHTML = '<p class="etp-error" role="alert">Could not load evaluation sets: ' + esc(e.message || e) + '</p><button class="etp-add-btn" type="button" id="etpRetry">Try again</button>'; var retry = q('etpRetry'); if (retry) retry.onclick = openTermPicker; });
    }
    function openSetForm(set) {
        var editing = !!set, overlay = shell(editing ? 'Connect Drive Folder' : 'Create Evaluation Set', 'Paste the Google Drive folder that contains this set’s teacher evaluation files.');
        var body = q('etpBody');
        body.innerHTML = '<div class="etp-form-modal"><div class="fg"><label for="etpName">Evaluation set name</label><input id="etpName" type="text" placeholder="e.g. Mid Year Teachers Evaluation 2026" autocomplete="off"' + (editing ? ' readonly' : '') + '></div><div class="fg"><label for="etpFolder">Google Drive folder link</label><input id="etpFolder" type="url" placeholder="https://drive.google.com/drive/folders/…" autocomplete="off"><small>Share the folder with the Google account running the Apps Script. Builds are saved under this folder and may replace earlier generated files.</small></div><p class="etp-error" id="etpError" role="alert"></p><div class="etp-form-actions"><button class="abtn" id="etpSave" type="button">' + (editing ? 'Save &amp; Select' : 'Create &amp; Select') + '</button><button class="mbtn" id="etpBack" type="button">← Back</button></div></div>';
        q('etpName').value = set ? set.name : ''; q('etpFolder').value = set && set.folderUrl || '';
        q('etpBack').onclick = openTermPicker;
        q('etpSave').onclick = function() {
            var name = q('etpName').value.trim(), folder = q('etpFolder').value.trim(), error = q('etpError'), btn = q('etpSave');
            if (!name) { error.textContent = 'Please enter an evaluation set name.'; return; }
            if (!validFolder(folder)) { error.textContent = 'Please enter a valid Google Drive folder link.'; return; }
            var payload = { name: name, folderUrl: folder };
            if (set && !set.local) payload.id = set.id;
            btn.disabled = true; error.textContent = 'Checking folder and saving…';
            SMC.api.saveEvalSet(payload).then(function(result) {
                if (set && set.local) removeMigrated(set.id);
                if (!overlay.isConnected) return;
                pickSet({ id: result.id, name: result.name || name, folderUrl: folder });
            }).catch(function(e) { if (!overlay.isConnected) return; btn.disabled = false; error.textContent = e.message || 'Could not save the evaluation set.'; });
        };
        (editing ? q('etpFolder') : q('etpName')).focus();
    }
    function pickSet(set) {
        var changed = selectedSetId !== set.id || selectedFolderUrl !== set.folderUrl;
        if (changed) revision++;
        selectedSetId = set.id; selectedSetName = set.name; selectedFolderUrl = set.folderUrl;
        var label = q('evalSelectedSetName'); if (label) label.textContent = selectedSetName;
        if (q('evalChoosePrompt')) q('evalChoosePrompt').hidden = true;
        if (changed) { ['exResults', 'exSaved', 'exStatus'].forEach(function(id) { if (q(id)) q(id).innerHTML = ''; }); if (q('exBatch')) q('exBatch').innerHTML = '<option value="">Loading…</option>'; }
        closePicker(); home();
    }
    function home() { active = ''; if (q('evalHubLanding')) q('evalHubLanding').hidden = !selectedSetId; if (q('evalHubWorkspace')) q('evalHubWorkspace').hidden = true; }
    function showSets() { openTermPicker(); }
    function mount() {
        var hub = q('evalHub'); if (!hub) return false;
        if (hub.getAttribute('data-wired') !== '1') {
            hub.setAttribute('data-wired', '1');
            document.querySelectorAll('[data-eval-open]').forEach(function(b) { b.onclick = function() { activate(b.getAttribute('data-eval-open')); }; });
            document.querySelectorAll('[data-eval-tool]').forEach(function(b) { b.onclick = function() { activate(b.getAttribute('data-eval-tool')); }; });
            if (q('evalHubBack')) q('evalHubBack').onclick = home;
            if (q('evalSetBack')) q('evalSetBack').onclick = showSets;
            if (q('evalChooseBtn')) q('evalChooseBtn').onclick = openTermPicker;
        }
        home(); openTermPicker(); return true;
    }
    function activate(view) {
        if (!selectedSetId) { openTermPicker(); return; }
        var workspace = q('evalHubWorkspace'), landing = q('evalHubLanding');
        if (view === 'workbooks' || view === 'k2') {
            if (workspace) workspace.hidden = false; if (landing) landing.hidden = true;
            document.querySelectorAll('.eval-panel').forEach(function(p) { p.hidden = true; });
            document.querySelectorAll('.eval-tool-switch').forEach(function(b) { b.classList.remove('on'); });
            var panel = document.querySelector('[data-eval-panel="' + view + '"]'), sw = document.querySelector('[data-eval-tool="' + view + '"]');
            if (panel) panel.hidden = false; if (sw) sw.classList.add('on');
            if (q('evalHubCurrentTitle')) q('evalHubCurrentTitle').textContent = view === 'workbooks' ? 'Online evaluation workbooks' : 'Kinder–Grade 2 paper encoder';
            if (q('evalHubCurrentSub')) q('evalHubCurrentSub').textContent = selectedSetName;
            if (view === 'workbooks' && SMC.evalexport) SMC.evalexport.mount();
            if (view === 'k2' && SMC.k2manual) SMC.k2manual.mount();
        } else home();
        active = view;
    }
    return { mount: mount, activate: activate, home: home, showSets: showSets, openTermPicker: openTermPicker, getSelectedSetId: function() { return selectedSetId; }, getSelectedFolderId: function() { var m = selectedFolderUrl.match(/^https:\/\/drive\.google\.com\/(?:drive\/(?:u\/\d+\/)?folders\/([a-zA-Z0-9_-]+)|open\?id=([a-zA-Z0-9_-]+))/i); return m ? (m[1] || m[2]) : ''; }, getRevision: function() { return revision; }, get selectedSetName() { return selectedSetName; } };
})();
