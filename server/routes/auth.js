import { Router } from 'express';
import {
  clearSessionCookieOptions,
  createLoginRateLimiter,
  createSession,
  destroySession,
  getAuthenticatedUser,
  SESSION_COOKIE_NAME,
  sessionCookieOptions,
  verifyPassword,
} from '../middleware/auth.js';
import { loginSchema, parseSchema } from '../validation/schemas.js';

export function createAuthRouter(db) {
  const router = Router();
  const loginLimiter = createLoginRateLimiter();

  router.get('/me', (req, res) => {
    const user = getAuthenticatedUser(db, req);
    res.json({ user });
  });

  router.post('/register', (_req, res) => {
    res.status(403).json({
      error: 'Samodzielna rejestracja jest wyłączona. Konta tworzy administrator placówki.',
    });
  });

  router.post('/login', loginLimiter, async (req, res, next) => {
    try {
      const parsed = parseSchema(loginSchema, req.body);
      if (parsed.error) return res.status(400).json({ error: parsed.error });

      const { username, password } = parsed.data;
      const row = db
        .prepare(
          'SELECT id, username, password_hash, full_name, role, created_at FROM users WHERE username = ?'
        )
        .get(username);

      const valid = row ? await verifyPassword(password, row.password_hash) : false;
      if (!row || !valid) {
        return res.status(401).json({ error: 'Nieprawidłowa nazwa użytkownika lub hasło' });
      }

      const { rawToken } = createSession(db, row.id);
      res.cookie(SESSION_COOKIE_NAME, rawToken, sessionCookieOptions());
      return res.json({
        user: {
          id: row.id,
          username: row.username,
          fullName: row.full_name,
          role: row.role,
          createdAt: row.created_at,
        },
      });
    } catch (err) {
      return next(err);
    }
  });

  router.post('/logout', (req, res) => {
    destroySession(db, req);
    res.clearCookie(SESSION_COOKIE_NAME, clearSessionCookieOptions());
    res.json({ ok: true });
  });

  return router;
}
