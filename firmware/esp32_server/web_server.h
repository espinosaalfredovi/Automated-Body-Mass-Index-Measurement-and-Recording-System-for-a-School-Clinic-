#ifndef WEB_SERVER_H
#define WEB_SERVER_H

#include "config.h"
#include "csv_database.h"
#include <WebServer.h>
#include <WiFi.h>
#include <esp_random.h>
#include <math.h>
#include <limits.h>
#include <stdio.h>
#include <stdlib.h>
#include <time.h>
#include <mbedtls/md.h>
#include <mbedtls/pkcs5.h>
#include <mbedtls/version.h>
#include <vector>

extern CSVDatabase db;
extern unsigned long lastSensorHeartbeat;
extern unsigned long lastSensorReadingAt;
extern float latestSensorWeightKg;
extern float latestSensorHeightCm;
extern bool sensorReadingReceived;
extern char latestHx711Status[16];
extern char latestTofStatus[16];
extern bool latestHx711Initialized;
extern bool latestTofInitialized;
extern bool latestWeightAvailable;
extern bool latestHeightAvailable;
extern float latestIndependentWeightKg;
extern float latestIndependentHeightCm;
extern unsigned long latestWeightSampleAt;
extern unsigned long latestHeightSampleAt;
extern unsigned long latestWeightSampleSequence;
extern unsigned long latestHeightSampleSequence;
extern unsigned long lastWeightCommunicationAt;
extern unsigned long lastHeightCommunicationAt;
extern unsigned long sensorStatusReceivedAt;
extern bool sensorStatusReceived;
extern bool weightCommunicationReceived;
extern bool heightCommunicationReceived;
extern bool weightSampleReceived;
extern bool heightSampleReceived;

struct SensorReadingSample {
    float value;
    unsigned long sequence;
};

extern SensorReadingSample weightSampleHistory[SENSOR_SAMPLE_HISTORY_SIZE];
extern SensorReadingSample heightSampleHistory[SENSOR_SAMPLE_HISTORY_SIZE];
extern uint8_t weightSampleHistoryCount;
extern uint8_t heightSampleHistoryCount;

class ClinicWebServer {
public:
    ClinicWebServer() : server(HTTP_PORT) {}

    void begin() {
        const char* requestHeaders[] = {"Cookie"};
        server.collectHeaders(requestHeaders, 1);
        server.on("/", HTTP_GET, [this]() { serveFrontend("/index.html"); });
        server.on("/api/auth/login", HTTP_POST, [this]() { handleLogin(); });
        server.on("/api/auth/session", HTTP_GET, [this]() { handleAuthSession(); });
        server.on("/api/auth/logout", HTTP_POST, [this]() { handleLogout(); });
        server.on("/api/activity-logs", HTTP_GET, [this]() { handleActivityLogs(); });
        server.on("/api/users", HTTP_GET, [this]() { handleUsersGet(); });
        server.on("/api/users", HTTP_POST, [this]() { handleUserCreate(); });
        server.on("/api/users", HTTP_PUT, [this]() { handleUserUpdate(); });
        server.on("/api/users", HTTP_DELETE, [this]() { handleUserDisable(); });
        server.on("/api/dashboard/stats", HTTP_GET, [this]() { handleStats(); });
        server.on("/api/students", HTTP_GET, [this]() { handleStudents(); });
        server.on("/api/students", HTTP_POST, [this]() { handleStudentCreate(); });
        server.on("/api/measurements", HTTP_GET, [this]() { handleMeasurements(); });
        server.on("/api/measurements", HTTP_POST, [this]() { handleMeasurementCreate(); });
        server.on("/api/measurement/completed", HTTP_POST, [this]() { handleMeasurementCreate(); });
        server.on("/api/devices/status", HTTP_GET, [this]() { handleDeviceStatus(); });
        server.on("/api/research/accuracy", HTTP_GET, [this]() { handleAccuracyGet(); });
        server.on("/api/research/evaluations", HTTP_POST, [this]() { handleAccuracyCreate(); });
        server.on("/api/device/heartbeat", HTTP_GET, [this]() { handleHeartbeat(); });
        server.on("/api/student/lookup", HTTP_GET, [this]() { handleStudentLookup(); });
        server.on("/api/event/qr_scan", HTTP_GET, [this]() { handleStudentLookup(); });
        server.onNotFound([this]() { handleNotFound(); });
        server.begin();
    }

    void handleClient() {
        server.handleClient();
    }

private:
    struct BrowserSession {
        String token;
        String id;
        String username;
        String fullName;
        String role;
        unsigned long createdAt;
    };

    struct StudentSummary {
        String id;
        String name;
        String gradeLevel;
    };

    WebServer server;
    char recordBuffer[100][384];
    std::vector<BrowserSession> browserSessions;
    uint8_t failedLoginAttempts = 0;
    unsigned long loginLockoutStartedAt = 0;
    bool loginLocked = false;
    bool hasSavedSensorSequences = false;
    unsigned long lastSavedWeightSequence = 0;
    unsigned long lastSavedHeightSequence = 0;

    String jsonEscape(const String& value) {
        String result;
        result.reserve(value.length() + 8);
        for (unsigned int i = 0; i < value.length(); i++) {
            unsigned char c = static_cast<unsigned char>(value[i]);
            if (c == '"' || c == '\\') {
                result += '\\';
                result += static_cast<char>(c);
            } else if (c == '\b') {
                result += F("\\b");
            } else if (c == '\f') {
                result += F("\\f");
            } else if (c == '\n') {
                result += F("\\n");
            } else if (c == '\r') {
                result += F("\\r");
            } else if (c == '\t') {
                result += F("\\t");
            } else if (c < 0x20) {
                const char hex[] = "0123456789abcdef";
                result += F("\\u00");
                result += hex[c >> 4];
                result += hex[c & 0x0f];
            } else {
                result += static_cast<char>(c);
            }
        }
        return result;
    }

    String jsonString(const String& source, const char* key) {
        String marker = String("\"") + key + "\"";
        int position = source.indexOf(marker);
        if (position < 0) return "";
        position = source.indexOf(':', position + marker.length());
        if (position < 0) return "";
        position++;
        while (position < source.length() && (source[position] == ' ' || source[position] == '\t')) position++;
        if (position >= source.length() || source[position] != '"') return "";
        position++;
        String result;
        while (position < source.length()) {
            char c = source[position++];
            if (c == '"') break;
            if (c == '\\' && position < source.length()) c = source[position++];
            result += c;
        }
        return result;
    }

    bool jsonHasKey(const String& source, const char* key) {
        return source.indexOf(String("\"") + key + "\"") >= 0;
    }

    float jsonNumber(const String& source, const char* key) {
        String marker = String("\"") + key + "\"";
        int position = source.indexOf(marker);
        if (position < 0) return NAN;
        position = source.indexOf(':', position + marker.length());
        if (position < 0) return NAN;
        position++;
        while (position < source.length() && (source[position] == ' ' || source[position] == '\t')) position++;
        return source.substring(position).toFloat();
    }

    bool jsonNumberArray(
        const String& source,
        const char* key,
        double* output,
        size_t expectedCount
    ) {
        String marker = String("\"") + key + "\"";
        int position = source.indexOf(marker);
        if (position < 0) return false;
        position = source.indexOf(':', position + marker.length());
        if (position < 0) return false;
        position++;
        while (position < source.length() &&
            (source[position] == ' ' || source[position] == '\t' ||
                source[position] == '\r' || source[position] == '\n')) position++;
        if (position >= source.length() || source[position++] != '[') return false;

        for (size_t i = 0; i < expectedCount; i++) {
            while (position < source.length() &&
                (source[position] == ' ' || source[position] == '\t' ||
                    source[position] == '\r' || source[position] == '\n')) position++;
            const char* start = source.c_str() + position;
            char* end;
            output[i] = strtod(start, &end);
            if (end == start || !isfinite(output[i])) return false;
            position = static_cast<int>(end - source.c_str());
            while (position < source.length() &&
                (source[position] == ' ' || source[position] == '\t' ||
                    source[position] == '\r' || source[position] == '\n')) position++;
            const char delimiter = i + 1 == expectedCount ? ']' : ',';
            if (position >= source.length() || source[position++] != delimiter) return false;
        }
        return true;
    }

    bool sensorHistoryAverage(
        const SensorReadingSample* history,
        uint8_t historyCount,
        const double* requestedSequences,
        double minimum,
        double maximum,
        double tolerance,
        double& average,
        double& lowestValue,
        double& highestValue
    ) {
        if (historyCount < MEASUREMENT_REQUIRED_READINGS) return false;
        unsigned long sequences[MEASUREMENT_REQUIRED_READINGS];
        for (size_t i = 0; i < MEASUREMENT_REQUIRED_READINGS; i++) {
            if (requestedSequences[i] < 0 ||
                requestedSequences[i] > static_cast<double>(ULONG_MAX) ||
                floor(requestedSequences[i]) != requestedSequences[i]) {
                return false;
            }
            sequences[i] = static_cast<unsigned long>(requestedSequences[i]);
            if (i > 0 && sequences[i] != sequences[i - 1] + 1) return false;
        }

        size_t start = historyCount;
        for (size_t i = 0; i + MEASUREMENT_REQUIRED_READINGS <= historyCount; i++) {
            if (history[i].sequence == sequences[0]) {
                start = i;
                break;
            }
        }
        if (start == historyCount) return false;

        double total = 0;
        lowestValue = maximum;
        highestValue = minimum;
        for (size_t i = 0; i < MEASUREMENT_REQUIRED_READINGS; i++) {
            const double value = history[start + i].value;
            if (history[start + i].sequence != sequences[i] ||
                value < minimum || value > maximum) {
                return false;
            }
            total += value;
            if (value < lowestValue) lowestValue = value;
            if (value > highestValue) highestValue = value;
        }
        if (highestValue - lowestValue > tolerance) return false;
        average = total / MEASUREMENT_REQUIRED_READINGS;
        return true;
    }

    bool confirmedSensorAverages(
        const String& payload,
        float& weight,
        float& height,
        unsigned long& weightSequenceStart,
        unsigned long& weightSequenceEnd,
        unsigned long& heightSequenceStart,
        unsigned long& heightSequenceEnd
    ) {
        double weightSequences[MEASUREMENT_REQUIRED_READINGS];
        double heightSequences[MEASUREMENT_REQUIRED_READINGS];
        if (!jsonNumberArray(payload, "weightSequences", weightSequences, MEASUREMENT_REQUIRED_READINGS) ||
            !jsonNumberArray(payload, "heightSequences", heightSequences, MEASUREMENT_REQUIRED_READINGS) ||
            !sensorStatusReceived || millis() - sensorStatusReceivedAt >= 5000UL ||
            !latestWeightAvailable || !latestHeightAvailable ||
            strcmp(latestHx711Status, "CONNECTED") != 0 ||
            strcmp(latestTofStatus, "CONNECTED") != 0) {
            return false;
        }

        double weightAverage;
        double heightAverage;
        double weightLowest;
        double weightHighest;
        double heightLowest;
        double heightHighest;
        if (!sensorHistoryAverage(
                weightSampleHistory, weightSampleHistoryCount, weightSequences,
                10.0, 300.0, WEIGHT_STABILITY_TOLERANCE_KG,
                weightAverage, weightLowest, weightHighest) ||
            !sensorHistoryAverage(
                heightSampleHistory, heightSampleHistoryCount, heightSequences,
                50.0, 250.0, HEIGHT_STABILITY_TOLERANCE_CM,
                heightAverage, heightLowest, heightHighest)) {
            return false;
        }
        if (latestWeightSampleSequence < static_cast<unsigned long>(weightSequences[MEASUREMENT_REQUIRED_READINGS - 1]) ||
            latestWeightSampleSequence - static_cast<unsigned long>(weightSequences[MEASUREMENT_REQUIRED_READINGS - 1]) > 1 ||
            latestHeightSampleSequence < static_cast<unsigned long>(heightSequences[MEASUREMENT_REQUIRED_READINGS - 1]) ||
            latestHeightSampleSequence - static_cast<unsigned long>(heightSequences[MEASUREMENT_REQUIRED_READINGS - 1]) > 1 ||
            fmax(weightHighest, latestIndependentWeightKg) -
                fmin(weightLowest, latestIndependentWeightKg) > WEIGHT_STABILITY_TOLERANCE_KG ||
            fmax(heightHighest, latestIndependentHeightCm) -
                fmin(heightLowest, latestIndependentHeightCm) > HEIGHT_STABILITY_TOLERANCE_CM) {
            return false;
        }
        weight = static_cast<float>(round(weightAverage * 10.0) / 10.0);
        height = static_cast<float>(round(heightAverage * 10.0) / 10.0);
        weightSequenceStart = static_cast<unsigned long>(weightSequences[0]);
        weightSequenceEnd = static_cast<unsigned long>(
            weightSequences[MEASUREMENT_REQUIRED_READINGS - 1]
        );
        heightSequenceStart = static_cast<unsigned long>(heightSequences[0]);
        heightSequenceEnd = static_cast<unsigned long>(
            heightSequences[MEASUREMENT_REQUIRED_READINGS - 1]
        );
        return weight >= 10.0f && weight <= 300.0f &&
            height >= 50.0f && height <= 250.0f;
    }

    std::vector<String> splitCsv(const String& line) {
        std::vector<String> fields;
        String value;
        bool quoted = false;
        for (unsigned int i = 0; i < line.length(); i++) {
            char c = line[i];
            if (c == '"' && quoted && i + 1 < line.length() && line[i + 1] == '"') {
                value += '"';
                i++;
            } else if (c == '"') {
                quoted = !quoted;
            } else if (c == ',' && !quoted) {
                fields.push_back(value);
                value = "";
            } else {
                value += c;
            }
        }
        fields.push_back(value);
        return fields;
    }

    bool validText(const String& value, size_t maxLength, bool required) {
        if ((required && value.length() == 0) || value.length() > maxLength) return false;
        for (unsigned int i = 0; i < value.length(); i++) {
            unsigned char c = static_cast<unsigned char>(value[i]);
            if (c < 0x20 || c == 0x7f) return false;
        }
        return true;
    }

    bool validIdentifier(const String& value) {
        if (value.length() == 0 || value.length() > 64) return false;
        for (unsigned int i = 0; i < value.length(); i++) {
            char c = value[i];
            if (!((c >= 'a' && c <= 'z') || (c >= 'A' && c <= 'Z') ||
                (c >= '0' && c <= '9') || c == '-' || c == '_' || c == '.')) return false;
        }
        return true;
    }

    bool parseFiniteNumber(const String& value, double& result) {
        if (value.length() == 0) return false;
        char* end = NULL;
        result = strtod(value.c_str(), &end);
        return end != value.c_str() && *end == '\0' && !isnan(result) && !isinf(result);
    }

    bool isoDateToDays(const String& value, long& days) {
        if (value.length() != 10 || value[4] != '-' || value[7] != '-') return false;
        for (unsigned int i = 0; i < value.length(); i++) {
            if (i == 4 || i == 7) continue;
            if (value[i] < '0' || value[i] > '9') return false;
        }
        int year = value.substring(0, 4).toInt();
        unsigned int month = value.substring(5, 7).toInt();
        unsigned int day = value.substring(8, 10).toInt();
        if (month < 1 || month > 12 || day < 1) return false;
        const uint8_t monthDays[] = {31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31};
        unsigned int maxDay = monthDays[month - 1];
        bool leap = (year % 4 == 0 && year % 100 != 0) || year % 400 == 0;
        if (month == 2 && leap) maxDay++;
        if (day > maxDay) return false;

        year -= month <= 2;
        long era = (year >= 0 ? year : year - 399) / 400;
        unsigned int yearOfEra = static_cast<unsigned int>(year - era * 400);
        unsigned int shiftedMonth = month > 2 ? month - 3 : month + 9;
        unsigned int dayOfYear = (153 * shiftedMonth + 2) / 5 + day - 1;
        long dayOfEra = yearOfEra * 365 + yearOfEra / 4 - yearOfEra / 100 + dayOfYear;
        days = era * 146097 + dayOfEra - 719468;
        return true;
    }

    String daysToIsoDate(long days) {
        days += 719468;
        long era = (days >= 0 ? days : days - 146096) / 146097;
        unsigned int dayOfEra = static_cast<unsigned int>(days - era * 146097);
        unsigned int yearOfEra =
            (dayOfEra - dayOfEra / 1460 + dayOfEra / 36524 - dayOfEra / 146096) / 365;
        long year = static_cast<long>(yearOfEra) + era * 400;
        unsigned int dayOfYear = dayOfEra -
            (365 * yearOfEra + yearOfEra / 4 - yearOfEra / 100);
        unsigned int monthPrime = (5 * dayOfYear + 2) / 153;
        unsigned int day = dayOfYear - (153 * monthPrime + 2) / 5 + 1;
        unsigned int month = monthPrime < 10 ? monthPrime + 3 : monthPrime - 9;
        year += month <= 2;
        char date[11];
        snprintf(date, sizeof(date), "%04ld-%02u-%02u", year, month, day);
        return String(date);
    }

    bool validateCsvFile(const char* filePath, const char* expectedHeader,
        size_t expectedFields, int maxRecords, int& count) {
        File file = SD.open(filePath, FILE_READ);
        if (!file) {
            sendJson(500, "{\"success\":false,\"message\":\"Could not read the CSV data from the SD card.\"}");
            return false;
        }

        String header = file.readStringUntil('\n');
        header.trim();
        if (header != expectedHeader) {
            file.close();
            sendJson(500, "{\"success\":false,\"message\":\"The CSV data header is invalid.\"}");
            return false;
        }

        count = 0;
        while (file.available()) {
            String line = file.readStringUntil('\n');
            line.trim();
            if (line.length() == 0) continue;
            if (splitCsv(line).size() != expectedFields) {
                file.close();
                sendJson(500, "{\"success\":false,\"message\":\"A CSV data row has an invalid number of fields.\"}");
                return false;
            }
            if (++count > maxRecords) {
                file.close();
                sendJson(507, "{\"success\":false,\"message\":\"The CSV table exceeds the supported record limit.\"}");
                return false;
            }
        }
        file.close();
        return true;
    }

    bool decodeHex(const String& hex, uint8_t* output, size_t outputLength) {
        if (hex.length() != outputLength * 2) return false;
        for (size_t i = 0; i < outputLength; i++) {
            char high = hex[i * 2];
            char low = hex[i * 2 + 1];
            int highValue = hexValue(high);
            int lowValue = hexValue(low);
            if (highValue < 0 || lowValue < 0) return false;
            output[i] = static_cast<uint8_t>((highValue << 4) | lowValue);
        }
        return true;
    }

    int hexValue(char value) {
        if (value >= '0' && value <= '9') return value - '0';
        if (value >= 'a' && value <= 'f') return value - 'a' + 10;
        if (value >= 'A' && value <= 'F') return value - 'A' + 10;
        return -1;
    }

    bool verifyPasswordHash(const String& password, const String& encodedHash) {
        const String prefix = "pbkdf2_sha256$";
        if (password.length() > 128 || !encodedHash.startsWith(prefix)) return false;

        int iterationsEnd = encodedHash.indexOf('$', prefix.length());
        if (iterationsEnd < 0) return false;
        int saltEnd = encodedHash.indexOf('$', iterationsEnd + 1);
        if (saltEnd < 0 || encodedHash.indexOf('$', saltEnd + 1) >= 0) return false;
        if (encodedHash.substring(prefix.length(), iterationsEnd) != String(AUTH_PBKDF2_ITERATIONS)) return false;

        uint8_t salt[16];
        uint8_t expected[32];
        uint8_t actual[32];
        if (!decodeHex(encodedHash.substring(iterationsEnd + 1, saltEnd), salt, sizeof(salt)) ||
            !decodeHex(encodedHash.substring(saltEnd + 1), expected, sizeof(expected))) {
            return false;
        }

        if (!derivePasswordKey(password, salt, actual)) return false;

        volatile uint8_t difference = 0;
        for (size_t i = 0; i < sizeof(actual); i++) difference |= actual[i] ^ expected[i];
        return difference == 0;
    }

    bool derivePasswordKey(const String& password, const uint8_t* salt, uint8_t* output) {
        int result;
#if MBEDTLS_VERSION_NUMBER >= 0x03060000
        result = mbedtls_pkcs5_pbkdf2_hmac_ext(
            MBEDTLS_MD_SHA256,
            reinterpret_cast<const unsigned char*>(password.c_str()),
            password.length(),
            salt,
            16,
            AUTH_PBKDF2_ITERATIONS,
            32,
            output
        );
#else
        mbedtls_md_context_t context;
        mbedtls_md_init(&context);
        const mbedtls_md_info_t* mdInfo = mbedtls_md_info_from_type(MBEDTLS_MD_SHA256);
        result = mdInfo ? mbedtls_md_setup(&context, mdInfo, 1) : -1;
        if (result == 0) {
            result = mbedtls_pkcs5_pbkdf2_hmac(
                &context,
                reinterpret_cast<const unsigned char*>(password.c_str()),
                password.length(),
                salt,
                16,
                AUTH_PBKDF2_ITERATIONS,
                32,
                output
            );
        }
        mbedtls_md_free(&context);
#endif
        return result == 0;
    }

    String encodeHex(const uint8_t* value, size_t length) {
        String encoded;
        encoded.reserve(length * 2);
        const char hex[] = "0123456789abcdef";
        for (size_t i = 0; i < length; i++) {
            encoded += hex[value[i] >> 4];
            encoded += hex[value[i] & 0x0f];
        }
        return encoded;
    }

    String createPasswordHash(const String& password) {
        uint8_t salt[16];
        uint8_t key[32];
        esp_fill_random(salt, sizeof(salt));
        if (!derivePasswordKey(password, salt, key)) return "";
        return String("pbkdf2_sha256$") + String(AUTH_PBKDF2_ITERATIONS) +
            "$" + encodeHex(salt, sizeof(salt)) + "$" + encodeHex(key, sizeof(key));
    }

    bool findAccount(const String& username, BrowserSession& account, String& passwordHash) {
        int count = db.readRecords(USERS_CSV, recordBuffer, MAX_USERS);
        if (count < 0) return false;
        for (int i = 0; i < count; i++) {
            std::vector<String> fields = splitCsv(String(recordBuffer[i]));
            if (fields.size() < 7) continue;

            String storedUsername = fields[1];
            String role = fields[4];
            String status = fields[5];
            storedUsername.trim();
            role.trim();
            status.trim();
            role.toLowerCase();
            status.toLowerCase();
            if (storedUsername != username ||
                (role != ROLE_STAFF && role != ROLE_DOCTOR && role != ROLE_ADMIN && role != ROLE_SUPERADMIN) ||
                (status != "active" && status != "enabled")) {
                continue;
            }

            account.id = fields[0];
            account.username = storedUsername;
            account.fullName = fields[3];
            account.role = role;
            passwordHash = fields[2];
            return true;
        }
        return false;
    }

    bool loadUserRecords(String records[MAX_USERS], int& count) {
        if (!SD.exists(USERS_CSV)) {
            sendJson(503, "{\"success\":false,\"message\":\"The users.csv account file is not available on the SD card.\"}");
            return false;
        }
        File usersFile = SD.open(USERS_CSV, FILE_READ);
        if (!usersFile) {
            sendJson(500, "{\"success\":false,\"message\":\"Could not read users.csv.\"}");
            return false;
        }
        usersFile.close();

        int total = db.getRecordCount(USERS_CSV);
        if (total < 0) {
            sendJson(500, "{\"success\":false,\"message\":\"Could not count account records.\"}");
            return false;
        }
        if (total > MAX_USERS) {
            sendJson(409, "{\"success\":false,\"message\":\"The account list exceeds the configured limit.\"}");
            return false;
        }
        count = db.readRecords(USERS_CSV, recordBuffer, MAX_USERS);
        if (count < 0 || count != total) {
            sendJson(500, "{\"success\":false,\"message\":\"Could not read all account records.\"}");
            return false;
        }
        for (int i = 0; i < count; i++) {
            if (splitCsv(String(recordBuffer[i])).size() != 7) {
                sendJson(500, "{\"success\":false,\"message\":\"A users.csv row has an invalid number of fields.\"}");
                return false;
            }
            records[i] = recordBuffer[i];
        }
        return true;
    }

    bool validUsername(const String& username) {
        if (username.length() < 3 || username.length() > 32) return false;
        for (unsigned int i = 0; i < username.length(); i++) {
            char c = username[i];
            if (!((c >= 'a' && c <= 'z') || (c >= '0' && c <= '9') ||
                c == '.' || c == '_' || c == '-')) {
                return false;
            }
        }
        return true;
    }

    bool validFullName(const String& fullName) {
        if (fullName.length() == 0 || fullName.length() > 64) return false;
        for (unsigned int i = 0; i < fullName.length(); i++) {
            char c = fullName[i];
            if (c < 32 || c == 127) return false;
        }
        return true;
    }

    bool validRole(const String& role) {
        return role == ROLE_STAFF || role == ROLE_DOCTOR || role == ROLE_ADMIN || role == ROLE_SUPERADMIN;
    }

    bool validCreatedAt(const String& createdAt) {
        if (createdAt.length() != 24 || createdAt[4] != '-' || createdAt[7] != '-' ||
            createdAt[10] != 'T' || createdAt[13] != ':' || createdAt[16] != ':' ||
            createdAt[19] != '.' || createdAt[23] != 'Z') {
            return false;
        }
        for (unsigned int i = 0; i < createdAt.length(); i++) {
            if (i == 4 || i == 7 || i == 10 || i == 13 || i == 16 || i == 19 || i == 23) continue;
            if (createdAt[i] < '0' || createdAt[i] > '9') return false;
        }
        long dateDays;
        return isoDateToDays(createdAt.substring(0, 10), dateDays) &&
            createdAt.substring(11, 13).toInt() <= 23 &&
            createdAt.substring(14, 16).toInt() <= 59 &&
            createdAt.substring(17, 19).toInt() <= 59;
    }

    String csvField(const String& value) {
        String escaped = "\"";
        for (unsigned int i = 0; i < value.length(); i++) {
            if (value[i] == '"') escaped += '"';
            escaped += value[i];
        }
        escaped += '"';
        return escaped;
    }

    String utcTimestamp() {
        time_t now = time(nullptr);
        if (now < 1609459200) return "";
        struct tm utc;
        if (!gmtime_r(&now, &utc)) return "";
        char timestamp[21];
        if (strftime(timestamp, sizeof(timestamp), "%Y-%m-%dT%H:%M:%SZ", &utc) == 0) return "";
        return String(timestamp);
    }

    bool writeActivityLog(const String& event, const String& actor,
        const String& target, const String& details) {
        String metadata = String("{\"actor\":\"") + jsonEscape(actor) +
            "\",\"target\":\"" + jsonEscape(target) +
            "\",\"details\":\"" + jsonEscape(details) + "\"}";
        String record = csvField(String("LOG-") + String(millis()) + "-" + String(esp_random())) +
            "," + csvField(utcTimestamp()) + "," + csvField(event) + "," + csvField(metadata);
        return db.appendRecord(LOGS_CSV, record.c_str());
    }

    void recordActivity(const String& event, const String& actor,
        const String& target, const String& details) {
        if (!writeActivityLog(event, actor, target, details)) {
            Serial.println("Warning: could not append activity to logs.csv.");
        }
    }

    String currentBrowserUsername() {
        BrowserSession session;
        return getBrowserSession(session) ? session.username : "";
    }

    String userCsvRecord(
        const String& id,
        const String& username,
        const String& passwordHash,
        const String& fullName,
        const String& role,
        const String& status,
        const String& createdAt
    ) {
        return csvField(id) + "," + csvField(username) + "," + csvField(passwordHash) +
            "," + csvField(fullName) + "," + csvField(role) + "," +
            csvField(status) + "," + csvField(createdAt);
    }

    bool usernameExists(const String records[MAX_USERS], int count, const String& username) {
        String normalized = username;
        normalized.toLowerCase();
        String builtInUsername = CLINIC_SUPERADMIN_USERNAME;
        builtInUsername.toLowerCase();
        if (normalized == builtInUsername) return true;

        for (int i = 0; i < count; i++) {
            std::vector<String> fields = splitCsv(records[i]);
            String existing = fields[1];
            existing.trim();
            existing.toLowerCase();
            if (existing == normalized) return true;
        }
        return false;
    }

    void revokeSessionsForUser(const String& userId) {
        for (size_t i = 0; i < browserSessions.size();) {
            if (browserSessions[i].id == userId) {
                browserSessions.erase(browserSessions.begin() + i);
            } else {
                i++;
            }
        }
    }

    String requestSessionToken() {
        String cookies = server.header("Cookie");
        int start = 0;
        while (start < cookies.length()) {
            int end = cookies.indexOf(';', start);
            if (end < 0) end = cookies.length();
            String cookie = cookies.substring(start, end);
            cookie.trim();
            if (cookie.startsWith("bmi_session=")) return cookie.substring(12);
            start = end + 1;
        }
        return "";
    }

    void removeExpiredSessions() {
        unsigned long now = millis();
        for (size_t i = 0; i < browserSessions.size();) {
            if (now - browserSessions[i].createdAt >= SESSION_TIMEOUT) {
                browserSessions.erase(browserSessions.begin() + i);
            } else {
                i++;
            }
        }
    }

    bool getBrowserSession(BrowserSession& result) {
        String token = requestSessionToken();
        if (token.length() != 64) return false;
        removeExpiredSessions();
        for (size_t i = 0; i < browserSessions.size(); i++) {
            if (browserSessions[i].token == token) {
                result = browserSessions[i];
                return true;
            }
        }
        return false;
    }

    bool requireBrowserAuth() {
        BrowserSession session;
        if (getBrowserSession(session)) return true;
        sendJson(401, "{\"success\":false,\"message\":\"Sign in is required.\"}");
        return false;
    }

    bool requireSuperadmin() {
        BrowserSession session;
        if (!getBrowserSession(session)) {
            sendJson(401, "{\"success\":false,\"message\":\"Sign in is required.\"}");
            return false;
        }
        if (session.role != ROLE_SUPERADMIN) {
            sendJson(403, "{\"success\":false,\"message\":\"Only a superadmin can manage user accounts.\"}");
            return false;
        }
        return true;
    }

    bool requireActivityLogsAccess() {
        BrowserSession session;
        if (!getBrowserSession(session) || session.role != ROLE_SUPERADMIN) {
            sendJson(403, "{\"success\":false,\"message\":\"Access Denied (403): Superadmin access required.\"}");
            return false;
        }
        return true;
    }

    String createSessionToken() {
        uint8_t randomBytes[32];
        esp_fill_random(randomBytes, sizeof(randomBytes));
        String token;
        token.reserve(sizeof(randomBytes) * 2);
        const char hex[] = "0123456789abcdef";
        for (size_t i = 0; i < sizeof(randomBytes); i++) {
            token += hex[randomBytes[i] >> 4];
            token += hex[randomBytes[i] & 0x0f];
        }
        return token;
    }

    void sendJson(int status, const String& body) {
        server.sendHeader("Cache-Control", "no-store");
        server.send(status, "application/json", body);
    }

    void beginJsonArray() {
        server.setContentLength(CONTENT_LENGTH_UNKNOWN);
        server.sendHeader("Cache-Control", "no-store");
        server.send(200, "application/json", "");
        server.sendContent("[");
    }

    void endJsonArray() {
        server.sendContent("]");
        server.sendContent("");
    }

    bool loginIsLocked() {
        if (!loginLocked) return false;
        if (millis() - loginLockoutStartedAt < LOGIN_LOCKOUT_DURATION) return true;
        loginLocked = false;
        failedLoginAttempts = 0;
        return false;
    }

    void handleAuthSession() {
        BrowserSession session;
        if (!getBrowserSession(session)) {
            sendJson(200, "{\"authenticated\":false}");
            return;
        }
        sendJson(200, String("{\"authenticated\":true,\"user\":{\"id\":\"") +
            jsonEscape(session.id) + "\",\"username\":\"" + jsonEscape(session.username) +
            "\",\"fullName\":\"" + jsonEscape(session.fullName) +
            "\",\"role\":\"" + jsonEscape(session.role) + "\"}}");
    }

    void handleLogout() {
        String token = requestSessionToken();
        for (size_t i = 0; i < browserSessions.size(); i++) {
            if (browserSessions[i].token == token) {
                recordActivity("logout", browserSessions[i].username, "auth", "");
                browserSessions.erase(browserSessions.begin() + i);
                break;
            }
        }
        server.sendHeader("Set-Cookie", "bmi_session=; HttpOnly; SameSite=Strict; Path=/; Max-Age=0");
        sendJson(200, "{\"success\":true}");
    }

    void handleActivityLogs() {
        if (!requireActivityLogsAccess()) return;

        File file = SD.open(LOGS_CSV, FILE_READ);
        if (!file) {
            sendJson(500, "{\"success\":false,\"message\":\"Could not read logs.csv.\"}");
            return;
        }
        String header = file.readStringUntil('\n');
        header.trim();
        if (header != "log_id,timestamp,event,details") {
            file.close();
            sendJson(500, "{\"success\":false,\"message\":\"The logs.csv header is invalid.\"}");
            return;
        }
        unsigned long totalRecords = 0;
        while (file.available()) {
            String line = file.readStringUntil('\n');
            line.trim();
            if (line.length() == 0) continue;
            if (line.length() > 383) {
                file.close();
                sendJson(500, "{\"success\":false,\"message\":\"A log row exceeds the supported size.\"}");
                return;
            }
            line.toCharArray(recordBuffer[totalRecords % 100], 384);
            totalRecords++;
        }
        file.close();
        int count = totalRecords < 100 ? static_cast<int>(totalRecords) : 100;
        for (int i = 0; i < count; i++) {
            unsigned long slot = (totalRecords - count + i) % 100;
            if (splitCsv(String(recordBuffer[slot])).size() != 4) {
                sendJson(500, "{\"success\":false,\"message\":\"A log row has an invalid number of fields.\"}");
                return;
            }
        }

        beginJsonArray();
        bool first = true;
        for (int i = count - 1; i >= 0; i--) {
            unsigned long slot = (totalRecords - count + i) % 100;
            std::vector<String> fields = splitCsv(String(recordBuffer[slot]));
            String metadata = fields[3];
            bool hasMetadata = jsonHasKey(metadata, "actor") || jsonHasKey(metadata, "target")
                || jsonHasKey(metadata, "details");
            String actor = hasMetadata ? jsonString(metadata, "actor") : "";
            String target = hasMetadata ? jsonString(metadata, "target") : "";
            String details = hasMetadata ? jsonString(metadata, "details") : metadata;
            String row = String(first ? "" : ",") + "{\"date\":\"" + jsonEscape(fields[1]) +
                "\",\"actor\":\"" + jsonEscape(actor.length() ? actor : "—") +
                "\",\"action\":\"" + jsonEscape(fields[2]) +
                "\",\"target\":\"" + jsonEscape(target.length() ? target : "—") +
                "\",\"details\":\"" + jsonEscape(details) + "\"}";
            server.sendContent(row);
            first = false;
        }
        endJsonArray();
    }

    void handleUsersGet() {
        if (!requireSuperadmin()) return;

        String records[MAX_USERS];
        int count = 0;
        if (!loadUserRecords(records, count)) return;

        String response = String("[{\"id\":\"FIRMWARE-SUPERADMIN\",\"username\":\"") +
            jsonEscape(String(CLINIC_SUPERADMIN_USERNAME)) +
            "\",\"fullName\":\"" + jsonEscape(String(CLINIC_SUPERADMIN_USERNAME)) +
            "\",\"role\":\"superadmin\",\"status\":\"active\",\"protected\":true}";
        for (int i = 0; i < count; i++) {
            std::vector<String> fields = splitCsv(records[i]);
            String role = fields[4];
            String status = fields[5];
            role.trim();
            status.trim();
            role.toLowerCase();
            status.toLowerCase();
            response += ",{\"id\":\"" + jsonEscape(fields[0]) +
                "\",\"username\":\"" + jsonEscape(fields[1]) +
                "\",\"fullName\":\"" + jsonEscape(fields[3]) +
                "\",\"role\":\"" + jsonEscape(role) +
                "\",\"status\":\"" + jsonEscape(status) +
                "\",\"protected\":false}";
        }
        response += "]";
        sendJson(200, response);
    }

    void handleUserCreate() {
        if (!requireSuperadmin()) return;

        String payload = server.arg("plain");
        String username = jsonString(payload, "username");
        String fullName = jsonString(payload, "fullName");
        String password = jsonString(payload, "password");
        String role = jsonString(payload, "role");
        String createdAt = jsonString(payload, "createdAt");
        username.trim();
        username.toLowerCase();
        fullName.trim();
        role.trim();
        role.toLowerCase();
        if (!validUsername(username) || !validFullName(fullName) ||
            password.length() < 12 || password.length() > 128 ||
            !validRole(role) || !validCreatedAt(createdAt)) {
            sendJson(400, "{\"success\":false,\"message\":\"Provide a valid username, full name, role, timestamp, and password of 12 to 128 characters.\"}");
            return;
        }

        String records[MAX_USERS];
        int count = 0;
        if (!loadUserRecords(records, count)) return;
        if (count >= MAX_USERS) {
            sendJson(409, "{\"success\":false,\"message\":\"The configured account limit has been reached.\"}");
            return;
        }
        if (usernameExists(records, count, username)) {
            sendJson(409, "{\"success\":false,\"message\":\"That username is already in use.\"}");
            return;
        }

        String passwordHash = createPasswordHash(password);
        if (passwordHash.length() == 0) {
            sendJson(500, "{\"success\":false,\"message\":\"Could not create the account password hash.\"}");
            return;
        }

        String id;
        bool idExists = true;
        for (int attempt = 0; attempt < 4 && idExists; attempt++) {
            id = "USR-" + createSessionToken().substring(0, 16);
            idExists = false;
            for (int i = 0; i < count; i++) {
                if (splitCsv(records[i])[0] == id) {
                    idExists = true;
                    break;
                }
            }
        }
        if (idExists) {
            sendJson(500, "{\"success\":false,\"message\":\"Could not generate a unique account ID.\"}");
            return;
        }

        records[count] = userCsvRecord(
            id, username, passwordHash, fullName, role, "active", createdAt
        );
        if (!db.replaceUsers(records, count + 1)) {
            sendJson(500, "{\"success\":false,\"message\":\"Could not save the account file.\"}");
            return;
        }
        recordActivity("user_created", currentBrowserUsername(), username, "Account created");
        sendJson(201, "{\"success\":true}");
    }

    void handleUserUpdate() {
        if (!requireSuperadmin()) return;
        String actorName = currentBrowserUsername();

        String payload = server.arg("plain");
        String id = jsonString(payload, "id");
        String fullName = jsonString(payload, "fullName");
        String role = jsonString(payload, "role");
        String status = jsonString(payload, "status");
        String password = jsonString(payload, "password");
        id.trim();
        fullName.trim();
        role.trim();
        role.toLowerCase();
        status.trim();
        status.toLowerCase();
        if (id.length() == 0 || !validFullName(fullName) || !validRole(role) ||
            (status != "active" && status != "disabled") ||
            (password.length() > 0 && (password.length() < 12 || password.length() > 128))) {
            sendJson(400, "{\"success\":false,\"message\":\"Provide a valid account ID, full name, role, status, and optional password of at least 12 characters.\"}");
            return;
        }
        if (id == "FIRMWARE-SUPERADMIN") {
            sendJson(403, "{\"success\":false,\"message\":\"The firmware-configured superadmin account cannot be changed here.\"}");
            return;
        }

        String records[MAX_USERS];
        int count = 0;
        if (!loadUserRecords(records, count)) return;
        int match = -1;
        std::vector<String> fields;
        for (int i = 0; i < count; i++) {
            std::vector<String> current = splitCsv(records[i]);
            if (current[0] == id) {
                match = i;
                fields = current;
                break;
            }
        }
        if (match < 0) {
            sendJson(404, "{\"success\":false,\"message\":\"Account not found.\"}");
            return;
        }

        String passwordHash = fields[2];
        if (password.length() > 0) {
            passwordHash = createPasswordHash(password);
            if (passwordHash.length() == 0) {
                sendJson(500, "{\"success\":false,\"message\":\"Could not create the account password hash.\"}");
                return;
            }
        }
        records[match] = userCsvRecord(
            fields[0], fields[1], passwordHash, fullName, role, status, fields[6]
        );
        if (!db.replaceUsers(records, count)) {
            sendJson(500, "{\"success\":false,\"message\":\"Could not save the account file.\"}");
            return;
        }
        revokeSessionsForUser(id);
        recordActivity("user_updated", actorName, fields[1], "Account updated");
        sendJson(200, "{\"success\":true}");
    }

    void handleUserDisable() {
        if (!requireSuperadmin()) return;
        String actorName = currentBrowserUsername();
        String id = server.arg("id");
        id.trim();
        if (id.length() == 0) {
            sendJson(400, "{\"success\":false,\"message\":\"An account ID is required.\"}");
            return;
        }
        if (id == "FIRMWARE-SUPERADMIN") {
            sendJson(403, "{\"success\":false,\"message\":\"The firmware-configured superadmin account cannot be disabled.\"}");
            return;
        }

        String records[MAX_USERS];
        int count = 0;
        if (!loadUserRecords(records, count)) return;
        int match = -1;
        std::vector<String> fields;
        for (int i = 0; i < count; i++) {
            std::vector<String> current = splitCsv(records[i]);
            if (current[0] == id) {
                match = i;
                fields = current;
                break;
            }
        }
        if (match < 0) {
            sendJson(404, "{\"success\":false,\"message\":\"Account not found.\"}");
            return;
        }
        records[match] = userCsvRecord(
            fields[0], fields[1], fields[2], fields[3], fields[4], "disabled", fields[6]
        );
        if (!db.replaceUsers(records, count)) {
            sendJson(500, "{\"success\":false,\"message\":\"Could not save the account file.\"}");
            return;
        }
        revokeSessionsForUser(id);
        recordActivity("user_updated", actorName, fields[1], "Account disabled");
        sendJson(200, "{\"success\":true}");
    }

    String studentJson(const std::vector<String>& fields) {
        if (fields.size() < 11) return "";
        return String("{\"studentId\":\"") + jsonEscape(fields[0]) +
            "\",\"qrCodeId\":\"" + jsonEscape(fields[1]) +
            "\",\"firstName\":\"" + jsonEscape(fields[2]) +
            "\",\"middleName\":\"" + jsonEscape(fields[3]) +
            "\",\"lastName\":\"" + jsonEscape(fields[4]) +
            "\",\"gradeLevel\":\"" + jsonEscape(fields[5]) +
            "\",\"section\":\"" + jsonEscape(fields[6]) +
            "\",\"dateOfBirth\":\"" + jsonEscape(fields[7]) +
            "\",\"age\":\"" + jsonEscape(fields[8]) +
            "\",\"sex\":\"" + jsonEscape(fields[9]) +
            "\",\"registrationDate\":\"" + jsonEscape(fields[10]) + "\"}";
    }

    bool findStudentByQr(const String& qr, String& record) {
        File file = SD.open(STUDENTS_CSV, FILE_READ);
        if (!file) return false;
        file.readStringUntil('\n');
        while (file.available()) {
            String line = file.readStringUntil('\n');
            line.trim();
            if (line.length() == 0) continue;
            std::vector<String> fields = splitCsv(line);
            if (fields.size() == 11 && fields[1] == qr) {
                record = line;
                file.close();
                return true;
            }
        }
        file.close();
        return false;
    }

    bool findStudentById(const String& studentId, String& record) {
        File file = SD.open(STUDENTS_CSV, FILE_READ);
        if (!file) return false;
        file.readStringUntil('\n');
        while (file.available()) {
            String line = file.readStringUntil('\n');
            line.trim();
            if (line.length() == 0) continue;
            std::vector<String> fields = splitCsv(line);
            if (fields.size() == 11 && fields[0] == studentId) {
                record = line;
                file.close();
                return true;
            }
        }
        file.close();
        return false;
    }

    bool checkStudentDuplicates(
        const String& studentId,
        const String& qrCodeId,
        const String& excludedStudentId,
        bool& duplicateId,
        bool& duplicateQr
    ) {
        duplicateId = false;
        duplicateQr = false;
        File file = SD.open(STUDENTS_CSV, FILE_READ);
        if (!file) return false;
        file.readStringUntil('\n');
        while (file.available()) {
            String line = file.readStringUntil('\n');
            line.trim();
            if (line.length() == 0) continue;
            std::vector<String> fields = splitCsv(line);
            if (fields.size() != 11) {
                file.close();
                return false;
            }
            if (fields[0] == excludedStudentId) continue;
            duplicateId = duplicateId || fields[0] == studentId;
            duplicateQr = duplicateQr || fields[1] == qrCodeId;
        }
        file.close();
        return true;
    }

    bool validStudentFields(const std::vector<String>& fields) {
        if (fields.size() != 11 || !validIdentifier(fields[0]) ||
            !validIdentifier(fields[1]) || !validText(fields[2], 80, true) ||
            !validText(fields[3], 80, false) || !validText(fields[4], 80, true) ||
            !validText(fields[5], 16, false) || !validText(fields[6], 40, false) ||
            !validText(fields[7], 10, false) || !validText(fields[8], 2, false) ||
            !validText(fields[9], 1, false) || !validText(fields[10], 10, false)) {
            return false;
        }
        if (fields[7].length() > 0) {
            long unusedDays;
            if (!isoDateToDays(fields[7], unusedDays)) return false;
        }
        if (fields[10].length() > 0) {
            long unusedDays;
            if (!isoDateToDays(fields[10], unusedDays)) return false;
        }
        if (fields[8].length() > 0) {
            for (unsigned int i = 0; i < fields[8].length(); i++) {
                if (fields[8][i] < '0' || fields[8][i] > '9') return false;
            }
            int age = fields[8].toInt();
            if (age < 5 || age > 25) return false;
        }
        return fields[9].length() == 0 || fields[9] == "M" || fields[9] == "F";
    }

    String studentCsvRecord(const std::vector<String>& fields) {
        String record;
        for (size_t i = 0; i < fields.size(); i++) {
            if (i > 0) record += ',';
            record += csvField(fields[i]);
        }
        return record;
    }

    String decodePathSegment(const String& value) {
        String decoded;
        for (unsigned int i = 0; i < value.length(); i++) {
            if (value[i] == '%' && i + 2 < value.length()) {
                int high = hexValue(value[i + 1]);
                int low = hexValue(value[i + 2]);
                if (high < 0 || low < 0) return "";
                decoded += static_cast<char>((high << 4) | low);
                i += 2;
            } else {
                decoded += value[i];
            }
        }
        return decoded;
    }

    bool studentHasMeasurements(const String& studentId, bool& hasMeasurements) {
        hasMeasurements = false;
        File file = SD.open(MEASUREMENTS_CSV, FILE_READ);
        if (!file) return false;
        file.readStringUntil('\n');
        while (file.available()) {
            String line = file.readStringUntil('\n');
            line.trim();
            if (line.length() == 0) continue;
            std::vector<String> fields = splitCsv(line);
            if (fields.size() != 10) {
                file.close();
                return false;
            }
            if (fields[1] == studentId) {
                hasMeasurements = true;
                break;
            }
        }
        file.close();
        return true;
    }

    bool loadStudentSummaries(
        const std::vector<String>& requestedIds,
        std::vector<StudentSummary>& students
    ) {
        File file = SD.open(STUDENTS_CSV, FILE_READ);
        if (!file) return false;
        file.readStringUntil('\n');
        while (file.available()) {
            String line = file.readStringUntil('\n');
            line.trim();
            if (line.length() == 0) continue;
            std::vector<String> fields = splitCsv(line);
            if (fields.size() != 11) {
                file.close();
                return false;
            }
            bool requested = false;
            for (size_t i = 0; i < requestedIds.size(); i++) {
                if (requestedIds[i] == fields[0]) {
                    requested = true;
                    break;
                }
            }
            if (!requested) continue;
            bool alreadyLoaded = false;
            for (size_t i = 0; i < students.size(); i++) {
                if (students[i].id == fields[0]) {
                    alreadyLoaded = true;
                    break;
                }
            }
            if (alreadyLoaded) continue;
            StudentSummary student;
            student.id = fields[0];
            student.name = fields[2] + " " + fields[4];
            student.gradeLevel = fields[5];
            students.push_back(student);
        }
        file.close();
        return true;
    }

    String jsonNumberValue(const String& value, uint8_t decimals) {
        double parsed;
        if (!parseFiniteNumber(value, parsed)) return "null";
        return String(parsed, static_cast<unsigned int>(decimals));
    }

    void handleLogin() {
        if (loginIsLocked()) {
            server.sendHeader("Retry-After", String((LOGIN_LOCKOUT_DURATION - (millis() - loginLockoutStartedAt)) / 1000));
            sendJson(429, "{\"success\":false,\"message\":\"Too many failed sign-in attempts. Try again later.\"}");
            return;
        }

        String payload = server.arg("plain");
        String username = jsonString(payload, "username");
        String password = jsonString(payload, "password");
        username.trim();
        if (username.length() == 0 || password.length() == 0 || password.length() > 128) {
            sendJson(400, "{\"success\":false,\"message\":\"Username and password are required.\"}");
            return;
        }
        BrowserSession account;
        bool validAccount = false;
        if (username == CLINIC_SUPERADMIN_USERNAME) {
            account.id = "FIRMWARE-SUPERADMIN";
            account.username = CLINIC_SUPERADMIN_USERNAME;
            account.fullName = CLINIC_SUPERADMIN_USERNAME;
            account.role = ROLE_SUPERADMIN;
            validAccount = verifyPasswordHash(password, String(CLINIC_SUPERADMIN_PASSWORD_HASH));
        } else if (SD.exists(USERS_CSV)) {
            String passwordHash;
            validAccount = findAccount(username, account, passwordHash) &&
                verifyPasswordHash(password, passwordHash);
        } else {
            sendJson(503, "{\"success\":false,\"message\":\"The users.csv account file is not available on the SD card.\"}");
            return;
        }

        if (!validAccount) {
            recordActivity("login_failed", username.length() <= 32 ? username : "invalid username",
                "auth", "Invalid credentials or inactive account");
            failedLoginAttempts++;
            if (failedLoginAttempts >= MAX_FAILED_LOGIN_ATTEMPTS) {
                loginLocked = true;
                loginLockoutStartedAt = millis();
            }
            sendJson(401, "{\"success\":false,\"message\":\"Invalid username or password.\"}");
            return;
        }

        failedLoginAttempts = 0;
        loginLocked = false;
        removeExpiredSessions();
        if (browserSessions.size() >= 8) browserSessions.erase(browserSessions.begin());
        account.token = createSessionToken();
        account.createdAt = millis();
        browserSessions.push_back(account);
        recordActivity("login_succeeded", account.username, "auth", String("role=") + account.role);

        server.sendHeader("Set-Cookie", String("bmi_session=") + account.token +
            "; HttpOnly; SameSite=Strict; Path=/; Max-Age=" + String(SESSION_TIMEOUT / 1000));
        sendJson(200, String("{\"success\":true,\"user\":{\"id\":\"") +
            jsonEscape(account.id) + "\",\"username\":\"" + jsonEscape(account.username) +
            "\",\"fullName\":\"" + jsonEscape(account.fullName) +
            "\",\"role\":\"" + jsonEscape(account.role) + "\"}}");
    }

    void handleStats() {
        if (!requireBrowserAuth()) return;
        int studentCount = 0;
        int measurementCount = 0;
        if (!validateCsvFile(STUDENTS_CSV,
                "student_id,qr_code_id,first_name,middle_name,last_name,grade_level,section,date_of_birth,age,sex,registration_date",
                11, MAX_STUDENTS, studentCount) ||
            !validateCsvFile(MEASUREMENTS_CSV,
                "measurement_id,student_id,weight,height,bmi,bmi_classification,date,time,status,source",
                10, MAX_MEASUREMENTS, measurementCount)) {
            return;
        }
        int assessmentCount = db.getRecordCount(RESEARCH_CSV);
        if (assessmentCount < 0) {
            sendJson(500, "{\"success\":false,\"message\":\"Could not count research evaluations.\"}");
            return;
        }

        String today = server.arg("today");
        long todayDays = 0;
        if (!isoDateToDays(today, todayDays)) {
            File latestFile = SD.open(MEASUREMENTS_CSV, FILE_READ);
            if (!latestFile) {
                sendJson(500, "{\"success\":false,\"message\":\"Could not read measurement dates.\"}");
                return;
            }
            latestFile.readStringUntil('\n');
            while (latestFile.available()) {
                String line = latestFile.readStringUntil('\n');
                line.trim();
                if (line.length() == 0) continue;
                std::vector<String> fields = splitCsv(line);
                long parsedDays;
                if (fields.size() == 10 && isoDateToDays(fields[6], parsedDays)) {
                    today = fields[6];
                    todayDays = parsedDays;
                }
            }
            latestFile.close();
            if (!isoDateToDays(today, todayDays)) {
                today = "1970-01-01";
                isoDateToDays(today, todayDays);
            }
        }

        int weeklyCounts[7] = {0, 0, 0, 0, 0, 0, 0};
        int measurementsToday = 0;
        int validCount = 0;
        double weightTotal = 0;
        double heightTotal = 0;
        double bmiTotal = 0;
        File file = SD.open(MEASUREMENTS_CSV, FILE_READ);
        if (!file) {
            sendJson(500, "{\"success\":false,\"message\":\"Could not read measurements.csv.\"}");
            return;
        }
        file.readStringUntil('\n');
        while (file.available()) {
            String line = file.readStringUntil('\n');
            line.trim();
            if (line.length() == 0) continue;
            std::vector<String> fields = splitCsv(line);
            if (fields.size() != 10) {
                file.close();
                sendJson(500, "{\"success\":false,\"message\":\"A measurement row has an invalid number of fields.\"}");
                return;
            }
            if (fields[6] == today) measurementsToday++;
            long measurementDays;
            if (isoDateToDays(fields[6], measurementDays)) {
                long offset = todayDays - measurementDays;
                if (offset >= 0 && offset < 7) weeklyCounts[6 - offset]++;
            }
            double weight;
            double height;
            double bmi;
            if (parseFiniteNumber(fields[2], weight) && parseFiniteNumber(fields[3], height) &&
                parseFiniteNumber(fields[4], bmi)) {
                weightTotal += weight;
                heightTotal += height;
                bmiTotal += bmi;
                validCount++;
            }
        }
        file.close();

        double averageWeight = validCount ? weightTotal / validCount : 0;
        double averageHeight = validCount ? heightTotal / validCount : 0;
        double averageBmi = validCount ? bmiTotal / validCount : 0;
        String response = String("{\"totalStudents\":") + String(studentCount) +
            ",\"totalMeasurements\":" + String(measurementCount) +
            ",\"measurementsToday\":" + String(measurementsToday) +
            ",\"assessments\":" + String(assessmentCount) +
            ",\"averageWeight\":" + String(averageWeight, 1) +
            ",\"averageHeight\":" + String(averageHeight, 1) +
            ",\"averageBMI\":" + String(averageBmi, 2) +
            ",\"pendingMeasurements\":0,\"weeklyMeasurements\":[";
        for (int i = 0; i < 7; i++) {
            if (i > 0) response += ',';
            response += String("{\"date\":\"") + daysToIsoDate(todayDays - 6 + i) +
                "\",\"count\":" + String(weeklyCounts[i]) + "}";
        }
        response += "]}";
        sendJson(200, response);
    }

    void handleStudents() {
        if (!requireBrowserAuth()) return;
        int count = 0;
        if (!validateCsvFile(STUDENTS_CSV,
                "student_id,qr_code_id,first_name,middle_name,last_name,grade_level,section,date_of_birth,age,sex,registration_date",
                11, MAX_STUDENTS, count)) {
            return;
        }
        File file = SD.open(STUDENTS_CSV, FILE_READ);
        if (!file) {
            sendJson(500, "{\"success\":false,\"message\":\"Could not read students.csv.\"}");
            return;
        }
        file.readStringUntil('\n');
        beginJsonArray();
        bool first = true;
        while (file.available()) {
            String line = file.readStringUntil('\n');
            line.trim();
            if (line.length() == 0) continue;
            if (!first) server.sendContent(",");
            server.sendContent(studentJson(splitCsv(line)));
            first = false;
        }
        file.close();
        endJsonArray();
    }

    void handleStudentCreate() {
        if (!requireBrowserAuth()) return;
        String payload = server.arg("plain");
        std::vector<String> fields(11);
        fields[0] = jsonString(payload, "studentId");
        fields[1] = jsonString(payload, "qrCodeId");
        fields[2] = jsonString(payload, "firstName");
        fields[3] = jsonString(payload, "middleName");
        fields[4] = jsonString(payload, "lastName");
        fields[5] = jsonString(payload, "gradeLevel");
        fields[6] = jsonString(payload, "section");
        fields[7] = jsonString(payload, "dateOfBirth");
        fields[8] = jsonString(payload, "age");
        fields[9] = jsonString(payload, "sex");
        fields[10] = jsonString(payload, "registrationDate");
        for (size_t i = 0; i < fields.size(); i++) fields[i].trim();
        if (!validStudentFields(fields)) {
            sendJson(400, "{\"success\":false,\"message\":\"Provide valid student and QR IDs, names, date, age, and sex.\"}");
            return;
        }

        int count = 0;
        if (!validateCsvFile(STUDENTS_CSV,
                "student_id,qr_code_id,first_name,middle_name,last_name,grade_level,section,date_of_birth,age,sex,registration_date",
                11, MAX_STUDENTS, count)) {
            return;
        }
        if (count >= MAX_STUDENTS) {
            sendJson(409, "{\"success\":false,\"message\":\"The student table has reached its configured limit.\"}");
            return;
        }
        bool duplicateId;
        bool duplicateQr;
        if (!checkStudentDuplicates(fields[0], fields[1], "", duplicateId, duplicateQr)) {
            sendJson(500, "{\"success\":false,\"message\":\"Could not check existing student IDs and QR codes.\"}");
            return;
        }
        if (duplicateId || duplicateQr) {
            sendJson(409, "{\"success\":false,\"message\":\"Student ID or QR code already exists.\"}");
            return;
        }
        String record = studentCsvRecord(fields);
        if (!db.appendRecord(STUDENTS_CSV, record.c_str())) {
            sendJson(500, "{\"success\":false,\"message\":\"Could not save the student record to the SD card.\"}");
            return;
        }
        sendJson(201, String("{\"success\":true,\"student\":") + studentJson(fields) + "}");
    }

    void handleStudentRoute() {
        if (!requireBrowserAuth()) return;
        String studentId = decodePathSegment(server.uri().substring(String("/api/students/").length()));
        if (!validIdentifier(studentId)) {
            sendJson(400, "{\"success\":false,\"message\":\"A valid student ID is required.\"}");
            return;
        }

        int studentCount = 0;
        if (!validateCsvFile(STUDENTS_CSV,
                "student_id,qr_code_id,first_name,middle_name,last_name,grade_level,section,date_of_birth,age,sex,registration_date",
                11, MAX_STUDENTS, studentCount)) {
            return;
        }
        String record;
        if (!findStudentById(studentId, record)) {
            sendJson(404, "{\"success\":false,\"message\":\"Student not found.\"}");
            return;
        }

        if (server.method() == HTTP_GET) {
            sendJson(200, studentJson(splitCsv(record)));
            return;
        }
        if (server.method() == HTTP_PUT) {
            std::vector<String> current = splitCsv(record);
            String payload = server.arg("plain");
            std::vector<String> fields(11);
            fields[0] = studentId;
            const char* keys[] = {
                "qrCodeId", "firstName", "middleName", "lastName", "gradeLevel",
                "section", "dateOfBirth", "age", "sex"
            };
            for (size_t i = 0; i < 9; i++) {
                fields[i + 1] = jsonHasKey(payload, keys[i])
                    ? jsonString(payload, keys[i]) : current[i + 1];
                fields[i + 1].trim();
            }
            fields[10] = current[10];
            if (!validStudentFields(fields)) {
                sendJson(400, "{\"success\":false,\"message\":\"Student details are invalid.\"}");
                return;
            }
            bool duplicateId;
            bool duplicateQr;
            if (!checkStudentDuplicates(studentId, fields[1], studentId, duplicateId, duplicateQr)) {
                sendJson(500, "{\"success\":false,\"message\":\"Could not check existing student QR codes.\"}");
                return;
            }
            if (duplicateId || duplicateQr) {
                sendJson(409, "{\"success\":false,\"message\":\"That QR code is already assigned to another student.\"}");
                return;
            }
            String updatedRecord = studentCsvRecord(fields);
            if (!db.updateStudentRecord(studentId, updatedRecord)) {
                sendJson(500, "{\"success\":false,\"message\":\"Could not update the student record on the SD card.\"}");
                return;
            }
            sendJson(200, String("{\"success\":true,\"student\":") + studentJson(fields) + "}");
            return;
        }
        if (server.method() == HTTP_DELETE) {
            int measurementCount = 0;
            if (!validateCsvFile(MEASUREMENTS_CSV,
                    "measurement_id,student_id,weight,height,bmi,bmi_classification,date,time,status,source",
                    10, MAX_MEASUREMENTS, measurementCount)) {
                return;
            }
            bool hasMeasurements;
            if (!studentHasMeasurements(studentId, hasMeasurements)) {
                sendJson(500, "{\"success\":false,\"message\":\"Could not check student measurement history.\"}");
                return;
            }
            if (hasMeasurements) {
                sendJson(409, "{\"success\":false,\"message\":\"This student has measurement history and cannot be deleted.\"}");
                return;
            }
            if (!db.removeStudentRecord(studentId)) {
                sendJson(500, "{\"success\":false,\"message\":\"Could not remove the student record from the SD card.\"}");
                return;
            }
            sendJson(200, "{\"success\":true}");
            return;
        }
        server.sendHeader("Allow", "GET, PUT, DELETE");
        sendJson(405, "{\"success\":false,\"message\":\"Method not allowed.\"}");
    }

    void handleStudentLookup() {
        if (!requireBrowserAuth()) return;
        String qr = server.arg("qr_code_id");
        String record;
        if (!findStudentByQr(qr, record)) {
            server.send(404, "application/json", "{\"success\":false,\"message\":\"QR code not found.\"}");
            return;
        }
        String student = studentJson(splitCsv(record));
        server.send(200, "application/json", "{\"success\":true,\"student\":" + student + "}");
    }

    void handleMeasurements() {
        if (!requireBrowserAuth()) return;
        int measurementCount = 0;
        if (!validateCsvFile(MEASUREMENTS_CSV,
                "measurement_id,student_id,weight,height,bmi,bmi_classification,date,time,status,source",
                10, MAX_MEASUREMENTS, measurementCount)) {
            return;
        }
        int studentCount = 0;
        if (!validateCsvFile(STUDENTS_CSV,
                "student_id,qr_code_id,first_name,middle_name,last_name,grade_level,section,date_of_birth,age,sex,registration_date",
                11, MAX_STUDENTS, studentCount)) {
            return;
        }
        String studentFilter = server.arg("studentId");
        String dateFrom = server.arg("dateFrom");
        String dateTo = server.arg("dateTo");
        String limitValue = server.arg("limit");
        String offsetValue = server.arg("offset");
        long requestedOffset = offsetValue.toInt();
        long ignoredDays;
        if ((studentFilter.length() > 0 && !validIdentifier(studentFilter)) ||
            (dateFrom.length() > 0 && !isoDateToDays(dateFrom, ignoredDays)) ||
            (dateTo.length() > 0 && !isoDateToDays(dateTo, ignoredDays)) ||
            (limitValue.length() > 0 &&
                (limitValue.toInt() < 1 || limitValue.toInt() > 100 ||
                    String(limitValue.toInt()) != limitValue)) ||
            (offsetValue.length() > 0 &&
                (limitValue.length() == 0 || requestedOffset < 0 ||
                    requestedOffset > MAX_MEASUREMENTS ||
                    String(requestedOffset) != offsetValue))) {
            sendJson(400, "{\"success\":false,\"message\":\"Measurement filters are invalid.\"}");
            return;
        }

        int effectiveLimit = limitValue.length() > 0
            ? limitValue.toInt() : (studentFilter.length() > 0 ? 0 : 10);
        std::vector<String> requestedStudentIds;
        if (studentFilter.length() > 0 && effectiveLimit == 0) {
            requestedStudentIds.push_back(studentFilter);
        }
        int matchingCount = 0;
        File countFile = SD.open(MEASUREMENTS_CSV, FILE_READ);
        if (!countFile) {
            sendJson(500, "{\"success\":false,\"message\":\"Could not scan measurements.csv.\"}");
            return;
        }
        countFile.readStringUntil('\n');
        while (countFile.available()) {
            String line = countFile.readStringUntil('\n');
            line.trim();
            if (line.length() == 0) continue;
            std::vector<String> fields = splitCsv(line);
            if ((studentFilter.length() > 0 && fields[1] != studentFilter) ||
                (dateFrom.length() > 0 && fields[6].compareTo(dateFrom) < 0) ||
                (dateTo.length() > 0 && fields[6].compareTo(dateTo) > 0)) {
                continue;
            }
            if (effectiveLimit > 0) {
                if (offsetValue.length() > 0) {
                    if (matchingCount >= requestedOffset &&
                        requestedStudentIds.size() < static_cast<size_t>(effectiveLimit)) {
                        requestedStudentIds.push_back(fields[1]);
                    }
                } else {
                    if (requestedStudentIds.size() >= static_cast<size_t>(effectiveLimit)) {
                        requestedStudentIds.erase(requestedStudentIds.begin());
                    }
                    requestedStudentIds.push_back(fields[1]);
                }
            }
            matchingCount++;
        }
        countFile.close();
        int skipMatches = 0;
        if (offsetValue.length() > 0) {
            skipMatches = requestedOffset < matchingCount
                ? static_cast<int>(requestedOffset) : matchingCount;
        } else if (effectiveLimit > 0 && matchingCount > effectiveLimit) {
            skipMatches = matchingCount - effectiveLimit;
        }

        std::vector<StudentSummary> students;
        if (!loadStudentSummaries(requestedStudentIds, students)) {
            sendJson(500, "{\"success\":false,\"message\":\"Could not load student details for measurements.\"}");
            return;
        }
        File file = SD.open(MEASUREMENTS_CSV, FILE_READ);
        if (!file) {
            sendJson(500, "{\"success\":false,\"message\":\"Could not read measurements.csv.\"}");
            return;
        }
        file.readStringUntil('\n');
        beginJsonArray();
        bool first = true;
        int matchedIndex = 0;
        int returnedCount = 0;
        while (file.available()) {
            String line = file.readStringUntil('\n');
            line.trim();
            if (line.length() == 0) continue;
            std::vector<String> fields = splitCsv(line);
            if ((studentFilter.length() > 0 && fields[1] != studentFilter) ||
                (dateFrom.length() > 0 && fields[6].compareTo(dateFrom) < 0) ||
                (dateTo.length() > 0 && fields[6].compareTo(dateTo) > 0)) {
                continue;
            }
            if (matchedIndex++ < skipMatches) continue;
            if (effectiveLimit > 0 && returnedCount >= effectiveLimit) break;
            String studentName = fields[1];
            String gradeLevel;
            for (size_t i = 0; i < students.size(); i++) {
                if (students[i].id == fields[1]) {
                    studentName = students[i].name;
                    gradeLevel = students[i].gradeLevel;
                    break;
                }
            }
            String item = String("{\"measurementId\":\"") + jsonEscape(fields[0]) +
                "\",\"studentId\":\"" + jsonEscape(fields[1]) +
                "\",\"studentName\":\"" + jsonEscape(studentName) +
                "\",\"gradeLevel\":\"" + jsonEscape(gradeLevel) +
                "\",\"weight\":" + jsonNumberValue(fields[2], 1) +
                ",\"height\":" + jsonNumberValue(fields[3], 1) +
                ",\"bmi\":" + jsonNumberValue(fields[4], 2) +
                ",\"bmiClassification\":\"" + jsonEscape(fields[5]) +
                "\",\"date\":\"" + jsonEscape(fields[6]) +
                "\",\"time\":\"" + jsonEscape(fields[7]) +
                "\",\"status\":\"" + jsonEscape(fields[8]) +
                "\",\"source\":\"" + jsonEscape(fields[9]) + "\"}";
            if (!first) server.sendContent(",");
            server.sendContent(item);
            first = false;
            returnedCount++;
        }
        file.close();
        endJsonArray();
    }

    bool requireResearchAuth(BrowserSession& session) {
        if (!getBrowserSession(session)) {
            sendJson(401, "{\"success\":false,\"message\":\"Sign in is required.\"}");
            return false;
        }
        if (session.role != ROLE_ADMIN && session.role != ROLE_DOCTOR && session.role != ROLE_SUPERADMIN) {
            sendJson(403, "{\"success\":false,\"message\":\"An admin, doctor, or superadmin role is required for research evaluations.\"}");
            return false;
        }
        return true;
    }

    bool findMeasurementDate(
        const String& measurementId,
        String& measurementDate,
        String& measurementStudentId
    ) {
        File file = SD.open(MEASUREMENTS_CSV, FILE_READ);
        if (!file) return false;
        file.readStringUntil('\n');
        while (file.available()) {
            String line = file.readStringUntil('\n');
            line.trim();
            if (line.length() == 0) continue;
            std::vector<String> fields = splitCsv(line);
            if (fields.size() == 10 && fields[0] == measurementId) {
                measurementDate = fields[6];
                measurementStudentId = fields[1];
                file.close();
                return true;
            }
        }
        file.close();
        return false;
    }

    bool findMeasurementRecord(
        const String& measurementId,
        std::vector<String>& measurement,
        bool& found
    ) {
        found = false;
        File file = SD.open(MEASUREMENTS_CSV, FILE_READ);
        if (!file) return false;
        file.readStringUntil('\n');
        while (file.available()) {
            String line = file.readStringUntil('\n');
            line.trim();
            if (line.length() == 0) continue;
            std::vector<String> fields = splitCsv(line);
            if (fields.size() == 10 && fields[0] == measurementId) {
                measurement = fields;
                found = true;
                break;
            }
        }
        file.close();
        return true;
    }

    String measurementJson(const std::vector<String>& fields) {
        return "{\"measurementId\":\"" + jsonEscape(fields[0]) +
            "\",\"studentId\":\"" + jsonEscape(fields[1]) +
            "\",\"weight\":" + jsonNumberValue(fields[2], 1) +
            ",\"height\":" + jsonNumberValue(fields[3], 1) +
            ",\"bmi\":" + jsonNumberValue(fields[4], BMI_DECIMALS) +
            ",\"bmiClassification\":\"" + jsonEscape(fields[5]) +
            "\",\"date\":\"" + jsonEscape(fields[6]) +
            "\",\"time\":\"" + jsonEscape(fields[7]) +
            "\",\"source\":\"" + jsonEscape(fields[9]) +
            "\",\"status\":\"" + jsonEscape(fields[8]) + "\"}";
    }

    void handleAccuracyGet() {
        BrowserSession session;
        if (!requireResearchAuth(session)) return;
        int count = 0;
        if (!validateCsvFile(RESEARCH_CSV,
                "evaluation_id,student_id,measurement_id,automated_weight,reference_weight,automated_height,reference_height,automated_bmi,reference_bmi,measurement_date,evaluator,absolute_error,absolute_percentage_error",
                13, MAX_MEASUREMENTS, count)) {
            return;
        }
        File file = SD.open(RESEARCH_CSV, FILE_READ);
        if (!file) {
            sendJson(500, "{\"success\":false,\"message\":\"Could not read research_evaluations.csv.\"}");
            return;
        }
        file.readStringUntil('\n');
        beginJsonArray();
        bool first = true;
        while (file.available()) {
            String line = file.readStringUntil('\n');
            line.trim();
            if (line.length() == 0) continue;
            std::vector<String> fields = splitCsv(line);
            String item = String("{\"evaluationId\":\"") + jsonEscape(fields[0]) +
                "\",\"studentId\":\"" + jsonEscape(fields[1]) +
                "\",\"measurementId\":\"" + jsonEscape(fields[2]) +
                "\",\"automatedWeight\":" + jsonNumberValue(fields[3], 1) +
                ",\"referenceWeight\":" + jsonNumberValue(fields[4], 1) +
                ",\"automatedHeight\":" + jsonNumberValue(fields[5], 1) +
                ",\"referenceHeight\":" + jsonNumberValue(fields[6], 1) +
                ",\"automatedBMI\":" + jsonNumberValue(fields[7], 2) +
                ",\"referenceBMI\":" + jsonNumberValue(fields[8], 2) +
                ",\"measurementDate\":\"" + jsonEscape(fields[9]) +
                "\",\"evaluator\":\"" + jsonEscape(fields[10]) +
                "\",\"absoluteError\":" + jsonNumberValue(fields[11], 2) +
                ",\"absolutePercentageError\":" + jsonNumberValue(fields[12], 2) + "}";
            if (!first) server.sendContent(",");
            server.sendContent(item);
            first = false;
        }
        file.close();
        endJsonArray();
    }

    void handleAccuracyCreate() {
        BrowserSession session;
        if (!requireResearchAuth(session)) return;
        String payload = server.arg("plain");
        String studentId = jsonString(payload, "studentId");
        String measurementId = jsonString(payload, "measurementId");
        String evaluator = jsonString(payload, "evaluator");
        double automatedWeight = jsonNumber(payload, "automatedWeight");
        double referenceWeight = jsonNumber(payload, "referenceWeight");
        double automatedHeight = jsonNumber(payload, "automatedHeight");
        double referenceHeight = jsonNumber(payload, "referenceHeight");
        if (!validIdentifier(studentId) || !validIdentifier(measurementId) ||
            isnan(automatedWeight) || isinf(automatedWeight) || automatedWeight < 10 || automatedWeight > 300 ||
            isnan(referenceWeight) || isinf(referenceWeight) || referenceWeight < 10 || referenceWeight > 300 ||
            isnan(automatedHeight) || isinf(automatedHeight) || automatedHeight < 50 || automatedHeight > 250 ||
            isnan(referenceHeight) || isinf(referenceHeight) || referenceHeight < 50 || referenceHeight > 250) {
            sendJson(400, "{\"success\":false,\"message\":\"Provide an existing student and measurement with weights from 10 to 300 kg and heights from 50 to 250 cm.\"}");
            return;
        }
        if (evaluator.length() == 0) evaluator = session.fullName.length() ? session.fullName : session.username;
        evaluator.trim();
        if (!validText(evaluator, 80, true)) {
            sendJson(400, "{\"success\":false,\"message\":\"Evaluator name is invalid.\"}");
            return;
        }

        int studentCount = 0;
        int measurementCount = 0;
        int researchCount = 0;
        if (!validateCsvFile(STUDENTS_CSV,
                "student_id,qr_code_id,first_name,middle_name,last_name,grade_level,section,date_of_birth,age,sex,registration_date",
                11, MAX_STUDENTS, studentCount) ||
            !validateCsvFile(MEASUREMENTS_CSV,
                "measurement_id,student_id,weight,height,bmi,bmi_classification,date,time,status,source",
                10, MAX_MEASUREMENTS, measurementCount) ||
            !validateCsvFile(RESEARCH_CSV,
                "evaluation_id,student_id,measurement_id,automated_weight,reference_weight,automated_height,reference_height,automated_bmi,reference_bmi,measurement_date,evaluator,absolute_error,absolute_percentage_error",
                13, MAX_MEASUREMENTS, researchCount)) {
            return;
        }
        if (researchCount >= MAX_MEASUREMENTS) {
            sendJson(409, "{\"success\":false,\"message\":\"The research table has reached its configured limit.\"}");
            return;
        }
        String studentRecord;
        String measurementDate;
        String measurementStudentId;
        if (!findStudentById(studentId, studentRecord) ||
            !findMeasurementDate(measurementId, measurementDate, measurementStudentId) ||
            measurementStudentId != studentId) {
            sendJson(400, "{\"success\":false,\"message\":\"Choose an existing student and measurement.\"}");
            return;
        }
        String requestedDate = jsonString(payload, "measurementDate");
        long dateDays;
        if (requestedDate.length() > 0) {
            if (!isoDateToDays(requestedDate, dateDays)) {
                sendJson(400, "{\"success\":false,\"message\":\"The evaluation date is invalid.\"}");
                return;
            }
            measurementDate = requestedDate;
        } else if (!isoDateToDays(measurementDate, dateDays)) {
            sendJson(400, "{\"success\":false,\"message\":\"The evaluation date is invalid.\"}");
            return;
        }

        double automatedBmi = round(
            automatedWeight / ((automatedHeight / 100.0) * (automatedHeight / 100.0)) * 100.0
        ) / 100.0;
        double referenceBmi = round(
            referenceWeight / ((referenceHeight / 100.0) * (referenceHeight / 100.0)) * 100.0
        ) / 100.0;
        double absoluteError = fabs(automatedBmi - referenceBmi);
        double percentageError = referenceBmi > 0 ? absoluteError / referenceBmi * 100.0 : 0;
        String evaluationId = String("EVAL-") + String(millis()) + "-" + String(esp_random());
        String record = csvField(evaluationId) + "," + csvField(studentId) + "," +
            csvField(measurementId) + "," + csvField(String(automatedWeight, 1)) + "," +
            csvField(String(referenceWeight, 1)) + "," + csvField(String(automatedHeight, 1)) + "," +
            csvField(String(referenceHeight, 1)) + "," + csvField(String(automatedBmi, 2)) + "," +
            csvField(String(referenceBmi, 2)) + "," + csvField(measurementDate) + "," +
            csvField(evaluator) + "," + csvField(String(absoluteError, 2)) + "," +
            csvField(String(percentageError, 2));
        if (!db.appendRecord(RESEARCH_CSV, record.c_str())) {
            sendJson(500, "{\"success\":false,\"message\":\"Could not save the evaluation to the SD card.\"}");
            return;
        }
        recordActivity("assessment_created", session.username, evaluationId,
            String("student=") + studentId + "; measurement=" + measurementId);
        sendJson(201, String("{\"success\":true,\"evaluationId\":\"") + jsonEscape(evaluationId) + "\"}");
    }

    void handleMeasurementCreate() {
        if (!requireBrowserAuth()) return;
        String payload = server.arg("plain");
        String qr = jsonString(payload, "qr_code_id");
        if (qr.length() == 0) qr = jsonString(payload, "qrCodeId");
        String studentId = jsonString(payload, "studentId");
        String requestId = jsonString(payload, "requestId");
        if (!requestId.startsWith("MEAS-") || requestId.length() <= 5 ||
            !validIdentifier(requestId)) {
            sendJson(400, "{\"success\":false,\"message\":\"Measurement request ID is invalid.\"}");
            return;
        }
        String studentRecord;
        if (!(qr.length() ? findStudentByQr(qr, studentRecord) : findStudentById(studentId, studentRecord))) {
            server.send(400, "application/json", "{\"success\":false,\"message\":\"QR code not found.\"}");
            return;
        }
        std::vector<String> student = splitCsv(studentRecord);
        if (student.size() != 11) {
            sendJson(500, "{\"success\":false,\"message\":\"The student record is invalid.\"}");
            return;
        }

        int measurementCount = 0;
        if (!validateCsvFile(MEASUREMENTS_CSV,
                "measurement_id,student_id,weight,height,bmi,bmi_classification,date,time,status,source",
                10, MAX_MEASUREMENTS, measurementCount)) {
            return;
        }
        std::vector<String> existingMeasurement;
        bool existingMeasurementFound = false;
        if (!findMeasurementRecord(requestId, existingMeasurement, existingMeasurementFound)) {
            sendJson(500, "{\"success\":false,\"message\":\"Could not read the measurement data from the SD card.\"}");
            return;
        }
        if (existingMeasurementFound) {
            if (existingMeasurement[1] != student[0]) {
                sendJson(409, "{\"success\":false,\"message\":\"Measurement request ID is already associated with another student.\"}");
                return;
            }
            sendJson(200, String("{\"success\":true,\"measurement\":") +
                measurementJson(existingMeasurement) + "}");
            return;
        }

        float weight;
        float height;
        unsigned long weightSequenceStart;
        unsigned long weightSequenceEnd;
        unsigned long heightSequenceStart;
        unsigned long heightSequenceEnd;
        if (!confirmedSensorAverages(
                payload, weight, height,
                weightSequenceStart, weightSequenceEnd,
                heightSequenceStart, heightSequenceEnd)) {
            sendJson(400, "{\"success\":false,\"message\":\"Five consecutive stable readings from both live sensors are required. Please collect a new confirmation.\"}");
            return;
        }
        if (hasSavedSensorSequences &&
            (latestWeightSampleSequence < lastSavedWeightSequence ||
                latestHeightSampleSequence < lastSavedHeightSequence)) {
            hasSavedSensorSequences = false;
        }
        if (hasSavedSensorSequences &&
            (weightSequenceStart <= lastSavedWeightSequence ||
                heightSequenceStart <= lastSavedHeightSequence)) {
            sendJson(409, "{\"success\":false,\"message\":\"These sensor readings were already used. Collect five new readings from both sensors.\"}");
            return;
        }
        if (isnan(weight) || weight < 10 || weight > 300) {
            server.send(400, "application/json", "{\"success\":false,\"message\":\"Weight must be between 10 and 300 kg.\"}");
            return;
        }
        if (isnan(height) || height < 50 || height > 250) {
            server.send(400, "application/json", "{\"success\":false,\"message\":\"Height must be between 50 and 250 cm.\"}");
            return;
        }
        String timestamp = jsonString(payload, "timestamp");
        long dateDays;
        if ((timestamp.length() != 20 && timestamp.length() != 24) ||
            timestamp[10] != 'T' ||
            timestamp[13] != ':' || timestamp[16] != ':' ||
            (timestamp.length() == 20 && timestamp[19] != 'Z') ||
            (timestamp.length() == 24 &&
                (timestamp[19] != '.' || timestamp[23] != 'Z')) ||
            !isoDateToDays(timestamp.substring(0, 10), dateDays)) {
            server.send(400, "application/json", "{\"success\":false,\"message\":\"An ISO 8601 timestamp is required.\"}");
            return;
        }
        for (int i = 11; i < 19; i++) {
            if (i == 13 || i == 16) continue;
            if (timestamp[i] < '0' || timestamp[i] > '9') {
                server.send(400, "application/json", "{\"success\":false,\"message\":\"An ISO 8601 timestamp is required.\"}");
                return;
            }
        }
        if (timestamp.length() == 24) {
            for (int i = 20; i < 23; i++) {
                if (timestamp[i] < '0' || timestamp[i] > '9') {
                    server.send(400, "application/json", "{\"success\":false,\"message\":\"An ISO 8601 timestamp is required.\"}");
                    return;
                }
            }
        }
        int hour = timestamp.substring(11, 13).toInt();
        int minute = timestamp.substring(14, 16).toInt();
        int second = timestamp.substring(17, 19).toInt();
        if (hour > 23 || minute > 59 || second > 59) {
            server.send(400, "application/json", "{\"success\":false,\"message\":\"An ISO 8601 timestamp is required.\"}");
            return;
        }
        float bmi = weight / ((height / 100.0f) * (height / 100.0f));
        String classification = bmi < 18.5f ? "Underweight" : bmi < 25.0f ? "Normal" : bmi < 30.0f ? "Overweight" : "Obese";
        String measurementId = requestId;
        String date = timestamp.substring(0, 10);
        String time = timestamp.substring(11, 19);
        String source = jsonString(payload, "source");
        if (source.length() == 0) source = "dashboard";
        if (!validText(source, 32, true)) {
            server.send(400, "application/json", "{\"success\":false,\"message\":\"Measurement source is invalid.\"}");
            return;
        }
        if (measurementCount >= MAX_MEASUREMENTS) {
            sendJson(409, "{\"success\":false,\"message\":\"The measurement table has reached its configured limit.\"}");
            return;
        }
        String record = csvField(measurementId) + "," + csvField(student[0]) + "," +
            csvField(String(weight, 1)) + "," + csvField(String(height, 1)) + "," +
            csvField(String(bmi, BMI_DECIMALS)) + "," + csvField(classification) + "," +
            csvField(date) + "," + csvField(time) + ",completed," + csvField(source);
        if (!db.appendRecord(MEASUREMENTS_CSV, record.c_str())) {
            server.send(500, "application/json", "{\"success\":false,\"message\":\"Could not write measurement to SD card.\"}");
            return;
        }
        lastSavedWeightSequence = weightSequenceEnd;
        lastSavedHeightSequence = heightSequenceEnd;
        hasSavedSensorSequences = true;
        server.send(201, "application/json", "{\"success\":true,\"measurement\":{\"measurementId\":\"" +
            measurementId + "\",\"studentId\":\"" + jsonEscape(student[0]) +
            "\",\"weight\":" + String(weight, 1) +
            ",\"height\":" + String(height, 1) +
            ",\"bmi\":" + String(bmi, BMI_DECIMALS) +
            ",\"bmiClassification\":\"" + classification +
            "\",\"date\":\"" + date + "\",\"time\":\"" + time +
            "\",\"source\":\"" + jsonEscape(source) + "\",\"status\":\"completed\"}}");
    }

    void handleHeartbeat() {
        if (!requireBrowserAuth()) return;
        bool recentDevice = lastSensorHeartbeat != 0 &&
            millis() - lastSensorHeartbeat < 90000UL;
        server.send(200, "application/json", recentDevice
            ? "{\"success\":true,\"status\":\"connected\"}"
            : "{\"success\":true,\"status\":\"disconnected\"}");
    }

    void handleDeviceStatus() {
        BrowserSession session;
        if (!getBrowserSession(session)) {
            sendJson(401, "{\"success\":false,\"message\":\"Sign in is required.\"}");
            return;
        }
        bool apActive = WiFi.getMode() == WIFI_AP || WiFi.getMode() == WIFI_AP_STA;
        bool sdReady = SD.cardType() != CARD_NONE;
        bool recentDevice = lastSensorHeartbeat != 0 &&
            millis() - lastSensorHeartbeat < 90000UL;
        bool recentReading = sensorReadingReceived &&
            millis() - lastSensorReadingAt < 5000UL;
        bool recentSensorStatus = sensorStatusReceived &&
            millis() - sensorStatusReceivedAt < 5000UL;
        String heartbeat = "null";
        if (lastSensorHeartbeat != 0) {
            heartbeat = String("\"") + String((millis() - lastSensorHeartbeat) / 1000) + " seconds ago\"";
        }
        String weight = recentReading ? String(latestSensorWeightKg, 1) : "null";
        String height = recentReading ? String(latestSensorHeightCm, 1) : "null";
        String hxStatus = recentSensorStatus
            ? String(latestHx711Status)
            : sensorStatusReceived ? "TIMEOUT" : recentDevice ? "UNKNOWN" : "NOT_CONNECTED";
        String tofStatus = recentSensorStatus
            ? String(latestTofStatus)
            : sensorStatusReceived ? "TIMEOUT" : recentDevice ? "UNKNOWN" : "NOT_CONNECTED";
        bool weightReadingAvailable = recentSensorStatus && latestWeightAvailable;
        bool heightReadingAvailable = recentSensorStatus && latestHeightAvailable;
        String latestWeight = weightSampleReceived ? String(latestIndependentWeightKg, 1) : "null";
        String latestHeight = heightSampleReceived ? String(latestIndependentHeightCm, 1) : "null";
        String weightSampleAt = weightSampleReceived ? String(latestWeightSampleAt) : "null";
        String heightSampleAt = heightSampleReceived ? String(latestHeightSampleAt) : "null";
        String weightCommunicationAge = weightCommunicationReceived
            ? String(millis() - lastWeightCommunicationAt) : "null";
        String heightCommunicationAge = heightCommunicationReceived
            ? String(millis() - lastHeightCommunicationAt) : "null";
        String hxError = hxStatus == "TIMEOUT" ? "No recent HX711 response."
            : hxStatus == "NOT_CONNECTED" ? "HX711 has not initialized or is not responding."
            : hxStatus == "UNKNOWN" ? "No component telemetry has been received."
            : hxStatus == "ERROR" ? "HX711 reported a sensor error."
            : "";
        String tofError = tofStatus == "TIMEOUT" ? "No recent ToF response."
            : tofStatus == "NOT_CONNECTED" ? "VL53L1X has not initialized or is not responding."
            : tofStatus == "UNKNOWN" ? "No component telemetry has been received."
            : tofStatus == "ERROR" ? "VL53L1X initialization failed after repeated retries."
            : "";
        String response = String("{\"measurementConfirmation\":{\"requiredReadings\":") +
            String(MEASUREMENT_REQUIRED_READINGS) +
            ",\"weightToleranceKg\":" + String(WEIGHT_STABILITY_TOLERANCE_KG, 1) +
            ",\"heightToleranceCm\":" + String(HEIGHT_STABILITY_TOLERANCE_CM, 1) +
            "},\"esp32_1\":{\"status\":\"") +
            (apActive ? "connected" : "disconnected") +
            "\",\"wifiAp\":\"" + (apActive ? jsonEscape(WiFi.softAPIP().toString()) : "inactive") +
            "\",\"connectedStations\":" +
            String(static_cast<unsigned int>(apActive ? WiFi.softAPgetStationNum() : 0)) +
            ",\"uptime\":" + String(millis() / 1000UL) +
            ",\"sdCard\":\"" + (sdReady ? "ready" : "unavailable") +
            "\"},\"esp32_2\":{\"status\":\"" + (recentDevice ? "connected" : "disconnected") +
            "\",\"lastHeartbeat\":" + heartbeat + ",\"lastCommunication\":" + heartbeat +
            ",\"qrScanning\":\"not_detected\",\"measurementAvailable\":" +
            (recentReading ? "true" : "false") +
            ",\"weightKg\":" + weight + ",\"heightCm\":" + height +
            ",\"readingAtMs\":" + (recentReading ? String(lastSensorReadingAt) : "null") +
            "},\"sensors\":{\"hx711\":{\"status\":\"" + hxStatus +
            "\",\"initialized\":" + (latestHx711Initialized ? "true" : "false") +
            ",\"available\":" + (weightReadingAvailable ? "true" : "false") +
            ",\"weightKg\":" + latestWeight + ",\"readingAtMs\":" + weightSampleAt +
            ",\"readingSequence\":" + (weightSampleReceived ? String(latestWeightSampleSequence) : "null") +
            ",\"lastCommunicationAgeMs\":" + weightCommunicationAge +
            ",\"lastError\":" + (hxError.length() ? String("\"") + jsonEscape(hxError) + "\"" : "null") +
            "},\"tof\":{\"status\":\"" + tofStatus +
            "\",\"initialized\":" + (latestTofInitialized ? "true" : "false") +
            ",\"available\":" + (heightReadingAvailable ? "true" : "false") +
            ",\"heightCm\":" + latestHeight + ",\"readingAtMs\":" + heightSampleAt +
            ",\"readingSequence\":" + (heightSampleReceived ? String(latestHeightSampleSequence) : "null") +
            ",\"lastCommunicationAgeMs\":" + heightCommunicationAge +
            ",\"lastError\":" + (tofError.length() ? String("\"") + jsonEscape(tofError) + "\"" : "null") +
            "},\"loadCell\":{\"status\":\"NOT_DETECTED\",\"initialized\":false,\"available\":false,\"lastCommunicationAgeMs\":null,\"lastError\":\"Current HX711 telemetry cannot independently verify the load-cell bridge.\"}" +
            ",\"qrScanner\":{\"status\":\"NOT_DETECTED\",\"initialized\":false,\"available\":false,\"lastCommunicationAgeMs\":null,\"lastError\":\"Scanner model, output protocol, and wiring are not configured.\"}" +
            ",\"tft\":{\"status\":\"NOT_DETECTED\",\"initialized\":false,\"available\":false,\"lastCommunicationAgeMs\":null,\"lastError\":\"Display controller and wiring are not configured.\"}" +
            ",\"touchscreen\":{\"status\":\"NOT_DETECTED\",\"initialized\":false,\"available\":false,\"lastCommunicationAgeMs\":null,\"lastError\":\"Touch controller and wiring are not configured.\"}}}";
        sendJson(200, response);
    }

    void serveFrontend(const String& requestedPath) {
        if (requestedPath.indexOf("..") >= 0 || requestedPath.indexOf('\\') >= 0) {
            server.send(403, "text/plain", "Forbidden.");
            return;
        }
        String filePath = String("/web") + requestedPath;
        if (!SD.exists(filePath)) {
            server.send(404, "text/plain", "Frontend files are not installed on the ESP32 SD card.");
            return;
        }
        File file = SD.open(filePath, FILE_READ);
        if (!file) {
            server.send(500, "text/plain", "Could not read frontend file.");
            return;
        }
        String type = "text/plain";
        if (filePath.endsWith(".html")) type = "text/html";
        else if (filePath.endsWith(".css")) type = "text/css";
        else if (filePath.endsWith(".js")) type = "application/javascript";
        else if (filePath.endsWith(".svg")) type = "image/svg+xml";
        server.streamFile(file, type);
        file.close();
    }

    void handleNotFound() {
        if (server.uri().startsWith("/api/students/")) {
            handleStudentRoute();
            return;
        }
        if (server.uri().startsWith("/api/")) {
            server.send(404, "application/json", "{\"success\":false,\"message\":\"API endpoint not found.\"}");
            return;
        }
        if (server.method() == HTTP_GET) {
            serveFrontend(server.uri());
            return;
        }
        server.send(405, "text/plain", "Method not allowed.");
    }
};

#endif // WEB_SERVER_H
