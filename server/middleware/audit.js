/**
 * Zapisuje zdarzenia dostępu i zmian danych w tabeli audit_logs
 * bez umieszczania wrażliwych treści medycznych w logach.
 */
export function logAudit(db, { actorId, subjectId, action, resourceType, resourceId = null }) {
  db.prepare(
    `INSERT INTO audit_logs (actor_id, subject_id, action, resource_type, resource_id, created_at)
     VALUES (?, ?, ?, ?, ?, ?)`
  ).run(
    actorId ?? null,
    subjectId ?? null,
    action,
    resourceType,
    resourceId !== null && resourceId !== undefined ? String(resourceId) : null,
    new Date().toISOString()
  );
}
