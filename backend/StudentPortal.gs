"use strict";
// Portal marks are self-reported; they are not Google Forms submission data.
var STUDENT_FORM_HEADERS = ['id','setId','grade','section','firstNumber','lastNumber','teacher','formUrl','createdBy','createdAt','updatedAt'];
var STUDENT_PORTAL_HEADERS = ['setId','token','active','createdAt','updatedAt'];
function spSheet(name, headers, create) {
    var book = SpreadsheetApp.openById(prop('SHEET_ID'));
    var sh = book.getSheetByName(name);
    if (!sh && create) { sh = book.insertSheet(name); sh.appendRow(headers); }
    if (!sh) return null;
    if (!sh.getLastRow() && create) sh.appendRow(headers);
    var vals = sh.getDataRange().getValues();
    var head = vals.length ? vals[0].map(function (x) { return String(x || '').trim().toLowerCase(); }) : [];
    var cols = {}; headers.forEach(function (name) { var i = head.indexOf(name.toLowerCase()); if (i < 0) throw httpError('Student portal sheet headers are missing or invalid: ' + name, 'CONFIG'); cols[name] = i; });
    return { sheet: sh, values: vals, cols: cols, width: head.length };
}
function spSet(setId) {
    setId = String(setId || '').trim();
    var set = handleListEvalSets(null).filter(function (x) { return x.id === setId; })[0];
    if (!set) throw httpError('Evaluation set is missing or archived.', 'NOT_FOUND');
    return set;
}
function spSafeText(value, label, max) {
    var s = String(value == null ? '' : value).trim();
    if (!s || s.length > max || /^[=+\-@]/.test(s) || /[\r\n\x00-\x1f]/.test(s)) throw httpError('Enter a valid ' + label + '.', 'BAD_REQUEST');
    return s;
}
function spFormUrl(value) {
    var s = String(value || '').trim();
    if (s.length > 1800 || /[\s"'<>\\]/.test(s)) throw httpError('Enter a valid Google Forms responder link.', 'BAD_REQUEST');
    var longForm = /^https:\/\/docs\.google\.com\/forms\/(?:u\/\d+\/)?d\/(?:e\/)?[A-Za-z0-9_-]+\/viewform(?:\?[^#]*)?(?:#.*)?$/i;
    var shortForm = /^https:\/\/forms\.gle\/[A-Za-z0-9_-]+(?:\?[^#]*)?(?:#.*)?$/i;
    if (!longForm.test(s) && !shortForm.test(s)) throw httpError('Use a Google Forms responder link (docs.google.com/forms/.../viewform or forms.gle).', 'BAD_REQUEST');
    return s;
}
function spNumber(value, label) { var s = String(value == null ? '' : value).trim(); if (!/^\d{1,4}$/.test(s) || +s < 1 || +s > 9999) throw httpError('Enter a valid ' + label + ' from 1 to 9999.', 'BAD_REQUEST'); return Number(s); }
function spGrade(value) { var n = spNumber(value, 'grade'); if (n < 3 || n > 12) throw httpError('Choose a grade from 3 to 12.', 'BAD_REQUEST'); return n; }
function spReadLinks(create) {
    var d = spSheet('StudentEvalLinks', STUDENT_FORM_HEADERS, create); if (!d) return [];
    var c = d.cols, modeIndex=d.values[0].map(function(v){return String(v||'').trim().toLowerCase();}).indexOf('numbermode');
    return d.values.slice(1).map(function (r, i) {
        var id=String(r[c.id] || ''), setId=String(r[c.setId] || ''), mode=modeIndex<0 ? '' : String(r[modeIndex] || '').trim().toLowerCase();
        if(id && setId && mode && ['all','odd','even'].indexOf(mode)<0) throw httpError('Invalid numberMode in StudentEvalLinks. Use all, odd, or even.', 'CONFIG');
        return { row:i+2, id:id, setId:setId, grade:Number(r[c.grade]), section:String(r[c.section] || ''), first:Number(r[c.firstNumber]), last:Number(r[c.lastNumber]), teacher:String(r[c.teacher] || ''), url:String(r[c.formUrl] || ''), createdBy:String(r[c.createdBy] || ''), createdAt:String(r[c.createdAt] || ''), updatedAt:String(r[c.updatedAt] || ''), numberMode:mode || 'all' };
    }).filter(function (x) { return x.id && x.setId; });
}
function spEnsureNumberMode(d) {
    var index=d.values[0].map(function(v){return String(v||'').trim().toLowerCase();}).indexOf('numbermode');
    if(index<0){
        index=d.width;
        if(d.sheet.getMaxColumns()<index+1) d.sheet.insertColumnsAfter(d.sheet.getMaxColumns(),index+1-d.sheet.getMaxColumns());
        d.sheet.getRange(1,index+1).setValue('numberMode');
        d.width=index+1;
        d.values.forEach(function(row){while(row.length<d.width)row.push('');});
        d.values[0][index]='numberMode';
    }
    d.cols.numberMode=index;
}
function spEligible(link, n) { return n>=link.first && n<=link.last && (link.numberMode==='all' || (link.numberMode==='odd' ? n%2===1 : n%2===0)); }
function spReadPortals(create) {
    var d = spSheet('StudentEvalPortals', STUDENT_PORTAL_HEADERS, create); if (!d) return [];
    var c = d.cols; return d.values.slice(1).map(function (r, i) { return { row:i+2, setId:String(r[c.setId] || ''), token:String(r[c.token] || ''), active:String(r[c.active] || '') === 'true', createdAt:String(r[c.createdAt] || '') }; }).filter(function (x) { return x.setId; });
}
function spWrite(d, row, data) {
    var existing = row ? d.values[row - 1].slice() : Array(d.width).fill('');
    Object.keys(data).forEach(function (k) { existing[d.cols[k]] = data[k]; });
    if (row) d.sheet.getRange(row, 1, 1, d.width).setValues([existing]); else d.sheet.appendRow(existing);
}
function spLock(fn) { var lock=LockService.getScriptLock(); lock.waitLock(30000); try { return fn(); } finally { lock.releaseLock(); } }
function handleStudentPortalAdmin(session, p) {
    var set = spSet(p.setId), links = spReadLinks(false).filter(function (r) { return r.setId === set.id; });
    var portal = spReadPortals(false).filter(function (r) { return r.setId === set.id && r.active; })[0];
    return { parityVersion:2, setName:set.name, links:links.map(function (r) { return { id:r.id, grade:r.grade, section:r.section, first:r.first, last:r.last, teacher:r.teacher, url:r.url, numberMode:r.numberMode }; }), token:portal ? portal.token : '' };
}
function handleSaveStudentForm(session, p) { return spLock(function () {
    var set = spSet(p.setId), id = String(p.id || ''), grade = spGrade(p.grade), section=spSafeText(p.section,'section',100), teacher=spSafeText(p.teacher,'teacher name',120), mode=String(p.numberMode || 'all'), url=spFormUrl(p.url);
    if(['all','odd','even'].indexOf(mode)<0) throw httpError('Choose all, odd, or even class numbers.', 'BAD_REQUEST');
    var first=mode==='all' ? spNumber(p.first,'first class number') : 1, last=mode==='all' ? spNumber(p.last,'last class number') : 9999;
    if (last < first || (mode==='all' && last-first > 499)) throw httpError('The range must be in order and contain at most 500 class numbers.', 'BAD_REQUEST');
    var candidate={first:first,last:last,numberMode:mode}; if(!spEligible(candidate,first) && (first===last || !spEligible(candidate,first+1))) throw httpError('There are no matching class numbers in this range.', 'BAD_REQUEST');
    var links=spReadLinks(true), existing=id ? links.filter(function (x) { return x.id===id && x.setId===set.id; })[0] : null;
    if (id && !existing) throw httpError('Evaluation not found in this set.', 'NOT_FOUND');
    var overlap = links.some(function (x) { if(x.id===id || x.setId!==set.id || x.grade!==grade || x.section.toLowerCase()!==section.toLowerCase() || x.teacher.toLowerCase()!==teacher.toLowerCase()) return false; for(var n=Math.max(first,x.first),end=Math.min(last,x.last);n<=end;n++) if(spEligible(candidate,n)&&spEligible(x,n))return true; return false; });
    if (overlap) throw httpError('This teacher already has an overlapping class-number range for that grade and section.', 'CONFLICT');
    var d=spSheet('StudentEvalLinks', STUDENT_FORM_HEADERS, true), now=new Date().toISOString();
    spEnsureNumberMode(d);
    var item={ id:id || randomToken(16), setId:set.id, grade:grade, section:section, firstNumber:first, lastNumber:last, teacher:teacher, formUrl:url, numberMode:mode, createdBy:existing ? existing.createdBy : session.username, createdAt:existing ? existing.createdAt : now, updatedAt:now };
    spWrite(d, existing && existing.row, item); return { id:item.id, saved:true, parityVersion:2, numberMode:mode };
}); }
function handleDeleteStudentForm(session, p) { return spLock(function () {
    var set=spSet(p.setId), item=spReadLinks(false).filter(function (x) { return x.id===String(p.id || '') && x.setId===set.id; })[0];
    if (!item) throw httpError('Evaluation not found.', 'NOT_FOUND');
    spSheet('StudentEvalLinks', STUDENT_FORM_HEADERS, false).sheet.deleteRow(item.row); return { removed:true };
}); }
function handleSetStudentPortal(session, p) { return spLock(function () {
    var set=spSet(p.setId), enabled=p.enabled === true, rows=spReadPortals(true), item=rows.filter(function (x) { return x.setId===set.id; })[0], now=new Date().toISOString();
    var token=enabled ? ((item && item.active && item.token) || randomToken(24)) : '';
    spWrite(spSheet('StudentEvalPortals', STUDENT_PORTAL_HEADERS, true), item && item.row, { setId:set.id, token:token, active:enabled ? 'true' : 'false', createdAt:item ? item.createdAt : now, updatedAt:now });
    return { token:token, enabled:enabled };
}); }
function spPublicSet(token) {
    token=String(token || ''); if (!/^[a-f0-9]{48}$/.test(token)) throw httpError('This student link is invalid or no longer active.', 'NOT_FOUND');
    var portal=spReadPortals(false).filter(function (x) { return x.active && x.token === token; })[0];
    if (!portal) throw httpError('This student link is invalid or no longer active.', 'NOT_FOUND');
    try { return spSet(portal.setId); } catch(e) { throw httpError('This student link is invalid or no longer active.', 'NOT_FOUND'); }
}
function handleStudentPortalInfo(p) {
    var set=spPublicSet(p.portalToken), groups={};
    spReadLinks(false).filter(function (x) { return x.setId===set.id && x.grade>=3 && x.grade<=12 && x.section && x.first>=1 && x.last>=x.first && (x.last-x.first<=499 || (x.numberMode!=='all' && x.first===1 && x.last===9999)); }).forEach(function(x) {
        var k=x.grade+'|'+x.section.toLowerCase(); if (!groups[k]) groups[k]={grade:x.grade,section:x.section,numbers:{},requiresClassNumberEntry:false};
        if(x.numberMode!=='all') groups[k].requiresClassNumberEntry=true;
        if(x.last-x.first<=499) for (var n=x.first;n<=x.last;n++) if(spEligible(x,n)) groups[k].numbers[n]=true;
    });
    return { name:set.name, groups:Object.keys(groups).map(function (k) { var x=groups[k]; return {grade:x.grade,section:x.section,requiresClassNumberEntry:x.requiresClassNumberEntry,numbers:Object.keys(x.numbers).map(Number).sort(function(a,b){return a-b;})}; }).sort(function(a,b){return a.grade-b.grade || a.section.localeCompare(b.section);}) };
}
var STUDENT_MARK_HEADERS = ['setId','linkId','linkVersion','grade','section','number','markedAt'];
function spMarks(create) {
    var d=spSheet('StudentEvalMarks',STUDENT_MARK_HEADERS,create); if(!d)return [];
    var c=d.cols;return d.values.slice(1).map(function(r,i){return {row:i+2,setId:String(r[c.setId]||''),linkId:String(r[c.linkId]||''),linkVersion:String(r[c.linkVersion]||''),grade:Number(r[c.grade]),section:String(r[c.section]||''),number:Number(r[c.number])};}).filter(function(x){return x.setId&&x.linkId;});
}
function spMarkMatches(mark,link,number){return mark.setId===link.setId&&mark.linkId===link.id&&mark.linkVersion===link.updatedAt&&mark.grade===link.grade&&mark.section.toLowerCase()===link.section.toLowerCase()&&mark.number===number;}
// Highest entered number is an observation, not an authenticated roster.
var STUDENT_SEEN_HEADERS=['setId','grade','section','highest','updatedAt'];
function spSeen(create){
    var d=spSheet('StudentEvalSeen',STUDENT_SEEN_HEADERS,create); if(!d)return [];
    var c=d.cols;return d.values.slice(1).map(function(r,i){return {row:i+2,setId:String(r[c.setId]||''),grade:Number(r[c.grade]),section:String(r[c.section]||''),highest:Number(r[c.highest])||0};}).filter(function(r){return r.setId&&r.section;});
}
function spRememberSeen(token,setId,grade,section,number){return spLock(function(){
    if(spPublicSet(token).id!==setId)throw httpError('This student link is invalid or no longer active.','NOT_FOUND');
    var rows=spSeen(true),old=rows.filter(function(x){return x.setId===setId&&x.grade===grade&&x.section.toLowerCase()===section.toLowerCase();})[0];
    if(!old || number>old.highest){var d=spSheet('StudentEvalSeen',STUDENT_SEEN_HEADERS,true);spWrite(d,old&&old.row,{setId:setId,grade:grade,section:section,highest:number,updatedAt:new Date().toISOString()});}
});}
function handleStudentPortalForms(p) {
    var set=spPublicSet(p.portalToken), grade=spGrade(p.grade), section=spSafeText(p.section,'section',100), number=spNumber(p.number,'class number'), marks=spMarks(false);
    var links=spReadLinks(false), sectionLinks=links.filter(function(x){return x.setId===set.id&&x.grade===grade&&x.section.toLowerCase()===section.toLowerCase();});
    if(sectionLinks.some(function(x){return x.numberMode!=='all'&&x.first===1&&x.last===9999;})) spRememberSeen(p.portalToken,set.id,grade,section,number);
    var forms=sectionLinks.filter(function(x){return spEligible(x,number);}).map(function(x){return {id:x.id,teacher:x.teacher,url:spFormUrl(x.url),marked:marks.some(function(m){return spMarkMatches(m,x,number);})};});
    return {forms:forms};
}
function handleMarkStudentEvaluation(p) {return spLock(function(){
    var set=spPublicSet(p.portalToken),grade=spGrade(p.grade),section=spSafeText(p.section,'section',100),number=spNumber(p.number,'class number');
    if(typeof p.marked!=='boolean')throw httpError('Choose whether to mark this form done.','BAD_REQUEST');
    var link=spReadLinks(false).filter(function(x){return x.id===String(p.linkId||'')&&x.setId===set.id&&x.grade===grade&&x.section.toLowerCase()===section.toLowerCase()&&spEligible(x,number);})[0];
    if(!link)throw httpError('This form is not assigned to the selected class number.','NOT_FOUND');
    var marks=spMarks(p.marked),existing=marks.filter(function(x){return x.setId===set.id&&x.linkId===link.id&&x.grade===grade&&x.section.toLowerCase()===section.toLowerCase()&&x.number===number;})[0];
    if(p.marked){
        var d=spSheet('StudentEvalMarks',STUDENT_MARK_HEADERS,true);
        d.sheet.getRange(2,d.cols.linkVersion+1,Math.max(1,d.sheet.getMaxRows()-1),1).setNumberFormat('@');
        spWrite(d,existing&&existing.row,{setId:set.id,linkId:link.id,linkVersion:link.updatedAt,grade:grade,section:link.section,number:number,markedAt:new Date().toISOString()});
    }else if(existing){spSheet('StudentEvalMarks',STUDENT_MARK_HEADERS,false).sheet.deleteRow(existing.row);}
    return {marked:p.marked};
});}
function handleEvaluationProgress(session,p){
    var set=spSet(p.setId),marks=spMarks(false),seen=spSeen(false),links=spReadLinks(false).filter(function(x){return x.setId===set.id;});
    return {evaluations:links.map(function(x){var done=[],pending=[],observed=x.numberMode!=='all'&&x.first===1&&x.last===9999,highest=0;
        if(observed){seen.forEach(function(r){if(r.setId===set.id&&r.grade===x.grade&&r.section.toLowerCase()===x.section.toLowerCase())highest=Math.max(highest,r.highest);});marks.forEach(function(m){if(m.setId===set.id&&m.grade===x.grade&&m.section.toLowerCase()===x.section.toLowerCase())highest=Math.max(highest,m.number);});}
        var limit=observed?Math.min(9999,highest):x.last,marked={};marks.forEach(function(m){if(spMarkMatches(m,x,m.number))marked[m.number]=true;});
        for(var n=x.first;n<=limit;n++){if(spEligible(x,n))(marked[n]?done:pending).push(n);}
        return {teacher:x.teacher,grade:x.grade,section:x.section,first:x.first,last:x.last,numberMode:x.numberMode,observedLimit:observed,highestEntered:observed?highest:null,done:done,notMarked:pending};})};
}

// Private evaluation-day schedule. Only the administrator actions expose it.
var EVAL_SCHEDULE_HEADERS = ['id','setId','date','startTime','endTime','grade','section','firstNumber','lastNumber','staff','location','createdAt','updatedAt'];
function spSchedules() {
    var d=spSheet('StudentEvalSchedule', EVAL_SCHEDULE_HEADERS, false); if (!d) return [];
    var c=d.cols;
    return d.values.slice(1).map(function(r,i){return {row:i+2,id:String(r[c.id]||''),setId:String(r[c.setId]||''),date:String(r[c.date]||''),startTime:String(r[c.startTime]||''),endTime:String(r[c.endTime]||''),grade:Number(r[c.grade]),section:String(r[c.section]||''),first:Number(r[c.firstNumber]),last:Number(r[c.lastNumber]),staff:String(r[c.staff]||''),location:String(r[c.location]||''),createdAt:String(r[c.createdAt]||'')};}).filter(function(x){return x.id&&x.setId;});
}
function handleEvaluationSchedules(session,p) {
    var set=spSet(p.setId);
    return {entries:spSchedules().filter(function(x){return x.setId===set.id;}).sort(function(a,b){return (a.date+' '+a.startTime).localeCompare(b.date+' '+b.startTime);}).map(function(x){delete x.row;delete x.createdAt;return x;})};
}
function handleSaveEvaluationSchedule(session,p) {return spLock(function(){
    var set=spSet(p.setId), id=String(p.id||''), rows=spSchedules(), old=id?rows.filter(function(x){return x.id===id&&x.setId===set.id;})[0]:null;
    if(id&&!old)throw httpError('Schedule entry not found in this evaluation set.','NOT_FOUND');
    var date=String(p.date||''), start=String(p.startTime||''), end=String(p.endTime||'');
    if(!/^\d{4}-\d{2}-\d{2}$/.test(date))throw httpError('Enter a valid evaluation date.','BAD_REQUEST');
    var day=new Date(date+'T00:00:00Z'); if(isNaN(day.getTime())||day.toISOString().slice(0,10)!==date)throw httpError('Enter a valid evaluation date.','BAD_REQUEST');
    if(!/^([01]\d|2[0-3]):[0-5]\d$/.test(start)||!/^([01]\d|2[0-3]):[0-5]\d$/.test(end)||end<=start)throw httpError('Enter a start time and a later end time on the same day.','BAD_REQUEST');
    var grade=spGrade(p.grade), section=spSafeText(p.section,'section',100), first=spNumber(p.first,'first class number'),last=spNumber(p.last,'last class number'),staff=spSafeText(p.staff,'assigned staff',200),location=spSafeText(p.location,'location',200);
    if(last<first||last-first>499)throw httpError('The range must be in order and contain at most 500 class numbers.','BAD_REQUEST');
    var d=spSheet('StudentEvalSchedule',EVAL_SCHEDULE_HEADERS,true),now=new Date().toISOString(), item={id:id||randomToken(16),setId:set.id,date:date,startTime:start,endTime:end,grade:grade,section:section,firstNumber:first,lastNumber:last,staff:staff,location:location,createdAt:old?old.createdAt:now,updatedAt:now};
    ['date','startTime','endTime'].forEach(function(k){d.sheet.getRange(2,d.cols[k]+1,Math.max(1,d.sheet.getMaxRows()-1),1).setNumberFormat('@');});
    spWrite(d,old&&old.row,item);return {id:item.id,saved:true};
});}
function handleDeleteEvaluationSchedule(session,p) {return spLock(function(){
    var set=spSet(p.setId),old=spSchedules().filter(function(x){return x.id===String(p.id||'')&&x.setId===set.id;})[0];
    if(!old)throw httpError('Schedule entry not found in this evaluation set.','NOT_FOUND');
    spSheet('StudentEvalSchedule',EVAL_SCHEDULE_HEADERS,false).sheet.deleteRow(old.row);return {removed:true};
});}
