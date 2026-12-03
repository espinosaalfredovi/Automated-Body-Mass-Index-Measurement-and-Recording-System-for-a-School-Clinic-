'use strict';

const DeviceMonitor = {
    intervalId: null,
    hasStatus: false,
    requestInFlight: false,
    lastRequestFailed: false,
    lastStatusAt: null,

    async init() {
        await appReady;
        if (!Auth.currentUser || document.body.dataset.page !== 'devices') return;
        await this.updateStatus();
        this.intervalId = window.setInterval(() => this.updateStatus(), 5000);
    },

    formatTimestamp(value) {
        if (!value) return 'No heartbeat received';
        const date = new Date(value);
        return Number.isNaN(date.getTime()) ? String(value) : date.toLocaleString();
    },

    formatUptime(value) {
        if (value === null || value === undefined || value === '') return '—';
        const seconds = Number(value);
        if (!Number.isFinite(seconds)) return '—';
        const hours = Math.floor(seconds / 3600);
        const minutes = Math.floor((seconds % 3600) / 60);
        return hours ? `${hours}h ${minutes}m` : `${minutes}m`;
    },

    formatAge(value) {
        if (value === null || value === undefined || value === '') return 'No successful communication recorded';
        const milliseconds = Number(value);
        if (!Number.isFinite(milliseconds) || milliseconds < 0) return 'No successful communication recorded';
        if (milliseconds < 1000) return 'Less than 1 second ago';
        return `${Math.floor(milliseconds / 1000)} seconds ago`;
    },

    setText(id, value) {
        const element = document.getElementById(id);
        if (element) element.textContent = value === null || value === undefined || value === '' ? '—' : String(value);
    },

    setStatus(id, value) {
        const element = document.getElementById(id);
        if (!element) return;
        const label = value || 'unknown';
        element.textContent = label;
        element.className = `status-pill status-${String(label).toLowerCase().replace(/[^a-z0-9]+/g, '-')}`;
    },

    statusLabel(value) {
        const labels = {
            CONNECTED: 'Connected',
            DISCONNECTED: 'Disconnected',
            NOT_CONNECTED: 'Disconnected',
            INITIALIZING: 'Initializing',
            ERROR: 'Error',
            TIMEOUT: 'Timeout',
            NOT_DETECTED: 'Not detected',
            UNKNOWN: 'Unknown'
        };
        const normalized = String(value || 'UNKNOWN').toUpperCase();
        return labels[normalized] || String(value).replace(/_/g, ' ');
    },

    renderComponent(prefix, component, measurementField, unit) {
        const status = component && component.status ? component.status : 'UNKNOWN';
        this.setStatus(`${prefix}Status`, this.statusLabel(status));
        const initialized = component && component.initialized === true
            ? 'Success'
            : status === 'NOT_DETECTED' ? 'Not detected'
                : status === 'NOT_CONNECTED' ? 'Disconnected'
                    : component && component.initialized === false && status !== 'UNKNOWN' ? 'Failed' : 'Unknown';
        const availability = component && component.available === true
            ? 'Ready'
            : status === 'CONNECTED' ? 'Waiting for valid reading' : 'Not available';
        this.setText(`${prefix}Initialization`, initialized);
        this.setText(`${prefix}Availability`, availability);
        this.setText(`${prefix}LastCommunication`, this.formatAge(component && component.lastCommunicationAgeMs));
        this.setText(`${prefix}LastError`, component && component.lastError);
        if (measurementField) {
            const value = component && component[measurementField];
            this.setText(`${prefix}${measurementField === 'weightKg' ? 'Weight' : 'Height'}`,
                value !== null && value !== undefined && value !== '' && Number.isFinite(Number(value))
                    ? `${Number(value).toFixed(1)} ${unit}` : '—');
        }
    },

    async updateStatus() {
        if (this.requestInFlight) return;
        this.requestInFlight = true;
        try {
            const data = await API.getDeviceStatus();
            this.hasStatus = true;
            this.lastRequestFailed = false;
            this.lastStatusAt = Date.now();
            const connection = document.getElementById('deviceApiStatus');
            if (connection) {
                connection.dataset.state = 'connected';
                connection.textContent = `Web server reachable · Updated ${new Date(this.lastStatusAt).toLocaleTimeString()}`;
            }
            const server = data.esp32_1 || {};
            const sensor = data.esp32_2 || {};
            const components = data.sensors || {};
            this.setStatus('esp321Status', this.statusLabel(server.status));
            this.setText('esp321ApStatus', server.wifiAp === 'NOT_DETECTED'
                ? this.statusLabel(server.wifiAp) : server.wifiAp || '—');
            this.setText('esp321Stations', server.connectedStations);
            this.setText('esp321Uptime', this.formatUptime(server.uptime));
            this.setText('esp321Storage', server.sdCard === 'NOT_DETECTED'
                ? this.statusLabel(server.sdCard) : server.sdCard || '—');
            this.setStatus('esp322Status', this.statusLabel(sensor.status || 'DISCONNECTED'));
            this.setText('esp322Connection', this.statusLabel(sensor.status || 'DISCONNECTED'));
            this.setText('esp322Heartbeat', this.formatTimestamp(sensor.lastHeartbeat));
            this.setText('esp322Communication', this.formatTimestamp(sensor.lastCommunication));
            this.setText('esp322Scanning', this.statusLabel(sensor.qrScanning));
            this.setText('esp322Measurement', sensor.measurementAvailable === true ? 'Available' : 'Not available');
            this.setText('esp322Weight', sensor.weightKg === null || sensor.weightKg === undefined
                ? '—' : `${Number(sensor.weightKg).toFixed(1)} kg`);
            this.setText('esp322Height', sensor.heightCm === null || sensor.heightCm === undefined
                ? '—' : `${Number(sensor.heightCm).toFixed(1)} cm`);
            this.renderComponent('hx711', components.hx711, 'weightKg', 'kg');
            this.renderComponent('loadCell', components.loadCell, null, '');
            this.renderComponent('tof', components.tof, 'heightCm', 'cm');
            this.renderComponent('qrScanner', components.qrScanner, null, '');
            this.renderComponent('tft', components.tft, null, '');
            this.renderComponent('touchscreen', components.touchscreen, null, '');
        } catch (error) {
            const connection = document.getElementById('deviceApiStatus');
            if (connection) {
                connection.dataset.state = 'error';
                connection.textContent = this.hasStatus
                    ? `Web server communication failed · Showing last known status from ${new Date(this.lastStatusAt).toLocaleTimeString()}: ${error.message}`
                    : `Web server communication failed · ${error.message}`;
            }
            if (!this.hasStatus) {
                this.setStatus('esp321Status', 'unknown');
                this.setStatus('esp322Status', 'unknown');
            }
            if (!this.lastRequestFailed) {
                App.notify(`Could not refresh device status: ${error.message}`, 'error');
            }
            this.lastRequestFailed = true;
        } finally {
            this.requestInFlight = false;
        }
    }
};

window.refreshDeviceStatus = () => DeviceMonitor.updateStatus();
window.testEsp32Connection = () => DeviceMonitor.updateStatus();
appReady.then(() => DeviceMonitor.init());
