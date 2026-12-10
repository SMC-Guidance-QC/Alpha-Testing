"use strict";
(function () {
    var token = decodeToken(location.hash.slice(1)), groups = [], forms = [], current = -1, marked = {}, sessionActive = false, ownedFullscreen = false, focusEpoch = 0, fullscreenPending = false, entryAttempted = false, autoFullscreenAllowed = true, wasFullscreen = false;
    function decodeToken(value){ if (/^[a-f0-9]{48}$/.test(value)) return value; if (!/^[A-Za-z0-9_-]{32}$/.test(value)) return ''; try { var bytes=atob(value.replace(/-/g,'+').replace(/_/g,'/')), hex=''; if(bytes.length!==24)return ''; for(var i=0;i<bytes.length;i++)hex+=bytes.charCodeAt(i).toString(16).padStart(2,'0'); return hex; } catch(e){return '';} }
    function q(id){return document.getElementById(id);}
    function fullscreenStatus() {
        var box=q('fullscreenNotice'), button=q('enterFullscreen'), toggle=q('fullscreenToggle');
        var inFullscreen=!!document.fullscreenElement, supported=!!(document.fullscreenEnabled && document.documentElement.requestFullscreen);
        if(toggle){toggle.textContent=supported?(inFullscreen?'Exit fullscreen':'Enter fullscreen'):'Fullscreen unavailable';toggle.disabled=!supported||fullscreenPending;toggle.setAttribute('aria-pressed',String(inFullscreen));}
        if(!box || !button)return;
        if(!sessionActive){box.hidden=true;return;} box.hidden=false;
        q('fullscreenText').textContent=inFullscreen?'Fullscreen is on. Finish every form before leaving.':(supported?'Fullscreen is off. Return to fullscreen to keep working. You can ask your teacher for help.':'Fullscreen is not available on this device. Continue here and ask your teacher for help if needed.');
        button.hidden=inFullscreen||!supported;button.disabled=fullscreenPending;
    }
    function requestFocus(){
        if(document.fullscreenElement || fullscreenPending){fullscreenStatus();return;}
        if(!document.fullscreenEnabled || !document.documentElement.requestFullscreen){fullscreenStatus();return;}
        try {
            var attempt=++focusEpoch, result=document.documentElement.requestFullscreen(); fullscreenPending=true; fullscreenStatus();
            Promise.resolve(result).then(function(){
                fullscreenPending=false;
                if(attempt!==focusEpoch){if(!sessionActive && document.fullscreenElement && document.exitFullscreen) document.exitFullscreen().catch(function(){});fullscreenStatus();return;}
                ownedFullscreen=true; fullscreenStatus();
            }).catch(function(){fullscreenPending=false;fullscreenStatus();});
        } catch(e) { fullscreenPending=false;fullscreenStatus(); }
    }
    function finishFocus(){ focusEpoch++; sessionActive=false; fullscreenStatus(); if(ownedFullscreen && document.fullscreenElement && document.exitFullscreen) document.exitFullscreen().catch(function(){}); ownedFullscreen=false; }
    document.addEventListener('fullscreenchange',function(){var now=!!document.fullscreenElement;if(wasFullscreen&&!now){autoFullscreenAllowed=false;ownedFullscreen=false;}wasFullscreen=now;fullscreenStatus();});
    function firstInteraction(e){
        if(entryAttempted || !e.isTrusted || (e.type==='keydown' && e.key!=='Enter' && e.key!==' ') || e.target.closest('#fullscreenToggle'))return;
        entryAttempted=true; if(autoFullscreenAllowed)requestFocus();
    }
    document.addEventListener('pointerdown',firstInteraction,true);document.addEventListener('keydown',firstInteraction,true);
    window.addEventListener('beforeunload',function(e){if(sessionActive && forms.some(function(_,i){return !marked[i];})){e.preventDefault();e.returnValue='';}});
    q('fullscreenToggle').onclick=function(){entryAttempted=true;if(document.fullscreenElement && document.exitFullscreen){autoFullscreenAllowed=false;focusEpoch++;document.exitFullscreen().catch(fullscreenStatus);}else{autoFullscreenAllowed=true;requestFocus();}};
    q('enterFullscreen').onclick=function(){entryAttempted=true;autoFullscreenAllowed=true;requestFocus();};fullscreenStatus();
    function notice(message,bad){q('studentNotice').textContent=message;q('studentNotice').classList.toggle('error',!!bad);}
    function api(action,payload){var url=SMC.config && SMC.config.apiUrl;if(!url||url.indexOf('PASTE_')===0)return Promise.reject(new Error('The student portal is not configured. Please contact your teacher.'));return fetch(url,{method:'POST',headers:{'Content-Type':'text/plain;charset=utf-8'},body:JSON.stringify({action:action,payload:payload})}).then(function(r){return r.json();}).then(function(x){if(!x.ok)throw new Error(x.error||'Could not load the student portal.');return x.data;}).catch(function(e){if(e instanceof SyntaxError)throw new Error('The school server could not be reached. Please contact your teacher.');throw e;});}
    function option(value,label){var o=document.createElement('option');o.value=String(value);o.textContent=label;return o;}
    function fill(select,placeholder,values){select.replaceChildren(option('',placeholder));values.forEach(function(v){select.appendChild(option(v.value,v.label));});select.disabled=!values.length;}
    function validUrl(url){try{var u=new URL(url);if(u.protocol!=='https:'||u.username||u.password)return false;return (u.hostname==='forms.gle' && /^\/[a-zA-Z0-9_-]+$/.test(u.pathname)) || (u.hostname==='docs.google.com' && /^\/forms\/(?:u\/\d+\/)?d\/(?:e\/)?[a-zA-Z0-9_-]+\/viewform$/.test(u.pathname));}catch(e){return false;}}
    function embedUrl(url){var u=new URL(url);u.hash='';u.searchParams.set('embedded','true');return u.toString();}
    function setNumberMode(match){var typed=!!(match&&match.requiresClassNumberEntry),select=q('studentNumber'),input=q('studentNumberInput');q('studentNumberSelectWrap').hidden=typed;q('studentNumberInputWrap').hidden=!typed;input.value='';input.disabled=!typed;input.required=typed;fill(select,'Select number',match?(match.numbers||[]).map(function(n){return {value:n,label:String(n)};}):[]);select.required=!typed;if(typed)select.disabled=true;}
    function selectedNumber(){return +(q('studentNumberInputWrap').hidden?q('studentNumber').value:q('studentNumberInput').value);}
    function setGrade(){var g=+q('studentGrade').value, matching=groups.filter(function(x){return x.grade===g;});fill(q('studentSection'),'Select section',matching.map(function(x){return {value:x.section,label:x.section};}));setNumberMode(null);}
    function setSection(){var g=+q('studentGrade').value,s=q('studentSection').value, match=groups.find(function(x){return x.grade===g&&x.section===s;});setNumberMode(match);}
    function displaySelection(){sessionActive=false;fullscreenStatus();q('formFrame').removeAttribute('src');q('formsCard').hidden=true;q('doneCard').hidden=true;q('selectionCard').hidden=false;current=-1;forms=[];marked={};q('studentGrade').focus();}
    function drawTeachers(){var host=q('teacherList');host.replaceChildren();forms.forEach(function(form,i){var b=document.createElement('button');b.type='button';b.className=i===current?'active':'';b.textContent=form.teacher;if(marked[i]){var tick=document.createElement('span');tick.textContent='✓';tick.setAttribute('aria-label','marked submitted');b.appendChild(tick);}b.onclick=function(){if(current===i)return;if(current>=0 && !marked[current] && !confirm('Leave this form? Any answers not submitted may be lost.'))return;showForm(i);};host.appendChild(b);});}
    function showForm(i){current=i;var f=forms[i];drawTeachers();q('frameSection').hidden=false;q('formProgress').textContent='TEACHER '+(i+1)+' OF '+forms.length;q('currentTeacher').textContent=f.teacher;q('formFrame').title='Google Form for '+f.teacher;q('formFrame').src=embedUrl(f.url);q('openForm').href=f.url;q('submittedCheck').checked=!!marked[i];q('previousTeacher').disabled=i===0;q('nextTeacher').disabled=!marked[i];q('nextTeacher').textContent=i===forms.length-1?'Finish list ✓':'Next teacher →';q('frameSection').scrollIntoView({block:'start',behavior:'auto'});q('currentTeacher').setAttribute('tabindex','-1');q('currentTeacher').focus({preventScroll:true});}
    q('studentGrade').onchange=setGrade;q('studentSection').onchange=setSection;
    q('studentSelect').onsubmit=function(e){e.preventDefault();var grade=+q('studentGrade').value,section=q('studentSection').value,number=selectedNumber();if(!grade||!section||!Number.isInteger(number)||number<1||number>9999)return;if(autoFullscreenAllowed)requestFocus();var btn=q('findForms');btn.disabled=true;notice('Finding your forms…');api('studentPortalForms',{portalToken:token,grade:grade,section:section,number:number}).then(function(d){btn.disabled=false;forms=(d.forms||[]).filter(function(x){return x&&validUrl(x.url)&&x.teacher;});if(!forms.length){sessionActive=false;fullscreenStatus();notice('No forms are assigned to that selection. Check your details or ask your teacher.',true);return;}marked={};forms.forEach(function(f,i){marked[i]=!!f.marked;});current=-1;q('teacherList').replaceChildren();q('frameSection').hidden=true;q('studentSummary').textContent='Grade '+grade+' · '+section+' · Class number '+number+' · '+forms.length+' teacher'+(forms.length===1?'':'s');q('selectionCard').hidden=true;q('doneCard').hidden=true;q('formsCard').hidden=false;sessionActive=true;fullscreenStatus();drawTeachers();q('formsTitle').setAttribute('tabindex','-1');q('formsTitle').focus();notice('');}).catch(function(err){btn.disabled=false;sessionActive=false;fullscreenStatus();notice(err.message||'Could not load your forms. Please try again.',true);});};
    q('submittedCheck').onchange=function(){
        var box=this,index=current,desired=box.checked,previous=!!marked[index];
        box.disabled=true;q('previousTeacher').disabled=true;q('nextTeacher').disabled=true;q('changeDetails').disabled=true;
        Array.from(q('teacherList').querySelectorAll('button')).forEach(function(b){b.disabled=true;});
        q('markNotice').textContent='Saving your selection…';
        api('markStudentEvaluation',{portalToken:token,grade:+q('studentGrade').value,section:q('studentSection').value,number:selectedNumber(),linkId:forms[index].id,marked:desired}).then(function(){
            marked[index]=desired;q('markNotice').textContent=desired?'Marked done.':'Mark removed.';
        }).catch(function(){box.checked=previous;q('markNotice').textContent='Could not save. Please check your connection and try again.';}).then(function(){
            box.disabled=false;q('previousTeacher').disabled=index===0;q('nextTeacher').disabled=!marked[index];q('changeDetails').disabled=false;drawTeachers();
        });
    };
    q('nextTeacher').onclick=function(){if(!marked[current])return;if(current<forms.length-1){showForm(current+1);q('currentTeacher').setAttribute('tabindex','-1');q('currentTeacher').focus();}else if(forms.some(function(_,i){return !marked[i];})){alert('Please open and submit each teacher form before finishing.');}else{finishFocus();q('formFrame').removeAttribute('src');q('formsCard').hidden=true;q('doneCard').hidden=false;q('doneCard').scrollIntoView({block:'start'});}};
    q('previousTeacher').onclick=function(){if(current<=0)return;if(!marked[current]&&!confirm('Leave this form? Any answers not submitted may be lost.'))return;showForm(current-1);};
    q('changeDetails').onclick=function(){if(current>=0&&!marked[current]&&!confirm('Change your details? Any answers not submitted may be lost.'))return;displaySelection();};q('startOver').onclick=displaySelection;q('reviewForms').onclick=function(){sessionActive=true;fullscreenStatus();q('doneCard').hidden=true;q('formsCard').hidden=false;showForm(0);};
    if(!/^[a-f0-9]{48}$/.test(token)){notice('This student link is incomplete or invalid. Ask your teacher for the current link.',true);return;}
    api('studentPortalInfo',{portalToken:token}).then(function(d){groups=Array.isArray(d.groups)?d.groups:[];q('portalSet').textContent=d.name||'Teacher evaluations';q('portalSet').hidden=false;var grades=Array.from(new Set(groups.map(function(g){return g.grade;}))).sort(function(a,b){return a-b;});fill(q('studentGrade'),'Select grade',grades.map(function(n){return {value:n,label:'Grade '+n};}));q('findForms').disabled=!grades.length;notice(grades.length?'Choose your details to continue.':'No forms have been assigned yet. Please ask your teacher.');}).catch(function(err){notice(err.message||'Could not load the student portal. Please try again later.',true);});
})();
