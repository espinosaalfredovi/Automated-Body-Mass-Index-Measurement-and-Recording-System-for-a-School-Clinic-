# How I Reorganized This Project

I wrote this report to explain the first stage of my project cleanup and show you where the files went. That was an intermediate layout: I later moved the dashboard to the root `frontend/` folder and the Node.js app and local data to `backend/`. The folder trees and paths below describe the earlier reorganization.

## What I started with

```text
root/
  README.md
  .gitignore
  DEPLOYMENT_GUIDE.md
  FINAL_AUDIT_REPORT.md
  create_structure.bat
  setup_project.py
  logs.csv
  measurements.csv
  research_evaluations.csv
  students.csv
  users.csv
  development/
    Node.js server, simulator, helpers, package manifest, and tests
  documentation/
    API, database, hardware, installation, and architecture guides
  firmware/
    esp32_server/
    esp32_sensor/
    esp32_sensor_calibration/
  frontend/
    HTML, CSS, and JavaScript source
  sd_card/
    README.md
    web/
    csv/
    templates/csv/
```

## The intermediate structure I created

```text
root/
  README.md
  .gitignore
  main/
    frontend/
    development/
    data/
  firmware/
    esp32_server/
    esp32_sensor/
    esp32_sensor_calibration/
  sd_card_deployment/
    README.md
    web/
    csv/
  documentation/
    api_documentation.md
    database_structure.md
    hardware_communication.md
    communication_reference.md
    installation.md
    system_architecture.md
    DEPLOYMENT_GUIDE.md
    FINAL_AUDIT_REPORT.md
    CLEANUP_REPORT.md
  tools/
    create_structure.bat
    deploy.ps1
    setup_project.py
  tests/
    measurement_confirmation.test.js
    password_hash.test.js
```

## How I moved the files

- I moved the 22 HTML, CSS, and JavaScript files from `frontend/` into `main/frontend/`.
- I moved `measurement_confirmation.js`, `password_hash.js`, `package.json`, `server.js`, and `simulator.js` from `development/` into `main/development/`.
- I separated the JavaScript tests from the development utilities:
  - I moved `development/measurement_confirmation.test.js` to `tests/measurement_confirmation.test.js`.
  - I moved `development/password_hash.test.js` to `tests/password_hash.test.js`.
- I moved the five root CSV files (`logs.csv`, `measurements.csv`, `research_evaluations.csv`, `students.csv`, and `users.csv`) into `main/data/` without editing their records.
- I moved `sd_card/README.md` to `sd_card_deployment/README.md`.
- I moved `sd_card/web/` into `sd_card_deployment/web/` and synchronized it against `main/frontend/`.
- I moved the header-only CSV templates from `sd_card/templates/csv/` into `sd_card_deployment/csv/`.
- I moved the root `DEPLOYMENT_GUIDE.md` and `FINAL_AUDIT_REPORT.md` into `documentation/`.
- I moved `firmware/esp32_sensor/communication_reference.md` into `documentation/communication_reference.md`.
- I moved `firmware/esp32_server/deploy.ps1` into `tools/deploy.ps1`.
- I moved `create_structure.bat` and `setup_project.py` into `tools/`.
- I kept the other technical guides in `documentation/` and updated their paths and links.
- I kept the three firmware sketch directories in place so the Arduino IDE layouts and relative includes would continue to work. I preserved the ignored `firmware/esp32_server/secrets.h` without inspecting its contents.

## What I removed and how I checked duplicates

- I removed only the five duplicate data files formerly under `sd_card/csv/`. Before removing them, I checked that each SHA-256 hash matched its corresponding root CSV, then kept the canonical records in `main/data/`.
- After moving their contents, I removed the empty legacy `sd_card/` and `development/` folders.
- I did not delete any unique source, firmware, documentation, or CSV record files.
- I checked that all 22 files in `frontend/` matched `sd_card/web/`. I then re-hashed the deployment mirror in `sd_card_deployment/web/` against `main/frontend/`.
- I confirmed that `sd_card/templates/csv/` held a distinct set of five header-only files, not copies of the data-bearing CSVs, and moved them into `sd_card_deployment/csv/`.

## How I updated dependencies and paths

- I did not add or remove any application or Arduino dependencies.
- I updated the Node.js server and simulator to use `main/data/`; the server creates that directory at startup if it is missing.
- I updated the Node package test command and test imports for the new `tests/` location and `main/frontend/`.
- I updated `tools/deploy.ps1` to resolve the project root from `tools/`, compile the unchanged `firmware/esp32_server/` sketch, and stage from `main/frontend/`.
- I updated `.gitignore` to exclude sensitive CSV records under `main/data/` while keeping the local secrets exclusion.
- I updated both setup scripts to scaffold the intermediate structure.
- I updated paths and links in the deployment, installation, API, database, hardware, architecture, and root README documents.

## What I verified at that stage

- **Frontend mirror:** I checked all 22 source/deployment files and confirmed their SHA-256 hashes matched.
- **Deployment templates:** I checked that all five expected CSV files exist in `sd_card_deployment/csv/` and each contains one header row.
- **Staging helper:** I parsed the PowerShell script and used a temporary card folder to stage and verify 22 files under `web/` without creating or changing CSV files. I removed the temporary test directory afterward.
- **Node manifest:** I parsed `package.json` and checked that the updated test and frontend paths resolve.
- **Documentation links:** I checked the local Markdown links after the reorganization.
- **Firmware layout:** I confirmed the server/sensor sketch files and the calibration sketch's relative sensor-config include remained present.
- **Secrets:** I confirmed the local ignored secrets file remained at its original path; I did not access its contents.
- **Not run:** I did not run Node tests, Arduino compilation/upload, or physical hardware tests because Node.js/npm and Arduino CLI were unavailable and no hardware was attached. Python was also unavailable then, so I did not interpreter-check `setup_project.py`.
- **Version control:** At the time of this report, I had not initialized Git, so I could not verify Git status or a diff. I initialized the local Git repository later.

## Problems discovered and remaining issues

- Windows denied moving the entire frontend directory in one operation. Its files were moved individually, then the deployment mirror was synchronized and hash-verified; no content was lost.
- QR scanner, TFT, and touchscreen protocols/pinouts remain unverified. Load-cell bridge integrity also cannot be independently confirmed by the current HX711 telemetry.
- Firmware login and API traffic use unencrypted HTTP. Do not deploy with real student or health information.
- Complete the Node test suite, Arduino build, and physical board/sensor/microSD validation on a machine with the required tools and hardware before deployment.
