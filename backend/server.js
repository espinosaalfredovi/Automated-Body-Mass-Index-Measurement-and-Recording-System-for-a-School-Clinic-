'use strict';

const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const bcrypt = require('bcryptjs');
const { createPasswordHash, verifyPasswordHash } = require('./password_hash');
const { validateConfirmation } = require('./measurement_confirmation');

const PORT = Number(process.env.PORT) || 3000;
const DATA_DIR = path.resolve(__dirname, 'data');
const FRONTEND_DIR = path.resolve(__dirname, '..', 'frontend');
const SESSION_TIMEOUT = 60 * 60 * 1000;
const MAX_BODY_SIZE = 32 * 1024;
const MAX_USERS = 100;
const MAX_STUDENTS = 1000;
const MAX_MEASUREMENTS = 5000;
const sessions = new Map();
const HEADERS = {
    'users.csv': 'id,username,password_hash,full_name,role,status,created_at',
    'students.csv': 'student_id,qr_code_id,first_name,middle_name,last_name,grade_level,section,date_of_birth,age,sex,registration_date',
    'measurements.csv': 'measurement_id,student_id,weight,height,bmi,bmi_classification,date,time,status,source',
    'research_evaluations.csv': 'evaluation_id,student_id,measurement_id,automated_weight,reference_weight,automated_height,reference_height,automated_bmi,reference_bmi,measurement_date,evaluator,absolute_error,absolute_percentage_error',
    'logs.csv': 'log_id,timestamp,event,details'
};

async function verifyStoredPassword(password, storedHash) {
    if (storedHash.startsWith('pbkdf2_sha256$')) {
        return verifyPasswordHash(password, storedHash);
    }
    try {
        return await bcrypt.compare(password, storedHash);
    } catch (error) {
        return false;
    }
}
const MIME_TYPES = {
    '.html': 'text/html; charset=utf-8',
    '.css': 'text/css; charset=utf-8',
    '.js': 'text/javascript; charset=utf-8',
    '.json': 'application/json; charset=utf-8',
    '.svg': 'image/svg+xml',
    '.png': 'image/png',
    '.ico': 'image/x-icon'
};

function ensureDataFiles() {
    fs.mkdirSync(DATA_DIR, { recursive: true });
    Object.keys(HEADERS).forEach(file => {
        const filePath = path.join(DATA_DIR, file);
        if (!fs.existsSync(filePath)) {
            fs.writeFileSync(filePath, `${HEADERS[file]}\n`, { flag: 'wx' });
        } else if (fs.statSync(filePath).size === 0) {
            fs.writeFileSync(filePath, `${HEADERS[file]}\n`);
        }
    });
}

function parseCsv(text) {
    const rows = [];
    let row = [];
    let field = '';
    let quoted = false;

    for (let i = 0; i < text.length; i += 1) {
        const char = text[i];
        if (quoted) {
            if (char === '"' && text[i + 1] === '"') {
                field += '"';
                i += 1;
            } else if (char === '"') {
                quoted = false;
            } else {
                field += char;
            }
        } else if (char === '"' && field.length === 0) {
            quoted = true;
        } else if (char === ',') {
            row.push(field);
            field = '';
        } else if (char === '\n' || char === '\r') {
            if (char === '\r' && text[i + 1] === '\n') i += 1;
            row.push(field);
            if (row.some(value => value !== '')) rows.push(row);
            row = [];
            field = '';
        } else {
            field += char;
        }
    }

    if (field !== '' || row.length > 0) {
        row.push(field);
        if (row.some(value => value !== '')) rows.push(row);
    }
    return rows;
}

function csvEscape(value) {
    const text = value === null || value === undefined ? '' : String(value);
    return /[",\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

function readTable(file) {
    const rows = parseCsv(fs.readFileSync(path.join(DATA_DIR, file), 'utf8'));
    const headers = rows.shift() || HEADERS[file].split(',');
    return rows.map(values => {
        const normalizedValues = file === 'logs.csv' && values.length > headers.length
            ? values.slice(0, headers.length - 1).concat(values.slice(headers.length - 1).join(','))
            : values;
        const record = {};
        headers.forEach((header, index) => {
            record[header] = normalizedValues[index] || '';
        });
        return record;
    }).filter(record => Object.values(record).some(value => value !== ''));
}

function writeTable(file, records) {
    const headers = HEADERS[file].split(',');
    const contents = [headers.join(',')]
        .concat(records.map(record => headers.map(header => csvEscape(record[header])).join(',')))
        .join('\n');
    const filePath = path.join(DATA_DIR, file);
    const temporaryPath = `${filePath}.${process.pid}.tmp`;
    fs.writeFileSync(temporaryPath, `${contents}\n`);
    fs.renameSync(temporaryPath, filePath);
}

function appendTable(file, record) {
    const headers = HEADERS[file].split(',');
    const line = headers.map(header => csvEscape(record[header])).join(',');
    const filePath = path.join(DATA_DIR, file);
    const current = fs.readFileSync(filePath, 'utf8');
    const separator = current.length && !/[\r\n]$/.test(current) ? '\n' : '';
    fs.appendFileSync(filePath, `${separator}${line}\n`, 'utf8');
}

function sendJson(res, status, value) {
    res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
    res.end(JSON.stringify(value));
}

function sendError(res, status, message) {
    sendJson(res, status, { success: false, message });
}

function readBody(req) {
    return new Promise((resolve, reject) => {
        let body = '';
        let tooLarge = false;
        req.on('data', chunk => {
            if (tooLarge) return;
            body += chunk;
            if (body.length > MAX_BODY_SIZE) {
                tooLarge = true;
                body = '';
                reject(Object.assign(new Error('Request body is too large'), { status: 413 }));
            }
        });
        req.on('end', () => {
            if (tooLarge) return;
            if (!body) return resolve({});
            try {
                const parsed = JSON.parse(body);
                if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
                    throw Object.assign(new Error('Request body must be a JSON object'), { status: 400 });
                }
                resolve(parsed);
            } catch (error) {
                reject(error.status ? error : Object.assign(new Error('Request body must be valid JSON'), { status: 400 }));
            }
        });
        req.on('error', reject);
    });
}

function createSession(user) {
    for (const [token, session] of sessions) {
        if (session.expiresAt <= Date.now()) sessions.delete(token);
    }
    const token = crypto.randomBytes(32).toString('hex');
    sessions.set(token, { user, expiresAt: Date.now() + SESSION_TIMEOUT });
    return token;
}

function currentSession(req) {
    const cookie = req.headers.cookie || '';
    const match = cookie.match(/(?:^|;\s*)bmi_session=([a-f0-9]+)/);
    if (!match) return null;
    const session = sessions.get(match[1]);
    if (!session || session.expiresAt <= Date.now()) {
        sessions.delete(match[1]);
        return null;
    }
    return { token: match[1], user: session.user };
}

function isHardwareEndpoint(pathname) {
    return pathname === '/api/device/heartbeat'
        || pathname === '/api/event/qr_scan'
        || pathname === '/api/student/lookup'
        || pathname === '/api/measurement/completed';
}

function getStudentByQr(qrCodeId) {
    return readTable('students.csv').find(student => student.qr_code_id === qrCodeId);
}

function getStudentView(record) {
    return {
        studentId: record.student_id,
        qrCodeId: record.qr_code_id,
        firstName: record.first_name,
        middleName: record.middle_name,
        lastName: record.last_name,
        gradeLevel: record.grade_level,
        section: record.section,
        dateOfBirth: record.date_of_birth,
        age: record.age,
        sex: record.sex,
        registrationDate: record.registration_date
    };
}

function isValidText(value, maxLength, required = false) {
    return typeof value === 'string'
        && Buffer.byteLength(value, 'utf8') <= maxLength
        && (!required || value.length > 0)
        && !/[\u0000-\u001f\u007f]/.test(value);
}

function isValidStudentRecord(record) {
    const validIdentifier = value => /^[A-Za-z0-9._-]{1,64}$/.test(value);
    const validOptionalDate = value => value === '' || isValidIsoDate(value);
    const validAge = value => value === ''
        || (/^\d{1,2}$/.test(value) && Number(value) >= 5 && Number(value) <= 25);
    return validIdentifier(record.student_id)
        && validIdentifier(record.qr_code_id)
        && isValidText(record.first_name, 80, true)
        && isValidText(record.middle_name, 80)
        && isValidText(record.last_name, 80, true)
        && isValidText(record.grade_level, 16)
        && isValidText(record.section, 40)
        && isValidText(record.date_of_birth, 10)
        && validOptionalDate(record.date_of_birth)
        && isValidText(record.age, 2)
        && validAge(record.age)
        && isValidText(record.sex, 1)
        && (record.sex === '' || record.sex === 'M' || record.sex === 'F')
        && isValidText(record.registration_date, 10)
        && validOptionalDate(record.registration_date);
}

function getMeasurementView(record, studentsById) {
    const student = studentsById
        ? studentsById.get(record.student_id)
        : readTable('students.csv').find(item => item.student_id === record.student_id);
    const numberOrNull = value => value === '' || value === undefined || value === null
        ? null : Number(value);
    return {
        measurementId: record.measurement_id,
        studentId: record.student_id,
        studentName: student ? `${student.first_name} ${student.last_name}`.trim() : '',
        gradeLevel: student ? student.grade_level : '',
        weight: numberOrNull(record.weight),
        height: numberOrNull(record.height),
        bmi: numberOrNull(record.bmi),
        bmiClassification: record.bmi_classification,
        date: record.date,
        time: record.time,
        status: record.status,
        source: record.source
    };
}

function bmiClassification(bmi) {
    if (bmi < 18.5) return 'Underweight';
    if (bmi < 25) return 'Normal';
    if (bmi < 30) return 'Overweight';
    return 'Obese';
}

function logEvent(event, details, actor = '', target = '') {
    const logValue = (value, limit) => String(value === null || value === undefined ? '' : value)
        .replace(/[\r\n]/g, ' ')
        .slice(0, limit);
    appendTable('logs.csv', {
        log_id: createId('LOG'),
        timestamp: new Date().toISOString(),
        event: logValue(event, 64),
        details: actor || target
            ? JSON.stringify({
                actor: logValue(actor, 64),
                target: logValue(target, 128),
                details: logValue(details, 256)
            })
            : logValue(details, 256)
    });
}

function createId(prefix) {
    return `${prefix}-${Date.now()}-${crypto.randomBytes(3).toString('hex')}`;
}

function requireRole(req, res, allowedRoles) {
    const session = currentSession(req);
    if (!session) {
        sendError(res, 401, 'Please sign in to continue.');
        return null;
    }
    if (!allowedRoles.includes(session.user.role)) {
        sendError(res, 403, 'You do not have permission to perform this action.');
        return null;
    }
    return session.user;
}

function revokeSessionsForUser(userId) {
    for (const [token, session] of sessions) {
        if (session.user.id === userId) sessions.delete(token);
    }
}

function parseUtcTimestamp(value) {
    if (typeof value !== 'string' ||
        !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{3})?Z$/.test(value)) {
        throw Object.assign(new Error('An ISO 8601 UTC timestamp is required.'), { status: 400 });
    }
    const parsed = new Date(value);
    if (!Number.isFinite(parsed.getTime()) ||
        parsed.toISOString().slice(0, 19) !== value.slice(0, 19)) {
        throw Object.assign(new Error('An ISO 8601 UTC timestamp is required.'), { status: 400 });
    }
    return { date: value.slice(0, 10), time: value.slice(11, 19) };
}

function isValidIsoDate(value) {
    if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
    const parsed = new Date(`${value}T00:00:00.000Z`);
    return Number.isFinite(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
}

function isValidCreatedAt(value) {
    if (typeof value !== 'string' ||
        !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(value) ||
        !isValidIsoDate(value.slice(0, 10))) {
        return false;
    }
    return Number(value.slice(11, 13)) <= 23
        && Number(value.slice(14, 16)) <= 59
        && Number(value.slice(17, 19)) <= 59;
}

function parsePositiveNumber(value, field, minimum, maximum) {
    const number = Number(value);
    if (!Number.isFinite(number) || number < minimum || number > maximum) {
        throw Object.assign(new Error(`${field} must be between ${minimum} and ${maximum}.`), { status: 400 });
    }
    return number;
}

async function route(req, res) {
    const url = new URL(req.url, `http://${req.headers.host || 'localhost'}`);
    const pathname = url.pathname;
    const allowedRoles = ['staff', 'doctor', 'admin', 'superadmin'];

    if (req.method === 'OPTIONS') {
        res.writeHead(204, { 'Access-Control-Allow-Methods': 'GET, POST, PUT, DELETE, OPTIONS', 'Access-Control-Allow-Headers': 'Content-Type' });
        res.end();
        return;
    }

    if (pathname === '/api/auth/login' && req.method === 'POST') {
        const body = await readBody(req);
        if (typeof body.username !== 'string' || typeof body.password !== 'string') {
            sendError(res, 400, 'Username and password are required.');
            return;
        }
        const user = readTable('users.csv').find(item => item.username === body.username.trim());
        const validRole = user && ['staff', 'doctor', 'admin', 'superadmin'].includes((user.role || '').trim().toLowerCase());
        const active = user && ['active', 'enabled'].includes((user.status || '').trim().toLowerCase());
        let validPassword = false;
        if (user && validRole && active && user.password_hash) {
            validPassword = await verifyStoredPassword(body.password, user.password_hash);
        }
        if (!user || !validRole || !active || !validPassword) {
            logEvent('login_failed', 'Invalid credentials, inactive account, or unsupported role',
                body.username.trim().slice(0, 64), 'auth');
            sendError(res, 401, 'Invalid username or password.');
            return;
        }
        const safeUser = {
            id: user.id,
            username: user.username,
            fullName: user.full_name,
            role: user.role.trim().toLowerCase()
        };
        const token = createSession(safeUser);
        logEvent('login_succeeded', `role=${safeUser.role}`, safeUser.username, 'auth');
        res.writeHead(200, {
            'Content-Type': 'application/json; charset=utf-8',
            'Cache-Control': 'no-store',
            'Set-Cookie': `bmi_session=${token}; HttpOnly; SameSite=Strict; Path=/; Max-Age=${Math.floor(SESSION_TIMEOUT / 1000)}`
        });
        res.end(JSON.stringify({ success: true, user: safeUser }));
        return;
    }

    if (pathname === '/api/auth/logout' && (req.method === 'POST' || req.method === 'GET')) {
        const session = currentSession(req);
        if (session) {
            sessions.delete(session.token);
            logEvent('logout', '', session.user.username, 'auth');
        }
        res.writeHead(200, {
            'Content-Type': 'application/json; charset=utf-8',
            'Cache-Control': 'no-store',
            'Set-Cookie': 'bmi_session=; HttpOnly; SameSite=Strict; Path=/; Max-Age=0'
        });
        res.end(JSON.stringify({ success: true }));
        return;
    }

    if (pathname === '/api/auth/session' && req.method === 'GET') {
        const session = currentSession(req);
        sendJson(res, 200, session
            ? { authenticated: true, user: session.user }
            : { authenticated: false });
        return;
    }

    if (isHardwareEndpoint(pathname)) {
        const user = requireRole(req, res, allowedRoles);
        if (!user) return;
        const body = req.method === 'POST' ? await readBody(req) : {};
        if (pathname === '/api/device/heartbeat' && req.method === 'GET') {
            sendError(res, 503, 'The development server has no UART and cannot verify an ESP32 heartbeat.');
            return;
        }
        if (pathname === '/api/event/qr_scan' && req.method === 'GET') {
            const student = getStudentByQr(url.searchParams.get('qr_code_id') || '');
            if (!student) return sendError(res, 404, 'QR code not found.');
            sendJson(res, 200, { success: true, student: getStudentView(student) });
            return;
        }
        if (pathname === '/api/student/lookup' && req.method === 'GET') {
            const student = getStudentByQr(url.searchParams.get('qr_code_id') || '');
            if (!student) return sendError(res, 404, 'QR code not found.');
            sendJson(res, 200, { success: true, student: getStudentView(student) });
            return;
        }
        if (pathname === '/api/measurement/completed' && req.method === 'POST') {
            const student = body.qr_code_id || body.qrCodeId
                ? getStudentByQr(body.qr_code_id || body.qrCodeId)
                : readTable('students.csv').find(item => item.student_id === String(body.studentId || '').trim());
            if (!student) return sendError(res, 400, 'QR code not found.');
            const { weight, height } = validateConfirmation(body);
            const timestamp = parseUtcTimestamp(body.timestamp);
            const bmi = Number((weight / Math.pow(height / 100, 2)).toFixed(2));
            const measurements = readTable('measurements.csv');
            const requestId = String(body.requestId || '').trim();
            if (!/^MEAS-[A-Za-z0-9._-]{1,59}$/.test(requestId)) {
                return sendError(res, 400, 'Measurement request ID is invalid.');
            }
            const existing = measurements.find(record => record.measurement_id === requestId);
            if (existing) {
                if (existing.student_id !== student.student_id) {
                    return sendError(res, 409, 'Measurement request ID is already associated with another student.');
                }
                sendJson(res, 200, { success: true, measurement: getMeasurementView(existing) });
                return;
            }
            if (measurements.length >= MAX_MEASUREMENTS) {
                return sendError(res, 409, 'The measurement table has reached its configured limit.');
            }
            const record = {
                measurement_id: requestId,
                student_id: student.student_id,
                weight: weight.toFixed(1),
                height: height.toFixed(1),
                bmi: bmi.toFixed(2),
                bmi_classification: bmiClassification(bmi),
                date: timestamp.date,
                time: timestamp.time,
                status: 'completed',
                source: 'ESP32_2'
            };
            appendTable('measurements.csv', record);
            logEvent('measurement_completed', '', user.username, record.measurement_id);
            sendJson(res, 201, { success: true, measurement: getMeasurementView(record) });
            return;
        }
    }

    if (pathname === '/api/activity-logs') {
        const session = currentSession(req);
        if (!session || session.user.role !== 'superadmin') {
            sendError(res, 403, 'Access Denied (403): Superadmin access required.');
            return;
        }
        if (req.method !== 'GET') {
            res.writeHead(405, { Allow: 'GET' });
            res.end('Method not allowed');
            return;
        }
        const records = readTable('logs.csv').slice(-100).reverse().map(record => {
            let metadata;
            try {
                metadata = JSON.parse(record.details);
            } catch (error) {
                metadata = null;
            }
            return {
                date: record.timestamp,
                actor: metadata && metadata.actor ? metadata.actor : '—',
                action: record.event,
                target: metadata && metadata.target ? metadata.target : '—',
                details: metadata && Object.prototype.hasOwnProperty.call(metadata, 'details')
                    ? String(metadata.details || '')
                    : record.details
            };
        });
        sendJson(res, 200, records);
        return;
    }

    if (pathname === '/api/users') {
        const user = requireRole(req, res, ['superadmin']);
        if (!user) return;

        if (req.method === 'GET') {
            sendJson(res, 200, readTable('users.csv').map(record => ({
                id: record.id,
                username: record.username,
                fullName: record.full_name,
                role: (record.role || '').trim().toLowerCase(),
                status: (record.status || '').trim().toLowerCase(),
                protected: false
            })));
            return;
        }

        if (req.method === 'POST') {
            const body = await readBody(req);
            const username = typeof body.username === 'string' ? body.username.trim().toLowerCase() : '';
            const fullName = typeof body.fullName === 'string' ? body.fullName.trim() : '';
            const password = typeof body.password === 'string' ? body.password : '';
            const role = typeof body.role === 'string' ? body.role.trim().toLowerCase() : '';
            const createdAt = typeof body.createdAt === 'string' ? body.createdAt : '';
            const validCreatedAt = isValidCreatedAt(createdAt);
            if (!/^[a-z0-9._-]{3,32}$/.test(username)
                || !fullName || Buffer.byteLength(fullName, 'utf8') > 64
                || /[\u0000-\u001f\u007f]/.test(fullName)
                || Buffer.byteLength(password, 'utf8') < 12
                || Buffer.byteLength(password, 'utf8') > 128
                || !['staff', 'doctor', 'admin', 'superadmin'].includes(role)
                || !validCreatedAt) {
                sendError(res, 400, 'Provide a valid username, full name, role, timestamp, and password of 12 to 128 characters.');
                return;
            }

            const users = readTable('users.csv');
            if (users.length >= MAX_USERS) {
                sendError(res, 409, 'The configured account limit has been reached.');
                return;
            }
            if (users.some(record => (record.username || '').trim().toLowerCase() === username)) {
                sendError(res, 409, 'That username is already in use.');
                return;
            }
            const id = createId('USR');
            users.push({
                id,
                username,
                password_hash: createPasswordHash(password),
                full_name: fullName,
                role,
                status: 'active',
                created_at: createdAt
            });
            writeTable('users.csv', users);
            logEvent('user_created', 'Account created', user.username, username);
            sendJson(res, 201, { success: true });
            return;
        }

        if (req.method === 'PUT') {
            const body = await readBody(req);
            const id = typeof body.id === 'string' ? body.id.trim() : '';
            const fullName = typeof body.fullName === 'string' ? body.fullName.trim() : '';
            const role = typeof body.role === 'string' ? body.role.trim().toLowerCase() : '';
            const status = typeof body.status === 'string' ? body.status.trim().toLowerCase() : '';
            const password = typeof body.password === 'string' ? body.password : '';
            if (!id || !fullName || Buffer.byteLength(fullName, 'utf8') > 64
                || /[\u0000-\u001f\u007f]/.test(fullName)
                || !['staff', 'doctor', 'admin', 'superadmin'].includes(role)
                || !['active', 'disabled'].includes(status)
                || (password && (Buffer.byteLength(password, 'utf8') < 12
                    || Buffer.byteLength(password, 'utf8') > 128))) {
                sendError(res, 400, 'Provide a valid account ID, full name, role, status, and optional password of at least 12 characters.');
                return;
            }

            const users = readTable('users.csv');
            const index = users.findIndex(record => record.id === id);
            if (index < 0) {
                sendError(res, 404, 'Account not found.');
                return;
            }
            users[index].full_name = fullName;
            users[index].role = role;
            users[index].status = status;
            if (password) users[index].password_hash = createPasswordHash(password);
            writeTable('users.csv', users);
            revokeSessionsForUser(id);
            logEvent('user_updated', password ? 'Account and password updated' : 'Account updated',
                user.username, users[index].username);
            sendJson(res, 200, { success: true });
            return;
        }

        if (req.method === 'DELETE') {
            const id = url.searchParams.get('id') || '';
            const users = readTable('users.csv');
            const index = users.findIndex(record => record.id === id);
            if (!id) {
                sendError(res, 400, 'An account ID is required.');
                return;
            }
            if (index < 0) {
                sendError(res, 404, 'Account not found.');
                return;
            }
            users[index].status = 'disabled';
            writeTable('users.csv', users);
            revokeSessionsForUser(id);
            logEvent('user_updated', 'Account disabled', user.username, users[index].username);
            sendJson(res, 200, { success: true });
            return;
        }

        res.writeHead(405, {
            Allow: 'GET, POST, PUT, DELETE',
            'Content-Type': 'application/json; charset=utf-8'
        });
        res.end(JSON.stringify({ success: false, message: 'Method not allowed.' }));
        return;
    }

    if (pathname.startsWith('/api/')) {
        const user = requireRole(req, res, allowedRoles);
        if (!user) return;

        if (pathname === '/api/dashboard/stats' && req.method === 'GET') {
            const students = readTable('students.csv');
            const measurements = readTable('measurements.csv');
            const requestedToday = url.searchParams.get('today');
            const latestMeasurement = measurements.slice().reverse().find(item => isValidIsoDate(item.date));
            const today = isValidIsoDate(requestedToday)
                ? requestedToday
                : latestMeasurement ? latestMeasurement.date : '1970-01-01';
            const hasNumber = value => value !== '' && Number.isFinite(Number(value));
            const validMeasurements = measurements.filter(item =>
                hasNumber(item.weight) && hasNumber(item.height) && hasNumber(item.bmi));
            const average = key => validMeasurements.length
                ? validMeasurements.reduce((sum, item) => sum + Number(item[key]), 0) / validMeasurements.length
                : 0;
            const todayMilliseconds = Date.parse(`${today}T00:00:00.000Z`);
            const dailyCounts = new Map();
            measurements.forEach(item => {
                if (item.date) dailyCounts.set(item.date, (dailyCounts.get(item.date) || 0) + 1);
            });
            sendJson(res, 200, {
                totalStudents: students.length,
                totalMeasurements: measurements.length,
                measurementsToday: measurements.filter(item => item.date === today).length,
                assessments: readTable('research_evaluations.csv').length,
                averageWeight: Number(average('weight').toFixed(1)),
                averageHeight: Number(average('height').toFixed(1)),
                averageBMI: Number(average('bmi').toFixed(2)),
                pendingMeasurements: 0,
                weeklyMeasurements: Array.from({ length: 7 }, (_, index) => {
                    const date = new Date(todayMilliseconds - (6 - index) * 86_400_000)
                        .toISOString().slice(0, 10);
                    return {
                        date,
                        count: dailyCounts.get(date) || 0
                    };
                })
            });
            return;
        }

        if (pathname === '/api/students' && req.method === 'GET') {
            sendJson(res, 200, readTable('students.csv').map(getStudentView));
            return;
        }
        if (pathname === '/api/students' && req.method === 'POST') {
            const body = await readBody(req);
            const record = {
                student_id: String(body.studentId || '').trim(),
                qr_code_id: String(body.qrCodeId || '').trim(),
                first_name: String(body.firstName || '').trim(),
                middle_name: String(body.middleName || '').trim(),
                last_name: String(body.lastName || '').trim(),
                grade_level: String(body.gradeLevel || '').trim(),
                section: String(body.section || '').trim(),
                date_of_birth: String(body.dateOfBirth || '').trim(),
                age: String(body.age || '').trim(),
                sex: String(body.sex || '').trim(),
                registration_date: String(body.registrationDate || '').trim()
            };
            if (!isValidStudentRecord(record)) {
                sendError(res, 400, 'Provide valid student and QR IDs, names, date, age, and sex.');
                return;
            }
            const students = readTable('students.csv');
            if (students.length >= MAX_STUDENTS) {
                sendError(res, 409, 'The student table has reached its configured limit.');
                return;
            }
            if (students.some(item => item.student_id === record.student_id || item.qr_code_id === record.qr_code_id)) {
                sendError(res, 409, 'Student ID or QR code already exists.');
                return;
            }
            students.push(record);
            writeTable('students.csv', students);
            logEvent('student_created', '', user.username, record.student_id);
            sendJson(res, 201, { success: true, student: getStudentView(record) });
            return;
        }

        const studentMatch = pathname.match(/^\/api\/students\/([^/]+)$/);
        if (studentMatch) {
            const studentId = decodeURIComponent(studentMatch[1]);
            const students = readTable('students.csv');
            const index = students.findIndex(item => item.student_id === studentId);
            if (index < 0) return sendError(res, 404, 'Student not found.');
            if (req.method === 'GET') {
                sendJson(res, 200, getStudentView(students[index]));
                return;
            }
            if (req.method === 'PUT') {
                const body = await readBody(req);
                const current = students[index];
                const updated = {
                    ...current,
                    qr_code_id: String(body.qrCodeId ?? current.qr_code_id).trim(),
                    first_name: String(body.firstName ?? current.first_name).trim(),
                    middle_name: String(body.middleName ?? current.middle_name).trim(),
                    last_name: String(body.lastName ?? current.last_name).trim(),
                    grade_level: String(body.gradeLevel ?? current.grade_level).trim(),
                    section: String(body.section ?? current.section).trim(),
                    date_of_birth: String(body.dateOfBirth ?? current.date_of_birth).trim(),
                    age: String(body.age ?? current.age).trim(),
                    sex: String(body.sex ?? current.sex).trim()
                };
                if (!isValidStudentRecord(updated)
                    || students.some((item, rowIndex) => rowIndex !== index && item.qr_code_id === updated.qr_code_id)) {
                    sendError(res, 400, 'Student details are invalid or the QR code is already assigned.');
                    return;
                }
                students[index] = updated;
                writeTable('students.csv', students);
                logEvent('student_updated', '', user.username, studentId);
                sendJson(res, 200, { success: true, student: getStudentView(updated) });
                return;
            }
            if (req.method === 'DELETE') {
                if (readTable('measurements.csv').some(item => item.student_id === studentId)) {
                    sendError(res, 409, 'This student has measurement history and cannot be deleted.');
                    return;
                }
                students.splice(index, 1);
                writeTable('students.csv', students);
                logEvent('student_deleted', '', user.username, studentId);
                sendJson(res, 200, { success: true });
                return;
            }
        }

        if (pathname === '/api/measurements' && req.method === 'GET') {
            const filters = {
                studentId: url.searchParams.get('studentId'),
                dateFrom: url.searchParams.get('dateFrom'),
                dateTo: url.searchParams.get('dateTo')
            };
            const hasLimit = url.searchParams.has('limit');
            const hasOffset = url.searchParams.has('offset');
            const limitValue = url.searchParams.get('limit');
            const offsetValue = url.searchParams.get('offset');
            const limit = hasLimit ? Number(limitValue) : 10;
            const offset = hasOffset ? Number(offsetValue) : 0;
            if ((filters.studentId && !/^[A-Za-z0-9._-]{1,64}$/.test(filters.studentId))
                || (filters.dateFrom && !isValidIsoDate(filters.dateFrom))
                || (filters.dateTo && !isValidIsoDate(filters.dateTo))
                || (hasLimit && !/^[1-9]\d*$/.test(limitValue))
                || (hasOffset && !/^(0|[1-9]\d*)$/.test(offsetValue))
                || !Number.isInteger(limit) || limit < 1 || limit > 100
                || (hasOffset && (!hasLimit || !Number.isInteger(offset)
                    || offset < 0 || offset > MAX_MEASUREMENTS))) {
                sendError(res, 400, 'Measurement filters are invalid.');
                return;
            }
            const measurements = readTable('measurements.csv').filter(item =>
                (!filters.studentId || item.student_id === filters.studentId)
                && (!filters.dateFrom || item.date >= filters.dateFrom)
                && (!filters.dateTo || item.date <= filters.dateTo));
            const studentsById = new Map(readTable('students.csv').map(student => [student.student_id, student]));
            const page = hasOffset
                ? measurements.slice(offset, offset + limit)
                : (filters.studentId && !hasLimit ? measurements : measurements.slice(-limit));
            sendJson(res, 200, page.map(record => getMeasurementView(record, studentsById)));
            return;
        }
        if (pathname === '/api/measurements' && req.method === 'POST') {
            const body = await readBody(req);
            const student = readTable('students.csv').find(item => item.student_id === String(body.studentId || '').trim());
            if (!student) {
                sendError(res, 400, 'Student not found.');
                return;
            }
            const { weight, height } = validateConfirmation(body);
            const timestamp = parseUtcTimestamp(body.timestamp);
            const bmi = Number((weight / Math.pow(height / 100, 2)).toFixed(2));
            const requestId = String(body.requestId || '').trim();
            if (!/^MEAS-[A-Za-z0-9._-]{1,59}$/.test(requestId)) {
                sendError(res, 400, 'Measurement request ID is invalid.');
                return;
            }
            const record = {
                measurement_id: requestId,
                student_id: student.student_id,
                weight: weight.toFixed(1),
                height: height.toFixed(1),
                bmi: bmi.toFixed(2),
                bmi_classification: bmiClassification(bmi),
                date: timestamp.date,
                time: timestamp.time,
                status: 'completed',
                source: String(body.source || 'dashboard')
            };
            if (!isValidText(record.source, 32, true)) {
                sendError(res, 400, 'Measurement source is invalid.');
                return;
            }
            const measurements = readTable('measurements.csv');
            const existing = measurements.find(item => item.measurement_id === requestId);
            if (existing) {
                if (existing.student_id !== student.student_id) {
                    sendError(res, 409, 'Measurement request ID is already associated with another student.');
                    return;
                }
                sendJson(res, 200, { success: true, measurement: getMeasurementView(existing) });
                return;
            }
            if (measurements.length >= MAX_MEASUREMENTS) {
                sendError(res, 409, 'The measurement table has reached its configured limit.');
                return;
            }
            appendTable('measurements.csv', record);
            logEvent('measurement_completed', '', user.username, record.measurement_id);
            sendJson(res, 201, { success: true, measurement: getMeasurementView(record) });
            return;
        }

        if (pathname === '/api/research/accuracy' && req.method === 'GET') {
            if (!requireRole(req, res, ['admin', 'doctor', 'superadmin'])) return;
            sendJson(res, 200, readTable('research_evaluations.csv').map(item => ({
                evaluationId: item.evaluation_id,
                studentId: item.student_id,
                measurementId: item.measurement_id,
                automatedWeight: Number(item.automated_weight),
                referenceWeight: Number(item.reference_weight),
                automatedHeight: Number(item.automated_height),
                referenceHeight: Number(item.reference_height),
                automatedBMI: Number(item.automated_bmi),
                referenceBMI: Number(item.reference_bmi),
                measurementDate: item.measurement_date,
                evaluator: item.evaluator,
                absoluteError: Number(item.absolute_error),
                absolutePercentageError: Number(item.absolute_percentage_error)
            })));
            return;
        }
        if (pathname === '/api/research/evaluations' && req.method === 'POST') {
            if (!requireRole(req, res, ['admin', 'doctor', 'superadmin'])) return;
            const body = await readBody(req);
            const studentId = String(body.studentId || '').trim();
            const measurementId = String(body.measurementId || '').trim();
            const studentExists = readTable('students.csv').some(item => item.student_id === studentId);
            const sourceMeasurement = readTable('measurements.csv')
                .find(item => item.measurement_id === measurementId);
            if (!studentExists || !sourceMeasurement || sourceMeasurement.student_id !== studentId) {
                sendError(res, 400, 'Choose an existing student and measurement.');
                return;
            }
            const automatedWeight = parsePositiveNumber(body.automatedWeight, 'Automated weight', 10, 300);
            const referenceWeight = parsePositiveNumber(body.referenceWeight, 'Reference weight', 10, 300);
            const automatedHeight = parsePositiveNumber(body.automatedHeight, 'Automated height', 50, 250);
            const referenceHeight = parsePositiveNumber(body.referenceHeight, 'Reference height', 50, 250);
            const evaluator = String(body.evaluator || user.fullName || user.username).trim();
            if (!isValidText(evaluator, 80, true)) {
                sendError(res, 400, 'Evaluator name is invalid.');
                return;
            }
            const evaluations = readTable('research_evaluations.csv');
            if (evaluations.length >= MAX_MEASUREMENTS) {
                sendError(res, 409, 'The research table has reached its configured limit.');
                return;
            }
            const automatedBMI = Number((automatedWeight / Math.pow(automatedHeight / 100, 2)).toFixed(2));
            const referenceBMI = Number((referenceWeight / Math.pow(referenceHeight / 100, 2)).toFixed(2));
            const absoluteError = Number(Math.abs(automatedBMI - referenceBMI).toFixed(2));
            const requestedDate = typeof body.measurementDate === 'string'
                ? body.measurementDate.trim() : '';
            const measurementDate = requestedDate || sourceMeasurement.date;
            if (!isValidIsoDate(measurementDate)) {
                sendError(res, 400, 'The evaluation date is invalid.');
                return;
            }
            const record = {
                evaluation_id: createId('EVAL'),
                student_id: studentId,
                measurement_id: measurementId,
                automated_weight: automatedWeight.toFixed(1),
                reference_weight: referenceWeight.toFixed(1),
                automated_height: automatedHeight.toFixed(1),
                reference_height: referenceHeight.toFixed(1),
                automated_bmi: automatedBMI.toFixed(2),
                reference_bmi: referenceBMI.toFixed(2),
                measurement_date: measurementDate,
                evaluator,
                absolute_error: absoluteError.toFixed(2),
                absolute_percentage_error: referenceBMI ? ((absoluteError / referenceBMI) * 100).toFixed(2) : '0.00'
            };
            appendTable('research_evaluations.csv', record);
            logEvent('assessment_created', `student=${studentId}; measurement=${measurementId}`,
                user.username, record.evaluation_id);
            sendJson(res, 201, { success: true, evaluationId: record.evaluation_id });
            return;
        }

        if (pathname === '/api/devices/status' && req.method === 'GET') {
            sendJson(res, 200, {
                measurementConfirmation: {
                    requiredReadings: 5,
                    weightToleranceKg: 1,
                    heightToleranceCm: 1
                },
                esp32_1: {
                    status: 'NOT_DETECTED',
                    wifiAp: 'NOT_DETECTED',
                    sdCard: 'NOT_DETECTED',
                    connectedStations: null,
                    uptime: null
                },
                esp32_2: {
                    status: 'NOT_DETECTED',
                    lastHeartbeat: null,
                    lastCommunication: null,
                    qrScanning: 'not_detected',
                    measurementAvailable: false
                },
                sensors: {
                    hx711: {
                        status: 'NOT_DETECTED',
                        initialized: false,
                        available: false,
                        weightKg: null,
                        readingAtMs: null,
                        readingSequence: null,
                        lastCommunicationAgeMs: null,
                        lastError: 'The development server has no UART and cannot determine sensor connectivity.'
                    },
                    tof: {
                        status: 'NOT_DETECTED',
                        initialized: false,
                        available: false,
                        heightCm: null,
                        readingAtMs: null,
                        readingSequence: null,
                        lastCommunicationAgeMs: null,
                        lastError: 'The development server has no UART and cannot determine sensor connectivity.'
                    },
                    loadCell: {
                        status: 'NOT_DETECTED',
                        initialized: false,
                        available: false,
                        lastCommunicationAgeMs: null,
                        lastError: 'The development server has no sensor UART; HX711 telemetry cannot verify the load-cell bridge.'
                    },
                    qrScanner: {
                        status: 'NOT_DETECTED',
                        initialized: false,
                        available: false,
                        lastCommunicationAgeMs: null,
                        lastError: 'Scanner model, output protocol, and wiring are not configured.'
                    },
                    tft: {
                        status: 'NOT_DETECTED',
                        initialized: false,
                        available: false,
                        lastCommunicationAgeMs: null,
                        lastError: 'Display controller and wiring are not configured.'
                    },
                    touchscreen: {
                        status: 'NOT_DETECTED',
                        initialized: false,
                        available: false,
                        lastCommunicationAgeMs: null,
                        lastError: 'Touch controller and wiring are not configured.'
                    }
                }
            });
            return;
        }

        sendError(res, 404, 'API endpoint not found.');
        return;
    }

    if (req.method !== 'GET' && req.method !== 'HEAD') {
        res.writeHead(405, { Allow: 'GET, HEAD' });
        res.end('Method not allowed');
        return;
    }

    let relativePath;
    try {
        relativePath = decodeURIComponent(pathname === '/' ? '/index.html' : pathname);
    } catch (error) {
        res.writeHead(400);
        res.end('Bad request');
        return;
    }
    const filePath = path.resolve(FRONTEND_DIR, `.${relativePath}`);
    if (!filePath.startsWith(`${FRONTEND_DIR}${path.sep}`) && filePath !== FRONTEND_DIR) {
        res.writeHead(403);
        res.end('Forbidden');
        return;
    }
    if (!fs.existsSync(filePath) || !fs.statSync(filePath).isFile()) {
        res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
        res.end('Not found');
        return;
    }
    res.writeHead(200, {
        'Content-Type': MIME_TYPES[path.extname(filePath).toLowerCase()] || 'application/octet-stream',
        'X-Content-Type-Options': 'nosniff',
        'Referrer-Policy': 'same-origin'
    });
    if (req.method === 'HEAD') return res.end();
    fs.createReadStream(filePath).pipe(res);
}

ensureDataFiles();

const server = http.createServer((req, res) => {
    route(req, res).catch(error => {
        if (res.headersSent || res.destroyed) return;
        const status = error.status || 500;
        if (status === 500) console.error('Request failed:', error.message);
        sendError(res, status, status === 500 ? 'The request could not be completed.' : error.message);
    });
});

server.listen(PORT, '127.0.0.1', () => {
    console.log(`School Clinic BMI development server listening on http://localhost:${PORT}`);
    console.log(`CSV database: ${DATA_DIR}`);
    const users = readTable('users.csv');
    const invalidRoles = users.filter(user => !['staff', 'doctor', 'admin', 'superadmin'].includes((user.role || '').trim().toLowerCase())).length;
    if (invalidRoles) {
        console.warn(`${invalidRoles} account(s) have no supported role and will be denied login. Update users.csv role fields explicitly.`);
    }
});
