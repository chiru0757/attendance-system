# RNS Attend 3.0

Attendance management for RNS First Grade College. The server runs as a Cloudflare Worker with a D1 database. The browser client uses standard JavaScript. No production dependencies or sample accounts are bundled.

## Try it locally

Use Node.js 24 or newer. Run these commands from the rns-attend directory.

```sh
npm test
npm run dev
```

Open http://127.0.0.1:4173 and use the setup key `local-preview` to create an administrator. The local database resides in memory and resets when the process exits. Never expose this development server to the internet.

## Deploy on Cloudflare Workers

1. From this folder, run `npx wrangler login` and `npx wrangler d1 create rns-attend`.
2. Copy the resulting database ID into wrangler.toml in place of REPLACE_WITH_D1_ID.
3. Run `npm test` and `npx wrangler deploy`. The first setup stays locked until a key is configured.
4. Run `npx wrangler secret put SETUP_KEY`. Supply a long, random, private value at the prompt. Open the HTTPS Worker address, enter the same setup key, and create the first administrator. Remove the key with `npx wrangler secret delete SETUP_KEY` after signing in.
5. Use the Worker address for all college accounts. Static GitHub Pages hosting cannot run the API. The hosted site and any independent deployment use separate databases. A setup key is always required for a new database.

## Configure the college

- In Settings add a section including year, semester and course, for example 2026–27 VI BCA A. Add subjects, then create faculty accounts and assign sections. An HOD may manage several sections.
- Add students individually or paste register number and full name from a two-column spreadsheet in Students → Import CSV. File import supports simple UTF-8 CSV and tabs. Register numbers must be unique. Check the roster before scheduling.
- Link each student or parent account to one student. Share initial credentials privately. Use the name button to change a password. Each account has one active eight-hour session. The administrator can reset other passwords and disable accounts.
- Add holidays before scheduling. Schedule one class or repeat weekly through an end date. Selecting a subset makes a lab batch. Each section has one register per day and period. Use Manage on an open register for a substitute or cancellation.
- Teachers mark their assigned periods, save drafts, then confirm submission. The default is present. An administrator or assigned HOD can correct a submitted period with a reason or approve a requested change.
- Only submitted periods count. Present, late and on duty count toward attendance. Absent and leave count as missed. Change the minimum in Settings. Student eligibility is a projection, subject to college policy.
- Monthly calendar, date range, subject filters and shortage views use the same register. CSV and Excel XML export the underlying marks for the selected range. Use Print / PDF to save the visible report. For a single semester select the corresponding section and dates.
- Promotion affects future roster creation. Existing scheduled periods retain their original roster. Cancel and recreate affected unsubmitted periods after a roster change.

## Operating limits

Use test records for acceptance testing. The local tests use SQLite with a D1 adapter. Verify first login, backups, restore, staff permissions and performance on the deployed database before enrolling real students. The service loads visible periods together. Review pagination and database limits before long-term college-wide use. The admin activity panel shows the latest 200 events.

Offline queuing covers an already-open unsubmitted register in the same tab. Keep the tab open and wait for sync confirmation. On a conflict, refresh and reconcile with the saved register. Signing out clears tab drafts. The dashboard checks for changes every 15 seconds when idle. Use Refresh for an immediate update. Protect administrator credentials and arrange database recovery with the hosting owner.

## Version 3 workflows

- Settings → Academic year assigns a year to newly scheduled classes. Use the year filter to view older registers. Pre-upgrade periods are listed under Earlier. Set the register deadline in hours from the scheduled IST start. Zero disables it. Class teacher assignments appear on the faculty dashboard.
- Schedule up to three sections with a common teacher and period in one action. The individual registers remain separate. An assigned faculty member must review each register.
- Settings → Bulk accounts creates student usernames from register numbers and downloads one-time activation codes. Deliver each code individually. The recipient chooses Activate account or reset password. Existing users can generate their own recovery code using Account → Recovery code. Keep this code private.
- Open a current register and select Class QR. The code rotates every 30 seconds and expires after at most 45 seconds. Students use Scan QR in their signed-in portal. Review scans updates the editable list. A shared code alone cannot prove physical presence. Scan ID supports barcodes encoding the register number. Camera support depends on the device. Manual entry is available.
- Students can attach an image to a request for a submitted period. Only the requester and the authorised managers can review that attachment. Follow college retention and consent rules before accepting medical information.
- Reports includes a workload table, absentee export, subject eligibility review, printable notices and user-initiated email and WhatsApp drafts. Nothing is sent automatically. Review the recipient before sending. The attendance forecast assumes every scheduled period takes place.
- In the discipline staff portal, export the cases CSV. Use Settings → Discipline import to update matching register numbers, then select a student's name. Administrators and assigned HODs can view the imported summary. Missing IDs are skipped and old summaries for omitted IDs are retained. This is a manual snapshot. It does not write to the discipline database.
- Before a college or register update or deletion, a database trigger records the previous version in the same D1 database. Settings → Backup history lets the admin download previous records. Download records exports academic records, discipline summaries, account metadata and history. Passwords, photos and evidence files are excluded. Keep exports private. Configure independent database backups and test recovery before production use.

## Android

The website includes an installable web manifest. The Android folder contains a Java launcher using AndroidX Custom Tabs for both portals. Build with JDK 17, Gradle 8.9 and SDK 35 using gradle :app:assembleDebug in android. Change PORTAL in MainActivity.java when running an independent deployment. No signing credentials are included. The launcher uses the browser for authentication, camera access, file selection and downloads.

## Attribution

The crest is from the college discipline portal in chiru0757/discipline-management. The bundled QR encoder and licence terms are in qr.js and NOTICE.txt.
