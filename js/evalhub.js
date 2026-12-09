"use strict";
window.SMC=window.SMC||{};
SMC.evalhub=(function(){
    var active='', selectedSetId='', selectedSetName='Teachers Evaluation';
    function q(id){return document.getElementById(id);}
    function renderSets(sets){
        var grid=q('evalSetGrid');
        if(!grid)return;
        if(!sets||sets.length===0){
            grid.innerHTML='<p>No evaluation sets found. <button class="small-btn" id="createSetBtn">Create New Set</button></p>';
            var btn=q('createSetBtn');
            if(btn){btn.onclick=function(){openCreateSetModal();};}return;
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
    function home(){active='';var landing=q('evalHubLanding'),workspace=q('evalHubWorkspace');if(landing)landing.hidden=false;if(workspace)workspace.hidden=true();}
    function mount(){
        var hub=q('evalHub');if(!hub||hub.getAttribute('data-wired')==='1')return !!hub;
        hub.setAttribute('data-wired','1');
        document.querySelectorAll('[data-eval-open]').forEach(function(b){b.onclick=function(){activate(b.getAttribute('data-eval-open'));};});
        document.querySelectorAll('[data-eval-tool]').forEach(function(b){b.onclick=function(){activate(b.getAttribute('data-eval-tool'));};});
        var back=q('evalHubBack');if(back)back.onclick=home;
        var backToSets=q('evalSetBack');if(backToSets)backToSets.onclick=showSets;
        var addSetBtn=q('evalAddSetBtn');if(addSetBtn)addSetBtn.onclick=openCreateSetModal;
        listEvalSets();
        home();return true;
    }
    function showSets(){
        var landing=q('evalHubLanding'),setsSection=q('evalHubSets');
        if(landing)landing.hidden=true;
        if(setsSection)setsSection.hidden=false;
        active='';
    }
    function activate(view){
        var workbooksSection=q('evalHubWorkbooks'),k2Section=q('evalHubK2'),landing=q('evalHubLanding');
        if(view==='workbooks'){
            if(workbooksSection)workbooksSection.hidden=false;
            if(k2Section)k2Section.hidden=true;
            if(landing)landing.hidden=true;
        } else if(view==='k2'){
            if(workbooksSection)workbooksSection.hidden=true;
            if(k2Section)k2Section.hidden=false;
            if(landing)landing.hidden=true;
        } else {
            if(workbooksSection)workbooksSection.hidden=true;
            if(k2Section)k2Section.hidden=true;
            if(landing)landing.hidden=false;
        }
    }
    return{mount:mount,activate:activate,home:home,showSets:showSets,selectSet:selectSet,listEvalSets:listEvalSets,saveEvalSet:saveNewSet};
})();