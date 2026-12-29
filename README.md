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
