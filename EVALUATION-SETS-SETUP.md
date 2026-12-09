# Evaluation sets: folder links and deployment

The Teachers Evaluation tab opens a set picker. Create a set with a name and the Google Drive folder containing the teacher folders and response files. Select a set, then open **Online evaluation workbooks**. The teacher list, preview, diagnosis, builds and generated-file list use that set's folder. Give each set its own folder. Builds save to `Generated Evaluations` inside that folder; rebuilding can replace earlier generated files.

Existing evaluation sets are preserved. Use **Folder link** in the picker to connect a folder to an existing set. Sets created only in the previous browser-local popup appear in that same browser and can be migrated by adding a folder; this does not delete their former files. Changing a folder link does not move existing files.

## Deploy

1. In the existing Apps Script project, replace the contents of **both** `Code.gs` and `EvalExport.gs` with the corresponding files from this package. Keep the existing script properties, templates and spreadsheet. Do not create a new deployment URL unless you also update the website configuration.
2. Select **Deploy → Manage deployments → Edit**, choose **New version**, and deploy. Approve any authorization requests. The Google account that runs the web app needs access to each linked Drive folder, including permission to create and edit output files.
3. Publish the website files and refresh the site. Sign in as staff, create or connect two sets with different Drive folders, then use **Preview** in each set to verify the teacher lists and sources before building. Preview does not create workbooks.

The folder selection applies to **Online evaluation workbooks**. The Kinder–Grade 2 paper encoder retains its existing shared storage and is not separated by set. No live Google Drive or Apps Script deployment was tested in this package.

## Original processing and troubleshooting

The original workbook engine is retained: it traverses teacher folders and supported shortcuts/link files, reads responses directly from Google Forms (or reads response Sheets and CSVs), identifies teacher, subject and grade/section, and copies the configured Google Sheet template to produce the workbook. It does not create a Google Forms-linked response Sheet. Forms must contain responses, and the account running Apps Script must be able to open each form and any shortcut targets as well as the template. A public fill-in link is not enough to read responses; use an edit link, a Drive shortcut, or the response Sheet.

If the selected folder is not confirmed, processing is disabled. Replace both backend files and deploy a **new version** of the existing web app; publishing the website alone does not update Apps Script. After changing access, use **Refresh folder**, then **Preview**. If preview finds no results, use **Diagnose** and check its notes.

Verification in this package used simulated Forms and Drive objects; no actual Google account, deployed Apps Script, or production files were accessed.

## EvalSets header compatibility

This version supports existing `EvalSets` sheets with `id`, `name`, `formsFolderId`, `templateId`, `outputFolderId`, `levelFilter`, `description`, `createdAt`, and `updatedAt` columns. A folder URL or folder ID in `formsFolderId` is read as the set's source. New folder selections are stored as IDs there; existing unrelated columns and rows are not rearranged or overwritten. Any existing placeholder such as `PASTE_YOUR_...` needs a real folder link through the popup. A previous version may have placed a creation date in `templateId`; this update leaves that cell untouched. The online workbook engine continues to use its existing `EVAL_TEMPLATE_ID` script property.

## Manage sets

In the set picker, **Edit** changes the name or folder link. Folder changes do not move existing files. Renaming does not change the labels on previously saved K2 paper batches, which may still refer to the old name. **Remove** moves a set to **View removed sets**; it does not delete the Drive folder, forms, generated files, or paper batches. Restore a removed set from that list. A set saved only on this browser by the earlier local-only picker is removed from that browser and cannot be restored from the shared removed-set list.

Deploy the updated `backend/Code.gs` as a new version of the existing Apps Script web app and publish the updated website. The first time a set is removed, the backend adds an `archivedAt` column to the `EvalSets` sheet if needed, without rearranging existing columns. If a restored set's name or folder is already used by an active set, resolve the conflict before restoring it.
