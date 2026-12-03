# ESP32 #2 sensor and UART reference

I designed this reference to help you wire the sensor board and understand the messages it sends. Start by identifying which board owns each job, then follow the wiring and frame formats below.

## Device roles

- **ESP32 #1** hosts the Wi-Fi access point, web server, and SD-card database.
- **ESP32 #2** reads weight from an HX711 and height from a VL53L1X ToF sensor.
- The two boards communicate directly over UART. ESP32 #2 does not connect to ESP32 #1 over Wi-Fi.

The sensor sketch is `esp32_sensor.ino`. Install the **HX711** library by bogde and the **VL53L1X** library by Pololu in Arduino IDE before compiling. Pins, baud rate, load-cell scale factor, and ToF mounting reference are in `sensor_config.h`.

## UART wiring

Use the same ground reference and cross-connect transmit and receive:

| ESP32 #2 sensor board | ESP32 #1 server board |
| --- | --- |
| GPIO 17 (TX) | GPIO 18 (RX) |
| GPIO 16 (RX) | GPIO 17 (TX) |
| GND | GND |

UART runs at 115200 baud, 8 data bits, no parity, and 1 stop bit. GPIO choices are configurable in `sensor_config.h` and ESP32 #1's `config.h`; check for conflicts with the exact boards and attached hardware. Connect GPIO-to-GPIO only; ESP32 pins are 3.3V.

## Sensor wiring and calibration

- HX711 defaults: DOUT = GPIO 4, SCK = GPIO 5.
- VL53L1X defaults: SDA = GPIO 21, SCL = GPIO 22.
- Mount the ToF sensor facing down from a fixed position. Set `TOF_SENSOR_TO_FLOOR_CM` to the measured distance from the sensor to the floor.
- Calibrate `HX711_SCALE_FACTOR` against a known weight. The default `1.0` is a compile-time placeholder, not a calibrated scale factor. With `1.0`, place a known test mass on the tared platform and note the Serial Monitor's “reading with current scale factor” value. Calculate `new factor = current factor * reported reading / known mass in kg`, set that factor in `sensor_config.h`, and repeat until the displayed value matches. The sketch tares at startup, so the platform must be empty then.

Both sensor readings must pass their configured validity ranges before a data frame is sent. Values outside 10–300 kg or 50–250 cm are rejected.

For calibration only, use the separate `firmware/esp32_sensor_calibration/esp32_sensor_calibration.ino` sketch. With the platform empty at startup, send `W <known_weight_kg>` with a known test mass and `F <sensor_to_floor_cm>` with the measured mount distance. Copy its suggested values into `sensor_config.h`; the sketch does not save settings.

## UART protocol

Messages are newline-terminated ASCII:

```text
HB
DATA,<weight_kg>,<height_cm>
```

ESP32 #2 sends `HB` every 30 seconds, legacy `DATA` after a valid paired sensor sample, and one independent `SENSORS` status frame per sampling cycle (about once per second). ESP32 #1 accepts only exact 15-field `SENSORS` frames and numeric readings in the documented ranges. Component status becomes stale after five seconds without a new status frame. Each sensor also carries a valid-sample sequence number so the dashboard can detect duplicates and missed readings.

```text
SENSORS,<hxStatus>,<hxInitialized>,<weightAvailable>,<weightKg>,<weightSampleAt>,<weightCommunicationAt>,<weightSequence>,<tofStatus>,<tofInitialized>,<heightAvailable>,<heightCm>,<heightSampleAt>,<heightCommunicationAt>,<heightSequence>
```

Timestamps are ESP32 #2 uptime milliseconds. Boolean values are `0` or `1`; `weightKg` and `heightCm` must be ignored when their matching availability flag is `0`. Sequence numbers advance only on valid samples. HX711 readiness retry and ToF initialization/timeout retry settings are configurable in `sensor_config.h`.

## Measurement workflow status

The sketch does **not** scan or transmit student QR codes. The dashboard pairs the confirmed sensor readings with a manually selected existing student and supplies the timestamp and sequence numbers to the authenticated measurement API. ESP32 #1 checks those sequences against its recent UART history, calculates the averages, and stores only the confirmed weight, height, and BMI. Raw samples are not persisted. Do not integrate automatic student registration until the scanner payload and trusted source for all required profile fields are defined.
