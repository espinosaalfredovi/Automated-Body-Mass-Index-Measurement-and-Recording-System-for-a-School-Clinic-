'use strict';

const ActivityLogs = {
    async init() {
        await appReady;
        if (!Auth.currentUser || Auth.currentUser.role !== 'superadmin' ||
            document.body.dataset.page !== 'activity-logs') return;
        document.getElementById('refreshActivityLogs').addEventListener('click', () => this.load());
        await this.load();
    },

    async load() {
        const tbody = document.getElementById('activityLogBody');
        const refresh = document.getElementById('refreshActivityLogs');
        refresh.disabled = true;
        try {
            const records = await API.getActivityLogs();
            tbody.replaceChildren();
            if (!records.length) {
                this.showMessage(tbody, 'No activity has been recorded yet.');
                return;
            }
            records.forEach(record => {
                const row = tbody.insertRow();
                const date = record.date ? new Date(record.date) : null;
                const values = [
                    date && Number.isFinite(date.getTime()) ? date.toISOString().replace('T', ' ').replace('Z', '') : record.date || '—',
                    record.actor || '—',
                    record.action || '—',
                    record.target || '—',
                    record.details || '—'
                ];
                values.forEach(value => { row.insertCell().textContent = value; });
            });
        } catch (error) {
            tbody.replaceChildren();
            this.showMessage(tbody, `Unable to load activity logs: ${error.message}`);
        } finally {
            refresh.disabled = false;
        }
    },

    showMessage(tbody, message) {
        const row = tbody.insertRow();
        const cell = row.insertCell();
        cell.colSpan = 5;
        cell.className = 'table-message';
        cell.textContent = message;
    }
};

appReady.then(() => ActivityLogs.init());
