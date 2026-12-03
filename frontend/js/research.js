'use strict';

const Research = {
    async init() {
        await appReady;
        if (!Auth.currentUser || !['admin', 'doctor', 'superadmin'].includes(Auth.currentUser.role) ||
            document.body.dataset.page !== 'research') return;
        document.getElementById('accuracyForm').addEventListener('submit', event => {
            event.preventDefault();
            this.addAccuracyRecord();
        });
        document.getElementById('efficiencyForm').addEventListener('submit', event => {
            event.preventDefault();
            this.calculateEfficiency();
        });
        await this.loadAccuracyRecords();
    },

    async loadAccuracyRecords() {
        const container = document.getElementById('accuracyRecords');
        try {
            const evaluations = await API.getAccuracyEvaluations();
            container.replaceChildren();
            if (!evaluations.length) {
                const message = document.createElement('p');
                message.className = 'table-message';
                message.textContent = 'No accuracy records found. Add an evaluation above.';
                container.appendChild(message);
                return;
            }
            const table = document.createElement('table');
            table.innerHTML = '<thead><tr><th>Student</th><th>Auto BMI</th><th>Reference BMI</th><th>Absolute error</th><th>Evaluator</th><th>Date</th></tr></thead>';
            const body = document.createElement('tbody');
            evaluations.forEach(record => {
                const row = body.insertRow();
                [
                    record.studentId,
                    Number(record.automatedBMI).toFixed(2),
                    Number(record.referenceBMI).toFixed(2),
                    Number(record.absoluteError).toFixed(2),
                    record.evaluator,
                    record.measurementDate
                ].forEach(value => { row.insertCell().textContent = value || '—'; });
            });
            table.appendChild(body);
            container.appendChild(table);
        } catch (error) {
            container.textContent = `Unable to load evaluation records: ${error.message}`;
        }
    },

    async addAccuracyRecord() {
        const values = {
            studentId: document.getElementById('evalStudentId').value.trim(),
            measurementId: document.getElementById('evalMeasurementId').value.trim(),
            automatedWeight: Number(document.getElementById('evalAutoWeight').value),
            referenceWeight: Number(document.getElementById('evalRefWeight').value),
            automatedHeight: Number(document.getElementById('evalAutoHeight').value),
            referenceHeight: Number(document.getElementById('evalRefHeight').value),
            evaluator: document.getElementById('evalEvaluator').value.trim(),
            measurementDate: new Date().toISOString().slice(0, 10)
        };
        if (!values.studentId || !values.measurementId || !values.evaluator
            || !Number.isFinite(values.automatedWeight) || !Number.isFinite(values.referenceWeight)
            || !Number.isFinite(values.automatedHeight) || !Number.isFinite(values.referenceHeight)) {
            return App.notify('Complete every field with a valid value.', 'warning');
        }
        try {
            await API.createAccuracyRecord(values);
            document.getElementById('accuracyForm').reset();
            App.notify('Accuracy evaluation saved.', 'success');
            await this.loadAccuracyRecords();
        } catch (error) {
            App.notify(`Could not save evaluation: ${error.message}`, 'error');
        }
    },

    calculateEfficiency() {
        const parseDate = id => new Date(document.getElementById(id).value).getTime();
        const autoStart = parseDate('evalAutoStart');
        const autoEnd = parseDate('evalAutoEnd');
        const manualStart = parseDate('evalManualStart');
        const manualEnd = parseDate('evalManualEnd');
        if (![autoStart, autoEnd, manualStart, manualEnd].every(Number.isFinite)
            || autoEnd <= autoStart || manualEnd <= manualStart) {
            return App.notify('Each end time must be later than its start time.', 'warning');
        }
        const automated = (autoEnd - autoStart) / 60_000;
        const manual = (manualEnd - manualStart) / 60_000;
        const saved = manual - automated;
        document.getElementById('resultAutoDuration').textContent = `${automated.toFixed(1)} min`;
        document.getElementById('resultManualDuration').textContent = `${manual.toFixed(1)} min`;
        document.getElementById('resultTimeSaved').textContent = `${saved.toFixed(1)} min`;
        document.getElementById('resultPercentage').textContent = `${((saved / manual) * 100).toFixed(1)}%`;
        document.getElementById('efficiencyResults').hidden = false;
    }
};

window.showTab = tabName => {
    const accuracy = tabName === 'accuracy';
    document.getElementById('accuracyTab').hidden = !accuracy;
    document.getElementById('efficiencyTab').hidden = accuracy;
    document.getElementById('accuracyTabButton').classList.toggle('is-active', accuracy);
    document.getElementById('efficiencyTabButton').classList.toggle('is-active', !accuracy);
    document.getElementById('accuracyTabButton').setAttribute('aria-selected', String(accuracy));
    document.getElementById('efficiencyTabButton').setAttribute('aria-selected', String(!accuracy));
};

window.addAccuracyRecord = () => Research.addAccuracyRecord();
window.calculateEfficiency = () => Research.calculateEfficiency();
appReady.then(() => Research.init());
