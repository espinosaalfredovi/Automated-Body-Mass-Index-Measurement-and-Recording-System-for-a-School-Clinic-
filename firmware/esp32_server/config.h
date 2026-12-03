#ifndef CONFIG_H
#define CONFIG_H

#include "secrets.h"

// Project Configuration
#define PROJECT_NAME "School Clinic BMI System"
#define VERSION "1.0.0"

// Wi-Fi Access Point Settings
#define AP_SSID "SCHOOL-CLINIC"
#define AP_IP_ADDRESS IPAddress(192, 168, 4, 1)
#define AP_GATEWAY_ADDRESS IPAddress(192, 168, 4, 1)
#define AP_SUBNET_MASK IPAddress(255, 255, 255, 0)
#ifndef CLINIC_AP_PASSWORD
#error "Define CLINIC_AP_PASSWORD in local build configuration; never commit the AP password."
#endif
#ifndef CLINIC_SUPERADMIN_USERNAME
#error "Define CLINIC_SUPERADMIN_USERNAME in local build configuration."
#endif
#ifndef CLINIC_SUPERADMIN_PASSWORD_HASH
#error "Define CLINIC_SUPERADMIN_PASSWORD_HASH in local build configuration."
#endif
#define AP_PASSWORD CLINIC_AP_PASSWORD

// HTTP Server Settings
#define HTTP_PORT 80
#define MAX_REQUEST_SIZE 8192
#ifndef SD_CS_PIN
#define SD_CS_PIN 10
#endif
#ifndef SD_SCK_PIN
#define SD_SCK_PIN 12
#endif
#ifndef SD_MISO_PIN
#define SD_MISO_PIN 13
#endif
#ifndef SD_MOSI_PIN
#define SD_MOSI_PIN 11
#endif
#ifndef SERVER_UART_RX_PIN
#define SERVER_UART_RX_PIN 18
#endif
#ifndef SERVER_UART_TX_PIN
#define SERVER_UART_TX_PIN 17
#endif
#ifndef SERVER_UART_BAUD
#define SERVER_UART_BAUD 115200
#endif

// CSV File Paths (microSD)
#define USERS_CSV "/csv/users.csv"
#define STUDENTS_CSV "/csv/students.csv"
#define MEASUREMENTS_CSV "/csv/measurements.csv"
#define RESEARCH_CSV "/csv/research_evaluations.csv"
#define LOGS_CSV "/csv/logs.csv"

// File System Paths
#define SPIFFS_MOUNT "/spiffs"
#define CONFIG_PATH "/config.json"

// BMI Constants
#define BMI_DECIMALS 2
#define BMI_FORMULA (weight / (height * height))

// Role Constants
#define ROLE_STAFF "staff"
#define ROLE_DOCTOR "doctor"
#define ROLE_ADMIN "admin"
#define ROLE_SUPERADMIN "superadmin"

// Authentication
#define SESSION_TIMEOUT 3600000 // 1 hour
#define MAX_FAILED_LOGIN_ATTEMPTS 3
#define LOGIN_LOCKOUT_DURATION 900000 // 15 minutes
#define AUTH_PBKDF2_ITERATIONS 120000

// Data Limits
#define MAX_STUDENTS 1000
#define MAX_MEASUREMENTS 5000
#define MAX_USERS 100
#define MEASUREMENT_REQUIRED_READINGS 5U
#define SENSOR_SAMPLE_HISTORY_SIZE 30U
#define WEIGHT_STABILITY_TOLERANCE_KG 1.0
#define HEIGHT_STABILITY_TOLERANCE_CM 1.0

#endif // CONFIG_H