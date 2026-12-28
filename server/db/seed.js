import { config } from '../config.js';
import { createDatabase } from './database.js';
import { ensureBootstrapAdmin, hashPassword } from '../middleware/auth.js';
import { logAudit } from '../middleware/audit.js';

const db = createDatabase(config.dbPath);

function formatDateOffset(offsetDays) {
  const d = new Date();
  d.setDate(d.getDate() + offsetDays);
  return d.toISOString().slice(0, 10);
}

async function upsertUser({ username, password, fullName, role }) {
  const normalized = username.trim().toLowerCase();
  const existing = db.prepare('SELECT id FROM users WHERE username = ?').get(normalized);
  if (existing) return existing.id;

  const now = new Date().toISOString();
  const passwordHash = await hashPassword(password);
  const res = db
    .prepare(
      'INSERT INTO users (username, password_hash, full_name, role, created_at) VALUES (?, ?, ?, ?, ?)'
    )
    .run(normalized, passwordHash, fullName, role, now);

  const id = Number(res.lastInsertRowid);
  db.prepare(
    'INSERT INTO consents (user_id, policy_version, consent_type, granted, granted_at) VALUES (?, ?, ?, 1, ?)'
  ).run(id, config.policyVersion, 'health_data_processing', now);

  return id;
}

const adminId =
  (await ensureBootstrapAdmin(db)) ||
  db.prepare("SELECT id FROM users WHERE role = 'admin' LIMIT 1").get()?.id;

const doctorId = await upsertUser({
  username: 'TestDoctor',
  password: 'doctor123',
  fullName: 'Dr. Anna Kowalska',
  role: 'doctor',
});

const patientId = await upsertUser({
  username: 'TestPatient',
  password: 'patient123',
  fullName: 'Jan Nowak',
  role: 'patient',
});

const linked = db
  .prepare('SELECT 1 FROM doctor_patients WHERE doctor_id = ? AND patient_id = ?')
  .get(doctorId, patientId);

if (!linked) {
  db.prepare(
    'INSERT INTO doctor_patients (doctor_id, patient_id, linked_at) VALUES (?, ?, ?)'
  ).run(doctorId, patientId, new Date().toISOString());
  logAudit(db, {
    actorId: adminId,
    subjectId: patientId,
    action: 'DOCTOR_ASSIGNED_BY_ADMIN',
    resourceType: 'doctor_patient',
    resourceId: doctorId,
  });
}

const existingMeds = db
  .prepare('SELECT COUNT(*) AS count FROM medications WHERE patient_id = ?')
  .get(patientId);

if (existingMeds.count === 0) {
  const now = new Date().toISOString();
  const samples = [
    {
      name: 'Metformina',
      dosage: '500 mg (1 tabletka)',
      times: ['08:00', '20:00'],
      startDate: formatDateOffset(-3),
      endDate: formatDateOffset(30),
      notes: 'Przyjmować podczas posiłku.',
      prescribedBy: doctorId,
    },
    {
      name: 'Witamina D3',
      dosage: '2000 j.m. (1 kapsułka)',
      times: ['09:00'],
      startDate: formatDateOffset(-5),
      endDate: null,
      notes: 'Rano do śniadania.',
      prescribedBy: doctorId,
    },
    {
      name: 'Magnez',
      dosage: '300 mg',
      times: ['21:00'],
      startDate: formatDateOffset(-2),
      endDate: formatDateOffset(14),
      notes: 'Przed snem.',
      prescribedBy: null,
    },
  ];

  for (const med of samples) {
    const res = db
      .prepare(
        `INSERT INTO medications
          (patient_id, prescribed_by, name, dosage, times_json, start_date, end_date, notes, active, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?)`
      )
      .run(
        patientId,
        med.prescribedBy,
        med.name,
        med.dosage,
        JSON.stringify(med.times),
        med.startDate,
        med.endDate,
        med.notes,
        now,
        now
      );

    logAudit(db, {
      actorId: med.prescribedBy ?? patientId,
      subjectId: patientId,
      action: med.prescribedBy ? 'MEDICATION_ASSIGNED' : 'MEDICATION_SELF_ADDED',
      resourceType: 'medication',
      resourceId: Number(res.lastInsertRowid),
    });
  }
}

console.log('Baza danych została zasilona danymi testowymi!');
console.log(`Admin:   ${config.adminUsername} / (hasło z .env lub domyślne)`);
console.log('Lekarz:  TestDoctor  / doctor123');
console.log('Pacjent: TestPatient / patient123');
