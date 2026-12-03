#ifndef WIFI_MANAGER_H
#define WIFI_MANAGER_H

#include "config.h"
#include <WiFi.h>
#include <string.h>

// Access Point configuration
class WiFiAccessPoint {
public:
    WiFiAccessPoint() {}

    boolean setupAP() {
        size_t passwordLength = strlen(AP_PASSWORD);
        if (passwordLength < 8 || passwordLength > 63) {
            Serial.println("ERROR: AP password must contain 8 to 63 characters");
            return false;
        }
        if (!WiFi.mode(WIFI_AP)) {
            Serial.println("ERROR: Wi-Fi access point mode could not be enabled");
            return false;
        }
        if (!WiFi.softAPConfig(AP_IP_ADDRESS, AP_GATEWAY_ADDRESS, AP_SUBNET_MASK)) {
            Serial.println("ERROR: Wi-Fi access point network configuration failed");
            return false;
        }
        if (!WiFi.softAP(AP_SSID, AP_PASSWORD)) {
            Serial.println("ERROR: Wi-Fi Access Point could not start");
            return false;
        }
        IPAddress IP = WiFi.softAPIP();
        if (IP != AP_IP_ADDRESS) {
            Serial.println("ERROR: Wi-Fi access point did not acquire the configured IP address");
            WiFi.softAPdisconnect(true);
            return false;
        }
        Serial.printf("AP IP address: %s\n", IP.toString().c_str());
        Serial.printf("AP SSID: %s\n", AP_SSID);
        return true;
    }

    String getLocalIP() {
        return WiFi.softAPIP().toString();
    }

    boolean isConnected() {
        return WiFi.softAPgetStationNum() > 0;
    }

    int getConnectedStationCount() {
        return WiFi.softAPgetStationNum();
    }
};

// Global access point instance
extern WiFiAccessPoint ap;

#endif // WIFI_MANAGER_H