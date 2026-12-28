import { Router } from 'express';
import { logAudit } from '../middleware/audit.js';
import { isDoctorLinkedToPatient, requireAuth, requireRole } from '../middleware/auth.js';
import { medicationCreateSchema, parseSchema } from '../validation/schemas.js';

function serializeMedication(row) {
  return {
    id: row.id,
    patientId: row.patient_id,
    prescribedBy: row.prescribed_by,
    prescribedByName: row.prescribed_by_name || null,
    name: row.name,
    dosage: row.dosage,
    times: JSON.parse(row.times_json),
    startDate: row.start_date,
    endDate: row.end_date,
    notes: row.notes,
    active: Boolean(row.active),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export function createMedicationRouter(db) {
  const router = Router();
  const auth = requireAuth(db);
  const patientOrDoctor = requireRole('patient', 'doctor');

  // Lista leków (pacjent widzi swoje; lekarz widzi przypisanego pacjenta)
  router.get('/', auth, patientOrDoctor, (req, res) => {
    let targetPatientId = req.user.id;
    if (req.user.role === 'doctor') {
      const requestedId = Number(req.query.patientId);
      if (!Number.isInteger(requestedId) || requestedId <= 0) {
        return res.status(400).json({ error: 'Parametr patientId jest wymagany dla konta lekarza' });
      }
      if (!isDoctorLinkedToPatient(db, req.user.id, requestedId)) {
        return res.status(403).json({ error: 'Nie masz dostępu do tego pacjenta' });
      }
      targetPatientId = requestedId;
      logAudit(db, {
        actorId: req.user.id,
        subjectId: targetPatientId,
        action: 'MEDICATIONS_VIEWED',
        resourceType: 'medication_list',
      });
    }

    const rows = db
      .prepare(
        `SELECT m.*, d.full_name AS prescribed_by_name
         FROM medications m
         LEFT JOIN users d ON d.id = m.prescribed_by
         WHERE m.patient_id = ?
         ORDER BY m.active DESC, m.created_at DESC`
      )
      .all(targetPatientId);

    return res.json({ medications: rows.map(serializeMedication) });
  });

  // Dodanie leku (lekarz przypisuje pacjentowi, pacjent dodaje własny)
  router.post('/', auth, patientOrDoctor, (req, res) => {
    const parsed = parseSchema(medicationCreateSchema, req.body);
    if (parsed.error) return res.status(400).json({ error: parsed.error });

    const data = parsed.data;
    let targetPatientId = req.user.id;
    let prescribedBy = null;

    if (req.user.role === 'doctor') {
      targetPatientId = data.patientId;
      if (!targetPatientId) {
        return res.status(400).json({ error: 'Wymagany jest identyfikator pacjenta (patientId)' });
      }
      if (!isDoctorLinkedToPatient(db, req.user.id, targetPatientId)) {
        return res.status(403).json({ error: 'Nie masz dostępu do tego pacjenta' });
      }
      prescribedBy = req.user.id;
    }

    const now = new Date().toISOString();
    const result = db
      .prepare(
        `INSERT INTO medications
          (patient_id, prescribed_by, name, dosage, times_json, start_date, end_date, notes, active, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?)`
      )
      .run(
        targetPatientId,
        prescribedBy,
        data.name,
        data.dosage,
        JSON.stringify(data.times),
        data.startDate,
        data.endDate,
        data.notes,
        now,
        now
      );

    const medId = Number(result.lastInsertRowid);
    logAudit(db, {
      actorId: req.user.id,
      subjectId: targetPatientId,
      action: req.user.role === 'doctor' ? 'MEDICATION_ASSIGNED' : 'MEDICATION_SELF_ADDED',
      resourceType: 'medication',
      resourceId: medId,
    });

    const row = db
      .prepare(
        `SELECT m.*, d.full_name AS prescribed_by_name
         FROM medications m
         LEFT JOIN users d ON d.id = m.prescribed_by
         WHERE m.id = ?`
      )
      .get(medId);

    return res.status(201).json({ medication: serializeMedication(row) });
  });

  // Edycja leku
  router.patch('/:id', auth, patientOrDoctor, (req, res) => {
    const medId = Number(req.params.id);
    if (!Number.isInteger(medId) || medId <= 0) {
      return res.status(400).json({ error: 'Nieprawidłowy identyfikator leku' });
    }

    const existing = db.prepare('SELECT * FROM medications WHERE id = ?').get(medId);
    if (!existing) return res.status(404).json({ error: 'Nie znaleziono leku' });

    if (req.user.role === 'doctor') {
      if (!isDoctorLinkedToPatient(db, req.user.id, existing.patient_id)) {
        return res.status(403).json({ error: 'Nie masz dostępu do tego pacjenta' });
      }
    } else if (existing.patient_id !== req.user.id) {
      return res.status(403).json({ error: 'Brak dostępu' });
    } else if (existing.prescribed_by !== null) {
      return res.status(403).json({
        error:
          'Leki przypisane przez lekarza mogą być zmieniane lub usuwane wyłącznie przez połączonego lekarza',
      });
    }

    const body = req.body || {};
    const active = typeof body.active === 'boolean' ? (body.active ? 1 : 0) : existing.active;
    const merged = {
      name: body.name ?? existing.name,
      dosage: body.dosage ?? existing.dosage,
      notes: body.notes ?? existing.notes,
      startDate: body.startDate ?? existing.start_date,
      endDate: body.endDate === undefined ? existing.end_date : body.endDate,
      times: body.times ?? JSON.parse(existing.times_json),
    };

    const parsed = parseSchema(medicationCreateSchema, merged);
    if (parsed.error) return res.status(400).json({ error: parsed.error });

    const data = parsed.data;
    const now = new Date().toISOString();
    db.prepare(
      `UPDATE medications
       SET name = ?, dosage = ?, times_json = ?, start_date = ?, end_date = ?, notes = ?, active = ?, updated_at = ?
       WHERE id = ?`
    ).run(
      data.name,
      data.dosage,
      JSON.stringify(data.times),
      data.startDate,
      data.endDate,
      data.notes,
      active,
      now,
      medId
    );

    logAudit(db, {
      actorId: req.user.id,
      subjectId: existing.patient_id,
      action: 'MEDICATION_UPDATED',
      resourceType: 'medication',
      resourceId: medId,
    });

    const updated = db
      .prepare(
        `SELECT m.*, d.full_name AS prescribed_by_name
         FROM medications m
         LEFT JOIN users d ON d.id = m.prescribed_by
         WHERE m.id = ?`
      )
      .get(medId);

    return res.json({ medication: serializeMedication(updated) });
  });

  // Usunięcie leku
  router.delete('/:id', auth, patientOrDoctor, (req, res) => {
    const medId = Number(req.params.id);
    if (!Number.isInteger(medId) || medId <= 0) {
      return res.status(400).json({ error: 'Nieprawidłowy identyfikator leku' });
    }

    const existing = db.prepare('SELECT * FROM medications WHERE id = ?').get(medId);
    if (!existing) return res.status(404).json({ error: 'Nie znaleziono leku' });

    if (req.user.role === 'doctor') {
      if (!isDoctorLinkedToPatient(db, req.user.id, existing.patient_id)) {
        return res.status(403).json({ error: 'Nie masz dostępu do tego pacjenta' });
      }
    } else if (existing.patient_id !== req.user.id) {
      return res.status(403).json({ error: 'Brak dostępu' });
    } else if (existing.prescribed_by !== null) {
      return res.status(403).json({
        error:
          'Leki przypisane przez lekarza mogą być zmieniane lub usuwane wyłącznie przez połączonego lekarza',
      });
    }

    db.prepare('DELETE FROM medications WHERE id = ?').run(medId);
    logAudit(db, {
      actorId: req.user.id,
      subjectId: existing.patient_id,
      action: 'MEDICATION_DELETED',
      resourceType: 'medication',
      resourceId: medId,
    });

    return res.json({ ok: true });
  });

  return router;
}
