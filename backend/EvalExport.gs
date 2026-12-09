/**
 * EvalExport.gs  -  Teacher Evaluation Workbook Builder
 * Drop-in addition for the SMC Guidance backend. Nothing in Code.gs changes.
 *
 * The automation, end to end:
 *   1. Scans FORMS_FOLDER_ID. Each SUBFOLDER is one teacher batch (e.g. PASTOR).
 *   2. Reads every Form / Sheet / CSV inside it as response rows.
 *   3. Detects the grade level from the Grade and Section answers.
 *   4. Copies the matching template tab, untouched, and fills
 *      TEACHER / SUBJECT TAUGHT / SECTION.
 *   5. Pastes each student's responses down the S1, S2, S3 ... columns so the
 *      template's OWN formulas compute the averages.
 *   6. Adds a COMMENTS SUMMARY tab: duplicates collapsed, shortest to longest,
 *      repeats counted, e.g. very cool (2).
 *   7. One output file per grade-level template, one tab per section. Grade 7
 *      and Grade 9 share the Junior High file; a Grade 6 becomes its own file.
 *
 * SETUP (one time)
 *   Script Properties:
 *     FORMS_FOLDER_ID     already used by listForms - the Drive folder of forms
 *     EVAL_TEMPLATE_ID    master template, uploaded to Drive AS A GOOGLE SHEET
 *     EVAL_OUTPUT_FOLDER  optional; defaults to a Generated Evaluations subfolder
 *
 *   Add to the switch in doPost() in Code.gs:
 *     case 'buildEvalWorkbooks': return ok(handleBuildEvalWorkbooks(requireStaff(session), payload));
 *     case 'listEvalBatches':    return ok(handleListEvalBatches(requireStaff(session)));
 *
 *   Then re-deploy the Web App.
 */

// Template geometry, mirroring the master template exactly.
//   rows     : template rows that receive scores, in questionnaire order
//   firstCol : column of S1
//   lastCol  : last S slot before AVERAGES
var EVAL_TEMPLATES = {
    shs: {
        sheetName: 'SENIOR HIGH SCHOOL TEMPLATE',
        label: 'SENIOR HIGH SCHOOL',
        rows: [7, 8, 9, 10, 11, 12, 13, 14, 18, 19, 20, 21, 22, 23, 24, 25],
        firstCol: 2, lastCol: 44   // B..AR = 43 students, AVERAGES in AS
    },
    jhs: {
        sheetName: 'JUNIOR HIGH SCHOOL TEMPLATE',
        label: 'JUNIOR HIGH SCHOOL',
        rows: [7, 8, 9, 10, 11, 12, 13, 14, 18, 19, 20, 21, 22, 23, 24, 25],
        firstCol: 2, lastCol: 51   // B..AY = 50 students, AVERAGES in AZ
    },
    g5g6: {
        sheetName: 'G5-G6 TEMPLATE',
        label: 'G5-G6',
        rows: [7, 8, 9, 10, 11, 12, 13, 14, 18, 19, 20, 21, 22, 23, 24, 25],
        firstCol: 2, lastCol: 43   // B..AQ = 42 students, AVERAGES in AR
    },
    g3g4: {
        sheetName: 'G3-G4 TEMPLATE',
        label: 'G3-G4',
        rows: [7, 10, 11, 12, 13, 16, 17, 18, 19, 20, 23, 24, 25, 26],
        firstCol: 2, lastCol: 45
    },
    kinderg2: {
        sheetName: 'KINDER - G2 TEMPLATE',
        label: 'KINDER-G2',
        rows: [7, 10, 11, 12, 13, 16, 17, 18, 19, 20, 23, 24, 25],
        firstCol: 2, lastCol: 45
    }
};

function evalTemplateKeyForGrade(grade) {
    if (grade === null || grade === undefined) return null;
    if (grade <= 2) return 'kinderg2';
    if (grade <= 4) return 'g3g4';
    if (grade <= 6) return 'g5g6';
    if (grade <= 10) return 'jhs';
    return 'shs';
}

var EVAL_LEVEL_FILTERS = {
    all: 'All levels',
    elementary: 'Elementary (Kinder–Grade 6)',
    kinderg2: 'Kinder–Grade 2',
    g3g4: 'Grades 3–4',
    g5g6: 'Grades 5–6',
    jhs: 'Junior High School (Grades 7–10)',
    shs: 'Senior High School (Grades 11–12)'
};

function evalNormalizeLevelFilter(value) {
    var key = String(value || 'all').toLowerCase().replace(/[^a-z0-9]/g, '');
    if (!EVAL_LEVEL_FILTERS[key]) throw httpError('Unknown evaluation level selection.', 'BAD_REQUEST');
    return key;
}

function evalRecordMatchesLevel(record, level) {
    level = level || 'all';
    var grade = Number(record.grade);
    if (level === 'all') return true;
    if (level === 'elementary') return grade >= 0 && grade <= 6;
    if (level === 'kinderg2') return grade >= 0 && grade <= 2;
    if (level === 'g3g4') return grade >= 3 && grade <= 4;
    if (level === 'g5g6') return grade >= 5 && grade <= 6;
    if (level === 'jhs') return grade >= 7 && grade <= 10;
    if (level === 'shs') return grade >= 11 && grade <= 12;
    return false;
}

var EVAL_TEACHER_KEYS = ['teacher', 'faculty', 'instructor', 'guro'];
var EVAL_SUBJECT_KEYS = ['subject', 'asignatura'];
var EVAL_SECTION_KEYS = ['grade and section', 'grade & section', 'grade level and section', 'section', 'grade'];
var EVAL_STUDENT_KEYS = ['your name', 'name of student', 'student name'];
var EVAL_ADVISER_KEYS = ['class adviser', 'adviser', 'advisor'];
var EVAL_TIME_KEYS = ['timestamp', 'time stamp'];

// ---------------------------------------------------------------------------
// Pure helpers
// ---------------------------------------------------------------------------

/** "4 ALWAYS" -> 4 ; "3 MOST OF THE TIME" -> 3 ; "" -> null */
function evalParseScore(value) {
    if (value === null || value === undefined) return null;
    var text = String(value).trim();
    if (!text) return null;
    var m = text.match(/^\s*(\d+(?:\.\d+)?)/);
    if (!m) return null;
    var n = Number(m[1]);
    return isNaN(n) ? null : n;
}

/** Detects the grade level from free-typed section answers. */
function evalDetectGrade(sectionText, fallbackText) {
    var section = String(sectionText || '');
    var low = (section + ' ' + String(fallbackText || '')).toLowerCase();
    if (/kinder|nursery|prep/.test(low)) return 0;

    // An explicit grade number is stronger than a broad folder name such as
    // “Junior High School” or “Senior High School”.
    var m = low.match(/(?:grade|gr\.?|g)\s*(\d{1,2})/);
    if (m) {
        var g = parseInt(m[1], 10);
        if (g >= 0 && g <= 12) return g;
    }
    m = low.match(/(?:^|[^a-z0-9])(\d{1,2})(?:[a-d]\b|\b)/);
    if (m) {
        var g2 = parseInt(m[1], 10);
        if (g2 >= 0 && g2 <= 12) return g2;
    }

    // When a form contains only the official section name, infer its grade
    // from the approved roster before using the generic JHS/SHS folder name.
    var sectionKey = evalSectionKey(section);
    if (sectionKey && typeof EVAL_SECTION_ROSTER !== 'undefined') {
        for (var grade in EVAL_SECTION_ROSTER) {
            if (!EVAL_SECTION_ROSTER.hasOwnProperty(grade)) continue;
            var list = EVAL_SECTION_ROSTER[grade] || [];
            for (var i = 0; i < list.length; i++) {
                var rosterKey = evalSectionKey(list[i]);
                if (sectionKey === rosterKey || sectionKey.indexOf(rosterKey) >= 0 || rosterKey.indexOf(sectionKey) >= 0) return Number(grade);
            }
        }
    }

    if (/senior\s*high|\bshs\b/.test(low)) return 11;
    if (/junior\s*high|\bjhs\b/.test(low)) return 7;
    return null;
}

/** Is this column a rating column, versus a comment / name / timestamp? */
function evalLooksLikeScale(values) {
    var filled = 0, numeric = 0, inRange = true;
    for (var i = 0; i < values.length; i++) {
        var raw = values[i];
        if (raw === null || raw === undefined || String(raw).trim() === '') continue;
        filled++;
        var n = evalParseScore(raw);
        if (n === null) continue;
        numeric++;
        if (n < 0 || n > 10) inRange = false;
    }
    if (!filled) return false;
    return inRange && numeric >= Math.max(1, Math.floor(filled * 0.6));
}

/** Most common non-empty value in a column. */
function evalMajority(rows, index) {
    if (index < 0) return '';
    var counts = {}, best = '', bestN = 0;
    for (var i = 0; i < rows.length; i++) {
        var cell = rows[i][index];
        var v = String(cell === undefined || cell === null ? '' : cell).trim();
        if (!v) continue;
        counts[v] = (counts[v] || 0) + 1;
        if (counts[v] > bestN) { bestN = counts[v]; best = v; }
    }
    return best;
}

/** Header lookup by keyword. */
function evalFindColumn(headers, keys) {
    for (var i = 0; i < headers.length; i++) {
        var low = String(headers[i] || '').trim().toLowerCase().replace(/:\s*$/, '');
        for (var k = 0; k < keys.length; k++) {
            if (low.indexOf(keys[k]) !== -1) return i;
        }
    }
    return -1;
}

function evalFindIdentityColumn(headers, type) {
    var allowed = type === 'teacher' ? {
        'teacher': 1, 'teacher name': 1, 'teachers name': 1, 'name of teacher': 1,
        'name of the teacher': 1, 'teacher being evaluated': 1, 'faculty': 1,
        'faculty name': 1, 'instructor': 1, 'instructor name': 1, 'guro': 1
    } : {
        'subject': 1, 'subject name': 1, 'name of subject': 1, 'name of the subject': 1,
        'subject taught': 1, 'subject being evaluated': 1, 'subject of teacher': 1,
        'subject of the teacher': 1, 'teacher subject': 1, 'teachers subject': 1, 'asignatura': 1
    };
    for (var i = 0; i < headers.length; i++) {
        var normalized = String(headers[i] || '').toLowerCase()
            .replace(/[’']/g, '').replace(/[^a-z0-9]+/g, ' ').replace(/\s+/g, ' ').trim();
        if (allowed[normalized]) return i;
    }
    return -1;
}

function evalIsIdentityMetadataHeader(header) {
    return evalFindIdentityColumn([header], 'teacher') === 0 || evalFindIdentityColumn([header], 'subject') === 0;
}

function evalNameKey(text) {
    return String(text || '').toLowerCase().replace(/[^a-z]/g, '')
        .replace(/^(mr|ms|mrs|sir|maam|madam|teacher)/, '');
}

/** "Ms. froya E. Artillaga" and "Froya E. Artillaga" -> one person, fullest spelling. */
function evalNormalizeTeacher(names) {
    var cleaned = [];
    for (var i = 0; i < names.length; i++) {
        var n = String(names[i] || '').replace(/\s+/g, ' ').trim();
        if (n) cleaned.push(n);
    }
    if (!cleaned.length) return '';

    var groups = {};
    for (var j = 0; j < cleaned.length; j++) {
        var key = evalNameKey(cleaned[j]);
        if (!groups[key]) groups[key] = [];
        groups[key].push(cleaned[j]);
    }

    var bestKey = null, bestLen = -1;
    for (var g in groups) {
        if (groups[g].length > bestLen) { bestLen = groups[g].length; bestKey = g; }
    }

    var variants = groups[bestKey], tally = {}, top = 0;
    for (var v = 0; v < variants.length; v++) {
        tally[variants[v]] = (tally[variants[v]] || 0) + 1;
        if (tally[variants[v]] > top) top = tally[variants[v]];
    }
    var winner = '';
    for (var t in tally) {
        if (tally[t] === top && t.length > winner.length) winner = t;
    }
    return winner;
}

/**
 * Conservative local cleanup for student comments. It fixes common objective
 * typos, standalone "i", English capitalization, and the first letter after
 * sentence-ending punctuation. It never paraphrases or sends comments to an
 * external service, so the student's thought remains intact.
 */
function evalNormalizeCommentText(value) {
    var text = String(value === null || value === undefined ? '' : value)
        .replace(/\s+/g, ' ').trim();
    if (!text) return '';
    var letters = text.replace(/[^A-Za-z]/g, '');
    if (letters.length >= 4) {
        var upperLetters = letters.replace(/[^A-Z]/g, '').length;
        if (upperLetters / letters.length >= 0.8) text = text.toLowerCase();
    }
    var fixes = [
        [/\balot\b/gi, 'a lot'], [/\beverytime\b/gi, 'every time'], [/\binfront\b/gi, 'in front'],
        [/\brecieve\b/gi, 'receive'], [/\bdefinately\b/gi, 'definitely'], [/\bseperate\b/gi, 'separate'],
        [/\bespecailly\b/gi, 'especially'], [/\bgramatically\b/gi, 'grammatically'],
        [/\benganging\b/gi, 'engaging'], [/\bdisclipine\b/gi, 'discipline'], [/\bdisclipined\b/gi, 'disciplined'],
        [/\bembarass\b/gi, 'embarrass'], [/\b(?:embarased|embarassed|embarrased)\b/gi, 'embarrassed'], [/\bhumilate\b/gi, 'humiliate'],
        [/\brecpecfully\b/gi, 'respectfully'], [/\bteh\b/gi, 'the'], [/\bwierd\b/gi, 'weird'], [/\bteacherr\b/gi, 'teacher'],
        [/\b(?:shes|shess)\b/gi, "she's"], [/\bhes\b/gi, "he's"], [/\bdont\b/gi, "don't"],
        [/\bdoesnt\b/gi, "doesn't"], [/\bdidnt\b/gi, "didn't"], [/\bisnt\b/gi, "isn't"],
        [/\barent\b/gi, "aren't"], [/\bwasnt\b/gi, "wasn't"], [/\bwerent\b/gi, "weren't"],
        [/\bcant\b/gi, "can't"], [/\bcouldnt\b/gi, "couldn't"], [/\bwouldnt\b/gi, "wouldn't"],
        [/\bshouldnt\b/gi, "shouldn't"], [/\bim\b/gi, "I'm"], [/\bive\b/gi, "I've"],
        [/\benglish\b/gi, 'English'], [/\bms\.?\s+/gi, 'Ms. '], [/\bshw\b/gi, 'she'],
        [/\btome\b/gi, 'to me']
    ];
    for (var f = 0; f < fixes.length; f++) text = text.replace(fixes[f][0], fixes[f][1]);
    text = text.replace(/\bi\b/g, 'I');
    text = text.replace(/\b(Ms\.|Mr\.|Mrs\.)\s+([a-z])/g, function (_, title, first) { return title + ' ' + first.toUpperCase(); });

    var chars = text.split(''), capitalizeNext = true;
    for (var i = 0; i < chars.length; i++) {
        if (/[A-Za-z]/.test(chars[i])) {
            if (capitalizeNext) chars[i] = chars[i].toUpperCase();
            capitalizeNext = false;
        }
        if (/[.!?]/.test(chars[i])) capitalizeNext = true;
    }
    return chars.join('');
}

/** Comment summary: unique, shortest to longest, duplicates collapsed with a count. */
function evalBuildCommentSummary(comments) {
    var SKIP = { 'n/a': 1, 'na': 1, 'none': 1, '-': 1, 'wala': 1, 'no comment': 1, 'nothing': 1 };
    var map = {}, order = [];
    for (var i = 0; i < comments.length; i++) {
        var cell = comments[i];
        var text = evalNormalizeCommentText(cell);
        if (!text) continue;
        if (SKIP[text.toLowerCase()]) continue;
        var key = text.toLowerCase();
        if (map[key]) {
            map[key].count++;
        } else {
            map[key] = { text: text, count: 1 };
            order.push(key);
        }
    }
    var list = [];
    for (var o = 0; o < order.length; o++) list.push(map[order[o]]);
    list.sort(function (a, b) {
        if (a.text.length !== b.text.length) return a.text.length - b.text.length;
        return a.text.toLowerCase() < b.text.toLowerCase() ? -1 : 1;
    });
    var out = [];
    for (var l = 0; l < list.length; l++) {
        out.push(list[l].count > 1 ? list[l].text + ' (' + list[l].count + ')' : list[l].text);
    }
    return out;
}

/** Safe, unique Google Sheets tab name. */
function evalSafeTabName(name, used) {
    var clean = String(name || 'SECTION').replace(/[\[\]\*\/\\\?:]/g, '-').trim() || 'SECTION';
    if (clean.length > 90) clean = clean.substring(0, 90);
    var candidate = clean, n = 2;
    while (used[candidate.toLowerCase()]) {
        candidate = clean + ' (' + n + ')';
        n++;
    }
    used[candidate.toLowerCase()] = true;
    return candidate;
}

function evalSlug(text) {
    var s = String(text || '').replace(/[^A-Za-z0-9]+/g, '_').replace(/^_+|_+$/g, '').toUpperCase();
    return s || 'TEACHER';
}

// ---------------------------------------------------------------------------
// Turning one response table into a filled-in evaluation record
// ---------------------------------------------------------------------------

/** Optional Advisers sheet in the main spreadsheet: columns TEACHER | SECTION */
var __evalAdvisers = null;

function evalLoadAdvisers() {
    if (__evalAdvisers) return __evalAdvisers;
    __evalAdvisers = [];
    try {
        var ss = SpreadsheetApp.openById(prop('SHEET_ID'));
        var sh = ss.getSheetByName('Advisers') || ss.getSheetByName('Advisors');
        if (sh && sh.getLastRow() > 1) {
            var cols = Math.max(2, sh.getLastColumn());
            var vals = sh.getRange(1, 1, sh.getLastRow(), cols).getValues();
            for (var r = 1; r < vals.length; r++) {
                var tn = String(vals[r][0] || '').trim();
                var sn = String(vals[r][1] || '').trim();
                if (tn && sn) {
                    __evalAdvisers.push({
                        teacher: evalNameKey(tn),
                        section: sn.toLowerCase().replace(/[^a-z0-9]/g, '')
                    });
                }
            }
        }
    } catch (e) { /* no Advisers sheet is fine */ }
    return __evalAdvisers;
}

function evalIsAdviser(teacher, section) {
    var list = evalLoadAdvisers();
    if (!list.length) return false;
    var tk = evalNameKey(teacher);
    var sk = String(section || '').toLowerCase().replace(/[^a-z0-9]/g, '');
    if (!tk || !sk) return false;
    for (var i = 0; i < list.length; i++) {
        var namesMatch = tk.indexOf(list[i].teacher) !== -1 || list[i].teacher.indexOf(tk) !== -1;
        var secMatch = sk.indexOf(list[i].section) !== -1 || list[i].section.indexOf(sk) !== -1;
        if (namesMatch && secMatch) return true;
    }
    return false;
}

/** Normalize record content for duplicate-response detection. */
function evalSignatureText(value) {
    return String(value === null || value === undefined ? '' : value)
        .toLowerCase().replace(/\s+/g, ' ').trim();
}

/**
 * Signature based on the evaluation identity and actual rating rows only.
 * A linked response Sheet can contain extra Timestamp/Email/comment columns
 * that FormApp does not return, so comments must not decide whether the same
 * 14 rating responses are counted a second time.
 */
function evalRecordSignature(record) {
    var students = (record.students || []).map(function (student) {
        var scores = (student.scores || []).map(function (score) {
            return score === null || score === undefined ? '' : String(score);
        });
        return evalSignatureText(student.name) + '|' + scores.join(',');
    }).sort();

    var section = evalSignatureText(record.section)
        .replace(/^class adviser\s*-?\s*/, '')
        .replace(/[^a-z0-9]+/g, '');
    var subject = evalSignatureText(record.subject).replace(/[^a-z0-9]+/g, '');
    var teacher = evalNameKey(record.teacher);

    return [teacher, subject, section, String(record.grade),
        evalSignatureText(record.templateKey), students.join('||')].join('###');
}

function evalHeaderMetadata(table, teacherFolder, grade) {
    var title = String(table.formTitle || table.name || '').replace(/\s*\(responses?\)\s*$/i, '').trim();
    var description = String(table.formDescription || '');
    var teacher = '', subject = '';

    function labeled(text, label) {
        var re = new RegExp('(?:^|[\\n|;])\\s*' + label + '\\s*[:=-]\\s*([^\\n|;]+)', 'i');
        var m = String(text || '').match(re);
        return m ? String(m[1] || '').trim() : '';
    }

    teacher = labeled(description, '(?:name\\s+of\\s+teacher|teacher)') ||
        labeled(title, '(?:name\\s+of\\s+teacher|teacher)');
    subject = labeled(description, '(?:subject(?:\\s+taught)?)') ||
        labeled(title, '(?:subject(?:\\s+taught)?)');

    var parts = title.split(/\s*[-–—]\s*/).filter(function (x) { return !!String(x || '').trim(); });
    var folderKey = evalNameKey(teacherFolder);
    var gradeIndex = -1, titleGrade = null;
    for (var i = 0; i < parts.length; i++) {
        var gm = String(parts[i]).match(/(?:GRADE\s*)?(\d{1,2})\b/i);
        if (gm) { gradeIndex = i; titleGrade = Number(gm[1]); break; }
    }

    var firstIsTeacher = !!(parts.length && folderKey &&
        (evalNameKey(parts[0]).indexOf(folderKey) >= 0 || folderKey.indexOf(evalNameKey(parts[0])) >= 0));
    if (!teacher && firstIsTeacher) teacher = String(parts[0]).trim();
    if (!teacher && !teacherFolder && gradeIndex > 1) { teacher = String(parts[0]).trim(); firstIsTeacher = true; }
    if (!teacher) teacher = String(teacherFolder || '').trim();

    if (!subject && gradeIndex >= 0) {
        var start = firstIsTeacher ? 1 : 0;
        var subjectParts = parts.slice(start, gradeIndex + 1);
        if (subjectParts.length) {
            subjectParts[subjectParts.length - 1] = subjectParts[subjectParts.length - 1]
                .replace(/(?:GRADE\s*)?\d{1,2}\b/ig, '').trim();
            subject = subjectParts.filter(function (x) { return !!String(x || '').trim(); }).join(' ').trim();
        }
    }

    if (!subject) {
        var upperTitle = title.toUpperCase();
        var subjectNames = [];
        for (var key in EVAL_SUBJECT_ACRONYMS) if (EVAL_SUBJECT_ACRONYMS.hasOwnProperty(key)) subjectNames.push(key);
        subjectNames.sort(function (a, b) { return b.length - a.length; });
        for (var si = 0; si < subjectNames.length; si++) {
            if (upperTitle.indexOf(subjectNames[si]) >= 0) { subject = subjectNames[si]; break; }
        }
    }

    var finalGrade = titleGrade !== null ? titleGrade : Number(grade);
    if (subject && finalGrade >= 1 && finalGrade <= 12 && !new RegExp('\\b' + finalGrade + '\\b').test(subject)) subject += ' ' + finalGrade;
    return { teacher: teacher, subject: subject, title: title };
}

function evalApplyHeaderMetadata(record, table, teacherFolder) {
    if (record.teacher && record.subject) return '';
    var recovered = evalHeaderMetadata(table, teacherFolder, record.grade);
    var used = [];
    if (!record.teacher && recovered.teacher) { record.teacher = recovered.teacher; used.push('teacher'); }
    if (!record.subject && recovered.subject) { record.subject = recovered.subject; used.push('subject'); }
    if (record.teacher && record.section && String(record.section).toLowerCase().indexOf('class adviser') === -1 && evalIsAdviser(record.teacher, record.section)) {
        record.section = 'CLASS ADVISER - ' + record.section;
    }
    if (!used.length) return '';
    return recovered.title + ': recovered ' + used.join(' and ') + ' from the Google Form header.';
}

/**
 * @param {{name:string, headers:Array, rows:Array}} table
 * @param {boolean} skipAdviserLookup  true when running outside Apps Script
 * @return {{ok:boolean, note:string, record:Object}}
 */
function evalBuildRecord(table, skipAdviserLookup) {
    var headers = (table.headers || []).map(function (h) { return String(h || ''); });
    var rows = table.rows || [];
    if (!headers.length || !rows.length) {
        return { ok: false, note: table.name + ': no response rows found.' };
    }

    var width = headers.length;
    rows = rows.map(function (r) {
        var out = r.slice(0, width);
        while (out.length < width) out.push('');
        return out;
    });

    var iTeacher = evalFindIdentityColumn(headers, 'teacher');
    var iSubject = evalFindIdentityColumn(headers, 'subject');
    var iSection = evalFindColumn(headers, EVAL_SECTION_KEYS);
    var iStudent = evalFindColumn(headers, EVAL_STUDENT_KEYS);
    var iTime = evalFindColumn(headers, EVAL_TIME_KEYS);
    var iAdviser = evalFindColumn(headers, EVAL_ADVISER_KEYS);

    // The section keyword list includes "grade", which can also match an adviser
    // question. Keep them distinct.
    if (iAdviser >= 0 && iAdviser === iSection) iAdviser = -1;

    var meta = {};
    [iTeacher, iSubject, iSection, iStudent, iTime].forEach(function (i) {
        if (i >= 0) meta[i] = true;
    });

    // Split the remaining columns into ratings versus comments.
    var scoreIdx = [], commentIdx = [];
    for (var c = 0; c < width; c++) {
        if (meta[c] || c === iAdviser || evalIsIdentityMetadataHeader(headers[c])) continue;
        var column = rows.map(function (r) { return r[c]; });
        if (evalLooksLikeScale(column)) scoreIdx.push(c);
        else commentIdx.push(c);
    }

    var section = evalMajority(rows, iSection);
    var subject = evalMajority(rows, iSubject);

    var teacherNames = [];
    if (iTeacher >= 0) {
        for (var t = 0; t < rows.length; t++) teacherNames.push(rows[t][iTeacher]);
    }
    var teacher = evalNormalizeTeacher(teacherNames);

    var grade = evalDetectGrade(section, table.name + ' ' + subject);
    var officialSection = evalOfficialSectionMeta(section, grade);
    if (officialSection) grade = officialSection.grade;
    if (grade === null) {
        return { ok: false, note: table.name + ': could not detect a grade level from "' + section + '".' };
    }
    var key = evalTemplateKeyForGrade(grade);
    var spec = EVAL_TEMPLATES[key];

    var note = '';
    if (scoreIdx.length !== spec.rows.length) {
        note = table.name + ': found ' + scoreIdx.length + ' rating columns but the '
            + spec.label + ' template expects ' + spec.rows.length + '. Check the form questions.';
    }

    // Class adviser, either from a form question or the Advisers sheet.
    var adviserFlag = false;
    if (iAdviser >= 0) {
        var yes = 0, answered = 0;
        for (var a = 0; a < rows.length; a++) {
            var ans = String(rows[a][iAdviser] || '').trim().toLowerCase();
            if (!ans) continue;
            answered++;
            if (/^(y|yes|oo|opo|true|1)/.test(ans)) yes++;
        }
        adviserFlag = answered > 0 && yes >= answered / 2;
    }
    if (!adviserFlag && !skipAdviserLookup && evalIsAdviser(teacher, section)) adviserFlag = true;
    if (adviserFlag && section.toLowerCase().indexOf('class adviser') === -1) {
        section = 'CLASS ADVISER - ' + section;
    }

    var students = [];
    for (var r2 = 0; r2 < rows.length; r2++) {
        var scores = scoreIdx.map(function (i) { return evalParseScore(rows[r2][i]); });
        var any = false;
        for (var s = 0; s < scores.length; s++) {
            if (scores[s] !== null) { any = true; break; }
        }
        if (!any) continue;
        students.push({
            name: iStudent >= 0 ? String(rows[r2][iStudent] || '').trim() : '',
            scores: scores
        });
    }

    var commentGroups = [];
    for (var ci = 0; ci < commentIdx.length; ci++) {
        var idx = commentIdx[ci];
        var vals = rows.map(function (r) { return r[idx]; });
        var summary = evalBuildCommentSummary(vals);
        if (summary.length) {
            commentGroups.push({ question: String(headers[idx]).trim(), lines: summary });
        }
    }

    return {
        ok: true,
        note: note,
        record: {
            source: table.name,
            teacher: teacher,
            subject: subject,
            section: section,
            grade: grade,
            officialSectionLetter: officialSection ? officialSection.letter : '',
            officialSectionName: officialSection ? officialSection.section : '',
            templateKey: key,
            students: students,
            commentGroups: commentGroups
        }
    };
}

// ---------------------------------------------------------------------------
// Drive plumbing
// ---------------------------------------------------------------------------

function evalTemplateFileId() {
    var id = prop('EVAL_TEMPLATE_ID', '');
    if (!id) {
        throw httpError('EVAL_TEMPLATE_ID is not set in Script Properties. Upload the master template to Drive as a GOOGLE SHEET and paste its id there.', 'CONFIG');
    }
    var m = String(id).match(/[-\w]{25,}/);
    return m ? m[0] : String(id);
}

/** True when `folder` sits directly inside `parent`. */
function evalIsChildOf(folder, parent) {
    try {
        var pid = parent.getId();
        var parents = folder.getParents();
        while (parents.hasNext()) {
            if (parents.next().getId() === pid) return true;
        }
    } catch (e) { /* treat as not a child */ }
    return false;
}

/**
 * Output always belongs INSIDE the eval forms folder, never in My Drive.
 *
 * Apps Script creates files owned by the deploying account, and anything
 * created without an explicit parent lands in that account's My Drive root.
 * An earlier run could also have left a stray "Generated Evaluations" there,
 * so this moves such a folder back in rather than starting a second one and
 * splitting the results across two places.
 */
function evalOutputFolder(root) {
    var explicitRoot = !!root;
    root = root || formsFolder();

    // An explicit override is honoured only if it really lives under the forms
    // folder. A stale id pointing at My Drive is exactly the reported bug.
    var id = explicitRoot ? '' : prop('EVAL_OUTPUT_FOLDER', '');
    if (id) {
        try {
            var pinned = DriveApp.getFolderById(id);
            if (evalIsChildOf(pinned, root) || pinned.getId() === root.getId()) return pinned;
        } catch (e) { /* unusable id - fall through */ }
    }

    // Correct location.
    var existing = root.getFoldersByName('Generated Evaluations');
    if (existing.hasNext()) return existing.next();

    // Never move an unrelated folder into a set-specific folder.
    if (explicitRoot) return root.createFolder('Generated Evaluations');

    // Rescue a stray folder from My Drive so past builds are not orphaned.
    try {
        var stray = DriveApp.getRootFolder().getFoldersByName('Generated Evaluations');
        if (stray.hasNext()) {
            var found = stray.next();
            found.moveTo(root);
            return found;
        }
    } catch (e) { /* moveTo unavailable or not permitted - just create a new one */ }

    return root.createFolder('Generated Evaluations');
}

/**
 * Run from the editor to see exactly where output is going, and to pull a
 * stray folder back under the forms folder.
 */
function testEvalOutputFolder() {
    var root = formsFolder();
    var out = evalOutputFolder();
    var parents = [], it = out.getParents();
    while (it.hasNext()) parents.push(it.next().getName());
    Logger.log('Forms folder   : %s (%s)', root.getName(), root.getId());
    Logger.log('Output folder  : %s (%s)', out.getName(), out.getId());
    Logger.log('Output URL     : %s', out.getUrl());
    Logger.log('Sits inside    : %s', parents.join(', ') || '(My Drive root)');
    Logger.log('Correct place  : %s', evalIsChildOf(out, root) ? 'YES' : 'NO');
    Logger.log('EVAL_OUTPUT_FOLDER property: %s', prop('EVAL_OUTPUT_FOLDER', '(not set)'));
    return out.getUrl();
}

/**
 * Get-or-create a folder for one teacher inside "Generated Evaluations",
 * so the output is easy to browse instead of one flat pile of files.
 */
function evalTeacherFolder(outFolder, teacherLabel) {
    var name = String(teacherLabel || '').trim() || 'UNSORTED';
    name = name.replace(/[\/\\]+/g, '-').replace(/\s+/g, ' ');
    var existing = outFolder.getFoldersByName(name);
    return existing.hasNext() ? existing.next() : outFolder.createFolder(name);
}

/**
 * Lists everything already built, grouped by teacher folder, so the website
 * can link straight to past results instead of rebuilding them.
 */
function handleListGeneratedEvals(session, p) {
    var outFolder;
    if (p && p.setId) {
        var root = evalFormsFolderForSet(p), existing = root.getFoldersByName('Generated Evaluations');
        if (!existing.hasNext()) return { setWorkflowVersion: 1, setId: String(p.setId), sourceFolderId: root.getId(), outputFolder: 'Generated Evaluations', outputFolderUrl: '', teachers: [], looseFiles: [], totalFiles: 0 };
        outFolder = existing.next();
    } else outFolder = evalOutputFolder();
    var teachers = [], totalFiles = 0;

    function describe(f) {
        var when = '';
        try {
            var d = f.getLastUpdated();
            if (d) when = Utilities.formatDate(d, Session.getScriptTimeZone(), 'yyyy-MM-dd HH:mm');
        } catch (e) { /* keep going without a date */ }
        var mime = f.getMimeType();
        var isSheet = mime === MimeType.GOOGLE_SHEETS;
        var isDocx = mime === 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' || /\.docx$/i.test(f.getName());
        return {
            name: f.getName(),
            url: f.getUrl(),
            id: f.getId(),
            kind: isDocx ? 'docx' : (isSheet ? 'workbook' : 'file'),
            xlsxUrl: isSheet ? 'https://docs.google.com/spreadsheets/d/' + f.getId() + '/export?format=xlsx' : '',
            downloadUrl: isDocx ? 'https://drive.google.com/uc?export=download&id=' + f.getId() : '',
            updated: when
        };
    }

    var folders = outFolder.getFolders();
    while (folders.hasNext()) {
        var tf = folders.next();
        var items = [];
        var files = tf.getFiles();
        while (files.hasNext()) items.push(describe(files.next()));
        items.sort(function (a, b) { return a.name < b.name ? -1 : (a.name > b.name ? 1 : 0); });
        totalFiles += items.length;
        teachers.push({ teacher: tf.getName(), url: tf.getUrl(), files: items });
    }

    var loose = [];
    var rootFiles = outFolder.getFiles();
    while (rootFiles.hasNext()) loose.push(describe(rootFiles.next()));
    loose.sort(function (a, b) { return a.name < b.name ? -1 : (a.name > b.name ? 1 : 0); });
    totalFiles += loose.length;

    teachers.sort(function (a, b) { return a.teacher < b.teacher ? -1 : (a.teacher > b.teacher ? 1 : 0); });

    return {
        setWorkflowVersion: p && p.setId ? 1 : 0,
        setId: p && p.setId ? String(p.setId) : '',
        sourceFolderId: p && p.setId ? root.getId() : '',
        outputFolder: outFolder.getName(),
        outputFolderUrl: outFolder.getUrl(),
        teachers: teachers,
        looseFiles: loose,
        totalFiles: totalFiles
    };
}

/** Reads any supported response file into { name, headers, rows }. */
function evalReadResponseFile(file) {
    var mime = file.getMimeType();
    if (mime === MimeType.GOOGLE_FORMS) {
        return formResponsesFromForm(file.getId(), file.getName());
    }
    if (mime === MimeType.GOOGLE_SHEETS) {
        return formResponsesFromSheet(SpreadsheetApp.openById(file.getId()), file.getName());
    }
    if (mime === 'text/csv') {
        var arr = Utilities.parseCsv(file.getBlob().getDataAsString());
        return {
            name: file.getName(),
            headers: (arr[0] || []).map(String),
            rows: arr.slice(1)
        };
    }
    return null;
}

/** Lists the teacher batches (subfolders) available to build. */
function handleListEvalBatches(session, p) {
    var root = evalFormsFolderForSet(p);
    var out = [];

    // Only the top-level teacher folders are listed here. Counting the files
    // inside each one meant walking the whole tree, which took ~57s on a real
    // folder of 376 forms - far too slow just to populate a dropdown. The
    // count is filled in when a teacher is actually previewed or built.
    var subs = evalSubFolders(root);
    for (var i = 0; i < subs.length && out.length < 300; i++) {
        var f = subs[i];
        out.push({ id: f.getId(), name: f.getName(), files: -1 });
    }
    out.sort(function (a, b) { return a.name < b.name ? -1 : (a.name > b.name ? 1 : 0); });

    // Files sitting directly in the root, not inside any teacher folder.
    var loose = 0, rootFiles = root.getFiles();
    while (rootFiles.hasNext()) {
        var rf = rootFiles.next();
        if (rf.getMimeType() === EVAL_SHORTCUT_MIME && evalFolderFromShortcut(rf)) continue;
        if (evalIsUsableEntry(rf)) loose++;
    }

    return {
        setWorkflowVersion: p && p.setId ? 1 : 0,
        setId: p && p.setId ? String(p.setId) : '',
        sourceFolderId: root.getId(),
        folderName: root.getName(),
        folderUrl: root.getUrl(),
        batches: out,
        looseFiles: loose,
        totalFiles: -1,
        countsSkipped: true
    };
}

// ---------------------------------------------------------------------------
// Main entry point
// ---------------------------------------------------------------------------
/**
 * payload:
 *   folderId  optional - build just this teacher subfolder. Omit for all.
 *   dryRun    optional - report what WOULD be built without creating files.
 *   level     optional - all, elementary, kinderg2, g3g4, g5g6, jhs, or shs.
 */
function handleBuildEvalWorkbooks(session, p) {
    p = p || {};
    var levelFilter = evalNormalizeLevelFilter(p.level);
    var templateId = evalTemplateFileId();
    var root = evalFormsFolderForSet(p);

    var batches = [];
    var walkCtx = evalNewBudget();   // one shared budget for the whole request
    if (p.folderId) {
        var one = DriveApp.getFolderById(String(p.folderId));
        if (p.setId && !evalSubFolders(root).some(function (folder) { return folder.getId() === one.getId(); }))
            throw httpError('The teacher folder is not in the selected evaluation set.', 'BAD_REQUEST');
        batches.push({ name: one.getName(), folder: one, entries: evalCollectEntries(one, '', 0, {}, [], walkCtx) });
    } else {
        // One batch per teacher folder, following folder shortcuts.
        var subs = evalSubFolders(root);
        for (var si = 0; si < subs.length; si++) {
            batches.push({
                name: subs[si].getName(),
                folder: subs[si],
                entries: evalCollectEntries(subs[si], '', 0, {}, [], walkCtx)
            });
        }

        // Plus any files sitting loose in the root, grouped on their own.
        var rootEntries = [], rootFiles = root.getFiles();
        while (rootFiles.hasNext()) {
            var rf = rootFiles.next();
            if (rf.getMimeType() === EVAL_SHORTCUT_MIME && evalFolderFromShortcut(rf)) continue;
            if (evalIsUsableEntry(rf)) rootEntries.push({ file: rf, path: '' });
        }
        if (rootEntries.length) batches.push({ name: '', folder: root, entries: rootEntries });
    }

    var outFolder = p.dryRun ? null : (p.setId ? evalOutputFolder(root) : evalOutputFolder());
    var created = [], notes = ['Evaluation engine R45 active — K2 response counts are reconciled, manual-paper totals are response-weighted, and saved batch details can be edited; repeated build notes remain deduplicated, identity metadata is excluded from comments, and staff DOCX access remains active.'];

    var totalEntries = 0;
    for (var bc = 0; bc < batches.length; bc++) totalEntries += (batches[bc].entries || []).length;
    if (!totalEntries) {
        notes.push('Nothing readable was found in \u201c' + root.getName() + '\u201d. ' +
            'Press Diagnose to see every file the script can see and why it was skipped.');
    }
    if (walkCtx.stopped) {
        notes.push('The folder scan was cut short. ' + walkCtx.stopped +
            ' Some teachers may be missing. Build one folder at a time if this keeps happening.');
    }

    // Reading a Google Form is a network call, and this folder can hold 376 of
    // them. There is no way to finish them all inside Google's 6-minute ceiling,
    // so stop cleanly with time to spare and report what is left.
    var buildStarted = Date.now();
    var remaining = [], matchedRecords = 0;

    for (var b = 0; b < batches.length; b++) {
        var batch = batches[b];
        var byTemplate = {};
        var seenRecordSignatures = {};

        if (!p.folderId && (Date.now() - buildStarted) > EVAL_BUILD_BUDGET_MS) {
            for (var rb = b; rb < batches.length; rb++) {
                if (batches[rb].name) remaining.push(batches[rb].name);
            }
            break;
        }

        // Drop "(Responses)" sheets that mirror a form in the same batch.
        var entries = evalDedupeEntries(batch.entries || [], notes);
        for (var ei = 0; ei < entries.length; ei++) {
            var file = entries[ei].file;
            var tables = [];
            try {
                // Follows shortcuts, .url files, Docs and link-index Sheets.
                tables = evalTablesFromEntry(file, notes, 0);
            } catch (e) {
                notes.push(file.getName() + ': ' + (e.message || e));
                continue;
            }

            for (var ti = 0; ti < tables.length; ti++) {
                var built = evalBuildRecord(tables[ti], false);
                if (built.note) notes.push(built.note);
                if (!built.ok) continue;
                var recoveredNote = evalApplyHeaderMetadata(built.record, tables[ti], batch.name);
                if (recoveredNote) notes.push(recoveredNote);
                if (!built.record.teacher || !built.record.subject) {
                    notes.push(tables[ti].name + ': teacher or subject is still missing. Rename the Form header using TEACHER-SUBJECT-GRADE-SECTION.');
                    continue;
                }
                if (!evalRecordMatchesLevel(built.record, levelFilter)) continue;
                matchedRecords++;

                var signature = evalRecordSignature(built.record);
                if (seenRecordSignatures[signature]) {
                    notes.push('Ignored duplicate response source “' + built.record.source +
                        '”; it contains the same ' + built.record.students.length +
                        ' responses as “' + seenRecordSignatures[signature].source + '”.');
                    continue;
                }
                seenRecordSignatures[signature] = { source: built.record.source };
                var key = built.record.templateKey;
                if (!byTemplate[key]) byTemplate[key] = [];
                byTemplate[key].push(built.record);
            }
        }

        for (var tk in byTemplate) {
            var records = byTemplate[tk];
            // Requested workbook order: within each grade, group TLE tabs
            // first (A, B, C, D), then ICT tabs (A, B, C, D). Other subjects
            // follow alphabetically, with their sections also A onward.
            records.sort(evalCompareRecordsForTabs);

            var teacherLabel = batch.name;
            if (!teacherLabel) {
                teacherLabel = evalNormalizeTeacher(records.map(function (r) { return r.teacher; }));
            }
            var fileName = evalSlug(teacherLabel) + '_' + evalSlug(EVAL_TEMPLATES[tk].label);

            if (p.dryRun) {
                created.push({
                    name: fileName,
                    template: EVAL_TEMPLATES[tk].label,
                    teacher: teacherLabel,
                    tabs: records.map(function (r) { return r.section; }),
                    responses: records.reduce(function (s, r) { return s + r.students.length; }, 0),
                    url: ''
                });
                continue;
            }

            // Each teacher gets their own subfolder inside Generated
            // Evaluations, so their files are easy to find later.
            var destFolder = evalTeacherFolder(outFolder, teacherLabel);

            var result = evalWriteWorkbook(templateId, tk, records, fileName, destFolder, notes);
            created.push({
                name: result.name,
                template: EVAL_TEMPLATES[tk].label,
                teacher: teacherLabel,
                tabs: result.tabs,
                responses: result.responses,
                url: result.url,
                id: result.id,
                xlsxUrl: result.xlsxUrl,
                folder: destFolder.getName(),
                folderUrl: destFolder.getUrl(),
                docxFiles: result.docxFiles || []
            });
        }
    }

    if (levelFilter !== 'all') {
        notes.push('Selected evaluation level: ' + EVAL_LEVEL_FILTERS[levelFilter] + '. Only matching workbooks and DOCX reports were processed.');
        if (!matchedRecords) notes.push('No evaluation responses matched the selected level.');
    }

    if (remaining.length) {
        notes.push('Stopped after ' + Math.round((Date.now() - buildStarted) / 1000) +
            's to stay inside Google\u2019s 6-minute limit. Still to do (' + remaining.length +
            '): ' + remaining.slice(0, 25).join(', ') +
            (remaining.length > 25 ? ', \u2026' : '') +
            '. Pick each one from the teacher dropdown and build it individually.');
    }

    var uniqueNotes = [], noteSeen = {};
    for (var ni = 0; ni < notes.length; ni++) {
        var noteKey = String(notes[ni] || '').replace(/\s+/g, ' ').trim();
        if (!noteKey || noteSeen[noteKey]) continue;
        noteSeen[noteKey] = true;
        uniqueNotes.push(notes[ni]);
    }
    notes = uniqueNotes;

    return {
        setWorkflowVersion: p.setId ? 1 : 0,
        setId: p.setId ? String(p.setId) : '',
        sourceFolderId: root.getId(),
        remaining: remaining,
        generatedAt: nowStamp(),
        folderName: root.getName(),
        selectedLevel: levelFilter,
        selectedLevelLabel: EVAL_LEVEL_FILTERS[levelFilter],
        outputFolder: p.dryRun ? '' : outFolder.getName(),
        outputFolderUrl: p.dryRun ? '' : outFolder.getUrl(),
        files: created,
        notes: notes,
        dryRun: !!p.dryRun
    };
}

// ---------------------------------------------------------------------------
// Writing the output workbook
// ---------------------------------------------------------------------------

/** Copies the template and fills one tab per section. */
// ---------------------------------------------------------------------------
// Tab naming: "10A - AP"
//   grade + official section letter (using the approved per-grade sequence)
//   + the subject acronym. Kinder uses K; Grades 1–12 use their grade number. All levels use A/B/C order.
// ---------------------------------------------------------------------------

// Approved sections per grade. Position decides the official A/B/C/D letter.
var EVAL_SECTION_ROSTER = {
    0: ['JOY'],
    1: ['MATAPAT', 'MATATAG', 'MATIYAGA'],
    2: ['MAPAGBIGAY', 'MAPAGLINGKOD', 'MAPAGMAHAL'],
    3: ['MAKA DIOS', 'MAKABAYAN', 'MAKATAO'],
    4: ['COURAGE', 'JUSTICE'],
    5: ['HUMILITY', 'SIMPLICITY'],
    6: ['FORTITUDE', 'PIETY'],
    7: ['HOSEA', 'ISAIAH', 'JEREMIAH', 'MICAH'],
    8: ['JOHN', 'LUKE', 'MARK', 'MATTHEW'],
    9: ['AGNES', 'ANTHONY', 'CLARE', 'PADRE PIO'],
    10: ['ADOLPHINE', 'AMANDINE', 'CHIARA'],
    11: ['HOPE', 'MERCY'],
    12: ['CHARITY', 'TRUTH']
};

var EVAL_SUBJECT_ACRONYMS = {
    'ENGLISH': 'ENG',
    'ENG': 'ENG',
    'MATHEMATICS': 'MATH',
    'MATH': 'MATH',
    'FILIPINO': 'FIL',
    'FIL': 'FIL',
    'GENERAL MATHEMATICS': 'GENMATH',
    'GEN MATH': 'GENMATH',
    'PRE CALCULUS': 'P-CAL',
    'BASIC CALCULUS': 'B-CAL',
    'STATISTICS AND PROBABILITY': 'STATS&PROB',
    'ARALING PANLIPUNAN': 'AP',
    'PHYSICAL EDUCATION': 'PE',
    'HEALTH OPTIMIZING PHYSICAL EDUCATION': 'HOPE',
    'CHRISTIAN LIVING EDUCATION': 'CLE',
    'TECHNOLOGY AND LIVELIHOOD EDUCATION': 'TLE',
    'INFORMATION AND COMMUNICATIONS TECHNOLOGY': 'ICT',
    'INFORMATION AND COMMUNICATION TECHNOLOGY': 'ICT',
    'MEDIA AND INFORMATION LITERACY': 'MIL',
    'EMPOWERMENT TECHNOLOGIES': 'E-TECH',
    'READING AND WRITING': 'R&W',
    'ENGLISH FOR ACADEMIC AND PROFESSIONAL PURPOSES': 'EAPP',
    'PERSONAL DEVELOPMENT': 'PERDEV',
    'HOMEROOM GUIDANCE': 'HG',
    'VALUES EDUCATION': 'VALUES',
    'MOTHER TONGUE': 'MT'
};

/** Strips "ST.", "GRADE 9", punctuation and digits so sections compare cleanly. */
function evalSectionKey(section) {
    return String(section || '')
        .toUpperCase()
        .replace(/CLASS\s*ADVISER/g, ' ')
        .replace(/\bGRADE\b|\bGR\b/g, ' ')
        .replace(/\bST\b/g, ' ')
        .replace(/[^A-Z]+/g, ' ')
        .replace(/\s+/g, ' ')
        .trim();
}

/**
 * A, B, C ... from the alphabetical position of the section within its grade.
 * Falls back to the sections present in this build when the grade is not in
 * the roster, so a new section still gets a sensible letter.
 */
function evalSectionLetter(grade, section, fallbackSections) {
    var key = evalSectionKey(section);
    if (!key) return '';

    var list = null;
    var roster = EVAL_SECTION_ROSTER[grade];
    if (roster && roster.length) {
        list = roster.slice();
    } else if (fallbackSections && fallbackSections.length) {
        list = [];
        for (var f = 0; f < fallbackSections.length; f++) {
            var k = evalSectionKey(fallbackSections[f]);
            if (k && list.indexOf(k) < 0) list.push(k);
        }
        list.sort();
    }
    if (!list || !list.length) return '';

    for (var i = 0; i < list.length; i++) {
        if (list[i] === key || key.indexOf(list[i]) >= 0 || list[i].indexOf(key) >= 0) {
            return String.fromCharCode(65 + i);
        }
    }
    return '';
}

/** Resolve the official grade and letter from a section name, independent of folder name. */
function evalOfficialSectionMeta(section, gradeHint) {
    // Accept compact answers such as 9A, 9B, 9C, 9D before fuzzy name matching.
    var compact = String(section || '').toUpperCase().match(/(?:GRADE\s*)?(\d{1,2})\s*([A-Z])\b/);
    if (compact) {
        var cg = Number(compact[1]), ci = compact[2].charCodeAt(0) - 65, compactRoster = EVAL_SECTION_ROSTER[cg] || [];
        if (ci >= 0 && ci < compactRoster.length) return { grade: cg, letter: compact[2], section: compactRoster[ci], index: ci };
    }
    var key = evalSectionKey(section);
    if (!key) return null;
    var grades = [];
    if (gradeHint !== null && gradeHint !== undefined && EVAL_SECTION_ROSTER[gradeHint]) grades.push(Number(gradeHint));
    for (var g in EVAL_SECTION_ROSTER) if (EVAL_SECTION_ROSTER.hasOwnProperty(g) && grades.indexOf(Number(g)) < 0) grades.push(Number(g));
    for (var x = 0; x < grades.length; x++) {
        var grade = grades[x], list = EVAL_SECTION_ROSTER[grade] || [];
        for (var i = 0; i < list.length; i++) {
            var rosterKey = evalSectionKey(list[i]);
            if (key === rosterKey || (key.length >= 3 && rosterKey.length >= 3 && (key.indexOf(rosterKey) >= 0 || rosterKey.indexOf(key) >= 0))) {
                return { grade: grade, letter: String.fromCharCode(65 + i), section: list[i], index: i };
            }
        }
    }
    return null;
}

/** "Araling Panlipunan" -> "AP". Unknown multi-word subjects become initials. */
function evalSubjectAcronym(subject) {
    var key = String(subject || '').toUpperCase()
        .replace(/[^A-Z0-9&]+/g, ' ').replace(/\s+/g, ' ').trim();
    if (!key) return '';
    if (EVAL_SUBJECT_ACRONYMS[key]) return EVAL_SUBJECT_ACRONYMS[key];

    // Drop a trailing grade number, e.g. "MATH 10" or "GRADE 10 MATH".
    var bare = key.replace(/\bGRADE\b/g, ' ').replace(/\b\d{1,2}\b/g, ' ')
        .replace(/\s+/g, ' ').trim();
    if (EVAL_SUBJECT_ACRONYMS[bare]) return EVAL_SUBJECT_ACRONYMS[bare];
    if (!bare) return key;
    if (bare.indexOf(' ') < 0) return bare;

    var skip = ['AND', 'OF', 'THE', 'IN', 'FOR', 'TO', '&'];
    var words = [], parts = bare.split(' ');
    for (var p = 0; p < parts.length; p++) {
        if (parts[p] && skip.indexOf(parts[p]) < 0) words.push(parts[p]);
    }
    if (!words.length) return bare;
    if (words.length === 1) return words[0];

    var acr = '';
    for (var w = 0; w < words.length; w++) acr += words[w].charAt(0);
    return acr;
}

/** Sort generated tabs by grade, then subject group, then section letter. */
function evalCompareRecordsForTabs(a, b) {
    var ag = Number(a.grade || 0), bg = Number(b.grade || 0);
    if (ag !== bg) return ag - bg;

    function subjectKey(record) {
        var subject = evalSubjectAcronym(record.subject);
        if (subject === 'TLE') return '00-TLE';
        if (subject === 'ICT') return '01-ICT';
        return '10-' + subject;
    }
    var as = subjectKey(a), bs = subjectKey(b);
    if (as !== bs) return as < bs ? -1 : 1;

    function sectionKey(record) {
        var letter = record.officialSectionLetter || evalSectionLetter(record.grade, record.section, null);
        return letter || evalSectionKey(record.section);
    }
    var al = sectionKey(a), bl = sectionKey(b);
    if (al !== bl) return al < bl ? -1 : 1;

    var ax = evalSignatureText(a.section), bx = evalSignatureText(b.section);
    if (ax !== bx) return ax < bx ? -1 : 1;
    return evalSignatureText(a.source) < evalSignatureText(b.source) ? -1 : 1;
}

/** Builds the sheet name for one section. */
function evalTabLabel(record, templateKey, fallbackSections) {
    var subject = evalSubjectAcronym(record.subject);
    var section = String(record.section || '').trim();

    var hasGrade = record.grade !== null && record.grade !== undefined && String(record.grade) !== '';
    if (record.manualK2) return section + (subject ? ' - ' + subject : '');
    var letter = record.officialSectionLetter || (hasGrade ? evalSectionLetter(record.grade, section, fallbackSections) : '');
    if (hasGrade && letter) {
        var gradeCode = Number(record.grade) === 0 ? 'K' : String(record.grade);
        var base = gradeCode + letter;
        return subject ? base + ' - ' + subject : base;
    }

    // Unknown section or grade: fall back to what we actually know.
    if (section && subject) return section + ' - ' + subject;
    return section || subject || 'SECTION';
}

/** 1 -> A, 35 -> AI */
function evalColLetter(n) {
    var s = '';
    while (n > 0) {
        var m = (n - 1) % 26;
        s = String.fromCharCode(65 + m) + s;
        n = Math.floor((n - 1) / 26);
    }
    return s;
}

/** The grid templates have two halves; the category ones are a single list. */
function evalSummaryBlocks(spec) {
    if (spec.rows.length === 16) {
        return [
            { title: "TEACHER'S ACTIONS", rows: spec.rows.slice(0, 8) },
            { title: "STUDENT'S ACTIONS", rows: spec.rows.slice(8) }
        ];
    }
    return [{ title: 'ALL ITEMS', rows: spec.rows }];
}

/**
 * When one workbook holds more than one section of the same subject, add a
 * SUMMARY tab that puts those sections side by side, like the sample sheet.
 * Everything is a live formula, so editing a section tab updates the summary.
 */
function evalWriteSummaryTab(ss, spec, records, tabNames, used) {
    if (!records.length) return null;
    var wanted = [{ grade: null, subject: '', subjectKey: 'ALL', items: [] }];
    for (var i = 0; i < records.length; i++) wanted[0].items.push({ record: records[i], tab: tabNames[i] });

    var name = evalSafeTabName('SUMMARY', used);
    var sheet = ss.insertSheet(name, 0);
    var avgCol = evalColLetter(spec.lastCol + 1);
    var blocks = evalSummaryBlocks(spec);
    var row = 1;

    for (var q = 0; q < wanted.length; q++) {
        var grp = wanted[q];
        var cols = grp.items.length;
        var meanCol = 2 + cols;              // column right after the sections
        var src = null;
        for (var si = 0; si < grp.items.length && !src; si++) if (grp.items[si].tab) src = ss.getSheetByName(grp.items[si].tab);

        var heading = spec.label + ' - COMBINED RESULTS';
        sheet.getRange(row, 1).setValue(heading).setFontWeight('bold').setFontSize(12);
        row += 1;

        for (var b = 0; b < blocks.length; b++) {
            var block = blocks[b];

            var header = [block.title];
            for (var h = 0; h < cols; h++) {
                var hi = grp.items[h];
                var hc = evalReportSectionCode(hi.record);
                var headerLabel=hi.tab || (hc + ' - ' + (evalSubjectAcronym(hi.record.subject) || 'SUBJECT') + ' (NO DATA)');
                header.push(headerLabel+(hi.record.manualK2?' (n='+hi.record.students.length+')':''));
            }
            header.push('AVERAGE');
            sheet.getRange(row, 1, 1, header.length).setValues([header])
                .setFontWeight('bold').setBackground('#ffff00');
            var headerRow = row;
            row += 1;

            var firstDataRow = row;
            var labels = [], formulas = [];
            for (var r = 0; r < block.rows.length; r++) {
                var sheetRow = block.rows[r];
                var label = '';
                try { label = String(src.getRange(sheetRow, 1).getValue() || ''); } catch (e) { label = 'Item ' + sheetRow; }
                labels.push([label]);

                var line = [];
                for (var c = 0; c < cols; c++) {
                    var tab = String(grp.items[c].tab || '').replace(/'/g, "''");
                    line.push(tab ? ("='" + tab + "'!" + avgCol + sheetRow) : '');
                }
                if(grp.items[0].record.manualK2){
                    var weightedTerms=[],totalResponses=0;
                    for(var wc=0;wc<cols;wc++){var weight=grp.items[wc].record.students.length;totalResponses+=weight;weightedTerms.push(evalColLetter(2+wc)+row+'*'+weight);}
                    line.push('=IFERROR(('+weightedTerms.join('+')+')/'+totalResponses+',"")');
                }else line.push('=IFERROR(AVERAGE(B' + row + ':' + evalColLetter(1 + cols) + row + '),"")');
                formulas.push(line);
                row += 1;
            }

            sheet.getRange(firstDataRow, 1, labels.length, 1).setValues(labels);
            sheet.getRange(firstDataRow, 2, formulas.length, cols + 1).setValues(formulas);
            sheet.getRange(firstDataRow, 2, formulas.length, cols).setNumberFormat('0.00');
            sheet.getRange(firstDataRow, meanCol, formulas.length, 1)
                .setNumberFormat('0.00').setBackground('#00e000');

            var lastDataRow = row - 1;
            var avgLine = ['AVERAGE'];
            for (var a = 0; a < cols; a++) {
                var col = evalColLetter(2 + a);
                avgLine.push('=IFERROR(AVERAGE(' + col + firstDataRow + ':' + col + lastDataRow + '),"")');
            }
            var mc = evalColLetter(meanCol);
            avgLine.push('=IFERROR(AVERAGE(' + mc + firstDataRow + ':' + mc + lastDataRow + '),"")');
            sheet.getRange(row, 1, 1, avgLine.length).setValues([avgLine])
                .setFontWeight('bold').setBackground('#ffff00').setNumberFormat('0.00');
            sheet.getRange(row, meanCol).setBackground('#ff00ff');
            row += 2;
        }
        row += 1;
    }

    sheet.setColumnWidth(1, 320);
    sheet.setFrozenColumns(1);
    return sheet;
}


// ---------------------------------------------------------------------------
// DOCX teacher-evaluation report, generated beside every workbook.
// ---------------------------------------------------------------------------
function evalReportMean(values) {
    var clean = values.filter(function (v) { return v !== null && v !== undefined && !isNaN(v); });
    if (!clean.length) return null;
    return clean.reduce(function (a, b) { return a + b; }, 0) / clean.length;
}

function evalReportScore(record, criterionIndex) {
    var vals = [];
    (record.students || []).forEach(function (student) {
        var v = student.scores && student.scores[criterionIndex];
        if (v !== null && v !== undefined && !isNaN(Number(v))) vals.push(Number(v));
    });
    return evalReportMean(vals);
}

function evalReportNumber(value) {
    return value === null || value === undefined || isNaN(value) ? '' : (Math.round(value * 100) / 100).toFixed(2);
}

function evalReportSchoolYear() {
    var configured = prop('EVAL_SCHOOL_YEAR', '');
    if (configured) return configured;
    var d = new Date(), y = d.getFullYear(), start = d.getMonth() >= 5 ? y : y - 1;
    return start + '-' + (start + 1);
}

function evalReportDateLabel() {
    var configured = prop('EVAL_EVALUATION_DATE', '');
    if (configured) return configured;
    return Utilities.formatDate(new Date(), Session.getScriptTimeZone(), 'MMMM yyyy');
}

function evalReportGradeTag(grade) {
    grade = Number(grade);
    if (grade === 0) return 'KINDER';
    if (grade <= 6) return 'ELEMENTARY';
    if (grade <= 10) return 'JUNIOR HIGH SCHOOL';
    return 'SENIOR HIGH SCHOOL';
}

function evalReportSectionCode(record) {
    if (record.manualK2) return record.section;
    var meta = evalOfficialSectionMeta(record.section, record.grade);
    var letter = record.officialSectionLetter || (meta && meta.letter) || evalSectionLetter(record.grade, record.section, null);
    var grade = meta ? meta.grade : Number(record.grade);
    return (grade === 0 ? 'K' : String(grade)) + (letter || '');
}

function evalReportStyleParagraph(paragraph, opts) {
    opts = opts || {};
    if (opts.center) paragraph.setAlignment(DocumentApp.HorizontalAlignment.CENTER);
    if (opts.right) paragraph.setAlignment(DocumentApp.HorizontalAlignment.RIGHT);
    paragraph.setSpacingBefore(opts.before == null ? 0 : opts.before);
    paragraph.setSpacingAfter(opts.after == null ? 0 : opts.after);
    paragraph.setLineSpacing(opts.line || 1);
    var text = paragraph.editAsText();
    text.setFontFamily(opts.font || 'Times New Roman');
    text.setFontSize(opts.size || 12);
    if (opts.bold !== undefined) text.setBold(!!opts.bold);
    if (opts.italic !== undefined) text.setItalic(!!opts.italic);
    return paragraph;
}

function evalReportTitleCase(value) {
    return String(value || '').toLowerCase().replace(/(^|[\s-])([a-z])/g, function (_, lead, letter) {
        return lead + letter.toUpperCase();
    });
}

function evalReportEvaluator(records) {
    var seen = {}, parts = [];
    records.forEach(function (record) {
        var code = evalReportSectionCode(record);
        if (seen[code]) return;
        seen[code] = true;
        var grade = Number(record.grade);
        parts.push(record.manualK2 ? record.section : ('Grade ' + (grade === 0 ? 'K' : grade) + code.replace(/^\d+/, '')));
    });
    return parts.join(', ');
}

function evalReportAppendMetadata(body, teacher, subject, evaluator, students, responseLabel) {
    function add(label1, value1, label2, value2) {
        var p = body.appendParagraph('');
        p.setSpacingBefore(0).setSpacingAfter(0).setLineSpacing(1);
        p.appendText(label1).setFontFamily('Times New Roman').setFontSize(12).setBold(true);
        p.appendText(value1).setFontFamily('Times New Roman').setFontSize(12).setBold(false).setItalic(false);
        p.appendText('\t\t' + label2).setFontFamily('Times New Roman').setFontSize(12).setBold(true);
        p.appendText(value2).setFontFamily('Times New Roman').setFontSize(12).setBold(false).setItalic(false);
    }
    add('Name of Teacher:  ', teacher, 'Subject Taught: ', subject);
    add('Evaluator:  ', evaluator, responseLabel||'Number of Students: ', String(students));
}

function evalReportSubjectLabel(record) {
    var raw = String(record.subject || '').trim();
    var shortName = evalSubjectAcronym(raw) || raw || 'SUBJECT';
    var number = raw.match(/(?:\bGRADE\s*)?(\d{1,2})\b/i);
    return shortName + (number ? ' ' + Number(number[1]) : '');
}

function evalReportColumnWidths(columnCount, opts) {
    opts = opts || {};
    var total = opts.totalWidth || 468;
    if (columnCount <= 1) return [total];
    var numericCount = columnCount - 1;
    if (opts.compactNumeric) {
        var compactAverage = opts.averageWidth || 34;
        var compactSection = opts.numericWidth || 34;
        // Keep the entire table within the folio page even with many subjects.
        if (compactAverage + compactSection * Math.max(0, numericCount - 1) > total - 180) {
            compactAverage = compactSection = (total - 180) / numericCount;
        }
        var compactFirst = total - compactAverage - compactSection * Math.max(0, numericCount - 1);
        var compactWidths = [Math.max(180, compactFirst)];
        for (var cw = 1; cw < columnCount - 1; cw++) compactWidths.push(compactSection);
        compactWidths.push(compactAverage);
        return compactWidths;
    }
    var firstRatio = opts.firstRatio || 0.56;
    if (numericCount > 3) firstRatio = Math.max(0.44, firstRatio - (numericCount - 3) * 0.025);
    var first = total * firstRatio;
    var average = opts.averageRatio ? total * opts.averageRatio : (total - first) / numericCount;
    var section = numericCount > 1 ? (total - first - average) / (numericCount - 1) : average;
    if (section < 34) {
        section = 34;
        first = total - average - section * (numericCount - 1);
    }
    var widths = [first];
    for (var i = 1; i < columnCount - 1; i++) widths.push(section);
    widths.push(average);
    return widths;
}

function evalReportMergeAcross(row, firstCell) {
    for (var c = row.getNumCells() - 1; c > firstCell; c--) row.getCell(c).merge();
}

function evalReportCleanMergedCell(cell, fontSize, bold) {
    // DocumentApp carries one empty paragraph from every merged-away cell.
    // Remove those paragraphs so the header row does not become excessively tall.
    for (var i = cell.getNumChildren() - 1; i >= 0; i--) {
        var child = cell.getChild(i);
        if (child.getType() === DocumentApp.ElementType.PARAGRAPH && !String(child.asParagraph().getText() || '').trim() && cell.getNumChildren() > 1) {
            cell.removeChild(child);
        }
    }
    for (var p = 0; p < cell.getNumChildren(); p++) {
        var element = cell.getChild(p);
        if (element.getType() !== DocumentApp.ElementType.PARAGRAPH) continue;
        var paragraph = element.asParagraph();
        paragraph.setAlignment(DocumentApp.HorizontalAlignment.CENTER).setSpacingBefore(0).setSpacingAfter(0).setLineSpacing(1);
        paragraph.editAsText().setFontFamily('Times New Roman').setFontSize(fontSize).setBold(!!bold).setItalic(false);
    }
}

function evalReportStyleTable(table, headerRows, opts) {
    opts = opts || {};
    table.setBorderWidth(opts.borderWidth == null ? 1 : opts.borderWidth);
    var maxColumns = 0;
    for (var rr = 0; rr < table.getNumRows(); rr++) maxColumns = Math.max(maxColumns, table.getRow(rr).getNumCells());
    var widths = evalReportColumnWidths(maxColumns, opts);
    var headerSize = opts.headerFontSize || 12;
    var dataSize = opts.dataFontSize || opts.fontSize || 11;
    for (var r = 0; r < table.getNumRows(); r++) {
        var row = table.getRow(r);
        var label = String(row.getCell(0).getText() || '').trim();
        var upper = label.toUpperCase();
        var averageRow = /AVERAGE|OVERALL SCORE|GRAND AVERAGE/.test(upper);
        var categoryRow = /^(CLASSROOM CLEANLINESS|LIFE-ENHANCING CLASSROOM DISCIPLINE|MASTERY OF THE SUBJECT MATTER|TEACHING PERSONALITY)$/.test(upper);
        for (var c = 0; c < row.getNumCells(); c++) {
            var cell = row.getCell(c);
            if (c < widths.length) cell.setWidth(widths[c]);
            try { cell.setVerticalAlignment(DocumentApp.VerticalAlignment.CENTER); } catch (e) { }
            var p = cell.getChild(0).asParagraph();
            p.setSpacingBefore(0).setSpacingAfter(0).setLineSpacing(1);
            if (r < headerRows || c > 0 || opts.allResultsAreAverages) p.setAlignment(DocumentApp.HorizontalAlignment.CENTER);
            else if (opts.justifyFirst && !averageRow && !categoryRow) {
                p.setAlignment(DocumentApp.HorizontalAlignment.JUSTIFY);
                p.setIndentStart(18);
            } else p.setAlignment(DocumentApp.HorizontalAlignment.LEFT);
            var tx = p.editAsText().setFontFamily('Times New Roman').setFontSize(r < headerRows ? headerSize : dataSize).setBold(false).setItalic(false);
            var numeric = /^-?\d+(?:\.\d+)?$/.test(String(cell.getText() || '').trim());
            if (r < headerRows || categoryRow) tx.setBold(true);
            if (c === 0 && averageRow) tx.setBold(true);
            if (r >= headerRows && numeric && (c > 0 || opts.allResultsAreAverages)) {
                tx.setItalic(true);
                tx.setBold(averageRow || c === row.getNumCells() - 1 || opts.allResultsAreAverages);
            }
        }
    }
    if (opts.mergeTopRight && table.getNumRows()) {
        evalReportMergeAcross(table.getRow(0), 1);
        var mergedHeader = table.getRow(0).getCell(1);
        try { mergedHeader.setVerticalAlignment(DocumentApp.VerticalAlignment.CENTER); } catch (e) { }
        evalReportCleanMergedCell(mergedHeader, headerSize, true);
    }
    (opts.mergeRows || []).forEach(function (rowIndex) {
        if (rowIndex >= 0 && rowIndex < table.getNumRows()) {
            evalReportMergeAcross(table.getRow(rowIndex), 1);
            evalReportCleanMergedCell(table.getRow(rowIndex).getCell(1), dataSize, true);
        }
    });
    return table;
}

function evalReportStyleSignature(table) {
    table.setBorderWidth(1);
    for (var r = 0; r < table.getNumRows(); r++) {
        var row = table.getRow(r);
        if (r === 1) row.setMinimumHeight(64);
        for (var c = 0; c < row.getNumCells(); c++) {
            var cell = row.getCell(c);
            cell.setWidth(156);
            try { cell.setVerticalAlignment(DocumentApp.VerticalAlignment.CENTER); } catch (e) { }
            var p = cell.getChild(0).asParagraph();
            p.setSpacingBefore(0).setSpacingAfter(0).setLineSpacing(1).setAlignment(DocumentApp.HorizontalAlignment.LEFT);
            p.editAsText().setFontFamily('Times New Roman').setFontSize(r === 0 ? 12 : 11).setBold(r !== 1).setItalic(false);
        }
    }
    return table;
}

/**
 * DocumentApp removes merged cells but its DOCX exporter omits Word gridSpan.
 * Repair those spans in the exported OOXML before saving the final report.
 */
function evalPatchDocxTableCell(cellXml, span, width) {
    var additions = '<w:tcW w:w="' + Math.round(width) + '" w:type="dxa"/>';
    if (span && span > 1) additions += '<w:gridSpan w:val="' + span + '"/>';
    if (/<w:tcPr\b[^>]*>[\s\S]*?<\/w:tcPr>/.test(cellXml)) {
        return cellXml.replace(/<w:tcPr\b([^>]*)>([\s\S]*?)<\/w:tcPr>/, function (_, attrs, content) {
            content = content.replace(/<w:tcW\b[^>]*\/>/g, '').replace(/<w:gridSpan\b[^>]*\/>/g, '');
            return '<w:tcPr' + attrs + '>' + additions + content + '</w:tcPr>';
        });
    }
    return cellXml.replace(/^(<w:tc\b[^>]*>)/, '$1<w:tcPr>' + additions + '</w:tcPr>');
}

function evalPatchDocxActionTableXml(xml) {
    return xml.replace(/<w:tbl\b[\s\S]*?<\/w:tbl>/g, function (tableXml) {
        if (!/(?:TEACHER|STUDENTS).{0,30}ACTIONS/.test(tableXml) || tableXml.indexOf('GRADE/S') < 0) return tableXml;
        var grid = [], gridBlock = tableXml.match(/<w:tblGrid\b[^>]*>([\s\S]*?)(?:<w:tblGridChange\b|<\/w:tblGrid>)/);
        if (!gridBlock) return tableXml;
        var gridRe = /<w:gridCol\b[^>]*w:w="([0-9.]+)"[^>]*\/>/g, match;
        while ((match = gridRe.exec(gridBlock[1]))) grid.push(Number(match[1]));
        if (grid.length < 3) return tableXml;
        var rightWidth = 0;
        for (var g = 1; g < grid.length; g++) rightWidth += grid[g];
        return tableXml.replace(/<w:tr\b[\s\S]*?<\/w:tr>/g, function (rowXml) {
            var cells = rowXml.match(/<w:tc\b[\s\S]*?<\/w:tc>/g) || [];
            if (cells.length !== 2) return rowXml;
            var first = evalPatchDocxTableCell(cells[0], 1, grid[0]);
            var second = evalPatchDocxTableCell(cells[1], grid.length - 1, rightWidth);
            return rowXml.replace(cells[0], first).replace(cells[1], second);
        });
    });
}

function evalPatchDocxBlob(blob, reportName) {
    // Utilities.unzip accepts ZIP bytes only when the input Blob explicitly
    // uses application/zip, even though DOCX files are ZIP containers.
    var zipInput = Utilities.newBlob(blob.getBytes(), 'application/zip', reportName + '.zip');
    var files = Utilities.unzip(zipInput), patched = false;
    for (var i = 0; i < files.length; i++) {
        var entryName = String(files[i].getName() || '').replace(/^\/+/, '');
        if (entryName === 'word/document.xml' || /(^|\/)document\.xml$/.test(entryName)) {
            var originalXml = files[i].getDataAsString('UTF-8');
            var updatedXml = evalPatchDocxActionTableXml(originalXml);
            if (updatedXml === originalXml) throw new Error('The exported report tables could not be finalized.');
            files[i] = Utilities.newBlob(updatedXml, 'application/xml', files[i].getName());
            patched = true;
            break;
        }
    }
    if (!patched) throw new Error('The DOCX package has no editable Word document XML.');
    // A Blob returned by Utilities.zip must keep application/zip and rejects
    // setContentType(). Copy its bytes into a separate DOCX-typed Blob instead.
    var zipOutput = Utilities.zip(files, reportName + '.zip');
    return Utilities.newBlob(
        zipOutput.getBytes(),
        'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
        reportName
    );
}

function evalExportGoogleDocAsDocx(fileId, reportName) {
    var mime = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';
    var url = 'https://www.googleapis.com/drive/v3/files/' + encodeURIComponent(fileId) + '/export?mimeType=' + encodeURIComponent(mime);
    var lastError = '';
    for (var attempt = 0; attempt < 3; attempt++) {
        if (attempt) Utilities.sleep(700 * attempt);
        var response = UrlFetchApp.fetch(url, {
            method: 'get',
            headers: { Authorization: 'Bearer ' + ScriptApp.getOAuthToken() },
            muteHttpExceptions: true
        });
        var code = response.getResponseCode();
        if (code >= 200 && code < 300) return response.getBlob().setName(reportName);
        lastError = 'HTTP ' + code + ': ' + response.getContentText().substring(0, 300);
    }
    throw new Error('Google Drive could not export the report as DOCX. ' + lastError);
}

function evalReportMergedCommentItems(records) {
    var map = {}, order = [];
    records.forEach(function (record) {
        (record.commentGroups || []).forEach(function (group) {
            (group.lines || []).forEach(function (raw) {
                var line = String(raw || '').replace(/\s+/g, ' ').trim();
                if (!line) return;
                var count = 1, match = line.match(/\s+\((\d+)\)$/);
                if (match) { count = Number(match[1]); line = line.slice(0, match.index).trim(); }
                var key = line.toLowerCase();
                if (!map[key]) { map[key] = { text: line, count: 0 }; order.push(key); }
                map[key].count += count;
            });
        });
    });
    return order.map(function (key) {
        var item = map[key];
        return item.text + (item.count > 1 ? ' (' + item.count + ')' : '');
    });
}

function evalAppendCommentColumns(body, items, fontSize) {
    if (!items.length) return;
    items.forEach(function (item) {
        var li = body.appendListItem(item);
        li.setGlyphType(DocumentApp.GlyphType.BULLET);
        li.setSpacingBefore(0).setSpacingAfter(0).setLineSpacing(1);
        li.editAsText().setFontFamily('Times New Roman').setFontSize(fontSize).setBold(false).setItalic(false);
    });
    body.appendParagraph('').setSpacingBefore(0).setSpacingAfter(0);
}

function evalReportWorkbookOrderedCommentItems(records) {
    var ordered = evalReportMergedCommentItems(records);
    ordered.sort(function (a, b) {
        var aText = a.replace(/\s+\(\d+\)$/, '');
        var bText = b.replace(/\s+\(\d+\)$/, '');
        if (aText.length !== bText.length) return aText.length - bText.length;
        return aText.toLowerCase() < bText.toLowerCase() ? -1 : (aText.toLowerCase() > bText.toLowerCase() ? 1 : 0);
    });
    return ordered;
}

function evalAppendReportComments(body, records, grade) {
    var allItems = Number(grade) <= 10 ? evalReportWorkbookOrderedCommentItems(records) : evalReportMergedCommentItems(records);
    if (!allItems.length) return;
    var size = Number(grade) >= 11 ? 10 : 12;
    evalReportStyleParagraph(body.appendParagraph('My teacher is…'), { bold: true, size: size });
    var subjectOrder = [], subjectMap = {};
    records.forEach(function (record) {
        var key = (evalSubjectAcronym(record.subject) || evalSignatureText(record.subject) || 'SUBJECT').toLowerCase();
        if (!subjectMap[key]) { subjectMap[key] = { title: record.subject || evalSubjectAcronym(record.subject) || 'Subject', records: [] }; subjectOrder.push(key); }
        subjectMap[key].records.push(record);
    });
    if (Number(grade) >= 11 && subjectOrder.length > 1) {
        subjectOrder.forEach(function (key) {
            evalReportStyleParagraph(body.appendParagraph(subjectMap[key].title), { bold: true, size: size });
            evalAppendCommentColumns(body, evalReportWorkbookOrderedCommentItems(subjectMap[key].records), size);
        });
    } else {
        evalAppendCommentColumns(body, allItems, size);
    }
}

function evalReportCategorySpec(spec) {
    if (spec.label === 'KINDER-G2') return [
        { title: 'CLASSROOM CLEANLINESS', start: 0, end: 1 },
        { title: 'LIFE-ENHANCING CLASSROOM DISCIPLINE', start: 1, end: 5 },
        { title: 'MASTERY OF THE SUBJECT MATTER', start: 5, end: 10 },
        { title: 'TEACHING PERSONALITY', start: 10, end: 13 }
    ];
    if (spec.label === 'G3-G4') return [
        { title: 'CLASSROOM CLEANLINESS', start: 0, end: 1 },
        { title: 'LIFE-ENHANCING CLASSROOM DISCIPLINE', start: 1, end: 5 },
        { title: 'MASTERY OF THE SUBJECT MATTER', start: 5, end: 10 },
        { title: 'TEACHING PERSONALITY', start: 10, end: 14 }
    ];
    return null;
}

function evalBuildDocxReport(ss, spec, group, outFolder, baseName, criterionLabels) {
    var records = group.items.map(function (it) { return it.record; });
    var teacher = records[0].teacher || 'Teacher';
    var grade = Number(records[0].grade || 0);
    var tagGrade = spec && spec.label === 'JUNIOR HIGH SCHOOL' ? 10 : (spec && spec.label === 'SENIOR HIGH SCHOOL' ? 12 : grade);
    var schoolYear = records[0].manualK2 ? records[0].schoolYear : evalReportSchoolYear();
    var subjectOrder = [], subjectSeen = {};
    records.forEach(function (record) {
        var display = String(record.subject || '').trim();
        var key = (evalSubjectAcronym(display) || evalSignatureText(display) || display).toLowerCase();
        if (!subjectSeen[key]) { subjectSeen[key] = true; subjectOrder.push(display || key.toUpperCase()); }
    });
    var subject = subjectOrder.join(' & ');
    var evaluator = evalReportEvaluator(records);
    var subjectSlug = subjectOrder.map(function (x) { return evalSubjectAcronym(x) || evalSlug(x); }).join('-') || 'SUBJECT';
    var studentsSeen = {}, students = 0;
    records.forEach(function (record) {
        var sectionKey = record.manualK2 ? record.section : evalReportSectionCode(record);
        (record.students || []).forEach(function (student, index) {
            var studentKey = String(student.name || '').replace(/\s+/g, ' ').trim().toLowerCase() || ('#' + index);
            var key = record.manualK2 ? String(record.source || '')+'|'+record.subject+'|'+sectionKey+'|'+index : sectionKey + '|' + studentKey;
            if (!studentsSeen[key]) { studentsSeen[key] = true; students++; }
        });
    });
    if(records[0].manualK2)students=records.reduce(function(total,record){return total+(record.students||[]).length;},0);
    var gradeFileTag = grade === 0 ? 'K' : String(grade);
    var reportBase = records[0].reportBaseName || (evalSlug(teacher) + '-' + subjectSlug + '-' + gradeFileTag + '-EVAL-' + schoolYear);
    var reportName = reportBase + '.docx';
    var legacyPrefix = evalSlug(teacher) + '-';
    var legacySuffix = '-' + gradeFileTag + '-EVAL-' + schoolYear + '.docx';
    var old = outFolder.getFiles();
    while (old.hasNext()) {
        var oldFile = old.next(), oldName = oldFile.getName();
        if (records[0].manualK2 ? oldName === reportName : (oldName.indexOf(legacyPrefix) === 0 && oldName.slice(-legacySuffix.length) === legacySuffix)) oldFile.setTrashed(true);
        if (/-SOURCE$/i.test(oldName)) oldFile.setTrashed(true);
    }

    var doc = DocumentApp.create(reportBase + '-SOURCE');
    var body = doc.getBody();
    body.setPageWidth(612).setPageHeight(936); // Folio: 8.5 × 13 inches
    body.setMarginTop(72).setMarginBottom(72).setMarginLeft(72).setMarginRight(72);
    evalReportStyleParagraph(body.appendParagraph('GUIDANCE & COUNSELING CENTER'), { center: true, bold: true, size: 12 });
    evalReportStyleParagraph(body.appendParagraph('STELLA MARIS COLLEGE'), { center: true, bold: true, size: 12 });
    evalReportStyleParagraph(body.appendParagraph('SCHOOL YEAR ' + schoolYear), { center: true, bold: true, size: 12 });
    evalReportStyleParagraph(body.appendParagraph('Date of Evaluation: ' + evalReportDateLabel()), { center: true, bold: true, size: 12 });
    body.appendParagraph('').setSpacingAfter(0);
    evalReportStyleParagraph(body.appendParagraph('SUMMARY OF STUDENT EVALUATION TO CLASSROOM TEACHER'), { center: true, bold: true, size: 12 });
    evalReportStyleParagraph(body.appendParagraph('(' + (records[0].manualK2 ? 'KINDER – GRADE 2' : evalReportGradeTag(tagGrade)) + ')'), { center: true, bold: true, size: 12 });
    body.appendParagraph('').setSpacingAfter(0);
    evalReportAppendMetadata(body, teacher, subject, evaluator, students,records[0].manualK2?'Number of Responses: ':null);
    if (records[0].manualK2) {
        var classLine=body.appendParagraph('');
        evalReportStyleParagraph(classLine,{size:12});
        classLine.appendText('Grade/s & Section/s:  ').setBold(true);
        classLine.appendText(evaluator).setBold(false);
    }
    body.appendParagraph('').setSpacingAfter(0);

    var blockTotals = [];
    var categories = evalReportCategorySpec(spec);
    function sectionHeader(record) {
        var prefix = grade <= 6 ? 'GS ' : (grade <= 10 ? 'JHS ' : 'SHS ');
        return prefix + evalReportSectionCode(record) + '\n' + evalReportSubjectLabel(record);
    }
    function sectionName(record) {
        if (record.manualK2) return record.section + '\n' + (evalSubjectAcronym(record.subject) || record.subject)+'\nn='+record.students.length;
        var name = record.officialSectionName || record.section || evalReportSectionCode(record);
        return String(name).replace(/^CLASS ADVISER\s*-\s*/i, '').replace(/^GRADE\s*\d+\s*[-–:]?\s*/i, '').trim().toUpperCase();
    }
    function actionRows(title) {
        var top = [title, 'GRADE/S & SECTION/S\nSUBJECT'];
        while (top.length < records.length + 2) top.push('');
        return [top, [''].concat(records.map(sectionHeader)).concat(['AVE'])];
    }
    function tableOptions(extra) {
        var opts = { mergeTopRight: true, headerFontSize: 12, dataFontSize: 11, totalWidth: 432, compactNumeric: true, numericWidth: 34, averageWidth: 34, firstRatio: grade <= 2 ? 0.61 : (grade <= 6 ? 0.53 : (grade <= 10 ? 0.61 : 0.55)), justifyFirst: grade >= 7 && grade <= 10 };
        if (grade >= 5 && grade <= 6) opts.averageRatio = 0.12;
        for (var k in (extra || {})) opts[k] = extra[k];
        return opts;
    }

    if (categories && spec.label === 'KINDER-G2') {
        var kTop = ['TEACHER’S ACTIONS', 'GRADE/S & SECTION/S\nSUBJECT'];
        while (kTop.length < records.length + 2) kTop.push('');
        var kRows = [kTop];
        var kAll = records.map(function () { return []; });
        var mergeRows = [];
        categories.forEach(function (category, ci) {
            if (ci === 0) kRows.push([category.title].concat(records.map(sectionName)).concat(['TOTAL AVE']));
            else { mergeRows.push(kRows.length); kRows.push([category.title].concat(records.map(function () { return ''; })).concat([''])); }
            var perCategory = records.map(function () { return []; });
            for (var qi = category.start; qi < category.end; qi++) {
                var vals = records.map(function (rec, ri) { var v = evalReportScore(rec, qi); perCategory[ri].push(v); kAll[ri].push(v); return v; });
                kRows.push([(criterionLabels[qi] || ('Item ' + (qi + 1)))].concat(vals.map(evalReportNumber)).concat([evalReportNumber((records[0].manualK2?evalK2WeightedMean(vals,records):evalReportMean(vals)))]));
            }
            var avgs = perCategory.map(evalReportMean);
            kRows.push(['AVERAGE'].concat(avgs.map(evalReportNumber)).concat([evalReportNumber((records[0].manualK2?evalK2WeightedMean(avgs,records):evalReportMean(avgs)))]));
        });
        var kOverall = kAll.map(evalReportMean);
        kRows.push(['OVERALL AVERAGE'].concat(kOverall.map(evalReportNumber)).concat([evalReportNumber((records[0].manualK2?evalK2WeightedMean(kOverall,records):evalReportMean(kOverall)))]));
        blockTotals.push((records[0].manualK2?evalK2WeightedMean(kOverall,records):evalReportMean(kOverall)));
        var kt = body.appendTable(kRows);
        evalReportStyleTable(kt, 1, tableOptions({ mergeTopRight: true, mergeRows: mergeRows }));
        body.appendParagraph('').setSpacingAfter(0);
        evalAppendReportComments(body, records, grade);
    } else if (categories) {
        var gAll = records.map(function () { return []; });
        categories.forEach(function (category, ci) {
            var rows = [];
            if (ci === 0) {
                var top = ['TEACHER’S ACTIONS', 'GRADE/S & SECTION/S\nSUBJECT'];
                while (top.length < records.length + 2) top.push('');
                rows.push(top);
            }
            rows.push([category.title].concat(records.map(sectionHeader)).concat(['TOTAL AVE']));
            var perCategory = records.map(function () { return []; });
            for (var qi = category.start; qi < category.end; qi++) {
                var vals = records.map(function (rec, ri) { var v = evalReportScore(rec, qi); perCategory[ri].push(v); gAll[ri].push(v); return v; });
                rows.push([(criterionLabels[qi] || ('Item ' + (qi + 1)))].concat(vals.map(evalReportNumber)).concat([evalReportNumber(evalReportMean(vals))]));
            }
            var avgs = perCategory.map(evalReportMean);
            rows.push(['AVERAGE'].concat(avgs.map(evalReportNumber)).concat([evalReportNumber(evalReportMean(avgs))]));
            if (ci === categories.length - 1) {
                var overall = gAll.map(evalReportMean);
                rows.push(['OVERALL AVERAGE'].concat(overall.map(evalReportNumber)).concat([evalReportNumber(evalReportMean(overall))]));
                blockTotals.push(evalReportMean(overall));
            }
            var gt = body.appendTable(rows);
            evalReportStyleTable(gt, ci === 0 ? 2 : 1, tableOptions({ mergeTopRight: ci === 0 }));
            body.appendParagraph('').setSpacingAfter(0);
        });
        evalAppendReportComments(body, records, grade);
    } else {
        var tableBlocks = [
            { title: 'TEACHER’S ACTIONS', start: 0, end: 8 },
            { title: 'STUDENTS’ ACTIONS', start: 8, end: 16 }
        ];
        function renderActionTable(block) {
            var rows = actionRows(block.title);
            var perSection = records.map(function () { return []; });
            for (var qi = block.start; qi < block.end; qi++) {
                var vals = records.map(function (rec, ri) { var v = evalReportScore(rec, qi); perSection[ri].push(v); return v; });
                rows.push([(criterionLabels[qi] || ('Item ' + (qi + 1)))].concat(vals.map(evalReportNumber)).concat([evalReportNumber(evalReportMean(vals))]));
            }
            var avgs = perSection.map(evalReportMean);
            rows.push(['OVERALL AVERAGE'].concat(avgs.map(evalReportNumber)).concat([evalReportNumber(evalReportMean(avgs))]));
            blockTotals.push(evalReportMean(avgs));
            evalReportStyleTable(body.appendTable(rows), 2, tableOptions());
            body.appendParagraph('').setSpacingAfter(0);
        }
        renderActionTable(tableBlocks[0]);
        evalAppendReportComments(body, records, grade);
        body.appendPageBreak();
        evalReportStyleParagraph(body.appendParagraph('SUMMARY OF STUDENT SELF-EVALUATION OF LEARNING IN THE CLASS'), { center: true, bold: true, size: 12 });
        evalReportStyleParagraph(body.appendParagraph('(' + evalReportGradeTag(tagGrade) + ')'), { center: true, bold: true, size: 12 });
        evalReportStyleParagraph(body.appendParagraph('Date of Evaluation: ' + evalReportDateLabel()), { center: true, bold: true, size: 12 });
        body.appendParagraph('').setSpacingAfter(0);
        evalReportAppendMetadata(body, teacher, subject, evaluator, students);
        body.appendParagraph('').setSpacingAfter(0);
        renderActionTable(tableBlocks[1]);
        var grand = evalReportMean(blockTotals);
        evalReportStyleTable(body.appendTable([
            ['TEACHER’S ACTIONS', 'STUDENT LEARNING ACTIONS', 'GRAND AVERAGE'],
            [evalReportNumber(blockTotals[0]), evalReportNumber(blockTotals[1]), evalReportNumber(grand)]
        ]), 1, { firstRatio: 0.34, averageRatio: 0.33, headerFontSize: 12, dataFontSize: 11, allResultsAreAverages: true });
        body.appendParagraph('').setSpacingAfter(0);
    }

    var administered = prop('EVAL_ADMINISTERED_BY', 'Guidance Team');
    var collated = 'Name';
    var sign = body.appendTable([
        ['Administered by:', 'Collated by:', 'Checked by:'],
        ['', '', ''],
        [administered, collated, 'Name']
    ]);
    evalReportStyleSignature(sign);

    doc.saveAndClose();
    var source = DriveApp.getFileById(doc.getId());
    source.setName(reportBase + '-SOURCE');
    try { source.moveTo(outFolder); } catch (moveErr) { }
    var out;
    try {
        var blob = evalPatchDocxBlob(evalExportGoogleDocAsDocx(source.getId(), reportName), reportName);
        out = outFolder.createFile(blob);
    } finally {
        try { source.setTrashed(true); } catch (cleanupErr) { }
    }
    return { name: reportName, id: out.getId(), url: out.getUrl(), downloadUrl: 'https://drive.google.com/uc?export=download&id=' + out.getId(), grade: grade, subject: subject, sections: records.map(evalReportSectionCode), students: students };
}

function evalWriteDocxReports(ss, spec, records, tabs, outFolder, baseName, notes) {
    var labels = [];
    var firstSheet = tabs.length ? ss.getSheetByName(tabs[0]) : null;
    for (var i = 0; i < spec.rows.length; i++) {
        var label = '';
        try { if (firstSheet) label = String(firstSheet.getRange(spec.rows[i], 1).getValue() || ''); } catch (e) { }
        labels.push(label || ('Item ' + (i + 1)));
    }
    // One DOCX report per template build, even when it contains multiple grades.
    var groups = [{ grade: null, items: [] }];
    records.forEach(function (record, ri) {
        groups[0].items.push({ record: record, tab: tabs[ri] || '' });
    });
    var reports = [];
    groups.forEach(function (group) {
        group.items.sort(function (a, b) {
            if (a.record.manualK2 && b.record.manualK2) return a.record.grade - b.record.grade || a.record.section.localeCompare(b.record.section) || a.record.subject.localeCompare(b.record.subject);
            var al = a.record.officialSectionLetter || evalSectionLetter(a.record.grade, a.record.section, null);
            var bl = b.record.officialSectionLetter || evalSectionLetter(b.record.grade, b.record.section, null);
            if (al !== bl) return al < bl ? -1 : 1;
            var as = evalSubjectAcronym(a.record.subject) || a.record.subject || '';
            var bs = evalSubjectAcronym(b.record.subject) || b.record.subject || '';
            return as < bs ? -1 : (as > bs ? 1 : 0);
        });
        try { reports.push(evalBuildDocxReport(ss, spec, group, outFolder, baseName, labels)); }
        catch (err) { notes.push('DOCX report could not be created: ' + (err && err.message ? err.message : err)); }
    });
    return reports;
}

function evalWriteWorkbook(templateId, templateKey, records, fileName, outFolder, notes, options) {
    // Clone geometry: expanded manual batches must not change other builds.
    var spec = JSON.parse(JSON.stringify(EVAL_TEMPLATES[templateKey]));
    options = options || {};

    // Replace any previous build with the same name so re-runs stay clean.
    var dupes = outFolder.getFilesByName(fileName);
    while (dupes.hasNext()) dupes.next().setTrashed(true);

    var copy = DriveApp.getFileById(templateId).makeCopy(fileName, outFolder);
    var ss = SpreadsheetApp.openById(copy.getId());

    var master = ss.getSheetByName(spec.sheetName);
    if (!master) {
        throw httpError('The template workbook has no sheet named "' + spec.sheetName + '". Check EVAL_TEMPLATE_ID.', 'CONFIG');
    }

    if (options.expandStudentColumns) {
        var required = records.reduce(function (max, r) { return Math.max(max, r.students.length); }, 0);
        var oldCapacity = spec.lastCol - spec.firstCol + 1;
        if (required > oldCapacity) {
            var extra = required - oldCapacity, oldLast = spec.lastCol;
            master.insertColumnsBefore(oldLast + 1, extra);
            for (var nc = oldLast + 1; nc <= oldLast + extra; nc++) {
                master.getRange(6, oldLast, master.getMaxRows() - 5, 1).copyTo(master.getRange(6, nc, master.getMaxRows() - 5, 1));
                master.setColumnWidth(nc, master.getColumnWidth(oldLast));
            }
            spec.lastCol += extra;
            var studentHeaders = [];
            for (var sc = 1; sc <= required; sc++) studentHeaders.push('S' + sc);
            master.getRange(6, spec.firstCol, 1, required).setValues([studentHeaders]);
            spec.rows.forEach(function (row) {
                master.getRange(row, spec.lastCol + 1).setFormula('=IFERROR(AVERAGE(' + evalColLetter(spec.firstCol) + row + ':' + evalColLetter(spec.lastCol) + row + '),"")');
            });
        }
    }
    var used = {}, tabs = [], responses = 0;
    var capacity = spec.lastCol - spec.firstCol + 1;

    // Used only when a grade is missing from EVAL_SECTION_ROSTER.
    var sectionsInFile = records.map(function (r) { return r.section; });

    for (var i = 0; i < records.length; i++) {
        var record = records[i];
        // copyTo preserves every formula, merge and format from the template.
        var sheet = (i === 0) ? master : master.copyTo(ss);
        var tabName = evalSafeTabName(
            evalTabLabel(record, templateKey, sectionsInFile) || ('SECTION ' + (i + 1)), used);
        sheet.setName(tabName);
        evalFillSheet(sheet, spec, record, notes);
        tabs.push(tabName);
        responses += Math.min(record.students.length, capacity);
    }

    // Side-by-side comparison when the file holds 2+ sections of a subject.
    evalWriteSummaryTab(ss, spec, records, tabs, used);

    evalWriteCommentsTab(ss, records, used);
    if(records[0] && records[0].manualK2)evalWriteK2ResponseCounts(ss,records,used);

    // Drop the unused template tabs, keeping only what we filled in.
    var all = ss.getSheets();
    for (var s = 0; s < all.length; s++) {
        var nm = all[s].getName();
        var isTemplateTab = false;
        for (var t in EVAL_TEMPLATES) {
            if (EVAL_TEMPLATES[t].sheetName === nm) { isTemplateTab = true; break; }
        }
        if (isTemplateTab && ss.getSheets().length > 1) ss.deleteSheet(all[s]);
    }

    SpreadsheetApp.flush();
    var docxFiles = evalWriteDocxReports(ss, spec, records, tabs, outFolder, fileName, notes);

    return {
        name: fileName,
        id: copy.getId(),
        url: ss.getUrl(),
        xlsxUrl: 'https://docs.google.com/spreadsheets/d/' + copy.getId() + '/export?format=xlsx',
        tabs: tabs,
        responses: responses,
        docxFiles: docxFiles
    };
}

/** Writes the 3 header cells and the student score columns. Nothing else. */
function evalFillSheet(sheet, spec, record, notes) {
    sheet.getRange('B2').setValue(record.teacher);
    sheet.getRange('B3').setValue(record.subject);
    sheet.getRange('B4').setValue(record.section);

    var capacity = spec.lastCol - spec.firstCol + 1;

    // A template can look blank while still containing old values in hidden or
    // formatted student cells. Clear every score input slot before writing the
    // current Form responses. clearContent preserves all template formatting.
    for (var clearRow = 0; clearRow < spec.rows.length; clearRow++) {
        sheet.getRange(spec.rows[clearRow], spec.firstCol, 1, capacity).clearContent();
    }

    var students = record.students;
    if (students.length > capacity) {
        notes.push(record.source + ': ' + students.length + ' responses exceed the '
            + spec.label + ' template capacity of ' + capacity + ' columns. Extra responses were left out.');
        students = students.slice(0, capacity);
    }
    // One batched write per question row keeps this fast on big folders.
    for (var r = 0; r < spec.rows.length; r++) {
        var rowValues = [], hasValue = false;
        for (var s = 0; s < students.length; s++) {
            var score = students[s].scores[r];
            if (score === null || score === undefined) {
                rowValues.push('');
            } else {
                rowValues.push(score);
                hasValue = true;
            }
        }
        if (hasValue) {
            sheet.getRange(spec.rows[r], spec.firstCol, 1, rowValues.length).setValues([rowValues]);
        }
    }

    // Hide unused student slots instead of deleting them. This gives the same
    // clean view while preserving the template's AVERAGES column and formulas.
    sheet.showColumns(spec.firstCol, capacity);
    var unused = capacity - students.length;
    if (unused > 0) sheet.hideColumns(spec.firstCol + students.length, unused);
}

function evalWorkbookCommentGroups(records) {
    var repeated = [], shortComments = [], longComments = [];
    evalReportMergedCommentItems(records).forEach(function (line) {
        var countMatch = line.match(/\s+\((\d+)\)$/);
        if (countMatch && Number(countMatch[1]) > 1) repeated.push(line);
        else if (line.length <= 80) shortComments.push(line);
        else longComments.push(line);
    });
    repeated.sort(function (a, b) {
        var aText = a.replace(/\s+\(\d+\)$/, '');
        var bText = b.replace(/\s+\(\d+\)$/, '');
        if (aText.length !== bText.length) return aText.length - bText.length;
        return aText.toLowerCase() < bText.toLowerCase() ? -1 : (aText.toLowerCase() > bText.toLowerCase() ? 1 : 0);
    });
    return [
        { title: 'REPEATED', items: repeated },
        { title: 'SHORT', items: shortComments },
        { title: 'LONG', items: longComments }
    ];
}

/**
 * COMMENTS SUMMARY tab.
 * Kinder through Grade 10 share one deduplicated Repeated/Short/Long summary.
 * Grades 11–12 keep their existing section/subject separation.
 */
function evalWriteCommentsTab(ss, records, used) {
    var name = evalSafeTabName('COMMENTS SUMMARY', used);
    var sheet = ss.insertSheet(name);
    var out = [], bold = [];

    out.push(['COMMENTS SUMMARY']);
    bold.push(out.length);
    out.push(['']);

    // Workbook-only view: restore the original section-by-section summary.
    // This does not change the separately generated DOCX comment output.
    for (var i = 0; i < records.length; i++) {
        var record = records[i];
        out.push([record.section + (record.subject ? '  -  ' + record.subject : '')]);
        bold.push(out.length);

        for (var g = 0; g < record.commentGroups.length; g++) {
            var group = record.commentGroups[g];
            out.push([group.question]);
            bold.push(out.length);
            for (var l = 0; l < group.lines.length; l++) out.push([group.lines[l]]);
            out.push(['']);
        }
        out.push(['']);
    }

    if (out.length) sheet.getRange(1, 1, out.length, 1).setValues(out);
    sheet.setColumnWidth(1, 700);
    sheet.getRange(1, 1).setFontSize(14).setFontWeight('bold');
    for (var b = 0; b < bold.length; b++) sheet.getRange(bold[b], 1).setFontWeight('bold');
    sheet.setFrozenRows(1);
    return sheet;
}

// ---------------------------------------------------------------------------
// Run this once from the Apps Script editor to sanity-check the setup.
// ---------------------------------------------------------------------------
function testEvalExportSetup() {
    var lines = [];
    try {
        lines.push('OK    Forms folder: ' + formsFolder().getName());
    } catch (e) {
        lines.push('FAIL  ' + e.message);
    }
    try {
        var ss = SpreadsheetApp.openById(evalTemplateFileId());
        lines.push('OK    Template workbook: ' + ss.getName());
        var missing = [];
        for (var k in EVAL_TEMPLATES) {
            if (!ss.getSheetByName(EVAL_TEMPLATES[k].sheetName)) missing.push(EVAL_TEMPLATES[k].sheetName);
        }
        lines.push(missing.length
            ? 'WARN  Missing template tabs: ' + missing.join(', ')
            : 'OK    All 5 template tabs found.');
    } catch (e2) {
        lines.push('FAIL  ' + e2.message);
    }
    try {
        var batches = handleListEvalBatches(null);
        lines.push('OK    Teacher folders: ' + batches.batches.length
            + ' (loose files in root: ' + batches.looseFiles + ')');
    } catch (e3) {
        lines.push('FAIL  ' + e3.message);
    }
    Logger.log(lines.join('\n'));
    return lines.join('\n');
}

// ---------------------------------------------------------------------------
// Link resolution
//
// Your Drive folder holds LINKS to forms, not always the forms themselves.
// A "link" can arrive in several shapes, and this section handles all of them:
//
//   1. Drive shortcut          (right-click > Add shortcut to Drive)
//   2. .url / .webloc file     (dragged from a browser)
//   3. a plain .txt file       containing one or more form URLs
//   4. a Google Doc            with the links pasted or hyperlinked in it
//   5. a Google Sheet          with a column headed Link / URL / Form
//   6. the real Form or Sheet  (handled already)
// ---------------------------------------------------------------------------

var EVAL_SHORTCUT_MIME = 'application/vnd.google-apps.shortcut';

/** Pulls every Google file reference out of a blob of text. */
function evalTargetsFromText(text) {
    var found = [], seen = {};
    var str = String(text || '');

    function push(kind, id, url) {
        if (!id) return;
        var key = kind + ':' + id;
        if (seen[key]) return;
        seen[key] = true;
        found.push({ kind: kind, id: id, url: url || '' });
    }

    // Published form links: /forms/d/e/<publishedId>/viewform
    var rePublished = /forms\/d\/e\/([A-Za-z0-9_-]{20,})/g, m;
    while ((m = rePublished.exec(str)) !== null) push('formPublished', m[1], m[0]);

    // Editable form links: /forms/d/<fileId>/edit
    var reForm = /forms\/d\/(?!e\/)([A-Za-z0-9_-]{20,})/g;
    while ((m = reForm.exec(str)) !== null) push('form', m[1], m[0]);

    // Spreadsheet links
    var reSheet = /spreadsheets\/d\/([A-Za-z0-9_-]{20,})/g;
    while ((m = reSheet.exec(str)) !== null) push('sheet', m[1], m[0]);

    // Generic file links and open?id= links - type discovered later.
    var reFile = /(?:file\/d\/|open\?id=|[?&]id=)([A-Za-z0-9_-]{20,})/g;
    while ((m = reFile.exec(str)) !== null) push('unknown', m[1], m[0]);

    return found;
}

/** Drive API v3 lookup. Needed because DriveApp cannot follow shortcuts. */
// Memo for the run. The same shortcut gets inspected by evalSubFolders, then
// again by evalCollectEntries, then again by the diagnose walk. Without this
// cache that is 3-4 network round trips per shortcut, which is what made the
// Diagnose button feel slow.
var __evalMetaCache = {};

function evalDriveMeta(id) {
    id = String(id);
    if (Object.prototype.hasOwnProperty.call(__evalMetaCache, id)) {
        return __evalMetaCache[id];
    }

    var out = null;
    try {
        var url = 'https://www.googleapis.com/drive/v3/files/' + encodeURIComponent(id) +
            '?supportsAllDrives=true&fields=id,name,mimeType,shortcutDetails';
        var res = UrlFetchApp.fetch(url, {
            method: 'get',
            muteHttpExceptions: true,
            headers: { Authorization: 'Bearer ' + ScriptApp.getOAuthToken() }
        });
        if (res.getResponseCode() === 200) {
            out = JSON.parse(res.getContentText());
        }
    } catch (e) {
        out = null;
    }

    __evalMetaCache[id] = out;
    return out;
}

/** Reads the text out of any file that might be carrying links. */
function evalTextFromFile(file, mime) {
    if (mime === MimeType.GOOGLE_DOCS) {
        var doc = DocumentApp.openById(file.getId());
        var body = doc.getBody();
        var text = body.getText();
        // Hyperlinks whose display text is not the URL itself.
        var n = body.getNumChildren();
        for (var i = 0; i < n; i++) {
            var child = body.getChild(i);
            if (child.getType() !== DocumentApp.ElementType.PARAGRAPH) continue;
            var para = child.asParagraph();
            for (var j = 0; j < para.getNumChildren(); j++) {
                var kid = para.getChild(j);
                if (kid.getType() !== DocumentApp.ElementType.TEXT) continue;
                var t = kid.asText(), raw = t.getText();
                for (var k = 0; k < raw.length; k++) {
                    var link = t.getLinkUrl(k);
                    if (link) text += '\n' + link;
                }
            }
        }
        return text;
    }
    return file.getBlob().getDataAsString();
}

/** A Sheet acting as an index of form links, rather than response data. */
function evalLinkSheetTargets(id) {
    var ss = SpreadsheetApp.openById(id);
    var sheet = ss.getSheets()[0];
    if (!sheet || sheet.getLastRow() < 1) return null;

    var values = sheet.getRange(1, 1, Math.min(sheet.getLastRow(), 400),
        Math.max(1, sheet.getLastColumn())).getValues();

    var headerText = (values[0] || []).join(' ').toLowerCase();
    var looksLikeIndex = /\b(link|url|form)\b/.test(headerText);

    var text = '';
    for (var r = 0; r < values.length; r++) {
        for (var c = 0; c < values[r].length; c++) text += ' ' + values[r][c];
    }
    // Also catch cells where the URL is a hyperlink behind display text.
    try {
        var formulas = sheet.getRange(1, 1, Math.min(sheet.getLastRow(), 400),
            Math.max(1, sheet.getLastColumn())).getFormulas();
        for (var fr = 0; fr < formulas.length; fr++) text += ' ' + formulas[fr].join(' ');
    } catch (e) { }

    var targets = evalTargetsFromText(text);
    // Only treat it as an index if it really points at other files.
    if (!targets.length) return null;
    if (!looksLikeIndex && targets.length < 2) return null;
    return targets;
}

/** Opens a form target and returns its response table. */
function evalTableFromFormTarget(target, label) {
    if (target.kind === 'form') {
        return formResponsesFromForm(target.id, label);
    }
    // Published /forms/d/e/ ids are NOT file ids, so they cannot be opened
    // directly. openByUrl works when the deployer owns or can edit the form.
    var form = FormApp.openByUrl('https://docs.google.com/forms/d/e/' + target.id + '/viewform');
    var responses = form.getResponses();
    if (!responses.length) {
        throw httpError('\u201c' + label + '\u201d has no responses yet.', 'NO_RESPONSES');
    }
    var items = form.getItems();
    var headers = items.map(function (it) { return it.getTitle(); });
    var rows = responses.map(function (resp) {
        var byId = {};
        resp.getItemResponses().forEach(function (ir) { byId[ir.getItem().getId()] = ir.getResponse(); });
        return items.map(function (it) {
            var v = byId[it.getId()];
            if (v === null || v === undefined) return '';
            return (v instanceof Array) ? v.join(', ') : String(v);
        });
    });
    return {
        name: label,
        formTitle: String(form.getTitle() || label),
        formDescription: String(form.getDescription() || ''),
        headers: headers,
        rows: rows
    };
}

/**
 * Turns ONE Drive entry into zero or more response tables, following
 * shortcuts and link files as needed.
 * @return {Array} tables
 */
function evalTablesFromEntry(file, notes, depth) {
    depth = depth || 0;
    if (depth > 3) return [];

    var name = file.getName();
    var mime = file.getMimeType();

    // --- the real thing -----------------------------------------------------
    if (mime === MimeType.GOOGLE_FORMS) {
        return [formResponsesFromForm(file.getId(), name)];
    }
    if (mime === 'text/csv') {
        var arr = Utilities.parseCsv(file.getBlob().getDataAsString());
        return [{ name: name, headers: (arr[0] || []).map(String), rows: arr.slice(1) }];
    }
    if (mime === MimeType.GOOGLE_SHEETS) {
        // Could be response data, or an index of links.
        var index = null;
        try { index = evalLinkSheetTargets(file.getId()); } catch (e) { }
        if (index && index.length) {
            return evalTablesFromTargets(index, name, notes, depth);
        }
        return [formResponsesFromSheet(SpreadsheetApp.openById(file.getId()), name)];
    }

    // --- a Drive shortcut ---------------------------------------------------
    if (mime === EVAL_SHORTCUT_MIME) {
        var meta = evalDriveMeta(file.getId());
        var details = meta && meta.shortcutDetails;
        if (!details || !details.targetId) {
            notes.push('\u201c' + name + '\u201d is a shortcut that could not be resolved. Open it, then add the real file or its link instead.');
            return [];
        }
        var targetMime = details.targetMimeType || '';
        var kind = targetMime === MimeType.GOOGLE_FORMS ? 'form'
            : (targetMime === MimeType.GOOGLE_SHEETS ? 'sheet' : 'unknown');
        return evalTablesFromTargets([{ kind: kind, id: details.targetId, url: '' }], name, notes, depth);
    }

    // --- a link-carrying file ----------------------------------------------
    var isLinkFile = mime === MimeType.GOOGLE_DOCS ||
        mime === 'text/plain' ||
        mime === 'text/uri-list' ||
        mime === 'application/internet-shortcut' ||
        mime === 'application/octet-stream' ||
        /\.(url|webloc|txt)$/i.test(name);

    if (isLinkFile) {
        var text = '';
        try {
            text = evalTextFromFile(file, mime);
        } catch (e) {
            notes.push('\u201c' + name + '\u201d could not be read: ' + (e.message || e));
            return [];
        }
        var targets = evalTargetsFromText(text);
        if (!targets.length) {
            notes.push('\u201c' + name + '\u201d contains no Google Form or Sheet link.');
            return [];
        }
        return evalTablesFromTargets(targets, name, notes, depth);
    }

    return [];
}

/** Resolves a list of extracted targets into response tables. */
function evalTablesFromTargets(targets, sourceLabel, notes, depth) {
    var tables = [];

    for (var i = 0; i < targets.length; i++) {
        var target = targets[i];
        var label = sourceLabel;
        if (targets.length > 1) label = sourceLabel + ' [' + (i + 1) + ']';

        // Work out what an unknown id actually is.
        if (target.kind === 'unknown') {
            var meta = evalDriveMeta(target.id);
            if (!meta) {
                notes.push('\u201c' + label + '\u201d links to a file this account cannot open (' + target.id + '). Share it with the account running the script.');
                continue;
            }
            if (meta.mimeType === EVAL_SHORTCUT_MIME && meta.shortcutDetails) {
                target = {
                    kind: meta.shortcutDetails.targetMimeType === MimeType.GOOGLE_FORMS ? 'form' : 'sheet',
                    id: meta.shortcutDetails.targetId
                };
            } else if (meta.mimeType === MimeType.GOOGLE_FORMS) {
                target = { kind: 'form', id: target.id };
            } else if (meta.mimeType === MimeType.GOOGLE_SHEETS) {
                target = { kind: 'sheet', id: target.id };
            } else if (meta.mimeType === 'text/csv') {
                try {
                    var csv = Utilities.parseCsv(DriveApp.getFileById(target.id).getBlob().getDataAsString());
                    tables.push({ name: label, headers: (csv[0] || []).map(String), rows: csv.slice(1) });
                } catch (e0) {
                    notes.push(label + ': ' + (e0.message || e0));
                }
                continue;
            } else {
                notes.push('\u201c' + label + '\u201d points to an unsupported file type (' + meta.mimeType + ').');
                continue;
            }
        }

        try {
            if (target.kind === 'sheet') {
                tables.push(formResponsesFromSheet(SpreadsheetApp.openById(target.id), label));
            } else {
                tables.push(evalTableFromFormTarget(target, label));
            }
        } catch (e) {
            var msg = e && e.message ? e.message : String(e);
            if (target.kind === 'formPublished') {
                notes.push('\u201c' + label + '\u201d is a public \u201cfill-in\u201d form link, which cannot be opened for reading. ' +
                    'Use the form\u2019s EDIT link (it contains /edit), a Drive shortcut to the form, or its linked response Sheet.');
            } else {
                notes.push('\u201c' + label + '\u201d could not be read: ' + msg);
            }
        }
    }

    return tables;
}

/** True when a Drive entry is something the builder can read or follow. */
/**
 * Strips Google's " (Responses)" suffix so a form and its linked response
 * sheet collapse to the same name.
 */
function evalBaseName(name) {
    return String(name || '')
        .replace(/\s*\(responses\)\s*$/i, '')
        .replace(/\s+/g, ' ')
        .trim()
        .toUpperCase();
}

/**
 * Google auto-creates a "<Form name> (Responses)" spreadsheet next to a form.
 * It holds the SAME answers as the form, so counting both doubles every
 * student. Keep the form and drop the matching sheet.
 */
function evalDedupeEntries(entries, notes) {
    var formNames = {};
    var i, e;

    for (i = 0; i < entries.length; i++) {
        try {
            if (entries[i].file.getMimeType() === MimeType.GOOGLE_FORMS) {
                formNames[evalBaseName(entries[i].file.getName())] = true;
            }
        } catch (err) { /* unreadable entry, leave it for the main loop */ }
    }

    var kept = [], dropped = 0;
    for (i = 0; i < entries.length; i++) {
        e = entries[i];
        var isDupeSheet = false;
        try {
            var nm = e.file.getName();
            isDupeSheet = e.file.getMimeType() === MimeType.GOOGLE_SHEETS &&
                /\(responses\)\s*$/i.test(nm) &&
                formNames[evalBaseName(nm)] === true;
        } catch (err) { isDupeSheet = false; }

        if (isDupeSheet) { dropped++; continue; }
        kept.push(e);
    }

    if (dropped && notes) {
        notes.push('Ignored ' + dropped + ' \u201c(Responses)\u201d sheet' +
            (dropped === 1 ? '' : 's') + ' that duplicate their Google Form, ' +
            'so no student is counted twice.');
    }
    return kept;
}

function evalIsUsableEntry(file) {
    var mime = file.getMimeType();
    if (mime === MimeType.GOOGLE_FORMS) return true;
    if (mime === MimeType.GOOGLE_SHEETS) return true;
    if (mime === 'text/csv') return true;
    if (mime === EVAL_SHORTCUT_MIME) return true;
    if (mime === MimeType.GOOGLE_DOCS) return true;
    if (mime === 'text/plain' || mime === 'text/uri-list') return true;
    if (mime === 'application/internet-shortcut') return true;
    if (mime === 'application/octet-stream') return true;
    return /\.(url|webloc|txt)$/i.test(file.getName());
}

/**
 * Diagnostic. Run this from the editor when a link will not resolve - it
 * reports exactly what the builder sees for every entry in the folder.
 */
function testEvalLinkDetection() {
    var root = formsFolder();
    var lines = ['Folder: ' + root.getName(), ''];
    var notes = [];

    function report(folderName, file) {
        var name = file.getName();
        var mime = file.getMimeType();
        var label = (folderName ? folderName + ' / ' : '') + name;
        if (!evalIsUsableEntry(file)) {
            lines.push('SKIP  ' + label + '   [' + mime + ']  not a readable type');
            return;
        }
        var tables = [];
        try {
            tables = evalTablesFromEntry(file, notes, 0);
        } catch (e) {
            lines.push('FAIL  ' + label + '   ' + (e.message || e));
            return;
        }
        if (!tables.length) {
            lines.push('EMPTY ' + label + '   [' + mime + ']  resolved to nothing');
            return;
        }
        for (var t = 0; t < tables.length; t++) {
            var tbl = tables[t];
            var built = evalBuildRecord(tbl, false);
            if (!built.ok) {
                lines.push('WARN  ' + label + '  ->  ' + built.note);
                continue;
            }
            var r = built.record;
            lines.push('OK    ' + label + '  ->  ' + r.section +
                '  (grade ' + r.grade + ', ' + EVAL_TEMPLATES[r.templateKey].label + ', ' +
                r.students.length + ' responses)');
        }
    }

    var subs = root.getFolders();
    while (subs.hasNext()) {
        var sf = subs.next();
        if (sf.getName() === 'Generated Evaluations') continue;
        var files = sf.getFiles();
        while (files.hasNext()) report(sf.getName(), files.next());
    }
    var rootFiles = root.getFiles();
    while (rootFiles.hasNext()) report('', rootFiles.next());

    if (notes.length) {
        lines.push('', 'Notes:');
        for (var n = 0; n < notes.length; n++) lines.push('  - ' + notes[n]);
    }

    var out = lines.join('\n');
    Logger.log(out);
    return out;
}

// ---------------------------------------------------------------------------
// Folder walking
//
// Two things bite here, and both caused "0 files":
//
//   1. DriveApp.getFolders() does NOT return folder shortcuts. A shortcut to a
//      folder shows up in getFiles() with the shortcut mime type instead, so a
//      folder-of-shortcuts looks completely empty.
//   2. Files are often nested deeper than one level, e.g.
//      Forms / JHS / PASTOR / Grade 7 / <form>. Scanning only the immediate
//      children finds nothing.
//
// So: resolve folder shortcuts, and recurse.
// ---------------------------------------------------------------------------

var EVAL_MAX_DEPTH = 10;

// Google kills any web-app request at 6 minutes with no result at all. These
// caps make the scan always come back with something useful instead.
var EVAL_TIME_BUDGET_MS = 45 * 1000;
// Wall-clock ceiling for a whole "build everything" request. Google kills any
// Apps Script request at 6 minutes; stopping at 4 leaves room to save results.
var EVAL_BUILD_BUDGET_MS = 240 * 1000;
var EVAL_MAX_FOLDERS = 400;

/** Shared walk state: what we have already seen, and how much time is left. */
function evalNewBudget() {
    return { started: Date.now(), visited: {}, folders: 0, stopped: '' };
}

/** True once the walk must stop. Records why, so the UI can say so. */
function evalBudgetSpent(ctx) {
    if (ctx.stopped) return true;
    if (ctx.folders >= EVAL_MAX_FOLDERS) {
        ctx.stopped = 'Stopped after ' + EVAL_MAX_FOLDERS + ' folders.';
        return true;
    }
    if (Date.now() - ctx.started > EVAL_TIME_BUDGET_MS) {
        ctx.stopped = 'Stopped after ' + Math.round(EVAL_TIME_BUDGET_MS / 1000) + ' seconds.';
        return true;
    }
    return false;
}

/**
 * If this entry is a shortcut pointing at a folder, return that folder.
 * Results are cached per run because the same shortcut is tested more than once.
 */
var __evalShortcutFolderCache = {};

function evalFolderFromShortcut(file) {
    if (file.getMimeType() !== EVAL_SHORTCUT_MIME) return null;

    var key = file.getId();
    if (Object.prototype.hasOwnProperty.call(__evalShortcutFolderCache, key)) {
        return __evalShortcutFolderCache[key];
    }
    __evalShortcutFolderCache[key] = null;   // set before returning on any path

    var meta = evalDriveMeta(file.getId());
    var details = meta && meta.shortcutDetails;
    if (!details || !details.targetId) return null;
    if (details.targetMimeType !== 'application/vnd.google-apps.folder') return null;

    try {
        var folder = DriveApp.getFolderById(details.targetId);
        __evalShortcutFolderCache[key] = folder;
        return folder;
    } catch (e) {
        return null;
    }
}

/** Direct subfolders only. Does not list files, so it is cheap. */
function evalDirectSubFolders(folder) {
    var out = [], seen = {};
    var direct = folder.getFolders();
    while (direct.hasNext()) {
        var d = direct.next();
        if (d.getName() === 'Generated Evaluations') continue;
        if (seen[d.getId()]) continue;
        seen[d.getId()] = true;
        out.push(d);
    }
    return out;
}

/**
 * Single pass over one folder's files. Listing a folder is the expensive part,
 * so files and folder-shortcuts are gathered together rather than by listing
 * the same folder twice.
 * @return {{entries:Array, shortcutFolders:Array}}
 */
function evalScanFolderFiles(folder, pathLabel) {
    var entries = [], shortcutFolders = [];
    var files = folder.getFiles();

    while (files.hasNext()) {
        var file = files.next();

        if (file.getMimeType() === EVAL_SHORTCUT_MIME) {
            var target = evalFolderFromShortcut(file);
            if (target) {
                // A shortcut to a folder is a branch, not a readable file.
                if (target.getName() !== 'Generated Evaluations') shortcutFolders.push(target);
                continue;
            }
        }

        entries.push({ file: file, path: pathLabel });
    }

    return { entries: entries, shortcutFolders: shortcutFolders };
}

/** Every real subfolder of a folder, including ones reached via shortcut. */
function evalSubFolders(folder) {
    var out = [], seen = {};

    var direct = folder.getFolders();
    while (direct.hasNext()) {
        var d = direct.next();
        if (d.getName() === 'Generated Evaluations') continue;
        if (seen[d.getId()]) continue;
        seen[d.getId()] = true;
        out.push(d);
    }

    var files = folder.getFiles();
    while (files.hasNext()) {
        var shortcutFolder = evalFolderFromShortcut(files.next());
        if (!shortcutFolder) continue;
        if (shortcutFolder.getName() === 'Generated Evaluations') continue;
        if (seen[shortcutFolder.getId()]) continue;
        seen[shortcutFolder.getId()] = true;
        out.push(shortcutFolder);
    }

    return out;
}

/**
 * Collects every readable entry under a folder, recursing into subfolders.
 * Folder shortcuts are followed; file shortcuts are returned as-is so that
 * evalTablesFromEntry can resolve them.
 * @return {Array<{file:Object, path:string}>}
 */
function evalCollectEntries(folder, pathLabel, depth, seenFiles, out, ctx) {
    depth = depth || 0;
    seenFiles = seenFiles || {};
    out = out || [];
    ctx = ctx || evalNewBudget();

    if (depth > EVAL_MAX_DEPTH || out.length >= 800) return out;
    if (evalBudgetSpent(ctx)) return out;

    // A folder must never be walked twice. Shortcuts can point at a parent, or
    // at My Drive itself, which would otherwise loop forever.
    var folderId = folder.getId();
    if (ctx.visited[folderId]) return out;
    ctx.visited[folderId] = true;
    ctx.folders++;

    // One listing of this folder gives us both its files and its shortcut branches.
    var scan = evalScanFolderFiles(folder, pathLabel);

    for (var e = 0; e < scan.entries.length && out.length < 800; e++) {
        var entry = scan.entries[e];
        var id = entry.file.getId();
        if (seenFiles[id]) continue;
        seenFiles[id] = true;
        if (evalIsUsableEntry(entry.file)) out.push(entry);
    }

    var subs = evalDirectSubFolders(folder).concat(scan.shortcutFolders);
    for (var i = 0; i < subs.length; i++) {
        if (evalBudgetSpent(ctx)) return out;
        var sub = subs[i];
        if (ctx.visited[sub.getId()]) continue;
        var childPath = pathLabel ? pathLabel + ' / ' + sub.getName() : sub.getName();
        evalCollectEntries(sub, childPath, depth + 1, seenFiles, out, ctx);
    }

    return out;
}

/**
 * Raw folder report. Lists EVERY entry with its real mime type, so a folder
 * that appears empty can be diagnosed without guessing.
 */
function handleDiagnoseEvalFolder(session, p) {
    var root = evalFormsFolderForSet(p);
    var rows = [];
    var counts = { usable: 0, skipped: 0, folders: 0, shortcutFolders: 0, loops: 0 };
    var ctx = evalNewBudget();

    function walk(folder, pathLabel, depth) {
        if (depth > EVAL_MAX_DEPTH || rows.length >= 400) return;
        if (evalBudgetSpent(ctx)) return;

        // Never walk the same folder twice; shortcuts can form loops.
        var fid = folder.getId();
        if (ctx.visited[fid]) { counts.loops++; return; }
        ctx.visited[fid] = true;
        ctx.folders++;

        var branches = [];   // folder shortcuts found while listing, walked below
        var files = folder.getFiles();
        while (files.hasNext() && rows.length < 400) {
            var file = files.next();
            var mime = file.getMimeType();
            var target = '';

            if (mime === EVAL_SHORTCUT_MIME) {
                var meta = evalDriveMeta(file.getId());
                var details = meta && meta.shortcutDetails;
                target = details ? (details.targetMimeType || 'unknown target') : 'UNRESOLVED';
                if (details && details.targetMimeType === 'application/vnd.google-apps.folder') {
                    counts.shortcutFolders++;
                    var branch = evalFolderFromShortcut(file);
                    if (branch) branches.push(branch);
                    rows.push({
                        path: pathLabel, name: file.getName(), mime: 'shortcut -> folder',
                        usable: true, note: 'followed as a subfolder'
                    });
                    continue;
                }
            }

            var usable = evalIsUsableEntry(file);
            if (usable) counts.usable++; else counts.skipped++;
            rows.push({
                path: pathLabel,
                name: file.getName(),
                mime: mime + (target ? ' -> ' + target : ''),
                usable: usable,
                note: usable ? '' : 'not a readable type'
            });
        }

        // Reuse the listing above instead of listing this folder a second time.
        var subs = evalDirectSubFolders(folder).concat(branches);
        counts.folders += subs.length;
        for (var i = 0; i < subs.length; i++) {
            if (evalBudgetSpent(ctx)) return;
            var sub = subs[i];
            if (ctx.visited[sub.getId()]) { counts.loops++; continue; }
            walk(sub, pathLabel ? pathLabel + ' / ' + sub.getName() : sub.getName(), depth + 1);
        }
    }

    walk(root, '', 0);

    return {
        setWorkflowVersion: p && p.setId ? 1 : 0,
        setId: p && p.setId ? String(p.setId) : '',
        sourceFolderId: root.getId(),
        folderName: root.getName(),
        folderId: root.getId(),
        folderUrl: root.getUrl(),
        counts: counts,
        entries: rows,
        elapsedMs: Date.now() - ctx.started,
        stopped: ctx.stopped,
        capped: rows.length >= 400 || !!ctx.stopped
    };
}

// ---------------------------------------------------------------------------
// Run-in-the-editor diagnostics
//
// "Failed to fetch" is a browser-level error: the request never came back.
// The website cannot tell you anything useful in that case. These functions
// run directly inside the Apps Script editor, so they bypass the web app,
// the deployment, and the network completely. Whatever is really wrong shows
// up in the execution log.
//
// How to run: open the Apps Script editor, pick the function name from the
// dropdown at the top, press Run, then read the log at the bottom.
// ---------------------------------------------------------------------------

/**
 * Prints the full folder report to the log. Same work the Diagnose button
 * does, minus the web app.
 */
function testDiagnoseFolder() {
    var t0 = Date.now();
    var out = [];

    out.push('=== Folder diagnosis ===');

    var folderId = prop('FORMS_FOLDER_ID', '');
    out.push('FORMS_FOLDER_ID  : ' + (folderId || '(NOT SET)'));
    if (!folderId) {
        out.push('');
        out.push('STOP: FORMS_FOLDER_ID is not set.');
        out.push('Project Settings > Script Properties > add FORMS_FOLDER_ID = the folder id.');
        Logger.log(out.join('\n'));
        return out.join('\n');
    }

    var root;
    try {
        root = formsFolder();
        out.push('Folder name      : ' + root.getName());
        out.push('Folder URL       : ' + root.getUrl());
    } catch (e) {
        out.push('');
        out.push('STOP: cannot open that folder: ' + (e.message || e));
        out.push('Either the id is wrong, or this Google account cannot see the folder.');
        out.push('Signed in as: ' + evalWhoAmI());
        Logger.log(out.join('\n'));
        return out.join('\n');
    }

    out.push('Running as       : ' + evalWhoAmI());
    out.push('Template id      : ' + (prop('EVAL_TEMPLATE_ID', '') || '(NOT SET - Build will fail)'));
    out.push('');

    var res;
    try {
        res = handleDiagnoseEvalFolder(null);
    } catch (e) {
        out.push('The scan itself threw an error: ' + (e.message || e));
        out.push((e.stack || '').split('\n').slice(0, 5).join('\n'));
        Logger.log(out.join('\n'));
        return out.join('\n');
    }

    var c = res.counts || {};
    out.push('Readable files   : ' + (c.usable || 0));
    out.push('Skipped files    : ' + (c.skipped || 0));
    out.push('Subfolders       : ' + (c.folders || 0));
    out.push('Folder shortcuts : ' + (c.shortcutFolders || 0));
    out.push('Shortcut loops   : ' + (c.loops || 0));
    out.push('Scan time        : ' + ((res.elapsedMs || 0) / 1000).toFixed(1) + 's');
    if (res.stopped) out.push('CUT SHORT        : ' + res.stopped);
    out.push('');

    var rows = res.entries || [];
    if (!rows.length) {
        out.push('No files at all were visible inside that folder.');
        out.push('Check that the folder is shared with ' + evalWhoAmI() + '.');
    } else {
        out.push('--- entries ---');
        for (var i = 0; i < rows.length && i < 100; i++) {
            var r = rows[i];
            out.push((r.usable ? 'USE  ' : 'SKIP ') +
                (r.path ? '[' + r.path + '] ' : '[root] ') +
                r.name + '   (' + r.mime + ')');
        }
        if (rows.length > 100) out.push('... and ' + (rows.length - 100) + ' more');
    }

    out.push('');
    out.push('Total time: ' + ((Date.now() - t0) / 1000).toFixed(1) + 's');

    var text = out.join('\n');
    Logger.log(text);
    return text;
}

/** Which Google account this script actually runs as. */
function evalWhoAmI() {
    try {
        var who = Session.getEffectiveUser().getEmail();
        return who || '(unknown - no email permission)';
    } catch (e) {
        return '(unknown)';
    }
}

/**
 * Confirms the three eval actions are wired into doPost. If any say MISSING,
 * that is why the website reports an unknown action.
 */
function testEvalWiring() {
    var out = ['=== Wiring check ==='];
    var names = ['handleListEvalBatches', 'handleBuildEvalWorkbooks', 'handleDiagnoseEvalFolder'];

    var g = (typeof globalThis !== 'undefined') ? globalThis : this;
    for (var i = 0; i < names.length; i++) {
        var fn = g[names[i]];
        out.push((typeof fn === 'function' ? 'OK      ' : 'MISSING ') + names[i]);
    }

    out.push('');
    out.push('If all three say OK but the website still fails, the problem is the');
    out.push('deployment, not the code. Deploy > Manage deployments > pencil >');
    out.push('New version > Deploy. Also confirm "Who has access" is set to Anyone.');

    var text = out.join('\n');
    Logger.log(text);
    return text;
}

function evalK2WeightedMean(values,records) {
    var sum=0,count=0;
    values.forEach(function(value,i){if(value!==null && value!==undefined && !isNaN(Number(value))){var weight=(records[i].students||[]).length;sum+=Number(value)*weight;count+=weight;}});
    return count?sum/count:null;
}
function evalWriteK2ResponseCounts(ss,records,used) {
    var sheet=ss.insertSheet(evalSafeTabName('RESPONSE COUNTS',used)),out=[['GRADE & SECTION','SUBJECT','RESPONSES','SAVED BATCHES']];
    var total=0;
    records.forEach(function(record){var count=record.students.length;total+=count;out.push([record.section,record.subject,count,(record.sourceBatchIds||[]).length]);});
    out.push(['TOTAL','',total,'']);
    sheet.getRange(1,1,out.length,4).setValues(out);sheet.getRange(1,1,1,4).setFontWeight('bold');sheet.getRange(out.length,1,1,4).setFontWeight('bold');sheet.setColumnWidth(1,280);sheet.setColumnWidth(2,180);sheet.setFrozenRows(1);
}
