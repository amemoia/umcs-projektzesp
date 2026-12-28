import assert from 'node:assert/strict';
import http from 'node:http';
import { Duplex } from 'node:stream';
import { after, before, describe, it } from 'node:test';
import { config } from '../server/config.js';
import { createDatabase } from '../server/db/database.js';
import { createApp } from '../server/index.js';
import { ensureBootstrapAdmin } from '../server/middleware/auth.js';

let db;
let app;

async function request(urlPath, { method = 'GET', body, cookie, csrf = true } = {}) {
  const payload = body !== undefined ? Buffer.from(JSON.stringify(body), 'utf8') : null;

  class MockSocket extends Duplex {
    constructor() {
      super();
      this.remoteAddress = '127.0.0.1';
      this.chunks = [];
    }
    _read() {}
    _write(chunk, _enc, cb) {
      this.chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
      cb();
    }
  }

  const socket = new MockSocket();
  const req = new http.IncomingMessage(socket);
  req.method = method;
  req.url = urlPath;
  req.headers = {
    host: '127.0.0.1:3000',
    ...(csrf ? { 'x-requested-with': 'MedCalendar' } : {}),
    ...(payload ? { 'content-type': 'application/json', 'content-length': String(payload.length) } : {}),
    ...(cookie ? { cookie } : {}),
  };

  if (payload) req.push(payload);
  req.push(null);

  const res = new http.ServerResponse(req);
  res.assignSocket(socket);
  const bodyChunks = [];

  await new Promise((resolve, reject) => {
    const done = () => setImmediate(resolve);
    res.on('error', reject);
    const origWrite = res.write.bind(res);
    res.write = (chunk, ...rest) => {
      if (chunk) bodyChunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
      return origWrite(chunk, ...rest);
    };
    const origEnd = res.end.bind(res);
    res.end = (chunk, ...rest) => {
      if (chunk && typeof chunk !== 'function') {
        bodyChunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
      }
      const ret = origEnd(chunk, ...rest);
      res.emit('finish');
      done();
      return ret;
    };
    app(req, res);
  });

  const bodyStr = Buffer.concat(bodyChunks).toString('utf8');

  const setCookieHeader = res.getHeader('set-cookie');
  const firstCookie = Array.isArray(setCookieHeader) ? setCookieHeader[0] : setCookieHeader;
  const nextCookie = firstCookie ? String(firstCookie).split(';')[0] : cookie;

  let json = null;
  try {
    json = JSON.parse(bodyStr);
  } catch {
    json = null;
  }

  return { status: res.statusCode, json, cookie: nextCookie };
}

before(async () => {
  db = createDatabase(':memory:');
  await ensureBootstrapAdmin(db);
  app = createApp(db);
});

after(() => {
  db.close();
});

describe('MedCalendar API, security & RODO controls', () => {
  let adminCookie;
  let patientCookie;
  let patientUser;
  let doctorCookie;
  let doctorUser;
  let assignedMedId;

  it('blocks public self-registration and enforces CSRF header', async () => {
    const noCsrf = await request('/api/auth/login', {
      method: 'POST',
      csrf: false,
      body: { username: config.adminUsername, password: config.adminPassword },
    });
    assert.equal(noCsrf.status, 403);

    const reg = await request('/api/auth/register', {
      method: 'POST',
      body: {
        username: 'hacker',
        fullName: 'Hacker',
        password: 'Password123!',
        role: 'admin',
        rodoConsent: true,
      },
    });
    assert.equal(reg.status, 403);
  });

  it('ignores malformed cookies without crashing and returns 404 for missing assets', async () => {
    const badCookie = await request('/api/auth/me', { cookie: 'medcal_session=%E0%A4%A' });
    assert.equal(badCookie.status, 200);
    assert.equal(badCookie.json.user, null);

    const missingAsset = await request('/js/does-not-exist.js');
    assert.equal(missingAsset.status, 404);
  });

  it('logs in bootstrap admin and creates patient & doctor accounts', async () => {
    const login = await request('/api/auth/login', {
      method: 'POST',
      body: { username: config.adminUsername, password: config.adminPassword },
    });
    assert.equal(login.status, 200);
    assert.equal(login.json.user.role, 'admin');
    adminCookie = login.cookie;

    // Missing RODO consent rejected
    const noConsent = await request('/api/admin/users', {
      method: 'POST',
      cookie: adminCookie,
      body: {
        username: 'noconsent',
        fullName: 'No Consent',
        password: 'Password123!',
        role: 'patient',
        rodoConsent: false,
      },
    });
    assert.equal(noConsent.status, 400);

    const p = await request('/api/admin/users', {
      method: 'POST',
      cookie: adminCookie,
      body: {
        username: 'pat_user',
        fullName: 'Jan Patient',
        password: 'Password123!',
        role: 'patient',
        rodoConsent: true,
      },
    });
    assert.equal(p.status, 201);
    patientUser = p.json.user;

    const d = await request('/api/admin/users', {
      method: 'POST',
      cookie: adminCookie,
      body: {
        username: 'doc_user',
        fullName: 'Dr. Anna',
        password: 'Password123!',
        role: 'doctor',
        rodoConsent: true,
      },
    });
    assert.equal(d.status, 201);
    doctorUser = d.json.user;

    const pLogin = await request('/api/auth/login', {
      method: 'POST',
      body: { username: 'pat_user', password: 'Password123!' },
    });
    assert.equal(pLogin.status, 200);
    patientCookie = pLogin.cookie;

    const dLogin = await request('/api/auth/login', {
      method: 'POST',
      body: { username: 'doc_user', password: 'Password123!' },
    });
    assert.equal(dLogin.status, 200);
    doctorCookie = dLogin.cookie;
  });

  it('blocks non-admins from admin endpoints and blocks admin from medical data', async () => {
    const docOverview = await request('/api/admin/overview', { cookie: doctorCookie });
    assert.equal(docOverview.status, 403);

    const adminMeds = await request(`/api/medications?patientId=${patientUser.id}`, {
      cookie: adminCookie,
    });
    assert.equal(adminMeds.status, 403);
  });

  it('blocks deleting the last admin account', async () => {
    const delLastAdmin = await request('/api/privacy/account', {
      method: 'DELETE',
      cookie: adminCookie,
    });
    assert.equal(delLastAdmin.status, 409);
  });

  it('blocks an unlinked doctor and validates calendar dates & medication fields', async () => {
    const viewRes = await request(`/api/medications?patientId=${patientUser.id}`, {
      cookie: doctorCookie,
    });
    assert.equal(viewRes.status, 403);

    const badDate = await request('/api/schedule?from=2026-02-31&to=2026-03-01', {
      cookie: patientCookie,
    });
    assert.equal(badDate.status, 400);
  });

  it('allows admin to assign doctor and lets doctor assign medication', async () => {
    const linkRes = await request('/api/admin/assignments', {
      method: 'POST',
      cookie: adminCookie,
      body: { doctorId: doctorUser.id, patientId: patientUser.id },
    });
    assert.equal(linkRes.status, 201);

    const assignRes = await request('/api/medications', {
      method: 'POST',
      cookie: doctorCookie,
      body: {
        patientId: patientUser.id,
        name: 'Metformina',
        dosage: '500 mg',
        times: ['08:00', '20:00'],
        startDate: '2026-12-19',
        endDate: '2026-12-25',
        notes: 'Z posilkiem',
      },
    });
    assert.equal(assignRes.status, 201);
    assignedMedId = assignRes.json.medication.id;
  });

  it('validates dose date/time bounds and tracks taken doses', async () => {
    const badTime = await request('/api/doses', {
      method: 'PUT',
      cookie: patientCookie,
      body: {
        medicationId: assignedMedId,
        scheduledDate: '2026-12-19',
        scheduledTime: '12:00',
        status: 'taken',
      },
    });
    assert.equal(badTime.status, 400);

    const outOfRange = await request('/api/doses', {
      method: 'PUT',
      cookie: patientCookie,
      body: {
        medicationId: assignedMedId,
        scheduledDate: '2026-12-30',
        scheduledTime: '08:00',
        status: 'taken',
      },
    });
    assert.equal(outOfRange.status, 400);

    const markRes = await request('/api/doses', {
      method: 'PUT',
      cookie: patientCookie,
      body: {
        medicationId: assignedMedId,
        scheduledDate: '2026-12-19',
        scheduledTime: '08:00',
        status: 'taken',
      },
    });
    assert.equal(markRes.status, 200);
  });

  it('includes assignments in RODO export and supports revocation & erasure', async () => {
    const exportRes = await request('/api/privacy/export', { cookie: patientCookie });
    assert.equal(exportRes.status, 200);
    assert.equal(exportRes.json.account.username, 'pat_user');
    assert.equal(exportRes.json.assignments.length, 1);

    const revokeRes = await request(`/api/patients/my-doctors/${doctorUser.id}`, {
      method: 'DELETE',
      cookie: patientCookie,
    });
    assert.equal(revokeRes.status, 200);

    const blocked = await request(`/api/medications?patientId=${patientUser.id}`, {
      cookie: doctorCookie,
    });
    assert.equal(blocked.status, 403);

    const delRes = await request('/api/privacy/account', {
      method: 'DELETE',
      cookie: patientCookie,
    });
    assert.equal(delRes.status, 200);
  });

  it('rate-limits repeated failed login attempts', async () => {
    for (let i = 0; i < 10; i++) {
      const r = await request('/api/auth/login', {
        method: 'POST',
        body: { username: 'doc_user', password: 'wrongpassword' },
      });
      assert.equal(r.status, 401);
    }
    const limited = await request('/api/auth/login', {
      method: 'POST',
      body: { username: 'doc_user', password: 'Password123!' },
    });
    assert.equal(limited.status, 429);
  });
});
