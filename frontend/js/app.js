'use strict';

const App = {
    renderShell() {
        const page = document.body.dataset.page;
        const main = document.querySelector('main.page-shell');
        if (!main || document.querySelector('.app-shell')) return;

        const pageLabels = {
            dashboard: 'Overview',
            students: 'Student Records',
            measurement: 'Measurements',
            users: 'Admin settings',
            'activity-logs': 'Activity logs',
            devices: 'Devices',
            research: 'Doctor assessment',
            profile: 'Student details'
        };
        const shell = document.createElement('div');
        shell.className = 'app-shell';
        shell.innerHTML = `
            <aside class="app-sidebar" id="appSidebar">
                <a class="brand sidebar-brand" href="dashboard.html">
                    <span class="brand-mark" aria-hidden="true">+</span>
                    <span>RTS-Clinic<span class="brand-subtitle">Admin Portal</span></span>
                </a>
                <nav class="sidebar-navigation" aria-label="Main navigation">
                    <a data-nav="dashboard" href="dashboard.html"><span class="nav-icon" aria-hidden="true">⌂</span>Overview</a>
                    <a data-nav="students" href="students.html"><span class="nav-icon" aria-hidden="true">▤</span>Student Records</a>
                    <a data-nav="measurement" href="measurement.html"><span class="nav-icon" aria-hidden="true">⌁</span>Measurements</a>
                    <a data-nav="users" href="users.html"><span class="nav-icon" aria-hidden="true">⚙</span>Admin settings</a>
                    <a data-nav="activity-logs" href="activity-logs.html" data-superadmin-only hidden><span class="nav-icon" aria-hidden="true">◷</span>Activity logs</a>
                    <span class="sidebar-section-label">Clinic tools</span>
                    <a data-nav="devices" href="devices.html"><span class="nav-icon" aria-hidden="true">▣</span>Devices</a>
                    <a data-nav="research" href="research.html" data-assessment-access hidden><span class="nav-icon" aria-hidden="true">✚</span>Doctor assessment</a>
                </nav>
                <div class="sidebar-bottom">
                    <div class="database-status"><span class="status-dot"></span><span>CSV database<small>Local files</small></span></div>
                    <button class="sidebar-logout" data-logout type="button"><span aria-hidden="true">↪</span>Log out</button>
                </div>
            </aside>
            <div class="app-workspace">
                <header class="workspace-header">
                    <div class="breadcrumb"><span>Clinic</span><span aria-hidden="true">/</span><strong></strong></div>
                    <div class="profile-actions">
                        <div class="profile-pill"><span class="profile-avatar"></span><span class="profile-copy"><strong class="profile-name"></strong><small class="profile-role"></small></span></div>
                        <button class="sidebar-toggle" type="button" aria-label="Open navigation" aria-controls="appSidebar" aria-expanded="false" title="Open navigation">☰</button>
                    </div>
                </header>
                <div class="workspace-content"></div>
                <footer class="workspace-footer"><span>Western Institute of Technology · RTS-Clinic</span><span>Admin dashboard prototype</span></footer>
            </div>
            <button class="sidebar-backdrop" type="button" aria-label="Close navigation"></button>`;

        shell.querySelector('.workspace-content').appendChild(main);
        document.body.insertBefore(shell, document.body.firstChild);
        const oldHeader = document.querySelector('body > .top-nav');
        if (oldHeader) oldHeader.remove();

        const currentLinkPage = page === 'profile' ? 'students' : page;
        const activeLink = shell.querySelector(`[data-nav="${currentLinkPage}"]`);
        if (activeLink) activeLink.setAttribute('aria-current', 'page');
        shell.querySelector('.breadcrumb strong').textContent = pageLabels[page] || 'Overview';

        const user = Auth.currentUser;
        const displayName = user ? (user.username || user.fullName) : 'Guest';
        shell.querySelector('.profile-name').textContent = displayName;
        shell.querySelector('.profile-role').textContent = user && user.role === 'superadmin' ? 'Superadmin' : 'Admin';
        shell.querySelector('.profile-avatar').textContent = displayName.slice(0, 2).toUpperCase() || 'AD';
        shell.querySelector('[data-logout]').addEventListener('click', () => Auth.logout());
        if (user && user.role === 'superadmin') {
            shell.querySelector('[data-nav="activity-logs"]').hidden = false;
        }
        if (user && ['admin', 'doctor', 'superadmin'].includes(user.role)) {
            shell.querySelector('[data-nav="research"]').hidden = false;
        }
        const sidebarToggle = shell.querySelector('.sidebar-toggle');
        const syncSidebarToggle = () => {
            const isMobile = window.matchMedia('(max-width: 760px)').matches;
            if (!isMobile) document.body.classList.remove('sidebar-open');
            const expanded = isMobile
                ? document.body.classList.contains('sidebar-open')
                : !document.body.classList.contains('sidebar-collapsed');
            const label = isMobile
                ? (expanded ? 'Close navigation' : 'Open navigation')
                : (expanded ? 'Collapse sidebar' : 'Expand sidebar');
            sidebarToggle.setAttribute('aria-expanded', String(expanded));
            sidebarToggle.setAttribute('aria-label', label);
            sidebarToggle.title = label;
        };
        sidebarToggle.addEventListener('click', () => {
            if (window.matchMedia('(max-width: 760px)').matches) {
                document.body.classList.toggle('sidebar-open');
            } else {
                document.body.classList.toggle('sidebar-collapsed');
            }
            syncSidebarToggle();
        });
        shell.querySelector('.sidebar-backdrop').addEventListener('click', () => {
            document.body.classList.remove('sidebar-open');
            syncSidebarToggle();
        });
        document.addEventListener('keydown', event => {
            if (event.key === 'Escape' && document.body.classList.contains('sidebar-open')) {
                document.body.classList.remove('sidebar-open');
                syncSidebarToggle();
                sidebarToggle.focus();
            }
        });
        window.addEventListener('resize', syncSidebarToggle);
        syncSidebarToggle();
    },

    notify(message, type = 'info') {
        let container = document.getElementById('notificationContainer');
        if (!container) {
            container = document.createElement('div');
            container.id = 'notificationContainer';
            container.className = 'notification-container';
            container.setAttribute('role', 'status');
            container.setAttribute('aria-live', 'polite');
            document.body.appendChild(container);
        }
        const item = document.createElement('div');
        item.className = `notification notification-${type}`;
        item.textContent = message;
        container.appendChild(item);
        window.setTimeout(() => item.remove(), 4500);
    },

    async initialize() {
        document.querySelectorAll('[data-logout]').forEach(button => {
            button.addEventListener('click', () => Auth.logout());
        });
        document.querySelectorAll('.top-nav-toggle').forEach(button => {
            button.addEventListener('click', () => {
                const nav = document.getElementById('primaryNavigation');
                const expanded = button.getAttribute('aria-expanded') === 'true';
                button.setAttribute('aria-expanded', String(!expanded));
                nav.classList.toggle('is-open', !expanded);
            });
        });
        const passwordToggle = document.getElementById('togglePassword');
        if (passwordToggle) {
            passwordToggle.addEventListener('click', () => {
                const input = document.getElementById('password');
                const reveal = input.type === 'password';
                input.type = reveal ? 'text' : 'password';
                passwordToggle.textContent = reveal ? 'Hide' : 'Show';
                passwordToggle.setAttribute('aria-label', reveal ? 'Hide password' : 'Show password');
                passwordToggle.setAttribute('aria-pressed', String(reveal));
            });
        }
        await Auth.initialize();
    }
};

window.showNotification = (message, type) => App.notify(message, type);
window.logout = () => Auth.logout();

const appReady = App.initialize();
