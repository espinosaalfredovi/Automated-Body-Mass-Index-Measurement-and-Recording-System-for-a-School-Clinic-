# My Final Project Audit Report

**Project:** RTS-Clinic school clinic BMI system  
**Audit scope:** Reorganized workspace, firmware, development server, frontend, SD deployment files, and documentation.

I wrote this as a source-level audit so you can see what I reviewed, what I changed, and what still needs testing. This is a historical snapshot from before I moved the app folders and initialized Git. The current dashboard source is in `frontend/`; the Node.js development server and local CSV data are in `backend/`. Older `main/` paths below describe the layout at the time of this audit.

## Status summary

- **PASS** — I reviewed the source and confirmed the intended offline architecture: ESP32 #1 AP/API/SD host, ESP32 #2 UART sensor unit, and same-origin local frontend.
- **FIXED** — I changed startup so missing and zero-byte CSV files receive headers without overwriting non-empty files.
- **FIXED** — I made measurement creation require an idempotency request ID. Repeating the same ID for the same student returns the original record; reusing it for another student is rejected. The CSV schema remains unchanged.
- **FIXED** — I updated browser retries to retain the original measurement payload and warn users not to abandon a save whose outcome is uncertain.
- **FIXED** — I removed the sidebar's unverified green database indicator; the actual SD status remains on the Devices page.
- **WARNING** — I use unencrypted HTTP, so do not use real student or health data.
- **NOT TESTED** — I could not run Node tests, Arduino compilation/upload, runtime API integration, or physical hardware tests; the required tools and boards were unavailable.
- **PASS** — No additional source-level failure was reproduced; this does not imply runtime success.

## Architecture and inspected behavior

- In my design, ESP32 #1 creates `SCHOOL-CLINIC` at `192.168.4.1`, serves the frontend/API, and stores CSV data on microSD.
- ESP32 #2 reads HX711 and VL53L1X data and reports per-sensor readings/status over UART.
- The frontend uses local resources and has no runtime cloud, CDN, or external server dependency.
- The dashboard confirms five consecutive readings per sensor, checks configured 1 kg / 1 cm spreads, and relies on ESP32 #1 to validate live UART history and calculate stored averages.
- Confirmation points are dashboard-only (25 per paired stable reading, plus 25 after save) and are not sensor values or CSV fields.
- At the time of this audit, I had reorganized the project into `main/`, `firmware/`, `sd_card_deployment/`, `documentation/`, `tools/`, and `tests/`. I preserved local CSV records under `main/data/`; treat them as sensitive.

## Defects fixed in this audit

1. `initializeCSVFiles()` previously tested only whether each CSV path existed. A zero-byte file therefore remained unusable. Startup now writes a header to missing or empty files and preserves every non-empty file.
2. Measurement POSTs previously generated a new row for every retry. The browser now sends a stable request ID and retains the exact payload after ambiguous failures. Both firmware and the development API return the existing measurement for a repeated ID belonging to the same student, and return `409` if the ID is reused for another student. Firmware also rejects sample windows already consumed during the current sensor sequence session.
3. The application shell previously showed a permanently green dot next to “CSV database,” regardless of actual card status. The indicator is now neutral; device status is reported separately.

## Files changed in this follow-up

- `firmware/esp32_server/csv_database.h`
- `firmware/esp32_server/web_server.h`
- `main/development/server.js`
- `main/frontend/js/api.js`
- `main/frontend/js/measurement.js`
- `main/frontend/css/style.css`
- `sd_card_deployment/web/js/api.js`
- `sd_card_deployment/web/js/measurement.js`
- `sd_card_deployment/web/css/style.css`
- `README.md`
- `documentation/DEPLOYMENT_GUIDE.md`
- `documentation/api_documentation.md`
- `documentation/FINAL_AUDIT_REPORT.md`

No files were added or deleted in this follow-up. Earlier project moves/removals are documented in `CLEANUP_REPORT.md`. The local credentials file and student/clinic data were not modified.

## Compatibility, hardware, and security findings

- **PASS (source review)** — Main firmware uses ESP32 Arduino core `WiFi`, `WebServer`, `SPI`, and `SD`; sensor firmware depends on HX711 by bogde and VL53L1X by Pololu. Browser assets are local. `bcryptjs` is a development-server-only dependency, not an ESP32/runtime dependency.

- **WARNING** — Arduino ESP32 core version, compiler compatibility, memory use, and board-option behavior were not confirmed by an actual build. The project targets **ESP32S3 Dev Module**; for the documented main module select **16MB Flash** and **OPI PSRAM**, with other options as described in `DEPLOYMENT_GUIDE.md`. Match carrier-board settings and core labels exactly.
- **WARNING** — Existing GPIO defaults are not validated against the specific carrier schematics. Confirm SD SPI, UART, HX711, and I2C wiring, power, and logic levels before use.
- **WARNING** — `HX711_SCALE_FACTOR` and `TOF_SENSOR_TO_FLOOR_CM` require calibration against the real platform and mounting geometry.
- **WARNING** — Saved BMI categories use fixed thresholds; pediatric interpretation requires age- and sex-specific clinical references. The dashboard note correctly describes BMI as screening, not diagnosis.
- **NOT TESTED** — HX711/load-cell measurement integrity, VL53L1X accuracy, SD persistence/recovery, UART reliability, Wi-Fi AP behavior, restart recovery, and watchdog/memory behavior need bench tests.
- **NOT IMPLEMENTED / WARNING** — QR scanner model/protocol and TFT/touch controller/pinout remain unknown. No pin assignments or device drivers were invented; the dashboard must not report them as connected.
- **WARNING** — HX711 readiness does not independently prove load-cell bridge integrity.
- **WARNING** — Firmware uses HTTP without TLS, and browser sessions are held in RAM. The local development server binds to loopback; it is not the ESP32 runtime.
- **WARNING** — `MAX_REQUEST_SIZE` is defined in firmware configuration but is not enforced by the HTTP request parser. Do not expose the AP to untrusted clients; review request-size controls before production deployment.
- **WARNING** — Consumed sensor-sequence high-water marks are held in firmware RAM. A restart resets them; durable request IDs still protect retries only while the browser retains the pending request payload. A full persistence strategy for sample-window tokens is not implemented.
- **WARNING** — The Arduino CLI helper uses the generic `esp32:esp32:esp32s3` FQBN without explicit 16MB/OPI board options. Treat that helper's build as a generic compile, not proof of the N16R8 flash/PSRAM configuration.

## Verification results

| Area | Status | Evidence / limitation |
| --- | --- | --- |
| Project structure and source references | PASS | Prior path/reference review after reorganization |
| Frontend/deployment mirror | PASS | Three changed frontend files were SHA-256 compared and match; previous full mirror check covered 22 files |
| CSV deployment templates | PASS | Five header-only CSV templates were previously validated |
| Empty CSV initialization | FIXED | Source now handles missing and zero-byte files; card runtime not available |
| Measurement idempotency and sequence reuse | FIXED / WARNING | Request IDs are idempotent and active-session windows are consumed; RAM high-water reset and runtime behavior are untested |
| Local frontend JavaScript syntax | NOT TESTED | Node/npm not installed; earlier parser evidence predates the latest changes |
| Node test suite | NOT TESTED | Node/npm not installed; VS Code test discovery found no matching test items |
| Arduino build | NOT TESTED | Arduino CLI/IDE not installed |
| Board upload and peripherals | NOT TESTED | No serial-connected boards or physical devices |
| API/dashboard integration | NOT TESTED | No running ESP32 or development server |
| microSD CRUD, persistence, and recovery | NOT TESTED | No card/board available |
| Browser authentication and session expiry | NOT TESTED | Requires a running API |
| PowerShell deployment script syntax/staging | PASS (prior check) | Parser and disposable-card staging smoke test previously passed |
| Version control diff | NOT AVAILABLE AT AUDIT TIME | I had not initialized Git when I wrote this report; I initialized the local repository later. |

## Arduino IDE and deployment instructions

1. Install Arduino IDE 2.x and Espressif's `esp32` Arduino core. Select **ESP32S3 Dev Module**.
2. For the main ESP32-S3-WROOM-2-N16R8, configure **Flash Size: 16MB**, **PSRAM: OPI PSRAM**, **CPU: 240MHz**, and **USB CDC On Boot: Enabled** when using native USB. Select a 16MB partition option and use the carrier vendor's supported flash/upload defaults. Core versions can label options differently; verify them against the installed core and board.
3. Install **HX711 by bogde** and **VL53L1X by Pololu** for ESP32 #2.
4. Create `firmware/esp32_server/secrets.h` from `secrets.example.h`, set unique credentials locally, and keep the secret file private.
5. Format a new microSD card as FAT32 and copy `sd_card_deployment/` to its root. Preserve existing `/csv/` records when upgrading; do not copy private `main/data/` onto a deployment card.
6. Verify all pin defaults against the actual schematics, calibrate the HX711 and ToF installation, and upload each sketch independently.
7. Connect to `SCHOOL-CLINIC` and open `http://192.168.4.1`. Verify the Devices page and perform disposable-data persistence and restart tests.

Detailed wiring cautions, setup steps, and known limitations are in `DEPLOYMENT_GUIDE.md`. Source inspection and static checks do not replace compilation, software integration tests, or physical testing.
