import { Router } from 'express';
import { logAudit } from '../middleware/audit.js';
import { isDoctorLinkedToPatient, requireAuth, requireRole } from '../middleware/auth.js';
import { doseUpdateSchema, parseSchema, scheduleQuerySchema } from '../validation/schemas.js';

function enumerateDates(fromStr, toStr) {
  const dates = [];
  const cur = new Date(`${fromStr}T00:00:00Z`);
  const end = new Date(`${toStr}T00:00:00Z`);
  let guard = 0;
  while (cur <= end && guard < 62) {
    dates.push(cur.toISOString().slice(0, 10));
    cur.setUTCDate(cur.getUTCDate() + 1);
    guard++;
  }
  return dates;
}

export function createDoseRouter(db) {
  const router = Router();
  const auth = requireAuth(db);

  // Harmonogram dawek w zadanym zakresie dat
  router.get('/schedule', auth, requireRole('patient', 'doctor'), (req, res) => {
    const parsed = parseSchema(scheduleQuerySchema, req.query);
    if (parsed.error) return res.status(400).json({ error: parsed.error });

    const { from, to, patientId } = parsed.data;
    let targetPatientId = req.user.id;

    if (req.user.role === 'doctor') {
      if (!patientId) {
        return res.status(400).json({ error: 'Parametr patientId jest wymagany dla konta lekarza' });
      }
      if (!isDoctorLinkedToPatient(db, req.user.id, patientId)) {
        return res.status(403).json({ error: 'Nie masz dostępu do tego pacjenta' });
      }
      targetPatientId = patientId;
      logAudit(db, {
        actorId: req.user.id,
        subjectId: targetPatientId,
        action: 'SCHEDULE_VIEWED',
        resourceType: 'schedule',
      });
    }

    const meds = db
      .prepare(
        `SELECT m.*, d.full_name AS prescribed_by_name
         FROM medications m
         LEFT JOIN users d ON d.id = m.prescribed_by
         WHERE m.patient_id = ?
           AND m.active = 1
           AND m.start_date <= ?
           AND (m.end_date IS NULL OR m.end_date >= ?)`
      )
      .all(targetPatientId, to, from);

    const logs = db
      .prepare(
        `SELECT medication_id, scheduled_date, scheduled_time, status, recorded_at
         FROM dose_logs
         WHERE patient_id = ? AND scheduled_date >= ? AND scheduled_date <= ?`
      )
      .all(targetPatientId, from, to);

    const logMap = new Map();
    for (const l of logs) {
      logMap.set(`${l.medication_id}|${l.scheduled_date}|${l.scheduled_time}`, l);
    }

    const dates = enumerateDates(from, to);
    const items = [];

    for (const date of dates) {
      for (const med of meds) {
        if (date < med.start_date) continue;
        if (med.end_date && date > med.end_date) continue;
        const times = JSON.parse(med.times_json);
        for (const time of times) {
          const log = logMap.get(`${med.id}|${date}|${time}`);
          items.push({
            medicationId: med.id,
            medicationName: med.name,
            dosage: med.dosage,
            notes: med.notes,
            prescribedByName: med.prescribed_by_name || null,
            scheduledDate: date,
            scheduledTime: time,
            status: log ? log.status : 'pending',
            recordedAt: log ? log.recorded_at : null,
          });
        }
      }
    }

    items.sort((a, b) =>
      a.scheduledDate === b.scheduledDate
        ? a.scheduledTime.localeCompare(b.scheduledTime)
        : a.scheduledDate.localeCompare(b.scheduledDate)
    );

    return res.json({ from, to, items });
  });

  // Pacjent oznacza dawkę jako wziętą, pominiętą lub cofa status
  router.put('/doses', auth, requireRole('patient'), (req, res) => {
    const parsed = parseSchema(doseUpdateSchema, req.body);
    if (parsed.error) return res.status(400).json({ error: parsed.error });

    const { medicationId, scheduledDate, scheduledTime, status } = parsed.data;
    const med = db
      .prepare(
        'SELECT id, patient_id, active, start_date, end_date, times_json FROM medications WHERE id = ?'
      )
      .get(medicationId);

    if (!med || med.patient_id !== req.user.id) {
      return res.status(404).json({ error: 'Nie znaleziono leku' });
    }
    if (!med.active) {
      return res.status(400).json({ error: 'Nie można oznaczać dawek dla wstrzymanego leku' });
    }
    if (scheduledDate < med.start_date || (med.end_date && scheduledDate > med.end_date)) {
      return res
        .status(400)
        .json({ error: 'Wybrana data znajduje się poza zakresem przyjmowania leku' });
    }
    const allowedTimes = JSON.parse(med.times_json);
    if (!allowedTimes.includes(scheduledTime)) {
      return res.status(400).json({ error: 'Wybrana godzina nie jest zaplanowana dla tego leku' });
    }

    if (status === 'pending') {
      db.prepare(
        'DELETE FROM dose_logs WHERE medication_id = ? AND scheduled_date = ? AND scheduled_time = ?'
      ).run(medicationId, scheduledDate, scheduledTime);
    } else {
      const now = new Date().toISOString();
      db.prepare(
        `INSERT INTO dose_logs (medication_id, patient_id, scheduled_date, scheduled_time, status, recorded_at)
         VALUES (?, ?, ?, ?, ?, ?)
         ON CONFLICT (medication_id, scheduled_date, scheduled_time)
         DO UPDATE SET status = excluded.status, recorded_at = excluded.recorded_at`
      ).run(medicationId, req.user.id, scheduledDate, scheduledTime, status, now);
    }

    logAudit(db, {
      actorId: req.user.id,
      subjectId: req.user.id,
      action: `DOSE_MARKED_${status.toUpperCase()}`,
      resourceType: 'dose_log',
      resourceId: `${medicationId}:${scheduledDate}T${scheduledTime}`,
    });

    return res.json({ ok: true, status });
  });

  return router;
}
