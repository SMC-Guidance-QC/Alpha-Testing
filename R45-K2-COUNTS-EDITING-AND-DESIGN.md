# R45 — K2 counts, saved-batch editing, and website styling

## Install
Replace website files with this package. In the existing Apps Script project replace both Code.gs and EvalExport.gs, save, and deploy a New version of the same web-app deployment. Keep the existing URL. Reload the website for the R45 cache. No template re-upload or new configuration is needed.

## Response-count corrections
- Counts come from actual saved papers, not a stale stored count or distinct student names. Repeated names do not turn many papers into one response.
- Additional batches with the same teacher/year/grade/section/subject merge. Harmless St./Saint spelling and period differences in section labels no longer create separate response sets. Different grades, sections and subjects remain separate.
- Batch-grade versus paper-grade conflicts are rejected with a correction message rather than silently creating a stray grade group or overwriting grades.
- Every compiled paper must reconcile with the workbook response total. Student columns expand beyond the original 44 slots when needed.
- The K2 workbook SUMMARY and merged Word report now use response-count-weighted combined averages. A group with one response is not given the same weight as a group with thirty responses. Other ordinary Workbooks builds retain their existing averaging behavior.
- Report columns show n=response count. The metadata says Number of Responses. Excel also has a RESPONSE COUNTS tab and the existing SAVED PAPERS audit sheet.

## Review counts before building
Select teacher/year and click Check response counts, or Build teacher Excel + report. Review the per-class/subject counts. One-response sets are highlighted with warnings, not removed. Confirm the reviewed counts to build.

A genuine single saved response cannot be reconstructed into a larger class. If a batch label is wrong, correct it with Edit details. If papers are missing from the saved entries, enter/save those papers before rebuilding. A missing section is never guessed.

## Edit saved batches
Each Saved batches row now has Edit details and Edit papers.
- Edit details changes Teacher, Subject, Grade level, Section, and School year without uploading a replacement paper list from the browser. The backend reloads and retains the saved papers, scores, comments, student names and class numbers.
- Changing paper grades requires the explicit Apply grade to every saved paper checkbox. Section-only edits do not change paper grades or scores.
- A stale edit is rejected when the saved batch has changed since opening the dialog.
- Existing output files are not deleted by a metadata edit. Old batch PDF/result links are cleared to avoid presenting stale labels. Rebuild teacher Excel/report and PDF afterward.
- Edit papers opens the existing encoder for individual-paper edits, additions, or removals.

## Design
The new selects, inputs, buttons, tables, dialogs, focus states and mobile layout use the site's existing theme colors, borders, typography and spacing. Styling changes are scoped to K2. Other website CSS, authentication and the live backend URL remain unchanged.

## Validation and limits
Local tests cover saved-paper counts, repeated names, section-label variants, merging multiple batches, 30-versus-1 weighting in both Word and Excel, expanded template capacity, single-response warnings, metadata preservation, grade correction confirmation, storage migration, stale edits, dropdowns, browser interactions, mobile overflow and styling. JavaScript/Apps Script syntax, protected authentication content, config URL, and ZIP integrity were checked.

The reported one-response section cannot be conclusively diagnosed without the affected workbook or saved data. This update corrects demonstrable count/weighting defects and makes actual source counts visible. Actual Google Drive output generation and final Word rendering still require a live check after deployment. If the reviewed saved count is incorrect, use the audit entries to identify the mislabeled/missing batch, or provide the affected workbook for inspection.
