'use strict';

const UserManager = {
    users: [],
    editingId: null,

    async init() {
        await appReady;
        if (!Auth.currentUser || Auth.currentUser.role !== 'superadmin' ||
            document.body.dataset.page !== 'users') return;

        document.getElementById('addUserButton').addEventListener('click', () => this.openAddForm());
        document.getElementById('userForm').addEventListener('submit', event => this.saveUser(event));
        document.getElementById('cancelUserEdit').addEventListener('click', () => this.closeForm());
        document.getElementById('closeUserModal').addEventListener('click', () => this.closeForm());
        document.querySelector('[data-close-user-modal]').addEventListener('click', () => this.closeForm());
        document.getElementById('userTableBody').addEventListener('click', event => {
            const button = event.target.closest('button[data-action]');
            if (!button) return;
            if (button.dataset.action === 'edit') this.openEditForm(button.dataset.id);
            if (button.dataset.action === 'disable' || button.dataset.action === 'enable') {
                this.toggleUser(button.dataset.id);
            }
        });
        document.addEventListener('keydown', event => {
            if (event.key === 'Escape') this.closeForm();
        });
        await this.loadUsers();
    },

    async loadUsers() {
        const tbody = document.getElementById('userTableBody');
        try {
            this.users = await API.getUsers();
            this.renderTable();
        } catch (error) {
            tbody.replaceChildren();
            const row = tbody.insertRow();
            const cell = row.insertCell();
            cell.colSpan = 5;
            cell.className = 'table-message';
            cell.textContent = `Unable to load user accounts: ${error.message}`;
        }
    },

    renderTable() {
        const tbody = document.getElementById('userTableBody');
        tbody.replaceChildren();
        document.getElementById('userCount').textContent =
            `${this.users.length} ${this.users.length === 1 ? 'account' : 'accounts'}`;
        if (!this.users.length) {
            const row = tbody.insertRow();
            const cell = row.insertCell();
            cell.colSpan = 5;
            cell.className = 'table-message';
            cell.textContent = 'No user accounts found.';
            return;
        }

        this.users.forEach(user => {
            const row = tbody.insertRow();
            [user.username, user.fullName, user.role, user.protected ? 'Protected' : user.status]
                .forEach(value => { row.insertCell().textContent = value || '—'; });
            const actions = row.insertCell();
            actions.className = 'table-actions';
            if (user.protected) {
                actions.textContent = 'Managed in firmware';
                return;
            }
            this.addActionButton(actions, 'edit', user.id, 'Edit');
            this.addActionButton(
                actions,
                user.status === 'disabled' ? 'enable' : 'disable',
                user.id,
                user.status === 'disabled' ? 'Enable' : 'Disable',
                user.status !== 'disabled'
            );
        });
    },

    addActionButton(container, action, id, label, destructive = false) {
        const button = document.createElement('button');
        button.type = 'button';
        button.className = destructive ? 'text-button text-danger' : 'text-button';
        button.dataset.action = action;
        button.dataset.id = id;
        button.textContent = label;
        container.appendChild(button);
    },

    openAddForm() {
        this.editingId = null;
        document.getElementById('userForm').reset();
        document.getElementById('userModalTitle').textContent = 'Add user';
        document.getElementById('accountUsername').readOnly = false;
        document.getElementById('accountPassword').required = true;
        document.getElementById('passwordHelp').textContent = 'At least 12 characters.';
        document.getElementById('accountStatusField').hidden = true;
        this.showForm();
    },

    openEditForm(id) {
        const user = this.users.find(account => account.id === id);
        if (!user || user.protected) return;
        this.editingId = id;
        document.getElementById('userForm').reset();
        document.getElementById('userModalTitle').textContent = `Edit ${user.username}`;
        document.getElementById('accountUsername').value = user.username;
        document.getElementById('accountUsername').readOnly = true;
        document.getElementById('accountFullName').value = user.fullName;
        document.getElementById('accountRole').value =
            ['staff', 'doctor', 'admin', 'superadmin'].includes(user.role) ? user.role : '';
        document.getElementById('accountStatus').value =
            user.status === 'disabled' ? 'disabled' : 'active';
        document.getElementById('accountPassword').required = false;
        document.getElementById('passwordHelp').textContent = 'Leave blank to keep the current password.';
        document.getElementById('accountStatusField').hidden = false;
        this.showForm();
    },

    showForm() {
        const modal = document.getElementById('userModal');
        modal.setAttribute('aria-hidden', 'false');
        modal.classList.add('is-open');
        document.getElementById('accountUsername').focus();
    },

    closeForm() {
        const modal = document.getElementById('userModal');
        modal.setAttribute('aria-hidden', 'true');
        modal.classList.remove('is-open');
    },

    async saveUser(event) {
        event.preventDefault();
        const form = document.getElementById('userForm');
        const button = form.querySelector('[type="submit"]');
        const data = {
            username: document.getElementById('accountUsername').value.trim(),
            fullName: document.getElementById('accountFullName').value.trim(),
            password: document.getElementById('accountPassword').value,
            role: document.getElementById('accountRole').value
        };
        button.disabled = true;
        try {
            if (this.editingId) {
                data.id = this.editingId;
                data.status = document.getElementById('accountStatus').value;
                await API.updateUser(data);
            } else {
                data.createdAt = new Date().toISOString();
                await API.createUser(data);
            }
            this.closeForm();
            App.notify(this.editingId ? 'Account updated.' : 'Account created.', 'success');
            await this.loadUsers();
        } catch (error) {
            App.notify(`Could not save account: ${error.message}`, 'error');
        } finally {
            button.disabled = false;
        }
    },

    async toggleUser(id) {
        const user = this.users.find(account => account.id === id);
        if (!user || user.protected) return;
        try {
            if (user.status === 'disabled') {
                await API.updateUser({
                    id: user.id,
                    fullName: user.fullName,
                    role: user.role,
                    status: 'active',
                    password: ''
                });
            } else {
                if (!window.confirm(`Disable ${user.username}? They will no longer be able to sign in.`)) return;
                await API.disableUser(user.id);
            }
            App.notify(user.status === 'disabled' ? 'Account enabled.' : 'Account disabled.', 'success');
            await this.loadUsers();
        } catch (error) {
            App.notify(`Could not update account: ${error.message}`, 'error');
        }
    }
};

appReady.then(() => UserManager.init());
