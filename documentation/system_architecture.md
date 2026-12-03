# School Clinic BMI System - System Architecture

I built this as an offline-first system with two ESP32 boards and a browser dashboard. This guide follows the data from the sensors, through the server, and into the SD-card database so you can understand how each part works.

## Two-ESP32 Architecture

### ESP32 #1 - Main Server and Database
- Wi-Fi Access Point
- HTTP web server
- microSD card CSV database
- CSV database on microSD
- Dashboard host (frontend files under `/web/`; source under `frontend/`)

### ESP32 #2 - Measurement Device
- HX711 load cell (weight)
- VL53L1X ToF sensor (height)
- Sends independent sensor values, status, sequence numbers, legacy paired readings, and heartbeats to ESP32 #1 over UART

## Web Dashboard
- Login (clinic staff, doctors, administrators, and superadmin)
- Dashboard with statistics cards
- Student management
- Measurement console
- Research evaluation (accuracy & efficiency)
- Device monitoring
- Individual student profiles
- Superadmin-only activity logs

## Database: CSV files on microSD
- users.csv: credentials, roles
- students.csv: student profiles, QR IDs
- measurements.csv: recorded BMI data
- research_evaluations.csv: accuracy/efficiency
- logs.csv: system events

## Communication
- ESP32 #2 → ESP32 #1: UART over cross-connected TX/RX pins
- Frontend → ESP32 #1: HTTP API endpoints
- No internet required

In my measurement flow, the dashboard pairs a selected existing student with five consecutive stable readings per sensor, then submits the values and sequence numbers. ESP32 #1 checks them against recent UART history, calculates the averages, and stores only those confirmed averages in the existing CSV schema. Five paired readings earn up to 125 dashboard-only confirmation points; a successful save adds 25 points. This score is not a measurement and is not saved. I have not integrated a QR scanner or TFT into the sensor firmware, so the dashboard reports the scanner, display, and touchscreen as `NOT_DETECTED` until their exact models, protocols, and wiring are verified.

## Roles
- Clinic Staff: student records, measurements, dashboard, and device status
- Doctor: clinic access plus research evaluation
- Students: no login accounts

## Offline-First
- All data local on microSD
- Dashboard works without internet
- No cloud dependencies

I use the Node.js development server as a local integration harness with the same CSV data model. ESP32 #1 implements PBKDF2-SHA256 password verification, in-memory browser sessions, and authenticated dashboard APIs. Its HTTP connection is unencrypted; use isolated test data only.