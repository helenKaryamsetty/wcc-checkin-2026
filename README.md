# Women's Christmas Carnival — check-in desk

Mobile check-in for the existing registration application. The QR contains the unique `WCC-XXXXXX` registration code, not a name or phone number. Each registration is checked in independently.

## Set up the database

1. In the **same Supabase project used by the registration app**, back up the database and run `supabase/checkin.sql` in the SQL Editor. It uses the existing `registrations` table and does not change the registration function or its RLS policies.
2. `src/environments/environment.ts` uses the registration app's Supabase URL and **public publishable key**. Update these only if using a different project. Never put a secret or service-role key in the app.

**Public access:** No sign-in is required. Anyone with the project URL and publishable key can search names, phone numbers and ticket codes, and can check in registrations, even without using this app. A hidden app link does not prevent this. Keep direct table access and RLS policies restricted; audit existing policies and grants in the live project. Re-run the SQL if an earlier staff-only version was installed; the old staff table, if present, is left untouched and unused.

The check-in function performs a conditional update in the database. Concurrent requests for the same code serialize on the registration row: only one changes it, and the others return the saved check-in time. If a network response is lost, scan again to confirm the saved state. Legacy records that were marked checked-in without a timestamp are shown with the time unavailable.

## Run and use

Run `npm install`, then `npm start` for local development or `npm run build` for production. Deploy over **HTTPS**: phone browsers require a secure context and camera permission. Each desk opens the camera and scans a ticket. After the result, select **Scan next guest**; the camera restarts without refreshing the page.

Manual search requires at least three characters of a name, phone or ticket code and returns up to 20 results. Select the matching registration code, especially when people share a name or phone. An internet connection is required; the app does not queue offline check-ins. If the camera is denied or unavailable, use manual search.

Run `npm test -- --watch=false --browsers=ChromeHeadless` for unit tests. Before the event, test HTTPS camera access on the actual desk phones, invalid tickets, duplicate scans from two devices, and manual search against a non-production test project with the same schema.
