import { apiFetch, confirmAction, escapeHtml, renderViewError, todayIso } from './api.js';

const STATUS_LABELS = {
  taken: 'Wzięte',
  skipped: 'Pominięte',
  pending: 'Oczekujące',
};

const STATUS_COLORS = {
  taken: { bg: '#dcfce7', border: '#15803d', text: '#15803d' },
  skipped: { bg: '#fee2e2', border: '#b91c1c', text: '#b91c1c' },
  pending: { bg: '#fef9c3', border: '#a16207', text: '#a16207' },
};

let activeCalendar = null;

function formatDateFromInfo(dateLike) {
  if (typeof dateLike === 'string') return dateLike.slice(0, 10);
  if (dateLike && typeof dateLike.toISOString === 'function') {
    return dateLike.toISOString().slice(0, 10);
  }
  return todayIso();
}

export function renderCalendarView(root, { onScheduleChanged } = {}) {
  if (activeCalendar) {
    activeCalendar.destroy();
    activeCalendar = null;
  }

  const state = {
    selectedDate: todayIso(),
    selectedItems: [],
  };

  const notifSupported = 'Notification' in window;
  const notifStatus = notifSupported ? Notification.permission : 'unsupported';

  root.innerHTML = `
    <div class="grid-calendar">
      <section class="card stack">
        <div id="fc-calendar"></div>
        <div class="row-between">
          <span class="muted">Kliknij dzień lub lek w kalendarzu, aby oznaczyć dawkę.</span>
          <div id="notif-slot">
            ${
              notifSupported && notifStatus !== 'granted'
                ? '<button type="button" id="enable-notif-btn" class="btn btn-secondary btn-sm">Włącz powiadomienia</button>'
                : notifStatus === 'granted'
                  ? '<span class="badge badge-taken">Powiadomienia włączone</span>'
                  : ''
            }
          </div>
        </div>
      </section>

      <section id="day-agenda" class="card stack">
        <p class="muted">Ładowanie harmonogramu…</p>
      </section>
    </div>
  `;

  const notifBtn = root.querySelector('#enable-notif-btn');
  if (notifBtn) {
    notifBtn.addEventListener('click', async () => {
      const perm = await Notification.requestPermission();
      const slot = root.querySelector('#notif-slot');
      if (slot && perm === 'granted') {
        slot.innerHTML = '<span class="badge badge-taken">Powiadomienia włączone</span>';
      }
    });
  }

  async function loadSelectedDay() {
    const agenda = root.querySelector('#day-agenda');
    if (!agenda) return;
    try {
      const data = await apiFetch(
        `/api/schedule?from=${state.selectedDate}&to=${state.selectedDate}`
      );
      state.selectedItems = data.items;
      renderAgenda();
    } catch (err) {
      renderViewError(agenda, err);
    }
  }

  function renderAgenda() {
    const agenda = root.querySelector('#day-agenda');
    if (!agenda) return;

    agenda.innerHTML = `
      <div class="row-between">
        <h2 class="m-0">Harmonogram na ${escapeHtml(state.selectedDate)}</h2>
        <span class="muted">Liczba dawek: ${state.selectedItems.length}</span>
      </div>
      ${
        state.selectedItems.length === 0
          ? '<p class="muted">Brak zaplanowanych leków na ten dzień.</p>'
          : `<ul class="list">
              ${state.selectedItems
                .map(
                  (item) => `
                <li class="list-item stack">
                  <div class="row-between">
                    <div>
                      <strong>${escapeHtml(item.scheduledTime)}</strong>:
                      ${escapeHtml(item.medicationName)}
                      <span class="muted">(${escapeHtml(item.dosage)})</span>
                    </div>
                    <span class="badge badge-${escapeHtml(item.status)}">${escapeHtml(STATUS_LABELS[item.status] || item.status)}</span>
                  </div>
                  ${
                    item.prescribedByName
                      ? `<div class="muted">Przypisane przez: ${escapeHtml(item.prescribedByName)}</div>`
                      : '<div class="muted">Lek dodany samodzielnie</div>'
                  }
                  ${item.notes ? `<div class="muted">Uwagi: ${escapeHtml(item.notes)}</div>` : ''}
                  <div class="row">
                    <button type="button" class="btn btn-sm" data-dose-set="taken" data-med="${item.medicationId}" data-time="${item.scheduledTime}">Wzięte</button>
                    <button type="button" class="btn btn-secondary btn-sm" data-dose-set="skipped" data-med="${item.medicationId}" data-time="${item.scheduledTime}">Pomiń</button>
                    ${
                      item.status !== 'pending'
                        ? `<button type="button" class="btn btn-secondary btn-sm" data-dose-set="pending" data-med="${item.medicationId}" data-time="${item.scheduledTime}">Cofnij</button>`
                        : ''
                    }
                  </div>
                </li>`
                )
                .join('')}
            </ul>`
      }
    `;

    agenda.querySelectorAll('[data-dose-set]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const status = btn.getAttribute('data-dose-set');
        const medicationId = Number(btn.getAttribute('data-med'));
        const scheduledTime = btn.getAttribute('data-time');
        try {
          await apiFetch('/api/doses', {
            method: 'PUT',
            body: JSON.stringify({
              medicationId,
              scheduledDate: state.selectedDate,
              scheduledTime,
              status,
            }),
          });
          await loadSelectedDay();
          if (activeCalendar) activeCalendar.refetchEvents();
          if (onScheduleChanged) onScheduleChanged();
        } catch (err) {
          renderViewError(agenda, err);
        }
      });
    });
  }

  const calEl = root.querySelector('#fc-calendar');
  if (calEl && window.FullCalendar) {
    activeCalendar = new window.FullCalendar.Calendar(calEl, {
      locale: 'pl',
      initialView: 'dayGridMonth',
      height: 'auto',
      headerToolbar: {
        left: 'prev,next today',
        center: 'title',
        right: 'dayGridMonth,timeGridWeek,listWeek',
      },
      events: async (info, successCallback, failureCallback) => {
        try {
          const from = formatDateFromInfo(info.startStr || info.start);
          const to = formatDateFromInfo(info.endStr || info.end);
          const data = await apiFetch(`/api/schedule?from=${from}&to=${to}`);
          const events = data.items.map((item) => {
            const colors = STATUS_COLORS[item.status] || STATUS_COLORS.pending;
            return {
              id: `${item.medicationId}|${item.scheduledDate}|${item.scheduledTime}`,
              title: `${item.scheduledTime} ${item.medicationName}`,
              start: `${item.scheduledDate}T${item.scheduledTime}:00`,
              backgroundColor: colors.bg,
              borderColor: colors.border,
              textColor: colors.text,
              extendedProps: item,
            };
          });
          successCallback(events);
        } catch (err) {
          failureCallback(err);
        }
      },
      dateClick: (info) => {
        state.selectedDate = formatDateFromInfo(info.dateStr || info.date);
        loadSelectedDay();
      },
      eventClick: (info) => {
        const item = info.event.extendedProps;
        if (item?.scheduledDate) {
          state.selectedDate = item.scheduledDate;
          loadSelectedDay();
        }
      },
    });

    activeCalendar.render();
  }

  loadSelectedDay();
}

export function renderPatientMedicationsView(root, { onScheduleChanged } = {}) {
  async function load() {
    let medications;
    try {
      ({ medications } = await apiFetch('/api/medications'));
    } catch (err) {
      renderViewError(root, err);
      return;
    }
    const today = todayIso();

    root.innerHTML = `
      <div class="grid-2">
        <section class="card stack">
          <h2>Moje leki</h2>
          ${
            medications.length === 0
              ? '<p class="muted">Brak leków. Lekarz może je przypisać lub możesz dodać własne suplementy po prawej stronie.</p>'
              : `<ul class="list">
                  ${medications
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
                      <div class="muted">
                        ${m.prescribedByName ? `Przypisane przez: ${escapeHtml(m.prescribedByName)}` : 'Dodane samodzielnie'}
                      </div>
                      ${m.notes ? `<div class="muted">Uwagi: ${escapeHtml(m.notes)}</div>` : ''}
                      ${
                        !m.prescribedBy
                          ? `<div class="row">
                              <button type="button" class="btn btn-secondary btn-sm" data-del-med="${m.id}">Usuń</button>
                            </div>`
                          : ''
                      }
                    </li>`
                    )
                    .join('')}
                </ul>`
          }
        </section>

        <section class="card stack">
          <h2>Dodaj własny lek</h2>
          <p class="muted">Użyj tego formularza dla leków bez recepty lub suplementów. Leki przypisane przez lekarza pojawiają się automatycznie.</p>
          <div id="self-med-feedback"></div>
          <form id="self-med-form" class="stack">
            <label>
              Nazwa leku
              <input name="name" required maxlength="120" placeholder="np. Witamina C" />
            </label>
            <label>
              Dawkowanie
              <input name="dosage" required maxlength="80" placeholder="np. 500 mg (1 tabletka)" />
            </label>
            <label>
              Godziny przypomnień (oddzielone przecinkiem, GG:MM)
              <input name="times" required value="08:00" placeholder="08:00, 20:00" />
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
              Uwagi (opcjonalnie)
              <textarea name="notes" rows="2" placeholder="Przyjmować po śniadaniu"></textarea>
            </label>
            <button type="submit" class="btn">Dodaj lek</button>
          </form>
        </section>
      </div>
    `;

    root.querySelectorAll('[data-del-med]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const ok = await confirmAction('Usuń lek', 'Usunąć ten własny lek wraz z historią jego dawek?');
        if (!ok) return;
        await apiFetch(`/api/medications/${btn.getAttribute('data-del-med')}`, { method: 'DELETE' });
        await load();
        if (onScheduleChanged) onScheduleChanged();
      });
    });

    root.querySelector('#self-med-form').addEventListener('submit', async (e) => {
      e.preventDefault();
      const fd = new FormData(e.target);
      const feedback = root.querySelector('#self-med-feedback');
      feedback.innerHTML = '';

      const times = String(fd.get('times'))
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean);

      try {
        await apiFetch('/api/medications', {
          method: 'POST',
          body: JSON.stringify({
            name: fd.get('name'),
            dosage: fd.get('dosage'),
            times,
            startDate: fd.get('startDate'),
            endDate: fd.get('endDate') || null,
            notes: fd.get('notes'),
          }),
        });
        await load();
        if (onScheduleChanged) onScheduleChanged();
      } catch (err) {
        feedback.innerHTML = `<div class="error-msg">${escapeHtml(err.message)}</div>`;
      }
    });
  }

  load();
}
