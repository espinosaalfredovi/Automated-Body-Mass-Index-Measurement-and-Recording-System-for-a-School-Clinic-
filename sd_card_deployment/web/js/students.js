'use strict';

const StudentManager = {
    students: [],
    editingId: null,

    async init() {
        await appReady;
        if (!Auth.currentUser || document.body.dataset.page !== 'students') return;
        document.getElementById('studentSearch').addEventListener('input', () => this.renderTable());
        document.getElementById('gradeFilter').addEventListener('change', () => this.renderTable());
        document.getElementById('sectionFilter').addEventListener('change', () => this.renderTable());
        document.getElementById('studentForm').addEventListener('submit', event => this.saveStudent(event));
        document.getElementById('exportStudentsButton').addEventListener('click', () => this.exportCsv());
        document.querySelector('[data-close-modal]').addEventListener('click', () => this.closeModal());
        document.querySelector('[data-close-details-modal]').addEventListener('click', () => this.closeDetailsModal());
        document.getElementById('closeStudentDetails').addEventListener('click', () => this.closeDetailsModal());
        document.getElementById('editStudentFromDetails').addEventListener('click', () => {
            const studentId = document.getElementById('studentProfileLink').dataset.studentId;
            this.closeDetailsModal();
            this.openEditModal(studentId);
        });
        document.getElementById('studentTableBody').addEventListener('click', event => {
            const button = event.target.closest('button[data-action]');
            if (!button) return;
            if (button.dataset.action === 'edit') this.openEditModal(button.dataset.id);
            if (button.dataset.action === 'delete') this.deleteStudent(button.dataset.id);
            if (button.dataset.action === 'view') this.openDetailsModal(button.dataset.id);
        });
        document.addEventListener('keydown', event => {
            if (event.key === 'Escape') {
                this.closeModal();
                this.closeDetailsModal();
            }
        });
        await this.loadStudents();
    },

    openDetailsModal(studentId) {
        const student = this.students.find(record => record.studentId === studentId);
        if (!student) return App.notify('Student record could not be found.', 'error');
        const name = [student.firstName, student.middleName, student.lastName].filter(Boolean).join(' ');
        const values = [
            ['Student ID', student.studentId],
            ['QR code ID', student.qrCodeId],
            ['Full name', name],
            ['Grade', student.gradeLevel],
            ['Section', student.section],
            ['Date of birth', student.dateOfBirth],
            ['Age', student.age],
            ['Sex', student.sex],
            ['Registration date', student.registrationDate]
        ];
        const details = document.getElementById('studentDetailsList');
        details.replaceChildren();
        values.forEach(([label, value]) => {
            const item = document.createElement('div');
            const term = document.createElement('dt');
            const description = document.createElement('dd');
            term.textContent = label;
            description.textContent = value || '—';
            item.append(term, description);
            details.appendChild(item);
        });
        const link = document.getElementById('studentProfileLink');
        link.href = `student-profile.html?id=${encodeURIComponent(student.studentId)}`;
        link.dataset.studentId = student.studentId;
        const modal = document.getElementById('studentDetailsModal');
        modal.setAttribute('aria-hidden', 'false');
        modal.classList.add('is-open');
    },

    closeDetailsModal() {
        const modal = document.getElementById('studentDetailsModal');
        modal.setAttribute('aria-hidden', 'true');
        modal.classList.remove('is-open');
    },

    async loadStudents() {
        const tbody = document.getElementById('studentTableBody');
        try {
            this.students = await API.getStudents();
            this.updateFilters();
            this.renderTable();
        } catch (error) {
            tbody.replaceChildren();
            const row = tbody.insertRow();
            const cell = row.insertCell();
            cell.colSpan = 6;
            cell.className = 'table-message';
            cell.textContent = `Unable to load students: ${error.message}`;
        }
    },

    updateFilters() {
        const setOptions = (id, label, values) => {
            const select = document.getElementById(id);
            const current = select.value;
            select.replaceChildren(new Option(label, ''));
            [...new Set(values.filter(Boolean))].sort((a, b) => a.localeCompare(b, undefined, { numeric: true }))
                .forEach(value => select.add(new Option(value, value)));
            if ([...select.options].some(option => option.value === current)) select.value = current;
        };
        setOptions('gradeFilter', 'All grades', this.students.map(student => student.gradeLevel));
        setOptions('sectionFilter', 'All sections', this.students.map(student => student.section));
    },

    filteredStudents() {
        const query = document.getElementById('studentSearch').value.trim().toLocaleLowerCase();
        const grade = document.getElementById('gradeFilter').value;
        const section = document.getElementById('sectionFilter').value;
        return this.students.filter(student => {
            const name = `${student.firstName} ${student.middleName || ''} ${student.lastName}`.toLocaleLowerCase();
            const matchesQuery = !query || [student.studentId, student.qrCodeId, name].some(value => String(value || '').toLocaleLowerCase().includes(query));
            return matchesQuery && (!grade || student.gradeLevel === grade) && (!section || student.section === section);
        });
    },

    renderTable() {
        const tbody = document.getElementById('studentTableBody');
        const records = this.filteredStudents();
        tbody.replaceChildren();
        document.getElementById('studentCount').textContent = `${records.length} ${records.length === 1 ? 'student' : 'students'}`;
        if (!records.length) {
            const row = tbody.insertRow();
            const cell = row.insertCell();
            cell.colSpan = 6;
            cell.className = 'table-message';
            cell.textContent = this.students.length ? 'No students match these filters.' : 'No student records found.';
            return;
        }
        records.forEach(student => {
            const row = tbody.insertRow();
            [student.studentId, student.qrCodeId, `${student.firstName} ${student.middleName ? `${student.middleName} ` : ''}${student.lastName}`, student.gradeLevel || '—', student.section || '—']
                .forEach(value => { row.insertCell().textContent = value || '—'; });
            const actions = row.insertCell();
            actions.className = 'table-actions';
            [
                ['view', 'View'],
                ['edit', 'Edit'],
                ['delete', 'Delete']
            ].forEach(([action, label]) => {
                const button = document.createElement('button');
                button.type = 'button';
                button.className = action === 'delete' ? 'text-button text-danger' : 'text-button';
                button.dataset.action = action;
                button.dataset.id = student.studentId;
                button.textContent = label;
                actions.appendChild(button);
            });
        });
    },

    exportCsv() {
        const headers = ['student_id', 'qr_code_id', 'first_name', 'middle_name', 'last_name', 'grade_level', 'section', 'date_of_birth', 'age', 'sex', 'registration_date'];
        const rows = this.filteredStudents().map(student => [
            student.studentId, student.qrCodeId, student.firstName, student.middleName, student.lastName,
            student.gradeLevel, student.section, student.dateOfBirth, student.age, student.sex, student.registrationDate
        ]);
        const csvValue = value => `"${String(value ?? '').replace(/"/g, '""')}"`;
        const content = [headers, ...rows].map(row => row.map(csvValue).join(',')).join('\r\n');
        const link = document.createElement('a');
        const downloadUrl = URL.createObjectURL(new Blob([content], { type: 'text/csv;charset=utf-8' }));
        link.href = downloadUrl;
        link.download = 'student-records.csv';
        document.body.appendChild(link);
        link.click();
        link.remove();
        window.setTimeout(() => URL.revokeObjectURL(downloadUrl), 0);
    },

    openAddModal() {
        this.editingId = null;
        document.getElementById('modalTitle').textContent = 'Add student';
        document.getElementById('studentForm').reset();
        document.getElementById('studentIdInput').readOnly = false;
        this.showModal();
    },

    openEditModal(studentId) {
        const student = this.students.find(record => record.studentId === studentId);
        if (!student) return App.notify('Student record could not be found.', 'error');
        this.editingId = studentId;
        document.getElementById('modalTitle').textContent = 'Edit student information';
        document.getElementById('studentIdInput').value = student.studentId;
        document.getElementById('studentIdInput').readOnly = true;
        document.getElementById('qrCodeInput').value = student.qrCodeId;
        document.getElementById('firstNameInput').value = student.firstName;
        document.getElementById('middleNameInput').value = student.middleName || '';
        document.getElementById('lastNameInput').value = student.lastName;
        document.getElementById('gradeInput').value = student.gradeLevel;
        document.getElementById('sectionInput').value = student.section;
        document.getElementById('dobInput').value = student.dateOfBirth || '';
        document.getElementById('ageInput').value = student.age || '';
        document.getElementById('sexInput').value = student.sex || '';
        this.showModal();
    },

    showModal() {
        const modal = document.getElementById('studentModal');
        modal.setAttribute('aria-hidden', 'false');
        modal.classList.add('is-open');
        document.getElementById('firstNameInput').focus();
    },

    closeModal() {
        const modal = document.getElementById('studentModal');
        if (!modal) return;
        modal.setAttribute('aria-hidden', 'true');
        modal.classList.remove('is-open');
    },

    async saveStudent(event) {
        event.preventDefault();
        const data = {
            studentId: document.getElementById('studentIdInput').value.trim(),
            qrCodeId: document.getElementById('qrCodeInput').value.trim(),
            firstName: document.getElementById('firstNameInput').value.trim(),
            middleName: document.getElementById('middleNameInput').value.trim(),
            lastName: document.getElementById('lastNameInput').value.trim(),
            gradeLevel: document.getElementById('gradeInput').value,
            section: document.getElementById('sectionInput').value.trim(),
            dateOfBirth: document.getElementById('dobInput').value,
            age: document.getElementById('ageInput').value,
            sex: document.getElementById('sexInput').value,
            registrationDate: new Date().toISOString().slice(0, 10)
        };
        const button = event.submitter;
        button.disabled = true;
        try {
            if (this.editingId) {
                await API.updateStudent(this.editingId, data);
            } else {
                await API.createStudent(data);
            }
            this.closeModal();
            App.notify('Student record saved.', 'success');
            await this.loadStudents();
        } catch (error) {
            App.notify(`Could not save student: ${error.message}`, 'error');
        } finally {
            button.disabled = false;
        }
    },

    async deleteStudent(studentId) {
        if (!window.confirm(`Delete student ${studentId}? Records with measurement history cannot be deleted.`)) return;
        try {
            await API.deleteStudent(studentId);
            App.notify('Student record deleted.', 'success');
            await this.loadStudents();
        } catch (error) {
            App.notify(`Could not delete student: ${error.message}`, 'error');
        }
    }
};

window.openAddModal = () => StudentManager.openAddModal();
window.closeModal = () => StudentManager.closeModal();
window.searchStudents = () => StudentManager.renderTable();
window.filterByGrade = () => StudentManager.renderTable();
window.filterBySection = () => StudentManager.renderTable();
window.editStudent = id => StudentManager.openEditModal(id);
window.deleteStudent = id => StudentManager.deleteStudent(id);
appReady.then(() => StudentManager.init());
