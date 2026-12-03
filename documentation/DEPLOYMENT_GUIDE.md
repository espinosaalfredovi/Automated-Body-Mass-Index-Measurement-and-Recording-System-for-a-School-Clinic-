# How I Deploy the Offline Clinic System

## Deployment status and boundaries

I designed this deployment to run offline: ESP32 #1 hosts the `SCHOOL-CLINIC` Wi-Fi access point, HTTP dashboard/API, and CSV files on microSD. ESP32 #2 sends HX711 and VL53L1X telemetry directly to ESP32 #1 over UART. Normal operation does not use a router, Internet connection, cloud service, or external server. Follow this guide to prepare the hardware, load my firmware, and verify the setup.

In my current implementation, the software supports authentication, student and measurement records, measurement confirmation, and telemetry for the configured sensors. I have not implemented the QR scanner, TFT display, or touchscreen because their exact models, protocols, and pinouts have not been verified; the dashboard reports them as `NOT_DETECTED`. Current HX711 telemetry cannot independently verify the load-cell bridge, so I do not report that component as connected.

I use a dashboard-only confirmation score: five paired stable readings award 25 points each, and a successful final save awards 25 more (maximum 150). It is not a sensor value and I do not write it to CSV.

My ESP32 web server uses unencrypted HTTP. Do not deploy it with real student or health information. Isolate the access point, use a unique AP password, and restrict physical access to the board and microSD card.

## Find your way around my project

- `firmware/esp32_server/esp32_server.ino` and adjacent headers: ESP32 #1 server, AP, API, and SD database.
- `firmware/esp32_sensor/esp32_sensor.ino`: ESP32 #2 HX711/ToF reader and UART transmitter.
- `firmware/esp32_sensor_calibration/esp32_sensor_calibration.ino`: optional calibration helper.
- `frontend/`: canonical dashboard source.
- `backend/`: Node.js development server, simulator, and local CSV data.
- `sd_card_deployment/web/`: synchronized frontend deployment copy. The deployment script can stage the current canonical frontend directly.
- `sd_card_deployment/csv/`: header-only CSV templates for fresh installations.
- `backend/data/`: local development CSV records. Treat these as sensitive and do not copy them to a fresh card.

## What you'll need

### Main ESP32

- ESP32-S3-WROOM-2-N16R8 or a board whose schematic and flash/PSRAM configuration are confirmed.
- microSD reader, FAT32 card, and wiring verified against the actual board.
- Arduino IDE 2.x and Espressif's `esp32` Arduino core.
- Local `firmware/esp32_server/secrets.h` containing a unique Wi-Fi password and superadmin password hash.

The main firmware uses Arduino core `WiFi`, `WebServer`, `SPI`, and `SD` libraries. No separate HTTP server library is required.

### Sensor ESP32

- ESP32-S3 board with confirmed pin availability.
- HX711 library by bogde.
- VL53L1X library by Pololu.
- Confirmed 3.3V UART wiring between both boards and a shared ground.

Only the libraries above and the ESP32 Arduino core are required by the production firmware. No third-party frontend assets are loaded.

## Set up Arduino IDE

1. Install Arduino IDE 2.x.
2. In **File > Preferences > Additional boards manager URLs**, add:

   ```text
   https://espressif.github.io/arduino-esp32/package_esp32_index.json
   ```

3. Open **Tools > Board > Boards Manager**, install **esp32 by Espressif Systems**, then select **ESP32S3 Dev Module**.
4. For the documented ESP32-S3-WROOM-2-N16R8 main module, set the board options to match the actual module:
   - **Flash Size:** 16MB
   - **PSRAM:** OPI PSRAM
   - **CPU Frequency:** 240MHz
   - **USB CDC On Boot:** Enabled when using the board's native USB serial connection
   - **Partition Scheme:** a 16MB option; this firmware uses the microSD card, not an internal filesystem
   - **Flash Mode/Frequency and upload mode:** use the board vendor's schematic/settings and the selected ESP32 core's compatible defaults
5. Select the correct serial port. These menu labels/options can differ by ESP32 core release; do not force a setting unsupported by the actual board.
6. Configure the sensor board independently. Its exact module/flash/PSRAM configuration was not supplied, so do not assume the main board's memory settings apply.

The only stated GPIO assignments are the current project defaults. Verify them against both board schematics and connected hardware before wiring or uploading:

| Link | Existing default |
| --- | --- |
| Main board SD CS/SCK/MOSI/MISO | GPIO 10 / 12 / 11 / 13 |
| Main board UART RX/TX | GPIO 18 / 17 |
| Sensor board UART RX/TX | GPIO 16 / 17 |
| Sensor board HX711 DOUT/SCK | GPIO 4 / 5 |
| Sensor board ToF SDA/SCL | GPIO 21 / 22 |

Do not treat this table as confirmation that a pin is available on a specific carrier board. GPIO pins are not 5V tolerant.

## Configure credentials

From the project root in PowerShell, create my local secrets file:

```powershell
Copy-Item .\firmware\esp32_server\secrets.example.h .\firmware\esp32_server\secrets.h
```

Edit `secrets.h` locally:

- Set `CLINIC_AP_PASSWORD` to a unique printable ASCII password 8-63 characters long.
- Set a unique `CLINIC_SUPERADMIN_USERNAME`.
- Generate a PBKDF2-SHA256 hash for a unique password of at least 12 characters by running `node .\password_hash.js` from the `backend` directory in an interactive terminal. Input is hidden.
- Replace `CLINIC_SUPERADMIN_PASSWORD_HASH` with the generated hash.

Do not put real passwords in source control or deployment documentation. `secrets.h` is ignored by `.gitignore`; rotate credentials if the local file may have been exposed. Staff accounts on the card must use the firmware-supported PBKDF2-SHA256 format; bcrypt is not supported by ESP32 #1.

## Prepare your microSD card

1. Back up the card and preserve all existing `/csv/` records.
2. For a new card, format it as FAT32.
3. Copy the contents of `sd_card_deployment/` to the card root. It contains `/web/` and header-only `/csv/` templates. To stage only the current frontend from the project root:

   ```powershell
   .\tools\deploy.ps1 -Action stage-web -SdCardRoot E:\
   ```

   Replace `E:\` with the mounted card root. This command updates only `/web/`; it does not delete card files.
4. Do not copy `backend/data/` onto a fresh card; it contains local data. ESP32 #1 creates `/csv/` and the five CSV files with header rows during startup, including repairing zero-byte files. Non-empty files are preserved. The deployment package's `csv/` directory contains the same header-only templates for manual preparation.
5. Safely eject the card and insert it into ESP32 #1.

Expected card layout:

```text
/web/index.html
/web/dashboard.html
/web/css/style.css
/web/js/api.js
/csv/users.csv
/csv/students.csv
/csv/measurements.csv
/csv/research_evaluations.csv
/csv/logs.csv
```

## Upload my ESP32 #1 firmware

1. Open `firmware/esp32_server/esp32_server.ino` in Arduino IDE.
2. Confirm `secrets.h` is present beside `config.h`.
3. Verify and upload with the board and port settings above.
4. Open Serial Monitor at 115200 baud and reset the board.
5. Confirm Serial Monitor reports successful SD initialization, AP startup, and `192.168.4.1`.

The AP uses SSID `SCHOOL-CLINIC`, address/gateway `192.168.4.1`, and subnet mask `255.255.255.0`. Connect a client directly to that network and open:

```text
http://192.168.4.1
```

The AP password is the local value in `secrets.h`. No router or Internet connection is used.

Optional PowerShell deployment actions from the project root:

```powershell
.\tools\deploy.ps1 -Action build
.\tools\deploy.ps1 -Action flash -Port COM5
```

Replace `COM5` with the actual board port. Build output is written under `firmware/esp32_server/build/`. The command-line tool must be installed separately.

## Upload my ESP32 #2 firmware

1. Install **HX711 by bogde** and **VL53L1X by Pololu** through Arduino IDE's Library Manager.
2. Open `firmware/esp32_sensor/esp32_sensor.ino`.
3. Verify each pin in `sensor_config.h` against the actual board and sensor wiring before using the existing defaults.
4. Calibrate `HX711_SCALE_FACTOR` with a known test mass. Leave the platform empty during startup tare.
5. Measure the fixed sensor-to-floor distance and set `TOF_SENSOR_TO_FLOOR_CM`.
6. Cross-connect sensor TX to main RX and sensor RX to main TX; connect the grounds. Use only 3.3V UART logic.
7. Verify and upload, then confirm the Devices page reports fresh ESP32 #2, HX711, and ToF telemetry.

The calibration sketch only prints suggested values; it does not write configuration. Reflash the production sensor sketch after editing `sensor_config.h`.

## Verify the offline setup

1. Disconnect the client from other networks and join `SCHOOL-CLINIC`.
2. Open `http://192.168.4.1`; confirm the login page, styles, and scripts load without external network access.
3. Sign in with the configured superadmin. Create test accounts/records only if using disposable card data.
4. Open **Devices** and verify AP, SD, ESP32 #2, HX711, and ToF status. A status is based on actual reported telemetry; `NOT_DETECTED` is used for components without a verified hardware connection.
5. Select an existing test student and complete five stable weight and height readings. The displayed score should progress by 25 per paired reading, then reach 150 only after a successful save. The score is not included in the saved measurement.
6. Power-cycle ESP32 #1 and verify the AP starts and stored test records remain on the card.

I keep the development simulator separate from live records. The optional Node.js server is a local development harness; it does not provide sensor UART or run on ESP32 #1.

## Limitations I want you to know about

- QR scanner, TFT, and touchscreen drivers/protocols are not implemented because hardware details are unknown. Do not wire by guesswork.
- Load-cell bridge integrity cannot be independently established by the current HX711 readiness telemetry.
- This firmware uses HTTP without TLS. The AP is isolated but network traffic is not encrypted; use disposable data only.
- Node/npm and Arduino CLI were not available during the project audit. The Node test suite, Arduino compile, firmware upload, and physical hardware operation must be verified on a machine with those tools and the actual hardware before deployment.
- The project cannot verify sensor calibration, pin conflicts, board-specific flash/PSRAM settings, or SD card reliability without the specific carrier schematics and bench testing.
