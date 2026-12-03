'use strict';

const Dashboard = {
    async init() {
        await appReady;
        if (!Auth.currentUser || document.body.dataset.page !== 'dashboard') return;
        await Promise.all([this.loadStats(), this.loadMeasurements()]);
        this.intervalId = window.setInterval(() => {
            this.loadStats();
            this.loadMeasurements();
        }, 30_000);
    },

    async loadStats() {
        try {
            const data = await API.getStats();
            const values = {
                numTotalStudents: data.totalStudents,
                numTotalMeasurements: data.totalMeasurements,
                numTodayMeasurements: data.measurementsToday,
                numAssessments: data.assessments ?? 0
            };
            Object.entries(values).forEach(([id, value]) => {
                const element = document.getElementById(id);
                if (element) element.textContent = value ?? 0;
            });
        } catch (error) {
            App.notify(`Could not load dashboard statistics: ${error.message}`, 'error');
        }
    },

    renderWeeklyChart(days) {
        const chart = document.getElementById('weeklyChart');
        if (!chart) return;
        const max = Math.max(1, ...days.map(day => Number(day.count) || 0));
        chart.replaceChildren();
        days.forEach(day => {
            const item = document.createElement('div');
            item.className = 'chart-day';
            const value = Number(day.count) || 0;
            const bar = document.createElement('div');
            bar.className = 'chart-bar-track';
            const fill = document.createElement('span');
            fill.className = 'chart-bar-fill';
            fill.style.height = `${Math.max(value ? 10 : 2, (value / max) * 100)}%`;
            fill.title = `${value} measurement${value === 1 ? '' : 's'}`;
            bar.appendChild(fill);
            const total = document.createElement('strong');
            total.textContent = String(value);
            const label = document.createElement('span');
            label.className = 'chart-day-label';
            label.textContent = new Date(`${day.date}T12:00:00`).toLocaleDateString(undefined, { weekday: 'short' });
            item.append(bar, total, label);
            chart.appendChild(item);
        });
    },

    async loadMeasurements() {
        const tbody = document.getElementById('measurementTableBody');
        try {
            const records = await API.getMeasurements({ limit: 10 });
            tbody.replaceChildren();
            const recent = records.slice(-10).reverse();
            if (!recent.length) {
                const row = tbody.insertRow();
                const cell = row.insertCell();
                cell.colSpan = 7;
                cell.className = 'table-message';
                cell.textContent = 'No measurements have been recorded yet.';
                return;
            }
            recent.forEach(record => {
                const row = tbody.insertRow();
                const name = record.studentName || record.studentId || '—';
                [
                    name,
                    [record.gradeLevel ? `Grade ${record.gradeLevel}` : '', record.section].filter(Boolean).join(' · ') || '—',
                    Number.isFinite(record.height) ? `${record.height.toFixed(1)} cm` : '—',
                    Number.isFinite(record.weight) ? `${record.weight.toFixed(1)} kg` : '—',
                    Number.isFinite(record.bmi) ? record.bmi.toFixed(2) : '—'
                ].forEach(value => { row.insertCell().textContent = value; });
                const badge = document.createElement('span');
                badge.className = 'badge';
                badge.textContent = record.bmiClassification === 'Normal'
                    ? 'Normal range'
                    : record.bmiClassification || 'Recorded';
                row.insertCell().appendChild(badge);
                row.insertCell().textContent = record.date || '—';
            });
        } catch (error) {
            tbody.replaceChildren();
            const row = tbody.insertRow();
            const cell = row.insertCell();
            cell.colSpan = 7;
            cell.className = 'table-message';
            cell.textContent = `Unable to load measurements: ${error.message}`;
        }
    }
};

appReady.then(() => Dashboard.init());
