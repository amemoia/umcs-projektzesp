import crypto from 'node:crypto';
import { promisify } from 'node:util';
import { rateLimit } from 'express-rate-limit';
import { config } from '../config.js';

const scryptAsync = promisify(crypto.scrypt);

export const SESSION_COOKIE_NAME = 'medcal_session';

export async function hashPassword(password) {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = await scryptAsync(password, salt, 64);
  return `${salt}:${derived.toString('hex')}`;
}

export async function verifyPassword(password, storedHash) {
  const [salt, keyHex] = String(storedHash).split(':');
  if (!salt || !keyHex) return false;
  const derived = await scryptAsync(password, salt, 64);
  const storedBuf = Buffer.from(keyHex, 'hex');
  if (derived.length !== storedBuf.length) return false;
  return crypto.timingSafeEqual(derived, storedBuf);
}

function hashToken(token) {
  return crypto.createHash('sha256').update(token).digest('hex');
}

export function createSession(db, userId) {
  const rawToken = crypto.randomBytes(32).toString('hex');
  const tokenHash = hashToken(rawToken);
  const now = new Date();
  const expiresAt = new Date(now.getTime() + config.sessionTtlHours * 3600 * 1000);

  db.prepare(
    'INSERT INTO sessions (token_hash, user_id, expires_at, created_at) VALUES (?, ?, ?, ?)'
  ).run(tokenHash, userId, expiresAt.toISOString(), now.toISOString());

  return { rawToken, expiresAt };
}

export function cleanupExpiredSessions(db) {
  db.prepare('DELETE FROM sessions WHERE expires_at <= ?').run(new Date().toISOString());
}

export async function ensureBootstrapAdmin(db) {
  const adminCount = db.prepare("SELECT COUNT(*) AS count FROM users WHERE role = 'admin'").get();
  if (adminCount.count > 0) return null;

  const username = config.adminUsername.toLowerCase();
  const existing = db.prepare('SELECT id FROM users WHERE username = ?').get(username);
  if (existing) return existing.id;

  const now = new Date().toISOString();
  const passwordHash = await hashPassword(config.adminPassword);
  const result = db
    .prepare(
      'INSERT INTO users (username, password_hash, full_name, role, created_at) VALUES (?, ?, ?, ?, ?)'
    )
    .run(username, passwordHash, config.adminFullName, 'admin', now);

  const adminId = Number(result.lastInsertRowid);
  db.prepare(
    'INSERT INTO consents (user_id, policy_version, consent_type, granted, granted_at) VALUES (?, ?, ?, 1, ?)'
  ).run(adminId, config.policyVersion, 'health_data_processing', now);

  return adminId;
}

export function sessionCookieOptions() {
  return {
    httpOnly: true,
    sameSite: 'lax',
    secure: config.cookieSecure,
    path: '/',
    maxAge: config.sessionTtlHours * 3600 * 1000,
  };
}

export function clearSessionCookieOptions() {
  return {
    httpOnly: true,
    sameSite: 'lax',
    secure: config.cookieSecure,
    path: '/',
  };
}

export function destroySession(db, req) {
  const rawToken = req.cookies?.[SESSION_COOKIE_NAME];
  if (!rawToken) return;
  db.prepare('DELETE FROM sessions WHERE token_hash = ?').run(hashToken(rawToken));
}

export function getAuthenticatedUser(db, req) {
  const rawToken = req.cookies?.[SESSION_COOKIE_NAME];
  if (!rawToken || typeof rawToken !== 'string') return null;

  const tokenHash = hashToken(rawToken);
  const row = db
    .prepare(
      `SELECT u.id, u.username, u.full_name, u.role, u.created_at, s.expires_at
       FROM sessions s
       JOIN users u ON u.id = s.user_id
       WHERE s.token_hash = ?`
    )
    .get(tokenHash);

  if (!row) return null;

  if (new Date(row.expires_at).getTime() <= Date.now()) {
    db.prepare('DELETE FROM sessions WHERE token_hash = ?').run(tokenHash);
    return null;
  }

  return {
    id: row.id,
    username: row.username,
    fullName: row.full_name,
    role: row.role,
    createdAt: row.created_at,
  };
}

export function requireAuth(db) {
  return (req, res, next) => {
    const user = getAuthenticatedUser(db, req);
    if (!user) {
      return res.status(401).json({ error: 'Wymagane zalogowanie' });
    }
    req.user = user;
    return next();
  };
}

export function requireRole(...roles) {
  const labels = { doctor: 'lekarza', patient: 'pacjenta', admin: 'administratora' };
  return (req, res, next) => {
    if (!req.user || !roles.includes(req.user.role)) {
      const label = roles.length === 1 ? labels[roles[0]] || roles[0] : roles.join(' / ');
      return res.status(403).json({ error: `Brak uprawnień: wymagane konto ${label}` });
    }
    return next();
  };
}

export function isDoctorLinkedToPatient(db, doctorId, patientId) {
  const row = db
    .prepare('SELECT 1 AS ok FROM doctor_patients WHERE doctor_id = ? AND patient_id = ?')
    .get(doctorId, patientId);
  return Boolean(row);
}

export function verifyCsrf(req, res, next) {
  const method = req.method;
  if (method === 'GET' || method === 'HEAD' || method === 'OPTIONS') {
    return next();
  }

  const secFetchSite = req.headers['sec-fetch-site'];
  if (secFetchSite && secFetchSite !== 'same-origin' && secFetchSite !== 'none') {
    return res.status(403).json({ error: 'Odrzucono żądanie z obcego źródła (CSRF)' });
  }

  const origin = req.headers.origin;
  const host = req.headers.host;
  if (origin && host) {
    try {
      const originHost = new URL(origin).host;
      if (originHost !== host) {
        return res.status(403).json({ error: 'Niezgodny nagłówek Origin (CSRF)' });
      }
    } catch {
      return res.status(403).json({ error: 'Nieprawidłowy nagłówek Origin' });
    }
  }

  if (req.headers['x-requested-with'] !== 'MedCalendar') {
    return res.status(403).json({ error: 'Brak wymaganego nagłówka bezpieczeństwa X-Requested-With' });
  }

  return next();
}

export function createLoginRateLimiter() {
  return rateLimit({
    windowMs: 15 * 60 * 1000,
    limit: 10,
    standardHeaders: 'draft-8',
    legacyHeaders: false,
    skipSuccessfulRequests: true,
    validate: false,
    keyGenerator: (req) => {
      const ip = req.ip || req.socket?.remoteAddress || 'local';
      const username = typeof req.body?.username === 'string'
        ? req.body.username.trim().toLowerCase()
        : '';
      return `${ip}:${username}`;
    },
    message: { error: 'Zbyt wiele nieudanych prób logowania. Spróbuj ponownie za 15 minut.' },
  });
}
