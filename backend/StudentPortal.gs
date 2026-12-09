"use strict";
// Public student assignments contain no roster or response data. Staff actions require a live session in doPost.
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
    if (id && !existing) throw httpError('Assignment not found in this set.', 'NOT_FOUND');
    var overlap = links.some(function (x) { return x.id !== id && x.setId === set.id && x.grade === grade && x.section.toLowerCase() === section.toLowerCase() && x.teacher.toLowerCase() === teacher.toLowerCase() && first <= x.last && last >= x.first; });
    if (overlap) throw httpError('This teacher already has an overlapping class-number range for that grade and section.', 'CONFLICT');
    var d=spSheet('StudentEvalLinks', STUDENT_FORM_HEADERS, true), now=new Date().toISOString();
    var item={ id:id || randomToken(16), setId:set.id, grade:grade, section:section, firstNumber:first, lastNumber:last, teacher:teacher, formUrl:url, createdBy:existing ? existing.createdBy : session.username, createdAt:existing ? existing.createdAt : now, updatedAt:now };
    spWrite(d, existing && existing.row, item); return { id:item.id, saved:true };
}); }
function handleDeleteStudentForm(session, p) { return spLock(function () {
    var set=spSet(p.setId), item=spReadLinks(false).filter(function (x) { return x.id===String(p.id || '') && x.setId===set.id; })[0];
    if (!item) throw httpError('Assignment not found.', 'NOT_FOUND');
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
function handleStudentPortalForms(p) {
    var set=spPublicSet(p.portalToken), grade=spGrade(p.grade), section=spSafeText(p.section,'section',100), number=spNumber(p.number,'class number');
    var forms=spReadLinks(false).filter(function(x){ return x.setId===set.id && x.grade===grade && x.section.toLowerCase()===section.toLowerCase() && x.first<=number && x.last>=number; }).map(function(x){ return { teacher:x.teacher, url:spFormUrl(x.url) }; });
    return { forms:forms };
}
