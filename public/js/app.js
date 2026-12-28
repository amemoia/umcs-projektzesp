import { renderAdminView } from './admin.js';
import { apiFetch, escapeHtml } from './api.js';
import { renderCalendarView, renderPatientMedicationsView } from './calendar.js';
import { renderDoctorView } from './doctor.js';
import { renderPrivacyView } from './privacy.js';
import { startReminders, stopReminders } from './reminders.js';

const appRoot = document.getElementById('app-root');
const mainNav = document.getElementById('main-nav');
const userBar = document.getElementById('user-bar');
const userBadge = document.getElementById('user-badge');
const userName = document.getElementById('user-name');
const logoutBtn = document.getElementById('logout-btn');

const ROLE_LABELS = {
  patient: 'Pacjent',
  doctor: 'Lekarz',
  admin: 'Administrator',
};

let currentUser = null;
let currentTab = null;

function setHeaderState() {
  if (!currentUser) {
    mainNav.hidden = true;
    userBar.hidden = true;
    return;
  }

  userBar.hidden = false;
  mainNav.hidden = false;
  userBadge.textContent = ROLE_LABELS[currentUser.role] || currentUser.role;
  userName.textContent = currentUser.fullName;

  const tabs =
    currentUser.role === 'admin'
      ? [
          { id: 'admin', label: 'Konta i przypisania' },
          { id: 'privacy', label: 'Prywatność i RODO' },
        ]
      : currentUser.role === 'doctor'
        ? [
            { id: 'patients', label: 'Moi pacjenci' },
            { id: 'privacy', label: 'Prywatność i RODO' },
          ]
        : [
            { id: 'calendar', label: 'Kalendarz' },
            { id: 'medications', label: 'Moje leki' },
            { id: 'privacy', label: 'Prywatność i RODO' },
          ];

  if (!tabs.some((t) => t.id === currentTab)) {
    currentTab = tabs[0].id;
  }

  mainNav.innerHTML = tabs
    .map(
      (t) =>
        `<button type="button" class="btn btn-secondary btn-sm" data-tab="${t.id}" ${
          t.id === currentTab ? 'aria-current="page"' : ''
        }>${t.label}</button>`
    )
    .join('');

  mainNav.querySelectorAll('[data-tab]').forEach((btn) => {
    btn.addEventListener('click', () => {
      currentTab = btn.getAttribute('data-tab');
      renderApp();
    });
  });
}

function renderAuth() {
  stopReminders();
  setHeaderState();

  appRoot.innerHTML = `
    <div class="auth-wrapper card stack">
      <h2 class="m-0">Logowanie</h2>
      <p class="muted m-0">
        Nowe konta pacjentów i lekarzy zakłada administrator placówki.
      </p>
      <div id="auth-error"></div>
      <form id="auth-form" class="stack">
        <label>
          Nazwa użytkownika
          <input type="text" name="username" required minlength="3" maxlength="32" autocomplete="username" placeholder="np. TestPatient" />
        </label>
        <label>
          Hasło
          <input type="password" name="password" required minlength="8" autocomplete="current-password" />
        </label>
        <button type="submit" class="btn">Zaloguj się</button>
      </form>
      <p class="muted m-0">
        Konta testowe: <code>TestAdmin</code> / <code>admin123</code>, <code>TestDoctor</code> / <code>doctor123</code>, <code>TestPatient</code> / <code>patient123</code>.
      </p>
    </div>
  `;

  appRoot.querySelector('#auth-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const errBox = appRoot.querySelector('#auth-error');
    errBox.innerHTML = '';
    const fd = new FormData(e.target);

    try {
      const data = await apiFetch('/api/auth/login', {
        method: 'POST',
        body: JSON.stringify({
          username: fd.get('username'),
          password: fd.get('password'),
        }),
      });
      currentUser = data.user;
      currentTab = null;
      renderApp();
    } catch (err) {
      errBox.innerHTML = `<div class="error-msg">${escapeHtml(err.message)}</div>`;
    }
  });
}

function renderApp() {
  if (!currentUser) {
    renderAuth();
    return;
  }

  setHeaderState();

  if (currentUser.role === 'patient') {
    startReminders(() => {
      if (currentTab === 'calendar') {
        renderCalendarView(appRoot);
      }
    });
  } else {
    stopReminders();
  }

  if (currentUser.role === 'admin') {
    if (currentTab === 'privacy') {
      renderPrivacyView(appRoot, currentUser, { onAccountDeleted: handleSignedOut });
    } else {
      renderAdminView(appRoot);
    }
    return;
  }

  if (currentUser.role === 'doctor') {
    if (currentTab === 'privacy') {
      renderPrivacyView(appRoot, currentUser, { onAccountDeleted: handleSignedOut });
    } else {
      renderDoctorView(appRoot);
    }
    return;
  }

  if (currentTab === 'calendar') {
    renderCalendarView(appRoot, {
      onScheduleChanged: () => startReminders(),
    });
  } else if (currentTab === 'medications') {
    renderPatientMedicationsView(appRoot, {
      onScheduleChanged: () => startReminders(),
    });
  } else if (currentTab === 'privacy') {
    renderPrivacyView(appRoot, currentUser, { onAccountDeleted: handleSignedOut });
  }
}

function handleSignedOut() {
  currentUser = null;
  currentTab = null;
  renderAuth();
}

window.addEventListener('medcal:unauthorized', () => {
  if (currentUser) handleSignedOut();
});

logoutBtn.addEventListener('click', async () => {
  await apiFetch('/api/auth/logout', { method: 'POST' }).catch(() => {});
  handleSignedOut();
});

async function bootstrap() {
  try {
    const data = await apiFetch('/api/auth/me');
    currentUser = data.user;
    renderApp();
  } catch {
    renderAuth();
  }
}

bootstrap();
