import { Router } from 'express';
import { config } from '../config.js';
import { logAudit } from '../middleware/audit.js';
import { hashPassword, requireAuth, requireRole } from '../middleware/auth.js';
import { assignmentSchema, createUserSchema, parseSchema } from '../validation/schemas.js';

export function createPatientRouter(db) {
  const router = Router();
  const auth = requireAuth(db);

  // Lekarz: lista pacjentów przypisanych do tego lekarza
  router.get('/patients', auth, requireRole('doctor'), (req, res) => {
    const patients = db
      .prepare(
        `SELECT u.id, u.full_name AS fullName, u.username, dp.linked_at AS linkedAt,
                (SELECT COUNT(*) FROM medications m WHERE m.patient_id = u.id AND m.active = 1) AS activeMedCount
         FROM doctor_patients dp
         JOIN users u ON u.id = dp.patient_id
         WHERE dp.doctor_id = ?
         ORDER BY u.full_name ASC`
      )
      .all(req.user.id);

    res.json({ patients });
  });

  // Pacjent: lista lekarzy mających dostęp do jego danych
  router.get('/patients/my-doctors', auth, requireRole('patient'), (req, res) => {
    const doctors = db
      .prepare(
        `SELECT u.id, u.full_name AS fullName, u.username, dp.linked_at AS linkedAt
         FROM doctor_patients dp
         JOIN users u ON u.id = dp.doctor_id
         WHERE dp.patient_id = ?
         ORDER BY dp.linked_at DESC`
      )
      .all(req.user.id);

    res.json({ doctors });
  });

  // Pacjent: cofnięcie dostępu wybranemu lekarzowi
  router.delete('/patients/my-doctors/:doctorId', auth, requireRole('patient'), (req, res) => {
    const doctorId = Number(req.params.doctorId);
    if (!Number.isInteger(doctorId) || doctorId <= 0) {
      return res.status(400).json({ error: 'Nieprawidłowy identyfikator lekarza' });
    }

    const result = db
      .prepare('DELETE FROM doctor_patients WHERE doctor_id = ? AND patient_id = ?')
      .run(doctorId, req.user.id);

    if (result.changes === 0) {
      return res.status(404).json({ error: 'Nie znaleziono powiązania z tym lekarzem' });
    }

    logAudit(db, {
      actorId: req.user.id,
      subjectId: req.user.id,
      action: 'DOCTOR_ACCESS_REVOKED',
      resourceType: 'doctor_patient',
      resourceId: doctorId,
    });

    return res.json({ ok: true });
  });

  // Admin: lista lekarzy, pacjentów i aktualnych powiązań (bez danych medycznych)
  router.get('/admin/overview', auth, requireRole('admin'), (_req, res) => {
    const doctors = db
      .prepare(
        "SELECT id, full_name AS fullName, username, created_at AS createdAt FROM users WHERE role = 'doctor' ORDER BY full_name ASC"
      )
      .all();

    const patients = db
      .prepare(
        "SELECT id, full_name AS fullName, username, created_at AS createdAt FROM users WHERE role = 'patient' ORDER BY full_name ASC"
      )
      .all();

    const assignments = db
      .prepare(
        `SELECT dp.id, dp.doctor_id AS doctorId, dp.patient_id AS patientId, dp.linked_at AS linkedAt,
                d.full_name AS doctorName, d.username AS doctorUsername,
                p.full_name AS patientName, p.username AS patientUsername
         FROM doctor_patients dp
         JOIN users d ON d.id = dp.doctor_id
         JOIN users p ON p.id = dp.patient_id
         ORDER BY dp.linked_at DESC`
      )
      .all();

    res.json({ doctors, patients, assignments });
  });

  // Admin: tworzenie nowego konta (pacjent, lekarz lub administrator)
  router.post('/admin/users', auth, requireRole('admin'), async (req, res, next) => {
    try {
      const parsed = parseSchema(createUserSchema, req.body);
      if (parsed.error) return res.status(400).json({ error: parsed.error });

      const { username, fullName, password, role } = parsed.data;
      const existing = db.prepare('SELECT id FROM users WHERE username = ?').get(username);
      if (existing) {
        return res.status(409).json({ error: 'Konto o tej nazwie użytkownika już istnieje' });
      }

      const now = new Date().toISOString();
      const passwordHash = await hashPassword(password);
      const result = db
        .prepare(
          'INSERT INTO users (username, password_hash, full_name, role, created_at) VALUES (?, ?, ?, ?, ?)'
        )
        .run(username, passwordHash, fullName, role, now);

      const newUserId = Number(result.lastInsertRowid);
      db.prepare(
        'INSERT INTO consents (user_id, policy_version, consent_type, granted, granted_at) VALUES (?, ?, ?, 1, ?)'
      ).run(newUserId, config.policyVersion, 'health_data_processing', now);

      logAudit(db, {
        actorId: req.user.id,
        subjectId: newUserId,
        action: 'USER_CREATED_BY_ADMIN',
        resourceType: 'user',
        resourceId: newUserId,
      });

      return res.status(201).json({
        user: { id: newUserId, username, fullName, role, createdAt: now },
      });
    } catch (err) {
      return next(err);
    }
  });

  // Admin: przypisanie lekarza do pacjenta
  router.post('/admin/assignments', auth, requireRole('admin'), (req, res) => {
    const parsed = parseSchema(assignmentSchema, req.body);
    if (parsed.error) return res.status(400).json({ error: parsed.error });

    const { doctorId, patientId } = parsed.data;

    const doctor = db
      .prepare("SELECT id FROM users WHERE id = ? AND role = 'doctor'")
      .get(doctorId);
    if (!doctor) return res.status(404).json({ error: 'Nie znaleziono wybranego lekarza' });

    const patient = db
      .prepare("SELECT id FROM users WHERE id = ? AND role = 'patient'")
      .get(patientId);
    if (!patient) return res.status(404).json({ error: 'Nie znaleziono wybranego pacjenta' });

    const existing = db
      .prepare('SELECT id FROM doctor_patients WHERE doctor_id = ? AND patient_id = ?')
      .get(doctorId, patientId);
    if (existing) {
      return res.status(409).json({ error: 'Ten lekarz jest już przypisany do tego pacjenta' });
    }

    db.prepare(
      'INSERT INTO doctor_patients (doctor_id, patient_id, linked_at) VALUES (?, ?, ?)'
    ).run(doctorId, patientId, new Date().toISOString());

    logAudit(db, {
      actorId: req.user.id,
      subjectId: patientId,
      action: 'DOCTOR_ASSIGNED_BY_ADMIN',
      resourceType: 'doctor_patient',
      resourceId: doctorId,
    });

    return res.status(201).json({ ok: true, doctorId, patientId });
  });

  // Admin: usunięcie powiązania lekarz-pacjent
  router.delete(
    '/admin/assignments/:doctorId/:patientId',
    auth,
    requireRole('admin'),
    (req, res) => {
      const doctorId = Number(req.params.doctorId);
      const patientId = Number(req.params.patientId);
      if (!Number.isInteger(doctorId) || !Number.isInteger(patientId)) {
        return res.status(400).json({ error: 'Nieprawidłowe identyfikatory' });
      }

      const result = db
        .prepare('DELETE FROM doctor_patients WHERE doctor_id = ? AND patient_id = ?')
        .run(doctorId, patientId);

      if (result.changes === 0) {
        return res.status(404).json({ error: 'Nie znaleziono takiego przypisania' });
      }

      logAudit(db, {
        actorId: req.user.id,
        subjectId: patientId,
        action: 'DOCTOR_UNASSIGNED_BY_ADMIN',
        resourceType: 'doctor_patient',
        resourceId: doctorId,
      });

      return res.json({ ok: true });
    }
  );

  return router;
}
