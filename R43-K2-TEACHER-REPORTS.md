# R43 — K2 Paper reports per teacher

## Update
1. Replace the website files with this package (contents are directly at the ZIP root).
2. In the existing Apps Script project, replace **Code.gs** and **EvalExport.gs**, then save.
3. Deploy → Manage deployments → Edit the existing web-app deployment → New version → Deploy. Keep the same deployment URL; no config URL changes are needed.
4. Reload the website and allow its updated offline cache to refresh.
5. Keep the existing Google Sheet template and EVAL_TEMPLATE_ID. No template re-upload or new settings are required for this update.

## Workflow
1. Enter the answered papers in K2 Paper as before, selecting Kinder, Grade 1, or Grade 2 for each paper.
2. Save each completed batch. Unsaved draft papers are not included in reports.
3. Open Saved batches. The Teacher dropdown lists all teachers with saved batch records, including teachers beyond the first 300 batches.
4. Select a teacher and school year. The latest available year is selected initially; separate school years are never mixed.
5. Click **Build teacher Excel + report**.
6. Use **Download Excel** and **Download Word report** in the result area, or open the workbook/report/output folder.

## Output
- One combined K–2 workbook for the selected teacher/year, including every subject and all saved batches.
- Grade/subject data tabs, one combined SUMMARY, and COMMENTS SUMMARY grouped by grade/subject.
- SAVED PAPERS includes batch IDs, student/class numbers, original scores, and original comments for auditing.
- One merged Word report using the existing folio 8.5 × 13 report format, with merged comments sorted shortest to longest.
- Template score columns expand when a grade/subject has more papers than the original 44 slots; those papers are not dropped.
- Summary averaging follows the existing Workbooks process (averages across grade/subject groups, not student-count-weighted).
- Rebuilding replaces the same teacher/year manual-paper outputs. Other school years and ordinary Workbooks outputs are not replaced by this new workflow.

The Subject filter affects only the displayed batch list, not the teacher compilation. Every saved paper is retained, including repeated student names; accidental duplicate entries must be corrected in Saved batches before rebuilding. The current encoder collects grade level, not section, so compilation groups by the recorded grade and subject rather than inventing sections.

Existing batch Open/Edit/Delete, per-batch Results, and answered-paper PDF actions remain available. Admin/co-admin access follows the existing staff permissions. Authentication, visual styles, routine interviews, and the live backend URL are unchanged.

## Validation
Local tests cover grouping, school-year isolation, teacher-name normalization, multiple batches/subjects, large lists, expanded student capacity, report headers/widths, frontend selection and result handling, and syntax/protected-file checks. Final Drive creation and report rendering must still be verified on the deployed Apps Script service; local mocks do not replace that live check.
