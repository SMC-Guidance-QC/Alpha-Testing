"use strict";
window.SMC = window.SMC || {};
SMC.evalhub = (function () {
    var active = '', selectedSetId = '', selectedSetName = '', selectedFolderUrl = '', revision = 0;
    var localKey = 'smc_eval_terms', availableSets = [], owner = '', loadSequence = 0, navigation = 0, studentMountedSet = '';
    function ownerKey() { return String(window.__smcUser && window.__smcUser.username || '').toLowerCase(); }
    function storageKey() { return 'smc_selected_eval_set:' + owner; }
    function savedId() { try { return localStorage.getItem(storageKey()) || ''; } catch(e) { return ''; } }
    function saveId(id) { try { if (id) localStorage.setItem(storageKey(), id); else localStorage.removeItem(storageKey()); } catch(e) {} }
    function setStatus(text) { if (q('evalSetStatus')) q('evalSetStatus').textContent = text; }
    function renderSetControl() { var select=q('evalSetSelect'); if (!select) return; select.innerHTML='<option value="">Choose an evaluation set</option>'+availableSets.map(function(s){return '<option value="'+esc(s.id)+'">'+esc(s.name)+'</option>';}).join(''); select.value=selectedSetId; }
    function q(id) { return document.getElementById(id); }
    function esc(s) { return String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;'); }
    function validFolder(url) { return /^https:\/\/drive\.google\.com\/(?:drive\/(?:u\/\d+\/)?folders\/[a-zA-Z0-9_-]+|open\?id=[a-zA-Z0-9_-]+)(?:[?&#/].*)?$/i.test(url); }
    function localTerms() { try { var x = JSON.parse(localStorage.getItem(localKey) || '[]'); return Array.isArray(x) ? x.filter(function(t) { return t && t.id && t.name; }) : []; } catch (e) { return []; } }
    function removeMigrated(id) { try { localStorage.setItem(localKey, JSON.stringify(localTerms().filter(function(t) { return t.id !== id; }))); } catch (e) {} }
    function closePicker() { var p = q('evalTermPickerOverlay'); if (p) p.remove(); }
    function shell(title, intro) {
        closePicker();
        var overlay = document.createElement('div'); overlay.id = 'evalTermPickerOverlay'; overlay.className = 'etp-overlay';
        overlay.innerHTML = '<section class="etp-modal" role="dialog" aria-modal="true" aria-labelledby="etpTitle"><button class="etp-close" type="button" aria-label="Close"><svg width="18" height="18" viewBox="0 0 18 18" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" aria-hidden="true"><path d="M5 5l8 8M13 5l-8 8"/></svg></button><span class="etp-eyebrow">Teachers Evaluation</span><h2 id="etpTitle">' + esc(title) + '</h2><p>' + esc(intro) + '</p><div id="etpBody"></div></section>';
        document.body.appendChild(overlay);
        overlay.querySelector('.etp-close').onclick = function(){ closePicker(); refreshSets(false); };
        overlay.addEventListener('keydown', function(e) { if (e.key === 'Escape') closePicker(); });
        return overlay;
    }
    function managerReady() {
        if (!SMC.api.evalSetManagerInfo) return Promise.reject(new Error('Update and redeploy the Apps Script backend to manage sets.'));
        return SMC.api.evalSetManagerInfo().then(function(info) {
            if (!info || info.setManagerVersion !== 1) throw new Error('Update and redeploy the Apps Script backend to manage sets.');
        }).catch(function(e) { if (/unknown action/i.test(String(e && e.message || e))) throw new Error('Update and redeploy the Apps Script backend to manage sets.'); throw e; });
    }
    function workInProgress() { return !!(SMC.evalexport && SMC.evalexport.isBusy && SMC.evalexport.isBusy()); }
    function saveLocalTerms(terms) { localStorage.setItem(localKey, JSON.stringify(terms)); }
    function openTermPicker() {
        var overlay = shell('Select Evaluation Set', 'Choose a set, or manage its name and Google Drive folder.');
        var body = q('etpBody'); body.innerHTML = '<p class="etp-empty">Loading evaluation sets…</p>';
        SMC.api.listEvalSets().then(function(sets) {
            if (!overlay.isConnected) return;
            sets = Array.isArray(sets) ? sets : [];
            var locals = localTerms().map(function(t) { return { id: t.id, name: t.name, folderUrl: '', local: true }; });
            var all = sets.concat(locals);
            body.innerHTML = '<div class="etp-terms" id="etpTerms"></div><p class="etp-error" id="etpNotice" role="alert"></p><button class="etp-add-btn" id="etpAdd" type="button">＋ Create New Evaluation Set</button><button class="etp-archive-link" id="etpArchived" type="button">View removed sets</button>';
            var list = q('etpTerms');
            if (!all.length) list.innerHTML = '<p class="etp-empty">No sets yet. Create your first evaluation set below.</p>';
            all.forEach(function(set) {
                var item = document.createElement('div'); item.className = 'etp-set-row';
                var ready = validFolder(set.folderUrl || '');
                item.innerHTML = '<button type="button" class="etp-term-card"><span class="etp-term-icon">▤</span><span class="etp-term-info"><strong>' + esc(set.name) + '</strong><span>' + (ready ? 'Drive folder connected' : (set.local ? 'Saved on this browser · add a Drive folder' : 'Add a Drive folder to use workbooks')) + '</span></span><span class="etp-term-arrow">→</span></button><div class="etp-row-actions"><button type="button" class="etp-edit" aria-label="Edit ' + esc(set.name) + '">Edit</button><button type="button" class="etp-remove" aria-label="Remove ' + esc(set.name) + '">Remove</button></div>';
                item.querySelector('.etp-term-card').onclick = function() { if (set.local) openSetForm(set); else pickSet(set); };
                item.querySelector('.etp-edit').onclick = function() { if (workInProgress()) { q('etpNotice').textContent = 'Wait for the current workbook process to finish before editing a set.'; return; } openSetForm(set); };
                item.querySelector('.etp-remove').onclick = function() { if (workInProgress()) { q('etpNotice').textContent = 'Wait for the current workbook process to finish before removing a set.'; return; } confirmRemove(set); };
                list.appendChild(item);
            });
            q('etpAdd').onclick = function() { openSetForm(null); };
            q('etpArchived').onclick = openArchivedSets;
        }).catch(function(e) { if (overlay.isConnected) body.innerHTML = '<p class="etp-error" role="alert">Could not load evaluation sets: ' + esc(e.message || e) + '</p><button class="etp-add-btn" type="button" id="etpRetry">Try again</button>'; var retry = q('etpRetry'); if (retry) retry.onclick = openTermPicker; });
    }
    function openSetForm(set) {
        var editing = !!set, overlay = shell(editing ? 'Edit Evaluation Set' : 'Create Evaluation Set', 'Update the set name and the Google Drive folder used by online workbooks.');
        var body = q('etpBody');
        body.innerHTML = '<div class="etp-form-modal"><div class="fg"><label for="etpName">Evaluation set name</label><input id="etpName" type="text" maxlength="120" placeholder="e.g. Mid Year Teachers Evaluation 2026" autocomplete="off"></div><div class="fg"><label for="etpFolder">Google Drive folder link</label><input id="etpFolder" type="url" placeholder="https://drive.google.com/drive/folders/…" autocomplete="off"><small>Share the folder with the account running Apps Script. Generated files stay in their current folder if you change this link.</small></div>' + (editing ? '<p class="etp-hint">Renaming this set does not change labels on existing paper batches.</p>' : '') + '<p class="etp-error" id="etpError" role="alert"></p><div class="etp-form-actions"><button class="abtn" id="etpSave" type="button">' + (editing ? 'Save Changes' : 'Create &amp; Select') + '</button><button class="mbtn" id="etpBack" type="button">← Back</button></div></div>';
        q('etpName').value = set ? set.name : ''; q('etpFolder').value = set && set.folderUrl || '';
        q('etpBack').onclick = openTermPicker;
        q('etpSave').onclick = function() {
            var name = q('etpName').value.trim(), folder = q('etpFolder').value.trim(), error = q('etpError'), btn = q('etpSave');
            if (!name || /^=/.test(name)) { error.textContent = 'Enter a name that does not start with =.'; return; }
            if ((!editing || (set && set.folderUrl) || folder) && !validFolder(folder)) { error.textContent = 'Please enter a valid Google Drive folder link.'; return; }
            if (workInProgress()) { error.textContent = 'Wait for the current workbook process to finish.'; return; }
            if (set && set.local && !folder) {
                try { var terms = localTerms(); terms.forEach(function(t) { if (t.id === set.id) t.name = name; }); saveLocalTerms(terms); openTermPicker(); }
                catch (e) { error.textContent = 'Could not save this browser-only set.'; }
                return;
            }
            var payload = { name: name };
            if (!editing || !set || set.local || folder !== (set.folderUrl || '')) payload.folderUrl = folder;
            if (set && !set.local) { payload.id = set.id; payload.expectedName = set.name; payload.expectedFolderUrl = set.folderUrl || ''; }
            btn.disabled = true; error.textContent = 'Saving changes…';
            managerReady().then(function() { return SMC.api.saveEvalSet(payload); }).then(function(result) {
                if (!result || result.setManagerVersion !== 1 || result.name !== name) throw new Error('Could not verify the saved changes. Refresh the list and check the backend deployment.');
                if (set && set.local) removeMigrated(set.id);
                if (!overlay.isConnected) return;
                var currentFolder = folder || (set && set.folderUrl) || '';
                pickSet({ id: result.id, name: result.name, folderUrl: currentFolder });
            }).catch(function(e) { if (!overlay.isConnected) return; btn.disabled = false; error.textContent = e.message || 'Could not save the evaluation set.'; });
        };
        q('etpName').focus();
    }
    function resetSelectedSet() {
        selectedSetId = ''; selectedSetName = ''; selectedFolderUrl = ''; studentMountedSet = ''; revision++; saveId(''); renderSetControl(); setStatus('Choose an evaluation set to continue.');
        if (q('evalChoosePrompt')) q('evalChoosePrompt').hidden = false;
        ['exResults', 'exSaved', 'exStatus'].forEach(function(id) { if (q(id)) q(id).innerHTML = ''; });
        if (q('exBatch')) q('exBatch').innerHTML = '<option value="">Choose a set first</option>';
        home();
    }
    function confirmRemove(set) {
        var overlay = shell('Remove Evaluation Set?', 'This removes the set from the picker.');
        q('etpBody').innerHTML = '<div class="etp-confirm"><strong>' + esc(set.name) + '</strong><p>' + (set.local ? 'This browser-only set will be removed from this browser.' : 'You can restore this set later from Removed sets.') + ' Its Google Drive folder, forms, and generated files will not be deleted. Existing paper batches keep their current labels.</p><p class="etp-error" id="etpError" role="alert"></p><div class="etp-form-actions"><button class="etp-danger" id="etpConfirmRemove" type="button">Remove set</button><button class="mbtn" id="etpBack" type="button">Cancel</button></div></div>';
        q('etpBack').onclick = openTermPicker;
        q('etpConfirmRemove').onclick = function() {
            var btn = q('etpConfirmRemove'), error = q('etpError');
            if (workInProgress()) { error.textContent = 'Wait for the current workbook process to finish.'; return; }
            btn.disabled = true;
            if (set.local) {
                try { saveLocalTerms(localTerms().filter(function(t) { return t.id !== set.id; })); if (selectedSetId === set.id) resetSelectedSet(); openTermPicker(); }
                catch (e) { btn.disabled = false; error.textContent = 'Could not remove this browser-only set.'; }
                return;
            }
            managerReady().then(function() { return SMC.api.removeEvalSet({ id: set.id, expectedName: set.name }); }).then(function(res) {
                if (!res || res.setManagerVersion !== 1 || !res.archived) throw new Error('Could not verify removal. Refresh the list.');
                availableSets = availableSets.filter(function(s){ return s.id !== set.id; }); if (selectedSetId === set.id) resetSelectedSet(); else renderSetControl();
                if (overlay.isConnected) openTermPicker();
            }).catch(function(e) { if (!overlay.isConnected) return; btn.disabled = false; error.textContent = e.message || 'Could not remove this set.'; });
        };
        q('etpBack').focus();
    }
    function openArchivedSets() {
        var overlay = shell('Removed Evaluation Sets', 'Restore a removed set to make it available in the picker again.');
        var body = q('etpBody'); body.innerHTML = '<p class="etp-empty">Loading removed sets…</p>';
        managerReady().then(function() { return SMC.api.listArchivedEvalSets(); }).then(function(sets) {
            if (!overlay.isConnected) return;
            body.innerHTML = '<div id="etpArchivedList" class="etp-terms"></div><p class="etp-error" id="etpError" role="alert"></p><button class="etp-archive-link etp-archive-back" type="button" id="etpBack">← Back to sets</button>';
            var list = q('etpArchivedList');
            if (!sets.length) list.innerHTML = '<p class="etp-empty">No removed sets.</p>';
            sets.forEach(function(set) {
                var item = document.createElement('div'); item.className = 'etp-archived-row';
                item.innerHTML = '<strong>' + esc(set.name) + '</strong><button type="button" class="etp-edit" aria-label="Restore ' + esc(set.name) + '">Restore</button>';
                item.querySelector('button').onclick = function() {
                    var btn = this; btn.disabled = true; q('etpError').textContent = '';
                    SMC.api.restoreEvalSet({ id: set.id, expectedName: set.name }).then(function(res) {
                        if (!res || res.setManagerVersion !== 1 || res.archived) throw new Error('Could not verify restoration. Refresh and try again.');
                        if (overlay.isConnected) openArchivedSets();
                    }).catch(function(e) { if (!overlay.isConnected) return; btn.disabled = false; q('etpError').textContent = e.message || 'Could not restore this set.'; });
                };
                list.appendChild(item);
            });
            q('etpBack').onclick = openTermPicker;
        }).catch(function(e) { if (!overlay.isConnected) return; body.innerHTML = '<p class="etp-error" role="alert">' + esc(e.message || e) + '</p><button class="etp-archive-link etp-archive-back" type="button" id="etpBack">← Back to sets</button>'; q('etpBack').onclick = openTermPicker; });
    }
    function pickSet(set, preserveView) {
        if (!set || !set.id) return;
        if (selectedSetId && selectedSetId !== set.id && workInProgress()) { setStatus('Wait for the current workbook process to finish before switching sets.'); renderSetControl(); return; }
        var changed = selectedSetId !== set.id || selectedFolderUrl !== (set.folderUrl || '');
        if (changed) revision++;
        selectedSetId = set.id; selectedSetName = set.name; selectedFolderUrl = set.folderUrl || '';
        var index = availableSets.findIndex(function(s){ return s.id === set.id; });
        if (index < 0) availableSets.push(set); else availableSets[index] = set;
        saveId(set.id); renderSetControl();
        var label = q('evalSelectedSetName'); if (label) label.textContent = selectedSetName;
        var isAdmin = window.__smcUser && window.__smcUser.role === 'admin';
        setStatus((isAdmin ? 'Schedule and progress are available in the evaluation workspace.' : 'The evaluation workspace is ready. Schedule and progress require an administrator account.') + (validFolder(selectedFolderUrl) ? '' : ' Add a Drive folder in Manage sets to use workbooks.'));
        if (changed) { ['exResults', 'exSaved', 'exStatus'].forEach(function(id) { if (q(id)) q(id).innerHTML = ''; }); if (q('exBatch')) q('exBatch').innerHTML = '<option value="">Loading…</option>'; }
        if (!preserveView) { loadSequence++; closePicker(); }
        if (!preserveView) {
            activate('workbooks');
        }
    }
    function home() { navigation++; active = ''; if (q('evalHubLanding')) q('evalHubLanding').hidden = !selectedSetId; if (q('evalHubWorkspace')) q('evalHubWorkspace').hidden = true; }
    function showSets() { openTermPicker(); }
    function refreshSets(enter) {
        var sequence = ++loadSequence, user = owner, previousNavigation = navigation, desired = selectedSetId || savedId();
        if (!selectedSetId) setStatus('Loading evaluation sets…');
        SMC.api.listEvalSets().then(function(sets){
            if (sequence !== loadSequence || user !== owner || user !== ownerKey()) return;
            availableSets = Array.isArray(sets) ? sets.filter(function(s){return s && s.id && s.name;}) : [];
            var found = availableSets.find(function(s){return s.id === desired;});
            if (!desired && availableSets.length === 1) found = availableSets[0];
            if (found) {
                var canEnter = enter && navigation === previousNavigation;
                pickSet(found, !canEnter);
                if (!canEnter && !active && q('evalHubLanding') && q('evalHubWorkspace') && q('evalHubWorkspace').hidden) home();
            } else {
                if (selectedSetId || desired) { resetSelectedSet(); setStatus('Your previously selected set is unavailable. Choose another set.'); }
                else setStatus(availableSets.length ? 'Choose an evaluation set to open its workbooks.' : 'No evaluation sets yet. Use Manage sets to create one.');
                renderSetControl();
            }
        }).catch(function(e){ if (sequence === loadSequence && user === owner && user === ownerKey()) setStatus('Could not load evaluation sets: ' + (e.message || e) + '. Reopen this tab to retry.'); });
    }
    function mount() {
        var hub = q('evalHub'); if (!hub) return false;
        var currentOwner=ownerKey();
        if (owner !== currentOwner) { owner=currentOwner; loadSequence++; selectedSetId=''; selectedSetName=''; selectedFolderUrl=''; availableSets=[]; studentMountedSet=''; active=''; revision++; if(q('studentPortalAdmin')) q('studentPortalAdmin').innerHTML=''; }
        if (hub.getAttribute('data-wired') !== '1') {
            hub.setAttribute('data-wired', '1');
            document.querySelectorAll('[data-eval-open]').forEach(function(b) { b.onclick = function() { activate(b.getAttribute('data-eval-open')); }; });
            document.querySelectorAll('[data-eval-tool]').forEach(function(b) { b.onclick = function() { activate(b.getAttribute('data-eval-tool')); }; });
            if (q('evalHubBack')) q('evalHubBack').onclick = home;
            if (q('evalSetBack')) q('evalSetBack').onclick = showSets;
            if (q('evalChooseBtn')) q('evalChooseBtn').onclick = openTermPicker;
            document.addEventListener('smc:student-tab',function(e){
                if (!e.detail || e.detail.setId !== selectedSetId || ['students','schedule','progress'].indexOf(active)<0) return;
                markTool(e.detail.tab==='schedule'?'schedule':e.detail.tab==='progress'?'progress':'students');
            });
            if (q('evalSetSelect')) q('evalSetSelect').onchange = function() {
                var chosen=availableSets.find(function(s){return s.id===q('evalSetSelect').value;});
                if (!chosen) { renderSetControl(); return; }
                if (selectedSetId && selectedSetId !== chosen.id && !confirm('Switch evaluation sets? Any unsaved changes in the current workspace will be lost.')) { renderSetControl(); return; }
                navigation++; pickSet(chosen);
            };
        }
        var staff = window.__smcUser && (window.__smcUser.role === 'admin' || window.__smcUser.role === 'co-admin');
        document.querySelectorAll('[data-eval-open="students"], [data-eval-tool="students"]').forEach(function (el) { el.hidden = !staff; });
        document.querySelectorAll('[data-eval-tool="schedule"], [data-eval-tool="progress"]').forEach(function(el){el.hidden=!staff;el.disabled=!!staff && window.__smcUser.role!=='admin';el.title=el.disabled?'Available to administrator accounts only':'';});
        if (selectedSetId) activate('workbooks');
        else { home(); renderSetControl(); }
        refreshSets(!selectedSetId); return true;
    }
    function markTool(name) {
        document.querySelectorAll('.eval-tool-switch').forEach(function(b){var on=b.getAttribute('data-eval-tool')===name;b.classList.toggle('on',on);b.setAttribute('aria-pressed',String(on));});
        var title=q('evalHubCurrentTitle');if(title)title.textContent=name==='workbooks'?'Online evaluation workbooks':name==='k2'?'Kinder–Grade 2 paper encoder':name==='schedule'?'Evaluation schedule':name==='progress'?'Student-marked progress':'Evaluations & student link';
    }
    function activate(view) {
        if (!selectedSetId) { setStatus('Choose an evaluation set above to open this workspace.'); return; }
        navigation++;
        var workspace=q('evalHubWorkspace'), landing=q('evalHubLanding');
        var staff=window.__smcUser && (window.__smcUser.role==='admin'||window.__smcUser.role==='co-admin'), admin=window.__smcUser && window.__smcUser.role==='admin';
        if ((view==='students'||view==='schedule'||view==='progress') && !staff) { home(); return; }
        if ((view==='schedule'||view==='progress') && !admin) { setStatus('Schedule and progress are available to administrator accounts only.'); return; }
        if (['workbooks','k2','students','schedule','progress'].indexOf(view)<0) { home(); return; }
        if(workspace)workspace.hidden=false;if(landing)landing.hidden=true;
        document.querySelectorAll('.eval-panel').forEach(function(p){p.hidden=true;});
        var panelView=(view==='schedule'||view==='progress')?'students':view;
        var panel=document.querySelector('[data-eval-panel="'+panelView+'"]');if(panel)panel.hidden=false;
        active=view; markTool(view);
        if(q('evalHubCurrentSub'))q('evalHubCurrentSub').textContent=selectedSetName;
        if(view==='workbooks'&&SMC.evalexport)SMC.evalexport.mount();
        if(view==='k2'&&SMC.k2manual)SMC.k2manual.mount();
        if(panelView==='students'){
            if(!SMC.studentPortalAdmin){q('studentPortalAdmin').textContent='The evaluation workspace could not load. Refresh the page or check the website deployment.';return;}
            if(studentMountedSet!==selectedSetId || !q('studentPortalAdmin').hasChildNodes()){studentMountedSet=selectedSetId;SMC.studentPortalAdmin.mount(selectedSetId);}
            if(SMC.studentPortalAdmin.showTab)SMC.studentPortalAdmin.showTab(view==='schedule'?'schedule':view==='progress'?'progress':'manage');
        }
    }
    return { mount: mount, activate: activate, home: home, showSets: showSets, openTermPicker: openTermPicker, getSelectedSetId: function() { return selectedSetId; }, getSelectedFolderId: function() { var m = selectedFolderUrl.match(/^https:\/\/drive\.google\.com\/(?:drive\/(?:u\/\d+\/)?folders\/([a-zA-Z0-9_-]+)|open\?id=([a-zA-Z0-9_-]+))/i); return m ? (m[1] || m[2]) : ''; }, getRevision: function() { return revision; }, get selectedSetName() { return selectedSetName; } };
})();
