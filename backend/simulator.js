'use strict';

const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const PORT = Number(process.env.SIMULATOR_PORT) || 3030;
const DATA_DIR = path.resolve(__dirname, 'data');
const ENABLED = process.env.ENABLE_SIMULATOR === 'true';
const FILES = {
    students: path.join(DATA_DIR, 'students.csv'),
    measurements: path.join(DATA_DIR, 'measurements.csv'),
    logs: path.join(DATA_DIR, 'logs.csv')
};

function parseCsvLine(line) {
    const fields = [];
    let value = '';
    let quoted = false;
    for (let index = 0; index < line.length; index += 1) {
        const char = line[index];
        if (quoted && char === '"' && line[index + 1] === '"') {
            value += '"';
            index += 1;
        } else if (char === '"') {
            quoted = !quoted;
        } else if (char === ',' && !quoted) {
            fields.push(value);
            value = '';
        } else {
            value += char;
        }
    }
    fields.push(value);
    return fields;
}

function csvEscape(value) {
    const text = String(value ?? '');
    return /[",\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

function readStudents() {
    if (!fs.existsSync(FILES.students)) throw new Error('students.csv is missing.');
    return fs.readFileSync(FILES.students, 'utf8').split(/\r?\n/).filter(Boolean).slice(1).map(line => {
        const fields = parseCsvLine(line);
        return {
            studentId: fields[0],
            qrCodeId: fields[1],
            firstName: fields[2],
            lastName: fields[4],
            gradeLevel: fields[5],
            section: fields[6]
        };
    }).filter(student => student.studentId);
}

function simulateMeasurement() {
    const students = readStudents();
    if (!students.length) throw new Error('Add a student record before simulating a measurement.');
    const student = students[Math.floor(Math.random() * students.length)];
    const weight = Number((Math.random() * 20 + 40).toFixed(1));
    const height = Number((150 + Math.random() * 30).toFixed(1));
    const bmi = Number((weight / Math.pow(height / 100, 2)).toFixed(2));
    const classification = bmi < 18.5 ? 'Underweight' : bmi < 25 ? 'Normal' : bmi < 30 ? 'Overweight' : 'Obese';
    const now = new Date();
    const measurementId = `SIM-${now.getTime()}-${crypto.randomBytes(3).toString('hex')}`;
    const fields = [
        measurementId, student.studentId, weight, height, bmi, classification,
        now.toISOString().slice(0, 10), now.toISOString().slice(11, 19), 'completed', 'SIMULATOR'
    ];
    fs.appendFileSync(FILES.measurements, `${fields.map(csvEscape).join(',')}\n`, 'utf8');
    const log = [
        `LOG-${now.getTime()}-${crypto.randomBytes(3).toString('hex')}`, now.toISOString(), 'simulated_measurement',
        `${student.studentId}: ${weight}kg, ${height}cm, BMI ${bmi}`
    ];
    fs.appendFileSync(FILES.logs, `${log.map(csvEscape).join(',')}\n`, 'utf8');
    return {
        measurementId,
        studentId: student.studentId,
        qrCodeId: student.qrCodeId,
        studentName: `${student.firstName} ${student.lastName}`.trim(),
        weight,
        height,
        bmi,
        bmiClassification: classification,
        date: now.toISOString().slice(0, 10),
        time: now.toISOString().slice(11, 19),
        status: 'completed'
    };
}

function sendJson(res, status, value) {
    res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
    res.end(JSON.stringify(value));
}

if (!ENABLED) {
    console.log('Measurement simulator is disabled. Set ENABLE_SIMULATOR=true to enable against disposable test data.');
} else {
    const server = http.createServer((req, res) => {
        const url = new URL(req.url, 'http://127.0.0.1');
        if (req.method === 'GET' && url.pathname === '/api/simulate/measurement') {
            try {
                sendJson(res, 201, { success: true, measurement: simulateMeasurement(), simulated: true });
            } catch (error) {
                sendJson(res, 400, { success: false, message: error.message });
            }
            return;
        }
        if (req.method === 'GET' && url.pathname === '/api/simulate/students') {
            try {
                sendJson(res, 200, { success: true, students: readStudents() });
            } catch (error) {
                sendJson(res, 500, { success: false, message: error.message });
            }
            return;
        }
        if (req.method === 'GET' && url.pathname === '/api/simulate/status') {
            if (!fs.existsSync(FILES.measurements)) {
                sendJson(res, 503, { success: false, message: 'measurements.csv is missing.' });
                return;
            }
            const count = fs.readFileSync(FILES.measurements, 'utf8').split(/\r?\n/).filter(Boolean).length - 1;
            sendJson(res, 200, { simulationMode: 'active', totalMeasurements: Math.max(0, count) });
            return;
        }
        sendJson(res, 404, { success: false, message: 'Not found.' });
    });

    server.listen(PORT, '127.0.0.1', () => {
        console.log(`Measurement simulator listening at http://localhost:${PORT}`);
        console.log('Simulator writes to backend/data CSV files; use disposable data only.');
    });
}
