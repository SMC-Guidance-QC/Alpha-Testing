# Student teacher-evaluation portal

The portal creates a separate student-facing link for each active evaluation set. Administrators and co-administrators manage assignments from **Teachers Evaluation → select a set → Student evaluation links**. The previous standalone `teacher-eval-links.html` is browser-local and is not connected to this feature; links entered there must be added again in the new tool.

## Install and deploy

1. Back up the existing spreadsheet and Apps Script project. Test the changes in a non-production copy first.
2. In the existing Apps Script project, update `Code.gs` with `backend/Code.gs` from this package, and add a new Apps Script file named `StudentPortal` with the contents of `backend/StudentPortal.gs`. Keep the existing `EvalExport.gs`, project settings, script properties, and spreadsheet. Never replace or expose script secrets.
3. Deploy a **new version of the existing web app**. Keep `js/config.js` pointing to the intended web-app `/exec` URL. The current setup uses the deploying account and allows anonymous web-app access; the student portal needs anonymous access to its read-only actions, while all assignment changes and sharing controls require an authenticated admin or co-admin.
4. Publish the website files, including `student-evaluation.html`, `js/student-portal.js`, `js/student-portal-admin.js`, and both new CSS files, at the same website location as `index.html`. Deploy over HTTPS. A link cannot work until both the site and backend are deployed.
5. Sign in as an administrator, open **Teachers Evaluation**, select an existing set, then choose **Student evaluation links**. Enter the teacher name, grade, exact section name, starting and ending class numbers, and published Google Forms responder link. Repeat for each assignment. Number ranges are inclusive and can contain at most 500 numbers. Overlapping ranges for the same teacher, grade and section are rejected; different teachers can overlap. Use separate rows for different sections and different links or ranges.
6. Choose **Enable student link**, then copy and share the displayed link. Each set has its own link. Disabling a link immediately makes it unusable; enabling it again generates a different link. Archiving an evaluation set makes its student link unavailable while it is archived; restoring the set makes an enabled link active again. To invalidate it permanently, disable it and then re-enable it to issue a fresh link.
7. With a real student account and device, open the link and check a class number in each range and section, including matching multiple teachers. Submit test responses in the actual Google Forms. Confirm that they arrive in the correct Forms and linked response sheets, and check the existing workbook-processing workflow separately.

The backend creates **StudentEvalLinks** and **StudentEvalPortals** sheets with headers on the first admin write. If these sheets already exist, they must contain the exact column headers listed in `backend/StudentPortal.gs`. The backend refuses to write when required headers are missing. Do not store student names or form responses in these sheets.

## Student experience and limitations

Students pick the grade, section and one individual class number. They can open each matching teacher form inside the page and use **Next teacher** after checking that they pressed Submit. Google Forms controls sign-in, permissions, questions, submission and storage; the portal cannot inspect the iframe or verify a submission. The checkbox is only a student confirmation, not proof of completion. Progress is not saved if the page is refreshed.

Publish each Google Form and use a responder link, not an editor link. Make sure the intended students have permission and that school Google account settings permit the form to be displayed. If an embed or Google sign-in does not work, students can use the provided **Open in a new tab** link. A Form can still require sign-in or prevent access because of its own settings. Test both full `docs.google.com/forms/.../viewform` and `forms.gle` short links with real student accounts; where a short link does not embed, use the long responder link.

## Privacy and safety

The student link does not require website login and is a bearer link, not identity verification. Anyone who receives it can choose another listed grade, section or number and open its teacher forms. Section labels, class-number options and matching teacher names and responder links are visible to link holders. Do not treat the link or class number as confidential or as access control. Set the Forms' own responder permissions, sign-in, duplicate-response and privacy settings as appropriate, and review them with the school's privacy/security lead before use. No roster, student names, responses, or admin controls are exposed by the student portal APIs. The backend blocks student requests during site maintenance. The new feature does not turn on the separate general-purpose page-sharing feature.

No production site, real Google Form, spreadsheet, or Apps Script deployment was accessed during development. Automated checks used simulated Apps Script storage and mock embedded forms; an administrator must deploy and complete the live checks above.
