# RNS Attend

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
5. Use the Worker address for all college accounts. Static GitHub Pages hosting cannot run the API. Keep the owner-only build flag off for all shared deployments. The separate owner-only preview has an additional platform sign-in and a different database.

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

Offline queuing covers an already-open unsubmitted register in the same tab. Keep the tab open and wait for sync confirmation. On a conflict, refresh and reconcile with the saved register. Signing out clears tab drafts. Use Refresh to see other users' latest changes. Password resets require an administrator. Protect administrator credentials and arrange database recovery with the hosting owner.

No external messages are sent. QR verification, file attachments, external messaging, cross-system student synchronisation and automatic backup jobs are outside this release. Never commit secrets or student records.
