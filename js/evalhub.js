"use strict";
window.SMC=window.SMC||{};
SMC.evalhub=(function(){
    var active='', selectedSetId='', selectedSetName='Teachers Evaluation';
    var TERMS_KEY='smc_eval_terms';

    function q(id){return document.getElementById(id);}

    /* ── Term storage (localStorage) ── */
    function loadTerms(){
        try{return JSON.parse(localStorage.getItem(TERMS_KEY)||'[]');}catch(e){return[];}
    }
    function saveTerms(terms){
        try{localStorage.setItem(TERMS_KEY,JSON.stringify(terms));}catch(e){}
    }
    function genId(){return 'term_'+Date.now()+'_'+Math.random().toString(36).slice(2,7);}

    /* ── Term Picker Popup (opens when tab is activated) ── */
    function openTermPicker(){
        var existing=document.getElementById('evalTermPickerOverlay');
        if(existing)existing.remove();

        var terms=loadTerms();
        var overlay=document.createElement('div');
        overlay.id='evalTermPickerOverlay';
        overlay.className='etp-overlay';

        var termCards='';
        if(terms.length===0){
            termCards='<p class="etp-empty">No evaluation terms yet. Create your first one below.</p>';
        } else {
            terms.forEach(function(t){
                termCards+='<button class="etp-term-card" data-term-id="'+t.id+'">'
                    +'<span class="etp-term-icon"><svg width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.8" viewBox="0 0 24 24"><rect x="3" y="3" width="18" height="18" rx="3"/><path d="M7 8h10M7 12h10M7 16h6"/></svg></span>'
                    +'<span class="etp-term-info"><strong>'+escHtml(t.name)+'</strong><span>'+escHtml(t.type||'General')+(t.year?' &middot; '+escHtml(t.year):'')+'</span></span>'
                    +'<span class="etp-term-arrow">→</span>'
                    +'<button class="etp-term-del" data-del-id="'+t.id+'" title="Delete term" aria-label="Delete '+escHtml(t.name)+'">✕</button>'
                    +'</button>';
            });
        }

        overlay.innerHTML=
            '<div class="etp-modal" role="dialog" aria-modal="true" aria-labelledby="etpTitle">'
            +'<div class="etp-header">'
            +'<span class="etp-eyebrow">Teachers Evaluation</span>'
            +'<h2 id="etpTitle">Select Evaluation Term</h2>'
            +'<p>Choose an existing term to continue, or create a new one.</p>'
            +'</div>'
            +'<div class="etp-terms" id="etpTermList">'+termCards+'</div>'
            +'<div class="etp-divider"><span>or</span></div>'
            +'<button class="etp-add-btn" id="etpAddBtn">＋ Create New Evaluation Term</button>'
            +'<button class="etp-close" id="etpCloseBtn" aria-label="Close">✕</button>'
            +'</div>';

        document.body.appendChild(overlay);

        /* Wire term card clicks */
        overlay.querySelectorAll('.etp-term-card').forEach(function(btn){
            btn.addEventListener('click',function(e){
                if(e.target.closest('.etp-term-del'))return;
                var id=btn.getAttribute('data-term-id');
                var terms2=loadTerms();
                var t=terms2.find(function(x){return x.id===id;});
                if(t){pickTerm(t);overlay.remove();}
            });
        });

        /* Wire delete buttons */
        overlay.querySelectorAll('.etp-term-del').forEach(function(del){
            del.addEventListener('click',function(e){
                e.stopPropagation();
                var id=del.getAttribute('data-del-id');
                var terms2=loadTerms().filter(function(x){return x.id!==id;});
                saveTerms(terms2);
                overlay.remove();
                openTermPicker();
            });
        });

        /* Add new term */
        document.getElementById('etpAddBtn').addEventListener('click',function(){
            overlay.remove();
            openAddTermModal();
        });

        /* Close (dismiss without picking) */
        document.getElementById('etpCloseBtn').addEventListener('click',function(){overlay.remove();});
        overlay.addEventListener('click',function(e){if(e.target===overlay)overlay.remove();});
    }

    function escHtml(s){
        return String(s||'').replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;');
    }

    function pickTerm(t){
        selectedSetId=t.id;
        selectedSetName=t.name||'Teachers Evaluation';
        var nameSpan=q('evalSelectedSetName');
        if(nameSpan)nameSpan.textContent=selectedSetName;
        var landing=q('evalHubLanding'),setsSection=q('evalHubSets');
        if(setsSection)setsSection.hidden=true;
        if(landing)landing.hidden=false;
        activate('workbooks');
    }

    /* ── Add Term Modal ── */
    function openAddTermModal(){
        var modal=document.createElement('div');
        modal.id='evalAddTermModal';
        modal.className='etp-overlay';
        modal.innerHTML=
            '<div class="etp-modal etp-form-modal" role="dialog" aria-modal="true" aria-labelledby="etpFormTitle">'
            +'<button class="etp-close" id="etpFormClose" aria-label="Close">✕</button>'
            +'<span class="etp-eyebrow">New Term</span>'
            +'<h2 id="etpFormTitle">Create Evaluation Term</h2>'
            +'<p>Fill in the details for this evaluation period.</p>'
            +'<div class="fg"><label for="etpTermName">Term Name</label>'
            +'<input type="text" id="etpTermName" placeholder="e.g. Mid Year Teachers Evaluation 2026" autocomplete="off"></div>'
            +'<div class="fg"><label for="etpTermType">Term Type</label>'
            +'<select id="etpTermType">'
            +'<option value="Mid Year">Mid Year</option>'
            +'<option value="Overall">Overall</option>'
            +'<option value="First Quarter">First Quarter</option>'
            +'<option value="Second Quarter">Second Quarter</option>'
            +'<option value="Third Quarter">Third Quarter</option>'
            +'<option value="Fourth Quarter">Fourth Quarter</option>'
            +'<option value="General">General</option>'
            +'</select></div>'
            +'<div class="fg"><label for="etpTermYear">School Year</label>'
            +'<input type="text" id="etpTermYear" placeholder="e.g. 2026" maxlength="9" autocomplete="off"></div>'
            +'<div class="etp-form-actions">'
            +'<button class="abtn" id="etpSaveTermBtn">Create &amp; Select</button>'
            +'<button class="mbtn mbtn-cl" id="etpBackBtn">← Back</button>'
            +'</div>'
            +'</div>';
        document.body.appendChild(modal);

        /* Auto-fill name when type/year changes */
        function autoFill(){
            var nameEl=document.getElementById('etpTermName');
            var typeEl=document.getElementById('etpTermType');
            var yearEl=document.getElementById('etpTermYear');
            if(!nameEl.value||nameEl.getAttribute('data-manual')!=='1'){
                nameEl.value=(typeEl.value?typeEl.value+' Teachers Evaluation':'Teachers Evaluation')+(yearEl.value?' '+yearEl.value:'');
            }
        }
        document.getElementById('etpTermType').addEventListener('change',autoFill);
        document.getElementById('etpTermYear').addEventListener('input',function(){
            document.getElementById('etpTermName').removeAttribute('data-manual');
            autoFill();
        });
        document.getElementById('etpTermName').addEventListener('input',function(){
            this.setAttribute('data-manual','1');
        });
        autoFill();

        document.getElementById('etpSaveTermBtn').addEventListener('click',function(){
            var name=String(document.getElementById('etpTermName').value||'').trim();
            var type=String(document.getElementById('etpTermType').value||'').trim();
            var year=String(document.getElementById('etpTermYear').value||'').trim();
            if(!name){alert('Please enter a term name.');return;}
            var terms=loadTerms();
            var newTerm={id:genId(),name:name,type:type,year:year,created:new Date().toISOString()};
            terms.push(newTerm);
            saveTerms(terms);
            modal.remove();
            pickTerm(newTerm);
        });
        document.getElementById('etpBackBtn').addEventListener('click',function(){modal.remove();openTermPicker();});
        document.getElementById('etpFormClose').addEventListener('click',function(){modal.remove();});
        modal.addEventListener('click',function(e){if(e.target===modal)modal.remove();});
    }

    /* ── Legacy set functions (kept for API compatibility) ── */
    function renderSets(sets){
        var grid=q('evalSetGrid');
        if(!grid)return;
        if(!sets||sets.length===0){
            grid.innerHTML='<p>No evaluation sets found. <button class="small-btn" id="createSetBtn">Create New Set</button></p>';
            var btn=q('createSetBtn');
            if(btn){btn.onclick=function(){openTermPicker();};}return;
        }
        grid.innerHTML='';
        sets.forEach(function(s){
            var card=document.createElement('div');
            card.className='eval-set-card';
            card.innerHTML='<div><strong>'+(s.name||'Untitled')+'</strong></div><div style="font-size:12px;color:var(--mist);white-space:nowrap;overflow:hidden;text-overflow:ellipsis;max-width:300px;" title="'+(s.url||'')+'">'+(s.url?s.url.replace('https://drive.google.com/','').substring(0,30)+'...':'')+'</div>';
            card.onclick=function(){selectSet(s.id,s.name);};
            grid.appendChild(card);
        });
    }
    function listEvalSets(){
        return SMC.api.listEvalSets().then(function(sets){renderSets(sets);}).catch(function(e){
            var grid=q('evalSetGrid');
            if(grid)grid.innerHTML='<p style="color:var(--red)">Failed to load evaluation sets: '+e.message+'</p>';
        });
    }
    function selectSet(id,name){
        selectedSetId=id;
        selectedSetName=name||'Teachers Evaluation';
        var landing=q('evalHubLanding'),setsSection=q('evalHubSets');
        if(landing)landing.hidden=false;
        if(setsSection)setsSection.hidden=true;
        var nameSpan=q('evalSelectedSetName');
        if(nameSpan)nameSpan.textContent=selectedSetName;
        activate('workbooks');
    }
    function openCreateSetModal(){
        var modal=document.createElement('div');
        modal.className='eval-set-modal';
        modal.innerHTML='<div class="eval-set-modal-con"><h3>Create New Evaluation Set</h3><p>Enter a name and a Google Drive folder link for this set.</p><div class="fg"><label for="newSetName">Set Name</label><input type="text" id="newSetName" placeholder="e.g. Mid Year Teachers Eval 2026"></div><div class="fg"><label for="newSetUrl">Google Drive Folder URL</label><input type="text" id="newSetUrl" placeholder="https://drive.google.com/drive/folders/..."></div><div class="mft"><button class="abtn" id="saveSetBtn">Create Set</button><button class="mbtn mbtn-cl" id="cancelSetBtn">Cancel</button></div></div>';
        var existing=q('evalSetModal');
        if(existing)existing.remove();
        document.body.appendChild(modal);
        document.getElementById('saveSetBtn').onclick=function(){saveNewSet();};
        document.getElementById('cancelSetBtn').onclick=function(){modal.remove();};
    }
    function saveNewSet(){
        var nameEl=document.getElementById('newSetName'),urlEl=document.getElementById('newSetUrl');
        if(!nameEl||!urlEl){alert('Set name and URL required.');return;}
        var name=String(nameEl.value).trim(),url=String(urlEl.value).trim();
        if(!name||!url){alert('Set name and URL required.');return;}
        SMC.api.saveEvalSet({name:name,url:url}).then(function(d){
            var m=document.querySelector('.eval-set-modal');
            if(m)m.remove();
            listEvalSets();
            selectSet(d.id,d.name||name);
        }).catch(function(e){alert('Error creating set: '+e.message);});
    }

    function home(){active='';var landing=q('evalHubLanding'),workspace=q('evalHubWorkspace');if(landing)landing.hidden=false;if(workspace)workspace.hidden=true;}
    function mount(){
        var hub=q('evalHub');if(!hub||hub.getAttribute('data-wired')==='1'){
            /* Tab re-opened — show picker again */
            openTermPicker();
            return !!hub;
        }
        hub.setAttribute('data-wired','1');
        document.querySelectorAll('[data-eval-open]').forEach(function(b){b.onclick=function(){activate(b.getAttribute('data-eval-open'));};});
        document.querySelectorAll('[data-eval-tool]').forEach(function(b){b.onclick=function(){activate(b.getAttribute('data-eval-tool'));};});
        var back=q('evalHubBack');if(back)back.onclick=home;
        var backToSets=q('evalSetBack');if(backToSets)backToSets.onclick=showSets;
        var addSetBtn=q('evalAddSetBtn');if(addSetBtn)addSetBtn.onclick=openCreateSetModal;
        listEvalSets();
        home();
        openTermPicker();
        return true;
    }
    function showSets(){
        var landing=q('evalHubLanding'),setsSection=q('evalHubSets');
        if(landing)landing.hidden=true;
        if(setsSection)setsSection.hidden=false;
        active='';
    }
    function activate(view){
        var workbooksSection=q('evalHubWorkbooks'),k2Section=q('evalHubK2'),landing=q('evalHubLanding');
        var workspace=q('evalHubWorkspace');
        if(view==='workbooks'||view==='k2'){
            if(workspace)workspace.hidden=false;
            if(landing)landing.hidden=true;
            document.querySelectorAll('.eval-panel').forEach(function(p){p.hidden=true;});
            document.querySelectorAll('.eval-tool-switch').forEach(function(b){b.classList.remove('on');});
            var panel=document.querySelector('[data-eval-panel="'+view+'"]');
            var sw=document.querySelector('[data-eval-tool="'+view+'"]');
            if(panel)panel.hidden=false;
            if(sw)sw.classList.add('on');
            var titleEl=q('evalHubCurrentTitle'),subEl=q('evalHubCurrentSub');
            if(view==='workbooks'){if(titleEl)titleEl.textContent='Online evaluation workbooks';if(subEl)subEl.textContent=selectedSetName;}
            if(view==='k2'){if(titleEl)titleEl.textContent='Kinder–Grade 2 paper encoder';if(subEl)subEl.textContent=selectedSetName;}
            if(SMC.evalbuild&&SMC.evalbuild.mount&&view==='workbooks')SMC.evalbuild.mount();
            if(SMC.k2manual&&SMC.k2manual.mount&&view==='k2')SMC.k2manual.mount();
        } else {
            if(workspace)workspace.hidden=true;
            if(landing)landing.hidden=false;
        }
        active=view;
    }
    return{mount:mount,activate:activate,home:home,showSets:showSets,selectSet:selectSet,listEvalSets:listEvalSets,saveEvalSet:saveNewSet,openTermPicker:openTermPicker};
})();