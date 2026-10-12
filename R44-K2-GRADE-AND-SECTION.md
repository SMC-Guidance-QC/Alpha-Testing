# R44 — K2 Grade and Section response sets

## Install
Update the website files. Replace both backend/Code.gs and backend/EvalExport.gs in the existing Apps Script project, save, and deploy a New version of the same web-app deployment. Keep the same deployment URL. No template upload or settings change is needed.

## Batch entry
The fields now appear in this order: Teacher → Subject → Grade level → Section → School year.
Select Kinder, Grade 1, or Grade 2 and enter the actual section. Each new batch is for one teacher, subject, grade, and section. New paper entry defaults to the selected batch grade. Paper grades are never silently changed; mismatched grades must be corrected before saving.

Grade and section are saved with the batch, restored on opening/editing, and displayed in Saved batches and staged-paper labels.

## Reports
Per-teacher compilation still produces one combined K–2 Excel workbook and one merged Word report for the chosen teacher/year. Response sets are now grouped by grade + section + subject. Different sections remain separate even when they have the same grade and subject. Additional batches from the same class/subject are combined.

The Word report explicitly lists Grade/s & Section/s below the teacher information and labels each score-table response-set column with its grade, section, and subject. The Excel data tabs, combined SUMMARY, COMMENTS SUMMARY, and SAVED PAPERS audit sheet retain those class labels too. Per-batch result builds and answered-paper PDFs also include the recorded class information.

Existing folio paper size, table formatting, merged shortest-to-longest Word comments, and staff report access remain in place.

## Older saved batches
Existing papers, scores, comments, and links are preserved. The backend automatically appends the new Grade level and Section storage columns without moving existing columns or deleting rows.

Older batches do not have a recorded section. They are clearly labeled SECTION NOT PROVIDED and kept as separate response sets instead of guessing or merging unknown classes. Open each older batch, enter its section, save, and rebuild the teacher output. A legacy batch containing multiple grades can retain its existing paper grades while being updated; if its papers actually come from different sections, separate those papers into correctly labeled class batches before rebuilding.

## Validation
Local tests passed for section persistence, automatic/idempotent storage migration, legacy preservation, separate same-grade sections, merging additional same-class batches, report text/table labels, duplicate names across sections, expanded student columns, teacher/year dropdowns, batch editing, and browser error handling. Authentication, CSS and the live deployment URL were verified unchanged. Actual Drive generation and final Word layout still need a live check after deployment.
