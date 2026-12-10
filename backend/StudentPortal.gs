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
    var c = d.cols; return d.values.slice(1).map(function (r, i) { return { row:i+2, id:String(r[c.id] || ''), setId:String(r[c.setId] || ''), grade:Number(r[c.grade]), section:String(r[c.section] || ''), first:Number(r[c.firstNumber]), last:Number(r[c.lastNumber]), teacher:String(r[c.teacher] || ''), url:String(r[c.formUrl] || ''), createdBy:String(r[c.createdBy] || ''), createdAt:String(r[c.createdAt] || ''), updatedAt:String(r[c.updatedAt] || '') }; }).filter(function (x) { return x.id && x.setId; });
}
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
    return { setName:set.name, links:links.map(function (r) { return { id:r.id, grade:r.grade, section:r.section, first:r.first, last:r.last, teacher:r.teacher, url:r.url }; }), token:portal ? portal.token : '' };
}
function handleSaveStudentForm(session, p) { return spLock(function () {
    var set = spSet(p.setId), id = String(p.id || ''), grade = spGrade(p.grade), section=spSafeText(p.section,'section',100), teacher=spSafeText(p.teacher,'teacher name',120), first=spNumber(p.first,'first class number'), last=spNumber(p.last,'last class number'), url=spFormUrl(p.url);
    if (last < first || last-first > 499) throw httpError('The range must be in order and contain at most 500 class numbers.', 'BAD_REQUEST');
    var links=spReadLinks(true), existing=id ? links.filter(function (x) { return x.id===id && x.setId===set.id; })[0] : null;
    if (id && !existing) throw httpError('Evaluation not found in this set.', 'NOT_FOUND');
    var overlap = links.some(function (x) { return x.id !== id && x.setId === set.id && x.grade === grade && x.section.toLowerCase() === section.toLowerCase() && x.teacher.toLowerCase() === teacher.toLowerCase() && first <= x.last && last >= x.first; });
    if (overlap) throw httpError('This teacher already has an overlapping class-number range for that grade and section.', 'CONFLICT');
    var d=spSheet('StudentEvalLinks', STUDENT_FORM_HEADERS, true), now=new Date().toISOString();
    var item={ id:id || randomToken(16), setId:set.id, grade:grade, section:section, firstNumber:first, lastNumber:last, teacher:teacher, formUrl:url, createdBy:existing ? existing.createdBy : session.username, createdAt:existing ? existing.createdAt : now, updatedAt:now };
    spWrite(d, existing && existing.row, item); return { id:item.id, saved:true };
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
    spReadLinks(false).filter(function (x) { return x.setId===set.id && x.grade>=3 && x.grade<=12 && x.section && x.first>=1 && x.last>=x.first && x.last-x.first<=499; }).forEach(function(x) {
        var k=x.grade+'|'+x.section.toLowerCase(); if (!groups[k]) groups[k]={grade:x.grade,section:x.section,numbers:{}};
        for (var n=x.first;n<=x.last;n++) groups[k].numbers[n]=true;
    });
    return { name:set.name, groups:Object.keys(groups).map(function (k) { var x=groups[k]; return {grade:x.grade,section:x.section,numbers:Object.keys(x.numbers).map(Number).sort(function(a,b){return a-b;})}; }).sort(function(a,b){return a.grade-b.grade || a.section.localeCompare(b.section);}) };
}
var STUDENT_MARK_HEADERS = ['setId','linkId','linkVersion','grade','section','number','markedAt'];
function spMarks(create) {
    var d=spSheet('StudentEvalMarks',STUDENT_MARK_HEADERS,create); if(!d)return [];
    var c=d.cols;return d.values.slice(1).map(function(r,i){return {row:i+2,setId:String(r[c.setId]||''),linkId:String(r[c.linkId]||''),linkVersion:String(r[c.linkVersion]||''),grade:Number(r[c.grade]),section:String(r[c.section]||''),number:Number(r[c.number])};}).filter(function(x){return x.setId&&x.linkId;});
}
function spMarkMatches(mark,link,number){return mark.setId===link.setId&&mark.linkId===link.id&&mark.linkVersion===link.updatedAt&&mark.grade===link.grade&&mark.section.toLowerCase()===link.section.toLowerCase()&&mark.number===number;}
function handleStudentPortalForms(p) {
    var set=spPublicSet(p.portalToken), grade=spGrade(p.grade), section=spSafeText(p.section,'section',100), number=spNumber(p.number,'class number'), marks=spMarks(false);
    var forms=spReadLinks(false).filter(function(x){return x.setId===set.id&&x.grade===grade&&x.section.toLowerCase()===section.toLowerCase()&&x.first<=number&&x.last>=number;}).map(function(x){return {id:x.id,teacher:x.teacher,url:spFormUrl(x.url),marked:marks.some(function(m){return spMarkMatches(m,x,number);})};});
    return {forms:forms};
}
function handleMarkStudentEvaluation(p) {return spLock(function(){
    var set=spPublicSet(p.portalToken),grade=spGrade(p.grade),section=spSafeText(p.section,'section',100),number=spNumber(p.number,'class number');
    if(typeof p.marked!=='boolean')throw httpError('Choose whether to mark this form done.','BAD_REQUEST');
    var link=spReadLinks(false).filter(function(x){return x.id===String(p.linkId||'')&&x.setId===set.id&&x.grade===grade&&x.section.toLowerCase()===section.toLowerCase()&&x.first<=number&&x.last>=number;})[0];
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
    var set=spSet(p.setId),marks=spMarks(false),links=spReadLinks(false).filter(function(x){return x.setId===set.id;});
    return {evaluations:links.map(function(x){var done=[],pending=[];for(var n=x.first;n<=x.last&&n-x.first<500;n++){(marks.some(function(m){return spMarkMatches(m,x,n);})?done:pending).push(n);}return {teacher:x.teacher,grade:x.grade,section:x.section,first:x.first,last:x.last,done:done,notMarked:pending};})};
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
