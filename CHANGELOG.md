# CleanCampus v1.1.0

- Administrators can search accounts and review activity, report counts and feedback totals.
- Staff can reply to feedback in CleanCampus. Authors and administrators can delete feedback threads.
- Members can delete their own open reports. Only administrators can delete cleaned reports. The cleaned status is final.
- The Awareness tab now includes six practical tips and a reporting shortcut. The login page and dashboard feature the SRKR watermark.

## Installation and upgrade

Extract the ZIP and run `npm start` with Node.js 24 or newer. Open http://127.0.0.1:3000.

When upgrading, stop the old server and back up your data directory. Keep the existing data directory in the project folder or set DATA_DIR to its location. Startup adds reply and activity tables automatically. Earlier reports and feedback appear in the activity log. Sign-in and status change history starts with this upgrade. Existing resolved reports appear as Cleaned.

# CleanCampus v1.0.0

First full-stack release. Members can register, submit waste reports with photos, track cleanup progress, and send feedback. Staff can review reports, update statuses, and read feedback. Resolved reports count toward the leaderboard.

## Getting started

Extract the ZIP, open the project folder in a terminal, and run `npm start` with Node.js 24 or newer. Visit http://127.0.0.1:3000. SQLite storage is created automatically.

Accounts from the browser-only prototype do not migrate. Register again with a fresh password. Follow the README to grant staff access and review the deployment guidance before exposing the app publicly.
