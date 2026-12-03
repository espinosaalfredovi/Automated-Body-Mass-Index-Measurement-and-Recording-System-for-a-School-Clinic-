'use strict';

const API = {
    async request(endpoint, options = {}) {
        const response = await fetch(`/api${endpoint}`, {
            credentials: 'same-origin',
            headers: {
                Accept: 'application/json',
                ...(options.body ? { 'Content-Type': 'application/json' } : {}),
                ...options.headers
            },
            ...options
        });
        const contentType = response.headers.get('content-type') || '';
        const data = contentType.includes('application/json')
            ? await response.json()
            : null;
        if (!response.ok) {
            throw Object.assign(
                new Error(data && data.message ? data.message : `Request failed (${response.status}).`),
                { status: response.status }
            );
        }
        return data;
    },

    login(username, password) {
        return this.request('/auth/login', {
            method: 'POST',
            body: JSON.stringify({ username, password })
        });
    },

    logout() {
        return this.request('/auth/logout', { method: 'POST' });
    },

    checkSession() {
        return this.request('/auth/session');
    },

    getUsers() {
        return this.request('/users');
    },

    createUser(data) {
        return this.request('/users', { method: 'POST', body: JSON.stringify(data) });
    },

    updateUser(data) {
        return this.request('/users', { method: 'PUT', body: JSON.stringify(data) });
    },

    disableUser(id) {
        return this.request(`/users?id=${encodeURIComponent(id)}`, { method: 'DELETE' });
    },

    getStats() {
        const today = new Date().toISOString().slice(0, 10);
        return this.request(`/dashboard/stats?today=${encodeURIComponent(today)}`);
    },

    getStudents() {
        return this.request('/students');
    },

    getStudentById(studentId) {
        return this.request(`/students/${encodeURIComponent(studentId)}`);
    },

    createStudent(data) {
        return this.request('/students', { method: 'POST', body: JSON.stringify(data) });
    },

    updateStudent(studentId, data) {
        return this.request(`/students/${encodeURIComponent(studentId)}`, {
            method: 'PUT',
            body: JSON.stringify(data)
        });
    },

    deleteStudent(studentId) {
        return this.request(`/students/${encodeURIComponent(studentId)}`, { method: 'DELETE' });
    },

    getMeasurements(filters = {}) {
        if (filters.limit !== undefined || filters.offset !== undefined) {
            const query = new URLSearchParams();
            Object.entries(filters).forEach(([key, value]) => {
                if (value !== undefined && value !== null && value !== '') {
                    query.set(key, value);
                }
            });
            return this.request(`/measurements?${query.toString()}`);
        }
        return this.getAllMeasurements(filters);
    },

    async getAllMeasurements(filters) {
        const pageSize = 100;
        const maxMeasurements = 5000;
        const records = [];
        for (let offset = 0; ; offset += pageSize) {
            const query = new URLSearchParams();
            Object.entries(filters).forEach(([key, value]) => {
                if (value !== undefined && value !== null && value !== '') {
                    query.set(key, value);
                }
            });
            query.set('limit', String(pageSize));
            query.set('offset', String(offset));
            const page = await this.request(`/measurements?${query.toString()}`);
            if (!Array.isArray(page)) {
                throw new Error('The measurements API returned an invalid response.');
            }
            records.push(...page);
            if (page.length < pageSize) return records;
            if (offset >= maxMeasurements) {
                throw new Error('The measurements API exceeded the supported record limit.');
            }
        }
    },

    createMeasurement(data) {
        return this.request('/measurements', { method: 'POST', body: JSON.stringify(data) });
    },

    getDeviceStatus() {
        const controller = new AbortController();
        const timeout = window.setTimeout(() => controller.abort(), 5000);
        return this.request('/devices/status', { signal: controller.signal })
            .finally(() => window.clearTimeout(timeout));
    },

    getAccuracyEvaluations() {
        return this.request('/research/accuracy');
    },

    getActivityLogs() {
        return this.request('/activity-logs');
    },

    createAccuracyRecord(data) {
        return this.request('/research/evaluations', { method: 'POST', body: JSON.stringify(data) });
    }
};
