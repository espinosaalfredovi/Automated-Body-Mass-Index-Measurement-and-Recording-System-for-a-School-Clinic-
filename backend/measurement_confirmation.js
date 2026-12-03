'use strict';

const REQUIRED_READINGS = 5;
const WEIGHT_TOLERANCE_KG = 1;
const HEIGHT_TOLERANCE_CM = 1;

function confirmedAverage(values, sequences, minimum, maximum, tolerance, field) {
    if (!Array.isArray(values) || !Array.isArray(sequences) ||
        values.length !== REQUIRED_READINGS || sequences.length !== REQUIRED_READINGS) {
        throw Object.assign(new Error(`Five confirmed ${field} readings are required.`), { status: 400 });
    }

    const readings = values.map((value, index) => {
        if (typeof value !== 'number' || !Number.isFinite(value) ||
            value < minimum || value > maximum) {
            throw Object.assign(new Error(`A confirmed ${field} reading is invalid.`), { status: 400 });
        }
        const sequence = sequences[index];
        if (!Number.isSafeInteger(sequence) || sequence < 0 ||
            (index > 0 && sequence !== sequences[index - 1] + 1)) {
            throw Object.assign(new Error(`The ${field} readings are not consecutive.`), { status: 400 });
        }
        return value;
    });

    if (Math.max(...readings) - Math.min(...readings) > tolerance) {
        throw Object.assign(new Error(`The ${field} readings are unstable.`), { status: 400 });
    }

    const average = Number((readings.reduce((sum, value) => sum + value, 0) / REQUIRED_READINGS).toFixed(1));
    if (average < minimum || average > maximum) {
        throw Object.assign(new Error(`The confirmed ${field} average is invalid.`), { status: 400 });
    }
    return average;
}

function validateConfirmation(body) {
    return {
        weight: confirmedAverage(
            body.weightValues, body.weightSequences, 10, 300,
            WEIGHT_TOLERANCE_KG, 'weight'
        ),
        height: confirmedAverage(
            body.heightValues, body.heightSequences, 50, 250,
            HEIGHT_TOLERANCE_CM, 'height'
        )
    };
}

module.exports = { validateConfirmation };
