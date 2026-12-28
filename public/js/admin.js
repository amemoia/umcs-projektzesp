import { apiFetch, confirmAction, escapeHtml, renderViewError } from './api.js';

export function renderAdminView(root) {
  async function load() {
    let data;
    try {
      data = await apiFetch('/api/admin/overview');
    } catch (err) {
      renderViewError(root, err);
      return;
    }

    const { doctors, patients, assignments } = data;

    root.innerHTML = `
      <div class="stack">
        <div class="grid-2">
          <section class="card stack">
            <h2>Utwórz nowe konto</h2>
            <p class="muted">
              Zakładaj konta dla pacjentów, lekarzy i dodatkowych administratorów.
            </p>
            <div id="create-user-feedback"></div>
            <form id="create-user-form" class="stack">
              <label>
                Imię i nazwisko
                <input name="fullName" required minlength="2" maxlength="100" placeholder="np. Maria Zielińska" />
              </label>
              <label>
                Nazwa użytkownika
                <input name="username" required minlength="3" maxlength="32" pattern="[A-Za-z0-9._-]{3,32}" placeholder="np. maria_z" />
              </label>
              <label>
                Hasło tymczasowe (min. 8 znaków)
                <input type="password" name="password" required minlength="8" />
              </label>
              <label>
                Rola konta
                <select name="role" required>
                  <option value="patient">Pacjent</option>
                  <option value="doctor">Lekarz</option>
                  <option value="admin">Administrator</option>
                </select>
              </label>
              <label class="checkbox-label">
                <input type="checkbox" name="rodoConsent" required />
                <span>Potwierdzam uzyskanie zgody RODO (art. 6 i art. 9) od właściciela konta.</span>
              </label>
              <button type="submit" class="btn">Utwórz konto</button>
            </form>
          </section>

          <section class="card stack">
            <h2>Przypisz lekarza do pacjenta</h2>
            <p class="muted">
              Administrator zarządza wyłącznie powiązaniami kont. Zgodnie z RODO nie ma wglądu w listę leków ani historię dawek pacjentów.
            </p>
            <div id="admin-feedback"></div>
            ${
              doctors.length === 0 || patients.length === 0
                ? '<p class="muted">Potrzebujesz co najmniej jednego konta lekarza i jednego konta pacjenta, aby utworzyć powiązanie.</p>'
                : `
                  <form id="assign-doctor-form" class="stack">
                    <label>
                      Lekarz
                      <select name="doctorId" required>
                        ${doctors
                          .map(
                            (d) =>
                              `<option value="${d.id}">${escapeHtml(d.fullName)} (@${escapeHtml(d.username)})</option>`
                          )
                          .join('')}
                      </select>
                    </label>
                    <label>
                      Pacjent
                      <select name="patientId" required>
                        ${patients
                          .map(
                            (p) =>
                              `<option value="${p.id}">${escapeHtml(p.fullName)} (@${escapeHtml(p.username)})</option>`
                          )
                          .join('')}
                      </select>
                    </label>
                    <button type="submit" class="btn">Przypisz</button>
                  </form>
                `
            }
          </section>
        </div>

        <section class="card stack">
          <h2>Aktualne przypisania (${assignments.length})</h2>
          ${
            assignments.length === 0
              ? '<p class="muted">Brak przypisań lekarzy do pacjentów.</p>'
              : `<table>
                  <thead>
                    <tr>
                      <th>Lekarz</th>
                      <th>Pacjent</th>
                      <th>Data przypisania</th>
                      <th>Akcja</th>
                    </tr>
                  </thead>
                  <tbody>
                    ${assignments
                      .map(
                        (a) => `
                      <tr>
                        <td>${escapeHtml(a.doctorName)} <span class="muted">(@${escapeHtml(a.doctorUsername)})</span></td>
                        <td>${escapeHtml(a.patientName)} <span class="muted">(@${escapeHtml(a.patientUsername)})</span></td>
                        <td>${escapeHtml(a.linkedAt.slice(0, 10))}</td>
                        <td>
                          <button type="button" class="btn btn-danger btn-sm" data-unassign-doc="${a.doctorId}" data-unassign-pat="${a.patientId}">
                            Usuń
                          </button>
                        </td>
                      </tr>`
                      )
                      .join('')}
                  </tbody>
                </table>`
          }
        </section>

        <div class="grid-2">
          <section class="card stack">
            <h3>Zarejestrowani lekarze (${doctors.length})</h3>
            ${
              doctors.length === 0
                ? '<p class="muted">Brak lekarzy.</p>'
                : `<ul class="list">
                    ${doctors
                      .map(
                        (d) =>
                          `<li class="list-item"><strong>${escapeHtml(d.fullName)}</strong> <span class="muted">@${escapeHtml(d.username)}</span></li>`
                      )
                      .join('')}
                  </ul>`
            }
          </section>

          <section class="card stack">
            <h3>Zarejestrowani pacjenci (${patients.length})</h3>
            ${
              patients.length === 0
                ? '<p class="muted">Brak pacjentów.</p>'
                : `<ul class="list">
                    ${patients
                      .map(
                        (p) =>
                          `<li class="list-item"><strong>${escapeHtml(p.fullName)}</strong> <span class="muted">@${escapeHtml(p.username)}</span></li>`
                      )
                      .join('')}
                  </ul>`
            }
          </section>
        </div>
      </div>
    `;

    root.querySelector('#create-user-form').addEventListener('submit', async (e) => {
      e.preventDefault();
      const feedback = root.querySelector('#create-user-feedback');
      feedback.innerHTML = '';
      const fd = new FormData(e.target);

      try {
        await apiFetch('/api/admin/users', {
          method: 'POST',
          body: JSON.stringify({
            fullName: fd.get('fullName'),
            username: fd.get('username'),
            password: fd.get('password'),
            role: fd.get('role'),
            rodoConsent: fd.get('rodoConsent') === 'on',
          }),
        });
        await load();
      } catch (err) {
        feedback.innerHTML = `<div class="error-msg">${escapeHtml(err.message)}</div>`;
      }
    });

    const form = root.querySelector('#assign-doctor-form');
    if (form) {
      form.addEventListener('submit', async (e) => {
        e.preventDefault();
        const feedback = root.querySelector('#admin-feedback');
        feedback.innerHTML = '';
        const fd = new FormData(e.target);

        try {
          await apiFetch('/api/admin/assignments', {
            method: 'POST',
            body: JSON.stringify({
              doctorId: Number(fd.get('doctorId')),
              patientId: Number(fd.get('patientId')),
            }),
          });
          await load();
        } catch (err) {
          feedback.innerHTML = `<div class="error-msg">${escapeHtml(err.message)}</div>`;
        }
      });
    }

    root.querySelectorAll('[data-unassign-doc]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const ok = await confirmAction(
          'Usuń przypisanie',
          'Lekarz natychmiast straci dostęp do harmonogramu i leków tego pacjenta.'
        );
        if (!ok) return;
        const docId = btn.getAttribute('data-unassign-doc');
        const patId = btn.getAttribute('data-unassign-pat');
        try {
          await apiFetch(`/api/admin/assignments/${docId}/${patId}`, { method: 'DELETE' });
          await load();
        } catch (err) {
          renderViewError(root, err);
        }
      });
    });
  }

  load();
}
