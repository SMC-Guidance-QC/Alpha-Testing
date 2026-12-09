# Profiles and directory

In the account menu, open My Profile. Users can choose an animated animal, upload a profile photo and cover, edit details, and save. Images are resized and compressed; uploads support JPG, PNG and WebP up to 8 MB each before compression. Animation respects the website preference and the device's reduced-motion setting.

The Other users tab lists other current accounts. Any signed-in user can view a profile's display name, profile role/title, avatar and cover. Personal notes, email addresses, usernames and account credentials are not returned by the directory. The underlying Profiles sheet remains visible to people with access to the workbook; communicate the directory visibility change to users before publishing.

Deploy the updated website and the updated Apps Script `backend/Code.gs` together. In Apps Script, back up the current project, replace Code.gs with this version and deploy a new version of the existing web app. Keep the remaining backend files and Script Properties unchanged. Test with a copy of the workbook and multiple test accounts before updating production.

The backend adds a `cover` column at the end of an existing Profiles sheet when absent, preserving existing columns and data. If a required original Profiles header is missing, restore it before retrying. Profile edits are saved only after choosing Save profile; a failed save remains unsaved. No new Apps Script permission is required.

The new-features tour appears once per account on each device after sign-in. It can be skipped and replayed from Settings. Its seen state is stored on the device.
