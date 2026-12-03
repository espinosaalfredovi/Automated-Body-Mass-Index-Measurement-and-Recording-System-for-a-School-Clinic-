# API documentation

I built the development API to share the dashboard's origin at `http://localhost:3000/api/`; ESP32 #1 uses the same primary device routes. Use this reference to see what each endpoint expects and how my two backends differ. JSON errors include `success: false` and a human-readable `message`.

## Authentication

- `POST /auth/login` — JSON `{ "username": "...", "password": "..." }`. The development server accepts bcrypt or PBKDF2-SHA256 hashes and requires an active CSV account with a `staff`, `doctor`, `admin`, or `superadmin` role. ESP32 #1 accepts only `pbkdf2_sha256$120000$<32 hex salt>$<64 hex key>`; staff/doctor/admin accounts come from CSV and the firmware-configured superadmin does not. Success sets an HTTP-only, same-site session cookie and returns the user profile without credential fields.
- `GET /auth/session` — returns `{ "authenticated": true, "user": { ... } }` or `{ "authenticated": false }`.
- `POST /auth/logout` — expires the session cookie.

I require an authenticated clinic account for dashboard, student, measurement, device-status, user-management, heartbeat, lookup, and completed-measurement routes. User-management routes require a `superadmin` session; research/doctor-assessment routes require an `admin`, `doctor`, or `superadmin` role. Students do not have accounts. ESP32 #1 protects its firmware-configured superadmin; the Node.js server manages accounts in its local `users.csv`. The sensor firmware sends readings over UART, and the authenticated dashboard pairs those readings with the selected student. ESP32 #1 checks the submitted sequences against recent UART history and calculates the saved averages itself. I use unencrypted HTTP on the ESP32, so keep it to isolated testing.

- `GET /activity-logs` — returns recent log entries from the existing `logs.csv` columns. Requires a `superadmin` session and returns `403 Forbidden` for all other requests. The ESP32 returns up to 100 newest records. New development and ESP32 log details store actor/target metadata inside the existing `details` field; the CSV schema is unchanged. The ESP32 writes UTC timestamps only when its system clock is set; otherwise the date is blank rather than fabricated.

## User management

Both backends implement these routes. Every route requires an authenticated `superadmin` session.

- `GET /users` — returns account IDs, usernames, names, roles, and statuses; password hashes are never returned. ESP32 #1 also lists its firmware-configured superadmin as protected.
- `POST /users` — creates an account using `username`, `fullName`, `password`, `role`, and ISO 8601 `createdAt`. Usernames are 3–32 lowercase letters, digits, `.`, `_`, or `-`; passwords must be 12–128 UTF-8 bytes; roles are `staff`, `doctor`, `admin`, or `superadmin`. New passwords use the shared PBKDF2-SHA256 format. Each backend supports up to 100 CSV accounts.
- `PUT /users` — updates `id`, `fullName`, `role`, and `status` (`active` or `disabled`). An optional non-empty `password` changes the password; leave it empty to retain the current password. Supported roles are `staff`, `doctor`, `admin`, and `superadmin`.
- `DELETE /users?id=...` — disables the account rather than deleting its CSV row. The firmware-configured superadmin cannot be modified or disabled here.

Account changes are persisted to the backend's existing `users.csv`; password hashes are never returned. Changing or disabling an account revokes its active browser sessions.

## Dashboard and student records

- `GET /dashboard/stats?today=YYYY-MM-DD` — returns total students and measurements, the requested date's measurement count, averages, pending count, and seven daily activity totals. The dashboard supplies its local client's current UTC date because the ESP32 access point has no real-time clock.
- `GET /students` — returns an array of student records.
- `GET /students/{studentId}` — returns one student record.
- `POST /students` — accepts `studentId`, `qrCodeId`, `firstName`, `middleName`, `lastName`, `gradeLevel`, `section`, `dateOfBirth`, `age`, `sex`, and `registrationDate`. Student ID and QR code must be unique and contain 1–64 letters, digits, `.`, `_`, or `-`. Names are limited to 80 UTF-8 bytes, grade to 16, section to 40, age to 5–25, and optional dates must be valid `YYYY-MM-DD` dates. The table supports up to 1,000 students.
- `PUT /students/{studentId}` — updates the profile without changing its ID.
- `DELETE /students/{studentId}` — deletes only if there is no measurement history.

## Measurements

- `GET /measurements` — returns measurement records. Optional query parameters: `studentId`, `dateFrom`, `dateTo`, `limit` (1–100), and `offset` (0–5000, used with `limit`). Without `offset`, requests return the latest `limit` records (10 by default), except a `studentId` filter without `limit`, which returns that student's full history. With `offset`, records are returned oldest-first from the requested position. The frontend fetches full lists in bounded 100-record pages.
- `POST /measurements` — requires `studentId`, five-item `weightValues` and `heightValues` arrays, corresponding consecutive `weightSequences` and `heightSequences` arrays, a UTC ISO 8601 `timestamp` ending in `Z`, a client-generated `requestId` in the `MEAS-...` format, and optional `source` (up to 32 UTF-8 bytes). The ESP32 verifies the sequences and stability against its recent UART samples and calculates the stored averages; it does not trust client-supplied averages. A repeated request ID for the same student returns the original saved measurement without appending a row; reusing it for another student returns `409`. The browser retains the exact request payload after an ambiguous failure so that retry is idempotent. The local Node.js development backend validates the submitted values and sequence shape but has no UART connection and cannot verify physical sensor origin. Both backends calculate BMI and preserve the existing CSV schema and 5,000-record limit.
- `POST /measurement/completed` — legacy alias for measurement creation. It requires an authenticated clinic session, the same five-reading confirmation fields, and a valid `requestId`; direct weight/height-only writes are rejected.
- `GET /student/lookup?qr_code_id=...` and `GET /event/qr_scan?qr_code_id=...` — authenticated legacy student lookup routes.
- `GET /device/heartbeat?device_id=ESP32_2` — authenticated legacy status query. ESP32 #1 reports the last UART-observed sensor-board heartbeat and does not refresh it because of the HTTP request. The Node.js development server returns `503` because it has no UART and cannot verify hardware.

## Research and devices

- `GET /research/accuracy` and `POST /research/evaluations` — admin/doctor/superadmin accuracy records. Both the student and measurement IDs must exist; both backends calculate accuracy values and support up to 5,000 records.
- `GET /devices/status` — reports ESP32 #1 access-point/storage state and ESP32 #2's last received heartbeat. It includes the configured five-reading count and weight/height tolerances. The `sensors` object reports independent `hx711` and `tof` status, initialization, current availability, latest value, sensor-uptime `readingAtMs`, `readingSequence`, age since last successful communication, and an error when applicable. A component becomes `TIMEOUT` when telemetry or communication is stale. `loadCell`, `qrScanner`, `tft`, and `touchscreen` are reported `NOT_DETECTED` until a verifiable connection method and, where needed, confirmed hardware configuration are available. The current HX711 telemetry cannot independently verify the load-cell bridge. The dashboard rejects duplicate, skipped, invalid, and unstable samples. ESP32 #1 independently checks submitted windows against recent UART samples and consumes their sequence ranges after saving, requiring five new readings from each sensor for the next measurement. These high-water marks are held in RAM and reset on restart or observed sensor-counter reset. Raw samples and confirmation points are not persisted to CSV.

## Storage and privacy

CSV fields are quoted when needed. The development server writes to `backend/data/`; ESP32 #1 reads and writes the corresponding files on its SD card. ESP32 #1 initializes missing and zero-byte CSVs with headers without replacing non-empty files, and reports malformed non-empty data instead of resetting it. ESP32 #1 streams large CSV-backed responses; the development server returns bounded JSON responses. Responses do not include password hashes. The local development server binds to loopback; ESP32 browser sessions are held in memory and HTTP is unencrypted, so the firmware is not production-ready.
