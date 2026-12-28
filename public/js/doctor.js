import { apiFetch, confirmAction, escapeHtml, renderViewError, todayIso } from './api.js';

const STATUS_LABELS = {
  taken: 'Wzięte',
  skipped: 'Pominięte',
  pending: 'Oczekujące',
};

export function renderDoctorView(root) {
  const state = {
    patients: [],
    selectedPatientId: null,
    medications: [],
    todaySchedule: [],
  };

  async function loadPatients() {
    try {
      const data = await apiFetch('/api/patients');
      state.patients = data.patients;
      if (
        state.selectedPatientId &&
        !state.patients.some((p) => p.id === state.selectedPatientId)
      ) {
        state.selectedPatientId = null;
      }
      if (!state.selectedPatientId && state.patients.length > 0) {
        state.selectedPatientId = state.patients[0].id;
      }
      await loadSelectedPatientDetails();
    } catch (err) {
      renderViewError(root, err);
    }
  }

  async function loadSelectedPatientDetails() {
    if (!state.selectedPatientId) {
      state.medications = [];
      state.todaySchedule = [];
      draw();
      return;
    }

    try {
      const today = todayIso();
      const [medsData, schedData] = await Promise.all([
        apiFetch(`/api/medications?patientId=${state.selectedPatientId}`),
        apiFetch(`/api/schedule?from=${today}&to=${today}&patientId=${state.selectedPatientId}`),
      ]);
      state.medications = medsData.medications;
      state.todaySchedule = schedData.items;
      draw();
    } catch (err) {
      renderViewError(root, err);
    }
  }

  function draw() {
    const selectedPatient = state.patients.find((p) => p.id === state.selectedPatientId) || null;
    const today = todayIso();

    root.innerHTML = `
      <div class="grid-2">
        <section class="stack">
          <div class="card stack">
            <h2>Moi przypisani pacjenci (${state.patients.length})</h2>
            <p class="muted">
              Pacjentów do Twojego konta przypisuje administrator placówki.
            </p>
            ${
              state.patients.length === 0
                ? '<p class="muted">Brak przypisanych pacjentów.</p>'
                : `<ul class="list">
                    ${state.patients
                      .map(
                        (p) => `
                      <li class="list-item row-between">
                        <div>
                          <strong>${escapeHtml(p.fullName)}</strong>
                          <div class="muted">@${escapeHtml(p.username)} · aktywne leki: ${p.activeMedCount}</div>
                        </div>
                        <button type="button" class="btn ${p.id === state.selectedPatientId ? '' : 'btn-secondary'} btn-sm" data-select-patient="${p.id}">
                          ${p.id === state.selectedPatientId ? 'Wybrany' : 'Zarządzaj'}
                        </button>
                      </li>`
                      )
                      .join('')}
                  </ul>`
            }
          </div>
        </section>

        <section class="stack">
          ${
            !selectedPatient
              ? '<div class="card"><p class="muted">Wybierz przypisanego pacjenta, aby zarządzać jego lekami i przeglądać dawki.</p></div>'
              : `
                <div class="card stack">
                  <h2>Przypisz lek dla: ${escapeHtml(selectedPatient.fullName)}</h2>
                  <div id="assign-feedback"></div>
                  <form id="assign-med-form" class="stack">
                    <label>
                      Nazwa leku
                      <input name="name" required maxlength="120" placeholder="np. Amoksycylina" />
                    </label>
                    <label>
                      Dawkowanie
                      <input name="dosage" required maxlength="80" placeholder="np. 500 mg (1 kapsułka)" />
                    </label>
                    <label>
                      Godziny przypomnień (oddzielone przecinkiem, GG:MM)
                      <input name="times" required value="08:00, 20:00" placeholder="08:00, 14:00, 20:00" />
                    </label>
                    <div class="row">
                      <label class="flex-1">
                        Data rozpoczęcia
                        <input type="date" name="startDate" required value="${today}" />
                      </label>
                      <label class="flex-1">
                        Data zakończenia (opcjonalnie)
                        <input type="date" name="endDate" />
                      </label>
                    </div>
                    <label>
                      Zalecenia / uwagi
                      <textarea name="notes" rows="2" placeholder="Popić wodą po posiłku"></textarea>
                    </label>
                    <button type="submit" class="btn">Przypisz lek</button>
                  </form>
                </div>

                <div class="card stack">
                  <h3>Przypisane i śledzone leki</h3>
                  ${
                    state.medications.length === 0
                      ? '<p class="muted">Brak przypisanych leków.</p>'
                      : `<ul class="list">
                          ${state.medications
                            .map(
                              (m) => `
                            <li class="list-item stack">
                              <div class="row-between">
                                <strong>${escapeHtml(m.name)} (${escapeHtml(m.dosage)})</strong>
                                <span class="badge">${m.active ? 'Aktywny' : 'Wstrzymany'}</span>
                              </div>
                              <div class="muted">
                                Godziny: ${escapeHtml(m.times.join(', '))} |
                                od ${escapeHtml(m.startDate)}${m.endDate ? ` do ${escapeHtml(m.endDate)}` : ' (bezterminowo)'}
                              </div>
                              ${m.notes ? `<div class="muted">Uwagi: ${escapeHtml(m.notes)}</div>` : ''}
                              <div class="row">
                                <button type="button" class="btn btn-secondary btn-sm" data-toggle-med="${m.id}" data-next-active="${m.active ? 'false' : 'true'}">
                                  ${m.active ? 'Wstrzymaj' : 'Wznów'}
                                </button>
                                <button type="button" class="btn btn-danger btn-sm" data-delete-med="${m.id}">Usuń</button>
                              </div>
                            </li>`
                            )
                            .join('')}
                        </ul>`
                  }
                </div>

                <div class="card stack">
                  <h3>Dzisiejsze dawki (${escapeHtml(today)})</h3>
                  ${
                    state.todaySchedule.length === 0
                      ? '<p class="muted">Brak dawek zaplanowanych na dzisiaj.</p>'
                      : `<ul class="list">
                          ${state.todaySchedule
                            .map(
                              (d) => `
                            <li class="list-item row-between">
                              <span><strong>${escapeHtml(d.scheduledTime)}</strong>: ${escapeHtml(d.medicationName)} (${escapeHtml(d.dosage)})</span>
                              <span class="badge badge-${escapeHtml(d.status)}">${escapeHtml(STATUS_LABELS[d.status] || d.status)}</span>
                            </li>`
                            )
                            .join('')}
                        </ul>`
                  }
                </div>
              `
          }
        </section>
      </div>
    `;

    root.querySelectorAll('[data-select-patient]').forEach((btn) => {
      btn.addEventListener('click', () => {
        state.selectedPatientId = Number(btn.getAttribute('data-select-patient'));
        loadSelectedPatientDetails();
      });
    });

    const assignForm = root.querySelector('#assign-med-form');
    if (assignForm) {
      assignForm.addEventListener('submit', async (e) => {
        e.preventDefault();
        const feedback = root.querySelector('#assign-feedback');
        feedback.innerHTML = '';
        const fd = new FormData(e.target);
        const times = String(fd.get('times'))
          .split(',')
          .map((s) => s.trim())
          .filter(Boolean);

        try {
          await apiFetch('/api/medications', {
            method: 'POST',
            body: JSON.stringify({
              patientId: state.selectedPatientId,
              name: fd.get('name'),
              dosage: fd.get('dosage'),
              times,
              startDate: fd.get('startDate'),
              endDate: fd.get('endDate') || null,
              notes: fd.get('notes'),
            }),
          });
          await loadPatients();
        } catch (err) {
          feedback.innerHTML = `<div class="error-msg">${escapeHtml(err.message)}</div>`;
        }
      });
    }

    root.querySelectorAll('[data-toggle-med]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const id = btn.getAttribute('data-toggle-med');
        const active = btn.getAttribute('data-next-active') === 'true';
        await apiFetch(`/api/medications/${id}`, {
          method: 'PATCH',
          body: JSON.stringify({ active }),
        });
        await loadSelectedPatientDetails();
      });
    });

    root.querySelectorAll('[data-delete-med]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const ok = await confirmAction(
          'Usuń lek',
          'Usunąć ten przypisany lek z harmonogramu pacjenta?'
        );
        if (!ok) return;
        await apiFetch(`/api/medications/${btn.getAttribute('data-delete-med')}`, {
          method: 'DELETE',
        });
        await loadPatients();
      });
    });
  }

  loadPatients();
}
