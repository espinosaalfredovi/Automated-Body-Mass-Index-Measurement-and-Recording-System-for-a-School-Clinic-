# SD Card Upload Guide

I prepared this folder as the microSD deployment package for ESP32 #1. I'll walk you through copying the dashboard and safe, header-only CSV templates onto a card:

- `web/` contains the synchronized dashboard website.
- `csv/` contains header-only templates for a fresh installation; no student or account records are included.
- `backend/data/` is the separate local development database and is intentionally not part of this package.

## Prepare the card step by step

1. **Back up the card.** If the microSD card already contains clinic records, copy its contents somewhere safe before making changes.
2. **Prepare the card.** For a new or empty card, format it as FAT32. Formatting erases the card.
3. **Open this `sd_card_deployment` folder** on your computer.
4. **Copy the `web/` and `csv/` folders** to the root of the microSD card. The CSV files contain only column headers. Do not copy the development records from `backend/data/`.
5. **Check the card layout.** The folders should be directly on the card, not nested inside another `sd_card` folder. ESP32 #1 creates `/csv/` when needed:

   ```text
   SD card/
   ├── csv/ (header-only templates; preserve existing records)
   └── web/
       ├── index.html
       ├── dashboard.html
       ├── users.html
       ├── css/
       └── js/
           └── users.js
   ```

6. **Protect existing records.** Back up and preserve the card's `/csv/` folder. For an existing installation, update only the `web/` folder; do not overwrite existing CSV files.
7. **Safely eject the card** from your computer, then insert it into the SD reader connected to ESP32 #1.
8. **Check the hardware configuration.** The firmware defaults to CS = GPIO 10, SCK = GPIO 12, MISO = GPIO 13, and MOSI = GPIO 11. In `firmware/esp32_server/config.h`, make sure all four pin definitions match your wiring. Connect VCC to 5V only if your SD module supports 5V input; ESP32 GPIO pins are 3.3V-only.
9. **Start ESP32 #1** and check Serial Monitor at 115200 baud. Confirm the access point starts and the SD card initializes successfully.
10. **Connect to the ESP32 access point** and open the IP address printed in Serial Monitor to check that the web files are being served.

I configured the AP name as `SCHOOL-CLINIC` and its address as `http://192.168.4.1`. For the full credential, firmware, network, and hardware walkthrough, see my [deployment guide](../documentation/DEPLOYMENT_GUIDE.md).

## Dashboard account and deployment limits

The firmware superadmin account is configured in the local `firmware/esp32_server/secrets.h`, not in `/csv/users.csv`, so sign-in does not depend on that CSV. Set a unique password hash of at least 12 characters before deployment. Generate a PBKDF2-SHA256 hash by running `node password_hash.js` from the project's `backend/` folder in an interactive terminal, then rebuild and reflash the firmware. Staff, doctor, and admin accounts remain in `/csv/users.csv`; existing bcrypt hashes are not accepted by the ESP32.

I still need the SD card to serve the frontend and store data. In my dashboard, the superadmin can manage CSV-backed accounts from **Manage user accounts**; removing an account disables it while preserving its CSV row. All dashboard, student, measurement, device-status, heartbeat, and lookup APIs require an authenticated session. Measurement writes are checked against recent UART samples. HTTP remains unencrypted, so use disposable test data only. For the complete walkthrough, see the [main guide](../README.md) and [deployment guide](../documentation/DEPLOYMENT_GUIDE.md).

Because these CSV files can contain personal and health information, keep the SD card and every backup secure.
