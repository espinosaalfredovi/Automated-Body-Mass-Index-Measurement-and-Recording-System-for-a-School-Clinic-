# Automated Body Mass Index Measurement and Recording System for a-School Clinic
An ESP32-based automated BMI measurement and recording system for school clinics. Integrates height and weight sensors, QR code student identification, real-time BMI calculation, and a locally hosted web dashboard for efficient health monitoring and record management without requiring an internet connection.

# School Clinic BMI System

I built this school-clinic BMI system around a browser dashboard, two ESP32 boards, and a Node.js development harness. In this guide, I'll show you how the pieces fit together and walk you through setting them up.

I split the hardware work between two devices:

- **ESP32 #1** is the Wi-Fi access point, main server, and microSD CSV database.
- **ESP32 #2** reads weight and height sensors, then sends live readings to ESP32 #1 over TX/RX UART.

## Project layout

- `frontend/`: canonical dashboard source.
- `backend/`: Node.js development server, simulator, and local CSV data.
- `firmware/`: ESP32 server and sensor sketches.
- `sd_card_deployment/`: web files and header-only CSV templates for the SD card.

## Before uploading to GitHub

I keep the local firmware credentials file and `backend/data/*.csv` out of Git because they can contain credentials and personal or health records. Keep them out of commits, even for private repositories. I included only header-only templates in `sd_card_deployment/csv/` for preparing a fresh SD card.

Before your first commit, review `git status` and confirm that Git ignores the local files:

```powershell
git status --short
git check-ignore -v firmware/esp32_server/secrets.h backend/data/users.csv
```

Do not use `git add -f` on local credentials or data files.

## Important firmware status

I implemented ESP32 #1 to start the access point, initialize CSV files, serve files from the SD card, and receive live sensor readings over UART. It supports browser sign-in with PBKDF2-SHA256 hashes and in-memory sessions. Once signed in, the dashboard can request statistics, student records, measurement history, research evaluations, and device status; superadmins can also manage accounts and read activity logs. The HTTP connection is unencrypted, so use disposable test data only.

I use ESP32 #2 to read weight with an HX711 and height with a VL53L1X sensor. The dashboard collects five consecutive stable readings from each sensor. ESP32 #1 checks them against recent UART history, calculates the averages, and stores only those confirmed averages with a dashboard-generated timestamp. I also made measurement saves retry-safe: a stable request ID prevents an interrupted retry from appending a duplicate row. The dashboard's confirmation score awards 25 points per paired reading and 25 after a successful save; it is not a sensor value and is not stored. QR scanning and automatic student registration are not integrated, so select an existing student before measuring.

## What you need

- ESP32-S3 development board with a USB data cable.
- microSD card and reader wired to the board.
- Arduino IDE 2.x or Arduino CLI.
- A computer or phone that can join the ESP32 access point.
- ESP32 #2 with an HX711 load cell and VL53L1X ToF sensor.
- Arduino libraries: HX711 by bogde and VL53L1X by Pololu.

Before you begin, check the pin labels and schematic for your exact ESP32-S3 board. Pin layouts and SD-card wiring differ, so don't assume a generic pinout.

## 1. Install the Arduino board support

1. Install and open Arduino IDE 2.x.
2. In **File → Preferences**, add `https://espressif.github.io/arduino-esp32/package_esp32_index.json` to **Additional boards manager URLs**. Then open **Boards Manager**, search for **esp32**, and install **esp32 by Espressif Systems**.
3. Connect the ESP32-S3 using a USB data cable.
4. Select **Tools → Board → esp32 → ESP32S3 Dev Module** and select the board's serial port.
5. In **Tools**, enable **USB CDC On Boot** if you will use the board's native USB serial port. Leave flash mode, flash size, and PSRAM settings appropriate for your specific module.

`WebServer.h`, `WiFi.h`, `SD.h`, and `SPI.h` are provided by the ESP32 Arduino core; no separate web-server library is required.

For the command-line deployment helper, install Arduino CLI and the Espressif board core:

```powershell
arduino-cli config add board_manager.additional_urls https://espressif.github.io/arduino-esp32/package_esp32_index.json
arduino-cli core update-index
arduino-cli core install esp32:esp32
```

## 2. Configure local firmware credentials

The firmware deliberately has no default AP password.

1. In `firmware/esp32_server/`, copy `secrets.example.h` and name the copy `secrets.h`.
2. Edit `secrets.h`: set a unique `CLINIC_AP_PASSWORD` of 8–63 printable ASCII characters, choose a superadmin username, and replace `CLINIC_SUPERADMIN_PASSWORD_HASH` with a PBKDF2 hash for a unique password of at least 12 characters.
3. Keep `secrets.h` local. It is excluded by `.gitignore`; do not share or commit it.

The deployment helper checks that these values are present and correctly formatted. It does not print or change the local secrets file.

The access point SSID is `SCHOOL-CLINIC` and its configured address is `192.168.4.1`. The HTTP connection is not encrypted, so use the AP only on a trusted, isolated network and do not enter real student or health records.

## 3. Prepare the microSD card

1. Back up any existing card contents.
2. Format the card as FAT32.
3. For a fresh installation, do not copy workspace CSV records to the card. The firmware creates missing files with headers under `/csv/`. For a deliberate migration, copy only a separately reviewed backup. The expected filenames are:
   - `users.csv`
   - `students.csv`
   - `measurements.csv`
   - `research_evaluations.csv`
   - `logs.csv`
4. If a CSV file is missing or empty, the sketch creates or initializes it with a header. Non-empty files are preserved; invalid headers or rows are reported by the API rather than overwritten.
5. The firmware defaults to the following SD-reader wiring: CS = GPIO 10, SCK = GPIO 12, MOSI = GPIO 11, and MISO = GPIO 13. Change `SD_CS_PIN`, `SD_SCK_PIN`, `SD_MOSI_PIN`, or `SD_MISO_PIN` in `firmware/esp32_server/config.h` if your wiring differs.

The sketch initializes SPI with these explicit pins before mounting the card. Connect the reader's VCC to 5V only if that SD module supports 5V input; ESP32 GPIO pins are 3.3V-only, so the module must provide level shifting and must not send 5V signals to the ESP32.

## 4. Flash ESP32 #1

1. In Arduino IDE, open `firmware/esp32_server/esp32_server.ino`.
2. Confirm the selected board and port.
3. Click **Verify**. If compilation fails, confirm that `secrets.h` exists beside `config.h` and defines the AP password, superadmin username, and superadmin password hash.
4. Click **Upload**.
5. Open **Serial Monitor** at **115200 baud** and reset the board.
6. Check the output for AP startup and the AP IP address. If SD initialization fails, power down and check FAT32 formatting, wiring, and all four SD pin definitions.

The firmware explicitly configures the SoftAP address as `192.168.4.1`; confirm the startup message in Serial Monitor.

Alternatively, from the project root, build or compile-and-upload from PowerShell:

```powershell
.\tools\deploy.ps1 -Action build
.\tools\deploy.ps1 -Action flash -Port COM5
```

Replace `COM5` with the port shown for your board. The helper targets `ESP32S3 Dev Module`, checks local secrets before compiling, and writes build output under `firmware/esp32_server/build/`.

If local PowerShell script execution is disabled, the equivalent Arduino CLI build and upload commands are:

```powershell
arduino-cli compile --fqbn esp32:esp32:esp32s3 --output-dir firmware/esp32_server/build firmware/esp32_server
arduino-cli compile --upload --port COM5 --fqbn esp32:esp32:esp32s3 firmware/esp32_server
```

## 5. Configure the ESP32 dashboard account

The ESP32 accepts `pbkdf2_sha256` hashes with 120,000 PBKDF2-SHA256 iterations, a 16-byte salt, and a 32-byte result. Existing bcrypt hashes do not work on the ESP32.

The superadmin is configured in the local, ignored `firmware/esp32_server/secrets.h`, so this account can sign in without an account row in `/csv/users.csv`. Generate a hash for a unique password of at least 12 characters by running `node password_hash.js` from `backend/` in an interactive terminal; input is hidden. Set the generated hash in `secrets.h`, then rebuild and reflash. Staff and doctor accounts continue to be read from `/csv/users.csv`.

The superadmin role can open every frontend page, including research, and manage accounts at **Admin settings**. Activity logs are visible only to superadmin accounts. Account removal disables the account while preserving its CSV row. The firmware implements the dashboard data APIs, but is not production-ready because login and sessions use unencrypted HTTP. Do not use real student or health records or expose the ESP32 access point to an untrusted network.

The development server accepts both bcrypt and PBKDF2 hashes. The PBKDF2 generator is in `backend/password_hash.js`.

## 6. Copy the browser files to the card

To let ESP32 #1 serve the frontend files:

1. Back up the card and preserve its existing `/csv/` directory.
2. Optionally, stage the frontend from the project root with PowerShell, replacing `E:\` with the mounted SD-card root:

   ```powershell
   .\tools\deploy.ps1 -Action stage-web -SdCardRoot E:\
   ```

   This copies and verifies frontend files under `/web/` only; it does not copy, replace, or delete CSV files.
3. Or copy the contents of `sd_card_deployment/` to the card root. This package includes `/web/` plus header-only `/csv/` templates; do not copy `backend/data/`. The resulting card layout should include:

   ```text
   /web/index.html
   /web/dashboard.html
   /web/users.html
   /web/css/style.css
   /web/css/responsive.css
   /web/js/
   /web/js/users.js
   /csv/users.csv
   /csv/students.csv
   /csv/measurements.csv
   /csv/research_evaluations.csv
   /csv/logs.csv
   ```

4. Safely eject the card and insert it into ESP32 #1.
5. Join the `SCHOOL-CLINIC` Wi-Fi network from a computer or phone.
6. Open `http://192.168.4.1` (also printed in Serial Monitor).

The login page accepts the firmware-configured superadmin account even when `/csv/users.csv` is absent. The SD card is still needed to serve the frontend and store clinic data. Legacy heartbeat, lookup, and completed-measurement endpoints require an authenticated clinic session. ESP32 #1 verifies submitted sample sequences against recent UART sensor readings before writing a measurement. See [Important firmware status](#important-firmware-status); use disposable test data only.

## 7. Build and connect ESP32 #2

1. In Arduino IDE, install the **HX711** library by bogde and the **VL53L1X** library by Pololu.
2. Open `firmware/esp32_sensor/esp32_sensor.ino` and select the board and port for ESP32 #2.
3. Configure the pins and calibration in `firmware/esp32_sensor/sensor_config.h`. Set `HX711_SCALE_FACTOR` using a known test weight and set `TOF_SENSOR_TO_FLOOR_CM` to the measured height of the fixed, downward-facing sensor mount.
4. Wire HX711 DOUT/SCK to GPIO 4/5 and ToF SDA/SCL to GPIO 21/22 by default. Change the macros if needed for your board.
5. Connect sensor-board GPIO 17 TX to server-board GPIO 18 RX, sensor-board GPIO 16 RX to server-board GPIO 17 TX, and connect GND between boards. Keep the link at 3.3V logic.
6. Verify and upload the sensor sketch. On the dashboard's **Devices** page, confirm the ESP32 #2 connection and independent HX711 and ToF status. The dashboard submits a measurement only after each sensor supplies five consecutive readings within the configured 1 kg / 1 cm spread; ESP32 #1 verifies and averages these readings before saving them in the existing measurement CSV.

The UART link carries sensor status, sample values, sample timestamps, and per-sensor sequence numbers; it retains the legacy paired `DATA` and `HB` frames. The dashboard pairs confirmed averages with the selected student and generates the timestamp. Raw readings are kept only in the active browser session; the CSV schema remains unchanged.

### Calibrate the sensors

Use the separate `firmware/esp32_sensor_calibration/esp32_sensor_calibration.ino` sketch after wiring the sensors. Keep the platform empty while it tares. In Serial Monitor at 115200 baud, place a known test mass on the platform and send `W <known_weight_kg>` (for example `W 5`). Measure the fixed sensor-to-floor distance and send `F <distance_cm>`. Copy the printed `HX711_SCALE_FACTOR` and `TOF_SENSOR_TO_FLOOR_CM` values into `sensor_config.h`; the calibration sketch does not write or change configuration. Reflash the production sensor sketch after updating the values.

## Optional QR scanner and TFT hardware

The ESP32 #2 board is expected to be an ESP32-S3 N16R8, the TFT controller is reported as ST7796S, and its resolution is reported as 480x320. Confirm the exact board revision and TFT touch controller before wiring. The QR scanner model and USB mode are unknown. The dashboard reports the scanner, display, and touchscreen as **not detected**; do not treat them as connected or connect them using guessed pinouts. The load-cell bridge is also not independently verifiable with the current HX711 telemetry. A 5V board supply does not make ESP32 GPIO 5V-tolerant.

- **QR scanner:** prefer a scanner explicitly supporting USB HID keyboard-wedge mode if it must connect by USB-C to an ESP32-S3; confirm its exact model, output mode, USB-host wiring, and 5V VBUS requirements first. The ESP32-S3 may need an OTG host adapter and separately powered 5V VBUS; do not connect 5V signals to ESP32 GPIO. Recommended record mapping: school `dnumber` → `student_id`; stable QR `ID` → `qr_code_id`; separate `firstName`, `middleName`, and `lastName` values → matching name columns; `Course` → `grade_level` only when it represents a grade/class; ISO `Birthday` → `date_of_birth`. The current CSV has no separate `dnumber` or course column. Leave optional middle name, section, age, sex, and registration date blank rather than inventing them; staff can edit the profile in the web interface. Do not auto-register until a sample payload and ID meanings are verified.
- **TFT/touchscreen:** confirm the ST7796S panel's actual resolution, touch controller (if present), interface, supply requirements, and pinout before selecting a library or assigning GPIO. Wire it according to the manufacturer's schematic and check conflicts with the HX711, I2C ToF sensor, UART link, and board-reserved pins. The panel's SD slot is unused; CSV storage remains on ESP32 #1.

For a predictable future QR format, use a versioned JSON payload with explicit fields and an ISO birthday, for example:

```json
{"v":1,"id":"QR-001","dnumber":"STU-001","firstName":"Alex","middleName":"","lastName":"Lee","course":"Grade 5","birthday":"2015-03-04"}
```

In this example, `id` is the QR lookup value and `dnumber` is the school's stable student ID. Confirm that meaning with the school before generating QR codes. `Course` should be mapped to `grade_level` only if that is semantically correct. Use `XPT2046` touch only if it is the controller on the actual panel; ST7796S is the display controller and does not identify the touch hardware. A display-only panel cannot support on-screen Back/Retry/Confirm buttons.

For a new touchscreen purchase, choose a panel explicitly documented as **ST7796S, 480x320 SPI, with XPT2046 resistive touch**. Recommended screen flow: student lookup, per-sensor 0/5…5/5 progress, an unstable/retry prompt, then the confirmed averages with Back and Confirm actions. The current workflow is implemented on the dashboard only; no TFT touch events are wired into the ESP32 protocol yet.

After the exact hardware is identified and wired, update `sensor_config.h`, add the verified driver/protocol, and test the new peripherals independently before enabling them in the dashboard.

## Development dashboard (computer only)

The Node.js version is separate from the ESP32 firmware:

1. Install Node.js 14 or newer.
2. In a terminal, change to `backend/`, then run `npm install` and `npm start`.
3. Open `http://localhost:3000`.

The development server binds to the same computer and reads the CSV files in `backend/data/`. It does not run on the ESP32 and does not synchronize its CSV files to the SD card. To syntax-check the JavaScript after installing dependencies, run `npm test` from `backend/`.

## Troubleshooting

| Symptom | Check |
| --- | --- |
| `secrets.h` not found | Copy `secrets.example.h` to `secrets.h` in `firmware/esp32_server/`, then set the local AP password and superadmin password hash. |
| AP does not start | Ensure the password has 8–63 printable ASCII characters and check Serial Monitor for the fatal startup message. |
| Startup halts with an SD error | Confirm FAT32, card power and wiring, and check all four SD pin definitions in `config.h`; reset after correcting the issue. |
| Frontend returns 404 | Confirm files are under `/web/` and that `index.html`, `css/`, and `js/` are at the expected paths. |
| ESP32 #2 is disconnected | Check the crossed UART TX/RX wiring, common ground, matching baud rate, and the configured GPIO pins on both boards. |
| Sensor readings are unavailable | Check HX711/ToF wiring, confirm the platform was empty during tare, calibrate the HX711 scale factor, and set the ToF sensor-to-floor distance. |
| ESP32 superadmin sign-in fails | Confirm `secrets.h` defines `CLINIC_SUPERADMIN_USERNAME` and a valid `CLINIC_SUPERADMIN_PASSWORD_HASH`, then rebuild and reflash. The hash must use the documented PBKDF2 format. |
| ESP32 staff/doctor/admin sign-in fails | Confirm `/csv/users.csv` has an active `staff`, `doctor`, or `admin` account with a `pbkdf2_sha256` hash generated by `backend/password_hash.js`. Existing bcrypt hashes are not supported by the ESP32. |

For the complete current setup workflow, see [DEPLOYMENT_GUIDE.md](documentation/DEPLOYMENT_GUIDE.md). The audit and test boundaries are recorded in [FINAL_AUDIT_REPORT.md](documentation/FINAL_AUDIT_REPORT.md), and the reorganization is documented in [CLEANUP_REPORT.md](documentation/CLEANUP_REPORT.md). For CSV field definitions and device API details, see [database_structure.md](documentation/database_structure.md), [api_documentation.md](documentation/api_documentation.md), and [hardware_communication.md](documentation/hardware_communication.md).

