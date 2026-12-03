'use strict';

const Auth = {
    currentUser: null,

    async initialize() {
        const page = document.body.dataset.page;
        if (page === 'login') {
            this.bindLoginForm();
            try {
                const session = await API.checkSession();
                if (session.authenticated) window.location.replace('dashboard.html');
            } catch (error) {
                App.notify('Unable to reach the clinic server. Check your connection and try again.', 'error');
            }
            return;
        }

        try {
            const session = await API.checkSession();
            this.currentUser = session.authenticated ? session.user : null;
        } catch (error) {
            App.notify('Unable to verify your sign-in with the clinic server.', 'error');
            this.currentUser = null;
        }

        if (!this.currentUser || !['staff', 'doctor', 'admin', 'superadmin'].includes(this.currentUser.role)) {
            if (page !== 'activity-logs') {
                window.location.replace('index.html');
                return;
            }
        }

        if (page === 'activity-logs' &&
            (!this.currentUser || this.currentUser.role !== 'superadmin')) {
            App.renderShell();
            const content = document.querySelector('.workspace-content .page-shell');
            if (content) {
                content.innerHTML = '<section class="content-card access-denied" role="alert"><p class="eyebrow">403 · ACCESS DENIED</p><h1>Access Denied (403): Superadmin access required</h1><p class="muted">Activity logs are available to superadmin accounts only.</p></section>';
            }
            return;
        }

        const isSuperadmin = this.currentUser.role === 'superadmin';
        document.querySelectorAll('[data-superadmin-only]').forEach(element => {
            element.hidden = !isSuperadmin;
        });
        document.querySelectorAll('[data-assessment-access]').forEach(element => {
            element.hidden = !['admin', 'doctor', 'superadmin'].includes(this.currentUser.role);
        });
        if (page === 'users' && !isSuperadmin) {
            App.notify('Only a superadmin can manage user accounts.', 'error');
            window.location.replace('dashboard.html');
            return;
        }

        if (document.body.dataset.page === 'research' &&
            !['admin', 'doctor', 'superadmin'].includes(this.currentUser.role)) {
            App.notify('Research evaluation is available to doctors only.', 'error');
            window.location.replace('dashboard.html');
            return;
        }
        App.renderShell();
    },

    bindLoginForm() {
        const form = document.getElementById('loginForm');
        if (!form) return;
        form.addEventListener('submit', async event => {
            event.preventDefault();
            const errorMessage = document.getElementById('errorMessage');
            const submitButton = form.querySelector('[type="submit"]');
            const username = document.getElementById('username').value.trim();
            const password = document.getElementById('password').value;
            errorMessage.hidden = true;
            submitButton.disabled = true;
            submitButton.textContent = 'Signing in…';
            try {
                const result = await API.login(username, password);
                if (!result.success || !result.user ||
                    !['staff', 'doctor', 'admin', 'superadmin'].includes(result.user.role)) {
                    throw new Error('Invalid username or password.');
                }
                this.currentUser = result.user;
                window.location.replace('dashboard.html');
            } catch (error) {
                errorMessage.querySelector('span').textContent = error.message || 'Unable to sign in.';
                errorMessage.hidden = false;
                document.getElementById('password').focus();
            } finally {
                submitButton.disabled = false;
                submitButton.textContent = 'Sign in';
            }
        });
    },

    hasRole(role) {
        return Boolean(this.currentUser &&
            (this.currentUser.role === role || this.currentUser.role === 'superadmin'));
    },

    async logout() {
        try {
            await API.logout();
        } catch (error) {
            App.notify('The server could not confirm sign-out. This browser session will still be cleared.', 'warning');
        } finally {
            this.currentUser = null;
            window.location.replace('index.html');
        }
    }
};
