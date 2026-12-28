import { apiFetch, escapeHtml, todayIso } from './api.js';

let intervalId = null;
const notifiedKeys = new Set();

function nowMinutes() {
  const d = new Date();
  return d.getHours() * 60 + d.getMinutes();
}

function toMinutes(hhmm) {
  const [h, m] = hhmm.split(':').map(Number);
  return h * 60 + m;
}

export function stopReminders() {
  if (intervalId) {
    clearInterval(intervalId);
    intervalId = null;
  }
  const banner = document.getElementById('reminder-banner');
  if (banner) {
    banner.hidden = true;
    banner.innerHTML = '';
  }
}

export function startReminders(onDoseUpdated) {
  stopReminders();

  async function checkToday() {
    const banner = document.getElementById('reminder-banner');
    if (!banner) return;

    const today = todayIso();
    let data;
    try {
      data = await apiFetch(`/api/schedule?from=${today}&to=${today}`);
    } catch {
      return;
    }

    const currentMin = nowMinutes();
    const pending = data.items.filter((item) => item.status === 'pending');

    // Do wzięcia teraz/zaległe dzisiaj lub w ciągu najbliższych 30 minut
    const dueOrSoon = pending.filter((item) => toMinutes(item.scheduledTime) <= currentMin + 30);

    if (dueOrSoon.length === 0) {
      banner.hidden = true;
      banner.innerHTML = '';
      return;
    }

    const next = dueOrSoon[0];
    const isDue = toMinutes(next.scheduledTime) <= currentMin;
    const label = isDue ? 'Pora na lek' : 'Nadchodzący lek';

    // Opcjonalne powiadomienie przeglądarki, jeśli użytkownik wyraził zgodę
    const notifyKey = `${next.medicationId}|${next.scheduledDate}|${next.scheduledTime}`;
    if (
      isDue &&
      !notifiedKeys.has(notifyKey) &&
      'Notification' in window &&
      Notification.permission === 'granted'
    ) {
      notifiedKeys.add(notifyKey);
      new Notification(`${label}: ${next.medicationName}`, {
        body: `${next.dosage}, godz. ${next.scheduledTime}`,
      });
    }

    const extraCount = dueOrSoon.length > 1 ? ` (+${dueOrSoon.length - 1} więcej)` : '';
    banner.hidden = false;
    banner.innerHTML = `
      <div class="reminder-banner-inner">
        <div>
          <strong>${label}:</strong>
          ${escapeHtml(next.medicationName)} (${escapeHtml(next.dosage)}) o godz. <strong>${escapeHtml(next.scheduledTime)}</strong>${extraCount}
        </div>
        <div class="row">
          <button type="button" class="btn btn-sm" data-reminder-action="taken">Oznacz jako wzięty</button>
          <button type="button" class="btn btn-secondary btn-sm" data-reminder-action="skipped">Pomiń</button>
        </div>
      </div>
    `;

    banner.querySelectorAll('[data-reminder-action]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const status = btn.getAttribute('data-reminder-action');
        await apiFetch('/api/doses', {
          method: 'PUT',
          body: JSON.stringify({
            medicationId: next.medicationId,
            scheduledDate: next.scheduledDate,
            scheduledTime: next.scheduledTime,
            status,
          }),
        });
        await checkToday();
        if (onDoseUpdated) onDoseUpdated();
      });
    });
  }

  checkToday();
  intervalId = setInterval(checkToday, 30_000);
}
