import { apiFetch, confirmAction, escapeHtml, renderViewError } from './api.js';

const ROLE_LABELS = {
  patient: 'pacjent',
  doctor: 'lekarz',
  admin: 'administrator',
};

const ACTION_LABELS = {
  ACCOUNT_REGISTERED: 'Rejestracja konta',
  USER_CREATED_BY_ADMIN: 'Administrator utworzył konto',
  DOCTOR_ASSIGNED_BY_ADMIN: 'Administrator przypisał lekarza',
  DOCTOR_UNASSIGNED_BY_ADMIN: 'Administrator usunął przypisanie lekarza',
  DOCTOR_ACCESS_REVOKED: 'Cofnięto dostęp lekarza',
  MEDICATIONS_VIEWED: 'Podgląd listy leków',
  MEDICATION_ASSIGNED: 'Przypisano lek',
  MEDICATION_SELF_ADDED: 'Dodano własny lek',
  MEDICATION_UPDATED: 'Zaktualizowano lek',
  MEDICATION_DELETED: 'Usunięto lek',
  SCHEDULE_VIEWED: 'Podgląd harmonogramu',
  DOSE_MARKED_TAKEN: 'Oznaczono dawkę jako wziętą',
  DOSE_MARKED_SKIPPED: 'Oznaczono dawkę jako pominiętą',
  DOSE_MARKED_PENDING: 'Cofnięto status dawki',
  DATA_EXPORTED: 'Wyeksportowano dane (RODO)',
};

export function renderPrivacyView(root, user, { onAccountDeleted }) {
  async function load() {
    const requests = [apiFetch('/api/privacy/audit-log')];
    if (user.role === 'patient') {
      requests.push(apiFetch('/api/patients/my-doctors'));
    }

    let auditData;
    let doctorsData;
    try {
      [auditData, doctorsData] = await Promise.all(requests);
    } catch (err) {
      renderViewError(root, err);
      return;
    }
    const entries = auditData.entries || [];
    const doctors = doctorsData?.doctors || [];

    root.innerHTML = `
      <div class="stack">
        ${
          user.role === 'patient'
            ? `
            <section class="card stack">
              <h2>Przypisani lekarze (${doctors.length})</h2>
              <p class="muted">
                Lekarzy przypisuje administrator placówki. W każdej chwili możesz cofnąć dostęp wybranemu lekarzowi.
              </p>
              ${
                doctors.length === 0
                  ? '<p class="muted">Żaden lekarz nie ma obecnie dostępu do Twoich danych o lekach.</p>'
                  : `<ul class="list">
                      ${doctors
                        .map(
                          (d) => `
                        <li class="list-item row-between">
                          <div>
                            <strong>${escapeHtml(d.fullName)}</strong>
                            <div class="muted">@${escapeHtml(d.username)} · przypisano ${escapeHtml(d.linkedAt.slice(0, 10))}</div>
                          </div>
                          <button type="button" class="btn btn-danger btn-sm" data-revoke-doctor="${d.id}">Cofnij dostęp</button>
                        </li>`
                        )
                        .join('')}
                    </ul>`
              }
            </section>
          `
            : ''
        }

        <section class="card stack">
          <h2>Twoje prawa RODO</h2>
          <p class="muted">
            Informacje o lekach i zdrowiu stanowią dane szczególnej kategorii (art. 9 RODO). Możesz pobrać kopię swoich danych lub trwale usunąć konto.
          </p>
          <div id="privacy-feedback"></div>
          <div class="row">
            <a class="btn btn-secondary" href="/api/privacy/export" download="medcalendar-rodo-export.json">
              Pobierz moje dane (JSON)
            </a>
            <button type="button" id="delete-account-btn" class="btn btn-danger">
              Usuń moje konto i dane
            </button>
          </div>
        </section>

        <section class="card stack">
          <h2>Dziennik dostępu do danych (Audyt)</h2>
          <p class="muted">Pokazuje, kto przeglądał lub modyfikował Twoje dane (bez zapisywania wrażliwych treści medycznych w logach).</p>
          ${
            entries.length === 0
              ? '<p class="muted">Brak wpisów w dzienniku audytu.</p>'
              : `<table>
                  <thead>
                    <tr>
                      <th>Data i czas (UTC)</th>
                      <th>Zdarzenie</th>
                      <th>Osoba</th>
                      <th>Zasób</th>
                    </tr>
                  </thead>
                  <tbody>
                    ${entries
                      .map(
                        (e) => `
                      <tr>
                        <td>${escapeHtml(e.createdAt.replace('T', ' ').slice(0, 19))}</td>
                        <td>${escapeHtml(ACTION_LABELS[e.action] || e.action)}</td>
                        <td>${escapeHtml(e.actorName || 'System')} ${e.actorRole ? `(${escapeHtml(ROLE_LABELS[e.actorRole] || e.actorRole)})` : ''}</td>
                        <td>${escapeHtml(e.resourceType)}</td>
                      </tr>`
                      )
                      .join('')}
                  </tbody>
                </table>`
          }
        </section>
      </div>
    `;

    root.querySelectorAll('[data-revoke-doctor]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const ok = await confirmAction(
          'Cofnij dostęp lekarza',
          'Ten lekarz natychmiast straci dostęp do Twojej listy leków i harmonogramu.'
        );
        if (!ok) return;
        await apiFetch(`/api/patients/my-doctors/${btn.getAttribute('data-revoke-doctor')}`, {
          method: 'DELETE',
        });
        await load();
      });
    });

    root.querySelector('#delete-account-btn').addEventListener('click', async () => {
      const ok = await confirmAction(
        'Trwałe usunięcie konta',
        'Na mocy art. 17 RODO Twoje konto, leki, historia dawek oraz sesje zostaną trwale usunięte. Tej operacji nie można cofnąć.'
      );
      if (!ok) return;
      try {
        await apiFetch('/api/privacy/account', { method: 'DELETE' });
        onAccountDeleted();
      } catch (err) {
        const box = root.querySelector('#privacy-feedback');
        if (box) box.innerHTML = `<div class="error-msg">${escapeHtml(err.message)}</div>`;
      }
    });
  }

  load();
}
