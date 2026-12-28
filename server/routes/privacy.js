import { Router } from 'express';
import { logAudit } from '../middleware/audit.js';
import {
  clearSessionCookieOptions,
  requireAuth,
  SESSION_COOKIE_NAME,
} from '../middleware/auth.js';

export function createPrivacyRouter(db) {
  const router = Router();
  const auth = requireAuth(db);

  // Podgląd dziennika audytu dla zalogowanego użytkownika
  router.get('/audit-log', auth, (req, res) => {
    const entries = db
      .prepare(
        `SELECT a.id, a.action, a.resource_type AS resourceType, a.resource_id AS resourceId,
                a.created_at AS createdAt,
                u.full_name AS actorName, u.role AS actorRole
         FROM audit_logs a
         LEFT JOIN users u ON u.id = a.actor_id
         WHERE a.subject_id = ?
         ORDER BY a.id DESC
         LIMIT 100`
      )
      .all(req.user.id);

    res.json({ entries });
  });

  // RODO art. 15 i 20: eksport wszystkich danych użytkownika w JSON
  router.get('/export', auth, (req, res) => {
    const user = req.user;

    logAudit(db, {
      actorId: user.id,
      subjectId: user.id,
      action: 'DATA_EXPORTED',
      resourceType: 'user_data',
      resourceId: user.id,
    });

    const consents = db
      .prepare(
        'SELECT policy_version AS policyVersion, consent_type AS consentType, granted, granted_at AS grantedAt FROM consents WHERE user_id = ?'
      )
      .all(user.id);

    const assignments =
      user.role === 'doctor'
        ? db
            .prepare(
              `SELECT u.full_name AS patientName, u.username AS patientUsername, dp.linked_at AS linkedAt
               FROM doctor_patients dp
               JOIN users u ON u.id = dp.patient_id
               WHERE dp.doctor_id = ?`
            )
            .all(user.id)
        : db
            .prepare(
              `SELECT u.full_name AS doctorName, u.username AS doctorUsername, dp.linked_at AS linkedAt
               FROM doctor_patients dp
               JOIN users u ON u.id = dp.doctor_id
               WHERE dp.patient_id = ?`
            )
            .all(user.id);

    const medications = db
      .prepare(
        'SELECT id, name, dosage, times_json AS timesJson, start_date AS startDate, end_date AS endDate, notes, active, created_at AS createdAt FROM medications WHERE patient_id = ?'
      )
      .all(user.id)
      .map((m) => ({ ...m, times: JSON.parse(m.timesJson), timesJson: undefined }));

    const doseLogs = db
      .prepare(
        'SELECT medication_id AS medicationId, scheduled_date AS scheduledDate, scheduled_time AS scheduledTime, status, recorded_at AS recordedAt FROM dose_logs WHERE patient_id = ?'
      )
      .all(user.id);

    const auditLog = db
      .prepare(
        'SELECT action, resource_type AS resourceType, resource_id AS resourceId, created_at AS createdAt FROM audit_logs WHERE subject_id = ? ORDER BY id DESC'
      )
      .all(user.id);

    res.setHeader('Content-Disposition', 'attachment; filename="medcalendar-rodo-export.json"');
    res.json({
      exportedAt: new Date().toISOString(),
      account: user,
      consents,
      assignments,
      medications,
      doseLogs,
      auditLog,
    });
  });

  // RODO art. 17: trwałe usunięcie konta (z ochroną przed usunięciem ostatniego administratora)
  router.delete('/account', auth, (req, res) => {
    const user = req.user;

    if (user.role === 'admin') {
      const { count } = db
        .prepare("SELECT COUNT(*) AS count FROM users WHERE role = 'admin'")
        .get();
      if (count <= 1) {
        return res
          .status(409)
          .json({ error: 'Nie można usunąć jedynego konta administratora w systemie' });
      }
    }

    db.prepare('DELETE FROM users WHERE id = ?').run(user.id);
    res.clearCookie(SESSION_COOKIE_NAME, clearSessionCookieOptions());
    return res.json({ ok: true, deleted: true });
  });

  return router;
}
