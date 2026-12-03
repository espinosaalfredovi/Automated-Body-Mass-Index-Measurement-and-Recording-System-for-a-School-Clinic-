# Installation and first run

I use this guide to get the development dashboard running and explain how it relates to the ESP32 deployment. For my complete offline AP walkthrough, Arduino settings, SD-card preparation, and hardware limitations, see [DEPLOYMENT_GUIDE.md](DEPLOYMENT_GUIDE.md).

## Development dashboard

1. Open my project root in VS Code.
2. Install Node.js 14 or newer.
3. From `backend/`, run `npm install`, then `npm start`.
4. Open `http://localhost:3000`. The development server binds to loopback and reads the CSV files in `backend/data/`.

I configured the development server to use an HTTP-only, same-site session cookie with a one-hour lifetime and to accept bcrypt or PBKDF2-SHA256 password hashes. Sign-in requires an active account with an explicit `staff`, `doctor`, `admin`, or `superadmin` role. I reject records with missing or unsupported roles; don't infer a role from a username or account order.

`users.csv` must contain the header:

```csv
id,username,password_hash,full_name,role,status,created_at
```

When you add an account, include all seven fields. If you correct a missing role column, preserve existing password hashes and assign roles only after confirming the account owner. I support the roles `staff`, `doctor`, `admin`, and `superadmin`, with active statuses `active` and `enabled`. Student records are data only; never add them as login accounts.

## CSV data

The five CSV files in `backend/data/` are the development database. The ESP32 #1 firmware stores the same files beneath `/csv/` on its SD card. Existing rows are not replaced during startup. Missing files are initialized with the headers documented in [database_structure.md](database_structure.md).

## ESP32 deployment notes

- ESP32 #1 creates `SCHOOL-CLINIC` at `192.168.4.1`; connect directly and open `http://192.168.4.1`.
- ESP32 #1 is the main server and SD-card database. Its firmware creates missing CSV files after mounting the card.
- ESP32 #2 sends independent weight/height readings, sample sequences, status, and heartbeats to ESP32 #1 over UART. The dashboard saves only confirmed five-reading averages for a selected existing student; QR scanning and automatic student registration are not integrated. See [hardware_communication.md](hardware_communication.md).
- Place the built frontend files under `/web/` on the ESP32 #1 SD card to serve the dashboard. CSV storage is separate under `/csv/`.
- The ESP32 firmware supports PBKDF2-SHA256 password hashes (120,000 iterations) and in-memory browser sessions. The superadmin credentials are configured in the local, ignored `firmware/esp32_server/secrets.h`; authentication does not depend on an account row in `/csv/users.csv`. Set a unique AP password and superadmin password hash before deployment. Generate a hash for a unique password of at least 12 characters by running `node password_hash.js` from `backend/` in an interactive terminal, then rebuild and reflash. Staff, doctor, and admin accounts remain in `/csv/users.csv`; existing bcrypt hashes are not accepted by the ESP32.
- The ESP32 implements authenticated dashboard statistics, student CRUD, measurement history and creation, research evaluations, device status, superadmin-only account management, and superadmin-only activity-log reads. Measurement creation requires five stable readings whose sequence numbers are verified against recent UART samples. Student and research writes use `/csv/` on the SD card; student updates/deletes use a temporary file and backup recovery. Its HTTP connection is unencrypted. Use disposable test data only; do not deploy it with real clinic records.
- Before compiling, define `CLINIC_AP_PASSWORD`, `CLINIC_SUPERADMIN_USERNAME`, and `CLINIC_SUPERADMIN_PASSWORD_HASH` locally (or copy `firmware/esp32_server/secrets.example.h` to an untracked `secrets.h` and replace its placeholders). The firmware intentionally has no default credentials. The superadmin hash is checked from firmware configuration and does not depend on `/csv/users.csv`; rebuild and reflash after changing it. The SD card is still required to serve the frontend and store data. The local HTTP network is not encrypted; use disposable test data on a trusted, isolated network.

### Build, flash, and stage from PowerShell

Install Arduino CLI and the Espressif ESP32 core, configure the local ignored `firmware/esp32_server/secrets.h`, then run these commands from the project root:

```powershell
arduino-cli config add board_manager.additional_urls https://espressif.github.io/arduino-esp32/package_esp32_index.json
arduino-cli core update-index
arduino-cli core install esp32:esp32
.\tools\deploy.ps1 -Action build
.\tools\deploy.ps1 -Action flash -Port COM5
.\tools\deploy.ps1 -Action stage-web -SdCardRoot E:\
```

Replace `COM5` and `E:\` with the actual board port and SD-card root. The helper validates credential formatting without displaying or modifying secrets, builds for `esp32:esp32:esp32s3`, and verifies staged web-file hashes. It stages only `/web/`; preserve the card's existing `/csv/` records. The equivalent Arduino IDE workflow remains available in the main [setup guide](../README.md).

## Optional measurement simulator

The simulator is disabled by default to avoid writing synthetic data into the clinic CSV files. Enable it explicitly with `ENABLE_SIMULATOR=true` only against disposable test data.
