"use strict";
window.SMC = window.SMC || {};
SMC.studentPortalAdmin = (function () {
    var setId = '', data = null, editing = '', generation = 0, listPage = 0, listSearch = '', listGrade = '', listSection = '', LIST_PAGE_SIZE = 8, activeTab = '', batchUrl = '';
    function clearBatch() { if (batchUrl) { URL.revokeObjectURL(batchUrl); batchUrl=''; } }
    function q(id) { return document.getElementById(id); }
    function esc(v) { return String(v == null ? '' : v).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;').replace(/'/g,'&#39;'); }
    function msg(text, bad) { var n=q('spaMessage'); if (n) { n.textContent=text; n.className='spa-message' + (bad ? ' error' : ''); } }
    function shareMsg(text, bad) { var n=q('spaShareMessage'); if (n) { n.textContent=text; n.className='spa-message' + (bad ? ' error' : ''); } }
    function listMsg(text, bad) { var n=q('spaListMessage'); if (n) { n.textContent=text; n.className='spa-message' + (bad ? ' error' : ''); } }
    function publicUrl(token) { var u=new URL('e.html', location.href), binary=''; if (/^[a-f0-9]{48}$/.test(token)) { for(var i=0;i<token.length;i+=2) binary+=String.fromCharCode(parseInt(token.slice(i,i+2),16)); token=btoa(binary).replace(/\+/g,'-').replace(/\//g,'_').replace(/=+$/,''); } u.hash=token; u.search=''; return u.href; }
    function batchFile(link) {
        var url=new URL(link);
        if ((url.protocol!=='https:' && url.protocol!=='http:') || url.username || url.password || /["\r\n]/.test(url.href)) throw new Error('Cannot create a launcher for this link.');
        // A percent in a batch file must be doubled to remain a literal URL character.
        var safeLink=url.href.replace(/%/g,'%%');
        return [
            '@echo off',
            'setlocal DisableDelayedExpansion',
            'set "STUDENT_URL='+safeLink+'"',
            'set "CHROME_PATH="',
            'if exist "%ProgramFiles(x86)%\\Google\\Chrome\\Application\\chrome.exe" set "CHROME_PATH=%ProgramFiles(x86)%\\Google\\Chrome\\Application\\chrome.exe"',
            'if not defined CHROME_PATH if exist "%ProgramFiles%\\Google\\Chrome\\Application\\chrome.exe" set "CHROME_PATH=%ProgramFiles%\\Google\\Chrome\\Application\\chrome.exe"',
            'if not defined CHROME_PATH if exist "%LOCALAPPDATA%\\Google\\Chrome\\Application\\chrome.exe" set "CHROME_PATH=%LOCALAPPDATA%\\Google\\Chrome\\Application\\chrome.exe"',
            'if not defined CHROME_PATH (',
            '  echo Google Chrome was not found. Please ask a teacher or administrator for help.',
            '  pause',
            '  exit /b 1',
            ')',
            'start "" "%CHROME_PATH%" --kiosk "--user-data-dir=%LOCALAPPDATA%\\SMC-Evaluation-Kiosk" "%STUDENT_URL%"',
            'endlocal',
            ''
        ].join('\r\n');
    }
    function mount(id) {
        clearBatch();
        if(setId!==id){listPage=0;listSearch='';listGrade='';listSection='';activeTab='';}
        setId=id; editing='';data={setName:(SMC.evalhub&&SMC.evalhub.selectedSetName)||'Evaluation set',links:[],token:'',loading:true};
        render();loadSettings();
    }
    function loadSettings(){
        var id=setId,stamp=++generation;clearBatch();data.loading=true;delete data.loadError;renderControls();
        SMC.api.studentPortalAdmin({setId:id}).then(function(x){
            if(stamp!==generation||id!==setId)return;
            if(!x||!Array.isArray(x.links))throw new Error('The server returned an incomplete evaluation settings response.');
            data=x;editing='';renderControls();
        }).catch(function(e){if(stamp!==generation||id!==setId)return;data.loading=false;data.loadError=e.message||'Could not load evaluation settings.';renderControls();});
    }
    function render() {
        var admin=!!(window.__smcUser && window.__smcUser.role==='admin');
        var available=admin?['schedule','progress','manage','access']:['manage','access'];
        if(available.indexOf(activeTab)<0)activeTab=available[0];
        function tab(id,title,sub,locked){return '<button type="button" class="spa-tab" role="tab" id="spaTab-'+id+'" aria-controls="spaPanel-'+id+'" data-tab="'+id+'"'+(locked?' disabled title="Administrator access required"':'')+'><span>'+title+'</span><small>'+sub+'</small></button>';}
        function panel(id,content){return '<section role="tabpanel" class="spa-panel" id="spaPanel-'+id+'" aria-labelledby="spaTab-'+id+'" tabindex="0" hidden>'+content+'</section>';}
        var nav=tab('schedule','Schedule',admin?'Plan evaluation days':'Admin access required',!admin)+tab('progress','Progress',admin?'See student marks':'Admin access required',!admin)+tab('manage','Evaluations','Add, edit & remove')+tab('access','Student link','Share access');
        q('studentPortalAdmin').innerHTML='<div class="spa-wrap"><div class="spa-hero"><div><span class="spa-kicker" id="spaSetName">STUDENT EVALUATIONS · '+esc(data.setName||'Evaluation set')+'</span><h2>Evaluation workspace</h2><p>Plan the day, follow progress, and manage forms in one place.</p></div><span id="spaLinkBadge" class="spa-status '+(data.token?'on':'')+'">'+(data.token?'Student link active':'Not shared')+'</span></div>'+(!admin?'<div class="spa-access-note">Schedule and progress are available to administrator accounts only. Ask an administrator to check them.</div>':'')+'<div class="spa-tabs" role="tablist" aria-label="Evaluation workspace sections">'+nav+'</div><div class="spa-workspace">'+panel('schedule','<div id="spaScheduleHost"></div>')+panel('progress','<div id="spaProgressHost"></div>')+panel('manage','<div id="spaManageHost"></div>')+panel('access','<div id="spaAccessHost"></div>')+'</div></div>';
        bindTabs();
        if(admin){
            if(SMC.evaluationProgress)SMC.evaluationProgress.mount(setId,q('spaProgressHost'),function(){activateTab('manage',true);});
            else q('spaProgressHost').innerHTML='<div class="spa-card spa-message error" role="alert">Progress could not load. Publish the complete website files and refresh.</div>';
            if(SMC.evaluationSchedule)SMC.evaluationSchedule.mount(setId,q('spaScheduleHost'));
            else q('spaScheduleHost').innerHTML='<div class="spa-card spa-message error" role="alert">Schedule could not load. Publish the complete website files and refresh.</div>';
        }
        activateTab(activeTab,false);
    }
    function renderControls(){
        if(!q('spaManageHost')||!q('spaAccessHost'))return;
        q('spaSetName').textContent='STUDENT EVALUATIONS · '+(data.setName||'Evaluation set');
        var badge=q('spaLinkBadge');badge.textContent=data.loading?'Loading link…':data.loadError?'Link status unavailable':data.token?'Student link active':'Not shared';badge.classList.toggle('on',!!data.token&&!data.loadError&&!data.loading);
        if(data.loading||data.loadError){
            var status=data.loading?'<p role="status">Loading evaluation settings…</p>':'<p class="spa-message error" role="alert">'+esc(data.loadError)+'</p><p>Check your connection and deploy the updated Apps Script backend if needed. Schedule and Progress load separately.</p>';
            var retry=data.loadError?'<button type="button" class="spa-secondary" data-spa-retry>Try again</button>':'';
            q('spaManageHost').innerHTML='<div class="spa-card">'+status+retry+'</div>';q('spaAccessHost').innerHTML='<div class="spa-card">'+status+retry+'</div>';
            document.querySelectorAll('#studentPortalAdmin [data-spa-retry]').forEach(function(button){button.onclick=loadSettings;});return;
        }
        var editor='<details id="spaEditor" class="spa-editor"><summary><span id="spaEditorSummary">＋ Add an evaluation</span><small>Enter a teacher form and class range</small></summary><div class="spa-editor-body"><h3 id="spaFormTitle">Add a teacher form</h3><form id="spaForm"><div class="spa-fields"><label>Teacher name<input id="spaTeacher" required maxlength="120" placeholder="e.g. Ms. Dela Cruz"></label><label>Grade<select id="spaGrade" required><option value="">Select grade</option>'+Array.from({length:10},function(_,i){return '<option value="'+(i+3)+'">Grade '+(i+3)+'</option>';}).join('')+'</select></label><label>Section<input id="spaSection" list="spaSections" required maxlength="100" placeholder="e.g. Maka-Dios"><datalist id="spaSections"></datalist></label><div class="spa-range" id="spaRange"><label>Class number from<input id="spaFirst" type="number" min="1" max="9999" step="1" required placeholder="1"></label><label>To<input id="spaLast" type="number" min="1" max="9999" step="1" required placeholder="19"></label></div><label>Class numbers<select id="spaNumberMode"><option value="all">All numbers</option><option value="odd"'+(data.parityVersion===2?'':' disabled')+'>Odd numbers only</option><option value="even"'+(data.parityVersion===2?'':' disabled')+'>Even numbers only</option></select></label><label>Google Forms responder link<input id="spaUrl" type="url" maxlength="1800" required placeholder="https://docs.google.com/forms/…"></label></div><p class="spa-note">Choose Odd or Even to disable the range and assign that form to all numbers of that type. Students type their class number. Progress uses the highest number entered for the section so far.</p>'+(data.parityVersion===2?'':'<p class="spa-message error">Evaluation editing and odd/even rules require the updated Apps Script backend. Deploy the latest version before using them.</p>')+'<p class="spa-note">Use the responder link, not the editing link. Forms must be published and accessible to your students.</p><p id="spaMessage" class="spa-message" role="status" aria-live="polite"></p><div class="spa-actions"><button class="spa-primary" type="submit" id="spaSave"'+(data.parityVersion===2?'':' disabled')+'>Add evaluation</button><button class="spa-secondary" type="button" id="spaCancel" hidden>Cancel edit</button></div></form></div></details>';
        var manage='<section id="spaEvaluationList" class="spa-card spa-workspace-card"><div class="spa-panel-heading"><div><span class="spa-kicker">MANAGE FORMS</span><h3>Evaluations</h3><p>Teacher forms are listed A–Z. Add, edit, or remove them here.</p></div><span class="spa-total">'+data.links.length+' total</span></div>'+editor+'<div class="spa-filter-grid spa-filter-grid-three"><label>Search teacher or section<input type="search" id="spaListSearch" autocomplete="off" placeholder="Search by name or section"></label><label>Grade<select id="spaListGrade"></select></label><label>Section<select id="spaListSection"></select></label></div><p id="spaListCount" class="spa-list-count" role="status" aria-live="polite"></p><div id="spaRows"></div><div class="spa-pagination" id="spaListPages" hidden><button type="button" id="spaListPrevious" class="spa-secondary">← Previous</button><span id="spaListPage" aria-live="polite"></span><button type="button" id="spaListNext" class="spa-secondary">Next →</button></div><p id="spaListMessage" class="spa-message" role="status" aria-live="polite"></p></section>';
        var access='<section class="spa-card spa-workspace-card"><div class="spa-panel-heading"><div><span class="spa-kicker">SHARE WITH STUDENTS</span><h3>Student link</h3><p>Give students a separate link to find their teacher forms.</p></div></div><div class="spa-access-note">Anyone with the link can choose any listed grade, section, and class number. Share it only with the intended students. This does not verify student identity.</div><div id="spaShareContent"></div><p id="spaShareMessage" class="spa-message" role="status" aria-live="polite"></p></section>';
        q('spaManageHost').innerHTML=manage;q('spaAccessHost').innerHTML=access;
        listOptions();renderRows();bind();renderShare();
    }
    function activateTab(id,focus){
        var tabs=Array.from(document.querySelectorAll('#studentPortalAdmin [role="tab"]'));
        if(!tabs.some(function(t){return t.dataset.tab===id;}))return;
        activeTab=id;tabs.forEach(function(t){var selected=t.dataset.tab===id;t.setAttribute('aria-selected',String(selected));t.tabIndex=selected?0:-1;var panel=q(t.getAttribute('aria-controls'));if(panel)panel.hidden=!selected;if(selected&&focus)t.focus();});document.dispatchEvent(new CustomEvent('smc:student-tab',{detail:{tab:id,setId:setId}}));
    }
    function showTab(id){
        if(['schedule','progress','manage','access'].indexOf(id)<0)return;
        if((id==='schedule'||id==='progress')&&!(window.__smcUser&&window.__smcUser.role==='admin'))return;
        activeTab=id;
        if(q('spaTab-'+id))activateTab(id,false);
    }
    function renderShare(){
        clearBatch();
        var link=data.token?publicUrl(data.token):'';q('spaLinkBadge').textContent=link?'Student link active':'Not shared';q('spaLinkBadge').classList.toggle('on',!!link);
        q('spaShareContent').innerHTML=link?'<label for="spaPublicLink">Student link</label><div class="spa-share"><input id="spaPublicLink" readonly value="'+esc(link)+'"><button type="button" id="spaCopy" class="spa-secondary">Copy link</button></div><div class="spa-launcher"><div><strong>Windows fullscreen launcher</strong><p>Download a .bat file for this set. It opens the student link in Chrome fullscreen.</p></div><a id="spaDownloadLauncher" class="spa-launcher-download" download="Student-Evaluation-Kiosk.bat">Download .bat</a></div><p class="spa-note">The file contains your student link. Share it only with intended users. If you disable the link and enable it again, download a new file. Chrome kiosk mode does not lock Windows.</p><button type="button" id="spaToggle" class="spa-danger">Disable link</button>':'<button type="button" id="spaToggle" class="spa-primary">Enable student link</button><p class="spa-note">Nothing is shared until you enable the link. A Windows fullscreen launcher will be ready to download.</p>';
        if(link){
            try {
                if(!/^[a-f0-9]{48}$/.test(data.token)) throw new Error('The student link is invalid.');
                batchUrl=URL.createObjectURL(new Blob([batchFile(link)],{type:'application/octet-stream'}));
                q('spaDownloadLauncher').href=batchUrl;
            } catch(e) { var a=q('spaDownloadLauncher'); if(a) a.remove(); shareMsg('Could not prepare the Windows launcher. Try refreshing this page.',true); }
        }
        q('spaToggle').onclick=function(){var active=!!data.token,btn=this;if(!confirm(active?'Disable this student link? Anyone using it will lose access.':'Enable a public student link? Anyone with it can choose any listed class number and open the matching forms.'))return;btn.disabled=true;var requestSet=setId;SMC.api.setStudentPortal({setId:requestSet,enabled:!active}).then(function(result){if(requestSet!==setId)return;data.token=result.token||'';renderShare();if(active)shareMsg('Student link disabled.');else if(!data.token)shareMsg('Could not verify the student link. Please try again.',true);else if(q('spaDownloadLauncher'))shareMsg('Student link is active. Copy the link or download the Windows launcher.');}).catch(function(e){if(requestSet===setId){btn.disabled=false;shareMsg(e.message,true);}});};
        if(q('spaCopy'))q('spaCopy').onclick=function(){var input=q('spaPublicLink');input.select();if(navigator.clipboard&&window.isSecureContext)navigator.clipboard.writeText(input.value).then(function(){shareMsg('Student link copied.');}).catch(function(){shareMsg('Select and copy the link shown above.');});else shareMsg('Select and copy the link shown above.');};
    }
    function listOptions() {
        var grades=Array.from(new Set(data.links.map(function(r){return r.grade;}))).sort(function(a,b){return a-b;});
        q('spaListGrade').innerHTML='<option value="">All grades</option>'+grades.map(function(g){return '<option value="'+esc(g)+'">Grade '+esc(g)+'</option>';}).join('');
        if(!grades.some(function(g){return String(g)===listGrade;}))listGrade='';q('spaListGrade').value=listGrade;
        var sections=Array.from(new Set(data.links.filter(function(r){return !listGrade||String(r.grade)===listGrade;}).map(function(r){return r.section;}).filter(Boolean))).sort(function(a,b){return a.localeCompare(b);});
        q('spaListSection').innerHTML='<option value="">All sections</option>'+sections.map(function(x){return '<option value="'+esc(x)+'">'+esc(x)+'</option>';}).join('');
        if(sections.indexOf(listSection)<0)listSection='';q('spaListSection').value=listSection;q('spaListSearch').value=listSearch;
        var allSections=Array.from(new Set(data.links.map(function(r){return r.section;}).filter(Boolean)));q('spaSections').innerHTML=allSections.map(function(x){return '<option value="'+esc(x)+'"></option>';}).join('');
    }
    function renderRows() {
        var rows=q('spaRows'),search=listSearch.trim().toLowerCase();
        var results=data.links.filter(function(r){return (!search||(String(r.teacher)+' '+String(r.section)).toLowerCase().indexOf(search)>=0)&&(!listGrade||String(r.grade)===listGrade)&&(!listSection||r.section===listSection);}).sort(function(a,b){return String(a.teacher).trim().localeCompare(String(b.teacher).trim(), undefined, {sensitivity:'base',numeric:true})||a.grade-b.grade||String(a.section).localeCompare(String(b.section))||a.first-b.first;});
        var pages=Math.max(1,Math.ceil(results.length/LIST_PAGE_SIZE));listPage=Math.max(0,Math.min(listPage,pages-1));rows.innerHTML='';
        if(!data.links.length)rows.innerHTML='<p class="spa-empty">No forms assigned yet. Add the first teacher form above.</p>';
        else if(!results.length)rows.innerHTML='<p class="spa-empty">No evaluations match these filters. Try a different search or filter.</p>';
        else results.slice(listPage*LIST_PAGE_SIZE,(listPage+1)*LIST_PAGE_SIZE).forEach(function(r){var item=document.createElement('div');item.className='spa-row';item.innerHTML='<div><strong>'+esc(r.teacher)+'</strong><span>Grade '+esc(r.grade)+' · '+esc(r.section)+' · '+((r.numberMode==='odd'||r.numberMode==='even')&&r.first===1&&r.last===9999 ? (r.numberMode==='odd'?'All odd numbers':'All even numbers') : 'Class numbers '+esc(r.first)+'–'+esc(r.last)+' · '+(r.numberMode==='odd'?'Odd only':r.numberMode==='even'?'Even only':'All numbers'))+'</span></div><div class="spa-row-actions"><button type="button" class="spa-secondary" data-edit="'+esc(r.id)+'">Edit</button><button type="button" class="spa-danger" data-delete="'+esc(r.id)+'">Remove</button></div>';rows.appendChild(item);});
        q('spaListCount').textContent=results.length?'Showing '+(listPage*LIST_PAGE_SIZE+1)+'–'+Math.min((listPage+1)*LIST_PAGE_SIZE,results.length)+' of '+results.length+' evaluations.':'';
        q('spaListPages').hidden=pages<=1;q('spaListPrevious').disabled=listPage===0;q('spaListNext').disabled=listPage>=pages-1;q('spaListPage').textContent='Page '+(listPage+1)+' of '+pages;
    }
    function syncNumberMode(){var parity=q('spaNumberMode').value!=='all';['spaFirst','spaLast'].forEach(function(id){var input=q(id);if(parity&&!input.disabled){input.dataset.savedRange=input.value;input.value='';}else if(!parity&&input.disabled){input.value=input.dataset.savedRange||'';}input.disabled=parity;input.placeholder=parity?'Not used':(id==='spaFirst'?'1':'19');});q('spaRange').setAttribute('aria-disabled',String(parity));}
    function bindTabs(){
        var tabs=Array.from(document.querySelectorAll('#studentPortalAdmin [role="tab"]:not(:disabled)'));
        tabs.forEach(function(t){t.onclick=function(){activateTab(t.dataset.tab,false);};t.onkeydown=function(e){var i=tabs.indexOf(t),next;if(e.key==='ArrowRight')next=(i+1)%tabs.length;else if(e.key==='ArrowLeft')next=(i-1+tabs.length)%tabs.length;else if(e.key==='Home')next=0;else if(e.key==='End')next=tabs.length-1;else return;e.preventDefault();activateTab(tabs[next].dataset.tab,true);};});
    }
    function bind() {
        q('spaListSearch').oninput=function(){listSearch=this.value;listPage=0;renderRows();};
        q('spaListGrade').onchange=function(){listGrade=this.value;listPage=0;listOptions();renderRows();};
        q('spaListSection').onchange=function(){listSection=this.value;listPage=0;renderRows();};
        q('spaListPrevious').onclick=function(){listPage--;renderRows();};q('spaListNext').onclick=function(){listPage++;renderRows();};
        q('spaNumberMode').onchange=syncNumberMode;syncNumberMode();
        q('spaCancel').onclick=function(){editing='';q('spaForm').reset();['spaFirst','spaLast'].forEach(function(id){q(id).disabled=false;delete q(id).dataset.savedRange;});syncNumberMode();q('spaEditorSummary').textContent='＋ Add an evaluation';q('spaEditor').open=false;q('spaFormTitle').textContent='Add a teacher form';q('spaSave').textContent='Add evaluation';this.hidden=true;msg('');};
        q('spaRows').onclick=function(e){var edit=e.target.closest('[data-edit]'),remove=e.target.closest('[data-delete]');if(edit){if(!confirm('Editing resets this evaluation’s student-marked progress. Saving an odd/even rule applies it to all numbers of that type. Continue?'))return;var item=data.links.find(function(x){return x.id===edit.dataset.edit;});if(!item)return;editing=item.id;q('spaEditor').open=true;q('spaEditorSummary').textContent='Edit evaluation';q('spaTeacher').value=item.teacher;q('spaGrade').value=item.grade;q('spaSection').value=item.section;q('spaFirst').disabled=false;q('spaLast').disabled=false;q('spaFirst').value=item.first;q('spaLast').value=item.last;q('spaNumberMode').value=item.numberMode||'all';syncNumberMode();q('spaUrl').value=item.url;q('spaFormTitle').textContent='Edit teacher form';q('spaSave').textContent='Save changes';q('spaCancel').hidden=false;q('spaTeacher').focus();q('spaEditor').scrollIntoView({block:'start',behavior:'auto'});}
        if(remove){var item2=data.links.find(function(x){return x.id===remove.dataset.delete;});if(!item2||!confirm('Remove the evaluation for '+item2.teacher+'? This does not delete the Google Form or responses.'))return;remove.disabled=true;var requestSet=setId;SMC.api.deleteStudentForm({setId:requestSet,id:item2.id}).then(function(){if(requestSet===setId)loadSettings();}).catch(function(err){remove.disabled=false;listMsg(err.message,true);});}};
        q('spaForm').onsubmit=function(e){e.preventDefault();var btn=q('spaSave'), requestSet=setId, values={setId:requestSet,id:editing,teacher:q('spaTeacher').value,grade:q('spaGrade').value,section:q('spaSection').value,first:q('spaFirst').value,last:q('spaLast').value,numberMode:q('spaNumberMode').value,url:q('spaUrl').value}; if(data.parityVersion!==2){msg('Deploy the updated Apps Script backend before editing evaluations.',true);return;} if(values.numberMode==='all' && +values.last<+values.first){msg('The ending class number must be at least the starting number.',true);return;}btn.disabled=true;msg('Saving…');SMC.api.saveStudentForm(values).then(function(result){if(requestSet!==setId)return;if(values.numberMode!=='all'&&(!result||result.parityVersion!==2||result.numberMode!==values.numberMode)){btn.disabled=false;msg('The rule could not be verified. Refresh and check the evaluation before saving again.',true);return;}loadSettings();}).catch(function(err){if(requestSet===setId){btn.disabled=false;msg(err.message,true);}});};
    }
    return {mount:mount,showTab:showTab};
})();
