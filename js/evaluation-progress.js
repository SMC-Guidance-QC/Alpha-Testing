"use strict";
window.SMC=window.SMC||{};
SMC.evaluationProgress=(function(){
    var generation=0;
    function esc(v){return String(v==null?'':v).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;').replace(/'/g,'&#39;');}
    function mount(setId,host){
        if(!host)return;var stamp=++generation;
        host.innerHTML='<section class="spa-card spa-list spa-progress"><div class="spa-progress-head"><div><span class="spa-kicker">ADMIN DASHBOARD</span><h3>Student-marked progress</h3><p>See class numbers marked done for each teacher form.</p></div><button id="progressRefresh" class="spa-secondary" type="button">Refresh</button></div><div class="spa-progress-warning">Students mark their own progress. This does not verify a Google Forms submission or student identity. Anyone with the student link can select another number.</div><p id="progressStatus" class="spa-message" role="status" aria-live="polite">Loading progress…</p><div id="progressList"></div></section>';
        function q(id){return host.querySelector('#'+id);}function active(){return stamp===generation&&host.isConnected;}
        function render(items){
            if(!items.length){q('progressList').innerHTML='<p class="spa-empty">Add an evaluation to start tracking progress.</p>';return;}
            q('progressList').innerHTML=items.map(function(x){var done=x.done||[],pending=x.notMarked||[],total=done.length+pending.length,pct=total?Math.round(done.length*100/total):0;
                function numbers(xs){return xs.length?esc(xs.join(', ')):'None';}
                return '<article class="spa-progress-item"><div class="spa-progress-title"><div><h4>'+esc(x.teacher)+'</h4><p>Grade '+esc(x.grade)+' · '+esc(x.section)+' · Class numbers '+esc(x.first)+'–'+esc(x.last)+'</p></div><strong>'+done.length+' / '+total+' marked</strong></div><div class="spa-progress-bar" role="progressbar" aria-label="Student-marked progress" aria-valuemin="0" aria-valuemax="'+total+'" aria-valuenow="'+done.length+'"><span style="width:'+pct+'%"></span></div><div class="spa-progress-groups"><div><strong>Marked done · '+done.length+'</strong><p>'+numbers(done)+'</p></div><div><strong>Not yet marked · '+pending.length+'</strong><p>'+numbers(pending)+'</p></div></div></article>';
            }).join('');
        }
        function load(){q('progressRefresh').disabled=true;q('progressStatus').textContent='Loading progress…';SMC.api.evaluationProgress({setId:setId}).then(function(d){if(!active())return;q('progressRefresh').disabled=false;q('progressStatus').textContent='';render(d.evaluations||[]);}).catch(function(e){if(!active())return;q('progressRefresh').disabled=false;q('progressList').innerHTML='';q('progressStatus').textContent=e.message||'Could not load progress.';q('progressStatus').classList.add('error');});}
        q('progressRefresh').onclick=function(){q('progressStatus').classList.remove('error');load();};load();
    }
    return {mount:mount};
})();
