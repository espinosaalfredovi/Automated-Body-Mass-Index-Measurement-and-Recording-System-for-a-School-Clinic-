# How My ESP32 Boards Communicate

## Architecture

I split the hardware work between two boards. **ESP32 #1** is the Wi-Fi access point, HTTP server, and SD-card CSV database. **ESP32 #2** reads weight with an HX711 and height with a VL53L1X ToF sensor, then reports readings to ESP32 #1 over UART. The sensor board does not connect to the server over Wi-Fi.

Use the wiring table and frame formats below to understand my design. Treat the pin assignments as defaults and check them against your actual boards before connecting anything.

## UART wiring and protocol

I use a 115200-baud UART connection between the boards. Cross-connect TX/RX and connect grounds:

| ESP32 #2 sensor board | ESP32 #1 server board |
| --- | --- |
| GPIO 17 (TX) | GPIO 18 (RX) |
| GPIO 16 (RX) | GPIO 17 (TX) |
| GND | GND |

The default pin assignments are configurable in `firmware/esp32_sensor/sensor_config.h` and `firmware/esp32_server/config.h`. Verify the pins against the board schematics and connected peripherals. ESP32 GPIO is 3.3V-only.

In my firmware, ESP32 #1 creates the `SCHOOL-CLINIC` access point at `192.168.4.1` with a `/24` subnet. Clients connect directly to the ESP32 and open `http://192.168.4.1`.

ESP32 #2 sends newline-terminated `HB` heartbeat lines, legacy `DATA,<weight_kg>,<height_cm>` lines, and independent `SENSORS` status frames. ESP32 #1 validates the frame field count and reading ranges (10–300 kg and 50–250 cm), tracks each sensor's communication and sample sequence, and keeps a bounded in-memory history of recent valid samples. Stale component telemetry is reported as a timeout. The dashboard accepts five consecutive stable readings from each sensor and submits their values and sequence numbers. ESP32 #1 independently verifies the sequences against its UART history, checks the configured spread, and calculates the averages it saves. CSV headers and storage remain unchanged.

I send a `SENSORS` frame with 15 comma-separated fields:

```text
SENSORS,<hxStatus>,<hxInitialized>,<weightAvailable>,<weightKg>,<weightSampleAt>,<weightCommunicationAt>,<weightSequence>,<tofStatus>,<tofInitialized>,<heightAvailable>,<heightCm>,<heightSampleAt>,<heightCommunicationAt>,<heightSequence>
```

Boolean fields are `0` or `1`; timestamps and sequence numbers are ESP32 #2 uptime milliseconds and per-sensor valid-sample counters. The value fields are placeholders when `available` is false and must not be used as measurements. ToF initialization retries and reinitializes after repeated ranging timeouts; HX711 and ToF timeouts/retry limits are configurable in `sensor_config.h`.

I configure the required count and maximum spread in `firmware/esp32_server/config.h`; the authenticated device-status API reports the tolerances to the dashboard. My defaults are five readings, 1 kg, and 1 cm. I configure the dashboard polling interval in `frontend/js/measurement.js`, and sensor timeouts and ToF retries in `sensor_config.h`.

## Sensor configuration

- HX711: DOUT = GPIO 4, SCK = GPIO 5 by default.
- VL53L1X: SDA = GPIO 21, SCL = GPIO 22 by default.
- Install the bogde **HX711** and Pololu **VL53L1X** Arduino libraries to compile the sensor sketch.
- Calibrate `HX711_SCALE_FACTOR` with a known weight; the default `1.0` is only a placeholder. With `1.0`, place a known test mass on the tared platform and note the Serial Monitor reading. Calculate `new factor = current factor * reported reading / known mass in kg`, update the config, and repeat until the displayed value matches. The load cell is tared at boot, so leave the platform empty.
- Point the ToF sensor down from a fixed mount and set `TOF_SENSOR_TO_FLOOR_CM` to the measured sensor-to-floor distance.

See [communication_reference.md](communication_reference.md) for the detailed wiring and frame format.

The HX711 reports its own readiness and valid weight samples. It cannot independently prove that the load-cell bridge is wired or calibrated; the device page therefore does not claim that the load cell is connected. QR, TFT, and touch interfaces remain `NOT_DETECTED` until their exact hardware and verifiable communication paths are configured.

For bench calibration, use the separate `firmware/esp32_sensor_calibration/esp32_sensor_calibration.ino` sketch. It prints a suggested HX711 scale factor from a known mass and a ToF floor-distance setting; it does not persist settings. Copy verified values into `sensor_config.h` before flashing the production sketch.

## Current limitation

QR scanning and timestamp acquisition are not integrated into the sensor sketch. The dashboard handles existing-student selection and timestamping. Legacy HTTP lookup, heartbeat, and completed-measurement routes require a signed-in clinic session; current sensor status still travels over UART. The QR scanner protocol and the TFT/touch controllers and pinouts remain unconfirmed; these peripherals are reported as `NOT_DETECTED`.
