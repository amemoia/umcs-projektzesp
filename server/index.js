import path from 'node:path';
import { fileURLToPath } from 'node:url';
import cookieParser from 'cookie-parser';
import express from 'express';
import helmet from 'helmet';
import { config, ROOT_DIR } from './config.js';
import { createDatabase } from './db/database.js';
import {
  cleanupExpiredSessions,
  ensureBootstrapAdmin,
  verifyCsrf,
} from './middleware/auth.js';
import { createAuthRouter } from './routes/auth.js';
import { createDoseRouter } from './routes/doses.js';
import { createMedicationRouter } from './routes/medications.js';
import { createPatientRouter } from './routes/patients.js';
import { createPrivacyRouter } from './routes/privacy.js';

const PUBLIC_DIR = path.join(ROOT_DIR, 'public');
const FULLCALENDAR_DIR = path.join(ROOT_DIR, 'node_modules', 'fullcalendar');
const TEMPORAL_DIR = path.join(ROOT_DIR, 'node_modules', 'temporal-polyfill');

export function createApp(db) {
  const app = express();
  app.disable('x-powered-by');

  app.use(
    helmet({
      referrerPolicy: { policy: 'no-referrer' },
      contentSecurityPolicy: {
        directives: {
          defaultSrc: ["'self'"],
          scriptSrc: ["'self'"],
          styleSrc: ["'self'", "'unsafe-inline'"],
          imgSrc: ["'self'", 'data:'],
          connectSrc: ["'self'"],
          frameAncestors: ["'none'"],
        },
      },
    })
  );

  app.use(cookieParser());
  app.use(express.json({ limit: '256kb' }));

  // Nagłówek no-store oraz ochrona CSRF dla całego API
  app.use('/api', (_req, res, next) => {
    res.setHeader('Cache-Control', 'no-store');
    next();
  });
  app.use('/api', verifyCsrf);

  app.use('/api/auth', createAuthRouter(db));
  app.use('/api/medications', createMedicationRouter(db));
  app.use('/api/privacy', createPrivacyRouter(db));
  app.use('/api', createPatientRouter(db));
  app.use('/api', createDoseRouter(db));

  app.use('/api', (_req, res) => {
    res.status(404).json({ error: 'Nie znaleziono punktu końcowego API' });
  });

  // Lokalne biblioteki frontendowe serwowane bezpośrednio z node_modules (bez bundlera)
  app.use('/vendor/fullcalendar', express.static(FULLCALENDAR_DIR));
  app.use('/vendor/temporal-polyfill', express.static(TEMPORAL_DIR));
  app.use(express.static(PUBLIC_DIR));

  // Dla brakujących plików z rozszerzeniem zwracamy 404, dla tras SPA zwracamy index.html
  app.use((req, res) => {
    if (req.method !== 'GET' && req.method !== 'HEAD') {
      return res.status(405).json({ error: 'Niedozwolona metoda HTTP' });
    }
    if (path.extname(req.path)) {
      return res.status(404).json({ error: 'Nie znaleziono pliku' });
    }
    return res.sendFile(path.join(PUBLIC_DIR, 'index.html'));
  });

  // Centralna obsługa błędów (np. niepoprawny JSON lub przekroczony limit body)
  app.use((err, req, res, _next) => {
    const status = err.status || err.statusCode || 500;
    if (status >= 500) {
      console.error(`[server] ${req.method} ${req.url} -> ${status}: ${err.message}`);
    }
    const message =
      err.type === 'entity.parse.failed'
        ? 'Nieprawidłowy format JSON'
        : err.type === 'entity.too.large'
          ? 'Treść żądania jest zbyt duża'
          : status >= 500
            ? 'Wewnętrzny błąd serwera'
            : err.message;
    res.status(status).json({ error: message });
  });

  return app;
}

// Uruchomienie serwera przy bezpośrednim wywołaniu
const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  const db = createDatabase(config.dbPath);
  await ensureBootstrapAdmin(db);
  cleanupExpiredSessions(db);
  setInterval(() => cleanupExpiredSessions(db), 60 * 60 * 1000).unref();

  const app = createApp(db);
  app.listen(config.port, config.host, () => {
    console.log(`MedCalendar działa pod adresem http://${config.host}:${config.port}`);
  });
}
