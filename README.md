# CleanCampus

Use Node.js 24 or newer with npm. Tested on Node 26.7. No external runtime packages are needed.

Run `npm start` in the project folder and visit http://127.0.0.1:3000. Opening waste.html directly will not connect to the API. Choose Create an account. Usernames are visible to signed-in users on the leaderboard. Old browser-only accounts are not imported. Use a fresh password.

## Staff access

Register your staff account in the app first. Verify you control the account before promoting it. From the project folder in another terminal, replace campus_staff with your username and run

    npm run promote -- campus_staff

Refresh the browser. Staff see every report and photo, can update statuses and can read the feedback inbox including contact details. Members see their own reports. Only currently resolved reports count toward the top ten. Refresh Reports to fetch changes made by other users.

## Operations

- Run `npm test` for an isolated HTTP integration test using a temporary database.
- The app creates data/campus.sqlite on startup. It contains private data including photos. Stop the server before copying the database for backup. Keep backups private.
- Set PORT to change the port or DATA_DIR to change the storage directory. Use the same DATA_DIR when promoting accounts.
- Sessions expire after 24 hours. Authentication attempts are limited to 20 per minute per connecting IP.
- This is a local application. Before campus-wide deployment, configure HTTPS and SECURE_COOKIE=1, restrict registration to campus users, configure per-client throttling at the proxy, and set storage quotas and retention rules. Uploads are size and signature checked only. Add full image decoding and metadata stripping before broader deployment.

## Accounts and feedback replies

Administrators can open Accounts to see all usernames and roles. In Inbox, enter a reply beneath a submission and choose Send reply. Replies stay in CleanCampus and are visible to staff and the submitting account. No email is sent. Members can open My feedback and choose Refresh to check for replies. Existing databases gain a replies table automatically on server startup.

## Deletion and account history

The author or an administrator can confirm deletion of a feedback thread, including all replies. Activity records keep the action, username, thread number and time without the message or contact details. Account totals reflect remaining submissions.

Administrators can search Accounts, choose View activity for one account, or browse all activity. Refresh updates summaries and history. Times in Accounts use the browser's local timezone. On upgrade, earlier submissions and replies are imported once. Registration, sign-in, explicit logout, promotion, status changes and deletion history begin with this update. The latest action does not indicate whether someone is online.

## Report lifecycle

Members can delete their own submitted or in-progress reports. Administrators can delete any report, including cleaned reports. Deletion removes the photo and report, retains an activity entry, and retires the report number. Only administrators can mark a report Cleaned. Confirming locks the status permanently. Deleting a cleaned report removes its leaderboard credit. Existing Resolved reports use the same final state and continue to count toward the leaderboard.

## Public deployment

Run the included Dockerfile behind an HTTPS proxy. Mount a writable persistent volume at /data before accepting registrations. Run a single replica with this SQLite database. The service listens on the platform PORT and uses secure session cookies. Local development still listens on loopback by default.

The image excludes local accounts, photos and credentials. For a fresh deployment, register your own account at the public URL and verify it before running the promotion command inside the deployed service. Never grant administrator access based solely on a matching local username.

## GitHub Pages and availability

The [public site](https://sankarjuturi.github.io/waste/) is served from `docs/` on main. Its report builder shares or copies text locally. The full app handles accounts and submissions separately.

The page reads `docs/backend.json` every 30 seconds. With `{"origin":null}`, it displays **Server down**. For an authorized deployment, use the trusted HTTPS origin without a path or trailing slash. The page checks `/api/health` without credentials and shows **Open CleanCampus** on success. Remove the origin before retiring a host. Forks using another Pages domain must update the health endpoint's allowed origin in server.js.
