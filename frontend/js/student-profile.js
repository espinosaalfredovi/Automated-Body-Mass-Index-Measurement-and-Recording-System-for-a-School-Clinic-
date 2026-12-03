'use strict';

const StudentProfile = {
    async init() {
        await appReady;
        if (!Auth.currentUser || document.body.dataset.page !== 'profile') return;
        const id = new URLSearchParams(window.location.search).get('id');
        if (!id) {
            App.notify('A student ID is required to view this profile.', 'warning');
            window.location.replace('students.html');
            return;
        }
        try {
            const [student, measurements] = await Promise.all([
                API.getStudentById(id),
                API.getMeasurements({ studentId: id })
            ]);
            this.render(student, measurements);
        } catch (error) {
            document.getElementById('studentProfileContent').textContent = `Unable to load student profile: ${error.message}`;
        }
    },

    render(student, measurements) {
        const container = document.getElementById('studentProfileContent');
        container.replaceChildren();
        const title = document.createElement('div');
        title.className = 'profile-header';
        const name = document.createElement('h2');
        name.textContent = `${student.firstName} ${student.middleName ? `${student.middleName} ` : ''}${student.lastName}`;
        const identifier = document.createElement('p');
        identifier.className = 'muted';
        identifier.textContent = `${student.studentId} · QR ${student.qrCodeId}`;
        title.append(name, identifier);
        container.appendChild(title);

        const facts = document.createElement('dl');
        facts.className = 'profile-facts';
        [
            ['Grade', student.gradeLevel ? `${student.gradeLevel} · ${student.section || '—'}` : '—'],
            ['Age', student.age || '—'],
            ['Date of birth', student.dateOfBirth || '—'],
            ['Sex', student.sex || '—'],
            ['Measurements', String(measurements.length)],
            ['Latest BMI', measurements.length ? Number(measurements[measurements.length - 1].bmi).toFixed(2) : 'No measurement']
        ].forEach(([label, value]) => {
            const wrapper = document.createElement('div');
            const term = document.createElement('dt');
            const description = document.createElement('dd');
            term.textContent = label;
            description.textContent = value;
            wrapper.append(term, description);
            facts.appendChild(wrapper);
        });
        container.appendChild(facts);

        const heading = document.createElement('h3');
        heading.textContent = 'Measurement history';
        heading.className = 'profile-section-title';
        container.appendChild(heading);
        const table = document.createElement('div');
        table.className = 'table-container';
        const tableElement = document.createElement('table');
        tableElement.innerHTML = '<thead><tr><th>Date</th><th>Weight</th><th>Height</th><th>BMI</th><th>Classification</th></tr></thead>';
        const body = document.createElement('tbody');
        measurements.slice().reverse().forEach(measurement => {
            const row = body.insertRow();
            [
                [measurement.date, measurement.time].filter(Boolean).join(' · ') || '—',
                `${Number(measurement.weight).toFixed(1)} kg`,
                `${Number(measurement.height).toFixed(1)} cm`,
                Number(measurement.bmi).toFixed(2),
                measurement.bmiClassification || 'Recorded'
            ].forEach(value => { row.insertCell().textContent = value; });
        });
        if (!measurements.length) {
            const row = body.insertRow();
            const cell = row.insertCell();
            cell.colSpan = 5;
            cell.className = 'table-message';
            cell.textContent = 'No measurements recorded for this student.';
        }
        tableElement.appendChild(body);
        table.appendChild(tableElement);
        container.appendChild(table);
    }
};

appReady.then(() => StudentProfile.init());
