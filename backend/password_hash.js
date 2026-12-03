'use strict';

const crypto = require('crypto');
const PBKDF2_ITERATIONS = 120000;
const SALT_BYTES = 16;
const KEY_BYTES = 32;

function createPasswordHash(password) {
    if (typeof password !== 'string' || Buffer.byteLength(password, 'utf8') > 128) {
        throw new Error('Password must be a string of at most 128 bytes.');
    }
    const salt = crypto.randomBytes(SALT_BYTES);
    const key = crypto.pbkdf2Sync(password, salt, PBKDF2_ITERATIONS, KEY_BYTES, 'sha256');
    return `pbkdf2_sha256$${PBKDF2_ITERATIONS}$${salt.toString('hex')}$${key.toString('hex')}`;
}

function verifyPasswordHash(password, encodedHash) {
    if (typeof password !== 'string' || typeof encodedHash !== 'string') return false;
    const parts = encodedHash.split('$');
    if (parts.length !== 4 || parts[0] !== 'pbkdf2_sha256' ||
        parts[1] !== String(PBKDF2_ITERATIONS) ||
        !/^[0-9a-f]{32}$/i.test(parts[2]) ||
        !/^[0-9a-f]{64}$/i.test(parts[3]) ||
        Buffer.byteLength(password, 'utf8') > 128) {
        return false;
    }

    const salt = Buffer.from(parts[2], 'hex');
    const expected = Buffer.from(parts[3], 'hex');
    const actual = crypto.pbkdf2Sync(password, salt, PBKDF2_ITERATIONS, KEY_BYTES, 'sha256');
    return crypto.timingSafeEqual(actual, expected);
}

function readHiddenPassword(prompt) {
    return new Promise((resolve, reject) => {
        const input = process.stdin;
        if (!input.isTTY || typeof input.setRawMode !== 'function') {
            reject(new Error('Run this command in an interactive terminal.'));
            return;
        }

        let password = '';
        const finish = (error) => {
            input.removeListener('data', onData);
            input.setRawMode(false);
            input.pause();
            process.stdout.write('\n');
            if (error) reject(error);
            else resolve(password);
        };
        const onData = (key) => {
            if (key === '\u0003') {
                finish(new Error('Password entry cancelled.'));
            } else if (key === '\r' || key === '\n') {
                finish();
            } else if (key === '\u007f' || key === '\b') {
                password = password.slice(0, -1);
            } else if (key >= ' ' && key <= '~') {
                password += key;
            }
        };

        process.stdout.write(prompt);
        input.setRawMode(true);
        input.setEncoding('utf8');
        input.resume();
        input.on('data', onData);
    });
}

if (require.main === module) {
    readHiddenPassword('Password for this test account (input hidden): ')
        .then(password => {
            if (password.length < 12) {
                throw new Error('Use a password of at least 12 characters.');
            }
            process.stdout.write(`${createPasswordHash(password)}\n`);
        })
        .catch(error => {
            console.error(error.message);
            process.exitCode = 1;
        });
}

module.exports = { createPasswordHash, verifyPasswordHash };
