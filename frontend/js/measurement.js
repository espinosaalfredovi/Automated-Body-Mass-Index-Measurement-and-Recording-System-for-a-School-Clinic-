'use strict';

const MEASUREMENT_CONFIRMATION = {
    REQUIRED_READINGS: 5,
    WEIGHT_TOLERANCE_KG: 1,
    HEIGHT_TOLERANCE_CM: 1,
    POLL_INTERVAL_MS: 1000
};

const MeasurementConsole = {
    student: null,
    measurements: [],
    weightReadings: [],
    heightReadings: [],
    weightReadingSequences: [],
    heightReadingSequences: [],
    lastWeightSequence: null,
    lastHeightSequence: null,
    sensorPollTimer: null,
    sensorPollGeneration: 0,
    confirmedMeasurement: null,
    measurementSaved: false,
    measurementSaving: false,
    measurementOutcomeUncertain: false,
    pendingMeasurementPayload: null,
    finalConfirmationEarned: false,

    async init() {
        await appReady;
        if (!Auth.currentUser || document.body.dataset.page !== 'measurement') return;
        document.getElementById('recordMeasurementButton').addEventListener('click', () => {
            document.getElementById('measurementContent').scrollIntoView({ behavior: 'smooth' });
        });
        document.getElementById('exportMeasurementsButton').addEventListener('click', () => this.exportCsv());
        document.getElementById('measurementSearch').addEventListener('input', () => this.renderLog());
        const container = document.getElementById('measurementContent');
        container.innerHTML = `
            <section class="measurement-layout">
                <article class="content-card">
                    <p class="eyebrow">1 · Identify student</p>
                    <h2>Scan or enter QR code</h2>
                    <form id="qrLookupForm" class="inline-form">
                        <label class="sr-only" for="qrCodeInput">Student QR code</label>
                        <input type="text" id="qrCodeInput" placeholder="Enter QR code ID" autocomplete="off" required>
                        <button class="btn btn-primary" type="submit">Find student</button>
                    </form>
                    <div id="studentInfo" class="student-summary" hidden>
                        <span class="summary-label">Selected student</span>
                        <strong id="displayStudentName"></strong>
                        <span id="displayStudentId" class="muted"></span>
                        <span id="displayGradeSection" class="muted"></span>
                    </div>
                </article>
                <article id="measurementSection" class="content-card" hidden>
                    <p class="eyebrow">2 · Record readings</p>
                    <h2>Measurement details</h2>
                    <p class="muted">Keep the student on the sensors until each sensor confirms 5 consecutive readings. <span id="measurementTolerance">Allowed spread: up to ${MEASUREMENT_CONFIRMATION.WEIGHT_TOLERANCE_KG} kg for weight and ${MEASUREMENT_CONFIRMATION.HEIGHT_TOLERANCE_CM} cm for height.</span></p>
                    <div id="sensorFeedback" class="sensor-feedback" data-state="collecting" role="status" aria-live="polite">
                        <div class="sensor-feedback-heading"><strong id="sensorState">Collecting sensor readings</strong><span id="sensorProgress">Weight 0/5 · Height 0/5</span></div>
                        <div class="confirmation-score"><span>Confirmation score</span><strong id="confirmationScore">0/150 points</strong></div>
                        <p class="confirmation-score-note">25 points per paired stable reading, plus 25 after final save confirmation. This score is not a sensor value and is not stored in the database.</p>
                        <label class="sensor-progress-label">Weight <progress id="weightProgressBar" value="0" max="${MEASUREMENT_CONFIRMATION.REQUIRED_READINGS}" aria-label="Weight confirmation progress"></progress><span id="weightProgress">0/5</span></label>
                        <label class="sensor-progress-label">Height <progress id="heightProgressBar" value="0" max="${MEASUREMENT_CONFIRMATION.REQUIRED_READINGS}" aria-label="Height confirmation progress"></progress><span id="heightProgress">0/5</span></label>
                        <p id="latestWeightReading">Latest weight: waiting for HX711…</p>
                        <p id="latestHeightReading">Latest height: waiting for VL53L1X…</p>
                        <p id="sensorDetail">A new sensor reading is required every second.</p>
                    </div>
                    <form id="measurementForm" class="form-grid">
                        <label>Confirmed weight (kg)<input id="displayWeight" name="weight" type="number" min="10" max="300" step="0.1" readonly required></label>
                        <label>Confirmed height (cm)<input id="displayHeight" name="height" type="number" min="50" max="250" step="0.1" readonly required></label>
                        <div class="form-actions"><button class="btn btn-primary" id="saveMeasurementButton" type="submit" disabled>Save confirmed measurement</button><button class="btn btn-secondary" id="resetMeasurementButton" type="button">Start over</button></div>
                    </form>
                    <div id="measurementStatus" class="message message-success" role="status" hidden><strong>Saved</strong><span>BMI <span id="statusBMI"></span></span><span id="statusClassification" class="badge"></span></div>
                </article>
                <p class="clinical-note">BMI is a screening measure, not a diagnosis. For children and adolescents, interpretation should use age- and sex-specific clinical guidance.</p>
            </section>`;
        document.getElementById('qrLookupForm').addEventListener('submit', event => {
            event.preventDefault();
            this.scanQRCode();
        });
        document.getElementById('measurementForm').addEventListener('submit', event => {
            event.preventDefault();
            this.completeMeasurement();
        });
        document.getElementById('resetMeasurementButton').addEventListener('click', () => this.resetMeasurement());
        document.getElementById('qrCodeInput').focus();
        await this.loadLog();
    },

    async loadLog() {
        const tbody = document.getElementById('measurementLogBody');
        try {
            this.measurements = await API.getMeasurements();
            this.renderLog();
        } catch (error) {
            tbody.replaceChildren();
            this.showLogMessage(`Unable to load measurements: ${error.message}`);
        }
    },

    filteredMeasurements() {
        const query = document.getElementById('measurementSearch').value.trim().toLocaleLowerCase();
        return this.measurements.filter(record =>
            [record.studentName, record.studentId, record.date, record.source, record.status]
                .some(value => String(value || '').toLocaleLowerCase().includes(query)));
    },

    renderLog() {
        const tbody = document.getElementById('measurementLogBody');
        const records = this.filteredMeasurements().slice().reverse();
        tbody.replaceChildren();
        if (!records.length) {
            this.showLogMessage(this.measurements.length ? 'No measurements match this search.' : 'No measurements have been recorded yet.');
            return;
        }
        records.forEach(record => {
            const row = tbody.insertRow();
            [
                record.studentName || record.studentId || '—',
                Number.isFinite(record.height) ? record.height.toFixed(1) : '—',
                Number.isFinite(record.weight) ? record.weight.toFixed(1) : '—',
                Number.isFinite(record.bmi) ? record.bmi.toFixed(2) : '—'
            ].forEach(value => { row.insertCell().textContent = value; });
            const badge = document.createElement('span');
            badge.className = 'badge';
            badge.textContent = record.bmiClassification === 'Normal'
                ? 'Normal range'
                : record.bmiClassification || '—';
            row.insertCell().appendChild(badge);
            row.insertCell().textContent = [record.date, record.time].filter(Boolean).join(' ') || '—';
            row.insertCell().textContent = record.source || '—';
            row.insertCell().textContent = record.status || '—';
        });
    },

    showLogMessage(message) {
        const row = document.getElementById('measurementLogBody').insertRow();
        const cell = row.insertCell();
        cell.colSpan = 8;
        cell.className = 'table-message';
        cell.textContent = message;
    },

    exportCsv() {
        const headers = ['student', 'height_cm', 'weight_kg', 'bmi', 'bmi_class', 'measurement_date', 'session_token', 'assessment'];
        const rows = this.filteredMeasurements().map(record => [
            record.studentName || record.studentId, record.height, record.weight, record.bmi,
            record.bmiClassification, [record.date, record.time].filter(Boolean).join(' '), record.source, record.status
        ]);
        const csvValue = value => `"${String(value ?? '').replace(/"/g, '""')}"`;
        const content = [headers, ...rows].map(row => row.map(csvValue).join(',')).join('\r\n');
        const link = document.createElement('a');
        const downloadUrl = URL.createObjectURL(new Blob([content], { type: 'text/csv;charset=utf-8' }));
        link.href = downloadUrl;
        link.download = 'measurements.csv';
        document.body.appendChild(link);
        link.click();
        link.remove();
        window.setTimeout(() => URL.revokeObjectURL(downloadUrl), 0);
    },

    async scanQRCode() {
        if (this.measurementSaving || this.measurementOutcomeUncertain) {
            return App.notify('Retry the pending measurement save before changing students.', 'warning');
        }
        const qr = document.getElementById('qrCodeInput').value.trim();
        if (!qr) return App.notify('Enter a QR code first.', 'warning');
        try {
            const students = await API.getStudents();
            this.student = students.find(item => item.qrCodeId === qr) || null;
            if (!this.student) {
                this.stopSensorCollection();
                document.getElementById('studentInfo').hidden = true;
                document.getElementById('measurementSection').hidden = true;
                App.notify('No student matches that QR code.', 'error');
                return;
            }
            document.getElementById('displayStudentId').textContent = this.student.studentId;
            document.getElementById('displayStudentName').textContent = `${this.student.firstName} ${this.student.lastName}`;
            document.getElementById('displayGradeSection').textContent = `Grade ${this.student.gradeLevel || '—'} · Section ${this.student.section || '—'}`;
            document.getElementById('studentInfo').hidden = false;
            document.getElementById('measurementSection').hidden = false;
            document.getElementById('measurementStatus').hidden = true;
            this.startSensorCollection();
        } catch (error) {
            App.notify(`Student lookup failed: ${error.message}`, 'error');
        }
    },

    startSensorCollection() {
        this.stopSensorCollection();
        this.weightReadings = [];
        this.heightReadings = [];
        this.weightReadingSequences = [];
        this.heightReadingSequences = [];
        this.lastWeightSequence = null;
        this.lastHeightSequence = null;
        this.confirmedMeasurement = null;
        this.measurementSaved = false;
        this.measurementSaving = false;
        this.measurementOutcomeUncertain = false;
        this.pendingMeasurementPayload = null;
        this.finalConfirmationEarned = false;
        document.getElementById('measurementForm').reset();
        document.getElementById('saveMeasurementButton').disabled = true;
        document.getElementById('measurementStatus').hidden = true;
        document.getElementById('latestWeightReading').textContent = 'Latest weight: waiting for HX711…';
        document.getElementById('latestHeightReading').textContent = 'Latest height: waiting for VL53L1X…';
        this.updateSensorFeedback('collecting', 'Collecting sensor readings', 'Waiting for fresh independent sensor readings.');
        const generation = this.sensorPollGeneration;
        this.primeSensorCollection(generation);
    },

    stopSensorCollection() {
        this.sensorPollGeneration += 1;
        if (this.sensorPollTimer !== null) {
            window.clearTimeout(this.sensorPollTimer);
            this.sensorPollTimer = null;
        }
    },

    async primeSensorCollection(generation) {
        try {
            const response = await API.getDeviceStatus();
            if (generation !== this.sensorPollGeneration) return;
            this.applyConfirmationSettings(response && response.measurementConfirmation);
            const sensors = response && response.sensors;
            const hx711 = sensors && sensors.hx711;
            const tof = sensors && sensors.tof;
            if (hx711 && tof) {
                this.lastWeightSequence = this.readingTimestamp(hx711.readingSequence);
                this.lastHeightSequence = this.readingTimestamp(tof.readingSequence);
                this.showLatestSensorValues(hx711, tof);
                const ready = hx711.status === 'CONNECTED' && tof.status === 'CONNECTED';
                this.updateSensorFeedback(
                    ready ? 'collecting' : 'error',
                    ready ? 'Collecting sensor readings' : 'Sensor unavailable',
                    'Waiting for the first new HX711 and VL53L1X readings for this student.'
                );
            } else {
                this.showLatestSensorValues(null, null);
                this.updateSensorFeedback('error', 'Sensor telemetry unavailable', 'ESP32 #1 has not received independent HX711 and VL53L1X status data.');
            }
        } catch (error) {
            if (generation !== this.sensorPollGeneration) return;
            this.showLatestSensorValues(null, null);
            const message = error.name === 'AbortError' ? 'Sensor status request timed out.' : error.message;
            this.updateSensorFeedback('error', 'Sensor connection error', `${message} Collection will retry automatically.`);
        } finally {
            if (generation === this.sensorPollGeneration && this.student && !this.measurementSaved) {
                this.sensorPollTimer = window.setTimeout(
                    () => this.pollSensorStatus(generation),
                    MEASUREMENT_CONFIRMATION.POLL_INTERVAL_MS
                );
            }
        }
    },

    async pollSensorStatus(generation) {
        try {
            const response = await API.getDeviceStatus();
            if (generation !== this.sensorPollGeneration) return;
            if (this.measurementSaved) return;
            const sensors = response && response.sensors;
            const hx711 = sensors && sensors.hx711;
            const tof = sensors && sensors.tof;
            if (!hx711 || !tof) {
                this.resetSensorReadings();
                this.showLatestSensorValues(null, null);
                this.updateSensorFeedback('error', 'Sensor telemetry unavailable', 'ESP32 #1 has not received independent HX711 and VL53L1X status data.');
                return;
            }

            this.showLatestSensorValues(hx711, tof);
            const weightSequence = this.readingTimestamp(hx711.readingSequence);
            const heightSequence = this.readingTimestamp(tof.readingSequence);
            let sensorError = false;
            let unstableSensor = null;

            if (hx711.status !== 'CONNECTED' || hx711.available !== true || weightSequence === null) {
                this.weightReadings = [];
                this.weightReadingSequences = [];
                sensorError = hx711.status !== 'CONNECTED' ||
                    (hx711.available === true && weightSequence === null);
            } else if (weightSequence !== this.lastWeightSequence) {
                if (this.lastWeightSequence !== null &&
                    (weightSequence < this.lastWeightSequence || weightSequence - this.lastWeightSequence !== 1)) {
                    this.weightReadings = [];
                    this.weightReadingSequences = [];
                }
                const weight = Number(hx711.weightKg);
                this.lastWeightSequence = weightSequence;
                if (Number.isFinite(weight) && weight >= 10 && weight <= 300) {
                    if (!this.acceptSensorReading('weight', weight, weightSequence)) unstableSensor = 'weight';
                } else {
                    this.weightReadings = [];
                    this.weightReadingSequences = [];
                    sensorError = true;
                }
            }

            if (tof.status !== 'CONNECTED' || tof.available !== true || heightSequence === null) {
                this.heightReadings = [];
                this.heightReadingSequences = [];
                sensorError = sensorError || tof.status !== 'CONNECTED' ||
                    (tof.available === true && heightSequence === null);
            } else if (heightSequence !== this.lastHeightSequence) {
                if (this.lastHeightSequence !== null &&
                    (heightSequence < this.lastHeightSequence || heightSequence - this.lastHeightSequence !== 1)) {
                    this.heightReadings = [];
                    this.heightReadingSequences = [];
                }
                const height = Number(tof.heightCm);
                this.lastHeightSequence = heightSequence;
                if (Number.isFinite(height) && height >= 50 && height <= 250) {
                    if (!this.acceptSensorReading('height', height, heightSequence)) unstableSensor = 'height';
                } else {
                    this.heightReadings = [];
                    this.heightReadingSequences = [];
                    sensorError = true;
                }
            }

            if (sensorError) {
                this.confirmedMeasurement = null;
                document.getElementById('displayWeight').value = '';
                document.getElementById('displayHeight').value = '';
                document.getElementById('saveMeasurementButton').disabled = true;
                this.updateSensorFeedback('error', 'Sensor unavailable', 'A sensor is disconnected, timed out, or returned an invalid reading. Its confirmation sequence was reset.');
            } else if (unstableSensor) {
                this.confirmedMeasurement = null;
                document.getElementById('displayWeight').value = '';
                document.getElementById('displayHeight').value = '';
                document.getElementById('saveMeasurementButton').disabled = true;
                this.updateSensorFeedback('unstable', 'Unstable readings', `${unstableSensor === 'weight' ? 'Weight' : 'Height'} sequence restarted at 1/${MEASUREMENT_CONFIRMATION.REQUIRED_READINGS}.`);
            } else {
                this.updateMeasurementConfirmation();
            }
        } catch (error) {
            if (generation !== this.sensorPollGeneration) return;
            this.resetSensorReadings();
            this.showLatestSensorValues(null, null);
            const message = error.name === 'AbortError' ? 'Sensor status request timed out.' : error.message;
            this.updateSensorFeedback('error', 'Sensor connection error', `${message} Collection will retry automatically.`);
        } finally {
            if (generation === this.sensorPollGeneration && this.student && !this.measurementSaved) {
                this.sensorPollTimer = window.setTimeout(
                    () => this.pollSensorStatus(generation),
                    MEASUREMENT_CONFIRMATION.POLL_INTERVAL_MS
                );
            }
        }
    },

    readingTimestamp(value) {
        return value === null || value === undefined || value === '' || !Number.isFinite(Number(value))
            ? null
            : Number(value);
    },

    applyConfirmationSettings(settings) {
        if (!settings || Number(settings.requiredReadings) !== MEASUREMENT_CONFIRMATION.REQUIRED_READINGS) return;
        const weightTolerance = Number(settings.weightToleranceKg);
        const heightTolerance = Number(settings.heightToleranceCm);
        if (!Number.isFinite(weightTolerance) || weightTolerance <= 0 ||
            !Number.isFinite(heightTolerance) || heightTolerance <= 0) return;
        MEASUREMENT_CONFIRMATION.WEIGHT_TOLERANCE_KG = weightTolerance;
        MEASUREMENT_CONFIRMATION.HEIGHT_TOLERANCE_CM = heightTolerance;
        document.getElementById('measurementTolerance').textContent =
            `Allowed spread: up to ${weightTolerance} kg for weight and ${heightTolerance} cm for height.`;
    },

    showLatestSensorValues(hx711, tof) {
        const weight = hx711 && hx711.weightKg !== null && hx711.weightKg !== undefined && hx711.weightKg !== ''
            ? Number(hx711.weightKg) : NaN;
        const height = tof && tof.heightCm !== null && tof.heightCm !== undefined && tof.heightCm !== ''
            ? Number(tof.heightCm) : NaN;
        document.getElementById('latestWeightReading').textContent =
            Number.isFinite(weight) ? `Latest weight: ${weight.toFixed(1)} kg` : 'Latest weight: unavailable';
        document.getElementById('latestHeightReading').textContent =
            Number.isFinite(height) ? `Latest height: ${height.toFixed(1)} cm` : 'Latest height: unavailable';
    },

    acceptSensorReading(sensor, value, sequence) {
        const isWeight = sensor === 'weight';
        const readings = isWeight ? this.weightReadings : this.heightReadings;
        const sequences = isWeight ? this.weightReadingSequences : this.heightReadingSequences;
        const tolerance = isWeight
            ? MEASUREMENT_CONFIRMATION.WEIGHT_TOLERANCE_KG
            : MEASUREMENT_CONFIRMATION.HEIGHT_TOLERANCE_CM;
        const nextReadings = readings.length >= MEASUREMENT_CONFIRMATION.REQUIRED_READINGS
            ? [...readings.slice(1), value]
            : [...readings, value];
        const nextSequences = sequences.length >= MEASUREMENT_CONFIRMATION.REQUIRED_READINGS
            ? [...sequences.slice(1), sequence]
            : [...sequences, sequence];
        const stable = Math.max(...nextReadings) - Math.min(...nextReadings) <= tolerance;
        if (!stable) {
            if (isWeight) {
                this.weightReadings = [value];
                this.weightReadingSequences = [sequence];
            } else {
                this.heightReadings = [value];
                this.heightReadingSequences = [sequence];
            }
            return false;
        }
        if (isWeight) {
            this.weightReadings = nextReadings;
            this.weightReadingSequences = nextSequences;
        } else {
            this.heightReadings = nextReadings;
            this.heightReadingSequences = nextSequences;
        }
        return true;
    },

    updateMeasurementConfirmation() {
        const required = MEASUREMENT_CONFIRMATION.REQUIRED_READINGS;
        if (this.weightReadings.length === required && this.heightReadings.length === required) {
            const weight = this.weightReadings.reduce((total, value) => total + value, 0) / required;
            const height = this.heightReadings.reduce((total, value) => total + value, 0) / required;
            this.confirmedMeasurement = { weight, height };
            document.getElementById('displayWeight').value = weight.toFixed(1);
            document.getElementById('displayHeight').value = height.toFixed(1);
            document.getElementById('saveMeasurementButton').disabled = false;
            this.updateSensorFeedback('confirmed', 'Measurement confirmed', 'Both sensors confirmed five stable readings. Their averages are ready to save.');
            return;
        }
        this.confirmedMeasurement = null;
        document.getElementById('displayWeight').value = '';
        document.getElementById('displayHeight').value = '';
        document.getElementById('saveMeasurementButton').disabled = true;
        const waitingFor = [
            this.weightReadings.length === required ? '' : 'weight',
            this.heightReadings.length === required ? '' : 'height'
        ].filter(Boolean).join(' and ');
        this.updateSensorFeedback('collecting', 'Collecting stable readings', `Waiting for ${waitingFor} confirmation.`);
    },

    resetSensorReadings() {
        this.weightReadings = [];
        this.heightReadings = [];
        this.weightReadingSequences = [];
        this.heightReadingSequences = [];
        this.confirmedMeasurement = null;
        document.getElementById('displayWeight').value = '';
        document.getElementById('displayHeight').value = '';
        document.getElementById('saveMeasurementButton').disabled = true;
    },

    updateSensorFeedback(state, title, detail) {
        const feedback = document.getElementById('sensorFeedback');
        feedback.dataset.state = state;
        this.updateConfirmationScore();
        document.getElementById('sensorState').textContent = title;
        document.getElementById('sensorProgress').textContent =
            `Weight ${this.weightReadings.length}/${MEASUREMENT_CONFIRMATION.REQUIRED_READINGS} · Height ${this.heightReadings.length}/${MEASUREMENT_CONFIRMATION.REQUIRED_READINGS}`;
        document.getElementById('weightProgress').textContent =
            `${this.weightReadings.length}/${MEASUREMENT_CONFIRMATION.REQUIRED_READINGS}`;
        document.getElementById('heightProgress').textContent =
            `${this.heightReadings.length}/${MEASUREMENT_CONFIRMATION.REQUIRED_READINGS}`;
        document.getElementById('weightProgressBar').value = this.weightReadings.length;
        document.getElementById('heightProgressBar').value = this.heightReadings.length;
        document.getElementById('sensorDetail').textContent = detail;
    },

    updateConfirmationScore() {
        const acceptedPairs = Math.min(
            MEASUREMENT_CONFIRMATION.REQUIRED_READINGS,
            this.weightReadings.length,
            this.heightReadings.length
        );
        const score = acceptedPairs * 25 + (this.finalConfirmationEarned ? 25 : 0);
        const output = document.getElementById('confirmationScore');
        if (output) output.textContent = `${score}/150 points`;
    },

    createMeasurementRequestId() {
        const bytes = new Uint8Array(16);
        if (window.crypto && typeof window.crypto.getRandomValues === 'function') {
            window.crypto.getRandomValues(bytes);
        } else {
            for (let index = 0; index < bytes.length; index += 1) {
                bytes[index] = Math.floor(Math.random() * 256);
            }
        }
        let token = '';
        for (let index = 0; index < bytes.length; index += 1) {
            token += bytes[index].toString(16).padStart(2, '0');
        }
        return `MEAS-${token}`;
    },

    async completeMeasurement() {
        if (!this.student) return App.notify('Select a student before saving a measurement.', 'warning');
        if (!this.confirmedMeasurement ||
            this.weightReadings.length !== MEASUREMENT_CONFIRMATION.REQUIRED_READINGS ||
            this.heightReadings.length !== MEASUREMENT_CONFIRMATION.REQUIRED_READINGS ||
            this.weightReadingSequences.length !== MEASUREMENT_CONFIRMATION.REQUIRED_READINGS ||
            this.heightReadingSequences.length !== MEASUREMENT_CONFIRMATION.REQUIRED_READINGS) {
            return App.notify('Wait for five consecutive stable readings from both sensors before saving.', 'warning');
        }
        if (this.measurementSaved) return App.notify('This confirmed measurement has already been saved.', 'warning');
        if (this.measurementSaving) return App.notify('This measurement is already being saved.', 'warning');
        const { weight, height } = this.confirmedMeasurement;
        if (!Number.isFinite(weight) || weight < 10 || weight > 300 || !Number.isFinite(height) || height < 50 || height > 250) {
            return App.notify('Enter valid weight (10–300 kg) and height (50–250 cm) readings.', 'error');
        }
        const button = document.getElementById('saveMeasurementButton');
        const generation = this.sensorPollGeneration;
        this.measurementSaving = true;
        button.disabled = true;
        if (!this.pendingMeasurementPayload) {
            this.pendingMeasurementPayload = {
                requestId: this.createMeasurementRequestId(),
                studentId: this.student.studentId,
                weight,
                height,
                weightValues: this.weightReadings.slice(),
                heightValues: this.heightReadings.slice(),
                weightSequences: this.weightReadingSequences.slice(),
                heightSequences: this.heightReadingSequences.slice(),
                timestamp: new Date().toISOString(),
                source: 'ESP32_2'
            };
        }
        try {
            const result = await API.createMeasurement(this.pendingMeasurementPayload);
            if (generation !== this.sensorPollGeneration) return;
            document.getElementById('statusBMI').textContent = Number(result.measurement.bmi).toFixed(2);
            document.getElementById('statusClassification').textContent = result.measurement.bmiClassification;
            document.getElementById('measurementStatus').hidden = false;
            this.measurementSaved = true;
            this.measurementOutcomeUncertain = false;
            this.finalConfirmationEarned = true;
            this.updateConfirmationScore();
            App.notify('Measurement saved to the clinic database.', 'success');
            await this.loadLog();
        } catch (error) {
            if (generation === this.sensorPollGeneration) {
                const message = Number.isInteger(error.status) && error.status < 500
                    ? `Measurement was not saved: ${error.message}`
                    : `Save outcome could not be confirmed. Retry this save before starting over: ${error.message}`;
                this.measurementOutcomeUncertain =
                    !Number.isInteger(error.status) || error.status >= 500;
                if (!this.measurementOutcomeUncertain) this.pendingMeasurementPayload = null;
                App.notify(message, 'error');
            }
        } finally {
            if (generation === this.sensorPollGeneration) {
                this.measurementSaving = false;
                button.disabled = this.measurementSaved;
            }
        }
    },

    resetMeasurement() {
        if (this.measurementSaving || this.measurementOutcomeUncertain) {
            return App.notify('Retry the pending measurement save before starting over.', 'warning');
        }
        this.stopSensorCollection();
        this.student = null;
        this.resetSensorReadings();
        this.lastWeightSequence = null;
        this.lastHeightSequence = null;
        this.measurementSaved = false;
        this.measurementSaving = false;
        this.measurementOutcomeUncertain = false;
        this.pendingMeasurementPayload = null;
        this.finalConfirmationEarned = false;
        document.getElementById('qrLookupForm').reset();
        document.getElementById('measurementForm').reset();
        document.getElementById('saveMeasurementButton').disabled = true;
        document.getElementById('measurementStatus').hidden = true;
        document.getElementById('measurementSection').hidden = true;
        document.getElementById('studentInfo').hidden = true;
        document.getElementById('latestWeightReading').textContent = 'Latest weight: waiting for HX711…';
        document.getElementById('latestHeightReading').textContent = 'Latest height: waiting for VL53L1X…';
        this.updateSensorFeedback('collecting', 'Collecting sensor readings', 'Start a student measurement to begin.');
        document.getElementById('qrCodeInput').focus();
    }
};

appReady.then(() => MeasurementConsole.init());
