#include <Arduino.h>
#include "config.h"
#include "wifi_manager.h"
#include "csv_database.h"
#include "web_server.h"
#include <math.h>
#include <stdlib.h>
#include <string.h>

// Global instances
WiFiAccessPoint ap;
CSVDatabase db;
ClinicWebServer webServer;
HardwareSerial sensorUart(2);
unsigned long lastSensorHeartbeat = 0;
unsigned long lastSensorReadingAt = 0;
float latestSensorWeightKg = NAN;
float latestSensorHeightCm = NAN;
bool sensorReadingReceived = false;

char latestHx711Status[16] = "INITIALIZING";
char latestTofStatus[16] = "INITIALIZING";
bool latestHx711Initialized = false;
bool latestTofInitialized = false;
bool latestWeightAvailable = false;
bool latestHeightAvailable = false;
float latestIndependentWeightKg = NAN;
float latestIndependentHeightCm = NAN;
unsigned long latestWeightSampleAt = 0;
unsigned long latestHeightSampleAt = 0;
unsigned long latestWeightSampleSequence = 0;
unsigned long latestHeightSampleSequence = 0;
unsigned long latestWeightCommunicationSampleAt = 0;
unsigned long latestHeightCommunicationSampleAt = 0;
unsigned long lastWeightCommunicationAt = 0;
unsigned long lastHeightCommunicationAt = 0;
unsigned long sensorStatusReceivedAt = 0;
bool sensorStatusReceived = false;
bool weightCommunicationReceived = false;
bool heightCommunicationReceived = false;
bool weightSampleReceived = false;
bool heightSampleReceived = false;

SensorReadingSample weightSampleHistory[SENSOR_SAMPLE_HISTORY_SIZE];
SensorReadingSample heightSampleHistory[SENSOR_SAMPLE_HISTORY_SIZE];
uint8_t weightSampleHistoryCount = 0;
uint8_t heightSampleHistoryCount = 0;

static char sensorUartLine[192];
static size_t sensorUartLineLength = 0;
static bool discardingSensorUartLine = false;

static void storeSensorSample(
    SensorReadingSample* history,
    uint8_t& count,
    const char* status,
    bool available,
    float value,
    unsigned long sequence
) {
    if (strcmp(status, "CONNECTED") != 0 || !available) {
        count = 0;
        return;
    }
    if (count > 0) {
        const unsigned long previousSequence = history[count - 1].sequence;
        if (sequence == previousSequence) return;
        if (sequence != previousSequence + 1) count = 0;
    }
    if (count == SENSOR_SAMPLE_HISTORY_SIZE) {
        memmove(history, history + 1, (SENSOR_SAMPLE_HISTORY_SIZE - 1) * sizeof(*history));
        count--;
    }
    history[count].value = value;
    history[count].sequence = sequence;
    count++;
}

static bool parseSensorValue(const char* text, float& value, const char*& end) {
    char* parsedEnd;
    value = strtof(text, &parsedEnd);
    end = parsedEnd;
    return parsedEnd != text && !isnan(value) && !isinf(value);
}

static bool parseUnsignedLong(const char* text, unsigned long& value) {
    if (!text || !*text || *text == '-') return false;
    char* parsedEnd;
    unsigned long parsed = strtoul(text, &parsedEnd, 10);
    if (parsedEnd == text || *parsedEnd != '\0') return false;
    value = parsed;
    return true;
}

static bool parseBooleanField(const char* text, bool& value) {
    if (strcmp(text, "0") == 0) {
        value = false;
        return true;
    }
    if (strcmp(text, "1") == 0) {
        value = true;
        return true;
    }
    return false;
}

static bool validSensorStatus(const char* status) {
    return strcmp(status, "INITIALIZING") == 0 ||
        strcmp(status, "CONNECTED") == 0 ||
        strcmp(status, "NOT_CONNECTED") == 0 ||
        strcmp(status, "TIMEOUT") == 0 ||
        strcmp(status, "ERROR") == 0;
}

static bool handleSensorStatusLine(char* line) {
    char* fields[16];
    char* savePointer = nullptr;
    size_t count = 0;
    for (char* field = strtok_r(line, ",", &savePointer);
         field && count < 16;
         field = strtok_r(nullptr, ",", &savePointer)) {
        fields[count++] = field;
    }
    if (count != 15 || strcmp(fields[0], "SENSORS") != 0 ||
        !validSensorStatus(fields[1]) || !validSensorStatus(fields[8])) {
        return false;
    }

    bool hxInitialized;
    bool weightAvailable;
    bool tofInitialized;
    bool heightAvailable;
    float weightKg;
    float heightCm;
    const char* weightEnd;
    const char* heightEnd;
    unsigned long weightSampleAt;
    unsigned long weightCommunicationAt;
    unsigned long weightSequence;
    unsigned long heightSampleAt;
    unsigned long heightCommunicationAt;
    unsigned long heightSequence;
    if (!parseBooleanField(fields[2], hxInitialized) ||
        !parseBooleanField(fields[3], weightAvailable) ||
        !parseSensorValue(fields[4], weightKg, weightEnd) || *weightEnd != '\0' ||
        !parseUnsignedLong(fields[5], weightSampleAt) ||
        !parseUnsignedLong(fields[6], weightCommunicationAt) ||
        !parseUnsignedLong(fields[7], weightSequence) ||
        !parseBooleanField(fields[9], tofInitialized) ||
        !parseBooleanField(fields[10], heightAvailable) ||
        !parseSensorValue(fields[11], heightCm, heightEnd) || *heightEnd != '\0' ||
        !parseUnsignedLong(fields[12], heightSampleAt) ||
        !parseUnsignedLong(fields[13], heightCommunicationAt) ||
        !parseUnsignedLong(fields[14], heightSequence) ||
        (weightAvailable && (weightKg < 10.0f || weightKg > 300.0f)) ||
        (heightAvailable && (heightCm < 50.0f || heightCm > 250.0f))) {
        return false;
    }

    storeSensorSample(
        weightSampleHistory, weightSampleHistoryCount, fields[1],
        weightAvailable, weightKg, weightSequence
    );
    storeSensorSample(
        heightSampleHistory, heightSampleHistoryCount, fields[8],
        heightAvailable, heightCm, heightSequence
    );

    strcpy(latestHx711Status, fields[1]);
    strcpy(latestTofStatus, fields[8]);
    latestHx711Initialized = hxInitialized;
    latestTofInitialized = tofInitialized;
    latestWeightAvailable = weightAvailable;
    latestHeightAvailable = heightAvailable;
    latestIndependentWeightKg = weightKg;
    latestIndependentHeightCm = heightCm;
    if (weightSequence == 0 && weightSampleAt == 0) {
        weightSampleReceived = false;
        latestWeightSampleSequence = 0;
        latestWeightSampleAt = 0;
    }
    if (heightSequence == 0 && heightSampleAt == 0) {
        heightSampleReceived = false;
        latestHeightSampleSequence = 0;
        latestHeightSampleAt = 0;
    }
    if (weightSequence != 0 &&
        (weightSequence != latestWeightSampleSequence || weightSampleAt != latestWeightSampleAt)) {
        weightSampleReceived = true;
    }
    if (heightSequence != 0 &&
        (heightSequence != latestHeightSampleSequence || heightSampleAt != latestHeightSampleAt)) {
        heightSampleReceived = true;
    }
    latestWeightSampleAt = weightSampleAt;
    latestHeightSampleAt = heightSampleAt;
    latestWeightSampleSequence = weightSequence;
    latestHeightSampleSequence = heightSequence;
    if (weightCommunicationAt != 0 &&
        weightCommunicationAt != latestWeightCommunicationSampleAt) {
        latestWeightCommunicationSampleAt = weightCommunicationAt;
        lastWeightCommunicationAt = millis();
        weightCommunicationReceived = true;
    }
    if (heightCommunicationAt != 0 &&
        heightCommunicationAt != latestHeightCommunicationSampleAt) {
        latestHeightCommunicationSampleAt = heightCommunicationAt;
        lastHeightCommunicationAt = millis();
        heightCommunicationReceived = true;
    }
    sensorStatusReceivedAt = millis();
    sensorStatusReceived = true;
    lastSensorHeartbeat = sensorStatusReceivedAt;
    return true;
}

static void handleSensorUartLine(char* line) {
    if (strcmp(line, "HB") == 0) {
        lastSensorHeartbeat = millis();
        return;
    }
    if (strncmp(line, "SENSORS,", 8) == 0) {
        if (!handleSensorStatusLine(line)) {
            Serial.println("Ignored invalid sensor status UART frame.");
        }
        return;
    }
    if (strncmp(line, "DATA,", 5) != 0) return;

    float weightKg;
    float heightCm;
    const char* weightEnd;
    const char* heightEnd;
    if (!parseSensorValue(line + 5, weightKg, weightEnd) || *weightEnd != ',' ||
        !parseSensorValue(weightEnd + 1, heightCm, heightEnd) || *heightEnd != '\0' ||
        weightKg < 10.0f || weightKg > 300.0f ||
        heightCm < 50.0f || heightCm > 250.0f) {
        Serial.println("Ignored invalid sensor UART data frame.");
        return;
    }

    latestSensorWeightKg = weightKg;
    latestSensorHeightCm = heightCm;
    sensorReadingReceived = true;
    lastSensorReadingAt = millis();
    lastSensorHeartbeat = lastSensorReadingAt;
}

static void handleSensorUart() {
    while (sensorUart.available()) {
        char character = static_cast<char>(sensorUart.read());
        if (character == '\n') {
            if (!discardingSensorUartLine && sensorUartLineLength > 0) {
                sensorUartLine[sensorUartLineLength] = '\0';
                handleSensorUartLine(sensorUartLine);
            }
            sensorUartLineLength = 0;
            discardingSensorUartLine = false;
        } else if (character != '\r') {
            if (sensorUartLineLength < sizeof(sensorUartLine) - 1) {
                sensorUartLine[sensorUartLineLength++] = character;
            } else {
                sensorUartLineLength = 0;
                discardingSensorUartLine = true;
            }
        }
    }
}

void setup() {
    Serial.begin(115200);
    delay(1000);
    sensorUart.begin(SERVER_UART_BAUD, SERIAL_8N1, SERVER_UART_RX_PIN, SERVER_UART_TX_PIN);

    Serial.println(F("\n=== School Clinic BMI System - ESP32 #1 ==="));
    Serial.printf("Project: %s v%s\n", PROJECT_NAME, VERSION);
    Serial.println("Sensor UART ready; connect TX/RX crosswise and share ground.");

    // Initialize SD card
    Serial.println("Initializing microSD card...");
    if (!db.begin()) {
        Serial.println("FATAL: SD card initialization failed; check the card and SPI pin configuration.");
        while (true) delay(1000);
    }
    if (!db.initializeCSVFiles()) {
        Serial.println("FATAL: Could not initialize all CSV files on the SD card.");
        while (true) delay(1000);
    }
    Serial.println("microSD card ready");

    // Initialize Wi-Fi Access Point
    Serial.println("Setting up Wi-Fi Access Point...");
    if (!ap.setupAP()) {
        Serial.println("FATAL: Wi-Fi access point startup failed.");
        while (true) delay(1000);
    }

    // Initialize web server and routes
    webServer.begin();

    Serial.printf("AP IP: %s\n", ap.getLocalIP().c_str());
    Serial.println("System ready - waiting for connections");
    Serial.println("Waiting for ESP32 #2 sensor readings over UART (QR scanning is not integrated).");
}

void loop() {
    handleSensorUart();

    // Handle web server clients
    webServer.handleClient();

    // Monitor connection status
    int stationCount = ap.getConnectedStationCount();
    // Serial.printf("Connected stations: %d\n", stationCount);

    // Brief delay to prevent watchdog issues
    delay(1);
}